# Persistent Sessions (Access + Sliding Refresh Tokens)

- **Agent:** Antigravity
- **Started:** 2026-12-24 17:03 +01:00
- **Status:** Complete (ready for review / deployment)

## Objective

Replace Panino's 7-day stateless JWT sessions with short-lived access JWTs (`1h` default) backed by long-lived, sliding, revocable opaque refresh tokens (`pns_…`, `180d` sliding default) so active devices stay signed in and syncing indefinitely, while improving revocation and minimizing credential exposure in URLs. Add a "Sign out other devices" action in desktop and phone Account Settings.

## Progress

- Audited existing auth, refresh scheduling, sync, WebSocket, and authenticated fetch call sites across backend and frontend; identified the 32-bit `setTimeout` overflow (~24.85 days) in `authStore.js` and inconsistent `401`/`403` handling across stores.
- Wrote and finalized the spec in `docs/specs/active/persistent-sessions.md` with user-confirmed decisions (`localStorage` transport, stable sliding refresh tokens, `1h` access + `180d` sliding refresh defaults, and "Sign out other devices" UI).
- Implemented backend `sessions` table in `_users.db`, `backend/api-service/sessions.js`, updated `/login`, `/signup`, `/refresh` (including IP rate limiting and one-time legacy 7-day JWT upgrade), `/logout`, `/logout-all`, `/me/password` (revoking other sessions), `/reset-password` (revoking all sessions), `authenticateToken` (`401` + `code` + `sid`), WebSocket `sessionId` tracking and revocation disconnect (`1008`), and Docker Compose env wiring.
- Implemented frontend `authStore.js` (UTF-8 base64url JWT decoding, `refresh_token` persistence, single-flight + Web Locks cross-tab refresh, `storage`/`visibilitychange`/`online` listeners, clamped timers, `authFetch` retry helper, `logout`, and `logoutOtherDevices`), `utils/authFetch.js`, updated `SignupForm.vue`, `LoadingPage.vue`, `syncStore.js`, and migrated authenticated stores/components.
- Added "Sign out other devices" UI to desktop `SettingsPage.vue` and phone `PhoneSettingsPage.vue`.
- Added unit and integration tests for backend and frontend, updated `docs/architecture/auth-and-jwt.md` and `backend/api-service/AGENTS.md`, and verified with Vitest, ESLint, and live browser checks.
- Completed production readiness review and hardened six edge cases:
  1. Switched `POST /refresh` IP rate-limit identification in `backend/api-service/auth.js` from client-spoofable `X-Forwarded-For` to Nginx's `X-Real-IP` (`< 64` chars, matching `addons/ai/keyUtils.js`).
  2. Verified `payload.sid` against `sessions` (`revoked_at IS NULL AND expires_at > now`) during WebSocket handshake in `backend/api-service/websocket.js` so revoked sessions cannot reconnect WebSockets while a 1-hour access JWT is still unexpired, and added an initial 60s startup prune sweep + same-millisecond cap eviction safety in `backend/api-service/sessions.js`.
  3. Restored `clearRecentSearches(localStorage)` and `panino-runtime-*` Cache Storage purging on sign-out in `frontend/src/store/authStore.js`, deduplicated window lifecycle listeners across Pinia instances, wired background refresh `401` rejections to `syncStore.handleSessionExpired()`, and closed the cross-tab `storage` sign-out ordering race.
  4. Normalized `/api/images/*` runtime cache keys in `frontend/src/service-worker.js` by stripping `?token=` so hourly access-JWT refreshes neither bloat Cache Storage nor miss offline image lookups.
  5. Proactively refreshed expiring tokens before `POST /sync` in `frontend/src/store/syncStore.js`, cleared `refreshTokenValue` on `1008 "Session revoked"`, and routed `spacesStore.js` and `spaceTransferStore.js` through `authStore.authFetch`.
  6. Forwarded `SESSION_MAX_LIFETIME_DAYS` in `docker-compose.yml` and `docker-compose.dev.yml`.

## Changes Made

