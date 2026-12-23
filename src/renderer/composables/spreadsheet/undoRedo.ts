/**
 * createUndoRedo — undo/redo stack management with auto-nesting and batch support.
 * Owns: undo/redo stacks, snapshot/restore, canUndo/canRedo updates.
 * Does NOT own: reactive state (state.ts), recalculation (formulaEngine.ts).
 */
import { parseCanvases } from '@/renderer/composables/spreadsheet/documentSchema';
import type { SpreadsheetCoreState } from '@/renderer/composables/spreadsheet/state';

export type SpreadsheetUndoRedo = {
    pushUndo: () => void;
    startUndoBatch: () => void;
    endUndoBatch: () => void;
    undo: () => void;
    redo: () => void;
    clearHistory: () => void;
};

type UndoRedoDeps = {
    recalculate: () => void;
};

const MAX_UNDO = 100;

// 256 MB at two bytes a character: a few steps of a large imported table, rather than a hundred
const MAX_HISTORY_CHARS = 128 * 1024 * 1024;

export function createUndoRedo(state: SpreadsheetCoreState, deps: UndoRedoDeps): SpreadsheetUndoRedo {
    const undoStack: string[] = [];
    const redoStack: string[] = [];
    // Both stacks, so a redo stack built by undoing counts against the same budget
    let historyChars = 0;
    let undoNesting = 0;
    let undoBatchActive = false;

    // JSON, not structuredClone: state can hold reactive proxies, which JSON reads
    // through and structuredClone refuses.
    function snapshotState(): string {
        return JSON.stringify(state.canvases.value);
    }

    function restoreState(snapshot: string): void {
        state.canvases.value = parseCanvases(snapshot);
        if (state.canvases.value.find((c): boolean => c.id === state.activeCanvasId.value) === undefined) {
            const first = state.canvases.value[0];
            if (first !== undefined) state.activeCanvasId.value = first.id;
        }
        deps.recalculate();
    }

    function pushUndo(): void {
        if (undoNesting > 0) return;
        undoNesting++;
        clearRedo();
        pushUndoSnapshot(snapshotState());
        state.canUndo.value = undoStack.length > 0;
        state.canRedo.value = false;
        state.isDirty.value = true;
        queueMicrotask((): void => {
            undoNesting = 0;
        });
    }

    function startUndoBatch(): void {
        if (!undoBatchActive) {
            pushUndo();
            undoBatchActive = true;
        }
    }

    function endUndoBatch(): void {
        undoBatchActive = false;
    }

    function undo(): void {
        const prev = undoStack.pop();
        if (prev === undefined) return;
        historyChars -= prev.length;
        const current = snapshotState();
        redoStack.push(current);
        historyChars += current.length;
        restoreState(prev);
        state.canUndo.value = undoStack.length > 0;
        state.canRedo.value = redoStack.length > 0;
    }

    function redo(): void {
        const next = redoStack.pop();
        if (next === undefined) return;
        historyChars -= next.length;
        pushUndoSnapshot(snapshotState());
        restoreState(next);
        state.canUndo.value = undoStack.length > 0;
        state.canRedo.value = redoStack.length > 0;
    }

    // Every snapshot is a whole set of canvases, so one left over from a document
    // that was replaced would bring that document back over the new one.
    function clearHistory(): void {
        undoStack.length = 0;
        redoStack.length = 0;
        historyChars = 0;
        state.canUndo.value = false;
        state.canRedo.value = false;
    }

    // The latest step stays however large it is: an edit with no undo would be worse than the memory
    function pushUndoSnapshot(snapshot: string): void {
        undoStack.push(snapshot);
        historyChars += snapshot.length;
        while (undoStack.length > 1 && (undoStack.length > MAX_UNDO || historyChars > MAX_HISTORY_CHARS)) {
            historyChars -= undoStack.shift()?.length ?? 0;
        }
    }

    function clearRedo(): void {
        for (const snapshot of redoStack) historyChars -= snapshot.length;
        redoStack.length = 0;
    }

    return { pushUndo, startUndoBatch, endUndoBatch, undo, redo, clearHistory };
}
