// Image operations of the v1 API (docs/specs/shipped/ai-api-expansion.md §4.5): list,
// read, usage, upload and delete-if-unused, per database (personal or a space).
// Storing, listing, usage and deletion are the app's own functions in image.js, so the
// limits, quota, upload roots and UUID storage names are the app's. On top of them the
// API checks that uploaded bytes are the type they claim to be (the app does not).
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { v4 as uuidv4, validate as validateUuid } from 'uuid';
import {
    allowedMimeForFilename,
    databaseImageTarget,
    decodeImageListCursor,
    deleteImageRecordAndFile,
    findImage,
    getImageStats,
    getImageUsage,
    getImageUsageCount,
    IMAGE_LIST_SORTS,
    IMAGE_PRUNE_MIN_AGE_DAYS,
    ImageStoreError,
    isAllowedMime,
    listImages as listDatabaseImages,
    matchesAllowedExtension,
    MAX_IMAGE_SIZE_BYTES,
    normalizeOriginalFilename,
    storeImage,
} from '../../image.js';
import { resolveDatabaseUploadRoot, resolveStoredImagePath, toCanonicalImageUrl } from '../../spaceStorage.js';
import { apiBaseUrl } from './config.js';
import { analyzeImageReferences, rewriteImageReferences } from './imageRewriter.js';
import {
    announce,
    ApiError,
    assertNoLiveSession,
    reachableTargets,
    requireAgentScope,
    resolveOne,
    snapshotAfter,
    snapshotBefore,
    writableDb,
} from './serviceCore.js';

export { IMAGE_PRUNE_MIN_AGE_DAYS, MAX_IMAGE_SIZE_BYTES };

/** Most Documents get_image_usage and IMAGE_IN_USE list. */
export const USAGE_LIST_CAP = 50;
/** Most Documents + templates replace_image may rewrite in one call. */
export const REPLACE_BODY_CAP = 200;
const MAX_FILENAME_LENGTH = 255;
const MAX_SEARCH_LENGTH = 200;
const IMAGE_COLUMNS = 'id, filename, mime_type, size_bytes, created_at, path';

const imageNotFound = () => new ApiError(404, 'IMAGE_NOT_FOUND', 'Image not found.');
const fileMissing = () => new ApiError(404, 'IMAGE_FILE_MISSING', 'The image\'s file is not on the server.');
const tooLarge = () => new ApiError(413, 'IMAGE_TOO_LARGE', 'Images can be at most 1 MB.');
const typeNotAllowed = () => new ApiError(415, 'IMAGE_TYPE_NOT_ALLOWED',
    'Only PNG, JPEG, GIF, WebP and SVG images are allowed.');
const extensionMismatch = () => new ApiError(400, 'IMAGE_EXTENSION_MISMATCH',
    'The filename\'s extension does not match the image type.');
const quotaExceeded = () => new ApiError(413, 'IMAGE_QUOTA_EXCEEDED', 'This database\'s image storage is full.');

/** The ApiError for one of storeImage's refusals. */
function storeRefusal(error) {
    switch (error.code) {
        case 'IMAGE_TYPE_NOT_ALLOWED': return typeNotAllowed();
        case 'IMAGE_EXTENSION_MISMATCH': return extensionMismatch();
        case 'IMAGE_TOO_LARGE': return tooLarge();
        case 'IMAGE_QUOTA_EXCEEDED': return quotaExceeded();
        default: return error;
    }
}

/* ------------------------------------------------------------------ *
 * Shapes
 * ------------------------------------------------------------------ */

/**
 * The path the app's own links start with: in production the API sits under
 * `/api` on the app's origin, and the editor writes `/api/images/<id>` there
 * (frontend Editor.vue). A bare `/images/<id>` would resolve against the app's
 * origin and miss the API. In development the API has its own origin and the
 * prefix is empty, which the Preview resolves against that origin.
 */
function linkPrefix() {
    const base = apiBaseUrl();
    if (!base) return '';
    try {
        return new URL(base).pathname.replace(/\/+$/, '');
    } catch {
        return '';
    }
}

/** Markdown alt text: brackets and backslashes escaped so the link stays one link. */
function altText(filename) {
    return String(filename || 'Image').replace(/[\\[\]]/g, '\\$&');
}

