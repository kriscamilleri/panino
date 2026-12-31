# Public Web Presence & Landing Page Spec

- **Agent:** Antigravity
- **Started:** 2026-12-27 08:28 CET
- **Status:** Complete (proposed spec & retained candidate assets ready for review)

## Objective

Design Panino's landing page positioning, explore distinct visual mockups, capture real application screenshots and `.webm` motion demos (avoiding mock UIs), and write a production implementation & deployment spec splitting Panino across `panino.sh` (Cloudflare Pages), `app.panino.sh` (VPS web app/API), and `docs.panino.sh` (Cloudflare Pages docs).

## Progress

- Audited Panino's current feature set, UI design system (`docs/architecture/ui-design-system.md`), comparison matrix, deployment runbook (`docs/runbooks/deployment.md`), Nginx template, `deploy.sh`, `TermsOfServicePage.vue`, and all `panino.sh` references across web, backend, and `ios/`.
- Explored 4 distinct landing page directions, narrowed to Concept 3's crisp Panino light UI aesthetic, combined 3B's split hero with 3A's 4-card Bento grid, added multi-device UI comparison, Bear/Obsidian/Joplin promotional comparison, exhaustive 6-category feature list, and no-premium-tier / Patreon donation messaging.
- Inspected `bear.app` and `obsidian.md` live in the browser to benchmark layout restraint and copy tone.
- Spun up ephemeral throwaway Docker containers (`panino-shot-api` with `SHARED_SPACES_ENABLED=true`, `LIVE_SESSIONS_ENABLED=true`, tmpfs storage; `panino-shot-fe`) and captured real 2× screenshots + two live VP9 `.webm` recordings from a realistic freelancer workspace (Maya Lin + Sam Rivera):
  - `panina-recipe.webm`: writing a Classic Maltese Panina recipe with Unsplash sandwich photo via URL, checked Ingredients checklist, and coral `#recipe` tag via front matter.
  - `live-sync.webm`: `Pickled Gherkins` Shared Space live session (`[ML][SR]`), unbroken 3-item checklist, Sam's live jamming session photo + backspace + Marsaxlokk quote block, and clean Dark Mode toggle (unpressed `Light` button).
  - Real screenshots for Manage Spaces (adding/removing members & revoking invites), Dark Mode, Templates, WYSIWYG Editor toolbar, and Mobile Web.
- Removed all ephemeral containers after capture.
- Retained all 9 candidate media assets in `docs/specs/proposed/public-web-presence/` and wrote the full production spec in `docs/specs/proposed/public-web-presence.md`.

## Changes Made

- Created [`docs/specs/proposed/public-web-presence.md`](../../../specs/proposed/public-web-presence.md) — full spec covering a private `kriscamilleri/panino-landing` git submodule mounted at `landing/` (standalone Vue 3 + Vite prerendered landing page + VitePress `docs.panino.sh` deployed to Cloudflare Pages after verification), checksummed contract sync (`scripts/sync-landing-contracts.mjs`), logo rework, SEO/favicons/sitemaps/JSON-LD, `llms.txt`/`llms-full.txt`/raw `.md` mirrors, dedicated `/compare/{bear,obsidian,joplin}` & migration guides, public changelog, off-site entity grounding (`README.md`, GitHub topics, curated directories), single-source Terms & Privacy migration, Cloudflare Pages Functions legacy bridge, and zero-breakage `panino.sh` → `app.panino.sh` cutover.
- Created [`docs/specs/proposed/public-web-presence/README.md`](../../../specs/proposed/public-web-presence/README.md) and retained 9 media assets (`panina-recipe.webm`, `panina-recipe-poster.png`, `live-sync.webm`, `live-sync-poster.png`, `spaces-manage.png`, `dark-mode.png`, `templates.png`, `wysiwyg-editor.png`, `mobile-freelancer.png`).

## Tests

- Verified both `.webm` videos (`readyState: 4`, 1280×800, playing) and all embedded screenshots (`naturalWidth > 0`, zero JS errors) in headless Puppeteer against the mockup HTML.
- No application runtime code was modified in this task.

## Open Items / Notes

- Confirm Patreon URL, privacy email (`privacy@panino.sh`), `app.panino.sh` Cloudflare proxy mode (grey vs orange cloud given 100s PDF timeout), and pre-cutover notice duration before starting Phase 1.
- Capture `ios-native.png` on macOS Xcode Simulator before launching the Multi-Device UI Comparison section.
- Separate UI polish follow-up noted: default dark-mode preview headings (`h1`–`h3`) and table headers (`th`) in `frontend/src/assets/main.css` inherit light-mode inline colors unless overridden in Custom CSS.
