/**
 * csvWorker — runs readCsv on a worker thread, one per import.
 *
 * Decoding and parsing a file at the 50 MB limit took about 130 ms on the Mac it
 * was measured on, and an older laptop is slower. On the main process every
 * window, menu and IPC reply waits that long; on a worker, only the import does.
 * The worker gets a copy of the bytes and posts back the rows, which are checked
 * before use, since a message from another thread arrives untyped. A worker still running after PARSE_TIMEOUT_MS is stopped, so a
 * parse that never ends cannot leave the import waiting forever.
 */
import path from 'path';
import { Worker } from 'worker_threads';

import { z } from 'zod';

import type { ParsedCsv } from '@/main/lib/csv';
import { CSV_PARSE_ERRORS } from '@/schemas/csv';

const replySchema: z.ZodType<ParsedCsv> = z.discriminatedUnion('success', [
    z.object({ success: z.literal(true), rows: z.array(z.array(z.string())) }),
    z.object({ success: z.literal(false), error: z.enum(CSV_PARSE_ERRORS) }),
]);

const PARSE_TIMEOUT_MS = 60_000;

// src/main/workers/csv.ts, built beside index.js as its own entry (electron.vite.config.ts).
const WORKER_FILE = path.join(import.meta.dirname, 'csvWorker.js');

export function readCsvInWorker(bytes: Uint8Array): Promise<ParsedCsv> {
    return new Promise((resolve, reject): void => {
        const worker = new Worker(WORKER_FILE, { workerData: bytes });
        const timer = setTimeout(() => {
            reject(new Error(`The CSV worker took longer than ${String(PARSE_TIMEOUT_MS)} ms`));
            void worker.terminate();
        }, PARSE_TIMEOUT_MS);

        worker.once('message', (reply: unknown) => {
            const parsed = replySchema.safeParse(reply);
            if (parsed.success) resolve(parsed.data);
            else reject(new Error('The CSV worker replied in a shape readCsv never returns'));
        });
        worker.once('error', reject);
        // A worker that exits without replying rejects here; after a reply this is a no-op.
        worker.once('exit', (code) => {
            clearTimeout(timer);
            reject(new Error(`The CSV worker exited with code ${String(code)} before replying`));
        });
    });
}