/** The Markdown that shows an image in a Document of its database. */
export function imageMarkdown(filename, imageId, dbKey) {
    return `![${altText(filename)}](${linkPrefix()}${toCanonicalImageUrl(imageId, dbKey)})`;
}

function imageShape(row, target, usageCount) {
    return {
        id: row.id,
        filename: row.filename,
        mimeType: row.mime_type ?? row.mimeType,
        sizeBytes: Number((row.size_bytes ?? row.sizeBytes) || 0),
        createdAt: row.created_at ?? row.createdAt,
        usageCount,
        url: toCanonicalImageUrl(row.id, target.dbKey),
        markdown: imageMarkdown(row.filename, row.id, target.dbKey),
        space: target.spaceId,
    };
}

function usageDocuments(usage) {
    return usage.notes.map((note) => ({ id: note.id, title: note.title, updatedAt: note.updatedAt }));
}

function usageTemplates(usage) {
    return (usage.templates || []).map((template) => ({ id: template.id, name: template.name, updatedAt: template.updatedAt }));
}

/* ------------------------------------------------------------------ *
 * Finding an image
 * ------------------------------------------------------------------ */

const imageTargetOf = (ctx, target, db = target.db) => databaseImageTarget(target.dbKey, db, ctx.userId);

/**
 * The database holding an image. With `space` given it is that database;
 * without, every reachable database is searched, as for Documents. An image in
 * a space the agent cannot reach is not found.
 */
function locateImage(ctx, space, id) {
    if (typeof id !== 'string' || !validateUuid(id)) throw imageNotFound();
    const candidates = space === undefined || space === null || space === '' ? reachableTargets(ctx) : [resolveOne(ctx, space)];
    for (const target of candidates) {
        const row = findImage(imageTargetOf(ctx, target), id, IMAGE_COLUMNS);
        if (row) return { target, row };
    }
    throw imageNotFound();
}

function storedFile(target, row) {
    const absolutePath = row.path ? resolveStoredImagePath(target.dbKey, row.path) : null;
    if (!absolutePath) throw fileMissing();
    let stat;
    try {
        stat = fs.statSync(absolutePath);
    } catch {
        throw fileMissing();
    }
    if (!stat.isFile()) throw fileMissing();
    return { absolutePath, sizeOnDisk: stat.size };
}

/* ------------------------------------------------------------------ *
 * Reading
 * ------------------------------------------------------------------ */

/** One page of a database's images, with its totals and quota. */
export function listImages(ctx, { space, search, sort, cursor, limit } = {}) {
    requireAgentScope(ctx, 'read');
    const target = resolveOne(ctx, space);
    if (search !== undefined && (typeof search !== 'string' || search.length > MAX_SEARCH_LENGTH)) {
        throw new ApiError(400, 'INVALID_INPUT', 'search must be text of at most 200 characters.');
    }
    if (sort !== undefined && sort !== '' && !IMAGE_LIST_SORTS.includes(sort)) {
        throw new ApiError(400, 'INVALID_INPUT', `sort must be one of ${IMAGE_LIST_SORTS.join(', ')}.`);
    }
    const effectiveSort = sort || 'created_desc';
    let position = null;
    if (cursor !== undefined && cursor !== null && cursor !== '') {
        position = typeof cursor === 'string' ? decodeImageListCursor(cursor) : null;
        if (!position || position.sort !== effectiveSort || !position.id) {
            throw new ApiError(400, 'INVALID_INPUT', 'The cursor is not valid. Use next_cursor from the previous call with the same sort.');
        }
    }
    const imageTarget = imageTargetOf(ctx, target);
    const page = listDatabaseImages(imageTarget, {
        limit, search: (search || '').trim(), sort: effectiveSort, cursor: position,
    });
    return {
        images: page.images.map((image) => ({
            ...image,
            markdown: imageMarkdown(image.filename, image.id, target.dbKey),
            space: target.spaceId,
        })),
        nextCursor: page.nextCursor,
        stats: getImageStats(imageTarget),
        space: target.spaceId,
    };
}

/** An image's metadata and the path of its file, checked to exist inside its upload root. */
export function locateImageFile(ctx, { id, space } = {}) {
    requireAgentScope(ctx, 'read');
    const { target, row } = locateImage(ctx, space, id);
    const { absolutePath, sizeOnDisk } = storedFile(target, row);
    const usageCount = getImageUsageCount(target.db, row.id);
    return { image: imageShape(row, target, usageCount), absolutePath, sizeOnDisk, storedMimeType: row.mime_type };
}

