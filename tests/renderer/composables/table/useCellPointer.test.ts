import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { nextTick, ref, shallowRef, type Ref } from 'vue';

import { useCellPointer } from '@/renderer/composables/table/useCellPointer';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

const release = (): boolean => document.dispatchEvent(new MouseEvent('mouseup'));

describe('useCellPointer', () => {
    let ss: SpreadsheetState;
    let table: Ref<SpreadsheetTable>;
    let tableEl: Ref<HTMLElement | null>;
    let pointer: ReturnType<typeof useCellPointer>;
    let dragEnds: number;
    let id: string;

    beforeEach(() => {
        ss = useSpreadsheet();
        ss.addTable();
        table = ref(ss.tables.value[0]!);
        id = table.value.id;
        const el = document.createElement('div');
        el.tabIndex = 0;
        document.body.append(el);
        tableEl = shallowRef(el);
        dragEnds = 0;
        pointer = useCellPointer(table, ss, tableEl, () => dragEnds++);
    });

    afterEach(() => {
        release();
        tableEl.value?.remove();
    });

    describe('selection', () => {
        it('selects the pressed cell and focuses the table', async () => {
            pointer.onCellMouseDown(1, 2, new MouseEvent('mousedown'));
            await nextTick();
            expect(ss.activeCell.value).toEqual({ tableId: id, col: 1, row: 2 });
            expect(document.activeElement).toBe(tableEl.value);
        });

        it('extends the selection as the pointer drags, until it is let go', () => {
            pointer.onCellMouseDown(0, 0, new MouseEvent('mousedown'));
            pointer.onCellMouseOver(1, 2);
            expect(ss.selectionRange.value).toMatchObject({ startCol: 0, startRow: 0, endCol: 1, endRow: 2 });

            release();
            pointer.onCellMouseOver(2, 3);
            expect(ss.selectionRange.value).toMatchObject({ endCol: 1, endRow: 2 });
            expect(dragEnds).toBe(1);
        });

        it('leaves the selection alone on a hover with no press', () => {
            ss.selectCell(id, 0, 0);
            pointer.onCellMouseOver(2, 2);
            expect(ss.selectionRange.value).toMatchObject({ endCol: 0, endRow: 0 });
        });

        it('extends from the active cell on a shift press', () => {
            ss.selectCell(id, 0, 0);
            pointer.onCellMouseDown(2, 1, new MouseEvent('mousedown', { shiftKey: true }));
            expect(ss.activeCell.value).toMatchObject({ col: 0, row: 0 });
            expect(ss.selectionRange.value).toMatchObject({ endCol: 2, endRow: 1 });
        });

        it('holds a press on the selection for a possible move instead of reselecting', () => {
            ss.selectCell(id, 0, 0);
            ss.extendSelection(id, 1, 1);
            pointer.onCellMouseDown(1, 1, new MouseEvent('mousedown'));
            expect(ss.selectionRange.value).toMatchObject({ startCol: 0, endCol: 1, endRow: 1 });
        });
    });

    describe('in a formula', () => {
        it('clicks a reference into the formula and keeps the selection', () => {
            ss.selectCell(id, 0, 0);
            ss.startEditing('=');
            ss.toggleFormulaMode();
            const press = new MouseEvent('mousedown', { cancelable: true });
            pointer.onCellMouseDown(1, 0, press);
            expect(ss.editValue.value).toBe('=B1');
            expect(ss.activeCell.value).toMatchObject({ col: 0, row: 0 });
            expect(press.defaultPrevented).toBe(true);
        });
    });

    describe('picking a chart range', () => {
        beforeEach(() => {
            ss.addChart();
            ss.startChartDataSelection('labels');
        });

        const labelRef = (): string | undefined => ss.charts.value[0]!.dataSource?.labelRef?.refString;

        it('picks the pressed cell', () => {
            pointer.onCellMouseDown(0, 1, new MouseEvent('mousedown', { cancelable: true }));
            expect(labelRef()).toBe("'Table 1'::A2");
        });

        it('grows the range in whichever direction the pointer drags', () => {
            pointer.onCellMouseDown(1, 3, new MouseEvent('mousedown'));
            pointer.onCellMouseOver(0, 1);
            expect(labelRef()).toBe("'Table 1'::A2:B4");
        });

        it('stops growing once let go', () => {
            pointer.onCellMouseDown(0, 0, new MouseEvent('mousedown'));
            release();
            pointer.onCellMouseOver(0, 3);
            expect(labelRef()).toBe("'Table 1'::A1");
        });

        it('leaves the cell selection alone', () => {
            const select = vi.spyOn(ss, 'selectCell');
            pointer.onCellMouseDown(0, 0, new MouseEvent('mousedown'));
            expect(select).not.toHaveBeenCalled();
        });
    });
});
