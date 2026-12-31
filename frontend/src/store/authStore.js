// /frontend/src/store/authStore.js
import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { useSyncStore } from './syncStore';
import { useDocStore } from './docStore';
import { clearRecentSearches } from '../utils/searchQuery';

// The single, unified API URL
const isProd = import.meta.env.PROD;
const API_SERVICE_URL = isProd ? '/api' : (import.meta.env.VITE_API_SERVICE_URL || 'http://localhost:8000');

const TOKEN_STORAGE_KEY = 'jwt_token';
const REFRESH_TOKEN_STORAGE_KEY = 'refresh_token';
const REFRESH_LOCK_NAME = 'panino-auth-refresh';

// Refresh 5 minutes before access JWT expiry; clamp any setTimeout step to 24h
// so delays can never overflow the 32-bit signed int limit (~24.85 days).
const REFRESH_LEAD_MS = 5 * 60 * 1000;
const MAX_TIMER_DELAY_MS = 24 * 60 * 60 * 1000;
const TRANSIENT_RETRY_DELAY_MS = 60 * 1000;

let activeLifecycleHandlers = null;
let windowListenersInstalled = false;

function registerLifecycleHandlers(handlers) {
    activeLifecycleHandlers?.dispose?.();
    activeLifecycleHandlers = handlers;

    if (windowListenersInstalled || typeof window === 'undefined') return;
    windowListenersInstalled = true;

    window.addEventListener('storage', (event) => {
        activeLifecycleHandlers?.onStorage?.(event);
    });
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                activeLifecycleHandlers?.onWake?.();
            }
        });
    }
    window.addEventListener('online', () => {
        activeLifecycleHandlers?.onWake?.();
    });
}

/**
 * Decode the payload section of a JWT using base64url + UTF-8 decoding.
 * Returns `null` if the string is not a valid JWT payload.
 */
export function decodeJwtPayload(jwtToken) {
    if (typeof jwtToken !== 'string') return null;
    const parts = jwtToken.split('.');
    if (parts.length < 2 || !parts[1]) return null;
    try {
        const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
        const binary = atob(padded);
        const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
        const json = typeof TextDecoder !== 'undefined'
            ? new TextDecoder().decode(bytes)
            : binary;
        return JSON.parse(json);
    } catch {
        return null;
    }
}

/** Return the token's expiry timestamp in ms, or `null` if not a decodable JWT with numeric `exp`. */
export function getTokenExpiryMs(jwtToken) {
    const payload = decodeJwtPayload(jwtToken);
    if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
        return null;
    }
    return payload.exp * 1000;
}

/** True when `jwtToken` is a decodable JWT whose `exp` is within `leewayMs` of now (or in the past). */
export function isJwtExpiring(jwtToken, leewayMs = REFRESH_LEAD_MS, nowMs = Date.now()) {
    const expiresAt = getTokenExpiryMs(jwtToken);
    if (expiresAt === null) return false;
    return expiresAt - nowMs <= leewayMs;
}

function isBrowserOnline() {
    if (typeof navigator === 'undefined') return true;
    return navigator.onLine !== false;
}

async function withCrossTabLock(fn) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
    if (locks && typeof locks.request === 'function') {
        return locks.request(REFRESH_LOCK_NAME, fn);
    }
    return fn();
}

async function purgeRuntimeApiCaches() {
    const cacheStorage = globalThis.caches;
    if (!cacheStorage || typeof cacheStorage.keys !== 'function') return;
    try {
        const names = await cacheStorage.keys();
        await Promise.all(
            names
                .filter((name) => name.startsWith('panino-runtime-'))
                .map((name) => cacheStorage.delete(name)),
        );
    } catch {
        // Best-effort cleanup; Cache Storage may be unavailable in non-secure test contexts.
    }
}

