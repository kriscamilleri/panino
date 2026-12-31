<template>
    <div
        class="h-full flex flex-col"
        @dragover.prevent
        @drop="handleRootDrop"
    >
        <div class="flex justify-between items-center mb-4">
            <h2
                class="font-bold text-lg cursor-pointer"
                @click="handleDocumentsClick"
                data-testid="documents-header"
            >
                Documents
            </h2>
            <div
                ref="headerButtonsRef"
                class="flex space-x-2"
            >
                <BaseButton
                    :isActive="searchOpen"
                    @click="toggleSearch"
                    title="Search (Ctrl+Shift+F)"
                    data-testid="documents-search-toggle"
                >
                    <Search class="w-4 h-4" />
                </BaseButton>

                <BaseButton
                    @click="showCreateFileModal"
                    title="New Document"
                    data-testid="documents-new-file-button"
                >
                    <FilePlus class="w-4 h-4" />
                </BaseButton>

                <BaseButton
                    @click="showCreateFolderModal"
                    title="New Folder"
                    data-testid="documents-new-folder-button"
                >
                    <FolderPlus class="w-4 h-4" />
                </BaseButton>

                <BaseButton
                    :isActive="isCardView"
                    @click="toggleViewMode"
                    :title="isCardView ? 'Switch to Tree List View' : 'Switch to Card View'"
                    :aria-label="isCardView ? 'Switch to Tree List View' : 'Switch to Card View'"
                    data-testid="documents-view-mode-toggle"
                >
                    <FolderTree
                        v-if="isCardView"
                        class="w-4 h-4"
                    />
                    <LayoutGrid
                        v-else
                        class="w-4 h-4"
                    />
                </BaseButton>
            </div>
        </div>

        <!-- Google Keep-style inline quick capture ("Take a note…") -->
        <InlineQuickCapture
            v-if="!searchOpen && !tagStore.hasFilters && docStore.syncStore?.personalDbKey"
            :database-key="structureStore.selectedDbKey || docStore.syncStore.personalDbKey"
            :folder-id="structureStore.selectedFolderId"
            @saved="refreshCards"
            @open-doc="openCardDocument"
        />

        <!-- Tag filters and search both replace the tree; an open search wins. -->
        <TagFilterBar v-if="!searchOpen" />
        <div
            v-if="tagStore.hasFilters && !searchOpen"
            class="flex-1 overflow-y-auto"
        >
            <DocumentTransferPanel />
            <TagFilterResults />
        </div>
        <div v-else class="flex-1 overflow-y-auto">
            <DocumentTransferPanel />
            <div
                v-if="docStore.syncStore.bootstrapState.status === 'loading'"
                class="mb-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800"
                role="status"
                data-testid="space-bootstrap-progress"
            >
                Loading shared space {{ docStore.syncStore.bootstrapState.completed + 1 }}
                of {{ docStore.syncStore.bootstrapState.total }}…
            </div>
            <div
                v-else-if="docStore.syncStore.bootstrapState.status === 'upgrade-required'"
                class="mb-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800"
                role="alert"
                data-testid="space-bootstrap-upgrade-required"
            >
                {{ docStore.syncStore.bootstrapState.error }}
            </div>
            <SearchPanel
                v-if="searchOpen"
                @close="closeSearch"
            />
            <div
                v-else-if="isCardView"
                class="sidebar-cards"
                data-testid="documents-card-view"
            >
                <p
                    v-if="cardSections.length === 0"
                    class="px-2 py-6 text-center text-sm text-gray-500"
                >No Documents yet.</p>
                <section
                    v-for="section in cardSections"
                    :key="section.key"
                    class="sidebar-card-section"
                >
                    <h3
                        v-if="cardSections.length > 1"
                        class="sidebar-card-section-label"
                    >{{ section.label }}</h3>
                    <div class="sidebar-card-stack">
                        <NoteCard
                            v-for="doc in section.docs"
                            :key="`${doc.dbKey}:${doc.id}`"
                            :doc="doc"
                            variant="grid"
                            :selected="docStore.selectedFileId === doc.id && docStore.selectedDbKey === doc.dbKey"
                            @open="openCardDocument"
                        />
                    </div>
                </section>
            </div>
            <div
                v-else
                data-testid="documents-tree-normal"
            >
                <ul
                    v-if="!spaceItems.length"
                    class="space-y-1"
                >
                    <li
                        v-for="item in personalItems"
                        :key="item.treeKey || item.id"
                    >
                        <TreeItem
                            :item="item"
                            :is-filtered="false"
                        />
                    </li>
                </ul>
                <ul
                    v-else
                    class="space-y-1"
                >
                    <li data-testid="documents-my-notes">
                        <div
                            class="flex items-center space-x-2 rounded-md py-1 my-1 cursor-pointer hover:bg-gray-100"
                            role="button"
                            tabindex="0"
                            :aria-expanded="!ui.myNotesCollapsed"
                            data-testid="documents-my-notes-toggle"
                            @click="ui.toggleMyNotesCollapsed()"
                            @keydown.enter.prevent="ui.toggleMyNotesCollapsed()"
                            @keydown.space.prevent="ui.toggleMyNotesCollapsed()"
                            @dragover.prevent.stop
                            @drop.prevent.stop="handleRootDrop"
                        >
                            <span class="ml-1 p-1 rounded hover:bg-gray-300">
                                <ChevronRight
                                    v-if="ui.myNotesCollapsed"
                                    class="w-4 h-4"
                                />
                                <ChevronDown
                                    v-else
                                    class="w-4 h-4"
                                />
                            </span>
                            <span class="font-semibold flex-grow truncate">
                                <User class="inline-block w-4 h-4 mr-1" />My Notes
                            </span>
                        </div>
                        <ul
                            v-if="!ui.myNotesCollapsed"
                            class="ml-6 mt-1 border-l pl-2"
                            data-testid="documents-my-notes-items"
                        >
                            <li
                                v-for="item in personalItems"
                                :key="item.treeKey || item.id"
                            >
                                <TreeItem
                                    :item="item"
                                    :is-filtered="false"
                                />
                            </li>
                            <li
                                v-if="!personalItems.length"
                                class="text-sm text-gray-500 pl-2 py-1"
                            >
                                No Documents yet.
                            </li>
                        </ul>
                    </li>
                    <li
                        v-for="item in spaceItems"
                        :key="item.treeKey || item.id"
                    >
                        <TreeItem
                            :item="item"
                            :is-filtered="false"
                        />
                    </li>
                </ul>
            </div>
        </div>

        <CreateDocumentModal
            v-if="showCreateDocumentModal"
            :current-folder-id="structureStore.selectedFolderId"
            :database-key="structureStore.selectedDbKey || docStore.syncStore.personalDbKey"
            @cancel="showCreateDocumentModal = false"
            @created="onDocumentCreated"
        />

        <PromptModal
            v-if="showCreateFolderModalState"
            v-model="newItemName"
            title="Create New Folder"
            label="Folder name"
            placeholder="Enter Folder name"
            confirm-label="Create"
            data-testid="documents-create-modal"
            input-testid="documents-create-modal-input"
            cancel-testid="documents-create-modal-cancel"
            confirm-testid="documents-create-modal-confirm"
            @confirm="confirmCreateFolder"
            @cancel="cancelCreateFolder"
        />
    </div>
