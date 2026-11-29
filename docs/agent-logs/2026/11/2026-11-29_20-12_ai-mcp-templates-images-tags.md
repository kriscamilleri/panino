# AI Agents Add-on: Templates, Styles, Images and Tags

- **Agent:** Copilot (with GPT-6.2 Sol code-review subagent)
- **Started:** 2026-11-29
- **Status:** Complete
- **Branch:** `feature/ai-mcp-templates-images-tags` (merged into `develop`)
- **Spec:** [`docs/specs/shipped/ai-mcp-templates-images-tags.md`](../../../specs/shipped/ai-mcp-templates-images-tags.md)

## Objective

Implement the full `ai-mcp-templates-images-tags` specification across MCP tools, v1 REST routes, OpenAPI, shared modules, and matching frontend store behaviors:

1. **Templates (Phase 1):** `create_template`, `update_template`, `delete_template`, default preview/print style assignments on create/update/read, recovery payload on delete, and `style_assignments` cleanup in both the API and `frontend/src/store/templateStore.js`.
2. **Images (Phase 2):** `rename_image`, on-request `get_image_usage` (`for_replacement: true`) with uncapped Markdown parsing and opaque `usage_token`, and transactional `replace_image` leaving the old image for the daily orphan prune.
3. **Tags (Phases 3 & 4):** `list_tags`, `tag` and `untagged` filters on `list_documents` and `query_documents_by_property`, `is:untagged` in shared search (`shared/searchText.js` & `shared/documentSearch.js`), `tags` in Document results, shared tag palette (`shared/tagPalette.js`), `set_tag_style`, `reset_tag_style`, shared front matter tags-list writer (`shared/frontMatter.js`), and `add_document_tags` / `remove_document_tags`.
4. **Named Styles (Phase 5):** `list_styles`, `get_style` (including read-only library Default), `create_style`, `update_style`, `rename_style` (with optional atomic Document front-matter rewrite), `delete_style`, `set_default_style`, CSS/HTML sanitization with inherited-unsafe refusal (`STYLE_INHERITED_UNSAFE` / `allow_cleanup`), resolved styles in `get_document`, and template `updated_at` advancement in both API and `frontend/src/store/stylePresetStore.js`.

## Progress

- Implemented Phases 1–5 incrementally with unit and integration tests.
- Fixed 3 issues surfaced by the initial Docker backend test run (`collab_sessions` test schema, 200 KB pre-sanitization size check in `prepareStyleValues`, and AST-canonical comparison in `styleService.js` so clean user/default CSS is not falsely flagged as modified).
- Ran a **GPT-6.2 Sol** `code-review` subagent over the full diff and addressed all 6 findings:
  1. `imageRewriter.js`: anchored inline destination lookup after `](` (preventing alt-text URL collisions), supported list-indented images, excluded blockquoted code fences, and matched multiline reference link text (`[Download\nfile][ref]`) when flagging shared definitions as `IMAGE_REFERENCE_UNSUPPORTED`.
  2. `shared/frontMatter.js`: separated lossless uncapped tag parsing (`readAllTagEntries`) for `addFrontMatterTags` / `removeFrontMatterTags` so removing one tag from an existing >100-tag list never silently drops tags beyond 100.
  3. `styleService.js`: used `.immediate()` transactions for `rename_style` with `update_documents: true` and checked full front matter on newly-appearing prefilter rows under the write lock.
  4. `styleService.js`: validated `allowCleanup` strictly as boolean (rejecting strings like `"false"`).
  5. `imageService.js`: acquired `writableDb` before writing the replacement file to disk and used an `.immediate()` transaction so no file can leak on DB acquisition failure.
- Added regression unit tests for all 6 review findings.
- Validated end-to-end in the live Docker dev stack with Playwright across 1280×800 desktop and 375×812 phone viewports.

## Changes Made

