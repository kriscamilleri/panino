// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive, ref } from 'vue';

const routerPush = vi.fn();
vi.mock('vue-router', () => ({
    useRouter: () => ({ push: routerPush, replace: vi.fn() }),
    useRoute: () => ({ query: {}, params: {} }),
}));

const repoExec = vi.fn(async () => []);
const repoExecute = vi.fn(async () => [{ count: 1 }]);
const mockRepo = {
    exec: repoExec,
    execute: repoExecute,
    transaction: vi.fn(async (fn) => fn({ exec: repoExec })),
};

const syncStore = reactive({
    personalDbKey: 'user:test',
    isInitialized: true,
    databases: new Map([['user:test', {}]]),
    bootstrapState: { status: 'idle', completed: 0, total: 0 },
    repository: () => mockRepo,
});

const structureStore = reactive({
    selectedFolderId: 'folder-1',
    selectedDbKey: 'user:test',
    createFile: vi.fn(async (dbKey, title, folderId) => ({
        id: 'doc-new',
        dbKey,
        title,
        folderId,
    })),
    loadRootItems: vi.fn(async () => {}),
});

const templateStore = reactive({
    templates: [
        {
            id: 'tpl-meeting',
            name: 'Meeting Notes',
            titlePattern: 'Meeting — {{input:Topic}}',
            content: '# {{input:Topic}}\n\n- [ ] Follow up',
            defaultFolderId: null,
        },
        {
            id: 'tpl-simple',
            name: 'Daily Log',
            titlePattern: 'Daily Log',
            content: '# Daily Log\n\nNotes here.',
            defaultFolderId: null,
        },
    ],
    loadTemplates: vi.fn(async () => {}),
});

const stylePresetStore = reactive({
    loadLibrary: vi.fn(async () => {}),
    templateFrontMatter: vi.fn(() => ({})),
});

const cardDocsFixture = [
    {
        id: 'doc-2',
        dbKey: 'user:test',
        type: 'file',
        name: 'Pinned Plan',
        folderId: 'folder-1',
        folderName: 'Work / Plans',
        displayedDate: '2026-12-20T10:00:00Z',
        createdDate: '2026-12-10T10:00:00Z',
        content: '# Pinned Plan\n\n- [ ] Ship cards\n- [x] Fix sort',
        isPinned: true,
        spaceName: null,
    },
    {
        id: 'doc-1',
        dbKey: 'user:test',
        type: 'file',
        name: 'Older Note',
        folderId: null,
        folderName: 'Root',
        displayedDate: '2026-12-25T10:00:00Z',
        createdDate: '2026-12-01T10:00:00Z',
        content: 'Just a regular paragraph.',
        isPinned: false,
        spaceName: null,
    },
];

const docStore = reactive({
    rootItems: [
        { id: 'doc-1', treeKey: 'user:test:doc-1', dbKey: 'user:test', type: 'file', name: 'Older Note' },
    ],
    selectedFileId: 'doc-1',
    selectedDbKey: 'user:test',
    contentVersion: 1,
    recentDocVersion: 1,
    syncStore,
    loadRootItems: vi.fn(async () => {}),
    getRecentDocuments: vi.fn(async () => [...cardDocsFixture]),
    createFile: vi.fn(async (dbKey, name) => ({ id: 'doc-blank', dbKey, name })),
    createFolder: vi.fn(async (dbKey, name) => ({ id: 'folder-new', dbKey, name })),
    selectFolder: vi.fn(),
    moveItem: vi.fn(),
});

const uiStore = reactive({
    sidebarViewMode: 'list',
    noteSort: { field: 'modified', direction: 'desc' },
    myNotesCollapsed: false,
    toggleSidebarViewMode: vi.fn(() => {
        uiStore.sidebarViewMode = uiStore.sidebarViewMode === 'cards' ? 'list' : 'cards';
    }),
    toggleMyNotesCollapsed: vi.fn(),
    addToast: vi.fn(),
});

const tagStore = reactive({
    hasFilters: false,
    tagLook: (_dbKey, name, label) => ({ name, label: label || name, hex: null, colorKey: 'slate' }),
    loadStyles: vi.fn(async () => {}),
});

