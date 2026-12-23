/**
 * file — IPC handlers for the save/open dialogs and spreadsheet file I/O.
 * Owns: dialog presentation (save, open, confirm), atomic writes, reads of .slate documents,
 * and reading a CSV file, picked for import or named by the renderer.
 * Does NOT own: the wire vocabulary (@/schemas/file, @/schemas/csv), parsing CSV
 * (main/lib/csv.ts), window lifecycle (main/index.ts), spreadsheet serialization (renderer).
 */
import { opendirSync, renameSync, unlinkSync, writeFileSync } from 'fs';
import fs from 'fs/promises';
import path from 'path';

import { type BrowserWindow, dialog } from 'electron';

import { readCsvInWorker } from '@/main/lib/csvWorker';
import { ipcFailure } from '@/main/lib/errors';
import type { IpcMain } from '@/main/lib/ipc';
import { log } from '@/main/lib/logger';
import {
    type CsvImportResult,
    type CsvReadResult,
    CSV_EXTENSIONS,
    CsvPathSchema,
    MAX_IMPORT_BYTES,
} from '@/schemas/csv';
import {
    type FileReadResult,
    type FileWriteResult,
    type OpenDialogResult,
    type SaveDialogResult,
    ConfirmDialogArgsSchema,
    FilePathSchema,
    FileWriteArgsSchema,
    SaveDialogDefaultPathSchema,
    SLATE_EXTENSION,
} from '@/schemas/file';

const SLATE_FILTER = { name: 'Slate Spreadsheet', extensions: [SLATE_EXTENSION.slice(1)] };
const CSV_FILTER = { name: 'CSV', extensions: CSV_EXTENSIONS.map((extension): string => extension.slice(1)) };
// No All Files choice: it would only list files the handlers below refuse
const SAVE_FILTERS = [SLATE_FILTER];
const IMPORT_FILTERS = [CSV_FILTER];
// First is the default, so a CSV is as easy to open as a .slate
const OPEN_FILTERS = [
    { name: 'Spreadsheets', extensions: [...SLATE_FILTER.extensions, ...CSV_FILTER.extensions] },
    SLATE_FILTER,
    CSV_FILTER,
];

