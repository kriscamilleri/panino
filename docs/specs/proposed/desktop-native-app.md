# Native Desktop App (Panino for Windows & Linux) — Architecture & Wave Plan

> Local-first native Windows & Linux desktop client for Panino built with Rust, GPUI, `gpui-component`, Blitz, QuickJS-NG (`rquickjs`), and statically linked CR-SQLite over the versioned `shared/` contract.
> Status: proposed
> Created: 2026-12-27
> Last updated: 2026-12-27
> Related specs: [`ios-native-app.md`](../active/ios-native-app.md), [`ios-web-parity.md`](../active/ios-web-parity.md), [`workspace-layouts.md`](workspace-layouts.md)

---

## 1) Summary & Goals

Panino already ships a local-first Vue 3 PWA (`frontend/`) and a native iOS 26+ / iPadOS 26+ client (`ios/`). Both share one CR-SQLite change-set replication protocol (`POST /sync`), COLLAB-00 WebSocket pokes, optional Yjs live sessions (`COLLAB-05`), and a checksummed JavaScript/SQL contract built from `shared/`.

This spec defines the architecture, repository layout, Preview engineering strategy, and phased delivery plan for a **native Windows & Linux desktop client (`panino-desktop`)** with **full Web & iOS feature parity**—including personal & shared spaces, CR-SQLite sync, 3-way conflict resolution, live Yjs collaboration, Workspace Layouts, Named Preview & Print Styles, PDF export, Revisions, Image Manager, Import/Export, and all server-backed Add-ons (`ai`, `github`, `odoo`).

### Performance & Architecture Goals

