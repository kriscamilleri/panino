// @vitest-environment jsdom
// The desktop search panel and the phone Search page on the new engine
// (docs/specs/active/advanced-search.md §5): the panel replaces the tree, Esc
// returns to it keeping the query, chips write into the query, results render
// as text with the In Trash label, "Show more" loads the next page, and the
// shortcut opens the panel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';

const PERSONAL = 'user:11111111-1111-4111-8111-111111111111';
const SPACE = 'space:22222222-2222-4222-8222-222222222222';

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() };
const route = reactive({ name: 'search', params: {}, query: {} });
const syncStore = reactive({
    personalDbKey: PERSONAL,
    isInitialized: true,
    databases: new Map([[PERSONAL, { dbKey: PERSONAL, kind: 'user', db: {} }], [SPACE, { dbKey: SPACE, kind: 'space', name: 'Acme Team', db: {} }]]),
    bootstrapState: { status: 'ready', completed: 0, total: 0, error: null },
});
const structureStore = reactive({ selectedFolderId: null, selectedDbKey: null, selectedFileId: null, moveItem: vi.fn() });

function doc(id, overrides = {}) {
    return {
        id, dbKey: PERSONAL, name: `Doc ${id}`, content: `<b>budget</b> for ${id}`, folderId: null, folderName: 'Root',
        spaceName: null, displayedDate: '2026-11-01T10:00:00.000Z', inTrash: false, ...overrides,
    };
}

const searchDocuments = vi.fn();
const docStore = reactive({
    rootItems: [],
    syncStore,
    recentDocVersion: 0,
    searchDocuments,
    getFolderTrail: vi.fn(async () => [{ id: 'f1', name: 'Projects' }, { id: 'f2', name: 'Q1 plans' }]),
    selectFile: vi.fn(),
    selectFolder: vi.fn(),
    loadRootItems: vi.fn(async () => {}),
    isFolderOpen: () => false,
    getChildren: vi.fn(async () => []),
});
const ui = reactive({ showDocuments: false, myNotesCollapsed: false, toggleDocuments: vi.fn(() => { ui.showDocuments = !ui.showDocuments; }), addToast: vi.fn() });

vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => route }));
vi.mock('@/store/docStore', () => ({ useDocStore: () => docStore }));
vi.mock('@/store/syncStore', () => ({ useSyncStore: () => syncStore }));
vi.mock('@/store/uiStore', () => ({ useUiStore: () => ui }));
vi.mock('@/store/layoutStore', () => ({
    useLayoutStore: () => ({
        renderedDocumentsWidth: () => 33.33,
        dragSidebar: vi.fn(() => ({ collapsed: false })),
        nudgeSidebar: vi.fn(),
        persistLocal: vi.fn(),
    }),
}));
vi.mock('@/store/structureStore', () => ({ useStructureStore: () => structureStore }));
vi.mock('@/store/spaceTransferStore', () => ({
    useSpaceTransferStore: () => ({ begin: vi.fn(), recoverable: [], loadRecoverable: vi.fn() }),
}));
vi.mock('@/store/conflictStore', () => ({ useConflictStore: () => ({ hasConflict: () => false }) }));
// The tag stores (tag-system.md): no tags here, and no Pinia.
vi.mock('@/store/tagStore', () => ({ useTagStore: () => ({ hasFilters: false, filters: [], styles: {}, loadStyles: async () => {}, styleRow: () => null, addFilter: () => {}, tagLook: (_dbKey, name) => ({ name, label: name, hex: '#78716c', colorKey: 'neutral', styled: false }) }) }));
// One Document (n1) is tagged; the personal database has a `status` key.
const indexStore = reactive({
    version: 0,
    ensure: vi.fn(async () => {}),
    entry: (_dbKey, id) => (id === 'n1' ? { tags: ['urgent', 'to do'], tagLabels: { urgent: 'Urgent', 'to do': 'To do' }, properties: {} } : null),
    versionOf: () => 0,
    propertyKeys: (dbKey) => (dbKey === PERSONAL ? [{ key: 'status', count: 3 }, { key: 'due', count: 2 }, { key: 'when', count: 1 }] : [{ key: 'Status', count: 1 }]),
    propertyValues: (dbKey, key) => {
        if (key === 'due') return [{ value: '2026-12-01', count: 2 }];
        if (key.toLowerCase() === 'status') return [{ value: 'draft', count: 2 }, { value: 'final', count: 1 }];
        // 60 dates and, least used, one that is not: not a date key, though the 50 most used are dates.
        if (key === 'when' && dbKey === PERSONAL) {
            return [...Array.from({ length: 60 }, (_, i) => ({ value: `2026-01-${String(1 + (i % 28)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00`, count: 2 })), { value: 'someday', count: 1 }];
        }
        return [];
    },
});
vi.mock('@/store/documentIndexStore', () => ({ useDocumentIndexStore: () => indexStore }));
vi.mock('@/composables/useViewport', async () => {
    const { ref } = await import('vue');
    return { useViewport: () => ({ isPhone: ref(true), visibleStyle: ref({}), keyboardOpen: ref(false) }) };
});

