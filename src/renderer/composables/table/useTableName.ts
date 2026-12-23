/**
 * useTableName — renaming a table from the name above it.
 * Owns: whether the name is being edited, the text typed so far, commit and cancel.
 * Does NOT own: storing the name (useSpreadsheet), dragging the table by its name (useTableStructure).
 */
import { nextTick, ref, type Ref, type ShallowRef } from 'vue';

import type { SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

type TableName = {
    editingName: Ref<boolean>;
    localName: Ref<string>;
    startNameEdit: () => void;
    commitName: () => void;
    cancelNameEdit: () => void;
};

export function useTableName(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    nameInput: Readonly<ShallowRef<HTMLInputElement | null>>,
): TableName {
    const editingName = ref(false);
    const localName = ref(table.value.name);

    function startNameEdit(): void {
        localName.value = table.value.name;
        editingName.value = true;
        void nextTick((): void => nameInput.value?.select());
    }

    function commitName(): void {
        editingName.value = false;
        if (localName.value.trim() !== '') ss.renameTable(table.value.id, localName.value.trim());
    }

    function cancelNameEdit(): void {
        editingName.value = false;
        localName.value = table.value.name;
    }

    return { editingName, localName, startNameEdit, commitName, cancelNameEdit };
}
