/**
 * Send an authenticated request through `authStore.authFetch` (which handles
 * proactive refresh and single 401 refresh-and-retry). Falls back to plain
 * `fetch` with a Bearer header when a unit test mocks `useAuthStore` with only
 * `{ token }`.
 *
 * @param {object} authStore
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<Response>}
 */
export function fetchWithAuth(authStore, url, options = {}) {
    if (typeof authStore?.authFetch === 'function') {
        return authStore.authFetch(url, options);
    }
    const headers = {
        ...(options.headers || {}),
        Authorization: `Bearer ${authStore?.token || ''}`,
    };
    return fetch(url, { ...options, headers });
}