const { default: SearchPanel } = await import('@/components/SearchPanel.vue');
const { default: Documents } = await import('@/components/Documents.vue');
const { default: SidebarWithResizer } = await import('@/components/SidebarWithResizer.vue');
const { default: PhoneSearchPage } = await import('@/pages/PhoneSearchPage.vue');
const { useDesktopSearchState, SEARCH_DEBOUNCE_MS } = await import('@/composables/useDocumentSearch');

const mounted = [];
function mountIt(component, options = {}) {
    const wrapper = mount(component, {
        attachTo: document.body,
        ...options,
        global: { stubs: { PhoneShell: { template: '<div><slot /></div>' }, TreeItem: true, PromptModal: true, TemplatePickerModal: true, DocumentTransferPanel: true, TagFilterBar: true, TagFilterResults: true } },
    });
    mounted.push(wrapper);
    return wrapper;
}

async function settle() {
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
    await flushPromises();
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    const desktop = useDesktopSearchState();
    desktop.text.value = '';
    desktop.closeSearch();
    route.query = {};
    structureStore.selectedFolderId = null;
    structureStore.selectedDbKey = null;
    searchDocuments.mockImplementation(async ({ cursor }) => (cursor
        ? { results: [doc('n3')], nextCursor: null, notices: [], terms: ['budget'], cancelled: false }
        : {
            results: [doc('n1'), doc('n2', { dbKey: SPACE, spaceName: 'Acme Team', folderId: 't', folderName: 'Trash', inTrash: true })],
            nextCursor: { score: 0, updatedAt: '2026-11-01', id: 'n2' },
            notices: ['Tags are not available yet'],
            terms: ['budget'],
            cancelled: false,
        }));
});

afterEach(() => {
    while (mounted.length) mounted.pop().unmount();
    vi.useRealTimers();
});

