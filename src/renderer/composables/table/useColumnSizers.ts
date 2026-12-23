/**
 * useColumnSizers — the cells that decide each column's width, drawn or not.
 *
 * The browser makes a column as wide as the widest cell it draws, and only the rows
 * on screen are drawn (useRowWindow), so columns widened and narrowed while
 * panning. Each column's widest cells, ranked on a canvas, are drawn again in rows
 * collapsed to no height, which the browser still sizes the columns by: every
 * column is as wide as it would be with every row drawn.
 *
 * Provides:
 *  - `sizerRows` — the collapsed rows, each a run of slots covering every column, never none
 */
import { computed, toRaw, type ComputedRef, type Ref } from 'vue';

import { formatCellText, toShownType } from '@/renderer/composables/spreadsheet/cells';
import type { CellDataType } from '@/renderer/composables/spreadsheet/engine/cellTypes';
import type { Cell, MergedRegion, SpreadsheetTable } from '@/renderer/types/spreadsheet';

/** One column of a sizer row: the cell drawn there, or `ri: null` for none. */
type SizerSlot = { ci: number; ri: number | null; colspan: number };

type SizerRow = { key: string; slots: SizerSlot[] };

type ColumnSizers = { sizerRows: ComputedRef<SizerRow[]> };

// A control or a link draws more than its text, so each kind keeps its own widest cells
type CellKind = 'text' | 'url' | 'checkbox' | 'rating';

type RankedRow = { ri: number; width: number };

type MeasuredCell = { text: string; font: string; width: number };

// Two per kind: the canvas ignores tabular digits and smaller error text, so the runner-up may draw wider
const KEPT_PER_KIND = 2;

// Every cell is ranked at one size, so the size cancels out; $font-size-base keeps the numbers familiar
const RANKING_FONT_SIZE = '13px';

// One copy of each font, which every cell measured in it holds
const fonts = new Map<string, string>();

let measuringContext: CanvasRenderingContext2D | null | undefined;
let measuringFont = '';
let defaultFontFamily: string | undefined;
// Each cell's last measure, so an edit measures one cell however long its column; dropped with the cell
const measuredCells = new WeakMap<Cell, MeasuredCell>();

export function useColumnSizers(table: Ref<SpreadsheetTable>): ColumnSizers {
    // One computed per column, so an edit re-ranks only the column it is in
    const columnSizers = computed((): ComputedRef<number[]>[] =>
        table.value.columns.map((_column, ci): ComputedRef<number[]> => computed((): number[] => listWidestRows(ci))),
    );

    const sizerRows = computed((): SizerRow[] => {
        const columnCount = table.value.columns.length;
        const widest = columnSizers.value.map((sizers): number[] => sizers.value);
        // At least one, which also sizes the row-number column by the last row's number
        const depth = Math.max(1, ...widest.map((ris): number => ris.length));
        const rows: SizerRow[] = [];
        for (let place = 0; place < depth; place++) {
            const slots = widest.map((ris, ci): SizerSlot => ({ ci, ri: ris[place] ?? null, colspan: 1 }));
            rows.push({ key: `widest-${place}`, slots });
        }
        for (const merge of table.value.mergedRegions) {
            if (merge.endCol === merge.startCol) continue;
            rows.push({ key: `merge-${merge.startCol}-${merge.startRow}`, slots: buildMergeSlots(merge, columnCount) });
        }
        return rows;
    });

    function listWidestRows(ci: number): number[] {
        const { rows, headerRows, mergedRegions } = table.value;
        const covered = buildCoveredRows(mergedRegions, ci);
        const kept = new Map<CellKind, RankedRow[]>();
        for (let ri = 0; ri < rows.length; ri++) {
            const cell = rows[ri]?.[ci];
            if (cell === undefined || covered.has(ri)) continue;
            const kind = toCellKind(toShownType(cell));
            const text = formatCellText(cell);
            if (kind === 'text' && text === '') continue;
            const font = buildFont(cell, { isHeaderRow: ri < headerRows });
            keepWidest(kept, kind, { ri, width: measureCell(cell, text, font) });
        }
        return [...kept.values()].flat().map((ranked): number => ranked.ri);
    }

    return { sizerRows };
}

/**
 * Rows of column `ci` whose cell a merge hides, or spreads over other columns: a
 * merge across columns is sized by a row of its own (buildMergeSlots).
 */
function buildCoveredRows(mergedRegions: readonly MergedRegion[], ci: number): Set<number> {
    const covered = new Set<number>();
    for (const merge of mergedRegions) {
        if (ci < merge.startCol || ci > merge.endCol) continue;
        const isAnchorKept = merge.startCol === merge.endCol;
        for (let ri = merge.startRow; ri <= merge.endRow; ri++) {
            if (!(isAnchorKept && ri === merge.startRow)) covered.add(ri);
        }
    }
    return covered;
}

function buildMergeSlots(merge: MergedRegion, columnCount: number): SizerSlot[] {
    const slots: SizerSlot[] = [];
    for (let ci = 0; ci < merge.startCol; ci++) slots.push({ ci, ri: null, colspan: 1 });
    slots.push({ ci: merge.startCol, ri: merge.startRow, colspan: merge.endCol - merge.startCol + 1 });
    for (let ci = merge.endCol + 1; ci < columnCount; ci++) slots.push({ ci, ri: null, colspan: 1 });
    return slots;
}

function toCellKind(type: CellDataType): CellKind {
    if (type === 'url' || type === 'checkbox' || type === 'rating') return type;
    return 'text';
}

function keepWidest(kept: Map<CellKind, RankedRow[]>, kind: CellKind, ranked: RankedRow): void {
    const widest = kept.get(kind) ?? [];
    if (widest.length === KEPT_PER_KIND && ranked.width <= (widest[KEPT_PER_KIND - 1]?.width ?? 0)) return;
    widest.push(ranked);
    widest.sort((a, b): number => b.width - a.width);
    kept.set(kind, widest.slice(0, KEPT_PER_KIND));
}

/** The CSS font a cell's text is drawn in, at the ranking size. */
function buildFont(cell: Cell, options: { isHeaderRow: boolean }): string {
    const style = cell.format?.italic === true ? 'italic ' : '';
    const weight = options.isHeaderRow || cell.format?.bold === true ? 600 : 400;
    const family =
        cell.format?.fontFamily !== undefined && cell.format.fontFamily !== 'System Default'
            ? cell.format.fontFamily
            : getDefaultFontFamily();
    const font = `${style}${weight} ${RANKING_FONT_SIZE} ${family}`;
    const known = fonts.get(font);
    if (known !== undefined) return known;
    fonts.set(font, font);
    return font;
}

function getDefaultFontFamily(): string {
    defaultFontFamily ??= getComputedStyle(document.body).fontFamily;
    return defaultFontFamily;
}

function measureCell(cell: Cell, text: string, font: string): number {
    const raw = toRaw(cell);
    const known = measuredCells.get(raw);
    if (known?.text === text && known.font === font) return known.width;
    const width = measureText(text, font);
    measuredCells.set(raw, { text, font, width });
    return width;
}

function measureText(text: string, font: string): number {
    if (measuringContext === undefined) measuringContext = document.createElement('canvas').getContext('2d');
    // With no canvas to measure on, length still ranks text of one font in the right order
    if (measuringContext === null) return text.length;
    // Setting the font parses it, even to the same value; reading it back gives a rewritten string
    if (measuringFont !== font) {
        measuringContext.font = font;
        measuringFont = font;
    }
    return measuringContext.measureText(text).width;
}
