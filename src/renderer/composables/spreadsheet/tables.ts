/**
 * createTables — table CRUD, row/column operations, and bulk selection operations.
 * Owns: addTable, addImportedTable, removeTable, renameTable, moveTable, row/col add/delete/insert, bulk delete.
 * Does NOT own: reordering (tableReorder.ts), sorting (tableSort.ts), cell access (cells.ts).
 */
import { toTypedValue } from '@/renderer/composables/spreadsheet/cells';
import type { DetectOptions } from '@/renderer/composables/spreadsheet/engine/cellTypes';
import { findColumnDateOrder } from '@/renderer/composables/spreadsheet/engine/dates';
import type { SpreadsheetFormulaEngine } from '@/renderer/composables/spreadsheet/formulaEngine';
import type { SpreadsheetHelpers } from '@/renderer/composables/spreadsheet/helpers';
import type { SpreadsheetCoreState } from '@/renderer/composables/spreadsheet/state';
import { createTableReorder } from '@/renderer/composables/spreadsheet/tableReorder';
import { createTableSort } from '@/renderer/composables/spreadsheet/tableSort';
import type { Cell, SpreadsheetTable, MergedRegion } from '@/renderer/types/spreadsheet';
import { generateId, createEmptyCell, createDefaultTable } from '@/renderer/types/spreadsheet';
import type { DecimalMark, ImportedCsv } from '@/schemas/csv';

export type SpreadsheetTables = {
    addTable: () => void;
    addImportedTable: (imported: ImportedCsv) => void;
    removeTable: (tableId: string) => void;
    renameTable: (tableId: string, name: string) => void;
    moveTable: (tableId: string, x: number, y: number) => void;
    addRow: (tableId: string, opts?: { inheritFormulas?: boolean }) => void;
    inheritColumnFormulas: (tableId: string, fromRow: number, toRow: number) => void;
    addColumn: (tableId: string) => void;
    isRowEmpty: (tableId: string, rowIdx: number) => boolean;
    isColumnEmpty: (tableId: string, colIdx: number) => boolean;
    removeLastRowIfEmpty: (tableId: string) => boolean;
    removeLastColumnIfEmpty: (tableId: string) => boolean;
    deleteRow: (tableId: string, rowIdx: number) => void;
    deleteColumn: (tableId: string, colIdx: number) => void;
    insertRowAt: (tableId: string, rowIdx: number) => void;
    insertColumnAt: (tableId: string, colIdx: number) => void;
    reorderRow: (tableId: string, fromIdx: number, toIdx: number) => void;
    reorderRows: (tableId: string, fromStart: number, fromEnd: number, toIdx: number) => void;
    reorderColumn: (tableId: string, fromIdx: number, toIdx: number) => void;
    reorderColumns: (tableId: string, fromStart: number, fromEnd: number, toIdx: number) => void;
    sortColumn: (tableId: string, colIdx: number, direction: 'asc' | 'desc') => void;
    deleteSelectedRows: () => void;
    deleteSelectedColumns: () => void;
};

type TablesDeps = {
    findTable: SpreadsheetHelpers['findTable'];
    findNormalizedSelection: SpreadsheetHelpers['findNormalizedSelection'];
    pushUndo: () => void;
    startUndoBatch: () => void;
    recalculate: () => void;
    remapReferencesToTable: (
        tableId: string,
        colMapper: ((col: number) => number) | null,
        rowMapper: ((row: number) => number) | null,
    ) => void;
    shiftReferencesForInsert: SpreadsheetFormulaEngine['shiftReferencesForInsert'];
    shiftReferencesForDelete: SpreadsheetFormulaEngine['shiftReferencesForDelete'];
    remapRowIdx: (idx: number, fromStart: number, fromEnd: number, insertAt: number) => number;
    remapColIdx: (idx: number, fromStart: number, fromEnd: number, insertAt: number) => number;
    rewriteTableNameReferences: (oldName: string, newName: string) => void;
    shiftFormulaReferences: (formula: string, colDelta: number, rowDelta: number) => string;
};

