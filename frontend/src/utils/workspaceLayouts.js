/**
 * Pure domain logic for Workspace Layouts (docs/specs/active/workspace-layouts.md).
 *
 * Covers the 4 immutable built-in layouts, percentage normalization, proportional
 * hide/show redistribution, drag-resize & keyboard-nudge clamping, active-layout
 * matching, name validation, dimension summaries, synced `settings` row parsing,
 * `localStorage` serialization, and one-time legacy `uiSettings` bootstrapping.
 */

export const PANE_KEYS = Object.freeze(['documents', 'editor', 'preview']);

export const WORKSPACE_TOGGLE_KEYS = Object.freeze([
    'scrollSync',
    'showStats',
    'showMetadata',
    'navbarCollapsed',
    'viewMenuCollapsed',
    'editorMenuCollapsed',
    'toolsMenuCollapsed',
]);

export const BUILTIN_DEFAULT_ID = 'builtin:default';
export const BUILTIN_LIVE_WRITING_ID = 'builtin:live-writing';
export const BUILTIN_FOCUS_ID = 'builtin:focus';
export const BUILTIN_READING_ID = 'builtin:reading';

export const LAYOUT_ROW_PREFIX = 'layout.preset.';
export const LAYOUT_ROW_ID_REGEX = /^layout\.preset\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const LOCAL_STORAGE_PREFIX = 'panino-workspace-layout:';
export const LAYOUT_SCHEMA_VERSION = 1;

export const MAX_CUSTOM_LAYOUTS = 50;
export const MAX_LAYOUT_NAME_LENGTH = 80;
export const MAX_LAYOUT_JSON_BYTES = 4096;
export const WIDTH_MATCH_TOLERANCE = 0.5;
export const COLLAPSE_THRESHOLD_PX = 60;
export const RESIZER_WIDTH_PX = 4;

export const MIN_PANE_PX = Object.freeze({
    documents: 160,
    editor: 180,
    preview: 180,
});

export const DEFAULT_LAST_VISIBLE_WIDTHS = Object.freeze({
    documents: 25,
    editor: 50,
    preview: 50,
});

export const DEFAULT_TOGGLES = Object.freeze({
    scrollSync: false,
    showStats: false,
    showMetadata: false,
    navbarCollapsed: false,
    viewMenuCollapsed: false,
    editorMenuCollapsed: false,
    toolsMenuCollapsed: false,
});

export const BUILTIN_LAYOUTS = Object.freeze([
    Object.freeze({
        id: BUILTIN_DEFAULT_ID,
        name: 'Default',
        builtin: true,
        panes: Object.freeze({
            documents: Object.freeze({ visible: true, width: 33.33 }),
            editor: Object.freeze({ visible: true, width: 33.33 }),
            preview: Object.freeze({ visible: true, width: 33.34 }),
        }),
        toggles: Object.freeze({ ...DEFAULT_TOGGLES }),
    }),
    Object.freeze({
        id: BUILTIN_LIVE_WRITING_ID,
        name: 'Live Writing',
        builtin: true,
        panes: Object.freeze({
            documents: Object.freeze({ visible: false, width: 0 }),
            editor: Object.freeze({ visible: true, width: 30 }),
            preview: Object.freeze({ visible: true, width: 70 }),
        }),
        toggles: Object.freeze({ ...DEFAULT_TOGGLES, scrollSync: true }),
    }),
    Object.freeze({
        id: BUILTIN_FOCUS_ID,
        name: 'Focus',
        builtin: true,
        panes: Object.freeze({
            documents: Object.freeze({ visible: false, width: 0 }),
            editor: Object.freeze({ visible: true, width: 100 }),
            preview: Object.freeze({ visible: false, width: 0 }),
        }),
        toggles: Object.freeze({ ...DEFAULT_TOGGLES }),
    }),
    Object.freeze({
        id: BUILTIN_READING_ID,
        name: 'Reading',
        builtin: true,
        panes: Object.freeze({
            documents: Object.freeze({ visible: true, width: 25 }),
            editor: Object.freeze({ visible: false, width: 0 }),
            preview: Object.freeze({ visible: true, width: 75 }),
        }),
        toggles: Object.freeze({ ...DEFAULT_TOGGLES }),
    }),
]);

export function round2(value) {
    return Math.round(value * 100) / 100;
}

function finitePositive(value) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : 0;
}

function clamp(value, min, max) {
    if (max < min) return min;
    return Math.min(max, Math.max(min, value));
}

