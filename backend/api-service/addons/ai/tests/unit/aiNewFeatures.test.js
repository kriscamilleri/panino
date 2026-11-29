// Unit tests for the new AI add-on helpers (docs/specs/proposed/ai-mcp-templates-images-tags.md §8):
// image link rewriter, rename filename normalization, tag list parser, style write validator & sanitizer.
import { describe, expect, it } from 'vitest';
import { analyzeImageReferences, rewriteImageReferences } from '../../imageRewriter.js';
import { normalizeRenameFilename } from '../../imageService.js';
import { prepareStyleValues } from '../../styleService.js';
import { parseTagListInput } from '../../tagService.js';

const OLD_ID = '11111111-1111-4111-8111-111111111111';
const NEW_ID = '22222222-2222-4222-8222-222222222222';
const SPACE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SPACE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('imageRewriter', () => {
    it('rewrites /api/images/<id>, /images/<id>, ?space= and multiple links on one line while preserving alt text', () => {
        const md = [
            `Here ![First Alt](/api/images/${OLD_ID}) and ![Second](/images/${OLD_ID}?space=${SPACE_A}&v=1) on one line.`,
            `![Ref Alt][logo]`,
            '',
            `[logo]: /api/images/${OLD_ID}?space=${SPACE_A}`,
        ].join('\n');

        const res = rewriteImageReferences(md, { oldImageId: OLD_ID, newImageId: NEW_ID, spaceId: SPACE_A });
        expect(res.unsupported).toBe(false);
        expect(res.replacedCount).toBe(3);
        expect(res.content).toContain(`![First Alt](/api/images/${NEW_ID})`);
        expect(res.content).toContain(`![Second](/images/${NEW_ID}?space=${SPACE_A}&v=1)`);
        expect(res.content).toContain(`[logo]: /api/images/${NEW_ID}?space=${SPACE_A}`);
    });

    it('ignores foreign origins, other spaces, code blocks, inline code, prose and longer ids', () => {
        const md = [
            `Plain text /images/${OLD_ID} is prose.`,
            `Inline code \`![a](/images/${OLD_ID})\` is code.`,
            '```md',
            `![fenced](/images/${OLD_ID})`,
            '```',
            `![foreign](https://evil.example/images/${OLD_ID})`,
            `![other space](/images/${OLD_ID}?space=${SPACE_B})`,
            `![prefix](/images/${OLD_ID}-extra)`,
        ].join('\n');

        const res = rewriteImageReferences(md, { oldImageId: OLD_ID, newImageId: NEW_ID, spaceId: SPACE_A });
        expect(res.replacedCount).toBe(0);
        expect(res.unsupported).toBe(false);
        expect(res.content).toBe(md);
    });

    it('flags a reference definition shared with an ordinary link (including multiline link text) as unsupported', () => {
        const md = [
            '![Diagram][shared] and [Download',
            'file][shared]',
            '',
            `[shared]: /images/${OLD_ID}`,
        ].join('\n');

        const analysis = analyzeImageReferences(md, OLD_ID, null);
        expect(analysis.unsupported).toBe(true);
        expect(analysis.spans).toHaveLength(0);
    });

    it('rewrites list-indented images, ignores blockquoted code fences, and leaves alt text matching the URL untouched', () => {
        const md = [
            `- item`,
            `    ![/images/${OLD_ID}](/images/${OLD_ID})`,
            `> \`\`\``,
            `> ![quoted fence](/images/${OLD_ID})`,
            `> \`\`\``,
        ].join('\n');

        const res = rewriteImageReferences(md, { oldImageId: OLD_ID, newImageId: NEW_ID, spaceId: null });
        expect(res.replacedCount).toBe(1);
        expect(res.content).toContain(`    ![/images/${OLD_ID}](/images/${NEW_ID})`);
        expect(res.content).toContain(`> ![quoted fence](/images/${OLD_ID})`);
    });
});

describe('normalizeRenameFilename', () => {
    it('strips directory paths and repairs UTF-8 names', () => {
        expect(normalizeRenameFilename('folder/sub/photo.png')).toBe('photo.png');
        expect(normalizeRenameFilename('C:\\Users\\kris\\diagram.svg')).toBe('diagram.svg');
    });

    it('rejects empty or invalid filenames', () => {
        expect(() => normalizeRenameFilename('')).toThrow();
        expect(() => normalizeRenameFilename('/')).toThrow();
        expect(() => normalizeRenameFilename('bad\nname.png')).toThrow();
    });
});

