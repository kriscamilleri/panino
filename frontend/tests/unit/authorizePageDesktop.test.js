// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';

vi.mock('@/store/authStore', () => ({ useAuthStore: () => ({ token: 'jwt', user: { id: 'me' } }) }));
vi.mock('@/store/uiStore', () => ({ useUiStore: () => ({ addToast: vi.fn() }) }));

const { addonManifest } = await import('@/addons/registry');
const aiManifest = addonManifest('ai');
const AuthorizePage = (await aiManifest.pages.find((page) => page.id === 'authorize').component()).default;

const REQUEST = {
    id: 'req-42+special',
    client: { name: 'Claude Code', kind: 'metadata', host: 'anthropic.com' },
    redirectHost: '127.0.0.1:9999',
    redirectIsLoopback: true,
    requestedAccess: 'read',
    expiresAt: '2026-12-27T12:10:00.000Z',
};

describe('AuthorizePage desktop handoff link', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('renders the Approve in Panino Desktop link with encoded requestId on the consent form', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ request: REQUEST }),
        }));

        const wrapper = mount(AuthorizePage, {
            props: { query: { request: 'req-42+special' } },
        });
        await flushPromises();

        const desktopLink = wrapper.get('[data-testid="ai-authorize-open-desktop"]');
        expect(desktopLink.element.tagName).toBe('A');
        expect(desktopLink.text()).toBe('Approve in Panino Desktop');
        expect(desktopLink.attributes('href')).toBe(
            'panino://addons/ai/authorize?request=req-42%2Bspecial',
        );

        // Web Connect / Cancel buttons remain present and unaffected.
        expect(wrapper.find('[data-testid="ai-authorize-approve"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="ai-authorize-deny"]').exists()).toBe(true);
    });

    it('does not render the desktop link when no requestId is present', async () => {
        const wrapper = mount(AuthorizePage, {
            props: { query: { error: 'invalid_client' } },
        });
        await flushPromises();

        expect(wrapper.find('[data-testid="ai-authorize-open-desktop"]').exists()).toBe(false);
    });
});
