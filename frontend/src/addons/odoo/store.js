import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { useAuthStore } from '@/store/authStore';
import { fetchWithAuth } from '@/utils/authFetch';

const IS_PROD = import.meta.env.PROD;
const API_BASE = IS_PROD ? '/api' : (import.meta.env.VITE_API_SERVICE_URL || 'http://localhost:8000');

/**
 * The user's Odoo connection (docs/specs/shipped/odoo-integration.md). The API key
 * goes to the server once, on connect, and never comes back. Whether the add-on
 * is available at all is the addonsStore's business (`isActive('odoo')`).
 */
export const useOdooStore = defineStore('odooStore', () => {
    const status = ref(null);
    const error = ref('');
    const isLoading = ref(false);
    const isSaving = ref(false);
    const isChecking = ref(false);
    const isDisconnecting = ref(false);

    const isConnected = computed(() => Boolean(status.value?.connected));

    async function authFetch(path, options = {}) {
        const authStore = useAuthStore();
        const response = await fetchWithAuth(authStore, `${API_BASE}${path}`, {
            ...options,
            headers: {
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
                ...(options.headers || {}),
            },
        });
        let payload;
        try {
            payload = response.status === 204 ? null : await response.json();
        } catch {
            payload = null;
        }
        if (!response.ok) {
            const requestError = new Error(payload?.message || 'Something went wrong. Try again.');
            requestError.status = response.status;
            requestError.code = payload?.error;
            throw requestError;
        }
        return payload;
    }

    /** Load the status; null when the add-on is not offered or not switched on. */
    async function fetchStatus() {
        isLoading.value = true;
        error.value = '';
        try {
            status.value = await authFetch('/addons/odoo');
        } catch (err) {
            if (err.status === 404 || err.code === 'addon_disabled') {
                status.value = null;
            } else {
                error.value = err.message;
            }
        } finally {
            isLoading.value = false;
        }
        return status.value;
    }

    /**
     * Verify and save a connection. Resolves `true` on success; on failure sets
     * `error` to the server's message and resolves `false`.
     *
     * @param {{ baseUrl: string, databaseName: string, apiKey: string, keyExpiresOn: string }} input
     * @returns {Promise<boolean>}
     */
    async function connect(input) {
        isSaving.value = true;
        error.value = '';
        try {
            status.value = await authFetch('/addons/odoo', { method: 'PUT', body: JSON.stringify(input) });
            return true;
        } catch (err) {
            error.value = err.message;
            return false;
        } finally {
            isSaving.value = false;
        }
    }

    /** Re-check the stored connection; the result shows in `status.lastError`. */
    async function check() {
        isChecking.value = true;
        error.value = '';
        try {
            status.value = await authFetch('/addons/odoo/check', { method: 'POST' });
        } catch (err) {
            error.value = err.message;
        } finally {
            isChecking.value = false;
        }
    }

    /** @returns {Promise<boolean>} */
    async function disconnect() {
        isDisconnecting.value = true;
        error.value = '';
        try {
            await authFetch('/addons/odoo', { method: 'DELETE' });
            status.value = { connected: false };
            return true;
        } catch (err) {
            error.value = err.message;
            return false;
        } finally {
            isDisconnecting.value = false;
        }
    }

    /**
     * Documents folders matching `query`.
     *
     * @param {string} query
     * @returns {Promise<{ id: number, name: string, parentName: string|null }[]>}
     */
    async function fetchFolders(query = '') {
        const payload = await authFetch(`/addons/odoo/folders?q=${encodeURIComponent(query)}`);
        return payload?.folders || [];
    }

    /**
     * Knowledge articles matching `query`, for the parent picker.
     *
     * @param {string} query
     * @returns {Promise<{ id: number, name: string, parentName: string|null }[]>}
     */
    async function fetchArticles(query = '') {
        const payload = await authFetch(`/addons/odoo/articles?q=${encodeURIComponent(query)}`);
        return payload?.articles || [];
    }

    /**
     * Opportunities and sales orders matching `query`. With a Document named, the
     * records it was already sent to come first, flagged `sent`.
     *
     * @param {string} query
     * @param {{ dbKey?: string, noteId?: string }} [document]
     * @returns {Promise<{ resModel: string, resId: number, name: string, partnerName: string|null, status: string|null, sent: boolean }[]>}
     */
    async function fetchRecords(query = '', { dbKey, noteId } = {}) {
        const params = new URLSearchParams({ q: query });
        if (dbKey && noteId) {
            params.set('dbKey', dbKey);
            params.set('noteId', noteId);
        }
        const payload = await authFetch(`/addons/odoo/records?${params}`);
        return payload?.records || [];
    }

    /**
     * What this Document was sent as, and the remembered folder.
     *
     * @param {string} dbKey
     * @param {string} noteId
     */
    async function fetchLinks(dbKey, noteId) {
        const params = new URLSearchParams({ dbKey, noteId });
        return authFetch(`/addons/odoo/links?${params}`);
    }

    /**
     * The syncs of a database (docs/specs/shipped/odoo-integration.md §11).
     *
     * @param {string} dbKey
     * @returns {Promise<object[]>}
     */
    async function fetchSyncs(dbKey) {
        const payload = await authFetch(`/addons/odoo/syncs?${new URLSearchParams({ dbKey })}`);
        return payload?.syncs || [];
    }

    /**
     * Keep a folder or a Document in sync with Knowledge. Rejects with the
     * server's message.
     *
     * @param {{ dbKey: string, scope: 'folder'|'note', sourceId: string, parentArticleId?: number|null }} input
     * @returns {Promise<object>} the sync
     */
    async function createSync(input) {
        const payload = await authFetch('/addons/odoo/syncs', { method: 'POST', body: JSON.stringify(input) });
        return payload?.sync || null;
    }

    /** Start a run; the server answers at once. @returns {Promise<object>} the sync, `running` while it runs */
    async function runSync(dbKey, syncId) {
        const payload = await authFetch(`/addons/odoo/syncs/${encodeURIComponent(syncId)}/run?${new URLSearchParams({ dbKey })}`, { method: 'POST' });
        return payload?.sync || null;
    }

    /** Run a sync with the caller's connection from now on. Rejects with the server's message. */
    async function takeOverSync(dbKey, syncId) {
        const payload = await authFetch(`/addons/odoo/syncs/${encodeURIComponent(syncId)}/take-over?${new URLSearchParams({ dbKey })}`, { method: 'POST' });
        return payload?.sync || null;
    }

    async function removeSync(dbKey, syncId) {
        await authFetch(`/addons/odoo/syncs/${encodeURIComponent(syncId)}?${new URLSearchParams({ dbKey })}`, { method: 'DELETE' });
    }

    /**
     * Send a Document. Resolves with the server's per-destination results; a
     * refused request rejects with the server's message.
     *
     * @param {{ dbKey: string, noteId: string, title: string, pdfRequest?: object, documents?: { folderId?: number }, chatter?: { resModel: string, resId: number }, knowledge?: { parentId?: number|null, html: string } }} body
     */
    async function send(body) {
        return authFetch('/addons/odoo/send', { method: 'POST', body: JSON.stringify(body) });
    }

    /**
     * Every Document with a record in Odoo, across the caller's databases, and their
     * syncs (docs/specs/shipped/odoo-overview.md §7).
     *
     * @returns {Promise<{ odooHost: string|null, truncated: boolean, total: number, places: object[], documents: object[], syncs: object[] }>}
     */
    async function fetchOverview() {
        return authFetch('/addons/odoo/overview');
    }

    /**
     * Send Documents of one database again to the records they already have, rendered
     * on the server. Resolves with `{ results: { [noteId]: { ok, error?, message? } } }`.
     *
     * @param {string} dbKey
     * @param {string[]} noteIds at most 25
     */
    async function resend(dbKey, noteIds) {
        return authFetch('/addons/odoo/resend', { method: 'POST', body: JSON.stringify({ dbKey, noteIds }) });
    }

    /**
     * Sales orders for the block picker (docs/specs/shipped/odoo-sales-order-blocks.md).
     *
     * @param {string} query reference or customer
     * @returns {Promise<{ id: number, name: string, partnerName: string|null, status: string|null }[]>}
     */
    async function searchSaleOrders(query = '') {
        const payload = await authFetch(`/addons/odoo/sale-orders?${new URLSearchParams({ q: query })}`);
        return payload?.orders || [];
    }

    /**
     * The order values and line columns a block may show, and the defaults.
     *
     * @returns {Promise<{ order: object[], line: object[], defaults: { fields: string[], columns: string[] } }>}
     */
    async function fetchSaleOrderFields() {
        return authFetch('/addons/odoo/sale-orders/fields');
    }

    /**
     * One sales order with the chosen values and columns, as a block snapshot.
     * Rejects with the server's message.
     *
     * @param {number} orderId
     * @param {{ fields: string[], columns: string[] }} choice
     */
    async function fetchSaleOrder(orderId, { fields, columns }) {
        const params = new URLSearchParams({ fields: fields.join(','), columns: columns.join(',') });
        return authFetch(`/addons/odoo/sale-orders/${encodeURIComponent(orderId)}?${params}`);
    }

    /** The person's saved block layouts. */
    async function fetchLayouts() {
        const payload = await authFetch('/addons/odoo/sale-order-layouts');
        return payload?.layouts || [];
    }

    /**
     * Save a block layout: a new one, or the one with `id`. Rejects with the server's message.
     *
     * @param {{ id?: string, name: string, body: string }} layout
     * @returns {Promise<{ id: string, name: string, body: string }>}
     */
    async function saveLayout({ id, name, body }) {
        const path = id ? `/addons/odoo/sale-order-layouts/${encodeURIComponent(id)}` : '/addons/odoo/sale-order-layouts';
        return authFetch(path, { method: id ? 'PUT' : 'POST', body: JSON.stringify({ name, body }) });
    }

    async function deleteLayout(id) {
        await authFetch(`/addons/odoo/sale-order-layouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    }

    return {
        status,
        error,
        isLoading,
        isSaving,
        isChecking,
        isDisconnecting,
        isConnected,
        fetchStatus,
        connect,
        check,
        disconnect,
        fetchFolders,
        fetchArticles,
        fetchRecords,
        fetchLinks,
        send,
        fetchOverview,
        resend,
        fetchSyncs,
        createSync,
        runSync,
        takeOverSync,
        removeSync,
        searchSaleOrders,
        fetchSaleOrderFields,
        fetchSaleOrder,
        fetchLayouts,
        saveLayout,
        deleteLayout,
    };
});
