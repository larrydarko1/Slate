/**
 * csv — the shapes that cross the IPC boundary for importing a CSV file.
 * Owns: the `file:importCsv` and `file:readCsv` replies, their failure codes, the
 * extensions read as CSV, and the import limits both ends read: main refuses past
 * them, the renderer names them to the user.
 * Does NOT own: the parsing (main/lib/csv.ts), the handlers (main/services/file.ts),
 * turning rows into a table (renderer fileOps).
 *
 * `file:importCsv` takes no arguments: main opens the dialog and reads the file the
 * user picked. `file:readCsv` takes a path for a file that reached the renderer some
 * other way, from the Open dialog, the OS or a drop, so it is checked like a .slate path.
 */

import type { z } from 'zod';

import type { IpcErrorCode } from '@/schemas/errors';
import { buildPathSchema } from '@/schemas/file';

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

export type CsvReadResult = { success: true; imported: ImportedCsv } | { success: false; error: CsvImportErrorCode };

/**
 * What the parser refuses. TOO_LARGE: past a limit below. MALFORMED: a quoted
 * field is never closed, so the rest of the file would land in one cell.
 * EMPTY: no rows at all.
 */
export const CSV_PARSE_ERRORS = ['TOO_LARGE', 'MALFORMED', 'EMPTY'] as const;

/** Read as CSV in any case (DATA.CSV too); .txt is what Excel names a tab-separated export. */
export const CSV_EXTENSIONS = ['.csv', '.tsv', '.txt'] as const;

export const CsvPathSchema: z.ZodType<string> = buildPathSchema(hasCsvExtension, {
    error: 'Only .csv, .tsv and .txt files can be read as CSV',
});

/** Kept under the .slate write cap: 250,000 cells save to about 27 MB. */
export const MAX_IMPORT_CELLS = 250_000;

/**
 * Checked before reading, so an enormous file is never loaded into memory. Sized with
 * MAX_IMPORT_CELLS so the largest plain-text import still saves: 20 MB of text in
 * 250,000 cells writes about 47 MB of .slate, under the 50 MB write cap.
 */
export const MAX_IMPORT_BYTES = 20_000_000;

export function hasCsvExtension(filePath: string): boolean {
    const lower = filePath.toLowerCase();
    return CSV_EXTENSIONS.some((extension): boolean => lower.endsWith(extension));
}
