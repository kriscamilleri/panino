// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';

const syncMock = {
    isInitialized: true,
    isOnline: true,
    connectWebSocket: vi.fn(),
    disconnectWebSocket: vi.fn(),
    resetDatabase: vi.fn().mockResolvedValue(undefined),
    handleSessionExpired: vi.fn().mockResolvedValue(undefined),
};

const docMock = {
    resetStore: vi.fn().mockResolvedValue(undefined),
};

vi.mock('@/store/syncStore', () => ({ useSyncStore: () => syncMock }));
vi.mock('@/store/docStore', () => ({ useDocStore: () => docMock }));

const { useAuthStore, decodeJwtPayload, isJwtExpiring } = await import('@/store/authStore');

function makeJwt(payload) {
    const encode = (obj) => {
        const bytes = new TextEncoder().encode(JSON.stringify(obj));
        let binary = '';
        for (const b of bytes) binary += String.fromCharCode(b);
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    };
    return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

function jsonResponse(body, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
    };
}

describe('authStore persistent sessions', () => {
    beforeEach(() => {
        localStorage.clear();
        vi.clearAllMocks();
        vi.useRealTimers();
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        setActivePinia(createPinia());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('decodes base64url JWT payloads including UTF-8 characters', () => {
        const token = makeJwt({
            user_id: 'u-1',
            name: 'José García — 测试',
            email: 'jose@example.com',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const decoded = decodeJwtPayload(token);
        expect(decoded).toMatchObject({
            user_id: 'u-1',
            name: 'José García — 测试',
            email: 'jose@example.com',
        });
        expect(decodeJwtPayload('not-a-jwt')).toBeNull();
    });

    it('stores access JWT and refresh token on login and signup', async () => {
        const accessToken = makeJwt({
            user_id: 'u-1',
            name: 'Alice',
            email: 'alice@example.com',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const refreshToken = `pns_${'a'.repeat(43)}`;

        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({
            token: accessToken,
            refreshToken,
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
            user: { id: 'u-1', name: 'Alice', email: 'alice@example.com' },
        }))));

        const auth = useAuthStore();
        await auth.login('alice@example.com', 'password123');

        expect(auth.isAuthenticated).toBe(true);
        expect(auth.token).toBe(accessToken);
        expect(auth.refreshTokenValue).toBe(refreshToken);
        expect(localStorage.getItem('jwt_token')).toBe(accessToken);
        expect(localStorage.getItem('refresh_token')).toBe(refreshToken);
        expect(syncMock.connectWebSocket).toHaveBeenCalled();

        // Signup also establishes the session directly without needing a second login
        const signupToken = makeJwt({
            user_id: 'u-2',
            name: 'Bob',
            email: 'bob@example.com',
            sid: 'sid-2',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const signupRefresh = `pns_${'b'.repeat(43)}`;
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({
            token: signupToken,
            refreshToken: signupRefresh,
            user: { id: 'u-2', name: 'Bob', email: 'bob@example.com' },
        }, 201))));

        await auth.signup('Bob', 'bob@example.com', 'password123');
        expect(auth.token).toBe(signupToken);
        expect(auth.refreshTokenValue).toBe(signupRefresh);
        expect(auth.user.id).toBe('u-2');
    });

    it('stays authenticated offline with an expired access JWT and does not reset local DB', async () => {
        const expiredJwt = makeJwt({
            user_id: 'u-offline',
            name: 'Offline User',
            email: 'offline@example.com',
            sid: 'sid-offline',
            exp: Math.floor(Date.now() / 1000) - 7200,
        });
        const refreshToken = `pns_${'c'.repeat(43)}`;
        localStorage.setItem('jwt_token', expiredJwt);
        localStorage.setItem('refresh_token', refreshToken);
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);

        const auth = useAuthStore();
        expect(auth.isAuthenticated).toBe(true);
        expect(auth.user?.id).toBe('u-offline');
        expect(isJwtExpiring(auth.token)).toBe(true);

        const result = await auth.ensureFreshToken();
        expect(result).toEqual({ ok: false, expired: false });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(syncMock.resetDatabase).not.toHaveBeenCalled();
        expect(localStorage.getItem('refresh_token')).toBe(refreshToken);
    });

    it('deduplicates concurrent refreshSession calls and updates the stored access JWT', async () => {
        const expiredJwt = makeJwt({
            user_id: 'u-1',
            name: 'Alice',
            email: 'alice@example.com',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) - 60,
        });
        const freshJwt = makeJwt({
            user_id: 'u-1',
            name: 'Alice',
            email: 'alice@example.com',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const refreshToken = `pns_${'d'.repeat(43)}`;
        localStorage.setItem('jwt_token', expiredJwt);
        localStorage.setItem('refresh_token', refreshToken);

        let resolveFetch;
        const fetchSpy = vi.fn(() => new Promise((resolve) => {
            resolveFetch = () => resolve(jsonResponse({ token: freshJwt, user_id: 'u-1' }));
        }));
        vi.stubGlobal('fetch', fetchSpy);

        const auth = useAuthStore();
        const p1 = auth.refreshSession({ force: true });
        const p2 = auth.refreshSession({ force: true });
        resolveFetch();

        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1).toEqual({ ok: true, expired: false });
        expect(r2).toEqual({ ok: true, expired: false });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ refreshToken });
        expect(auth.token).toBe(freshJwt);
    });

    it('upgrades a legacy 7-day JWT without refresh_token into a persistent session', async () => {
        const legacyJwt = makeJwt({
            user_id: 'u-legacy',
            name: 'Legacy',
            email: 'legacy@example.com',
            exp: Math.floor(Date.now() / 1000) + 86400,
        });
        const upgradedJwt = makeJwt({
            user_id: 'u-legacy',
            name: 'Legacy',
            email: 'legacy@example.com',
            sid: 'sid-upgraded',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const newRefresh = `pns_${'e'.repeat(43)}`;
        localStorage.setItem('jwt_token', legacyJwt);

        const fetchSpy = vi.fn(() => Promise.resolve(jsonResponse({
            token: upgradedJwt,
            refreshToken: newRefresh,
            user_id: 'u-legacy',
        })));
        vi.stubGlobal('fetch', fetchSpy);

        const auth = useAuthStore();
        const result = await auth.ensureFreshToken();
        expect(result).toEqual({ ok: true, expired: false });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${legacyJwt}`);
        expect(auth.token).toBe(upgradedJwt);
        expect(auth.refreshTokenValue).toBe(newRefresh);
        expect(localStorage.getItem('refresh_token')).toBe(newRefresh);
    });

    it('treats 503/network errors as transient and 401 as expired without wiping local DB', async () => {
        const jwtToken = makeJwt({
            user_id: 'u-1',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) - 60,
        });
        const refreshToken = `pns_${'f'.repeat(43)}`;
        localStorage.setItem('jwt_token', jwtToken);
        localStorage.setItem('refresh_token', refreshToken);

        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ error: 'Temporarily unavailable' }, 503))));
        const auth = useAuthStore();
        const transient = await auth.refreshSession({ force: true });
        expect(transient).toEqual({ ok: false, expired: false });
        expect(localStorage.getItem('refresh_token')).toBe(refreshToken);
        expect(syncMock.resetDatabase).not.toHaveBeenCalled();

        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ error: 'Session expired' }, 401))));
        const expired = await auth.refreshSession({ force: true });
        expect(expired).toEqual({ ok: false, expired: true });
        expect(localStorage.getItem('refresh_token')).toBeNull();
        expect(syncMock.resetDatabase).not.toHaveBeenCalled();
    });

    it('authFetch retries once on 401 after refreshing and signals expiry if refresh fails', async () => {
        const initialJwt = makeJwt({
            user_id: 'u-1',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const renewedJwt = makeJwt({
            user_id: 'u-1',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) + 7200,
        });
        const refreshToken = `pns_${'g'.repeat(43)}`;
        localStorage.setItem('jwt_token', initialJwt);
        localStorage.setItem('refresh_token', refreshToken);

        const fetchSpy = vi.fn((url) => {
            if (url.endsWith('/refresh')) {
                return Promise.resolve(jsonResponse({ token: renewedJwt, user_id: 'u-1' }));
            }
            if (fetchSpy.mock.calls.length === 1) {
                return Promise.resolve(jsonResponse({ error: 'Token expired' }, 401));
            }
            return Promise.resolve(jsonResponse({ ok: true }));
        });
        vi.stubGlobal('fetch', fetchSpy);

        const auth = useAuthStore();
        const response = await auth.authFetch('http://localhost:8000/me');
        expect(response.ok).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(3);
        expect(fetchSpy.mock.calls[2][1].headers.Authorization).toBe(`Bearer ${renewedJwt}`);

        // Now simulate revoked session during retry
        const revokedSpy = vi.fn((url) => {
            if (url.endsWith('/refresh')) return Promise.resolve(jsonResponse({ error: 'Session expired' }, 401));
            return Promise.resolve(jsonResponse({ error: 'Token expired' }, 401));
        });
        vi.stubGlobal('fetch', revokedSpy);

        const failed = await auth.authFetch('http://localhost:8000/me');
        expect(failed.status).toBe(401);
        expect(syncMock.handleSessionExpired).toHaveBeenCalledTimes(1);
    });

    it('clamps refresh timers to 24h so very long JWT expiries cannot overflow setTimeout', () => {
        vi.useFakeTimers();
        const farFutureJwt = makeJwt({
            user_id: 'u-long',
            sid: 'sid-long',
            exp: Math.floor(Date.now() / 1000) + 180 * 24 * 3600,
        });
        localStorage.setItem('jwt_token', farFutureJwt);
        localStorage.setItem('refresh_token', `pns_${'h'.repeat(43)}`);

        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);

        useAuthStore();
        vi.advanceTimersByTime(10_000);
        // Would have looped immediately if 180d overflowed 32-bit setTimeout
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('revokes server session on logout and revokes other devices on logoutOtherDevices', async () => {
        const jwtToken = makeJwt({
            user_id: 'u-1',
            sid: 'sid-1',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const refreshToken = `pns_${'i'.repeat(43)}`;
        localStorage.setItem('jwt_token', jwtToken);
        localStorage.setItem('refresh_token', refreshToken);
        localStorage.setItem('panino-recent-searches', JSON.stringify(['secret query']));

        const deleteCacheSpy = vi.fn().mockResolvedValue(true);
        vi.stubGlobal('caches', {
            keys: vi.fn().mockResolvedValue(['panino-runtime-v1', 'panino-v1']),
            delete: deleteCacheSpy,
        });

        const fetchSpy = vi.fn((url) => {
            if (url.endsWith('/logout-all')) return Promise.resolve(jsonResponse({ revokedCount: 2 }));
            return Promise.resolve(jsonResponse({ ok: true }));
        });
        vi.stubGlobal('fetch', fetchSpy);

        const auth = useAuthStore();
        const otherResult = await auth.logoutOtherDevices();
        expect(otherResult).toEqual({ revokedCount: 2 });
        expect(JSON.parse(fetchSpy.mock.calls[0][1].body)).toEqual({ keepCurrent: true });

        await auth.logout();
        const logoutCall = fetchSpy.mock.calls.find(([url]) => url.endsWith('/logout'));
        expect(logoutCall).toBeDefined();
        expect(JSON.parse(logoutCall[1].body)).toEqual({ refreshToken });
        expect(auth.isAuthenticated).toBe(false);
        expect(localStorage.getItem('jwt_token')).toBeNull();
        expect(localStorage.getItem('refresh_token')).toBeNull();
        expect(localStorage.getItem('panino-recent-searches')).toBeNull();
        expect(deleteCacheSpy).toHaveBeenCalledTimes(1);
        expect(deleteCacheSpy).toHaveBeenCalledWith('panino-runtime-v1');
        expect(syncMock.disconnectWebSocket).toHaveBeenCalled();
        expect(docMock.resetStore).toHaveBeenCalled();
        expect(syncMock.resetDatabase).toHaveBeenCalled();
    });

    it('notifies syncStore.handleSessionExpired when a proactive background refresh gets 401', async () => {
        vi.useFakeTimers();
        const soonExpiringJwt = makeJwt({
            user_id: 'u-bg',
            sid: 'sid-bg',
            exp: Math.floor(Date.now() / 1000) + 6 * 60, // refreshes in ~1 minute
        });
        localStorage.setItem('jwt_token', soonExpiringJwt);
        localStorage.setItem('refresh_token', `pns_${'j'.repeat(43)}`);

        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse({ error: 'Session expired' }, 401))));

        useAuthStore();
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000);

        expect(syncMock.handleSessionExpired).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem('refresh_token')).toBeNull();
    });

    it('tears down local state on cross-tab storage sign-out even when refresh_token is removed before jwt_token', async () => {
        const jwtToken = makeJwt({
            user_id: 'u-tab',
            sid: 'sid-tab',
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const refreshToken = `pns_${'k'.repeat(43)}`;
        localStorage.setItem('jwt_token', jwtToken);
        localStorage.setItem('refresh_token', refreshToken);

        const auth = useAuthStore();
        expect(auth.isAuthenticated).toBe(true);
        vi.clearAllMocks();

        // Tab A clears refresh_token first while jwt_token is briefly still in localStorage
        localStorage.removeItem('refresh_token');
        window.dispatchEvent(new StorageEvent('storage', {
            key: 'refresh_token',
            oldValue: refreshToken,
            newValue: null,
        }));

        // Tab A then clears jwt_token
        localStorage.removeItem('jwt_token');
        window.dispatchEvent(new StorageEvent('storage', {
            key: 'jwt_token',
            oldValue: jwtToken,
            newValue: null,
        }));

        await Promise.resolve();
        await Promise.resolve();

        expect(auth.isAuthenticated).toBe(false);
        expect(auth.user).toBeNull();
        expect(syncMock.disconnectWebSocket).toHaveBeenCalledTimes(1);
        expect(docMock.resetStore).toHaveBeenCalledTimes(1);
        expect(syncMock.resetDatabase).toHaveBeenCalledTimes(1);
    });
});
