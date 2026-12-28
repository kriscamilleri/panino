# Native Desktop App (`panino-desktop`) — Waves 0–5 Implementation

- **Agent:** Antigravity (Lead Coordinator + Parallel Subagents + Read-Only `SA-Verifier`)
- **Start:** 2026-12-27 16:00
- **Status:** Complete (Waves 0–5 verified through Gate 5.Verify; pending physical Windows/Flatpak/Snap host verification & push/PR)
- **Branch:** `feature/desktop-native-app` (worktree `.worktrees/desktop-native-app`, branched from `develop` `39fcc89` + merged committed `feature/persistent-sessions` `7b67d32` without disturbing uncommitted work in the main checkout)
- **Spec:** [`docs/specs/active/desktop-native-app.md`](../../../specs/active/desktop-native-app.md)

## Objective

Build the complete native Windows & Linux desktop application (`panino-desktop`) end-to-end across Waves 0 through 5 with full Panino Web & iOS parity, upholding all §5 invariants, §8 parallelization & verifier gates, and §9 3-layer UI & screenshot verification gates.

## Progress

- [x] Inspected `git status` and environment (`rustc 1.92.0`, `cargo 1.92.0`, `node v22.17.1`, `gcc`, `cmake`, `flatpak`, `gh`, Intel `xe` GPU + `libvulkan_intel.so`, Wayland `wayland-0` + XWayland `:1`).
- [x] Created clean git worktree `.worktrees/desktop-native-app` on `feature/desktop-native-app` off `develop` (`39fcc89`) and merged committed `feature/persistent-sessions` (`7b67d32`) cleanly with zero conflicts; left parent checkout untouched.
- [x] Moved `docs/specs/proposed/desktop-native-app.md` → `docs/specs/active/desktop-native-app.md` and initialized `ios/` submodule.
- [x] Wave 0A (`panino`): Generalized native contract builder (`scripts/build-native-contract.mjs`, `desktop:contract` / `desktop:contract:check`), backward-compatible `shared/` hooks (`sourceLines`, `env.externalHeadingSlugs` / `env.headingSlugStartCounts`, `Intl.Collator` fallback), §6 backend/web prerequisites (GitHub desktop loopback OAuth, `GET /auth/config` + PKCE `POST /auth/desktop-handoff` / `desktop-complete` + `SignupForm.vue`, AI consent "Approve in Panino Desktop" link). Passed `SA-Verifier Wave 0A`.
- [x] Gate 0.0 & Wave 0B (`desktop/`): Created private `kriscamilleri/panino-desktop` repo & mounted `desktop/` submodule, landed 4-crate workspace skeleton + CI matrix (`ubuntu-latest` + `windows-latest`), proved all 4 technical spikes (`panino-crsqlite-sys` static `cc::Build` + Rust `rlib`, `rquickjs` + native Rust `TextEncoder`/`Intl` shims + ≥64 KiB safe chunker, native `yrs` ↔ Node `yjs@13.6.32` cross-wire + IME rebase, `panino-preview-blitz` 512px BGRA strip tiles + Parley selection + `cx.drop_image` flat-VRAM GPUI test). Passed `SA-Verifier` **Gate 0.Verify**.
- [x] Wave 1 (`panino-core`): Complete headless core (`DatabaseRegistry`, dual-cursor `SyncEngine` + 3-way merge + `SPACE_ALLOWED_COLUMNS`, all 7 repositories, `oo7`/WinCred/Argon2id-ChaCha20Poly1305 credentials, PKCE + loopback server, single-flight 401 refresh, full REST & `COLLAB-00`/`05` WS clients, 16 KB `DocumentIndex`, batched Advanced Search, scoped `ImageCache` + `< 1 MB` transcoder, 3 export / 5 import modes, modular `ai`/`github`/`odoo` add-on clients). Passed `SA-Verifier` **Gate 1.Verify**.
- [x] Wave 2 (`panino-desktop` Alpha): Shell, Workspace Layouts, Library Sidebar, Editor, Blitz Preview, Layer 3 E2E runner + 9 full-window Light/Dark screenshots on Intel Vulkan GPU. Passed `SA-Verifier` **Gate 2.Verify**.
- [x] Wave 3: Power features (Styles, PDF + capability-gated HTML preview, Diffs, Conflicts, Revisions, Templates, Globals, ToC + Stale ToC banner, Image Manager, 5-mode Import / 3-format Export) + 11/11 Layer 3 screenshots. Passed `SA-Verifier` **Gate 3.Verify**.
- [x] Wave 4: Shared Spaces, Live Yjs Collaboration (`COLLAB-05`), Modular Add-ons (`ai`, `github`, `odoo`), + 1:1 Panino Web UI styling parity pass (`frontend/src/assets/main.css`, `Navbar.vue`, `SubMenuBar.vue`, `BaseButton.vue`, `BaseModal.vue`, `SidebarWithResizer.vue`, `identityColor.js`) + 10/10 Layer 3 screenshots. Passed `SA-Verifier` **Gate 4.Verify**.
- [x] Wave 5: OS integrations (`panino://` & `.md` router, sandbox-safe single-instance IPC, tray/hotkey prefs, `MINIMUM_CLIENT_SCHEMA_VERSION` upgrade notice, real `ash` Linux hardware-Vulkan startup probe + Flatpak NVIDIA `flatpak update` diagnostic), hardware-Vulkan Flatpak & strict `core24`/`gpu-2404` Snap, Windows WiX v4 `.msi` & NSIS + `PerMonitorV2` manifest, full Linux + Windows MSVC CI & Release workflows, and 6/6 Gate 5 Layer 3 screenshots. Passed `SA-Verifier` **Gate 5.Verify**.

## Changes Made

### Wave 0A (`panino`)
- Generalized `scripts/build-ios-contract.mjs` → `scripts/build-native-contract.mjs` supporting `--target ios|desktop` (`desktop:contract` / `desktop:contract:check`, keeping `ios:contract` aliases), emitting 6 Desktop contract files without `panino-yjs-bundle.js`.
- Added backward-compatible `shared/` hooks: `{ sourceLines: true }` in `shared/markdownRender.js`, `env.externalHeadingSlugs` / `env.headingSlugStartCounts` in `shared/documentOutline.js`, and `Intl.Collator` fallback in `shared/propertyFilter.js`.
- Implemented §6 backend/web prerequisites: validated integer `loopbackPort` desktop OAuth in `backend/api-service/addons/github/`, public `GET /auth/config` + PKCE `POST /auth/desktop-handoff` / `POST /auth/desktop-complete` in `backend/api-service/{signup,auth}.js`, desktop PKCE signup redirect in `frontend/src/components/SignupForm.vue`, and "Approve in Panino Desktop" link in `frontend/src/addons/ai/components/AuthorizePage.vue`.
- Ignored `ios/**`, `desktop/**`, and `.worktrees/**` in `eslint.config.mjs`.

