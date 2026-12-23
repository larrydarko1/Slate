/**
 * createFileOps — file operations, serialization, deserialization, and migration.
 * Owns: save, saveAs, open (a .slate, or a CSV as a new document, asking first when
 * changes are unsaved), loadFileFromPath, newFile, importCsv, serialize/deserialize,
 * and what the user is told when one of them fails.
 * Does NOT own: reactive state (state.ts), recalculation (formulaEngine.ts), the
 * file format and its migrations (documentSchema.ts), building the imported table (tables.ts).
 */
import { nextTick } from 'vue';

import { parseSlateDocument } from '@/renderer/composables/spreadsheet/documentSchema';
import type { SpreadsheetHelpers } from '@/renderer/composables/spreadsheet/helpers';
import type { SpreadsheetCoreState } from '@/renderer/composables/spreadsheet/state';
import { notify } from '@/renderer/composables/ui/useNotifications';
import { createDefaultCanvas } from '@/renderer/types/spreadsheet';
import {
    type CsvImportErrorCode,
    type ImportedCsv,
    CSV_EXTENSIONS,
    hasCsvExtension,
    MAX_IMPORT_BYTES,
    MAX_IMPORT_CELLS,
} from '@/schemas/csv';
import type { IpcErrorCode } from '@/schemas/errors';
import { MAX_SLATE_CHARS, SLATE_EXTENSION } from '@/schemas/file';

export type SpreadsheetFileOps = {
    saveFile: (filePath?: string) => Promise<boolean>;
    saveAsFile: () => Promise<boolean>;
    openFile: () => Promise<boolean>;
    loadFileFromPath: (filePath: string) => Promise<boolean>;
    newFile: () => void;
    importCsv: () => Promise<boolean>;
};

type FileOpsDeps = {
    recalculate: () => void;
    recalculateMaxZ: SpreadsheetHelpers['recalculateMaxZ'];
    revealHiddenContent: () => void;
    clearUndoHistory: () => void;
    addImportedTable: (imported: ImportedCsv) => void;
};

/** What the user is told for each code the file handlers answer with. */
const FILE_ERROR_REASONS: Record<IpcErrorCode, string> = {
    INVALID_ARGUMENTS: `Slate opens .slate files and ${CSV_EXTENSIONS.join(', ')} files, and saves .slate files.`,
    ACCESS_DENIED: 'Slate does not have permission to use that file.',
    NOT_FOUND: 'The file could not be found.',
    DISK_FULL: 'There is not enough disk space.',
    UNKNOWN: 'Something went wrong. The log has the details.',
};

const IMPORT_ERROR_REASONS: Record<CsvImportErrorCode, string> = {
    ...FILE_ERROR_REASONS,
    TOO_LARGE: `Slate imports CSV files of up to ${MAX_IMPORT_CELLS.toLocaleString('en-US')} cells and ${String(MAX_IMPORT_BYTES / 1_000_000)} MB.`,
    MALFORMED: 'It has a quoted field that is never closed.',
    EMPTY: 'The file is empty.',
};

const ELECTRON_ONLY = 'Opening and saving files needs the desktop app.';

const TOO_LARGE_TO_SAVE = `The file could not be saved. Slate saves files of up to ${String(MAX_SLATE_CHARS / 1_000_000)} MB; delete some rows or tables, then save again.`;

