import { describe, it, expect } from 'vitest';

import { CsvPathSchema, hasCsvExtension } from '@/schemas/csv';

describe('hasCsvExtension', () => {
    it.each(['data.csv', 'data.tsv', 'export.txt', 'DATA.CSV', '/home/someone/Q1 Sales.Tsv'])('accepts %s', (name) => {
        expect(hasCsvExtension(name)).toBe(true);
    });

    it.each(['book.slate', 'data.csv.zip', 'csv', 'notes.md', ''])('refuses %s', (name) => {
        expect(hasCsvExtension(name)).toBe(false);
    });
});

describe('CsvPathSchema', () => {
    it('accepts an absolute CSV path', () => {
        expect(CsvPathSchema.safeParse('/home/someone/Downloads/Q1 Sales.csv').success).toBe(true);
    });

    it.each([
        ['a non-string', 42],
        ['an empty string', ''],
        ['a .slate file', '/home/someone/book.slate'],
        ['a traversal segment', '/home/someone/../../etc/data.csv'],
        ['a Windows traversal segment', 'C:\\Users\\someone\\..\\data.csv'],
    ])('refuses %s', (_case, value) => {
        expect(CsvPathSchema.safeParse(value).success).toBe(false);
    });

    it('says which files it reads', () => {
        const result = CsvPathSchema.safeParse('/home/someone/book.slate');
        expect(result.error?.issues[0]?.message).toBe('Only .csv, .tsv and .txt files can be read as CSV');
    });
});
