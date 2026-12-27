# Native iOS App — Wave 0 Foundation & Quickemu Bootstrap

- Agent: Antigravity
- Started: 2026-12-24 17:45 +01:00
- Status: Complete (Wave 0 contract, spec, and private `kriscamilleri/panino-ios` submodule established; Quickemu macOS Sonoma VM running on host)

## Objective

Establish the architecture specification, single-source-of-truth schema & shared JS contract for Panino's native iOS 26+ app (`ios/` submodule), and bootstrap a local Quickemu macOS VM on Ubuntu 26.04.

## Progress

- Locked Wave 0 architectural decisions with the user (iOS 26+, hosted default + optional custom server URL, `ASWebAuthenticationSession` for Turnstile sign-up, full V1 feature parity excluding add-ons, `kriscamilleri/panino-ios` git submodule at `ios/`).
- Downloaded macOS Sonoma recovery image via `quickget macos sonoma` into `/home/kris/VMs/panino-macos` (newest macOS target shipped in Ubuntu 26.04's `quickemu 4.9.7`; can be upgraded in-place to Sequoia/Tahoe inside the VM for Xcode 26) and tuned `macos-sonoma.conf` (`disk_size="160G"`, `ram="12G"`, `cpu_cores="4"`).
- Authored the architecture and Wave 0–5 delivery specification in `docs/specs/active/ios-native-app.md`.
- Extracted the canonical replicated schema and space-sync allowlist into `shared/schemaManifest.js` with cross-layer parity tests against `backend/api-service/db.js`, `backend/api-service/sync.js`, and `frontend/src/utils/syncRegistry.js`.
- Built the zero-DOM `shared/iosBridge.js` entrypoint (including a minimal UTF-8 `TextEncoder`/`TextDecoder` shim for bare iOS `JavaScriptCore` `JSContext`) and `scripts/build-ios-contract.mjs` (`--check` verified).
- Verified `panino-shared-bundle.js` (378 KB) inside an isolated Node `vm.createContext({ console })` with no DOM/Node globals: golden fixture rendering (`document.md` -> `document.html`), UTF-8 roundtrip, and `mergeContent` all passed.

## Changes Made

- `docs/specs/active/ios-native-app.md` — Architecture spec, locked Wave 0 decisions, submodule contract boundary, CR-SQLite & App Extension invariants, backend App Store prerequisites, and Waves 0–5 roadmap.
- `shared/schemaManifest.js` — Canonical CRR tables (10), client-local sync tables (`note_sync_base`, `note_conflicts`), `SPACE_ALLOWED_COLUMNS` (7 space tables), `buildClientBootstrapSql()`, and `exportSchemaManifest()`.
- `shared/iosBridge.js` — Pure ES2022 `globalThis.PaninoShared` bridge for iOS `JavaScriptCore` / `WKWebView` with guarded UTF-8 `TextEncoder`/`TextDecoder` shims.
- `shared/package.json` — Added `./schema-manifest` and `./ios-bridge` exports.
- `shared/tests/schemaManifest.test.js` — Unit and cross-layer parity tests (backend `db.js`, backend `sync.js`, frontend `syncRegistry.js`, and golden fixture rendering via `iosBridge`).
- `scripts/build-ios-contract.mjs` — Deterministic contract builder and `--check` drift detector emitting `schema-manifest.json`, `client-bootstrap.sql`, `panino-shared-bundle.js`, optional `panino-yjs-bundle.js`, fixtures, and `contract-manifest.json`.
- `package.json` — Added `ios:contract` and `ios:contract:check` scripts.
- `eslint.config.mjs` — Added `ios/**` to ESLint ignores for the upcoming Swift submodule.

## Tests

- `npm run test:shared` — 14 files, 218 tests passed (including 7 new tests in `shared/tests/schemaManifest.test.js`).
- `node scripts/build-ios-contract.mjs` — emitted 6 artifacts to `shared/dist/ios-contract`.
- `node scripts/build-ios-contract.mjs --check` — verified 6/6 files match cleanly.
- `npm run lint` — passed with 0 errors and 0 warnings.
- Isolated `vm.createContext({ console })` check on `panino-shared-bundle.js` — golden fixture HTML byte-identical, UTF-8 roundtrip + `mergeContent` passed.

## Open Items / Notes

- `panino` is currently on `feature/persistent-sessions` with uncommitted changes from that feature; the Wave 0 iOS files were intentionally left uncommitted in `panino` (and `ios/` submodule staged at `be425b9`, with `ios` HEAD advanced to `52f5eb0`) so we did not mix them into `feature/persistent-sessions`.
- `kriscamilleri/panino-ios` (private) pushed through commit `ae65674`:
  - Published self-contained `CRSQLite.xcframework` (`crsqlite-8e321957`, SHA-256 `352044598faecdac74f1e42c881126676c95572bf4ef258e8bd7e00e8e0ae723`, slices: `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `aarch64-apple-darwin`; live C probe passed: `SQLite=3.42.0 db_version=0 sync_bit=0`).
  - Completed Wave 1 `PaninoCore` (`CRSQLiteDatabase`, `DatabaseRegistry`, `SyncEngine`, `PaninoAPIClient`, `TokenStorage`, `WebSocketClient`, `DocumentRepository`, `FolderRepository`, `TagRepository`, `DocumentIndex`, `SearchService`, `ImageCache`, `PaninoSharedJSRuntime`) and scaffolded Wave 2 `PaninoApp` (`App/project.yml` XcodeGen spec, SwiftUI `NavigationSplitView`, TextKit 2 `MarkdownTextView`, `WKWebView` + `WKURLSchemeHandler` preview, `ASWebAuthenticationSession` sign-up, Quick Capture, Conflict Resolution).
  - Published universal 5-target `CRSQLite.xcframework` (`ios-arm64`, `ios-arm64_x86_64-simulator`, `macos-arm64_x86_64`, run `51768261706`) and enabled `x86_64` iOS Simulator (`c445919`, CI run `51768913999` green).
  - Completed Wave 4 Live Yjs Collaboration (`COLLAB-05`, commit `6208a31`): bundled `yjs@13.6.32` (`panino-yjs-bundle.js`) with CSPRNG `SecRandomCopyBytes` + UTF-8 shims for bare `JavaScriptCore`, implemented `YjsDocumentEngine` + `CollabSessionController`, wired live session controls & conflict resolution into `AppContainer` + `DocumentDetailView`, and verified **28/28 XCTests passing in 1.15s** natively on the `x86_64` macOS Sequoia 15.8.5 VM (Xcode 26.3 `17C529`).
  - Completed independent adversarial code review (fixed Critical C1–C7, High H1–H10, key Medium items in `e37823e`, plus legacy production `LoginResponse.refreshToken: String?` compatibility and `SignInView` password visibility toggle in `a87bb1c`, **29/29 XCTests passing**).
  - Installed iOS 26.3.1 Universal Simulator runtime (`iPhone 17 Pro`), built and ran `Panino.app` + `PaninoUITests` (`PaninoEndToEndUITests`) end-to-end against an isolated local Node 24 Panino backend container (`panino-api-service:dev-ios` on `127.0.0.1:8010` / `http://10.0.2.2:8010` inside VM):
    - Fixed unsigned Simulator `errSecMissingEntitlement` (`-34018`) via `#if targetEnvironment(simulator)` fallback in `KeychainTokenStorage`.
    - Verified full native flow on `iPhone 17 Pro`: Sign-In -> Empty Documents (`ContentUnavailableView`) -> Quick Capture with YAML front matter + GFM checklist + `{{GLOBAL_DATE}}` -> Documents List (front-matter-stripped snippet) -> TextKit 2 Write Editor -> `WKWebView` Preview (asserted parsed H1 `"Panino Native iOS"` + `{{GLOBAL_DATE}}` expansion + clean task-list CSS) -> Sidebar (auto-indexed `#ios` / `#launch` tags + Shared Spaces capability + Library) -> Settings (`Last synced` timestamp).
    - Verified real bidirectional CR-SQLite persistence directly in the backend container's per-user SQLite DB (`notes` row synced with zero SQL errors + automatic `note_revisions` `auto` checkpoint captured).
  - **Published to Apple TestFlight (`0.1.0`, build `2`, commit `24ffb06`):**
    - Registered Explicit App ID `sh.panino.ios`, created App Store Connect App `Panino` (Apple ID `6852197098`, Team `RGPS727ZTK`), created non-destructive `iOS Distribution` cert + `Panino App Store` provisioning profile.
    - Added opaque 1024×1024 `AppIcon`, `PrivacyInfo.xcprivacy` (`UserDefaults` `CA92.1`), `ITSAppUsesNonExemptEncryption: false`, fixed App Store error `90626` (removed `"Siri"` from `AppIntent` description), archived & exported signed `arm64` `Panino.ipa` (`2.9 MB`).
    - Uploaded build `0.1.0 (2)` via `xcrun altool`: passed App Store Connect processing (**Status: `Ready to Test`**) and distributed via **`Internal Team`** TestFlight group (automatic distribution enabled).
    - **Build `0.1.0 (3)` (`f8078f3`):** Fixed real-hardware iPhone `@3x` photo compression (`UIGraphicsImageRendererFormat` `scale = 1.0`, `opaque = true`, `<=2048px` cap, guaranteed `<= 950 KB`) and added `LocalizedError` conformance to `PaninoAPIError`.
    - **Build `0.1.0 (4)` (`6a07ab5`):** Added persisted List + Card Documents navigation (`DocumentCardTile` with pastel tag pills & `preferredCompactColumn` detail push), reorderable Sidebar Tags/Folders section, Quick Capture as default create action (`square.and.pencil`) + New from Template (`doc.badge.plus` / `TemplatePickerSheet`), and horizontally scrollable `TouchCancelingScrollView` Editor toolbar with all Markdown tools + pinned Dismiss Keyboard button. All verified via `PaninoEndToEndUITests` on `iPhone 17 Pro` Simulator.
- Quickemu macOS Sequoia 15.8.5 VM running on host (`/home/kris/VMs/panino-macos/`) with passwordless SSH over `localhost:22220`, Xcode 26.3 Universal installed in `/Applications/Xcode.app`, `XcodeGen 2.49.1` at `~/bin/xcodegen`, and `iPhone 17 Pro` (iOS 26.3.1) Simulator booted and validated.
- **2026-12-25 — Build 0.1.0 (6) Search Overhaul & Web-Parity Style Presets:**
  - Diagnosed why Search returned no results on iOS 26: SwiftUI `.task(id:)` inside `NavigationSplitView`'s content column fired on initial appearance and stopped re-firing on subsequent query/filter changes. Replaced with an explicit debounced `Task` triggered by `.onChange(of: searchTaskKey)` in `App/Sources/Navigation/SearchView.swift`, added explicit multi-database keys (`personalDbKey` + joined spaces), refreshed missing `DocumentIndex` metadata, and exposed native iOS filter UI (`Titles Only`, `Checklists`, `Untagged`, `Tag`, `Folder`, `Property…` with all `shared/propertyFilter.js` operators, `Include Trash`, `Reset`, recent searches).
  - Expanded Style Presets to match Panino Web (`Sources/PaninoCore/StylePresetDefaults.swift`, `App/Sources/Library/StylePresetsViews.swift`, `AppContainer.swift`, `DocumentPreviewWebView.swift`, `DocumentDetailView.swift`, `PowerFeatureViews.swift`): Library Defaults (`markdownStyles` / `printStyles`), named Preview & Print/PDF presets with Google Fonts chip picker, collapsible element CSS editors (`Headings`, `Text & Lists`, `Code & Blocks`, `Tables`), full Print/PDF header/footer/margin/page-number/cover controls, Custom CSS, live `Styles | Preview` segmented preview, Folder Style Defaults, and per-Document YAML front-matter overrides (`preview-style` / `print-style`) applied to live Preview and PDF export.
  - Verified `swift test` (30/30 passing, including Search filter and Style Preset round-trip/inheritance unit tests) and `PaninoUITests/PaninoEndToEndUITests/testSearchAndStylePresets` passing on `iPhone 17 Pro` Simulator with screenshot audit (`uitest-shots-v8/`).
- **2026-12-25 — Builds 0.1.0 (7) & 0.1.0 (8) Polish + Submodule Docs:**
  - Added `ios/AGENTS.md` handbook and expanded `ios/README.md` with a Mermaid architecture diagram and Quickemu macOS VM configuration (`6a1cf74`).
  - **Build 7 (`ff5ffa5`):** Fixed opening a Document modifying `updated_at` and jumping to the top of the list (tracked `persistedTitle`/`persistedContent` in `DocumentDetailView.swift`, short-circuited no-op writes in `DocumentRepository.updateTitle`/`updateContent`, and added unit test coverage; 30/30 `swift test` passing).
  - **Build 8 (`e9dc4fd`):** Removed the active-document accent border from `DocumentCardTile` in `RootSplitView.swift` so only explicit multi-select outlines cards. Both builds archived, signed, and uploaded to TestFlight.
