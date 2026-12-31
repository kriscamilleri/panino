// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import {
    BUILTIN_DEFAULT_ID,
    BUILTIN_FOCUS_ID,
    BUILTIN_LIVE_WRITING_ID,
    LAYOUT_ROW_PREFIX,
    MAX_CUSTOM_LAYOUTS,
    localStorageKeyForUser,
    serializeCustomLayoutValue,
} from '@/utils/workspaceLayouts';

const PERSONAL_DB_KEY = 'user:11111111-1111-4111-8111-111111111111';
const SPACE_DB_KEY = 'space:22222222-2222-4222-8222-222222222222';

let settingsRows;
let remoteListeners;
let syncState;
let authState;
let execSpy;

vi.mock('@/store/syncStore', () => ({
    useSyncStore: () => ({
        get isInitialized() { return syncState.isInitialized; },
        get personalDbKey() { return syncState.personalDbKey; },
        personalRepository: () => ({
            execute: async (sql, params = []) => {
                if (sql.includes("id = 'uiSettings'")) {
                    const val = settingsRows.get('uiSettings');
                    return val !== undefined ? [{ value: val }] : [];
                }
                if (sql.includes('id LIKE ?')) {
                    const prefix = String(params[0] || '').replace(/%$/, '');
                    const out = [];
                    for (const [id, value] of settingsRows.entries()) {
                        if (id.startsWith(prefix)) out.push({ id, value });
                    }
                    return out;
                }
                return [];
            },
            exec: async (sql, params = []) => {
                execSpy(sql, params);
                if (sql.startsWith('INSERT OR REPLACE INTO settings')) {
                    settingsRows.set(params[0], params[1]);
                } else if (sql.startsWith('DELETE FROM settings')) {
                    settingsRows.delete(params[0]);
                }
            },
        }),
        onRemoteChangesApplied: (cb) => {
            remoteListeners.push(cb);
            return () => {
                remoteListeners = remoteListeners.filter((x) => x !== cb);
            };
        },
    }),
}));

vi.mock('@/store/authStore', () => ({
    useAuthStore: () => authState,
}));

const { useUiStore } = await import('@/store/uiStore');
const { useLayoutStore } = await import('@/store/layoutStore');

function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
    localStorage.clear();
    settingsRows = new Map();
    remoteListeners = [];
    execSpy = vi.fn();
    syncState = reactive({ isInitialized: true, personalDbKey: PERSONAL_DB_KEY });
    authState = reactive({ user: { id: 'user-a' } });
    setActivePinia(createPinia());
});