</template>

<script setup>
import { computed, ref, nextTick, provide, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useDocStore } from '@/store/docStore';
import { useUiStore } from '@/store/uiStore';
import TreeItem from './TreeItem.vue'
import BaseButton from './BaseButton.vue'
import NoteCard from '@/components/phone/NoteCard.vue'
import CreateDocumentModal from '@/components/CreateDocumentModal.vue'
import InlineQuickCapture from '@/components/InlineQuickCapture.vue'
import { Search, FilePlus, FolderPlus, LayoutGrid, FolderTree, ChevronDown, ChevronRight, User } from 'lucide-vue-next'
import PromptModal from '@/components/PromptModal.vue'
import { useStructureStore } from '@/store/structureStore'
import { useSpaceTransferStore } from '@/store/spaceTransferStore'
import DocumentTransferPanel from '@/components/DocumentTransferPanel.vue'
import TagFilterBar from '@/components/tags/TagFilterBar.vue'
import TagFilterResults from '@/components/tags/TagFilterResults.vue'
import { useTagStore } from '@/store/tagStore'
import SearchPanel from '@/components/SearchPanel.vue'
import { useDesktopSearchState } from '@/composables/useDocumentSearch'
import { sortDocuments } from '@/utils/homeView'

const docStore = useDocStore()
const ui = useUiStore();
const structureStore = useStructureStore()
const transferStore = useSpaceTransferStore()
const tagStore = useTagStore()
const router = useRouter();

const CARD_VIEW_LIMIT = 200
const cardDocs = ref([])
const isCardView = computed(() => ui.sidebarViewMode === 'cards')

const cardSections = computed(() => {
    const sorted = sortDocuments(cardDocs.value, ui.noteSort)
    const pinned = sorted.filter((d) => d.isPinned)
    const others = sorted.filter((d) => !d.isPinned)
    const sections = []
    if (pinned.length) sections.push({ key: 'pinned', label: 'Pinned', docs: pinned })
    if (others.length) sections.push({ key: 'others', label: 'Others', docs: others })
    return sections
})

async function refreshCards() {
    if (!isCardView.value) return
    if (typeof docStore.getRecentDocuments !== 'function') return
    if (docStore.syncStore && docStore.syncStore.isInitialized === false) return
    try {
        cardDocs.value = await docStore.getRecentDocuments(CARD_VIEW_LIMIT, { sort: ui.noteSort })
    } catch (err) {
        console.error('[Documents] Failed to load card view documents:', err)
    }
}

watch(
    () => [
        isCardView.value,
        ui.noteSort,
        docStore.contentVersion,
        docStore.recentDocVersion,
        docStore.syncStore?.isInitialized,
        docStore.syncStore?.databases?.size,
    ],
    () => { void refreshCards() },
    { immediate: true },
)

