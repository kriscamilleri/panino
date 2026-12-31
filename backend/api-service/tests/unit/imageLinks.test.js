import { afterEach, describe, expect, it } from 'vitest';
import { getAllowedInternalImageOrigins, parseInternalImageLink } from '../../imageLinks.js';

const IMG_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';

describe('imageLinks LEGACY_PUBLIC_ORIGINS support', () => {
  const original = { ...process.env };

  afterEach(() => {
    for (const key of ['FRONTEND_URL', 'PUBLIC_API_BASE_URL', 'INTERNAL_API_URL', 'LEGACY_PUBLIC_ORIGINS']) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });

  it('recognizes comma-separated legacy public origins alongside FRONTEND_URL', () => {
    process.env.FRONTEND_URL = 'https://app.panino.sh';
    process.env.LEGACY_PUBLIC_ORIGINS = 'https://panino.sh, https://old.panino.sh/extra , not-a-url';

    const origins = getAllowedInternalImageOrigins();
    expect(origins.has('https://app.panino.sh')).toBe(true);
    expect(origins.has('https://panino.sh')).toBe(true);
    expect(origins.has('https://old.panino.sh')).toBe(true);

    const legacy = parseInternalImageLink(`https://panino.sh/api/images/${IMG_ID}?space=${SPACE_ID}`);
    expect(legacy).toEqual({
      imageId: IMG_ID,
      spaceId: SPACE_ID,
      prefix: 'https://panino.sh/api',
      extraParameters: false,
    });
  });

  it('rejects unconfigured external origins even when LEGACY_PUBLIC_ORIGINS is set', () => {
    process.env.FRONTEND_URL = 'https://app.panino.sh';
    process.env.LEGACY_PUBLIC_ORIGINS = 'https://panino.sh';

    expect(parseInternalImageLink(`https://evil.example/api/images/${IMG_ID}`)).toBeNull();
  });
});
