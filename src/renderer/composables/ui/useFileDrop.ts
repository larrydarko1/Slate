/**
 * useFileDrop — files dropped anywhere on the window: a .slate opens, a CSV becomes a table.
 *
 * Listens on `window` from mount to unmount. A drag carrying no files, such as
 * text dragged into a field, is left to the browser.
 */
import { onBeforeUnmount, onMounted } from 'vue';

import { notify } from '@/renderer/composables/ui/useNotifications';
import { CSV_EXTENSIONS, hasCsvExtension } from '@/schemas/csv';
import { SLATE_EXTENSION } from '@/schemas/file';

type FileDropActions = {
    loadFileFromPath: (filePath: string) => Promise<boolean>;
    importCsvFromPath: (filePath: string) => Promise<boolean>;
};

const UNSUPPORTED = `The file could not be opened. Slate opens .slate files, and adds ${CSV_EXTENSIONS.join(', ')} files as tables.`;

export function useFileDrop(actions: FileDropActions): void {
    function handleDragOver(event: DragEvent): void {
        if (!carriesFiles(event)) return;
        // Without this the drop never fires, and Chromium tries to navigate to the file instead
        event.preventDefault();
        if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy';
    }

    function handleDrop(event: DragEvent): void {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        void openAll([...(event.dataTransfer?.files ?? [])]);
    }

    // One at a time, in order: each table steps down from the last, and a .slate replaces what came before it
    async function openAll(files: File[]): Promise<void> {
        for (const file of files) await openDropped(file);
    }

    async function openDropped(file: File): Promise<void> {
        const filePath = window.electronAPI?.pathForFile(file) ?? '';
        if (filePath.endsWith(SLATE_EXTENSION)) await actions.loadFileFromPath(filePath);
        else if (hasCsvExtension(filePath)) await actions.importCsvFromPath(filePath);
        else notify.error(UNSUPPORTED);
    }

    onMounted((): void => {
        window.addEventListener('dragover', handleDragOver);
        window.addEventListener('drop', handleDrop);
    });

    onBeforeUnmount((): void => {
        window.removeEventListener('dragover', handleDragOver);
        window.removeEventListener('drop', handleDrop);
    });
}

function carriesFiles(event: DragEvent): boolean {
    return event.dataTransfer?.types.includes('Files') === true;
}
