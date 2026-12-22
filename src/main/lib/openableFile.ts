/**
 * openableFile — the file Slate was launched or re-launched with, from its arguments.
 * Owns: picking the argument that names a .slate or CSV file on disk.
 * Does NOT own: opening it (index.ts sends it to the renderer, which reads it).
 *
 * Linux's desktop entry passes files with %U, which lets a file manager send a
 * link (file:///home/you/Q1%20book.slate) where a terminal sends a plain path,
 * so both are read, and a link is answered as the path it names.
 */
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';

import { hasCsvExtension } from '@/schemas/csv';
import { SLATE_EXTENSION } from '@/schemas/file';

/** The path of the first argument naming a file Slate opens that exists, or null when none does. */
export function findOpenableFile(argv: readonly string[]): string | null {
    for (const arg of argv) {
        const filePath = toFilePath(arg);
        if (filePath === null) continue;
        if ((filePath.endsWith(SLATE_EXTENSION) || hasCsvExtension(filePath)) && existsSync(filePath)) return filePath;
    }
    return null;
}

function toFilePath(arg: string): string | null {
    if (!arg.startsWith('file:')) return arg;
    try {
        return fileURLToPath(arg);
    } catch {
        // A link to another machine or a malformed one names no file here; the next argument may
        return null;
    }
}