describe('layoutStore', () => {
    it('loads Default (33.33/33.33/33.34) for a fresh user', async () => {
        const ui = useUiStore();
        const layoutStore = useLayoutStore();
        await flush();

        expect(layoutStore.activeLayoutId).toBe(BUILTIN_DEFAULT_ID);
        expect(layoutStore.activeLayoutName).toBe('Default');
        expect(layoutStore.widths).toEqual({ documents: 33.33, editor: 33.33, preview: 33.34 });
        expect(ui.showDocuments).toBe(true);
        expect(ui.showEditor).toBe(true);
        expect(ui.showPreview).toBe(true);
    });

    it('bootstraps once from legacy uiSettings when localStorage has no entry', async () => {
        settingsRows.set('uiSettings', JSON.stringify({
            showDocuments: false,
            showEditor: true,
            showPreview: false,
            scrollSync: false,
            showStats: true,
        }));

        const ui = useUiStore();
        const layoutStore = useLayoutStore();
        await flush();

        expect(ui.showDocuments).toBe(false);
        expect(ui.showEditor).toBe(true);
        expect(ui.showPreview).toBe(false);
        expect(ui.showStats).toBe(true);
        expect(layoutStore.widths).toEqual({ documents: 0, editor: 100, preview: 0 });
        expect(localStorage.getItem(localStorageKeyForUser('user-a'))).toBeTruthy();
    });

    it('applyLayout updates uiStore atomically, persists locally, and never writes desktop fields to uiSettings', async () => {
        settingsRows.set('uiSettings', JSON.stringify({ showDocuments: true, homeLayout: 'grid' }));
        const ui = useUiStore();
        const layoutStore = useLayoutStore();
        await flush();
        execSpy.mockClear();

        layoutStore.applyLayout(BUILTIN_LIVE_WRITING_ID);
        expect(layoutStore.activeLayoutId).toBe(BUILTIN_LIVE_WRITING_ID);
        expect(ui.showDocuments).toBe(false);
        expect(ui.showEditor).toBe(true);
        expect(ui.showPreview).toBe(true);
        expect(ui.scrollSync).toBe(true);
        expect(layoutStore.widths).toEqual({ documents: 0, editor: 30, preview: 70 });

        await new Promise((resolve) => setTimeout(resolve, 600));
        expect(execSpy).not.toHaveBeenCalled();

        const stored = JSON.parse(localStorage.getItem(localStorageKeyForUser('user-a')));
        expect(stored.activeLayoutId).toBe(BUILTIN_LIVE_WRITING_ID);
        expect(stored.toggles.scrollSync).toBe(true);
    });

    it('transitions activeLayoutId to null (Custom) on manual pane toggle, workspace toggle, or drag', async () => {
        const ui = useUiStore();
        const layoutStore = useLayoutStore();
        await flush();

        ui.toggleScrollSync();
        expect(layoutStore.activeLayoutId).toBeNull();
        expect(layoutStore.activeLayoutName).toBe('Custom');

        layoutStore.applyLayout(BUILTIN_DEFAULT_ID);
        expect(layoutStore.activeLayoutId).toBe(BUILTIN_DEFAULT_ID);

        ui.toggleDocuments();
        expect(ui.showDocuments).toBe(false);
        expect(layoutStore.activeLayoutId).toBeNull();

        layoutStore.applyLayout(BUILTIN_DEFAULT_ID);
        layoutStore.dragSidebar(1000, 220, { commit: true });
        expect(layoutStore.widths.documents).toBe(22);
        expect(layoutStore.activeLayoutId).toBeNull();
    });

    it('saves, loads, and deletes custom layouts in personal settings', async () => {
        const ui = useUiStore();
        const layoutStore = useLayoutStore();
        await flush();

        layoutStore.applyLayout(BUILTIN_FOCUS_ID);
        ui.toggleStats();

        const dupBuiltIn = await layoutStore.saveCurrentLayout('Focus');
        expect(dupBuiltIn.ok).toBe(false);

        const saved = await layoutStore.saveCurrentLayout('My Writing');
        expect(saved.ok).toBe(true);
        expect(saved.layout.id.startsWith(LAYOUT_ROW_PREFIX)).toBe(true);
        expect(layoutStore.activeLayoutId).toBe(saved.layout.id);
        expect(layoutStore.activeLayoutName).toBe('My Writing');
        expect(settingsRows.has(saved.layout.id)).toBe(true);

        const dupCustom = await layoutStore.saveCurrentLayout('my writing');
        expect(dupCustom.ok).toBe(false);

        // Deleting active custom layout clears activeLayoutId without changing panes/toggles
        const del = await layoutStore.deleteCustomLayout(saved.layout.id);
        expect(del.ok).toBe(true);
        expect(settingsRows.has(saved.layout.id)).toBe(false);
        expect(layoutStore.activeLayoutId).toBeNull();
        expect(ui.showEditor).toBe(true);
        expect(ui.showStats).toBe(true);
    });

    it('enforces the 50-layout cap', async () => {
        for (let i = 0; i < MAX_CUSTOM_LAYOUTS; i += 1) {
            const uuid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
            settingsRows.set(
                `${LAYOUT_ROW_PREFIX}${uuid}`,
                serializeCustomLayoutValue({
                    uuid,
                    name: `Layout ${i}`,
                    panes: {
                        documents: { visible: true, width: 25 },
                        editor: { visible: true, width: 75 },
                        preview: { visible: false, width: 0 },
                    },
                    toggles: {},
                }),
            );
        }
        const layoutStore = useLayoutStore();
        await flush();

        expect(layoutStore.customLayouts).toHaveLength(MAX_CUSTOM_LAYOUTS);
        expect(layoutStore.canSaveLayout).toBe(false);
        const res = await layoutStore.saveCurrentLayout('Layout 51');
        expect(res.ok).toBe(false);
    });

    it('reloads custom layouts only on personal settings remote sync changes', async () => {
        const layoutStore = useLayoutStore();
        await flush();
        expect(layoutStore.customLayouts).toHaveLength(0);

        const uuid = '12345678-1234-4123-8123-123456789abc';
        settingsRows.set(
            `${LAYOUT_ROW_PREFIX}${uuid}`,
            serializeCustomLayoutValue({
                uuid,
                name: 'Remote Review',
                panes: {
                    documents: { visible: true, width: 20 },
                    editor: { visible: true, width: 40 },
                    preview: { visible: true, width: 40 },
                },
                toggles: { scrollSync: true },
            }),
        );

        // Space DB change is ignored
        remoteListeners.forEach((cb) => cb(SPACE_DB_KEY, [{ table: 'settings' }]));
        await flush();
        expect(layoutStore.customLayouts).toHaveLength(0);

        // Personal notes-only change is ignored
        remoteListeners.forEach((cb) => cb(PERSONAL_DB_KEY, [{ table: 'notes' }]));
        await flush();
        expect(layoutStore.customLayouts).toHaveLength(0);

        // Personal settings change reloads custom layouts
        remoteListeners.forEach((cb) => cb(PERSONAL_DB_KEY, [{ table: 'settings' }]));
        await flush();
        expect(layoutStore.customLayouts).toHaveLength(1);
        expect(layoutStore.customLayouts[0].name).toBe('Remote Review');
    });

    it('isolates localStorage across account switches', async () => {
        const layoutStore = useLayoutStore();
        await flush();

        layoutStore.applyLayout(BUILTIN_FOCUS_ID);
        expect(layoutStore.activeLayoutId).toBe(BUILTIN_FOCUS_ID);

        authState.user = { id: 'user-b' };
        await flush();
        expect(layoutStore.activeLayoutId).toBe(BUILTIN_DEFAULT_ID);

        authState.user = { id: 'user-a' };
        await flush();
        expect(layoutStore.activeLayoutId).toBe(BUILTIN_FOCUS_ID);
    });

    it('preserves legacy desktop keys in uiSettings when saving a non-layout preference', async () => {
        settingsRows.set('uiSettings', JSON.stringify({
            showDocuments: false,
            scrollSync: true,
            homeLayout: 'grid',
        }));
        const ui = useUiStore();
        useLayoutStore();
        await flush();

        ui.setHomeLayout('list');
        await new Promise((resolve) => setTimeout(resolve, 600));

        const saved = JSON.parse(settingsRows.get('uiSettings'));
        expect(saved.homeLayout).toBe('list');
        expect(saved.showDocuments).toBe(false);
        expect(saved.scrollSync).toBe(true);
    });
});
