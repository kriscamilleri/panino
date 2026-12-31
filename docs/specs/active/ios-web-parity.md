# Panino iOS — Full Web Parity & Platform Release Spec

> Comprehensive specification to bring the native iOS 26+ / iPadOS 26+ client (`panino-ios`, mounted at `ios/`) to full feature parity with Panino Web — including all server-backed Add-ons (`ai`, `github`, `odoo`) — plus the remaining native iOS extensions and App Store release prerequisites.
>
> Status: active (implementation in progress — Phases A–F)
> Created: 2026-12-26
> Last updated: 2026-12-26
> Baseline: Panino iOS `0.1.0` build `9` (post [`ios-native-app.md`](../active/ios-native-app.md), [`ios-hardening-performance-ui.md`](../shipped/ios-hardening-performance-ui.md), and [`ios-polish-wave2.md`](../shipped/ios-polish-wave2.md))
> Related specs: [`ios-native-app.md`](../active/ios-native-app.md), [`addon-folders.md`](../shipped/addon-folders.md), [`ai-integration.md`](../shipped/ai-integration.md), [`github-integration.md`](../shipped/github-integration.md), [`odoo-integration.md`](../shipped/odoo-integration.md), [`odoo-overview.md`](../shipped/odoo-overview.md), [`odoo-sales-order-blocks.md`](../shipped/odoo-sales-order-blocks.md)

---

## 1) Summary & Scope

Panino iOS build 9 already ships a local-first CR-SQLite core, Shared Spaces, live Yjs collaboration, advanced search with front-matter property filters, tag styling, Preview & Print/PDF style presets, Typewriter mode, basic revisions, PDFKit export, CoreSpotlight indexing, and App Intents.

This spec closes **every remaining gap** between Panino iOS and Panino Web (assuming the app is connected to a Panino server, while retaining local-first editing and graceful offline degradation), organized into six independently shippable phases:

| Phase | Focus | Primary Outcome |
|---|---|---|
| **A** | Organization, Templates, Globals & Settings | Full folder tree CRUD, custom template editor, global variable editing, incremental Quick Capture, multi-tag sidebar filter, and full Settings/Profile parity |
| **B** | Editor, Preview, Links, ToC, PDF & Dictation | iPad split-pane + Scroll Sync, interactive Preview checkboxes, `[[` & tag autocomplete, Image Library/Camera/Paste insertion, ToC options & stale notice, stats/info/page breaks, PDF internal links, and in-app voice dictation |
| **C** | Diffs, Conflicts, Revisions, Images & Collab | Per-hunk 3-way conflict resolution with visual Diff, Revision Compare & Save Version, full Image Manager (search/sort/stats/usage/pagination/bulk delete), live Yjs remote carets & avatars, and Space Transfer recovery + folder picker |
| **D** | Full Import & Export | Markdown `.zip` (with images/settings) and StackEdit JSON export; `.zip`, folder/directory, Document-with-linked-images, and StackEdit JSON import |
| **E** | Server-Backed Add-ons (`ai`, `github`, `odoo`) | Modular native Add-ons framework (`GET /addons`, `PUT /addons/:id/enabled`) and complete UI/API parity for AI Agents, GitHub Backup, and Odoo |
| **F** | Native iOS Extensions & App Store Prerequisites | Backend `DELETE /me` + in-app account deletion, Universal Links (`apple-app-site-association`), Share Extension, and WidgetKit / Control Center widgets |

---

## 2) Architectural Constraints & Invariants

All phases must uphold the invariants established in [`ios/AGENTS.md`](../../../ios/AGENTS.md) and [`ios-native-app.md`](../active/ios-native-app.md):

1. **Standalone submodule contract:** `ios/` must never import `../shared/` directly. Any newly exposed JS helpers (conflict hunk planning, ToC options, PDF document-link mode, Odoo Knowledge article HTML / sales order block formatting) are bundled via `npm run ios:contract` and verified with `npm run ios:contract:check`.
2. **Explicit `DatabaseKey` everywhere:** Every repository, cache, search, transfer, and add-on call takes an explicit canonical `DatabaseKey` (`.personal(UUID)` → `user:<uuid>` or `.space(UUID)` → `space:<uuid>`).
3. **Zero-JS sandboxed Preview:** `DocumentPreviewWebView` keeps `allowsContentJavaScript = false`, strict CSP, and `panino-img://` Bearer-cached images. Interactive Preview features (such as tapping task checkboxes in Phase B2) must never re-enable arbitrary content JavaScript.
4. **Offline-first degradation:** Server-only capabilities (Revisions, Image Manager, PDF export, Space Transfers, Add-ons) stay clearly gated with actionable offline states instead of crashing or losing local edits. Local CR-SQLite writes remain transactional and parameterized.
5. **Add-on isolation:** Mirror Web's `addon-folders.md` boundaries in Swift:
   - Core add-on state (`AddonsRepository` / `AddonsState`) lives in `Sources/PaninoCore/Addons/AddonsState.swift`.
   - Each add-on (`AI`, `GitHub`, `Odoo`) lives in its own folder under `Sources/PaninoCore/Addons/<Name>/` and `App/Sources/Addons/<Name>/`.
   - Every add-on entry point renders strictly when `container.isAddonActive("<id>")` is true.
6. **App Extension isolation:** Share Extensions and Widgets must never open CR-SQLite databases directly; they communicate exclusively through the App Group container (`ShareDropboxInbox` for writes, lightweight JSON snapshots for Widget reads).

