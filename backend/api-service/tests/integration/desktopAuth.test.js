import crypto from 'crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createTestApp, setupTestUser, cleanupTestUser } from '../testHelpers.js';
import { DESKTOP_HANDOFF_TTL_MS, resetDesktopHandoffs, resetRefreshRateLimiter } from '../../auth.js';
import { SESSION_TOKEN_PREFIX } from '../../sessions.js';

function createPkcePair() {
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
    return { codeVerifier, codeChallenge };
}

describe('GET /auth/config', () => {
    let app;
    let server;
    let savedTurnstileSecret;

    beforeAll(() => {
        savedTurnstileSecret = process.env.TURNSTILE_SECRET_KEY;
        ({ app, server } = createTestApp());
    });

    afterEach(() => {
        if (savedTurnstileSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
        else process.env.TURNSTILE_SECRET_KEY = savedTurnstileSecret;
    });

    afterAll(() => new Promise((resolve) => server.close(resolve)));

    it('reports turnstileRequired: false when TURNSTILE_SECRET_KEY is unset', async () => {
        delete process.env.TURNSTILE_SECRET_KEY;
        const res = await request(app).get('/auth/config');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ turnstileRequired: false });
        expect(res.headers['cache-control']).toBe('no-store');
    });

    it('reports turnstileRequired: true when TURNSTILE_SECRET_KEY is set', async () => {
        process.env.TURNSTILE_SECRET_KEY = 'turnstile-test-secret';
        const res = await request(app).get('/auth/config');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ turnstileRequired: true });
    });
});

describe('Desktop PKCE handoff endpoints (/auth/desktop-handoff, /auth/desktop-complete)', () => {
    let app;
    let server;
    let testUser;
    let accessToken;

    beforeAll(() => {
        ({ app, server } = createTestApp());
    });

    beforeEach(async () => {
        resetDesktopHandoffs();
        resetRefreshRateLimiter();
        testUser = await setupTestUser(`desktop-pkce-${Date.now()}@example.com`, 'password123');
        const login = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);
        accessToken = login.body.token;
    });

    afterEach(() => {
        vi.useRealTimers();
        resetDesktopHandoffs();
        if (testUser) cleanupTestUser(testUser.userId);
    });

    afterAll(() => new Promise((resolve) => server.close(resolve)));

    it('completes a valid PKCE S256 handoff and mints a working persistent session', async () => {
        const { codeVerifier, codeChallenge } = createPkcePair();

        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'nonce-123' })
            .expect(201);

        expect(handoff.headers['cache-control']).toBe('no-store');
        expect(typeof handoff.body.handle).toBe('string');
        expect(handoff.body.handle.length).toBeGreaterThanOrEqual(32);
        expect(Date.parse(handoff.body.expiresAt)).toBeGreaterThan(Date.now());

        const completed = await request(app)
            .post('/auth/desktop-complete')
            .set('User-Agent', 'PaninoDesktop/1.0')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(200);

        expect(completed.headers['cache-control']).toBe('no-store');
        expect(completed.headers.pragma).toBe('no-cache');
        expect(typeof completed.body.token).toBe('string');
        expect(completed.body.refreshToken.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
        expect(completed.body.expiresAt).toBeTruthy();
        expect(completed.body.user).toEqual({
            id: testUser.userId,
            name: expect.any(String),
            email: testUser.email,
        });

        await request(app)
            .get('/me')
            .set('Authorization', `Bearer ${completed.body.token}`)
            .expect(200);
    });

    it('rejects replay of an already-completed handle (single-use)', async () => {
        const { codeVerifier, codeChallenge } = createPkcePair();
        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'nonce-replay' })
            .expect(201);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(200);

        const replay = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(401);

        expect(replay.body).toEqual({
            error: 'Invalid or expired desktop handoff',
            code: 'INVALID_HANDOFF',
        });
    });

    it('rejects a wrong codeVerifier and consumes the handle atomically', async () => {
        const { codeVerifier, codeChallenge } = createPkcePair();
        const { codeVerifier: wrongVerifier } = createPkcePair();

        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'nonce-wrong' })
            .expect(201);

        const badAttempt = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier: wrongVerifier })
            .expect(401);

        expect(badAttempt.body.code).toBe('INVALID_HANDOFF');

        // Handle must already be consumed so a subsequent try with the true verifier fails too.
        const secondAttempt = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(401);

        expect(secondAttempt.body.code).toBe('INVALID_HANDOFF');
    });

    it('rejects an expired handoff handle after the 60s TTL', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));

        const { codeVerifier, codeChallenge } = createPkcePair();
        const handoff = await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'nonce-ttl' })
            .expect(201);

        vi.advanceTimersByTime(DESKTOP_HANDOFF_TTL_MS + 1000);

        const expired = await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: handoff.body.handle, codeVerifier })
            .expect(401);

        expect(expired.body.code).toBe('INVALID_HANDOFF');
    });

    it('requires authentication on POST /auth/desktop-handoff', async () => {
        const { codeChallenge } = createPkcePair();
        await request(app)
            .post('/auth/desktop-handoff')
            .send({ codeChallenge, state: 'nonce-unauth' })
            .expect(401);
    });

    it('rejects invalid codeChallenge or state with 400 on POST /auth/desktop-handoff', async () => {
        const { codeChallenge } = createPkcePair();

        await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge: 'too-short', state: 'ok' })
            .expect(400);

        await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge: `${'a'.repeat(42)}+`, state: 'ok' })
            .expect(400);

        await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: '' })
            .expect(400);

        await request(app)
            .post('/auth/desktop-handoff')
            .set('Authorization', `Bearer ${accessToken}`)
            .send({ codeChallenge, state: 'x'.repeat(257) })
            .expect(400);
    });

    it('rejects invalid handle or codeVerifier format with 400 on POST /auth/desktop-complete', async () => {
        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: '', codeVerifier: 'a'.repeat(43) })
            .expect(400);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: 'some-handle', codeVerifier: 'short' })
            .expect(400);

        await request(app)
            .post('/auth/desktop-complete')
            .send({ handle: 'some-handle', codeVerifier: `${'a'.repeat(42)}!` })
            .expect(400);
    });
});