- **Zed-class writing responsiveness:** Sub-350 ms cold start, ~35–70 MB typical RAM, locked 120 FPS list/editor scrolling, and **<5 ms keystroke latency even on 500 KB – 2 MiB documents** (eliminating Panino Web's OverType full-DOM `innerHTML` rebuild bottleneck).
- **Zero OS WebView & zero heavy browser engine:** No Electron/Chromium, no V8, no SpiderMonkey, and no nested `WebView2` / `WebKitGTK` child windows (avoiding Wayland subsurface fragility and z-order modal clipping).
- **100% `markdown-it` & `shared/` parity:** Keep `markdown-it` and the existing `shared/` pure-JS domain modules via `rquickjs` (`quickjs-ng`) rather than re-implementing 20+ drift-prone modules, while keeping live Preview fast on large documents through threshold-gated incremental chunking.
- **Native desktop storage & OS ergonomics:** Native C SQLite + Rust CR-SQLite (no WASM/OPFS overhead), OS credential storage (`keyring`), native file/folder pickers, offline image caching, and clean Linux/Windows installers.

---

## 2) Locked Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Target platforms** | **Linux** (x64/ARM64, Wayland + X11) & **Windows** (10/11, x64/ARM64) | Covers desktop users outside Apple's ecosystem with first-class native rendering on both OSes. |
| **UI framework & editor** | **`gpui` + `gpui-component`** | DirectX 11 + DirectWrite on Windows; Vulkan + Fontconfig on Linux. `gpui-component` provides a rope + Tree-sitter Markdown editor, resizable split panes, tree views, modals, tables, and virtualized lists so we do not write a text editor from scratch. |
| **Markdown Preview renderer** | **Blitz (`panino-preview-blitz` crate)** — `blitz-html` + `blitz-dom` + `Stylo` + `Taffy` + `Parley` + `blitz-paint` + `anyrender_vello_cpu` | Pure-Rust, zero-JS HTML5 + Gecko `Stylo` CSS engine painting directly into GPUI's canvas. Supports Panino's `DEFAULT_PREVIEW_STYLES`, Named Styles, arbitrary `customCSS`, and `html: true` raw HTML with zero OS WebView airspace bugs. |
| **Markdown parser & shared JS runtime** | **`markdown-it` + `shared/` via `rquickjs` (`quickjs-ng`)** on a dedicated background worker thread | ~1 MB pure-C99 runtime compiling in ~2 s on Linux and Windows MSVC. Reuses the exact checksummed `panino-shared-bundle.js` built for iOS—no V8 (~30 MB C++) and no diverging Markdown parser. |
| **Large-document Preview speed (500 KB – 2 MiB)** | Single-pass `markdown-it` under 64 KB; **threshold-gated safe top-level chunking + dirty-chunk `rquickjs` + incremental/windowed Blitz updates** at ≥64 KB | Neutralizes QuickJS's lack of a JIT and avoids full-document Stylo/Taffy/Parley rebuilds on every keystroke, keeping live Preview rebuilds around ~10–25 ms while the editor stays at 120 FPS. |
| **Live collaboration (`COLLAB-05`)** | Wire-identical Yjs via native **`yrs`** (`OffsetKind::Utf16`, 32-bit client IDs, `yrs::merge_updates_v1`, origin-scoped `yrs::UndoManager`) | Matches Panino's single `Y.Text("content")` V1 binary protocol and UTF-16 `{ cursor, selection }` presence offsets byte-for-byte with zero JS bridge overhead; Desktop does not need to ship `panino-yjs-bundle.js`. |
| **Local database & sync** | **`rusqlite` + statically linked `cr-sqlite`** (`SQLITE_EXTRA_INIT=core_init`) pinned to the exact commit used by `backend/api-service` and `ios/` | Native C/Rust SQLite performance, identical CRR wire semantics, and zero runtime shared-library loading pitfalls across distros/installers. |
| **Repository layout** | Separate GitHub repo `kriscamilleri/panino-desktop` mounted as a git submodule at `desktop/` | Keeps Cargo/Rust history independent while pinning an exact tested revision from `panino`, mirroring `ios/`. Never imports `../shared/` directly. |
| **Sign-up & OAuth flows** | System browser + ephemeral `127.0.0.1:<port>` loopback listener (with optional `panino://` custom URI scheme) | Keeps Cloudflare Turnstile and GitHub/AI OAuth working unmodified without embedding a browser auth sheet. |
| **PDF export & print parity** | **V1:** Server-side `POST /render-pdf` (Puppeteer) → native Save As dialog + OS PDF viewer; plus one-click **"Open Exact HTML Preview in Browser"** loopback escape hatch *(optional dynamic `pdfium-render` deferred post-V1)* | Guarantees 100% Chromium-exact Print Styles, headers/footers, and exotic raw HTML/CSS output while keeping binaries ~15 MB leaner and avoiding C++ PDFium MSVC linking friction. |
| **Credential storage** | `keyring` crate (Windows Credential Manager; Linux Secret Service / `libsecret` / XDG Secret portal) with explicit headless fallback policy | Secure persistence for JWT + sliding `pns_…` refresh tokens across Windows, Snap (`password-manager-service`), and Flatpak (Secret portal). |
| **Linux graphics baseline** | **Hardware Vulkan 1.1+** (Mesa RADV/ANV or NVIDIA proprietary) with diagnostic startup dialog + `PANINO_ALLOW_EMULATED_GPU=1` escape hatch for VMs/CI | GPUI requires hardware Vulkan for responsive 60–120 FPS rendering; software Vulkan (`lavapipe`/`llvmpipe`) degrades UX severely and should fail visibly unless explicitly opted into. |
| **Packaging & distribution** | Linux **Flatpak** (`org.freedesktop.Platform`) + **Snap** (`core24`, strict confinement) — **no AppImage**; Windows **`.msi` (WiX)** / **NSIS** installer | Both Linux package formats must provide full host **hardware GPU/Vulkan acceleration** (Flatpak `--device=dri` + Freedesktop GL extensions; Snap `gpu-2404` / `mesa-2404` + `opengl` plug) without bundling conflicting Mesa/`libvulkan` libraries. |

---

## 3) System Architecture & Cargo Workspace Layout

### 3.1 Layer Breakdown

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  panino-desktop (GPUI + gpui-component — Windows DX11 / Linux Vulkan)   │
│  Workspace Layouts (3-Pane Split) · Hierarchical Folders · Search       │
│  Rope + Tree-sitter Editor · DiffView · Spaces · Add-ons (AI/GH/Odoo)   │
├───────────────────────────────────┬─────────────────────────────────────┤
│  panino-preview-blitz             │  panino-core (Headless Rust Crate)  │
│  • blitz-html + Stylo + Taffy     │  • AuthSessionManager (keyring)     │
│  • Parley + Fontique (3 bundled   │  • DatabaseRegistry (per-dbKey     │
│    Panino fonts + Google cache)   │    serialized rusqlite + cr-sqlite) │
│  • anyrender_vello_cpu (512px     │  • SyncEngine (dual pull/push       │
│    strip tiles + viewport paint)  │    cursors, 3-way merge, conflicts) │
│  • PaninoNetProvider (ImageCache) │  • PaninoSharedJSRuntime (rquickjs) │
│  • Hit-test links & checkboxes    │  • WebSocketClient (COLLAB-00 / 05) │
│  • Parley multi-root selection    │  • yrs (Utf16 Yjs) · ImageCache     │
│  • Line-accurate scroll sync      │  • DocumentIndex, Search, Addons API│
└───────────────────────────────────┴─────────────────────────────────────┘
```

### 3.2 Cargo Workspace Isolation

Splitting `panino-desktop` into three workspace crates solves both compile-time hygiene and testability:

1. **`crates/panino-core`** — Headless, UI-agnostic Rust library (`tokio`, `rusqlite`, `rquickjs`, `reqwest`, `tokio-tungstenite`, `serde`, `zip`, `keyring`, `image`). Directly testable via `cargo test` in seconds on Linux and Windows CI, and reusable by any future Rust CLI or alternate UI shell.
2. **`crates/panino-preview-blitz`** — Isolated Blitz wrapper exposing a narrow internal trait (`set_html`, `patch_chunk`, `resize`, `set_scroll`, `scroll_to_source_line`, `handle_ui_event`, `selected_text`, `paint_viewport -> RgbaFrame`) plus an image-fetch callback trait. Because it has **zero dependency on `gpui` or `panino-core`**, Cargo compiles `stylo` + `blitz-*` once and caches it—iterating on GPUI UI views never recompiles `stylo`. It also enables headless visual PNG regression tests in `cargo test`.
3. **`crates/panino-desktop`** — Thin GPUI + `gpui-component` presentation shell coordinating `panino-core` and `panino-preview-blitz` via background worker channels.

### 3.3 Generalized Shared Contract Boundary

`desktop/` **must never import relative paths outside its repo root (`../shared/`)**.

Generalize [`scripts/build-ios-contract.mjs`](../../../scripts/build-ios-contract.mjs) into a target-aware native contract builder (`scripts/build-native-contract.mjs`, keeping `npm run ios:contract` as an alias and adding `npm run desktop:contract` / `npm run desktop:contract:check`) that emits the same deterministic, SHA-256–verified bundle into `desktop/crates/panino-core/resources/panino-shared/`:

| Artifact | Purpose |
|---|---|
| `schema-manifest.json` | Canonical CRR tables, client-local tables, indexes, `CONTENT_SCHEMA_VERSION`, `MINIMUM_CLIENT_SCHEMA_VERSION`, and `SPACE_ALLOWED_COLUMNS`. |
| `client-bootstrap.sql` | Exact SQL statements to bootstrap a fresh personal or shared-space CR-SQLite database. |
| `panino-shared-bundle.js` | Zero-DOM ES2022 IIFE bundle exposing `globalThis.PaninoShared` for `rquickjs`. |
| `fixtures/document.{md,html}` | Golden rendering fixture verified by `cargo test` against `PaninoShared.markdownRender`. |
| `contract-manifest.json` | SHA-256 digests of every artifact verified in CI via `--check`. |

*(Note: `panino-yjs-bundle.js` remains part of the iOS contract, while Desktop uses native Rust `yrs` directly.)*

One small additive hook in `shared/markdownRender.js`: accept an optional `{ sourceLines: true }` option on `createDocumentRenderer` / `renderDocumentHtml` that adds `data-source-line="<token.map[0]>"` to top-level rendered block elements (off by default so Web, PDF, and iOS output remain byte-identical).

---

## 4) Blitz Preview Engineering Plan

Every known risk of hosting Blitz inside GPUI is addressed explicitly by design:

### 4.1 Viewport-Only Painting, Strip Tiling & GPU Texture Lifecycle
- Give `BaseDocument` the GPUI pane's logical `(width, height)` and HiDPI `scale_factor`. Paint **only the visible viewport** (or **512px-tall cached vertical strip tiles** composited in GPUI so scrolling at 4K 2× HiDPI shifts existing GPU textures with 0 ms repaint until a new tile enters view).
- Run `HtmlDocument` + `anyrender_vello_cpu` on a dedicated preview worker thread so GPUI's DX11/Vulkan device never contends with a second GPU context. Keep `anyrender_vello_gpu` as a drop-in swap behind `anyrender::ImageRenderer` if profiling ever requires it.
- **3-tier invalidation:**
  1. **Typing edits:** Debounced ~80–150 ms with in-flight cancellation/coalescing.
  2. **Pane resize:** Re-run `doc.resolve()` (layout only, no HTML re-parse), coalesced to the latest dimensions.
  3. **Scrolling / hover / selection drag:** Zero re-parse and zero re-layout—only update `scroll_y` / pointer state and repaint visible viewport/dirty tiles.
- **Mandatory GPU cleanup:** Whenever GPUI swaps a new `RenderImage` into the Preview view, explicitly call `window.drop_image(old_image)` to keep VRAM/RAM completely flat during continuous scrolling.

### 4.2 Fast Live Preview on 500 KB – 2 MiB Documents with `rquickjs`
- **Under 64 KB (99% of Documents):** Single-pass `markdown-it` inside `rquickjs` (~2–15 ms off-thread) → `HtmlDocument::from_html`.
- **At or above 64 KB:**
  1. After YAML front-matter parsing and `applyDocumentVariables`, split the Markdown body in Rust at **safe top-level block boundaries** (never inside fenced code blocks, indented blocks, or raw HTML blocks), extracting any document-wide reference link definitions (`[ref]: url`) once.
  2. Hash each chunk (`blake3`). On each edit, send **only the 1–2 dirty chunks (~1–5 KB)** (with extracted reference link definitions when present) through `rquickjs` (`markdown-it`) → **~1–3 ms** instead of re-parsing 2 MiB.
  3. Maintain global heading slug deduplication (`#pn-<slug>`), ToC state, and sequential `data-task-index` offsets in Rust across chunks so links, ToC, and checkboxes stay 100% consistent with single-pass rendering.
  4. Patch only the changed chunk nodes inside `BaseDocument` (or render a visible chunk window + buffer into Blitz), targeting **~10–25 ms total live rebuild** on a 2 MiB file.

### 4.3 Text Selection, Cursors & Copy-Paste
- Translate GPUI pane-local mouse/wheel/keyboard events into `blitz_dom::UiEvent` (`PointerDown`, `PointerMove`, `PointerUp`, `Wheel`, `KeyDown`) and forward to `doc.handle_ui_event(...)` (leveraging Blitz's `user-select: none` on `.pagebreak-banner` and hit-testing).
- **Custom Parley multi-root range selector (planned upfront):** Because Blitz's built-in arbitrary cross-block DOM selection is still maturing upstream (and GPUI already owns the OS clipboard cleanly on both Windows and Linux, avoiding Blitz shell clipboard issues), `panino-preview-blitz` implements a dedicated ~200-LOC multi-block range selector over `BaseDocument`'s ordered Parley inline layout roots:
  - Tracks `anchor (node_id, offset)` → `focus (node_id, offset)` in document order across headings, paragraphs, lists, code blocks, and table cells.
  - Paints selection highlight quads directly from Parley's `Selection::geometry()`.
  - Extracts and joins selected text slices on GPUI's `Copy` action (`Ctrl+C`), writing directly via GPUI's clipboard (`cx.write_to_clipboard(...)`).
  - Pairs with right-click context actions (**Copy Code Block**, **Copy Section**, **Copy Plain Text**, **Copy HTML**).
  - *(Can be deleted later if upstream Blitz reaches full multi-block selection parity.)*
- On `PointerMove`, call `doc.hit(x, y)` to switch GPUI's cursor dynamically between `PointingHand` (links/checkboxes), `IBeam` (text), and `Arrow`.

### 4.4 Tables, Offline Bearer Images, Fonts & Interactive Elements
- **Tables (GFM & Odoo Sales Order blocks):** Wrap every rendered `<table>` in `<div class="pn-table-wrap" style="overflow-x: auto;">` during preview sanitization so wide tables scroll horizontally rather than crushing columns. Validate `DEFAULT_PREVIEW_STYLES` and `odooSaleOrderBlock.js` tables against Blitz's Taffy table emulation in Wave 0 and add minimal Blitz-only CSS fallbacks if needed.
- **Offline Bearer images & CSP (`PaninoNetProvider`):** Implement Blitz's `NetProvider` trait directly in Rust:
  - `/images/<id>` and `/api/images/<id>` → served asynchronously from `ImageCache` (authenticated `Authorization: Bearer <token>` fetch + disk cache; triggers repaint on arrival). Never leak JWTs into HTML or URLs.
  - `data:` URIs → allowed for inline images.
  - External `http(s)://` requests → **blocked by default** (matching iOS/Web preview security).
- **Fonts (`googleFontFamily`):** Bundle Panino's three default font families (**Source Sans 3**, **Playfair Display**, **JetBrains Mono**) directly into the binary and register them into Blitz's `FontContext` (`Fontique`) at startup. For custom `googleFontFamily` presets, optionally allow `PaninoNetProvider` to fetch and disk-cache only `fonts.googleapis.com` / `fonts.gstatic.com` `@font-face` assets with clean offline fallback to system fonts.
- **Interactive hits & exact scroll sync:**
  - On `PointerUp` (non-drag), walk `doc.hit(x, y)` ancestors to handle `panino:doc/<uuid>[#slug]` links (with broken-link styling and toast feedback), `#pn-<slug>` heading jumps, external `http(s)://` links (`open::that`), and `<input class="task-list-item-checkbox" data-task-index="N">` toggles via `PaninoShared.markdownTasks.toggleTaskCheckbox`.
  - Scroll sync queries the resolved `layout.location.y` of the nearest `[data-source-line]` node in `BaseDocument` for exact line-to-pixel alignment.

---

## 5) Non-Negotiable Sync, Security & Platform Invariants

All desktop crates must uphold the same invariants established in [`AGENTS.md`](../../../AGENTS.md), [`docs/architecture/crsqlite-sync.md`](../../architecture/crsqlite-sync.md), and [`ios-native-app.md`](../active/ios-native-app.md):

1. **Explicit `DatabaseKey` everywhere:** Every repository, sync, search, cache, transfer, and add-on operation takes a typed `DatabaseKey` (`Personal(Uuid)` → `user:<uuid>` or `Space(Uuid)` → `space:<uuid>`). Never accept bare UUIDs or silently fall back to the personal DB.
2. **Dual independent sync cursors:** Persist `pullClock` (server `db_version` space) and `pushCursor` (replica `db_version` space, `"<version>"` or `"<version>.<seq>"`) separately per `dbKey`; advance `pushCursor` only after server acknowledgement and upload only `site_id = crsql_site_id()`.
3. **Serialized DB access & fail-closed merges:** Each open `dbKey` owns a single serialized worker/mutex over its `rusqlite::Connection`. Check `crsql_internal_sync_bit()` before writes/maintenance; close and invalidate the connection if a merge transaction fails.
4. **CRR migrations & Space allowlist:** Column additions on CRR tables must use `crsql_begin_alter` / `crsql_commit_alter`. Filter outgoing `space:<uuid>` changesets through `SPACE_ALLOWED_COLUMNS` from `schema-manifest.json` before upload.
5. **Conflict lock:** Never silently overwrite a Document with an unresolved row in `note_conflicts`; keep the editor read-only until resolved.
6. **Parameterized SQL & safe ZIP/imports:** Bind all SQL parameters; reject `..` path traversal and zip-bomb byte limits during ZIP and linked-image imports; transcode/downscale uploaded images to `< 1 MB` off the UI thread.
7. **Zero-JS sandboxed Preview:** Blitz executes no JavaScript by construction; sanitize raw HTML before feeding Blitz and keep `PaninoNetProvider` deny-by-default for external URLs.
8. **Add-on isolation:** Mirror [`addon-folders.md`](../shipped/addon-folders.md) in Rust (`crates/panino-core/src/addons/{mod,ai,github,odoo}.rs` and `crates/panino-desktop/src/addons/{ai,github,odoo}/`), rendering UI entry points strictly when `is_addon_active(id)` is true.

---

## 6) Backend Prerequisites (Minimal)

Nearly every backend endpoint required for Desktop parity already exists (including `DELETE /me`, persistent refresh sessions, revisions, image stats/bulk-delete, space transfers, and all three add-ons). Only one small backward-compatible addition is needed:

- **Desktop OAuth & sign-up callback support:** Extend `POST /addons/github/connect` (and optional sign-up return redirect) to accept `platform: "desktop"` with a validated localhost loopback redirect (`http://127.0.0.1:<port>/...`) or `panino://` custom scheme—mirroring the `platform: "ios"` flow already implemented in `backend/api-service/addons/github/`.

---

## 7) Delivery Waves (Full Web Parity)

### Wave 0 — Contracts, Tooling & Technical De-Risking Spike
- **In `panino`:**
  - Generalize `scripts/build-ios-contract.mjs` → `scripts/build-native-contract.mjs` (preserving `npm run ios:contract` and adding `desktop:contract` / `desktop:contract:check`).
  - Add optional `sourceLines: true` `data-source-line` hook to `shared/markdownRender.js` (with unit tests confirming default output is unchanged).
  - Create `kriscamilleri/panino-desktop` and mount as a git submodule at `desktop/`.
- **In `panino-desktop` (Spike Gates before Wave 1):**
  - Scaffold the 3-crate Cargo workspace (`panino-core`, `panino-preview-blitz`, `panino-desktop`) and GitHub Actions CI matrix (`ubuntu-latest` + `windows-latest`).
  - Compile & statically link `cr-sqlite` (`SQLITE_EXTRA_INIT=core_init`) into `rusqlite` on Linux and Windows MSVC and pass an automated pull/push sync round-trip against a local Panino backend.
  - Validate `rquickjs` (`quickjs-ng`) executing `panino-shared-bundle.js` against the golden `fixtures/document.{md,html}` and benchmark incremental chunking on a 2 MiB Markdown document.
  - Validate **`yrs`** (`OffsetKind::Utf16`, 32-bit client IDs, `merge_updates_v1`) wire round-trip compatibility directly against the backend's Node `yjs@13.6.32` live session tests (including emoji surrogate pairs and remote cursor offsets).
  - Validate `panino-preview-blitz` rendering Panino's golden document + `DEFAULT_PREVIEW_STYLES` (Light & Dark) + an Odoo Sales Order table inside a minimal GPUI split window on Linux and Windows—verifying our Parley multi-root text selection, 2× HiDPI scroll frame time, and flat VRAM under `window.drop_image(...)`.

### Wave 1 — `panino-core` (Headless Rust Core)
- Auth & `keyring` token storage (`login`, `refresh`, `logout`, `logout-all`, `me`, `me/password`, `forgot-password`, `reset-password`, `DELETE /me`, offline stay-signed-in, 401 refresh retry).
- Multi-DB CR-SQLite `DatabaseRegistry` (`user:<uuid>`, `space:<uuid>`), `SyncEngine` (dual cursors, `note_sync_base`, 3-way merge via `rquickjs`, `note_conflicts` lock), and all repositories (Documents, Folders + subtree duplication, Tags, Templates + style assignments, Global Variables, Style Presets, Workspace Layouts).
- `WebSocketClient` (COLLAB-00 v1 subscribe/unsubscribe, targeted pokes, revocation cleanup).
- In-memory `DocumentIndex` (first 16 KB tags/properties) + batched multi-workspace Advanced Search (`tag:`, `prop:`, checklists, folders, titles).
- Offline `ImageCache` + background `< 1 MB` image transcoding/upload queue, `ImportExportService` (Panino JSON v2, StackEdit JSON, Markdown `.zip`, folder tree, Document with linked images), and `Addons` API clients (`ai`, `github`, `odoo`).

### Wave 2 — Core Desktop Shell, Editor & Blitz Preview (First Alpha)
- 3-pane desktop shell (`Documents | Editor | Preview`) implementing [`workspace-layouts.md`](workspace-layouts.md) (**Default**, **Live Writing**, **Focus**, **Reading**, percentage widths, drag resizers, and synced named layouts).
- Hierarchical folder tree with drag-and-drop & full CRUD context menus, List/Card views, multi-tag filter bar, Trash (restore/empty), bulk multi-select, Quick Capture, and keyboard shortcuts / command palette.
- `gpui-component` Markdown Editor: Tree-sitter highlighting, formatting bar, checklist toggling, per-document undo/redo, **Typewriter mode**, `[[` Document link & YAML front-matter tag autocomplete popovers, clipboard image paste + file picker + Image Library picker, Stats bar, Document Info panel, and Page Break tool.
- `panino-preview-blitz`: interactive checkboxes, internal `panino:doc/` & `#pn-<slug>` navigation, broken-link decoration, exact `[data-source-line]` Scroll Sync, Dark/Light/System appearance, Settings, and Terms of Service.

### Wave 3 — Power Features: Styles, PDF, Diffs, Revisions, Images & Import/Export
- **Named Styles & PDF Export:** Preview Styles, Print Styles, Library → Folder → Document inheritance, Template style assignments, PDF export (`POST /render-pdf` → Save As / OS viewer), and **"Open Exact HTML Preview in Browser"** loopback escape hatch.
- **Templates & Globals:** Full Template Manager (create/edit/duplicate/delete, tokens, default folder, style assignments) and Global Variables CRUD.
- **Table of Contents:** Full ToC options modal (`min`/`max`, numbered/bullets, custom title) and inline Stale ToC banner (editor, preview, PDF sheet).
- **Visual Diffs & Conflicts:** Reusable GPUI `DiffView` powering per-region 3-way conflict resolution and Revision History **Compare** + **Save Version** + **Restore**.
- **Image Manager & Import/Export:** Full Image Manager (workspace scope, stats, search, sort, usage count, pagination, bulk delete) and full 5-mode Import / 3-format Export UI.

### Wave 4 — Shared Spaces, Live Yjs Collaboration & Server-Backed Add-ons
- **Shared Spaces:** Full CRUD, members, invitations (create/resend/revoke/accept via deep link or inbox), ownership transfer, leave/remove locally, cross-DB copy/move transfers with destination folder picker and Recoverable Transfers banner.
- **Live Yjs Sessions (`COLLAB-05`):** Wire-identical Yjs collaboration via native Rust **`yrs`** (`OffsetKind::Utf16`, 32-bit client IDs, origin-scoped `yrs::UndoManager`), ordered `seq` batching, `yrs::merge_updates_v1` coalesced `resendPending` on reconnect, remote carets & selection highlights in the GPUI editor, participant avatar stack, and live conflict resolution.
- **Server-Backed Add-ons (`ai`, `github`, `odoo`):** Modular Settings toggles & cards, AI MCP setup / API keys / OAuth consent, GitHub loopback OAuth / repo picker / live backup progress, and Odoo connection / Send to Odoo / Sales Order blocks & layouts / Space Knowledge syncs / Overview & batch resend.

### Wave 5 — OS Integrations, Packaging & Release
- Custom `panino://` URI protocol registration (Linux `.desktop` / Windows Registry) and `.md` file association.
- Optional system tray icon and global Quick Capture hotkey.
- Startup Vulkan hardware-adapter check on Linux with a clear user-facing diagnostic dialog when only software Vulkan (`lavapipe`/`llvmpipe`) is present, plus `PANINO_ALLOW_EMULATED_GPU=1` override for VMs/CI.
- Automated `#[gpui::test]` headless UI test suite + Blitz visual PNG regression checks in CI.
- Signed/reproducible installers via GitHub Actions:
  - **Linux Flatpak** (`org.freedesktop.Platform` 24.08+): hardware Vulkan GPU acceleration via `--device=dri`, `--socket=wayland`, `--socket=fallback-x11`, `--share=ipc`, `--share=network`, and XDG Desktop Portals (file chooser, URI open, Secret portal); must **not** bundle `libvulkan` or Mesa (rely on Freedesktop GL/NVIDIA runtime extensions).
  - **Linux Snap** (`base: core24`, `confinement: strict`): hardware Vulkan GPU acceleration via the `gpu-2404` content interface (`default-provider: mesa-2404` / Snapcraft `gpu-2404` extension so `VK_ICD_FILENAMES`, `VK_LAYER_PATH`, and `LD_LIBRARY_PATH` map to host/provider Mesa & NVIDIA drivers) + `opengl`, `wayland`, `x11`, `desktop`, `desktop-legacy`, `network`, and `password-manager-service` plugs; must **not** bundle conflicting `libvulkan1`, `libgl1`, or Mesa packages in `stage-packages`.
  - **Windows** `.msi` (WiX) / NSIS installer (DX11 + DirectWrite hardware acceleration).
  - *(No AppImage target.)*

---

## 8) Verification & Performance Gates

Before shipping each wave, verify:

1. **Contract & parent repo gates:** `npm run desktop:contract:check`, `npm run lint`, `npm run test:be` (including desktop OAuth loopback tests), and `cd shared && npm test`.
2. **Headless core & preview tests (`cargo test` on Linux & Windows CI):** CR-SQLite dual-cursor sync parity, conflict locking, `SPACE_ALLOWED_COLUMNS`, `rquickjs` golden fixture match, incremental chunking parity against single-pass `markdown-it`, ZIP traversal/bomb limits, mocked API/add-on tests, and Blitz PNG snapshot checks (Light/Dark + Odoo tables).
3. **Performance benchmarks (measured in Wave 0 and tracked through Wave 5):**
   - Cold launch to usable workspace: **< 350 ms**
   - Idle / active RAM (typical workspace): **< 75 MB**
   - Editor keystroke latency on a **2 MiB** document: **< 5 ms**
   - Incremental Blitz live Preview rebuild on a **2 MiB** document: **< 40 ms** (zero UI thread blocking)
   - Continuous Preview scrolling at 2× HiDPI: flat VRAM/RAM (no `RenderImage` leak)

4. **Linux GPU hardware-acceleration verification (Flatpak & Snap):**
   - Verify on real Intel/AMD Mesa and NVIDIA hosts (both Wayland and X11) that GPUI selects a **hardware Vulkan adapter** (not `lavapipe`/`llvmpipe`) inside both the installed **Flatpak** (`flatpak run ...`) and strict-confined **Snap** (`snap connections` confirming `gpu-2404` → `mesa-2404:gpu-2404` and `opengl`, audited with `graphics-test-tools`).
   - Verify that launching in a software-only VM displays the diagnostic dialog and launches cleanly when `PANINO_ALLOW_EMULATED_GPU=1` is set.

---

## 9) Resolved Technical Decisions (Post-Investigation)

All initial open questions from the first draft have been investigated and locked into the spec above:

1. **Yjs runtime (`COLLAB-05`) → Native Rust `yrs`:** Panino's live sessions use a single `Y.Text("content")` with V1 binary updates and UTF-16 JSON cursor offsets. `yrs` with `OffsetKind::Utf16`, 32-bit client IDs, `yrs::merge_updates_v1`, and origin-scoped `yrs::UndoManager` provides full wire parity with `yjs@13.6.32` without shipping `panino-yjs-bundle.js`.
2. **Blitz multi-block text selection → Dedicated Parley multi-root selector:** Planned upfront (~200 LOC in `panino-preview-blitz`) wired to GPUI's clipboard, rather than depending on Blitz's still-maturing upstream cross-block selection or shell clipboard.
3. **PDF preview → OS PDF viewer + Save As for V1:** Avoids ~10–15 MB C++ PDFium bundling and Windows MSVC static-linking friction; dynamically linked `pdfium-render` remains a clean post-V1 option if users request an in-app PDF viewer.
4. **Linux GPU baseline & packaging → Hardware Vulkan 1.1+ via Flatpak and Snap (no AppImage):** Both Flatpak (`--device=dri` + Freedesktop GL extensions) and strict Snap (`core24` + `gpu-2404`/`mesa-2404` + `opengl` plug) are configured for full hardware GPU/Vulkan acceleration without bundling conflicting host Mesa/`libvulkan` libraries, with a diagnostic prompt + `PANINO_ALLOW_EMULATED_GPU=1` escape hatch for software-rendered VMs.