### Wave 0B (`desktop/`)
- Created `kriscamilleri/panino-desktop` (private) and mounted at `desktop/` with 4-crate Cargo workspace (`panino-crsqlite-sys`, `panino-core`, `panino-preview-blitz`, `panino-desktop`) and `.github/workflows/ci.yml` (`ubuntu-latest` + `windows-latest`).
- Vendored pinned `cr-sqlite` (`8e321957`) compiled via `cc::Build` + Rust `rlib` (zero `staticlib`, zero `bindgen`, zero cross-allocator frees), `ManagedCrSqliteConnection` enforcing `SELECT crsql_finalize();` on `close()`/`Drop` and fail-closed `crsql_internal_sync_bit()` checks.
- Implemented `PaninoSharedJSRuntime` (`rquickjs` worker thread + native Rust `TextEncoder`/`TextDecoder`/`Intl` shims + native `sha2`) and `IncrementalMarkdownRenderer` (≥64 KiB safe top-level chunker with `blake3` cache, `env.externalHeadingSlugs`, `env.headingSlugStartCounts`, `data-source-line`, and `toggleTaskAt(..., expectedCount)`).
- Implemented `panino-core::collab` (`yrs` `OffsetKind::Utf16`, 32-bit local client IDs in 64-bit `ClientID`, remote-origin deny-list for `UndoManager`, LF normalization, 64 KiB chunked inserts, `≤ 500 KiB` chunked `resendPending`, `< 40/sec` pacing, `StickyIndex` IME deferral/rebasing).
- Implemented `panino-preview-blitz` (`BlitzPreviewEngine` with 3 bundled Panino TTF fonts, WOFF2→TTF `wuff`, Light/Dark `<style>` sheets + `customCSS` sanitization, 512px BGRA strip tiling + `BLITZ_PAINT_LOCK`, Parley multi-root selection, interactive hit-testing, `[data-source-line]` scroll sync) and GPUI `PreviewTileAtlas` (`cx.drop_image(..., Some(window))`).

### Wave 1 (`panino-core`)
- Implemented `db/` (`DatabaseRegistry` with `(ServerOrigin, DatabaseKey)` isolation, serialized `ManagedCrSqliteConnection`, fail-closed merge invalidation, Guest-to-Personal migration) and `sync/` (`SyncCursorStore` dual independent cursors, `<ver>.<seq>` slicing, `SPACE_ALLOWED_COLUMNS` filtering, QuickJS 3-way merge + `note_sync_base` + `note_conflicts` lock).
- Implemented `repositories/` (`DocumentRepository`, `FolderRepository` with cycle detection & `duplicate_subtree`, `TagRepository`, `TemplateRepository`, `GlobalVariableRepository`, `StylePresetRepository` inheritance chain, `SettingsRepository` with non-clobbering `uiSettings` merge & `typewriter.desktop`).
- Implemented `auth/` (`oo7` Linux / WinCred Windows / explicit 3-choice `HeadlessKeyringChoice` with Argon2id+ChaCha20Poly1305 `0600` encrypted fallback, RFC 7636 PKCE, `LoopbackCallbackServer`, single-flight 401 refresh, offline stay-signed-in, Guest mode, `DELETE /me`), `api/` (`PaninoApiClient` implementing `AuthedHttpClient`), and `ws/` (`COLLAB-00` v1 & `COLLAB-05` protocol + reconnect re-subscription).
- Implemented `index/` (16 KB `DocumentIndex` + `PropertyPicker` metadata), `search/` (batched multi-workspace Advanced Search), `images/` (`(ServerOrigin, DatabaseKey, RenderGeneration)`-scoped `ImageCache` + off-thread `< 1 MB` transcoder), `import_export/` (all 3 export formats excluding local-only tables + all 5 import modes rejecting traversal/symlinks/zip bombs), and `addons/` (strictly isolated `ai`, `github`, `odoo` clients with `is_addon_active` gating & `ZeroizeOnDrop` secrets).

### Wave 2 (`panino-desktop` Alpha UI)
- Enabled native Linux `wayland` + `x11` features on `gpui_platform` and aligned `oo7` to `async-std` (eliminating `ashpd` runtime conflicts).
- Implemented `layouts/` & `workspace/` (`WorkspaceLayoutStore` with 4 built-in + custom synced `layout.preset.<uuid>` layouts, exact basis-point normalization, `60px` collapse, keyboard nudging, non-clobbering `uiSettings` merge, all-panes-hidden recovery guard, top navbar, View submenu, toasts) and `settings/` (Sign-In with Panino Cloud / Custom Server / Guest, Settings modal, Account Details, ToS, Delete Account, 3-choice Headless Linux Keyring prompt, Command Palette, Quick Capture).
- Implemented `sidebar/`, `dashboard/`, `tags/`, and `search_ui/` (hierarchical folder tree with DnD cycle detection, List/Card views, pinned-first sorting, Light/Dark pastel `TAG_PALETTE` + multi-tag filter, Advanced Search + 10-operator `PropertyPicker`, Trash lifecycle, bulk selection).
- Implemented `editor/` (`ropey::Rope` Markdown buffer with LF normalization & O(log N) UTF-8↔16 mapping, 6-field `typewriter.desktop`, `[[` & front-matter tag popovers, conflict-lock read-only guard, formatting toolbar, Stats bar, Document Info panel, clipboard/image insert helpers).
- Implemented `preview/` & `e2e_harness/` (full Blitz Preview integration with `toggleTaskAt(..., expectedCount)`, `[data-source-line]` scroll sync, Parley multi-root selection + GPUI quad overlay, 1:1 `cx.drop_image` VRAM eviction, Light/Dark stylesheets, bundled font registration, and `--e2e-scenario`/`--screenshot-dir` automated Layer 3 X11+Vulkan capture & pixel sanity checker).

### Wave 3 (`panino-desktop` Power Features)
- Implemented `styles_ui/` & `pdf_export/` (Named Preview & Print Style editors with Library → Folder → Document inheritance, `POST /render-pdf` → `rfd` Save As + Linux `org.freedesktop.portal.OpenURI.OpenFile` FD / Windows `open::that`, and `ExactHtmlPreviewServer` bound to `127.0.0.1:0` with 128-bit CSPRNG token, constant-time validation, strict CSP, scoped `ImageCache` proxy with zero Bearer JWT leakage, traversal rejection, and TTL auto-shutdown).
- Implemented `diff_view/` & `revisions_ui/` (pure-Rust Myers diff engine, reusable Light/Dark GPUI `DiffView`, per-region 3-way conflict resolver with `KeepMine`/`UseTheirs`/`KeepBoth`/custom + whole-Document fallback + live clean-merge preview, Revision History sheet with Compare + Save Version + guarded Restore confirmation).
- Implemented `templates_ui/`, `globals_ui/`, & `toc_ui/` (Template Manager with CRUD + two-step confirmed starter seeding + tokens + style assignments, Global Variables CRUD with in-place edit & atomic transactional key rename + reserved system variables, ToC options modal + `PaninoSharedJSRuntime`-parity Stale ToC detection & responsive inline banner).
- Implemented `image_manager/` & `import_export_ui/` (`(ServerOrigin, DatabaseKey)`-scoped Image Manager with deterministic `/images/<id>` usage counts, stats, 6 sorts, pagination, and bulk-delete in-use Document warning; 5-mode Import UI with `rfd::FileDialog::pick_folder()` directory portal for Mode 3 and symlink/traversal rejection + 3-format Export excluding local-only tables).
- Clamped `render_modal_shell` height (`max_h(720px)` with pinned header & footer) and tightened responsive wrapping in `styles_ui` and `toc_ui` after Layer 3 visual inspection caught tall-modal & narrow-banner clipping.

