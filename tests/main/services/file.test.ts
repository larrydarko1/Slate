import type { BrowserWindow } from 'electron';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import type { IpcMain } from '@/main/lib/ipc';
import { MAX_IMPORT_BYTES } from '@/schemas/csv';

type Handler = (event: unknown, ...args: unknown[]) => unknown;

const warn = vi.fn();
vi.mock('@/main/lib/logger', () => ({ log: { warn: (...a: unknown[]): unknown => warn(...a) } }));

const showSaveDialog = vi.fn();
const showOpenDialog = vi.fn();
const showMessageBox = vi.fn();

// A stand-in BrowserWindow: the service only hands a window back to the dialog it opens.
vi.mock('electron', () => ({
    dialog: { showSaveDialog, showOpenDialog, showMessageBox },
    BrowserWindow: class {
        readonly id = 1;
    },
}));

const readFile = vi.fn();
const stat = vi.fn();

vi.mock('fs/promises', () => ({
    default: {
        readFile: (...a: unknown[]): unknown => readFile(...a),
        stat: (...a: unknown[]): unknown => stat(...a),
    },
}));

// The real parser, inline: the worker thread itself is covered by csvWorker.test.ts.
const readCsvInWorker = vi.fn<typeof import('@/main/lib/csvWorker').readCsvInWorker>();
vi.mock('@/main/lib/csvWorker', () => ({
    readCsvInWorker: (...a: Parameters<typeof readCsvInWorker>): unknown => readCsvInWorker(...a),
}));

const writeFileSync = vi.fn();
const renameSync = vi.fn();
const unlinkSync = vi.fn();
const closeSync = vi.fn();
const opendirSync = vi.fn();
const fsMock = {
    opendirSync: (...a: unknown[]): unknown => opendirSync(...a),
    writeFileSync: (...a: unknown[]): unknown => writeFileSync(...a),
    renameSync: (...a: unknown[]): unknown => renameSync(...a),
    unlinkSync: (...a: unknown[]): unknown => unlinkSync(...a),
};

vi.mock('fs', () => ({ ...fsMock, default: fsMock }));

const { readCsv } = await import('@/main/lib/csv');
const { register } = await import('@/main/services/file');
const electron = await import('electron');

