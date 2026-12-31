# Panino iOS — Wave 2 Hardening, Batch Performance & Modern iOS 26 UI Spec

> Follow-up spec completing the remaining items from the Panino iOS code review after `ios-hardening-performance-ui.md`.
> Status: shipped
> Created: 2026-12-26
> Shipped: 2026-12-26 (Panino iOS 0.1.0 build 9 on TestFlight)
> Last updated: 2026-12-26
> Implementation: `ios/Sources/PaninoCore/`, `ios/App/Sources/`, `ios/Tests/PaninoCoreTests/`, `ios/App/project.yml`

---

## 1) Scope

This spec covers every remaining item identified after Wave 1 (`docs/specs/active/ios-hardening-performance-ui.md`):

### A. Security
| ID | Item | Implementation |
|---|---|---|
| **S7** | Complete URL path-segment encoding in `PaninoAPIClient` | Encode `transferId`, `noteId`, `revisionId`, `userId`, `spaceId`, and `inviteId` with `Self.encodePathSegment(...)` across all remaining endpoints (`space-transfers/`, `notes/.../revisions/`, `members/`). |
| **S8** | WebSocket auth header on native clients | Send `Authorization: Bearer <token>` on the `URLRequest` passed to `URLSession.webSocketTask(with:)` in `PaninoWebSocketClient` (keeping query fallback only if required by server compatibility; server-side query removal remains a coordinated backend change). |
| **S9** | Preview CSS brace/expression hardening | Strip unbalanced `{`/`}` from per-element `elements[key]` CSS declarations in `StylePresetValues.buildPreviewCSS` so an element rule cannot close its selector block and inject arbitrary selectors. |

### B. Performance
| ID | Item | Implementation |
|---|---|---|
| **P9** | Batched JSC metadata extraction & search matching | Add `extractDocumentMetadataBatch(documents:)` and `matchSearchQueryBatch(query:defaultField:candidates:)` to `PaninoSharedJSRuntime` so `DocumentIndex.rebuild` and `SearchService.search` parse the search query once and cross the Swift↔JSC boundary once per batch instead of once per document. |
| **P10** | Cached decoded `UIImage` thumbnails | Add a bounded `NSCache<NSString, UIImage>` in `CachedImageThumbnail` so scrolling the Images library never re-decodes thumbnails already downsampled in memory. |
| **P11** | Avoid inline JSON parsing in `StylePresetsView.presetRow` | Compute preset metadata summary cleanly without re-running `JSONSerialization` unnecessarily on unrelated view updates (cache parsed summaries keyed by `preset.id + preset.updatedAt`). |

### C. Modern iOS 26 UI & Ergonomics
| ID | Item | Implementation |
|---|---|---|
| **U7** | Native `.searchable` & iOS 26 Liquid Glass in `SearchView` | Replace the custom flat search bar in `SearchView` with native `.searchable(text:placement:prompt:)` (automatic iOS 26 Liquid Glass chrome) and adopt `.glassEffect()` / `GlassEffectContainer` for floating filter controls where appropriate. |
| **U8** | iPadOS `.inspector(isPresented:)` for Document tools | On regular horizontal size class (iPadOS), present Document tools (Table of Contents, Document Styles, Typewriter Mode) inside a non-blocking `.inspector(isPresented:)` side panel while keeping `.sheet` with `.presentationDetents([.medium, .large])` on compact iPhone. |
| **U9** | Full 44×44pt accessibility touch targets & `@ScaledMetric` cards | Raise filter chips, removable pills, and Google Font pills to `minHeight: 44`; use `@ScaledMetric` + `dynamicTypeSize.isAccessibilitySize` in `DocumentListColumn` card grid (`minCardWidth` / `minCardHeight`). |
| **U10** | Surface errors on all user mutations (no silent `try?`) | Replace silent `try?` in `QuickCaptureSheet`, `TemplatesView`, `GlobalVariablesView`, and New Folder creation with visible error alerts/banners. |
| **U11** | iPad pointer `.hoverEffect()`, drag-and-drop & plural inflection | Add `.hoverEffect(.highlight)` on cards and custom pill buttons; add `.draggable(doc.id)` on document rows/cards and `.dropDestination(for: String.self)` on sidebar folders to move Documents via drag-and-drop; replace manual English plural ternary expressions with SwiftUI automatic grammar inflection (`"^[\(count) Document](inflect: true)"`). |
| **U12** | Bump TestFlight build version | Bump `CURRENT_PROJECT_VERSION` in `ios/App/project.yml` from `8` to `9` prior to archive & TestFlight export. |

---

## 2) Verification & Release Plan

1. Add unit tests in `ios/Tests/PaninoCoreTests/SecurityAndPerformanceTests.swift` covering batched JSC metadata extraction, batched JSC search matching, element CSS brace-breakout sanitization, and remaining `PaninoAPIClient` path-segment encoding.
2. Sync `ios/` to macOS build host, run `swift test`, regenerate `Panino.xcodeproj` with `xcodegen generate`, and run `xcodebuild test` on the iOS 26 Simulator (`PaninoUITests`).
3. Once all unit and Simulator UI tests pass, archive Release (`xcodebuild archive`) and export (`xcodebuild -exportArchive`), then upload to TestFlight.