function toggleViewMode() {
    if (typeof ui.toggleSidebarViewMode === 'function') {
        ui.toggleSidebarViewMode()
    } else {
        ui.sidebarViewMode = isCardView.value ? 'list' : 'cards'
    }
}

function openCardDocument(doc) {
    router.push({ name: 'doc', params: { fileId: doc.id }, query: { dbKey: doc.dbKey } })
}

const rootItems = computed(() => docStore.rootItems)
// Once there is a space, the personal Documents and folders sit under a
// collapsible My Notes row, above the spaces.
const spaceItems = computed(() => rootItems.value.filter((item) => item.type === 'space'))
const personalItems = computed(() => rootItems.value.filter((item) => item.type !== 'space'))

provide('refreshParent', docStore.loadRootItems);
provide('requestDatabaseTransfer', (details) => transferStore.begin(details));

/* search: the panel replaces the tree while open (advanced-search.md §5.1) */
const desktopSearch = useDesktopSearchState()
const searchOpen = computed(() => desktopSearch.open.value)

function toggleSearch() {
    if (desktopSearch.open.value) desktopSearch.closeSearch()
    else desktopSearch.openSearch()
}
// Closing the panel (Esc or its close button) puts focus back on the search button.
// (BaseButton renders a fragment, so the button is found in the header rather than by a ref.)
const headerButtonsRef = ref(null)
function closeSearch() {
    desktopSearch.closeSearch()
    nextTick(() => headerButtonsRef.value?.querySelector('[data-testid="documents-search-toggle"]')?.focus())
}


/* create-modal helpers */
const showCreateDocumentModal = ref(false)
const showCreateFolderModalState = ref(false)
const newItemName = ref('')
function showCreateFileModal() { showCreateDocumentModal.value = true }
function showCreateFolderModal() { showCreateFolderModalState.value = true }

async function confirmCreateFolder() {
    if (!newItemName.value.trim()) return

    try {
        const newItem = await docStore.createFolder(docStore.syncStore.personalDbKey, newItemName.value)
        if (newItem && newItem.id) {
            await nextTick()
            router.push({ name: 'folder', params: { folderId: newItem.id }, query: { dbKey: newItem.dbKey } })
        }
    } catch (error) {
        console.error('Failed to create folder:', error)
        ui.addToast('Failed to create folder')
    } finally {
        cancelCreateFolder()
    }
}
function cancelCreateFolder() { showCreateFolderModalState.value = false; newItemName.value = '' }

async function onDocumentCreated(note) {
    showCreateDocumentModal.value = false;
    if (note && note.id) {
        await nextTick();
        router.push({ name: 'doc', params: { fileId: note.id }, query: { dbKey: note.dbKey } });
    }
    void refreshCards();
}

/* misc */
function handleDocumentsClick() { docStore.selectFolder(null, docStore.syncStore.personalDbKey) }

/* drag-and-drop root handler */
async function handleRootDrop(e) {
    const droppedItem = JSON.parse(e.dataTransfer.getData('application/json'))
    if (!droppedItem || !droppedItem.id) return
    try {
        const result = await docStore.moveItem(
            droppedItem.id,
            null,
            droppedItem.type,
            docStore.syncStore.personalDbKey,
        );
        if (result?.requiresConfirmation) {
            transferStore.begin(result);
            return;
        }
        await docStore.loadRootItems(); // Refresh root list
    } catch (error) {
        ui.addToast(error?.message || 'Failed to move Document.', 'warning')
    }
}
</script>

<style scoped>
/* Provide mobile NoteCard design tokens inside the desktop sidebar card view
   so cards match mobile NoteCard.vue 1:1 in both Light and Dark themes. */
.sidebar-cards {
    --ph-ink: theme('colors.gray.900');
    --ph-ink-2: theme('colors.gray.700');
    --ph-muted: theme('colors.gray.500');
    --ph-line: theme('colors.gray.200');
    --ph-control-line: theme('colors.gray.300');
    --ph-surface: theme('colors.white');
    --ph-canvas: theme('colors.gray.50');
    --ph-accent: theme('colors.gray.800');
    --ph-accent-ink: theme('colors.white');
    display: flex;
    flex-direction: column;
    gap: 12px;
}

:global(html[data-theme='dark']) .sidebar-cards {
    --ph-ink: var(--pn-text);
    --ph-ink-2: #c6c6c6;
    --ph-muted: var(--pn-text-muted);
    --ph-line: var(--pn-border);
    --ph-control-line: var(--pn-border);
    --ph-surface: var(--pn-surface-elevated);
    --ph-canvas: var(--pn-surface);
    --ph-accent: var(--pn-primary);
    --ph-accent-ink: var(--pn-surface);
}

.sidebar-card-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.sidebar-card-section-label {
    padding: 0 4px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ph-muted);
}

.sidebar-card-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.sidebar-cards :deep(.ph-folder-chip) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 2px 8px;
    border-radius: 10px;
    background: var(--ph-canvas);
    color: var(--ph-muted);
    font-size: 11px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
