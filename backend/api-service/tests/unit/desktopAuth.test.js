import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockNodeFetch = vi.fn();

vi.mock('node-fetch', () => ({
    default: (...args) => mockNodeFetch(...args),
}));

vi.mock('../../websocket.js', () => ({
    closeCollabSpaceSessions: vi.fn(),
    disconnectRevokedSessions: vi.fn(),
    revokeSpaceSubscribers: vi.fn(),
}));

import { initDb, getAuthDb, deleteTestDb } from '../../db.js';
import { signupRoutes } from '../../signup.js';
import { authRoutes, DESKTOP_HANDOFF_TTL_MS, resetDesktopHandoffs, resetRefreshRateLimiter } from '../../auth.js';
import { SESSION_TOKEN_PREFIX } from '../../sessions.js';

function createPkcePair() {
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
    return { codeVerifier, codeChallenge };
}

describe('Desktop auth routes (unit router with real SQLite)', () => {
    let app;
    let userId;
    let userEmail;
    let accessToken;
    let savedTurnstileSecret;

    beforeAll(() => {
        savedTurnstileSecret = process.env.TURNSTILE_SECRET_KEY;
        initDb();
        app = express();
        app.use(express.json());
        app.use(signupRoutes);
        app.use(authRoutes);
    });

    beforeEach(async () => {
        resetDesktopHandoffs();
        resetRefreshRateLimiter();
        userId = uuidv4();
        userEmail = `desktop-unit-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`;
        const hash = bcrypt.hashSync('password123', 10);
        getAuthDb().prepare(
            "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, datetime('now'))",
        ).run(userId, 'Desktop Unit User', userEmail, hash);

        const login = await request(app)
            .post('/login')
            .send({ email: userEmail, password: 'password123' })
            .expect(200);
        accessToken = login.body.token;
    });

    afterEach(() => {
        vi.useRealTimers();
        resetDesktopHandoffs();
        if (savedTurnstileSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
        else process.env.TURNSTILE_SECRET_KEY = savedTurnstileSecret;
        getAuthDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
        getAuthDb().prepare('DELETE FROM users WHERE id = ?').run(userId);
        deleteTestDb(userId);
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it('GET /auth/config dynamically reports turnstileRequired false and true', async () => {
        delete process.env.TURNSTILE_SECRET_KEY;
        const offRes = await request(app).get('/auth/config').expect(200);
        expect(offRes.body).toEqual({ turnstileRequired: false });
        expect(offRes.headers['cache-control']).toBe('no-store');

        process.env.TURNSTILE_SECRET_KEY = 'secret-key-for-test';
        const onRes = await request(app).get('/auth/config').expect(200);
        expect(onRes.body).toEqual({ turnstileRequired: true });
    });

    it('POST /signup reads TURNSTILE_SECRET_KEY dynamically at request time', async () => {
        process.env.TURNSTILE_SECRET_KEY = 'secret-key-for-test';
        mockNodeFetch.mockResolvedValueOnce({
            json: async () => ({ success: false }),
        });

        const failedRes = await request(app)
            .post('/signup')
            .send({
                name: 'Blocked User',
                email: `turnstile-blocked-${Date.now()}@example.test`,
                password: 'password123',
                'cf-turnstile-response': 'bad-token',
            });
        expect(failedRes.status).toBe(400);
        expect(failedRes.body.error).toBe('Captcha verification failed');
        expect(mockNodeFetch).toHaveBeenCalledTimes(1);
    });

    it('completes PKCE S256 desktop handoff and issues a valid persistent session', async () => {
        const { codeVerifier, codeChallenge } = createPkcePair();

        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'state-ok' })
            .expect(201);

        expect(handoff.headers['cache-control']).toBe('no-store');
        expect(handoff.body.handle).toMatch(/^[A-Za-z0-9_-]{32,}$/);

        const completed = await request(app)
            .post('/auth/desktop-complete')
            .set('User-Agent', 'PaninoDesktop/0.1')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(200);

        expect(completed.headers['cache-control']).toBe('no-store');
        expect(completed.headers.pragma).toBe('no-cache');
        expect(completed.body.refreshToken.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
        expect(completed.body.user).toEqual({
            id: userId,
            name: 'Desktop Unit User',
            email: userEmail,
        });

        await request(app)
            .get('/me')
            .set('Authorization', `Bearer ${completed.body.token}`)
            .expect(200);
    });

    it('rejects replay after completion and consumes handle on wrong verifier', async () => {
        const pairA = createPkcePair();
        const handoffA = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge: pairA.codeChallenge, state: 's1' })
            .expect(201);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoffA.body.handle, codeVerifier: pairA.codeVerifier })
            .expect(200);

        const replay = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoffA.body.handle, codeVerifier: pairA.codeVerifier })
            .expect(401);
        expect(replay.body.code).toBe('INVALID_HANDOFF');

        const pairB = createPkcePair();
        const wrongPair = createPkcePair();
        const handoffB = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge: pairB.codeChallenge, state: 's2' })
            .expect(201);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoffB.body.handle, codeVerifier: wrongPair.codeVerifier })
            .expect(401);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoffB.body.handle, codeVerifier: pairB.codeVerifier })
            .expect(401);
    });

    it('rejects expired handles, unauthenticated handoffs, and malformed inputs', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));

        const { codeVerifier, codeChallenge } = createPkcePair();
        await request(app)
            .post('/auth/desktop-handoff')
            .send({ codeChallenge, state: 'unauth' })
            .expect(401);

        await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge: 'bad', state: 's' })
            .expect(400);

        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'ttl' })
            .expect(201);

        vi.advanceTimersByTime(DESKTOP_HANDOFF_TTL_MS + 1000);
        const expired = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(401);
        expect(expired.body.code).toBe('INVALID_HANDOFF');

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: 'valid-handle', codeVerifier: 'too-short' })
            .expect(400);
    });
});
