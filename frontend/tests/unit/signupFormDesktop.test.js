// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';

const route = reactive({ query: {} });
const router = { push: vi.fn() };
const authStore = reactive({
    token: '',
    signup: vi.fn(),
});

vi.mock('vue-router', () => ({
    useRoute: () => route,
    useRouter: () => router,
}));
vi.mock('@/store/authStore', () => ({
    useAuthStore: () => authStore,
}));

const { default: SignupForm } = await import('@/components/SignupForm.vue');

const VALID_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

async function fillAndSubmit(wrapper) {
    await wrapper.get('[data-testid="signup-name-input"]').setValue('Ada Lovelace');
    await wrapper.get('[data-testid="signup-email-input"]').setValue('ada@example.com');
    await wrapper.get('[data-testid="signup-password-input"]').setValue('secret123');
    await wrapper.get('[data-testid="signup-confirmPassword-input"]').setValue('secret123');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
}

describe('SignupForm desktop PKCE handoff', () => {
    let assign;

    beforeEach(() => {
        route.query = {};
        router.push.mockReset();
        authStore.token = '';
        authStore.signup.mockReset();
        authStore.signup.mockImplementation(async () => {
            authStore.token = 'jwt-secret-access-token';
            return {
                token: 'jwt-secret-access-token',
                refreshToken: 'pns_secret_refresh_token',
            };
        });
        assign = vi.fn();
        vi.stubGlobal('location', { ...window.location, assign });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('parks a desktop handoff handle and redirects to 127.0.0.1 without tokens in the URL', async () => {
        route.query = {
            desktopPort: '43210',
            challenge: VALID_CHALLENGE,
            state: 'desktop-nonce-1',
        };

        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            status: 201,
            json: async () => ({ handle: 'one-time-handle-xyz', expiresAt: '2026-12-27T12:01:00.000Z' }),
        });
        vi.stubGlobal('fetch', fetchMock);

        const wrapper = mount(SignupForm, {
            global: { stubs: { 'router-link': true } },
        });
        await fillAndSubmit(wrapper);

        expect(authStore.signup).toHaveBeenCalledWith('Ada Lovelace', 'ada@example.com', 'secret123', '');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, options] = fetchMock.mock.calls[0];
        expect(url).toMatch(/\/auth\/desktop-handoff$/);
        expect(options.method).toBe('POST');
        expect(options.headers.Authorization).toBe('Bearer jwt-secret-access-token');
        expect(JSON.parse(options.body)).toEqual({
            codeChallenge: VALID_CHALLENGE,
            state: 'desktop-nonce-1',
        });

        expect(assign).toHaveBeenCalledTimes(1);
        const redirected = assign.mock.calls[0][0];
        expect(redirected).toBe(
            'http://127.0.0.1:43210/auth/callback?handle=one-time-handle-xyz&state=desktop-nonce-1',
        );
        expect(redirected).not.toContain('jwt-secret-access-token');
        expect(redirected).not.toContain('pns_secret_refresh_token');
        expect(router.push).not.toHaveBeenCalled();
    });

    it('ignores invalid desktopPort values and falls back to standard web signup routing', async () => {
        route.query = {
            desktopPort: '80',
            challenge: VALID_CHALLENGE,
            state: 'desktop-nonce-2',
        };
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        const wrapper = mount(SignupForm, {
            global: { stubs: { 'router-link': true } },
        });
        await fillAndSubmit(wrapper);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(assign).not.toHaveBeenCalled();
        expect(router.push).toHaveBeenCalledWith({
            name: 'loading',
            params: { timestamp: expect.any(Number) },
        });
    });

    it('preserves normal web signup behavior when desktop query params are absent', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        const wrapper = mount(SignupForm, {
            global: { stubs: { 'router-link': true } },
        });
        await fillAndSubmit(wrapper);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(assign).not.toHaveBeenCalled();
        expect(router.push).toHaveBeenCalledWith({
            name: 'loading',
            params: { timestamp: expect.any(Number) },
        });
    });
});