### Wave 4 (`panino-desktop` Shared Spaces, Live Collab, Add-ons & 1:1 Web UI Styling Parity)
- Implemented `spaces_ui/` (Shared Spaces CRUD, scheduled deletion countdown + `cancel_scheduled_deletion`, two-step ownership transfer confirmation, members/invitations + `panino://invite/<token>` deep link validation + pending inbox, `wipe_local_space_data` finalizing & deleting Space CR-SQLite DB + purging Space `ImageCache` while preserving Personal, cross-DB copy/move transfers with hierarchical destination folder picker & scoped image copy, and atomic `RecoverableTransfersStore` + responsive banner).
- Implemented `collab_ui/` (`COLLAB-05` session controller over `panino_core::collab`, IME preedit deferral & `StickyIndex` rebasing, soft-wrapped remote carets & translucent selection quads, overlapping participant avatar stack with `+N` overflow, live conflict-lock transition, and exact Panino Web COLLAB-03 8-hue 32-bit FNV-1a UTF-16 `identityColor.js` palette).
- Implemented `addons_ui/` (`mod.rs`, `ai.rs`, `github.rs`, `odoo.rs` with zero cross-imports between sibling add-ons, strict `is_addon_active(id)` gating, AI `ZeroizeOnDrop` one-time revealed key & OAuth deep-link/paste consent, GitHub desktop loopback OAuth & live backup progress bar, Odoo write-only masked API key + expiry warning banner + Space-only Knowledge syncs + `≤ 25` batch resend cap).
- **1:1 Panino Web UI Visual Parity Pass:** Aligned `ThemePalette` (`protocol.rs`), `BaseButton` / `BaseModal` / `.pn-input` (`settings/mod.rs`), `Navbar` / `SubMenuBar` (`workspace/mod.rs`), `Sidebar` / `TreeItem` (`sidebar/mod.rs`), `Editor` canvas (`editor/view.rs`), 4px split resizers (`main.rs`), and Dark Blitz Preview (`panino-preview-blitz/src/styles.rs`) directly to `frontend/src/assets/main.css` and Vue components (including Panino Web's exact `#151515`/`#1d1d1d`/`#242424`/`#2c2c2c` + `--pn-primary: #77a0a5` Dark palette, borderless ghost/danger buttons, `shadow-xl` modals with `×` close button, and `shadow-sm` inputs).

### Wave 5 (`panino-desktop` OS Integrations, Hardware-GPU Packaging & Release CI)
- Implemented `os/` (`deep_links.rs`, `single_instance.rs`, `tray_hotkey.rs`, `upgrade_notice.rs`, `vulkan_check.rs`): strict `panino://` & `.md` argument classifier, sandbox-safe single-instance IPC forwarding (`$XDG_RUNTIME_DIR/app/$FLATPAK_ID/`, `$SNAP_USER_DATA/`, Windows Named Pipe) with `0600` Unix socket + stale recovery, optional tray & quick-capture hotkey validation, `MINIMUM_CLIENT_SCHEMA_VERSION` upgrade banner & modal, and real Linux `ash` hardware-Vulkan startup check (`Intel(R) Graphics (LNL)` `Vulkan 1.4.354` classified as `HardwareAccelerated`; software `llvmpipe`/`lavapipe` triggers diagnostic dialog with explicit Flatpak NVIDIA `flatpak update` remediation & `PANINO_ALLOW_EMULATED_GPU=1` escape hatch).
- Created Linux packaging under `packaging/flatpak/` (`sh.panino.Desktop.yml` on `org.freedesktop.Platform` `24.08` with `--device=dri` and zero `--filesystem=host`/`home`, `sh.panino.Desktop.desktop`, AppStream 2.0 `sh.panino.Desktop.metainfo.xml`, README), `packaging/snap/` (`snapcraft.yaml` `base: core24`, `confinement: strict`, `gpu-2404`/`mesa-2404`, `opengl`, `network-bind`, `home`, `password-manager-service`, zero bundled Mesa/`libvulkan1`), and `packaging/icons/` (`sh.panino.Desktop.svg` + 512×512 PNG).
- Created Windows packaging under `packaging/windows/` (WiX v4 `panino-desktop.wxs`, NSIS 3.x `panino-desktop.nsi`, `PerMonitorV2` `panino-desktop.manifest`, README) and upgraded `.github/workflows/ci.yml` + created `.github/workflows/release.yml` (Linux + Windows MSVC CI matrix, manifest security audit, `.flatpak`, `.snap`, `.msi`, NSIS `.exe`, `SHA256SUMS.txt`, zero AppImage).

## Tests & Benchmarks

### Wave 0A (`SA-Verifier` PASS)
- `npm run lint`: **PASS** (0 errors, 0 warnings)
- `npm run test:shared`: **PASS** (18 files, 235/235 tests)
- `npm test --prefix frontend`: **PASS** (127 files, 1482/1482 tests)
- `backend/api-service` Wave 0A targeted unit + integration suite (6 files): **PASS** (59/59 tests)
- `npm run desktop:contract:check`: **PASS** (6 files verified)

### Wave 0B (`SA-Verifier` Gate 0.Verify PASS)
- `cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `cargo test --workspace --offline`: **PASS** (54 passed, 0 failed: `panino-crsqlite-sys` 9, `panino-core` 22, `panino-preview-blitz` 13, `panino-desktop` 1 `#[gpui::test]`, vendored `crsql_*` 9)
- **2 MiB Incremental Chunker Benchmark** (`doc_bytes=2,098,590`, 1,665 chunks, 1-line edit, 1 dirty chunk `[836]`):
  - Debug: `37.06 ms` end-to-end
  - Release: **`9.24 ms`** full end-to-end (~0.8 ms dirty chunk in QuickJS; budget `< 40 ms` / `< 3 ms`)
- **Layer 2 Blitz PNG Visual Verification (`SA-Verifier` inspected):** `golden_light.png`, `golden_dark.png`, `odoo_table_light.png`, `odoo_table_dark.png` — all PASS (bundled fonts, Light/Dark contrast, BGRA channel accuracy, `.pn-table-wrap` horizontal scroll).

### Wave 1 (`SA-Verifier` Gate 1.Verify PASS)
- `cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `cargo test --workspace --offline`: **PASS** (**119 passed, 0 failed**: `panino-core` 87, `panino-crsqlite-sys` 9, `panino-preview-blitz` 13, `panino-desktop` 1, vendored `crsql_*` 9)
- Audited all 10 §5/Wave 1 invariants (`DatabaseKey`/`ServerOrigin`, dual cursors, `SPACE_ALLOWED_COLUMNS`, parameterized SQL, `note_conflicts` lock, fail-closed `sync_bit`, `oo7`/WinCred/Argon2id `0600`, single-flight 401 + PKCE loopback, 16 KB index + ZIP/traversal security, strict add-on isolation & secret redaction).

### Wave 2 (`SA-Verifier` Gate 2.Verify PASS)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo test --workspace --offline`: **PASS** (**168 passed, 0 failed**: `panino-desktop` 48 incl. 6 `#[gpui::test]`, `panino-core` 87, `panino-preview-blitz` 15, `panino-crsqlite-sys` 9, vendored `crsql_*` 9)
- **2.16 MiB Document Editor Keystroke Latency Benchmark:** **`0.007 ms/keystroke`** (budget `< 5 ms/keystroke`).

### Wave 3 (`SA-Verifier` Gate 3.Verify PASS)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo test --workspace --offline`: **PASS** (**223 passed, 0 failed**: `panino-desktop` 103, `panino-core` 87, `panino-preview-blitz` 15, `panino-crsqlite-sys` 9, vendored `crsql_*` 9)
- Audited all Wave 3 §5 security invariants (`ExactHtmlPreviewServer` 128-bit CSPRNG token + strict CSP + scoped `ImageCache` proxy + traversal rejection + TTL shutdown, Mode 3 directory portal + symlink rejection, transactional Global rename, confirmed starter seeding, per-region 3-way conflicts).

### Wave 4 (`SA-Verifier` Gate 4.Verify PASS + 1:1 Web UI Parity Re-Verification)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo test --workspace --offline`: **PASS** (**256 passed, 0 failed**: `panino-desktop` 136, `panino-core` 87, `panino-preview-blitz` 15, `panino-crsqlite-sys` 9, vendored `crsql_*` 9)
- Audited all Wave 4 §5 invariants (local Space DB + `ImageCache` wipe, cross-DB transfer safety, Yjs `COLLAB-05` + IME `StickyIndex` rebase, zero cross-imports between `ai`/`github`/`odoo`, strict `is_addon_active` gating, write-only zeroized Odoo API key, `≤ 25` batch resend cap).

### Wave 5 (`SA-Verifier` Gate 5.Verify PASS)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo clippy --workspace --all-targets --offline -- -D warnings`: **PASS** (0 errors, 0 code warnings)
- `RUSTFLAGS="-L /tmp/panino-xkb-shim" cargo test --workspace --offline`: **PASS** (**265 passed, 0 failed**: `panino-desktop` 145, `panino-core` 87, `panino-preview-blitz` 15, `panino-crsqlite-sys` 9, vendored `crsql_*` 9)
- `npm run desktop:contract:check`: **PASS** (6 files verified)
- Live Linux `ash` Vulkan probe on host: enumerated `Intel(R) Graphics (LNL)` (`IntegratedGpu`, `0x8086`, Vulkan `1.4.354`, `software=false`) + `llvmpipe` (`Cpu`, `software=true`) → `VulkanStartupDecision::HardwareAccelerated`.
- Validated `desktop-file-validate`, `appstreamcli validate --no-net --pedantic`, Python YAML/XML checks, and zero forbidden AppImage/bundled-Mesa/`libvulkan` strings across all manifests.

## Verified Screenshots (Layer 3)

### Gate 2 (`desktop/target/e2e-screenshots/gate2/`, `2660×1774` HiDPI on `Intel(R) Graphics (LNL) (Vulkan)`, seeded live local Panino backend on `:18082`) — `9/9 PASS`
| # | Screenshot | Mean Lum | Status | Verified Visual Elements |
|---|---|---:|---|---|
| 1 | `01_signin_light.png` | 107.0 | **PASS** | Light modal scrim + crisp Sign-In dialog (`Custom Server` `http://127.0.0.1:18082`, `Sign In`/`Create Account`, ToS link) |
| 2 | `02_signin_dark.png` | 19.4 | **PASS** | Dark Sign-In dialog with inverted high-contrast active tabs & dark background preview |
| 3 | `03_layout_default_light.png` | 216.6 | **PASS** | 3-pane Default Light: Tag pills, Folder Tree, pinned Document, syntax-colored Editor + Stats bar, Blitz Preview with Playfair Display/Source Sans 3, uploaded blue/emerald/amber PNG chart (verified non-swapped BGRA), checklist, full 5-col `Sales Order S00421` table |
| 4 | `04_layout_default_dark.png` | 30.7 | **PASS** | 3-pane Default Dark mirror: `#151515` preview, crisp borders, accurate chart colors, full Sales Order table |
| 5 | `05_layout_live_writing_light.png` | 217.8 | **PASS** | 2-pane Live Writing (`30/70`, `Scroll Sync` badge) + pixel-aligned Parley multi-line blue selection quad overlay + JetBrains Mono Rust code block |
| 6 | `06_layout_focus_dark.png` | 25.0 | **PASS** | Full-width Focus Dark + `Typewriter · Paragraph` (`TW 50%` centered active line band + dimmed context) + `[[Road` Document link popover |
| 7 | `07_layout_reading_light.png` | 217.4 | **PASS** | 2-pane Reading Light (`25/75`) with centered prose, chart, table, and code block |
| 8 | `08_search_property_picker_light.png` | 217.1 | **PASS** | Light Advanced Search (`Review has:checklist`) + `PropertyPicker` (7 keys, 10 operators) + highlighted matches |
| 9 | `09_search_property_picker_dark.png` | 30.8 | **PASS** | Dark Advanced Search + `PropertyPicker` + amber-tinted match highlights + Dark Blitz preview |

### Gate 3 (`desktop/target/e2e-screenshots/gate3/`, `2660×1774` HiDPI on `Intel(R) Graphics (LNL) (Vulkan)`, seeded live local Panino backend on `:18083`) — `11/11 PASS`
| # | Screenshot | Mean Lum | Status | Verified Visual Elements |
|---|---|---:|---|---|
| 1 | `01_style_presets_light.png` | 159.1 | **PASS** | Light `Document Styles` modal: Preview/Print tabs, `Inherited from Library` badge, 2-col typography inputs with ellipsis truncation, pinned footer |
| 2 | `02_style_presets_dark.png` | 29.8 | **PASS** | Dark `Document Styles` parity with crisp contrast & zero horizontal clipping |
| 3 | `03_stale_toc_banner_light.png` | 215.8 | **PASS** | Unobstructed 3-pane workspace with wrapped amber inline Stale ToC banner (`[Editor]` + message + `Update ToC` + `Dismiss`) |
| 4 | `03b_toc_options_modal_light.png` | 124.5 | **PASS** | Light `Table of Contents Options` modal (H2–H4 range, Numbered/Bullets, Custom Title, Live ToC Preview, pinned footer) |
| 5 | `04_conflict_diff_light.png` | 161.7 | **PASS** | Light per-region 3-way conflict resolver (`1 of 2 regions resolved`, Unified/Side-by-Side, Whole Document fallback, `+1/-1` diffs, Live Clean-Merge Preview) |
| 6 | `05_conflict_diff_dark.png` | 26.4 | **PASS** | Dark 3-way conflict resolver with crisp dark green/red diff tints & amber active region outline |
| 7 | `06_revisions_compare_light.png` | 165.9 | **PASS** | Light `Revision History` sheet: 2-version timeline, Save Version, Compare (`+25/-1` GPUI `DiffView`), Restore |
| 8 | `07_image_manager_light.png` | 150.1 | **PASS** | Light `Image Manager`: `Personal` scope, 3 stat cards, sort/bulk controls, amber in-use warning banner naming `Quarterly Review` + `Delete Anyway (1)` |
| 9 | `08_image_manager_dark.png` | 25.4 | **PASS** | Dark `Image Manager` parity with high-contrast dark amber in-use warning & `Used in 1 Document` badge |
| 10 | `09_import_export_light.png` | 141.1 | **PASS** | Light `Import & Export` modal: 5 Import modes with Mode 3 (`Directory Portal`) active & XDG portal folder-picker guidance banner |
| 11 | `10_templates_light.png` | 161.7 | **PASS** | Light `Template Manager`: template list, `Add Starter Templates...`, style/folder pickers, `Available Tokens` chips, pinned footer |

### Gate 4 (`desktop/target/e2e-screenshots/gate4/`, `2660×1774` HiDPI on `Intel(R) Graphics (LNL) (Vulkan)`, seeded live local Panino backend on `:18084`, re-captured after 1:1 Panino Web UI styling pass) — `10/10 PASS`
| # | Screenshot | Mean Lum | Status | Verified Visual Elements |
|---|---|---:|---|---|
| 1 | `01_spaces_manager_light.png` | 126.2 | **PASS** | Light `Shared Spaces` modal (`BaseModal` `shadow-xl` + borderless `×`), `Deletes in 13d 5h` badge, amber scheduled deletion banner + `Cancel Deletion` |
| 2 | `02_spaces_manager_dark.png` | 23.1 | **PASS** | Panino Web Dark `#242424` modal + `--pn-primary` `#77a0a5` teal active tabs & Owner badges + warm `#3f2b14` amber deletion banner |
| 3 | `03_space_transfer_light.png` | 128.1 | **PASS** | Light `Copy or Move Across Workspaces` modal: Copy/Move cards, workspace selector, hierarchical Destination Folder picker, image-copy notice |
| 4 | `04_live_collab_light.png` | 212.0 | **PASS** | Panino Web Light 3-pane workspace (`bg-gray-100` Navbar/Sidebar, `bg-gray-50` SubMenuBar, `4px` resizers, `bg-gray-700` active folder), `AL`/`GH` avatar stack + `Live · 2 online`, Recoverable Transfers banner, remote carets & selection quads |
| 5 | `05_live_collab_dark.png` | 34.2 | **PASS** | Panino Web Dark `#151515`/`#1d1d1d`/`#2c2c2c` + `--pn-primary` `#77a0a5` teal `Retry Transfer`, `AL`/`GH` COLLAB-03 identity colors, remote carets/quads, crisp `#151515` Blitz preview |
| 6 | `06_addons_settings_light.png` | 111.1 | **PASS** | Light `Add-ons` modal (`3 offered by server · 3 active`): isolated AI, GitHub, and Odoo cards with `Active` badges & `Open Settings` |
| 7 | `07_addon_ai_light.png` | 120.0 | **PASS** | Light `AI Agents & MCP` modal: `API Keys (1)` tab, `1 / 10 keys`, scope/space/expiry controls, active key `pn_ai_9f2a...` + borderless `Revoke` |
| 8 | `08_addon_github_light.png` | 124.3 | **PASS** | Light `GitHub Backup` modal: `@kriscamilleri [Connected]`, loopback OAuth note, repo/branch/path, live `68% · uploading` progress bar |
| 9 | `09_addon_odoo_light.png` | 136.4 | **PASS** | Light `Odoo Integration` modal: 4 tabs, amber `API Key Expiring Soon (8 days)` banner, masked `••••••••` write-only API key (`Configured`) |
| 10 | `10_addon_odoo_dark.png` | 24.6 | **PASS** | Panino Web Dark `Odoo Integration` modal: `#77a0a5` teal active tab, `#2c2c2c` inset inputs, borderless red `Disconnect`, `#3f2b14`/`#ffbc5e` expiry warning |

### Gate 5 (`desktop/target/e2e-screenshots/gate5/`, `2660×1774` HiDPI on `Intel(R) Graphics (LNL) (Vulkan)`, seeded live local Panino backend on `:18085`) — `6/6 PASS`
| # | Screenshot | Mean Lum | Status | Verified Visual Elements |
|---|---|---:|---|---|
| 1 | `01_software_vulkan_diagnostic_light.png` | 125.7 | **PASS** | Light `Hardware Vulkan GPU Required` modal (`×`), `llvmpipe` Software (CPU) card, `Flatpak NVIDIA Driver Sync Required` (`flatpak update`), `PANINO_ALLOW_EMULATED_GPU=1`, pinned footer |
| 2 | `02_software_vulkan_diagnostic_dark.png` | 23.5 | **PASS** | Panino Web Dark `#242424` modal + `#77a0a5` teal primary CTA + amber warning box, explicit `flatpak update` & `PANINO_ALLOW_EMULATED_GPU=1` |
| 3 | `03_client_upgrade_notice_light.png` | 111.3 | **PASS** | Light `Update Panino Desktop` modal (`v3 -> v4`, `v0.1.0 -> 0.2.0`), server origin, release download URL, `Work Offline for Now` / `Download Latest Release` |
| 4 | `04_client_upgrade_notice_dark.png` | 19.9 | **PASS** | Panino Web Dark `Update Panino Desktop` modal with `#77a0a5` teal primary button & high-contrast schema metrics |
| 5 | `05_final_release_smoke_light.png` | 213.0 | **PASS** | Full 1:1 Panino Web Light 3-pane workspace: Navbar, SubMenuBar, Sidebar (`All Documents 3`), Stale ToC banner, Editor, Blitz Preview (accurate Blue/Emerald/Amber PNG, Sales Order table, JetBrains Mono code) |
| 6 | `06_final_release_smoke_dark.png` | 33.7 | **PASS** | Full 1:1 Panino Web Dark 3-pane workspace (`#151515`/`#1d1d1d`/`#2c2c2c` + `#77a0a5` teal CTA) with crisp Dark Blitz preview & zero channel swap |

## Open Items / Notes

- **Remaining host/hardware verification items (cannot run locally inside this Linux Intel host without Windows / `flatpak-builder` / `snapcraft` / NVIDIA GPU):**
  1. Push `desktop/` (`kriscamilleri/panino-desktop`) and `panino` (`feature/desktop-native-app`) to trigger the GitHub Actions `ubuntu-latest` + `windows-latest` MSVC CI matrix and confirm Windows MSVC static `cr-sqlite` build, `crsql_finalize()` NTFS file-deletion test, and `panino-desktop.exe` build.
  2. Physical Windows 10/11 install test of WiX v4 `.msi` and NSIS `.exe` (`panino://` protocol launch, `.md` "Open with", DirectX 11 + DirectWrite HiDPI rendering, WinCred storage).
  3. Physical Linux packaged install smoke of `sh.panino.Desktop.flatpak` (including NVIDIA host `org.freedesktop.Platform.GL.nvidia-*` check) and strict `core24` `.snap` (`gpu-2404`/`mesa-2404`, `password-manager-service`, `network-bind` loopback OAuth).
- **Local host environment notes:** Docker daemon is off (`DOCKER BLOCKED/OFF`); Node `v22.17.1` installed; `libxkbcommon-x11-dev` symlink was absent on the host (resolved locally via `/tmp/panino-xkb-shim` linking to `/usr/lib/x86_64-linux-gnu/libxkbcommon-x11.so.0`; CI installs `libxkbcommon-x11-dev`).
- **Non-blocking optional cleanup noted by `SA-Verifier`:** Prune 3 unused Cargo manifest deps (`anyhow`, `ashpd`, `dirs`) in `desktop/crates/panino-core/Cargo.toml` when convenient.


---

## Web UI 1:1 Parity Pass (2026-12-27)

### Summary of Visual & Architectural Upgrades
1. **Multi-Weight Static Typography (`panino-preview-blitz/src/fonts.rs`, `main.rs`):**
   - Replaced variable-font defaults (where GPUI rendered `SourceSans3-Regular.ttf` at its `ExtraLight 200` default instance) with **13 static TTF weights** (`Noto Sans` Regular/Italic/Bold/BoldItalic, `Source Sans 3` Regular/SemiBold/Bold, `Playfair Display` Regular/SemiBold/Bold, `JetBrains Mono` Regular/Medium/Bold).
   - Set root desktop chrome font to `Noto Sans` (matching Panino Web's Linux `ui-sans-serif, system-ui, sans-serif` screenshots 1:1), Markdown editor to `JetBrains Mono`, and Blitz Preview `h1`/`h2` to `Playfair Display` `font-weight: 700`.
2. **Native Bundled Lucide SVG Icons (`crates/panino-desktop/src/icons.rs`, `assets/icons/*.svg`):**
   - Extracted 68 Lucide outline SVGs directly from `frontend/node_modules/lucide-vue-next` and embedded them via `gpui::AssetSource` (`PaninoAssets` + `render_icon`).
3. **`BaseButton` Sizes, Hover States & Chrome (`settings/mod.rs`, `workspace/mod.rs`):**
   - Added `ButtonSize::{Sm, Md}`, `render_button_styled`, `render_icon_button`, `render_toolbar_button`, and `render_page_shell` with Light & Dark hover states matching `BaseButton.vue` and `main.css`.
   - Matched `Navbar.vue` (`View`, `Editor`, `Tools`, `Sync On` | `Dark`/`Light`, user name, `About`, `Logout`, `Collapse`) and collapsible `SubMenuBar.vue` (hidden when `None`, full multi-row `.pn-toolbar-button` Editor formatting strip when `SubmenuTab::Editor` is open).
4. **Unified Documents Sidebar, OverType Editor, Preview & Collab (`sidebar/mod.rs`, `editor/view.rs`, `collab_ui/view.rs`, `toc_ui/mod.rs`):**
   - Unified `Documents.vue` / `TreeItem.vue` tree (`My Notes` with inline nested folders, inline Documents, compact Web `TagChip`s, `Product & Engineering` Shared Space with member avatars, sticky bottom-right `PanelLeftClose`, and hidden tag bar when inactive).
   - Clean OverType-style monospace Markdown Editor (no line-number gutter, no duplicate inline toolbar, soft word wrapping, bold headings/`**bold**`, stats bar hidden by default).
   - Minimal Web `Live session [AL][GH] 0 unsaved changes  Save version  Leave` bar and single-row amber `The table of contents is out of date` + `Refresh` banner at the top of the Preview pane.
5. **Full-Page Managers & Web-Exact Modals (`spaces_ui/view.rs`, `templates_ui/mod.rs`, `image_manager/view.rs`, `import_export_ui/view.rs`, `addons_ui/github.rs`, `search_ui/mod.rs`):**
   - Converted `Spaces`, `Templates`, and `Images` to full-page `.pn-panel` + `.pn-table` views with `← Back` headers (no dark modal scrim); matched `Import Data` (`OptionCard` rows), `GitHub Backup` (3 stacked cards + 2×2 metadata grid), and `Search` + floating `PropertyPicker` dropdown card (`Property`, `Condition`, `Value`).

### Verification Results
- `cargo clippy --workspace --all-targets --offline -- -D warnings`: **0 warnings, 0 errors**.
- `cargo test --workspace --offline`: **266 passed, 0 failed** (`146` `panino-desktop` incl. `all_bundled_lucide_icons_load_valid_svg`, `87` `panino-core`, `15` `panino-preview-blitz`, `9` `crsql_*`, etc.).
- Layer 3 Vulkan/X11 capture (`tests/e2e/web_parity_scenario.json`, 1280×800 @ 2x Intel LNL Vulkan): **11/11 PASS**, visually inspected every PNG (`after_workspace_light`, `after_workspace_dark`, `after_collab_light`, `after_collab_dark`, `after_stale_toc_light`, `after_search_light`, `after_spaces_light`, `after_templates_light`, `after_images_light`, `after_import_light`, `after_github_light`).


### Integrated Client-Side Window Chrome (2026-12-27)
- Moved the top Panino navbar directly into the client-side window titlebar (`WindowDecorations::Client` + `TitlebarOptions { appears_transparent: true }` + `app_owns_titlebar_drag: true`) in `main.rs` and `workspace/mod.rs::render_integrated_titlebar`.
- Added center `WindowControlArea::Drag` spacer (with Linux `start_window_move`, double-click `zoom_window`, and right-click `show_window_menu`), integrated `[−] [□] [×]` controls (`WindowControlArea::{Min, Max, Close}` + Linux CSD click handlers, gated on `Decorations::Client` / Windows so tiling/SSD WMs never show duplicates), themed `1px` client frame border, and 8-edge `start_window_resize` hit handling.
- Kept full-page views (`Spaces`, `Templates`, `Images`) and modals mounted below the integrated titlebar so window controls and drag remain accessible at all times.
- Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (266 passed), and Layer 3 host-GPU screenshots (`integrated_light.png`, `integrated_dark.png`, `integrated_spaces.png`, `integrated_import.png` at `2560×1600`).


### Flatpak & Snap Packaging Hardening (2026-12-28)
- Upgraded Flatpak manifest ([sh.panino.Desktop.yml](file:///home/kris/Development/panino/.worktrees/desktop-native-app/desktop/packaging/flatpak/sh.panino.Desktop.yml)) from `org.freedesktop.Platform` `24.08` (whose `rust-stable` extension only ships Rust `1.89.0`, below our `1.93` MSRV) to **`25.08`** (whose `rust-stable` extension ships **Rust `1.101.0`**), added `skip:` exclusions (`target`, `build-flatpak`, `.flatpak-builder`, `flatpak-repo`, `.git`), and enforced offline `--locked` builds from `vendor/`.
- Added `cargo vendor --locked vendor` step before `flatpak-builder` in [release.yml](file:///home/kris/Development/panino/.worktrees/desktop-native-app/desktop/.github/workflows/release.yml) so CI Flatpak builds succeed with zero sandbox network access.
- Aligned [snapcraft.yaml](file:///home/kris/Development/panino/.worktrees/desktop-native-app/desktop/packaging/snap/snapcraft.yaml) Rust toolchain pin to `1.101.0` (`--bin panino-desktop`), added packaging build artifacts to `desktop/.gitignore`, and fixed `sh.panino.Desktop.desktop` categories to `Utility;TextEditor;` (`desktop-file-validate` now exits with 0 hints; `appstreamcli validate --no-net` passes).
- Fixed strict-Snap Wayland launch (`failed to connect to Wayland compositor at /run/user/<uid>/snap.panino-desktop/wayland-0: ENOENT`): added [panino-snap-launch.sh](file:///home/kris/Development/panino/.worktrees/desktop-native-app/desktop/packaging/snap/panino-snap-launch.sh) (`bin/panino-snap-launch` in `command-chain` after `bin/gpu-2404-wrapper`) to symlink the host Wayland socket (`$(dirname "$XDG_RUNTIME_DIR")/$WAYLAND_DISPLAY`) into Snap's private `XDG_RUNTIME_DIR` when `WAYLAND_DISPLAY` is relative. Verified inside the strict Snap sandbox (`Selected GPU adapter: "Intel(R) Graphics (LNL)" (Vulkan)`, `decision=HardwareAccelerated adapters=2`), rebuilt `panino-desktop_0.1.0_amd64.snap` (28 MB, `core24`, strict, zero bundled Mesa/`libvulkan`) via `ghcr.io/canonical/snapcraft:8_core24` in 6m24s, and audited `meta/snap.yaml` + `bin/panino-snap-launch` with `unsquashfs`.

### Full GPUI Live Interactivity & Persistent Storage Wiring (2026-12-28)
- Diagnosed unclickable UI on live launch: prior view helpers rendered pure `Div` trees without GPUI `.on_click` / `.on_mouse_down` / `.on_scroll` / `on_key_down` / `FocusHandle` bindings.
- Added thread-local render-scoped `ActionDispatcher`, `UiAction`, `FocusedInput`, `on_click_action`, and `on_mouse_down_action` in `crates/panino-desktop/src/protocol.rs` (preserving pure unit-test render signatures).
- Wired interactive mouse, keyboard, focus, scroll, and drag handlers across `main.rs`, `workspace/mod.rs`, `sidebar/mod.rs`, `dashboard/mod.rs`, `tags/mod.rs`, `search_ui/mod.rs`, `editor/view.rs`, `preview/view.rs`, `toc_ui/mod.rs`, `settings/*`, `styles_ui/view.rs`, and `addons_ui/mod.rs` — including live Markdown typing with inline caret & immediate CR-SQLite persistence, formatting toolbar actions, `Ctrl+K`/`Ctrl+F`/`Ctrl+N`/`Ctrl+S`/`Ctrl+B`/`Ctrl+I`/`Ctrl+Z`/`Ctrl+Y`/`Escape` shortcuts, Blitz preview checkbox/link/selection/scroll, floating Layout dropdown, draggable pane dividers, and persistent `$XDG_DATA_HOME/panino-desktop` storage outside `--e2e-scenario` runs.
- Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**267 passed, 0 failed**, including `gpui_interactive_mouse_clicks_dispatch_ui_actions` simulating real clicks via `cx.simulate_click`), and rebuilt `panino-desktop_0.1.0_amd64.snap` (28 MB, strict `core24`, zero bundled GPU libs).
- Upgraded all interactive text inputs, Quick Capture textarea, and live Markdown Editor to native `gpui-component` 1.1.0 widgets (`Input`/`InputState`, `Textarea`/`TextareaState`, `Editor`/`EditorState` wrapped in `gpui_component::Root` + `gpui_component::init` + `Theme::change`) via `NativeInputs` in `protocol.rs`, enabling full native mouse-drag text selection, double/triple-click selection, `Ctrl+A/C/X/V/Z/Y`, Shift+Arrow selection, blinking caret, password mask toggle, Tree-sitter Markdown highlighting, and IME. Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**268 passed, 0 failed**, including `gpui_native_sign_in_inputs_support_selection_and_editing`), and rebuilt `panino-desktop_0.1.0_amd64.snap` (32 MB, strict `core24`, zero bundled GPU libs) in 6m11s.
- Fixed sidebar tree expand/collapse (`FolderTreeState::visible_rows()` no longer gates `is_expanded` on child folders only, removed `contains_selected_doc` forced-open override, wired `My Notes` `ToggleMyNotesCollapsed` & Shared Space `ToggleSpaceExpanded`, and set `.folding(false)` on `EditorState` so YAML front matter isn't collapsed behind a fold chevron). Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**269 passed, 0 failed**, including `leaf_folders_and_my_notes_expand_and_collapse_cleanly`), and rebuilt `panino-desktop_0.1.0_amd64.snap` (32 MB, strict `core24`, zero bundled GPU libs) in 6m20s.
- Fixed Editor toolbar actions (`Bold`, `Italic`, `Strike`, `Quote`, `Bullet List`, `Numbered List`, `Task List`, `Link`, `Page Break`, `Table`, `Code`, `Image`, `Undo`, `Redo`, plus `Ctrl+B`/`Ctrl+I`) to read live text & active selection/caret directly from native `EditorState`, apply formatting in place via `apply_named_format_to_buffer` (including `FormatAction::Strikethrough` toggle-wrap and multiline `CodeBlock` detection), surgically patch only the minimal UTF-8 diff span (`minimal_utf8_edit_span`) so scroll position and Undo/Redo history are preserved, and restore the updated selection. Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**270 passed, 0 failed**, including `gpui_editor_toolbar_formats_selected_text_and_caret_in_place`), and rebuilt `panino-desktop_0.1.0_amd64.snap` (32 MB, strict `core24`, zero bundled GPU libs) in 6m9s.
- Applied low-complexity memory & binary-size optimizations: added `[profile.release]` (`opt-level = "s"`, `lto = "thin"`, `codegen-units = 1`, `strip = true`) in `desktop/Cargo.toml`, cleared `PreviewPaneState::latest_tiles` immediately after GPU tile upload (`sync_gpu_tiles`), and bounded `TileCache` to `MAX_CACHED_TILES = 8` with automatic stale-width/scale/revision eviction (`panino-preview-blitz/src/tiling.rs`). Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**271 passed, 0 failed**, including `tile_cache_evicts_stale_revisions_and_respects_max_capacity`), and rebuilt `panino-desktop_0.1.0_amd64.snap` in 4m50s: binary `105.9 MiB → 57.1 MiB` (−46%), Snap `32 MB → 22 MB` (−31%), mapped executable `57.2 MB → 42.6 MB` (−14.6 MB), idle RSS `165.1 MB → 153.0 MB` / PSS `126.4 MB → 114.1 MB` (−12 MB at idle, plus bounded HiDPI tile RAM during scrolling).
- Wired inline Shared Space documents (`SidebarSpaceDocument` + `UiAction::SelectSpaceDocument`) to real per-space CR-SQLite `DatabaseKey::Space(space_id)` documents (`space_documents` + `active_db_key` switching across `persist_active_document`, `select_space_document`, `select_document_by_id`, and `refresh_preview_sync`) so clicking any Shared Space document opens, highlights, edits, previews, and persists cleanly in its Space database. Verified with `cargo clippy --workspace --all-targets --offline -- -D warnings` (0 warnings), `cargo test --workspace --offline` (**271 passed**), and rebuilt `panino-desktop_0.1.0_amd64.snap` (22 MB, strict `core24`, zero bundled GPU libs) in 4m53s.
- **2026-12-28 — Multi-Agent Interactive Gap-Closing Pass (`1791eeb` → `e136971` → `39055bc` → `42c5fdd`):**
  - Froze complete `FocusedInput` & `UiAction` protocol skeleton (`1791eeb`), fanned out 4 parallel subagents (`SA-Core-CRUD-UI`, `SA-Wave3-Power-A`, `SA-Wave3-Power-B`, `SA-Wave4-Spaces-Addons`) across 21 disjoint view modules (`e136971`), eliminating every unwired button and static `render_input_box` call.
  - Wired exhaustive live runtime handlers in `main.rs` + `SyncRemoteClient` on `PaninoApiClient` (`39055bc`): Document/Folder context menus & inline rename, Pin/Duplicate/Trash/Restore/Empty Trash/Bulk Move/Tag, native `EditorState` Find-in-Doc & Image-from-File, persistent OS keyring session restore (`SavedSessionMeta` non-secret origin metadata only), real `SyncEngine::sync_database` + `?space=` routing + origin-mismatch `SecurityViolation` guard, native `rfd` Import/Export & PDF dialogs, loopback capability-gated `ExactHtmlPreviewServer`, Templates/Globals/ToC/Revisions/Conflicts/Spaces/Transfers/Add-ons live state, and `SingleInstanceGuard` + `.md`/`panino://` OS launch hooks.
  - Independent read-only **`SA-Verifier`** audit caught simultaneously visible `Entity<InputState>` aliasing in Styles/Globals/GitHub/Odoo modals and 9 toast-only modal buttons; remediated all findings (`42c5fdd`, expanding to 51 dedicated non-aliased `FocusedInput` variants and 12 typed `UiAction`s with zero `UiAction::ShowToast` view calls), re-audited to **`VERDICT: PASS`**.
  - Verification: `cargo clippy --workspace --all-targets --offline -- -D warnings` (**0 warnings**), `cargo test --workspace --offline` (**279 passed, 0 failed, 0 ignored**: `6 crsql_core`, `3 crsql_fractindex_core`, `88 panino-core`, `9 panino-crsqlite-sys`, `157 panino-desktop`, `16 panino-preview-blitz`), rebuilt `panino-desktop_0.1.0_amd64.snap` (**22 MB**, stripped binary 59.5 MiB, `ZERO_BUNDLED_GPU_LIBS_OK`).
- **2026-12-28 — Editor Submenu Parity & Bidirectional Scroll Sync Fix (`fcac53b`):**
  - Audited every item in the Editor submenu and resolved 6 live native-`EditorState` gaps:
    1. **Bidirectional Scroll Sync:** Synced startup `preview_state.scroll_sync_enabled` to `layout_store.snapshot().toggles.scroll_sync` (eliminating Default-layout badge vs button mismatch); observed native `EditorState::scroll_y_f64()` + `render_inner` fallback to drive `PreviewPaneState::sync_scroll_from_editor_viewport(...)` (`[data-source-line]` + smooth tail/boundary interpolation + Blitz tile re-rasterization); fixed `UiAction::PreviewScrollDelta` to call `PreviewPaneState::scroll_by_user(dy)` (rasterizing scrolled-into-view tiles) and sync Preview → Editor (`set_scroll_y_f64`) with non-sticky suppression to prevent echo loops; enabling **Scroll Sync** now immediately aligns Preview to Editor.
    2. **Find... / Next / Replace:** Enabled `.searchable(true).replaceable(true)` on `EditorState`, split `UiAction::EditorFindNext` (`next_search_match`) and `UiAction::EditorReplaceInDoc` (`open_search(true)`), and wired `EditorFindInDoc` to `open_search(false)`.
    3. **Live Stats (`Ln`, `Col`, `UTF-16`):** Observed native `EditorState::cursor()` and preserved live cursor offset across `InputEvent::Change` edits so the Stats bar updates continuously.
    4. **Native Typewriter Mode:** Wired `EditorToggleTypewriter` to `set_scroll_beyond_last_line(Some(24))` + `set_cursor_surrounding_lines(Some(100))` on `EditorState` (and reset to `None` when disabled).
  - Added exhaustive tests covering all 12 formatting actions at selection & caret, native `EditorState` Undo/Redo/Find/Next/Replace/Typewriter/Stats/ToC/Scroll Sync startup parity, and bidirectional Editor ↔ Blitz Preview scroll sync (`preview::tests::bidirectional_scroll_sync_updates_blitz_tiles_and_prevents_feedback_loops`, `workspace::tests::editor_toolbar_all_12_formatting_actions_apply_at_selection_and_caret`, `workspace::tests::gpui_editor_submenu_all_items_native_search_replace_undo_redo_typewriter_stats_toc_and_scroll_sync`).
  - Verification: `cargo clippy --workspace --all-targets --offline -- -D warnings` (**0 warnings**), `cargo test --workspace --offline` (**282 passed, 0 failed, 0 ignored**), rebuilt `panino-desktop_0.1.0_amd64.snap` (**22 MB**, `ZERO_BUNDLED_GPU_LIBS_OK`) in 5m0s.
