// Tag operations of the v1 API (docs/specs/proposed/ai-mcp-templates-images-tags.md §4.6–§4.9):
// listing tags with counts and styles, setting and resetting tag styles (`tags` table),
// and adding/removing tags in a Document's front matter `tags` list.
import {
    addFrontMatterTags,
    canonicalTagName,
    MAX_TAG_LENGTH,
    MAX_TAGS_PER_DOCUMENT,
    readTagEntries,
    removeFrontMatterTags,
    tagDisplayName,
} from '@panino/content-merge/front-matter';
import { FRONT_MATTER_SCAN_CHARS } from '@panino/content-merge/property-filter';
import {
    isTagColor,
    NEUTRAL_TAG_COLOR,
    TAG_PALETTE_KEYS,
    TAG_PALETTE_META,
    tagColorKey,
    tagColorLabel,
} from '@panino/content-merge/tag-palette';
import { buildFolderIndex } from './keyUtils.js';
import {
    announce,
    ApiError,
    assertBodySize,
    assertExpected,
    assertNoLiveSession,
    locateDocument,
    notFound,
    PROPERTY_SCAN_CAP,
    readFolders,
    readNote,
    requireAgentScope,
    resolveMany,
    resolveOne,
    snapshotAfter,
    snapshotBefore,
    trashFolderIds,
    updateNote,
    writableDb,
} from './serviceCore.js';

export { MAX_TAG_LENGTH, MAX_TAGS_PER_DOCUMENT, TAG_PALETTE_KEYS, TAG_PALETTE_META };

/** Most tags returned per database by list_tags. */
export const TAG_LIST_CAP = 500;

/**
 * Parse a tag list from either a native array (REST) or a JSON-encoded array
 * string (MCP). Never splits on commas. Rejects malformed JSON, non-arrays,
 * empty arrays (unless `allowEmpty`), non-string items and invalid tag names.
 *
 * @param {unknown} input
 * @param {{ label?: string, allowEmpty?: boolean }} [options]
 * @returns {{ labels: string[], canonical: string[] }}
 */
export function parseTagListInput(input, { label = 'tags', allowEmpty = false } = {}) {
    if (input === undefined || input === null) {
        if (allowEmpty) return { labels: [], canonical: [] };
        throw new ApiError(400, 'INVALID_INPUT', `${label} is required and must be a non-empty array of tag names.`);
    }
    let items = input;
    if (typeof items === 'string') {
        try {
            items = JSON.parse(items);
        } catch {
            throw new ApiError(400, 'INVALID_INPUT', `${label} must be a JSON array of tag names, for example ["Sales, EMEA","Q4"].`);
        }
    }
    if (!Array.isArray(items)) {
        throw new ApiError(400, 'INVALID_INPUT', `${label} must be an array of tag names.`);
    }
    if (items.length === 0) {
        if (allowEmpty) return { labels: [], canonical: [] };
        throw new ApiError(400, 'INVALID_INPUT', `${label} cannot be empty.`);
    }
    if (items.length > MAX_TAGS_PER_DOCUMENT) {
        throw new ApiError(400, 'INVALID_INPUT', `${label} can contain at most ${MAX_TAGS_PER_DOCUMENT} items.`);
    }

    const labels = [];
    const canonical = [];
    const seen = new Set();
    for (const raw of items) {
        if (typeof raw !== 'string') {
            throw new ApiError(400, 'INVALID_INPUT', `Every item in ${label} must be text.`);
        }
        const display = tagDisplayName(raw);
        if (!display) {
            throw new ApiError(400, 'INVALID_INPUT', `Tag names must be 1 to ${MAX_TAG_LENGTH} characters.`);
        }
        const name = display.toLowerCase();
        if (!seen.has(name)) {
            seen.add(name);
            labels.push(display);
            canonical.push(name);
        }
    }
    return { labels, canonical };
}

function readTagStyleRows(db) {
    try {
        return db.prepare('SELECT name, display_name, color, updated_at FROM tags').all();
    } catch {
        return [];
    }
}

function readTagStyleRow(db, canonical) {
    try {
        return db.prepare('SELECT name, display_name, color, updated_at FROM tags WHERE name = ?').get(canonical) || null;
    } catch {
        return null;
    }
}

function formatTagStyle(canonical, row, fallbackLabel = null) {
    const colorKey = tagColorKey(row?.color);
    const displayName = (row?.display_name && canonicalTagName(row.display_name) === canonical)
        ? tagDisplayName(row.display_name)
        : (fallbackLabel || canonical);
    return {
        name: canonical,
        displayName,
        color: { key: colorKey, label: tagColorLabel(colorKey) },
        styled: Boolean(row),
    };
}

/**
 * List tags of each reachable database (or one with `space`), with counts,
 * colors, display names, and untagged Document counts.
 */
