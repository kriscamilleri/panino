# Panino iOS — Security Hardening, Performance & Modern iOS 26 UI Spec

> Hardening, performance optimization, and iOS 26 / iPadOS 26 UX polish for `panino-ios` (`ios/`).
> Status: shipped
> Created: 2026-12-26
> Shipped: 2026-12-26 (Panino iOS 0.1.0 build 9 on TestFlight)
> Last updated: 2026-12-26
> Implementation: `ios/Sources/PaninoCore/`, `ios/App/Sources/`, `ios/Tests/PaninoCoreTests/`, `ios/App/Resources/PrivacyInfo.xcprivacy`

---

## 1) Summary & Goals

Following a full code review of `panino-ios` (~14.5k LOC across `PaninoCore` and `App`), this spec defines three concrete tracks of work to bring the native iOS 26+ / iPadOS 26+ client to App Store production quality:

1. **Track 1 — Security Hardening:** Lock down `WKWebView` preview HTML/CSS & navigation, protect local databases/caches from iCloud backup & lock-screen access, prevent cross-account data leakage on sign-out, bind tokens to server origins, require HTTPS for custom servers, confirm mutating deep links, and allowlist incoming `/sync` changes.
2. **Track 2 — Performance Optimizations:** Share a single actor-based `PaninoSharedJSRuntime` with pre-compiled JS functions, eliminate full-document keystroke/selection re-styling in `MarkdownTextView`, move preview rendering & photo compression off `@MainActor`, switch `reloadWorkspace` to incremental indexing, add SQLite indexes & batch transactions, and add memory caching + LRU eviction to `ImageCache`.
3. **Track 3 — Modern UI & iOS 26 UX Polish:** Fix Dark Mode preview readability, surface `sessionExpired` and sync errors globally, eliminate the cold-launch login flash, fix compact card re-tap navigation and cursor-position insertion, close VoiceOver & 44pt touch-target gaps, enable native Find & Replace + iPadOS 26 `.commands`/shortcuts, adopt iOS 26 presentation & toolbar patterns, and respect Reduce Motion.

---

## 2) Track 1 — Security Hardening

| ID | Area | Requirement | Primary Files |
|---|---|---|---|
| **S1** | Preview CSS/HTML breakout | Strip/reject `</style`, `<`, `>`, `@import`, and external `url(...)` in `StylePresetValues.buildPreviewCSS()` and sanitize `googleFontFamily`. Restrict `WKWebView` preview navigation in `decidePolicyFor` so `.allow` is returned **only** for `navigationType == .other && url?.absoluteString == "about:blank"`. Strip `<meta>`, `<base>`, `<form>`, `<style>`, `<link>`, `<svg>`, and unquoted `on*=`/`javascript:` attributes in `sanitizeAndRewrite`. | `StylePresetDefaults.swift`, `DocumentPreviewWebView.swift` |
| **S2** | Custom server TLS & token binding | Require `https://` for custom servers in `SignInView` / `ServerConfiguration` (allow `http://` only for loopback `localhost`/`127.0.0.1`/`::1`), validate non-empty `host`. Store `serverBaseURL` with `AuthTokens` (optional for backward compatibility) and clear tokens whenever `serverConfiguration` changes; only persist `serverConfiguration` in `signIn` after login succeeds. | `ServerConfiguration.swift`, `AuthModels.swift`, `SignInView.swift`, `AppContainer.swift` |
| **S3** | File protection & backup exclusion | Set `URLResourceValues.isExcludedFromBackup = true` and `FileProtectionType.completeUntilFirstUserAuthentication` on `PaninoDatabases/`, `PaninoImages/`, and `ShareInbox/`. Pass `SQLITE_OPEN_FILEPROTECTION_COMPLETEUNTILFIRSTUSERAUTHENTICATION` when opening disk-backed SQLite files on iOS. | `DatabaseRegistry.swift`, `CRSQLiteDatabase.swift`, `ImageCache.swift`, `ShareDropboxInbox.swift` |
| **S4** | Sign-out cleanup & Share Inbox isolation | On `signOut()`, delete all local DBs belonging to the signing-out account (`removeAllAccountDatabases()`), clear `UserDefaultsSyncStateStore`, clear `URLCache.shared`, purge `ShareDropboxInbox`, and clean up temporary exported PDFs. Scope `SharedCaptureItem` with optional `userId` and fix `ShareDropboxInbox.drain` to delete the enumerated file URL rather than reconstructing paths from `item.id` (plus validate `item.id` in `enqueue`). | `AppContainer.swift`, `DatabaseRegistry.swift`, `ShareDropboxInbox.swift` |
| **S5** | Deep link confirmation & Spotlight pruning | Require explicit user confirmation via `pendingDeepLink` alert/sheet before accepting `panino://space-invite` or `panino://verify-email`. Validate `http`/`https` deep link host against `serverConfiguration.baseURL.host`. Prune deleted/trashed docs from CoreSpotlight (`removeDocument` / `removeDomain`), and validate `parsed.dbKey` against `personalDbKey` / `spaces` in `handleSpotlightIdentifier`. | `AppContainer.swift`, `DeepLinkRouter.swift`, `SpotlightIndexer.swift`, `RootSplitView.swift` |
| **S6** | Sync allowlist, HTTP/WS hygiene & Privacy Manifest | Filter incoming `/sync` changes against `SchemaManifest` (`crrTables` / `isAllowedInSpace`) before `applyRemoteChanges`. Use a dedicated `URLSessionConfiguration` with `urlCache = nil`, `httpCookieStorage = nil`, `httpShouldSetCookies = false` for `PaninoAPIClient`, `ImageCache`, and `PaninoWebSocketClient`. Percent-encode URL path params and strip CR/LF from `mimeType` in `uploadImage`. Cap incoming Yjs payload size (e.g., 4 MB). Copy space invite URLs with `.localOnly: true` and 5-minute expiration. Populate `NSPrivacyCollectedDataTypes` in `PrivacyInfo.xcprivacy`. | `SyncEngine.swift`, `PaninoAPIClient.swift`, `ImageCache.swift`, `WebSocketClient.swift`, `CollabSessionManager.swift`, `SpacesViews.swift`, `PrivacyInfo.xcprivacy` |

