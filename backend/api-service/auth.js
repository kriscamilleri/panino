// /backend/api-service/auth.js
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
    deleteDb,
    getAuthDb,
    getSpacesDb,
    getUserDbSizeBytes,
    isDatabaseBusyError,
    respondDatabaseBusy,
} from './db.js';
import { deleteSpaceUploads, resolveDatabaseUploadRoot } from './spaceStorage.js';
import {
    createSession,
    refreshSession,
    revokeSessionById,
    revokeSessionByToken,
    revokeUserSessions,
} from './sessions.js';
import { closeCollabSpaceSessions, disconnectRevokedSessions, revokeSpaceSubscribers } from './websocket.js';

export const authRoutes = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-for-dev';

const REFRESH_RATE_LIMIT = 60;
const REFRESH_RATE_WINDOW_MS = 60 * 1000;
const refreshRateHits = new Map();

export const DESKTOP_HANDOFF_TTL_MS = 60 * 1000;
const MAX_DESKTOP_HANDOFFS = 1000;
const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
const desktopHandoffs = new Map();

/** Test hook: clear in-memory refresh rate-limit counters. */
export function resetRefreshRateLimiter() {
    refreshRateHits.clear();
}

/** Test hook: clear in-memory desktop PKCE handoff handles. */
export function resetDesktopHandoffs() {
    desktopHandoffs.clear();
}

function pruneExpiredDesktopHandoffs(now = Date.now()) {
    for (const [handle, entry] of desktopHandoffs) {
        if (entry.expiresAtMs <= now) {
            desktopHandoffs.delete(handle);
        }
    }
}

