import { describe, it, expect, beforeEach, vi } from 'vitest';

const thread = vi.hoisted(() => {
    const started: { workerData: unknown } = { workerData: undefined };
    return { started, postMessage: vi.fn() };
});

vi.mock('worker_threads', () => ({
    get workerData(): unknown {
        return thread.started.workerData;
    },
    parentPort: { postMessage: (...a: unknown[]): unknown => thread.postMessage(...a) },
}));

// The module runs once per import, as a worker thread runs it once per start.
function startWorker(): Promise<unknown> {
    return import('@/main/workers/csv');
}

beforeEach(() => {
    vi.resetModules();
    thread.postMessage.mockReset();
});

describe('CSV worker thread', () => {
    it('posts back the rows read from the bytes it was started with', async () => {
        // Copied into this realm's Uint8Array, as structured cloning does for a real worker
        thread.started.workerData = Uint8Array.from(new TextEncoder().encode('a,b\n1,2\n'));
        await startWorker();
        expect(thread.postMessage).toHaveBeenCalledWith({
            success: true,
            rows: [
                ['a', 'b'],
                ['1', '2'],
            ],
            decimalMark: '.',
        });
    });

    it('posts back what the parser refused', async () => {
        thread.started.workerData = new Uint8Array();
        await startWorker();
        expect(thread.postMessage).toHaveBeenCalledWith({ success: false, error: 'EMPTY' });
    });

    it('fails to start without the file bytes', async () => {
        thread.started.workerData = 'a,b\n';
        await expect(startWorker()).rejects.toThrow('started without the file bytes');
        expect(thread.postMessage).not.toHaveBeenCalled();
    });
});
