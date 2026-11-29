// Integration tests for AI agents add-on: templates, images (rename/replace),
// tags (list, filters, styles, add/remove) and named styles (MCP + REST + OpenAPI)
// (docs/specs/proposed/ai-mcp-templates-images-tags.md §8).
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteTestDb, getDb, getSpacesDb, getUserDb } from '../../../../db.js';
import { pruneOrphanImagesForDb } from '../../../../image.js';
import { createSpace } from '../../../../spaces.js';
import { resolveStoredImagePath } from '../../../../spaceStorage.js';
import { buildOpenApiDocument } from '../../openapi.js';
import { aiUser, createKey, createTestApp, offerAiAddon, resetAiState } from '../aiTestSetup.js';

const V1 = '/addons/ai/v1';
const MCP = `${V1}/mcp`;
const T0 = '2026-11-01T10:00:00.000Z';

// Minimal valid 1x1 PNG bytes.
const TINY_PNG = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex',
);
const TINY_PNG_B64 = TINY_PNG.toString('base64');
const TINY_PNG_2 = Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c020000000b4944415478da63fcff1f0003030200ee88b55d0000000049454e44ae426082',
    'hex',
);
const TINY_PNG_2_B64 = TINY_PNG_2.toString('base64');

describe('AI agents add-on: templates, images, tags and styles', () => {
    let app;
    let server;
    let restore;
    let user;
    let secret;
    let readSecret;
    let db;
    let spaceId;

    beforeAll(() => {
        restore = offerAiAddon();
        ({ app, server } = createTestApp());
    });
    afterAll(() => {
        restore();
        return new Promise((resolve) => server.close(resolve));
    });
    beforeEach(async () => {
        resetAiState();
        user = await aiUser('new-areas');
        ({ secret } = await createKey(app, user, { name: 'Writer', scope: 'write', spaceAccess: 'all' }));
        ({ secret: readSecret } = await createKey(app, user, { name: 'Reader', scope: 'read', spaceAccess: 'all' }));
        db = getUserDb(user.userId);
        spaceId = null;
    });
    afterEach(() => {
        if (spaceId) {
            const spacesDb = getSpacesDb();
            spacesDb.prepare('DELETE FROM space_members WHERE space_id = ?').run(spaceId);
            spacesDb.prepare('DELETE FROM spaces WHERE id = ?').run(spaceId);
            deleteTestDb(`space:${spaceId}`);
        }
        getSpacesDb().prepare('DELETE FROM space_user_versions WHERE user_id = ?').run(user.userId);
        user.cleanup();
    });

    const bearer = (key = secret) => ({ Authorization: `Bearer ${key}` });
    let nextId = 1;
    const mcp = (name, args = {}, key = secret) => request(app).post(MCP)
        .set(bearer(key))
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } });

    function makeSpace() {
        spaceId = createSpace({ actorUserId: user.userId, name: 'Team' }).spaceId;
        return getDb(`space:${spaceId}`);
    }

    function insertFolder(target, name, parentId = null) {
        const id = uuidv4();
        target.prepare('INSERT INTO folders (id, user_id, name, parent_id, created_at) VALUES (?, ?, ?, ?, ?)')
            .run(id, user.userId, name, parentId, T0);
        return id;
    }

    function insertNote(target, { id = uuidv4(), title, content = '', folderId = null, updatedAt = T0 }) {
        target.prepare('INSERT INTO notes (id, user_id, folder_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(id, user.userId, folderId, title, content, T0, updatedAt);
        return id;
    }

    describe('templates CRUD + style defaults', () => {
        it('creates, updates with version conflict check, deletes with recovery payload and recreates in a space', async () => {
            const spaceDb = makeSpace();
            const folderId = insertFolder(spaceDb, 'Specs');

            const prevRes = await request(app).post(`${V1}/styles`).set(bearer())
                .send({ kind: 'preview', name: 'Clean', values: { h1: 'color: navy;' }, space: spaceId });
            expect(prevRes.status).toBe(201);
            const printRes = await request(app).post(`${V1}/styles`).set(bearer())
                .send({ kind: 'print', name: 'Invoice', values: { pageMargin: '1.5cm' }, space: spaceId });
            expect(printRes.status).toBe(201);

            const created = await request(app).post(`${V1}/templates`).set(bearer()).send({
                name: 'Client Report',
                content: '# {{input:Client}}\nSummary',
                titlePattern: 'Report: {{input:Client}}',
                defaultFolderId: folderId,
                defaultPreviewStyleId: prevRes.body.style.id,
                defaultPrintStyleId: printRes.body.style.id,
                space: spaceId,
            });
            expect(created.status).toBe(201);
            expect(created.body.template.inputs).toEqual(['Client']);
            expect(created.body.template.defaultPreviewStyle).toEqual({ id: prevRes.body.style.id, name: 'Clean' });
            expect(created.body.template.defaultPrintStyle).toEqual({ id: printRes.body.style.id, name: 'Invoice' });
            expect(created.body.template).not.toHaveProperty('content');

            // Create Document from template uses pattern and default styles.
            const docRes = await request(app).post(`${V1}/templates/${created.body.template.id}/documents`)
                .set(bearer()).send({ inputs: { Client: 'Acme' } });
            expect(docRes.status).toBe(201);
            expect(docRes.body.document.title).toBe('Report: Acme');
            expect(docRes.body.document.content).toContain('print-style: Invoice');
            expect(docRes.body.document.content).toContain('preview-style: Clean');

            // Stale expectedUpdatedAt gives VERSION_CONFLICT.
            const stale = await request(app).patch(`${V1}/templates/${created.body.template.id}`)
                .set(bearer()).send({ name: 'Renamed', expectedUpdatedAt: '2020-01-01T00:00:00.000Z' });
            expect(stale.status).toBe(409);
            expect(stale.body.code).toBe('VERSION_CONFLICT');

            // Changing default style via set_default_style advances template updated_at.
            const beforeAssign = created.body.template.updatedAt;
            await new Promise((r) => setTimeout(r, 5));
            const clearAssign = await request(app)
                .put(`${V1}/styles/defaults/template/${created.body.template.id}/preview`)
                .set(bearer()).send({ styleId: '', space: spaceId });
            expect(clearAssign.status).toBe(200);
            expect(clearAssign.body.changed).toBe(true);

            const staleAfterAssign = await request(app).patch(`${V1}/templates/${created.body.template.id}`)
                .set(bearer()).send({ name: 'Should fail', expectedUpdatedAt: beforeAssign });
            expect(staleAfterAssign.status).toBe(409);
            expect(staleAfterAssign.body.code).toBe('VERSION_CONFLICT');

            // Restore preview default so recovery payload has both.
            await request(app)
                .put(`${V1}/styles/defaults/template/${created.body.template.id}/preview`)
                .set(bearer()).send({ styleId: prevRes.body.style.id, space: spaceId });

            // Delete template returns recovery payload and removes style_assignments.
            const delRes = await request(app).delete(`${V1}/templates/${created.body.template.id}`).set(bearer());
            expect(delRes.status).toBe(200);
            expect(delRes.body.deleted).toMatchObject({
                space: spaceId,
                name: 'Client Report',
                content: '# {{input:Client}}\nSummary',
                titlePattern: 'Report: {{input:Client}}',
                defaultFolderId: folderId,
                defaultPreviewStyleId: prevRes.body.style.id,
                defaultPrintStyleId: printRes.body.style.id,
            });
            const remainingAssignments = spaceDb.prepare(
                "SELECT * FROM style_assignments WHERE target_type = 'template' AND target_id = ?",
            ).all(created.body.template.id);
            expect(remainingAssignments).toHaveLength(0);

            const missing = await request(app).get(`${V1}/templates/${created.body.template.id}`).set(bearer());
            expect(missing.status).toBe(404);
            expect(missing.body.code).toBe('TEMPLATE_NOT_FOUND');

            // Recreate from recovery payload.
            const recreated = await request(app).post(`${V1}/templates`).set(bearer()).send(delRes.body.deleted);
            expect(recreated.status).toBe(201);
            expect(recreated.body.template.id).not.toBe(created.body.template.id);
            expect(recreated.body.template.defaultFolderId).toBe(folderId);
            expect(recreated.body.template.defaultPrintStyle).toEqual({ id: printRes.body.style.id, name: 'Invoice' });

            // Read-only key gets INSUFFICIENT_SCOPE.
            const ro = await request(app).post(`${V1}/templates`).set(bearer(readSecret)).send({ name: 'Nope' });
            expect(ro.status).toBe(403);
            expect(ro.body.code).toBe('INSUFFICIENT_SCOPE');
        });
    });

    describe('images: rename_image and replace_image', () => {
        it('renames an image without modifying Documents, and replaces an image transactionally', async () => {
            const uploaded = await request(app).post(`${V1}/images`).set(bearer())
                .send({ filename: 'old.png', data: TINY_PNG_B64 });
            expect(uploaded.status).toBe(201);
            const oldId = uploaded.body.image.id;

            // Rename image.
            const badExt = await request(app).patch(`${V1}/images/${oldId}`).set(bearer()).send({ filename: 'old.jpg' });
            expect(badExt.status).toBe(400);
            expect(badExt.body.code).toBe('IMAGE_EXTENSION_MISMATCH');

            const renamed = await request(app).patch(`${V1}/images/${oldId}`).set(bearer()).send({ filename: 'dir/chart.png' });
            expect(renamed.status).toBe(200);
            expect(renamed.body.image.filename).toBe('chart.png');

            // Put the image in a Document (including one in Trash) and a template.
            const trashId = insertFolder(db, 'Trash');
            const doc1 = insertNote(db, { title: 'Active', content: `![Chart](/images/${oldId})` });
            const doc2 = insertNote(db, { title: 'Trashed', content: `![Trashed](/api/images/${oldId})`, folderId: trashId });
            const tplRes = await request(app).post(`${V1}/templates`).set(bearer())
                .send({ name: 'WithImg', content: `![Tpl](/images/${oldId})` });
            const tplId = tplRes.body.template.id;

            // Plain usage has no replacement object.
            const plainUsage = await request(app).get(`${V1}/images/${oldId}/usage`).set(bearer());
            expect(plainUsage.status).toBe(200);
            expect(plainUsage.body.replacement).toBeUndefined();

            // Replacement preview issues token.
            const repUsage = await request(app).get(`${V1}/images/${oldId}/usage?forReplacement=true`).set(bearer());
            expect(repUsage.status).toBe(200);
            expect(repUsage.body.replacement.count).toBe(3);
            expect(repUsage.body.replacement.usageToken).toBeTruthy();

            // Missing token rejected.
            const noToken = await request(app).post(`${V1}/images/${oldId}/replace`).set(bearer())
                .send({ filename: 'new.png', data: TINY_PNG_2_B64 });
            expect(noToken.status).toBe(400);

            // Stale token rejected with IMAGE_USAGE_CHANGED.
            const badToken = await request(app).post(`${V1}/images/${oldId}/replace`).set(bearer())
                .send({ filename: 'new.png', data: TINY_PNG_2_B64, expectedUsageToken: 'r1:stale' });
            expect(badToken.status).toBe(409);
            expect(badToken.body.code).toBe('IMAGE_USAGE_CHANGED');

            // Replace via multipart with valid token.
            const replaced = await request(app).post(`${V1}/images/${oldId}/replace`).set(bearer())
                .field('expectedUsageToken', repUsage.body.replacement.usageToken)
                .attach('image', TINY_PNG_2, { filename: 'chart-v2.png', contentType: 'image/png' });
            expect(replaced.status).toBe(200);
            const newId = replaced.body.image.id;
            expect(newId).not.toBe(oldId);
            expect(replaced.body.documents).toHaveLength(2);
            expect(replaced.body.templates).toHaveLength(1);

            // Bodies rewritten & revisions created.
            expect(db.prepare('SELECT content FROM notes WHERE id = ?').get(doc1).content).toBe(`![Chart](/images/${newId})`);
            expect(db.prepare('SELECT content FROM notes WHERE id = ?').get(doc2).content).toBe(`![Trashed](/api/images/${newId})`);
            expect(db.prepare('SELECT content FROM templates WHERE id = ?').get(tplId).content).toBe(`![Tpl](/images/${newId})`);
            const revs = db.prepare('SELECT actor_label FROM note_revisions WHERE note_id = ?').all(doc1);
            expect(revs.some((r) => r.actor_label === 'Writer')).toBe(true);

            // Old image remains until pruned, and prune removes it once old enough.
            const oldRow = db.prepare('SELECT id, path FROM images WHERE id = ?').get(oldId);
            expect(oldRow).toBeTruthy();
            const oldFile = resolveStoredImagePath(`user:${user.userId}`, oldRow.path);
            expect(fs.existsSync(oldFile)).toBe(true);
            db.prepare('UPDATE images SET created_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', oldId);
            pruneOrphanImagesForDb(`user:${user.userId}`);
            expect(db.prepare('SELECT id FROM images WHERE id = ?').get(oldId)).toBeUndefined();
            expect(fs.existsSync(oldFile)).toBe(false);
        });

        it('refuses replace_image when a Document is in a live session and leaves no image file behind', async () => {
            const spaceDb = makeSpace();
            const uploaded = await request(app).post(`${V1}/images`).set(bearer())
                .send({ filename: 'live.png', data: TINY_PNG_B64, space: spaceId });
            const oldId = uploaded.body.image.id;
            const docId = insertNote(spaceDb, { title: 'Live', content: `![Live](/images/${oldId}?space=${spaceId})` });
            spaceDb.prepare(`
                INSERT INTO collab_sessions (note_id, session_id, ydoc_state, base_content, base_hash, started_at, updated_at)
                VALUES (?, ?, X'', '', '', ?, ?)
            `).run(docId, uuidv4(), T0, T0);

            const repUsage = await request(app).get(`${V1}/images/${oldId}/usage?forReplacement=true&space=${spaceId}`).set(bearer());
            const beforeCount = spaceDb.prepare('SELECT COUNT(*) AS c FROM images').get().c;
            const res = await request(app).post(`${V1}/images/${oldId}/replace`).set(bearer())
                .send({ filename: 'v2.png', data: TINY_PNG_2_B64, expectedUsageToken: repUsage.body.replacement.usageToken, space: spaceId });
            expect(res.status).toBe(409);
            expect(res.body.code).toBe('DOCUMENT_IN_LIVE_SESSION');
            expect(spaceDb.prepare('SELECT COUNT(*) AS c FROM images').get().c).toBe(beforeCount);
        });
    });

    describe('tags: list, filters, style writes and document tag writes', () => {
        it('lists tags with colors and untagged counts, filters with comma tags and untagged, and edits Document tags', async () => {
            const d1 = insertNote(db, { title: 'EMEA', content: '---\ntags: ["Sales, EMEA", Q4]\n---\nBody 1' });
            const d2 = insertNote(db, { title: 'Separate', content: '---\ntags: [Sales, EMEA]\n---\nBody 2' });
            const d3 = insertNote(db, { title: 'Plain', content: 'No tags here' });

            // Style an unused tag and an existing tag.
            const styleUnused = await request(app).put(`${V1}/tags/${encodeURIComponent('Archive')}`).set(bearer())
                .send({ color: 'mint', displayName: 'Archive' });
            expect(styleUnused.status).toBe(200);
            expect(styleUnused.body.tag.color.key).toBe('mint');

            const listRes = await request(app).get(`${V1}/tags`).set(bearer());
            expect(listRes.status).toBe(200);
            const personal = listRes.body.databases[0];
            expect(personal.untaggedCount).toBe(1);
            const archiveTag = personal.tags.find((t) => t.name === 'archive');
            expect(archiveTag).toMatchObject({ name: 'archive', displayName: 'Archive', count: 0, styled: true });
            expect(personal.tags.find((t) => t.name === 'sales, emea').count).toBe(1);

            // Repeated tag query param with comma never splits on commas.
            const filtered = await request(app).get(`${V1}/documents?tag=${encodeURIComponent('Sales, EMEA')}`).set(bearer());
            expect(filtered.status).toBe(200);
            expect(filtered.body.documents.map((d) => d.id)).toEqual([d1]);
            expect(filtered.body.documents[0].tags).toEqual(['sales, emea', 'q4']);

            // Untagged filter on list_documents and is:untagged on search_documents.
            const untaggedList = await request(app).get(`${V1}/documents?untagged=true`).set(bearer());
            expect(untaggedList.body.documents.map((d) => d.id)).toEqual([d3]);

            const untaggedSearch = await mcp('search_documents', { query: 'is:untagged' });
            expect(untaggedSearch.body.result.structuredContent.results.map((r) => r.id)).toEqual([d3]);

            // Combining tag and untagged is refused.
            const both = await request(app).get(`${V1}/documents?tag=q4&untagged=true`).set(bearer());
            expect(both.status).toBe(400);

            // Add and remove tags on Document; duplicate add & absent remove are byte-for-byte no-ops.
            const beforeUpdatedAt = db.prepare('SELECT updated_at FROM notes WHERE id = ?').get(d1).updated_at;
            const dupAdd = await request(app).post(`${V1}/documents/${d1}/tags`).set(bearer())
                .send({ tags: ['SALES, EMEA'] });
            expect(dupAdd.status).toBe(200);
            expect(dupAdd.body.changed).toBe(false);
            expect(dupAdd.body.document.updatedAt).toBe(beforeUpdatedAt);

            const rmComma = await request(app).delete(`${V1}/documents/${d1}/tags`).set(bearer())
                .send({ tags: ['Sales, EMEA'] });
            expect(rmComma.status).toBe(200);
            expect(rmComma.body.changed).toBe(true);
            expect(rmComma.body.tags).toEqual(['q4']);
            // Separate Sales / EMEA on d2 untouched.
            expect(db.prepare('SELECT content FROM notes WHERE id = ?').get(d2).content).toContain('[Sales, EMEA]');

            // Reset tag style.
            const reset = await request(app).delete(`${V1}/tags/${encodeURIComponent('archive')}`).set(bearer());
            expect(reset.status).toBe(200);
            expect(reset.body.reset).toBe(true);
        });
    });

    describe('styles: CRUD, rename with update_documents, defaults, get_document and REST PATCH dispatch', () => {
        it('creates, updates, sets folder defaults, resolves in get_document, renames with Document rewrite, and deletes', async () => {
            const clients = insertFolder(db, 'Clients');
            const acme = insertFolder(db, 'Acme', clients);
            const docInSub = insertNote(db, { title: 'SubDoc', content: 'Hello', folderId: acme });
            const docNamed = insertNote(db, { title: 'Named', content: '---\nprint-style: Invoice\n---\nBody' });

            const created = await request(app).post(`${V1}/styles`).set(bearer()).send({
                kind: 'print',
                name: 'Invoice',
                values: { pageMargin: '1.5cm', customCSS: 'h1 { color: red; }' },
            });
            expect(created.status).toBe(201);
            const styleId = created.body.style.id;

            // Set folder default on parent folder -> subfolder Document resolves to it.
            const setDef = await request(app).put(`${V1}/styles/defaults/folder/${clients}/print`).set(bearer())
                .send({ styleId });
            expect(setDef.status).toBe(200);
            expect(setDef.body.changed).toBe(true);

            const gotSub = await request(app).get(`${V1}/documents/${docInSub}`).set(bearer());
            expect(gotSub.body.document.styles.print).toMatchObject({
                id: styleId, name: 'Invoice', source: 'folder', folderPath: 'Clients',
            });
            const gotNamed = await request(app).get(`${V1}/documents/${docNamed}`).set(bearer());
            expect(gotNamed.body.document.styles.print).toMatchObject({
                id: styleId, name: 'Invoice', source: 'document',
            });

            // Reject mixed name+values, empty PATCH, and updateDocuments without name.
            expect((await request(app).patch(`${V1}/styles/${styleId}`).set(bearer()).send({})).status).toBe(400);
            expect((await request(app).patch(`${V1}/styles/${styleId}`).set(bearer()).send({ name: 'X', values: { h1: 'color: red;' } })).status).toBe(400);
            expect((await request(app).patch(`${V1}/styles/${styleId}`).set(bearer()).send({ values: { h1: 'color: red;' }, updateDocuments: true })).status).toBe(400);

            // Rename with updateDocuments: true rewrites front matter & records revision.
            const renamed = await request(app).patch(`${V1}/styles/${styleId}`).set(bearer())
                .send({ name: 'Billing', updateDocuments: true });
            expect(renamed.status).toBe(200);
            expect(renamed.body.updatedDocuments.map((d) => d.id)).toEqual([docNamed]);
            expect(db.prepare('SELECT content FROM notes WHERE id = ?').get(docNamed).content).toContain('print-style: Billing');

            // Delete style clears assignments and returns full values.
            const del = await request(app).delete(`${V1}/styles/${styleId}`).set(bearer());
            expect(del.status).toBe(200);
            expect(del.body.deleted.name).toBe('Billing');
            expect(del.body.deleted.values.pageMargin).toBe('1.5cm');
            expect(db.prepare('SELECT preset_id FROM style_assignments WHERE target_id = ?').get(clients).preset_id).toBeNull();

            // Read-only key can read styles/default and list_styles, not write.
            expect((await request(app).get(`${V1}/styles/default?kind=print`).set(bearer(readSecret))).status).toBe(200);
            expect((await request(app).post(`${V1}/styles`).set(bearer(readSecret)).send({ kind: 'print', name: 'No' })).status).toBe(403);
        });

        it('documents every new path in OpenAPI', () => {
            const spec = buildOpenApiDocument('https://panino.example/api/addons/ai/v1');
            for (const path of [
                '/templates',
                '/templates/{id}',
                '/images/{id}',
                '/images/{id}/replace',
                '/images/{id}/usage',
                '/tags',
                '/tags/{name}',
                '/documents/{id}/tags',
                '/styles',
                '/styles/default',
                '/styles/defaults/{targetType}/{targetId}/{kind}',
                '/styles/{id}',
            ]) {
                expect(spec.paths).toHaveProperty(path);
            }
        });
    });
});
