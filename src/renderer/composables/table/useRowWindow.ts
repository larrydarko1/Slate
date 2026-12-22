/**
 * useRowWindow — which of a table's rows are drawn. Only the rows on screen are,
 * plus a margin, so a table of tens of thousands of imported rows pans as
 * smoothly as a small one. Every row is the same height (cell text is one
 * truncated line), so the rows left out are stood in for by two spacers.
 *
 * Provides:
 *  - `windowRows`  — the rows to draw, each with its index in the table
 *  - `topSpace`    — the height, in px, of the rows left out above
 *  - `bottomSpace` — the same below, so the table keeps its full size
 *
 * Also pans the canvas when this table's active cell moves out of view: a row
 * that is not drawn has no cell to edit.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref, type ShallowRef } from 'vue';

import type { SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { Cell, MergedRegion, SpreadsheetTable } from '@/renderer/types/spreadsheet';

/** In canvas px: where row 0 starts below the table's top edge, and each row's height. */
type RowLayout = { rowsTop: number; rowHeight: number };

/** The canvas's vertical pan and zoom, and the height of the area it is seen through. */
type VerticalView = { offsetY: number; zoom: number; height: number };

/** Inclusive; empty when `last` is `first - 1`. */
type RowRange = { first: number; last: number };

type WindowRow = { row: Cell[]; ri: number };

type RowWindow = {
    windowRows: ComputedRef<WindowRow[]>;
    topSpace: ComputedRef<number>;
    bottomSpace: ComputedRef<number>;
};

// The title bar and the column header row, then one body row: the layout until the first draw is measured
const FALLBACK_LAYOUT: RowLayout = { rowsTop: 56, rowHeight: 26 };

// Rows drawn past each edge, so a fast pan shows rows rather than a gap before the next render
const OVERSCAN_ROWS = 10;

export function useRowWindow(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    tableEl: Readonly<ShallowRef<HTMLElement | null>>,
): RowWindow {
    const layout = ref<RowLayout>(FALLBACK_LAYOUT);
    // The window, not the canvas: a superset of what can be seen that needs no measuring on every pan
    const viewHeight = ref(window.innerHeight);

    const range = computed((): RowRange => {
        const view = { offsetY: ss.canvasOffset.value.y, zoom: ss.canvasZoom.value, height: viewHeight.value };
        const visible = buildVisibleRange(table.value.y, layout.value, view);
        return buildRowWindow(visible, table.value.rows.length, table.value.mergedRegions);
    });

    // Numbers, so a pan that moves no row boundary changes nothing and re-renders nothing
    const first = computed((): number => range.value.first);
    const last = computed((): number => range.value.last);

    const windowRows = computed((): WindowRow[] =>
        table.value.rows.slice(first.value, last.value + 1).map((row, index) => ({ row, ri: first.value + index })),
    );
    const topSpace = computed((): number => first.value * layout.value.rowHeight);
    const bottomSpace = computed((): number => (table.value.rows.length - 1 - last.value) * layout.value.rowHeight);

    function measureLayout(): void {
        const root = tableEl.value;
        const head = root?.querySelector('thead');
        const rows = root?.querySelectorAll('tbody tr[data-row]') ?? [];
        const firstRow = rows[0];
        const lastRow = rows[rows.length - 1];
        if (root == null || head == null || firstRow === undefined || lastRow === undefined) return;
        const zoom = ss.canvasZoom.value;
        // Averaged over every row drawn: one row's rounded height would put the spacers a pixel off per row
        const span = lastRow.getBoundingClientRect().bottom - firstRow.getBoundingClientRect().top;
        const rowHeight = span / rows.length / zoom;
        // No layout engine (the tests' DOM) measures nothing: keep the last layout
        if (rowHeight <= 0) return;
        const rowsTop = (head.getBoundingClientRect().bottom - root.getBoundingClientRect().top) / zoom;
        const measured = { rowsTop, rowHeight };
        if (!isSameLayout(measured, layout.value)) layout.value = measured;
    }

    function revealRow(row: number | null): void {
        if (row === null) return;
        const viewport = ss.findViewportSize();
        if (viewport === null || viewport.height <= 0) return;
        const offset = ss.canvasOffset.value;
        const view = { offsetY: offset.y, zoom: ss.canvasZoom.value, height: viewport.height };
        const revealedY = findRevealOffsetY(row, table.value.y, layout.value, view);
        if (revealedY !== null) ss.canvasOffset.value = { x: offset.x, y: revealedY };
    }

    function onResize(): void {
        viewHeight.value = window.innerHeight;
    }

    watch([first, last], measureLayout, { flush: 'post' });
    watch((): number | null => {
        const active = ss.activeCell.value;
        return active?.tableId === table.value.id ? active.row : null;
    }, revealRow);
    onMounted((): void => {
        measureLayout();
        window.addEventListener('resize', onResize);
    });
    onBeforeUnmount((): void => window.removeEventListener('resize', onResize));

    return { windowRows, topSpace, bottomSpace };
}

/** The rows any part of which is inside `view`, before the margin is added. */
function buildVisibleRange(tableY: number, layout: RowLayout, view: VerticalView): RowRange {
    const rowsTop = tableY + layout.rowsTop;
    const viewTop = -view.offsetY / view.zoom - rowsTop;
    const viewBottom = (view.height - view.offsetY) / view.zoom - rowsTop;
    return {
        first: Math.floor(viewTop / layout.rowHeight),
        last: Math.ceil(viewBottom / layout.rowHeight) - 1,
    };
}

/**
 * The visible rows, the margin added, clamped to the table, and widened until no
 * merged region is cut: a merge drawn without its first row loses its content,
 * and one drawn without its last row stretches over the spacer.
 */
function buildRowWindow(visible: RowRange, rowCount: number, merges: readonly MergedRegion[]): RowRange {
    let first = Math.max(0, visible.first - OVERSCAN_ROWS);
    let last = Math.min(rowCount - 1, visible.last + OVERSCAN_ROWS);
    // Off screen: no rows, and the spacers on either side still add up to the whole table
    if (first > last) return { first: Math.min(first, rowCount), last: Math.min(first, rowCount) - 1 };
    let widened = true;
    while (widened) {
        widened = false;
        for (const merge of merges) {
            if (merge.endRow < first || merge.startRow > last) continue;
            if (merge.startRow < first || merge.endRow > last) widened = true;
            first = Math.min(first, merge.startRow);
            last = Math.max(last, merge.endRow);
        }
    }
    return { first, last };
}

/** The vertical pan that brings all of `row` into view, or null when it already is. */
function findRevealOffsetY(row: number, tableY: number, layout: RowLayout, view: VerticalView): number | null {
    const rowTop = (tableY + layout.rowsTop + row * layout.rowHeight) * view.zoom + view.offsetY;
    const rowBottom = rowTop + layout.rowHeight * view.zoom;
    if (rowTop < 0) return view.offsetY - rowTop;
    if (rowBottom > view.height) return view.offsetY - (rowBottom - view.height);
    return null;
}

function isSameLayout(measured: RowLayout, current: RowLayout): boolean {
    // Rounding noise between measurements would otherwise re-render on every pan
    return (
        Math.abs(measured.rowsTop - current.rowsTop) < 0.5 && Math.abs(measured.rowHeight - current.rowHeight) < 0.001
    );
}