---

## 3) Track 2 — Performance Optimizations

| ID | Area | Requirement | Primary Files |
|---|---|---|---|
| **P1** | Shared actor `PaninoSharedJSRuntime` | Convert `PaninoSharedJSRuntime` to an `actor` (thread-safe, Swift 6 Sendable), pre-compile and cache all JS bridge `JSValue` functions once in `init`, and share a single lazily initialized instance across `AppContainer`, `SyncEngine`, `DocumentIndex`, and `SearchService` (eliminating 3 redundant JSC VMs and synchronous cold-launch init). | `PaninoSharedJSRuntime.swift`, `AppContainer.swift`, `SyncEngine.swift`, `DocumentIndexAndSearch.swift` |
| **P2** | Incremental `DocumentIndex` & faster search | Use `index.ensure(dbKey:)` instead of unconditional `rebuild` in `reloadWorkspace()` and `SearchView.loadAvailableProperties()`; refresh individual documents via `refreshDocument(dbKey:noteId:content:)` without re-reading from SQLite. Push `folder_id` / trash filtering into SQL in `SearchService.search` and fetch all index entries for a `dbKey` in a single actor call. | `DocumentIndexAndSearch.swift`, `AppContainer.swift`, `SearchView.swift` |
| **P3** | Paragraph-scoped `MarkdownTextView` styling | Scope `textViewDidChange` styling to the edited paragraph(s) instead of resetting `fullRange` on every keystroke. In `textViewDidChangeSelection`, update only focus/line `.foregroundColor`/`.backgroundColor` ranges rather than running all 7 regex passes. Cache derived `UIFont`s and invalidate on Dynamic Type change. | `MarkdownTextView.swift` |
| **P4** | Preview short-circuit & static regexes | Hoist `sanitizeAndRewrite` regexes to `private static let`. Short-circuit `DocumentPreviewWebView.updateUIView` using a lightweight input fingerprint (`markdown`, `globals`, `customPreviewCSS`, `colorScheme`) before invoking `PaninoSharedJSRuntime`. Perform async JS rendering off `@MainActor` via a cancellable task in `Coordinator`. | `DocumentPreviewWebView.swift`, `DocumentDetailView.swift` |
| **P5** | Background image compression & thumbnail downsampling | Move `compressImageUnderLimit` to `Task.detached(priority: .userInitiated)` using `CGImageSourceCreateThumbnailAtIndex` + binary search on JPEG quality. Downsample `CachedImageThumbnail` off `@MainActor` with ImageIO and cache in a bounded `NSCache`. | `DocumentDetailView.swift`, `LibraryManagementViews.swift` |
| **P6** | SQLite indexes, pragmas & batching | Add `PRAGMA temp_store = MEMORY;` and `PRAGMA cache_size = -8000;` on disk DBs; resolve column names once per query in `querySync`; reuse a prepared statement in `applyRemoteChanges`. Add batch `deleteDocuments` / `moveDocuments` in `AppContainer` and single-transaction batching in `ImportExportService`. | `CRSQLiteDatabase.swift`, `ImportExportService.swift`, `AppContainer.swift`, `RootSplitView.swift`, `LibraryManagementViews.swift` |
| **P7** | `ImageCache` memory layer, LRU & coalescing | Move `ImageCache` storage to `.cachesDirectory` (excluded from backup), add bounded `NSCache`, coalesce concurrent fetches per `(dbKey, imageId)`, enforce disk byte cap with LRU eviction, and remove cached file on image delete. | `ImageCache.swift`, `AppContainer.swift`, `LibraryManagementViews.swift` |
| **P8** | Row render hygiene & collab/PDF fixes | Hoist `ISO8601DateFormatter`s to static/shared value-type `ISO8601FormatStyle`, truncate snippet input before normalization, build `[String: PaninoTag]` / `[String: PaninoStylePreset]` lookup maps, derive `globalVariablesMap` in memory from `loadedGlobals`, avoid re-parsing `PDFDocument` on unchanged `PDFKitView.updateUIView`, debounce/coalesce Yjs live edits (60ms), and add reconnect jitter to `WebSocketProtocol`. | `RootSplitView.swift`, `StylePresetsViews.swift`, `PowerFeatureViews.swift`, `CollabSessionManager.swift`, `WebSocketProtocol.swift`, `AppContainer.swift` |