---

## 3) Detailed Phase Specifications

### Phase A — Organization, Templates, Global Variables & Settings Parity

#### A1. Hierarchical Folders & Duplication
`FolderRepository` (`ios/Sources/PaninoCore/FolderRepository.swift`) already supports `create(parentId:)`, `rename`, `move` (with cycle detection), and `delete`, but `RootSplitView` currently renders a flat list with only top-level creation.

- **PaninoCore:**
  - Add `DocumentRepository.duplicate(dbKey:id:userId:)` (clones title `"<Title> Copy"`, content, `folderId`, `pinned = false`, new UUID + ISO timestamps).
  - Add `FolderRepository.duplicateSubtree(dbKey:id:userId:)` (deep-copies folder subtree and Documents within one transaction, preserving relative hierarchy).
  - Add pure tree builder helper (`FolderTreeNode`) computing nested children and ancestor paths (excluding the Trash subtree).
- **App UI (`RootSplitView.swift`, `LibraryManagementViews.swift`):**
  - Replace the flat `ForEach(container.visibleFolders)` in the sidebar with recursive `OutlineGroup` / `DisclosureGroup` rendering nested folders, preserving `.dropDestination(for: String.self)` on every folder row (plus dropping onto `"All Documents"` to move to root).
  - Add `.contextMenu` and swipe actions on every folder row: **New Document Here**, **New Subfolder**, **Rename**, **Move Folder** (folder picker excluding self & descendants), **Folder Styles**, **Duplicate**, and **Delete** (confirmation dialog explaining Documents move to root / Trash behavior matching Web).
  - Add **Duplicate** to Document row/card `.contextMenu` and Document actions menu.
  - Update `MoveToFolderSheet` to display indented folder hierarchy paths so nested folders with duplicate names are distinguishable.

#### A2. Full Custom Template Manager
Match [`frontend/src/pages/TemplateManagerPage.vue`](../../../frontend/src/pages/TemplateManagerPage.vue).