### Backend
- `backend/api-service/db.js` — Added `sessions` table and `idx_sessions_user_active` index to `AUTH_SCHEMA`.
- `backend/api-service/sessions.js` — New persistent session module (`createSession`, `refreshSession`, `revokeSessionByToken`, `revokeSessionById`, `revokeUserSessions`, `pruneExpiredSessions`, `startSessionMaintenanceJob`, `signAccessToken`, `generateRefreshToken`, `hashSessionToken`).
- `backend/api-service/auth.js` — Normalized `authenticateToken` invalid/expired responses to `401` with `code` and `req.user.sid`; updated `POST /login`, `POST /refresh` (refresh token + legacy JWT upgrade + IP rate limiter), `POST /me/password`; added `POST /logout` and `POST /logout-all`.
- `backend/api-service/signup.js` — Mint persistent session on signup and return `{ token, refreshToken, expiresAt, user }`.
- `backend/api-service/passwordReset.js` — Revoke all user sessions and close WebSockets on password reset.
- `backend/api-service/websocket.js` — Track `sessionId` on `clientState` and export `disconnectRevokedSessions()`.
- `backend/api-service/index.js` — Start daily `startSessionMaintenanceJob()` outside `NODE_ENV=test`.
- `docker-compose.yml`, `docker-compose.dev.yml` — Wired `ACCESS_TOKEN_TTL` (`1h`) and `SESSION_REFRESH_TTL_DAYS` (`180`).

### Frontend
- `frontend/src/utils/authFetch.js` — Shared wrapper delegating to `authStore.authFetch` with mock-safe fallback.
- `frontend/src/store/authStore.js` — Persistent refresh-token session lifecycle, offline safety, cross-tab coordination, clamped timers, `authFetch`, `logout`, `logoutOtherDevices`.
- `frontend/src/components/SignupForm.vue` — Establish session directly from `signup()` without redundant `login()`.
- `frontend/src/pages/LoadingPage.vue` — Refresh expiring access JWT on online startup before initial sync.
- `frontend/src/store/syncStore.js` — Refresh before WebSocket connect and on `online`, distinguish transient refresh errors from `401` expiry, handle `"Session revoked"` `1008` closes, export `handleSessionExpired`.
- `frontend/src/store/{addonsStore,imageManagerStore,importExportStore,revisionStore,spacesStore,spaceTransferStore}.js`, `frontend/src/addons/{ai,github,odoo}/store.js`, `frontend/src/components/Editor.vue`, `frontend/src/pages/PrintStylesPage.vue`, `frontend/src/components/phone/ExportSheet.vue` — Migrated authenticated requests to `fetchWithAuth` / `ensureFreshToken` / `authFetch`.
- `frontend/src/pages/SettingsPage.vue`, `frontend/src/pages/PhoneSettingsPage.vue` — Added "Sign out other devices" UI and toast feedback.

### Docs & Specs
- `docs/specs/active/persistent-sessions.md`
- `docs/architecture/auth-and-jwt.md`
- `backend/api-service/AGENTS.md`

## Tests

- **Backend (`./scripts/test-backend.sh`, Node 24 Docker image):** `82 passed | 1 skipped (83)` test files, `1321 passed | 1 skipped (1322)` tests — including `tests/unit/sessions.test.js` (same-millisecond cap eviction, `isSessionActive`), `tests/integration/auth.test.js` (`429` rate limit + spoofed `X-Forwarded-For` resistance), and `tests/integration/websocket.test.js` (`1008 "Session revoked"` on active disconnect and post-revocation handshake reconnect).
- **Frontend (`panino-fe-dev` Node 24 Docker container `npm test`):** `125 passed (125)` test files, `1477 passed (1477)` tests — including expanded `frontend/tests/unit/authStore.test.js` (`panino-recent-searches` + `panino-runtime-*` sign-out cleanup, background timer `401` expiry propagation, and cross-tab `storage` sign-out race).
- **Lint (`npm run lint`):** `eslint .` exited 0 with zero errors or warnings.
- **Browser validation (isolated stack):**
  - Interactive browser QA (`webview_browser`): verified signup → workspace load, desktop `1280×800` Settings "Sign out other devices" button + toast, phone `390×844` Settings "Sign out other devices" row + toast, and Sign out → `#/login` redirect with zero console errors.
  - Headless Chrome (Puppeteer via `panino-api-test` + `panino-fe-dev`): verified silent `POST /refresh` upgrade from expired access JWT, two-device "Sign out other devices" flow (Context B immediately clears `refresh_token` on WebSocket `1008 "Session revoked"` and any reconnect attempt with Context B's still-unexpired 1h JWT is rejected at handshake with `1008 "Session revoked"`), and sign-out clearing `jwt_token`, `refresh_token`, and `panino-recent-searches` with zero page errors.

## Open Items / Notes

- Once deployed to production and verified for 14+ days (after all pre-existing 7-day stateless JWTs have expired), the one-time legacy JWT upgrade branch in `POST /refresh` (`backend/api-service/auth.js`) can be removed and the spec moved from `docs/specs/active/` to `docs/specs/shipped/`.
