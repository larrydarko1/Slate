import { assert, describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';

import { notify } from '@/renderer/composables/ui/useNotifications';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import { MAX_IMPORT_BYTES, MAX_IMPORT_CELLS } from '@/schemas/csv';
import { FileWriteArgsSchema, MAX_SLATE_CHARS } from '@/schemas/file';
import { stubElectronApi as stubApi } from '@test-utils';

// The bridge is the whole external surface of this module, so it is stubbed rather
// than mocked at the import boundary: every path here is "what did the composable
// ask Electron to do, and what did it do with the answer".

const JOBS_CSV = { name: 'Jobs', rows: [['Company'], ['Klarna']], decimalMark: '.' } as const;

const JOBS_FILE = JSON.stringify({
    version: '2.0',
    canvases: [
        {
            id: 'c1',
            name: 'Canvas 1',
            tables: [{ id: 't1', name: 'Jobs', columns: [{ id: 'a', width: 120 }], rows: [[{ value: 'Klarna' }]] }],
        },
    ],
    activeCanvasId: 'c1',
});

describe('fileOps', () => {
    let ss: SpreadsheetState;
    // Held rather than re-read off `notify`: the spy is what the cases actually mean.
    let notifyError: MockInstance<typeof notify.error>;

    beforeEach(() => {
        ss = useSpreadsheet();
        notifyError = vi.spyOn(notify, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        delete window.electronAPI;
        vi.restoreAllMocks();
    });

    describe('saving', () => {
        it('asks for a path the first time, then writes', async () => {
            const api = stubApi();
            expect(await ss.saveFile()).toBe(true);
            expect(api.showSaveDialog).toHaveBeenCalled();
            expect(api.writeFile).toHaveBeenCalledWith('/tmp/book.slate', expect.stringContaining('"version": "2.0"'));
        });

        it('clears the dirty flag once saved', async () => {
            stubApi();
            ss.addTable();
            expect(ss.isDirty.value).toBe(true);
            await ss.saveFile();
            expect(ss.isDirty.value).toBe(false);
        });

        it('reuses the remembered path on the next save', async () => {
            const api = stubApi();
            await ss.saveFile();
            vi.mocked(api.showSaveDialog).mockClear();
            await ss.saveFile();
            expect(api.showSaveDialog).not.toHaveBeenCalled();
        });

        it('writes to an explicit path without asking', async () => {
            const api = stubApi();
            await ss.saveFile('/tmp/other.slate');
            expect(api.showSaveDialog).not.toHaveBeenCalled();
            expect(api.writeFile).toHaveBeenCalledWith('/tmp/other.slate', expect.any(String));
        });

        it('asks where to save-as even once a path is remembered, starting from that path', async () => {
            const api = stubApi();
            await ss.saveFile();
            vi.mocked(api.showSaveDialog).mockResolvedValue({ canceled: false, filePath: '/tmp/copy.slate' });
            expect(await ss.saveAsFile()).toBe(true);
            expect(api.showSaveDialog).toHaveBeenLastCalledWith('/tmp/book.slate');
            expect(api.writeFile).toHaveBeenLastCalledWith('/tmp/copy.slate', expect.any(String));
            expect(api.writeFile).toHaveBeenCalledTimes(2);
        });

        it('carries on in the copy after save-as', async () => {
            const api = stubApi();
            await ss.saveFile();
            vi.mocked(api.showSaveDialog).mockResolvedValue({ canceled: false, filePath: '/tmp/copy.slate' });
            await ss.saveAsFile();
            await ss.saveFile();
            expect(ss.currentFilePath.value).toBe('/tmp/copy.slate');
            expect(api.writeFile).toHaveBeenLastCalledWith('/tmp/copy.slate', expect.any(String));
        });

        it('leaves the open file alone when save-as is cancelled', async () => {
            const api = stubApi();
            await ss.saveFile();
            ss.addTable();
            vi.mocked(api.showSaveDialog).mockResolvedValue({ canceled: true });
            expect(await ss.saveAsFile()).toBe(false);
            expect(api.writeFile).toHaveBeenCalledTimes(1);
            expect(ss.currentFilePath.value).toBe('/tmp/book.slate');
            expect(ss.isDirty.value).toBe(true);
        });

        it('asks for save-as before anything has been saved, with no starting path', async () => {
            const api = stubApi();
            expect(await ss.saveAsFile()).toBe(true);
            expect(api.showSaveDialog).toHaveBeenCalledWith(undefined);
        });

        it('refuses save-as outside Electron', async () => {
            delete window.electronAPI;
            expect(await ss.saveAsFile()).toBe(false);
            expect(notifyError).toHaveBeenCalledWith('Opening and saving files needs the desktop app.');
        });

        it('gives up when the dialog is cancelled', async () => {
            const api = stubApi({
                showSaveDialog: vi.fn().mockResolvedValue({ canceled: true }),
            });
            expect(await ss.saveFile()).toBe(false);
            expect(api.writeFile).not.toHaveBeenCalled();
        });

        it('tells the user why a write failed, in words rather than the code', async () => {
            stubApi({ writeFile: vi.fn().mockResolvedValue({ success: false, error: 'DISK_FULL' }) });
            expect(await ss.saveFile()).toBe(false);
            expect(notifyError).toHaveBeenCalledWith('The file could not be saved. There is not enough disk space.');
        });

        it('says a workbook is too large to save, and keeps it unsaved', async () => {
            // Backslashes double when written as JSON, so this table outgrows the cap
            const api = stubApi({
                importCsv: vi.fn().mockResolvedValue({
                    success: true,
                    imported: { name: 'Paths', rows: [['\\'.repeat(MAX_SLATE_CHARS / 2 + 1)]], decimalMark: '.' },
                }),
            });
            await ss.importCsv();
            expect(await ss.saveFile('/tmp/book.slate')).toBe(false);
            expect(api.writeFile).not.toHaveBeenCalled();
            expect(notifyError).toHaveBeenCalledWith(
                'The file could not be saved. Slate saves files of up to 50 MB; delete some rows or tables, then save again.',
            );
            expect(ss.isDirty.value).toBe(true);
        });

        it('refuses outside Electron', async () => {
            delete window.electronAPI;
            expect(await ss.saveFile()).toBe(false);
            expect(notifyError).toHaveBeenCalledWith('Opening and saving files needs the desktop app.');
        });
    });

    describe('opening', () => {
        it('round-trips a saved workbook', async () => {
            const api = stubApi();
            ss.addTable();
            const id = ss.tables.value[0]!.id;
            ss.setCellValue(id, 0, 0, '5');
            ss.setCellValue(id, 1, 0, '=A1*3');
            await ss.saveFile();
            const written = vi.mocked(api.writeFile).mock.calls[0]![1];

            const reopened = useSpreadsheet();
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: written }) });
            expect(await reopened.loadFileFromPath('/tmp/book.slate')).toBe(true);
            const newId = reopened.tables.value[0]!.id;
            expect(reopened.getDisplayValue(newId, 0, 0)).toBe('5');
            expect(reopened.getDisplayValue(newId, 1, 0)).toBe('15');
        });

        it('opens through the dialog', async () => {
            const api = stubApi({
                readFile: vi.fn().mockResolvedValue({
                    success: true,
                    content: JSON.stringify({ version: '2.0', canvases: [], activeCanvasId: 'x' }),
                }),
            });
            await ss.openFile();
            expect(api.showOpenDialog).toHaveBeenCalled();
            expect(api.readFile).toHaveBeenCalledWith('/tmp/book.slate');
        });

        it('gives up when the open dialog is cancelled', async () => {
            const api = stubApi({
                showOpenDialog: vi.fn().mockResolvedValue({ canceled: true, filePaths: [] }),
            });
            expect(await ss.openFile()).toBe(false);
            expect(api.readFile).not.toHaveBeenCalled();
        });

        it('asks before throwing away unsaved changes, and keeps them when told no', async () => {
            const api = stubApi({ showConfirmDialog: vi.fn().mockResolvedValue(false) });
            ss.addTable();
            expect(await ss.loadFileFromPath('/tmp/Q1 book.slate')).toBe(false);
            expect(api.showConfirmDialog).toHaveBeenCalledWith({
                message: 'Open "Q1 book.slate"?',
                detail: 'Your unsaved changes will be lost.',
                confirmLabel: 'Open Without Saving',
            });
            expect(api.readFile).not.toHaveBeenCalled();
            expect(ss.tables.value).toHaveLength(1);
            expect(ss.isDirty.value).toBe(true);
        });

        it('opens once the user agrees to lose the changes', async () => {
            const api = stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: JOBS_FILE }) });
            ss.addTable();
            expect(await ss.loadFileFromPath('C:\\Data\\book.slate')).toBe(true);
            expect(vi.mocked(api.showConfirmDialog).mock.calls[0]![0].message).toBe('Open "book.slate"?');
            expect(ss.tables.value.map((t) => t.name)).toEqual(['Jobs']);
        });

        it('opens without asking when nothing is unsaved', async () => {
            const api = stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: JOBS_FILE }) });
            expect(await ss.loadFileFromPath('/tmp/book.slate')).toBe(true);
            expect(api.showConfirmDialog).not.toHaveBeenCalled();
        });

        it('tells the user why a read failed', async () => {
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }) });
            expect(await ss.loadFileFromPath('/tmp/x.slate')).toBe(false);
            expect(notifyError).toHaveBeenCalledWith('The file could not be opened. The file could not be found.');
        });

        it('falls back to the generic reason when the reply carries no code', async () => {
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: false }) });
            expect(await ss.loadFileFromPath('/tmp/x.slate')).toBe(false);
            expect(notifyError).toHaveBeenCalledWith(expect.stringContaining('The log has the details.'));
        });

        it('reports unparseable content', async () => {
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: 'not json' }) });
            expect(await ss.loadFileFromPath('/tmp/x.slate')).toBe(false);
            expect(window.electronAPI?.log.error).toHaveBeenCalledWith('Failed to load file', expect.any(Object));
            expect(notifyError).toHaveBeenCalledWith(expect.stringContaining('not a Slate spreadsheet'));
        });

        it.each([
            ['an empty object', {}],
            ['a v2 file with no canvases', { version: '2.0', canvases: [] }],
            ['a cell of the wrong type', { tables: [{ id: 't', name: 'T', columns: [], rows: [[{ value: {} }]] }] }],
        ])('refuses %s and keeps the open workbook', async (_label, content) => {
            const before = ss.canvases.value;
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: JSON.stringify(content) }) });
            expect(await ss.loadFileFromPath('/tmp/x.slate')).toBe(false);
            expect(ss.canvases.value).toBe(before);
            expect(ss.currentFilePath.value).toBeNull();
        });

        it('refuses outside Electron', async () => {
            delete window.electronAPI;
            expect(await ss.loadFileFromPath('/tmp/x.slate')).toBe(false);
            expect(await ss.openFile()).toBe(false);
        });

        // An undo that walked back past the open replaced the whole file with the
        // workbook that was on screen before it, often the blank startup table.
        it('cannot undo back past the file it opened', async () => {
            ss.addTable();
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: JOBS_FILE }) });
            await ss.loadFileFromPath('/tmp/jobs.slate');
            expect(ss.canUndo.value).toBe(false);

            ss.setCellValue('t1', 0, 0, 'Spotify');
            ss.undo();
            ss.undo();
            expect(ss.getDisplayValue('t1', 0, 0)).toBe('Klarna');
        });

        it('keeps the undo history of the workbook a refused file leaves open', async () => {
            ss.addTable();
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: 'not json' }) });
            await ss.loadFileFromPath('/tmp/x.slate');
            expect(ss.canUndo.value).toBe(true);
        });

        it('cannot redo the workbook it replaced', async () => {
            ss.addTable();
            ss.undo();
            stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content: JOBS_FILE }) });
            await ss.loadFileFromPath('/tmp/jobs.slate');
            expect(ss.canRedo.value).toBe(false);

            ss.redo();
            expect(ss.getDisplayValue('t1', 0, 0)).toBe('Klarna');
        });

        describe('a file saved with its tables out of view', () => {
            const VIEWPORT = { width: 1000, height: 800 };
            const TABLE = { left: 100, top: 50, width: 200, height: 100 };

            function fileViewedFrom(canvasOffset: { x: number; y: number }): string {
                return JSON.stringify({
                    version: '2.0',
                    canvases: [
                        {
                            id: 'c1',
                            name: 'Canvas 1',
                            tables: [{ id: 't1', name: 'Jobs', x: 100, y: 50, columns: [], rows: [] }],
                            canvasOffset,
                            canvasZoom: 0.76,
                        },
                    ],
                    activeCanvasId: 'c1',
                });
            }

            beforeEach(() => {
                ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            });

            it('opens with them in view', async () => {
                const content = fileViewedFrom({ x: 3648.28, y: -869.48 });
                stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content }) });
                expect(await ss.loadFileFromPath('/tmp/jobs.slate')).toBe(true);
                expect(ss.canvasOffset.value).toStrictEqual({ x: 300, y: 300 });
                expect(ss.canvasZoom.value).toBe(1);
                expect(ss.isDirty.value).toBe(false);
            });

            it('opens a file whose view shows them exactly as it was saved', async () => {
                const content = fileViewedFrom({ x: 20, y: 10 });
                stubApi({ readFile: vi.fn().mockResolvedValue({ success: true, content }) });
                await ss.loadFileFromPath('/tmp/jobs.slate');
                expect(ss.canvasOffset.value).toStrictEqual({ x: 20, y: 10 });
                expect(ss.canvasZoom.value).toBe(0.76);
            });
        });
    });

    describe('opening a CSV', () => {
        it('opens it as a new, unsaved document holding one table', async () => {
            const api = stubApi({ readCsv: vi.fn().mockResolvedValue({ success: true, imported: JOBS_CSV }) });
            ss.addTable();
            expect(await ss.loadFileFromPath('/data/jobs.csv')).toBe(true);
            expect(api.readCsv).toHaveBeenCalledWith('/data/jobs.csv');
            expect(api.readFile).not.toHaveBeenCalled();
            expect(ss.canvases.value).toHaveLength(1);
            expect(ss.tables.value.map((t) => t.name)).toEqual(['Jobs']);
            expect(ss.currentFilePath.value).toBeNull();
            expect(ss.isDirty.value).toBe(true);
            expect(ss.canUndo.value).toBe(false);
        });

        it('opens one the dialog picked', async () => {
            const api = stubApi({
                showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: ['/data/JOBS.TSV'] }),
                readCsv: vi.fn().mockResolvedValue({ success: true, imported: JOBS_CSV }),
            });
            expect(await ss.openFile()).toBe(true);
            expect(api.readCsv).toHaveBeenCalledWith('/data/JOBS.TSV');
        });

        it('offers to save it beside the CSV as a .slate, never over it', async () => {
            const api = stubApi({ readCsv: vi.fn().mockResolvedValue({ success: true, imported: JOBS_CSV }) });
            await ss.loadFileFromPath('/data/jobs.2026.csv');
            await ss.saveFile();
            expect(api.showSaveDialog).toHaveBeenCalledWith('/data/jobs.2026.slate');
            expect(api.writeFile).toHaveBeenCalledWith('/tmp/book.slate', expect.any(String));
        });

        it('offers the same place to Save As', async () => {
            const api = stubApi({ readCsv: vi.fn().mockResolvedValue({ success: true, imported: JOBS_CSV }) });
            await ss.loadFileFromPath('/data/jobs.csv');
            await ss.saveAsFile();
            expect(api.showSaveDialog).toHaveBeenCalledWith('/data/jobs.slate');
        });

        it('forgets that place once a new document starts', async () => {
            const api = stubApi({ readCsv: vi.fn().mockResolvedValue({ success: true, imported: JOBS_CSV }) });
            await ss.loadFileFromPath('/data/jobs.csv');
            ss.newFile();
            await ss.saveFile();
            expect(api.showSaveDialog).toHaveBeenCalledWith(undefined);
        });

        it('asks before it replaces unsaved changes, like any other file', async () => {
            const api = stubApi({
                showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: ['/data/jobs.csv'] }),
                showConfirmDialog: vi.fn().mockResolvedValue(false),
            });
            ss.addTable();
            expect(await ss.openFile()).toBe(false);
            expect(api.readCsv).not.toHaveBeenCalled();
            expect(ss.tables.value).toHaveLength(1);
        });

        it('says why it could not be opened, and keeps the document that was open', async () => {
            stubApi({ readCsv: vi.fn().mockResolvedValue({ success: false, error: 'MALFORMED' }) });
            ss.addTable();
            expect(await ss.loadFileFromPath('/data/broken.csv')).toBe(false);
            expect(notifyError).toHaveBeenCalledWith(
                'The file could not be opened. It has a quoted field that is never closed.',
            );
            expect(ss.tables.value).toHaveLength(1);
        });
    });

    describe('migrating older files', () => {
        async function load(content: unknown): Promise<boolean> {
            stubApi({
                readFile: vi.fn().mockResolvedValue({ success: true, content: JSON.stringify(content) }),
            });
            return await ss.loadFileFromPath('/tmp/x.slate');
        }

        it('reads a v1 single-canvas file', async () => {
            await load({
                tables: [
                    {
                        id: 't1',
                        name: 'Old',
                        x: 0,
                        y: 0,
                        zIndex: 3,
                        columns: [{ id: 'c1', width: 120 }],
                        rows: [[{ value: 'hello' }]],
                        headerRows: 1,
                    },
                ],
                canvasOffset: { x: 10, y: 20 },
            });
            expect(ss.canvases.value).toHaveLength(1);
            expect(ss.tables.value[0]!.name).toBe('Old');
            expect(ss.canvasOffset.value).toEqual({ x: 10, y: 20 });
        });

        it('infers a missing cellType from the value', async () => {
            await load({
                tables: [
                    {
                        id: 't1',
                        name: 'Old',
                        x: 0,
                        y: 0,
                        zIndex: 1,
                        columns: [
                            { id: 'c1', width: 120 },
                            { id: 'c2', width: 120 },
                            { id: 'c3', width: 120 },
                            { id: 'c4', width: 120 },
                        ],
                        rows: [[{ value: 5 }, { value: 1.5 }, { value: true }, { value: null }]],
                        headerRows: 1,
                    },
                ],
            });
            const id = ss.tables.value[0]!.id;
            expect(ss.getCellType(id, 0, 0)).toBe('integer');
            expect(ss.getCellType(id, 1, 0)).toBe('float');
            expect(ss.getCellType(id, 2, 0)).toBe('boolean');
            expect(ss.getCellType(id, 3, 0)).toBe('empty');
        });

        it('rewrites an old chart data source into refs', async () => {
            await load({
                version: '2.0',
                activeCanvasId: 'cv1',
                canvases: [
                    {
                        id: 'cv1',
                        name: 'Canvas 1',
                        tables: [
                            {
                                id: 't1',
                                name: 'Data',
                                x: 0,
                                y: 0,
                                zIndex: 1,
                                columns: [
                                    { id: 'c1', width: 120 },
                                    { id: 'c2', width: 120 },
                                ],
                                rows: [
                                    [{ value: 'a' }, { value: 1 }],
                                    [{ value: 'b' }, { value: 2 }],
                                ],
                                headerRows: 1,
                            },
                        ],
                        textBoxes: [],
                        charts: [
                            { id: 'ch1', dataSource: { tableId: 't1', labelCol: 0, valueCols: [1], useHeader: true } },
                        ],
                    },
                ],
            });
            const ds = ss.charts.value[0]!.dataSource;
            expect(ds?.labelRef?.refString).toBe('Data::A1:A2');
            expect(ds?.seriesRefs[0]!.refString).toBe('Data::B1:B2');
        });

        it('drops a chart data source pointing at a table that is gone', async () => {
            await load({
                version: '2.0',
                activeCanvasId: 'cv1',
                canvases: [
                    {
                        id: 'cv1',
                        name: 'Canvas 1',
                        tables: [],
                        textBoxes: [],
                        charts: [{ id: 'ch1', dataSource: { tableId: 'missing', labelCol: 0, valueCols: [1] } }],
                    },
                ],
            });
            expect(ss.charts.value[0]!.dataSource).toBeNull();
        });

        it('leaves a chart already in the new format alone', async () => {
            await load({
                version: '2.0',
                activeCanvasId: 'cv1',
                canvases: [
                    {
                        id: 'cv1',
                        name: 'Canvas 1',
                        tables: [],
                        textBoxes: [],
                        charts: [
                            {
                                id: 'ch1',
                                dataSource: { labelRef: { refString: 'X::A1' }, seriesRefs: [], useHeader: false },
                            },
                        ],
                    },
                ],
            });
            expect(ss.charts.value[0]!.dataSource?.labelRef?.refString).toBe('X::A1');
        });
    });

    describe('importing a CSV', () => {
        it('adds the picked file as a table', async () => {
            stubApi({
                importCsv: vi.fn().mockResolvedValue({
                    success: true,
                    imported: { name: 'Jobs', rows: [['Company'], ['Klarna']], decimalMark: '.' },
                }),
            });
            expect(await ss.importCsv()).toBe(true);
            expect(ss.tables.value.map((t) => t.name)).toEqual(['Jobs']);
            expect(notifyError).not.toHaveBeenCalled();
        });

        it('does nothing when the dialog is dismissed', async () => {
            stubApi();
            expect(await ss.importCsv()).toBe(false);
            expect(ss.tables.value).toHaveLength(0);
            expect(notifyError).not.toHaveBeenCalled();
        });

        it.each([
            ['TOO_LARGE', 'Slate imports CSV files of up to 250,000 cells and 20 MB.'],
            ['MALFORMED', 'It has a quoted field that is never closed.'],
            ['EMPTY', 'The file is empty.'],
            ['ACCESS_DENIED', 'Slate does not have permission to use that file.'],
        ] as const)('says why a %s file was not imported', async (error, reason) => {
            stubApi({ importCsv: vi.fn().mockResolvedValue({ success: false, error }) });
            expect(await ss.importCsv()).toBe(false);
            expect(notifyError).toHaveBeenCalledWith(`The file could not be imported. ${reason}`);
            expect(ss.tables.value).toHaveLength(0);
        });

        it('saves the largest import the limits let through', async () => {
            // Every cell as long as the byte cap allows, less one byte for its separator
            const cell = 'x'.repeat(MAX_IMPORT_BYTES / MAX_IMPORT_CELLS - 1);
            const rows = Array.from({ length: MAX_IMPORT_CELLS / 5 }, () => Array.from({ length: 5 }, () => cell));
            const api = stubApi({
                importCsv: vi
                    .fn()
                    .mockResolvedValue({ success: true, imported: { name: 'Big', rows, decimalMark: '.' } }),
            });
            expect(await ss.importCsv()).toBe(true);
            expect(await ss.saveFile('/tmp/book.slate')).toBe(true);
            const content = vi.mocked(api.writeFile).mock.calls[0]?.[1];
            assert.isString(content);
            expect(FileWriteArgsSchema.safeParse({ filePath: '/tmp/book.slate', content }).success).toBe(true);
        });

        it('needs the desktop app', async () => {
            expect(await ss.importCsv()).toBe(false);
            expect(notifyError).toHaveBeenCalledWith('Opening and saving files needs the desktop app.');
        });
    });

    describe('newFile', () => {
        it('starts over', () => {
            ss.addTable();
            ss.newFile();
            expect(ss.canvases.value).toHaveLength(1);
            expect(ss.tables.value).toHaveLength(0);
            expect(ss.activeCell.value).toBeNull();
            expect(ss.isDirty.value).toBe(false);
            expect(ss.currentFilePath.value).toBeNull();
        });

        it('cannot undo back to the workbook it replaced', async () => {
            ss.addTable();
            // Lets pushUndo's nesting guard reset, so the edit below records its own step
            await Promise.resolve();
            ss.setCellValue(ss.tables.value[0]!.id, 0, 0, 'kept');
            ss.newFile();
            expect(ss.canUndo.value).toBe(false);

            ss.undo();
            expect(ss.tables.value).toHaveLength(0);
        });
    });
});
