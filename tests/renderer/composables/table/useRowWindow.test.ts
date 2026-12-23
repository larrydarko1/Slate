import { mount, type VueWrapper } from '@vue/test-utils';
import { assert, describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
    defineComponent,
    h,
    nextTick,
    ref,
    shallowRef,
    type ComponentPublicInstance,
    type Ref,
    type ShallowRef,
    type VNodeChild,
} from 'vue';

import { useRowWindow } from '@/renderer/composables/table/useRowWindow';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';
import { rect } from '@test-utils';

type Mounted = { api: ReturnType<typeof useRowWindow>; wrapper: VueWrapper };

// Until a draw is measured: 56 px of title bar and column header, then 26 px rows
const FALLBACK_ROWS_TOP = 56;
const ROW_HEIGHT = 26;
const ROW_COUNT = 1000;
// jsdom's window
const WINDOW_HEIGHT = 768;
const VIEWPORT = { width: 800, height: 520 };

function mountWindow(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    tableEl: Readonly<ShallowRef<HTMLElement | null>> = shallowRef(null),
): Mounted {
    return mountRendering(table, ss, tableEl, () => null);
}

function mountRendering(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    tableEl: Readonly<ShallowRef<HTMLElement | null>>,
    render: (api: Mounted['api']) => VNodeChild,
): Mounted {
    let api!: ReturnType<typeof useRowWindow>;
    const wrapper = mount(
        defineComponent({
            setup() {
                api = useRowWindow(table, ss, tableEl);
                return () => render(api);
            },
        }),
    );
    return { api, wrapper };
}

/** A drawn table whose head ends `rowsTop` below its top and whose `rows` rows are `pitch` apart, at `zoom`. */
function buildTableElement(rowsTop: number, pitch: number, rows: number, zoom: number): HTMLElement {
    const root = document.createElement('div');
    root.getBoundingClientRect = () => rect({ top: 0, bottom: (rowsTop + rows * pitch) * zoom });
    const head = document.createElement('thead');
    head.getBoundingClientRect = () => rect({ top: 0, bottom: rowsTop * zoom });
    const body = document.createElement('tbody');
    for (let ri = 0; ri < rows; ri++) {
        const tr = document.createElement('tr');
        tr.dataset['row'] = String(ri);
        tr.getBoundingClientRect = () =>
            rect({ top: (rowsTop + ri * pitch) * zoom, bottom: (rowsTop + (ri + 1) * pitch) * zoom });
        body.appendChild(tr);
    }
    root.append(head, body);
    return root;
}

/**
 * Mounts the window over rows it really draws, laid out the way a browser stacks
 * them: under the head, then the top spacer, then each drawn row `heightOf(ri)` tall.
 */
function mountDrawn(table: Ref<SpreadsheetTable>, ss: SpreadsheetState, heightOf: (ri: number) => number): Mounted {
    const tableEl = shallowRef<HTMLElement | null>(null);
    return mountRendering(table, ss, tableEl, (api) =>
        h('div', { ref: tableEl }, [
            h('table', [
                h('thead', { ref: (el) => placeHead(el) }),
                h('tbody', [
                    ...(api.topSpace.value > 0 ? [h('tr', { style: { height: `${api.topSpace.value}px` } })] : []),
                    ...api.windowRows.value.map(({ ri }) =>
                        h('tr', { 'key': ri, 'data-row': ri, 'ref': (el) => placeRow(el, heightOf) }),
                    ),
                ]),
            ]),
        ]),
    );
}

function placeHead(el: Element | ComponentPublicInstance | null): void {
    if (el instanceof HTMLElement) el.getBoundingClientRect = () => rect({ top: 0, bottom: FALLBACK_ROWS_TOP });
}

function placeRow(el: Element | ComponentPublicInstance | null, heightOf: (ri: number) => number): void {
    if (!(el instanceof HTMLElement)) return;
    el.getBoundingClientRect = () => {
        let top = FALLBACK_ROWS_TOP;
        for (
            let above = el.previousElementSibling;
            above instanceof HTMLElement;
            above = above.previousElementSibling
        ) {
            top += drawnHeight(above, heightOf);
        }
        return rect({ top, bottom: top + drawnHeight(el, heightOf) });
    };
}

function drawnHeight(tr: HTMLElement, heightOf: (ri: number) => number): number {
    const ri = tr.dataset['row'];
    return ri === undefined ? Number.parseFloat(tr.style.height) : heightOf(Number(ri));
}

function firstAndLast(api: Mounted['api']): [number, number] {
    const rows = api.windowRows.value;
    const first = rows[0];
    const last = rows[rows.length - 1];
    assert.isDefined(first);
    assert.isDefined(last);
    return [first.ri, last.ri];
}

