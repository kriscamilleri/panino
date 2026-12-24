// Integration tests for authentication endpoints
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createTestApp, setupTestUser, cleanupTestUser, getTestToken } from '../testHelpers.js';
import { getAuthDb } from '../../db.js';
import { resetRefreshRateLimiter } from '../../auth.js';
import { SESSION_TOKEN_PREFIX } from '../../sessions.js';

describe('POST /login', () => {
    let app, server;
    let testUser;

    beforeAll(() => {
        const result = createTestApp();
        app = result.app;
        server = result.server;
    });

    beforeEach(async () => {
        testUser = await setupTestUser('login-test@example.com', 'password123');
    });

    afterEach(() => {
        if (testUser) {
            cleanupTestUser(testUser.userId);
        }
    });

    afterAll(() => {
        return new Promise((resolve) => {
            if (server) {
                server.close(() => resolve());
            } else {
                resolve();
            }
        });
    });

    it('should login with valid credentials', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                email: testUser.email,
                password: testUser.password
            });

        expect(response.status).toBe(200);
        expect(response.body).toHaveProperty('token');
        expect(response.body).toHaveProperty('refreshToken');
        expect(response.body).toHaveProperty('expiresAt');
        expect(response.body).toHaveProperty('user');
        expect(response.body.user.email).toBe(testUser.email);
        expect(typeof response.body.token).toBe('string');
        expect(response.body.refreshToken.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
        expect(response.headers['cache-control']).toBe('no-store');
    });

    it('should reject invalid password', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                email: testUser.email,
                password: 'wrongpassword'
            });

        expect(response.status).toBe(401);
        expect(response.body).toHaveProperty('error');
    });

    it('should reject non-existent user', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                email: 'nonexistent@example.com',
                password: 'password123'
            });

        expect(response.status).toBe(401);
        expect(response.body).toHaveProperty('error');
    });

    it('should require email', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                password: 'password123'
            });

        expect(response.status).toBe(400);
        expect(response.body).toHaveProperty('error');
    });

    it('should require password', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                email: testUser.email
            });

        expect(response.status).toBe(400);
        expect(response.body).toHaveProperty('error');
    });

    it('should reject empty credentials', async () => {
        const response = await request(app)
            .post('/login')
            .send({});

        expect(response.status).toBe(400);
    });

    it('should return user information without password hash', async () => {
        const response = await request(app)
            .post('/login')
            .send({
                email: testUser.email,
                password: testUser.password
            });

        expect(response.status).toBe(200);
        expect(response.body.user).not.toHaveProperty('password_hash');
        expect(response.body.user).not.toHaveProperty('password');
    });
});

describe('POST /signup', () => {
    let app, server;
    const testEmail = `signup-test-${Date.now()}@example.com`;

    beforeAll(() => {
        const result = createTestApp();
        app = result.app;
        server = result.server;
    });

    afterEach(() => {
        // Cleanup any created user
        const db = getAuthDb();
        try {
            db.prepare('DELETE FROM users WHERE email = ?').run(testEmail);
        } catch (e) {
            // Ignore if user doesn't exist
        }
    });

    afterAll(() => {
        return new Promise((resolve) => {
            if (server) {
                server.close(() => resolve());
            } else {
                resolve();
            }
        });
    });

    it('should create new user with valid data', async () => {
        const response = await request(app)
            .post('/signup')
            .send({
                name: 'New User',
                email: testEmail,
                password: 'password123'
            });

        expect(response.status).toBe(201);
        expect(response.body).toHaveProperty('token');
        expect(response.body).toHaveProperty('refreshToken');
        expect(response.body).toHaveProperty('expiresAt');
        expect(response.body.refreshToken.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);
        expect(response.body).toHaveProperty('user');
        expect(response.body.user.email).toBe(testEmail);
        expect(response.body.user.name).toBe('New User');
    });

    it('should reject duplicate email', async () => {
        // First signup
        await request(app)
            .post('/signup')
            .send({
                name: 'First User',
                email: testEmail,
                password: 'password123'
            });

        // Try to signup again with same email
        const response = await request(app)
            .post('/signup')
            .send({
                name: 'Second User',
                email: testEmail,
                password: 'password456'
            });

        expect(response.status).toBe(409); // 409 Conflict is correct for duplicate resource
        expect(response.body).toHaveProperty('error');
    });

    it('should require name', async () => {
        const response = await request(app)
            .post('/signup')
            .send({
                email: testEmail,
                password: 'password123'
            });

        expect(response.status).toBe(400);
    });

    it('should require email', async () => {
        const response = await request(app)
            .post('/signup')
            .send({
                name: 'Test User',
                password: 'password123'
            });

        expect(response.status).toBe(400);
    });

    it('should require password', async () => {
        const response = await request(app)
            .post('/signup')
            .send({
                name: 'Test User',
                email: testEmail
            });

        expect(response.status).toBe(400);
    });

    it('should accept any string as email (no format validation)', async () => {
        // Note: The backend doesn't validate email format, it accepts any string
        // This is a design decision - frontend can validate format if needed
        const uniqueEmail = `invalid-email-${Date.now()}`; // Make it unique to avoid conflicts
        const response = await request(app)
            .post('/signup')
            .send({
                name: 'Test User',
                email: uniqueEmail,
                password: 'password123'
            });

        expect(response.status).toBe(201); // It succeeds
        expect(response.body).toHaveProperty('token');

        // Cleanup
        if (response.body.user) {
            cleanupTestUser(response.body.user.id);
        }
    });

    it('should hash password before storing', async () => {
        const password = 'mySecretPassword123';

        const response = await request(app)
            .post('/signup')
            .send({
                name: 'Security Test User',
                email: testEmail,
                password: password
            });

        expect(response.status).toBe(201);

        // Check that password is hashed in database
        const db = getAuthDb();
        const user = db.prepare('SELECT password_hash FROM users WHERE email = ?').get(testEmail);

        expect(user.password_hash).toBeDefined();
        expect(user.password_hash).not.toBe(password);
        expect(user.password_hash.startsWith('$2a$')).toBe(true); // bcrypt hash prefix
    });
});

