// /frontend/src/store/uiStore.js
import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { useSyncStore } from "./syncStore";
import { useAuthStore } from "./authStore";
import { OPEN_NOTES_IN, OPEN_IN_AUTO } from "@/utils/editorMode";
import { DEFAULT_SORT, normalizeSort } from "@/utils/homeView";

/** Phone Home layouts. */
export const HOME_LAYOUTS = ["grid", "list"];

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

export const useUiStore = defineStore("uiStore", () => {
  const syncStore = useSyncStore();
  const authStore = useAuthStore();

  // --- Reactive State ---
  const showDocuments = ref(true);
  const showEditor = ref(true);
  const showPreview = ref(true);
  const showStats = ref(false);
  const showMetadata = ref(false);
  const editorMenuCollapsed = ref(false);
  const viewMenuCollapsed = ref(false);
  const toolsMenuCollapsed = ref(false);
  const navbarCollapsed = ref(false);
  const scrollSync = ref(false);
  // The sidebar's My Notes group (shown once there is a space), desktop and phone.
  const myNotesCollapsed = ref(false);
  // Phone preferences (Settings → Notes).
  const homeLayout = ref("grid");
  const openNotesIn = ref(OPEN_IN_AUTO);
  // How Home and folders order notes (Settings, or the sort button).
  const noteSort = ref({ ...DEFAULT_SORT });

  // Menu visibility (transient, not persisted)
  const showViewMenu = ref(false);
  const showActionBar = ref(false);
  const showFileMenu = ref(false);
  const showAddonsMenu = ref(false);

  // Modal and Toast state (transient)
  const showImportModal = ref(false);
  const showExportModal = ref(false);
  // The add-on modal that is open, if any (components/addons/AddonModalHost.vue).
  /** @type {import('vue').Ref<{ addonId: string, modalId: string } | null>} */
  const addonModal = ref(null);
  const showVariablesModal = ref(false);
  const showImageLibraryModal = ref(false);
  const toasts = ref([]);

  let settingsLoaded = false;
  // Registered by `layoutStore` to coordinate desktop pane visibility & workspace toggles
  // locally without creating a circular Pinia import.
  let layoutBridge = null;

  // --- Persistence ---

  const debounce = (fn, wait = 500) => {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => fn(...args), wait);
    };
  };

  /**
   * Persist only non-layout account preferences (`myNotesCollapsed`, `homeLayout`,
   * `openNotesIn`, `noteSort`) to synced `uiSettings` using read-merge-write so
   * any legacy desktop fields already stored in that row are preserved for older
   * cached clients (docs/specs/active/workspace-layouts.md §6.4).
   */
  const saveSettingsToDB = debounce(async () => {
    if (!settingsLoaded || !syncStore.isInitialized) return;
    try {
      const existingRows = await syncStore.personalRepository().execute(
        `SELECT value FROM settings WHERE id = 'uiSettings'`,
      );
      let existing = {};
      const raw = existingRows?.[0]?.value;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") existing = parsed;
        } catch {
          existing = {};
        }
      }
      const merged = {
        ...existing,
        myNotesCollapsed: myNotesCollapsed.value,
        homeLayout: homeLayout.value,
        openNotesIn: openNotesIn.value,
        noteSort: noteSort.value,
      };
      await syncStore.personalRepository().exec(
        `INSERT OR REPLACE INTO settings (id, value) VALUES (?, ?)`,
        ["uiSettings", JSON.stringify(merged)],
      );
    } catch (err) {
      console.error("[uiStore] Failed to save UI settings:", err);
    }
  });

  async function loadSettingsFromDB() {
    if (!syncStore.isInitialized) return;
    try {
      const results = await syncStore.personalRepository().execute(
        `SELECT value FROM settings WHERE id = 'uiSettings'`,
      );
      const row = results[0];
      if (row && row.value) {
        const settings = JSON.parse(row.value);
        myNotesCollapsed.value = settings.myNotesCollapsed === true;
        homeLayout.value = pick(settings.homeLayout, HOME_LAYOUTS, "grid");
        openNotesIn.value = pick(settings.openNotesIn, OPEN_NOTES_IN, OPEN_IN_AUTO);
        noteSort.value = normalizeSort(settings.noteSort);
      } else {
        resetNonLayoutDefaults();
      }
    } catch (err) {
      console.error("[uiStore] Failed to load UI settings:", err);
      resetNonLayoutDefaults();
    } finally {
      settingsLoaded = true;
    }
  }

  function resetNonLayoutDefaults() {
    myNotesCollapsed.value = false;
    homeLayout.value = "grid";
    openNotesIn.value = OPEN_IN_AUTO;
    noteSort.value = { ...DEFAULT_SORT };
  }

  function registerLayoutBridge(bridge) {
    layoutBridge = bridge;
  }

  /** Atomically apply desktop pane visibility and workspace toggles from `layoutStore`. */
  function applyWorkspaceState(state = {}) {
    if ("showDocuments" in state) showDocuments.value = Boolean(state.showDocuments);
    if ("showEditor" in state) showEditor.value = Boolean(state.showEditor);
    if ("showPreview" in state) showPreview.value = Boolean(state.showPreview);
    if ("showStats" in state) showStats.value = Boolean(state.showStats);
    if ("showMetadata" in state) showMetadata.value = Boolean(state.showMetadata);
    if ("scrollSync" in state) scrollSync.value = Boolean(state.scrollSync);
    if ("navbarCollapsed" in state) navbarCollapsed.value = Boolean(state.navbarCollapsed);
    if ("viewMenuCollapsed" in state) viewMenuCollapsed.value = Boolean(state.viewMenuCollapsed);
    if ("editorMenuCollapsed" in state) editorMenuCollapsed.value = Boolean(state.editorMenuCollapsed);
    if ("toolsMenuCollapsed" in state) toolsMenuCollapsed.value = Boolean(state.toolsMenuCollapsed);
  }

  /** Set a validated phone preference and persist it with the other UI settings. */
  function setPreference(prop, value, allowed) {
    if (!allowed.includes(value)) throw new Error(`Unsupported value ${value}`);
    prop.value = value;
    saveSettingsToDB();
  }

  // Load settings when the DB is ready or when the user changes
  watch(
    () => [syncStore.isInitialized, authStore.user?.id],
    ([ready, _userId]) => {
      if (ready) {
        settingsLoaded = false; // Force reload on user change
        loadSettingsFromDB();
      }
    },
    { immediate: true },
  );

  // --- Computed Properties ---
  const isAnyMenuOpen = computed(
    () =>
      showViewMenu.value ||
      showActionBar.value ||
      showFileMenu.value ||
      showAddonsMenu.value,
  );

  // --- Actions ---

  // Persisted Non-Layout Toggles (synced to `uiSettings`)
  const toggleAndSave = (prop) => {
    prop.value = !prop.value;
    saveSettingsToDB();
  };

  // Device-local desktop pane toggles (coordinated by `layoutStore`, never written to `uiSettings`)
  const togglePane = (paneKey, prop) => {
    const next = !prop.value;
    if (layoutBridge?.setPaneVisible) {
      layoutBridge.setPaneVisible(paneKey, next);
    } else {
      prop.value = next;
    }
  };

  // Device-local desktop workspace toggles (persisted via `layoutStore`, never written to `uiSettings`)
  const toggleWorkspaceFlag = (prop) => {
    prop.value = !prop.value;
    layoutBridge?.onWorkspaceToggleChanged?.();
  };

  // Transient Menu Toggles
  const toggleMenu = (menuRef) => {
    const otherMenus = [
      showViewMenu,
      showActionBar,
      showFileMenu,
      showAddonsMenu,
    ].filter(
      (m) => m !== menuRef,
    );
    const isOpening = !menuRef.value;

    // Close other menus
    otherMenus.forEach((m) => (m.value = false));

    // Toggle the target menu
    menuRef.value = isOpening;
  };

  // Toasts
  /**
   * @param {string} message
   * @param {'success'|'error'|'info'|'warning'} [type]
   * @param {number} [duration] ms
   * @param {{ action?: { label: string, onSelect: () => void } }} [options]
   *   an action button, such as Undo; selecting it also closes the toast
   */
  function addToast(message, type = "info", duration = 5000, { action } = {}) {
    const id = Date.now() + Math.random();
    toasts.value.push({ id, message, type, action: action || null });
    setTimeout(() => removeToast(id), duration);
    return id;
  }

  function removeToast(id) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  return {
    // State
    showDocuments,
    showEditor,
    showPreview,
    showStats,
    showMetadata,
    editorMenuCollapsed,
    viewMenuCollapsed,
    toolsMenuCollapsed,
    navbarCollapsed,
    scrollSync,
    myNotesCollapsed,
    homeLayout,
    openNotesIn,
    noteSort,
    showViewMenu,
    showActionBar,
    showFileMenu,
    showAddonsMenu,
    showImportModal,
    showExportModal,
    addonModal,
    showVariablesModal,
    toasts,
    showImageLibraryModal,

    // Computed
    isAnyMenuOpen,

    // Actions
    loadSettingsFromDB,
    registerLayoutBridge,
    applyWorkspaceState,
    toggleDocuments: () => togglePane("documents", showDocuments),
    toggleEditor: () => togglePane("editor", showEditor),
    togglePreview: () => togglePane("preview", showPreview),
    toggleStats: () => toggleWorkspaceFlag(showStats),
    toggleMetadata: () => toggleWorkspaceFlag(showMetadata),
    toggleEditorMenuCollapsed: () => toggleWorkspaceFlag(editorMenuCollapsed),
    toggleViewMenuCollapsed: () => toggleWorkspaceFlag(viewMenuCollapsed),
    toggleToolsMenuCollapsed: () => toggleWorkspaceFlag(toolsMenuCollapsed),
    toggleNavbarCollapsed: () => toggleWorkspaceFlag(navbarCollapsed),
    toggleScrollSync: () => toggleWorkspaceFlag(scrollSync),
    toggleMyNotesCollapsed: () => toggleAndSave(myNotesCollapsed),

    toggleViewMenu: () => toggleMenu(showViewMenu),
    toggleActionBar: () => toggleMenu(showActionBar),
    toggleFileMenu: () => toggleMenu(showFileMenu),
    toggleAddonsMenu: () => toggleMenu(showAddonsMenu),

    closeAllMenus: () => {
      showViewMenu.value = false;
      showActionBar.value = false;
      showFileMenu.value = false;
      showAddonsMenu.value = false;
    },

    openImportModal: () => (showImportModal.value = true),
    closeImportModal: () => (showImportModal.value = false),
    openExportModal: () => (showExportModal.value = true),
    closeExportModal: () => (showExportModal.value = false),
    openAddonModal: (addonId, modalId) => (addonModal.value = { addonId, modalId }),
    closeAddonModal: () => (addonModal.value = null),
    openVariablesModal: () => (showVariablesModal.value = true),
    closeVariablesModal: () => (showVariablesModal.value = false),
    openImageLibraryModal: () => (showImageLibraryModal.value = true),
    closeImageLibraryModal: () => (showImageLibraryModal.value = false),
    addToast,
    removeToast,
    setHomeLayout: (value) => setPreference(homeLayout, value, HOME_LAYOUTS),
    setOpenNotesIn: (value) => setPreference(openNotesIn, value, OPEN_NOTES_IN),
    /** @param {{ field: string, direction: string }} value */
    setNoteSort: (value) => {
      noteSort.value = normalizeSort(value);
      saveSettingsToDB();
    },
  };
});
