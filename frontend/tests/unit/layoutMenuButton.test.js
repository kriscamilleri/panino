// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import {
    BUILTIN_DEFAULT_ID,
    BUILTIN_LIVE_WRITING_ID,
    LAYOUT_ROW_PREFIX,
} from '@/utils/workspaceLayouts';

let uiMock;
let layoutMock;

vi.mock('@/store/uiStore', () => ({
    useUiStore: () => uiMock,
}));

vi.mock('@/store/layoutStore', () => ({
    useLayoutStore: () => layoutMock,
}));

const { default: LayoutMenuButton } = await import('@/components/LayoutMenuButton.vue');

let wrapper;

function mountMenu() {
    wrapper = mount(LayoutMenuButton, { attachTo: document.body });
    return wrapper;
}

beforeEach(() => {
    uiMock = reactive({
        viewMenuCollapsed: false,
        showViewMenu: true,
        addToast: vi.fn(),
    });
    layoutMock = reactive({
        activeLayoutId: BUILTIN_DEFAULT_ID,
        activeLayoutName: 'Default',
        customLayouts: [],
        isEmptyWorkspace: false,
        canSaveLayout: true,
        applyLayout: vi.fn((id) => {
            layoutMock.activeLayoutId = id;
            layoutMock.activeLayoutName = id === BUILTIN_LIVE_WRITING_ID ? 'Live Writing' : 'Default';
        }),
        saveCurrentLayout: vi.fn(async (name) => {
            if (!String(name || '').trim()) return { ok: false, error: 'Please enter a layout name.' };
            const layout = {
                id: `${LAYOUT_ROW_PREFIX}11111111-1111-4111-8111-111111111111`,
                name: name.trim(),
                panes: {
                    documents: { visible: true, width: 20 },
                    editor: { visible: true, width: 40 },
                    preview: { visible: true, width: 40 },
                },
            };
            layoutMock.customLayouts.push(layout);
            layoutMock.activeLayoutId = layout.id;
            layoutMock.activeLayoutName = layout.name;
            return { ok: true, layout };
        }),
        deleteCustomLayout: vi.fn(async (id) => {
            layoutMock.customLayouts = layoutMock.customLayouts.filter((l) => l.id !== id);
            return { ok: true };
        }),
    });
});

afterEach(() => {
    wrapper?.unmount();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

describe('LayoutMenuButton', () => {
    it('renders active layout name, Custom state, and hides chevron when view menu is collapsed', async () => {
        const w = mountMenu();
        const trigger = w.get('[data-testid="submenu-view-layout"]');
        expect(trigger.text()).toContain('Default');
        expect(trigger.attributes('title')).toBe('Layout: Default');

        layoutMock.activeLayoutId = null;
        layoutMock.activeLayoutName = 'Custom';
        await nextTick();
        expect(trigger.text()).toContain('Custom');

        uiMock.viewMenuCollapsed = true;
        await nextTick();
        expect(trigger.findAll('svg')).toHaveLength(1);
    });

    it('lists built-ins with dimensions, applies on click, and closes menu', async () => {
        const w = mountMenu();
        await w.get('[data-testid="submenu-view-layout"]').trigger('click');

        const menu = document.body.querySelector('[data-testid="layout-menu"]');
        expect(menu).toBeTruthy();
        expect(menu.textContent).toContain('D 33 · E 33 · P 33');
        expect(menu.textContent).toContain('E 30 · P 70');

        const defaultItem = menu.querySelector(`[data-testid="layout-menu-item-${BUILTIN_DEFAULT_ID}"]`);
        expect(defaultItem.getAttribute('aria-checked')).toBe('true');

        const liveItem = menu.querySelector(`[data-testid="layout-menu-item-${BUILTIN_LIVE_WRITING_ID}"]`);
        liveItem.click();
        await nextTick();

        expect(layoutMock.applyLayout).toHaveBeenCalledWith(BUILTIN_LIVE_WRITING_ID);
        expect(document.body.querySelector('[data-testid="layout-menu"]')).toBeNull();
    });

    it('renders saved layouts and deletes on confirm without applying the layout', async () => {
        const savedId = `${LAYOUT_ROW_PREFIX}aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
        layoutMock.customLayouts = [{
            id: savedId,
            name: 'Review',
            panes: {
                documents: { visible: true, width: 20 },
                editor: { visible: true, width: 40 },
                preview: { visible: true, width: 40 },
            },
        }];
        vi.spyOn(window, 'confirm').mockReturnValue(true);

        const w = mountMenu();
        await w.get('[data-testid="submenu-view-layout"]').trigger('click');

        const delBtn = document.body.querySelector(`[data-testid="layout-menu-delete-${savedId}"]`);
        expect(delBtn).toBeTruthy();
        delBtn.click();
        await nextTick();

        expect(layoutMock.applyLayout).not.toHaveBeenCalled();
        expect(layoutMock.deleteCustomLayout).toHaveBeenCalledWith(savedId);
        expect(uiMock.addToast).toHaveBeenCalledWith('Deleted layout "Review".', 'info');
    });

    it('opens PromptModal to save current layout and validates empty input', async () => {
        const w = mountMenu();
        await w.get('[data-testid="submenu-view-layout"]').trigger('click');

        const saveBtn = document.body.querySelector('[data-testid="layout-menu-save-current"]');
        saveBtn.click();
        await nextTick();

        const confirmBtn = document.body.querySelector('[data-testid="layout-save-modal-confirm"]');
        confirmBtn.click();
        await nextTick();
        expect(uiMock.addToast).toHaveBeenCalledWith('Please enter a layout name.', 'warning');

        const input = document.body.querySelector('[data-testid="layout-save-modal-input"]');
        input.value = 'Review';
        input.dispatchEvent(new Event('input'));
        await nextTick();

        confirmBtn.click();
        await nextTick();

        expect(layoutMock.saveCurrentLayout).toHaveBeenCalledWith('Review');
        expect(uiMock.addToast).toHaveBeenCalledWith('Saved layout "Review".', 'success');
    });

    it('disables Save current layout when all panes are hidden', async () => {
        layoutMock.isEmptyWorkspace = true;
        layoutMock.canSaveLayout = false;

        const w = mountMenu();
        await w.get('[data-testid="submenu-view-layout"]').trigger('click');

        const saveBtn = document.body.querySelector('[data-testid="layout-menu-save-current"]');
        expect(saveBtn.disabled).toBe(true);
        expect(saveBtn.getAttribute('title')).toContain('Show at least one pane');
    });

    it('supports ArrowDown, ArrowUp, Home, End, and Escape keyboard navigation', async () => {
        const w = mountMenu();
        await w.get('[data-testid="submenu-view-layout"]').trigger('click');
        await nextTick();

        const menu = document.body.querySelector('[data-testid="layout-menu"]');
        const items = [...menu.querySelectorAll('[role="menuitemradio"], [role="menuitem"]:not(:disabled)')];
        expect(document.activeElement).toBe(items[0]);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement).toBe(items[1]);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
        expect(document.activeElement).toBe(items[items.length - 1]);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
        expect(document.activeElement).toBe(items[0]);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        expect(document.activeElement).toBe(items[items.length - 1]);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await nextTick();
        expect(document.body.querySelector('[data-testid="layout-menu"]')).toBeNull();
    });
});
