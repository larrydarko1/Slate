import { afterEach, describe, it, expect, beforeEach } from 'vitest';

import { dateToSerial, setDateLocale } from '@/renderer/composables/spreadsheet/engine/dates';
import { setNumberLocale } from '@/renderer/composables/spreadsheet/engine/numbers';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';

/**
 * Driven through the assembled orchestrator rather than the factory in
 * isolation: row and column edits have to rewrite formulas and merged regions
 * at the same time, and those live in other modules. A table test that stubs
 * them out asserts the half that cannot break.
 */
function firstTable(ss: SpreadsheetState) {
    return ss.tables.value[0];
}

describe('tables', () => {
    let ss: SpreadsheetState;
    let id: string;

    beforeEach(() => {
        ss = useSpreadsheet();
        ss.addTable();
        id = firstTable(ss)!.id;
    });

    afterEach(() => {
        setNumberLocale('');
        setDateLocale('');
    });

    describe('CRUD', () => {
        it('creates a table with the default 5x8 grid', () => {
            const table = firstTable(ss);
            expect(table!.columns).toHaveLength(5);
            expect(table!.rows).toHaveLength(8);
            expect(table!.rows[0]).toHaveLength(5);
        });

        it('numbers each new table', () => {
            ss.addTable();
            expect(ss.tables.value.map((t) => t.name)).toEqual(['Table 1', 'Table 2']);
        });

        it('stacks each new table above the last', () => {
            ss.addTable();
            expect(ss.tables.value[1]!.zIndex).toBeGreaterThan(ss.tables.value[0]!.zIndex);
        });

        it('removes a table', () => {
            ss.addTable();
            ss.removeTable(id);
            expect(ss.tables.value).toHaveLength(1);
            expect(ss.tables.value[0]!.name).toBe('Table 2');
        });

        it('clears the active cell when its table is removed', () => {
            ss.selectCell(id, 0, 0);
            ss.removeTable(id);
            expect(ss.activeCell.value).toBeNull();
        });

        it('leaves the active cell alone when a different table is removed', () => {
            ss.addTable();
            ss.selectCell(id, 1, 1);
            ss.removeTable(ss.tables.value[1]!.id);
            expect(ss.activeCell.value).toEqual({ tableId: id, col: 1, row: 1 });
        });

        it('renames a table', () => {
            ss.renameTable(id, 'Sales');
            expect(firstTable(ss)!.name).toBe('Sales');
        });

        it('rewrites references when a table is renamed', () => {
            ss.addTable();
            const other = ss.tables.value[1];
            ss.setCellValue(id, 0, 0, '7');
            ss.setCellValue(other!.id, 0, 0, '=Table 1::A1');
            ss.renameTable(id, 'Renamed');
            expect(ss.getRawValue(other!.id, 0, 0)).toContain('Renamed');
            expect(ss.getDisplayValue(other!.id, 0, 0)).toBe('7');
        });

        it('ignores a rename to the same name', () => {
            ss.renameTable(id, 'Table 1');
            expect(firstTable(ss)!.name).toBe('Table 1');
        });

        it('ignores a rename of an unknown table', () => {
            ss.renameTable('nope', 'X');
            expect(firstTable(ss)!.name).toBe('Table 1');
        });

        it('moves a table', () => {
            ss.moveTable(id, 42, 84);
            expect(firstTable(ss)!.x).toBe(42);
            expect(firstTable(ss)!.y).toBe(84);
        });

        it('ignores a move of an unknown table', () => {
            const { x, y } = firstTable(ss)!;
            ss.moveTable('nope', 1, 1);
            expect(firstTable(ss)!.x).toBe(x);
            expect(firstTable(ss)!.y).toBe(y);
        });
    });

    describe('importing rows', () => {
        function imported(ss: SpreadsheetState) {
            return ss.tables.value[ss.tables.value.length - 1]!;
        }

        it('builds a table from the rows, its first row the header', () => {
            ss.addImportedTable({
                name: 'Sales',
                rows: [
                    ['Region', 'Total'],
                    ['North', '10'],
                ],
                decimalMark: null,
            });
            const table = imported(ss);
            expect(table.name).toBe('Sales');
            expect(table.headerRows).toBe(1);
            expect(table.columns).toHaveLength(2);
            expect(table.rows.map((row) => row.map((cell) => cell.value))).toEqual([
                ['Region', 'Total'],
                ['North', 10],
            ]);
        });

        it('reads each field as if typed, and keeps a formula as text', () => {
            ss.addImportedTable({ name: 'Mixed', rows: [['12.5', 'TRUE', '', '=SUM(A1:A2)']], decimalMark: null });
            expect(imported(ss).rows[0]!.map((cell) => [cell.cellType, cell.value, cell.formula])).toEqual([
                ['float', 12.5, undefined],
                ['boolean', 1, undefined],
                ['empty', null, undefined],
                ['text', '=SUM(A1:A2)', undefined],
            ]);
        });

        it.each([
            ['semicolon', ',', '1.234,5', 1234.5],
            ['comma', '.', '1,234.5', 1234.5],
        ] as const)(
            'reads the numbers of a %s file by its convention, whatever the region',
            (_, decimalMark, text, value) => {
                setNumberLocale(decimalMark === ',' ? 'en-US' : 'it-IT');
                ss.addImportedTable({ name: 'Prices', rows: [[text]], decimalMark });
                expect(imported(ss).rows[0]![0]).toMatchObject({ cellType: 'float', value });
            },
        );

        it('reads the numbers of a file whose separator says nothing in the region', () => {
            setNumberLocale('it-IT');
            ss.addImportedTable({ name: 'Prices', rows: [['1,5', '1.5']], decimalMark: null });
            expect(imported(ss).rows[0]!.map((cell) => [cell.cellType, cell.value])).toEqual([
                ['float', 1.5],
                ['text', '1.5'],
            ]);
        });

        it("reads a column's dates in the order one of them proves, whatever the region", () => {
            setDateLocale('it-IT');
            ss.addImportedTable({
                name: 'Orders',
                rows: [
                    ['Shipped', 'Paid'],
                    ['04/03/2026', '04/03/2026'],
                    ['12/25/2026', '25/12/2026'],
                ],
                decimalMark: null,
            });
            expect(
                imported(ss)
                    .rows.slice(1)
                    .map((row) => row.map((cell) => cell.value)),
            ).toEqual([
                [dateToSerial(2026, 4, 3), dateToSerial(2026, 3, 4)],
                [dateToSerial(2026, 12, 25), dateToSerial(2026, 12, 25)],
            ]);
        });

        it("reads a column's dates in the region's order when none of them proves one", () => {
            setDateLocale('en-US');
            ss.addImportedTable({ name: 'Orders', rows: [['04/03/2026']], decimalMark: null });
            expect(imported(ss).rows[0]![0]).toMatchObject({ cellType: 'date', value: dateToSerial(2026, 4, 3) });
        });

        it('pads short rows with empty cells to the widest row', () => {
            ss.addImportedTable({ name: 'Ragged', rows: [['a', 'b', 'c'], ['1']], decimalMark: null });
            expect(imported(ss).rows[1]!.map((cell) => cell.cellType)).toEqual(['integer', 'empty', 'empty']);
        });

        it('stacks the table above the others', () => {
            ss.addImportedTable({ name: 'Sales', rows: [['a']], decimalMark: null });
            expect(imported(ss).zIndex).toBeGreaterThan(firstTable(ss)!.zIndex);
        });

        it('gives a name already taken, in any case, the next free number', () => {
            ss.renameTable(id, 'sales');
            ss.addImportedTable({ name: 'Sales', rows: [['a']], decimalMark: null });
            ss.addImportedTable({ name: 'Sales', rows: [['a']], decimalMark: null });
            expect(ss.tables.value.map((t) => t.name)).toEqual(['sales', 'Sales 2', 'Sales 3']);
        });

        it('names a table whose file had no name', () => {
            ss.addImportedTable({ name: '  ', rows: [['a']], decimalMark: null });
            expect(imported(ss).name).toBe('Imported');
        });

        it('resolves a formula that named the table before it existed', () => {
            ss.setCellValue(id, 0, 0, '=Sales::A1');
            ss.addImportedTable({ name: 'Sales', rows: [['42']], decimalMark: null });
            expect(ss.getDisplayValue(id, 0, 0)).toBe('42');
        });

        it('is undone in one step', async () => {
            ss.addImportedTable({ name: 'Sales', rows: [['a'], ['b']], decimalMark: null });
            await Promise.resolve();
            ss.undo();
            expect(ss.tables.value.map((t) => t.name)).toEqual(['Table 1']);
        });
    });

    describe('rows and columns', () => {
        it('appends a row the width of the table', () => {
            ss.addRow(id);
            const table = firstTable(ss);
            expect(table!.rows).toHaveLength(9);
            expect(table!.rows[8]).toHaveLength(5);
        });

        it('appends a column to every row', () => {
            ss.addColumn(id);
            const table = firstTable(ss);
            expect(table!.columns).toHaveLength(6);
            expect(table!.rows.every((r) => r.length === 6)).toBe(true);
        });

        it('ignores add on an unknown table', () => {
            ss.addRow('nope');
            ss.addColumn('nope');
            expect(firstTable(ss)!.rows).toHaveLength(8);
        });

        it('reports an untouched row as empty', () => {
            expect(ss.isRowEmpty(id, 0)).toBe(true);
        });

        it('reports a row holding a value as not empty', () => {
            ss.setCellValue(id, 2, 0, 'x');
            expect(ss.isRowEmpty(id, 0)).toBe(false);
        });

        it('reports a row holding only a formula as not empty', () => {
            ss.setCellValue(id, 2, 0, '=1+1');
            expect(ss.isRowEmpty(id, 0)).toBe(false);
        });

        it('reports an out-of-range row as not empty', () => {
            expect(ss.isRowEmpty(id, 99)).toBe(false);
            expect(ss.isRowEmpty(id, -1)).toBe(false);
        });

        it('reports column emptiness the same way', () => {
            expect(ss.isColumnEmpty(id, 0)).toBe(true);
            ss.setCellValue(id, 0, 3, 'x');
            expect(ss.isColumnEmpty(id, 0)).toBe(false);
            expect(ss.isColumnEmpty(id, 99)).toBe(false);
        });

        it('trims a trailing empty row', () => {
            expect(ss.removeLastRowIfEmpty(id)).toBe(true);
            expect(firstTable(ss)!.rows).toHaveLength(7);
        });

        it('refuses to trim a trailing row that holds a value', () => {
            ss.setCellValue(id, 0, 7, 'keep');
            expect(ss.removeLastRowIfEmpty(id)).toBe(false);
            expect(firstTable(ss)!.rows).toHaveLength(8);
        });

        it('refuses to trim a trailing row covered by a merge', () => {
            ss.mergeCells(id, 0, 6, 1, 7);
            expect(ss.removeLastRowIfEmpty(id)).toBe(false);
        });

        it('refuses to trim the last remaining row', () => {
            for (let i = 0; i < 7; i++) ss.removeLastRowIfEmpty(id);
            expect(firstTable(ss)!.rows).toHaveLength(1);
            expect(ss.removeLastRowIfEmpty(id)).toBe(false);
        });

        it('pulls the active cell back when the row under it is trimmed', () => {
            ss.selectCell(id, 0, 7);
            ss.removeLastRowIfEmpty(id);
            expect(ss.activeCell.value?.row).toBe(6);
        });

        it('trims a trailing empty column the same way', () => {
            expect(ss.removeLastColumnIfEmpty(id)).toBe(true);
            expect(firstTable(ss)!.columns).toHaveLength(4);
            ss.setCellValue(id, 3, 0, 'keep');
            expect(ss.removeLastColumnIfEmpty(id)).toBe(false);
        });

        it('refuses to trim a trailing column covered by a merge', () => {
            ss.mergeCells(id, 3, 0, 4, 1);
            expect(ss.removeLastColumnIfEmpty(id)).toBe(false);
        });

        it('pulls the active cell back when the column under it is trimmed', () => {
            ss.selectCell(id, 4, 0);
            ss.removeLastColumnIfEmpty(id);
            expect(ss.activeCell.value?.col).toBe(3);
        });

        it('deletes a row and shifts the ones below it up', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.setCellValue(id, 0, 1, 'b');
            ss.deleteRow(id, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('b');
            expect(firstTable(ss)!.rows).toHaveLength(7);
        });

        it('refuses to delete the only row', () => {
            for (let i = 0; i < 7; i++) ss.deleteRow(id, 0);
            expect(firstTable(ss)!.rows).toHaveLength(1);
            ss.deleteRow(id, 0);
            expect(firstTable(ss)!.rows).toHaveLength(1);
        });

        it('deletes a column and shifts the ones right of it left', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.setCellValue(id, 1, 0, 'b');
            ss.deleteColumn(id, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('b');
            expect(firstTable(ss)!.columns).toHaveLength(4);
        });

        it('refuses to delete the only column', () => {
            for (let i = 0; i < 4; i++) ss.deleteColumn(id, 0);
            expect(firstTable(ss)!.columns).toHaveLength(1);
            ss.deleteColumn(id, 0);
            expect(firstTable(ss)!.columns).toHaveLength(1);
        });

        it('drops a single-row merge when that row is deleted', () => {
            ss.mergeCells(id, 0, 2, 2, 2);
            ss.deleteRow(id, 2);
            expect(firstTable(ss)!.mergedRegions).toHaveLength(0);
        });

        it('shrinks a multi-row merge when a row inside it is deleted', () => {
            ss.mergeCells(id, 0, 1, 1, 3);
            ss.deleteRow(id, 2);
            expect(firstTable(ss)!.mergedRegions[0]).toMatchObject({ startRow: 1, endRow: 2 });
        });

        it('shifts a merge up when a row above it is deleted', () => {
            ss.mergeCells(id, 0, 4, 1, 5);
            ss.deleteRow(id, 0);
            expect(firstTable(ss)!.mergedRegions[0]).toMatchObject({ startRow: 3, endRow: 4 });
        });

        it('inserts a row at a position', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.insertRowAt(id, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('');
            expect(ss.getDisplayValue(id, 0, 1)).toBe('a');
            expect(firstTable(ss)!.rows).toHaveLength(9);
        });

        it('inserts a column at a position', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.insertColumnAt(id, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('');
            expect(ss.getDisplayValue(id, 1, 0)).toBe('a');
            expect(firstTable(ss)!.columns).toHaveLength(6);
        });

        describe('inheriting column formulas', () => {
            /** Column A holds 1..rows; column B doubles it in every row. */
            function calculatedColumn(): number {
                const rows = firstTable(ss)!.rows.length;
                for (let r = 0; r < rows; r++) {
                    ss.setCellValue(id, 0, r, String(r + 1));
                    ss.setCellValue(id, 1, r, `=A${r + 1}*2`);
                }
                return rows;
            }

            it('extends a column whose rows share a formula onto a new row', () => {
                const rows = calculatedColumn();
                ss.setCellFormat(id, 1, rows - 1, { bold: true });
                ss.addRow(id);
                ss.setCellValue(id, 0, rows, '50');
                expect(ss.getRawValue(id, 1, rows)).toBe(`=A${rows + 1}*2`);
                expect(ss.getDisplayValue(id, 1, rows)).toBe('100');
                expect(ss.findCell(id, 1, rows)?.format).toEqual({ bold: true });
                expect(ss.getRawValue(id, 0, rows)).toBe('50');
            });

            it('extends it onto a row inserted below two calculated rows', () => {
                calculatedColumn();
                ss.insertRowAt(id, 2);
                expect(ss.getRawValue(id, 1, 2)).toBe('=A3*2');
            });

            it('does not copy a formula found in only one row above', () => {
                const rows = firstTable(ss)!.rows.length;
                ss.setCellValue(id, 1, rows - 1, '=SUM(A1:A7)');
                ss.addRow(id);
                expect(ss.getRawValue(id, 1, rows)).toBe('');
            });

            it('does not copy formulas that differ from row to row', () => {
                const rows = firstTable(ss)!.rows.length;
                ss.setCellValue(id, 1, rows - 2, '=A1');
                ss.setCellValue(id, 1, rows - 1, '=A1');
                ss.addRow(id);
                expect(ss.getRawValue(id, 1, rows)).toBe('');
            });

            it('matches formulas however their references are cased', () => {
                const rows = firstTable(ss)!.rows.length;
                ss.setCellValue(id, 1, rows - 2, `=a${rows - 1}`);
                ss.setCellValue(id, 1, rows - 1, `=a${rows}`);
                ss.addRow(id);
                expect(ss.getRawValue(id, 1, rows)).toBe(`=A${rows + 1}`);
            });

            it('adds a plain row when asked not to inherit, and inherits later on request', () => {
                const rows = calculatedColumn();
                ss.addRow(id, { inheritFormulas: false });
                ss.addRow(id, { inheritFormulas: false });
                expect(ss.getRawValue(id, 1, rows)).toBe('');
                ss.inheritColumnFormulas(id, rows, rows + 1);
                expect(ss.getRawValue(id, 1, rows + 1)).toBe(`=A${rows + 2}*2`);
            });
        });

        describe('keeping references pointed at the same cells', () => {
            it('re-points a formula across a row insert', () => {
                ss.setCellValue(id, 0, 3, '9');
                ss.setCellValue(id, 1, 0, '=A4');
                ss.insertRowAt(id, 0);
                expect(ss.getRawValue(id, 1, 1)).toBe('=A5');
                expect(ss.getDisplayValue(id, 1, 1)).toBe('9');
            });

            it('re-points a formula across a column insert', () => {
                ss.setCellValue(id, 1, 0, '9');
                ss.setCellValue(id, 0, 1, '=B1');
                ss.insertColumnAt(id, 1);
                expect(ss.getRawValue(id, 0, 1)).toBe('=C1');
                expect(ss.getDisplayValue(id, 0, 1)).toBe('9');
            });

            it('shrinks a sum when a row inside it is deleted', () => {
                for (const r of [0, 1, 2]) ss.setCellValue(id, 0, r, String(r + 1));
                ss.setCellValue(id, 1, 0, '=SUM(A1:A3)');
                ss.deleteRow(id, 1);
                expect(ss.getRawValue(id, 1, 0)).toBe('=SUM(A1:A2)');
                expect(ss.getDisplayValue(id, 1, 0)).toBe('4');
            });

            it('shows #REF! for a reference to a deleted column', () => {
                ss.setCellValue(id, 1, 0, '5');
                ss.setCellValue(id, 0, 0, '=B1*2');
                ss.deleteColumn(id, 1);
                expect(ss.getRawValue(id, 0, 0)).toBe('=#REF!*2');
                expect(ss.getDisplayValue(id, 0, 0)).toBe('#REF!');
            });

            it('re-points a reference from another table', () => {
                ss.renameTable(id, 'Data');
                ss.addTable();
                const other = ss.tables.value[1]!.id;
                ss.setCellValue(id, 0, 2, '7');
                ss.setCellValue(other, 0, 0, '=Data::A3');
                ss.insertRowAt(id, 0);
                expect(ss.getRawValue(other, 0, 0)).toBe('=Data::A4');
                ss.deleteRow(id, 3);
                // The whole reference goes, prefix included: Data::#REF! would not parse.
                expect(ss.getRawValue(other, 0, 0)).toBe('=#REF!');
            });
        });
    });

    describe('reordering', () => {
        beforeEach(() => {
            for (let r = 0; r < 4; r++) ss.setCellValue(id, 0, r, `r${r}`);
        });

        it('moves a row down', () => {
            ss.reorderRow(id, 0, 2);
            expect(ss.getDisplayValue(id, 0, 2)).toBe('r0');
        });

        it('moves a row up', () => {
            ss.reorderRow(id, 3, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('r3');
        });

        it('moves a block of rows', () => {
            ss.reorderRows(id, 0, 1, 3);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('r2');
        });

        it('moves a column', () => {
            ss.setCellValue(id, 1, 0, 'c1');
            ss.reorderColumn(id, 1, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('c1');
        });

        it('moves a block of columns', () => {
            ss.setCellValue(id, 1, 0, 'c1');
            ss.setCellValue(id, 2, 0, 'c2');
            ss.reorderColumns(id, 1, 2, 0);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('c1');
            expect(ss.getDisplayValue(id, 1, 0)).toBe('c2');
        });

        it('keeps a reference from another table on the row it named', () => {
            ss.renameTable(id, 'Data');
            ss.addTable();
            const other = ss.tables.value[1]!.id;
            ss.setCellValue(other, 0, 0, '=Data::A1');
            ss.reorderRow(id, 0, 2);
            expect(ss.getRawValue(other, 0, 0)).toBe('=Data::A3');
            expect(ss.getDisplayValue(other, 0, 0)).toBe('r0');
        });

        it('ignores a reorder on an unknown table', () => {
            ss.reorderRow('nope', 0, 1);
            expect(ss.getDisplayValue(id, 0, 0)).toBe('r0');
        });
    });

    describe('sorting', () => {
        // Row 0 is the header row (`headerRows: 1` by default) and never sorts,
        // so every fixture here starts at row 1.
        beforeEach(() => {
            ss.setCellValue(id, 0, 0, 'Header');
            ss.setCellValue(id, 0, 1, '3');
            ss.setCellValue(id, 0, 2, '1');
            ss.setCellValue(id, 0, 3, '2');
        });

        it('sorts a column ascending', () => {
            ss.sortColumn(id, 0, 'asc');
            expect([1, 2, 3].map((r) => ss.getDisplayValue(id, 0, r))).toEqual(['1', '2', '3']);
        });

        it('sorts a column descending', () => {
            ss.sortColumn(id, 0, 'desc');
            expect([1, 2, 3].map((r) => ss.getDisplayValue(id, 0, r))).toEqual(['3', '2', '1']);
        });

        it('leaves the header row in place', () => {
            ss.sortColumn(id, 0, 'asc');
            expect(ss.getDisplayValue(id, 0, 0)).toBe('Header');
        });

        it('sorts blank cells to the end', () => {
            ss.sortColumn(id, 0, 'asc');
            expect(ss.getDisplayValue(id, 0, 4)).toBe('');
        });

        it('carries the rest of the row along', () => {
            ss.setCellValue(id, 1, 1, 'three');
            ss.setCellValue(id, 1, 2, 'one');
            ss.setCellValue(id, 1, 3, 'two');
            ss.sortColumn(id, 0, 'asc');
            expect([1, 2, 3].map((r) => ss.getDisplayValue(id, 1, r))).toEqual(['one', 'two', 'three']);
        });

        it('sorts text case-insensitively', () => {
            ss.setCellValue(id, 1, 1, 'Pear');
            ss.setCellValue(id, 1, 2, 'apple');
            ss.setCellValue(id, 1, 3, 'Fig');
            ss.sortColumn(id, 1, 'asc');
            expect([1, 2, 3].map((r) => ss.getDisplayValue(id, 1, r))).toEqual(['apple', 'Fig', 'Pear']);
        });

        it('re-points a formula at the row it followed', () => {
            ss.setCellValue(id, 1, 1, '=A2');
            ss.sortColumn(id, 0, 'asc');
            expect(ss.getDisplayValue(id, 1, 3)).toBe('3');
        });

        it('ignores a sort on an unknown table', () => {
            ss.sortColumn('nope', 0, 'asc');
            expect(ss.getDisplayValue(id, 0, 1)).toBe('3');
        });
    });

    describe('deleting the selection', () => {
        it('deletes every selected row', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.setCellValue(id, 0, 2, 'c');
            ss.selectRow(id, 0);
            ss.extendRowSelection(id, 1);
            ss.deleteSelectedRows();
            expect(ss.getDisplayValue(id, 0, 0)).toBe('c');
            expect(firstTable(ss)!.rows).toHaveLength(6);
        });

        it('deletes every selected column', () => {
            ss.setCellValue(id, 0, 0, 'a');
            ss.setCellValue(id, 2, 0, 'c');
            ss.selectColumn(id, 0);
            ss.extendColumnSelection(id, 1);
            ss.deleteSelectedColumns();
            expect(ss.getDisplayValue(id, 0, 0)).toBe('c');
            expect(firstTable(ss)!.columns).toHaveLength(3);
        });

        it('does nothing with no selection', () => {
            ss.deleteSelectedRows();
            ss.deleteSelectedColumns();
            expect(firstTable(ss)!.rows).toHaveLength(8);
            expect(firstTable(ss)!.columns).toHaveLength(5);
        });
    });
});
