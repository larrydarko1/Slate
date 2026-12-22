import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { findOpenableFile } from '@/main/lib/openableFile';

let dir: string;
let book: string;
let sales: string;

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'slate-argv-'));
    book = path.join(dir, 'Q1 book.slate');
    sales = path.join(dir, 'sales.CSV');
    writeFileSync(book, '{}');
    writeFileSync(sales, 'a,b');
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

describe('findOpenableFile', () => {
    it('finds a .slate or CSV path among the launch arguments', () => {
        expect(findOpenableFile(['/usr/bin/slate', '--no-sandbox', book])).toBe(book);
        expect(findOpenableFile(['/usr/bin/slate', sales])).toBe(sales);
    });

    it('answers a file manager link with the path it names', () => {
        const link = pathToFileURL(book).href;
        expect(link).toContain('Q1%20book.slate');
        expect(findOpenableFile(['/usr/bin/slate', link])).toBe(book);
    });

    it('skips a link that names no file here and takes the next argument', () => {
        expect(findOpenableFile(['file://server/share/a.slate', 'file:not a link.slate', sales])).toBe(sales);
    });

    it('ignores files that do not exist and files Slate does not open', () => {
        const notes = path.join(dir, 'notes.md');
        writeFileSync(notes, '#');
        expect(findOpenableFile([path.join(dir, 'gone.slate'), pathToFileURL(notes).href])).toBeNull();
    });
});
