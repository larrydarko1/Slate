/**
 * useCellPointer — what a press and a drag over a table's cells do.
 * Owns: plain selection and its drag, picking a chart's range, clicking a
 * reference into a formula, and handing a press on the selection to useCellMove.
 * Does NOT own: the cell move gesture (useCellMove), header drags (useRowColReorder).
 */
import { nextTick, type Ref } from 'vue';

import { useCellMove } from '@/renderer/composables/table/useCellMove';
import type { SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

type CellPointer = Pick<ReturnType<typeof useCellMove>, 'moveState' | 'isCellLifted' | 'isCellInMovePreview'> & {
    onCellMouseDown: (ci: number, ri: number, e: MouseEvent) => void;
    onCellMouseOver: (ci: number, ri: number) => void;
};

/** `onDragEnd` runs when a selection drag is let go, so header drags started alongside it end too. */
export function useCellPointer(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    tableEl: Ref<HTMLElement | null>,
    onDragEnd: () => void,
): CellPointer {
    let isDragging = false;
    let chartDragStart: { ci: number; ri: number } | null = null;

    const { moveState, pressSelection, hoverCell, isCellLifted, isCellInMovePreview } = useCellMove(
        table,
        ss,
        startSelectionDrag,
    );

    function onCellMouseDown(ci: number, ri: number, e: MouseEvent): void {
        if (ss.chartSelectionActive.value) {
            e.preventDefault();
            e.stopPropagation();
            chartDragStart = { ci, ri };
            ss.handleChartCellSelection(table.value.id, ci, ri, ci, ri, false);
            document.addEventListener('mouseup', onChartDragEnd);
            return;
        }

        if (ss.formulaMode.value && ss.isEditing.value) {
            e.preventDefault();
            e.stopPropagation();
            ss.insertCellReference(table.value.id, ci, ri);
            return;
        }

        if (e.shiftKey) ss.extendSelection(table.value.id, ci, ri);
        else if (!pressSelection(ci, ri)) startSelectionDrag(ci, ri);
        void nextTick((): void => tableEl.value?.focus());
    }

    function onCellMouseOver(ci: number, ri: number): void {
        if (chartDragStart !== null) {
            const startCol = Math.min(chartDragStart.ci, ci);
            const startRow = Math.min(chartDragStart.ri, ri);
            const endCol = Math.max(chartDragStart.ci, ci);
            const endRow = Math.max(chartDragStart.ri, ri);
            ss.handleChartCellSelection(table.value.id, startCol, startRow, endCol, endRow, true);
            return;
        }
        if (hoverCell(ci, ri)) return;
        if (isDragging) ss.extendSelection(table.value.id, ci, ri);
    }

    function startSelectionDrag(ci: number, ri: number): void {
        ss.selectCell(table.value.id, ci, ri);
        isDragging = true;
        document.addEventListener('mouseup', onSelectionMouseUp);
    }

    function onChartDragEnd(): void {
        chartDragStart = null;
        document.removeEventListener('mouseup', onChartDragEnd);
    }

    function onSelectionMouseUp(): void {
        isDragging = false;
        onDragEnd();
        document.removeEventListener('mouseup', onSelectionMouseUp);
    }

    return { moveState, isCellLifted, isCellInMovePreview, onCellMouseDown, onCellMouseOver };
}