export function clonePanes(panes) {
    return {
        documents: { visible: Boolean(panes?.documents?.visible), width: Number(panes?.documents?.width) || 0 },
        editor: { visible: Boolean(panes?.editor?.visible), width: Number(panes?.editor?.width) || 0 },
        preview: { visible: Boolean(panes?.preview?.visible), width: Number(panes?.preview?.width) || 0 },
    };
}

export function normalizeToggles(raw = {}) {
    const out = {};
    for (const key of WORKSPACE_TOGGLE_KEYS) {
        out[key] = raw?.[key] === true;
    }
    return out;
}

export function normalizeLastVisibleWidths(raw = {}) {
    return {
        documents: clamp(finitePositive(raw?.documents) || DEFAULT_LAST_VISIBLE_WIDTHS.documents, 10, 80),
        editor: clamp(finitePositive(raw?.editor) || DEFAULT_LAST_VISIBLE_WIDTHS.editor, 10, 90),
        preview: clamp(finitePositive(raw?.preview) || DEFAULT_LAST_VISIBLE_WIDTHS.preview, 10, 90),
    };
}

export function allPanesHidden(panes) {
    return !panes?.documents?.visible && !panes?.editor?.visible && !panes?.preview?.visible;
}

/**
 * Normalize pane widths so:
 * - Every hidden pane has width 0.
 * - Every visible pane has width > 0.
 * - Visible panes sum to exactly 100 (rounded to 2 decimal places, remainder on last visible pane).
 * - When 0 panes are visible, all widths are 0.
 */
export function normalizeWidths(panes) {
    const result = {
        documents: { visible: Boolean(panes?.documents?.visible), width: 0 },
        editor: { visible: Boolean(panes?.editor?.visible), width: 0 },
        preview: { visible: Boolean(panes?.preview?.visible), width: 0 },
    };

    const visibleKeys = PANE_KEYS.filter((key) => result[key].visible);
    if (visibleKeys.length === 0) return result;
    if (visibleKeys.length === 1) {
        result[visibleKeys[0]].width = 100;
        return result;
    }

    const rawWeights = visibleKeys.map((key) => finitePositive(panes?.[key]?.width));
    const sum = rawWeights.reduce((acc, w) => acc + w, 0);

    let assigned = 0;
    for (let i = 0; i < visibleKeys.length; i += 1) {
        const key = visibleKeys[i];
        if (i === visibleKeys.length - 1) {
            result[key].width = round2(Math.max(0.01, 100 - assigned));
        } else {
            const share = sum > 0 ? (rawWeights[i] / sum) * 100 : 100 / visibleKeys.length;
            const rounded = round2(Math.max(0.01, share));
            result[key].width = rounded;
            assigned = round2(assigned + rounded);
        }
    }
    return result;
}

/**
 * Hide a visible pane, saving its prior width to `lastVisibleWidths` and scaling remaining
 * visible panes proportionally to sum to 100.
 */
export function redistributeOnHide(panes, paneKey, lastVisibleWidths = DEFAULT_LAST_VISIBLE_WIDTHS) {
    const nextLast = normalizeLastVisibleWidths(lastVisibleWidths);
    const current = normalizeWidths(panes);
    if (!PANE_KEYS.includes(paneKey) || !current[paneKey].visible) {
        return { panes: current, lastVisibleWidths: nextLast };
    }

    if (current[paneKey].width > 0 && current[paneKey].width < 100) {
        nextLast[paneKey] = round2(current[paneKey].width);
    }

    const updated = clonePanes(current);
    updated[paneKey] = { visible: false, width: 0 };
    return {
        panes: normalizeWidths(updated),
        lastVisibleWidths: nextLast,
    };
}

/**
 * Show a hidden pane, allocating its share from `lastVisibleWidths` (or spec fallbacks),
 * clamped to `[15, 65]` when other panes are visible, and scaling existing panes proportionally.
 */