describe('Persistent session endpoints (/refresh, /logout, /logout-all)', () => {
    let app, server;
    let testUser;

    beforeAll(() => {
        const result = createTestApp();
        app = result.app;
        server = result.server;
    });

    beforeEach(async () => {
        resetRefreshRateLimiter();
        testUser = await setupTestUser(`session-int-${Date.now()}@example.com`, 'password123');
    });

    afterEach(() => {
        if (testUser) {
            cleanupTestUser(testUser.userId);
        }
    });

    afterAll(() => {
        return new Promise((resolve) => {
            if (server) {
                server.close(() => resolve());
            } else {
                resolve();
            }
        });
    });

    it('exchanges a valid refreshToken for a fresh access JWT and rejects revoked/invalid ones', async () => {
        const login = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);

        const refreshed = await request(app)
            .post('/refresh')
            .send({ refreshToken: login.body.refreshToken })
            .expect(200);

        expect(refreshed.body).toHaveProperty('token');
        expect(refreshed.body).toHaveProperty('expiresAt');
        expect(refreshed.body.user_id).toBe(testUser.userId);
        expect(refreshed.headers['cache-control']).toBe('no-store');

        // Access JWT works against authenticated routes
        await request(app)
            .get('/me')
            .set('Authorization', `Bearer ${refreshed.body.token}`)
            .expect(200);

        // Logout revokes the refresh token (idempotently)
        await request(app)
            .post('/logout')
            .send({ refreshToken: login.body.refreshToken })
            .expect(200);

        await request(app)
            .post('/logout')
            .send({ refreshToken: login.body.refreshToken })
            .expect(200);

        const afterLogout = await request(app)
            .post('/refresh')
            .send({ refreshToken: login.body.refreshToken })
            .expect(401);
        expect(afterLogout.body.code).toBe('SESSION_EXPIRED');
    });

    it('upgrades an unexpired legacy 7-day JWT once and refuses v2 access JWTs with sid', async () => {
        const legacyJwt = getTestToken(testUser.userId);
        const upgraded = await request(app)
            .post('/refresh')
            .set('Authorization', `Bearer ${legacyJwt}`)
            .expect(200);

        expect(upgraded.body).toHaveProperty('token');
        expect(upgraded.body).toHaveProperty('refreshToken');
        expect(upgraded.body.refreshToken.startsWith(SESSION_TOKEN_PREFIX)).toBe(true);

        const decoded = jwt.decode(upgraded.body.token);
        expect(decoded.sid).toBeTruthy();

        // Presenting a v2 access JWT (with sid) without refreshToken must NOT mint a new session
        const rejected = await request(app)
            .post('/refresh')
            .set('Authorization', `Bearer ${upgraded.body.token}`)
            .expect(401);
        expect(rejected.body.code).toBe('SESSION_EXPIRED');
    });

    it('revokes other sessions on POST /logout-all with keepCurrent: true', async () => {
        const deviceA = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);
        const deviceB = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);

        const res = await request(app)
            .post('/logout-all')
            .set('Authorization', `Bearer ${deviceA.body.token}`)
            .send({ keepCurrent: true })
            .expect(200);

        expect(res.body.revokedCount).toBe(1);

        // Device A remains valid; Device B is revoked
        await request(app)
            .post('/refresh')
            .send({ refreshToken: deviceA.body.refreshToken })
            .expect(200);
        await request(app)
            .post('/refresh')
            .send({ refreshToken: deviceB.body.refreshToken })
            .expect(401);
    });

    it('revokes all sessions on POST /logout-all without keepCurrent', async () => {
        const deviceA = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);
        const deviceB = await request(app)
            .post('/login')
            .send({ email: testUser.email, password: testUser.password })
            .expect(200);

        const res = await request(app)
            .post('/logout-all')
            .set('Authorization', `Bearer ${deviceA.body.token}`)
            .send({})
            .expect(200);

        expect(res.body.revokedCount).toBe(2);

        await request(app)
            .post('/refresh')
            .send({ refreshToken: deviceA.body.refreshToken })
            .expect(401);
        await request(app)
            .post('/refresh')
            .send({ refreshToken: deviceB.body.refreshToken })
            .expect(401);
    });

    it('enforces per-IP rate limiting on POST /refresh and ignores spoofed X-Forwarded-For headers', async () => {
        for (let i = 0; i < 60; i += 1) {
            await request(app)
                .post('/refresh')
                .set('X-Real-IP', '198.51.100.10')
                .set('X-Forwarded-For', `203.0.113.${i}`)
                .send({ refreshToken: `pns_${'z'.repeat(43)}` })
                .expect(401);
        }

        const limited = await request(app)
            .post('/refresh')
            .set('X-Real-IP', '198.51.100.10')
            .set('X-Forwarded-For', '203.0.113.250')
            .send({ refreshToken: `pns_${'z'.repeat(43)}` })
            .expect(429);

        expect(limited.body.code).toBe('RATE_LIMITED');
        expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);

        // A different upstream client IP (X-Real-IP from Nginx) is not throttled by the first IP
        await request(app)
            .post('/refresh')
            .set('X-Real-IP', '198.51.100.11')
            .send({ refreshToken: `pns_${'z'.repeat(43)}` })
            .expect(401);
    });
});
