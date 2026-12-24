# Authentication and JWT

Authentication is implemented in `backend/api-service/auth.js`,
`backend/api-service/sessions.js`, and `backend/api-service/passwordReset.js`.

Login and signup create a persistent device session in `_users.db` (`sessions` table) and issue
two tokens:

1. **Short-lived access JWT** (default `1h`, configurable via `ACCESS_TOKEN_TTL`) containing
   `{ user_id, sub, name, email, sid }`. `authenticateToken` verifies the JWT statelessly (no
   `_users.db` query) and sets `req.user = { user_id, sid }`, returning `401` with `code`
   (`NO_TOKEN`, `TOKEN_EXPIRED`, `INVALID_TOKEN`) on failure. Routes must authorize from
   `req.user.user_id`, never from a request-body user ID.
2. **Long-lived sliding refresh token** (`pns_…`, default `180d` sliding via
   `SESSION_REFRESH_TTL_DAYS`, optional absolute cap via `SESSION_MAX_LIFETIME_DAYS`) stored on
   the server only as a SHA-256 hex digest (`sessions.token_hash`). Active devices stay signed in
   indefinitely as `POST /refresh` slides `expires_at` forward and mints a fresh access JWT.

Revocation is immediate for refresh tokens and WebSockets (both open connections and new
WebSocket handshakes carrying a revoked `sid`):
- `POST /logout` revokes the current session and closes its WebSockets (`1008`, `"Session revoked"`).
- `POST /logout-all` revokes all active sessions for the user (or all *other* devices when
  `keepCurrent: true`, used by Account Settings).
- `POST /me/password` revokes all other sessions while keeping the caller's `sid` active.
- `POST /reset-password` revokes all sessions for the account.

The frontend stores `jwt_token` and `refresh_token` in `localStorage`, refreshes proactively
before expiry (and on startup, `visibilitychange`, and `online` with cross-tab coordination via
Web Locks and `storage` events), and retries once on `401` through `authStore.authFetch`.
Offline devices stay signed in with an expired access JWT without resetting local SQLite
databases and resume syncing once online. WebSocket clients pass `?token=<access-jwt>&siteId=…`
at handshake, and internal `<img>` tags append `?token=<access-jwt>` — the long-lived refresh
token never appears in URLs.

An account's email address is unverified until its holder proves they receive mail there, by
"verify my email" (`emailVerification.js`) or a completed password reset. Nothing but shared-space
invitations depends on it; the rules and the reason confirming needs the account's own session are
in [`data-model.md`](data-model.md) under the authentication database.

The AI agents add-on adds separate credentials: personal API keys (`pnk_…`) and OAuth access
tokens for connected apps (`pna_…`). Only the add-on's REST and MCP endpoints accept them
(access tokens: MCP only), no session route does, and those endpoints accept no JWT. Panino is
also the OAuth authorization server for MCP clients. See [`public-api.md`](public-api.md).

This is a pointer rather than a full protocol reference. For route conventions and security
rules, see `backend/api-service/AGENTS.md` and the authentication modules.
