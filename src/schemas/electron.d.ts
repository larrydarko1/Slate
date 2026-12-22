/**
 * electron — the contextBridge contract.
 * Owns: the shape of `window.electronAPI`, as one declaration.
 * Does NOT own: the wire types it is built from (@/schemas/file, @/schemas/csv, @/schemas/shell),
 * the handlers behind it (main/services/), the bridge itself (preload/index.ts).
 * Both ends annotate against this: the preload's exposed object and the
 * renderer's `window.electronAPI`. That is what stops the two from drifting —
 * a renamed method fails the type check instead of at the first click.
 */
import type { CsvImportResult, CsvReadResult } from '@/schemas/csv';
import type {
    ConfirmDialogOptions,
    FileReadResult,
    FileWriteResult,
    OpenDialogResult,
    SaveDialogResult,
} from '@/schemas/file';
import type { ShellOpenResult } from '@/schemas/shell';

export type ElectronAPI = {
    log: {
        error: (message: string, details?: Record<string, unknown>) => void;
    };

    showSaveDialog: (defaultPath?: string) => Promise<SaveDialogResult>;
    showOpenDialog: () => Promise<OpenDialogResult>;
    /** Resolves true only when the user picked the confirm button. */
    showConfirmDialog: (options: ConfirmDialogOptions) => Promise<boolean>;
    writeFile: (filePath: string, content: string) => Promise<FileWriteResult>;
    readFile: (filePath: string) => Promise<FileReadResult>;
    /** Opens a file dialog in main and answers with the picked CSV's rows. */
    importCsv: () => Promise<CsvImportResult>;
    /** Reads a CSV the renderer already has a path for, from the Open dialog, the OS or a drop. */
    readCsv: (filePath: string) => Promise<CsvReadResult>;
    /** Where a dropped file is on disk, or '' for a File made in the page rather than dropped. */
    pathForFile: (file: File) => string;

    /** Subscribes to files the OS opened with Slate. Returns its own unsubscribe. */
    onOpenFile: (callback: (filePath: string) => void) => () => void;

    openExternal: (url: string) => Promise<ShellOpenResult>;

    /**
     * The locale dates and numbers are read and written in: the system's language
     * with its region, such as en-MT, or '' when the system did not give one.
     */
    locale: string;
};

declare global {
    // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- an interface, not a type: this merges with the DOM's own Window declaration.
    interface Window {
        electronAPI?: ElectronAPI;
    }
}
