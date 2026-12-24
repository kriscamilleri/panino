# Persistent Sessions (Access + Refresh Tokens) — Spec

> Short-lived access JWTs backed by long-lived, sliding, revocable refresh tokens so active devices stay signed in and syncing indefinitely without putting long-lived credentials in URLs.
> Status: active (implemented, pending deployment)
> Created: 2026-12-24
> Last updated: 2026-12-24 — confirmed decisions locked in (§10), implemented backend + frontend + tests + browser validation
> Implementation: `backend/api-service/sessions.js`, `backend/api-service/db.js` (`sessions`),
> `backend/api-service/auth.js`, `backend/api-service/signup.js`, `backend/api-service/passwordReset.js`,
> `backend/api-service/websocket.js`, `backend/api-service/index.js`,
> `frontend/src/store/authStore.js`, `frontend/src/utils/authFetch.js`, `frontend/src/store/syncStore.js`,
> `frontend/src/components/SignupForm.vue`, `frontend/src/pages/LoadingPage.vue`,
> `frontend/src/pages/SettingsPage.vue`, `frontend/src/pages/PhoneSettingsPage.vue`

---

## 1) Summary

Today, Panino issues stateless 7-day JWTs on login, signup, and refresh, and the frontend only schedules a single `setTimeout` 5 minutes before expiry (`authStore.js`). If a user closes the tab, reloads before that 5-minute window, or is away for 7 days, the JWT expires, `POST /refresh` fails with `403`, and `syncStore` disables sync until the user logs in again.

This spec replaces the single 7-day stateless JWT with a two-token session model:

1. **Short-lived Access JWT** (default **1 hour**) — used on every API request (`Authorization: Bearer`), WebSocket handshake (`?token=`), and internal `<img>` URL (`?token=`). Remains stateless and fast to verify.
2. **Long-lived Sliding Refresh Token** (default **180 days**, sliding on every refresh) — an opaque random secret (`pns_…`) stored only as a SHA-256 hash in `_users.db`'s new `sessions` table. Never placed in URLs or query strings; only sent to `POST /refresh` and `POST /logout`.

As long as a device opens Panino at least once every 180 days, its session renews automatically and sync never stops. At the same time, individual devices can be logged out server-side, password changes revoke other devices, and query-string exposure drops from 7 days to 1 hour.

---

## 2) Goals

1. **Indefinite active sessions:** Any device used at least once within the refresh inactivity window (default 180 days) stays signed in and syncing without re-authentication.
2. **Bounded query-string exposure:** Only short-lived access JWTs (default 1 hour) appear in `?token=` URLs for internal images and WebSocket handshakes; long-lived refresh tokens never leave request bodies.
3. **Real server-side revocation:** `POST /logout` revokes the current session; password change revokes all *other* sessions; password reset revokes *all* sessions and closes active WebSockets.
4. **Offline-first PWA safety:** An expired access JWT never kicks an offline user to `/login` or wipes local SQLite databases. Offline edits continue normally and refresh + sync silently when connectivity returns.
5. **Multi-tab & mobile resilience:** Multiple tabs in the same browser coordinate refreshes without racing, and transient network or `503 DATABASE_BUSY` errors never invalidate a healthy session.
6. **Zero-downtime migration:** Already-signed-in users holding a legacy 7-day JWT upgrade silently to a persistent session on their next app open (before their current 7-day token expires).

## Non-Goals (v1)

- No "Active Sessions / Devices" management list UI in Settings (the `sessions` schema records `user_agent` and `last_used_at` so a UI can be added later without a schema change).
- No changes to the AI agents add-on credentials (`pnk_`, `pna_`, `pnr_`), which remain isolated to `/addons/ai/v1`.
- No changes to `authStore.login()` resetting local databases on an explicit fresh sign-in.
- No change to `<img>` or WebSocket transport mechanisms (they keep using `?token=<access-jwt>`).

---

## 3) Token & Lifetime Model

