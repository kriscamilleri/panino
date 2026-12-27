import '../index.js';
import express from 'express';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initDb, getAuthDb, deleteTestDb } from '../../../db.js';
import { setAddonEnabled } from '../../registry.js';
import {
    __resetBackupStateForTests,
    buildDesktopRedirect,
    createOauthState,
    isValidLoopbackPort,
    verifyOauthStatePayload,
} from '../backup.js';
import { githubPublicRoutes, githubRoutes } from '../routes.js';

describe('GitHub add-on desktop OAuth state & redirect helpers', () => {
    it('validates loopback ports strictly as integers in 1024..=65535', () => {
        expect(isValidLoopbackPort(1024)).toBe(true);
        expect(isValidLoopbackPort(43210)).toBe(true);
        expect(isValidLoopbackPort(65535)).toBe(true);

        expect(isValidLoopbackPort(80)).toBe(false);
        expect(isValidLoopbackPort(1023)).toBe(false);
        expect(isValidLoopbackPort(65536)).toBe(false);
        expect(isValidLoopbackPort(70000)).toBe(false);
        expect(isValidLoopbackPort(4321.5)).toBe(false);
        expect(isValidLoopbackPort('4321')).toBe(false);
        expect(isValidLoopbackPort(null)).toBe(false);
        expect(isValidLoopbackPort(undefined)).toBe(false);
        expect(isValidLoopbackPort(Number.NaN)).toBe(false);
        expect(isValidLoopbackPort(Number.POSITIVE_INFINITY)).toBe(false);
    });

    it('encodes and verifies platform=desktop with loopbackPort in signed OAuth state', () => {
        const state = createOauthState('user-desktop', { platform: 'desktop', loopbackPort: 45123 });
        expect(verifyOauthStatePayload(state)).toEqual({
            userId: 'user-desktop',
            platform: 'desktop',
            loopbackPort: 45123,
        });
    });

    it('encodes platform=desktop without loopbackPort when omitted', () => {
        const state = createOauthState('user-desktop', { platform: 'desktop' });
        expect(verifyOauthStatePayload(state)).toEqual({
            userId: 'user-desktop',
            platform: 'desktop',
        });
    });

    it('throws when createOauthState receives an invalid loopbackPort for desktop', () => {
        expect(() => createOauthState('user-desktop', { platform: 'desktop', loopbackPort: 80 }))
            .toThrow(/1024 and 65535/);
    });

    it('builds loopback redirect URL for valid port and falls back to panino:// otherwise', () => {
        const loopbackUrl = buildDesktopRedirect(
            { addon: 'github', addonResult: 'pending', handle: 'h123' },
            51234,
        );
        expect(loopbackUrl).toBe('http://127.0.0.1:51234/addons/github/return?addon=github&addonResult=pending&handle=h123');

        const fallbackUrl = buildDesktopRedirect(
            { addon: 'github', addonResult: 'pending', handle: 'h123' },
            null,
        );
        expect(fallbackUrl).toBe('panino://addons/github/return?addon=github&addonResult=pending&handle=h123');
    });
});

describe('GitHub add-on desktop OAuth routes (isolated router)', () => {
    let app;
    let userId;
    const saved = {};

    beforeAll(() => {
        for (const name of ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']) {
            saved[name] = process.env[name];
        }
        initDb();
        app = express();
        app.use(express.json());
        app.use('/addons/github', githubPublicRoutes);
        app.use('/addons/github', (req, _res, next) => {
            req.user = { user_id: userId };
            next();
        }, githubRoutes);
    });

    afterAll(() => {
        for (const [name, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    });

    beforeEach(async () => {
        process.env.GITHUB_CLIENT_ID = 'github-client-id';
        process.env.GITHUB_CLIENT_SECRET = 'github-client-secret';
        __resetBackupStateForTests();
        userId = uuidv4();
        getAuthDb().prepare(
            "INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, datetime('now'))",
        ).run(userId, 'Desktop User', `${userId}@example.test`, 'hash');
        await setAddonEnabled(userId, 'github', true);
    });

    afterEach(() => {
        getAuthDb().prepare('DELETE FROM users WHERE id = ?').run(userId);
        deleteTestDb(userId);
        __resetBackupStateForTests();
        vi.restoreAllMocks();
    });

    it('accepts platform=desktop with valid loopbackPort and redirects callback to 127.0.0.1', async () => {
        const connectRes = await request(app)
            .post('/addons/github/connect')
            .send({ platform: 'desktop', loopbackPort: 48123 });

        expect(connectRes.status).toBe(200);
        const state = new URL(connectRes.body.authorizeUrl).searchParams.get('state');
        expect(verifyOauthStatePayload(state)).toEqual({
            userId,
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
            .send({ platform: 'desktop' });

        expect(connectRes.status).toBe(200);
        const state = new URL(connectRes.body.authorizeUrl).searchParams.get('state');

        const callbackRes = await request(app)
            .get('/addons/github/callback')
            .query({ code: 'desktop-oauth-code', state });

        expect(callbackRes.status).toBe(302);
        expect(callbackRes.headers.location.startsWith('panino://addons/github/return?')).toBe(true);
        const params = new URLSearchParams(callbackRes.headers.location.split('?')[1]);
        expect(params.get('addonResult')).toBe('pending');
        expect(params.get('handle')).toBeTruthy();
    });

    it('redirects OAuth errors back to the signed desktop loopback port', async () => {
        const state = createOauthState(userId, { platform: 'desktop', loopbackPort: 49152 });
        const callbackRes = await request(app)
            .get('/addons/github/callback')
            .query({ error: 'access_denied', state });

        expect(callbackRes.status).toBe(302);
        const redirectUrl = new URL(callbackRes.headers.location);
        expect(redirectUrl.origin).toBe('http://127.0.0.1:49152');
        expect(redirectUrl.pathname).toBe('/addons/github/return');
        expect(redirectUrl.searchParams.get('addonResult')).toBe('error');
        expect(redirectUrl.searchParams.get('addonMessage')).toBe('GitHub access was not granted.');
    });

    it.each([80, 1023, 65536, 70000, 4321.5, '4321', '', 'http://evil.example:4321'])(
        'rejects invalid loopbackPort (%j) with 400',
        async (invalidPort) => {
            const res = await request(app)
                .post('/addons/github/connect')
                .send({ platform: 'desktop', loopbackPort: invalidPort });

            expect(res.status).toBe(400);
            expect(res.body).toHaveProperty('error');
        },
    );
});
