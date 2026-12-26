// Integration tests for core iOS parity backend additions:
// - DELETE /me (App Store Guideline 5.1.1(v))
// - GET /.well-known/apple-app-site-association (Universal Links)
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createTestApp, setupTestUser, cleanupTestUser, getTestToken } from '../testHelpers.js';

describe('iOS parity backend additions', () => {
    let app;
    let server;
    let userA;

    beforeAll(() => {
        const result = createTestApp();
        app = result.app;
        server = result.server;
    });

    beforeEach(async () => {
        userA = await setupTestUser('ios-delete-a@example.com', 'password123');
    });

    afterEach(() => {
        if (userA) cleanupTestUser(userA.userId);
    });

    afterAll(() => new Promise((resolve) => {
        if (server) server.close(() => resolve());
        else resolve();
    }));

    it('serves Apple App Site Association JSON for Universal Links', async () => {
        const res = await request(app).get('/.well-known/apple-app-site-association');
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.applinks.details[0].appIDs.length).toBeGreaterThan(0);
        expect(res.body.applinks.details[0].components).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ '#': '/spaces/invitations/*' }),
                expect.objectContaining({ '#': '/addons/ai/authorize*' }),
            ]),
        );
    });

    it('requires current password and rejects wrong password on DELETE /me', async () => {
        const token = getTestToken(userA.userId);
        const missingRes = await request(app)
            .delete('/me')
            .set('Authorization', `Bearer ${token}`)
            .send({});
        expect(missingRes.status).toBe(400);

        const wrongRes = await request(app)
            .delete('/me')
            .set('Authorization', `Bearer ${token}`)
            .send({ currentPassword: 'wrong-password' });
        expect(wrongRes.status).toBe(401);
    });

    it('permanently deletes the authenticated user on DELETE /me', async () => {
        const token = getTestToken(userA.userId);
        const delRes = await request(app)
            .delete('/me')
            .set('Authorization', `Bearer ${token}`)
            .send({ currentPassword: 'password123' });
        expect(delRes.status).toBe(204);

        const loginRes = await request(app)
            .post('/login')
            .send({ email: userA.email, password: 'password123' });
        expect(loginRes.status).toBe(401);

        const meRes = await request(app)
            .get('/me')
            .set('Authorization', `Bearer ${token}`);
        expect(meRes.status).toBe(404);
    });
});