describe('desktop search panel', () => {
    it('replaces the tree while open and returns to it on Esc, keeping the query', async () => {
        const wrapper = mountIt(Documents);
        expect(wrapper.find('[data-testid="documents-tree-normal"]').exists()).toBe(true);
        await wrapper.get('[data-testid="documents-search-toggle"]').trigger('click');
        expect(wrapper.find('[data-testid="documents-search-panel"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="documents-tree-normal"]').exists()).toBe(false);

        await wrapper.get('[data-testid="documents-search-input"]').setValue('budget');
        await settle();
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'budget', limit: 20 });

        await wrapper.get('[data-testid="documents-search-input"]').trigger('keydown', { key: 'Escape' });
        expect(wrapper.find('[data-testid="documents-tree-normal"]').exists()).toBe(true);
        await wrapper.get('[data-testid="documents-search-toggle"]').trigger('click');
        expect(wrapper.get('[data-testid="documents-search-input"]').element.value).toBe('budget');
    });

    it('shows results as text, with the space, the In Trash label, notices and a count', async () => {
        useDesktopSearchState().text.value = 'budget';
        const wrapper = mountIt(SearchPanel);
        await settle();
        expect(wrapper.get('[data-testid="documents-search-count"]').text()).toBe('2+ Documents');
        expect(wrapper.get('[data-testid="documents-search-notices"]').text()).toBe('Tags are not available yet');
        const trashed = wrapper.get('[data-testid="documents-search-result-n2"]');
        expect(trashed.text()).toContain('In Trash');
        expect(trashed.text()).toContain('Acme Team · Trash');
        // Markup in a body is text, never HTML.
        expect(wrapper.find('[data-testid="documents-search-results"] b').exists()).toBe(false);
        expect(wrapper.get('[data-testid="documents-search-result-n1"] mark').text()).toBe('budget');

        await wrapper.get('[data-testid="documents-search-more"]').trigger('click');
        await flushPromises();
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'budget', limit: 20, cursor: { score: 0, updatedAt: '2026-11-01', id: 'n2' } });
        expect(wrapper.findAll('[data-testid^="documents-search-result-"]')).toHaveLength(3);
        expect(wrapper.find('[data-testid="documents-search-more"]').exists()).toBe(false);

        await wrapper.get('[data-testid="documents-search-result-n1"]').trigger('click');
        expect(router.push).toHaveBeenCalledWith({ name: 'doc', params: { fileId: 'n1' }, query: { dbKey: PERSONAL } });
        expect(JSON.parse(localStorage.getItem('panino-recent-searches'))).toEqual(['budget']);
    });

    it('writes chips into the query, including the selected folder', async () => {
        structureStore.selectedFolderId = 'f2';
        structureStore.selectedDbKey = SPACE;
        const wrapper = mountIt(SearchPanel);
        await flushPromises();
        const input = wrapper.get('[data-testid="documents-search-input"]');
        await input.setValue('budget');
        await wrapper.get('[data-testid="documents-search-chip-titles"]').trigger('click');
        expect(input.element.value).toBe('title:budget');
        await wrapper.get('[data-testid="documents-search-chip-checklists"]').trigger('click');
        expect(input.element.value).toBe('title:budget is:checklist');
        const folder = wrapper.get('[data-testid="documents-search-chip-folder"]');
        expect(folder.text()).toBe('Q1 plans');
        await folder.trigger('click');
        expect(input.element.value).toBe('in:"Acme Team/Projects/Q1 plans" title:budget is:checklist');
        expect(folder.attributes('aria-pressed')).toBe('true');
        await wrapper.get('[data-testid="documents-search-chip-everything"]').trigger('click');
        expect(input.element.value).toBe('budget');
        await flushPromises();
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'budget', limit: 20 });
    });

    it('opens the syntax help, and Esc closes it before the panel', async () => {
        const wrapper = mountIt(SearchPanel);
        await wrapper.get('[data-testid="documents-search-syntax-toggle"]').trigger('click');
        const help = wrapper.get('[data-testid="documents-search-syntax"]');
        expect(help.text()).toContain('in:"Acme Team/Contracts"');
        expect(help.text()).toContain('prop:status=draft');
        useDesktopSearchState().openSearch();
        await wrapper.get('[data-testid="documents-search-input"]').trigger('keydown', { key: 'Escape' });
        expect(wrapper.find('[data-testid="documents-search-syntax"]').exists()).toBe(false);
        expect(useDesktopSearchState().open.value).toBe(true);
    });

    it('returns focus to the search button on Esc, and moves it through the syntax help', async () => {
        const wrapper = mountIt(Documents);
        await wrapper.get('[data-testid="documents-search-toggle"]').trigger('click');
        await flushPromises();
        await wrapper.get('[data-testid="documents-search-syntax-toggle"]').trigger('click');
        await flushPromises();
        expect(document.activeElement?.dataset.testid).toBe('documents-search-syntax');
        await wrapper.get('[data-testid="documents-search-syntax"]').trigger('keydown', { key: 'Escape' });
        await flushPromises();
        expect(document.activeElement?.dataset.testid).toBe('documents-search-syntax-toggle');
        await wrapper.get('[data-testid="documents-search-input"]').trigger('keydown', { key: 'Escape' });
        await flushPromises();
        expect(wrapper.find('[data-testid="documents-search-panel"]').exists()).toBe(false);
        expect(document.activeElement?.dataset.testid).toBe('documents-search-toggle');
        // The close button does the same.
        await wrapper.get('[data-testid="documents-search-toggle"]').trigger('click');
        await wrapper.get('[data-testid="documents-search-close"]').trigger('click');
        await flushPromises();
        expect(document.activeElement?.dataset.testid).toBe('documents-search-toggle');
    });

    it('searches again after a sync at most once per 2 s, and only while results are shown', async () => {
        useDesktopSearchState().text.value = 'budget';
        mountIt(SearchPanel);
        await settle();
        const before = searchDocuments.mock.calls.length;
        for (let i = 0; i < 5; i += 1) {
            docStore.recentDocVersion += 1;
            await flushPromises();
            vi.advanceTimersByTime(100);
        }
        await flushPromises();
        expect(searchDocuments.mock.calls.length - before).toBe(1);
        vi.advanceTimersByTime(2100);
        await flushPromises();
        // The bumps inside the window gave one more re-run at its end, not one each.
        expect(searchDocuments.mock.calls.length - before).toBeLessThanOrEqual(2);
        const settled = searchDocuments.mock.calls.length;
        vi.advanceTimersByTime(5000);
        await flushPromises();
        expect(searchDocuments.mock.calls.length).toBe(settled);
    });

    it('searches a tag: or prop: query again when the metadata index changes, throttled', async () => {
        useDesktopSearchState().text.value = 'tag:urgent';
        mountIt(SearchPanel);
        await settle();
        const before = searchDocuments.mock.calls.length;
        for (let i = 0; i < 4; i += 1) {
            indexStore.version += 1;
            await flushPromises();
            vi.advanceTimersByTime(100);
        }
        await flushPromises();
        expect(searchDocuments.mock.calls.length - before).toBe(1);
        vi.advanceTimersByTime(2100);
        await flushPromises();
        expect(searchDocuments.mock.calls.length - before).toBe(2);
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'tag:urgent', limit: 20 });
    });

    it('does not follow the index for a query that does not read it', async () => {
        useDesktopSearchState().text.value = 'budget prop:word_count>5';
        mountIt(SearchPanel);
        await settle();
        const before = searchDocuments.mock.calls.length;
        indexStore.version += 1;
        vi.advanceTimersByTime(3000);
        await flushPromises();
        expect(searchDocuments.mock.calls.length).toBe(before);
    });

    it('fetches on past empty pages whose cursor says more may follow', async () => {
        useDesktopSearchState().text.value = 'lorem -is:checklist';
        searchDocuments.mockImplementation(async ({ cursor }) => (cursor?.id === 'b'
            ? { results: [doc('late1')], nextCursor: null, notices: ['Only the first 5000 Documents that could match in a database were checked; add words or in: to narrow the search.'], terms: ['lorem'], cancelled: false }
            : { results: [], nextCursor: { score: 1, updatedAt: '2026-01-01', id: 'b' }, notices: ['Only the first 5000 Documents that could match in a database were checked; add words or in: to narrow the search.'], terms: ['lorem'], cancelled: false }));
        const wrapper = mountIt(SearchPanel);
        await settle();
        expect(wrapper.findAll('a[data-testid^="documents-search-result-"]')).toHaveLength(1);
        expect(wrapper.findAll('[data-testid="documents-search-notices"] li')).toHaveLength(1);
    });

    it('does not search again after a sync while the field is empty', async () => {
        mountIt(SearchPanel);
        await settle();
        docStore.recentDocVersion += 1;
        vi.advanceTimersByTime(3000);
        await flushPromises();
        expect(searchDocuments).not.toHaveBeenCalled();
    });

    it('opens with Ctrl+Shift+F, showing a collapsed sidebar first', async () => {
        ui.showDocuments = false;
        mountIt(SidebarWithResizer, { global: { stubs: { Documents: true } } });
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true }));
        expect(ui.toggleDocuments).toHaveBeenCalled();
        expect(useDesktopSearchState().open.value).toBe(true);
    });
});

