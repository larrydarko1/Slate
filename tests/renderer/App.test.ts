import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import App from '@/renderer/App.vue';
import type { ElectronAPI } from '@/schemas/electron';
import { rect, stubElectronApi } from '@test-utils';

/**
 * App is the only place the toolbar's events are wired to the spreadsheet, and
 * the only place the global keyboard shortcuts live — so it is mounted whole,
 * with its real children, rather than with stubs.
 */
describe('App', () => {
    let wrapper: VueWrapper;
    let api: ElectronAPI;

    const byTitle = (title: string) => wrapper.get(`[title="${title}"]`);

    function press(key: string, extra: KeyboardEventInit = {}): void {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, ...extra }));
    }

    beforeEach(() => {
        Object.defineProperty(window, 'matchMedia', {
            value: (query: string) => ({
                matches: false,
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            }),
            configurable: true,
            writable: true,
        });
        Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
        localStorage.clear();
        // attachTo appends to <body>; anything a previous test left behind would
        // otherwise still be matched by findAll.
        document.body.innerHTML = '';
        api = stubElectronApi();
        wrapper = mount(App, { attachTo: document.body });
    });

    afterEach(() => {
        wrapper.unmount();
        delete window.electronAPI;
        document.documentElement.removeAttribute('data-theme');
        vi.restoreAllMocks();
    });

    it('starts with one table so the canvas is not blank', async () => {
        await wrapper.vm.$nextTick();
        expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(1);
    });

    it('starts with nothing unsaved', async () => {
        await wrapper.vm.$nextTick();
        expect(wrapper.find('.unsaved-message').exists()).toBe(false);
    });

    it('opens a file from a fresh window without asking', async () => {
        press('o');
        await flushPromises();
        expect(api.readFile).toHaveBeenCalledWith('/tmp/book.slate');
        expect(api.showConfirmDialog).not.toHaveBeenCalled();
    });

    it('renders the whole shell', () => {
        expect(wrapper.find('.toolbar').exists()).toBe(true);
        expect(wrapper.find('.formula-bar').exists()).toBe(true);
        expect(wrapper.find('.canvas-workspace').exists()).toBe(true);
        expect(wrapper.find('.canvas-tabs').exists()).toBe(true);
    });

    describe('toolbar wiring', () => {
        // One table already exists: App seeds it on mount.
        it('adds a table', async () => {
            await byTitle('Add table').trigger('click');
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(2);
        });

        it('adds a text box', async () => {
            await byTitle('Add text box').trigger('click');
            expect(wrapper.find('.canvas-textbox').exists()).toBe(true);
        });

        it('adds a chart', async () => {
            await byTitle('Add chart').trigger('click');
            expect(wrapper.find('.canvas-chart').exists()).toBe(true);
        });

        it('imports a CSV as a new table', async () => {
            vi.mocked(api.importCsv).mockResolvedValue({
                success: true,
                imported: { name: 'Jobs', rows: [['Company'], ['Klarna']], decimalMark: '.' },
            });
            await byTitle('Import CSV').trigger('click');
            await flushPromises();
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(2);
            expect(wrapper.text()).toContain('Klarna');
        });

        it('clears the canvas on new file', async () => {
            await byTitle('Add table').trigger('click');
            await byTitle('New (⌘N)').trigger('click');
            await flushPromises();
            expect(api.showConfirmDialog).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'New File' }));
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(0);
        });

        it('starts a new file without asking when nothing is unsaved', async () => {
            await byTitle('New (⌘N)').trigger('click');
            await flushPromises();
            expect(api.showConfirmDialog).not.toHaveBeenCalled();
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(0);
        });

        it('keeps the canvas when the new-file confirmation is declined', async () => {
            vi.mocked(api.showConfirmDialog).mockResolvedValue(false);
            await byTitle('Add table').trigger('click');
            await byTitle('New (⌘N)').trigger('click');
            await flushPromises();
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(2);
        });

        it('merges the selection', async () => {
            await wrapper.vm.$nextTick();
            const cells = wrapper.findAll('.cell');
            await cells[0]!.trigger('mousedown');
            await cells[6]!.trigger('mouseover', { buttons: 1 });
            await byTitle('Merge cells').trigger('click');
            expect(wrapper.findAll('.cell')[0]!.attributes('colspan')).toBe('2');
        });
    });

    describe('global shortcuts', () => {
        it('listens on the window, not on the shell element', async () => {
            press('=');
            await wrapper.vm.$nextTick();
            expect(wrapper.find('.zoom-label').text()).not.toBe('100%');
        });

        it('zooms in and out', async () => {
            press('=');
            await wrapper.vm.$nextTick();
            const zoomedIn = wrapper.find('.zoom-label').text();
            press('-');
            await wrapper.vm.$nextTick();
            expect(wrapper.find('.zoom-label').text()).not.toBe(zoomedIn);
        });

        it('resets the zoom', async () => {
            press('=');
            press('0');
            await wrapper.vm.$nextTick();
            expect(wrapper.find('.zoom-label').text()).toBe('100%');
        });

        it('shows all', async () => {
            await wrapper.vm.$nextTick();
            // A table twice as wide as the workspace only fits at the 50% floor
            wrapper.get('.canvas-workspace').element.getBoundingClientRect = () => rect({ width: 1000, height: 800 });
            wrapper.get('.table-frame').element.getBoundingClientRect = () => rect({ width: 2000, height: 200 });
            press('1');
            await wrapper.vm.$nextTick();
            expect(wrapper.find('.zoom-label').text()).toBe('50%');
        });

        it('creates a new file', async () => {
            await wrapper.vm.$nextTick();
            press('n');
            await flushPromises();
            expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(0);
        });

        it('ignores a key pressed without the modifier', async () => {
            press('n', { metaKey: false });
            await wrapper.vm.$nextTick();
            expect(wrapper.find('.zoom-label').text()).toBe('100%');
        });

        describe('undo', () => {
            // The startup table is the one step there is to undo
            function pressUndoOn(target: Element): KeyboardEvent {
                const event = new KeyboardEvent('keydown', {
                    key: 'z',
                    metaKey: true,
                    bubbles: true,
                    cancelable: true,
                });
                target.dispatchEvent(event);
                return event;
            }

            it('undoes and redoes the spreadsheet', async () => {
                press('z');
                await wrapper.vm.$nextTick();
                expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(0);
                press('z', { shiftKey: true });
                await wrapper.vm.$nextTick();
                expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(1);
            });

            it('leaves typing in a text field to the field', async () => {
                const event = pressUndoOn(wrapper.get('.formula-bar input').element);
                await wrapper.vm.$nextTick();
                expect(event.defaultPrevented).toBe(false);
                expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(1);
            });

            it('still undoes the spreadsheet from a checkbox, which has no typing to undo', async () => {
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                wrapper.get('.app-shell').element.append(checkbox);
                const event = pressUndoOn(checkbox);
                await wrapper.vm.$nextTick();
                expect(event.defaultPrevented).toBe(true);
                expect(wrapper.findAll('.spreadsheet-table')).toHaveLength(0);
            });
        });

        it('stops listening once unmounted', () => {
            wrapper.unmount();
            expect(() => press('=')).not.toThrow();
            wrapper = mount(App, { attachTo: document.body });
        });
    });
});
