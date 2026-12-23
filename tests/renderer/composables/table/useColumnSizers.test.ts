import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref, type Ref } from 'vue';

import { useColumnSizers } from '@/renderer/composables/table/useColumnSizers';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

type SizerRow = ReturnType<typeof useColumnSizers>['sizerRows']['value'][number];

const ROWS = [
    ['Nm', 'Kind'],
    ['abc', 'b'],
    ['abcdefghij', 'c'],
    ['ab', 'dd'],
    ['', ''],
];

// One canvas for the file: the module keeps the first context it is given
const measured = { font: '' };
const measureText = vi.fn((text: string): { width: number } => ({
    width: text.length * (measured.font.includes('600') ? 2 : 1),
}));
const canvasContext = {
    set font(font: string) {
        measured.font = font;
    },
    measureText,
};

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- jsdom has no canvas, and a real 2D context cannot be built
const stubContext = canvasContext as unknown as CanvasRenderingContext2D;

/** A canvas that measures one unit per character, two in a bold font. */
function stubCanvas(): void {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(stubContext);
}

function buildTable(ss: SpreadsheetState): Ref<SpreadsheetTable> {
    ss.addImportedTable({ name: 'Sizes', rows: ROWS, decimalMark: null });
    return ref(ss.tables.value[0]!);
}

/** The rows of column `ci` the sizers draw, widest place first. */
function listSizedRows(sizerRows: SizerRow[], ci: number): (number | null)[] {
    return sizerRows
        .filter((row) => row.key.startsWith('widest-'))
        .map((row) => row.slots.find((slot) => slot.ci === ci)?.ri ?? null);
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('useColumnSizers', () => {
    let ss: SpreadsheetState;
    let table: Ref<SpreadsheetTable>;
    let id: string;

    beforeEach(() => {
        stubCanvas();
        ss = useSpreadsheet();
        table = buildTable(ss);
        id = table.value.id;
    });

    it('draws the two widest cells of each column, ranking the header row in bold', () => {
        const { sizerRows } = useColumnSizers(table);
        // "Nm" in bold measures 4, beating "abc" at 3 and losing to "abcdefghij" at 10
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([2, 0]);
        expect(listSizedRows(sizerRows.value, 1)).toStrictEqual([0, 3]);
    });

    it('ranks a bold cell by its bold width', () => {
        ss.setCellFormat(id, 0, 3, { bold: true });
        ss.setCellValue(id, 0, 3, 'abcdef');
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([3, 2]);
    });

    it('skips empty cells, leaving a column with nothing to draw an empty slot', () => {
        ss.setCellValue(id, 1, 0, '');
        ss.setCellValue(id, 1, 1, '');
        ss.setCellValue(id, 1, 2, '');
        ss.setCellValue(id, 1, 3, '');
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 1)).toStrictEqual([null, null]);
    });

    it('keeps one row when no cell has text, so the last row number still sizes its column', () => {
        for (let ri = 0; ri < ROWS.length; ri++) {
            ss.setCellValue(id, 0, ri, '');
            ss.setCellValue(id, 1, ri, '');
        }
        const { sizerRows } = useColumnSizers(table);
        expect(sizerRows.value).toStrictEqual([
            {
                key: 'widest-0',
                slots: [
                    { ci: 0, ri: null, colspan: 1 },
                    { ci: 1, ri: null, colspan: 1 },
                ],
            },
        ]);
    });

    it('keeps a checkbox beside the widest text, though it has no text', () => {
        ss.setCellType(id, 1, 4, 'checkbox');
        expect(ss.getCellType(id, 1, 4)).toBe('checkbox');
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 1)).toStrictEqual([0, 3, 4]);
    });

    it('re-ranks a column when one of its cells is edited', () => {
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([2, 0]);
        ss.setCellValue(id, 0, 4, 'abcdefghijklmnop');
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([4, 2]);
    });

    it('ranks a formula by the text of its result', () => {
        ss.setCellValue(id, 0, 4, '=A3&"klmnop"');
        expect(ss.getDisplayValue(id, 0, 4)).toBe('abcdefghijklmnop');
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([4, 2]);
    });

    it('measures only the edited cell again, however long its column', () => {
        const rows = Array.from({ length: 60_000 }, (_row, ri): string[] => [`row ${ri}`]);
        ss.addImportedTable({ name: 'Long', rows, decimalMark: null });
        const long = ref(ss.tables.value[1]!);
        const { sizerRows } = useColumnSizers(long);
        // The header row, bold, then the longest number
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([0, 10_000]);
        measureText.mockClear();
        ss.setCellValue(long.value.id, 0, 5, 'an edited cell');
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([5, 0]);
        expect(measureText).toHaveBeenCalledOnce();
    });

    it('sizes a merge down one column by its anchor, not by the cells it hides', () => {
        ss.mergeCells(id, 0, 1, 0, 2);
        ss.setCellValue(id, 0, 2, 'a hidden cell longer than any');
        expect(ss.getDisplayValue(id, 0, 2)).toBe('a hidden cell longer than any');
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([0, 1]);
    });

    it('sizes a merge across columns in a row of its own, spanning them', () => {
        ss.setCellValue(id, 0, 3, 'a merged cell wider than both');
        ss.mergeCells(id, 0, 3, 1, 3);
        const { sizerRows } = useColumnSizers(table);
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([2, 0]);
        expect(listSizedRows(sizerRows.value, 1)).toStrictEqual([0, 1]);
        expect(sizerRows.value.find((row) => row.key === 'merge-0-3')?.slots).toStrictEqual([
            { ci: 0, ri: 3, colspan: 2 },
        ]);
    });
});

describe('useColumnSizers without a canvas', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    });

    it('asks for a canvas once, not once per cell', async () => {
        const { useColumnSizers: useFreshSizers } = await import('@/renderer/composables/table/useColumnSizers');
        const { sizerRows } = useFreshSizers(buildTable(useSpreadsheet()));
        expect(sizerRows.value).not.toHaveLength(0);
        expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledOnce();
    });

    it('ranks by length, which still orders text of one font', async () => {
        const { useColumnSizers: useFreshSizers } = await import('@/renderer/composables/table/useColumnSizers');
        const ss = useSpreadsheet();
        const table = buildTable(ss);
        const { sizerRows } = useFreshSizers(table);
        // The bold header no longer counts double, so "abc" overtakes it
        expect(listSizedRows(sizerRows.value, 0)).toStrictEqual([2, 1]);
    });
});
