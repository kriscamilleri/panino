// Named preview and print styles in the v1 API
// (docs/specs/proposed/ai-mcp-templates-images-tags.md §4.10):
// list, read (named or library Default), create, update, rename (with optional
// atomic Document front-matter rewrite), delete, and set folder/template defaults.
import {
    PRINT_ELEMENT_KEYS,
    PRINT_SETTING_KEYS,
    validatePrintStyleValue,
} from '@panino/content-merge/print-style-rules';
import { FRONT_MATTER_SCAN_CHARS } from '@panino/content-merge/property-filter';
import { DEFAULT_PREVIEW_STYLES, DEFAULT_PRINT_STYLES } from '@panino/content-merge/style-defaults';
import {
    ASSIGNMENT_TARGETS,
    assignmentId,
    defaultStylesFor,
    isStyleKind,
    MAX_STYLES_JSON_BYTES,
    normalizeStyleName,
    parseStyleValues,
    readDocumentStyleNames,
    STYLE_KINDS,
    styleNameError,
    writeDocumentStyleNames,
} from '@panino/content-merge/style-presets';
import * as csstree from 'css-tree';
import { Buffer } from 'node:buffer';
import { v4 as uuidv4 } from 'uuid';
import { styleLibrary } from '../../documentPdf.js';
import { sanitizeHeaderFooterHtml } from '../../pdf.js';
import { CSS_LIMITS, CssBudget, sanitizeDeclarations, sanitizeStylesheet } from '../../pdfSanitize.js';
import { buildFolderIndex } from './keyUtils.js';
import {
    announce,
    ApiError,
    assertBodySize,
    assertExpected,
    assertNoLiveSession,
    PROPERTY_SCAN_CAP,
    reachableTargets,
    readFolders,
    requireAgentScope,
    resolveMany,
    resolveOne,
    snapshotAfter,
    snapshotBefore,
    trashFolderIds,
    writableDb,
} from './serviceCore.js';

export const STYLE_RENAME_DOCUMENT_CAP = 200;
export const STYLE_IMPACT_LIST_CAP = 50;

const ELEMENT_KEY_SET = new Set(PRINT_ELEMENT_KEYS);
const PREVIEW_KEY_SET = new Set([...PRINT_ELEMENT_KEYS, 'customCSS', 'googleFontFamily']);
const PRINT_KEY_SET = new Set([...PRINT_ELEMENT_KEYS, ...PRINT_SETTING_KEYS]);
const HTML_KEYS = new Set(['printHeaderHtml', 'printFooterHtml']);
const FREE_TEXT_KEYS = new Set(['customCSS', 'printHeaderHtml', 'printFooterHtml']);

const styleNotFound = () => new ApiError(404, 'STYLE_NOT_FOUND', 'Style not found.');

function requireStyleKind(kind) {
    if (!isStyleKind(kind)) {
        throw new ApiError(400, 'INVALID_INPUT', `kind must be one of ${STYLE_KINDS.join(', ')}.`);
    }
    return kind;
}

function allowedKeysFor(kind) {
    return kind === 'print' ? PRINT_KEY_SET : PREVIEW_KEY_SET;
}

/** Parse `values` from either a plain object (REST) or a JSON string (MCP). */
export function parseValuesInput(values, { required = false } = {}) {
    if (values === undefined || values === null || values === '') {
        if (required) throw new ApiError(400, 'INVALID_INPUT', 'values is required and must be a JSON object of style settings.');
        return {};
    }
    let parsed = values;
    if (typeof parsed === 'string') {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            throw new ApiError(400, 'INVALID_INPUT', 'values must be a JSON object of style settings.');
        }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new ApiError(400, 'INVALID_INPUT', 'values must be an object of style settings.');
    }
    if (required && Object.keys(parsed).length === 0) {
        throw new ApiError(400, 'INVALID_INPUT', 'values must include at least one style key.');
    }
    return parsed;
}

/** Canonical csstree serialization without pruning, to detect whether sanitization actually altered CSS. */
function canonicalCss(css, context) {
    let errors = 0;
    try {
        const ast = csstree.parse(css, {
            context,
            positions: false,
            parseValue: true,
            parseAtrulePrelude: true,
            parseRulePrelude: true,
            parseCustomProperty: true,
            onParseError() {
                errors += 1;
                if (errors > CSS_LIMITS.maxParseErrors) throw new Error('too many CSS parse errors');
            },
        });
        return csstree.generate(ast);
    } catch {
        return null;
    }
}

/**
 * Validate and sanitize a single style value for `kind`.
 * Returns `{ ok: true, value, cleaned }` or `{ ok: false, reason }`.
 */