export function allocateOnShow(panes, paneKey, lastVisibleWidths = DEFAULT_LAST_VISIBLE_WIDTHS) {
    const nextLast = normalizeLastVisibleWidths(lastVisibleWidths);
    const current = normalizeWidths(panes);
    if (!PANE_KEYS.includes(paneKey) || current[paneKey].visible) {
        return { panes: current, lastVisibleWidths: nextLast };
    }

    const alreadyVisible = PANE_KEYS.filter((k) => current[k].visible);
    const updated = clonePanes(current);

    if (alreadyVisible.length === 0) {
        updated[paneKey] = { visible: true, width: 100 };
        return { panes: normalizeWidths(updated), lastVisibleWidths: nextLast };
    }

    const fallback = paneKey === 'documents'
        ? 25
        : alreadyVisible.length === 1
            ? 50
            : 33.33;
    const rawTarget = finitePositive(lastVisibleWidths?.[paneKey]) || fallback;
    const targetShare = round2(clamp(rawTarget, 15, 65));
    const remainingPool = round2(100 - targetShare);

    const existingSum = alreadyVisible.reduce((acc, k) => acc + finitePositive(current[k].width), 0);
    updated[paneKey] = { visible: true, width: targetShare };

    let assigned = targetShare;
    for (let i = 0; i < alreadyVisible.length; i += 1) {
        const key = alreadyVisible[i];
        if (i === alreadyVisible.length - 1) {
            updated[key] = { visible: true, width: round2(Math.max(0.01, 100 - assigned)) };
        } else {
            const ratio = existingSum > 0
                ? finitePositive(current[key].width) / existingSum
                : 1 / alreadyVisible.length;
            const share = round2(Math.max(0.01, remainingPool * ratio));
            updated[key] = { visible: true, width: share };
            assigned = round2(assigned + share);
        }
    }

    return {
        panes: normalizeWidths(updated),
        lastVisibleWidths: nextLast,
    };
}

/**
 * Effective pixel minimum for a pane, scaled down on narrow desktop viewports (`768-900px`)
 * so three visible panes never overflow horizontally.
 */
export function effectiveMinPanePx(paneKey, availablePx, visibleCount) {
    const base = MIN_PANE_PX[paneKey] ?? 160;
    const count = Math.max(1, visibleCount);
    const cap = Math.floor((Math.max(availablePx, 1) / count) * 0.5);
    return Math.min(base, Math.max(40, cap));
}

/**
 * Resize the Documents sidebar against ContentArea.
 *
 * @param {object} panes current normalized panes
 * @param {number} workspaceWidthPx `[data-testid="homepage-main-content"].clientWidth` minus visible resizers
 * @param {number} pointerWidthPx desired Documents width in pixels
 * @param {object} [options]
 * @param {boolean} [options.allowCollapse=true] collapse Documents when dragged below 60px
 * @param {object} [options.lastVisibleWidths]
 * @returns {{ panes: object, collapsed: boolean, lastVisibleWidths: object }}
 */
export function resizeSidebar(
    panes,
    workspaceWidthPx,
    pointerWidthPx,
    { allowCollapse = true, lastVisibleWidths = DEFAULT_LAST_VISIBLE_WIDTHS } = {},
) {
    const current = normalizeWidths(panes);
    const nextLast = normalizeLastVisibleWidths(lastVisibleWidths);
    const contentVisible = PANE_KEYS.filter((k) => k !== 'documents' && current[k].visible);
    if (!current.documents.visible || contentVisible.length === 0 || workspaceWidthPx <= 0) {
        return { panes: current, collapsed: false, lastVisibleWidths: nextLast };
    }

    if (allowCollapse && pointerWidthPx < COLLAPSE_THRESHOLD_PX) {
        const res = redistributeOnHide(current, 'documents', nextLast);
        return { panes: res.panes, collapsed: true, lastVisibleWidths: res.lastVisibleWidths };
    }

    const totalVisible = 1 + contentVisible.length;
    const minDocsPx = effectiveMinPanePx('documents', workspaceWidthPx, totalVisible);
    const minContentPx = contentVisible.reduce(
        (acc, k) => acc + effectiveMinPanePx(k, workspaceWidthPx, totalVisible),
        0,
    );
    const maxDocsPx = Math.max(minDocsPx, workspaceWidthPx - minContentPx);
    const clampedDocsPx = clamp(pointerWidthPx, minDocsPx, maxDocsPx);
    const newDocsPct = round2((clampedDocsPx / workspaceWidthPx) * 100);
    const remainingPct = round2(100 - newDocsPct);

    const updated = clonePanes(current);
    updated.documents = { visible: true, width: newDocsPct };

    const contentSum = contentVisible.reduce((acc, k) => acc + current[k].width, 0);
    let assigned = newDocsPct;
    for (let i = 0; i < contentVisible.length; i += 1) {
        const key = contentVisible[i];
        if (i === contentVisible.length - 1) {
            updated[key] = { visible: true, width: round2(Math.max(0.01, 100 - assigned)) };
        } else {
            const ratio = contentSum > 0 ? current[key].width / contentSum : 1 / contentVisible.length;
            const share = round2(Math.max(0.01, remainingPct * ratio));
            updated[key] = { visible: true, width: share };
            assigned = round2(assigned + share);
        }
    }

    nextLast.documents = newDocsPct;
    return { panes: normalizeWidths(updated), collapsed: false, lastVisibleWidths: nextLast };
}

