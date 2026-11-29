// Tags in the v1 API (docs/specs/proposed/ai-mcp-templates-images-tags.md §4.6–§4.9),
// as MCP tools, REST routes and OpenAPI paths. The rules are in tagService.js;
// this file only adapts.
import {
    addDocumentTags,
    listTags,
    removeDocumentTags,
    resetTagStyle,
    setTagStyle,
    TAG_LIST_CAP,
    TAG_PALETTE_KEYS,
} from '../tagService.js';
import { errorSchema, errors, idPath, json, jsonBody, spaceQuery, writeErrors } from './openapiKit.js';
import { body, context, handler, spaceParam, wantsTrash } from './restKit.js';
import { bool, EXPECTED, ID_HINT, object, READ, reader, REPLACING, SPACE_FOR_EXISTING, str } from './toolKit.js';

const SPACE_FOR_LIST = 'Optional. "personal" or a space id from list_spaces for one database. Leave out (or "all") for every database this connection can reach.';
const SPACE_FOR_ONE = 'Optional. "personal" (default) or a space id from list_spaces.';
const TAGS_JSON_HINT = 'Required. A non-empty JSON array of tag names, for example \'["Sales, EMEA","Q4"]\'. Do not split on commas.';

export const tools = [
    {
        name: 'list_tags',
        title: 'List tags',
        description: 'Tags in each reachable database (or one with space), sorted by Document count then name, with each tag\'s display name, palette color and count, plus the count of untagged Documents. Styled tags with 0 Documents are included.',
        access: 'read',
        annotations: READ,
        inputSchema: object({
            space: str(SPACE_FOR_LIST),
            include_trash: bool('Optional. Default false. Set true to include Documents in Trash.'),
        }),
        run(ctx, args) {
            const get = reader(args);
            const result = listTags(ctx, {
                space: get('space', 'string'),
                includeTrash: get('include_trash', 'boolean') ?? false,
            });
            const blocks = [];
            for (const dbResult of result.databases) {
                const heading = dbResult.space ? `Space ${dbResult.spaceName || dbResult.space} (${dbResult.space})` : 'Personal database';
                const lines = [`${heading}:`];
                if (dbResult.tags.length === 0) {
                    lines.push(dbResult.scanTruncated ? '  (No tags found in the Documents scanned.)' : '  (No tags.)');
                } else {
                    for (const tag of dbResult.tags) {
                        const countText = dbResult.scanTruncated ? `at least ${tag.count}` : String(tag.count);
                        lines.push(`  - ${tag.name} (display: "${tag.displayName}", color: ${tag.color.key} / ${tag.color.label}) — ${countText} Document${tag.count === 1 ? '' : 's'}`);
                    }
                }
                const untaggedLabel = dbResult.scanTruncated
                    ? `at least ${dbResult.untaggedCount}`
                    : String(dbResult.untaggedCount);
                lines.push(`  Untagged Documents: ${untaggedLabel}`);
                if (dbResult.scanTruncated) {
                    lines.push(`  (Scan capped at ${dbResult.scannedCount} Documents; all counts above are lower bounds.)`);
                }
                if (dbResult.outputTruncated) {
                    lines.push(`  (Showing the first ${TAG_LIST_CAP} of ${dbResult.totalTagCount} tags.)`);
                }
                blocks.push(lines.join('\n'));
            }
            blocks.push(`Palette keys for set_tag_style: ${TAG_PALETTE_KEYS.join(', ')}.`);
            return { text: blocks.join('\n\n'), structured: result };
        },
    },
    {
        name: 'set_tag_style',
        title: 'Style a tag',
        description: `Set a tag's palette color and/or display name in one database (changes only how the tag looks; no Document is edited). Palette keys: ${TAG_PALETTE_KEYS.join(', ')}. Pass "neutral" for color or "" for display_name to clear that field.`,
        access: 'write',
        annotations: REPLACING,
        inputSchema: object({
            name: str('Required. Tag name (1 to 50 characters).'),
            color: str(`Optional. Palette key (${TAG_PALETTE_KEYS.join(', ')}).`),
            display_name: str('Optional. Display spelling for the same tag (only capitals or spacing may differ), or "" to clear it.'),
            space: str(SPACE_FOR_ONE),
        }, ['name']),
        run(ctx, args) {
            const get = reader(args);
            const result = setTagStyle(ctx, {
                name: get('name', 'string', { required: true }),
                color: get('color', 'string'),
                displayName: get('display_name', 'string'),
                space: get('space', 'string'),
            });
            const { tag } = result;
            const status = tag.styled
                ? `Updated style of tag "${tag.name}" (display "${tag.displayName}", color ${tag.color.key} / ${tag.color.label}).`
                : `Tag "${tag.name}" is now neutral with no custom display name (style row removed).`;
            return { text: status, structured: result };
        },
    },
    {
        name: 'reset_tag_style',
        title: 'Reset a tag style',
        description: 'Remove a tag\'s custom color and display name in one database so it draws as neutral again. No Document is edited.',
        access: 'write',
        annotations: REPLACING,
        inputSchema: object({
            name: str('Required. Tag name (1 to 50 characters).'),
            space: str(SPACE_FOR_ONE),
        }, ['name']),
        run(ctx, args) {
            const get = reader(args);
            const result = resetTagStyle(ctx, {
                name: get('name', 'string', { required: true }),
                space: get('space', 'string'),
            });
            const text = result.reset
                ? `Reset tag "${result.name}" to neutral.`
                : `Tag "${result.name}" had no custom style (no change).`;
            return { text, structured: result };
        },
    },
    {
        name: 'add_document_tags',
        title: 'Add tags to a Document',
        description: 'Add one or more tags to a Document\'s front matter tags list, keeping its existing list style (flow or block). Adding only tags already present makes no change. Refused if the Document is open in a live session.',
        access: 'write',
        annotations: REPLACING,
        inputSchema: object({
            id: str(ID_HINT),
            tags: str(TAGS_JSON_HINT),
            expected_updated_at: str(EXPECTED),
            space: str(SPACE_FOR_EXISTING),
        }, ['id', 'tags']),
        run(ctx, args) {
            const get = reader(args);
            const result = addDocumentTags(ctx, {
                id: get('id', 'string', { required: true }),
                tags: get('tags', 'string', { required: true }),
                expectedUpdatedAt: get('expected_updated_at', 'string'),
                space: get('space', 'string'),
            });
            const tagList = result.tags.length ? result.tags.join(', ') : '(none)';
            const text = result.changed
                ? `Updated tags on "${result.document.title || '(untitled)'}" (id ${result.document.id}). Tags: ${tagList}. updated_at is ${result.document.updatedAt}.`
                : `No change: all given tags were already on "${result.document.title || '(untitled)'}" (id ${result.document.id}). Tags: ${tagList}. updated_at is still ${result.document.updatedAt}.`;
            return { text, structured: result };
        },
    },
    {
        name: 'remove_document_tags',
        title: 'Remove tags from a Document',
        description: 'Remove one or more tags (matched in canonical form) from a Document\'s front matter tags list. Removing only absent tags makes no change. When the last tag is removed, the tags key is removed too.',
        access: 'write',
        annotations: REPLACING,
        inputSchema: object({
            id: str(ID_HINT),
            tags: str(TAGS_JSON_HINT),
            expected_updated_at: str(EXPECTED),
            space: str(SPACE_FOR_EXISTING),
        }, ['id', 'tags']),
        run(ctx, args) {
            const get = reader(args);
            const result = removeDocumentTags(ctx, {
                id: get('id', 'string', { required: true }),
                tags: get('tags', 'string', { required: true }),
                expectedUpdatedAt: get('expected_updated_at', 'string'),
                space: get('space', 'string'),
            });
            const tagList = result.tags.length ? result.tags.join(', ') : '(none)';
            const text = result.changed
                ? `Removed tags from "${result.document.title || '(untitled)'}" (id ${result.document.id}). Tags: ${tagList}. updated_at is ${result.document.updatedAt}.`
                : `No change: none of the given tags were on "${result.document.title || '(untitled)'}" (id ${result.document.id}). Tags: ${tagList}. updated_at is still ${result.document.updatedAt}.`;
            return { text, structured: result };
        },
    },
];