| Property | Access JWT | Refresh Token |
|---|---|---|
| Purpose | Authenticate API calls, WebSocket handshakes, and `<img>` requests | Mint fresh access JWTs; represent a device session |
| Format | Signed HS256 JWT (`JWT_SECRET`) | Opaque random secret: `pns_` + 32 random bytes base64url (47 chars total) |
| Server storage | None (stateless verification) | SHA-256 hex digest in `_users.db` (`sessions.token_hash`) |
| Client storage | `localStorage` key `jwt_token` | `localStorage` key `refresh_token` *(see §10 for `HttpOnly` cookie alternative)* |
| Default TTL | `1h` (`ACCESS_TOKEN_TTL`) | `180d` sliding (`SESSION_REFRESH_TTL_DAYS`) |
| Max absolute lifetime | — | Unlimited by default (optional `SESSION_MAX_LIFETIME_DAYS`) |
| Sent in URLs (`?token=`) | Yes (images, WS handshake) | **Never** |

### Why 1 hour for access JWTs?

- 168× shorter URL/log exposure than today's 7-day JWT.
- Matches the 1-hour access token TTL already used in the AI add-on (`backend/api-service/addons/ai/oauthUtils.js`).
- Long enough that `Preview.vue` image URLs (`withImageAuthToken`) do not churn every few minutes while reading or editing a Document.
- Well below the 32-bit `setTimeout` limit (~24.85 days), eliminating any timer overflow risk.

### Access JWT payload

```json
{
  "user_id": "<user-uuid>",
  "sub": "<user-uuid>",
  "name": "<user-name>",
  "email": "<user-email>",
  "sid": "<session-uuid>",
  "iat": 1766590000,
  "exp": 1766593600
}
```

- `sid` identifies the backing `sessions.id` row. It lets `POST /me/password` keep the caller's current session active while revoking all other sessions, and lets the WebSocket server close sockets belonging to a revoked session without querying `_users.db` on normal API requests.
- `authenticateToken` remains purely in-memory JWT verification — **zero `_users.db` reads or lock contention** on `/sync`, `/images`, `/spaces`, etc.

### Refresh token stability vs. rotation

By default, v1 uses a **stable sliding opaque refresh token** per session (hashed in `_users.db`, `expires_at` slid forward on use):
- A dropped HTTP response on a flaky mobile connection or two tabs waking simultaneously can **never** trigger false replay-revocation and lock out a legitimate user.
- Every session remains individually revocable on logout, password change, password reset, and inactivity expiry.
- *(Alternative)* Per-refresh rotation with a 60-second grace window is noted in §10 if replay detection is preferred over simplicity.

---

## 4) Database Schema (`_users.db`)

Add a `sessions` table to `AUTH_SCHEMA` in `backend/api-service/db.js`:

```sql
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  user_agent TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_active
  ON sessions(user_id, revoked_at, expires_at);
```

### Capacity & Housekeeping

- **Per-user active session cap (`MAX_ACTIVE_SESSIONS = 25`):** When creating a new session on login/signup, if the user already has 25 active (`revoked_at IS NULL AND expires_at > now`) sessions, revoke the oldest session(s) by `last_used_at ASC` in the same transaction. Users are never blocked from signing in on a new device, and table growth stays bounded.
- **User-Agent storage:** Store `String(req.headers['user-agent'] || '').slice(0, 200)` (trimmed, nullable) for future device labeling; never log tokens or user IDs.
- **Pruning:** Delete rows where `expires_at < now - 7 days` or `revoked_at < now - 7 days` in a daily maintenance job (matching `startRevisionMaintenanceJob()` / `startSpaceDeletionJob()` in `index.js`, skipped when `NODE_ENV === 'test'`).
- **Write throttling on `_users.db`:** Because `_users.db` uses synchronous `better-sqlite3` with a 250 ms `busy_timeout`, `POST /refresh` only writes `UPDATE sessions SET last_used_at = ?, expires_at = ?` when `last_used_at` is older than 5 minutes (or on every refresh, since refreshes normally happen ~once per hour per active device).

---

## 5) Backend API & WebSocket Specification

### 5.1 Configuration (`env`)

| Variable | Default | Notes |
|---|---|---|
| `ACCESS_TOKEN_TTL` | `1h` | Passed to `jwt.sign(..., { expiresIn })` |
| `SESSION_REFRESH_TTL_DAYS` | `180` | Positive integer; sliding window in days |
| `SESSION_MAX_LIFETIME_DAYS` | *(unset)* | Optional absolute cap from `sessions.created_at`; unlimited when unset |

