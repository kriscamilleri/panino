# Native Desktop App (Panino for Windows & Linux) — Architecture & Wave Plan

> Local-first native Windows & Linux desktop client for Panino built with Rust, GPUI, `gpui-component`, Blitz, QuickJS-NG (`rquickjs`), `yrs`, and statically linked CR-SQLite over the versioned `shared/` contract.
> Status: active (Waves 0–5 complete — verified through Gate 5.Verify; ready for physical Windows/Flatpak/Snap host smoke & release tagging)
> Created: 2026-12-27
> Last updated: 2026-12-27 — Gate 5.Verify passed SA-Verifier (265 workspace tests + 36/36 Layer 3 Light & Dark screenshots + 1:1 Panino Web UI styling parity + Flatpak/Snap/Windows packaging & CI)
> Related specs: [`ios-native-app.md`](../active/ios-native-app.md), [`ios-web-parity.md`](../active/ios-web-parity.md), [`workspace-layouts.md`](../proposed/workspace-layouts.md)

---

## 1) Summary & Goals

Panino already ships a local-first Vue 3 PWA (`frontend/`) and a native iOS 26+ / iPadOS 26+ client (`ios/`). Both share one CR-SQLite change-set replication protocol (`POST /sync`), COLLAB-00 WebSocket pokes, optional Yjs live sessions (`COLLAB-05`), and a checksummed JavaScript/SQL contract built from `shared/`.

This spec defines the architecture, repository layout, Preview engineering strategy, parallel subagent execution plan, and phased delivery plan for a **native Windows & Linux desktop client (`panino-desktop`)** with **full Web & iOS feature parity**—including personal & shared spaces, optional Guest local-only mode, custom/self-hosted server targeting, CR-SQLite sync, 3-way conflict resolution, live Yjs collaboration, Workspace Layouts, Named Preview & Print Styles, PDF export, Revisions, Image Manager, Import/Export, and all server-backed Add-ons (`ai`, `github`, `odoo`).

### Performance & Architecture Goals

