import { describe, expect, it } from 'vitest';
import {
    BUILTIN_DEFAULT_ID,
    BUILTIN_FOCUS_ID,
    BUILTIN_LAYOUTS,
    BUILTIN_LIVE_WRITING_ID,
    BUILTIN_READING_ID,
    DEFAULT_TOGGLES,
    LAYOUT_ROW_PREFIX,
    MAX_LAYOUT_NAME_LENGTH,
    allocateOnShow,
    bootstrapFromLegacyUiSettings,
    dashboardClampedDocumentsWidth,
    formatLayoutAriaLabel,
    formatLayoutDimensions,
    layoutNameError,
    layoutsMatch,
    normalizeWidths,
    parseCustomLayoutRow,
    redistributeOnHide,
    resizeEditorPreview,
    resizeSidebar,
    serializeCustomLayoutValue,
    sortCustomLayouts,
} from '@/utils/workspaceLayouts';

describe('workspaceLayouts domain math', () => {
    describe('normalizeWidths', () => {
        it('returns all zeros when 0 panes are visible', () => {
            const res = normalizeWidths({
                documents: { visible: false, width: 30 },
                editor: { visible: false, width: 40 },
                preview: { visible: false, width: 30 },
            });
            expect(res).toEqual({
                documents: { visible: false, width: 0 },
                editor: { visible: false, width: 0 },
                preview: { visible: false, width: 0 },
            });
        });

        it('assigns 100 to a single visible pane', () => {
            const res = normalizeWidths({
                documents: { visible: false, width: 25 },
                editor: { visible: true, width: 12 },
                preview: { visible: false, width: 63 },
            });
            expect(res.editor).toEqual({ visible: true, width: 100 });
            expect(res.documents.width).toBe(0);
            expect(res.preview.width).toBe(0);
        });

        it('normalizes 3 visible panes to sum to exactly 100', () => {
            const res = normalizeWidths({
                documents: { visible: true, width: 1 },
                editor: { visible: true, width: 1 },
                preview: { visible: true, width: 1 },
            });
            expect(res.documents.width).toBe(33.33);
            expect(res.editor.width).toBe(33.33);
            expect(res.preview.width).toBe(33.34);
            expect(res.documents.width + res.editor.width + res.preview.width).toBeCloseTo(100, 5);
        });

        it('sanitizes negative, NaN, and Infinity weights safely', () => {
            const res = normalizeWidths({
                documents: { visible: true, width: Number.NaN },
                editor: { visible: true, width: -50 },
                preview: { visible: true, width: Number.POSITIVE_INFINITY },
            });
            expect(res.documents.width).toBe(33.33);
            expect(res.editor.width).toBe(33.33);
            expect(res.preview.width).toBe(33.34);
        });
    });

    describe('redistributeOnHide and allocateOnShow', () => {
        it('saves prior width on hide and scales remaining panes proportionally', () => {
            const start = {
                documents: { visible: true, width: 20 },
                editor: { visible: true, width: 30 },
                preview: { visible: true, width: 50 },
            };
            const { panes, lastVisibleWidths } = redistributeOnHide(start, 'documents');
            expect(panes.documents).toEqual({ visible: false, width: 0 });
            expect(panes.editor).toEqual({ visible: true, width: 37.5 });
            expect(panes.preview).toEqual({ visible: true, width: 62.5 });
            expect(lastVisibleWidths.documents).toBe(20);
        });

        it('recalls lastVisibleWidths on show and clamps to [15, 65]', () => {
            const hidden = {
                documents: { visible: false, width: 0 },
                editor: { visible: true, width: 37.5 },
                preview: { visible: true, width: 62.5 },
            };
            const shown = allocateOnShow(hidden, 'documents', { documents: 20, editor: 50, preview: 50 });
            expect(shown.panes.documents).toEqual({ visible: true, width: 20 });
            expect(shown.panes.editor.width).toBe(30);
            expect(shown.panes.preview.width).toBe(50);

            const clampedHigh = allocateOnShow(hidden, 'documents', { documents: 90 });
            expect(clampedHigh.panes.documents.width).toBe(65);
            const clampedLow = allocateOnShow(hidden, 'documents', { documents: 5 });
            expect(clampedLow.panes.documents.width).toBe(15);
        });

        it('allocates 100% when showing a pane from 0 visible panes', () => {
            const empty = {
                documents: { visible: false, width: 0 },
                editor: { visible: false, width: 0 },
                preview: { visible: false, width: 0 },
            };
            const res = allocateOnShow(empty, 'preview');
            expect(res.panes.preview).toEqual({ visible: true, width: 100 });
        });
    });

    describe('resizeSidebar and resizeEditorPreview', () => {
        it('preserves internal Editor/Preview ratio while resizing Documents sidebar', () => {
            const start = {
                documents: { visible: true, width: 20 },
                editor: { visible: true, width: 24 },
                preview: { visible: true, width: 56 },
            };
            // 1000px workspace, drag sidebar to 300px (30%) -> remaining 70% split 30:70 -> 21 / 49
            const res = resizeSidebar(start, 1000, 300);
            expect(res.collapsed).toBe(false);
            expect(res.panes.documents.width).toBe(30);
            expect(res.panes.editor.width).toBe(21);
            expect(res.panes.preview.width).toBe(49);
        });

        it('collapses sidebar when dragged below 60px and respects allowCollapse=false', () => {
            const start = BUILTIN_LAYOUTS[0].panes;
            const collapsed = resizeSidebar(start, 1280, 45);
            expect(collapsed.collapsed).toBe(true);
            expect(collapsed.panes.documents.visible).toBe(false);
            expect(collapsed.panes.editor.width + collapsed.panes.preview.width).toBeCloseTo(100, 5);

            const clamped = resizeSidebar(start, 1280, 45, { allowCollapse: false });
            expect(clamped.collapsed).toBe(false);
            expect(clamped.panes.documents.visible).toBe(true);
            // Clamped to 160px on 1280px = 12.5%
            expect(clamped.panes.documents.width).toBe(12.5);
        });

        it('scales minimum widths cleanly on narrow 768px viewports without overflow', () => {
            const start = BUILTIN_LAYOUTS[0].panes;
            const res = resizeSidebar(start, 760, 700, { allowCollapse: false });
            expect(res.panes.documents.width).toBeLessThan(80);
            expect(res.panes.editor.width).toBeGreaterThan(0);
            expect(res.panes.preview.width).toBeGreaterThan(0);
        });

        it('resizes Editor/Preview inside ContentArea while holding Documents fixed', () => {
            const start = {
                documents: { visible: true, width: 25 },
                editor: { visible: true, width: 37.5 },
                preview: { visible: true, width: 37.5 },
            };
            // ContentArea is 900px, pointer at 300px (1/3 of 75% pool = 25% editor, 50% preview)
            const res = resizeEditorPreview(start, 900, 300);
            expect(res.collapsedPane).toBeNull();
            expect(res.panes.documents.width).toBe(25);
            expect(res.panes.editor.width).toBe(25);
            expect(res.panes.preview.width).toBe(50);
        });

        it('collapses Editor (<60px) or Preview (remaining <60px) during drag', () => {
            const start = BUILTIN_LAYOUTS[1].panes; // Live Writing: E 30 / P 70
            const hideEditor = resizeEditorPreview(start, 1000, 50);
            expect(hideEditor.collapsedPane).toBe('editor');
            expect(hideEditor.panes.editor.visible).toBe(false);
            expect(hideEditor.panes.preview.width).toBe(100);

            const hidePreview = resizeEditorPreview(start, 1000, 960);
            expect(hidePreview.collapsedPane).toBe('preview');
            expect(hidePreview.panes.preview.visible).toBe(false);
            expect(hidePreview.panes.editor.width).toBe(100);
        });
    });

    describe('layoutsMatch', () => {
        it('matches within ±0.5% tolerance and rejects larger deltas or toggle mismatches', () => {
            const liveWriting = BUILTIN_LAYOUTS.find((l) => l.id === BUILTIN_LIVE_WRITING_ID);
            expect(layoutsMatch(liveWriting, {
                panes: {
                    documents: { visible: false, width: 0 },
                    editor: { visible: true, width: 30.4 },
                    preview: { visible: true, width: 69.6 },
                },
                toggles: { ...DEFAULT_TOGGLES, scrollSync: true },
            })).toBe(true);

            expect(layoutsMatch(liveWriting, {
                panes: {
                    documents: { visible: false, width: 0 },
                    editor: { visible: true, width: 31 },
                    preview: { visible: true, width: 69 },
                },
                toggles: { ...DEFAULT_TOGGLES, scrollSync: true },
            })).toBe(false);

            expect(layoutsMatch(liveWriting, {
                panes: liveWriting.panes,
                toggles: { ...DEFAULT_TOGGLES, scrollSync: false },
            })).toBe(false);
        });
    });

    describe('layoutNameError', () => {
        it('rejects empty, oversized, reserved built-in, and duplicate custom names', () => {
            expect(layoutNameError('   ')).toBeTruthy();
            expect(layoutNameError('a'.repeat(MAX_LAYOUT_NAME_LENGTH + 1))).toBeTruthy();
            expect(layoutNameError('live writing')).toContain('reserved');
            expect(layoutNameError('REVIEW', [{ name: 'Review' }])).toContain('already exists');
            expect(layoutNameError('  Review  ', [{ name: 'Wide Notes' }])).toBeNull();
        });
    });

    describe('formatting & dashboard clamp', () => {
        it('formats compact dimensions and accessible labels for all built-ins', () => {
            expect(formatLayoutDimensions(BUILTIN_LAYOUTS[0].panes)).toBe('D 33 · E 33 · P 33');
            expect(formatLayoutDimensions(BUILTIN_LAYOUTS[1].panes)).toBe('E 30 · P 70');
            expect(formatLayoutDimensions(BUILTIN_LAYOUTS[2].panes)).toBe('E 100');
            expect(formatLayoutDimensions(BUILTIN_LAYOUTS[3].panes)).toBe('D 25 · P 75');
            expect(formatLayoutAriaLabel('Live Writing', BUILTIN_LAYOUTS[1].panes))
                .toBe('Live Writing — Editor 30%, Preview 70%');
        });

        it('clamps dashboard sidebar to 33.33% when only Documents is visible', () => {
            expect(dashboardClampedDocumentsWidth({
                documents: { visible: true, width: 100 },
                editor: { visible: false, width: 0 },
                preview: { visible: false, width: 0 },
            })).toBe(33.33);
        });
    });

    describe('parseCustomLayoutRow & bootstrapFromLegacyUiSettings', () => {
        const validId = `${LAYOUT_ROW_PREFIX}8f4e2a10-1234-4567-89ab-0123456789ab`;

        it('round-trips valid custom layout rows and skips malformed ones', () => {
            const serialized = serializeCustomLayoutValue({
                uuid: '8f4e2a10-1234-4567-89ab-0123456789ab',
                name: '  Review  ',
                panes: {
                    documents: { visible: true, width: 20 },
                    editor: { visible: true, width: 40 },
                    preview: { visible: true, width: 40 },
                },
                toggles: { scrollSync: true, showStats: true },
                createdAt: '2026-12-31T10:00:00.000Z',
            });
            const parsed = parseCustomLayoutRow(validId, serialized);
            expect(parsed).toMatchObject({
                id: validId,
                name: 'Review',
                builtin: false,
                toggles: { ...DEFAULT_TOGGLES, scrollSync: true, showStats: true },
            });

            expect(parseCustomLayoutRow('layout.preset.not-a-uuid', serialized)).toBeNull();
            expect(parseCustomLayoutRow(validId, '{bad-json')).toBeNull();
            expect(parseCustomLayoutRow(validId, JSON.stringify({
                name: 'Empty',
                panes: {
                    documents: { visible: false, width: 0 },
                    editor: { visible: false, width: 0 },
                    preview: { visible: false, width: 0 },
                },
            }))).toBeNull();
        });

        it('sorts custom layouts alphabetically case-insensitively with createdAt tie-breaker', () => {
            const sorted = sortCustomLayouts([
                { id: '2', name: 'Work', createdAt: '2026-12-31T12:00:00.000Z' },
                { id: '1', name: 'alpha', createdAt: '2026-12-31T09:00:00.000Z' },
                { id: '3', name: 'work', createdAt: '2026-12-31T08:00:00.000Z' },
            ]);
            expect(sorted.map((x) => x.id)).toEqual(['1', '3', '2']);
        });

        it('bootstraps fresh and legacy uiSettings cleanly', () => {
            const fresh = bootstrapFromLegacyUiSettings(null);
            expect(fresh.activeLayoutId).toBe(BUILTIN_DEFAULT_ID);

            const focus = bootstrapFromLegacyUiSettings({
                showDocuments: false,
                showEditor: true,
                showPreview: false,
            });
            expect(focus.activeLayoutId).toBe(BUILTIN_FOCUS_ID);
            expect(focus.panes.editor.width).toBe(100);

            const reading = bootstrapFromLegacyUiSettings({
                showDocuments: true,
                showEditor: false,
                showPreview: true,
            });
            expect(reading.activeLayoutId).toBe(BUILTIN_READING_ID);
            expect(reading.panes.documents.width).toBe(25);
            expect(reading.panes.preview.width).toBe(75);
        });
    });
});