/**
 * Resize the Editor/Preview split inside ContentArea while holding Documents width fixed.
 *
 * @param {object} panes current normalized panes
 * @param {number} contentAreaWidthPx `[data-testid="content-area-container"].clientWidth` minus the 4px resizer
 * @param {number} pointerEditorPx desired Editor width in pixels inside ContentArea
 * @param {object} [options]
 * @param {boolean} [options.allowCollapse=true] collapse Editor (<60px) or Preview (remaining <60px)
 * @param {object} [options.lastVisibleWidths]
 * @returns {{ panes: object, collapsedPane: 'editor'|'preview'|null, lastVisibleWidths: object }}
 */
export function resizeEditorPreview(
    panes,
    contentAreaWidthPx,
    pointerEditorPx,
    { allowCollapse = true, lastVisibleWidths = DEFAULT_LAST_VISIBLE_WIDTHS } = {},
) {
    const current = normalizeWidths(panes);
    const nextLast = normalizeLastVisibleWidths(lastVisibleWidths);
    if (!current.editor.visible || !current.preview.visible || contentAreaWidthPx <= 0) {
        return { panes: current, collapsedPane: null, lastVisibleWidths: nextLast };
    }

    if (allowCollapse && pointerEditorPx < COLLAPSE_THRESHOLD_PX) {
        const res = redistributeOnHide(current, 'editor', nextLast);
        return { panes: res.panes, collapsedPane: 'editor', lastVisibleWidths: res.lastVisibleWidths };
    }
    if (allowCollapse && (contentAreaWidthPx - pointerEditorPx) < COLLAPSE_THRESHOLD_PX) {
        const res = redistributeOnHide(current, 'preview', nextLast);
        return { panes: res.panes, collapsedPane: 'preview', lastVisibleWidths: res.lastVisibleWidths };
    }

    const totalVisible = (current.documents.visible ? 1 : 0) + 2;
    const minEditorPx = effectiveMinPanePx('editor', contentAreaWidthPx, Math.min(totalVisible, 2));
    const minPreviewPx = effectiveMinPanePx('preview', contentAreaWidthPx, Math.min(totalVisible, 2));
    const maxEditorPx = Math.max(minEditorPx, contentAreaWidthPx - minPreviewPx);
    const clampedEditorPx = clamp(pointerEditorPx, minEditorPx, maxEditorPx);

    const poolPct = round2(100 - (current.documents.visible ? current.documents.width : 0));
    const newEditorPct = round2((clampedEditorPx / contentAreaWidthPx) * poolPct);
    const newPreviewPct = round2(Math.max(0.01, poolPct - newEditorPct));

    const updated = clonePanes(current);
    updated.editor = { visible: true, width: newEditorPct };
    updated.preview = { visible: true, width: newPreviewPct };
    nextLast.editor = newEditorPct;
    nextLast.preview = newPreviewPct;

    return {
        panes: normalizeWidths(updated),
        collapsedPane: null,
        lastVisibleWidths: nextLast,
    };
}

/**
 * Clamp the rendered Documents flex weight on Folder / Recent dashboard routes when both
 * Editor and Preview are hidden (`w_D === 100`), so `FolderPreview` stays visible without
 * mutating stored widths (§6.3 / §9.7).
 */
export function dashboardClampedDocumentsWidth(panes) {
    if (!panes?.documents?.visible) return 0;
    const width = finitePositive(panes.documents.width);
    if (!panes.editor?.visible && !panes.preview?.visible) {
        return 33.33;
    }
    return clamp(width || 33.33, 10, 85);
}

/**
 * Compare two `{ panes, toggles }` snapshots using `±0.5%` width tolerance (§6.5).
 */