export function createFileOps(state: SpreadsheetCoreState, deps: FileOpsDeps): SpreadsheetFileOps {
    // Where the first save offers to put a document opened from a CSV: beside it, under its name
    let suggestedSavePath: string | null = null;

    function serializeState(): string {
        return JSON.stringify(
            {
                version: '2.0',
                canvases: state.canvases.value,
                activeCanvasId: state.activeCanvasId.value,
            },
            null,
            2,
        );
    }

    // ── Deserialization ──────────────────────────────────────────────────────

    function deserializeState(jsonContent: string): boolean {
        try {
            const document = parseSlateDocument(jsonContent);
            state.canvases.value = document.canvases;
            state.activeCanvasId.value = document.activeCanvasId;
            state.counters.canvasCount = document.canvases.length;
            deps.recalculateMaxZ();
            state.counters.tableCount = document.canvases.reduce((sum, cv): number => sum + cv.tables.length, 0);

            state.activeCell.value = null;
            state.activeTextBoxId.value = null;
            state.activeChartId.value = null;
            state.isEditing.value = false;
            state.isDirty.value = false;
            deps.clearUndoHistory();
            deps.recalculate();
            return true;
        } catch (error) {
            window.electronAPI?.log.error('Failed to load file', { error });
            return false;
        }
    }

    // ── File I/O ─────────────────────────────────────────────────────────────

    async function saveFile(filePath?: string): Promise<boolean> {
        if (window.electronAPI === undefined) {
            notify.error(ELECTRON_ONLY);
            return false;
        }

        let targetPath = filePath !== undefined && filePath !== '' ? filePath : state.currentFilePath.value;

        if (targetPath === null || targetPath === '') {
            targetPath = await findSavePath(suggestedSavePath ?? undefined);
            if (targetPath === null) return false;
        }

        const content = serializeState();
        // Main refuses it too, but only as invalid arguments, which reads as the wrong file type
        if (content.length > MAX_SLATE_CHARS) {
            notify.error(TOO_LARGE_TO_SAVE);
            return false;
        }
        const result = await window.electronAPI.writeFile(targetPath, content);

        if (result.success) {
            state.currentFilePath.value = targetPath;
            state.isDirty.value = false;
            return true;
        }
        notify.error(fileFailureMessage('saved', result.error));
        return false;
    }

    // Always asks, starting from the open file: Save As is how a copy gets made,
    // so falling back to the remembered path would overwrite the original.
    async function saveAsFile(): Promise<boolean> {
        if (window.electronAPI === undefined) {
            notify.error(ELECTRON_ONLY);
            return false;
        }
        const targetPath = await findSavePath(state.currentFilePath.value ?? suggestedSavePath ?? undefined);
        if (targetPath === null) return false;
        return await saveFile(targetPath);
    }

    async function openFile(): Promise<boolean> {
        if (window.electronAPI === undefined) {
            notify.error(ELECTRON_ONLY);
            return false;
        }

        const result = await window.electronAPI.showOpenDialog();
        if (result.canceled || result.filePaths.length === 0) return false;

        const filePath = result.filePaths[0];
        if (filePath === undefined) return false;
        return loadFileFromPath(filePath);
    }

    async function loadFileFromPath(filePath: string): Promise<boolean> {
        if (window.electronAPI === undefined) return false;
        if (!(await askToDiscardChanges(filePath))) return false;
        if (hasCsvExtension(filePath)) return openCsv(filePath);

        const readResult = await window.electronAPI.readFile(filePath);

        if (readResult.success && readResult.content !== undefined && readResult.content !== '') {
            if (deserializeState(readResult.content)) {
                state.currentFilePath.value = filePath;
                suggestedSavePath = null;
                // A file saved while panned away from its tables would otherwise open
                // looking empty. Measured after the render, since only it has their sizes.
                await nextTick();
                deps.revealHiddenContent();
                return true;
            }
            notify.error('The file could not be opened. It is not a Slate spreadsheet, or it is damaged.');
            return false;
        }
        notify.error(fileFailureMessage('opened', readResult.error));
        return false;
    }

    function newFile(): void {
        const canvas = createDefaultCanvas('Canvas 1');
        state.canvases.value = [canvas];
        state.activeCanvasId.value = canvas.id;
        state.activeCell.value = null;
        state.activeTextBoxId.value = null;
        state.activeChartId.value = null;
        state.isEditing.value = false;
        state.currentFilePath.value = null;
        suggestedSavePath = null;
        state.isDirty.value = false;
        deps.clearUndoHistory();
        state.counters.maxZ = 0;
        state.counters.tableCount = 0;
        state.counters.canvasCount = 1;
    }

    async function importCsv(): Promise<boolean> {
        if (window.electronAPI === undefined) {
            notify.error(ELECTRON_ONLY);
            return false;
        }

        const result = await window.electronAPI.importCsv();
        if (!result.success) {
            notify.error(csvFailureMessage('imported', result.error));
            return false;
        }
        if (result.imported === null) return false;

        deps.addImportedTable(result.imported);
        return true;
    }

    // A CSV opens the way Numbers and Excel open one: as a new, unsaved document,
    // so a save writes a .slate and never overwrites the CSV with JSON
    async function openCsv(filePath: string): Promise<boolean> {
        const result = await window.electronAPI?.readCsv(filePath);
        if (result === undefined) return false;
        if (!result.success) {
            notify.error(csvFailureMessage('opened', result.error));
            return false;
        }
        newFile();
        deps.addImportedTable(result.imported);
        deps.clearUndoHistory();
        state.isDirty.value = true;
        suggestedSavePath = `${filePath.slice(0, filePath.lastIndexOf('.'))}${SLATE_EXTENSION}`;
        return true;
    }

    // Opening replaces the document, so unsaved work is only thrown away on purpose
    async function askToDiscardChanges(filePath: string): Promise<boolean> {
        if (!state.isDirty.value) return true;
        const name = filePath.split(/[\\/]/).pop() ?? filePath;
        const confirmed = await window.electronAPI?.showConfirmDialog({
            message: `Open "${name}"?`,
            detail: 'Your unsaved changes will be lost.',
            confirmLabel: 'Open Without Saving',
        });
        return confirmed === true;
    }

    return { saveFile, saveAsFile, openFile, loadFileFromPath, newFile, importCsv };
}

/** The path the user picked in the save dialog, or null when they cancelled it. */
async function findSavePath(defaultPath: string | undefined): Promise<string | null> {
    const result = await window.electronAPI?.showSaveDialog(defaultPath);
    if (result === undefined || result.canceled || result.filePath === undefined || result.filePath === '') return null;
    return result.filePath;
}

function fileFailureMessage(action: 'saved' | 'opened', code: IpcErrorCode | undefined): string {
    return `The file could not be ${action}. ${FILE_ERROR_REASONS[code ?? 'UNKNOWN']}`;
}

function csvFailureMessage(action: 'imported' | 'opened', code: CsvImportErrorCode): string {
    return `The file could not be ${action}. ${IMPORT_ERROR_REASONS[code]}`;
}