export function createTables(state: SpreadsheetCoreState, deps: TablesDeps): SpreadsheetTables {
    function addTable(): void {
        deps.pushUndo();
        state.counters.tableCount++;
        placeTable(createDefaultTable(0, 0, `Table ${state.counters.tableCount}`));
    }

    /**
     * A table of the file's rows read as if typed, numbers in the file's own
     * convention, short rows padded with empty cells, the first row its header.
     */
    function addImportedTable({ name, rows, decimalMark }: ImportedCsv): void {
        deps.pushUndo();
        state.counters.tableCount++;
        let columnCount = 0;
        for (const row of rows) columnCount = Math.max(columnCount, row.length);
        placeTable({
            id: generateId('tbl'),
            name: buildFreeTableName(name.trim() === '' ? 'Imported' : name.trim()),
            x: 0,
            y: 0,
            zIndex: 0,
            columns: Array.from({ length: columnCount }, () => ({ id: generateId('col'), width: 120 })),
            rows: toTypedRows(rows, columnCount, decimalMark),
            headerRows: 1,
            mergedRegions: [],
        });
        // A formula naming this table before it existed resolves now
        deps.recalculate();
    }

    // Each new table steps down and right of the last, so a second one never hides the first
    function placeTable(table: SpreadsheetTable): void {
        const offsetIdx = state.activeCanvas.value.tables.length;
        const zoom = state.canvasZoom.value;
        table.x = (-state.canvasOffset.value.x + 80 + offsetIdx * 40) / zoom;
        table.y = (-state.canvasOffset.value.y + 60 + offsetIdx * 40) / zoom;
        table.zIndex = ++state.counters.maxZ;
        state.activeCanvas.value.tables.push(table);
    }

    // Formulas find a table by name, ignoring case, so two tables differing only in case would shadow each other
    function buildFreeTableName(wanted: string): string {
        const taken = state.canvases.value.flatMap((canvas): string[] =>
            canvas.tables.map((table): string => table.name),
        );
        const isTaken = (name: string): boolean =>
            taken.some(
                (takenName): boolean => takenName.localeCompare(name, undefined, { sensitivity: 'accent' }) === 0,
            );
        let candidate = wanted;
        for (let suffix = 2; isTaken(candidate); suffix++) candidate = `${wanted} ${String(suffix)}`;
        return candidate;
    }

    function removeTable(tableId: string): void {
        deps.pushUndo();
        const canvas = state.activeCanvas.value;
        canvas.tables = canvas.tables.filter((t): boolean => t.id !== tableId);
        if (state.activeCell.value?.tableId === tableId) state.activeCell.value = null;
    }

    function renameTable(tableId: string, name: string): void {
        deps.pushUndo();
        const table = deps.findTable(tableId);
        if (table === null) return;
        const oldName = table.name;
        if (oldName === name) return;
        table.name = name;
        deps.rewriteTableNameReferences(oldName, name);
        deps.recalculate();
    }

    function moveTable(tableId: string, x: number, y: number): void {
        deps.startUndoBatch();
        const table = deps.findTable(tableId);
        if (table !== null) {
            table.x = x;
            table.y = y;
        }
    }

    // ── Row / Column operations ──────────────────────────────────────────────

    /**
     * Gives the new row at `rowIdx` the formula of every column whose two rows
     * above it hold the same relative formula, shifted down one more row, and
     * that formula's formatting. This is how Numbers extends a calculated
     * column; two rows are required so a lone total or header is not copied.
     * Returns whether anything was inherited.
     */
    function inheritIntoRow(table: SpreadsheetTable, rowIdx: number): boolean {
        const row = table.rows[rowIdx];
        const above = table.rows[rowIdx - 1];
        const twoAbove = table.rows[rowIdx - 2];
        if (row === undefined || above === undefined || twoAbove === undefined) return false;

        let inherited = false;
        for (const [colIdx, source] of above.entries()) {
            const target = row[colIdx];
            const earlier = twoAbove[colIdx]?.formula;
            if (source.formula === undefined || earlier === undefined || target === undefined) continue;
            // Shifting by zero spells both formulas the same way before comparing.
            const expected = deps.shiftFormulaReferences(source.formula, 0, 0);
            if (deps.shiftFormulaReferences(earlier, 0, 1) !== expected) continue;
            target.formula = deps.shiftFormulaReferences(source.formula, 0, 1);
            if (source.format !== undefined) target.format = { ...source.format };
            inherited = true;
        }
        return inherited;
    }

    /**
     * Runs inheritance down `fromRow..toRow`, top first, so each row can build
     * on the one just filled above it. For new rows added without it, such as
     * the rows a drag adds and may still take back.
     */
    function inheritColumnFormulas(tableId: string, fromRow: number, toRow: number): void {
        const table = deps.findTable(tableId);
        if (table === null) return;
        deps.pushUndo();
        let inherited = false;
        for (let rowIdx = fromRow; rowIdx <= toRow; rowIdx++) inherited = inheritIntoRow(table, rowIdx) || inherited;
        if (inherited) deps.recalculate();
    }

    function addRow(tableId: string, { inheritFormulas = true }: { inheritFormulas?: boolean } = {}): void {
        deps.pushUndo();
        const table = deps.findTable(tableId);
        if (table === null) return;
        table.rows.push(table.columns.map((): Cell => createEmptyCell()));
        if (inheritFormulas && inheritIntoRow(table, table.rows.length - 1)) deps.recalculate();
    }

    function addColumn(tableId: string): void {
        deps.pushUndo();
        const table = deps.findTable(tableId);
        if (table === null) return;
        table.columns.push({ id: generateId('col'), width: 120 });
        for (const row of table.rows) row.push(createEmptyCell());
    }

    function isRowEmpty(tableId: string, rowIdx: number): boolean {
        const table = deps.findTable(tableId);
        if (table === null || rowIdx < 0 || rowIdx >= table.rows.length) return false;
        return table.rows[rowIdx]?.every((cell): boolean => cell.value === null && cell.formula === undefined) ?? false;
    }

    function isColumnEmpty(tableId: string, colIdx: number): boolean {
        const table = deps.findTable(tableId);
        if (table === null || colIdx < 0 || colIdx >= table.columns.length) return false;
        return table.rows.every((row): boolean => {
            const cell = row[colIdx];
            // A row too short to reach this column has nothing in it either.
            return cell === undefined || (cell.value === null && cell.formula === undefined);
        });
    }

    function removeLastRowIfEmpty(tableId: string): boolean {
        const table = deps.findTable(tableId);
        if (table === null || table.rows.length <= 1) return false;
        const lastIdx = table.rows.length - 1;
        if (!isRowEmpty(tableId, lastIdx)) return false;
        const hasMerge = table.mergedRegions.some((m): boolean => lastIdx >= m.startRow && lastIdx <= m.endRow);
        if (hasMerge) return false;
        table.rows.splice(lastIdx, 1);
        if (state.activeCell.value?.tableId === tableId && state.activeCell.value.row >= table.rows.length) {
            state.activeCell.value.row = table.rows.length - 1;
        }
        return true;
    }

    function removeLastColumnIfEmpty(tableId: string): boolean {
        const table = deps.findTable(tableId);
        if (table === null || table.columns.length <= 1) return false;
        const lastIdx = table.columns.length - 1;
        if (!isColumnEmpty(tableId, lastIdx)) return false;
        const hasMerge = table.mergedRegions.some((m): boolean => lastIdx >= m.startCol && lastIdx <= m.endCol);
        if (hasMerge) return false;
        table.columns.splice(lastIdx, 1);
        for (const row of table.rows) row.splice(lastIdx, 1);
        if (state.activeCell.value?.tableId === tableId && state.activeCell.value.col >= table.columns.length) {
            state.activeCell.value.col = table.columns.length - 1;
        }
        return true;
    }

    function deleteRow(tableId: string, rowIdx: number): void {
        const table = deps.findTable(tableId);
        if (table === null || table.rows.length <= 1) return;
        deps.pushUndo();
        table.mergedRegions = table.mergedRegions
            .map((m): MergedRegion | null => {
                if (rowIdx < m.startRow) return { ...m, startRow: m.startRow - 1, endRow: m.endRow - 1 };
                if (rowIdx > m.endRow) return m;
                if (m.startRow === m.endRow) return null;
                return { ...m, endRow: m.endRow - 1 };
            })
            .filter((m): m is MergedRegion => m !== null && (m.startRow !== m.endRow || m.startCol !== m.endCol));
        table.rows.splice(rowIdx, 1);
        deps.shiftReferencesForDelete(tableId, 'row', rowIdx, 1);
        if (state.activeCell.value?.tableId === tableId && state.activeCell.value.row >= table.rows.length) {
            state.activeCell.value.row = table.rows.length - 1;
        }
        deps.recalculate();
    }

    function deleteColumn(tableId: string, colIdx: number): void {
        const table = deps.findTable(tableId);
        if (table === null || table.columns.length <= 1) return;
        deps.pushUndo();
        table.mergedRegions = table.mergedRegions
            .map((m): MergedRegion | null => {
                if (colIdx < m.startCol) return { ...m, startCol: m.startCol - 1, endCol: m.endCol - 1 };
                if (colIdx > m.endCol) return m;
                if (m.startCol === m.endCol) return null;
                return { ...m, endCol: m.endCol - 1 };
            })
            .filter((m): m is MergedRegion => m !== null && (m.startRow !== m.endRow || m.startCol !== m.endCol));
        table.columns.splice(colIdx, 1);
        for (const row of table.rows) row.splice(colIdx, 1);
        deps.shiftReferencesForDelete(tableId, 'col', colIdx, 1);
        if (state.activeCell.value?.tableId === tableId && state.activeCell.value.col >= table.columns.length) {
            state.activeCell.value.col = table.columns.length - 1;
        }
        deps.recalculate();
    }

    function insertRowAt(tableId: string, rowIdx: number): void {
        const table = deps.findTable(tableId);
        if (table === null) return;
        deps.pushUndo();
        table.mergedRegions = table.mergedRegions.map((m): MergedRegion => {
            if (rowIdx <= m.startRow) return { ...m, startRow: m.startRow + 1, endRow: m.endRow + 1 };
            if (rowIdx <= m.endRow) return { ...m, endRow: m.endRow + 1 };
            return m;
        });
        table.rows.splice(
            rowIdx,
            0,
            table.columns.map((): Cell => createEmptyCell()),
        );
        // References first, so the rows above already point where they will.
        deps.shiftReferencesForInsert(tableId, 'row', rowIdx, 1);
        inheritIntoRow(table, rowIdx);
        deps.recalculate();
    }

    function insertColumnAt(tableId: string, colIdx: number): void {
        const table = deps.findTable(tableId);
        if (table === null) return;
        deps.pushUndo();
        table.mergedRegions = table.mergedRegions.map((m): MergedRegion => {
            if (colIdx <= m.startCol) return { ...m, startCol: m.startCol + 1, endCol: m.endCol + 1 };
            if (colIdx <= m.endCol) return { ...m, endCol: m.endCol + 1 };
            return m;
        });
        table.columns.splice(colIdx, 0, { id: generateId('col'), width: 120 });
        for (const row of table.rows) row.splice(colIdx, 0, createEmptyCell());
        deps.shiftReferencesForInsert(tableId, 'col', colIdx, 1);
        deps.recalculate();
    }

    // ── Delegated modules ────────────────────────────────────────────────────

    const { reorderRow, reorderRows, reorderColumn, reorderColumns } = createTableReorder(state, {
        findTable: deps.findTable,
        pushUndo: deps.pushUndo,
        recalculate: deps.recalculate,
        remapReferencesToTable: deps.remapReferencesToTable,
        remapRowIdx: deps.remapRowIdx,
        remapColIdx: deps.remapColIdx,
    });

    const { sortColumn } = createTableSort({
        findTable: deps.findTable,
        pushUndo: deps.pushUndo,
        recalculate: deps.recalculate,
        remapReferencesToTable: deps.remapReferencesToTable,
    });

    // ── Bulk selection operations ────────────────────────────────────────────

    function deleteSelectedRows(): void {
        const sr = deps.findNormalizedSelection();
        if (sr === null) return;
        const table = deps.findTable(sr.tableId);
        if (table === null) return;
        if (sr.startCol !== 0 || sr.endCol !== table.columns.length - 1) return;
        const count = sr.endRow - sr.startRow + 1;
        if (count >= table.rows.length) return;
        deps.pushUndo();
        for (let rowIdx = sr.endRow; rowIdx >= sr.startRow; rowIdx--) deleteRow(sr.tableId, rowIdx);
        if (state.activeCell.value?.tableId === sr.tableId) {
            state.activeCell.value.row = Math.min(sr.startRow, table.rows.length - 1);
            state.activeCell.value.col = 0;
        }
        state.selectionRange.value = null;
    }

    function deleteSelectedColumns(): void {
        const sr = deps.findNormalizedSelection();
        if (sr === null) return;
        const table = deps.findTable(sr.tableId);
        if (table === null) return;
        if (sr.startRow !== 0 || sr.endRow !== table.rows.length - 1) return;
        const count = sr.endCol - sr.startCol + 1;
        if (count >= table.columns.length) return;
        deps.pushUndo();
        for (let colIdx = sr.endCol; colIdx >= sr.startCol; colIdx--) deleteColumn(sr.tableId, colIdx);
        if (state.activeCell.value?.tableId === sr.tableId) {
            state.activeCell.value.col = Math.min(sr.startCol, table.columns.length - 1);
            state.activeCell.value.row = 0;
        }
        state.selectionRange.value = null;
    }

    return {
        addTable,
        addImportedTable,
        removeTable,
        renameTable,
        moveTable,
        addRow,
        inheritColumnFormulas,
        addColumn,
        isRowEmpty,
        isColumnEmpty,
        removeLastRowIfEmpty,
        removeLastColumnIfEmpty,
        deleteRow,
        deleteColumn,
        insertRowAt,
        insertColumnAt,
        reorderRow,
        reorderRows,
        reorderColumn,
        reorderColumns,
        sortColumn,
        deleteSelectedRows,
        deleteSelectedColumns,
    };
}

/**
 * A file's rows as cells, each typed as if it had been typed, by the file's
 * convention where it has one. A column's dates follow the order the column
 * proves, since the system's region says nothing about where the file was made.
 */
function toTypedRows(rows: string[][], columnCount: number, decimalMark: DecimalMark | null): Cell[][] {
    const columnOptions = Array.from({ length: columnCount }, (_, col): DetectOptions => {
        const dateOrder = findColumnDateOrder(rows.map((row) => row[col] ?? ''));
        return { ...(decimalMark === null ? {} : { decimalMark }), ...(dateOrder === null ? {} : { dateOrder }) };
    });
    return rows.map((row) => columnOptions.map((options, col): Cell => toTypedValue(row[col] ?? '', options)));
}