export function listTags(ctx, { space, includeTrash = false } = {}) {
    requireAgentScope(ctx, 'read');
    const databases = [];
    let anyScanTruncated = false;

    for (const target of resolveMany(ctx, space)) {
        const db = target.db;
        const folders = readFolders(db);
        const folderIndex = buildFolderIndex(folders);
        const excluded = includeTrash ? [] : trashFolderIds(folders, folderIndex);

        const rows = db.prepare(`
            SELECT id, substr(coalesce(content, ''), 1, ${FRONT_MATTER_SCAN_CHARS}) AS head
              FROM notes
             WHERE (folder_id IS NULL OR folder_id NOT IN (SELECT value FROM json_each(?)))
             ORDER BY coalesce(updated_at, '') DESC, id DESC
             LIMIT ?
        `).all(JSON.stringify(excluded), PROPERTY_SCAN_CAP + 1);

        const scanTruncated = rows.length > PROPERTY_SCAN_CAP;
        if (scanTruncated) anyScanTruncated = true;
        const scanned = rows.slice(0, PROPERTY_SCAN_CAP);

        const counts = new Map();
        const labelCounts = new Map();
        let untaggedCount = 0;

        for (const row of scanned) {
            const entries = readTagEntries(row.head ?? '');
            if (entries.length === 0) {
                untaggedCount += 1;
                continue;
            }
            for (const { name, label } of entries) {
                counts.set(name, (counts.get(name) || 0) + 1);
                let labelsForTag = labelCounts.get(name);
                if (!labelsForTag) {
                    labelsForTag = new Map();
                    labelCounts.set(name, labelsForTag);
                }
                labelsForTag.set(label, (labelsForTag.get(label) || 0) + 1);
            }
        }

        const styleByName = new Map();
        for (const styleRow of readTagStyleRows(db)) {
            if (typeof styleRow.name !== 'string' || canonicalTagName(styleRow.name) !== styleRow.name) continue;
            styleByName.set(styleRow.name, styleRow);
            if (!counts.has(styleRow.name)) counts.set(styleRow.name, 0);
        }

        const allTags = [];
        for (const [name, count] of counts) {
            const styleRow = styleByName.get(name) || null;
            let bestLabel = name;
            const observed = labelCounts.get(name);
            if (observed) {
                let topCount = -1;
                for (const [label, labelCount] of observed) {
                    if (labelCount > topCount) {
                        topCount = labelCount;
                        bestLabel = label;
                    }
                }
            }
            const formatted = formatTagStyle(name, styleRow, bestLabel);
            allTags.push({ ...formatted, count });
        }

        allTags.sort((a, b) => (b.count - a.count) || a.name.localeCompare(b.name));
        const outputTruncated = allTags.length > TAG_LIST_CAP;

        databases.push({
            space: target.spaceId,
            spaceName: target.name,
            tags: allTags.slice(0, TAG_LIST_CAP),
            totalTagCount: allTags.length,
            untaggedCount,
            scannedCount: scanned.length,
            scanTruncated,
            outputTruncated,
        });
    }

    return {
        databases,
        truncated: anyScanTruncated,
        palette: TAG_PALETTE_META,
    };
}

/**
 * Set a tag's color and/or display name in one database (`tags` table).
 * Writes only the column(s) supplied, and removes the row if it ends up
 * neutral with no display name.
 */
export function setTagStyle(ctx, { name, color, displayName, space } = {}) {
    requireAgentScope(ctx, 'write');
    const canonical = canonicalTagName(name);
    if (!canonical) {
        throw new ApiError(400, 'TAG_NAME_INVALID', `Tag names must be 1 to ${MAX_TAG_LENGTH} characters.`);
    }
    if (color === undefined && displayName === undefined) {
        throw new ApiError(400, 'INVALID_INPUT', 'Provide color, display_name, or both.');
    }

    let storedColor;
    if (color !== undefined) {
        if (typeof color !== 'string') {
            throw new ApiError(400, 'TAG_COLOR_INVALID', `Color must be one of: ${TAG_PALETTE_KEYS.join(', ')}.`);
        }
        const trimmedColor = color.trim().toLowerCase();
        if (trimmedColor !== '' && !isTagColor(trimmedColor)) {
            throw new ApiError(400, 'TAG_COLOR_INVALID', `Color must be one of: ${TAG_PALETTE_KEYS.join(', ')}.`);
        }
        storedColor = trimmedColor === NEUTRAL_TAG_COLOR || trimmedColor === '' ? '' : trimmedColor;
    }

    let storedDisplayName;
    if (displayName !== undefined) {
        if (typeof displayName !== 'string') {
            throw new ApiError(400, 'INVALID_INPUT', 'display_name must be text.');
        }
        const trimmed = displayName.trim();
        if (!trimmed) {
            storedDisplayName = '';
        } else {
            const label = tagDisplayName(trimmed);
            if (!label || canonicalTagName(label) !== canonical) {
                throw new ApiError(400, 'TAG_DISPLAY_NAME_MISMATCH',
                    'display_name must be the same tag differing only in capitals or spacing.');
            }
            storedDisplayName = label;
        }
    }

    const target = resolveOne(ctx, space);
    const db = writableDb(target, 'set-tag-style');
    const now = new Date().toISOString();

    let finalRow = null;
    db.transaction(() => {
        if (storedColor !== undefined && storedDisplayName !== undefined) {
            db.prepare(`
                INSERT INTO tags (name, color, display_name, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    color = excluded.color,
                    display_name = excluded.display_name,
                    updated_at = excluded.updated_at
            `).run(canonical, storedColor, storedDisplayName, now, now);
        } else if (storedColor !== undefined) {
            db.prepare(`
                INSERT INTO tags (name, color, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    color = excluded.color,
                    updated_at = excluded.updated_at
            `).run(canonical, storedColor, now, now);
        } else {
            db.prepare(`
                INSERT INTO tags (name, display_name, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(name) DO UPDATE SET
                    display_name = excluded.display_name,
                    updated_at = excluded.updated_at
            `).run(canonical, storedDisplayName, now, now);
        }

        const current = readTagStyleRow(db, canonical);
        if (current && !(current.color || '') && !(current.display_name || '')) {
            db.prepare('DELETE FROM tags WHERE name = ?').run(canonical);
            finalRow = null;
        } else {
            finalRow = current;
        }
    })();

    announce(ctx, target);
    return {
        tag: formatTagStyle(canonical, finalRow),
        space: target.spaceId,
    };
}

