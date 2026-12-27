# Native iOS App (Panino for iOS) — Architecture & Wave Plan

> Local-first native iOS 26+ client for Panino built with SwiftUI, TextKit 2, statically linked CR-SQLite, and a versioned contract over `shared/`.
> Status: active (Wave 0 in progress)
> Created: 2026-12-24
> Last updated: 2026-12-24 — Wave 0 decisions locked (§2), contract manifest and submodule layout established
> Implementation: `shared/schemaManifest.js`, `shared/iosBridge.js`, `scripts/build-ios-contract.mjs`, `ios/` (`kriscamilleri/panino-ios` git submodule)

---

## 1) Summary

Panino is a local-first markdown document application whose synchronization wire protocol is CR-SQLite change-set replication (`POST /sync`) paired with COLLAB-00 WebSocket pokes and optional Yjs live sessions (`COLLAB-05`). Its mobile information architecture is already designed and validated in [`docs/specs/shipped/mobile-ui/panino-mobile-ui-spec.md`](../shipped/mobile-ui/panino-mobile-ui-spec.md).

This spec defines the architecture, repository contract, and phased delivery plan for a **native iOS 26+ (and iPadOS 26+) Panino app** with **full V1 feature parity excluding add-ons** (`ai`, `github`, `odoo`), shipping first to **TestFlight** and targeting a public **App Store** release.

---

## 2) Locked Wave 0 Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Distribution** | Short-term TestFlight, long-term App Store | Drives early planning for App Store Guideline 5.1.1(v) account deletion, Privacy Nutrition Labels, Universal Links, and clean signing. |
| **Deployment target** | **iOS 26+** (and iPadOS 26+) | Latest SwiftUI, Swift 6 concurrency, mature TextKit 2, Control Center widgets, and App Intents without legacy OS fallbacks. |
| **Server targeting** | Default to hosted Panino server, with optional custom server URL on sign-in / debug | Seamless hosted onboarding while preserving self-hosted and local-dev workflows. |
| **Sign-up & Turnstile** | Open the web sign-up flow in `ASWebAuthenticationSession` | Keeps Cloudflare Turnstile working unmodified without introducing a parallel native captcha verifier. |
| **V1 Feature Scope** | Full feature parity **excluding add-ons** (`ai`, `github`, `odoo`) | Covers personal & shared spaces, CR-SQLite sync, conflicts, Yjs live sessions, editor/typewriter/links/TOC, preview/styles/PDF, tags, templates, globals, revisions, advanced search, and import/export. |
| **Repository layout** | Separate GitHub repository `kriscamilleri/panino-ios`, mounted as a git submodule at `ios/` | Keeps Xcode/Swift history independent while pinning an exact tested revision from the parent repo. |
| **Architecture** | **Hybrid Native Core**: SwiftUI + TextKit 2 editor + statically linked CR-SQLite (`CRSQLite.xcframework`), reusing `shared/` pure JS via `JavaScriptCore` and rendering Preview in a local `WKWebView` | Delivers true native iOS feel where users experience it (cold start, scrolling, gestures, keyboard, editing, Share Sheet, Widgets) without duplicating 19 drift-prone domain modules or Markdown/CSS rendering. |
| **Local dev / CI** | Local Quickemu macOS Sequoia VM (`03-Create-macOS-virtual-machines`) + USB physical iPhone testing (`pymobiledevice3`) for immediate work; Apple Silicon office Mac & GitHub Actions `macos` runners / Xcode Cloud for fast builds, release signing, and Xcode 27+ compatibility | Unblocks development immediately while the office Mac is unavailable, with a clear path off Intel KVM before Xcode 27 drops Intel macOS. |

---

## 3) System Architecture

### 3.1 Layer Breakdown (`panino-ios`)

```text
┌──────────────────────────────────────────────────────────────────────┐
│  PaninoApp (SwiftUI, iOS 26+ / iPadOS 26+)                           │
│  NavigationSplitView • Home/Folders/Search • TextKit 2 Editor        │
│  WKWebView Preview (WKURLSchemeHandler) • Sheets • Share/Widgets     │
├──────────────────────────────────────────────────────────────────────┤
│  PaninoCore (Headless Swift Package — Linux & iOS testable)          │
│  • AuthSessionManager (Keychain JWT + pns_… refresh, 401 retry)      │
│  • DatabaseRegistry (actor-serialized user:<uuid> / space:<uuid>)    │
│  • SyncEngine (dual pull/push cursors, <v>.<seq> slicing, conflicts) │
│  • WebSocketClient (COLLAB-00 v1 subscribe/poke + COLLAB-05 Yjs)     │
│  • DocumentIndex & SearchService • ImageCache & UploadQueue          │
├──────────────────────────────────┬───────────────────────────────────┤
│  CRSQLite.xcframework (Static)   │  PaninoSharedJS (JavaScriptCore)  │
│  SQLite 3.53.x + Panino CR-SQLite│  panino-shared-bundle.js + yjs    │
│  (sqlite3_auto_extension)        │  (merge, markdown, front-matter,  │
│                                  │   search parser, links, TOC, CSS) │
└──────────────────────────────────┴───────────────────────────────────┘
```

