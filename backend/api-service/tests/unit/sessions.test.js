// Unit tests for sessions.js
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { getAuthDb } from '../../db.js';
import {
    SESSION_TOKEN_PREFIX,
    DEFAULT_ACCESS_TOKEN_TTL,
    DEFAULT_REFRESH_TTL_DAYS,
    generateRefreshToken,
    looksLikeSessionToken,
    hashSessionToken,
    resolveAccessTokenTtl,
    resolveRefreshTtlDays,
    resolveMaxLifetimeDays,
    computeSessionExpiresAt,
    createSession,
    refreshSession,
    isSessionActive,
    revokeSessionByToken,
    revokeSessionById,
    revokeUserSessions,
    pruneExpiredSessions,
} from '../../sessions.js';
import { setupTestUser, cleanupTestUser } from '../testHelpers.js';

const JWT_SECRET = process.env.JWT_SECRET || 'test-secret-do-not-use-in-production';

describe('sessions pure helpers', () => {
    it('generates valid prefixed refresh tokens and hashes them deterministically', () => {
        const token = generateRefreshToken();
        expect(token.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
        expect(looksLikeSessionToken(token)).toBe(true);
        expect(looksLikeSessionToken('pnr_' + 'a'.repeat(43))).toBe(false);
        expect(looksLikeSessionToken('not-a-token')).toBe(false);

        const hashA = hashSessionToken(token);
        const hashB = hashSessionToken(token);
        expect(hashA).toBe(hashB);
        expect(hashA).toMatch(/^[0-9a-f]{64}$/);
        expect(hashA).not.toBe(token);
    });

    it('resolves env configuration with safe defaults', () => {
        expect(resolveAccessTokenTtl({})).toBe(DEFAULT_ACCESS_TOKEN_TTL);
        expect(resolveAccessTokenTtl({ ACCESS_TOKEN_TTL: '15m' })).toBe('15m');
        expect(resolveRefreshTtlDays({})).toBe(DEFAULT_REFRESH_TTL_DAYS);
        expect(resolveRefreshTtlDays({ SESSION_REFRESH_TTL_DAYS: '365' })).toBe(365);
        expect(resolveRefreshTtlDays({ SESSION_REFRESH_TTL_DAYS: '-5' })).toBe(DEFAULT_REFRESH_TTL_DAYS);
        expect(resolveMaxLifetimeDays({})).toBeNull();
        expect(resolveMaxLifetimeDays({ SESSION_MAX_LIFETIME_DAYS: '730' })).toBe(730);
    });

    it('computes sliding expiry and respects optional absolute cap', () => {
        const created = new Date('2026-01-01T00:00:00.000Z');
        const later = new Date('2026-04-01T00:00:00.000Z');

        const uncapped = computeSessionExpiresAt(later, created, { SESSION_REFRESH_TTL_DAYS: '180' });
        expect(new Date(uncapped).getTime()).toBe(later.getTime() + 180 * 86400 * 1000);

        const capped = computeSessionExpiresAt(later, created, {
            SESSION_REFRESH_TTL_DAYS: '180',
            SESSION_MAX_LIFETIME_DAYS: '120',
        });
        expect(new Date(capped).getTime()).toBe(created.getTime() + 120 * 86400 * 1000);
    });
});

describe('sessions database operations', () => {
    let testUser;

    beforeEach(async () => {
        testUser = await setupTestUser(`sessions-unit-${Date.now()}@example.com`, 'password123');
    });

    afterEach(() => {
        if (testUser) cleanupTestUser(testUser.userId);
    });

    it('creates a session with hashed refresh token and sid-tagged access JWT', () => {
        const user = { id: testUser.userId, name: 'Test User', email: testUser.email };
        const session = createSession(user, { userAgent: 'Mozilla/5.0 TestBrowser' });

        expect(looksLikeSessionToken(session.refreshToken)).toBe(true);
        expect(session.expiresAt).toBeTruthy();

        const decoded = jwt.verify(session.token, JWT_SECRET);
        expect(decoded.user_id).toBe(testUser.userId);
        expect(decoded.sid).toBe(session.sessionId);

        const db = getAuthDb();
        const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(session.sessionId);
        expect(row).toBeDefined();
        expect(row.token_hash).toBe(hashSessionToken(session.refreshToken));
        expect(row.token_hash).not.toBe(session.refreshToken);
        expect(row.user_agent).toBe('Mozilla/5.0 TestBrowser');
        expect(row.revoked_at).toBeNull();
    });

    it('slides expiry forward on refresh and rejects expired or revoked tokens', () => {
        const user = { id: testUser.userId, name: 'Test User', email: testUser.email };
        const t0 = new Date('2026-01-01T00:00:00.000Z');
        const t1 = new Date('2026-03-01T00:00:00.000Z');
        const created = createSession(user, { now: t0 });

        const refreshed = refreshSession(created.refreshToken, { now: t1 });
        expect(refreshed).not.toBeNull();
        expect(refreshed.sessionId).toBe(created.sessionId);
        expect(new Date(refreshed.refreshExpiresAt).getTime()).toBeGreaterThan(
            new Date(created.refreshExpiresAt).getTime(),
        );

        const farFuture = new Date('2027-01-01T00:00:00.000Z');
        expect(refreshSession(created.refreshToken, { now: farFuture })).toBeNull();

        const revoked = revokeSessionByToken(created.refreshToken, { now: t1 });
        expect(revoked).toEqual({ sessionId: created.sessionId, userId: testUser.userId });
        expect(refreshSession(created.refreshToken, { now: t1 })).toBeNull();
    });

    it('evicts oldest sessions when exceeding per-user active cap', () => {
        const user = { id: testUser.userId, name: 'Test User', email: testUser.email };
        const t0 = new Date('2026-01-01T00:00:00.000Z');
        const first = createSession(user, { now: t0, maxActiveSessions: 3 });
        const second = createSession(user, { now: new Date(t0.getTime() + 1000), maxActiveSessions: 3 });
        const third = createSession(user, { now: new Date(t0.getTime() + 2000), maxActiveSessions: 3 });
        const fourth = createSession(user, { now: new Date(t0.getTime() + 3000), maxActiveSessions: 3 });

        expect(refreshSession(first.refreshToken, { now: new Date(t0.getTime() + 4000) })).toBeNull();
        expect(refreshSession(second.refreshToken, { now: new Date(t0.getTime() + 4000) })).not.toBeNull();
        expect(refreshSession(third.refreshToken, { now: new Date(t0.getTime() + 4000) })).not.toBeNull();
        expect(refreshSession(fourth.refreshToken, { now: new Date(t0.getTime() + 4000) })).not.toBeNull();

        // Even when multiple sessions share the exact same millisecond timestamp,
        // the newly created session is never skipped or evicted.
        const sameTick = new Date(t0.getTime() + 10_000);
        const sameTickA = createSession(user, { now: sameTick, maxActiveSessions: 2 });
        const sameTickB = createSession(user, { now: sameTick, maxActiveSessions: 2 });
        const sameTickC = createSession(user, { now: sameTick, maxActiveSessions: 2 });
        expect(isSessionActive(sameTickC.sessionId, testUser.userId, { now: sameTick })).toBe(true);
        const stillActiveCount = [sameTickA, sameTickB, sameTickC]
            .filter((s) => isSessionActive(s.sessionId, testUser.userId, { now: sameTick })).length;
        expect(stillActiveCount).toBe(2);
    });

    it('checks session activity accurately across user, revocation, and expiry', () => {
        const user = { id: testUser.userId, name: 'Test User', email: testUser.email };
        const t0 = new Date('2026-01-01T00:00:00.000Z');
        const created = createSession(user, { now: t0 });

        expect(isSessionActive(created.sessionId, testUser.userId, { now: t0 })).toBe(true);
        expect(isSessionActive(created.sessionId, 'another-user-id', { now: t0 })).toBe(false);
        expect(isSessionActive(created.sessionId, testUser.userId, { now: new Date('2027-01-01T00:00:00.000Z') })).toBe(false);

        revokeSessionById(created.sessionId, testUser.userId, { now: t0 });
        expect(isSessionActive(created.sessionId, testUser.userId, { now: t0 })).toBe(false);
    });

    it('revokes sessions by ID, revokes all except current, and prunes old rows', () => {
        const user = { id: testUser.userId, name: 'Test User', email: testUser.email };
        const t0 = new Date('2026-01-01T00:00:00.000Z');
        const s1 = createSession(user, { now: t0 });
        const s2 = createSession(user, { now: t0 });
        const s3 = createSession(user, { now: t0 });

        expect(revokeSessionById(s1.sessionId, testUser.userId, { now: t0 })).toBe(true);
        expect(revokeSessionById(s1.sessionId, testUser.userId, { now: t0 })).toBe(false);

        const revokedOthers = revokeUserSessions(testUser.userId, { exceptSessionId: s2.sessionId, now: t0 });
        expect(revokedOthers).toBe(1);
        expect(refreshSession(s2.refreshToken, { now: t0 })).not.toBeNull();
        expect(refreshSession(s3.refreshToken, { now: t0 })).toBeNull();

        // Still within 7-day retention
        expect(pruneExpiredSessions({ now: new Date('2026-01-05T00:00:00.000Z') })).toBe(0);
        // Past 7-day retention: s1 and s3 should be deleted, active s2 kept
        const pruned = pruneExpiredSessions({ now: new Date('2026-01-10T00:00:00.000Z') });
        expect(pruned).toBe(2);

        const remaining = getAuthDb().prepare('SELECT id FROM sessions WHERE user_id = ?').all(testUser.userId);
        expect(remaining.map((r) => r.id)).toEqual([s2.sessionId]);
    });
});
