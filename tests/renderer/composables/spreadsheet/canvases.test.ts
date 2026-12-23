import { describe, it, expect, beforeEach } from 'vitest';

import { useSpreadsheet, type SpreadsheetState } from '@/renderer/composables/useSpreadsheet';

describe('canvases', () => {
    let ss: SpreadsheetState;

    beforeEach(() => {
        ss = useSpreadsheet();
    });

    describe('CRUD', () => {
        it('starts with one canvas', () => {
            expect(ss.canvases.value).toHaveLength(1);
            expect(ss.canvases.value[0]!.name).toBe('Canvas 1');
        });

        it('adds a canvas and switches to it', () => {
            ss.addCanvas();
            expect(ss.canvases.value).toHaveLength(2);
            expect(ss.activeCanvasId.value).toBe(ss.canvases.value[1]!.id);
        });

        it('stops at the canvas limit', () => {
            for (let i = 0; i < 30; i++) ss.addCanvas();
            const capped = ss.canvases.value.length;
            ss.addCanvas();
            expect(ss.canvases.value).toHaveLength(capped);
        });

        it('removes a canvas', () => {
            ss.addCanvas();
            ss.removeCanvas(ss.canvases.value[1]!.id);
            expect(ss.canvases.value).toHaveLength(1);
        });

        it('refuses to remove the last canvas', () => {
            ss.removeCanvas(ss.canvases.value[0]!.id);
            expect(ss.canvases.value).toHaveLength(1);
        });

        it('moves to a neighbour when the active canvas is removed', () => {
            ss.addCanvas();
            const active = ss.activeCanvasId.value;
            ss.removeCanvas(active);
            expect(ss.activeCanvasId.value).toBe(ss.canvases.value[0]!.id);
        });

        it('drops the selection when a canvas is removed', () => {
            ss.addTable();
            ss.selectCell(ss.tables.value[0]!.id, 0, 0);
            ss.addCanvas();
            ss.removeCanvas(ss.canvases.value[1]!.id);
            expect(ss.activeCell.value).toBeNull();
            expect(ss.selectionRange.value).toBeNull();
        });

        it('ignores removing an unknown canvas', () => {
            ss.addCanvas();
            ss.removeCanvas('nope');
            expect(ss.canvases.value).toHaveLength(2);
        });

        it('renames a canvas', () => {
            ss.renameCanvas(ss.canvases.value[0]!.id, 'Budget');
            expect(ss.canvases.value[0]!.name).toBe('Budget');
        });

        it('ignores a rename to the same name or an unknown canvas', () => {
            ss.renameCanvas(ss.canvases.value[0]!.id, 'Canvas 1');
            ss.renameCanvas('nope', 'X');
            expect(ss.canvases.value[0]!.name).toBe('Canvas 1');
        });

        it('reorders canvases', () => {
            ss.addCanvas();
            ss.addCanvas();
            const names = ss.canvases.value.map((c) => c.name);
            ss.reorderCanvas(0, 2);
            expect(ss.canvases.value.map((c) => c.name)).toEqual([names[1], names[2], names[0]]);
        });

        it('ignores an out-of-range reorder', () => {
            const before = ss.canvases.value.map((c) => c.id);
            ss.reorderCanvas(0, 9);
            ss.reorderCanvas(-1, 0);
            expect(ss.canvases.value.map((c) => c.id)).toEqual(before);
        });
    });

    describe('switching', () => {
        it('clears the selection', () => {
            ss.addTable();
            ss.selectCell(ss.tables.value[0]!.id, 0, 0);
            ss.addCanvas();
            ss.switchCanvas(ss.canvases.value[0]!.id);
            expect(ss.activeCell.value).toBeNull();
        });

        it('keeps a formula edit alive across the switch', () => {
            ss.addTable();
            ss.selectCell(ss.tables.value[0]!.id, 0, 0);
            ss.startEditing('=');
            ss.toggleFormulaMode();
            ss.addCanvas();
            expect(ss.isEditing.value).toBe(true);
        });

        it('shows only the active canvas tables', () => {
            ss.addTable();
            ss.addCanvas();
            expect(ss.tables.value).toHaveLength(0);
            ss.switchCanvas(ss.canvases.value[0]!.id);
            expect(ss.tables.value).toHaveLength(1);
        });
    });

    describe('zoom', () => {
        it('starts at 1', () => {
            expect(ss.canvasZoom.value).toBe(1);
        });

        it('steps in and out', () => {
            ss.zoomIn();
            expect(ss.canvasZoom.value).toBeGreaterThan(1);
            ss.zoomOut();
            expect(ss.canvasZoom.value).toBe(1);
        });

        it('clamps at both ends', () => {
            for (let i = 0; i < 60; i++) ss.zoomIn();
            const max = ss.canvasZoom.value;
            ss.zoomIn();
            expect(ss.canvasZoom.value).toBe(max);

            for (let i = 0; i < 120; i++) ss.zoomOut();
            const min = ss.canvasZoom.value;
            ss.zoomOut();
            expect(ss.canvasZoom.value).toBe(min);
            expect(min).toBeLessThan(1);
        });

        it('rounds to two places', () => {
            ss.setZoom(1.23456);
            expect(ss.canvasZoom.value).toBe(1.23);
        });

        it('resets to 1', () => {
            ss.setZoom(2);
            ss.resetZoom();
            expect(ss.canvasZoom.value).toBe(1);
        });

        it('holds the anchor point still', () => {
            ss.canvasOffset.value = { x: 0, y: 0 };
            ss.setZoom(2, { x: 100, y: 100 });
            // World point under the anchor was (100, 100) at zoom 1; at zoom 2 the
            // offset has to move by -100 to keep it under the cursor.
            expect(ss.canvasOffset.value).toEqual({ x: -100, y: -100 });
        });

        it('leaves the offset alone without an anchor', () => {
            ss.canvasOffset.value = { x: 5, y: 5 };
            ss.setZoom(2);
            expect(ss.canvasOffset.value).toEqual({ x: 5, y: 5 });
        });

        it('does nothing when the zoom would not change', () => {
            ss.canvasOffset.value = { x: 5, y: 5 };
            ss.setZoom(1, { x: 100, y: 100 });
            expect(ss.canvasOffset.value).toEqual({ x: 5, y: 5 });
        });
    });

    describe('show all', () => {
        const VIEWPORT = { width: 1000, height: 800 };
        const TABLE = { left: 100, top: 50, width: 200, height: 100 };
        const PANNED_AWAY = { x: 3648, y: -869 };

        it('brings the content into view', () => {
            ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            ss.canvasOffset.value = PANNED_AWAY;
            ss.canvasZoom.value = 0.76;
            ss.showAll();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 300, y: 300 });
            expect(ss.canvasZoom.value).toBe(1);
        });

        it('is not an edit: nothing to undo and nothing to save', () => {
            ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            ss.canvasOffset.value = PANNED_AWAY;
            ss.showAll();
            expect(ss.canUndo.value).toBe(false);
            expect(ss.isDirty.value).toBe(false);
        });

        it('leaves an empty canvas where it is', () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.canvasOffset.value = PANNED_AWAY;
            ss.showAll();
            expect(ss.canvasOffset.value).toStrictEqual(PANNED_AWAY);
        });

        it('does nothing while no canvas is on screen to measure', () => {
            ss.canvasOffset.value = PANNED_AWAY;
            ss.showAll();
            ss.revealHiddenContent();
            expect(ss.canvasOffset.value).toStrictEqual(PANNED_AWAY);
        });

        it('stops measuring a canvas once it detaches', () => {
            const detach = ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            detach();
            ss.canvasOffset.value = PANNED_AWAY;
            ss.showAll();
            expect(ss.canvasOffset.value).toStrictEqual(PANNED_AWAY);
        });

        it('keeps measuring the newer canvas when an older one detaches late', () => {
            const detachOld = ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            detachOld();
            ss.canvasOffset.value = PANNED_AWAY;
            ss.showAll();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 300, y: 300 });
        });

        it('reveals content the view was panned away from', () => {
            ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            ss.canvasOffset.value = PANNED_AWAY;
            ss.revealHiddenContent();
            expect(ss.canvasOffset.value).toStrictEqual({ x: 300, y: 300 });
        });

        it('keeps a view that already shows some of the content', () => {
            ss.attachViewport(() => ({ items: [TABLE], viewport: VIEWPORT }));
            ss.canvasOffset.value = { x: -150, y: 0 };
            ss.canvasZoom.value = 0.76;
            ss.revealHiddenContent();
            expect(ss.canvasOffset.value).toStrictEqual({ x: -150, y: 0 });
            expect(ss.canvasZoom.value).toBe(0.76);
        });

        it('keeps the view of an empty canvas', () => {
            ss.attachViewport(() => ({ items: [], viewport: VIEWPORT }));
            ss.canvasOffset.value = PANNED_AWAY;
            ss.revealHiddenContent();
            expect(ss.canvasOffset.value).toStrictEqual(PANNED_AWAY);
        });
    });

    describe('the viewport size', () => {
        it('is unknown before a workspace is on screen', () => {
            expect(ss.findViewportSize()).toBeNull();
        });

        it('is what the workspace measures', () => {
            ss.attachViewport(() => ({ items: [], viewport: { width: 800, height: 520 } }));
            expect(ss.findViewportSize()).toStrictEqual({ width: 800, height: 520 });
        });

        it('is unknown again once the workspace detaches', () => {
            const detach = ss.attachViewport(() => ({ items: [], viewport: { width: 800, height: 520 } }));
            detach();
            expect(ss.findViewportSize()).toBeNull();
        });
    });
});