Expose these in `docker-compose.yml` / `docker-compose.dev.yml` with defaults matching the table above.

### 5.2 Authentication Middleware (`authenticateToken` in `auth.js`)

- Extracts token from `Authorization: Bearer <token>` or `?token=<token>` (unchanged).
- On missing token: `401 { error: 'Unauthorized: No token provided', code: 'NO_TOKEN' }`.
- On invalid or expired JWT: **`401`** (changed from `403`):
  - If `err.name === 'TokenExpiredError'`: `401 { error: 'Unauthorized: Token expired', code: 'TOKEN_EXPIRED' }`.
  - Otherwise: `401 { error: 'Unauthorized: Invalid token', code: 'INVALID_TOKEN' }`.
- On success: sets `req.user = { user_id: payload.user_id, sid: payload.sid || null }`.

> **Why `401` instead of `403`?** Today `authenticateToken` returns `403` for expired JWTs, colliding with genuine authorization errors (`403 addon_disabled`, space role denials) and causing `spacesStore` / `spaceTransferStore` (which check `401`) to miss auth retries. Returning `401` makes authentication vs. authorization unambiguous across the entire API.

### 5.3 Endpoints

All responses that mint tokens set `Cache-Control: no-store` and `Pragma: no-cache`.

#### `POST /login` (public)
- Validates email/password (unchanged).
- Creates a `sessions` row and signs an access JWT with `sid`.
- Response (`200`):
  ```json
  {
    "token": "<access-jwt>",
    "refreshToken": "pns_<43-base64url-chars>",
    "expiresAt": "2026-12-24T18:00:00.000Z",
    "user": { "id": "...", "name": "...", "email": "..." }
  }
  ```

#### `POST /signup` (public)
- Creates user + pre-populates personal DB (unchanged).
- Creates a `sessions` row and signs an access JWT with `sid`.
- Response (`201`): same shape as `POST /login` (`{ token, refreshToken, expiresAt, user }`).

#### `POST /refresh` (public credential-exchange endpoint; rate-limited by IP)
- Removed from `authenticateToken` middleware.
- IP rate limit: 60 requests / minute per IP (`429` + `Retry-After` on excess).
- **Path A — Refresh token (`req.body?.refreshToken`):**
  1. Verify shape (`/^pns_[A-Za-z0-9_-]{43}$/`). If malformed → `401 { error: 'Session expired', code: 'SESSION_EXPIRED' }`.
  2. Look up `sessions` by `token_hash = sha256(refreshToken)` joined with `users`.
  3. Reject with `401 { error: 'Session expired', code: 'SESSION_EXPIRED' }` if not found, `revoked_at IS NOT NULL`, `expires_at <= now`, user missing, or (if configured) `created_at + SESSION_MAX_LIFETIME_DAYS <= now`.
  4. Slide `expires_at = min(now + SESSION_REFRESH_TTL_DAYS, maxLifetime)` and update `last_used_at = now`.
  5. Sign fresh access JWT (`sid: session.id`).
  6. Return `200 { token, expiresAt, user_id: user.id }`.
- **Path B — Legacy 7-day JWT upgrade (temporary migration path):**
  - Triggered only when `req.body?.refreshToken` is absent and `Authorization: Bearer <jwt>` is present.
  - Verifies `<jwt>` with `JWT_SECRET`. Must be unexpired and **must not have a `sid` claim** (so a stolen short-lived v2 access JWT cannot mint a new refresh token!).
  - Looks up user in `_users.db`; creates a new `sessions` row; returns `200 { token, refreshToken, expiresAt, user_id: user.id }`.
  - If `<jwt>` has a `sid` claim or is invalid/expired → `401 { error: 'Session expired', code: 'SESSION_EXPIRED' }`.
- **Missing both credentials:** `401 { error: 'Unauthorized: No token provided', code: 'NO_TOKEN' }`.
- **Database locked:** `503 { error: 'Temporarily unavailable', code: 'DATABASE_BUSY' }` (via `respondDatabaseBusy` — frontend treats as transient, not session expiry).