export const nextSteps = {
    TAG_NAME_INVALID: 'Tag names must be 1 to 50 characters after trimming. Choose a valid tag name.',
    TAG_COLOR_INVALID: `Choose one of the tag palette keys: ${TAG_PALETTE_KEYS.join(', ')}.`,
    TAG_DISPLAY_NAME_MISMATCH: 'display_name must be the same tag differing only in capitals or spacing (for example "Work" for "work", never a different word).',
};

/** @param {import('express').Router} router */
export function routes(router) {
    router.get('/tags', handler((req, res) => {
        res.json(listTags(context(req), { space: spaceParam(req), includeTrash: wantsTrash(req) }));
    }));

    router.put('/tags/:name', handler((req, res) => {
        const input = body(req);
        res.json(setTagStyle(context(req), {
            name: req.params.name,
            color: input.color,
            displayName: input.displayName,
            space: spaceParam(req),
        }));
    }));

    router.delete('/tags/:name', handler((req, res) => {
        res.json(resetTagStyle(context(req), {
            name: req.params.name,
            space: spaceParam(req),
        }));
    }));

    router.post('/documents/:id/tags', handler((req, res) => {
        const input = body(req);
        res.json(addDocumentTags(context(req), {
            id: req.params.id,
            tags: input.tags,
            expectedUpdatedAt: input.expectedUpdatedAt,
            space: spaceParam(req),
        }));
    }));

    router.delete('/documents/:id/tags', handler((req, res) => {
        const input = body(req);
        res.json(removeDocumentTags(context(req), {
            id: req.params.id,
            tags: input.tags,
            expectedUpdatedAt: input.expectedUpdatedAt,
            space: spaceParam(req),
        }));
    }));
}