export function layoutsMatch(a, b, tolerance = WIDTH_MATCH_TOLERANCE) {
    if (!a?.panes || !b?.panes) return false;
    for (const key of PANE_KEYS) {
        const pa = a.panes[key];
        const pb = b.panes[key];
        if (Boolean(pa?.visible) !== Boolean(pb?.visible)) return false;
        if (pa?.visible) {
            if (Math.abs((Number(pa.width) || 0) - (Number(pb.width) || 0)) > tolerance) {
                return false;
            }
        }
    }
    const ta = normalizeToggles(a.toggles);
    const tb = normalizeToggles(b.toggles);
    for (const key of WORKSPACE_TOGGLE_KEYS) {
        if (ta[key] !== tb[key]) return false;
    }
    return true;
}

export function findMatchingBuiltinId(snapshot) {
    for (const layout of BUILTIN_LAYOUTS) {
        if (layoutsMatch(snapshot, layout)) return layout.id;
    }
    return null;
}

/**
 * Validate a proposed custom layout name. Returns an error message string, or `null` if valid.
 */
export function layoutNameError(rawName, existingCustomLayouts = []) {
    const trimmed = String(rawName ?? '').trim();
    if (!trimmed) return 'Please enter a layout name.';
    if (trimmed.length > MAX_LAYOUT_NAME_LENGTH) {
        return `Layout name must be ${MAX_LAYOUT_NAME_LENGTH} characters or fewer.`;
    }
    const lower = trimmed.toLocaleLowerCase();
    if (BUILTIN_LAYOUTS.some((b) => b.name.toLocaleLowerCase() === lower)) {
        return `"${trimmed}" is reserved for a built-in layout.`;
    }
    if (existingCustomLayouts.some((c) => String(c.name || '').trim().toLocaleLowerCase() === lower)) {
        return `A layout named "${trimmed}" already exists.`;
    }
    return null;
}

/**
 * Compact dimension summary badge for the Layout dropdown (e.g. `D 33 · E 33 · P 33`).
 */
export function formatLayoutDimensions(panes) {
    const labels = [
        ['documents', 'D'],
        ['editor', 'E'],
        ['preview', 'P'],
    ];
    const parts = [];
    for (const [key, short] of labels) {
        if (panes?.[key]?.visible) {
            parts.push(`${short} ${Math.round(Number(panes[key].width) || 0)}`);
        }
    }
    return parts.join(' · ') || 'No panes';
}

/**
 * Full accessible description for screen readers (e.g. `Live Writing — Editor 30%, Preview 70%`).
 */
export function formatLayoutAriaLabel(name, panes) {
    const labels = [
        ['documents', 'Documents'],
        ['editor', 'Editor'],
        ['preview', 'Preview'],
    ];
    const parts = [];
    for (const [key, full] of labels) {
        if (panes?.[key]?.visible) {
            parts.push(`${full} ${Math.round(Number(panes[key].width) || 0)}%`);
        }
    }
    return parts.length ? `${name} — ${parts.join(', ')}` : `${name} — No panes visible`;
}

export function sortCustomLayouts(layouts) {
    return [...(layouts || [])].sort((a, b) => {
        const cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        const timeCmp = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
        if (timeCmp !== 0) return timeCmp;
        return String(a.id || '').localeCompare(String(b.id || ''));
    });
}

/**
 * Parse and validate one personal `settings` row (`layout.preset.<uuid>`).
 * Returns `null` for malformed, oversized, or invalid rows (§8, §9.1).
 */
