/**
 * csv — reads CSV text into rows, through Papa Parse.
 *
 * Papa Parse owns the format: quoted fields, line breaks inside quotes, a byte
 * order mark, and which separator the file uses (comma, semicolon, tab). This
 * module owns what Slate accepts: trailing blank lines are dropped, blank lines
 * between rows are kept, an unclosed quote is refused, and so is a file over
 * MAX_IMPORT_CELLS. Runs in main so the renderer only ever receives rows.
 */
import Papa from 'papaparse';

import { type CsvImportErrorCode, MAX_IMPORT_CELLS } from '@/schemas/csv';

type ParsedCsv = { success: true; rows: string[][] } | { success: false; error: CsvImportErrorCode };

const DELIMITER_SAMPLE_ROWS = 100;

export function parseCsv(text: string): ParsedCsv {
    const result = Papa.parse<string[]>(text, { delimiter: guessDelimiter(text), skipEmptyLines: false });
    if (result.errors.some((error) => error.code === 'MissingQuotes')) return { success: false, error: 'MALFORMED' };

    const rows = dropTrailingBlankRows(result.data);
    if (rows.length === 0) return { success: false, error: 'EMPTY' };

    if (rows.length * widestRowLength(rows) > MAX_IMPORT_CELLS) return { success: false, error: 'TOO_LARGE' };
    return { success: true, rows };
}

// Guessed on the rows with text: a blank line has one field whatever the separator,
// so left in, it makes every separator look inconsistent and Papa falls back to a comma.
function guessDelimiter(text: string): string {
    return Papa.parse<string[]>(text, { preview: DELIMITER_SAMPLE_ROWS, skipEmptyLines: 'greedy' }).meta.delimiter;
}

// A loop, not Math.max(...lengths): spreading a long file's rows as arguments overflows the stack.
function widestRowLength(rows: string[][]): number {
    let widest = 0;
    for (const row of rows) widest = Math.max(widest, row.length);
    return widest;
}

function dropTrailingBlankRows(rows: string[][]): string[][] {
    let end = rows.length;
    while (end > 0 && isBlankRow(rows[end - 1] ?? [])) end--;
    return rows.slice(0, end);
}

function isBlankRow(row: string[]): boolean {
    return row.every((field) => field.trim() === '');
}
