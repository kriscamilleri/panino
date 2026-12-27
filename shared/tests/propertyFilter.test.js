import { afterEach, describe, expect, it } from 'vitest';
import { matchesFilter, parseFilter, readProperties } from '../propertyFilter.js';

describe('propertyFilter', () => {
    const originalIntl = globalThis.Intl;
    const originalLocaleCompare = String.prototype.localeCompare;

    afterEach(() => {
        Object.defineProperty(globalThis, 'Intl', {
            value: originalIntl,
            configurable: true,
            writable: true,
        });
        String.prototype.localeCompare = originalLocaleCompare;
    });

    it('parses and evaluates numeric, ISO date, and case-insensitive string comparisons', () => {
        const props = readProperties('---\nstatus: Beta\npriority: 10\ndue: 2026-11-07\n---\nBody');
        expect(matchesFilter(props, parseFilter('priority > 2').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('priority < 2').conditions)).toBe(false);
        expect(matchesFilter(props, parseFilter('due >= 2026-11-01 AND due <= 2026-11-07').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status > alpha AND status < GAMMA').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status >= beta AND status <= BETA').conditions)).toBe(true);
    });

    it('falls back to lowercased string comparison when globalThis.Intl is undefined', () => {
        Object.defineProperty(globalThis, 'Intl', {
            value: undefined,
            configurable: true,
            writable: true,
        });
        const props = [{ key: 'status', value: 'Beta' }];
        expect(matchesFilter(props, parseFilter('status > alpha').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status < alpha').conditions)).toBe(false);
        expect(matchesFilter(props, parseFilter('status < GAMMA').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status >= beta').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status <= BETA').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('status > beta').conditions)).toBe(false);
    });

    it('falls back to lowercased string comparison when Intl.Collator is unavailable', () => {
        Object.defineProperty(globalThis, 'Intl', {
            value: {},
            configurable: true,
            writable: true,
        });
        const props = [{ key: 'stage', value: 'Middle' }];
        expect(matchesFilter(props, parseFilter('stage > alpha AND stage < zeta').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('stage >= MIDDLE AND stage <= middle').conditions)).toBe(true);
    });

    it('falls back to lowercased string comparison when localeCompare throws', () => {
        String.prototype.localeCompare = () => {
            throw new Error('Unsupported options in runtime');
        };
        const props = [{ key: 'stage', value: 'Middle' }];
        expect(matchesFilter(props, parseFilter('stage > alpha AND stage < zeta').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('stage >= MIDDLE AND stage <= middle').conditions)).toBe(true);
        expect(matchesFilter(props, parseFilter('stage > middle').conditions)).toBe(false);
    });
});