const tagSchema = {
    type: 'object',
    properties: {
        name: { type: 'string' },
        displayName: { type: 'string' },
        color: {
            type: 'object',
            properties: {
                key: { type: 'string', enum: [...TAG_PALETTE_KEYS] },
                label: { type: 'string' },
            },
        },
        count: { type: 'integer' },
        styled: { type: 'boolean' },
    },
};

const tagNamePath = { name: 'name', in: 'path', required: true, schema: { type: 'string' }, description: 'Tag name (URL-encoded)' };
const docTagsBody = jsonBody({
    type: 'object',
    required: ['tags'],
    properties: {
        tags: { type: 'array', items: { type: 'string' }, minItems: 1 },
        expectedUpdatedAt: { type: 'string', format: 'date-time' },
        space: { type: 'string' },
    },
});
const docTagsResponse = json({
    type: 'object',
    properties: {
        document: {
            type: 'object',
            properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                space: { type: ['string', 'null'] },
                updatedAt: { type: 'string', format: 'date-time' },
            },
        },
        tags: { type: 'array', items: { type: 'string' } },
        changed: { type: 'boolean' },
    },
});

export const paths = {
    '/tags': {
        get: {
            operationId: 'listTags',
            summary: 'Tags in each reachable database with counts, colors, display names and untagged counts',
            parameters: [
                { ...spaceQuery, description: 'Space id, "personal", or "all" (default)' },
                { name: 'includeTrash', in: 'query', schema: { type: 'boolean', default: false } },
            ],
            responses: {
                200: json({
                    type: 'object',
                    properties: {
                        databases: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    space: { type: ['string', 'null'] },
                                    spaceName: { type: ['string', 'null'] },
                                    tags: { type: 'array', items: tagSchema },
                                    totalTagCount: { type: 'integer' },
                                    untaggedCount: { type: 'integer' },
                                    scannedCount: { type: 'integer' },
                                    scanTruncated: { type: 'boolean' },
                                    outputTruncated: { type: 'boolean' },
                                },
                            },
                        },
                        truncated: { type: 'boolean' },
                        palette: {
                            type: 'array',
                            items: { type: 'object', properties: { key: { type: 'string' }, label: { type: 'string' } } },
                        },
                    },
                }),
                ...errors,
            },
        },
    },
    '/tags/{name}': {
        put: {
            operationId: 'setTagStyle',
            summary: 'Set a tag\'s palette color and/or display name in one database',
            parameters: [tagNamePath, { ...spaceQuery, description: 'Space id or "personal" (default)' }],
            requestBody: jsonBody({
                type: 'object',
                properties: {
                    color: { type: 'string', enum: [...TAG_PALETTE_KEYS] },
                    displayName: { type: 'string' },
                    space: { type: 'string' },
                },
            }),
            responses: {
                200: json({ type: 'object', properties: { tag: tagSchema, space: { type: ['string', 'null'] } } }),
                ...errors,
                400: { description: 'INVALID_INPUT, TAG_NAME_INVALID, TAG_COLOR_INVALID or TAG_DISPLAY_NAME_MISMATCH', content: { 'application/json': { schema: errorSchema } } },
            },
        },
        delete: {
            operationId: 'resetTagStyle',
            summary: 'Reset a tag\'s style to neutral in one database',
            parameters: [tagNamePath, { ...spaceQuery, description: 'Space id or "personal" (default)' }],
            responses: {
                200: json({ type: 'object', properties: { name: { type: 'string' }, reset: { type: 'boolean' }, space: { type: ['string', 'null'] } } }),
                ...errors,
            },
        },
    },
    '/documents/{id}/tags': {
        post: {
            operationId: 'addDocumentTags',
            summary: 'Add tags to a Document\'s front matter tags list',
            parameters: [idPath, spaceQuery],
            requestBody: docTagsBody,
            responses: { 200: docTagsResponse, ...writeErrors },
        },
        delete: {
            operationId: 'removeDocumentTags',
            summary: 'Remove tags from a Document\'s front matter tags list',
            parameters: [idPath, spaceQuery],
            requestBody: docTagsBody,
            responses: { 200: docTagsResponse, ...writeErrors },
        },
    },
};
