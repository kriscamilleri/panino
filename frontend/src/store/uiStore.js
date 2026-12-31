// /frontend/src/store/uiStore.js
import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { useSyncStore } from "./syncStore";
import { useAuthStore } from "./authStore";
import { OPEN_NOTES_IN, OPEN_IN_AUTO } from "@/utils/editorMode";
import { DEFAULT_SORT, normalizeSort } from "@/utils/homeView";

/** Phone Home layouts. */
export const HOME_LAYOUTS = ["grid", "list"];

/** Desktop sidebar Documents view modes. */
export const SIDEBAR_VIEW_MODES = ["list", "cards"];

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
  // Desktop sidebar Documents view mode ("list" tree vs mobile-style "cards").
  const sidebarViewMode = ref("list");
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

  // --- Persistence ---

  const debounce = (fn, wait = 500) => {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => fn(...args), wait);
    };
  };

  const saveSettingsToDB = debounce(async () => {
    if (!settingsLoaded || !syncStore.isInitialized) return;
    const settings = {
      showDocuments: showDocuments.value,
      showEditor: showEditor.value,
      showPreview: showPreview.value,
      showStats: showStats.value,
      showMetadata: showMetadata.value,
      editorMenuCollapsed: editorMenuCollapsed.value,
      viewMenuCollapsed: viewMenuCollapsed.value,
      toolsMenuCollapsed: toolsMenuCollapsed.value,
      navbarCollapsed: navbarCollapsed.value,
      scrollSync: scrollSync.value,
      myNotesCollapsed: myNotesCollapsed.value,
      sidebarViewMode: sidebarViewMode.value,
      homeLayout: homeLayout.value,
      openNotesIn: openNotesIn.value,
      noteSort: noteSort.value,
    };
    try {
      await syncStore.personalRepository().exec(
        `INSERT OR REPLACE INTO settings (id, value) VALUES (?, ?)`,
        ["uiSettings", JSON.stringify(settings)],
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
      // CORRECTED: Access the first element of the array directly
      const row = results[0];
      if (row && row.value) {
        const settings = JSON.parse(row.value);
        showDocuments.value = settings.showDocuments ?? true;
        showEditor.value = settings.showEditor ?? true;
        showPreview.value = settings.showPreview ?? true;
        showStats.value = settings.showStats ?? false;
        showMetadata.value = settings.showMetadata ?? false;
        editorMenuCollapsed.value = settings.editorMenuCollapsed ?? false;
        viewMenuCollapsed.value = settings.viewMenuCollapsed ?? false;
        toolsMenuCollapsed.value = settings.toolsMenuCollapsed ?? false;
        navbarCollapsed.value = settings.navbarCollapsed ?? false;
        scrollSync.value = settings.scrollSync ?? false;
        myNotesCollapsed.value = settings.myNotesCollapsed === true;
        sidebarViewMode.value = pick(settings.sidebarViewMode, SIDEBAR_VIEW_MODES, "list");
        homeLayout.value = pick(settings.homeLayout, HOME_LAYOUTS, "grid");
        openNotesIn.value = pick(settings.openNotesIn, OPEN_NOTES_IN, OPEN_IN_AUTO);
        noteSort.value = normalizeSort(settings.noteSort);
      } else {
        resetToDefaults();
      }
    } catch (err) {
      console.error("[uiStore] Failed to load UI settings:", err);
      resetToDefaults();
    } finally {
      settingsLoaded = true;
    }
  }

  function resetToDefaults() {
    showDocuments.value = true;
    showEditor.value = true;
    showPreview.value = true;
    showStats.value = false;
    showMetadata.value = false;
    editorMenuCollapsed.value = false;
    viewMenuCollapsed.value = false;
    toolsMenuCollapsed.value = false;
    navbarCollapsed.value = false;
    scrollSync.value = false;
    myNotesCollapsed.value = false;
    sidebarViewMode.value = "list";
    homeLayout.value = "grid";
    openNotesIn.value = OPEN_IN_AUTO;
    noteSort.value = { ...DEFAULT_SORT };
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

  // Persisted Toggles
  const toggleAndSave = (prop) => {
    prop.value = !prop.value;
    saveSettingsToDB();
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
    sidebarViewMode,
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
    toggleDocuments: () => toggleAndSave(showDocuments),
    toggleEditor: () => toggleAndSave(showEditor),
    togglePreview: () => toggleAndSave(showPreview),
    toggleStats: () => toggleAndSave(showStats),
    toggleMetadata: () => toggleAndSave(showMetadata),
    toggleEditorMenuCollapsed: () => toggleAndSave(editorMenuCollapsed),
    toggleViewMenuCollapsed: () => toggleAndSave(viewMenuCollapsed),
    toggleToolsMenuCollapsed: () => toggleAndSave(toolsMenuCollapsed),
    toggleNavbarCollapsed: () => toggleAndSave(navbarCollapsed),
    toggleScrollSync: () => toggleAndSave(scrollSync),
    toggleMyNotesCollapsed: () => toggleAndSave(myNotesCollapsed),
    toggleSidebarViewMode: () => {
      sidebarViewMode.value = sidebarViewMode.value === "cards" ? "list" : "cards";
      saveSettingsToDB();
    },
    setSidebarViewMode: (value) => setPreference(sidebarViewMode, value, SIDEBAR_VIEW_MODES),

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
