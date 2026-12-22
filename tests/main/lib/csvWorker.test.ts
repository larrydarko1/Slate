import type { WorkerOptions } from 'worker_threads';

import { describe, it, expect, afterEach, vi } from 'vitest';

const script = vi.hoisted(() => ({ code: '' }));

// A real worker thread, running the test's script in place of out/main/csvWorker.js,
// which exists only after a build.
vi.mock('worker_threads', async (importOriginal) => {
    const real = await importOriginal<typeof import('worker_threads')>();
    class Worker extends real.Worker {
        constructor(_file: string | URL, options: WorkerOptions) {
            super(script.code, { ...options, eval: true });
        }
    }
    return { ...real, Worker };
});

const { readCsvInWorker } = await import('@/main/lib/csvWorker');

const BYTES = new TextEncoder().encode('a,b\n');

function replyWith(message: string): string {
    return `require('worker_threads').parentPort.postMessage(${message});`;
}

afterEach(() => {
    vi.useRealTimers();
});

describe('readCsvInWorker', () => {
    it('hands the worker the bytes and answers with the rows it posts back', async () => {
        script.code = replyWith(
            "{ success: true, rows: [[String(require('worker_threads').workerData.length), 'rows']], decimalMark: ',' }",
        );
        await expect(readCsvInWorker(BYTES)).resolves.toEqual({
            success: true,
            rows: [['4', 'rows']],
            decimalMark: ',',
        });
    });

    it('answers with the refusal the worker posts back', async () => {
        script.code = replyWith("{ success: false, error: 'EMPTY' }");
        await expect(readCsvInWorker(BYTES)).resolves.toEqual({ success: false, error: 'EMPTY' });
    });

    it.each([
        ['a cell that is not text', "{ success: true, rows: [[1]], decimalMark: '.' }"],
        ['a decimal mark the parser never gives', "{ success: true, rows: [['1']], decimalMark: ' ' }"],
        ['an error code the parser never gives', "{ success: false, error: 'NOT_FOUND' }"],
    ])('rejects a reply with %s', async (_case, message) => {
        script.code = replyWith(message);
        await expect(readCsvInWorker(BYTES)).rejects.toThrow('replied in a shape readCsv never returns');
    });

    it('rejects with the error the worker threw', async () => {
        script.code = "throw new Error('parser crashed');";
        await expect(readCsvInWorker(BYTES)).rejects.toThrow('parser crashed');
    });

    it('rejects when the worker exits without replying', async () => {
        script.code = 'process.exit(3);';
        await expect(readCsvInWorker(BYTES)).rejects.toThrow('exited with code 3 before replying');
    });

    it('stops a worker that never replies and rejects', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        script.code = 'setInterval(() => {}, 1000);';
        const reading = readCsvInWorker(BYTES);
        vi.advanceTimersByTime(60_000);
        await expect(reading).rejects.toThrow('took longer than 60000 ms');
    });
});
