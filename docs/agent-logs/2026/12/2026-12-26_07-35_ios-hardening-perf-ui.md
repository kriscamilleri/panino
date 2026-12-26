# Panino iOS Security Hardening, Performance & Modern iOS 26 UI

- **Agent:** Antigravity
- **Started:** 2026-12-26 07:19 CET
- **Status:** Complete (all unit & Simulator E2E tests passed; build `9` uploaded to TestFlight)
- **Spec:** [`docs/specs/shipped/ios-hardening-performance-ui.md`](../../../specs/shipped/ios-hardening-performance-ui.md), [`docs/specs/shipped/ios-polish-wave2.md`](../../../specs/shipped/ios-polish-wave2.md)

## Objective

Complete a full code review of the native iOS 26+ / iPadOS 26+ client (`ios/`), spec out the
verified security, performance, and modern UI/UX improvements, and implement Tracks 1–3 across
`PaninoCore` and `App`.

## Progress

1. Audited `ios/Sources/PaninoCore/`, `ios/App/Sources/`, `ios/App/project.yml`, and
   `ios/App/Resources/PrivacyInfo.xcprivacy` across Security, Performance, and Modern UI.
2. Authored [`docs/specs/shipped/ios-hardening-performance-ui.md`](../../../specs/shipped/ios-hardening-performance-ui.md).
3. Implemented Track 1 (Security Hardening): preview CSS/HTML & navigation lockdown, HTTPS
   custom server validation + server-origin token binding, iCloud backup exclusion + iOS file
   protection, full sign-out local data cleanup, Share Inbox user-scoping & path-traversal fix,
   mutating deep-link confirmation alerts, CoreSpotlight pruning & workspace authorization,
   incoming `/sync` manifest allowlist, no-cache `URLSession`, clipboard invite expiration,
   temp PDF cleanup, Yjs payload size cap, and `PrivacyInfo.xcprivacy` data types.
4. Implemented Track 2 (Performance): shared actor `PaninoSharedJSRuntime` with lazy context &
   pre-compiled JS bridge functions, incremental `DocumentIndex` updates, paragraph-scoped
   `MarkdownTextView` styling & lightweight Typewriter highlight updates, async/short-circuited
   `DocumentPreviewWebView`, background ImageIO photo compression & thumbnail downsampling,
   SQLite query indexes + `temp_store=MEMORY` + prepared-statement reuse, `ImageCache` memory
   layer + fetch coalescing + LRU eviction, batched imports & bulk actions, debounced live Yjs
   edits, and `PDFKitView` redraw guard.
5. Implemented Track 3 (Modern UI & iOS 26): Dark Mode preview color adaptation, global
   `sessionExpired` and `lastSyncError` banners, cold-launch loading state (no login flash),
   compact iPhone card re-tap fix, cursor-position link/image insertion, VoiceOver labels +
   44pt toolbar hit targets, native Find & Replace + iPadOS 26 `.commands` / hardware keyboard
   shortcuts, iOS 26 bottomBar multi-select & sheet detents, Reduce Motion & haptics.
6. Added [`SecurityAndPerformanceTests.swift`](../../../../ios/Tests/PaninoCoreTests/SecurityAndPerformanceTests.swift)
   and updated async `PaninoSharedJSRuntime` tests.
7. Completed remaining Core & UI polish pass: percent-encoded Space/Invitation path segments
   in `PaninoAPIClient`, batched `ImportExportService.importJSON` into a single transaction,
   replaced per-call `ISO8601DateFormatter()` allocations in repositories with
   `Date.now.ISO8601Format()`, added iPadOS `.navigationSplitViewColumnWidth`, moved JSON/Markdown
   import file I/O off `@MainActor`, cached `SearchView.recentSearches`, formatted ISO dates in
   Revisions & Spaces, added cancellable PDF export task on paper-size switch, and upgraded
   Google Font pills & image thumbnail corner styles.
