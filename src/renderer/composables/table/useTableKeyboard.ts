/**
 * useTableKeyboard — the keys a focused table answers: moving the selection,
 * clipboard shortcuts, cell controls, and starting an edit.
 * Owns: the table's keydown handler, focusing the cell editor once it renders.
 * Does NOT own: keys typed into the cell editor itself (SpreadsheetTable.vue),
 * what each action does to the data (useSpreadsheet).
 */
import { nextTick, type Ref, type ShallowRef } from 'vue';

import type { SpreadsheetState } from '@/renderer/composables/useSpreadsheet';
import type { SpreadsheetTable } from '@/renderer/types/spreadsheet';

type TableKeyboard = {
    onKeyDown: (e: KeyboardEvent) => void;
    focusCellEditor: (options: { select: boolean }) => void;
};

const ARROW_MOVES: Partial<Record<string, [number, number]>> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
};

export function useTableKeyboard(
    table: Ref<SpreadsheetTable>,
    ss: SpreadsheetState,
    cellInputRef: Readonly<ShallowRef<HTMLInputElement[] | null>>,
): TableKeyboard {
    /** The editor input exists only after the edit renders, hence the tick. */
    function focusCellEditor(options: { select: boolean }): void {
        void nextTick((): void => {
            const input = cellInputRef.value?.[0];
            if (input === undefined) return;
            input.focus();
            if (options.select) input.select();
        });
    }

    function onKeyDown(e: KeyboardEvent): void {
        // A key typed into the table's name is the name's, not a cell's
        if (ss.isEditing.value || e.target instanceof HTMLInputElement) return;
        if (ss.activeCell.value?.tableId !== table.value.id) return;

        const mod = e.metaKey || e.ctrlKey;
        if (mod && runClipboardShortcut(e.key)) {
            e.preventDefault();
            return;
        }
        if (!mod && ss.handleControlKey(e)) {
            e.preventDefault();
            return;
        }

        const arrow = ARROW_MOVES[e.key];
        if (arrow !== undefined) {
            e.preventDefault();
            ss.moveSelection(arrow[0], arrow[1]);
            return;
        }
        runEditingKey(e);
    }

    function runClipboardShortcut(key: string): boolean {
        if (key === 'c') void ss.copyCells();
        else if (key === 'x') void ss.cutCells();
        else if (key === 'v') void ss.pasteCells();
        else return false;
        return true;
    }

    function runEditingKey(e: KeyboardEvent): void {
        switch (e.key) {
            case 'Tab':
                e.preventDefault();
                ss.moveSelection(e.shiftKey ? -1 : 1, 0);
                break;
            case 'Enter':
                e.preventDefault();
                ss.startEditing();
                focusCellEditor({ select: true });
                break;
            case 'Delete':
            case 'Backspace':
                e.preventDefault();
                ss.clearActiveCell();
                break;
            default:
                if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    ss.startEditing(e.key);
                    focusCellEditor({ select: false });
                }
        }
    }

    return { onKeyDown, focusCellEditor };
}
