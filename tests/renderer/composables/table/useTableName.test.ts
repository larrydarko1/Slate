import { beforeEach, describe, expect, it } from 'vitest';
import { nextTick, ref, shallowRef, type Ref, type ShallowRef } from 'vue';

import { useTableName } from '@/renderer/composables/table/useTableName';
import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

describe('useTableName', () => {
    let ss: SpreadsheetState;
    let table: Ref<SpreadsheetTable>;
    let nameInput: ShallowRef<HTMLInputElement | null>;
    let tableName: ReturnType<typeof useTableName>;

    beforeEach(() => {
        ss = useSpreadsheet();
        ss.addTable();
        table = ref(ss.tables.value[0]!);
        nameInput = shallowRef(null);
        tableName = useTableName(table, ss, nameInput);
    });

    it('starts from the current name and selects it for typing over', async () => {
        const input = document.createElement('input');
        input.value = 'Table 1';
        nameInput.value = input;
        tableName.localName.value = 'stale';
        tableName.startNameEdit();
        expect(tableName.editingName.value).toBe(true);
        expect(tableName.localName.value).toBe('Table 1');
        await nextTick();
        expect([input.selectionStart, input.selectionEnd]).toStrictEqual([0, 7]);
    });

    it('renames the table to the typed name, trimmed', () => {
        tableName.startNameEdit();
        tableName.localName.value = '  Budget  ';
        tableName.commitName();
        expect(tableName.editingName.value).toBe(false);
        expect(table.value.name).toBe('Budget');
    });

    it('keeps the old name when the typed one is blank', () => {
        tableName.startNameEdit();
        tableName.localName.value = '   ';
        tableName.commitName();
        expect(tableName.editingName.value).toBe(false);
        expect(table.value.name).toBe('Table 1');
    });

    it('drops what was typed on cancel', () => {
        tableName.startNameEdit();
        tableName.localName.value = 'Budget';
        tableName.cancelNameEdit();
        expect(tableName.editingName.value).toBe(false);
        expect(tableName.localName.value).toBe('Table 1');
        expect(table.value.name).toBe('Table 1');
    });
});
