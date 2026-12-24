// /backend/api-service/sessions.js
// Persistent device sessions: short-lived stateless access JWTs backed by
// long-lived, sliding, revocable opaque refresh tokens stored hashed in `_users.db`.
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { getAuthDb } from './db.js';

export const SESSION_TOKEN_PREFIX = 'pns_';
export const SESSION_TOKEN_PATTERN = /^pns_[A-Za-z0-9_-]{43}$/;
export const DEFAULT_ACCESS_TOKEN_TTL = '1h';
export const DEFAULT_REFRESH_TTL_DAYS = 180;
export const MAX_ACTIVE_SESSIONS = 25;
export const PRUNE_RETENTION_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-for-dev';

/** Resolve access JWT `expiresIn` from env (default `'1h'`). */
export function resolveAccessTokenTtl(env = process.env) {
    const raw = typeof env.ACCESS_TOKEN_TTL === 'string' ? env.ACCESS_TOKEN_TTL.trim() : '';
    return raw || DEFAULT_ACCESS_TOKEN_TTL;
}

/** Resolve sliding refresh token TTL in days from env (default `180`). */
export function resolveRefreshTtlDays(env = process.env) {
    const parsed = Number(env.SESSION_REFRESH_TTL_DAYS);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_REFRESH_TTL_DAYS;
}