describe('property picker and tag chips', () => {
    it('opens under its chip, takes focus, writes a prop: part, and gives focus back', async () => {
        const wrapper = mountIt(SearchPanel);
        await wrapper.get('[data-testid="documents-search-input"]').setValue('budget');
        const chip = wrapper.get('[data-testid="documents-search-chip-property"]');
        chip.element.focus();
        await chip.trigger('click');
        await flushPromises();
        const picker = wrapper.get('[data-testid="documents-search-property-picker"]');
        expect(chip.attributes('aria-expanded')).toBe('true');
        expect(document.activeElement?.dataset.testid).toBe('property-picker-key');
        const options = wrapper.findAll('[data-testid="property-picker-key"] option').map((option) => option.element.value);
        expect(options).toEqual(['', 'status', 'due', 'when', 'word_count', 'created_on', 'modified_on']);
        await wrapper.get('[data-testid="property-picker-key"]').setValue('status');
        await wrapper.get('[data-testid="property-picker-condition"]').setValue('is');
        const suggestions = wrapper.findAll('#property-picker-values option').map((option) => option.element.value);
        expect(suggestions).toEqual(['draft', 'final']);
        await wrapper.get('[data-testid="property-picker-value"]').setValue('in progress');
        expect(wrapper.get('[data-testid="property-picker-preview"]').text()).toBe('Adds prop:status="in progress"');
        await picker.find('form').trigger('submit');
        await flushPromises();
        expect(wrapper.get('[data-testid="documents-search-input"]').element.value).toBe('budget prop:status="in progress"');
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'budget prop:status="in progress"', limit: 20 });
        expect(wrapper.find('[data-testid="documents-search-property-picker"]').exists()).toBe(false);
        expect(document.activeElement?.dataset.testid).toBe('documents-search-chip-property');
        // Not remembered: the page wrote it, not the person.
        vi.advanceTimersByTime(2500);
        expect(localStorage.getItem('panino-recent-searches')).toBeNull();
    });

    it('uses a date field for date keys, hides the value for is set, and Esc closes the picker only', async () => {
        useDesktopSearchState().openSearch();
        const wrapper = mountIt(SearchPanel);
        await wrapper.get('[data-testid="documents-search-chip-property"]').trigger('click');
        await flushPromises();
        await wrapper.get('[data-testid="property-picker-key"]').setValue('due');
        expect(wrapper.get('[data-testid="property-picker-value"]').attributes('type')).toBe('date');
        // Every value decides, not only the 50 suggestions.
        await wrapper.get('[data-testid="property-picker-key"]').setValue('when');
        expect(wrapper.get('[data-testid="property-picker-value"]').attributes('type')).toBe('text');
        await wrapper.get('[data-testid="property-picker-key"]').setValue('modified_on');
        expect(wrapper.get('[data-testid="property-picker-value"]').attributes('type')).toBe('date');
        await wrapper.get('[data-testid="property-picker-condition"]').setValue('set');
        expect(wrapper.find('[data-testid="property-picker-value"]').exists()).toBe(false);
        await wrapper.get('[data-testid="property-picker-condition"]').setValue('is');
        await wrapper.get('[data-testid="documents-search-property-picker"] form').trigger('submit');
        expect(wrapper.get('[data-testid="property-picker-error"]').text()).toBe('Enter a value.');
        await wrapper.get('[data-testid="documents-search-property-picker"]').trigger('keydown', { key: 'Escape' });
        await flushPromises();
        expect(wrapper.find('[data-testid="documents-search-property-picker"]').exists()).toBe(false);
        expect(useDesktopSearchState().open.value).toBe(true);
    });

    it('keeps both popovers inside the panel: positioned against it, full width, no wider', async () => {
        const wrapper = mountIt(SearchPanel);
        const root = wrapper.get('[data-testid="documents-search-panel"]').element;
        const check = async (testid) => {
        expect(root.classList.contains('relative')).toBe(true);
            const popover = wrapper.get(`[data-testid="${testid}"]`).element;
            for (const name of ['absolute', 'inset-x-0', 'max-w-full']) expect(popover.classList.contains(name), `${testid} ${name}`).toBe(true);
            expect([...popover.classList].some((name) => /^(w-\d|right-|left-\d)/.test(name)), testid).toBe(false);
            // No positioned element between the popover and the panel, so it spans the panel.
            for (let node = popover.parentElement; node !== root; node = node.parentElement) {
                expect(['relative', 'absolute', 'fixed'].some((name) => node.classList.contains(name)), `${testid} ancestor`).toBe(false);
            }
        };
        // One at a time: opening one closes the other.
        await wrapper.get('[data-testid="documents-search-syntax-toggle"]').trigger('click');
        await flushPromises();
        await check('documents-search-syntax');
        await wrapper.get('[data-testid="documents-search-chip-property"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="documents-search-syntax"]').exists()).toBe(false);
        await check('documents-search-property-picker');
        await wrapper.get('[data-testid="documents-search-syntax-toggle"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="documents-search-property-picker"]').exists()).toBe(false);
        expect(document.activeElement?.dataset.testid).toBe('documents-search-syntax');
    });

    it('adds tag: from a tag chip on a result, once', async () => {
        useDesktopSearchState().text.value = 'budget';
        const wrapper = mountIt(SearchPanel);
        await settle();
        const chips = wrapper.findAll('[data-testid^="document-tag-n1-"]');
        // The chips' look comes from tagStore.tagLook (mocked: the canonical name).
        expect(chips.map((chip) => chip.text())).toEqual(['#urgent', '#to do']);
        await chips[1].trigger('click');
        await flushPromises();
        expect(wrapper.get('[data-testid="documents-search-input"]').element.value).toBe('budget tag:"to do"');
        expect(router.push).not.toHaveBeenCalled();
        await wrapper.findAll('[data-testid^="document-tag-n1-"]')[1].trigger('click');
        expect(wrapper.get('[data-testid="documents-search-input"]').element.value).toBe('budget tag:"to do"');
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'budget tag:"to do"', limit: 20 });
    });

    it('opens the picker in a bottom sheet on the phone', async () => {
        route.query = { q: 'budget' };
        const wrapper = mountIt(PhoneSearchPage);
        await flushPromises();
        await wrapper.get('[data-testid="phone-search-scope-property"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="phone-search-property-sheet"]').exists()).toBe(true);
        await wrapper.get('[data-testid="property-picker-key"]').setValue('word_count');
        await wrapper.get('[data-testid="property-picker-condition"]').setValue('more-than');
        await wrapper.get('[data-testid="property-picker-value"]').setValue('500');
        await wrapper.get('[data-testid="property-picker"]').trigger('submit');
        await flushPromises();
        expect(wrapper.get('[data-testid="phone-search-input"]').element.value).toBe('budget prop:word_count>500');
        const tag = wrapper.findAll('[data-testid^="document-tag-n1-"]')[0];
        await tag.trigger('click');
        expect(wrapper.get('[data-testid="phone-search-input"]').element.value).toBe('budget prop:word_count>500 tag:urgent');
    });
});