function getClientIp(req) {
    const real = req.headers?.['x-real-ip'];
    if (typeof real === 'string' && real.trim() && real.length < 64) {
        return real.trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkRefreshRateLimit(req, res) {
    const key = getClientIp(req);
    const now = Date.now();
    const cutoff = now - REFRESH_RATE_WINDOW_MS;
    const recent = (refreshRateHits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= REFRESH_RATE_LIMIT) {
        const retryAfter = Math.max(1, Math.ceil((recent[0] + REFRESH_RATE_WINDOW_MS - now) / 1000));
        res.setHeader('Retry-After', String(retryAfter));
        res.status(429).json({ error: 'Too many refresh requests. Try again shortly.', code: 'RATE_LIMITED' });
        return false;
    }
    recent.push(now);
    refreshRateHits.set(key, recent);
    if (refreshRateHits.size > 10_000) {
        for (const [entryKey, timestamps] of refreshRateHits) {
            if (timestamps.every((ts) => ts <= cutoff)) refreshRateHits.delete(entryKey);
        }
    }
    return true;
}

function setNoStoreHeaders(res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
}

function extractBearerToken(req) {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return authHeader.split(' ')[1] || '';
    }
    return '';
}

// Middleware to authenticate JWT
export const authenticateToken = (req, res, next) => {
    let token = extractBearerToken(req);

    if (!token && req.query.token) {
        // Fallback for requests that cannot set headers (e.g., <img> src)
        token = req.query.token;
    }

    if (!token) {
        return res.status(401).json({ error: 'Unauthorized: No token provided', code: 'NO_TOKEN' });
    }

    jwt.verify(token, JWT_SECRET, (err, payload) => {
        if (err) {
            console.error('JWT verification failed:', err.message);
            const expired = err.name === 'TokenExpiredError';
            return res.status(401).json({
                error: expired ? 'Unauthorized: Token expired' : 'Unauthorized: Invalid token',
                code: expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
            });
        }
        req.user = {
            user_id: payload.user_id,
            sid: typeof payload.sid === 'string' ? payload.sid : null,
        };
        next();
    });
};

// POST /login
authRoutes.post('/login', (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
        const db = getAuthDb();
        const user = db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?').get(email);

        if (!user || !bcrypt.compareSync(password, user.password_hash)) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const session = createSession(user, { userAgent: req.headers['user-agent'] });
        setNoStoreHeaders(res);
        res.json({
            token: session.token,
            refreshToken: session.refreshToken,
            expiresAt: session.expiresAt,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
            },
        });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /refresh - Exchange refresh token (or one-time legacy 7d JWT) for a fresh access JWT
authRoutes.post('/refresh', (req, res) => {
    setNoStoreHeaders(res);
    if (!checkRefreshRateLimit(req, res)) return undefined;

    const rawRefreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
    const bearerToken = extractBearerToken(req);

    try {
        if (rawRefreshToken) {
            const refreshed = refreshSession(rawRefreshToken);
            if (!refreshed) {
                return res.status(401).json({ error: 'Session expired', code: 'SESSION_EXPIRED' });
            }
            return res.json({
                token: refreshed.token,
                expiresAt: refreshed.expiresAt,
                user_id: refreshed.user.id,
            });
        }

        if (bearerToken) {
            // One-time migration path for already-signed-in browsers holding a
            // legacy stateless 7-day JWT (which has no `sid` claim).
            let payload;
            try {
                payload = jwt.verify(bearerToken, JWT_SECRET);
            } catch {
                return res.status(401).json({ error: 'Session expired', code: 'SESSION_EXPIRED' });
            }
            if (payload.sid || !payload.user_id) {
                return res.status(401).json({ error: 'Session expired', code: 'SESSION_EXPIRED' });
            }

            const db = getAuthDb();
            const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(payload.user_id);
            if (!user) {
                return res.status(401).json({ error: 'Session expired', code: 'SESSION_EXPIRED' });
            }

            const session = createSession(user, { userAgent: req.headers['user-agent'] });
            return res.json({
                token: session.token,
                refreshToken: session.refreshToken,
                expiresAt: session.expiresAt,
                user_id: user.id,
            });
        }

        return res.status(401).json({ error: 'Unauthorized: No token provided', code: 'NO_TOKEN' });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Token refresh error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /auth/desktop-handoff - Park a 60s single-use PKCE handoff handle for Panino Desktop
authRoutes.post('/auth/desktop-handoff', authenticateToken, (req, res) => {
    const codeChallenge = typeof req.body?.codeChallenge === 'string' ? req.body.codeChallenge : '';
    const state = typeof req.body?.state === 'string' ? req.body.state : '';

    if (!PKCE_CHALLENGE_PATTERN.test(codeChallenge) || state.trim().length < 1 || state.length > 256) {
        return res.status(400).json({ error: 'Invalid codeChallenge or state', code: 'INVALID_REQUEST' });
    }

    const now = Date.now();
    pruneExpiredDesktopHandoffs(now);

    if (desktopHandoffs.size >= MAX_DESKTOP_HANDOFFS) {
        return res.status(503).json({ error: 'Too many pending desktop sign-ins. Try again shortly.', code: 'HANDOFF_CAPACITY' });
    }

    const handle = crypto.randomBytes(32).toString('base64url');
    const expiresAtMs = now + DESKTOP_HANDOFF_TTL_MS;
    const expiresAt = new Date(expiresAtMs).toISOString();

    desktopHandoffs.set(handle, {
        userId: req.user.user_id,
        codeChallenge,
        state,
        expiresAtMs,
    });

    setNoStoreHeaders(res);
    return res.status(201).json({ handle, expiresAt });
});

// POST /auth/desktop-complete - Exchange a single-use desktop handoff handle + PKCE verifier for a persistent session
authRoutes.post('/auth/desktop-complete', (req, res) => {
    setNoStoreHeaders(res);
    if (!checkRefreshRateLimit(req, res)) return undefined;

    const handle = typeof req.body?.handle === 'string' ? req.body.handle : '';
    const codeVerifier = typeof req.body?.codeVerifier === 'string' ? req.body.codeVerifier : '';

    if (!handle.trim() || handle.length > 256 || !PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
        return res.status(400).json({ error: 'Invalid desktop handoff parameters', code: 'INVALID_REQUEST' });
    }

    const now = Date.now();
    pruneExpiredDesktopHandoffs(now);

    // Consume atomically so even a failed verifier attempt cannot brute-force the same handle.
    const entry = desktopHandoffs.get(handle);
    if (entry) {
        desktopHandoffs.delete(handle);
    }

    if (!entry || entry.expiresAtMs <= now) {
        return res.status(401).json({
            error: 'Invalid or expired desktop handoff',
            code: 'INVALID_HANDOFF',
        });
    }

    const computedChallenge = crypto
        .createHash('sha256')
        .update(codeVerifier, 'ascii')
        .digest('base64url');
    const expectedBuf = Buffer.from(entry.codeChallenge, 'utf8');
    const computedBuf = Buffer.from(computedChallenge, 'utf8');
    const matches = expectedBuf.length === computedBuf.length
        && crypto.timingSafeEqual(expectedBuf, computedBuf);

    if (!matches) {
        return res.status(401).json({
            error: 'Invalid or expired desktop handoff',
            code: 'INVALID_HANDOFF',
        });
    }

    try {
        const db = getAuthDb();
        const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(entry.userId);
        if (!user) {
            return res.status(401).json({
                error: 'Invalid or expired desktop handoff',
                code: 'INVALID_HANDOFF',
            });
        }

        const session = createSession(user, { userAgent: req.headers['user-agent'] });
        return res.status(200).json({
            token: session.token,
            refreshToken: session.refreshToken,
            expiresAt: session.expiresAt,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
            },
        });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Desktop handoff completion error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /logout - Revoke the current device session (idempotent)
authRoutes.post('/logout', (req, res) => {
    const rawRefreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
    const bearerToken = extractBearerToken(req);

    try {
        if (rawRefreshToken) {
            const revoked = revokeSessionByToken(rawRefreshToken);
            if (revoked) {
                disconnectRevokedSessions(req.clients, revoked.userId, { sessionId: revoked.sessionId });
            }
            return res.json({ ok: true });
        }

        if (bearerToken) {
            try {
                const payload = jwt.verify(bearerToken, JWT_SECRET);
                if (payload?.user_id && typeof payload.sid === 'string') {
                    revokeSessionById(payload.sid, payload.user_id);
                    disconnectRevokedSessions(req.clients, payload.user_id, { sessionId: payload.sid });
                }
            } catch {
                // Logout is idempotent even when the access JWT is expired or malformed.
            }
        }

        return res.json({ ok: true });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Logout error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /logout-all - Revoke all active sessions (or all other devices when keepCurrent is true)
authRoutes.post('/logout-all', authenticateToken, (req, res) => {
    const keepCurrent = req.body?.keepCurrent === true;
    const exceptSessionId = keepCurrent ? req.user.sid : null;

    try {
        const revokedCount = revokeUserSessions(req.user.user_id, { exceptSessionId });
        disconnectRevokedSessions(req.clients, req.user.user_id, { exceptSessionId });
        return res.json({ revokedCount });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Logout all error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /me - Get current user's profile
authRoutes.get('/me', authenticateToken, (req, res) => {
    try {
        const db = getAuthDb();
        const user = db.prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').get(req.user.user_id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        res.json({
            ...user,
            database_size_bytes: getUserDbSizeBytes(req.user.user_id),
        });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Get me error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /me/password - Update current user's password and revoke other sessions
authRoutes.post('/me/password', authenticateToken, (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.user_id;

    if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Current and new passwords are required.' });
    }

    if (newPassword.length < 6) {
        return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    try {
        const db = getAuthDb();
        const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);

        if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
            return res.status(401).json({ error: 'Incorrect current password.' });
        }

        const newPasswordHash = bcrypt.hashSync(newPassword, 10);
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newPasswordHash, userId);

        const exceptSessionId = req.user.sid || null;
        revokeUserSessions(userId, { exceptSessionId });
        disconnectRevokedSessions(req.clients, userId, { exceptSessionId });

        res.json({ message: 'Password updated successfully.' });
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Password update error:', error);
        res.status(500).json({ error: 'Internal server error.' });
    }
});

// DELETE /me - Permanently delete the authenticated user's account (App Store Guideline 5.1.1(v))
authRoutes.delete('/me', authenticateToken, (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const userId = req.user.user_id;

    if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to delete your account.' });
    }

    try {
        const authDb = getAuthDb();
        const user = authDb.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId);
        if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
            return res.status(401).json({ error: 'Incorrect current password.' });
        }

        // Refuse if the user owns any active Shared Space that has other members.
        const spacesDb = getSpacesDb();
        const ownedSpaces = spacesDb.prepare(`
            SELECT s.id, s.name,
                   (SELECT COUNT(*) FROM space_members sm WHERE sm.space_id = s.id) AS member_count
            FROM spaces s
            WHERE s.owner_user_id = ? AND s.status = 'active'
        `).all(userId);

        const sharedOwnedSpaces = ownedSpaces.filter((s) => Number(s.member_count) > 1);
        if (sharedOwnedSpaces.length > 0) {
            return res.status(409).json({
                error: 'Transfer ownership or delete Shared Spaces with other members before deleting your account.',
                code: 'OWNED_SPACES_EXIST',
                spaces: sharedOwnedSpaces.map((s) => ({ id: s.id, name: s.name })),
            });
        }

        // Remove memberships and clean up solo-owned spaces.
        const soloSpaceIds = ownedSpaces.map((s) => s.id);
        const memberSpaces = spacesDb.prepare('SELECT space_id FROM space_members WHERE user_id = ?').all(userId);
        spacesDb.transaction(() => {
            spacesDb.prepare('DELETE FROM space_members WHERE user_id = ?').run(userId);
            spacesDb.prepare('DELETE FROM space_user_versions WHERE user_id = ?').run(userId);
            spacesDb.prepare('DELETE FROM space_transfers WHERE actor_user_id = ?').run(userId);
            for (const spaceId of soloSpaceIds) {
                spacesDb.prepare('DELETE FROM space_invites WHERE space_id = ?').run(spaceId);
                spacesDb.prepare('DELETE FROM space_members WHERE space_id = ?').run(spaceId);
                spacesDb.prepare('DELETE FROM spaces WHERE id = ?').run(spaceId);
            }
        })();

        for (const row of memberSpaces) {
            revokeSpaceSubscribers(req.clients, `space:${row.space_id}`, [userId]);
        }
        for (const spaceId of soloSpaceIds) {
            closeCollabSpaceSessions(req.clients, `space:${spaceId}`);
            deleteDb(`space:${spaceId}`);
            deleteSpaceUploads(spaceId);
        }

        // Revoke all sessions, disconnect sockets, and delete auth rows.
        revokeUserSessions(userId);
        disconnectRevokedSessions(req.clients, userId);

        authDb.transaction(() => {
            const auxTables = authDb.prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'users' AND name NOT LIKE 'sqlite_%'",
            ).all();
            for (const { name } of auxTables) {
                if (!/^[a-zA-Z0-9_]+$/.test(name)) continue;
                const cols = authDb.prepare(`PRAGMA table_info("${name}")`).all();
                if (cols.some((c) => c.name === 'user_id')) {
                    authDb.prepare(`DELETE FROM "${name}" WHERE user_id = ?`).run(userId);
                }
            }
            authDb.prepare('DELETE FROM users WHERE id = ?').run(userId);
        })();

        // Delete personal SQLite DB and uploaded files.
        const personalDbKey = `user:${userId}`;
        deleteDb(personalDbKey);
        const uploadRoot = resolveDatabaseUploadRoot(personalDbKey);
        if (uploadRoot && fs.existsSync(uploadRoot)) {
            fs.rmSync(uploadRoot, { recursive: true, force: true });
        }

        return res.status(204).end();
    } catch (error) {
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Delete account error:', error);
        return res.status(500).json({ error: 'Internal server error.' });
    }
});