#### `POST /logout` (public/best-effort)
- Accepts `{ refreshToken }` in body and/or `Authorization: Bearer <access-jwt>`.
- If `refreshToken` matches an active session: marks `revoked_at = now` and closes any open WebSocket connections for that `session.id`.
- Else if a valid access JWT with `sid` is provided: marks `sessions.id = sid` (matching `user_id`) revoked and closes its WebSockets.
- Always returns `200 { ok: true }` (idempotent).

#### `POST /logout-all` (authenticated via `authenticateToken`)
- Optional `{ keepCurrent: boolean }` body (default `false`).
- Marks all active `sessions` for `req.user.user_id` revoked (excluding `req.user.sid` when `keepCurrent` is `true` and `req.user.sid` is present).
- Closes matching open WebSocket connections (`1008`, `"Session revoked"`).
- Returns `200 { revokedCount }`.

#### `POST /me/password` (authenticated — updated)
- After updating `password_hash`, revokes all active `sessions` for `req.user.user_id` **except** `req.user.sid`, and closes other-session WebSockets for that user.
- Current browser stays signed in seamlessly; other devices are logged out.

#### `POST /reset-password` (public — updated)
- After updating `password_hash`, revokes **all** active `sessions` for `resetRequest.user_id` and closes all open WebSockets for that user (via `req.clients`).

### 5.4 WebSocket Handling (`backend/api-service/websocket.js`)

