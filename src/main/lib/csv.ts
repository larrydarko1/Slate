/**
 * csv — reads a CSV file's bytes into rows, through Papa Parse.
 *
 * The text encoding is read from a byte order mark (UTF-8, UTF-16), else the
 * file is UTF-8 if every byte sequence is valid UTF-8, else Windows-1252: what
 * Excel on Windows writes when saving "CSV (Comma delimited)", and an encoding
 * that decodes any byte, so no file is refused for its encoding.
 *
 * Papa Parse owns the format: quoted fields, line breaks inside quotes, and
 * which separator the file uses (comma, semicolon, tab). This module owns what
 * Slate accepts: trailing blank lines are dropped, blank lines between rows are
 * kept, an unclosed quote is refused, and so is a file over MAX_IMPORT_CELLS.
 * The separator also says which decimal mark the file's numbers use.
 * Runs in main so the renderer only ever receives rows.
 */
import { isUtf8 } from 'buffer';

import Papa from 'papaparse';

import { type CSV_PARSE_ERRORS, type DecimalMark, MAX_IMPORT_CELLS } from '@/schemas/csv';

export type ParsedCsv =
    | { success: true; rows: string[][]; decimalMark: DecimalMark | null }
    | { success: false; error: (typeof CSV_PARSE_ERRORS)[number] };

const DELIMITER_SAMPLE_ROWS = 100;

export function readCsv(bytes: Uint8Array): ParsedCsv {
    return parseCsv(new TextDecoder(detectEncoding(bytes)).decode(bytes));
}

// TextDecoder drops the byte order mark it was picked by.
function detectEncoding(bytes: Uint8Array): string {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
    return isUtf8(bytes) ? 'utf-8' : 'windows-1252';
}

function parseCsv(text: string): ParsedCsv {
    const delimiter = guessDelimiter(text);
    const result = Papa.parse<string[]>(text, { delimiter, skipEmptyLines: false });
    if (result.errors.some((error) => error.code === 'MissingQuotes')) return { success: false, error: 'MALFORMED' };

    const rows = dropTrailingBlankRows(result.data);
    if (rows.length === 0) return { success: false, error: 'EMPTY' };

    if (rows.length * widestRowLength(rows) > MAX_IMPORT_CELLS) return { success: false, error: 'TOO_LARGE' };
    return { success: true, rows, decimalMark: decimalMarkFor(delimiter) };
}

// Guessed on the rows with text: a blank line has one field whatever the separator,
// so left in, it makes every separator look inconsistent and Papa falls back to a comma.
function guessDelimiter(text: string): string {
    return Papa.parse<string[]>(text, { preview: DELIMITER_SAMPLE_ROWS, skipEmptyLines: 'greedy' }).meta.delimiter;
}

// The separator is the one sign a CSV gives of its number convention: see ImportedCsv.
function decimalMarkFor(delimiter: string): DecimalMark | null {
    if (delimiter === ',') return '.';
    if (delimiter === ';') return ',';
    return null;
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