export function register(ipc: IpcMain, getWindows: () => BrowserWindow[]): void {
    ipc.handle('dialog:save', async (_event, rawDefaultPath: unknown): Promise<SaveDialogResult> => {
        const parsed = SaveDialogDefaultPathSchema.safeParse(rawDefaultPath);
        if (!parsed.success) return { canceled: true };

        const win = findMainWindow(getWindows());
        if (win === null) return { canceled: true };

        try {
            return await dialog.showSaveDialog(win, {
                title: 'Save Spreadsheet',
                defaultPath: parsed.data ?? `Untitled${SLATE_EXTENSION}`,
                filters: SAVE_FILTERS,
            });
        } catch {
            // A dialog that cannot open is indistinguishable from one the user
            // dismissed, as far as the renderer's next step is concerned.
            return { canceled: true };
        }
    });

    ipc.handle('dialog:open', async (): Promise<OpenDialogResult> => {
        const win = findMainWindow(getWindows());
        if (win === null) return { canceled: true, filePaths: [] };

        try {
            return await dialog.showOpenDialog(win, {
                title: 'Open Spreadsheet',
                filters: OPEN_FILTERS,
                properties: ['openFile'],
            });
        } catch {
            return { canceled: true, filePaths: [] };
        }
    });

    // Answers true only for the confirm button: a dismissed, failed or windowless
    // dialog all leave the spreadsheet as it was.
    ipc.handle('dialog:confirm', async (_event, rawOptions: unknown): Promise<boolean> => {
        const parsed = ConfirmDialogArgsSchema.safeParse(rawOptions);
        if (!parsed.success) return false;

        const win = findMainWindow(getWindows());
        if (win === null) return false;

        const { message, detail, confirmLabel } = parsed.data;
        try {
            const { response } = await dialog.showMessageBox(win, {
                type: 'warning',
                message,
                ...(detail === undefined ? {} : { detail }),
                buttons: [confirmLabel, 'Cancel'],
                defaultId: 1,
                cancelId: 1,
            });
            return response === 0;
        } catch {
            return false;
        }
    });

    // Atomic write: the .tmp file is what stops a crash mid-write from truncating
    // a spreadsheet the user already had.
    ipc.handle('file:write', (_event, rawFilePath: unknown, rawContent: unknown): FileWriteResult => {
        const parsed = FileWriteArgsSchema.safeParse({ filePath: rawFilePath, content: rawContent });
        if (!parsed.success) return { success: false, error: 'INVALID_ARGUMENTS' };

        const { filePath, content } = parsed.data;
        const tmpPath = `${filePath}.tmp`;

        // macOS privacy protection (TCC) on Desktop, Documents and Downloads can
        // grant consent for the one file the user opened or picked without granting
        // the folder. Slate may then create the sibling .tmp but never rename, reopen
        // or delete it, so it would stay beside the file until the user bins it.
        // Writing in place loses crash atomicity, but it is the only write the user
        // has allowed — and refusing to save at all loses more.
        if (folderRefusesAccess(path.dirname(filePath))) return writeInPlace(filePath, content);

        try {
            writeFileSync(tmpPath, content, 'utf8');
            renameSync(tmpPath, filePath);
            return { success: true };
        } catch (err) {
            removeTemp(tmpPath);
            if (!isPermissionError(err)) return ipcFailure('file file:write', err);
            return writeInPlace(filePath, content);
        }
    });

    ipc.handle('file:read', async (_event, rawFilePath: unknown): Promise<FileReadResult> => {
        const parsed = FilePathSchema.safeParse(rawFilePath);
        if (!parsed.success) return { success: false, error: 'INVALID_ARGUMENTS' };

        try {
            return { success: true, content: await fs.readFile(parsed.data, 'utf8') };
        } catch (err) {
            return ipcFailure('file file:read', err);
        }
    });

    // No arguments: main picks, reads and parses the file, so the renderer never names a path.
    ipc.handle('file:importCsv', async (): Promise<CsvImportResult> => {
        const win = findMainWindow(getWindows());
        if (win === null) return { success: true, imported: null };

        try {
            const picked = await dialog.showOpenDialog(win, {
                title: 'Import CSV',
                filters: IMPORT_FILTERS,
                properties: ['openFile'],
            });
            const filePath = picked.filePaths[0];
            if (picked.canceled || filePath === undefined) return { success: true, imported: null };
            // A name typed into the dialog skips its filter, so the files Open accepts are checked here too
            const parsed = CsvPathSchema.safeParse(filePath);
            if (!parsed.success) return { success: false, error: 'INVALID_ARGUMENTS' };
            return await readImport(parsed.data);
        } catch (err) {
            return ipcFailure('file file:importCsv', err);
        }
    });

    // A CSV that reached the renderer from the Open dialog or the OS
    ipc.handle('file:readCsv', async (_event, rawFilePath: unknown): Promise<CsvReadResult> => {
        const parsed = CsvPathSchema.safeParse(rawFilePath);
        if (!parsed.success) return { success: false, error: 'INVALID_ARGUMENTS' };

        try {
            return await readImport(parsed.data);
        } catch (err) {
            return ipcFailure('file file:readCsv', err);
        }
    });
}

/** The CSV at `filePath` as rows, named after the file. Throws when it cannot be read. */
async function readImport(filePath: string): Promise<CsvReadResult> {
    // Checked before reading, so an enormous file is never loaded into memory
    if ((await fs.stat(filePath)).size > MAX_IMPORT_BYTES) return { success: false, error: 'TOO_LARGE' };
    const parsed = await readCsvInWorker(await fs.readFile(filePath));
    if (!parsed.success) return parsed;

    const name = path.basename(filePath, path.extname(filePath));
    return { success: true, imported: { name, rows: parsed.rows, decimalMark: parsed.decimalMark } };
}

// Listing is what TCC refuses without a folder grant, and unlike a probe file it
// leaves nothing behind.
function folderRefusesAccess(dir: string): boolean {
    try {
        opendirSync(dir).closeSync();
        return false;
    } catch (err) {
        return isPermissionError(err);
    }
}

function writeInPlace(filePath: string, content: string): FileWriteResult {
    try {
        writeFileSync(filePath, content, 'utf8');
        return { success: true };
    } catch (err) {
        return ipcFailure('file file:write', err);
    }
}

function removeTemp(tmpPath: string): void {
    try {
        unlinkSync(tmpPath);
    } catch (err) {
        if (!(err instanceof Error && 'code' in err && err.code === 'ENOENT')) {
            log.warn('Could not remove temp file', { tmpPath }, err);
        }
    }
}

function isPermissionError(error: unknown): boolean {
    return error instanceof Error && 'code' in error && (error.code === 'EPERM' || error.code === 'EACCES');
}

/**
 * The window a dialog should be modal to. Slate is single-window, so the first
 * one is the one — but it can legitimately be absent while the app is starting
 * or after the last window closed on macOS.
 */
function findMainWindow(windows: BrowserWindow[]): BrowserWindow | null {
    return windows[0] ?? null;
}
