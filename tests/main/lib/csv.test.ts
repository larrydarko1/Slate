import { describe, it, expect } from 'vitest';

import { readCsv } from '@/main/lib/csv';
import { MAX_IMPORT_CELLS } from '@/schemas/csv';

function oneColumn(rowCount: number): string {
    return 'x\n'.repeat(rowCount);
}

function read(text: string): ReturnType<typeof readCsv> {
    return readCsv(new TextEncoder().encode(text));
}

function utf16(text: string, byteOrder: 'le' | 'be'): Uint8Array {
    const bytes = Buffer.from(`\uFEFF${text}`, 'utf16le');
    return byteOrder === 'le' ? bytes : bytes.swap16();
}

describe('readCsv', () => {
    it('reads rows of comma-separated fields', () => {
        expect(read('a,b\n1,2\n')).toEqual({
            success: true,
            rows: [
                ['a', 'b'],
                ['1', '2'],
            ],
            decimalMark: '.',
        });
    });

    it.each([
        ['a quoted comma', '"Smith, J",5', [['Smith, J', '5']], '.'],
        ['a line break inside quotes', '"two\nlines",5', [['two\nlines', '5']], '.'],
        ['a doubled quote', '"say ""hi""",5', [['say "hi"', '5']], '.'],
        ['a byte order mark', '\uFEFFa,b', [['a', 'b']], '.'],
        [
            'Windows line endings',
            'a,b\r\n1,2\r\n',
            [
                ['a', 'b'],
                ['1', '2'],
            ],
            '.',
        ],
        [
            'semicolons',
            'a;b\n1,5;2\n',
            [
                ['a', 'b'],
                ['1,5', '2'],
            ],
            ',',
        ],
        [
            'tabs',
            'a\tb\n1\t2\n',
            [
                ['a', 'b'],
                ['1', '2'],
            ],
            null,
        ],
        ['semicolons around a blank line', 'a;b\n\n1;2\n', [['a', 'b'], [''], ['1', '2']], ','],
        ['a single column', 'name\nAda\n', [['name'], ['Ada']], '.'],
        ['a formula, kept as written', '=SUM(A1:A2),1', [['=SUM(A1:A2)', '1']], '.'],
    ] as const)('reads %s', (_case, text, rows, decimalMark) => {
        expect(read(text)).toEqual({ success: true, rows, decimalMark });
    });

    it('keeps rows of different lengths as they are', () => {
        expect(read('a,b,c\n1\n')).toEqual({ success: true, rows: [['a', 'b', 'c'], ['1']], decimalMark: '.' });
    });

    it('drops blank lines at the end and keeps those between rows', () => {
        expect(read('a\n\nb\n\n\n')).toEqual({ success: true, rows: [['a'], [''], ['b']], decimalMark: '.' });
    });

    it('refuses a quoted field that is never closed', () => {
        expect(read('a,"open\nb,c\n')).toEqual({ success: false, error: 'MALFORMED' });
    });

    it.each([
        ['no text', ''],
        ['only blank lines', '\n\r\n\n'],
    ])('refuses a file with %s', (_case, text) => {
        expect(read(text)).toEqual({ success: false, error: 'EMPTY' });
    });

    it('accepts a file of exactly the cell limit', () => {
        const result = read(oneColumn(MAX_IMPORT_CELLS));
        expect(result.success).toBe(true);
    });

    it('counts the widest row against the limit, as every row is padded to it', () => {
        const rows = MAX_IMPORT_CELLS / 2;
        expect(read(`a,b,c\n${oneColumn(rows - 1)}`)).toEqual({ success: false, error: 'TOO_LARGE' });
    });

    it('refuses a file with more rows than the limit, however narrow', () => {
        expect(read(oneColumn(MAX_IMPORT_CELLS + 50_000))).toEqual({ success: false, error: 'TOO_LARGE' });
    });

    describe('encodings', () => {
        it('reads UTF-8 without a byte order mark', () => {
            expect(read('café,naïve\n')).toEqual({ success: true, rows: [['café', 'naïve']], decimalMark: '.' });
        });

        it('reads a file that is not valid UTF-8 as Windows-1252', () => {
            const bytes = Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x2c, 0x80, 0x35, 0x2c, 0x93, 0x71, 0x94]);
            expect(readCsv(bytes)).toEqual({ success: true, rows: [['café', '€5', '“q”']], decimalMark: '.' });
        });

        it('reads the whole file as Windows-1252 when one byte is not UTF-8', () => {
            const bytes = Uint8Array.from([...new TextEncoder().encode('é,'), 0xe9]);
            expect(readCsv(bytes)).toEqual({ success: true, rows: [['Ã©', 'é']], decimalMark: '.' });
        });

        it.each([
            ['little-endian', 'le'],
            ['big-endian', 'be'],
        ] as const)('reads %s UTF-16 marked by its byte order mark', (_case, byteOrder) => {
            expect(readCsv(utf16('a\té\n1\t€\n', byteOrder))).toEqual({
                success: true,
                rows: [
                    ['a', 'é'],
                    ['1', '€'],
                ],
                decimalMark: null,
            });
        });
    });
});
