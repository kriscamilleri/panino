# Public Web Presence & Domain Split Implementation

- **Agent:** Antigravity
- **Start:** 2026-12-31 13:30 +01:00
- **Status:** completed

## Objective

Implement the approved Panino Public Web Presence & Domain Split specification (`docs/specs/active/public-web-presence.md`):
- Rework the Panino logo into a pure-vector happy cartoony white bread bun bursting with fillings, regenerate favicons/PWA icons and the 1200×630 OpenGraph social card, and sync them to `frontend/public/` and `landing/synced/`.
- Create single-source legal documents (`shared/legal/terms.md` v2.0 and `shared/legal/privacy.md` v1.0) and wire `frontend/src/pages/TermsOfServicePage.vue` and `frontend/src/components/AuthForm.vue`.
- Create private repository `kriscamilleri/panino-landing` and mount it as git submodule `landing/` on branch `feature/public-web-presence`.
- Build the static pre-rendered Vue 3 + Vite + Tailwind marketing site (`landing/site/`) for `panino.sh` (Cloudflare Pages) with `/compare/{bear,obsidian,joplin}`, `/terms`, `/privacy`, `sitemap.xml`, `robots.txt`, `llms.txt`, `_headers`, legacy hash redirector, and Cloudflare Pages Functions legacy bridge (`/api/*`, `/ws/*`, `/.well-known/*` → `app.panino.sh`).
- Build the VitePress documentation hub (`landing/docs-site/`) for `docs.panino.sh` (Cloudflare Pages) with User Guide, AI/MCP, auto-generated REST API v1 reference from live OpenAPI 3.1 JSON, migration guides, self-hosting, GDPR/security, changelog, `llms.txt`, `llms-full.txt`, raw `.md` mirrors, and `sitemap.xml`.
- Update backend `imageLinks.js` (`LEGACY_PUBLIC_ORIGINS`) with unit tests, `docker-compose.yml`, `nginx.conf.template` (`X-Robots-Tag: noindex, nofollow` + `/robots.txt`), `frontend/public/robots.txt`, and root `README.md`.

## Progress

1. Activated spec at `docs/specs/active/public-web-presence.md` inside isolated worktree `.worktrees/public-web-presence` (branch `feature/public-web-presence`), created private repo `kriscamilleri/panino-landing`, and mounted submodule at `landing/`.
2. Authored pure-vector happy white bun logo (`shared/brand/logo-mark.svg`, `logo-maskable.svg`, `logo-lockup.svg`), generated all raster icons, multi-size `favicon.ico`, and 1200×630 `og-image.png` via `scripts/generate-brand-icons.mjs`.
3. Created `shared/legal/terms.md` (v2.0) and `shared/legal/privacy.md` (v1.0), exported them from `shared/package.json`, and synced 13 checksummed contracts (including live 38-path OpenAPI 3.1 JSON) into `landing/synced/` via `scripts/sync-landing-contracts.mjs`.
4. Built `landing/site/` (Vue 3 + Vite + Tailwind + SSR prerender via `vue/server-renderer`), copied retained media assets and generated optimized WebP variants, authored all 6 pre-rendered routes + JSON-LD + Cloudflare Pages Functions bridge.
5. Built `landing/docs-site/` (VitePress) with 22 Markdown docs pages, auto-generated `api/reference.md` from `landing/synced/openapi.json`, raw `.md` mirrors, `llms.txt`, `llms-full.txt`, and `sitemap.xml`.
6. Added `LEGACY_PUBLIC_ORIGINS` support + unit tests in `backend/api-service/imageLinks.js`, updated `docker-compose.yml`, `nginx.conf.template`, `frontend/index.html`, `frontend/public/manifest.json`, `frontend/public/robots.txt`, `frontend/src/components/AuthForm.vue`, `frontend/src/pages/TermsOfServicePage.vue`, and root `README.md`.
7. Verified all builds, contract drift checks, SEO/link/Pages-Functions verification suite, backend unit tests, and desktop/mobile headless Chromium renders with zero console/page errors.