export const useAuthStore = defineStore('authStore', () => {
    const token = ref(localStorage.getItem(TOKEN_STORAGE_KEY));
    const refreshTokenValue = ref(localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY));
    const user = ref(null);

    const isAuthenticated = computed(() => Boolean(token.value || refreshTokenValue.value));

    let refreshTimer = null;
    let inFlightRefresh = null;

    function clearRefreshTimer() {
        if (refreshTimer) {
            clearTimeout(refreshTimer);
            refreshTimer = null;
        }
    }

    function applyTokenUser(jwtToken) {
        const payload = decodeJwtPayload(jwtToken);
        if (!payload || !payload.user_id) return false;
        const previous = user.value && user.value.id === payload.user_id ? user.value : {};
        user.value = {
            ...previous,
            id: payload.user_id,
            name: payload.name ?? previous.name,
            email: payload.email ?? previous.email,
        };
        return true;
    }

    /** Schedule the next proactive access-JWT refresh safely (clamped to <= 24h). */
    function scheduleTokenRefresh(overrideDelayMs = null) {
        clearRefreshTimer();
        if (!token.value) return;

        const expiresAt = getTokenExpiryMs(token.value);
        if (expiresAt === null) return;

        const now = Date.now();
        const timeUntilExpiry = expiresAt - now;
        const targetDelay = overrideDelayMs !== null
            ? Math.max(0, overrideDelayMs)
            : Math.max(0, timeUntilExpiry - REFRESH_LEAD_MS);

        if (targetDelay > MAX_TIMER_DELAY_MS) {
            refreshTimer = setTimeout(() => {
                scheduleTokenRefresh();
            }, MAX_TIMER_DELAY_MS);
            return;
        }

        // If already due while offline, wait for the browser `online` event instead of spinning.
        if (targetDelay === 0 && !isBrowserOnline()) {
            return;
        }

        refreshTimer = setTimeout(async () => {
            refreshTimer = null;
            if (!isBrowserOnline()) return;
            const result = await runBackgroundRefresh({ force: true });
            if (!result.ok && !result.expired && isAuthenticated.value) {
                // Transient outage (network / 503): back off instead of tight-looping.
                scheduleTokenRefresh(TRANSIENT_RETRY_DELAY_MS);
            }
        }, targetDelay);
    }

    watch(token, (newToken) => {
        if (newToken) {
            localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
            if (applyTokenUser(newToken)) {
                scheduleTokenRefresh();
            } else {
                // Non-JWT or corrupted token: keep refresh_token if present so we can recover.
                clearRefreshTimer();
                if (!refreshTokenValue.value) {
                    user.value = null;
                    token.value = null;
                }
            }
        } else {
            localStorage.removeItem(TOKEN_STORAGE_KEY);
            clearRefreshTimer();
            if (!refreshTokenValue.value) {
                user.value = null;
            }
        }
    }, { immediate: true });

    watch(refreshTokenValue, (newRefresh) => {
        if (newRefresh) {
            localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, newRefresh);
        } else {
            localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
            if (!token.value) {
                user.value = null;
            }
        }
    });

    function bindLifecycleListeners() {
        const onStorage = (event) => {
            if (event.key !== TOKEN_STORAGE_KEY && event.key !== REFRESH_TOKEN_STORAGE_KEY) {
                return;
            }
            const hadSession = Boolean(token.value || refreshTokenValue.value || user.value);

            if (event.key === TOKEN_STORAGE_KEY) {
                const nextToken = event.newValue;
                if (nextToken !== token.value) {
                    token.value = nextToken;
                }
            } else if (event.key === REFRESH_TOKEN_STORAGE_KEY) {
                const nextRefresh = event.newValue;
                if (nextRefresh !== refreshTokenValue.value) {
                    refreshTokenValue.value = nextRefresh;
                }
            }

            if (!localStorage.getItem(TOKEN_STORAGE_KEY) && !localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)) {
                refreshTokenValue.value = null;
                token.value = null;
                user.value = null;
                if (hadSession) {
                    const syncStore = useSyncStore();
                    syncStore.disconnectWebSocket();
                    void (async () => {
                        await useDocStore().resetStore();
                        if (syncStore.isInitialized) {
                            await syncStore.resetDatabase();
                        }
                        if (
                            typeof window !== 'undefined'
                            && window.location?.hash
                            && !window.location.hash.startsWith('#/login')
                        ) {
                            window.location.hash = '#/login';
                        }
                    })();
                }
            }
        };

        const refreshIfNeeded = () => {
            if (!isAuthenticated.value || !isBrowserOnline()) return;
            const needsRefresh = (!token.value && Boolean(refreshTokenValue.value))
                || isJwtExpiring(token.value, REFRESH_LEAD_MS)
                || (Boolean(token.value) && !refreshTokenValue.value && getTokenExpiryMs(token.value) !== null);
            if (needsRefresh) {
                void runBackgroundRefresh();
            }
        };

        registerLifecycleHandlers({
            onStorage,
            onWake: refreshIfNeeded,
            dispose: clearRefreshTimer,
        });
    }

    bindLifecycleListeners();

    async function establishSession(data) {
        const syncStore = useSyncStore();
        if (syncStore.isInitialized) await syncStore.resetDatabase();

        if (data.refreshToken) {
            refreshTokenValue.value = data.refreshToken;
        }
        token.value = data.token;
        if (data.user) {
            user.value = { ...user.value, ...data.user };
        }
        syncStore.connectWebSocket();
    }

    async function signup(name, email, password, turnstileToken = '') {
        const response = await fetch(`${API_SERVICE_URL}/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, email, password, 'cf-turnstile-response': turnstileToken }),
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.details || data.error || 'Signup failed');
        }
        if (data.token) {
            await establishSession(data);
        }
        return data;
    }

    async function login(email, password) {
        const response = await fetch(`${API_SERVICE_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Login failed');

        await establishSession(data);
        return data;
    }

    async function logout() {
        const currentRefresh = refreshTokenValue.value || localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
        const currentToken = token.value || localStorage.getItem(TOKEN_STORAGE_KEY);

        if ((currentRefresh || currentToken) && isBrowserOnline()) {
            try {
                await fetch(`${API_SERVICE_URL}/logout`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
                    },
                    body: JSON.stringify(currentRefresh ? { refreshToken: currentRefresh } : {}),
                });
            } catch (error) {
                // Offline or transient network error must never prevent local logout.
                console.warn('[Auth] Best-effort server logout failed:', error);
            }
        }

        const syncStore = useSyncStore();
        syncStore.disconnectWebSocket();

        const docStore = useDocStore();
        await docStore.resetStore();
        if (syncStore.isInitialized) {
            await syncStore.resetDatabase();
        }

        clearRecentSearches(localStorage);
        await purgeRuntimeApiCaches();

        refreshTokenValue.value = null;
        token.value = null;
        user.value = null;
    }

    async function logoutOtherDevices() {
        const response = await authFetch(`${API_SERVICE_URL}/logout-all`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keepCurrent: true }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || 'Failed to sign out other devices');
        }
        return data;
    }

    async function checkAuth() {
        const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
        const storedRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
        if (storedRefresh !== refreshTokenValue.value) {
            refreshTokenValue.value = storedRefresh;
        }
        if (storedToken !== token.value) {
            token.value = storedToken;
        }

        if (isAuthenticated.value) {
            // Silently upgrade legacy 7-day JWTs or refresh expiring tokens when online.
            const needsUpgrade = Boolean(token.value) && !refreshTokenValue.value && getTokenExpiryMs(token.value) !== null;
            if ((needsUpgrade || isJwtExpiring(token.value, REFRESH_LEAD_MS) || !token.value) && isBrowserOnline()) {
                void runBackgroundRefresh();
            }
            useSyncStore().connectWebSocket();
        }
    }

    async function runBackgroundRefresh(options) {
        const result = await refreshSession(options);
        if (result.expired) {
            await useSyncStore().handleSessionExpired();
        }
        return result;
    }

    /**
     * Exchange the stored refresh token (or one-time legacy 7-day JWT) for a fresh
     * access JWT. Deduplicated in-tab and coordinated across browser tabs via Web Locks.
     *
     * @returns {Promise<{ ok: boolean, expired: boolean }>}
     */
    async function refreshSession({ force = false } = {}) {
        if (inFlightRefresh) return inFlightRefresh;

        inFlightRefresh = withCrossTabLock(async () => {
            const latestToken = localStorage.getItem(TOKEN_STORAGE_KEY);
            const latestRefresh = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);

            if (latestRefresh !== refreshTokenValue.value) {
                refreshTokenValue.value = latestRefresh;
            }
            if (latestToken !== token.value) {
                token.value = latestToken;
            }

            // Another tab may have already refreshed while we waited for the lock.
            if (
                !force
                && latestToken
                && latestRefresh
                && getTokenExpiryMs(latestToken) !== null
                && !isJwtExpiring(latestToken, REFRESH_LEAD_MS)
            ) {
                return { ok: true, expired: false };
            }

            if (!latestRefresh && !latestToken) {
                return { ok: false, expired: true };
            }

            try {
                const headers = { 'Content-Type': 'application/json' };
                const body = latestRefresh ? JSON.stringify({ refreshToken: latestRefresh }) : undefined;
                if (!latestRefresh && latestToken) {
                    headers.Authorization = `Bearer ${latestToken}`;
                }

                const response = await fetch(`${API_SERVICE_URL}/refresh`, {
                    method: 'POST',
                    headers,
                    ...(body ? { body } : {}),
                });

                if (response.status === 401 || response.status === 403) {
                    // Explicitly rejected by the server: forget the dead refresh token
                    // while leaving local DB intact so unsynced Documents remain safe.
                    refreshTokenValue.value = null;
                    return { ok: false, expired: true };
                }

                if (!response.ok) {
                    return { ok: false, expired: false };
                }

                const data = await response.json();
                if (!data?.token) {
                    return { ok: false, expired: false };
                }

                if (data.refreshToken) {
                    refreshTokenValue.value = data.refreshToken;
                }
                token.value = data.token;
                return { ok: true, expired: false };
            } catch (error) {
                console.warn('[Auth] Transient token refresh failure:', error);
                return { ok: false, expired: false };
            }
        }).finally(() => {
            inFlightRefresh = null;
        });

        return inFlightRefresh;
    }

    /** Boolean wrapper kept for existing callers. */
    async function refreshToken(options) {
        const result = await refreshSession(options);
        return result.ok;
    }

    /** Ensure a fresh access JWT when online and the stored JWT is expired/expiring. */
    async function ensureFreshToken({ leewayMs = 60 * 1000 } = {}) {
        if (!isAuthenticated.value) return { ok: false, expired: true };

        const hasToken = Boolean(token.value);
        const hasRefresh = Boolean(refreshTokenValue.value);
        const hasExp = hasToken && getTokenExpiryMs(token.value) !== null;
        const needsRefresh = (!hasToken && hasRefresh)
            || (hasExp && isJwtExpiring(token.value, leewayMs))
            || (hasExp && !hasRefresh);

        if (!needsRefresh) {
            return { ok: true, expired: false };
        }
        if (!isBrowserOnline()) {
            return { ok: false, expired: false };
        }
        return refreshSession();
    }

    /**
     * Authenticated fetch with proactive refresh (for decodable expiring JWTs)
     * and a single automatic retry on `401`.
     */
    async function authFetch(url, options = {}, { allowRetry = true, handleExpiry = true } = {}) {
        const hasExp = Boolean(token.value) && getTokenExpiryMs(token.value) !== null;
        if (((hasExp && isJwtExpiring(token.value, 60 * 1000)) || (!token.value && refreshTokenValue.value)) && isBrowserOnline()) {
            const ensured = await ensureFreshToken({ leewayMs: 60 * 1000 });
            if (ensured.expired && handleExpiry) {
                await useSyncStore().handleSessionExpired();
            }
        }

        const buildHeaders = () => ({
            ...(options.headers || {}),
            Authorization: `Bearer ${token.value || ''}`,
        });

        const response = await fetch(url, {
            ...options,
            headers: buildHeaders(),
        });

        if (response.status === 401 && allowRetry) {
            const result = await refreshSession({ force: true });
            if (result.ok) {
                return fetch(url, {
                    ...options,
                    headers: buildHeaders(),
                });
            }
            if (result.expired && handleExpiry) {
                await useSyncStore().handleSessionExpired();
            }
        }

        return response;
    }

    async function fetchMe() {
        if (!isAuthenticated.value) return;
        const response = await authFetch(`${API_SERVICE_URL}/me`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to fetch user profile');
        user.value = { ...user.value, ...data }; // Merge with existing data
        return user.value;
    }

    async function updatePassword(currentPassword, newPassword) {
        const response = await authFetch(`${API_SERVICE_URL}/me/password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ currentPassword, newPassword }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to update password');
        return data;
    }

    async function forgotPassword(email) {
        const response = await fetch(`${API_SERVICE_URL}/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Request failed');
        return data;
    }

    async function resetPassword(resetToken, newPassword) {
        const response = await fetch(`${API_SERVICE_URL}/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: resetToken, newPassword }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Password reset failed');
        return data;
    }

    return {
        token,
        refreshTokenValue,
        user,
        isAuthenticated,
        signup,
        login,
        logout,
        logoutOtherDevices,
        checkAuth,
        fetchMe,
        refreshSession,
        refreshToken,
        ensureFreshToken,
        authFetch,
        isTokenExpiring: (leewayMs = REFRESH_LEAD_MS) => isJwtExpiring(token.value, leewayMs),
        updatePassword,
        forgotPassword,
        resetPassword,
    };
});
