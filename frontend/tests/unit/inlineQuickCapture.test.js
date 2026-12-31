// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';

const repoExec = vi.fn(async () => []);
const mockRepo = { exec: repoExec };

const syncStore = reactive({
    personalDbKey: 'user:test',
    repository: () => mockRepo,
});

const docStore = reactive({
    createFile: vi.fn(async (dbKey, title, folderId) => ({
        id: 'qc-doc-1',
        dbKey,
        title,
        folderId,
    })),
    loadRootItems: vi.fn(async () => {}),
});

const uiStore = reactive({
    addToast: vi.fn(),
});

vi.mock('@/store/syncStore', () => ({ useSyncStore: () => syncStore }));
vi.mock('@/store/docStore', () => ({ useDocStore: () => docStore }));
vi.mock('@/store/uiStore', () => ({ useUiStore: () => uiStore }));

const { default: InlineQuickCapture } = await import('@/components/InlineQuickCapture.vue');

const mounted = [];

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
});

afterEach(() => {
    while (mounted.length) mounted.pop().unmount();
    vi.useRealTimers();
});

describe('InlineQuickCapture (Google Keep-style sidebar composer)', () => {
    it('expands with body focused, auto-derives filename, and live-renames when Title is specified', async () => {
        const wrapper = mount(InlineQuickCapture, {
            attachTo: document.body,
            props: { databaseKey: 'user:test', folderId: null },
        });
        mounted.push(wrapper);

        expect(wrapper.find('[data-testid="inline-capture-collapsed"]').exists()).toBe(true);
        await wrapper.find('[data-testid="inline-capture-open"]').trigger('click');
        await flushPromises();

        const bodyEl = wrapper.find('[data-testid="inline-capture-body"]');
        expect(bodyEl.exists()).toBe(true);
        expect(document.activeElement).toBe(bodyEl.element);

        // Start typing note immediately without touching Title -> auto-derives filename
        await bodyEl.setValue('Pick up groceries from market');
        vi.advanceTimersByTime(500);
        await flushPromises();

        expect(docStore.createFile).toHaveBeenCalledWith('user:test', 'Pick up groceries', null);
        expect(wrapper.find('[data-testid="inline-capture-status"]').text()).toBe('Saved');

        // Specifying a custom Title updates the filename live in place
        const titleEl = wrapper.find('[data-testid="inline-capture-title"]');
        expect(titleEl.attributes('placeholder')).toContain('Pick up groceries');
        await titleEl.setValue('Weekend Errands');
        vi.advanceTimersByTime(500);
        await flushPromises();

        expect(repoExec).toHaveBeenCalledWith(
            'UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?',
            expect.arrayContaining([
                'Weekend Errands',
                '# Weekend Errands\n\nPick up groceries from market\n',
                'qc-doc-1',
            ]),
        );

        // Clicking Done collapses and announces capture
        await wrapper.find('[data-testid="inline-capture-done"]').trigger('click');
        await flushPromises();
        expect(wrapper.find('[data-testid="inline-capture-collapsed"]').exists()).toBe(true);
        expect(uiStore.addToast).toHaveBeenCalledWith('Captured "Weekend Errands"', 'success');
    });

    it('starts checklist mode without saving bare checkbox and deletes auto-saved draft on Discard', async () => {
        const wrapper = mount(InlineQuickCapture, {
            attachTo: document.body,
            props: { databaseKey: 'user:test', folderId: 'f-1' },
        });
        mounted.push(wrapper);

        await wrapper.find('[data-testid="inline-capture-checklist"]').trigger('click');
        await flushPromises();

        const bodyEl = wrapper.find('[data-testid="inline-capture-body"]');
        expect(bodyEl.element.value).toBe('- [ ] ');
        vi.advanceTimersByTime(600);
        await flushPromises();
        expect(docStore.createFile).not.toHaveBeenCalled();

        // Typing actual task creates the draft, then Discard deletes it
        await bodyEl.setValue('- [ ] Book flight tickets');
        vi.advanceTimersByTime(500);
        await flushPromises();
        expect(docStore.createFile).toHaveBeenCalledWith('user:test', 'Book flight tickets', 'f-1');

        await wrapper.find('[data-testid="inline-capture-discard"]').trigger('click');
        await flushPromises();
        expect(repoExec).toHaveBeenCalledWith('DELETE FROM notes WHERE id = ?', ['qc-doc-1']);
        expect(wrapper.find('[data-testid="inline-capture-collapsed"]').exists()).toBe(true);
    });
});