function validateAndSanitizeOne(kind, key, rawValue, budget) {
    if (key === 'googleFontFamily') {
        if (typeof rawValue !== 'string') {
            return { ok: false, reason: 'must be text' };
        }
        if (rawValue.trim() === '') {
            return { ok: true, value: '', cleaned: false };
        }
        const checked = validatePrintStyleValue('googleFontFamily', rawValue);
        if (!checked.ok) return { ok: false, reason: checked.reason };
        if (checked.dropped?.length) {
            return { ok: false, reason: `invalid font family: ${checked.dropped.join(', ')}` };
        }
        return { ok: true, value: checked.value, cleaned: false };
    }

    if (ELEMENT_KEY_SET.has(key)) {
        if (typeof rawValue !== 'string') return { ok: false, reason: 'must be text' };
        if (rawValue.trim() === '') return { ok: true, value: '', cleaned: false };
        const cleaned = sanitizeDeclarations(rawValue, budget);
        const canonical = canonicalCss(rawValue, 'declarationList');
        const changed = canonical === null || cleaned !== canonical;
        return { ok: true, value: changed ? cleaned : rawValue, cleaned: changed };
    }

    if (key === 'customCSS') {
        if (typeof rawValue !== 'string') return { ok: false, reason: 'must be text' };
        if (rawValue.trim() === '') return { ok: true, value: '', cleaned: false };
        const cleaned = sanitizeStylesheet(rawValue, budget);
        const canonical = canonicalCss(rawValue, 'stylesheet');
        const changed = canonical === null || cleaned !== canonical;
        return { ok: true, value: changed ? cleaned : rawValue, cleaned: changed };
    }

    if (HTML_KEYS.has(key)) {
        if (typeof rawValue !== 'string') return { ok: false, reason: 'must be text' };
        if (rawValue === '') return { ok: true, value: '', cleaned: false };
        const cleaned = sanitizeHeaderFooterHtml(rawValue, budget);
        return { ok: true, value: cleaned, cleaned: cleaned !== rawValue };
    }

    // Structured print settings (pageMargin, headerHeight, headerAlign, pageSize, booleans, etc.).
    const checked = validatePrintStyleValue(key, rawValue);
    if (!checked.ok) return { ok: false, reason: checked.reason };
    return { ok: true, value: checked.value, cleaned: false };
}

/**
 * Prepare and sanitize style values for storage, separating agent-sent values
 * from inherited values (existing stored values or `based_on` values).
 *
 * - Unknown keys for `kind` fail with STYLE_KEY_UNKNOWN.
 * - Invalid agent values fail with STYLE_VALUE_INVALID.
 * - Agent values that change under cleaning are cleaned and reported in `cleanedKeys`.
 * - Inherited values that fail validation or would change under cleaning fail with
 *   STYLE_INHERITED_UNSAFE unless `allowCleanup` is true; with `allowCleanup: true`,
 *   they are cleaned and reported separately in `cleanedInheritedKeys`.
 * - Serialized JSON over 200 KB fails with STYLES_TOO_LARGE.
 */
export function prepareStyleValues({ kind, baseValues = {}, agentValues = {}, allowCleanup = false }) {
    const allowed = allowedKeysFor(kind);
    const defaults = defaultStylesFor(kind);

    // 1. Refuse unknown keys sent by the agent.
    const unknownKeys = Object.keys(agentValues).filter((key) => !allowed.has(key));
    if (unknownKeys.length > 0) {
        throw new ApiError(400, 'STYLE_KEY_UNKNOWN',
            `Unknown style key${unknownKeys.length === 1 ? '' : 's'} for ${kind}: ${unknownKeys.join(', ')}.`,
            { keys: unknownKeys, kind });
    }

    // Check raw payload size before sanitization so > 200 KB fails with STYLES_TOO_LARGE
    // rather than being silently truncated by CSS_LIMITS.
    const rawCombined = { ...defaults, ...baseValues, ...agentValues };
    if (Buffer.byteLength(JSON.stringify(rawCombined), 'utf8') > MAX_STYLES_JSON_BYTES) {
        throw new ApiError(413, 'STYLES_TOO_LARGE', 'These styles are too large to save (over 200 KB).');
    }

    const budget = new CssBudget();
    const finalValues = { ...defaults };
    const cleanedKeys = [];
    const cleanedInheritedKeys = [];
    const unsafeInheritedKeys = [];

    // 2. Check inherited keys that the agent is NOT overwriting.
    const inheritedKeys = Object.keys(baseValues).filter(
        (key) => allowed.has(key) && !Object.hasOwn(agentValues, key),
    );
    for (const key of inheritedKeys) {
        const raw = baseValues[key];
        if (raw === undefined || raw === null) continue;
        // Skip empty string on non-free-text structured keys when reading legacy stored objects.
        if (raw === '' && !FREE_TEXT_KEYS.has(key) && !ELEMENT_KEY_SET.has(key) && key !== 'googleFontFamily') {
            continue;
        }
        const checked = validateAndSanitizeOne(kind, key, raw, budget);
        if (!checked.ok || checked.cleaned) {
            if (!allowCleanup) {
                unsafeInheritedKeys.push(key);
            } else {
                cleanedInheritedKeys.push(key);
                if (checked.ok) {
                    finalValues[key] = checked.value;
                } else if (Object.hasOwn(defaults, key)) {
                    finalValues[key] = defaults[key];
                } else {
                    delete finalValues[key];
                }
            }
        } else {
            finalValues[key] = checked.value;
        }
    }

    if (unsafeInheritedKeys.length > 0) {
        throw new ApiError(400, 'STYLE_INHERITED_UNSAFE',
            `Existing inherited style values would change under cleaning or are invalid: ${unsafeInheritedKeys.join(', ')}.`,
            { keys: unsafeInheritedKeys });
    }

    // 3. Validate and clean agent-sent keys.
    for (const [key, raw] of Object.entries(agentValues)) {
        if (raw === null) {
            // null restores the built-in default (or removes optional key like pageSize).
            if (Object.hasOwn(defaults, key)) finalValues[key] = defaults[key];
            else delete finalValues[key];
            continue;
        }
        if (raw === undefined) continue;
        const checked = validateAndSanitizeOne(kind, key, raw, budget);
        if (!checked.ok) {
            throw new ApiError(400, 'STYLE_VALUE_INVALID',
                `Invalid value for "${key}": ${checked.reason}.`,
                { key, reason: checked.reason });
        }
        if (checked.cleaned) cleanedKeys.push(key);
        finalValues[key] = checked.value;
    }

    // 4. Serialize and enforce 200 KB limit.
    const json = JSON.stringify(finalValues);
    if (Buffer.byteLength(json, 'utf8') > MAX_STYLES_JSON_BYTES) {
        throw new ApiError(413, 'STYLES_TOO_LARGE', 'These styles are too large to save (over 200 KB).');
    }

    return { values: finalValues, json, cleanedKeys, cleanedInheritedKeys };
}

