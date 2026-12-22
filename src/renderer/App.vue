<script setup lang="ts">
import { provide, onMounted, onBeforeUnmount } from 'vue';

import CanvasTabs from '@/renderer/components/CanvasTabs.vue';
import CanvasWorkspace from '@/renderer/components/CanvasWorkspace.vue';
import FormatBar from '@/renderer/components/FormatBar.vue';
import FormulaBar from '@/renderer/components/FormulaBar.vue';
import NotificationCenter from '@/renderer/components/NotificationCenter.vue';
import Toolbar from '@/renderer/components/Toolbar.vue';
import { useSpreadsheet, SPREADSHEET_KEY } from '@/renderer/composables/useSpreadsheet';

// The inputs the browser keeps a typing history for; a checkbox or colour well has none
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);

const ss = useSpreadsheet();

// Asked through the main process's message box: a native confirm() would freeze the window.
const handleNewFile = async (): Promise<void> => {
    if (!ss.isDirty.value) {
        ss.newFile();
        return;
    }
    const confirmed = await window.electronAPI?.showConfirmDialog({
        message: 'Create a new file?',
        detail: 'Any unsaved changes will be lost.',
        confirmLabel: 'New File',
    });
    if (confirmed === true) ss.newFile();
};

/**
 * File and zoom shortcuts. Bound to `window` rather than to the shell element:
 * these are application-wide accelerators, and a listener on a `<div>` only
 * fires while focus happens to be inside it.
 */
const handleKeydown = (e: KeyboardEvent): void => {
    const isMac = navigator.platform.toUpperCase().includes('MAC');
    const modifier = isMac ? e.metaKey : e.ctrlKey;

    if (!modifier) return;

    switch (e.key.toLowerCase()) {
        case 's':
            e.preventDefault();
            if (e.shiftKey) void ss.saveAsFile();
            else void ss.saveFile();
            break;
        case 'o':
            e.preventDefault();
            void ss.openFile();
            break;
        case 'n':
            e.preventDefault();
            void handleNewFile();
            break;
        case '=':
        case '+':
            e.preventDefault();
            ss.zoomIn();
            break;
        case '-':
            e.preventDefault();
            ss.zoomOut();
            break;
        case '0':
            e.preventDefault();
            ss.resetZoom();
            break;
        case '1':
            e.preventDefault();
            ss.showAll();
            break;
        case 'z':
            // Undo while typing takes back the typing, the way every text field does
            if (isTextField(e.target)) break;
            e.preventDefault();
            if (e.shiftKey) ss.redo();
            else ss.undo();
            break;
    }
};

function isTextField(target: EventTarget | null): boolean {
    if (target instanceof HTMLTextAreaElement) return true;
    return target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type);
}

provide(SPREADSHEET_KEY, ss);

onMounted((): void => {
    // A blank canvas gives the user nowhere to start, and the table put there is not their work to lose
    if (ss.tables.value.length === 0) {
        ss.addTable();
        ss.isDirty.value = false;
    }

    // Files the OS opened with Slate: a double-click, Open with, or a drop on the Dock icon
    window.electronAPI?.onOpenFile((filePath: string): void => {
        void ss.loadFileFromPath(filePath);
    });

    window.addEventListener('keydown', handleKeydown);
});

onBeforeUnmount((): void => {
    window.removeEventListener('keydown', handleKeydown);
});
</script>

<template>
    <div class="app-shell">
        <Toolbar
            @add-table="ss.addTable()"
            @add-text-box="ss.addTextBox()"
            @add-chart="ss.addChart()"
            @new-file="handleNewFile"
            @open-file="ss.openFile"
            @save-file="ss.saveFile"
            @import-csv="ss.importCsv" />
        <FormatBar
            @merge-cells="ss.mergeSelection"
            @unmerge-cells="ss.unmergeSelection" />
        <FormulaBar />
        <CanvasWorkspace />
        <CanvasTabs />
        <NotificationCenter />
    </div>
</template>

<style scoped lang="scss">
.app-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: $color-bg;
    outline: none;
}
</style>
