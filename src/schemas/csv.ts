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

/** The mark a number's decimal part follows: 1.5 or 1,5. */
export type DecimalMark = '.' | ',';

/**
 * The file's rows as text, every cell as written, and its name without the extension.
 * `decimalMark` is how the file writes numbers, read from its separator: a comma
 * file writes 1,234.5, a semicolon file 1.234,5, because a semicolon is what a
 * spreadsheet saves with where the comma is the decimal mark. Null for any other
 * separator, which says nothing, so the system's convention reads it.
 */
export type ImportedCsv = { name: string; rows: string[][]; decimalMark: DecimalMark | null };

export type CsvImportErrorCode = IpcErrorCode | (typeof CSV_PARSE_ERRORS)[number];

/** `imported` is null when the user closed the dialog without picking a file. */
export type CsvImportResult =
    { success: true; imported: ImportedCsv | null } | { success: false; error: CsvImportErrorCode };

/**
 * What the parser refuses. TOO_LARGE: past a limit below. MALFORMED: a quoted
 * field is never closed, so the rest of the file would land in one cell.
 * EMPTY: no rows at all.
 */
export const CSV_PARSE_ERRORS = ['TOO_LARGE', 'MALFORMED', 'EMPTY'] as const;

/** Kept under the .slate write cap: 250,000 cells save to about 27 MB. */
export const MAX_IMPORT_CELLS = 250_000;

/**
 * Checked before reading, so an enormous file is never loaded into memory. Sized with
 * MAX_IMPORT_CELLS so the largest plain-text import still saves: 20 MB of text in
 * 250,000 cells writes about 47 MB of .slate, under the 50 MB write cap.
 */
export const MAX_IMPORT_BYTES = 20_000_000;