function readStoredPresetValues(row) {
    const parsed = parseStyleValues(row.styles, row.kind);
    // Preserve optional print keys like `pageSize` if stored in the JSON.
    if (row.kind === 'print' && typeof row.styles === 'string') {
        try {
            const raw = JSON.parse(row.styles);
            if (raw && typeof raw === 'object' && typeof raw.pageSize === 'string') {
                parsed.pageSize = raw.pageSize;
            }
        } catch {
            // ignore
        }
    }
    return parsed;
}

function readRawStoredObject(row) {
    if (typeof row.styles !== 'string') return {};
    try {
        const raw = JSON.parse(row.styles);
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    } catch {
        return {};
    }
}

function readDefaultSettingsStyle(db, kind) {
    const settingId = kind === 'print' ? 'printStyles' : 'customStyles';
    let saved = null;
    try {
        const row = db.prepare('SELECT value FROM settings WHERE id = ?').get(settingId);
        if (row?.value) {
            const parsed = JSON.parse(row.value);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) saved = parsed;
        }
    } catch {
        saved = null;
    }
    const defaults = kind === 'print' ? DEFAULT_PRINT_STYLES : DEFAULT_PREVIEW_STYLES;
    return {
        custom: Boolean(saved),
        raw: saved || {},
        values: saved ? parseStyleValues(saved, kind) : { ...defaults },
    };
}

function readPresetsOfKind(db, kind) {
    try {
        return db.prepare('SELECT id, kind, name, styles, created_at, updated_at FROM style_presets WHERE kind = ? ORDER BY name COLLATE NOCASE ASC')
            .all(kind);
    } catch {
        return [];
    }
}

function readPresetById(db, id) {
    try {
        return db.prepare('SELECT id, kind, name, styles, created_at, updated_at FROM style_presets WHERE id = ?').get(id) || null;
    } catch {
        return null;
    }
}

function locateStyle(ctx, space, id) {
    if (typeof id !== 'string' || !id || id.length > 200) throw styleNotFound();
    const candidates = space === undefined || space === null || space === '' ? reachableTargets(ctx) : [resolveOne(ctx, space)];
    for (const target of candidates) {
        const row = readPresetById(target.db, id);
        if (row && isStyleKind(row.kind)) return { target, row };
    }
    throw styleNotFound();
}

function assertValidStyleName(name, existingOfKind, ignoreId = null) {
    const normalized = normalizeStyleName(name);
    const error = styleNameError(normalized, existingOfKind, ignoreId);
    if (!error) return normalized;
    if (error.includes('already exists')) {
        throw new ApiError(409, 'STYLE_NAME_TAKEN', error);
    }
    throw new ApiError(400, 'STYLE_NAME_INVALID', error);
}

/**
 * Capped scan (5000 Documents) counting front matter style references per kind
 * (normalized lowercase name -> count) in one database (excluding Trash).
 */
