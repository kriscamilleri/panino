// /frontend/src/store/layoutStore.js
import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { v4 as uuidv4 } from 'uuid';
import { useSyncStore } from './syncStore';
import { useAuthStore } from './authStore';
import { useUiStore } from './uiStore';
import {
    BUILTIN_DEFAULT_ID,
    BUILTIN_LAYOUTS,
    DEFAULT_LAST_VISIBLE_WIDTHS,
    LAYOUT_ROW_PREFIX,
    MAX_CUSTOM_LAYOUTS,
    allocateOnShow,
    allPanesHidden,
    bootstrapFromLegacyUiSettings,
    clonePanes,
    dashboardClampedDocumentsWidth,
    layoutNameError,
    layoutsMatch,
    normalizeLastVisibleWidths,
    normalizeToggles,
    normalizeWidths,
    parseCustomLayoutRow,
    readLocalWorkspaceState,
    redistributeOnHide,
    resizeEditorPreview,
    resizeSidebar,
    serializeCustomLayoutValue,
    sortCustomLayouts,
    writeLocalWorkspaceState,
} from '@/utils/workspaceLayouts';

export const useLayoutStore = defineStore('layoutStore', () => {
    const syncStore = useSyncStore();
    const authStore = useAuthStore();
    const ui = useUiStore();

    const customLayouts = ref([]);
    const panes = ref(clonePanes(BUILTIN_LAYOUTS[0].panes));
    const lastVisibleWidths = ref({ ...DEFAULT_LAST_VISIBLE_WIDTHS });
    const activeLayoutId = ref(BUILTIN_DEFAULT_ID);
    const hasLocalState = ref(false);
    const initialized = ref(false);

    // Suppresses re-entrant observer notifications while `applyWorkspaceState` updates `uiStore`.
    let applyingAtomically = false;

    const currentUserId = computed(() => authStore.user?.id || 'guest');

    const allLayouts = computed(() => [
        ...BUILTIN_LAYOUTS,
        ...sortCustomLayouts(customLayouts.value),
    ]);

    const activeLayout = computed(() => {
        if (!activeLayoutId.value) return null;
        return allLayouts.value.find((l) => l.id === activeLayoutId.value) || null;
    });

    const activeLayoutName = computed(() => activeLayout.value?.name || 'Custom');
    const isEmptyWorkspace = computed(() => allPanesHidden(panes.value));
    const canSaveLayout = computed(
        () => !isEmptyWorkspace.value && customLayouts.value.length < MAX_CUSTOM_LAYOUTS,
    );

    const widths = computed(() => ({
        documents: panes.value.documents.width,
        editor: panes.value.editor.width,
        preview: panes.value.preview.width,
    }));

    function currentToggles() {
        return normalizeToggles({
            scrollSync: ui.scrollSync,
            showStats: ui.showStats,
            showMetadata: ui.showMetadata,
            navbarCollapsed: ui.navbarCollapsed,
            viewMenuCollapsed: ui.viewMenuCollapsed,
            editorMenuCollapsed: ui.editorMenuCollapsed,
            toolsMenuCollapsed: ui.toolsMenuCollapsed,
        });
    }

    function currentSnapshot() {
        return {
            panes: clonePanes(panes.value),
            toggles: currentToggles(),
        };
    }

    function persistLocal() {
        writeLocalWorkspaceState(currentUserId.value, {
            activeLayoutId: activeLayoutId.value,
            panes: panes.value,
            lastVisibleWidths: lastVisibleWidths.value,
            toggles: currentToggles(),
        });
        hasLocalState.value = true;
    }

    function syncUiFromState(nextPanes, nextToggles) {
        applyingAtomically = true;
        try {
            ui.applyWorkspaceState({
                showDocuments: nextPanes.documents.visible,
                showEditor: nextPanes.editor.visible,
                showPreview: nextPanes.preview.visible,
                ...nextToggles,
            });
        } finally {
            applyingAtomically = false;
        }
    }

    function reconcileActiveLayout() {
        if (!activeLayoutId.value) return;
        const target = allLayouts.value.find((l) => l.id === activeLayoutId.value);
        if (!target || !layoutsMatch(currentSnapshot(), target)) {
            activeLayoutId.value = null;
        }
    }

    /** Load device-local workspace state immediately (sync, no DB wait to prevent width flash). */
    function loadLocalState(userId = currentUserId.value) {
        const saved = readLocalWorkspaceState(userId);
        if (saved) {
            hasLocalState.value = true;
            panes.value = saved.panes;
            lastVisibleWidths.value = saved.lastVisibleWidths;
            activeLayoutId.value = saved.activeLayoutId;
            syncUiFromState(saved.panes, saved.toggles);
        } else {
            hasLocalState.value = false;
            const def = BUILTIN_LAYOUTS[0];
            panes.value = clonePanes(def.panes);
            lastVisibleWidths.value = { ...DEFAULT_LAST_VISIBLE_WIDTHS };
            activeLayoutId.value = def.id;
            syncUiFromState(panes.value, def.toggles);
        }
        initialized.value = true;
    }

    /** One-time bootstrap from legacy synced `uiSettings` on devices with no localStorage entry. */
    async function bootstrapIfNeeded() {
        if (hasLocalState.value || !syncStore.isInitialized) return;
        try {
            const rows = await syncStore.personalRepository().execute(
                `SELECT value FROM settings WHERE id = 'uiSettings'`,
            );
            const raw = rows?.[0]?.value;
            let legacy = null;
            if (raw) {
                try {
                    legacy = JSON.parse(raw);
                } catch {
                    legacy = null;
                }
            }
            const seeded = bootstrapFromLegacyUiSettings(legacy);
            panes.value = seeded.panes;
            lastVisibleWidths.value = seeded.lastVisibleWidths;
            activeLayoutId.value = seeded.activeLayoutId;
            syncUiFromState(seeded.panes, seeded.toggles);
            persistLocal();
        } catch (err) {
            console.warn('[layoutStore] Failed to bootstrap legacy uiSettings:', err);
        }
    }

    /** Load all saved custom layouts from personal `settings` (`layout.preset.*`). */
    async function loadCustomLayouts() {
        if (!syncStore.isInitialized) return;
        try {
            const rows = await syncStore.personalRepository().execute(
                `SELECT id, value FROM settings WHERE id LIKE ?`,
                [`${LAYOUT_ROW_PREFIX}%`],
            );
            const parsed = [];
            for (const row of rows || []) {
                const layout = parseCustomLayoutRow(row.id, row.value);
                if (layout) parsed.push(layout);
                else console.warn('[layoutStore] Skipping malformed layout row:', row.id);
            }
            customLayouts.value = sortCustomLayouts(parsed);

            // If the active custom layout was deleted remotely, transition label to Custom
            // while leaving the live workspace undisturbed (§6.4 / §9.3).
            if (
                activeLayoutId.value &&
                activeLayoutId.value.startsWith(LAYOUT_ROW_PREFIX) &&
                !customLayouts.value.some((l) => l.id === activeLayoutId.value)
            ) {
                activeLayoutId.value = null;
                persistLocal();
            }
        } catch (err) {
            console.error('[layoutStore] Failed to load custom layouts:', err);
        }
    }

    /** Apply any built-in or saved custom layout atomically. */
    function applyLayout(id) {
        const target = allLayouts.value.find((l) => l.id === id);
        if (!target) return false;

        const nextPanes = normalizeWidths(target.panes);
        const nextLast = normalizeLastVisibleWidths(lastVisibleWidths.value);
        for (const key of ['documents', 'editor', 'preview']) {
            if (nextPanes[key].visible && nextPanes[key].width < 100) {
                nextLast[key] = nextPanes[key].width;
            }
        }
        panes.value = nextPanes;
        lastVisibleWidths.value = nextLast;
        activeLayoutId.value = target.id;
        syncUiFromState(nextPanes, target.toggles);
        persistLocal();
        return true;
    }

    /** Handle a pane visibility toggle originating from `uiStore` (View bar, Collapse, Search). */
    function setPaneVisible(paneKey, visible) {
        if (applyingAtomically) return;
        const currentVisible = Boolean(panes.value[paneKey]?.visible);
        if (currentVisible === Boolean(visible)) return;

        const res = visible
            ? allocateOnShow(panes.value, paneKey, lastVisibleWidths.value)
            : redistributeOnHide(panes.value, paneKey, lastVisibleWidths.value);

        panes.value = res.panes;
        lastVisibleWidths.value = res.lastVisibleWidths;
        syncUiFromState(res.panes, currentToggles());
        reconcileActiveLayout();
        persistLocal();
    }

    /** Handle any of the 7 workspace toggle changes (`scrollSync`, `showStats`, etc.). */
    function onWorkspaceToggleChanged() {
        if (applyingAtomically) return;
        reconcileActiveLayout();
        persistLocal();
    }

    /** Live drag handler for the Documents sidebar resizer. */
    function dragSidebar(workspaceWidthPx, pointerWidthPx, { commit = false, allowCollapse = true } = {}) {
        const res = resizeSidebar(panes.value, workspaceWidthPx, pointerWidthPx, {
            allowCollapse,
            lastVisibleWidths: lastVisibleWidths.value,
        });
        panes.value = res.panes;
        lastVisibleWidths.value = res.lastVisibleWidths;
        if (res.collapsed) {
            syncUiFromState(res.panes, currentToggles());
        }
        reconcileActiveLayout();
        if (commit || res.collapsed) persistLocal();
        return res;
    }

    /** Live drag handler for the Editor/Preview resizer inside ContentArea. */
    function dragEditorPreview(contentAreaWidthPx, pointerEditorPx, { commit = false, allowCollapse = true } = {}) {
        const res = resizeEditorPreview(panes.value, contentAreaWidthPx, pointerEditorPx, {
            allowCollapse,
            lastVisibleWidths: lastVisibleWidths.value,
        });
        panes.value = res.panes;
        lastVisibleWidths.value = res.lastVisibleWidths;
        if (res.collapsedPane) {
            syncUiFromState(res.panes, currentToggles());
        }
        reconcileActiveLayout();
        if (commit || res.collapsedPane) persistLocal();
        return res;
    }

    /** Keyboard nudge (`±deltaPct`) on the Documents sidebar resizer (clamps, never collapses). */
    function nudgeSidebar(deltaPct, workspaceWidthPx = 1280) {
        if (!panes.value.documents.visible) return;
        const targetPx = ((panes.value.documents.width + deltaPct) / 100) * workspaceWidthPx;
        dragSidebar(workspaceWidthPx, targetPx, { commit: true, allowCollapse: false });
    }

    /** Keyboard nudge (`±deltaPct`) on the Editor/Preview resizer (clamps, never collapses). */
    function nudgeEditorPreview(deltaPct, contentAreaWidthPx = 900) {
        if (!panes.value.editor.visible || !panes.value.preview.visible) return;
        const pool = 100 - (panes.value.documents.visible ? panes.value.documents.width : 0);
        if (pool <= 0) return;
        const currentRatio = panes.value.editor.width / pool;
        const targetPx = (currentRatio + deltaPct / 100) * contentAreaWidthPx;
        dragEditorPreview(contentAreaWidthPx, targetPx, { commit: true, allowCollapse: false });
    }

    /** Save the current workspace panes + toggles as a synced personal custom layout. */
    async function saveCurrentLayout(rawName) {
        if (isEmptyWorkspace.value) {
            return { ok: false, error: 'Show at least one pane to save a layout.' };
        }
        if (customLayouts.value.length >= MAX_CUSTOM_LAYOUTS) {
            return { ok: false, error: `Maximum of ${MAX_CUSTOM_LAYOUTS} saved layouts reached.` };
        }
        const err = layoutNameError(rawName, customLayouts.value);
        if (err) return { ok: false, error: err };

        const name = String(rawName).trim();
        const uuid = uuidv4();
        const rowId = `${LAYOUT_ROW_PREFIX}${uuid}`;
        const createdAt = new Date().toISOString();
        const snapshot = currentSnapshot();
        const value = serializeCustomLayoutValue({
            uuid,
            name,
            panes: snapshot.panes,
            toggles: snapshot.toggles,
            createdAt,
        });

        await syncStore.personalRepository().exec(
            `INSERT OR REPLACE INTO settings (id, value) VALUES (?, ?)`,
            [rowId, value],
        );

        const record = {
            id: rowId,
            uuid,
            name,
            builtin: false,
            panes: snapshot.panes,
            toggles: snapshot.toggles,
            createdAt,
        };
        customLayouts.value = sortCustomLayouts([...customLayouts.value, record]);
        activeLayoutId.value = rowId;
        persistLocal();
        return { ok: true, layout: record };
    }

    /** Delete a saved custom layout from personal `settings`. */
    async function deleteCustomLayout(rowId) {
        const existing = customLayouts.value.find((l) => l.id === rowId);
        if (!existing) return { ok: false };

        await syncStore.personalRepository().exec(
            `DELETE FROM settings WHERE id = ?`,
            [rowId],
        );
        customLayouts.value = customLayouts.value.filter((l) => l.id !== rowId);
        if (activeLayoutId.value === rowId) {
            activeLayoutId.value = null;
            persistLocal();
        }
        return { ok: true, layout: existing };
    }

    function renderedDocumentsWidth(isDocumentOpen) {
        if (!panes.value.documents.visible) return 0;
        if (!isDocumentOpen) return dashboardClampedDocumentsWidth(panes.value);
        return panes.value.documents.width;
    }

    // Immediate local state load on startup and user switch (prevents any width flash).
    watch(
        currentUserId,
        (uid) => {
            customLayouts.value = [];
            loadLocalState(uid);
        },
        { immediate: true },
    );

    // Sync-backed custom layouts + one-time legacy `uiSettings` bootstrap once DB is ready.
    watch(
        () => [syncStore.isInitialized, currentUserId.value],
        async ([ready]) => {
            if (!ready) return;
            await bootstrapIfNeeded();
            await loadCustomLayouts();
        },
        { immediate: true },
    );

    // Reload custom layouts whenever remote sync writes to personal `settings`.
    syncStore.onRemoteChangesApplied?.((dbKey, changes) => {
        if (dbKey !== syncStore.personalDbKey) return;
        const touchedSettings = !Array.isArray(changes) || changes.some((c) => {
            const table = c?.table ?? c?.[0];
            return !table || table === 'settings';
        });
        if (touchedSettings) {
            void loadCustomLayouts();
        }
    });

    // Register uiStore callbacks so manual pane/workspace toggles update layoutStore cleanly.
    ui.registerLayoutBridge?.({
        setPaneVisible,
        onWorkspaceToggleChanged,
    });

    return {
        // State
        customLayouts,
        panes,
        widths,
        lastVisibleWidths,
        activeLayoutId,
        initialized,

        // Computed
        allLayouts,
        activeLayout,
        activeLayoutName,
        isEmptyWorkspace,
        canSaveLayout,

        // Actions
        loadLocalState,
        loadCustomLayouts,
        applyLayout,
        setPaneVisible,
        onWorkspaceToggleChanged,
        dragSidebar,
        dragEditorPreview,
        nudgeSidebar,
        nudgeEditorPreview,
        persistLocal,
        saveCurrentLayout,
        deleteCustomLayout,
        renderedDocumentsWidth,
    };
});
