import { describe, it, expect } from 'vitest';

import { parseCsv } from '@/main/lib/csv';
import { MAX_IMPORT_CELLS } from '@/schemas/csv';

function oneColumn(rowCount: number): string {
    return 'x\n'.repeat(rowCount);
}

describe('parseCsv', () => {
    it('reads rows of comma-separated fields', () => {
        expect(parseCsv('a,b\n1,2\n')).toEqual({
            success: true,
            rows: [
                ['a', 'b'],
                ['1', '2'],
            ],
        });
    });

    it.each([
        ['a quoted comma', '"Smith, J",5', [['Smith, J', '5']]],
        ['a line break inside quotes', '"two\nlines",5', [['two\nlines', '5']]],
        ['a doubled quote', '"say ""hi""",5', [['say "hi"', '5']]],
        ['a byte order mark', '\uFEFFa,b', [['a', 'b']]],
        [
            'Windows line endings',
            'a,b\r\n1,2\r\n',
            [
                ['a', 'b'],
                ['1', '2'],
            ],
        ],
        [
            'semicolons',
            'a;b\n1,5;2\n',
            [
                ['a', 'b'],
                ['1,5', '2'],
            ],
        ],
        [
            'tabs',
            'a\tb\n1\t2\n',
            [
                ['a', 'b'],
                ['1', '2'],
            ],
        ],
        ['semicolons around a blank line', 'a;b\n\n1;2\n', [['a', 'b'], [''], ['1', '2']]],
        ['a single column', 'name\nAda\n', [['name'], ['Ada']]],
        ['a formula, kept as written', '=SUM(A1:A2),1', [['=SUM(A1:A2)', '1']]],
    ])('reads %s', (_case, text, rows) => {
        expect(parseCsv(text)).toEqual({ success: true, rows });
    });

    it('keeps rows of different lengths as they are', () => {
        expect(parseCsv('a,b,c\n1\n')).toEqual({ success: true, rows: [['a', 'b', 'c'], ['1']] });
    });

    it('drops blank lines at the end and keeps those between rows', () => {
        expect(parseCsv('a\n\nb\n\n\n')).toEqual({ success: true, rows: [['a'], [''], ['b']] });
    });

    it('refuses a quoted field that is never closed', () => {
        expect(parseCsv('a,"open\nb,c\n')).toEqual({ success: false, error: 'MALFORMED' });
    });

    it.each([
        ['no text', ''],
        ['only blank lines', '\n\r\n\n'],
    ])('refuses a file with %s', (_case, text) => {
        expect(parseCsv(text)).toEqual({ success: false, error: 'EMPTY' });
    });

    it('accepts a file of exactly the cell limit', () => {
        const result = parseCsv(oneColumn(MAX_IMPORT_CELLS));
        expect(result.success).toBe(true);
    });

    it('counts the widest row against the limit, as every row is padded to it', () => {
        const rows = MAX_IMPORT_CELLS / 2;
        expect(parseCsv(`a,b,c\n${oneColumn(rows - 1)}`)).toEqual({ success: false, error: 'TOO_LARGE' });
    });

    it('refuses a file with more rows than the limit, however narrow', () => {
        expect(parseCsv(oneColumn(MAX_IMPORT_CELLS + 50_000))).toEqual({ success: false, error: 'TOO_LARGE' });
    });
});