function scanDocumentStyleCounts(db) {
    const folders = readFolders(db);
    const folderIndex = buildFolderIndex(folders);
    const excluded = trashFolderIds(folders, folderIndex);
    const rows = db.prepare(`
        SELECT substr(coalesce(content, ''), 1, ${FRONT_MATTER_SCAN_CHARS}) AS head
          FROM notes
         WHERE (folder_id IS NULL OR folder_id NOT IN (SELECT value FROM json_each(?)))
         ORDER BY coalesce(updated_at, '') DESC, id DESC
         LIMIT ?
    `).all(JSON.stringify(excluded), PROPERTY_SCAN_CAP + 1);

    const scanTruncated = rows.length > PROPERTY_SCAN_CAP;
    const counts = { preview: new Map(), print: new Map() };
    for (const row of rows.slice(0, PROPERTY_SCAN_CAP)) {
        const names = readDocumentStyleNames(row.head ?? '');
        for (const kind of STYLE_KINDS) {
            const norm = normalizeStyleName(names[kind]).toLowerCase();
            if (norm) counts[kind].set(norm, (counts[kind].get(norm) || 0) + 1);
        }
    }
    return { counts, scanTruncated };
}

/**
 * Capped scan (5000 Documents) listing Documents whose front matter names `styleName`
 * for `kind`, up to `STYLE_IMPACT_LIST_CAP` (50) with remainder count.
 */
function scanAffectedDocumentsCapped(db, kind, styleName) {
    const wanted = normalizeStyleName(styleName).toLowerCase();
    const rows = db.prepare(`
        SELECT id, title, updated_at, substr(coalesce(content, ''), 1, ${FRONT_MATTER_SCAN_CHARS}) AS head
          FROM notes
         WHERE content LIKE '%-style%'
         ORDER BY coalesce(updated_at, '') DESC, id DESC
         LIMIT ?
    `).all(PROPERTY_SCAN_CAP + 1);

    const scanTruncated = rows.length > PROPERTY_SCAN_CAP;
    const matched = [];
    for (const row of rows.slice(0, PROPERTY_SCAN_CAP)) {
        const names = readDocumentStyleNames(row.head ?? '');
        if (normalizeStyleName(names[kind]).toLowerCase() === wanted) {
            matched.push({ id: row.id, title: row.title ?? '', updatedAt: row.updated_at });
        }
    }
    return {
        documents: matched.slice(0, STYLE_IMPACT_LIST_CAP),
        totalMatched: matched.length,
        remainingCount: Math.max(0, matched.length - STYLE_IMPACT_LIST_CAP),
        scanTruncated,
    };
}

/**
 * Uncapped scan of EVERY Document in `db` (including Trash) naming `styleName`
 * for `kind`. Used before the write lock by `rename_style` with `update_documents: true`.
 */
function scanAffectedDocumentsUncapped(db, kind, styleName) {
    const wanted = normalizeStyleName(styleName).toLowerCase();
    const rows = db.prepare(`
        SELECT id, title, content, updated_at
          FROM notes
         WHERE content LIKE '%-style%'
         ORDER BY id ASC
    `).all();
    const matched = [];
    for (const row of rows) {
        const names = readDocumentStyleNames(row.content ?? '');
        if (normalizeStyleName(names[kind]).toLowerCase() === wanted) {
            matched.push(row);
        }
    }
    return matched;
}

/* ------------------------------------------------------------------ *
 * Operations
 * ------------------------------------------------------------------ */

