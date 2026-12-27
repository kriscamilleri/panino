import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, cleanupTestUser, getTestToken, setupTestUser } from '../../../../tests/testHelpers.js';
import { setAddonEnabled } from '../../../registry.js';
import {
    __resetBackupStateForTests,
    createOauthState,
    verifyOauthStatePayload,
} from '../../backup.js';

describe('GitHub add-on desktop OAuth integration', () => {
    let app;
    let server;
    let user;
    let token;
    const saved = {};

    beforeAll(() => {
        for (const name of ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']) {
            saved[name] = process.env[name];
        }
        ({ app, server } = createTestApp());
    });

    afterAll(() => {
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
        return new Promise((resolve) => server.close(resolve));
    });

    beforeEach(async () => {
        process.env.GITHUB_CLIENT_ID = 'github-client-id';
        process.env.GITHUB_CLIENT_SECRET = 'github-client-secret';
        __resetBackupStateForTests();
        user = await setupTestUser(`github-desktop-int-${Date.now()}@example.test`, 'password123');
        token = getTestToken(user.userId);
        await setAddonEnabled(user.userId, 'github', true);
    });

    afterEach(() => {
        cleanupTestUser(user.userId);
        __resetBackupStateForTests();
    });

    it('accepts platform=desktop with a valid loopbackPort and redirects callback to 127.0.0.1', async () => {
        const connectRes = await request(app)
            .post('/addons/github/connect')
            .set('Authorization', `Bearer ${token}`)
            .send({ platform: 'desktop', loopbackPort: 48123 });

        expect(connectRes.status).toBe(200);
        const state = new URL(connectRes.body.authorizeUrl).searchParams.get('state');
        expect(verifyOauthStatePayload(state)).toEqual({
            userId: user.userId,
            platform: 'desktop',
            loopbackPort: 48123,
        });

        const callbackRes = await request(app)
            .get('/addons/github/callback')
            .query({ code: 'desktop-oauth-code', state });

        expect(callbackRes.status).toBe(302);
        const redirectUrl = new URL(callbackRes.headers.location);
        expect(redirectUrl.origin).toBe('http://127.0.0.1:48123');
        expect(redirectUrl.pathname).toBe('/addons/github/return');
        expect(redirectUrl.searchParams.get('addon')).toBe('github');
        expect(redirectUrl.searchParams.get('addonResult')).toBe('pending');
        expect(redirectUrl.searchParams.get('handle')).toBeTruthy();
    });

    it('falls back to panino:// custom scheme when platform=desktop omits loopbackPort', async () => {
        const connectRes = await request(app)
            .post('/addons/github/connect')
            .set('Authorization', `Bearer ${token}`)
            .send({ platform: 'desktop' });

        expect(connectRes.status).toBe(200);
        const state = new URL(connectRes.body.authorizeUrl).searchParams.get('state');

        const callbackRes = await request(app)
            .get('/addons/github/callback')
            .query({ code: 'desktop-oauth-code', state });

        expect(callbackRes.status).toBe(302);
        expect(callbackRes.headers.location.startsWith('panino://addons/github/return?')).toBe(true);
    });

    it('redirects OAuth errors back to the signed desktop loopback port', async () => {
        const state = createOauthState(user.userId, { platform: 'desktop', loopbackPort: 49152 });
        const callbackRes = await request(app)
            .get('/addons/github/callback')
            .query({ error: 'access_denied', state });

        expect(callbackRes.status).toBe(302);
        const redirectUrl = new URL(callbackRes.headers.location);
        expect(redirectUrl.origin).toBe('http://127.0.0.1:49152');
        expect(redirectUrl.pathname).toBe('/addons/github/return');
        expect(redirectUrl.searchParams.get('addonResult')).toBe('error');
    });

    it.each([80, 70000, 4321.5, '4321'])('rejects invalid loopbackPort (%j) with 400', async (invalidPort) => {
        const res = await request(app)
            .post('/addons/github/connect')
            .set('Authorization', `Bearer ${token}`)
            .send({ platform: 'desktop', loopbackPort: invalidPort });

        expect(res.status).toBe(400);
        expect(res.body).toHaveProperty('error');
    });
});