- **Zed-class writing responsiveness:** Sub-350 ms cold start, ~35–70 MB typical RAM, locked 120 FPS list/editor scrolling, and **<5 ms keystroke latency even on 500 KB – 2 MiB documents** (eliminating Panino Web's OverType full-DOM `innerHTML` rebuild bottleneck).
- **Zero OS WebView & zero heavy browser engine:** No Electron/Chromium, no V8, no SpiderMonkey, and no nested `WebView2` / `WebKitGTK` child windows (avoiding Wayland subsurface fragility and z-order modal clipping).
- **100% `markdown-it` & `shared/` parity:** Keep `markdown-it` and the existing `shared/` pure-JS domain modules via `rquickjs` (`quickjs-ng`) backed by native Rust `TextEncoder`/`TextDecoder`/`Intl` host shims, while keeping live Preview fast on large documents through threshold-gated incremental chunking.
- **Native desktop storage & OS ergonomics:** Native C SQLite + Rust CR-SQLite via Cargo `rlib` (no WASM/OPFS overhead), OS credential storage (`oo7` on Linux, Windows Credential Manager on Windows), XDG portals / native dialogs, offline image caching, and hardware-accelerated Linux Flatpak & Snap plus Windows `.msi`/NSIS installers.

### Explicit V1 Non-Goals

- **In-app voice dictation:** Deferred for V1 (rely on OS-level dictation such as Windows `Win+H`).
- **Offline Chromium PDF generation:** Deferred (V1 uses server `POST /render-pdf` + lazy-loaded in-app `pdfium-render` PDF viewer for Chrome-identical inline preview, plus native Save As + OS PDF viewer and capability-gated Exact HTML Preview in Browser for offline/Guest printing).
- **AppImage packaging:** Excluded in favor of Flatpak and strict Snap with hardware GPU/Vulkan acceleration.

---

## 2) Locked Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Target platforms** | **Linux** (x64/ARM64, Wayland + X11) & **Windows** (10/11, x64/ARM64) | Covers desktop users outside Apple's ecosystem with first-class native rendering on both OSes. |
| **Server targeting & Guest mode** | Hosted Panino default + optional **Custom / Self-Hosted Server URL** on sign-in, plus **Guest local-only mode** (`user:guest` with upgrade-on-sign-in) | Matches Web & iOS self-hosted workflows; namespaces local SQLite DBs, cursors, `ImageCache`, and credentials by `(serverOrigin, userId)`. |
| **UI framework & editor** | **`gpui` + `gpui-component`** | DirectX 11 + DirectWrite on Windows; Vulkan + Fontconfig on Linux. `gpui-component` provides a rope + Tree-sitter Markdown editor, resizable split panes, tree views, modals, tables, and virtualized lists. |
| **Markdown Preview renderer** | **Blitz (`panino-preview-blitz` crate)** — `blitz-html` + `blitz-dom` + `Stylo` + `Taffy` + `Parley` + `blitz-paint` + `anyrender_vello_cpu` | Pure-Rust, zero-JS HTML5 + Gecko `Stylo` CSS engine painting directly into GPUI's canvas. Supports Panino's `DEFAULT_PREVIEW_STYLES`, Named Styles, arbitrary `customCSS`, and `html: true` raw HTML with zero OS WebView airspace bugs. |
| **Markdown parser & shared JS runtime** | **`markdown-it` + `shared/` via `rquickjs` (`quickjs-ng`)** on a dedicated background worker thread, augmented with native Rust **`TextEncoder`/`TextDecoder`** and **`Intl`** host shims | ~1 MB pure-C99 runtime compiling in ~2 s on Linux and Windows MSVC. Reuses `panino-shared-bundle.js` without V8 (~30 MB C++). Native Rust shims prevent `Intl` crashes in `odooSaleOrderBlock.js`, fix `propertyFilter.js` `localeCompare` & `GLOBAL_DATE`/`GLOBAL_TIME` OS locale formatting, and eliminate `iosBridge.js` boxed-array UTF-8 heap spikes. |
| **Large-document Preview speed (500 KB – 2 MiB)** | Single-pass `markdown-it` under 64 KB; **threshold-gated safe top-level chunking + dirty-chunk `rquickjs` + incremental/windowed Blitz updates** at ≥64 KB | Neutralizes QuickJS's lack of a JIT and avoids full-document Stylo/Taffy/Parley rebuilds on every keystroke, keeping live Preview rebuilds around ~10–25 ms while the editor stays at 120 FPS. |
| **Live collaboration (`COLLAB-05`)** | Wire-identical Yjs via native **`yrs`** (default 64-bit `ClientID` decoder, 32-bit random client IDs, `OffsetKind::Utf16`, `yrs::merge_updates_v1`, origin-scoped `yrs::UndoManager`) | Matches Panino's single `Y.Text("content")` V1 binary protocol and UTF-16 `{ cursor, selection }` presence offsets byte-for-byte with zero JS bridge overhead; Desktop does not ship `panino-yjs-bundle.js`. |
| **Local database & sync** | Dedicated **`crates/panino-crsqlite-sys`** compiling `cr-sqlite`'s C amalgamation (`cc::Build`, `SQLITE_EXTRA_INIT=core_init`) + linking `cr-sqlite`'s Rust core as a Cargo **`rlib`** (never a Rust `staticlib`), linked into `rusqlite` without `bundled` | Eliminates `LNK2005` duplicate `libstd`/allocator symbol collisions on Windows MSVC and guarantees `SELECT crsql_finalize();` on every connection close/drop (preventing Windows NTFS file-lock `os error 32` errors). |
| **Repository layout** | Separate GitHub repo `kriscamilleri/panino-desktop` mounted as a git submodule at `desktop/` | Keeps Cargo/Rust history independent while pinning an exact tested revision from `panino`, mirroring `ios/`. Never imports `../shared/` directly. |
| **Sign-up & OAuth flows** | System browser + **ephemeral `127.0.0.1:<port>` loopback listener** with **PKCE one-time handoff** (no tokens in URLs!) + optional `panino://` single-instance URI scheme; direct in-app sign-up when `GET /auth/config` reports `turnstileRequired: false` | Keeps Cloudflare Turnstile and GitHub/AI OAuth secure without leaking JWTs/`pns_…` refresh tokens into browser history or allowing open redirects. |
| **PDF export & print parity** | Server-side `POST /render-pdf` (Puppeteer) + lazy-loaded in-app **`pdfium-render`** inline PDF preview (`libpdfium` `chromium/8230`, 0 MB idle RAM) + native Save As / OS PDF viewer (`org.freedesktop.portal.OpenURI.OpenFile` FD on Linux) + capability-gated **"Open Exact HTML Preview in Browser"** loopback escape hatch | Guarantees 100% Chromium-exact Print Styles, headers/footers, and inline Chrome-identical PDF preview inside Print Styles & PDF Export modals while keeping idle RAM flat and working cleanly inside Flatpak/Snap sandboxes. |
| **Credential storage** | **`oo7`** on Linux (auto-selects XDG Secret Portal in Flatpak and D-Bus Secret Service on host/Snap) + **Windows Credential Manager** (`windows-native`) on Windows; explicit no-keyring prompt on headless Linux | Avoids `keyring`'s reboot-ephemeral Linux kernel `keyutils` default and never silently persists plaintext tokens to disk. |
| **Linux graphics baseline** | **Hardware Vulkan 1.1+** (Mesa RADV/ANV or NVIDIA proprietary) with diagnostic startup dialog (including Flatpak NVIDIA driver-skew detection) + `PANINO_ALLOW_EMULATED_GPU=1` escape hatch for VMs/CI | GPUI requires hardware Vulkan for responsive 60–120 FPS rendering; software Vulkan (`lavapipe`/`llvmpipe`) degrades UX severely and must fail visibly unless explicitly opted into. |
| **Packaging & distribution** | Linux **Flatpak** (`org.freedesktop.Platform` 24.08+) + **Snap** (`core24`, strict confinement with `network-bind`) — **no AppImage**; Windows **`.msi` (WiX)** / **NSIS** installer | Both Linux package formats must provide full host **hardware GPU/Vulkan acceleration** (Flatpak `--device=dri` + Freedesktop GL/NVIDIA extensions; Snap `gpu-2404`/`mesa-2404` + `opengl`) without bundling conflicting Mesa/`libvulkan` libraries. |

---

## 3) System Architecture & Cargo Workspace Layout

### 3.1 Layer Breakdown

```text
┌───────────────────────────────────────────────────────────────────────────┐
│  panino-desktop (GPUI + gpui-component — Windows DX11 / Linux Vulkan)     │
│  Workspace Layouts (3-Pane Split) · Hierarchical Folders · Search         │
│  Rope + Tree-sitter Editor · Full Typewriter · DiffView · Spaces · Addons │
├─────────────────────────────────────┬─────────────────────────────────────┤
│  panino-preview-blitz               │  panino-core (Headless Rust Crate)  │
│  • blitz-html + Stylo + Taffy       │  • AuthSessionManager (oo7/WinCred) │
│  • Parley + Fontique (3 bundled     │  • DatabaseRegistry (per-dbKey      │
│    Panino fonts + WOFF2→TTF cache)  │    ManagedCrSqliteConnection)       │
│  • anyrender_vello_cpu (512px       │  • SyncEngine (dual pull/push       │
│    content-only tiles + BGRA)       │    cursors, 3-way merge, conflicts) │
│  • Parley multi-root selector       │  • PaninoSharedJSRuntime (rquickjs  │
│    (GPUI quad overlay + clipboard)  │    + native TextEncoder/Intl shims) │
│  • PaninoNetProvider (dbKey-scoped) │  • MarkdownChunker (≥64 KB safe     │
│  • Hit-test links & checkboxes      │    boundaries + global slug table)  │
│  • Line-accurate scroll sync        │  • WebSocketClient (COLLAB-00 / 05) │
│                                     │  • yrs (Utf16 Yjs) · ImageCache     │
│                                     │  • DocumentIndex, Search, Addons API│
├─────────────────────────────────────┴─────────────────────────────────────┤
│  panino-crsqlite-sys (C SQLite 3.53.x + cr-sqlite Rust rlib)              │
│  • cc::Build amalgamation (SQLITE_EXTRA_INIT=core_init, MSVC /MD safe)    │
│  • ManagedCrSqliteConnection (crsql_finalize() guaranteed on Drop/close)  │
└───────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Four-Crate Cargo Workspace Isolation

Splitting `panino-desktop` into **four** workspace crates optimizes compile caching, MSVC linking, and conflict-free subagent parallelization:

1. **`crates/panino-crsqlite-sys`** — Compiles `cr-sqlite`'s vendored C SQLite amalgamation + `core_init.c` via `cc::Build` (`-DSQLITE_CORE`, `-DSQLITE_EXTRA_INIT=core_init`, `-DSQLITE_THREADSAFE=2`, `-DSQLITE_OMIT_LOAD_EXTENSION=1`, `-DSQLITE_ENABLE_FTS5`, `-DSQLITE_ENABLE_JSON1`, `-DSQLITE_DQS=0`, matching MSVC `/MD`), depends on `cr-sqlite`'s Rust core as a Cargo **`rlib`** (never a Rust `staticlib`), and exports `ManagedCrSqliteConnection` (which always executes `SELECT crsql_finalize();` prior to closing `rusqlite::Connection`, configures `busy_timeout = 250ms`, and enables `WAL` + `foreign_keys = ON`).
2. **`crates/panino-core`** — Headless, UI-agnostic Rust library (`tokio`, `rusqlite` without `bundled`, `rquickjs`, `yrs`, `reqwest`, `tokio-tungstenite`, `serde`, `zip`, `oo7`/WinCred, `sha2`, `image`). Directly testable via `cargo test -p panino-core` in seconds on Linux and Windows CI.
3. **`crates/panino-preview-blitz`** — Isolated Blitz wrapper exposing a narrow `PreviewEngine` trait (`set_document`, `patch_chunks`, `resize`, `set_scroll`, `line_offset_y`, `handle_event -> PreviewAction`, `selection_quads`, `paint_tiles -> Vec<TileFrame>`) plus a `PreviewNetLoader` callback trait. Zero dependency on `gpui` or `panino-core`—Cargo compiles `stylo` + `blitz-*` once and caches it, and CI runs headless Light/Dark/Odoo PNG regression tests via `cargo test -p panino-preview-blitz`.
4. **`crates/panino-desktop`** — GPUI + `gpui-component` presentation shell coordinating `panino-core` and `panino-preview-blitz` over typed worker channels and `protocol.rs` commands.

### 3.3 Generalized Shared Contract Boundary

`desktop/` **must never import relative paths outside its repo root (`../shared/`)**.

Generalize [`scripts/build-ios-contract.mjs`](../../../scripts/build-ios-contract.mjs) into `scripts/build-native-contract.mjs` (keeping `npm run ios:contract` / `ios:contract:check` as aliases and adding `npm run desktop:contract` / `desktop:contract:check`) emitting into `desktop/crates/panino-core/resources/panino-shared/`:

| Artifact | Purpose |
|---|---|
| `schema-manifest.json` | Canonical CRR tables, client-local tables, indexes, `CONTENT_SCHEMA_VERSION`, `MINIMUM_CLIENT_SCHEMA_VERSION`, and `SPACE_ALLOWED_COLUMNS`. |
| `client-bootstrap.sql` | Exact SQL statements to bootstrap a fresh personal or shared-space CR-SQLite database. |
| `panino-shared-bundle.js` | Zero-DOM ES2022 IIFE bundle exposing `globalThis.PaninoShared` for `rquickjs`. |
| `fixtures/document.{md,html}` | Golden rendering fixture verified by `cargo test` against `PaninoShared.markdownRender`. |
| `contract-manifest.json` | SHA-256 digests of every artifact verified in CI via `--check`. |

*(Note: `panino-yjs-bundle.js` remains part of the iOS contract; Desktop uses native Rust `yrs` directly.)*

**Additive `shared/` hooks (strictly backward-compatible; default output unchanged for Web, PDF, and iOS):**
1. **`shared/markdownRender.js`:** Accept `{ sourceLines: true }` to emit chunk-relative `data-source-line="<token.map[0]>"` on top-level rendered block elements.
2. **`shared/documentOutline.js`:** Accept optional `env.externalHeadingSlugs` (`Set<string>`) and `env.headingSlugStartCounts` (`Map<string, number>`) so chunked rendering rewrites cross-chunk `[label](#slug)` → `href="#pn-<slug>"` and validates `panino:doc/<ownId>#slug` identically to single-pass rendering.
3. **`shared/propertyFilter.js`:** Guard `localeCompare(..., { sensitivity: 'base' })` with an explicit lowercased fallback when `Intl.Collator` is unavailable.

**Native Rust `rquickjs` host shims (installed before evaluating `panino-shared-bundle.js`):**
- Native Rust `globalThis.TextEncoder` / `TextDecoder` (skips `iosBridge.js`'s boxed-array polyfill that otherwise allocates 16–32 MB per 1 MiB merge).
- Native Rust `globalThis.Intl` shim (`NumberFormat`, `DateTimeFormat`, `Collator`) backed by `icu4x` / OS locale (`sys-locale` + `chrono`) so `odooSaleOrderBlock.js`, `GLOBAL_DATE`, `GLOBAL_TIME`, and `propertyFilter.js` behave identically to browsers.
- Content SHA-256 hashing executes natively in Rust (`sha2`), never via `PaninoShared.contentMerge.contentHash` (which relies on Web `crypto.subtle`).

---

## 4) Blitz Preview Engineering Plan

### 4.1 Viewport-Only Painting, 512px Content-Only Strip Tiling & GPUI Texture Lifecycle
- Give `BaseDocument` the GPUI pane's logical `(width, height)` and HiDPI `scale_factor`. Paint **512px-tall content-only vertical strip tiles** (clipped to the visible viewport + 1-tile prefetch buffer) on a dedicated preview worker thread using `anyrender_vello_cpu`, performing SIMD premultiplied RGBA8 → BGRA8 swizzle on the worker thread before handing `RenderImage` frames to GPUI.
- **3-tier invalidation:**
  1. **Typing edits:** Debounced ~80–150 ms with in-flight cancellation/coalescing.
  2. **Pane resize or async image decode:** Re-run `doc.resolve()` (layout only, no HTML re-parse) and invalidate all cached 512px tiles at **`tile_y >= min_dirty_y`** (critical because `img { max-width: 100%; height: auto }` shifts all blocks below the decoded image).
  3. **Scrolling / hover / selection drag:** Zero re-parse and zero re-layout; selection highlights never re-rasterize tiles (painted as a GPUI quad overlay).
- **Mandatory GPU cleanup:** Whenever GPUI evicts or replaces a tile's `RenderImage`, explicitly call **`cx.drop_image(old_image, Some(window))`** so the DX11/Vulkan sprite atlas never leaks VRAM during continuous scrolling.

### 4.2 Fast Live Preview on 500 KB – 2 MiB Documents with `rquickjs`
- **Under 64 KB (99% of Documents):** Single-pass `markdown-it` inside `rquickjs` (~2–15 ms off-thread) → `HtmlDocument::from_html`.
- **At or above 64 KB (Safe Incremental Chunker in Rust):**
  1. Strip YAML front matter (recording `front_matter_line_count`) and apply `applyDocumentVariables`. Replace single-line `\pagebreak` / `<!-- pagebreak -->` / `--- pagebreak ---` with a single-line `<div class="pagebreak-banner" data-pagebreak="true">Page break</div>` (preserving exact line counts).
  2. Split the body **only** at column-0 blank lines outside: fenced code blocks (` ``` ` / `~~~`), 4-space indented code blocks, CommonMark raw HTML blocks (Types 1–5 until close tag), balanced HTML container tags, contiguous list runs (never splitting loose lists or indented list continuations), and Panino marker blocks (`<!-- panino:toc ... -->` … `<!-- /panino:toc -->`, `<!-- odoo:sale.order ... -->` … `<!-- /odoo:sale.order -->` per `shared/markerBlocks.js`).
  3. Run a fast single-pass Rust pre-scan extracting document-wide heading slugs (`knownHeadingSlugs` + per-chunk starting slug counts) and reference link definitions (`[ref]: url`).
  4. Hash each chunk with `blake3` (mixing in `blake3(sorted_known_heading_slugs)` for chunks containing `#fragment` or `panino:doc/<ownId>#` links so heading renames invalidate only referencer chunks).
  5. On each edit, render **only the 1–2 dirty chunks (~1–5 KB)** through `rquickjs` (`markdown-it`), **appending** (never prepending, so chunk-relative `token.map[0]` line numbers never shift and chunk-local `[ref]:` definitions win first) extracted reference link definitions after `\n\n`, and passing `env.externalHeadingSlugs` + `env.headingSlugStartCounts`.
  6. Store `chunk_start_line` per chunk container in Rust (`editor_line = chunk_start_line + rel_line`) so downstream chunk line numbers stay exact without re-parsing unchanged chunks. Compute sequential `data-task-index` and total `expectedTaskCount` across **all** chunks.
  7. Patch only the dirty chunk nodes inside `BaseDocument` (or render a visible chunk window + buffer), targeting **~10–25 ms total live rebuild** on a 2 MiB file.

### 4.3 Text Selection, Cursors & Copy-Paste
- Translate GPUI pane-local mouse/wheel/keyboard events into `blitz_dom::UiEvent` and forward to `doc.handle_ui_event(...)` (leveraging `user-select: none` on `.pagebreak-banner` and hit-testing).
- **Dedicated Parley multi-root range selector (planned upfront):** `panino-preview-blitz` implements a ~200-LOC multi-block selector over `BaseDocument`'s ordered Parley inline layout roots:
  - Tracks `anchor (node_id, offset)` → `focus (node_id, offset)` in document order across headings, paragraphs, lists, code blocks, and table cells.
  - Returns selection highlight rectangles (`Vec<LogicalRect>`) from Parley's `Selection::geometry()` so GPUI paints them as a **zero-rasterization quad overlay (`window.paint_quad`)** above the 512px content tiles.
  - Joins selected text slices on GPUI's `Copy` action (`Ctrl+C`), writing directly via GPUI's OS clipboard (`cx.write_to_clipboard(...)` — bypassing Blitz shell clipboard issues on Wayland/X11).
  - Pairs with right-click context actions (**Copy Code Block**, **Copy Section**, **Copy Plain Text**, **Copy HTML**).
- On `PointerMove`, call `doc.hit(x, y)` to switch GPUI's cursor between `PointingHand` (links/checkboxes), `IBeam` (text), and `Arrow`.

### 4.4 Dark Mode Styling, Tables, Offline Bearer Images, Fonts & Interactive Elements
- **Dark Mode & Named Style CSS specificity:** Do **not** rely solely on `styledRenderer.js` inline `style="..."` attributes for `DEFAULT_PREVIEW_STYLES` in Preview—inline styles defeat normal Dark Mode stylesheet rules in Stylo (`#111827` headings / `#f3f4f6` code & table headers on `#151515` dark backgrounds). Emit Preview preset element rules in a `<style>` block (and adapt unmodified default light hex tokens in Dark Mode, mirroring `ios/Sources/PaninoCore/StylePresetDefaults.swift:292-306`), sanitizing user `customCSS` against `</style>` breakout and external `url(...)` beacons.
- **Tables (GFM & Odoo Sales Order blocks):** Wrap every rendered `<table>` in `<div class="pn-table-wrap" style="overflow-x: auto;">` and test horizontal wheel / Shift+wheel scrolling on nested `.pn-table-wrap` containers during Wave 0 (injecting GPUI-assisted horizontal scroll offsets if Blitz 0.2/0.3 nested overflow wheel scrolling is incomplete).
- **Offline Bearer images & workspace isolation (`PaninoNetProvider`):** Scope `PaninoNetProvider` and `ImageCache` strictly by **`(ServerOrigin, DatabaseKey, RenderGeneration)`**:
  - `/images/<id>` and `/api/images/<id>` → fetched from `ImageCache` (using `?space=<uuid>` when in a Shared Space, with `Authorization: Bearer <token>`, cancelling stale `RenderGeneration` callbacks on Document switch and wiping Space image caches on membership revocation/leave). Never leak JWTs into HTML or URLs.
  - `data:` URIs → allowed for inline images.
  - External `http(s)://` requests → **blocked by default**.
- **Fonts (`googleFontFamily`):** Bundle **Source Sans 3**, **Playfair Display**, and **JetBrains Mono** (static or verified variable TTFs) directly into the binary, register them into `Fontique` at startup, and suppress `@import` for those 3 bundled families. For custom `googleFontFamily` presets, allow `PaninoNetProvider` to fetch only `fonts.googleapis.com` / `fonts.gstatic.com` assets, **decompressing `.woff2` → TTF in Rust (`woff2` crate)** (or requesting TTF) before caching decoded `FontBlob`s on disk, with offline fallback to system fonts.
- **Interactive hits & exact scroll sync:**
  - On `PointerUp` (non-drag), walk `doc.hit(x, y)` ancestors to handle `panino:doc/<uuid>[#slug]` links (with `.pn-link-broken` styling and toast feedback), `#pn-<slug>` heading jumps, external `http(s)://` links, and `<input class="task-list-item-checkbox" data-task-index="N">` toggles via **`PaninoShared.markdownTasks.toggleTaskAt(source, taskIndex, expectedCount)`** (always passing the total rendered checkbox count across all chunks so index mismatches abort safely).
  - Scroll sync queries `layout.location.y` of the nearest `[data-source-line]` node in `BaseDocument` adjusted by `chunk_start_line`.

---

## 5) Non-Negotiable Sync, Security & Platform Invariants

All desktop crates must uphold [`AGENTS.md`](../../../AGENTS.md), [`docs/architecture/crsqlite-sync.md`](../../architecture/crsqlite-sync.md), [`docs/architecture/live-sessions.md`](../../architecture/live-sessions.md), and [`ios-native-app.md`](../active/ios-native-app.md):

1. **Explicit `DatabaseKey` & `ServerOrigin` everywhere:** Every repository, sync, search, cache, transfer, and add-on operation takes a typed `DatabaseKey` (`Personal(Uuid)` → `user:<uuid>` or `Space(Uuid)` → `space:<uuid>`) namespaced by server origin. Never accept bare UUIDs or silently fall back to the personal DB.
2. **Dual independent sync cursors:** Persist `pullClock` (server `db_version` space) and `pushCursor` (replica `db_version` space, `"<version>"` or `"<version>.<seq>"`) separately per `dbKey`; advance `pushCursor` only after server acknowledgement and upload only `site_id = crsql_site_id()`.
3. **Serialized DB access, `crsql_finalize()`, & fail-closed merges:** Each open `dbKey` owns one serialized worker over `ManagedCrSqliteConnection`. Always run `SELECT crsql_finalize();` before closing. Check `crsql_internal_sync_bit()` before writes/maintenance; close and invalidate the connection if a merge transaction fails.
4. **CRR migrations & Space allowlist:** Column additions on CRR tables must use `crsql_begin_alter` / `crsql_commit_alter`. Filter outgoing `space:<uuid>` changesets through `SPACE_ALLOWED_COLUMNS` before upload.
5. **`COLLAB-05` (`yrs`) invariants:**
   - Normalize all `\r\n` / `\r` → `\n` at the editor boundary before computing UTF-16 offsets or mutating `yrs`.
   - Tag remote updates with `REMOTE_ORIGIN` / `SERVER_STATE_ORIGIN` and transmit every non-empty transaction whose origin is **not** in that deny-list (ensuring `yrs::UndoManager` undo/redo updates always transmit without echoing remote updates).
   - Split large insertions into `64 KiB` surrogate-safe chunks, batch outbound updates at `≤ 500 KiB`, and coalesce `resendPending` into **one or more `≤ 500 KiB` chunks** (never exceeding the backend's `700 KiB` hard cap) paced `< 40 updates/sec` using strict padded RFC 4648 base64 (`STANDARD`).
   - Defer applying remote Yjs updates while IME composition (`marked_text_range`) is active and rebase on commit; map GPUI UTF-8 Rope offsets ↔ UTF-16 code units in $O(\log N)$ and clamp remote awareness offsets off low surrogates.
6. **Conflict lock & parameterized SQL:** Never silently overwrite a Document with an unresolved row in `note_conflicts`; bind all SQL parameters; reject `..` path traversal and zip-bomb caps during imports; transcode uploaded images to `< 1 MB` off the UI thread.
7. **Credential fallback security (headless Linux):** Never silently store plaintext tokens on disk. When neither XDG Secret Portal nor D-Bus Secret Service is available, prompt once with three explicit choices: *(a)* retry after unlocking keyring / running `snap connect panino:password-manager-service`, *(b)* memory-only session for this run, or *(c)* explicit opt-in to a locally encrypted `0600` (passphrase/Argon2) credential file.
8. **Loopback HTML Preview capability security:** Protect **"Open Exact HTML Preview in Browser"** with a 128-bit random capability path (`/preview/<token>`), strict CSP (`default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com`), short TTL/auto-shutdown, and proxy `/preview/<token>/images/<id>` strictly from local `ImageCache` without exposing Bearer JWTs.
9. **Add-on isolation:** Mirror [`addon-folders.md`](../shipped/addon-folders.md) in Rust (`crates/panino-core/src/addons/{mod,ai,github,odoo}.rs` and `crates/panino-desktop/src/addons/{ai,github,odoo}/`), rendering UI entry points strictly when `is_addon_active(id)` is true.

---

## 6) Backend & Web Prerequisites (Minimal)

Most backend endpoints already exist (`DELETE /me`, persistent refresh sessions, revisions, image stats/bulk-delete, space transfers, add-ons). Three small, backward-compatible additions are required in `panino`:

1. **GitHub Add-on Desktop OAuth (`backend/api-service/addons/github/`):** Extend `POST /addons/github/connect` to accept `{ platform: "desktop", loopbackPort?: <int 1024..65535> }` and construct `http://127.0.0.1:${port}/addons/github/return` server-side from the validated integer port (falling back to `panino://addons/github/return`), avoiding any open-redirect risk.
2. **Desktop Sign-Up PKCE Handoff (`backend/api-service/auth.js`, `signup.js`, `frontend/src/components/SignupForm.vue`):**
   - Expose `GET /auth/config` (`{ turnstileRequired }`) so self-hosted/local servers without Turnstile can sign up directly in-app.
   - For Turnstile-enabled servers, support `/#/signup?desktopPort=<port>&challenge=<S256>&state=<nonce>`: after `POST /signup` succeeds, the SPA calls `POST /auth/desktop-handoff` to park a 60-second single-use `handle`, redirects to `http://127.0.0.1:<port>/auth/callback?handle=<handle>&state=<nonce>`, and Desktop exchanges `(handle, code_verifier)` via `POST /auth/desktop-complete`—never placing JWTs or `pns_…` refresh tokens in URLs.
3. **AI OAuth Consent Desktop Link (`frontend/src/addons/ai/`):** Add an **"Approve in Panino Desktop"** button (`panino://addons/ai/authorize?request=<id>`) on the Web AI consent/login screen, paired with a *"Paste authorization link"* fallback in Desktop Settings → AI Agents.

---

## 7) Delivery Waves (Full Web Parity)

### Wave 0 — Contracts, Tooling & Technical De-Risking Spike
- **Wave 0A (in `panino`):**
  - Generalize `scripts/build-ios-contract.mjs` → `scripts/build-native-contract.mjs` (`desktop:contract` / `desktop:contract:check`, keeping `ios:contract` aliases).
  - Add backward-compatible hooks: `sourceLines: true` (`shared/markdownRender.js`), `env.externalHeadingSlugs` / `env.headingSlugStartCounts` (`shared/documentOutline.js`), and `Intl.Collator` fallback (`shared/propertyFilter.js`).
  - Land the 3 small backend/web prerequisites from §6 with Vitest integration tests.
  - Create `kriscamilleri/panino-desktop` and mount as a git submodule at `desktop/`.
- **Wave 0B (in `panino-desktop` — Spike Gates before Wave 1):**
  - Scaffold the 4-crate Cargo workspace (`panino-crsqlite-sys`, `panino-core`, `panino-preview-blitz`, `panino-desktop`) and GitHub Actions CI matrix (`ubuntu-latest` + `windows-latest`).
  - Compile & link `panino-crsqlite-sys` (`cc::Build` + `cr-sqlite` Cargo `rlib`) on Linux and Windows MSVC, passing a live sync round-trip + `crsql_finalize()` NTFS file-deletion test.
  - Validate `rquickjs` (`quickjs-ng`) + native `TextEncoder`/`Intl` shims against `fixtures/document.{md,html}`, `odooSaleOrderBlock.js`, and 2 MiB incremental chunk parity (`<3 ms` dirty chunk).
  - Validate `yrs` (`OffsetKind::Utf16`, 32-bit client ID generation in 64-bit `ClientID`, remote-origin deny-list with `UndoManager`, `≤ 500 KiB` chunked `resendPending`) directly against Node `yjs@13.6.32`.
  - Validate `panino-preview-blitz` rendering Panino's golden document + Dark/Light `DEFAULT_PREVIEW_STYLES` + an Odoo Sales Order table (including nested `.pn-table-wrap` horizontal scroll) + Parley multi-root selection + 512px BGRA strip tiles + `cx.drop_image(..., Some(window))` flat VRAM inside a minimal GPUI split window on Linux and Windows.

### Wave 1 — `panino-core` (Headless Rust Core)
- Auth, Custom Server URL, Guest local-only mode, Email Verification, `DELETE /me`, and `oo7` / Windows Credential Manager storage (with explicit headless Linux fallback policy), 401 single-flight refresh, offline stay-signed-in, and Sync Pause toggle.
- Multi-DB CR-SQLite `DatabaseRegistry`, `SyncEngine` (dual cursors, `note_sync_base`, 3-way merge via `rquickjs`, `note_conflicts` lock), and all repositories (Documents, Folders + subtree duplication, Tags, Templates + style assignments, Global Variables, Style Presets, Workspace Layouts).
- `WebSocketClient` (COLLAB-00 v1 subscribe/unsubscribe, targeted pokes, revocation cleanup) + `LoopbackCallbackServer`.
- In-memory `DocumentIndex` (first 16 KB tags/properties) + batched multi-workspace Advanced Search (`tag:`, `prop:`, checklists, folders, titles).
- `(ServerOrigin, DatabaseKey)`-scoped offline `ImageCache` + `< 1 MB` transcoding/upload queue, `ImportExportService` (Panino JSON v2, StackEdit JSON, Markdown `.zip`, folder tree, Document with linked images), and `Addons` API clients (`ai`, `github`, `odoo`).

### Wave 2 — Core Desktop Shell, Editor & Blitz Preview (First Alpha)
- 3-pane desktop shell (`Documents | Editor | Preview`) implementing full [`workspace-layouts.md`](workspace-layouts.md) parity: **Default**, **Live Writing**, **Focus**, **Reading**, percentage widths summing to `100.00`, `60px` drag-collapse, `160px`/`180px` mins, keyboard resizer nudging (`2%`/`5%`), device-local active layout & 7 toggles (`workspace-layout-<userId>.json`) without clobbering legacy `uiSettings`, synced named presets (`layout.preset.<uuid>`), dashboard `33.33%` clamping, and *"Restore Default layout"* empty state.
- Hierarchical folder tree with drag-and-drop & full CRUD context menus, List/Card views, multi-tag filter bar, Search + `PropertyPicker` UI, Trash (restore/empty), bulk multi-select, Quick Capture, Command Palette, Account Details (`created_at`, `database_size_bytes`, copyable User ID), Email Verification banner, Sync Pause toggle, and Terms of Service.
- `gpui-component` Markdown Editor: Rope/Tree-sitter highlighting, LF normalization, $O(\log N)$ UTF-8↔UTF-16 mapping, formatting bar, checklist toggling, per-document undo/redo, full **`typewriter.desktop`** 6-field parity (`scrolling`, `anchorPercent` overscroll padding, `contextLines`, `highlightLine`, `dim` paragraph/sentence scrims, `dimStrength`), `[[` Document link & YAML front-matter tag autocomplete popovers, clipboard image paste + file/Image Library pickers, Stats bar, Document Info panel, and Page Break tool.
- `panino-preview-blitz`: `toggleTaskAt(..., expectedCount)` interactive checkboxes, internal `panino:doc/` & `#pn-<slug>` navigation, broken-link decoration, exact `[data-source-line]` Scroll Sync, Parley multi-root selection + GPUI quad overlay, Dark/Light/System appearance, and WOFF2→TTF font caching.
- **Test-only E2E visual harness (`--e2e-scenario <path>` + `--screenshot-dir <dir>`):** Scripted deterministic scenario runner inside `panino-desktop` (gated behind a dev/test CLI flag) that drives navigation, layout switches, typing, theme toggles, and modals in the real compiled GPUI window, waits for settled idle frames, and triggers real compositor screenshot captures for Gate 2–5 visual verification (see §9.3).

### Wave 3 — Power Features: Styles, PDF, Diffs, Revisions, Images & Import/Export
- **Named Styles & PDF Export:** Preview Styles, Print Styles, Library → Folder → Document inheritance, Template style assignments, PDF export (`POST /render-pdf` → native Save As + OS PDF viewer via `org.freedesktop.portal.OpenURI.OpenFile` FD on Linux), and capability-gated **"Open Exact HTML Preview in Browser"** loopback server.
- **Templates & Globals:** Full Template Manager (create/edit/duplicate/delete, confirmed starter template seeding, tokens, default folder, style assignments) and Global Variables CRUD.
- **Table of Contents:** Full ToC options modal (`min`/`max`, numbered/bullets, custom title) and inline Stale ToC banner (editor, preview, PDF export).
- **Visual Diffs & Conflicts:** Reusable GPUI `DiffView` powering per-region 3-way conflict resolution and Revision History **Compare** + **Save Version** + **Restore**.
- **Image Manager & Import/Export:** Full Image Manager (workspace scope, stats, search, sort, usage count, pagination, bulk delete) and 5-mode Import / 3-format Export UI (using directory-picker portal for Mode 3 Document with linked images so sandboxed Flatpak/Snap can read relative `./images/`).

### Wave 4 — Shared Spaces, Live Yjs Collaboration & Server-Backed Add-ons
- **Shared Spaces:** Full CRUD, cancel scheduled deletion, members, invitations (create/resend/revoke/accept via deep link or verified-email inbox), ownership transfer, leave/remove locally (wiping Space `ImageCache`), cross-DB copy/move transfers with destination folder picker and Recoverable Transfers banner.
- **Live Yjs Sessions (`COLLAB-05`):** Wire-identical `yrs` sessions, IME preedit deferral/rebasing during remote updates, `≤ 500 KiB` chunked `resendPending`, soft-wrapped remote carets & selection quads in the GPUI editor, participant avatar stack, and live conflict resolution.
- **Server-Backed Add-ons (`ai`, `github`, `odoo`):** Modular Settings toggles & cards, AI MCP setup / API keys / OAuth consent (with desktop deep-link & paste fallback), GitHub loopback OAuth / repo picker / live backup progress, and Odoo connection / Send to Odoo / Sales Order blocks & layouts / Space Knowledge syncs / Overview & batch resend.

### Wave 5 — OS Integrations, Packaging & Release
- Custom `panino://` URI protocol & `.md` file association (`MimeType=x-scheme-handler/panino;text/markdown;` on Linux; Windows Registry on Windows) with single-instance IPC forwarding (`$XDG_RUNTIME_DIR/app/$FLATPAK_ID/`, `$SNAP_USER_DATA/`, Windows Named Pipe).
- Optional system tray icon, global Quick Capture hotkey, and `MINIMUM_CLIENT_SCHEMA_VERSION` / update check banner.
- Startup Vulkan hardware-adapter check on Linux with a clear user-facing diagnostic dialog when only software Vulkan (`lavapipe`/`llvmpipe`) is present—including an explicit `flatpak update` hint when `FLATPAK_ID` is set and `/proc/driver/nvidia/version` exists—plus `PANINO_ALLOW_EMULATED_GPU=1` override for VMs/CI.
- Automated `#[gpui::test]` headless UI test suite + Blitz visual PNG regression checks in CI.
- Signed/reproducible installers via GitHub Actions (**no AppImage**):
  - **Linux Flatpak** (`org.freedesktop.Platform` 24.08+): hardware Vulkan GPU acceleration via `--device=dri`, `--socket=wayland`, `--socket=fallback-x11`, `--share=ipc`, `--share=network`, and XDG Desktop Portals (`FileChooser`, `OpenURI`, `Secret`); must **not** bundle `libvulkan` or Mesa (rely on Freedesktop GL/NVIDIA runtime extensions).
  - **Linux Snap** (`base: core24`, `confinement: strict`): hardware Vulkan GPU acceleration via the `gpu-2404` content interface (`default-provider: mesa-2404` / Snapcraft `gpu-2404` extension so `VK_ICD_FILENAMES`, `VK_LAYER_PATH`, and `LD_LIBRARY_PATH` map to host/provider Mesa & NVIDIA drivers) + `opengl`, `wayland`, `x11`, `desktop`, `desktop-legacy`, `network`, **`network-bind`**, `home`, and `password-manager-service` plugs; must **not** bundle conflicting `libvulkan1`, `libgl1`, or Mesa packages in `stage-packages`.
  - **Windows** `.msi` (WiX) / NSIS installer (DX11 + DirectWrite hardware acceleration).

---

## 8) Parallelization & Subagent Execution Plan

Implementation is structured for conflict-free parallel execution across isolated git branches (`workspace: "branch"`), gated by a read-only verification subagent (`SA-Verifier`) at the end of every wave.

### 8.1 Contention-Elimination Rules

1. **Parent vs. Submodule Serialization:** Parent-repo changes in `panino` (Wave 0A: `build-native-contract.mjs`, additive `shared/` hooks, §6 backend/web endpoints) land and emit checksummed `resources/panino-shared/` before `desktop/` Wave 0B tracks branch. Concurrent subagents never modify both `panino` and the `desktop/` submodule pointer at the same time.
2. **Skeleton-First Lead Gates (`Gates 0.0, 1.0, 2.0`):** Before fanning out parallel subagents in a wave, the Lead Agent lands one small commit that pre-registers workspace dependencies in `Cargo.toml`/`Cargo.lock`, creates module stubs in `lib.rs`, and freezes the shared boundary traits (`panino-core/src/traits.rs`, `panino-preview-blitz` `PreviewEngine`, `panino-desktop/src/protocol.rs`). Parallel subagents only edit inside their owned directory and never touch `Cargo.lock` or shared root wiring files.
3. **Read-Only Verifier Gate (`SA-Verifier`):** Every wave merges through a read-only reviewer subagent that runs `cargo clippy --workspace -- -D warnings`, `cargo test --workspace`, audits §5 invariants (`DatabaseKey`, parameterized SQL, `crsql_finalize()`, `cx.drop_image`), and validates performance budgets.

### 8.2 Dependency DAG

```mermaid
flowchart TD
    G0["Gate 0.0 (Lead): Workspace & Trait Skeleton"] --> W0A1["SA-Contract (panino): build-native-contract + shared hooks"]
    G0 --> W0A2["SA-Backend (panino): GitHub loopback + PKCE signup + AI link"]
    W0A1 --> W0B1["SA-CRSQLite-Sys: panino-crsqlite-sys Linux + Win MSVC"]
    W0A1 --> W0B2["SA-QuickJS-Chunker: rquickjs + TextEncoder/Intl + 2MiB chunker"]
    W0A1 --> W0B3["SA-Yrs-Spike: yrs Utf16 + UndoManager + Node yjs parity"]
    W0A1 --> W0B4["SA-Blitz-Spike: panino-preview-blitz + Fontique + Parley selector"]
    W0A2 --> G0V["Gate 0.Verify (SA-Verifier): GPUI Split Spike + HiDPI VRAM + CI"]
    W0B1 --> G0V
    W0B2 --> G0V
    W0B3 --> G0V
    W0B4 --> G0V

    G0V --> G1["Gate 1.0 (Lead): Freeze panino-core/src/traits.rs"]
    G1 --> W1A["SA-Core-DB-Sync: DatabaseRegistry, SyncEngine, Repositories"]
    G1 --> W1B["SA-Core-Auth-Net: oo7/WinCred, API, WS, Loopback"]
    G1 --> W1C["SA-Core-Search-Media: 16KB Index, Search, ImageCache, Import/Export"]
    G1 --> W1D["SA-Core-Addons: Headless AI, GitHub & Odoo Clients"]
    W1A --> G1V["Gate 1.Verify (SA-Verifier): cargo test -p panino-core"]
    W1B --> G1V
    W1C --> G1V
    W1D --> G1V

    G1V --> G2["Gate 2.0 (Lead): Freeze panino-desktop/src/protocol.rs"]
    G2 --> W2A["SA-Shell-Layouts: 3-Pane Shell, Workspace Layouts, Settings"]
    G2 --> W2B["SA-Library-Sidebar: Folder Tree DnD, List/Card, Tags, Trash, Search"]
    G2 --> W2C["SA-Editor: Rope Editor, Full Typewriter, Autocomplete, Images"]
    G2 --> W2D["SA-Preview-Blitz: Checkboxes, Links, Scroll Sync, NetProvider"]
    W2A --> G2V["Gate 2.Verify (SA-Verifier): First Alpha + Headless GPUI Tests"]
    W2B --> G2V
    W2C --> G2V
    W2D --> G2V

    G2V --> W3A["SA-Styles-PDF: Presets, PDF Portal FD, Loopback HTML"]
    G2V --> W3B["SA-Diff-Revisions: DiffView, Conflicts, Revisions"]
    G2V --> W3C["SA-Templates-Globals-ToC: Templates, Globals, ToC"]
    G2V --> W3D["SA-Images-ImportExport: Image Manager + 5-Mode Import/Export"]
    W3A --> G3V["Gate 3.Verify (SA-Verifier): Wave 3 Integration & Snapshots"]
    W3B --> G3V
    W3C --> G3V
    W3D --> G3V

    G3V --> W4A["SA-Spaces-Transfers: Spaces CRUD, Invites, Transfers"]
    G3V --> W4B["SA-Live-Collab: yrs Session, IME Rebase, Remote Carets"]
    G3V --> W4C["SA-Addons-UI: Modular AI, GitHub & Odoo Views"]
    W4A --> G4V["Gate 4.Verify (SA-Verifier): Live Collab + Add-ons E2E"]
    W4B --> G4V
    W4C --> G4V

    G4V --> W5A["SA-OS-Integrations: Single-Instance IPC, panino://, Tray, Vulkan Check"]
    G4V --> W5B["SA-Pkg-Linux: Flatpak 24.08 + Strict Snap core24 gpu-2404"]
    G4V --> W5C["SA-Pkg-Win-CI: WiX/NSIS Installer + CI Snapshot Matrix"]
    W5A --> G5V["Gate 5.Verify (SA-Verifier): Hardware Vulkan Audit & Release"]
    W5B --> G5V
    W5C --> G5V
```

### 8.3 Subagent Ownership & Verification Roster

| Wave | Subagent Role | Owned Paths (Exclusive) | Mandatory Gate Before Handoff |
|---|---|---|---|
| **0A** | `SA-Contract` | `panino`: `scripts/build-native-contract.mjs`, `shared/{markdownRender,documentOutline,propertyFilter}.js`, `package.json` | `npm run test:shared && npm run ios:contract:check && npm run desktop:contract:check` |
| **0A** | `SA-Backend` | `panino`: `backend/api-service/addons/github/`, `backend/api-service/{auth,signup}.js`, `frontend/src/{components/SignupForm.vue,addons/ai/}` | `npm run lint && npm run test:be && npm run test:fe` |
| **0B** | `SA-CRSQLite-Sys` | `desktop/crates/panino-crsqlite-sys/`, `.github/workflows/ci.yml` | `cargo test -p panino-crsqlite-sys` (Linux + Win MSVC sync round-trip + `crsql_finalize` delete test) |
| **0B** | `SA-QuickJS-Chunker` | `desktop/crates/panino-core/src/{js_runtime,markdown_chunker}/` | `cargo test -p panino-core js_runtime markdown_chunker` (golden fixture, Odoo `Intl`, 2 MiB chunk parity & `<3 ms` bench) |
| **0B** | `SA-Yrs-Spike` | `desktop/crates/panino-core/src/collab/` | `cargo test -p panino-core collab` (Node `yjs@13.6.32` cross-wire test: UTF-16 surrogates, `UndoManager` deny-list, CRLF strip, `≤500 KiB` `resendPending`) |
| **0B** | `SA-Blitz-Spike` | `desktop/crates/panino-preview-blitz/` | `cargo test -p panino-preview-blitz` (Light/Dark + Odoo table PNGs, nested horizontal scroll, Parley cross-block selection) |
| **1** | `SA-Core-DB-Sync` | `panino-core/src/{db,sync,repositories}/` | `cargo test -p panino-core db sync repositories` (dual cursors, fail-closed sync bit, `SPACE_ALLOWED_COLUMNS`) |
| **1** | `SA-Core-Auth-Net` | `panino-core/src/{auth,api,ws}/` | `cargo test -p panino-core auth api ws` (401 refresh, `oo7`/WinCred + headless prompt, COLLAB-00 pokes, PKCE loopback) |
| **1** | `SA-Core-Search-Media` | `panino-core/src/{index,search,images,import_export}/` | `cargo test -p panino-core index search images import_export` (16 KB index, Space `ImageCache`, ZIP safety) |
| **1** | `SA-Core-Addons` | `panino-core/src/addons/` | `cargo test -p panino-core addons` (all AI, GitHub, Odoo endpoints + write-only Odoo secret) |
| **2** | `SA-Shell-Layouts` | `panino-desktop/src/{workspace,layouts,settings}/` | `cargo test -p panino-desktop layouts` (100.00% math, `60px` collapse, legacy `uiSettings` non-clobber) |
| **2** | `SA-Library-Sidebar` | `panino-desktop/src/{sidebar,dashboard,tags,search_ui}/` | `cargo test -p panino-desktop sidebar search_ui` (folder DnD, multi-tag filter, `PropertyPicker`, Trash) |
| **2** | `SA-Editor` | `panino-desktop/src/editor/` | `cargo test -p panino-desktop editor` (`<5 ms` 2 MiB typing, $O(\log N)$ UTF-8↔16, full `typewriter.desktop`, `[[` & tag popovers) |
| **2** | `SA-Preview-Blitz` | `panino-preview-blitz/`, `panino-desktop/src/preview/` | `cargo test -p panino-preview-blitz && cargo test -p panino-desktop preview` (`cx.drop_image` VRAM, `toggleTaskAt` `expectedCount`, WOFF2→TTF, line scroll sync) |
| **3** | 4 Feature Agents | `panino-desktop/src/{styles,pdf}/`, `{diff,revisions}/`, `{templates,globals,toc}/`, `{image_manager,import_export_ui}/` | Per-module `#[gpui::test]` + loopback capability-token security + portal directory-picker linked-image import |
| **4** | 3–5 Agents | `panino-desktop/src/spaces/`, `src/collab/`, `src/addons/{ai,github,odoo}/` | Multi-client `yrs` + Node backend E2E, IME preedit rebase test, `is_addon_active` isolation |
| **5** | 3 Packaging/OS Agents | `panino-desktop/src/os/`, `packaging/{flatpak,snap}/`, `packaging/windows/` | Flatpak & strict Snap install (`gpu-2404`, `opengl`, `network-bind`), hardware Vulkan audit (Mesa/NVIDIA), Windows `.msi`/NSIS |
| **All** | `SA-Verifier` (Read-Only) | None (reviews & gates every wave merge) | `cargo clippy --workspace -- -D warnings`, `cargo test --workspace`, security & perf gate audit, plus **Layer 3 full-window PNG visual inspection** at Gates 2–5 |

---

## 9) Verification, Visual UI Testing & Performance Gates

Before shipping each wave, verify all applicable gates:

### 9.1 Contract & Parent Repo Gates
- `npm run desktop:contract:check`, `npm run lint`, `npm run test:be` (including desktop GitHub OAuth & PKCE signup handoff tests), `npm run test:fe`, and `cd shared && npm test`.

### 9.2 Headless Core Tests (`cargo test` on Linux & Windows CI)
- CR-SQLite dual-cursor sync parity, `crsql_finalize()` Windows NTFS delete/reopen test, conflict locking, `SPACE_ALLOWED_COLUMNS`, `rquickjs` golden fixture + Odoo `Intl` + 2 MiB incremental chunking parity, `yrs` ↔ Node `yjs@13.6.32` cross-wire tests, ZIP traversal/bomb limits, and mocked API/add-on tests.

### 9.3 Three-Layer UI & Visual Screenshot Verification Pyramid
Because GPUI's `#[gpui::test]` runs on a headless `TestPlatform` without actual Vulkan/DX11 shader rasterization, UI correctness is verified across three complementary layers:

1. **Layer 1 — Headless `#[gpui::test]` (Fast CI Logic & Interaction):**
   - Verifies focus management, keyboard shortcuts, click dispatch, folder DnD, `workspace-layouts.md` percentage math (`100.00%`, `60px` collapse, legacy `uiSettings` non-clobber), `cx.drop_image(..., Some(window))` eviction counts, and modal open/close transitions.
2. **Layer 2 — Headless `panino-preview-blitz` PNG Regression Tests (`cargo test -p panino-preview-blitz`):**
   - Deterministic pixel/SSIM snapshot checks (no window manager required) covering Light & Dark `DEFAULT_PREVIEW_STYLES`, Odoo Sales Order tables, bundled fonts (`Source Sans 3`, `Playfair Display`, `JetBrains Mono`), broken links, page-break banners, and Parley multi-root selection geometry.
3. **Layer 3 — Real Rendered Full-Window E2E & Screenshot Verification (Mandatory at Gates 2, 3, 4 & 5):**
   - Launch the **real compiled `panino-desktop` binary** against a local Panino backend with a seeded throwaway user (mirroring `PaninoEndToEndUITests` on iOS) using `--e2e-scenario <file>` + `--screenshot-dir <dir>`:
     - **Linux:** real desktop (hardware Vulkan) or headless Wayland (`weston --headless` / `sway` + `grim`) / X11 (`Xvfb` + `import`) with `PANINO_ALLOW_EMULATED_GPU=1` strictly in headless CI.
     - **Windows:** real DX11 framebuffer capture (`Windows.Graphics.Capture` / `BitBlt`).
   - **Automated pixel sanity assertions:** Assert non-blank framebuffers (catches Vulkan/DX11 black-screen regressions), known color-patch sanity (catches RGBA↔BGRA channel swaps in Blitz tiles), and expected pane bounding boxes.
   - **Required screenshot matrix (Light & Dark modes where applicable):**
     - **Gate 2:** Sign-In / Custom Server / Guest, all 4 built-in Workspace Layouts (`Default`, `Live Writing`, `Focus`, `Reading`), hierarchical Folder Tree + multi-tag filter + Search/`PropertyPicker`, Editor (Typewriter dimming + anchor line, `[[` autocomplete popover), and Split Editor + Blitz Preview (bundled fonts, offline image, GFM/Odoo table, interactive checkbox, Parley selection quad overlay).
     - **Gate 3:** Named Style Preset editor, Stale ToC banner & ToC options modal, visual `DiffView` & per-region Conflict Resolution modal, Revision Compare view, Image Manager, and Import/Export modals.
     - **Gate 4:** Shared Spaces management & Recoverable Transfers banner, Live Yjs Collaboration (remote carets + participant avatar stack), and active Add-on views (`AI Agents`, `GitHub Backup`, `Odoo` Send / Sales Order block / Overview).
     - **Gate 5:** Final packaged Flatpak, strict Snap, and Windows installer smoke screenshots on real hardware GPUs + Linux software-Vulkan diagnostic dialog screenshot.
   - **Visual inspection gate (`SA-Verifier`):** At Gates 2–5, inspect the captured PNGs directly to verify layout alignment, typography, Light/Dark contrast, table/image rendering, and zero clipping/overlap, recording the verified screenshot checklist in the agent log.

### 9.4 Performance Benchmarks (Measured in Wave 0, Tracked Through Wave 5)
- Cold launch to usable workspace: **< 350 ms**
- Idle / active RAM (typical workspace): **< 75 MB**
- Editor keystroke latency on a **2 MiB** document: **< 5 ms**
- Incremental Blitz live Preview rebuild on a **2 MiB** document: **< 40 ms** (zero UI thread blocking)
- Continuous Preview scrolling at 2× HiDPI: flat VRAM/RAM (no `RenderImage` leak under `cx.drop_image(..., Some(window))`)

### 9.5 Linux GPU Hardware-Acceleration Verification (Flatpak & Snap)
- Verify on real Intel/AMD Mesa and NVIDIA hosts (both Wayland and X11) that GPUI selects a **hardware Vulkan adapter** (not `lavapipe`/`llvmpipe`) inside both the installed **Flatpak** (`flatpak run ...`) and strict-confined **Snap** (`snap connections` confirming `gpu-2404` → `mesa-2404:gpu-2404`, `opengl`, and `network-bind`, audited with `graphics-test-tools`).
- Verify that launching in a software-only VM displays the diagnostic dialog (with NVIDIA `flatpak update` hint where applicable) and launches cleanly when `PANINO_ALLOW_EMULATED_GPU=1` is set.

---

## 10) Resolved Technical Decisions (Post-Investigation & Review)

All open technical questions have been investigated, peer-reviewed against the Panino codebase, and locked into the spec above:

1. **Yjs runtime (`COLLAB-05`) → Native Rust `yrs`:** Single `Y.Text("content")` with V1 binary updates, `OffsetKind::Utf16`, default 64-bit `ClientID` decoder with 32-bit random client IDs, remote-origin deny-list for `yrs::UndoManager`, LF normalization, and `≤ 500 KiB` chunked `resendPending`.
2. **QuickJS-NG (`rquickjs`) parity → Native Rust `TextEncoder`/`TextDecoder` & `Intl` shims + ≥64 KB safe chunker:** Eliminates `Intl` crashes in `odooSaleOrderBlock.js`, prevents boxed-array heap spikes, and preserves cross-chunk `#slug` / ToC / `data-source-line` / `toggleTaskAt(..., expectedCount)` accuracy.
3. **CR-SQLite build → Dedicated `panino-crsqlite-sys` crate (Cargo `rlib` + `cc::Build`):** Avoids Windows MSVC `LNK2005` symbol clashes and guarantees `SELECT crsql_finalize();` on `Drop` to prevent NTFS handle locks.
4. **Blitz Preview → Content-only 512px BGRA tiles + Parley multi-root selector overlay + WOFF2→TTF font cache:** Eliminates 120 Hz selection tile re-rasterization, solves Dark Mode inline-style specificity, scopes `PaninoNetProvider` by `(ServerOrigin, DatabaseKey, RenderGeneration)`, and secures loopback HTML Preview with a 128-bit capability token.
5. **Auth, PDF & Linux packaging → PKCE signup handoff, `oo7` secrets, OpenURI FD PDF handoff, and hardware-accelerated Flatpak + strict Snap (`network-bind` + `gpu-2404`):** Zero tokens in URLs, zero silent plaintext credential files, clean sandbox PDF/folder-import portals, and verified hardware Vulkan acceleration without AppImage.