/** List named styles across reachable databases (or one with `space`), optionally filtered by `kind`. */
export function listStyles(ctx, { space, kind } = {}) {
    requireAgentScope(ctx, 'read');
    const filterKind = kind !== undefined && kind !== null && kind !== '' ? requireStyleKind(kind) : null;
    const databases = [];

    for (const target of resolveMany(ctx, space)) {
        const db = target.db;
        const folders = readFolders(db);
        const folderIndex = buildFolderIndex(folders);
        const folderIds = new Set(folders.map((folder) => folder.id));
        const templates = (() => {
            try {
                return db.prepare('SELECT id, name FROM templates').all();
            } catch {
                return [];
            }
        })();
        const templateById = new Map(templates.map((t) => [t.id, t.name ?? '']));

        const { counts, scanTruncated } = scanDocumentStyleCounts(db);
        let presetRows;
        let assignmentRows;
        try {
            presetRows = db.prepare(
                filterKind
                    ? 'SELECT id, kind, name, updated_at FROM style_presets WHERE kind = ? ORDER BY kind ASC, name COLLATE NOCASE ASC'
                    : 'SELECT id, kind, name, updated_at FROM style_presets ORDER BY kind ASC, name COLLATE NOCASE ASC',
            ).all(...(filterKind ? [filterKind] : []));
            assignmentRows = db.prepare('SELECT target_type, target_id, kind, preset_id FROM style_assignments WHERE preset_id IS NOT NULL').all();
        } catch {
            presetRows = [];
            assignmentRows = [];
        }

        const foldersByPreset = new Map();
        const templatesByPreset = new Map();
        for (const a of assignmentRows) {
            if (!a.preset_id) continue;
            if (a.target_type === 'folder' && folderIds.has(a.target_id)) {
                if (!foldersByPreset.has(a.preset_id)) foldersByPreset.set(a.preset_id, []);
                foldersByPreset.get(a.preset_id).push({ id: a.target_id, path: folderIndex.pathOf(a.target_id) });
            } else if (a.target_type === 'template' && templateById.has(a.target_id)) {
                if (!templatesByPreset.has(a.preset_id)) templatesByPreset.set(a.preset_id, []);
                templatesByPreset.get(a.preset_id).push({ id: a.target_id, name: templateById.get(a.target_id) });
            }
        }

        const styles = presetRows
            .filter((row) => isStyleKind(row.kind))
            .map((row) => {
                const norm = normalizeStyleName(row.name).toLowerCase();
                return {
                    id: row.id,
                    kind: row.kind,
                    name: row.name,
                    updatedAt: row.updated_at,
                    defaultFolders: foldersByPreset.get(row.id) || [],
                    defaultTemplates: templatesByPreset.get(row.id) || [],
                    documentCount: counts[row.kind].get(norm) || 0,
                    documentCountTruncated: scanTruncated,
                };
            });

        const previewDefault = readDefaultSettingsStyle(db, 'preview');
        const printDefault = readDefaultSettingsStyle(db, 'print');
        databases.push({
            space: target.spaceId,
            spaceName: target.name,
            styles,
            defaults: {
                preview: previewDefault.custom ? 'custom' : 'built-in',
                print: printDefault.custom ? 'custom' : 'built-in',
            },
            scanTruncated,
        });
    }

    return { databases };
}

/** Read one named style by id, or the library's read-only Default style (`isDefault: true` + `kind`). */
export function getStyle(ctx, { id, isDefault = false, kind, space } = {}) {
    requireAgentScope(ctx, 'read');
    if (isDefault) {
        const validKind = requireStyleKind(kind);
        const target = resolveOne(ctx, space);
        const def = readDefaultSettingsStyle(target.db, validKind);
        return {
            style: {
                id: null,
                isDefault: true,
                readOnly: true,
                kind: validKind,
                name: 'Default',
                source: def.custom ? 'custom' : 'built-in',
                space: target.spaceId,
                values: def.values,
            },
        };
    }
    const { target, row } = locateStyle(ctx, space, id);
    return {
        style: {
            id: row.id,
            isDefault: false,
            readOnly: false,
            kind: row.kind,
            name: row.name,
            space: target.spaceId,
            updatedAt: row.updated_at,
            values: readStoredPresetValues(row),
        },
    };
}

