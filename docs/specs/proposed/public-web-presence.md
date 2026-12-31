# Public Web Presence & Domain Split (`panino.sh`, `app.panino.sh`, `docs.panino.sh`)

> Status: proposed
> Created: 2026-12-27
> Last updated: 2026-12-31
> Related: [`docs/runbooks/deployment.md`](../../runbooks/deployment.md), [`docs/architecture/public-api.md`](../../architecture/public-api.md), [`docs/architecture/ui-design-system.md`](../../architecture/ui-design-system.md), [`public-web-presence/README.md`](public-web-presence/README.md), [`.gitmodules`](../../../.gitmodules)

---

## 1) Summary

Today `panino.sh` serves the Vue 3 SPA directly: an unauthenticated visitor hits `#/login` with no product overview, no public documentation, minimal SEO metadata, and an outdated Terms of Service (`2025-07-28`).

This spec defines the architecture, content, SEO, legal migration, CDN setup, and zero-breakage domain cutover to split Panino into three purpose-built origins:

| Subdomain | Role | Hosting & Delivery | Indexing |
|---|---|---|---|
| **`panino.sh`** | Public landing page, `/compare/{bear,obsidian,joplin}`, `/terms`, `/privacy`, `/llms.txt`, `/sitemap.xml`, `/robots.txt`, legacy hash/API bridge | **Cloudflare Pages** (global edge CDN) | `index, follow` |
| **`app.panino.sh`** | Local-first Vue 3 Markdown editor/login SPA, REST API (`/api/*`), WebSocket (`/ws/*`), OAuth & AASA (`/.well-known/*`) | **Existing VPS** (Nginx + Docker `api-service`), behind Cloudflare DNS | `noindex, nofollow` |
| **`docs.panino.sh`** | User guide, migration guides, changelog, self-hosting, REST API v1 reference (from `openapi.js`), MCP/Add-ons docs, `/llms.txt`, `/llms-full.txt`, raw `.md` mirrors | **Cloudflare Pages** (VitePress static site) | `index, follow` |

```mermaid
flowchart TB
    User["Visitors, Writers, Developers, Search Crawlers"]
    AppUser["Web App, iOS App, MCP Clients, GitHub OAuth"]

    subgraph CF["Cloudflare Edge (DNS + CDN + Pages)"]
        WWW["www.panino.sh\n301 → https://panino.sh"]
        PagesLanding["panino.sh\nCloudflare Pages (Static HTML/CSS/Media)\n/ · /terms · /privacy · /sitemap.xml"]
        PagesBridge["panino.sh Pages Functions (Transition Bridge)\n/api/* · /ws/* · /.well-known/*"]
        PagesDocs["docs.panino.sh\nCloudflare Pages (VitePress)\nUser · Self-Host · API · MCP"]
        CFAppProxy["app.panino.sh\nCloudflare DNS / Proxy (Bypass HTML & SW cache)"]
    end

    subgraph VPS["Production VPS (Nginx + Docker)"]
        Nginx["Nginx TLS Termination\nCOOP/COEP · /api · /ws · /.well-known"]
        SPA["Vue 3 + CR-SQLite WASM\n/var/www/app.panino.sh/dist"]
        API["Docker: api-service :8000\nSQLite · CR-SQLite · Yjs · Puppeteer · MCP"]
    end

    User --> WWW --> PagesLanding
    User --> PagesLanding
    User --> PagesDocs

    AppUser --> CFAppProxy --> Nginx
    PagesBridge -. "Legacy bridge\n(6–12 mo window)" .-> Nginx

    Nginx --> SPA
    Nginx --> API
```

---

## 2) Goals & Non-Goals

### Goals
1. **Fast, edge-cached marketing site on `panino.sh`** hosted on Cloudflare Pages so landing-page traffic never loads the VPS and hits sub-second LCP worldwide.
2. **Authentic product showcase using real Panino media** (no synthetic/mock UI drawings): looping `.webm` (+ `.mp4` fallback) clips and real screenshots from a realistic freelancer workspace, retained in [`docs/specs/proposed/public-web-presence/`](public-web-presence/).
3. **Clear, non-marketing positioning**: straightforward copy explaining what Panino is (*"A Markdown document app"*), no premium tier / donation-supported model with Patreon CTAs, multi-device UI comparison, fair promotional comparison with Bear, Obsidian, and Joplin, and an exhaustive plain-English feature list.
4. **First-class SEO, metadata, favicons, sitemaps, and social cards** across `panino.sh` and `docs.panino.sh`, while preventing search engines from indexing `app.panino.sh`.
5. **Single-source, up-to-date legal documents** (`/terms` and `/privacy`) shared between `panino.sh` and `app.panino.sh/#/terms`.
6. **Dedicated `docs.panino.sh` hub** covering User Guide, Self-Hosting, REST API v1 (auto-generated from `backend/api-service/addons/ai/openapi.js`), MCP setup, and Add-ons.
7. **Zero-breakage migration from `panino.sh` → `app.panino.sh`** for existing web users, iOS builds, MCP clients, GitHub OAuth, email links, and PDF image URLs.

### Non-Goals
- Adding analytics, advertising pixels, cookie consent banners, or third-party tracking scripts (keep `panino.sh` and `docs.panino.sh` tracker-free; Cloudflare Web Analytics at the edge is optional and cookieless).
- Changing Panino's authentication flow, database schema, or sync protocol.
- Introducing paid plans or SaaS billing.

---

## 3) Landing Page Specification (`panino.sh`)

### 3.1 Repository, Private Git Submodule & Tech Stack

The public web presence lives in a **new private GitHub repository (`kriscamilleri/panino-landing`)**, mounted inside `kriscamilleri/panino` as a git submodule at **`landing/`**—following the exact same pattern used by `ios/` (`kriscamilleri/panino-ios`):

```ini
# .gitmodules
[submodule "landing"]
	path = landing
	url = https://github.com/kriscamilleri/panino-landing.git
```

#### Standalone Submodule Layout & Contract Sync
Because Cloudflare Pages builds directly from the private `kriscamilleri/panino-landing` repository (where the parent `panino` repo is not checked out), **`landing/` must build 100% standalone** and must never import `../shared/` or `../backend/` directly:

```text
landing/                               # git submodule → github.com/kriscamilleri/panino-landing (private)
├── site/                              # panino.sh (Vue 3 + Vite SSG + Tailwind + Pages Functions bridge)
│   ├── src/
│   ├── public/                        # _headers, robots.txt, favicons, og-image.png, media/
│   └── functions/                     # Legacy /api/*, /ws/*, /.well-known/* bridge to app.panino.sh
├── docs-site/                         # docs.panino.sh (VitePress + llms.txt + OpenAPI reference)
├── synced/                            # Checksummed exports from parent repo (never hand-edited)
│   ├── legal/                         # terms.md, privacy.md (from parent shared/legal/)
│   ├── brand/                         # logo-mark.svg, logo-lockup.svg, generated icons
│   ├── openapi.json                   # from parent backend/api-service/addons/ai/openapi.js
│   └── sync-manifest.json             # SHA-256 checksums + parent commit SHA
└── .github/workflows/ci.yml           # Standalone build, link, SEO, llms.txt & Playwright/visual tests
```

