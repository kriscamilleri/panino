import { describe, it, expect } from 'vitest';
import {
    buildIosRedirect,
    createOauthState,
    verifyOauthState,
    verifyOauthStatePayload,
} from '../backup.js';

describe('GitHub add-on iOS OAuth state & redirect', () => {
    it('encodes and verifies platform=ios in signed OAuth state', () => {
        const state = createOauthState('user-123', { platform: 'ios' });
        expect(verifyOauthStatePayload(state)).toEqual({ userId: 'user-123', platform: 'ios' });
        expect(verifyOauthState(state)).toBe('user-123');
    });

    it('defaults platform to web when omitted', () => {
        const state = createOauthState('user-456');
        expect(verifyOauthStatePayload(state)).toEqual({ userId: 'user-456', platform: 'web' });
    });

    it('builds panino:// custom scheme return URL for ASWebAuthenticationSession', () => {
        const url = buildIosRedirect({ addon: 'github', addonResult: 'pending', handle: 'abc123' });
        expect(url).toBe('panino://addons/github/return?addon=github&addonResult=pending&handle=abc123');
    });
});