describe('parseTagListInput', () => {
    it('keeps a tag containing a comma as one item and never splits on commas', () => {
        const parsed = parseTagListInput('["Sales, EMEA", "Q4"]');
        expect(parsed.labels).toEqual(['Sales, EMEA', 'Q4']);
        expect(parsed.canonical).toEqual(['sales, emea', 'q4']);
    });

    it('rejects malformed JSON, empty arrays and non-string items', () => {
        expect(() => parseTagListInput('{not json')).toThrow();
        expect(() => parseTagListInput('[]')).toThrow();
        expect(() => parseTagListInput('[123]')).toThrow();
        expect(() => parseTagListInput([''])).toThrow();
    });
});

describe('prepareStyleValues', () => {
    it('refuses unknown keys including print-only keys on a preview style', () => {
        expect(() => prepareStyleValues({ kind: 'preview', agentValues: { pageMargin: '2cm' } }))
            .toThrow(/Unknown style key/);
        expect(() => prepareStyleValues({ kind: 'print', agentValues: { bogusKey: '1' } }))
            .toThrow(/Unknown style key/);
    });

    it('refuses invalid print settings and invalid font families on both kinds', () => {
        expect(() => prepareStyleValues({ kind: 'print', agentValues: { pageMargin: '2 inches' } }))
            .toThrow(/pageMargin/);
        expect(() => prepareStyleValues({ kind: 'print', agentValues: { headerAlign: 'middle' } }))
            .toThrow(/left, center or right/);
        expect(() => prepareStyleValues({ kind: 'preview', agentValues: { googleFontFamily: 'Bad;Font{}' } }))
            .toThrow(/googleFontFamily/);
        expect(() => prepareStyleValues({ kind: 'print', agentValues: { googleFontFamily: 'Bad;Font{}' } }))
            .toThrow(/googleFontFamily/);
    });

    it('cleans unsafe CSS and header HTML while keeping Google Fonts @import and data: URLs', () => {
        const res = prepareStyleValues({
            kind: 'print',
            agentValues: {
                customCSS: "@import url('https://evil.example/x.css'); @import url('https://fonts.googleapis.com/css2?family=Inter'); body { background: url(https://evil.example/p); } .ok { background: url(data:image/png;base64,AAAA); } </style>",
                printHeaderHtml: '<b>Header</b><script>alert(1)</script>',
            },
        });
        expect(res.cleanedKeys).toEqual(expect.arrayContaining(['customCSS', 'printHeaderHtml']));
        expect(res.values.customCSS).not.toContain('evil.example');
        expect(res.values.customCSS).not.toContain('</style>');
        expect(res.values.customCSS).toContain('fonts.googleapis.com');
        expect(res.values.customCSS).toContain('data:image/png;base64,AAAA');
        expect(res.values.printHeaderHtml).not.toContain('<script');
        expect(res.values.printHeaderHtml).toContain('<b>Header</b>');
    });

    it('refuses JSON over 200 KB with STYLES_TOO_LARGE', () => {
        const huge = `.a { color: red; }\n`.repeat(12000);
        expect(() => prepareStyleValues({ kind: 'preview', agentValues: { customCSS: huge } }))
            .toThrow(/too large/i);
    });

    it('restores a key to its built-in default when null is passed', () => {
        const res = prepareStyleValues({
            kind: 'print',
            baseValues: { pageMargin: '3cm' },
            agentValues: { pageMargin: null },
        });
        expect(res.values.pageMargin).toBe('2cm');
    });

    it('refuses unsafe inherited values unless allowCleanup is true, and lists them separately', () => {
        const unsafeBase = { customCSS: 'body { background: url(https://evil.example/bg.png); }' };
        expect(() => prepareStyleValues({
            kind: 'preview',
            baseValues: unsafeBase,
            agentValues: { h1: 'color: navy;' },
            allowCleanup: false,
        })).toThrow(/inherited/i);

        const cleaned = prepareStyleValues({
            kind: 'preview',
            baseValues: unsafeBase,
            agentValues: { h1: 'color: navy;' },
            allowCleanup: true,
        });
        expect(cleaned.cleanedKeys).toEqual([]);
        expect(cleaned.cleanedInheritedKeys).toEqual(['customCSS']);
        expect(cleaned.values.customCSS).not.toContain('evil.example');
        expect(cleaned.values.h1).toBe('color: navy;');
    });
});