/**
 * An image's metadata and bytes, for a result that carries them (MCP). Limited
 * to the upload limit, and only for a stored type on the upload allow-list.
 */
export function readImage(ctx, { id, space } = {}) {
    requireAgentScope(ctx, 'read');
    const { image, absolutePath, sizeOnDisk, storedMimeType } = locateImageFile(ctx, { id, space });
    if (!isAllowedMime(storedMimeType)) throw typeNotAllowed();
    if (sizeOnDisk > MAX_IMAGE_SIZE_BYTES) throw tooLarge();
    let buffer;
    try {
        buffer = fs.readFileSync(absolutePath);
    } catch {
        throw fileMissing();
    }
    return { image: { ...image, mimeType: String(storedMimeType).toLowerCase() }, buffer };
}

function escapeLike(value) {
    return String(value).replace(/[!%_]/g, '!$&');
}

function sha256Hex(text) {
    return crypto.createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function computeReplacementToken(dbKey, imageId, affectedBodies) {
    const entries = affectedBodies.map((body) => [body.type, body.id, body.updatedAt ?? '', body.contentDigest]);
    const payload = JSON.stringify({ v: 1, dbKey, imageId: String(imageId).toLowerCase(), bodies: entries });
    return `r1:${crypto.createHash('sha256').update(payload, 'utf8').digest('hex')}`;
}

/**
 * Complete, uncapped scan of every current Document (including Trash) and
 * template in `db` that references `imageId` via Markdown image syntax (or an
 * unsupported rendered reference). Used identically by `get_image_usage` with
 * `for_replacement: true` and by `replace_image`.
 */
function scanReplacementUsage(db, target, imageId) {
    const pattern = `%/images/${escapeLike(imageId)}%`;
    const affected = [];

    const noteRows = db.prepare(`
        SELECT id, title, content, updated_at
          FROM notes
         WHERE content LIKE ? ESCAPE '!'
         ORDER BY id ASC
    `).all(pattern);
    for (const row of noteRows) {
        const analysis = analyzeImageReferences(row.content ?? '', imageId, target.spaceId);
        if (analysis.spans.length === 0 && !analysis.unsupported) continue;
        affected.push({
            type: 'document',
            id: row.id,
            title: row.title ?? '',
            updatedAt: row.updated_at ?? null,
            content: row.content ?? '',
            contentDigest: sha256Hex(row.content ?? ''),
            matches: analysis.spans.length,
            unsupported: analysis.unsupported,
        });
    }

    let templateRows;
    try {
        templateRows = db.prepare(`
            SELECT id, name, content, updated_at
              FROM templates
             WHERE content LIKE ? ESCAPE '!'
             ORDER BY id ASC
        `).all(pattern);
    } catch {
        templateRows = [];
    }
    for (const row of templateRows) {
        const analysis = analyzeImageReferences(row.content ?? '', imageId, target.spaceId);
        if (analysis.spans.length === 0 && !analysis.unsupported) continue;
        affected.push({
            type: 'template',
            id: row.id,
            name: row.name ?? '',
            updatedAt: row.updated_at ?? null,
            content: row.content ?? '',
            contentDigest: sha256Hex(row.content ?? ''),
            matches: analysis.spans.length,
            unsupported: analysis.unsupported,
        });
    }

    affected.sort((a, b) => (a.type === b.type ? a.id.localeCompare(b.id) : a.type.localeCompare(b.type)));
    return affected;
}

/**
 * The Documents and templates in the image's database whose text references it. A
 * template counts: Documents made from it would show the image.
 * When `forReplacement` is true, also runs the complete uncapped Markdown parse
 * and attaches `replacement` (with `usageToken` when within REPLACE_BODY_CAP).
 */
export function getImageUsageReport(ctx, { id, space, forReplacement = false } = {}) {
    requireAgentScope(ctx, 'read');
    const { target, row } = locateImage(ctx, space, id);
    const usage = getImageUsage(target.db, row.id, { limit: USAGE_LIST_CAP });
    const base = {
        image: imageShape(row, target, usage.count),
        usageCount: usage.count,
        documentCount: usage.documentCount,
        templateCount: usage.templateCount,
        documents: usageDocuments(usage),
        templates: usageTemplates(usage),
        truncated: usage.documentCount > usage.notes.length || usage.templateCount > usage.templates.length,
    };
    if (!forReplacement) return base;

    const affected = scanReplacementUsage(target.db, target, row.id);
    const count = affected.length;
    const truncated = count > REPLACE_BODY_CAP;
    const shown = truncated ? affected.slice(0, REPLACE_BODY_CAP) : affected;
    const unsupportedCount = affected.filter((item) => item.unsupported).length;
    return {
        ...base,
        replacement: {
            documents: shown
                .filter((item) => item.type === 'document')
                .map(({ id: docId, title, updatedAt, matches, unsupported }) => ({
                    id: docId, title, updatedAt, matches, ...(unsupported ? { unsupported: true } : {}),
                })),
            templates: shown
                .filter((item) => item.type === 'template')
                .map(({ id: tplId, name, updatedAt, matches, unsupported }) => ({
                    id: tplId, name, updatedAt, matches, ...(unsupported ? { unsupported: true } : {}),
                })),
            count,
            truncated,
            unsupportedCount,
            usageToken: truncated ? null : computeReplacementToken(target.dbKey, row.id, affected),
        },
    };
}

/* ------------------------------------------------------------------ *
 * Upload
 * ------------------------------------------------------------------ */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * An SVG document: UTF-8 text whose root element is <svg>, after an optional
 * BOM, XML declaration, comments and a DOCTYPE without an internal subset (no
 * entity definitions).
 */
function looksLikeSvg(buffer) {
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
        return false;
    }
    let rest = text.replace(/^\uFEFF/, '');
    const prolog = /^\s*(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+svg\b[^[>]*>)/i;
    for (let match = prolog.exec(rest); match; match = prolog.exec(rest)) rest = rest.slice(match[0].length);
    rest = rest.trimStart();
    if (!/^<svg[\s/>]/.test(rest)) return false;
    return /<\/svg\s*>\s*$/.test(rest) || /^<svg\b[^>]*\/>\s*$/.test(rest);
}

/** @returns {boolean} the bytes start the way an image of this type does */
export function bytesMatchType(buffer, mimeType) {
    switch (mimeType) {
        case 'image/png':
            return buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE);
        case 'image/jpeg':
            return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
        case 'image/gif': {
            const head = buffer.subarray(0, 6).toString('latin1');
            return head === 'GIF87a' || head === 'GIF89a';
        }
        case 'image/webp':
            return buffer.length >= 12
                && buffer.subarray(0, 4).toString('latin1') === 'RIFF'
                && buffer.subarray(8, 12).toString('latin1') === 'WEBP';
        case 'image/svg+xml':
            return looksLikeSvg(buffer);
        default:
            return false;
    }
}