describe('useRowWindow', () => {
    let ss: SpreadsheetState;
    let table: Ref<SpreadsheetTable>;
    let id: string;
    let mounted: Mounted | null;

    beforeEach(() => {
        ss = useSpreadsheet();
        ss.addImportedTable({
            name: 'Big',
            rows: Array.from({ length: ROW_COUNT }, (_, ri) => [`r${ri}`, '']),
            decimalMark: null,
        });
        table = ref(ss.tables.value[0]!);
        id = table.value.id;
        ss.moveTable(id, 0, 0);
        mounted = null;
    });

    afterEach(() => {
        mounted?.wrapper.unmount();
        window.innerHeight = WINDOW_HEIGHT;
    });

    describe('the window', () => {
        it('draws the rows on screen, ten more past the edge, and stands in for the rest', () => {
            mounted = mountWindow(table, ss);
            // (768 - 56) / 26 puts the last visible row at 27
            expect(firstAndLast(mounted.api)).toStrictEqual([0, 37]);
            expect(mounted.api.topSpace.value).toBe(0);
            expect(mounted.api.bottomSpace.value).toBe(962 * ROW_HEIGHT);
        });

        it('hands each drawn row its index in the table', () => {
            mounted = mountWindow(table, ss);
            const row = mounted.api.windowRows.value[3];
            assert.isDefined(row);
            expect(row.row).toBe(table.value.rows[3]);
            expect(row.ri).toBe(3);
        });

        it('moves with a pan, keeping the table its full height', () => {
            mounted = mountWindow(table, ss);
            ss.canvasOffset.value = { x: 0, y: -2600 };
            // Rows 97 to 127 are on screen
            expect(firstAndLast(mounted.api)).toStrictEqual([87, 137]);
            expect(mounted.api.topSpace.value).toBe(87 * ROW_HEIGHT);
            const drawn = mounted.api.windowRows.value.length * ROW_HEIGHT;
            expect(mounted.api.topSpace.value + drawn + mounted.api.bottomSpace.value).toBe(ROW_COUNT * ROW_HEIGHT);
        });

        it('stops at the last row', () => {
            mounted = mountWindow(table, ss);
            ss.canvasOffset.value = { x: 0, y: -(56 + 990 * ROW_HEIGHT) };
            expect(firstAndLast(mounted.api)).toStrictEqual([980, 999]);
            expect(mounted.api.bottomSpace.value).toBe(0);
        });

        it('covers more rows zoomed out', () => {
            ss.canvasZoom.value = 0.5;
            mounted = mountWindow(table, ss);
            // (768 / 0.5 - 56) / 26 puts the last visible row at 56
            expect(firstAndLast(mounted.api)[1]).toBe(66);
        });

        it('counts from where the table sits on the canvas', () => {
            ss.moveTable(id, 0, 260);
            mounted = mountWindow(table, ss);
            // (768 - 260 - 56) / 26 puts the last visible row at 17
            expect(firstAndLast(mounted.api)[1]).toBe(27);
        });

        it('grows with the window', () => {
            mounted = mountWindow(table, ss);
            window.innerHeight = WINDOW_HEIGHT * 2;
            window.dispatchEvent(new Event('resize'));
            // (1536 - 56) / 26 puts the last visible row at 56
            expect(firstAndLast(mounted.api)[1]).toBe(66);
        });
    });

    describe('a table off screen', () => {
        it('draws no rows below the view, every row standing in below', () => {
            ss.moveTable(id, 0, 100_000);
            mounted = mountWindow(table, ss);
            expect(mounted.api.windowRows.value).toHaveLength(0);
            expect(mounted.api.topSpace.value).toBe(0);
            expect(mounted.api.bottomSpace.value).toBe(ROW_COUNT * ROW_HEIGHT);
        });

        it('draws no rows above the view, every row standing in above', () => {
            ss.moveTable(id, 0, -100_000);
            mounted = mountWindow(table, ss);
            expect(mounted.api.windowRows.value).toHaveLength(0);
            expect(mounted.api.topSpace.value).toBe(ROW_COUNT * ROW_HEIGHT);
            expect(mounted.api.bottomSpace.value).toBe(0);
        });
    });

    describe('merged cells', () => {
        beforeEach(() => {
            mounted = mountWindow(table, ss);
            ss.canvasOffset.value = { x: 0, y: -2600 };
        });

        it('draws from the first row of a merge the top edge would cut', () => {
            ss.mergeCells(id, 0, 80, 0, 90);
            assert.isNotNull(mounted);
            expect(firstAndLast(mounted.api)[0]).toBe(80);
        });

        it('draws to the last row of a merge the bottom edge would cut', () => {
            ss.mergeCells(id, 0, 130, 0, 150);
            assert.isNotNull(mounted);
            expect(firstAndLast(mounted.api)[1]).toBe(150);
        });

        it('keeps widening while the widened edge cuts another merge', () => {
            ss.mergeCells(id, 0, 80, 0, 90);
            ss.mergeCells(id, 1, 70, 1, 81);
            assert.isNotNull(mounted);
            expect(firstAndLast(mounted.api)[0]).toBe(70);
        });

        it('ignores a merge outside the window', () => {
            ss.mergeCells(id, 0, 10, 0, 20);
            assert.isNotNull(mounted);
            expect(firstAndLast(mounted.api)).toStrictEqual([87, 137]);
        });
    });

    describe('measuring the rows', () => {
        it('takes the row height from the rows drawn, fractions included', async () => {
            mounted = mountWindow(table, ss, shallowRef(buildTableElement(60, 25.5, 38, 1)));
            await nextTick();
            // (768 - 60) / 25.5 puts the last visible row at 27
            expect(firstAndLast(mounted.api)).toStrictEqual([0, 37]);
            expect(mounted.api.bottomSpace.value).toBe(962 * 25.5);
        });

        it('measures in canvas pixels at any zoom', async () => {
            ss.canvasZoom.value = 2;
            mounted = mountWindow(table, ss, shallowRef(buildTableElement(60, 25.5, 23, 2)));
            await nextTick();
            // (768 / 2 - 60) / 25.5 puts the last visible row at 12
            expect(firstAndLast(mounted.api)).toStrictEqual([0, 22]);
            expect(mounted.api.bottomSpace.value).toBe(977 * 25.5);
        });

        it('measures the first rows drawn and no others, so a row of another height cannot rock the window', async () => {
            // Drawn at the start, row 37 makes the average tall enough to end the window at 36, which drops it again
            mounted = mountDrawn(table, ss, (ri) => (ri === 37 ? 50 : ROW_HEIGHT));
            await nextTick();
            expect(firstAndLast(mounted.api)).toStrictEqual([0, 36]);
            ss.canvasOffset.value = { x: 0, y: -2600 };
            await nextTick();
            // 26 px rows measured at 37 rows and 50 px: (962 + 50) / 38 apart, so rows 95 to 124 are on screen
            expect(firstAndLast(mounted.api)).toStrictEqual([85, 134]);
        });

        it('keeps its layout when the rows measure nothing', async () => {
            mounted = mountWindow(table, ss, shallowRef(buildTableElement(0, 0, 38, 1)));
            await nextTick();
            expect(mounted.api.bottomSpace.value).toBe(962 * ROW_HEIGHT);
        });
    });

    describe('following the active cell', () => {
        it('pans down until an active cell below the view sits on its bottom edge', async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 50);
            await nextTick();
            // Row 50 ends 56 + 51 * 26 = 1382 px down
            expect(ss.canvasOffset.value.y).toBe(520 - 1382);
        });

        it('pans up until an active cell above the view sits on its top edge', async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.canvasOffset.value = { x: 0, y: -2600 };
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 0);
            await nextTick();
            expect(ss.canvasOffset.value.y).toBe(-56);
        });

        it('measures the row at the zoom', async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.canvasZoom.value = 2;
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 10);
            await nextTick();
            // Row 10 ends (56 + 11 * 26) * 2 = 684 px down
            expect(ss.canvasOffset.value.y).toBe(520 - 684);
        });

        it('keeps the horizontal pan', async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.canvasOffset.value = { x: -40, y: 0 };
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 50);
            await nextTick();
            expect(ss.canvasOffset.value.x).toBe(-40);
        });

        it('leaves the view alone for a cell already in it', async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 5);
            await nextTick();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 0, y: 0 });
        });

        it("ignores another table's active cell", async () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.addTable();
            const other = ss.tables.value[1];
            assert.isDefined(other);
            mounted = mountWindow(table, ss);
            ss.selectCell(other.id, 0, 7);
            await nextTick();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 0, y: 0 });
        });

        it('does not pan while the workspace has no height yet', async () => {
            ss.attachViewport(() => ({ items: [], viewport: { width: 0, height: 0 } }));
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 50);
            await nextTick();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 0, y: 0 });
        });

        it('does not pan while no workspace is mounted to measure', async () => {
            mounted = mountWindow(table, ss);
            ss.selectCell(id, 0, 50);
            await nextTick();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 0, y: 0 });
        });
    });
});