/** Delete a tag's `tags` row in one database so it draws as neutral again. */
export function resetTagStyle(ctx, { name, space } = {}) {
    requireAgentScope(ctx, 'write');
    const canonical = canonicalTagName(name);
    if (!canonical) {
        throw new ApiError(400, 'TAG_NAME_INVALID', `Tag names must be 1 to ${MAX_TAG_LENGTH} characters.`);
    }
    const target = resolveOne(ctx, space);
    const db = writableDb(target, 'reset-tag-style');
    const info = db.prepare('DELETE FROM tags WHERE name = ?').run(canonical);
    const reset = info.changes > 0;
    if (reset) announce(ctx, target);
    return { name: canonical, reset, space: target.spaceId };
}

/** Add tags to a Document's front matter `tags` list. */
export function addDocumentTags(ctx, { id, tags, expectedUpdatedAt, space } = {}) {
    requireAgentScope(ctx, 'write');
    const parsed = parseTagListInput(tags, { label: 'tags' });
    const { target } = locateDocument(ctx, space, id);
    const db = writableDb(target, 'add-document-tags');
    const now = new Date().toISOString();

    let updatedNote;
    let finalTags;
    let changed = false;

    db.transaction(() => {
        const current = readNote(db, id);
        if (!current) throw notFound();
        assertNoLiveSession(db, target, current.id);
        assertExpected(current, expectedUpdatedAt);

        const edited = addFrontMatterTags(current.content ?? '', parsed.labels);
        if (edited.limitExceeded) {
            throw new ApiError(400, 'INVALID_INPUT',
                `A Document can have at most ${MAX_TAGS_PER_DOCUMENT} distinct tags.`);
        }
        finalTags = edited.tags;
        if (!edited.changed) {
            updatedNote = current;
            changed = false;
            return;
        }
        assertBodySize(edited.markdown);
        snapshotBefore(db, current);
        updatedNote = updateNote(db, current.id, { content: edited.markdown, updated_at: now });
        snapshotAfter(db, current.id, updatedNote.title, updatedNote.content ?? '', ctx);
        changed = true;
    })();

    if (changed) announce(ctx, target);
    return {
        document: {
            id: updatedNote.id,
            title: updatedNote.title,
            space: target.spaceId,
            updatedAt: updatedNote.updated_at,
        },
        tags: finalTags,
        changed,
    };
}

/** Remove tags (matched in canonical form) from a Document's front matter `tags` list. */
export function removeDocumentTags(ctx, { id, tags, expectedUpdatedAt, space } = {}) {
    requireAgentScope(ctx, 'write');
    const parsed = parseTagListInput(tags, { label: 'tags' });
    const { target } = locateDocument(ctx, space, id);
    const db = writableDb(target, 'remove-document-tags');
    const now = new Date().toISOString();

    let updatedNote;
    let finalTags;
    let changed = false;

    db.transaction(() => {
        const current = readNote(db, id);
        if (!current) throw notFound();
        assertNoLiveSession(db, target, current.id);
        assertExpected(current, expectedUpdatedAt);

        const edited = removeFrontMatterTags(current.content ?? '', parsed.canonical);
        finalTags = edited.tags;
        if (!edited.changed) {
            updatedNote = current;
            changed = false;
            return;
        }
        assertBodySize(edited.markdown);
        snapshotBefore(db, current);
        updatedNote = updateNote(db, current.id, { content: edited.markdown, updated_at: now });
        snapshotAfter(db, current.id, updatedNote.title, updatedNote.content ?? '', ctx);
        changed = true;
    })();

    if (changed) announce(ctx, target);
    return {
        document: {
            id: updatedNote.id,
            title: updatedNote.title,
            space: target.spaceId,
            updatedAt: updatedNote.updated_at,
        },
        tags: finalTags,
        changed,
    };
}