- **PaninoCore (`TemplateAndGlobalRepositories.swift`, `StylePresetDefaults.swift`):**
  - Verify `TemplateRepository.upsert(...)` supports full create/update (`name`, `content`, `titlePattern`, `defaultFolderId`) and add `duplicate(dbKey:id:)`.
  - Support reading/writing template style assignments in `style_assignments` (`target_type = 'template'`, `target_id = template.id`, `kind = 'preview' | 'print'`), matching Web's `stylePresetStore`.
  - When instantiating a Document from a template, apply the template's assigned `preview-style` and `print-style` preset names to the new Document's YAML front matter via `StylePresetResolver.writeDocumentStyleName` (if not already explicitly specified in the template's front matter).
- **App UI (`PowerFeatureViews.swift`):**
  - Upgrade `TemplatesView` with **+ New Template** toolbar action, **Edit** (tap or context menu), **Duplicate**, and **Delete**.
  - Add `TemplateEditorSheet` with:
    - Name (required, max 200 chars), Title Pattern (optional, max 500 chars) with inline token help (`{{today}}`, `{{today:format}}`, `{{now}}`, `{{input:Label}}`).
    - Default Folder picker (hierarchical, clearable).
    - Preview Style & Print/PDF Style pickers (populating `style_assignments` for `target_type = 'template'`).
    - Markdown Body editor (`MarkdownTextView` or monospaced `TextEditor`) + quick-insert chips for `{{today}}`, `{{now}}`, `{{input:}}`.

#### A3. Global Variables In-Place Editing
- **App UI (`PowerFeatureViews.swift` — `GlobalVariablesView`):**
  - Tapping an existing custom global variable opens an edit sheet/alert pre-populated with `displayKey` and `value`.
  - Saving calls `GlobalVariableRepository.upsert(...)` (if the normalized key changes, delete the old key and upsert the new one in one transaction) and schedules sync.

#### A4. Incremental Quick Capture Parity
Match `frontend/src/components/phone/QuickCaptureSheet.vue`.

- **App UI (`DocumentDetailView.swift` — `QuickCaptureSheet`):**
  - Auto-create the Document as soon as the body or title becomes non-empty, routing subsequent title/body/folder edits through an ordered async write queue so fast typing or backgrounding never loses captured text.
  - Default title to `titleFromBody` (first 3 words, max 50 chars) when the title field is blank.
  - Add an inline **"+ New Folder…"** option inside the `"Save to"` picker to create a top-level folder without leaving Quick Capture.
  - **Done** / swipe-down keeps the Document (deleting it automatically if emptied); **Discard** explicitly deletes the draft Document.

#### A5. Settings, Appearance, Sync Pause & Profile Metadata
Match [`frontend/src/pages/SettingsPage.vue`](../../../frontend/src/pages/SettingsPage.vue) and [`frontend/src/pages/PhoneSettingsPage.vue`](../../../frontend/src/pages/PhoneSettingsPage.vue).

- **PaninoCore (`AuthModels.swift`, `PaninoAPIClient.swift`):**
  - Extend `UserProfile` decoding for `GET /me` to capture `createdAt` (`created_at`) and `databaseSizeBytes` (`database_size_bytes`).
  - Add persisted `syncEnabled` (`Bool`, default `true`) toggle on `AppContainer` so users can pause automatic/background sync on a device while keeping local edits.
- **App UI (`PaninoApp.swift`, `RootSplitView.swift` — `SettingsView`):**
  - **Appearance preference** (`System | Light | Dark`, persisted in `@AppStorage`, applied at root via `.preferredColorScheme(...)`).
  - **Default Document Mode** (`Write | Preview`, persisted in `@AppStorage` and respected when opening a Document).
  - **Sync this device** toggle in Settings → Sync.
  - **Account Details section**: show Display Name, Email, User ID (copyable), Member Since, and formatted Database Size.
  - **Terms of Service**: add a readable Terms of Service sheet accessible from Settings and `SignInView` (matching `TermsOfServicePage.vue`).

#### A6. Multi-Tag Sidebar Filter
- **App UI (`RootSplitView.swift`):**
  - Allow toggling multiple tags in the sidebar (or a dedicated filter bar above the Document list) to intersect Documents matching all selected tags across the active workspace (or all workspaces, matching Web's `TagFilterBar`), with a one-tap **Clear** button.

---

### Phase B — Editor, Preview, Links, ToC, PDF & Voice Dictation Parity

#### B1. iPadOS Side-by-Side Split View & Scroll Sync
- **App UI (`DocumentDetailView.swift`):**
  - When `horizontalSizeClass == .regular`, expand the mode picker to `Write | Split | Preview`.
  - In `Split` mode, render `MarkdownTextView` and `DocumentPreviewWebView` side-by-side (`HStack` with draggable divider or equal 50/50 split).
  - Add a **Scroll Sync** toggle (toolbar / menu, persisted in `@AppStorage`): proportionally sync `MarkdownTextView` scroll offset percentage (`contentOffset.y / scrollableHeight`) to `DocumentPreviewWebView` via parameterized `callAsyncJavaScript` in `.defaultClient`.

#### B2. Interactive Preview Checkboxes (Zero Content-JS)
Match Web's `interactiveTasks` (`Preview.vue` + `utils/markdownTasks.js`) without relaxing Preview security.

- **Shared Contract (`shared/iosBridge.js` + `PaninoSharedJSRuntime.swift`):**
  - Expose `toggleTaskCheckbox(markdown, taskIndex)` from `shared/` (extracting or mirroring `frontend/src/utils/markdownTasks.js` into `shared/markdownTasks.js` so Web and iOS share one pure implementation).
- **App UI (`DocumentPreviewWebView.swift`, `DocumentDetailView.swift`):**
  - In `DocumentPreviewWebView.sanitizeAndRewrite`, wrap each rendered `<input class="task-list-item-checkbox" ...>` (or replace the disabled checkbox input with an accessible anchor `<a class="pn-task-toggle" href="panino-task://<index>" role="checkbox" aria-checked="true|false">`) at sequential zero-based task indices.
  - Intercept `panino-task://<index>` in `WKNavigationDelegate.decidePolicyFor`, call `onToggleTask(index)` on `@MainActor`, run `jsRuntime.toggleTaskCheckbox(markdown:index:)`, and commit through `commitProgrammaticContent(...)` (which respects both normal saves and live Yjs sessions, and is disabled while `conflict != nil`).
  - Preserves `allowsContentJavaScript = false` and strict CSP completely.

#### B3. Inline Editor Autocomplete (`[[` Document Links & Tag Suggestions)
- **App UI (`MarkdownTextView.swift`, `DocumentDetailView.swift`):**
  - **Document Link Trigger (`[[`):** Detect when the user types `[[` in `textViewDidChange` and emit a callback with the active query text after `[[` and the caret rect (`caretRect(for:)`). Display a lightweight floating popover (on iPad) or compact inline suggestion strip above the keyboard toolbar (on iPhone) listing matching Documents (and `#` heading drill-down). Selecting an item replaces `[[<query>` with `[Label](panino:doc/<uuid>[#slug])`. Pressing Escape or deleting `[[` dismisses.
  - **Tag Autocomplete:** Detect typing inside YAML front-matter `tags:` (inline `[a, b]` or `- ` list items) and show a compact suggestion bar above the keyboard with existing workspace tags sorted by usage count (colored with `TagPalette`). Tapping inserts the canonical tag.

#### B4. Image Insertion Parity (Library Picker, Camera, Clipboard Paste)
- **App UI (`DocumentDetailView.swift`, `MarkdownTextView.swift`, `LibraryManagementViews.swift`):**
  - Change the Editor's Insert Image button to a menu offering:
    1. **Photo Library** (existing `PhotosPicker` + off-main-actor compression under 1 MB)
    2. **Take Photo** (`UIImagePickerController` with `.camera` when available; add `NSCameraUsageDescription` to `App/project.yml`)
    3. **Insert from Image Library** (new `ImageLibraryPickerSheet` mirroring `ImageLibraryModal.vue`: search, sort, multi-select existing uploaded images in the Document's `dbKey`, insert `![alt](/images/<id>)` at cursor)
  - **Clipboard Image Paste:** Override `canPerformAction(_:withSender:)` and `paste(_:)` in `PaninoMarkdownUITextView`. When `UIPasteboard.general.hasImages` (and no plain text is preferred), intercept paste, run the same background `< 1 MB` JPEG/PNG compression + `apiClient.uploadImage`, and insert the Markdown image at the caret.

#### B5. Table of Contents Options & Stale Notice
Match [`TocOptionsForm.vue`](../../../frontend/src/components/TocOptionsForm.vue) and `TocStaleNotice.vue`.

- **Shared Contract (`shared/iosBridge.js`, `PaninoSharedJSRuntime.swift`):**
  - Update `tocStatus(markdown:globals:)` to also return the parsed current ToC options (`min`, `max`, `numbered`, `title`) when a ToC marker exists.
  - Update `insertToc` / `updateTocOptions` to pass `{ min, max, numbered, title }` directly to `PaninoShared.tableOfContents`.
- **App UI (`PowerFeatureViews.swift`, `DocumentDetailView.swift`):**
  - Add full options controls to `TocSheet`: Heading range (`From H1..H6` to `H1..H6` with `max >= min`), List style (`Numbered (1, 1.1)` vs `Bullets`), Custom Title text field + `"No title"` toggle, and Apply / Refresh / Remove actions.
  - Add a compact, dismissible **Stale ToC Notice banner** in `DocumentDetailView` (Write & Preview) and `PDFExportSheet` whenever `tocStatus.isStale == true`, with a one-tap **Refresh** button.

#### B6. Editor Stats, Document Info Bar, Page Breaks & Broken Link Styling
- **App UI (`DocumentDetailView.swift`, `MarkdownTextView.swift`, `DocumentPreviewWebView.swift`):**
  - **Stats Bar** (toggleable in Document menu / Settings): shows live Word count, Character count, Line count, and Save status (`Saved`, `Saving…`, `Unsaved`, `Conflict`).
  - **Document Info Sheet / Bar**: shows Title, Workspace (Personal / Space name), Folder path, Created & Updated timestamps, Document ID (copyable), and Tags.
  - **Page Break**: add a **Page Break** button to the scrollable keyboard toolbar inserting `\n\pagebreak\n`. In `DocumentPreviewWebView`, replace `\pagebreak`, `<!-- pagebreak -->`, and `--- pagebreak ---` with the visual `<div class="pagebreak-banner">Page break</div>` styled for Light & Dark modes.
  - **Broken Link Decoration**: before rendering Preview HTML, pass the set of valid local Document IDs across open databases (or check via `DocumentRepository`) so `PaninoShared.markdownRender` / `DocumentPreviewWebView` applies `.pn-link-broken` styling (muted strikethrough / dashed underline) to missing `panino:doc/` targets, and show a toast `"Document not found"` or `"Heading not found"` when tapped.

#### B7. PDF Export Internal Links & Print Style Shortcut
- **Shared Contract (`shared/iosBridge.js`, `PaninoSharedJSRuntime.swift`):**
  - Update `buildPDFRequestPayload` to accept an optional `resolvedDocumentIds: [String]` (and `documentId`) so `PaninoShared.markdownRender` renders PDF mode (`linkMode: 'pdf'`) identically to Web's `usePdfDocumentLinks.js`.
- **App UI (`PowerFeatureViews.swift` — `PDFExportSheet`):**
  - Show the active resolved Print Style name with a quick **"Edit Print Style"** button opening `StylePresetEditorSheet`.
  - Show the Stale ToC Notice banner with one-tap Refresh before exporting.
  - Add AirPrint (`UIPrintInteractionController`) button alongside `ShareLink` for direct printing.

#### B8. In-App Voice Dictation
Match [`docs/specs/shipped/dictate.md`](../shipped/dictate.md) using native iOS speech recognition.

- **App Configuration (`App/project.yml`):**
  - Add `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` to `Info.plist`.
- **App UI (`App/Sources/Editor/DictationController.swift`, `MarkdownTextView.swift`):**
  - Add a **Dictate** button to the keyboard toolbar / Document toolbar backed by Apple's `Speech` (`SFSpeechRecognizer` + `AVAudioEngine`, preferring on-device recognition when available).
  - While recording, show a live audio-level waveform pill + elapsed `MM:SS` timer and stop button; stream interim preview and commit finalized text at the active cursor position (feeding into normal saves or live Yjs edits).
  - Gracefully surface permission-denied errors with a deep link to iOS Settings.

---

### Phase C — Diffs, Conflict Hunks, Revisions, Image Manager & Collab Polish

#### C1. Visual Diff Component & Per-Region Conflict Resolution
Match [`ConflictResolutionModal.vue`](../../../frontend/src/components/ConflictResolutionModal.vue) and [`DiffView.vue`](../../../frontend/src/components/DiffView.vue).

- **Shared Contract (`shared/iosBridge.js`, `PaninoSharedJSRuntime.swift`):**
  - Expose `buildConflictResolutionPlan(base, mine, theirs)` and `applyConflictResolution(plan, decisions)` from `PaninoShared.contentMerge`, plus a line-diff helper returning typed hunks (`context`, `added`, `removed`).
- **App UI (`App/Sources/PowerFeatures/DiffView.swift`, `DocumentDetailView.swift`):**
  - Build a reusable SwiftUI `MarkdownDiffView` rendering line-numbered unified/side-by-side diffs with accessible green/red highlights (Light & Dark mode).
  - Upgrade `ConflictResolutionSheet` and `LiveConflictResolutionSheet` to iterate over every conflicting region (`Region 1 of N`), showing `Your version` vs `Remote version` diffs against `base`, with per-region **Keep Mine / Use Theirs** segmented selectors, clean-merge preview when auto-combinable, and whole-document fallback if the merge budget is exceeded.

#### C2. Revision History Compare & Manual Save Version
Match [`RevisionHistoryPage.vue`](../../../frontend/src/pages/RevisionHistoryPage.vue) and [`backend/api-service/revision.js`](../../../backend/api-service/revision.js).

- **PaninoCore (`PaninoAPIClient.swift`):**
  - Add `createRevision(dbKey:noteId:)` calling `POST /notes/:id/revisions` (with `?space=<uuid>` when in a Space).
- **App UI (`PowerFeatureViews.swift` — `RevisionHistorySheet`):**
  - Add a **"Save Version"** button in the toolbar (flushes pending edits and syncs before posting the manual snapshot).
  - In the revision detail view, add a **Content | Compare** segmented toggle using `MarkdownDiffView` to diff the selected revision against the current Document content before tapping **Restore**.

#### C3. Full Image Manager Parity
Match [`ImageManagerPage.vue`](../../../frontend/src/pages/ImageManagerPage.vue) and [`backend/api-service/image.js`](../../../backend/api-service/image.js).

- **PaninoCore (`PaninoAPIClient.swift`, `DomainModels.swift`):**
  - Add `fetchImageStats(dbKey:)` → `GET /images/stats` (`imageCount`, `totalImageBytes`).
  - Extend `listImages(dbKey:search:sort:cursor:limit:)` → `GET /images?q=...&sort=...&cursor=...&limit=...` returning `{ images, nextCursor }` with `usageCount` decoded on `UploadedImageRecord`.
  - Add `bulkDeleteImages(dbKey:imageIds:)` → `POST /images/bulk-delete`.
- **App UI (`LibraryManagementViews.swift` — `ImageManagerView`):**
  - Add workspace scope picker (Personal + joined Shared Spaces).
  - Display header stats (`N images · X.X MB`).
  - Add `.searchable` filename filter, sort menu (`Newest`, `Oldest`, `Largest`, `Smallest`), per-row usage count badge (`Used in N`), cursor-based **"Load More"** pagination, and multi-select **Delete Selected** with confirmation (warning when selected images have `usageCount > 0`).

#### C4. Live Yjs Remote Carets & Avatar Stack
Match `RemoteCarets.vue` and `AvatarStack.vue`.

- **App UI (`MarkdownTextView.swift`, `DocumentDetailView.swift`):**
  - Add deterministic user identity colors matching `frontend/src/utils/identityColor.js` (expose via `PaninoShared` or mirror palette constants in `PaninoCore`).
  - Render a compact `ParticipantAvatarStack` in the Live Session banner.
  - Pass `remoteParticipants: [CollabParticipant]` into `MarkdownTextView`; render remote selection highlights and thin vertical caret bars with fading name flags positioned via TextKit 2's `NSTextLayoutManager` / `UITextView.caretRect(for:)`, updating smoothly as remote presence arrives.

#### C5. Space Transfer Recovery & Destination Folder Picker
Match [`DocumentTransferPanel.vue`](../../../frontend/src/components/DocumentTransferPanel.vue) and [`backend/api-service/spaceTransfer.js`](../../../backend/api-service/spaceTransfer.js).

- **PaninoCore (`PaninoAPIClient.swift`, `AppContainer.swift`):**
  - Add `listSpaceTransfers()` → `GET /space-transfers` (the four action methods `retrySpaceTransfer`, `keepBothSpaceTransfer`, `deleteSourceSpaceTransfer`, `cancelSpaceTransfer` already exist in `PaninoAPIClient`).
  - Track `recoverableTransfers: [SpaceTransferRecord]` on `AppContainer`, refreshed alongside `refreshSpaces()`.
- **App UI (`SpacesViews.swift`, `RootSplitView.swift`):**
  - Add a **Recoverable Transfers** banner above the Document list whenever `!container.recoverableTransfers.isEmpty`, exposing **Finish Copy / Retry**, **Keep Both**, **Delete Source** (move duplicates only), and **Cancel**, plus any image transfer warnings.
  - Extend `TransferDocumentSheet` with an optional **Destination Folder** picker loaded from the chosen destination workspace's local `FolderRepository` (`destinationFolderId`).

---

### Phase D — Full Import & Export Parity

Match [`ImportModal.vue`](../../../frontend/src/components/ImportModal.vue), [`ExportModal.vue`](../../../frontend/src/components/ExportModal.vue), and `frontend/src/store/importExportStore.js`.

#### D1. Export Formats (`ImportExportService.swift` + `SettingsView`)
1. **Panino JSON v2** *(existing — ensure `templates`, `tags`, `style_presets`, `style_assignments` are included to match Web's latest export schema where applicable, still excluding `note_sync_base` and `note_conflicts`).*
2. **StackEdit JSON** — add `exportStackEditJSON(dbKey:)` serializing folders and Documents into StackEdit's `{ "<id>": { type: "folder"|"file"|"content", ... } }` map.
3. **Markdown Archive (`.zip`)** — add `exportMarkdownZIP(dbKey:imageCache:)` bundling:
   - Each Document as `<folder-path>/<sanitized-title>.md` (disambiguating duplicate filenames)
   - Referenced workspace images under `images/` (fetched from `ImageCache` / API) with Markdown links rewritten for portable archive viewing
   - `panino-settings.json` / metadata manifest matching Web's ZIP structure
   - Use a minimal, App Store–safe ZIP implementation (either Apple `Compression` + standard ZIP header framing in Swift, or pinned `ZIPFoundation` SPM package — see §6).

#### D2. Import Formats (`ImportExportService.swift` + `SettingsView`)
Add an **Import Data** sheet in Settings offering all five Web modes:
1. **Markdown Files (`.md`)** *(existing — add optional destination folder picker)*
2. **Markdown Folder / Directory** — `fileImporter` with `allowedContentTypes: [.folder]`; recursively enumerates `.md`/`.markdown` files via security-scoped bookmark, creates matching nested folders, and updates matching Documents in place (capturing `note_sync_base`).
3. **Document with Linked Images** — pick a folder (`[.folder]`), let the user choose one `.md` file inside it, resolve relative image paths strictly within that chosen directory (rejecting `..` path traversal), upload each image under 1 MB via `apiClient.uploadImage`, rewrite links to `/images/<id>`, and import the Document.
4. **ZIP Archive (`.zip`)** — extract folders & `.md` files safely (enforcing zip-bomb byte limits & path-traversal checks), upload bundled images from `images/` when online, rewrite image references, and import Documents transactionally.
5. **Panino / StackEdit JSON** — extend `importJSON` to auto-detect StackEdit JSON structure in addition to Panino JSON v2.

---

### Phase E — Server-Backed Add-ons (`AI Agents`, `GitHub Backup`, `Odoo`)

#### E1. Core Add-ons Framework
Mirror [`docs/specs/shipped/addon-folders.md`](../shipped/addon-folders.md).

- **PaninoCore (`Sources/PaninoCore/Addons/AddonsClient.swift`):**
  - `GET /addons` → `[AddonDescriptor]` (`id`, `name`, `description`, `offered`, `enabled`, `canEnable`, `reason`).
  - `PUT /addons/:id/enabled` (`{ enabled: Bool }`) → toggles per-user activation.
  - Hold `addons: [AddonDescriptor]` on `AppContainer` (`isAddonActive(_ id: String) -> Bool`), refreshed on session restore/foreground and cleared on sign-out.
- **App UI:**
  - **Settings → Add-ons section**: lists every server-offered add-on with an enable/disable `Toggle`, status/reason caption, and each active add-on's Settings Card directly underneath when enabled.
  - **Document Actions menu**: renders active add-on Document actions (e.g., Odoo's *Send to Odoo* and *Sales Orders from Odoo*), disabled with offline explanation when disconnected.
  - **Space Detail view**: renders active add-on Space Cards (e.g., Odoo's `OdooSyncsCard`, or its off-state hint when offered but disabled).

#### E2. AI Agents Add-on (`ai`)
Match [`frontend/src/addons/ai/`](../../../frontend/src/addons/ai).

- **API endpoints (`Sources/PaninoCore/Addons/AI/AIAddonClient.swift`):**
  - `GET /addons/ai/setup` (`mcpUrl`, `apiBaseUrl`, `oauthAvailable`)
  - `GET /addons/ai/keys`, `POST /addons/ai/keys` (`name`, `scope: read|write`, `spaceAccess: all|personal`, `expiresInDays`), `DELETE /addons/ai/keys/:id`
  - `GET /addons/ai/connections`, `DELETE /addons/ai/connections/:id`
  - `GET /addons/ai/oauth/requests/:id`, `POST /addons/ai/oauth/requests/:id/approve`, `POST /addons/ai/oauth/requests/:id/deny`
- **App UI (`App/Sources/Addons/AI/`):**
  - **`AISettingsCard`**:
    - **MCP Setup**: shows `mcpUrl` and `apiBaseUrl` with one-tap copy and ready-made client configuration snippets (Claude, Cursor, ChatGPT/generic MCP).
    - **Connected Apps**: list of OAuth grants with scope, space access, last used date, and swipe/button **Disconnect**.
    - **API Keys**: list of keys (name, prefix, scope, space access, expiry, last used), **Create Key** sheet, one-time secret banner with **Copy** (using local-only expiring pasteboard) & **Dismiss**, and **Revoke** with confirmation.
  - **`AIAuthorizeView`**: native OAuth consent sheet opened via `panino://addons/ai/authorize?request=<id>` or Universal Link (`/#/addons/ai/authorize?request=<id>`), letting the user inspect the requesting app, choose scope (`read`/`write`) and space access (`personal`/`all`), and **Approve** or **Deny** (opening the returned `redirectTo` URL).

#### E3. GitHub Backup Add-on (`github`)
Match [`frontend/src/addons/github/`](../../../frontend/src/addons/github).

- **Backend prerequisite (small, backward-compatible):**
  - Allow `POST /addons/github/connect` to accept an optional `{ platform: "ios" }` (or honor a signed state flag) so the server's OAuth callback redirects to `panino://addons/github/return?addonResult=pending&handle=<handle>` (or `addonResult=error&addonMessage=...`) when initiated from iOS `ASWebAuthenticationSession`.
- **API endpoints (`Sources/PaninoCore/Addons/GitHub/GitHubAddonClient.swift`):**
  - `GET /addons/github/status`
  - `POST /addons/github/connect` → `{ authorizeUrl }`
  - `POST /addons/github/complete` (`{ handle }`)
  - `DELETE /addons/github/disconnect`
  - `GET /addons/github/repos`, `POST /addons/github/repos` (`{ name }`), `PUT /addons/github/repo` (`{ repoFullName }`)
  - `POST /addons/github/run`
- **App UI (`App/Sources/Addons/GitHub/`):**
  - **`GitHubSettingsCard`**: shows connection status (GitHub username, selected repo, last backup status/time), **Connect GitHub** (via `ASWebAuthenticationSession` with `callbackURLScheme: "panino"`, handing the returned `handle` to `POST /addons/github/complete`), **Open Backup**, and **Disconnect**.
  - **`GitHubBackupSheet`**: choose an existing repo or create a new private repo, trigger **Run Backup**, poll `GET /addons/github/status` for step-by-step progress until completion, and show final commit/error feedback.

#### E4. Odoo Add-on (`odoo`)
Match [`frontend/src/addons/odoo/`](../../../frontend/src/addons/odoo).

- **Shared Contract (`shared/iosBridge.js` + `PaninoSharedJSRuntime.swift`):**
  - Bundle the pure-JS Odoo helpers (Knowledge article HTML conversion from `frontend/src/addons/odoo/utils/article.js` and Sales Order Markdown block parser/formatter from `saleOrderBlock.js` / `saleOrderLayout.js` — promoting pure functions into `shared/` or an add-on bridge section) so iOS generates byte-identical Odoo Knowledge HTML and `<!-- panino:odoo-sale-order ... -->` blocks.
- **API endpoints (`Sources/PaninoCore/Addons/Odoo/OdooAddonClient.swift`):**
  - Connection: `GET /addons/odoo`, `PUT /addons/odoo`, `POST /addons/odoo/check`, `DELETE /addons/odoo`
  - Pickers & Links: `GET /addons/odoo/folders?q=`, `GET /addons/odoo/articles?q=`, `GET /addons/odoo/records?q=&dbKey=&noteId=`, `GET /addons/odoo/links?dbKey=&noteId=`
  - Send & Overview: `POST /addons/odoo/send`, `GET /addons/odoo/overview`, `POST /addons/odoo/resend`
  - Knowledge Syncs: `GET /addons/odoo/syncs?dbKey=`, `POST /addons/odoo/syncs`, `POST /addons/odoo/syncs/:id/run`, `POST /addons/odoo/syncs/:id/take-over`, `DELETE /addons/odoo/syncs/:id`
  - Sales Order Blocks: `GET /addons/odoo/sale-orders?q=`, `GET /addons/odoo/sale-orders/fields`, `GET /addons/odoo/sale-orders/:id?fields=&columns=`, `GET/POST/PUT/DELETE /addons/odoo/sale-order-layouts[/:layoutId]`
- **App UI (`App/Sources/Addons/Odoo/`):**
  - **`OdooSettingsCard` & `OdooConnectionSheet`**: configure Odoo Base URL, Database Name, API Key (write-only, never returned), and Key Expiry date; show expiry warning banner (`OdooKeyNotice`), **Check Connection**, **Disconnect**, **Open Overview**, and Personal Knowledge Syncs management.
  - **`OdooSpaceSyncsCard`**: rendered inside `SpaceDetailManagementView` to create, run, take over, or remove Knowledge Syncs for a Shared Space, plus jump to Overview filtered for that Space.
  - **`OdooSendSheet`** (from Document Actions menu): pick one or more destinations — **Odoo Documents** (searchable folder picker + PDF payload), **Chatter** (searchable Opportunity / Sales Order record picker + PDF), and **Knowledge** (searchable parent article picker + rendered article HTML) — showing previously linked targets and per-destination results.
  - **`OdooDataBlockSheet`** (from Document Actions menu): search Sales Orders, choose order header fields and line columns, manage saved block layouts (create/edit/delete), and insert or refresh the `<!-- panino:odoo-sale-order -->` block inside the Document Markdown.
  - **`OdooOverviewView`**: filterable list of all Documents linked to Odoo across workspaces + sync statuses, with multi-select **Resend Updates** (up to 25 per batch).

---

### Phase F — Native iOS Extensions & App Store Release Prerequisites

Completes the remaining Wave 5 items from [`ios-native-app.md`](../active/ios-native-app.md).

#### F1. In-App Account Deletion (`DELETE /me`) — App Store Guideline 5.1.1(v)
- **Backend (`backend/api-service/auth.js`):**
  - Add `DELETE /me` requiring `{ currentPassword }` (re-authenticated against stored password hash; returns `403` on mismatch).
  - Refuse with a clear actionable error (`409`) if the user still owns active Shared Spaces with other members (prompting them to transfer ownership or delete those spaces first), OR handle solo-owned spaces by scheduling/removing them cleanly.
  - Revoke all active sessions & disconnect live WebSockets, remove user row and tokens from `_users.db`, delete personal SQLite DB + uploads directory, and return `204`.
  - Add full Vitest integration tests in `backend/api-service/tests/`.
- **App UI (`SettingsView` + `AccountViews.swift`):**
  - Add **Delete Account** destructive flow under Settings → Account requiring current password re-entry + explicit typed/two-step confirmation; on success, execute full local `signOut()` cleanup.

#### F2. Universal Links (`apple-app-site-association`)
- **Backend / Nginx (`backend/api-service/index.js` or `nginx.conf.template`):**
  - Serve `/.well-known/apple-app-site-association` (`Content-Type: application/json`) configured via env var (`APPLE_APP_IDS`, e.g., `RGPS727ZTK.sh.panino.ios`) covering paths for space invites, email verification, password reset, AI OAuth consent, GitHub OAuth return, and Document links.
- **iOS (`App/project.yml`, `DeepLinkRouter.swift`):**
  - Add `com.apple.developer.associated-domains` entitlement (`applinks:panino.sh`) and handle `NSUserActivityTypeBrowsingWeb` in `PaninoApp.swift` routing through the existing host-validated `PaninoDeepLink` parser + user-confirmation gates.

#### F3. iOS Share Extension (`PaninoShareExtension`)
- **XcodeGen (`App/project.yml`):**
  - Add App Group entitlement (`group.sh.panino.ios`) to both `Panino` and `PaninoShareExtension`, and migrate `ShareDropboxInbox.defaultDirectory()` to resolve the App Group container when available (falling back to Application Support in unsigned Simulator runs).
  - Add `PaninoShareExtension` target accepting plain text, Markdown files, URLs, and images (images copied into the inbox attachment dir and uploaded on next main-app drain).
  - Extension writes append-only `SharedCaptureItem` payloads to `ShareDropboxInbox` and never opens CR-SQLite.

#### F4. WidgetKit & Control Center Widgets (`PaninoWidgetsExtension`)
- **PaninoCore & AppContainer:**
  - On `reloadWorkspace()`, write a lightweight, backup-excluded JSON snapshot (`widget-snapshot.json`) into the App Group container containing up to 10 recent/pinned Document titles, snippets, folder names, and `panino://doc/<id>` deep links (wiped on `signOut()`).
- **XcodeGen (`App/project.yml`):**
  - Add `PaninoWidgetsExtension` target providing:
    - **Recent / Pinned Documents** Home Screen widget (Small, Medium, Large) deep-linking directly to Documents.
    - **Quick Capture** Lock Screen accessory widget and **iOS 26 Control Center** control launching `panino://quick-capture`.

---

## 4) Summary of Cross-Layer Changes

| Layer | Additions / Modifications |
|---|---|
| **`shared/` & Contract** | Promote `markdownTasks.js` (and pure Odoo article/sales-order block helpers) into `shared/`; extend `shared/iosBridge.js` to export conflict hunk planner, line diff, ToC options read/write, task toggling, PDF `linkMode: 'pdf'` with resolved doc IDs, and Odoo block/article builders. Run `npm run ios:contract` + `npm run ios:contract:check`. |
| **`backend/api-service/`** | 1) `DELETE /me` account deletion endpoint + tests; 2) `/.well-known/apple-app-site-association` endpoint/template; 3) Optional iOS callback redirect on GitHub add-on OAuth (`panino://addons/github/return`). All other endpoints (Add-ons, Revisions, Images, Transfers) already exist! |
| **`ios/Sources/PaninoCore/`** | Extend `PaninoAPIClient` (`createRevision`, `fetchImageStats`, paginated/filtered `listImages`, `bulkDeleteImages`, `listSpaceTransfers`, `deleteAccount`, plus `Addons/` clients for core, AI, GitHub, Odoo). Extend `ImportExportService` (ZIP, StackEdit, folder, linked-images), `DocumentRepository.duplicate`, `FolderRepository.duplicateSubtree`, `PaninoSharedJSRuntime`, and `ShareDropboxInbox` App Group path. |
| **`ios/App/`** | Implement Phases A–F SwiftUI/UIKit screens, iPad split-pane + remote carets, `DictationController`, modular `App/Sources/Addons/{AI,GitHub,Odoo}/`, plus `PaninoShareExtension` and `PaninoWidgetsExtension` targets in `App/project.yml`. |

---

## 5) Verification & Testing Plan

Each phase ships to TestFlight only after passing all applicable gates:

1. **Parent repo contract & backend gates:**
   - `npm run ios:contract:check`
   - `npm run lint`
   - `npm run test:be` (covering `DELETE /me`, AASA response, and GitHub iOS OAuth redirect)
   - `npm run test:fe` (confirming any shared-module promotions keep Web behavior identical)
2. **Headless `PaninoCore` tests (`swift test` on macOS):**
   - Unit tests for folder tree & duplication, template style-assignment application, conflict hunk plan/apply, ToC options round-trip, task checkbox toggling, ZIP/StackEdit import & export (including path-traversal / zip-bomb rejection), and mocked HTTP tests for every new `PaninoAPIClient` and Add-ons endpoint.
3. **End-to-End iOS Simulator UI tests (`PaninoUITests`):**
   - Extend `PaninoEndToEndUITests.swift` with flows for: nested folder CRUD, custom template creation & instantiation, iPad Split View + interactive Preview checkbox, per-region conflict resolution, Revision Compare & Save Version, Image Manager search/bulk-delete, Add-ons toggle & cards, and Settings appearance/profile.
4. **Device & TestFlight smoke checks:**
   - Verify Camera capture, Clipboard image paste, Voice Dictation, Share Extension handoff from Safari/Notes, Widget tap deep links, `ASWebAuthenticationSession` GitHub OAuth return, and Universal Link opening on a physical iPhone/iPad.

---

## 6) Open Decisions to Confirm Before Starting Each Phase

1. **ZIP implementation (Phase D):** Decide between a small zero-dependency Swift ZIP reader/writer built on Apple's `Compression` framework (keeps `Package.swift` dependency-free) vs adding `ZIPFoundation` as a pinned SPM dependency.
2. **App Group & Provisioning Profiles (Phase F):** Register App Group `group.sh.panino.ios`, Associated Domains (`applinks:panino.sh`), and explicit App Store provisioning profiles for `sh.panino.ios.share` and `sh.panino.ios.widgets` in Apple Developer Portal before enabling Release builds for Phase F.
3. **Voice Dictation (Phase B8):** Confirm whether a dedicated in-app `SFSpeechRecognizer` button with waveform is desired on iOS alongside the native iOS keyboard dictation key, or if Phase B8 can be deferred behind Phases C–E.