## Changes Made

### Parent repo (`feature/public-web-presence`)
- `docs/specs/active/public-web-presence.md` + retained candidate media in `docs/specs/active/public-web-presence/`
- `.gitmodules` + `landing` submodule (`kriscamilleri/panino-landing`)
- `shared/brand/{logo-mark.svg,logo-maskable.svg,logo-lockup.svg}` + `shared/brand/generated/*`
- `shared/legal/{terms.md,privacy.md}` + `shared/package.json`
- `scripts/{generate-brand-icons.mjs,sync-landing-contracts.mjs}`
- `backend/api-service/imageLinks.js` + `backend/api-service/tests/unit/imageLinks.test.js`
- `docker-compose.yml`, `nginx.conf.template`, `README.md`
- `frontend/index.html`, `frontend/public/{manifest.json,robots.txt,favicon.*,apple-touch-icon.png,icon.svg,icons/*}`, `frontend/src/components/AuthForm.vue`, `frontend/src/pages/TermsOfServicePage.vue`

### Submodule `landing/` (`kriscamilleri/panino-landing`, branch `main`)
- `synced/` (checksummed `legal/`, `brand/`, `openapi.json`, `sync-manifest.json`)
- `site/` (Vue 3 + Vite + Tailwind + prerendered routes + Cloudflare Pages Functions bridge + retained `.webm`/`.webp`/`.png` media)
- `docs-site/` (VitePress docs hub + OpenAPI generator + `llms.txt` / `llms-full.txt` / raw `.md` mirrors)
- `scripts/verify-landing.mjs`, `.github/workflows/ci.yml`, `README.md`, `.gitignore`

## Tests

- `node scripts/sync-landing-contracts.mjs --check` → PASS (`landing/synced/ contracts are up to date.`, 13 files, 38 OpenAPI 3.1 paths).
- `cd landing/site && npm run build` → PASS (6 routes pre-rendered + `sitemap.xml`).
- `cd landing/docs-site && npm run build` → PASS (22 raw `.md` mirrors, `llms.txt`, `llms-full.txt`, `openapi.json`, `sitemap.xml`).
- `node landing/scripts/verify-landing.mjs` → PASS (SEO tags, canonicals, JSON-LD, sitemaps, `llms.txt`/`llms-full.txt`, OpenAPI 3.1, broken local asset scan, and Cloudflare Pages Functions proxy unit assertions).
- Headless Chromium Puppeteer verification across `landing/site/dist/` (1440×900 desktop & 390×844 mobile on `/`, `/compare/bear`, `/terms`, interactive hero tab switch, `#/terms` → `/terms` redirect) and `landing/docs-site/.vitepress/dist/` (`/`, `/api/reference`, `/addons/ai-mcp`) → PASS (0 console errors, 0 page errors, 0 broken images).
- Backend Docker Vitest (`panino-api-test:latest`): `tests/unit/imageLinks.test.js` + `tests/unit/markdownImageRewriter.test.js` → PASS (2 test files, 15/15 tests passed).

## Open Items / Notes

- **Cloudflare Pages connection:** Connect two Cloudflare Pages projects (`panino-site` with root `site`, output `dist`; `panino-docs` with root `docs-site`, output `.vitepress/dist`) to `kriscamilleri/panino-landing` (`main`) and map `panino.sh`, `www.panino.sh` (301), and `docs.panino.sh`.
- **Placeholders centralized in `landing/site/src/config.js`:** Confirm final `patreonUrl` (`https://patreon.com/panino`) and `privacyEmail` (`privacy@panino.sh`).
- **Native iOS Simulator screenshot:** Replace the labeled Native Mobile slot in `HomeView.vue` with a real macOS Xcode Simulator capture (`ios-native.png` / `.webp`) when captured on macOS.
- **Safari H.264 `.mp4` fallback:** Host lacks `ffmpeg`; transcode `panina-recipe.webm` and `live-sync.webm` to H.264 `.mp4` and add `<source type="video/mp4">` when `ffmpeg` is available.