function requireFilename(value) {
    if (typeof value !== 'string' || !value.trim()) throw new ApiError(400, 'INVALID_INPUT', 'filename is required, for example "diagram.png".');
    const filename = value.trim();
    // eslint-disable-next-line no-control-regex
    if (filename.length > MAX_FILENAME_LENGTH || /[\u0000-\u001f\u007f/\\]/.test(filename)) {
        throw new ApiError(400, 'INVALID_INPUT', 'filename must be one line of at most 255 characters, without slashes.');
    }
    return filename;
}

/** The base64 text of `data` (a data: URL prefix is allowed) as bytes, within the size limit. */
export function decodeImageData(data) {
    if (typeof data !== 'string' || !data) throw new ApiError(400, 'INVALID_INPUT', 'data must be the image\'s bytes as base64 text.');
    // Base64 of the largest allowed image, with room for line breaks and a data: prefix.
    if (data.length > Math.ceil(MAX_IMAGE_SIZE_BYTES / 3) * 4 * 1.1 + 200) throw tooLarge();
    const encoded = data.replace(/^data:[\w.+-]+\/[\w.+-]+;base64,/i, '').replace(/\s+/g, '');
    if (!encoded || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded) || encoded.length % 4 === 1) {
        throw new ApiError(400, 'INVALID_INPUT', 'data must be the image\'s bytes as base64 text.');
    }
    const buffer = Buffer.from(encoded.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (buffer.length > MAX_IMAGE_SIZE_BYTES) throw tooLarge();
    return buffer;
}