- A parent-repo sync script (`scripts/sync-landing-contracts.mjs`, mirroring `scripts/build-ios-contract.mjs`) copies checksummed snapshots of `shared/legal/`, `shared/brand/`, and `openapi.json` into `landing/synced/` whenever legal copy, brand artwork, or the REST API changes.
- Because `kriscamilleri/panino` is public (AGPL-3.0) and `kriscamilleri/panino-landing` is private, public clones and fork PRs do not need access to `landing/`; parent-repo CI skips submodule checks when `landing/` is uninitialized.

#### Framework & Styling (`landing/site/`)
- **Framework:** **Vue 3 + Vite** (plain JavaScript ES modules — matching `frontend/` and VitePress in `docs-site/`, zero new framework to learn) with **build-time static prerendering** (`vite-ssg` or a lightweight Vite SSR prerender script using `vue/server-renderer`'s `renderToString` + `@unhead/vue`).
  - Prerendering emits complete static HTML for every route (`dist/index.html`, `dist/compare/{bear,obsidian,joplin}/index.html`, `dist/terms/index.html`, `dist/privacy/index.html`) with per-route `<title>`, `<meta>`, canonical, OpenGraph, and JSON-LD baked directly into the HTML so search engines, social scrapers, and non-JS AI crawlers read full content on the first byte—then hydrates cleanly as standard Vue 3 for interactive controls (hero media switcher).
  - Legal Markdown (`synced/legal/terms.md` and `privacy.md`) renders via `markdown-it` (already Panino's standard Markdown engine); `dist/sitemap.xml` and responsive WebP/AVIF media variants are emitted during the Vite build.
- **Styling:** Tailwind CSS adhering strictly to Panino's visual system (`docs/architecture/ui-design-system.md`): crisp white (`#FFFFFF`) and gray-50 (`#F9FAFB`) surfaces, charcoal (`#1F2937` / `#111827`) primary controls, `#E5E7EB` hairline borders, `rounded-md` controls, `rounded-lg` containers, blue (`#2563EB`) reserved strictly for hyperlinks, and zero external web fonts (system font stack for instant text paint).

### 3.2 Approved Page Structure & Content Blueprint

1. **Header Navigation (separate pages only — no in-page section anchors)**
   - Left: Panino SVG mark + `panino` wordmark linking to `/`.
   - Right: `Docs` (`https://docs.panino.sh`), `Patreon` (`<PATREON_URL>`), `GitHub` (`https://github.com/kriscamilleri/panino`), `Terms` (`/terms`), `Sign in` (`https://app.panino.sh/#/login`), primary CTA `Get started free` (`https://app.panino.sh/#/signup`).
2. **Hero (50/50 split layout)**
   - **Left column (direct, matter-of-fact copy):**
     - `<h1>`: *A Markdown document app.*
     - Subhead: *Write and organize documents in Markdown, preview as you type, collaborate in shared spaces, and export to PDF. Available in the browser, on iPhone and iPad, or self-hosted.*
     - 3 concise checkmarks: folders/coloured tags/links/search; screen & PDF styling with templates & placeholders; offline-first with automatic sync & live shared spaces.
     - CTAs: `Get started free` (`https://app.panino.sh/#/signup`) + `View on GitHub` (`https://github.com/kriscamilleri/panino`).
     - One-line disclosure directly beneath CTAs: *No premium tier — every feature is free, supported by donations on Patreon.*
   - **Right column (real media stage + 6-card switcher):**
     1. **`▶ Write & format` (default autoplay muted loop):** `panina-recipe.webm` / `.mp4` — Classic Maltese Panina recipe with opening text, royalty-free sandwich image via URL, Ingredients checklist (1st item checked), and adding the coloured `#recipe` tag via front matter.
     2. **`▶ Live sync`:** `live-sync.webm` / `.mp4` — `Pickled Gherkins` Shared Space live session (`[ML][SR]`), unbroken 3-item checklist, Sam typing `"let me find jamming session photo i took"`, pasting photo URL, backspacing the note, adding the date/location quote block, and switching cleanly to Dark Mode (unpressed `Light` button).
     3. **`Spaces`:** `spaces-manage.png` — Manage Spaces UI showing *Invite an editor*, *Members* (`Remove` / `Transfer ownership`), and *Pending invitations* (`Copy new link` / `Resend` / `Revoke`).
     4. **`Dark mode`:** `dark-mode.png` — Full obsidian dark mode with coloured tags, live session bar, jamming photo, and unpressed `Light` toggle.
     5. **`Templates`:** `templates.png` — Freelancer templates manager (*Client Proposal*, *Discovery Call Notes*, *Statement of Work*, *Invoice Cover Sheet*).
     6. **`WYSIWYG editor`:** `wysiwyg-editor.png` — Full Editor formatting toolbar open above inline-styled Markdown and live preview.
3. **4-Card Asymmetric Bento Grid (`bg-[#F9FAFB]`)**
   - Card 1 (7 cols): *Works offline on desktop and phone* — paired with `mobile-freelancer.png` in a crisp phone frame.
   - Card 2 (5 cols): *Custom PDFs, templates, and placeholders* + subtle footer note on Typewriter mode, voice dictation, internal links, and version history.
   - Card 3 (5 cols): *Add-ons you switch on when needed* — AI assistants (Claude, ChatGPT, Cursor), GitHub backup, Odoo.
   - Card 4 (7 cols, charcoal `#1F2937` anchor card): *Shared spaces, open source, and full exports* + `Get started free` & `View on GitHub` buttons.
4. **Multi-Device UI Comparison (*Designed for each screen size*)**
   - 3-column visual comparison:
     - **Desktop & Tablet** (`wysiwyg-editor.png`) — Mac, Windows, Linux, iPad; split-screen, installable PWA, full style/template/image tools.
     - **Mobile Web** (`mobile-freelancer.png`) — Any iOS/Android browser; dedicated touch UI, Quick Capture, bottom sheets, offline PWA.
     - **Native iOS & iPadOS** (`ios-native.png` — **pre-launch capture gate on macOS Xcode Simulator**) — SwiftUI app, Spotlight search, Share Sheet inbox, Apple Shortcuts, native PDF preview, exact web parity.
5. **Promotional Comparison (*How Panino compares*)**
   - 10-row comparison table: **Panino** vs **Bear** vs **Obsidian** vs **Joplin** covering:
     1. Pricing & tiers (*Free — no premium tier, donation supported*)
     2. Works in any browser (offline)
     3. Platforms
     4. Multi-device sync
     5. Real-time shared spaces
     6. Print & PDF customization
     7. Templates & placeholders
     8. Folders, coloured tags & links
     9. Open source & self-hostable
     10. AI assistants & integrations
   - 3-column callout row underneath: *Comparing with Bear?*, *Comparing with Obsidian?*, *Comparing with Joplin?*.
6. **Exhaustive Plain-English Feature List (*Everything Panino includes*)**
   - 6 categories, 42 plain-English checkmarked items (Writing & Editing; Styling, Templates & PDF; Organization & Search; Offline, Sync & Devices; Teams, Safety & History; Add-ons, Backup & Ownership).
7. **Donation / Patreon Callout (*No premium tier. Supported by donations.*)**
   - Plain statement that every feature is free and hosting/development is funded entirely by donations, with primary **`Support on Patreon →`** CTA and secondary **`Get started free`**.
8. **Minimal Footer**
   - Left: **`panino`** · `a pretty neat note & document management app` (`pretty neat` linking to `https://prettyneat.io`).
   - Right: `Docs`, `Patreon`, `Terms of Service`, `Privacy Policy`, `GitHub`, `Sign in`.

### 3.3 Retained Media Production Pipeline & Accessibility
All 9 candidate assets are committed in [`docs/specs/proposed/public-web-presence/`](public-web-presence/). Before promoting them into `landing/site/public/media/`:

1. **Safari / iOS Video Compatibility:** Transcode both `.webm` clips to H.264 `.mp4` (`yuv420p`, `-movflags +faststart`) and serve `<video>` with dual `<source>` tags (`.webm` first, `.mp4` second).
2. **Reduced Motion (`prefers-reduced-motion: reduce`):** Do not autoplay videos when reduced motion is enabled; display the crisp `poster` frame with an explicit Play button overlay.
3. **Layout Stability & Bandwidth:**
   - Set explicit `width="1280" height="800"` (and `width="390" height="844"` for mobile) on every `<video>` and `<img>` to guarantee `CLS = 0`.
   - Use `preload="auto"` only on Card 1 (`panina-recipe`), `preload="metadata"` on Card 2 (`live-sync`), and `loading="lazy"` on all below-the-fold screenshots.
   - Generate responsive `.avif` / `.webp` variants (`640w`, `1280w`, `1920w`) for all screenshots.
4. **Pre-launch Capture Gate:** Capture `ios-native.png` on macOS from Xcode Simulator (`ios/`) showing the same Pickled Gherkins / freelancer seed data so the 3-column device comparison has zero placeholders.
5. **Follow-up App Polish (separate PR):** Update `frontend/src/assets/main.css` dark-mode preview rules so default headings (`h1`–`h3`) and table headers (`th`) automatically adapt in dark mode without needing per-user Custom CSS.

---

## 4) SEO, Metadata, Favicons, Sitemaps & Social Cards

### 4.1 Per-Origin Indexing & Canonical Strategy

| Origin / Page | `<title>` | Meta Description (145–160 chars) | Robots | Canonical |
|---|---|---|---|---|
| `https://panino.sh/` | `Panino — Free, Offline-First Markdown Document App` | `Write and organize Markdown documents offline, collaborate in shared spaces, and export styled PDFs. Free, open source, with no premium tier—on web and iOS.` | `index, follow` | `https://panino.sh/` |
| `https://panino.sh/compare/bear` | `Panino vs Bear — Free, Open-Source Markdown Alternative` | `Honest comparison of Panino and Bear: offline web access, folders, Windows/Linux support, custom PDF print styles, shared spaces, and no Pro subscription.` | `index, follow` | `https://panino.sh/compare/bear` |
| `https://panino.sh/compare/obsidian` | `Panino vs Obsidian — Browser-Ready Markdown & Live Collaboration` | `Honest comparison of Panino and Obsidian: zero-install offline web app, built-in PDF styling, live shared spaces, open-source self-hosting, and native MCP.` | `index, follow` | `https://panino.sh/compare/obsidian` |
| `https://panino.sh/compare/joplin` | `Panino vs Joplin — Open-Source Notes with Live Spaces & PDF Styling` | `Honest comparison of Panino and Joplin: full offline web app, real-time collaborative spaces, built-in print presets, coloured tags, and free hosted sync.` | `index, follow` | `https://panino.sh/compare/joplin` |
| `https://panino.sh/terms` | `Terms of Service — Panino` | `Terms of Service for panino.sh, the free and open-source Markdown note and document management app.` | `index, follow` | `https://panino.sh/terms` |
| `https://panino.sh/privacy` | `Privacy Policy — Panino` | `Privacy Policy and GDPR disclosures for panino.sh, including local-first storage, shared spaces, and opt-in add-ons.` | `index, follow` | `https://panino.sh/privacy` |
| `https://docs.panino.sh/*` | `<Page Title> — Panino Docs` | Page-specific front-matter description | `index, follow` | `https://docs.panino.sh/<path>` |
| `https://app.panino.sh/` | `Panino — Workspace` | `Sign in to your Panino Markdown document workspace.` | `noindex, nofollow` | — |

### 4.2 Logo Rework, Favicons, App Icons & Manifest Matrix

#### Logo & Brand Mark Rework (Prerequisite)
The current [`frontend/public/icon.svg`](../../../frontend/public/icon.svg) is an early placeholder (a rounded square containing faint ruled lines and an un-outlined `Arial` `<text>` `"P"`). Because system `<text>` nodes render inconsistently across browsers and rasterizers, and fine ruled lines blur out at `16×16`, **reworking the logo is a Phase 1 prerequisite** before generating production icons or social cards:

- **Pure vector paths only:** No `<text>` elements or system font dependencies in the final SVG.
- **Multi-scale legibility:** Clean, recognizable silhouette from `16×16` browser favicons up to `1024×1024` iOS/iPadOS App Store artwork.
- **Light & dark surface parity:** Provide primary mark (`shared/brand/logo-mark.svg`), dark-surface variant (or self-contained icon tile that reads crisply on both `#FFFFFF` and `#151515`), and horizontal mark + wordmark lockup (`shared/brand/logo-lockup.svg`) for `panino.sh`, `docs.panino.sh`, `og-image.png`, and `README.md`.
- **Single source across all surfaces:** Propagate the approved artwork to `site/` (`panino.sh`), `docs-site/` (`docs.panino.sh`), `frontend/public/` (`app.panino.sh` favicons & PWA manifest), and `ios/App/Resources/Assets.xcassets/AppIcon.appiconset`.

#### Favicon & App Icon Matrix
`frontend/public/icons/` is currently empty and `frontend/index.html` points `apple-touch-icon` at an SVG (unsupported by Safari/iOS). Once the reworked logo is approved, run a shared brand icon build script (`scripts/generate-brand-icons.mjs`) from `shared/brand/logo-mark.svg` into `shared/brand/generated/` (synced into `site/public/`, `docs-site/public/`, and `frontend/public/`):

| File | Dimensions | Purpose |
|---|---|---|
| `favicon.ico` | 16×16, 32×32, 48×48 (multi-size) | Legacy browsers, crawlers, search SERP icons |
| `favicon.svg` | Vector (`any`) | Crisp modern browser tab icon |
| `favicon-32x32.png` | 32×32 PNG | Standard PNG fallback |
| `apple-touch-icon.png` | 180×180 PNG (opaque `#1f2937` background, no transparency) | iOS/iPadOS Home Screen & Safari bookmarks |
| `icon-192.png` | 192×192 PNG | Android / Chrome PWA manifest |
| `icon-512.png` | 512×512 PNG | PWA splash & install prompt |
| `maskable-icon-512.png` | 512×512 PNG (safe-zone padded) | Android adaptive maskable icon |
| `og-image.png` | 1200×630 PNG/JPG | OpenGraph & Twitter/X preview card (brand mark + headline + crisp workspace screenshot) |

Every page on `panino.sh` and `docs.panino.sh` includes:
- `<link rel="icon" href="/favicon.ico" sizes="32x32">`
- `<link rel="icon" href="/favicon.svg" type="image/svg+xml">`
- `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`
- `<meta name="theme-color" content="#1f2937">`
- OpenGraph (`og:type`, `og:site_name`, `og:title`, `og:description`, `og:url`, `og:image`, `og:image:width`, `og:image:height`, `og:image:alt`)
- Twitter Card (`twitter:card="summary_large_image"`, `twitter:title`, `twitter:description`, `twitter:image`)

### 4.3 Structured Data (JSON-LD)
Embed clean JSON-LD on `https://panino.sh/`:
- **`SoftwareApplication`**:
  - `name`: `"Panino"`
  - `applicationCategory`: `"ProductivityApplication"`
  - `operatingSystem`: `"Web, macOS, Windows, Linux, iOS, iPadOS, Android"`
  - `softwareHelp`: `"https://docs.panino.sh"`
  - `downloadUrl`: `"https://app.panino.sh"`
  - `license`: `"https://www.gnu.org/licenses/agpl-3.0.en.html"`
  - `isAccessibleForFree`: `true`
  - `offers`: `{ "@type": "Offer", "price": "0", "priceCurrency": "EUR" }`
  - `author`: `{ "@type": "Person", "name": "Kris Camilleri", "url": "https://prettyneat.io" }`
- **`WebSite`** (`name`, `url`) and **`FAQPage`** (5–7 concrete Q&As covering free/no-premium model, offline support, self-hosting, MCP/AI agents, and full data export) on `panino.sh`; **`TechArticle` / `BreadcrumbList`** on `docs.panino.sh`.

### 4.4 Sitemaps, `robots.txt` & AI Search Crawlers
- **`https://panino.sh/sitemap.xml`** (auto-generated at build time): lists `/`, `/compare/bear`, `/compare/obsidian`, `/compare/joplin`, `/terms`, `/privacy` with `<lastmod>`.
- **`https://panino.sh/robots.txt`** (explicitly welcomes standard search and AI citation/search crawlers):
  ```txt
  User-agent: *
  Allow: /
  Disallow: /api/
  Disallow: /ws/

  User-agent: OAI-SearchBot
  Allow: /

  User-agent: PerplexityBot
  Allow: /

  User-agent: Claude-SearchBot
  Allow: /

  Sitemap: https://panino.sh/sitemap.xml
  Sitemap: https://docs.panino.sh/sitemap.xml
  ```
- **`https://docs.panino.sh/sitemap.xml`** & **`https://docs.panino.sh/robots.txt`**: VitePress built-in `sitemap: { hostname: 'https://docs.panino.sh' }`, welcoming search & AI citation crawlers.
- **`https://app.panino.sh/robots.txt`** (plus `<meta name="robots" content="noindex, nofollow">` in `frontend/index.html` and `X-Robots-Tag: noindex, nofollow` in Nginx for `app.panino.sh`):
  ```txt
  User-agent: *
  Disallow: /
  Allow: /.well-known/
  ```
- Submit both sitemaps in Google Search Console & Bing Webmaster Tools post-launch.

### 4.5 LLM Discovery (`llms.txt`, `llms-full.txt`, Raw `.md` Mirrors)
To ensure AI search assistants (ChatGPT, Claude, Perplexity, Gemini) and coding agents describe Panino accurately without hallucinating paid tiers or missing capabilities:

1. **`https://panino.sh/llms.txt`** (hand-curated, < 10 KB, updated in lockstep with releases):
   - Opens with a crisp **`## Key facts`** block covering: Platforms (Web PWA on Mac/Windows/Linux/Android/iOS + native iOS & iPadOS app), Pricing (**100% free, no premium tier, donation-supported via Patreon**), Storage & Sync (offline-first SQLite WASM + CR-SQLite sync), Collaboration (Shared Spaces + live Yjs editing + member management), Publishing (separate screen & print/PDF style editors, cascading presets, cover-page rules, templates & `{{ variables }}`), Organization (folders, coloured tags, `[[` links, auto-TOC, `tag:`/`prop:` search), Add-ons (opt-in AI/MCP server with OAuth & scoped API keys, daily GitHub backup, Odoo Knowledge & Sales Orders), License & Ownership (AGPL-3.0, Docker self-hostable, Markdown ZIP / JSON / raw SQLite export).
   - Links to `https://panino.sh/compare/{bear,obsidian,joplin}`, `/terms`, `/privacy`, `https://docs.panino.sh/llms.txt`, and `https://docs.panino.sh/llms-full.txt`.
2. **`https://docs.panino.sh/llms.txt`**, **`llms-full.txt`**, and **raw `.md` mirrors**:
   - Auto-generated during VitePress build (e.g., via `vitepress-plugin-llms`), emitting a clean `.md` counterpart for every documentation page alongside `https://docs.panino.sh/openapi.json`.
   - Unlike JS-only SPA help sites, every HTML and `.md` page on `panino.sh` and `docs.panino.sh` is statically pre-rendered so non-JS AI fetchers receive full text in a single request.

### 4.6 High-Intent SEO Pages & Off-Site Entity Grounding
1. **Dedicated Comparison Pages (`panino.sh/compare/{bear,obsidian,joplin}`):**
   - Balanced, factual side-by-side comparisons linked from the homepage comparison section's *"Comparing with Bear / Obsidian / Joplin?"* cards.
   - Explicitly include a **"When to choose Bear / Obsidian / Joplin instead"** section on each page (builds reader trust and matches E-E-A-T / LLM preference for unbiased comparisons).
2. **Migration, Feature & Compliance Pages (`docs.panino.sh`):**
   - Migration guides matching real Panino import tools: `/guides/migrate-from-stackedit`, `/guides/migrate-from-obsidian`, `/guides/migrate-from-markdown`.
   - Focused feature & compliance pages: `/features/markdown-to-pdf`, `/features/typewriter-mode`, `/features/shared-spaces`, `/addons/mcp-ai-agents`, `/security/gdpr-and-privacy`.
   - Dated public **`docs.panino.sh/changelog`** synced with GitHub Releases to provide crawl freshness and recency signals for AI search.
3. **Off-Site Entity Grounding (Corroboration for LLMs):**
   - **Update root [`README.md`](../../../README.md) & GitHub Repository Topics:** Add shipped capabilities currently absent from `README.md` (Shared Spaces, live Yjs collaboration, native iOS app, coloured tags, `[[` internal links, auto-TOC, Typewriter mode, AI/MCP add-on, Odoo add-on, donation/no-premium-tier model) and configure GitHub topics (`markdown`, `local-first`, `sqlite`, `crsqlite`, `pwa`, `self-hosted`, `mcp`, `pdf`, `ios`, `open-source`).
   - **Curated directory submissions (post-launch):** `awesome-selfhosted`, `awesome-local-first`, `awesome-mcp-servers` (strong discovery leverage for Panino's built-in OAuth MCP server), and **AlternativeTo** (tagged as free, open-source alternative to Bear, Obsidian, Joplin, and StackEdit).

### 4.7 Performance Budget (Core Web Vitals)
- Target Lighthouse scores on `panino.sh` (mobile & desktop): **Performance ≥ 95**, **Accessibility ≥ 98**, **Best Practices ≥ 95**, **SEO = 100**.
- `LCP < 1.5s`, `CLS < 0.05`, `INP < 100ms`.
- Zero blocking external stylesheets or fonts; inline critical CSS if needed; total initial HTML + CSS + JS < 40 KB gzipped (excluding lazy/deferred video stream).

---

## 5) CDN, DNS, Hosting & Caching Architecture

### 5.1 Hosting Split (Cloudflare Pages from `panino-landing` + VPS Origin)
Per architectural decision, **`panino.sh`** and **`docs.panino.sh`** are deployed to **Cloudflare Pages** directly from the private **`kriscamilleri/panino-landing`** repository (global edge network, zero VPS compute/bandwidth) **after** the implementation passes local and CI verification, while **`app.panino.sh`** remains on the existing VPS.

| Subdomain | Cloudflare DNS Record | Target | Notes |
|---|---|---|---|
| `panino.sh` | CNAME (Apex flattening, Proxied) | `<panino-site>.pages.dev` | Cloudflare Pages project `panino-site` connected to private repo `kriscamilleri/panino-landing` (root directory `site/`, build `npm run build`, output `site/dist`) |
| `www.panino.sh` | CNAME (Proxied) | `panino.sh` | Cloudflare Redirect Rule: `301 https://panino.sh/$1` |
| `docs.panino.sh` | CNAME (Proxied) | `<panino-docs>.pages.dev` | Cloudflare Pages project `panino-docs` connected to private repo `kriscamilleri/panino-landing` (root directory `docs-site/`, build `npm run build`, output `docs-site/.vitepress/dist`) |
| `app.panino.sh` | A / AAAA (Proxied or DNS-only — see §5.3) | `<PROD_IP>` | Existing VPS Nginx + Docker `api-service` |

### 5.2 Cloudflare Pages Headers & Caching (`landing/site/public/_headers` and `landing/docs-site/public/_headers`)
Cloudflare Pages applies declarative `_headers` rules at the edge:

```text
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/media/*
  Cache-Control: public, max-age=31536000, immutable

/*.html
  Cache-Control: public, max-age=300, stale-while-revalidate=86400

/sitemap.xml
  Cache-Control: public, max-age=3600

/robots.txt
  Cache-Control: public, max-age=3600

/llms.txt
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=3600

/llms-full.txt
  Content-Type: text/plain; charset=utf-8
  Cache-Control: public, max-age=3600

/*.md
  Content-Type: text/markdown; charset=utf-8
  Cache-Control: public, max-age=3600
```

> **Note:** Do **not** set `Cross-Origin-Embedder-Policy: require-corp` or `Cross-Origin-Opener-Policy: same-origin` on `panino.sh` or `docs.panino.sh`—they do not run SQLite WASM, and omitting COEP keeps social crawlers and standard web tooling frictionless.

### 5.3 Cloudflare Configuration for `app.panino.sh` (VPS Origin)
If `app.panino.sh` is proxied (orange cloud) through Cloudflare for DDoS/edge protection, enforce these mandatory Cloudflare Rules on `app.panino.sh`:

1. **SSL/TLS Mode:** **Full (Strict)** with valid Let's Encrypt certificate (or Cloudflare Origin Certificate) on the VPS Nginx.
2. **Preserve COOP/COEP headers:** Never strip `Cross-Origin-Opener-Policy: same-origin` or `Cross-Origin-Embedder-Policy: require-corp` returned by Nginx—CR-SQLite WASM requires `SharedArrayBuffer`.
3. **Disable Cloudflare HTML/JS rewriting on `app.panino.sh`:** Turn OFF **Rocket Loader**, **Email Address Obfuscation**, and **Auto Minify** via Configuration Rule for `app.panino.sh/*` (they break Service Workers, WASM boot, and strict CSP).
4. **Cache Rules on `app.panino.sh`:**
   - **Bypass Cache:** `/index.html`, `/service-worker.js`, `/api/*`, `/ws/*`, `/.well-known/*`.
   - **Cache Eligible (Respect Origin):** `/assets/*`, `/*.wasm`, `/icons/*`, `/manifest.json`.
5. **WebSockets & Long PDF Renders:**
   - Enable Cloudflare **WebSockets**.
   - **Important timeout check:** Cloudflare's Free/Pro plan enforces a **100-second origin read timeout** on HTTP requests and closes idle WebSockets after ~100s. Confirm `backend/api-service` WebSocket ping/pong heartbeat runs at ≤ 30s intervals, and note that very large Puppeteer PDF renders exceeding 100s would time out under orange-cloud proxy (if long PDF renders > 100s are needed, keep `app.panino.sh` DNS-only grey cloud while `panino.sh` and `docs.panino.sh` stay on Cloudflare Pages!).

---

## 6) Documentation Hub (`docs.panino.sh`)

Create **`landing/docs-site/`** inside `kriscamilleri/panino-landing` using **VitePress** (matches Vue 3 / Vite / Node 24 toolchain, built-in local fuzzy search with zero external search SaaS, native dark mode, automatic sitemap):

### 6.1 Information Architecture
1. **Getting Started** — Overview, Web PWA & Offline Storage, Native iOS & iPadOS App, Keyboard Shortcuts.
2. **User Guide** — Writing & Markdown, Formatting Toolbar & Typewriter Mode, Voice Dictation, Templates & Front-Matter Variables (`{{ vars }}`), Custom Screen & Print/PDF Styling, Tags & Advanced Search (`tag:`, `prop:`, checklists), Internal Links (`[[`) & Auto-TOC, Revision History, Import & Export.
3. **Collaboration & Sync** — How Offline Sync Works, Shared Spaces (inviting, roles, removing members), Live Editing Sessions, Conflict Resolution.
4. **Add-ons** — Enabling Add-ons, **AI Agents & MCP Server** (Claude Desktop, ChatGPT, Cursor setup snippets, OAuth vs API keys, scopes), **GitHub Backup** (OAuth setup, daily schedule), **Odoo Integration** (Knowledge articles, Sales Order blocks).
5. **REST API v1 Reference** — Auto-generated at build time from `backend/api-service/addons/ai/openapi.js` (script `scripts/export-openapi.mjs` writes `docs-site/public/openapi.json` and generates/embeds interactive endpoint docs so docs never drift from backend code!).
6. **Migration & Security Guides** — Migrating from StackEdit, Obsidian, and plain Markdown folders; GDPR, Privacy & Local-First Security overview.
7. **Self-Hosting, Changelog & Operations** — Docker Compose Quickstart, Environment Variables (`.env` reference), Reverse Proxy & Nginx, Backups & Restore, Upgrading & Schema Versions, Public **Changelog** (synced with GitHub Releases), and Contributing (links to repo `AGENTS.md`).
8. **LLM / Agent Output** — Build-time generation of `/llms.txt`, `/llms-full.txt`, and per-page raw `.md` mirrors via `vitepress-plugin-llms`.

### 6.2 Cross-Origin Linking
- `panino.sh` links to `https://docs.panino.sh` in the top nav and footer, plus deep-links (e.g. Self-Hosting guide from the Open Source card, MCP guide from the Add-ons card).
- `app.panino.sh` Settings / AI MCP Setup / About menu can link directly to relevant `https://docs.panino.sh/...` guides.

---

## 7) Terms of Service & Privacy Policy — Creation, Migration & Updates

### 7.1 Single Source of Truth (Zero Drift)
Today Terms of Service is hardcoded inside `frontend/src/pages/TermsOfServicePage.vue` (last updated `2025-07-28`) and there is no dedicated Privacy Policy.

Move legal copy into **`shared/legal/`**:
- `shared/legal/terms.md` (with YAML front matter: `version`, `effectiveDate`, `lastUpdated`, `summaryOfChanges`)
- `shared/legal/privacy.md` (same front-matter schema)

Consumed in two places automatically via `scripts/sync-landing-contracts.mjs`:
1. **`landing/site/` (`panino.sh/terms` and `panino.sh/privacy`)** — Reads `landing/synced/legal/{terms,privacy}.md` to emit static, SEO-indexable canonical legal pages with table of contents and version history.
2. **`frontend/` (`app.panino.sh/#/terms`)** — `TermsOfServicePage.vue` renders `shared/legal/terms.md` directly (via `@panino/content-merge` or build-time import) and links to `https://panino.sh/privacy`, so offline users can still read Terms inside the app with zero drift from `panino.sh/terms`.

### 7.2 Required Content Updates (2025-07-28 → Production Launch)

#### Terms of Service (`shared/legal/terms.md`)
1. **Canonical URLs & Scope:** Update repository URL from `pn-markdown-notes` → `https://github.com/kriscamilleri/panino`. Define scope explicitly across `panino.sh`, `app.panino.sh`, `docs.panino.sh`, and the native iOS/iPadOS app.
2. **Donations & No Premium Tier:** State explicitly that Panino has no paid tier, all features are provided free, and Patreon donations are voluntary, non-refundable support that do not establish a paid SLA or commercial contract.
3. **Shared Spaces & Live Collaboration:** Explain that each Shared Space uses an isolated space database; space owners can invite or remove members; **revoking access stops future server sync, but offline copies already synced to a former member's device cannot be remotely recalled** (matching the exact notice in `SpacesPage.vue`).
4. **Data Storage, Backups & Retention (Reconcile Reality):** Clarify that user accounts & spaces run on per-user / per-space SQLite databases on the EU/Malta-operated instance; server operational backups are for disaster recovery only (not guaranteed user recovery, and personal image uploads may not be covered), so users remain responsible for maintaining their own exports (Markdown ZIP, JSON, SQLite, or GitHub Backup).
5. **Opt-In Add-ons & Third-Party Services:**
   - **AI Agents (MCP / API keys):** Enabling the add-on and authorizing an external AI app (Claude, ChatGPT, Cursor, etc.) transmits requested document content to that third-party provider under their terms and privacy policy.
   - **GitHub Backup:** Stores encrypted OAuth tokens to push workspace snapshots to a user-selected GitHub repo.
   - **Odoo Integration:** Stores encrypted credentials to connect to the user's designated Odoo server.
6. **Acceptable Use, Abuse & Termination:** Keep EU/Malta governing law; note rate limiting and anti-abuse enforcement (including Cloudflare Turnstile on signup and API rate limits).
7. **Change Notice Process:** Commit legal updates with bumped `lastUpdated` + `version`, publish a brief summary in `## Change Log` at the bottom of the page and in GitHub Releases/Changelog.

#### New Dedicated Privacy Policy (`shared/legal/privacy.md` — GDPR & App Store Ready)
Required both for EU/Malta GDPR clarity and Apple App Store review (`panino-ios`):
1. **Data Controller & Contact:** Kris Camilleri (Malta, EU), dedicated contact email (e.g. `privacy@panino.sh`) in addition to the GitHub `COMPLIANCE` issue path.
2. **What Data Is Collected & Why (Lawful Basis — Contract / Legitimate Interest):**
   - Account info: name, email address, hashed password, email verification status.
   - Content & sync data: documents, folders, tags, styles, templates, images, revision history, Shared Space membership & invitations.
   - Security & session logs: hashed refresh tokens, user-agent / device session timestamps, IP-based rate-limit counters (in memory / short-lived logs).
   - Optional add-on credentials (only if user enables an add-on): encrypted GitHub/Odoo tokens, hashed AI API keys & OAuth grants.
3. **Zero Tracking & Zero Ads:** Explicit statement that `panino.sh`, `app.panino.sh`, and `docs.panino.sh` use no third-party advertising trackers, no cross-site tracking cookies, and do not sell user data. Only strictly necessary auth/image cookies are used on `app.panino.sh`.
4. **Sub-Processors & External Services:** List infrastructure/optional processors clearly (VPS host, Cloudflare CDN & Turnstile, transactional SMTP provider for verification/reset/invite emails, plus user-initiated third parties: GitHub, Odoo, user-connected AI providers, Patreon for voluntary donations).
5. **Data Portability & Deletion (GDPR Arts. 15–20):** Explain self-service export tools (Markdown ZIP, JSON, raw SQLite) and how to request full account & data deletion (with 30-day response SLA).
6. **Legacy Route Migration:** Add client-side redirect on `panino.sh` for `/#/terms` → `/terms` (and keep `app.panino.sh/#/terms` working).

---

## 8) Domain Split Migration Plan (`panino.sh` → `app.panino.sh`)

Moving the live SPA from `https://panino.sh` to `https://app.panino.sh` touches **origin-scoped browser storage, OAuth callbacks, iOS Universal Links, MCP endpoints, PDF image resolution, and email links**. Every touchpoint below must be handled to achieve zero user breakage.

### 8.1 Full Touchpoint Audit & Required Changes

| System | Current State (`panino.sh`) | Target State (`app.panino.sh`) | Migration & Compatibility Strategy |
|---|---|---|---|
| **Browser IndexedDB / OPFS SQLite** | Stored under origin `https://panino.sh` | Stored under origin `https://app.panino.sh` | Origin storage cannot be transferred cross-origin. Show a **7-day pre-cutover in-app banner** on `panino.sh` prompting users to verify `Sync On` before the domain move. After cutover, signing into `app.panino.sh` automatically pulls all synced docs & spaces from the server. |
| **Legacy `#/...` Bookmarks & Email Links** | Links like `https://panino.sh/#/doc/<uuid>`, `#/spaces/invitations/<tok>`, `#/verify-email/<tok>`, `#/reset-password/<tok>`, `#/addons/ai/authorize?...` | `https://app.panino.sh/#/...` | Hash fragments never reach servers/CDN. Include a tiny synchronous inline `<script>` in `site/index.html` `<head>` that matches legacy app hashes (`^#\/(login\|signup\|doc\|folder\|spaces\|settings\|styles\|print-styles\|templates\|images\|revisions\|verify-email\|reset-password\|forgot-password\|addons\|loading\|search\|folders)\b`) and calls `location.replace('https://app.panino.sh/' + location.search + location.hash)` before first paint. Redirect `#/terms` → `/terms`. |
| **Legacy API, WS & OAuth Discovery** | `https://panino.sh/api/*`, `wss://panino.sh/ws/*`, `https://panino.sh/.well-known/*` | `https://app.panino.sh/api/*`, `wss://app.panino.sh/ws/*`, `https://app.panino.sh/.well-known/*` | **Cloudflare Pages Functions bridge** on `panino.sh` (`site/functions/api/[[path]].js`, `site/functions/ws/[[path]].js`, `site/functions/.well-known/[[path]].js`) transparently forwarding legacy traffic to `https://app.panino.sh` for 6–12 months so existing iOS apps, MCP integrations, and embedded image links never break. Log/monitor legacy hit counts to know when retirement is safe. |
| **PDF Image Origin Allowlist (`backend/api-service/pdf.js`)** | Treats `FRONTEND_URL` & `PUBLIC_API_BASE_URL` as internal origins | `FRONTEND_URL=https://app.panino.sh`, `PUBLIC_API_BASE_URL=https://app.panino.sh/api` | Add optional env var `LEGACY_PUBLIC_ORIGINS=https://panino.sh` so `pdf.js` continues recognizing older `https://panino.sh/api/images/<uuid>` URLs embedded inside existing Documents as internal (bypassing external SSRF fetch and resolving locally). |
| **GitHub OAuth App** | Callback `https://panino.sh/api/addons/github/callback` | Callback `https://app.panino.sh/api/addons/github/callback` | Update GitHub OAuth App homepage to `https://panino.sh` and Authorization Callback URL to `https://app.panino.sh/api/addons/github/callback` simultaneously with production `.env` cutover. Existing encrypted user tokens remain valid (key unchanged). |
| **AI Agents / MCP OAuth** | Issuer/resource `https://panino.sh/api/addons/ai/v1/mcp` | Canonical `https://app.panino.sh/api/addons/ai/v1/mcp` | Update `PUBLIC_API_BASE_URL` & `FRONTEND_URL` in `.env` so new MCP connections authorize against `app.panino.sh`. Legacy `panino.sh` bridge keeps existing API-key clients working; note in release changelog that OAuth-connected MCP clients may need one-click reconnect once pointed at `app.panino.sh`. |
| **Native iOS App (`ios/`)** | `defaultHostedBaseURL = https://panino.sh/api`, `allowedHosts = ["panino.sh"]`, `applinks:panino.sh` | `defaultHostedBaseURL = https://app.panino.sh/api`, `allowedHosts = ["app.panino.sh", "panino.sh"]`, `applinks:app.panino.sh` + `applinks:panino.sh` | Ship iOS update supporting BOTH hosts before retiring the `panino.sh` bridge. Serve `/.well-known/apple-app-site-association` on BOTH `panino.sh` (static file on Cloudflare Pages) and `app.panino.sh` (proxied by Nginx to `api-service`). |
| **Cloudflare Turnstile** | Hostname `panino.sh` | Add `app.panino.sh` to Turnstile widget hostnames | Add `app.panino.sh` in Cloudflare Turnstile dashboard **before** cutover (can hold both hostnames simultaneously). |
| **SMTP & Emails** | `FRONTEND_URL=https://panino.sh` | `FRONTEND_URL=https://app.panino.sh` | Password resets, email verification, and Space invitations automatically emit `https://app.panino.sh/#/...` links; `SMTP_FROM="Panino <noreply@panino.sh>"` stays unchanged. |
| **Repo & Brand Links** | `AuthForm.vue` & `TermsOfServicePage.vue` still link `pn-markdown-notes` | Update to `https://github.com/kriscamilleri/panino` + add link back to `https://panino.sh` and `https://docs.panino.sh` | Clean up in `frontend/` PR before cutover. |

### 8.2 Legacy Hash Redirector (`landing/site/index.html` `<head>`)
```html
<script>
  (function () {
    var h = window.location.hash || '';
    if (h === '#/terms' || h.indexOf('#/terms?') === 0) {
      window.location.replace('/terms');
      return;
    }
    if (/^#\/(login|signup|doc|folder|spaces|settings|styles|print-styles|templates|images|revisions|verify-email|reset-password|forgot-password|addons|loading|search|folders)(\/|\?|$)/.test(h)) {
      window.location.replace('https://app.panino.sh/' + window.location.search + h);
    }
  })();
</script>
```

---

## 9) VPS Nginx, `deploy.sh` & CI Changes

### 9.1 VPS Production Config (`app.panino.sh`)
Because `panino.sh` and `docs.panino.sh` are hosted on **Cloudflare Pages**, the VPS only needs to serve **`app.panino.sh`**:

1. Update production `.env` on VPS:
   ```ini
   DOMAIN="app.panino.sh"
   FRONTEND_URL="https://app.panino.sh"
   PUBLIC_API_BASE_URL="https://app.panino.sh/api"
   LEGACY_PUBLIC_ORIGINS="https://panino.sh"
   ```
2. **`nginx.conf.template`** enhancements for `app.panino.sh`:
   - Add `add_header X-Robots-Tag "noindex, nofollow" always;` on SPA routes (`/` and `/index.html`), keeping `/.well-known/*` clean.
   - Keep `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on `app.panino.sh`.
   - Serve `/robots.txt` (`Disallow: /`, `Allow: /.well-known/`).
   - Keep `/var/www/${DOMAIN}/dist` deployment layout intact so `deploy.sh` continues working with minimal changes!
3. **`deploy.sh`**:
   - No breaking changes required: setting `DOMAIN="app.panino.sh"` in `.env` automatically issues Let's Encrypt cert for `app.panino.sh`, installs `/var/www/app.panino.sh/dist`, and writes the Nginx vhost!
   - During the staged cutover (before switching `panino.sh` DNS to Cloudflare Pages), temporarily keep the old `/etc/nginx/sites-enabled/panino.sh` vhost active alongside `app.panino.sh` so `app.panino.sh` can be fully smoke-tested **before** flipping `panino.sh` DNS!

### 9.2 CI / CD Workflows (`kriscamilleri/panino-landing` + Parent Repo)
- **Private repo CI (`landing/.github/workflows/ci.yml`):**
  - Runs on every PR and push to `main` in `kriscamilleri/panino-landing`:
    - Builds `site/` and `docs-site/` (`npm ci && npm run build`).
    - Verifies `site/dist/sitemap.xml`, `site/dist/robots.txt`, `site/dist/llms.txt`, `site/dist/compare/{bear,obsidian,joplin}/index.html`, `site/dist/terms/index.html`, `site/dist/privacy/index.html`, `site/dist/og-image.png`, and all favicons exist.
    - Verifies `docs-site/.vitepress/dist/llms.txt`, `llms-full.txt`, `sitemap.xml`, and `openapi.json` exist.
    - Checks for zero broken internal links, validates JSON-LD & meta tags, verifies Pages Functions legacy bridge unit tests, and runs headless browser smoke/responsive checks (including verifying video/poster rendering and reduced-motion behavior).
- **Cloudflare Pages Deployment (from `kriscamilleri/panino-landing`):**
  - Connect Cloudflare Pages Git Integration (or deploy via `cloudflare/wrangler-action` gated on CI passing) for `panino-site` (`site/`) and `panino-docs` (`docs-site/`). PRs get isolated `*.pages.dev` preview URLs for visual & Lighthouse verification before merging to `main` and deploying to production.
- **Parent repo CI (`kriscamilleri/panino/.github/workflows/test.yml`):**
  - Does **not** require cloning the private `landing/` submodule (so public forks and CI stay green).
  - Runs `scripts/sync-landing-contracts.mjs --check` locally and in maintainer workflows whenever `landing/` is checked out, ensuring `landing/synced/` matches `shared/legal/`, `shared/brand/`, and `backend/api-service/addons/ai/openapi.js`.

---

## 10) Phased Implementation & Rollout Plan

### Phase 1 — Private Submodule Setup, Logo Rework, Legal, Brand Icons & Media Prep
- [ ] Confirm Patreon URL, `privacy@panino.sh` inbox, and any legal wording tweaks with Kris.
- [ ] Create private repository **`kriscamilleri/panino-landing`** and mount it as a git submodule at **`landing/`** in `kriscamilleri/panino` (`.gitmodules`).
- [ ] **Rework the Panino logo** (§4.2): design and approve pure-vector `shared/brand/logo-mark.svg` and `shared/brand/logo-lockup.svg` (light & dark compatible), replacing the placeholder `frontend/public/icon.svg` and updating `ios/` `AppIcon.appiconset`.
- [ ] Create `shared/legal/terms.md` and `shared/legal/privacy.md`; update `frontend/src/pages/TermsOfServicePage.vue` and `AuthForm.vue` (canonical repo link `kriscamilleri/panino` + link to `https://panino.sh`).
- [ ] Build `scripts/generate-brand-icons.mjs` (from reworked logo) and `scripts/sync-landing-contracts.mjs` (syncing checksummed `legal/`, `brand/`, and `openapi.json` into `landing/synced/`).
- [ ] Transcode retained `.webm` assets (`panina-recipe.webm`, `live-sync.webm`) to include H.264 `.mp4` fallbacks; capture `ios-native.png` from macOS Xcode Simulator.

### Phase 2 — Implement, Verify & Test `landing/` (`panino.sh` & `docs.panino.sh`)
- [ ] Build `landing/site/` (Vue 3 + Vite with static prerendering + Tailwind) implementing the exact approved layout (§3.2), dedicated `/compare/{bear,obsidian,joplin}` pages (§4.6), legal pages (`/terms`, `/privacy`), `llms.txt` (§4.5), legacy hash redirector (§8.2), Cloudflare Pages Functions bridge (§8.1), `_headers`, `robots.txt`, `sitemap.xml`, JSON-LD (`SoftwareApplication` + `FAQPage`), and OpenGraph cards.
- [ ] Build `landing/docs-site/` (VitePress) with User Guide, Migration & GDPR Guides, Self-Hosting, Add-ons/MCP, Public Changelog, REST API v1 OpenAPI reference (from `landing/synced/openapi.json`), and `llms.txt` / `llms-full.txt` / `.md` mirror generation.
- [ ] Refresh root `README.md` and GitHub repository topics so off-site LLM grounding matches the current product (§4.6).
- [ ] Add standalone CI verification (`landing/.github/workflows/ci.yml`): build, broken-link audit, SEO/meta/JSON-LD/sitemap/`llms.txt` assertions, Pages Functions unit tests, and desktop/tablet/mobile browser verification.
- [ ] Deploy preview builds to Cloudflare Pages (`*.pages.dev`), verify Lighthouse scores (Performance ≥ 95, Accessibility ≥ 98, SEO = 100), and test every route, video, and legacy hash redirect before production cutover.

### Phase 3 — Backend, iOS & Dual-Origin Prep (Zero Downtime)
- [ ] Add `LEGACY_PUBLIC_ORIGINS` support to `backend/api-service/pdf.js` (+ unit tests) so old `https://panino.sh/api/images/*` URLs remain treated as internal during PDF export.
- [ ] Add `X-Robots-Tag: noindex, nofollow` + `/robots.txt` to `nginx.conf.template` and `<meta name="robots" content="noindex, nofollow">` to `frontend/index.html`.
- [ ] Update `ios/` (`ServerConfiguration.swift`, `AppContainer.swift`, `App/project.yml`) to accept both `app.panino.sh` and `panino.sh` and target `app.panino.sh` by default.
- [ ] Add `app.panino.sh` to Cloudflare Turnstile allowed hostnames.
- [ ] Provision `app.panino.sh` DNS A/AAAA record → VPS, obtain Let's Encrypt TLS cert, deploy `app.panino.sh` Nginx vhost alongside `panino.sh`, and run full end-to-end verification on `https://app.panino.sh` (signup, login, CR-SQLite sync, WebSocket live session, PDF export, image upload, GitHub backup, MCP).
- [ ] Optional: Display a 7-day in-app notice banner on `https://panino.sh` alerting active users of the move to `https://app.panino.sh` so offline devices finish syncing.

### Phase 4 — Production Cutover & Verification
1. Take a fresh streaming production database backup (`./scripts/production-database-backup/backup-production-databases.sh`) and verify checksum.
2. Update production `.env` (`DOMAIN`, `FRONTEND_URL`, `PUBLIC_API_BASE_URL`, `LEGACY_PUBLIC_ORIGINS`) and GitHub OAuth callback URL (`https://app.panino.sh/api/addons/github/callback`), then deploy `app.panino.sh`.
3. Attach `docs.panino.sh` custom domain to Cloudflare Pages `panino-docs` project and verify HTTPS + sitemap.
4. Flip `panino.sh` DNS to Cloudflare Pages `panino-site` project (with Pages Functions legacy bridge active) and `www.panino.sh` → `301 https://panino.sh`.
5. **Post-cutover verification checklist:**
   - `curl -I https://panino.sh` → `200`, Cloudflare edge hit, security headers present, **no** COOP/COEP.
   - `curl -I https://www.panino.sh` → `301 https://panino.sh/`.
   - `curl -I https://app.panino.sh` → `200`, `COOP: same-origin`, `COEP: require-corp`, `X-Robots-Tag: noindex, nofollow`.
   - Visit `https://panino.sh/#/login` and `https://panino.sh/#/doc/test` → instant client redirect to `https://app.panino.sh/#/...`.
   - `curl -I https://panino.sh/.well-known/apple-app-site-association` → `200 application/json`.
   - `curl -I https://panino.sh/api/addons/ai/v1/mcp` → proxied cleanly to backend (not 404).
   - Verify `panino.sh/sitemap.xml`, `panino.sh/robots.txt`, `panino.sh/llms.txt`, `docs.panino.sh/sitemap.xml`, `docs.panino.sh/llms.txt`, `docs.panino.sh/llms-full.txt`, OpenGraph preview debugger, and Google Search Console / Bing Webmaster submission.
   - Submit Panino listings to `awesome-selfhosted`, `awesome-local-first`, `awesome-mcp-servers`, and AlternativeTo.
6. **Rollback:** Point `panino.sh` DNS back to VPS IP, restore previous `.env` (`FRONTEND_URL`/`PUBLIC_API_BASE_URL`), and revert GitHub OAuth callback URL. Zero database changes occur during cutover, so rollback is instant.

---

## 11) Open Decisions Before Phase 1

1. **Logo Direction:** Confirm visual direction for the reworked pure-vector Panino mark & wordmark lockup before running icon/OG generation.
2. **Patreon URL:** Confirm the exact public Patreon URL to link from `panino.sh` nav, hero, CTA block, footer, and Terms.
3. **Privacy / Compliance Email:** Confirm whether to configure `privacy@panino.sh` (or another address) for GDPR requests alongside the GitHub `COMPLIANCE` issue path.
4. **`app.panino.sh` Cloudflare Proxy Mode:** Decide between **DNS-only (grey cloud)** on `app.panino.sh` (simplest, preserves 300s Nginx PDF timeout and direct WebSockets) vs **Proxied (orange cloud)** with the §5.3 Cache/Configuration Rules (adds Cloudflare DDoS shielding, caps single HTTP PDF renders at 100s on Free/Pro).
5. **Pre-cutover Banner Window:** Confirm whether to run a 7-day in-app sync notice on `panino.sh` before flipping DNS, or cut over immediately once `app.panino.sh` passes verification.
6. **Legacy Bridge Sunset:** Confirm target retention window (recommended: 6–12 months) before retiring the Cloudflare Pages Functions proxy on `panino.sh/api/*`.
