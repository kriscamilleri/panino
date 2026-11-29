import { describe, expect, it } from 'vitest';
import { addFrontMatterTags, MAX_TAGS_PER_DOCUMENT, readTags, removeFrontMatterTags } from '../frontMatter.js';

describe('front matter tags-list writer', () => {
    it('adds a flow list to a Document with no front matter and round-trips through readTags', () => {
        const res = addFrontMatterTags('# Hello\n\nBody.', ['Q4 Planning', 'Sales, EMEA']);
        expect(res.changed).toBe(true);
        expect(res.limitExceeded).toBe(false);
        expect(res.markdown).toBe('---\ntags: [Q4 Planning, "Sales, EMEA"]\n---\n\n# Hello\n\nBody.');
        expect(readTags(res.markdown)).toEqual(['q4 planning', 'sales, emea']);
    });

    it('preserves flow list style when adding and removing tags', () => {
        const doc = '---\ntitle: Test\ntags: [alpha, beta]\n---\nBody';
        const added = addFrontMatterTags(doc, ['Gamma']);
        expect(added.changed).toBe(true);
        expect(added.markdown).toBe('---\ntitle: Test\ntags: [alpha, beta, Gamma]\n---\nBody');
        expect(readTags(added.markdown)).toEqual(['alpha', 'beta', 'gamma']);

        const removed = removeFrontMatterTags(added.markdown, ['BETA']);
        expect(removed.changed).toBe(true);
        expect(removed.markdown).toBe('---\ntitle: Test\ntags: [alpha, Gamma]\n---\nBody');
        expect(readTags(removed.markdown)).toEqual(['alpha', 'gamma']);
    });

    it('preserves block list style and indentation when adding and removing tags', () => {
        const doc = '---\ntitle: Test\ntags:\n  - work\n  - "Sales, EMEA"\n---\nBody';
        const added = addFrontMatterTags(doc, ['Q4']);
        expect(added.changed).toBe(true);
        expect(added.markdown).toBe('---\ntitle: Test\ntags:\n  - work\n  - "Sales, EMEA"\n  - Q4\n---\nBody');
        expect(readTags(added.markdown)).toEqual(['work', 'sales, emea', 'q4']);

        const removed = removeFrontMatterTags(added.markdown, ['sales, emea']);
        expect(removed.changed).toBe(true);
        expect(removed.markdown).toBe('---\ntitle: Test\ntags:\n  - work\n  - Q4\n---\nBody');
        expect(readTags(removed.markdown)).toEqual(['work', 'q4']);
    });

    it('leaves body byte-for-byte unchanged when adding duplicates in other capitals or removing absent tags', () => {
        const doc = '---\ntags: [Work, "Sales, EMEA"]\n---\nBody';
        const dup = addFrontMatterTags(doc, ['work', '  SALES,   EMEA  ']);
        expect(dup.changed).toBe(false);
        expect(dup.markdown).toBe(doc);

        const absent = removeFrontMatterTags(doc, ['missing', 'Sales']);
        expect(absent.changed).toBe(false);
        expect(absent.markdown).toBe(doc);
    });

    it('removes the tags key (and empty front matter block) when the last tag is removed', () => {
        const onlyTags = '---\ntags: [solo]\n---\n\nBody';
        const cleared = removeFrontMatterTags(onlyTags, ['SOLO']);
        expect(cleared.changed).toBe(true);
        expect(cleared.markdown).toBe('Body');
        expect(readTags(cleared.markdown)).toEqual([]);

        const withOther = '---\nstatus: draft\ntags:\n  - solo\n---\nBody';
        const keptOther = removeFrontMatterTags(withOther, ['solo']);
        expect(keptOther.changed).toBe(true);
        expect(keptOther.markdown).toBe('---\nstatus: draft\n---\nBody');
        expect(readTags(keptOther.markdown)).toEqual([]);
    });

    it('refuses additions that would exceed 100 distinct tags without mutating', () => {
        const hundred = Array.from({ length: MAX_TAGS_PER_DOCUMENT }, (_, i) => `tag-${i + 1}`);
        const doc = `---\ntags: [${hundred.join(', ')}]\n---\nBody`;
        const res = addFrontMatterTags(doc, ['tag-101']);
        expect(res.limitExceeded).toBe(true);
        expect(res.changed).toBe(false);
        expect(res.markdown).toBe(doc);
    });

    it('preserves unrequested tags past 100 when removing one tag from an existing >100-tag list', () => {
        const oneHundredOne = Array.from({ length: MAX_TAGS_PER_DOCUMENT + 1 }, (_, i) => `tag-${i + 1}`);
        const doc = `---\ntags: [${oneHundredOne.join(', ')}]\n---\nBody`;
        const res = removeFrontMatterTags(doc, ['tag-1']);
        expect(res.changed).toBe(true);
        expect(res.tags).toHaveLength(100);
        expect(res.tags).not.toContain('tag-1');
        expect(res.tags).toContain('tag-101');
    });
});