/** Refuse a read-only connection or an unreachable space before an upload is read. */
export function assertCanUpload(ctx, space) {
    requireAgentScope(ctx, 'write');
    resolveOne(ctx, space);
}

/**
 * Store an image in a database, with the app's checks (allow-list, extension,
 * 1 MB, quota) through the app's own storing code, after checking the bytes are
 * the declared type. `mimeType` may be left out: the filename's extension says.
 * Give the bytes as `buffer` (multipart) or base64 `data` (JSON, MCP).
 */
export function uploadImage(ctx, { space, filename, mimeType, data, buffer } = {}) {
    requireAgentScope(ctx, 'write');
    const target = resolveOne(ctx, space);
    const name = requireFilename(filename);
    let type;
    if (mimeType === undefined || mimeType === null || mimeType === '') {
        type = allowedMimeForFilename(name);
        if (!type) throw typeNotAllowed();
    } else {
        if (typeof mimeType !== 'string') throw new ApiError(400, 'INVALID_INPUT', 'mimeType must be text.');
        type = mimeType.trim().toLowerCase();
    }
    if (!isAllowedMime(type)) throw typeNotAllowed();
    if (!matchesAllowedExtension(type, name)) throw extensionMismatch();

    const bytes = buffer === undefined ? decodeImageData(data) : buffer;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new ApiError(400, 'INVALID_INPUT', 'The image is empty.');
    if (bytes.length > MAX_IMAGE_SIZE_BYTES) throw tooLarge();
    if (!bytesMatchType(bytes, type)) {
        throw new ApiError(400, 'IMAGE_CONTENT_MISMATCH', 'The bytes are not an image of the declared type.');
    }

    const imageTarget = imageTargetOf(ctx, target, writableDb(target, 'upload-image'));
    let stored;
    try {
        stored = storeImage(imageTarget, { buffer: bytes, originalName: name, mimeType: type });
    } catch (error) {
        if (error instanceof ImageStoreError) throw storeRefusal(error);
        throw error;
    }
    announce(ctx, target);
    return { image: imageShape(stored, target, 0), pruneAfterDays: IMAGE_PRUNE_MIN_AGE_DAYS };
}

/** Normalize a rename filename: repair multipart Latin-1, strip any directory path, check bounds. */
export function normalizeRenameFilename(value) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new ApiError(400, 'INVALID_INPUT', 'filename is required, for example "diagram.png".');
    }
    const repaired = normalizeOriginalFilename(value.trim());
    const base = path.posix.basename(repaired.replace(/\\/g, '/')).trim();
    // eslint-disable-next-line no-control-regex
    if (!base || base === '.' || base === '..' || base.length > MAX_FILENAME_LENGTH || /[\u0000-\u001f\u007f]/.test(base)) {
        throw new ApiError(400, 'INVALID_INPUT', 'filename must be one line of at most 255 characters.');
    }
    return base;
}

/** Rename an image's stored filename without changing any Document. */
export function renameImage(ctx, { id, filename, space } = {}) {
    requireAgentScope(ctx, 'write');
    const normalized = normalizeRenameFilename(filename);
    const { target } = locateImage(ctx, space, id);
    const db = writableDb(target, 'rename-image');
    const imageTarget = imageTargetOf(ctx, target, db);
    const row = findImage(imageTarget, id, IMAGE_COLUMNS);
    if (!row) throw imageNotFound();
    if (!matchesAllowedExtension(row.mime_type, normalized)) throw extensionMismatch();

    const scopeSql = imageTarget.isSpace ? '' : ' AND user_id = ?';
    const scopeParams = imageTarget.isSpace ? [] : [imageTarget.userId];
    db.prepare(`UPDATE images SET filename = ? WHERE id = ?${scopeSql}`).run(normalized, row.id, ...scopeParams);

    announce(ctx, target);
    const updated = findImage(imageTarget, row.id, IMAGE_COLUMNS);
    const usageCount = getImageUsageCount(db, row.id);
    return { image: imageShape(updated, target, usageCount) };
}

const MIME_TO_STORAGE_EXT = new Map([
    ['image/png', '.png'],
    ['image/jpeg', '.jpg'],
    ['image/gif', '.gif'],
    ['image/webp', '.webp'],
    ['image/svg+xml', '.svg'],
]);