8. Authored Wave 2 spec [`docs/specs/shipped/ios-polish-wave2.md`](../../../specs/shipped/ios-polish-wave2.md)
   and implemented all remaining iOS-side items: full path-segment encoding in `PaninoAPIClient`,
   WebSocket `Authorization` header, element CSS brace stripping, batched JSC metadata/search
   (`extractDocumentMetadataBatch` / `matchSearchQueryBatch`), decoded thumbnail `NSCache`,
   fast preset font extraction, iOS 26 `.glassEffect()` search bar (preserving UITest IDs),
   iPadOS `.inspector(isPresented:)`, 44pt pill targets, `@ScaledMetric` card grid, `.hoverEffect`,
   drag-and-drop to folders, automatic plural inflection, Quick Capture / Folder error surfacing,
   and `CURRENT_PROJECT_VERSION` bump to `9`.

## Changes Made

- `docs/specs/active/ios-hardening-performance-ui.md`
- `ios/Sources/PaninoCore/StylePresetDefaults.swift`
- `ios/Sources/PaninoCore/ServerConfiguration.swift`
- `ios/Sources/PaninoCore/AuthModels.swift`
- `ios/Sources/PaninoCore/ShareDropboxInbox.swift`
- `ios/Sources/PaninoCore/DeepLinkRouter.swift`
- `ios/Sources/PaninoCore/DatabaseRegistry.swift`
- `ios/Sources/PaninoCore/PaninoAPIClient.swift`
- `ios/Sources/PaninoCore/WebSocketClient.swift`
- `ios/Sources/PaninoCore/WebSocketProtocol.swift`
- `ios/Sources/PaninoCore/SyncEngine.swift`
- `ios/Sources/PaninoCore/CollabSessionManager.swift`
- `ios/Sources/PaninoCore/ImageCache.swift`
- `ios/Sources/PaninoCore/PaninoSharedJSRuntime.swift`
- `ios/Sources/PaninoCore/DocumentIndexAndSearch.swift`
- `ios/Sources/PaninoCore/CRSQLiteDatabase.swift`
- `ios/Sources/PaninoCore/ImportExportService.swift`
- `ios/App/Resources/PrivacyInfo.xcprivacy`
- `ios/App/Sources/PaninoApp.swift`
- `ios/App/Sources/AppContainer.swift`
- `ios/App/Sources/Auth/SignInView.swift`
- `ios/App/Sources/Preview/DocumentPreviewWebView.swift`
- `ios/App/Sources/Editor/MarkdownTextView.swift`
- `ios/App/Sources/Editor/DocumentDetailView.swift`
- `ios/App/Sources/Navigation/RootSplitView.swift`
- `ios/App/Sources/Navigation/SearchView.swift`
- `ios/App/Sources/Library/LibraryManagementViews.swift`
- `ios/App/Sources/Library/StylePresetsViews.swift`
- `ios/App/Sources/PowerFeatures/PowerFeatureViews.swift`
- `ios/App/Sources/Spaces/SpacesViews.swift`
- `ios/App/Sources/Integrations/SpotlightIndexer.swift`
- `ios/Tests/PaninoCoreTests/PaninoCoreTests.swift`
- `ios/Tests/PaninoCoreTests/Wave2And3PowerFeatureTests.swift`
- `ios/Tests/PaninoCoreTests/SecurityAndPerformanceTests.swift`

## Tests

- `swift test` on macOS VM (`kris@localhost:22220`): **39/39 tests passed** (`APIClientAndWebSocketTests`, `CRSQLiteSyncEngineTests`, `PaninoCoreTests`, `SecurityAndPerformanceTests` [9/9], `Wave1RepositoriesAndSearchTests`, `Wave2And3PowerFeatureTests`, `Wave3AndSpacesTests`, `Wave4CollabSessionTests`).
- `xcodebuild test -project Panino.xcodeproj -scheme Panino -destination "platform=iOS Simulator,name=iPhone 17 Pro" -only-testing:PaninoUITests`: **2/2 end-to-end UI tests passed** (`** TEST SUCCEEDED **`, iOS 26.2 Simulator).
- `xcodebuild archive -configuration Release -destination "generic/platform=iOS"` + `xcodebuild -exportArchive` (build `9`): succeeded and produced signed `Panino.ipa`; uploaded to TestFlight via `xcrun altool --upload-app`.

## Open Items / Notes

- Run `swift test` in `ios/` and `xcodegen generate && xcodebuild test ...` in `ios/App/` on macOS
  to verify all Swift 6 strict concurrency checks and new unit tests pass.
- Coordinate backend WebSocket auth migration (short-lived ticket or `Authorization` header)
  in a follow-up change to eliminate `?token=` query strings from WebSocket URLs.