- Handshake continues verifying the access JWT from `?token=<jwt>&siteId=<hex>` and, when `payload.sid` is present, checks that the backing `sessions` row in `_users.db` is unrevoked and unexpired (closing with `1008`, `"Session revoked"` otherwise).
- Stores `sessionId: payload.sid || null` on `clientState`.
- Export a helper `disconnectRevokedSessions(clients, userId, { exceptSessionId = null, sessionId = null } = {})` that closes matching sockets with `ws.close(1008, 'Session revoked')`.
- Open sockets are **not** disconnected merely because the 1-hour access JWT passes its `exp` — they stay open until natural reconnect (e.g. Nginx's 24-hour `proxy_read_timeout` or network change), at which point the client sends a fresh access JWT.

---

## 6) Frontend Specification

### 6.1 `authStore.js` State & Storage

- Persist `token` (`localStorage['jwt_token']`) and `refreshTokenValue` (`localStorage['refresh_token']`).
- **`isAuthenticated`**: `computed(() => Boolean(token.value || refreshTokenValue.value))`.
- **`decodeJwtPayload(jwt)`**: base64url-safe decoder (`-` → `+`, `_` → `/`, proper padding) that decodes `user` (`{ id, name, email }`) and `exp` even if the access JWT is expired. This guarantees `authStore.user?.id` is always available for offline startup (`syncStore.initializeDB()`).
- **Session clearing rule:** Clearing `token` alone must **not** trigger `syncStore.resetDatabase()`. Only an explicit `logout()` (or fresh `login()` switching accounts) resets local databases. When a refresh token is explicitly rejected by the server (`401 SESSION_EXPIRED`), clear `refreshTokenValue`, keep `token` / local DB untouched, and call `syncStore.handleSessionExpired()` so unsynced local edits are preserved (matching today's safety guarantee).

### 6.2 Refresh Coordination (`refreshToken()` & `ensureFreshToken()`)

1. **Single-flight in-tab:** Store an `inFlightRefresh` promise so concurrent `401` retries or startup calls share one HTTP request.
2. **Cross-tab lock:** Wrap the network call in `navigator.locks?.request('panino-auth-refresh', ...)` (with a direct fallback if unavailable). Inside the lock, re-read `localStorage.getItem('jwt_token')`: if another tab already refreshed it and `exp > now + 5 min`, adopt it and return `true` without hitting the server.
3. **Cross-tab sync (`storage` event):** Listen to `window.addEventListener('storage', ...)`:
   - If `jwt_token` changes in another tab → update `token.value` in memory and reschedule refresh timer.
   - If `refresh_token` is removed in another tab (logout) → mirror logout state locally.
4. **Failure semantics (critical for offline-first):**
   - `200 OK` → update `token.value` (and `refreshTokenValue` if legacy upgrade returned one); return `{ ok: true }`.
   - `401` (`SESSION_EXPIRED` / `NO_TOKEN`) → session is genuinely dead; return `{ ok: false, expired: true }`.
   - Network error / offline / `503 DATABASE_BUSY` / `5xx` → **transient failure**; do **not** clear tokens or disable sync; return `{ ok: false, expired: false }`.
5. **`ensureFreshToken({ leewayMs = 5 * 60 * 1000 } = {})`:**
   - If `token.value` is valid and `exp * 1000 - Date.now() > leewayMs`, returns `true` immediately.
   - Otherwise calls `refreshToken()`.

### 6.3 Proactive Refresh Triggers (fixing the `setTimeout` bug)

- **Timer (`scheduleTokenRefresh`):**
  - Compute `delay = Math.max(0, expiresAt - Date.now() - 5 * 60 * 1000)`.
  - Defensively guard against missing/`NaN` `exp` and clamp `delay` to at most `24 * 60 * 60 * 1000` (well below the 32-bit `2^31 - 1` ms overflow threshold) so it can never enter an infinite refresh loop even if an operator configures a long `ACCESS_TOKEN_TTL`.
- **Lifecycle triggers:** Register `visibilitychange` (when `document.visibilityState === 'visible'`) and `window` `online` listeners once in `authStore`: if `isAuthenticated` and the access JWT is expired or within 5 minutes of expiry (or missing `refresh_token` for a legacy client), call `ensureFreshToken()`.
- **Legacy upgrade on startup:** If `token.value` exists and `refreshTokenValue.value` is absent, calling `POST /refresh` with the legacy `Authorization: Bearer` header upgrades the browser silently to a persistent session.

### 6.4 Shared `authStore.authFetch(url, options)` Helper

Currently 13+ stores and components manually attach `Authorization: Bearer ${authStore.token}`, and only 3 retry on auth failure. With 1-hour access JWTs, any idle tab action (PDF export, image upload, revision history, add-ons, spaces) could hit an expired access token.

Introduce `authStore.authFetch(input, init = {}, { allowRetry = true } = {})`:
1. If `token` is expired or within 60 s of expiry (and online), call `await ensureFreshToken()` before sending.
2. Attach `Authorization: Bearer ${token.value || ''}` (preserving caller headers).
3. If the response is `401` and `allowRetry` is `true`:
   - Call `await refreshToken()`.
   - If refreshed, retry the fetch once with the new token (`allowRetry: false`).
   - If permanently expired (`expired: true`), invoke `syncStore.handleSessionExpired()`.
4. Return the `Response` object so callers keep their existing JSON/blob/status handling.

Migrate authenticated callers to `authFetch`:
- `syncStore.js` (`/sync` and `fetchMembershipPages` `/spaces`)
- `spacesStore.js` and `spaceTransferStore.js`
- `addonsStore.js`, `revisionStore.js`, `imageManagerStore.js`, `importExportStore.js`
- `authStore.js` (`fetchMe`, `updatePassword`)
- `addons/ai/store.js`, `addons/github/store.js`, `addons/odoo/store.js`
- `utils/pdfExport.js` and `components/Editor.vue` (image upload)

### 6.5 Startup, Signup, Logout, and WebSocket

- **`LoadingPage.vue`**: Initialize local DB first (always works offline). Then, if online, call `await authStore.ensureFreshToken()` before `syncStore.sync()` so the first sync and space discovery start with a valid access JWT.
- **`SignupForm.vue`**: `authStore.signup()` now receives `{ token, refreshToken, user }`; set the session directly from signup instead of calling `authStore.login()` immediately afterward (avoids creating a throwaway orphan session on every signup).
- **`authStore.logout()`**: Best-effort `POST /logout` with `{ refreshToken }` (swallowing network errors so offline logout still works), then disconnect WebSocket, reset stores/DB, and clear both `jwt_token` and `refresh_token`.
- **`syncStore.connectWebSocket()`**: Before constructing `new WebSocket(...)`, if the access JWT is expired or within 60 s of expiry, call `await auth.ensureFreshToken()` first. In `handleSocketClosed()`, if close code is `1008` with `"Session revoked"`, treat as expired immediately without retrying; if `"Invalid token"`, attempt `refreshToken()` once before calling `handleSessionExpired()`.
- **`useSyncToggle.js`**: Re-enabling sync calls `authStore.refreshToken()`; if the refresh token is still valid, sync resumes cleanly without a re-login.

### 6.6 "Sign Out Other Devices" UI

- **Desktop (`frontend/src/pages/SettingsPage.vue`):** Add a "Sessions" / "Sign out other devices" action in the Account Settings page calling `authStore.logoutOtherDevices()` (`POST /logout-all` with `{ keepCurrent: true }`) and showing a confirmation toast (`Signed out of other devices.` / `No other active devices to sign out.`).
- **Phone (`frontend/src/pages/PhoneSettingsPage.vue`):** Add a matching "Sign out other devices" row in the Account card alongside "Account details and password" and "Sign out", wired to the same `authStore.logoutOtherDevices()` action.

---

## 7) Edge-Case Matrix

| Scenario | Expected behavior |
|---|---|
| User leaves browser closed for 30 days, reopens online | Access JWT expired, refresh token valid (150 days left) → `LoadingPage` opens local DB, `ensureFreshToken()` mints fresh 1h JWT and slides refresh expiry +180d → sync & WS start normally |
| User opens PWA offline after 3 days away | Access JWT expired, `isAuthenticated` is still `true`, `user.id` decoded from stored JWT → local DB opens, user reads/edits offline → when `online` fires, `ensureFreshToken()` refreshes and sync resumes |
| Two tabs wake from laptop sleep simultaneously | `navigator.locks` + single-flight promise sends 1 `POST /refresh`; Tab 2 adopts the updated JWT from `localStorage` via lock re-check / `storage` event |
| `_users.db` temporarily locked (`503 DATABASE_BUSY`) during refresh | Treated as transient; tokens kept; sync retries normally without logging user out |
| User logs out on Device A | `POST /logout` revokes Device A's `sessions` row and closes Device A's WS; Device B keeps syncing |
| User changes password on Device A | `POST /me/password` revokes all sessions except Device A's `sid` and closes other devices' WebSockets; Device A stays logged in |
| User completes password reset | `POST /reset-password` revokes all sessions and closes all WebSockets for that account |
| Existing user opens Panino 2 days after deploy (still holding legacy 7d JWT) | Startup detects missing `refresh_token` → calls `POST /refresh` with legacy JWT → server upgrades to a `sessions` row and returns `{ token, refreshToken }` → no re-login required |
| User inactive for > 180 days | `POST /refresh` returns `401 SESSION_EXPIRED` → local DB preserved, sync disabled with "Your session has expired. Please log in again to sync." warning |

---

## 8) Implementation Plan

### Phase 1 — Backend Sessions & Auth
- `backend/api-service/db.js`: add `sessions` table + index to `AUTH_SCHEMA`.
- `backend/api-service/sessions.js` (new module): `createSession`, `refreshSession`, `revokeSessionByToken`, `revokeSessionById`, `revokeUserSessions`, `pruneExpiredSessions`, `startSessionMaintenanceJob`, `signAccessToken`, `generateRefreshToken`, `hashSessionToken`.
- `backend/api-service/auth.js`: update `authenticateToken` (`401` + `sid`), `POST /login`, `POST /refresh` (refresh token + legacy JWT upgrade + IP rate limiter), add `POST /logout` and `POST /logout-all`, update `POST /me/password` to revoke other sessions.
- `backend/api-service/signup.js`: create session on `POST /signup` and return `{ token, refreshToken, expiresAt, user }`.
- `backend/api-service/passwordReset.js`: revoke all user sessions + close WebSockets on `POST /reset-password`.
- `backend/api-service/websocket.js`: store `sessionId` on `clientState`, export `disconnectRevokedSessions()`.
- `backend/api-service/index.js`: start `startSessionMaintenanceJob()` when `NODE_ENV !== 'test'`.
- `docker-compose.yml`, `docker-compose.dev.yml`: pass optional `ACCESS_TOKEN_TTL` and `SESSION_REFRESH_TTL_DAYS`.

### Phase 2 — Frontend Refresh & `authFetch`
- `frontend/src/store/authStore.js`: `refreshTokenValue`, base64url-safe `decodeJwtPayload`, `isAuthenticated`, single-flight + Web Locks `refreshToken()`, `ensureFreshToken()`, `authFetch()`, clamped `scheduleTokenRefresh()`, `visibilitychange`/`online`/`storage` listeners, `logout()` calling `POST /logout`.
- `frontend/src/components/SignupForm.vue`: apply session returned by `signup()` directly instead of calling `login()` twice.
- `frontend/src/pages/LoadingPage.vue`: call `authStore.ensureFreshToken()` after local DB init and before initial `sync()`.
- `frontend/src/store/syncStore.js`: refresh before WS connect, handle `"Session revoked"` on 1008, use `authFetch` for `/sync` and `/spaces`.
- Migrate remaining API stores/components (`spacesStore`, `spaceTransferStore`, `addonsStore`, `revisionStore`, `imageManagerStore`, `importExportStore`, `pdfExport`, `Editor.vue`, add-on stores) to `authStore.authFetch`.
- `frontend/src/service-worker.js`: strip `?token=` from `/api/images/*` runtime cache keys so hourly access-JWT refreshes neither duplicate cached image binaries nor miss offline image lookups; `authStore.logout()` purges `panino-runtime-*` caches and clears `panino-recent-searches`.

### Phase 3 — Tests, Docs & Verification
- **Backend unit tests**:
  - `tests/unit/sessions.test.js`: token format/hashing, sliding expiry, max-lifetime cap, 25-session eviction, revocation, pruning.
  - `tests/unit/auth.test.js`: update expired/invalid assertions to `401` + error codes (`TOKEN_EXPIRED`, `INVALID_TOKEN`), verify `req.user.sid`.
- **Backend integration tests**:
  - `tests/integration/auth.test.js`: login/signup return `refreshToken`, `/refresh` slides expiry, `/logout` revokes session, `/logout-all`, legacy 7d JWT upgrade (and rejection of v2 JWT with `sid` on `/refresh`), rate limit, `503 DATABASE_BUSY`.
  - `tests/integration/me.test.js`: update `/refresh` tests; verify `POST /me/password` revokes other sessions while keeping caller's session valid.
  - `tests/integration/passwordReset.test.js`: verify password reset revokes all sessions.
  - `tests/integration/websocket.test.js`: verify `disconnectRevokedSessions` closes sockets with `1008`.
- **Frontend unit tests**:
  - `frontend/tests/unit/authStore.test.js` (new): offline startup with expired access JWT, single-flight deduplication, transient network error preservation vs. `401` expiry, `authFetch` retry-once behavior, clamped `setTimeout` safety, `storage` cross-tab sync, legacy JWT upgrade.
- **Browser validation**: sign up, reload, fast-forward/expire access JWT in `localStorage`, verify silent refresh + sync + preview images + WS reconnect, test offline reload → reconnect, test logout revoking session on server.
- **Docs**: update `docs/architecture/auth-and-jwt.md` and `backend/api-service/AGENTS.md`.

---

## 9) Security Checklist

- Refresh tokens are 256-bit cryptographically random secrets, stored only as SHA-256 hex digests in `_users.db`.
- No refresh token ever appears in URL query parameters, WebSocket URLs, `<img>` URLs, or server logs.
- Token-minting responses include `Cache-Control: no-store`.
- `POST /refresh` is IP rate-limited and rejects v2 access JWTs (`sid` present) on the legacy upgrade path.
- Password change and password reset immediately revoke affected sessions and disconnect their WebSockets.
- All SQL queries are parameterized; `req.user.user_id` remains the sole authorization identity.

---

## 10) Decisions (Confirmed)

1. **Refresh token transport:** `localStorage` (`refresh_token`) — no CORS/cookie changes in dev or PWA, while keeping long-lived credentials out of `?token=` URLs and server logs.
2. **Refresh token rotation:** Stable sliding opaque token per session (`pns_…`, SHA-256 hashed in `_users.db`) — immune to dropped-response lockouts on flaky mobile networks and multi-tab races.
3. **Lifetimes & Settings UI:** Defaults are **`1h` access JWT** and **`180d` sliding refresh token** (unlimited active lifetime, configurable via env). v1 includes a **"Sign out other devices"** action in both desktop `SettingsPage.vue` and phone `PhoneSettingsPage.vue` wired to `POST /logout-all` (`{ keepCurrent: true }`).