/** Create a new named preview or print style in one database. */
export function createStyle(ctx, { kind, name, values, basedOn, allowCleanup = false, space } = {}) {
    requireAgentScope(ctx, 'write');
    if (allowCleanup !== undefined && typeof allowCleanup !== 'boolean') {
        throw new ApiError(400, 'INVALID_INPUT', 'allow_cleanup must be true or false.');
    }
    const validKind = requireStyleKind(kind);
    const target = resolveOne(ctx, space);
    const agentValues = parseValuesInput(values, { required: false });
    const db = writableDb(target, 'create-style');

    let created;
    let cleanedKeys;
    let cleanedInheritedKeys;

    db.transaction(() => {
        const existingOfKind = readPresetsOfKind(db, validKind);
        const normalizedName = assertValidStyleName(name, existingOfKind);

        let baseValues = {};
        if (basedOn !== undefined && basedOn !== null && basedOn !== '') {
            if (typeof basedOn !== 'string') {
                throw new ApiError(400, 'INVALID_INPUT', 'based_on must be a style id or "default".');
            }
            if (basedOn === 'default') {
                baseValues = readDefaultSettingsStyle(db, validKind).raw;
            } else {
                const sourceRow = readPresetById(db, basedOn);
                if (!sourceRow) throw styleNotFound();
                if (sourceRow.kind !== validKind) {
                    throw new ApiError(400, 'STYLE_KIND_MISMATCH',
                        `That is a ${sourceRow.kind} style, not a ${validKind} style.`);
                }
                baseValues = readRawStoredObject(sourceRow);
            }
        }

        const prepared = prepareStyleValues({
            kind: validKind,
            baseValues,
            agentValues,
            allowCleanup: allowCleanup === true,
        });
        cleanedKeys = prepared.cleanedKeys;
        cleanedInheritedKeys = prepared.cleanedInheritedKeys;

        const id = uuidv4();
        const now = new Date().toISOString();
        db.prepare(`
            INSERT INTO style_presets (id, kind, name, styles, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, validKind, normalizedName, prepared.json, now, now);

        created = {
            id,
            kind: validKind,
            name: normalizedName,
            space: target.spaceId,
            updatedAt: now,
        };
    })();

    announce(ctx, target);
    return { style: created, cleanedKeys, cleanedInheritedKeys };
}

/** Update an existing named style's values (merging over stored values; null resets a key). */
export function updateStyle(ctx, { id, values, allowCleanup = false, expectedUpdatedAt, space } = {}) {
    requireAgentScope(ctx, 'write');
    if (allowCleanup !== undefined && typeof allowCleanup !== 'boolean') {
        throw new ApiError(400, 'INVALID_INPUT', 'allow_cleanup must be true or false.');
    }
    const agentValues = parseValuesInput(values, { required: true });
    const { target } = locateStyle(ctx, space, id);
    const db = writableDb(target, 'update-style');

    let updated;
    let cleanedKeys;
    let cleanedInheritedKeys;

    db.transaction(() => {
        const current = readPresetById(db, id);
        if (!current) throw styleNotFound();
        assertExpected(current, expectedUpdatedAt, 'style');

        const baseValues = readRawStoredObject(current);
        const prepared = prepareStyleValues({
            kind: current.kind,
            baseValues,
            agentValues,
            allowCleanup: allowCleanup === true,
        });
        cleanedKeys = prepared.cleanedKeys;
        cleanedInheritedKeys = prepared.cleanedInheritedKeys;

        const now = new Date().toISOString();
        db.prepare('UPDATE style_presets SET styles = ?, updated_at = ? WHERE id = ?')
            .run(prepared.json, now, id);

        updated = {
            id: current.id,
            kind: current.kind,
            name: current.name,
            space: target.spaceId,
            updatedAt: now,
        };
    })();

    announce(ctx, target);
    const { counts, scanTruncated } = scanDocumentStyleCounts(db);
    const folderCount = Number(
        db.prepare("SELECT COUNT(*) AS c FROM style_assignments WHERE target_type = 'folder' AND preset_id = ?").get(id)?.c || 0,
    );
    const norm = normalizeStyleName(updated.name).toLowerCase();
    return {
        style: updated,
        cleanedKeys,
        cleanedInheritedKeys,
        impact: {
            documentCount: counts[updated.kind].get(norm) || 0,
            folderCount,
            scanTruncated,
        },
    };
}

/**
 * Rename a named style. Without `updateDocuments`, lists Documents whose front
 * matter still names the old name. With `updateDocuments: true`, atomically
 * rewrites those Documents' front matter inside one transaction with the rename.
 */
export function renameStyle(ctx, { id, name, updateDocuments = false, expectedUpdatedAt, space } = {}) {
    requireAgentScope(ctx, 'write');
    if (typeof updateDocuments !== 'boolean') {
        throw new ApiError(400, 'INVALID_INPUT', 'update_documents must be true or false.');
    }
    const { target, row: initialRow } = locateStyle(ctx, space, id);
    const db = writableDb(target, 'rename-style');

    // Quick pre-lock checks.
    assertExpected(initialRow, expectedUpdatedAt, 'style');
    const existingPre = readPresetsOfKind(db, initialRow.kind);
    const normalizedName = assertValidStyleName(name, existingPre, initialRow.id);

    if (!updateDocuments) {
        const now = new Date().toISOString();
        let oldName;
        db.transaction(() => {
            const current = readPresetById(db, id);
            if (!current) throw styleNotFound();
            assertExpected(current, expectedUpdatedAt, 'style');
            assertValidStyleName(normalizedName, readPresetsOfKind(db, current.kind), current.id);
            oldName = current.name;
            db.prepare('UPDATE style_presets SET name = ?, updated_at = ? WHERE id = ?')
                .run(normalizedName, now, id);
        })();

        announce(ctx, target);
        const affected = scanAffectedDocumentsCapped(db, initialRow.kind, oldName);
        return {
            style: { id: initialRow.id, kind: initialRow.kind, name: normalizedName, space: target.spaceId, updatedAt: now },
            previousName: oldName,
            updatedDocuments: [],
            leftBehind: affected,
        };
    }

    // With updateDocuments: true — scan BEFORE the write lock, uncapped.
    const candidates = scanAffectedDocumentsUncapped(db, initialRow.kind, initialRow.name);
    if (candidates.length > STYLE_RENAME_DOCUMENT_CAP) {
        throw new ApiError(400, 'STYLE_RENAME_TOO_MANY',
            `${candidates.length} Documents name this style, over the limit of ${STYLE_RENAME_DOCUMENT_CAP}.`,
            { count: candidates.length, limit: STYLE_RENAME_DOCUMENT_CAP });
    }
    for (const doc of candidates) {
        assertNoLiveSession(db, target, doc.id);
    }

    const candidateById = new Map(candidates.map((doc) => [doc.id, doc]));
    const now = new Date().toISOString();
    const rewrittenDocs = [];
    let oldName;

    db.transaction(() => {
        const current = readPresetById(db, id);
        if (!current) throw styleNotFound();
        assertExpected(current, expectedUpdatedAt, 'style');
        if (normalizeStyleName(current.name).toLowerCase() !== normalizeStyleName(initialRow.name).toLowerCase()) {
            throw new ApiError(409, 'STYLE_RENAME_CHANGED', 'The style changed during the rename. Retry.');
        }
        assertValidStyleName(normalizedName, readPresetsOfKind(db, current.kind), current.id);
        oldName = current.name;

        // Re-run prefilter under an IMMEDIATE write lock: check every candidate's updated_at,
        // and check any newly-appearing prefilter row using the same full front-matter parser
        // as preflight so Documents with large front matter (> 16 KiB) are never missed.
        const currentPrefilter = db.prepare("SELECT id, updated_at FROM notes WHERE content LIKE '%-style%'").all();
        const prefilterMap = new Map(currentPrefilter.map((row) => [row.id, row.updated_at]));

        for (const [docId, candidate] of candidateById) {
            if (!prefilterMap.has(docId) || prefilterMap.get(docId) !== candidate.updated_at) {
                throw new ApiError(409, 'STYLE_RENAME_CHANGED',
                    'Documents naming this style changed during the rename. Nothing was renamed.');
            }
        }
        const wantedOld = normalizeStyleName(oldName).toLowerCase();
        for (const row of currentPrefilter) {
            if (candidateById.has(row.id)) continue;
            const fullRow = db.prepare('SELECT content FROM notes WHERE id = ?').get(row.id);
            const names = readDocumentStyleNames(fullRow?.content ?? '');
            if (normalizeStyleName(names[current.kind]).toLowerCase() === wantedOld) {
                throw new ApiError(409, 'STYLE_RENAME_CHANGED',
                    'A Document started naming this style during the rename. Nothing was renamed.');
            }
        }

        // Re-check live sessions under write lock.
        for (const candidate of candidates) {
            assertNoLiveSession(db, target, candidate.id);
        }

        db.prepare('UPDATE style_presets SET name = ?, updated_at = ? WHERE id = ?')
            .run(normalizedName, now, id);

        for (const candidate of candidates) {
            const nextContent = writeDocumentStyleNames(candidate.content ?? '', { [current.kind]: normalizedName });
            assertBodySize(nextContent);
            snapshotBefore(db, candidate);
            db.prepare('UPDATE notes SET content = ?, updated_at = ? WHERE id = ?')
                .run(nextContent, now, candidate.id);
            snapshotAfter(db, candidate.id, candidate.title, nextContent, ctx);
            rewrittenDocs.push({ id: candidate.id, title: candidate.title ?? '', updatedAt: now });
        }
    }).immediate();

    announce(ctx, target);
    return {
        style: { id: initialRow.id, kind: initialRow.kind, name: normalizedName, space: target.spaceId, updatedAt: now },
        previousName: oldName,
        updatedDocuments: rewrittenDocs,
        leftBehind: { documents: [], totalMatched: 0, remainingCount: 0, scanTruncated: false },
    };
}

/**
 * Permanently delete a named style, clear every assignment pointing at it (advancing
 * owning templates' `updated_at`), and return the full style for recovery.
 */
export function deleteStyle(ctx, { id, expectedUpdatedAt, space } = {}) {
    requireAgentScope(ctx, 'write');
    const { target } = locateStyle(ctx, space, id);
    const db = writableDb(target, 'delete-style');
    const now = new Date().toISOString();

    let deleted;
    db.transaction(() => {
        const current = readPresetById(db, id);
        if (!current) throw styleNotFound();
        assertExpected(current, expectedUpdatedAt, 'style');

        deleted = {
            id: current.id,
            space: target.spaceId || 'personal',
            kind: current.kind,
            name: current.name,
            values: readStoredPresetValues(current),
        };

        // Advance updated_at on any template whose default pointed at this style.
        const owningTemplates = db.prepare(
            "SELECT DISTINCT target_id FROM style_assignments WHERE target_type = 'template' AND preset_id = ?",
        ).all(id);
        for (const row of owningTemplates) {
            db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run(now, row.target_id);
        }

        db.prepare('UPDATE style_assignments SET preset_id = NULL, updated_at = ? WHERE preset_id = ?')
            .run(now, id);
        db.prepare('DELETE FROM style_presets WHERE id = ?').run(id);
    })();

    announce(ctx, target);
    const affected = scanAffectedDocumentsCapped(db, deleted.kind, deleted.name);
    return { deleted, affectedDocuments: affected };
}

/**
 * Set or clear (`styleId: ""` / null) the default style of a folder or template.
 * Setting the same effective assignment is a no-op. Changing a template's default
 * advances that template's `updated_at` in the same transaction.
 */
export function setDefaultStyle(ctx, { targetType, targetId, kind, styleId, space } = {}) {
    requireAgentScope(ctx, 'write');
    if (!ASSIGNMENT_TARGETS.includes(targetType)) {
        throw new ApiError(400, 'INVALID_INPUT', `target_type must be one of ${ASSIGNMENT_TARGETS.join(', ')}.`);
    }
    const validKind = requireStyleKind(kind);
    if (typeof targetId !== 'string' || !targetId.trim()) {
        throw new ApiError(400, 'INVALID_INPUT', 'target_id is required.');
    }
    const normalizedStyleId = styleId === undefined || styleId === null || styleId === '' ? null : styleId;
    if (normalizedStyleId !== null && typeof normalizedStyleId !== 'string') {
        throw new ApiError(400, 'INVALID_INPUT', 'style_id must be text.');
    }

    const target = resolveOne(ctx, space);
    const db = writableDb(target, 'set-default-style');
    const rowId = assignmentId(targetType, targetId, validKind);
    const now = new Date().toISOString();

    let styleName = null;
    let changed = false;

    db.transaction(() => {
        if (targetType === 'folder') {
            const exists = db.prepare('SELECT 1 FROM folders WHERE id = ?').get(targetId);
            if (!exists) throw new ApiError(404, 'FOLDER_NOT_FOUND', 'Folder not found in this database.');
        } else {
            let exists;
            try {
                exists = Boolean(db.prepare('SELECT 1 FROM templates WHERE id = ?').get(targetId));
            } catch {
                exists = false;
            }
            if (!exists) throw new ApiError(404, 'TEMPLATE_NOT_FOUND', 'Template not found.');
        }

        if (normalizedStyleId !== null) {
            const preset = readPresetById(db, normalizedStyleId);
            if (!preset) throw styleNotFound();
            if (preset.kind !== validKind) {
                throw new ApiError(400, 'STYLE_KIND_MISMATCH',
                    `That is a ${preset.kind} style, not a ${validKind} style.`);
            }
            styleName = preset.name;
        }

        // Compute current effective preset id (dangling preset_id counts as null).
        const existingRow = db.prepare('SELECT preset_id FROM style_assignments WHERE id = ?').get(rowId);
        let currentEffective = null;
        if (existingRow?.preset_id) {
            const existingPreset = readPresetById(db, existingRow.preset_id);
            if (existingPreset && existingPreset.kind === validKind) currentEffective = existingPreset.id;
        }

        if (currentEffective === normalizedStyleId) {
            changed = false;
            return;
        }

        db.prepare(`
            INSERT INTO style_assignments (id, target_type, target_id, kind, preset_id, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET preset_id = excluded.preset_id, updated_at = excluded.updated_at
        `).run(rowId, targetType, targetId, validKind, normalizedStyleId, now);

        if (targetType === 'template') {
            db.prepare('UPDATE templates SET updated_at = ? WHERE id = ?').run(now, targetId);
        }
        changed = true;
    })();

    if (changed) announce(ctx, target);
    return {
        assignment: {
            id: rowId,
            targetType,
            targetId,
            kind: validKind,
            styleId: normalizedStyleId,
            styleName,
            space: target.spaceId,
        },
        changed,
    };
}

/** Resolve the preview and print styles in use by one Document (for `get_document`). */
export function resolveDocumentStyles(db, note, folderIndex) {
    const library = styleLibrary(db);
    const names = readDocumentStyleNames(note.content ?? '');
    const trail = [];
    const seen = new Set();
    let current = note.folder_id ?? null;
    while (current && !seen.has(current)) {
        seen.add(current);
        trail.push(current);
        current = db.prepare('SELECT parent_id FROM folders WHERE id = ?').get(current)?.parent_id ?? null;
    }

    const result = {};
    for (const kind of STYLE_KINDS) {
        const ofKind = library.presets.filter((p) => p.kind === kind);
        const wanted = normalizeStyleName(names[kind]).toLowerCase();
        let resolved = null;
        if (wanted) {
            const named = ofKind.find((p) => normalizeStyleName(p.name).toLowerCase() === wanted);
            if (named) resolved = { id: named.id, name: named.name, source: 'document' };
        }
        if (!resolved) {
            for (const folderId of trail) {
                const presetId = library.assignments.get(assignmentId('folder', folderId, kind));
                if (!presetId) continue;
                const assigned = ofKind.find((p) => p.id === presetId);
                if (assigned) {
                    resolved = {
                        id: assigned.id,
                        name: assigned.name,
                        source: 'folder',
                        folderId,
                        folderPath: folderIndex.pathOf(folderId),
                    };
                    break;
                }
            }
        }
        result[kind] = resolved || { id: null, name: 'Default', source: 'default' };
    }
    return result;
}