describe('file service', () => {
    let handlers: Map<string, Handler>;
    let windows: BrowserWindow[];

    function call(channel: string, ...args: unknown[]): Promise<unknown> {
        return Promise.resolve(handlers.get(channel)?.(null, ...args));
    }

    beforeEach(() => {
        const mocks = [
            showSaveDialog,
            showOpenDialog,
            showMessageBox,
            writeFileSync,
            renameSync,
            unlinkSync,
            opendirSync,
            closeSync,
            readFile,
            stat,
            warn,
        ];
        for (const fn of mocks) fn.mockReset();
        opendirSync.mockReturnValue({ closeSync });
        handlers = new Map();
        windows = [new electron.BrowserWindow()];
        const ipc: IpcMain = {
            handle(channel, fn) {
                handlers.set(channel, fn);
            },
            on: vi.fn(),
        };
        register(ipc, () => windows);
    });

    it('registers every documented channel', () => {
        expect([...handlers.keys()]).toEqual([
            'dialog:save',
            'dialog:open',
            'dialog:confirm',
            'file:write',
            'file:read',
            'file:importCsv',
            'file:readCsv',
        ]);
    });

    describe('dialog:save', () => {
        it('offers a default filename when given none', async () => {
            showSaveDialog.mockResolvedValue({ canceled: false, filePath: '/tmp/a.slate' });
            await call('dialog:save', undefined);
            expect(showSaveDialog).toHaveBeenCalledWith(
                windows[0],
                expect.objectContaining({ defaultPath: 'Untitled.slate' }),
            );
        });

        it('uses the path it was given', async () => {
            showSaveDialog.mockResolvedValue({ canceled: false, filePath: '/tmp/a.slate' });
            await call('dialog:save', '/tmp/existing.slate');
            expect(showSaveDialog).toHaveBeenCalledWith(
                windows[0],
                expect.objectContaining({ defaultPath: '/tmp/existing.slate' }),
            );
        });

        it('offers only .slate files, the one kind Slate saves', async () => {
            showSaveDialog.mockResolvedValue({ canceled: true });
            await call('dialog:save', undefined);
            expect(showSaveDialog.mock.calls[0]?.[1]).toMatchObject({
                filters: [{ name: 'Slate Spreadsheet', extensions: ['slate'] }],
            });
        });

        it('reports cancelled when no window is open', async () => {
            windows = [];
            await expect(call('dialog:save', undefined)).resolves.toEqual({ canceled: true });
            expect(showSaveDialog).not.toHaveBeenCalled();
        });

        it('reports cancelled when the argument is the wrong shape', async () => {
            await expect(call('dialog:save', 42)).resolves.toEqual({ canceled: true });
        });

        it('reports cancelled when the dialog itself throws', async () => {
            showSaveDialog.mockRejectedValue(new Error('no display'));
            await expect(call('dialog:save', undefined)).resolves.toEqual({ canceled: true });
        });
    });

    describe('dialog:open', () => {
        it('returns what the dialog gave back', async () => {
            showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/tmp/a.slate'] });
            await expect(call('dialog:open')).resolves.toEqual({ canceled: false, filePaths: ['/tmp/a.slate'] });
        });

        it('offers .slate and CSV files together by default, and nothing Slate cannot open', async () => {
            showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
            await call('dialog:open');
            expect(showOpenDialog.mock.calls[0]?.[1]).toMatchObject({
                filters: [
                    { name: 'Spreadsheets', extensions: ['slate', 'csv', 'tsv', 'txt'] },
                    { name: 'Slate Spreadsheet', extensions: ['slate'] },
                    { name: 'CSV', extensions: ['csv', 'tsv', 'txt'] },
                ],
            });
        });

        it('reports cancelled with no window', async () => {
            windows = [];
            await expect(call('dialog:open')).resolves.toEqual({ canceled: true, filePaths: [] });
        });

        it('reports cancelled when the dialog throws', async () => {
            showOpenDialog.mockRejectedValue(new Error('no display'));
            await expect(call('dialog:open')).resolves.toEqual({ canceled: true, filePaths: [] });
        });
    });

    describe('dialog:confirm', () => {
        const options = { message: 'Delete canvas "A"?', detail: 'This cannot be undone.', confirmLabel: 'Delete' };

        it('asks with the confirm label first and Cancel as the default', async () => {
            showMessageBox.mockResolvedValue({ response: 0 });
            await call('dialog:confirm', options);
            expect(showMessageBox).toHaveBeenCalledWith(
                windows[0],
                expect.objectContaining({
                    message: options.message,
                    detail: options.detail,
                    buttons: ['Delete', 'Cancel'],
                    defaultId: 1,
                    cancelId: 1,
                }),
            );
        });

        it('answers true only for the confirm button', async () => {
            showMessageBox.mockResolvedValue({ response: 0 });
            await expect(call('dialog:confirm', options)).resolves.toBe(true);
            showMessageBox.mockResolvedValue({ response: 1 });
            await expect(call('dialog:confirm', options)).resolves.toBe(false);
        });

        it('leaves out a detail it was not given', async () => {
            showMessageBox.mockResolvedValue({ response: 0 });
            await call('dialog:confirm', { message: 'Sure?', confirmLabel: 'Yes' });
            expect(showMessageBox).toHaveBeenCalledWith(windows[0], expect.not.objectContaining({ detail: undefined }));
        });

        it('answers false without asking when the argument is the wrong shape', async () => {
            await expect(call('dialog:confirm', { message: '' })).resolves.toBe(false);
            expect(showMessageBox).not.toHaveBeenCalled();
        });

        it('answers false with no window', async () => {
            windows = [];
            await expect(call('dialog:confirm', options)).resolves.toBe(false);
            expect(showMessageBox).not.toHaveBeenCalled();
        });

        it('answers false when the dialog throws', async () => {
            showMessageBox.mockRejectedValue(new Error('no display'));
            await expect(call('dialog:confirm', options)).resolves.toBe(false);
        });
    });

    describe('file:write', () => {
        it('writes to a temp file and renames it into place', async () => {
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({ success: true });
            expect(writeFileSync).toHaveBeenCalledWith('/tmp/a.slate.tmp', '{}', 'utf8');
            expect(renameSync).toHaveBeenCalledWith('/tmp/a.slate.tmp', '/tmp/a.slate');
        });

        it('never touches the real file when the write fails, and answers with a code', async () => {
            writeFileSync.mockImplementation(() => {
                throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({
                success: false,
                error: 'DISK_FULL',
            });
            expect(renameSync).not.toHaveBeenCalled();
            expect(unlinkSync).toHaveBeenCalledWith('/tmp/a.slate.tmp');
        });

        it('writes in place without a temp file when macOS refuses to list the folder', async () => {
            opendirSync.mockImplementation(() => {
                throw Object.assign(new Error('EPERM: operation not permitted, opendir'), { code: 'EPERM' });
            });
            await expect(call('file:write', '/Users/me/Desktop/a.slate', '{}')).resolves.toEqual({ success: true });
            expect(opendirSync).toHaveBeenCalledWith('/Users/me/Desktop');
            expect(writeFileSync).toHaveBeenCalledTimes(1);
            expect(writeFileSync).toHaveBeenCalledWith('/Users/me/Desktop/a.slate', '{}', 'utf8');
            expect(renameSync).not.toHaveBeenCalled();
        });

        it('closes the folder it checked before writing the temp file', async () => {
            await call('file:write', '/tmp/a.slate', '{}');
            expect(closeSync).toHaveBeenCalledTimes(1);
            expect(writeFileSync).toHaveBeenCalledWith('/tmp/a.slate.tmp', '{}', 'utf8');
        });

        it('leaves other folder errors to the write itself to report', async () => {
            opendirSync.mockImplementation(() => {
                throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
            });
            writeFileSync.mockImplementation(() => {
                throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' });
            });
            await expect(call('file:write', '/gone/a.slate', '{}')).resolves.toMatchObject({ success: false });
            expect(writeFileSync).toHaveBeenCalledWith('/gone/a.slate.tmp', '{}', 'utf8');
        });

        it('logs a temp file it could not remove', async () => {
            renameSync.mockImplementation(() => {
                throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
            });
            unlinkSync.mockImplementation(() => {
                throw Object.assign(new Error('EPERM: operation not permitted, unlink'), { code: 'EPERM' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({ success: true });
            expect(warn).toHaveBeenCalledWith(
                'Could not remove temp file',
                { tmpPath: '/tmp/a.slate.tmp' },
                expect.objectContaining({ code: 'EPERM' }),
            );
        });

        it('writes in place when the folder refuses the temp file but the file itself is allowed', async () => {
            renameSync.mockImplementation(() => {
                throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({ success: true });
            expect(unlinkSync).toHaveBeenCalledWith('/tmp/a.slate.tmp');
            expect(writeFileSync).toHaveBeenLastCalledWith('/tmp/a.slate', '{}', 'utf8');
        });

        it('writes in place when a leftover temp file cannot be opened', async () => {
            writeFileSync.mockImplementationOnce(() => {
                throw Object.assign(new Error('EPERM: operation not permitted, open'), { code: 'EPERM' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({ success: true });
            expect(renameSync).not.toHaveBeenCalled();
            expect(writeFileSync).toHaveBeenLastCalledWith('/tmp/a.slate', '{}', 'utf8');
        });

        it('reports access denied when the file itself is refused too', async () => {
            writeFileSync.mockImplementation(() => {
                throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({
                success: false,
                error: 'ACCESS_DENIED',
            });
            expect(writeFileSync).toHaveBeenCalledTimes(2);
        });

        it('does not fall back to writing in place for failures other than permission', async () => {
            writeFileSync.mockImplementation(() => {
                throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' });
            });
            await call('file:write', '/tmp/a.slate', '{}');
            expect(writeFileSync).toHaveBeenCalledTimes(1);
        });

        it('survives the temp file already being gone', async () => {
            writeFileSync.mockImplementation(() => {
                throw new Error('disk full');
            });
            unlinkSync.mockImplementation(() => {
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toMatchObject({ success: false });
            expect(warn).not.toHaveBeenCalledWith('Could not remove temp file', expect.anything(), expect.anything());
        });

        it('rejects arguments of the wrong shape', async () => {
            await expect(call('file:write', 42, '{}')).resolves.toEqual({ success: false, error: 'INVALID_ARGUMENTS' });
            expect(writeFileSync).not.toHaveBeenCalled();
        });

        it('reports a non-Error throw', async () => {
            writeFileSync.mockImplementation(() => {
                // eslint-disable-next-line @typescript-eslint/only-throw-error -- the point is a throw that is not an Error, which is what the handler has to survive.
                throw 'nope';
            });
            await expect(call('file:write', '/tmp/a.slate', '{}')).resolves.toEqual({
                success: false,
                error: 'UNKNOWN',
            });
        });
    });

    describe('file:read', () => {
        it('returns the file contents', async () => {
            readFile.mockResolvedValue('{"version":"2.0"}');
            await expect(call('file:read', '/tmp/a.slate')).resolves.toEqual({
                success: true,
                content: '{"version":"2.0"}',
            });
        });

        it('reports a read failure as a code, keeping the path out of the reply', async () => {
            readFile.mockRejectedValue(
                Object.assign(new Error("ENOENT: no such file, open '/tmp/a.slate'"), { code: 'ENOENT' }),
            );
            await expect(call('file:read', '/tmp/a.slate')).resolves.toEqual({ success: false, error: 'NOT_FOUND' });
        });

        it('reports a non-Error throw', async () => {
            readFile.mockRejectedValue('nope');
            await expect(call('file:read', '/tmp/a.slate')).resolves.toEqual({ success: false, error: 'UNKNOWN' });
        });

        it('rejects a path of the wrong shape', async () => {
            await expect(call('file:read', null)).resolves.toEqual({ success: false, error: 'INVALID_ARGUMENTS' });
            expect(readFile).not.toHaveBeenCalled();
        });
    });

    describe('file:importCsv', () => {
        beforeEach(() => {
            showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/tmp/Sales Q1.csv'] });
            stat.mockResolvedValue({ size: 100 });
            readCsvInWorker.mockReset();
            readCsvInWorker.mockImplementation((bytes) => Promise.resolve(readCsv(bytes)));
        });

        it('answers with the rows, named after the file without its extension', async () => {
            readFile.mockResolvedValue(Buffer.from('Region,Total\nNorth,10\n'));
            await expect(call('file:importCsv')).resolves.toEqual({
                success: true,
                imported: {
                    name: 'Sales Q1',
                    rows: [
                        ['Region', 'Total'],
                        ['North', '10'],
                    ],
                    decimalMark: '.',
                },
            });
            expect(readFile).toHaveBeenCalledWith('/tmp/Sales Q1.csv');
        });

        it('offers only the files it imports', async () => {
            readFile.mockResolvedValue(Buffer.from('a,b\n'));
            await call('file:importCsv');
            expect(showOpenDialog.mock.calls[0]?.[1]).toMatchObject({
                filters: [{ name: 'CSV', extensions: ['csv', 'tsv', 'txt'] }],
            });
        });

        it('refuses a file of another kind, typed into the dialog, without reading it', async () => {
            showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/tmp/export.dat'] });
            await expect(call('file:importCsv')).resolves.toEqual({ success: false, error: 'INVALID_ARGUMENTS' });
            expect(stat).not.toHaveBeenCalled();
            expect(readFile).not.toHaveBeenCalled();
        });

        it('answers with nothing when the dialog is dismissed', async () => {
            showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
            await expect(call('file:importCsv')).resolves.toEqual({ success: true, imported: null });
            expect(readFile).not.toHaveBeenCalled();
        });

        it('answers with nothing when there is no window to attach the dialog to', async () => {
            windows = [];
            await expect(call('file:importCsv')).resolves.toEqual({ success: true, imported: null });
            expect(showOpenDialog).not.toHaveBeenCalled();
        });

        it('refuses a file over the size limit without reading it', async () => {
            stat.mockResolvedValue({ size: MAX_IMPORT_BYTES + 1 });
            await expect(call('file:importCsv')).resolves.toEqual({ success: false, error: 'TOO_LARGE' });
            expect(readFile).not.toHaveBeenCalled();
        });

        it('passes on what the parser refused', async () => {
            readFile.mockResolvedValue(Buffer.from('"never closed\n'));
            await expect(call('file:importCsv')).resolves.toEqual({ success: false, error: 'MALFORMED' });
        });

        it('reports a worker that failed as a code', async () => {
            readFile.mockResolvedValue(Buffer.from('a,b\n'));
            readCsvInWorker.mockRejectedValue(new Error('The CSV worker exited with code 1 before replying'));
            await expect(call('file:importCsv')).resolves.toEqual({ success: false, error: 'UNKNOWN' });
            expect(warn).toHaveBeenCalled();
        });

        it('reports a read failure as a code, keeping the path out of the reply', async () => {
            readFile.mockRejectedValue(
                Object.assign(new Error("EACCES: permission denied, open '/tmp/Sales Q1.csv'"), { code: 'EACCES' }),
            );
            await expect(call('file:importCsv')).resolves.toEqual({ success: false, error: 'ACCESS_DENIED' });
        });
    });

    describe('file:readCsv', () => {
        beforeEach(() => {
            stat.mockResolvedValue({ size: 100 });
            readCsvInWorker.mockReset();
            readCsvInWorker.mockImplementation((bytes) => Promise.resolve(readCsv(bytes)));
        });

        it('answers with the rows of the file it was named, named after it', async () => {
            readFile.mockResolvedValue(Buffer.from('Region\tTotal\nNorth\t10\n'));
            await expect(call('file:readCsv', '/tmp/Sales Q1.TSV')).resolves.toEqual({
                success: true,
                imported: {
                    name: 'Sales Q1',
                    rows: [
                        ['Region', 'Total'],
                        ['North', '10'],
                    ],
                    decimalMark: null,
                },
            });
            expect(readFile).toHaveBeenCalledWith('/tmp/Sales Q1.TSV');
        });

        it.each([
            ['not a string', 42],
            ['a .slate file', '/tmp/a.slate'],
            ['a file with another extension', '/tmp/notes.md'],
            ['a traversal segment', '/tmp/../etc/data.csv'],
        ])('refuses %s without touching the disk', async (_case, filePath) => {
            await expect(call('file:readCsv', filePath)).resolves.toEqual({
                success: false,
                error: 'INVALID_ARGUMENTS',
            });
            expect(stat).not.toHaveBeenCalled();
            expect(readFile).not.toHaveBeenCalled();
        });

        it('refuses a file over the size limit without reading it', async () => {
            stat.mockResolvedValue({ size: MAX_IMPORT_BYTES + 1 });
            await expect(call('file:readCsv', '/tmp/big.csv')).resolves.toEqual({ success: false, error: 'TOO_LARGE' });
            expect(readFile).not.toHaveBeenCalled();
        });

        it('reports a missing file as a code, keeping the path out of the reply', async () => {
            stat.mockRejectedValue(
                Object.assign(new Error("ENOENT: no such file, stat '/tmp/gone.csv'"), { code: 'ENOENT' }),
            );
            await expect(call('file:readCsv', '/tmp/gone.csv')).resolves.toEqual({
                success: false,
                error: 'NOT_FOUND',
            });
        });
    });
});