export function parseCustomLayoutRow(rowId, rawValue) {
    if (typeof rowId !== 'string' || !LAYOUT_ROW_ID_REGEX.test(rowId)) return null;
    if (typeof rawValue !== 'string' || rawValue.length === 0 || rawValue.length > MAX_LAYOUT_JSON_BYTES) {
        return null;
    }
    let parsed;
    try {
        parsed = JSON.parse(rawValue);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    if (!name || name.length > MAX_LAYOUT_NAME_LENGTH) return null;
    if (!parsed.panes || typeof parsed.panes !== 'object') return null;

    const panes = normalizeWidths(parsed.panes);
    if (allPanesHidden(panes)) return null;

    return {
        id: rowId,
        uuid: rowId.slice(LAYOUT_ROW_PREFIX.length),
        name,
        builtin: false,
        panes,
        toggles: normalizeToggles(parsed.toggles),
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
    };
}

export function serializeCustomLayoutValue({ uuid, name, panes, toggles, createdAt }) {
    return JSON.stringify({
        version: LAYOUT_SCHEMA_VERSION,
        id: uuid,
        name: String(name).trim(),
        panes: normalizeWidths(panes),
        toggles: normalizeToggles(toggles),
        createdAt: createdAt || new Date().toISOString(),
    });
}

export function localStorageKeyForUser(userId) {
    const scope = userId && String(userId).trim() ? String(userId).trim() : 'guest';
    return `${LOCAL_STORAGE_PREFIX}${scope}`;
}

export function readLocalWorkspaceState(userId, storage = globalThis.localStorage) {
    if (!storage) return null;
    try {
        const raw = storage.getItem(localStorageKeyForUser(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || !parsed.panes) return null;
        return {
            version: LAYOUT_SCHEMA_VERSION,
            activeLayoutId: typeof parsed.activeLayoutId === 'string' ? parsed.activeLayoutId : null,
            panes: normalizeWidths(parsed.panes),
            lastVisibleWidths: normalizeLastVisibleWidths(parsed.lastVisibleWidths),
            toggles: normalizeToggles(parsed.toggles),
        };
    } catch {
        return null;
    }
}

export function writeLocalWorkspaceState(userId, state, storage = globalThis.localStorage) {
    if (!storage) return;
    try {
        const payload = {
            version: LAYOUT_SCHEMA_VERSION,
            activeLayoutId: typeof state.activeLayoutId === 'string' ? state.activeLayoutId : null,
            panes: normalizeWidths(state.panes),
            lastVisibleWidths: normalizeLastVisibleWidths(state.lastVisibleWidths),
            toggles: normalizeToggles(state.toggles),
        };
        storage.setItem(localStorageKeyForUser(userId), JSON.stringify(payload));
    } catch (err) {
        console.warn('[workspaceLayouts] Failed to persist local workspace layout:', err);
    }
}

/**
 * One-time migration from legacy synced `uiSettings` into the device-local layout shape (§6.4).
 */
export function bootstrapFromLegacyUiSettings(legacySettings) {
    if (!legacySettings || typeof legacySettings !== 'object') {
        const def = BUILTIN_LAYOUTS[0];
        return {
            version: LAYOUT_SCHEMA_VERSION,
            activeLayoutId: def.id,
            panes: clonePanes(def.panes),
            lastVisibleWidths: { ...DEFAULT_LAST_VISIBLE_WIDTHS },
            toggles: { ...def.toggles },
        };
    }

    const showDocuments = legacySettings.showDocuments ?? true;
    const showEditor = legacySettings.showEditor ?? true;
    const showPreview = legacySettings.showPreview ?? true;

    let rawPanes;
    if (showDocuments && showEditor && showPreview) {
        rawPanes = {
            documents: { visible: true, width: 33.33 },
            editor: { visible: true, width: 33.33 },
            preview: { visible: true, width: 33.34 },
        };
    } else if (showDocuments && showEditor && !showPreview) {
        rawPanes = {
            documents: { visible: true, width: 25 },
            editor: { visible: true, width: 75 },
            preview: { visible: false, width: 0 },
        };
    } else if (showDocuments && !showEditor && showPreview) {
        rawPanes = {
            documents: { visible: true, width: 25 },
            editor: { visible: false, width: 0 },
            preview: { visible: true, width: 75 },
        };
    } else if (!showDocuments && showEditor && showPreview) {
        rawPanes = {
            documents: { visible: false, width: 0 },
            editor: { visible: true, width: 50 },
            preview: { visible: true, width: 50 },
        };
    } else {
        rawPanes = {
            documents: { visible: Boolean(showDocuments), width: showDocuments ? 100 : 0 },
            editor: { visible: Boolean(showEditor), width: showEditor ? 100 : 0 },
            preview: { visible: Boolean(showPreview), width: showPreview ? 100 : 0 },
        };
    }

    const panes = normalizeWidths(rawPanes);
    const toggles = normalizeToggles(legacySettings);
    const activeLayoutId = findMatchingBuiltinId({ panes, toggles });

    return {
        version: LAYOUT_SCHEMA_VERSION,
        activeLayoutId,
        panes,
        lastVisibleWidths: {
            documents: panes.documents.visible && panes.documents.width < 100
                ? panes.documents.width
                : DEFAULT_LAST_VISIBLE_WIDTHS.documents,
            editor: panes.editor.visible && panes.editor.width < 100
                ? panes.editor.width
                : DEFAULT_LAST_VISIBLE_WIDTHS.editor,
            preview: panes.preview.visible && panes.preview.width < 100
                ? panes.preview.width
                : DEFAULT_LAST_VISIBLE_WIDTHS.preview,
        },
        toggles,
    };
}