/** Resolve optional absolute session cap in days (`null` = unlimited). */
export function resolveMaxLifetimeDays(env = process.env) {
    if (env.SESSION_MAX_LIFETIME_DAYS === undefined || env.SESSION_MAX_LIFETIME_DAYS === '') {
        return null;
    }
    const parsed = Number(env.SESSION_MAX_LIFETIME_DAYS);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Generate a cryptographically random 256-bit refresh token (`pns_…`). */
export function generateRefreshToken() {
    return `${SESSION_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
}

/** Check whether a value has the shape of a Panino session refresh token. */
export function looksLikeSessionToken(value) {
    return typeof value === 'string' && SESSION_TOKEN_PATTERN.test(value);
}

/** SHA-256 hex digest used to store and look up refresh tokens. */
export function hashSessionToken(token) {
    return crypto.createHash('sha256').update(String(token)).digest('hex');
}

/** Compute the sliding expiry ISO timestamp, respecting any optional absolute cap. */
export function computeSessionExpiresAt(now, createdAt, env = process.env) {
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    const createdMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
    const slidingMs = nowMs + resolveRefreshTtlDays(env) * DAY_MS;
    const maxDays = resolveMaxLifetimeDays(env);
    if (maxDays === null) {
        return new Date(slidingMs).toISOString();
    }
    const absoluteCapMs = createdMs + maxDays * DAY_MS;
    return new Date(Math.min(slidingMs, absoluteCapMs)).toISOString();
}

/** Sanitize User-Agent string for storage. */
export function normalizeUserAgent(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim().slice(0, 200);
    return trimmed || null;
}

/** Sign a short-lived access JWT for a user and optional session id. */
export function signAccessToken(
    user,
    {
        sessionId = null,
        secret = JWT_SECRET,
        expiresIn = resolveAccessTokenTtl(),
    } = {},
) {
    const payload = {
        user_id: user.id,
        sub: user.id,
        name: user.name,
        email: user.email,
    };
    if (sessionId) {
        payload.sid = sessionId;
    }
    const token = jwt.sign(payload, secret, { expiresIn });
    const decoded = jwt.decode(token);
    const expiresAt = decoded && typeof decoded.exp === 'number'
        ? new Date(decoded.exp * 1000).toISOString()
        : null;
    return { token, expiresAt };
}

/**
 * Create a new persistent session for `user` and enforce the per-user active
 * session cap by revoking the oldest least-recently-used sessions beyond the cap.
 */
export function createSession(
    user,
    {
        userAgent = null,
        now = new Date(),
        secret = JWT_SECRET,
        env = process.env,
        maxActiveSessions = MAX_ACTIVE_SESSIONS,
    } = {},
) {
    const db = getAuthDb();
    const sessionId = uuidv4();
    const refreshToken = generateRefreshToken();
    const tokenHash = hashSessionToken(refreshToken);
    const nowIso = now.toISOString();
    const expiresAt = computeSessionExpiresAt(now, now, env);
    const normalizedUa = normalizeUserAgent(userAgent);

    const writeSession = db.transaction(() => {
        db.prepare(`
            INSERT INTO sessions (id, user_id, token_hash, created_at, last_used_at, expires_at, revoked_at, user_agent)
            VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
        `).run(sessionId, user.id, tokenHash, nowIso, nowIso, expiresAt, normalizedUa);

        const others = db.prepare(`
            SELECT id
              FROM sessions
             WHERE user_id = ?
               AND id != ?
               AND revoked_at IS NULL
               AND expires_at > ?
             ORDER BY last_used_at ASC, created_at ASC, id ASC
        `).all(user.id, sessionId, nowIso);

        const keepOthers = Math.max(0, maxActiveSessions - 1);
        const overflow = others.length - keepOthers;
        if (overflow > 0) {
            const revokeStmt = db.prepare(
                'UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
            );
            for (let i = 0; i < overflow; i += 1) {
                revokeStmt.run(nowIso, others[i].id);
            }
        }
    });

    writeSession();

    const { token, expiresAt: accessExpiresAt } = signAccessToken(user, {
        sessionId,
        secret,
        expiresIn: resolveAccessTokenTtl(env),
    });

    return {
        sessionId,
        token,
        refreshToken,
        expiresAt: accessExpiresAt,
        refreshExpiresAt: expiresAt,
    };
}

/**
 * Validate a refresh token, slide its expiration forward, and issue a fresh
 * short-lived access JWT. Returns `null` if invalid, revoked, or expired.
 */
export function refreshSession(
    refreshToken,
    {
        now = new Date(),
        secret = JWT_SECRET,
        env = process.env,
    } = {},
) {
    if (!looksLikeSessionToken(refreshToken)) return null;

    const db = getAuthDb();
    const tokenHash = hashSessionToken(refreshToken);
    const nowIso = now.toISOString();

    const row = db.prepare(`
        SELECT s.id AS session_id,
               s.user_id,
               s.created_at,
               s.expires_at,
               s.revoked_at,
               u.id AS existing_user_id,
               u.name,
               u.email
          FROM sessions s
          LEFT JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?
    `).get(tokenHash);

    if (!row || !row.existing_user_id || row.revoked_at || row.expires_at <= nowIso) {
        return null;
    }

    const nextExpiresAt = computeSessionExpiresAt(now, row.created_at, env);
    if (nextExpiresAt <= nowIso) {
        return null;
    }

    const updated = db.prepare(`
        UPDATE sessions
           SET last_used_at = ?,
               expires_at = ?
         WHERE id = ?
           AND revoked_at IS NULL
           AND expires_at > ?
    `).run(nowIso, nextExpiresAt, row.session_id, nowIso);

    if (updated.changes === 0) {
        return null;
    }

    const user = { id: row.user_id, name: row.name, email: row.email };
    const { token, expiresAt } = signAccessToken(user, {
        sessionId: row.session_id,
        secret,
        expiresIn: resolveAccessTokenTtl(env),
    });

    return {
        sessionId: row.session_id,
        user,
        token,
        expiresAt,
        refreshExpiresAt: nextExpiresAt,
    };
}

/** Check whether a session ID is currently active (unrevoked and unexpired) for `userId`. */
export function isSessionActive(sessionId, userId, { now = new Date() } = {}) {
    if (!sessionId || !userId) return false;
    const db = getAuthDb();
    const row = db.prepare(`
        SELECT 1
          FROM sessions
         WHERE id = ?
           AND user_id = ?
           AND revoked_at IS NULL
           AND expires_at > ?
    `).get(sessionId, userId, now.toISOString());
    return Boolean(row);
}

/** Revoke a single session by raw refresh token. Returns `{ sessionId, userId }` or `null`. */
export function revokeSessionByToken(refreshToken, { now = new Date() } = {}) {
    if (!looksLikeSessionToken(refreshToken)) return null;

    const db = getAuthDb();
    const tokenHash = hashSessionToken(refreshToken);
    const row = db.prepare('SELECT id, user_id, revoked_at FROM sessions WHERE token_hash = ?').get(tokenHash);
    if (!row) return null;

    if (!row.revoked_at) {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
            .run(now.toISOString(), row.id);
    }

    return { sessionId: row.id, userId: row.user_id };
}

/** Revoke a single session by session ID scoped to `userId`. */
export function revokeSessionById(sessionId, userId, { now = new Date() } = {}) {
    if (!sessionId || !userId) return false;
    const db = getAuthDb();
    const result = db.prepare(`
        UPDATE sessions
           SET revoked_at = ?
         WHERE id = ?
           AND user_id = ?
           AND revoked_at IS NULL
    `).run(now.toISOString(), sessionId, userId);
    return result.changes > 0;
}

/**
 * Revoke all active sessions for `userId`, optionally preserving `exceptSessionId`.
 * Returns the number of newly revoked sessions.
 */
export function revokeUserSessions(userId, { exceptSessionId = null, now = new Date() } = {}) {
    if (!userId) return 0;
    const db = getAuthDb();
    const nowIso = now.toISOString();

    if (exceptSessionId) {
        const result = db.prepare(`
            UPDATE sessions
               SET revoked_at = ?
             WHERE user_id = ?
               AND id != ?
               AND revoked_at IS NULL
        `).run(nowIso, userId, exceptSessionId);
        return result.changes;
    }

    const result = db.prepare(`
        UPDATE sessions
           SET revoked_at = ?
         WHERE user_id = ?
           AND revoked_at IS NULL
    `).run(nowIso, userId);
    return result.changes;
}

/** Remove sessions that have been expired or revoked for longer than `retentionDays`. */
export function pruneExpiredSessions({ now = new Date(), retentionDays = PRUNE_RETENTION_DAYS } = {}) {
    const db = getAuthDb();
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS).toISOString();
    const result = db.prepare(`
        DELETE FROM sessions
         WHERE expires_at < ?
            OR (revoked_at IS NOT NULL AND revoked_at < ?)
    `).run(cutoff, cutoff);
    return result.changes;
}

const INITIAL_PRUNE_DELAY_MS = 60 * 1000;

/** Daily background sweep (plus delayed startup pass) to prune old expired/revoked sessions from `_users.db`. */
export function startSessionMaintenanceJob() {
    const runPrune = () => {
        try {
            pruneExpiredSessions();
        } catch (error) {
            console.error('[sessions] Failed to prune expired sessions:', error?.code || 'unknown');
        }
    };
    const initialTimer = setTimeout(runPrune, INITIAL_PRUNE_DELAY_MS);
    if (typeof initialTimer.unref === 'function') initialTimer.unref();

    const interval = setInterval(runPrune, DAY_MS);
    if (typeof interval.unref === 'function') interval.unref();
    return interval;
}
