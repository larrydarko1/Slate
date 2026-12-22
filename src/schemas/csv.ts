/**
 * csv — the shapes that cross the IPC boundary for importing a CSV file.
 * Owns: the `file:importCsv` reply, its failure codes, and the import limits both
 * ends read: main refuses past them, the renderer names them to the user.
 * Does NOT own: the parsing (main/lib/csv.ts), the handler (main/services/file.ts),
 * turning rows into a table (renderer fileOps).
 *
 * The channel takes no arguments: main opens the dialog and reads the file the
 * user picked, so the renderer never names a path.
 */

import type { IpcErrorCode } from '@/schemas/errors';

/** The file's rows as text, every cell as written, and its name without the extension. */
export type ImportedCsv = { name: string; rows: string[][] };

/**
 * TOO_LARGE: past a limit below. MALFORMED: a quoted field is never closed, so
 * the rest of the file would land in one cell. EMPTY: no rows at all.
 */
export type CsvImportErrorCode = IpcErrorCode | 'TOO_LARGE' | 'MALFORMED' | 'EMPTY';

/** `imported` is null when the user closed the dialog without picking a file. */
export type CsvImportResult =
    { success: true; imported: ImportedCsv | null } | { success: false; error: CsvImportErrorCode };

/** Kept under the .slate write cap: 250,000 cells save to about 27 MB. */
export const MAX_IMPORT_CELLS = 250_000;

/** Checked before reading, so an enormous file is never loaded into memory. */
export const MAX_IMPORT_BYTES = 50_000_000;