vi.mock('@/store/syncStore', () => ({ useSyncStore: () => syncStore }));
vi.mock('@/store/structureStore', () => ({ useStructureStore: () => structureStore }));
vi.mock('@/store/templateStore', () => ({ useTemplateStore: () => templateStore }));
vi.mock('@/store/stylePresetStore', () => ({ useStylePresetStore: () => stylePresetStore }));
vi.mock('@/store/docStore', () => ({ useDocStore: () => docStore }));
vi.mock('@/store/uiStore', () => ({ useUiStore: () => uiStore }));
vi.mock('@/store/tagStore', () => ({ useTagStore: () => tagStore }));
vi.mock('@/store/spaceTransferStore', () => ({
    useSpaceTransferStore: () => ({ begin: vi.fn() }),
}));
vi.mock('@/composables/useDocumentSearch', () => ({
    useDesktopSearchState: () => ({
        open: ref(false),
        openSearch: vi.fn(),
        closeSearch: vi.fn(),
    }),
}));

const { default: Documents } = await import('@/components/Documents.vue');
const { default: CreateDocumentModal } = await import('@/components/CreateDocumentModal.vue');

const mounted = [];

beforeEach(() => {
    vi.clearAllMocks();
    uiStore.sidebarViewMode = 'list';
});

afterEach(() => {
    while (mounted.length) mounted.pop().unmount();
});

describe('Documents sidebar Card View toggle', () => {
    it('toggles between Tree List View and mobile-style Card View with Pinned/Others sections', async () => {
        const wrapper = mount(Documents, {
            global: {
                stubs: {
                    TreeItem: true,
                    PromptModal: true,
                    DocumentTransferPanel: true,
                    TagFilterBar: true,
                    TagFilterResults: true,
                    SearchPanel: true,
                },
            },
        });
        mounted.push(wrapper);

        expect(wrapper.find('[data-testid="documents-tree-normal"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="documents-card-view"]').exists()).toBe(false);

        const toggleBtn = wrapper.find('[data-testid="documents-view-mode-toggle"]');
        expect(toggleBtn.exists()).toBe(true);
        await toggleBtn.trigger('click');
        await flushPromises();

        expect(uiStore.sidebarViewMode).toBe('cards');
        expect(wrapper.find('[data-testid="documents-card-view"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="phone-note-doc-2"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="phone-note-doc-1"]').exists()).toBe(true);
        expect(wrapper.text()).toContain('Pinned');
        expect(wrapper.text()).toContain('Others');
    });
});

describe('CreateDocumentModal template dropdown', () => {
    it('lists Blank document + templates, renders variable inputs, and instantiates template', async () => {
        const wrapper = mount(CreateDocumentModal, {
            props: {
                show: true,
                currentFolderId: 'folder-1',
                databaseKey: 'user:test',
            },
        });
        mounted.push(wrapper);
        await flushPromises();

        const select = wrapper.find('[data-testid="documents-create-modal-template-select"]');
        expect(select.exists()).toBe(true);
        const options = select.findAll('option').map((o) => o.text());
        expect(options).toEqual(['Blank document', 'Meeting Notes', 'Daily Log']);

        await select.setValue('tpl-meeting');
        await flushPromises();

        // Variable placeholder input appears inline
        const topicInput = wrapper.find('[data-testid="create-document-var-Topic"]');
        expect(topicInput.exists()).toBe(true);
        await topicInput.setValue('Q4 Planning');

        await wrapper.find('[data-testid="documents-create-modal-confirm"]').trigger('click');
        await flushPromises();

        expect(structureStore.createFile).toHaveBeenCalledWith(
            'user:test',
            'Meeting — Q4 Planning',
            'folder-1',
        );
        expect(repoExec).toHaveBeenCalledWith(
            'UPDATE notes SET content = ?, updated_at = ? WHERE id = ?',
            expect.arrayContaining(['# Q4 Planning\n\n- [ ] Follow up', 'doc-new']),
        );
        expect(wrapper.emitted('created')).toBeTruthy();
    });

    it('creates a blank Document with typed name when Blank document is selected', async () => {
        const wrapper = mount(CreateDocumentModal, {
            props: {
                show: true,
                currentFolderId: 'folder-1',
                databaseKey: 'user:test',
            },
        });
        mounted.push(wrapper);
        await flushPromises();

        await wrapper.find('[data-testid="documents-create-modal-input"]').setValue('My Spec');
        await wrapper.find('[data-testid="documents-create-modal-confirm"]').trigger('click');
        await flushPromises();

        expect(structureStore.createFile).toHaveBeenCalledWith('user:test', 'My Spec', 'folder-1');
        expect(wrapper.emitted('created')).toBeTruthy();
    });
});