function validateReplacementPayload({ filename, mimeType, data, buffer }) {
    const name = requireFilename(filename);
    let type;
    if (mimeType === undefined || mimeType === null || mimeType === '') {
        type = allowedMimeForFilename(name);
        if (!type) throw typeNotAllowed();
    } else {
        if (typeof mimeType !== 'string') throw new ApiError(400, 'INVALID_INPUT', 'mimeType must be text.');
        type = mimeType.trim().toLowerCase();
    }
    if (!isAllowedMime(type)) throw typeNotAllowed();
    if (!matchesAllowedExtension(type, name)) throw extensionMismatch();

    const bytes = buffer === undefined ? decodeImageData(data) : buffer;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new ApiError(400, 'INVALID_INPUT', 'The image is empty.');
    if (bytes.length > MAX_IMAGE_SIZE_BYTES) throw tooLarge();
    if (!bytesMatchType(bytes, type)) {
        throw new ApiError(400, 'IMAGE_CONTENT_MISMATCH', 'The bytes are not an image of the declared type.');
    }
    return { name, type, bytes };
}

function assertReplacementPreconditions(db, target, oldRow, expectedUsageToken, newBytesLength, ctx) {
    const affected = scanReplacementUsage(db, target, oldRow.id);
    if (affected.length > REPLACE_BODY_CAP) {
        throw new ApiError(400, 'IMAGE_REPLACE_TOO_MANY',
            `This image is referenced by ${affected.length} Documents and templates, over the limit of ${REPLACE_BODY_CAP}.`,
            { count: affected.length, limit: REPLACE_BODY_CAP });
    }
    const unsupported = affected.filter((item) => item.unsupported);
    if (unsupported.length > 0) {
        throw new ApiError(400, 'IMAGE_REFERENCE_UNSUPPORTED',
            'One or more Documents or templates reference this image in a form that cannot be rewritten safely.',
            { bodies: unsupported.map(({ type, id, title, name }) => ({ type, id, ...(type === 'document' ? { title } : { name }) })) });
    }
    const currentToken = computeReplacementToken(target.dbKey, oldRow.id, affected);
    if (currentToken !== expectedUsageToken) {
        throw new ApiError(409, 'IMAGE_USAGE_CHANGED',
            'Documents or templates referencing this image changed since you checked usage.');
    }
    for (const item of affected) {
        if (item.type === 'document') {
            try {
                assertNoLiveSession(db, target, item.id);
            } catch (error) {
                if (error instanceof ApiError && error.code === 'DOCUMENT_IN_LIVE_SESSION') {
                    throw new ApiError(409, 'DOCUMENT_IN_LIVE_SESSION', error.message, { documentId: item.id });
                }
                throw error;
            }
        }
    }
    const stats = getImageStats(imageTargetOf(ctx, target, db));
    if (stats.quotaBytes && stats.totalImageBytes + newBytesLength > stats.quotaBytes) {
        throw quotaExceeded();
    }
    return affected;
}

/**
 * Replace an image with new bytes under a new image id, rewriting every safe
 * Markdown image reference in current Documents (including Trash) and templates
 * in the image's database inside one transaction. The old image is left alone
 * to be removed by the daily orphan prune (or by delete_image).
 */