- **Shared (`shared/`):**
  - `shared/tagPalette.js`, `shared/package.json` — shared tag palette keys, labels, `isTagColor`, `tagColorKey`, `tagColorLabel`.
  - `shared/frontMatter.js` — `addFrontMatterTags`, `removeFrontMatterTags` preserving flow/block style, YAML quoting, canonical matching, and lossless >100-tag removal.
  - `shared/searchText.js`, `shared/documentSearch.js` — `is:untagged` and `-is:untagged` search support.
  - `shared/tests/tagWriter.test.js`, `shared/tests/searchText.test.js`.
- **Frontend (`frontend/`):**
  - `frontend/src/utils/tagPalette.js` — imports shared palette metadata from `@panino/content-merge/tag-palette`.
  - `frontend/src/store/templateStore.js` — `deleteTemplate` deletes template `style_assignments` in the same transaction.
  - `frontend/src/store/stylePresetStore.js` — `setAssignment` (no-op when unchanged) and `deletePreset` advance owning template `updated_at` in the same transaction.
  - `frontend/tests/unit/templateStore.test.js`, `frontend/tests/unit/stylePresetStore.test.js`.
- **Backend AI add-on (`backend/api-service/addons/ai/`):**
  - `serviceCore.js`, `libraryService.js`, `api/library.js` — template CRUD + default styles + `DOCUMENT_TOO_LARGE` wording.
  - `imageRewriter.js`, `imageService.js`, `api/images.js` — `rename_image`, `get_image_usage` `for_replacement`, `replace_image`.
  - `tagService.js`, `api/tags.js`, `documentService.js`, `api/documents.js`, `propertyService.js`, `api/properties.js`, `api/restKit.js` — tag listing, filters, styling, Document tag writes, `tags` in results.
  - `styleService.js`, `api/styles.js`, `api/index.js`, `mcpTools.js` — 7 style tools, sanitization/inherited checks, `get_document` style lines, `SERVER_INSTRUCTIONS`.
  - `tests/unit/mcpTools.test.js`, `tests/unit/aiNewFeatures.test.js`, `tests/integration/aiTemplatesImagesTagsStyles.test.js`, `tests/integration/library.test.js`, `tests/integration/searchLanguage.test.js`.
- **Docs:**
  - `backend/api-service/addons/ai/README.md`, `docs/architecture/public-api.md`, `docs/specs/shipped/ai-mcp-templates-images-tags.md`.

## Tests

- `node scripts/verify-tag-palette.cjs` — PASS (8 entries).
- `npx eslint backend/api-service/addons/ai shared frontend/src/utils/tagPalette.js frontend/src/store/templateStore.js frontend/src/store/stylePresetStore.js` — 0 errors, 0 warnings.
- `cd shared && npx vitest run` — 13 files, 211 tests passed.
- `npm run test:fe` — all frontend unit tests passed.
- `cd frontend && npx vite build --outDir /tmp/panino-fe-build` — production build succeeded.
- `npm run test:be` (Docker, Node 24) — 79 existing test files passed (1,301 tests) with 0 regressions; after fixes, `./scripts/test-backend.sh addons/ai/tests/unit/aiNewFeatures.test.js addons/ai/tests/unit/mcpTools.test.js addons/ai/tests/integration/aiTemplatesImagesTagsStyles.test.js` passed 3/3 files (82/82 tests).
- **Browser validation (Docker dev stack, Playwright, 1280×800 & 375×812):**
  - Signed up throwaway user, enabled AI add-on, created write key, exercised MCP `create_template`, `create_style` (with outside `url(https://evil.example/leak.png)`), `upload_image`, `create_document`, `add_document_tags` (`["Sales, EMEA", "Q4"]`), `set_tag_style` (`mint`), `get_image_usage` (`for_replacement: true`), `replace_image`, and `delete_template`.
  - Verified CR-SQLite sync to browser UI: Document and tag chips (`Sales, EMEA`, `Q4`) rendered on desktop and 375px phone; preview rendered the replacement image id (not the old id) with **0** network requests to `evil.example`; `#/templates` showed and then removed the template after MCP delete; `#/styles` showed `E2E Safe Preview`.

## Open Items / Notes

- None. Changes are ready on `develop`.
