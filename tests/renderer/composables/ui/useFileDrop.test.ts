import { mount, type VueWrapper } from '@vue/test-utils';
import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { defineComponent, h } from 'vue';

import { useFileDrop } from '@/renderer/composables/ui/useFileDrop';
import { notify } from '@/renderer/composables/ui/useNotifications';
import { stubElectronApi } from '@test-utils';

type Actions = Parameters<typeof useFileDrop>[0];

/**
 * A drag event as Chromium dispatches it on the window. jsdom has no DragEvent or
 * DataTransfer, so the transfer is attached the way the browser exposes it: a
 * read-only property carrying the kinds of data and the files.
 */
function dragEvent(type: 'dragover' | 'drop', { types, files }: { types: string[]; files: File[] }): Event {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types, files, dropEffect: 'none' } });
    return event;
}

function dropFiles(...names: string[]): Event {
    const event = dragEvent('drop', { types: ['Files'], files: names.map((name) => new File([''], name)) });
    window.dispatchEvent(event);
    return event;
}

function settle(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('useFileDrop', () => {
    let actions: { [K in keyof Actions]: MockInstance<Actions[K]> & Actions[K] };
    let wrapper: VueWrapper;
    let notifyError: MockInstance<typeof notify.error>;

    beforeEach(() => {
        // Dropped files carry their path in the name here, so the stub hands it back
        stubElectronApi({ pathForFile: vi.fn((file: File) => `/drop/${file.name}`) });
        notifyError = vi.spyOn(notify, 'error').mockImplementation(() => {});
        actions = {
            loadFileFromPath: vi.fn<Actions['loadFileFromPath']>().mockResolvedValue(true),
            importCsvFromPath: vi.fn<Actions['importCsvFromPath']>().mockResolvedValue(true),
        };
        const Host = defineComponent({
            setup(): () => ReturnType<typeof h> {
                useFileDrop(actions);
                return () => h('div');
            },
        });
        wrapper = mount(Host);
    });

    afterEach(() => {
        wrapper.unmount();
        delete window.electronAPI;
        vi.restoreAllMocks();
    });

    it('opens a dropped .slate file', async () => {
        dropFiles('budget.slate');
        await settle();
        expect(actions.loadFileFromPath).toHaveBeenCalledWith('/drop/budget.slate');
        expect(actions.importCsvFromPath).not.toHaveBeenCalled();
    });

    it.each(['jobs.csv', 'JOBS.TSV', 'export.txt'])('adds a dropped %s as a table', async (name) => {
        dropFiles(name);
        await settle();
        expect(actions.importCsvFromPath).toHaveBeenCalledWith(`/drop/${name}`);
        expect(actions.loadFileFromPath).not.toHaveBeenCalled();
    });

    it('handles several files one after another, in the order dropped', async () => {
        const order: string[] = [];
        let finishFirst = (): void => {};
        actions.importCsvFromPath.mockImplementation(async (filePath) => {
            order.push(`start ${filePath}`);
            if (filePath === '/drop/a.csv') await new Promise<void>((resolve) => (finishFirst = resolve));
            order.push(`end ${filePath}`);
            return true;
        });
        dropFiles('a.csv', 'b.csv');
        await settle();
        expect(order).toEqual(['start /drop/a.csv']);
        finishFirst();
        await settle();
        expect(order).toEqual(['start /drop/a.csv', 'end /drop/a.csv', 'start /drop/b.csv', 'end /drop/b.csv']);
    });

    it('says which files Slate takes when one is something else', async () => {
        dropFiles('photo.png');
        await settle();
        expect(notifyError).toHaveBeenCalledWith(
            'The file could not be opened. Slate opens .slate files, and adds .csv, .tsv, .txt files as tables.',
        );
        expect(actions.loadFileFromPath).not.toHaveBeenCalled();
        expect(actions.importCsvFromPath).not.toHaveBeenCalled();
    });

    it('takes over a drop of files, so the window never navigates to one', () => {
        expect(dropFiles('budget.slate').defaultPrevented).toBe(true);
    });

    it('accepts a drag of files as a copy while it passes over the window', () => {
        const over = dragEvent('dragover', { types: ['Files'], files: [] });
        window.dispatchEvent(over);
        expect(over.defaultPrevented).toBe(true);
        expect(Reflect.get(Reflect.get(over, 'dataTransfer'), 'dropEffect')).toBe('copy');
    });

    it('leaves a drag of text to the browser', async () => {
        const over = dragEvent('dragover', { types: ['text/plain'], files: [] });
        const drop = dragEvent('drop', { types: ['text/plain'], files: [] });
        window.dispatchEvent(over);
        window.dispatchEvent(drop);
        await settle();
        expect(over.defaultPrevented).toBe(false);
        expect(drop.defaultPrevented).toBe(false);
        expect(notifyError).not.toHaveBeenCalled();
    });

    it('stops listening once unmounted', async () => {
        wrapper.unmount();
        expect(dropFiles('budget.slate').defaultPrevented).toBe(false);
        await settle();
        expect(actions.loadFileFromPath).not.toHaveBeenCalled();
    });
});