export function replaceImage(ctx, { id, space, filename, mimeType, data, buffer, expectedUsageToken } = {}) {
    requireAgentScope(ctx, 'write');
    if (typeof expectedUsageToken !== 'string' || !expectedUsageToken.trim()) {
        throw new ApiError(400, 'INVALID_INPUT',
            'expected_usage_token is required. Call get_image_usage with for_replacement: true first.');
    }
    const token = expectedUsageToken.trim();
    const { name, type, bytes } = validateReplacementPayload({ filename, mimeType, data, buffer });
    const { target, row: preflightRow } = locateImage(ctx, space, id);

    // Step 1: preflight checks and acquire writable DB before writing anything to disk.
    assertReplacementPreconditions(target.db, target, preflightRow, token, bytes.length, ctx);
    const db = writableDb(target, 'replace-image');
    const imageTarget = imageTargetOf(ctx, target, db);

    const targetRoot = resolveDatabaseUploadRoot(target.dbKey);
    fs.mkdirSync(targetRoot, { recursive: true });
    const relativePath = `${uuidv4()}${MIME_TO_STORAGE_EXT.get(type) || '.bin'}`;
    const absolutePath = path.join(targetRoot, relativePath);
    fs.writeFileSync(absolutePath, bytes, { flag: 'wx' });

    const newImageId = uuidv4();
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const now = new Date().toISOString();

    const changedDocuments = [];
    const changedTemplates = [];

    // Step 2: one IMMEDIATE write transaction rechecks everything under the write lock.
    try {
        db.transaction(() => {
            const currentOld = findImage(imageTarget, preflightRow.id, IMAGE_COLUMNS);
            if (!currentOld) throw imageNotFound();
            const affected = assertReplacementPreconditions(db, target, currentOld, token, bytes.length, ctx);

            db.prepare(`
                INSERT INTO images (id, user_id, filename, mime_type, path, size_bytes, sha256, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(newImageId, imageTarget.userId, name, type, relativePath, bytes.length, sha256, now);

            for (const item of affected) {
                const rewritten = rewriteImageReferences(item.content, {
                    oldImageId: currentOld.id,
                    newImageId,
                    spaceId: target.spaceId,
                });
                if (rewritten.unsupported) {
                    throw new ApiError(400, 'IMAGE_REFERENCE_UNSUPPORTED',
                        'One or more Documents or templates reference this image in a form that cannot be rewritten safely.');
                }
                if (rewritten.replacedCount === 0) continue;

                if (item.type === 'document') {
                    snapshotBefore(db, { id: item.id, title: item.title, content: item.content });
                    db.prepare('UPDATE notes SET content = ?, updated_at = ? WHERE id = ?')
                        .run(rewritten.content, now, item.id);
                    snapshotAfter(db, item.id, item.title, rewritten.content, ctx);
                    changedDocuments.push({ id: item.id, title: item.title, updatedAt: now });
                } else {
                    db.prepare('UPDATE templates SET content = ?, updated_at = ? WHERE id = ?')
                        .run(rewritten.content, now, item.id);
                    changedTemplates.push({ id: item.id, name: item.name, updatedAt: now });
                }
            }
        }).immediate();
    } catch (error) {
        // Step 3 (rollback): remove the new file; old image, rows and revisions are untouched.
        try {
            fs.unlinkSync(absolutePath);
        } catch (unlinkErr) {
            if (unlinkErr?.code !== 'ENOENT') {
                console.error('[images] Failed to clean up replaced image file after rollback:', unlinkErr);
            }
        }
        throw error;
    }

    // Step 3 (commit): announce once.
    announce(ctx, target);
    const newRow = findImage(imageTarget, newImageId, IMAGE_COLUMNS);
    const usageCount = changedDocuments.length + changedTemplates.length;
    return {
        image: imageShape(newRow, target, usageCount),
        replacedImageId: preflightRow.id,
        documents: changedDocuments,
        templates: changedTemplates,
        pruneAfterDays: IMAGE_PRUNE_MIN_AGE_DAYS,
    };
}

/* ------------------------------------------------------------------ *
 * Delete
 * ------------------------------------------------------------------ */

/**
 * Delete an image no Document in its database references: the row and the
 * file, through the app's own deletion. Permanent. Refused while in use.
 */
export function deleteImage(ctx, { id, space } = {}) {
    requireAgentScope(ctx, 'write');
    const { target } = locateImage(ctx, space, id);
    const db = writableDb(target, 'delete-image');
    const imageTarget = imageTargetOf(ctx, target, db);
    const row = findImage(imageTarget, id, IMAGE_COLUMNS);
    if (!row) throw imageNotFound();

    const usage = getImageUsage(db, row.id, { limit: USAGE_LIST_CAP });
    if (usage.count > 0) {
        throw new ApiError(409, 'IMAGE_IN_USE', 'Documents or templates still reference this image.', {
            usageCount: usage.count,
            documents: usageDocuments(usage),
            templates: usageTemplates(usage),
        });
    }

    const deletion = deleteImageRecordAndFile({ target: imageTarget, imageId: row.id });
    if (!deletion.deleted) throw deletion.reason === 'not-found' ? imageNotFound() : fileMissing();
    console.info('[images]', JSON.stringify({
        event: 'image_prune_delete',
        dbKind: target.kind === 'space' ? 'space' : 'user',
        imageId: `${String(row.id).slice(0, 2)}…${String(row.id).slice(-2)}`,
        reason: 'api-delete',
        syncBit: 0,
    }));
    announce(ctx, target);
    return { deleted: true, image: imageShape(row, target, 0) };
}