### 3.2 Submodule Contract Boundary

`panino-ios` **must never import relative paths outside its repo root (`../shared/`)**. Standalone builds in Xcode Cloud and GitHub Actions must succeed from a checkout of `panino-ios` alone.

Instead, `panino` produces a deterministic, checksummed contract package via `scripts/build-ios-contract.mjs` into `ios/Sources/PaninoCore/Resources/PaninoShared/`:

| Artifact | Purpose |
|---|---|
| `schema-manifest.json` | Canonical CRR tables, client-local tables, indexes, `CONTENT_SCHEMA_VERSION`, `MINIMUM_CLIENT_SCHEMA_VERSION`, and `SPACE_ALLOWED_COLUMNS` (generated from `shared/schemaManifest.js`). |
| `client-bootstrap.sql` | Exact SQL statements to bootstrap a fresh personal or shared-space CR-SQLite database on iOS. |
| `panino-shared-bundle.js` | Zero-DOM ES2022 IIFE bundle exposing `globalThis.PaninoShared` for `JavaScriptCore` and `WKWebView`. |
| `panino-yjs-bundle.js` | Bundled `yjs` (matching `frontend/package.json` version `13.6.32`) for wire-identical `COLLAB-05` live sessions inside `JavaScriptCore`. |
| `fixtures/document.{md,html}` | Golden rendering fixture verified by iOS `XCTest` against `PaninoShared.markdownRender`. |
| `contract-manifest.json` | SHA-256 digests of every artifact, schema version, and source metadata; verified in CI via `node scripts/build-ios-contract.mjs --check`. |

`CRSQLite.xcframework` is built from the exact CR-SQLite fork + SQLite 3.53.x baseline matching `backend/api-service/native/crsqlite.so` and distributed as a versioned SwiftPM `.binaryTarget(url:checksum:)` release asset so large native binaries stay out of git history.

---

## 4) Non-Negotiable Sync & Platform Invariants

1. **Dual independent sync cursors** ([`docs/architecture/crsqlite-sync.md`](../../architecture/crsqlite-sync.md)):
   - `pullClock` (server `db_version` space) stored per `dbKey`, sent as `since`.
   - `pushCursor` (replica `db_version` space, `"<version>"` or `"<version>.<seq>"`) stored per `dbKey`, advanced only after server acknowledgement, uploading only `site_id = crsql_site_id()` up to committed `crsql_db_version()`.
2. **Actor-serialized database access:** Each `dbKey` owns one Swift `actor` wrapping its SQLite connection (equivalent to `runExclusive` in `frontend/src/utils/scopedRepository.js`), preventing nested transaction failures.
3. **Sync-bit safety & fail-closed merges:** Check `crsql_internal_sync_bit()` before maintenance/writes; close and invalidate the connection if a merge transaction fails.
4. **CRR migrations:** Any column added to an existing CRR must use `crsql_begin_alter` / `crsql_commit_alter`, matching `ensureNotesSchema`, `ensureImagesSchema`, and `ensureTagsSchema`.
5. **Space allowlist:** Outgoing changes for `space:<uuid>` databases are filtered through `SPACE_ALLOWED_COLUMNS` from `schema-manifest.json` before upload so disallowed columns are never sent or dropped silently past the cursor.
6. **App Extension process isolation:** Share Extensions and Widgets **never open CR-SQLite databases directly**. Share Extension writes append-only drop files (JSON/Markdown + attachments) into a shared App Group inbox directory; Widgets read a lightweight exported snapshot. Only the main app process opens CR-SQLite and ingests drops on foreground/background refresh.
7. **Offline media without token leaks:** Internal images (`/images/:id`, `/images/:id?space=<uuid>`) are fetched with `Authorization: Bearer <access-jwt>`, cached in `Application Support/PaninoImages/`, and served to `WKWebView` Preview via a custom `WKURLSchemeHandler` (`panino-img://`)—never placing tokens in persisted HTML or URLs.

---

## 5) Backend Prerequisites for iOS & App Store

Most backend endpoints already work unmodified for iOS. Three small additions are required before public App Store submission:

1. **In-app account deletion (`DELETE /me`)** — Required by App Store Guideline 5.1.1(v) because users can create accounts via the app. Must re-authenticate (current password), revoke all sessions/WebSockets, handle owned shared spaces safely (transfer or schedule deletion), and remove `_users.db` + personal content DB/uploads.
2. **Universal Links (`/.well-known/apple-app-site-association`)** — Serves Apple Team ID + Bundle ID paths for space invites (`/#/spaces/invite/...`), email verification (`/#/verify-email/...`), password reset, and `panino:doc/` deep links.
3. **Sign-up callback scheme (`panino://auth/signup-complete`)** — Optional redirect after web sign-up in `ASWebAuthenticationSession` so the sheet closes cleanly and lands the user back in the app (or falls back to normal login with their new credentials).

---