---

## 4) Track 3 — Modern UI & iOS 26 UX Polish

| ID | Area | Requirement | Primary Files |
|---|---|---|---|
| **U1** | Dark Mode preview readability | Emit Dark Mode-aware CSS rules in `DocumentPreviewWebView` / `StylePresetDefaults` (using `@media (prefers-color-scheme: dark)` or dark-mode color tokens when preset colors match light defaults) so headings, code blocks, and table headers remain high-contrast in Dark Mode. Remove `maximum-scale=1.0` and use `-apple-system-body` for Dynamic Type support. | `DocumentPreviewWebView.swift`, `StylePresetDefaults.swift` |
| **U2** | Session expired & sync error banners + no login flash | Add `isRestoringSession` to `AppContainer` so `PaninoApp` shows a clean launch state instead of flashing `SignInView`. Surface non-blocking banners in `RootSplitView` for `sessionExpired` (with "Sign In Again") and `lastSyncError` (with Retry/Dismiss). | `PaninoApp.swift`, `AppContainer.swift`, `RootSplitView.swift` |
| **U3** | Card re-tap fix & cursor-position insertion | Set `preferredCompactColumn = .detail` directly in card tap handler so re-tapping the previously opened card always pushes detail on compact iPhone. Insert picked Document links and uploaded images at the active cursor position in `MarkdownTextView` (falling back to append when not focused). | `RootSplitView.swift`, `DocumentDetailView.swift`, `MarkdownTextView.swift` |
| **U4** | Accessibility: VoiceOver & 44pt targets | Add `.accessibilityLabel` to all icon-only toolbar/menu/pill controls, `.accessibilityAddTraits(.isSelected)` on active filter/font pills and multi-selected cards, `.accessibilityHidden(true)` on decorative color dots, and ensure 44×44pt minimum hit areas across sidebar controls, filter pills, and the keyboard accessory toolbar. | `RootSplitView.swift`, `SearchView.swift`, `DocumentDetailView.swift`, `MarkdownTextView.swift`, `StylePresetsViews.swift`, `PowerFeatureViews.swift`, `SpacesViews.swift` |
| **U5** | iPadOS 26 Menu Bar, keyboard shortcuts & Find/Replace | Add `.commands` in `PaninoApp` (`⌘N` New Document, `⇧⌘N` New from Template, `⌘F` Search, `⌘R` Sync, `⇧⌘P` Toggle Preview, `⌘E` Export PDF). Enable `textView.isFindInteractionEnabled = true` and add `⌘B`, `⌘I`, `⌘K` key commands + Undo/Redo enabled state in `MarkdownTextView`. Add `.submitLabel(.next)` on title `TextField`. | `PaninoApp.swift`, `MarkdownTextView.swift`, `DocumentDetailView.swift` |
| **U6** | iOS 26 presentation, ergonomics & polish | Use `ToolbarItemGroup(placement: .bottomBar)` for multi-select actions, `.presentationDetents([.medium, .large])` + `.presentationDragIndicator(.visible)` on utility sheets, `.contextMenu` on list rows, `.scrollDismissesKeyboard(.interactively)` on forms, `.sensoryFeedback` on key actions, `@Environment(\.accessibilityReduceMotion)` checks, formatted dates in Revisions/Spaces, and remove fixed `.frame(width: 170)` on the Write/Preview picker. Surface errors instead of silent `try?` on user actions. | `RootSplitView.swift`, `DocumentDetailView.swift`, `SearchView.swift`, `LibraryManagementViews.swift`, `StylePresetsViews.swift`, `PowerFeatureViews.swift`, `SpacesViews.swift`, `SignInView.swift` |

---

## 5) Verification Plan

- **Unit tests (`ios/Tests/PaninoCoreTests/`):** Add focused unit tests covering CSS breakout sanitization, server URL validation & token binding, `ShareDropboxInbox` user scoping & path-traversal protection, incoming `/sync` manifest allowlisting, shared actor `PaninoSharedJSRuntime` concurrency, incremental `DocumentIndex` updates, and `ImageCache` coalescing/eviction.
- **macOS build & test verification:** Run `swift test` and `xcodebuild test` on macOS (or Quickemu macOS VM) once synced; Linux host cannot compile Apple-only `JavaScriptCore`/`UIKit`/`SwiftUI` targets natively.