describe('phone Search page', () => {
    it('starts with in: for the folder it was opened from, and loads more', async () => {
        route.query = { scope: 'folder', folder: 'f2', dbKey: PERSONAL };
        const wrapper = mountIt(PhoneSearchPage);
        await flushPromises();
        const input = wrapper.get('[data-testid="phone-search-input"]');
        expect(input.element.value).toBe('in:"Projects/Q1 plans" ');
        expect(wrapper.get('[data-testid="phone-search-scope-folder"]').attributes('aria-pressed')).toBe('true');
        await flushPromises();
        expect(searchDocuments).toHaveBeenLastCalledWith({ query: 'in:"Projects/Q1 plans"', limit: 20 });
        expect(router.replace).toHaveBeenCalledWith({ query: { ...route.query, q: 'in:"Projects/Q1 plans"' } });
        expect(wrapper.get('[data-testid="phone-search-trash-n2"]').text()).toBe('In Trash');
        await wrapper.get('[data-testid="phone-search-more"]').trigger('click');
        await flushPromises();
        expect(wrapper.findAll('[data-testid^="phone-search-result-"]')).toHaveLength(3);
    });

    it('remembers what was typed, not the folder part it filled in itself', async () => {
        route.query = { scope: 'folder', folder: 'f2', dbKey: PERSONAL };
        const wrapper = mountIt(PhoneSearchPage);
        await flushPromises();
        vi.advanceTimersByTime(2500);
        expect(localStorage.getItem('panino-recent-searches')).toBeNull();
        await wrapper.get('[data-testid="phone-search-scope-titles"]').trigger('click');
        vi.advanceTimersByTime(2500);
        expect(localStorage.getItem('panino-recent-searches')).toBeNull();
        await wrapper.get('[data-testid="phone-search-input"]').setValue('in:"Projects/Q1 plans" budget');
        vi.advanceTimersByTime(2500);
        expect(JSON.parse(localStorage.getItem('panino-recent-searches'))).toEqual(['in:"Projects/Q1 plans" budget']);
    });

    it('turns words into title: with the Titles chip', async () => {
        route.query = { q: 'plan' };
        const wrapper = mountIt(PhoneSearchPage);
        await flushPromises();
        await wrapper.get('[data-testid="phone-search-scope-titles"]').trigger('click');
        expect(wrapper.get('[data-testid="phone-search-input"]').element.value).toBe('title:plan');
        expect(wrapper.find('[data-testid="phone-search-scope-folder"]').exists()).toBe(false);
    });
});