## 6) Delivery Waves (V1 Full Parity Excluding Add-ons)

### Wave 0 — Contracts, Tooling & Technical Gates
- **In `panino`:**
  - Add `shared/schemaManifest.js` + cross-layer parity tests (`shared/tests/schemaManifest.test.js`).
  - Add `shared/iosBridge.js` + `scripts/build-ios-contract.mjs` (build + `--check` mode).
  - Create `kriscamilleri/panino-ios` and mount as git submodule at `ios/`.
- **In `panino-ios`:**
  - Scaffold `Package.swift` (`PaninoCore`) + Xcode project (iOS 26+).
  - Build `CRSQLite.xcframework` (`ios-arm64` + `ios-arm64-simulator`) and pass an automated sync-parity test suite against a local Panino backend.
  - Validate TextKit 2 Markdown editor spike and `JavaScriptCore` bridge latency on physical iPhone.

### Wave 1 — `PaninoCore` (Headless Swift Package)
- Auth & Keychain sessions (`login`, `refresh`, `logout`, `logout-all`, `me`, `me/password`, `forgot-password`, `reset-password`, email verification, offline stay-signed-in).
- Multi-DB CR-SQLite engine (`user:<uuid>`, `space:<uuid>`), dual cursors, `note_sync_base`, 3-way merge, `note_conflicts` read-only lock.
- WebSocket client (COLLAB-00 v1 subscribe/unsubscribe, targeted pokes, revocation cleanup).
- In-memory `DocumentIndex` (first 16 KB tags & front matter) + Advanced Search engine (`tag:`, `prop:`, checklist/title/folder filters, recent searches).
- Offline image cache & upload queue.

### Wave 2 — Core Writing, Navigation & Preview (First TestFlight Build)
- Full mobile IA (`Home`, `Drawer`, `All Folders`, `Trash` + restore/empty, sort, grid/list, bulk multi-select, `Quick Capture`) + iPadOS `NavigationSplitView`.
- Native TextKit 2 editor: live Markdown syntax highlighting, formatting `KeyRow`, checklist toggling, per-document undo/redo, **Typewriter mode** (`typewriter.phone` / `typewriter.desktop`), camera/Photos/paste image upload, conflict banner & resolution sheet.
- Internal links (`[[` picker, `panino:doc/<uuid>[#slug]`, heading anchors) & Table of Contents (`<!-- panino:toc -->`, insert/update/options/stale notice).
- `WKWebView` Preview via `panino-shared-bundle.js` + `WKURLSchemeHandler` + front-matter & global variable substitution.
- Dark Mode, Settings, Terms of Service.

### Wave 3 — Power Features: Metadata, Styling, PDF, Revisions & Import/Export
- **Tags:** Multi-DB tag filter, tag chips, Tags Manager (palette colors, display names), editor tag suggestions.
- **Templates & Global Variables:** Create from template, Template Manager + confirmed starter seeding, Global Variables CRUD (`GLOBAL_DATE`, `GLOBAL_TIME`, custom globals).
- **Named Styles & PDF Export:** Preview styles, Print styles (`printStyleRules.js`), style presets & folder/template assignments, PDF export (`POST /render-pdf` with cover/header/footer & internal doc links) → native `QLPreviewController` / Share Sheet / AirPrint.
- **Image Manager:** Browse, inspect, delete uploaded images.
- **Revision History:** Personal & space-qualified list, diff/detail view, restore.
- **Import / Export:** JSON, ZIP, StackEdit, Markdown, SQLite via `UIDocumentPicker` & Share Sheet.

### Wave 4 — Shared Spaces & Live Collaborative Sessions (Yjs)
- **Shared Spaces:** Create, rename, delete, cancel deletion, members, invitations (create/resend/revoke/accept via Universal Link or verified-email inbox), ownership transfer, leave/remove locally, cross-DB copy/move transfers (`space_transfers` checkpoints + image rebinding).
- **Live Yjs Sessions (`COLLAB-05`):** `yjs@13.6.32` hosted in `JavaScriptCore`, bridged to `UITextView` character deltas and WebSocket `collab:*` envelopes (ordered `seq`, 500 KB batching, `resendPending` on reconnect), remote caret overlays via TextKit 2 `NSTextLayoutManager`, Collaborate sheet, and conflict hunk resolution.

### Wave 5 — Native iOS Integrations & App Store Submission
- Share Extension (App Group inbox handoff), Widgets, Control Center / Lock Screen quick capture, App Intents / Shortcuts, `CoreSpotlight` indexing, Universal Links, Haptics, Dynamic Type.
- Backend `DELETE /me` + AASA verification, Privacy Nutrition Labels, App Review demo credentials, TestFlight soak testing, App Store release.

---

## 7) Open Items for Next Waves

- Confirm hosted production base URL and Apple Team ID / Bundle Identifier (e.g., `com.panino.ios` or equivalent) before enabling Associated Domains and TestFlight upload.
- Pin exact CR-SQLite fork commit URL/SHA in `ios/scripts/build-crsqlite-xcframework.sh` during Wave 0 spike.
