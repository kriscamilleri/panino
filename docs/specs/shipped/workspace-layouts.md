# Workspace Layouts — Saved Pane Configurations and Dimensions

> Status: shipped
> Created: 2026-12-27
> Shipped: 2026-12-31
> Last updated: 2026-12-31
> Implementation: `frontend/src/utils/workspaceLayouts.js`, `frontend/src/store/layoutStore.js`,
> `frontend/src/store/uiStore.js`, `frontend/src/components/LayoutMenuButton.vue`,
> `frontend/src/components/SubMenuBar.vue`, `frontend/src/pages/HomePage.vue`,
> `frontend/src/components/SidebarWithResizer.vue`, `frontend/src/components/ContentArea.vue`,
> `frontend/tests/unit/workspaceLayouts.test.js`, `frontend/tests/unit/layoutStore.test.js`,
> `frontend/tests/unit/layoutMenuButton.test.js`, `frontend/tests/unit/subMenuBarViewMenu.test.js`

---

## 1) Summary

Desktop Panino has three workspace panes — **Documents**, **Editor**, and **Preview** — plus
workspace toggles (Scroll Sync, Stats, Info, and menu-bar collapse states). Today, pane widths are
ephemeral local pixel values (`300px` and `500px`) that reset on every reload, do not scale with
window width, and cannot be saved or recalled.

This feature adds **Workspace Layouts**:

1. **Percentage-based pane dimensions** across the three desktop panes, replacing fixed pixel
   widths and fixing existing single-pane and drag-resize bugs.
2. **Four built-in layouts** (**Default**, **Live Writing**, **Focus**, **Reading**) selectable
   from a **Layout** dropdown in the **View** submenu.
3. **Saveable named layouts** that capture the current pane visibility, percentage widths, and
   workspace toggles (`scrollSync`, `showStats`, `showMetadata`, and collapsed toolbar states),
   selectable and deletable from the same dropdown.
4. **Split persistence**: saved named layouts sync across devices through the personal CR-SQLite
   `settings` table (no schema change), while each device's currently active layout and manual
   resizes remain local to that browser so a laptop and an ultrawide monitor never overwrite each
   other.

---

## 2) Problem

1. **No layout recall.** Switching between browsing Documents, side-by-side live writing, focused
   drafting, and reading requires toggling multiple buttons in the View and Editor submenus and
   manually dragging resizers every time.
2. **Pane widths are lost on reload and broken on resize.**
   - `SidebarWithResizer.vue` keeps `documentsWidth = ref(300)` in component state.
   - `ContentArea.vue` keeps `editorWidth = ref(500)` in component state.
   - Hiding Preview leaves the Editor pane stuck at `500px` instead of expanding to `100%`.
   - `ContentArea.vue`'s drag handler subtracts a hardcoded `300 + 4` from `content-area-container`'s
     width even though that container already excludes the sidebar.
   - Fixed pixel widths do not adapt when moving a window between screens.
3. **Cross-device clobbering.** `uiStore` currently persists `showDocuments`, `showEditor`,
   `showPreview`, and workspace toggles in the synced `uiSettings` row, so hiding the sidebar on a
   small laptop eventually hides it on a wide desktop monitor too.

---

## 3) Goals

1. Represent desktop pane widths as percentages of the workspace (summing to `100%` across visible
   panes) using proportional flexbox sizing so panes fill the viewport cleanly at any desktop
   width (`>= 768px`).
2. Ship four built-in layouts: **Default** (33/33/33), **Live Writing** (Editor 30 / Preview 70),
   **Focus** (Editor 100), and **Reading** (Documents 25 / Preview 75).
3. Provide a **Layout** dropdown in the **View** submenu to switch layouts, save the current
   workspace state as a new named layout, and delete custom layouts.
4. Capture pane visibility, pane percentage widths, and workspace toggles (`scrollSync`,
   `showStats`, `showMetadata`, `navbarCollapsed`, `viewMenuCollapsed`, `editorMenuCollapsed`,
   `toolsMenuCollapsed`) in every layout.
5. Sync custom named layouts across a user's devices without adding a new database table or
   breaking older clients.
6. Keep each device's active layout, pane visibility, manual resizes, and workspace toggles local
   to that browser, with a seamless one-time bootstrap from legacy `uiSettings` on upgrade.
7. Keep drag-resizing smooth, enforce minimum usable pane widths, support keyboard resizing on
   separator handles, and leave phone screens (`< 768px`) completely untouched.

---

## 4) Non-Goals (v1)

- **No rename or in-place update/overwrite** of an existing custom layout in v1 (users can save a
  new layout and delete the old one; rename/update can be added as a follow-up).
- **No separate Manage Layouts modal or Settings section** — all v1 actions live in the View
  submenu dropdown.
- **No phone layout changes.** Phones (`< 768px`) use `PhoneShell` and never render desktop panes
  or `SubMenuBar`.
- **No per-Document or per-Space layouts.** Layouts are personal UI preferences, never shared in
  Spaces and never stored in Document front matter.
- **No Typewriter mode or Theme capture.** `typewriterStore` and `themeStore` remain independent.
- **No keyboard shortcuts for individual layouts** in v1 (standard menu & separator keyboard
  navigation are included).
- **No backend or database schema changes.**

---

## 5) User Journeys

| # | Persona | Journey | Acceptance Criteria |
|---|---------|---------|---------------------|
| U1 | First-time desktop user | Opens a Document on desktop | Documents, Editor, and Preview render at 33 / 33 / 33% width; View submenu Layout dropdown shows **Default** |
| U2 | Writer | Opens View submenu → Layout dropdown → clicks **Live Writing** | Documents hides, Editor takes 30%, Preview takes 70%, Scroll Sync turns on; dropdown label shows **Live Writing** |
| U3 | Writer | Switches to **Focus** | Documents and Preview hide; Editor expands to 100% width; Scroll Sync, Stats, and Info turn off |
| U4 | Reader | Switches to **Reading** | Editor hides; Documents takes 25% and Preview takes 75% |
| U5 | Writer | Drags Editor/Preview resizer to 45/55% and turns Stats on | Panes resize smoothly; dropdown label switches to **Custom**; reloading the page keeps the 45/55% split and Stats on |
| U6 | Writer | Clicks Layout dropdown → **Save current layout…**, names it `"Review"` | `"Review"` appears under **Saved**, becomes active in the dropdown trigger, and shows its pane summary (`E 45 · P 55`) |
| U7 | Multi-device user | Saves `"Review"` on desktop, opens laptop | After sync, `"Review"` appears in laptop's Layout dropdown; laptop's own active layout and pane sizes are unchanged |
| U8 | Writer | Deletes `"Review"` from the dropdown and confirms | `"Review"` is removed (and syncs removal to other devices); if it was active, current panes stay visually intact and trigger shows **Custom** |
| U9 | Writer | Presses `Ctrl/Cmd+Shift+F` while in **Live Writing** (Documents hidden) | Documents sidebar opens at a usable width (restoring last width or 25%) and Editor/Preview scale down proportionally to fill the remainder |
| U10 | Phone user | Uses Panino on a 375px screen | Phone UI is unaffected; no layout controls appear on phone screens |

---

## 6) Design

### 6.1 What a Layout Captures

A layout snapshot consists of two groups: `panes` and `toggles`.

```js
{
  panes: {
    documents: { visible: true, width: 33.33 },
    editor:    { visible: true, width: 33.33 },
    preview:   { visible: true, width: 33.34 },
  },
  toggles: {
    scrollSync: false,
    showStats: false,
    showMetadata: false,
    navbarCollapsed: false,
    viewMenuCollapsed: false,
    editorMenuCollapsed: false,
    toolsMenuCollapsed: false,
  },
}
```

**Explicitly excluded from layouts:**

| State | Owner | Why excluded |
|---|---|---|
| Open submenu (`showViewMenu`, `showActionBar`, `showFileMenu`, `showAddonsMenu`) | `uiStore` | Transient toolbar navigation; switching layouts from the View submenu should keep the View submenu open |
| `myNotesCollapsed` | `uiStore` | Sidebar tree expansion state, not workspace geometry |
| `homeLayout`, `openNotesIn`, `noteSort` | `uiStore` | Phone / document-list preferences |
| Light / dark theme | `themeStore` | Visual appearance, orthogonal to pane arrangement |
| Typewriter mode settings | `typewriterStore` | Independent writing-focus mode with its own synced per-form-factor rows |
| Open Document / folder / search panel | `structureStore`, `useDocumentSearch` | Navigation state, not layout |

---

### 6.2 Built-in Layouts

Built-in layouts are immutable constants in code, always listed first in this fixed order:

| ID | Name | Visible panes & stored widths | Summary badge | Toggles |
|---|---|---|---|---|
| `builtin:default` | **Default** | Documents `33.33%`, Editor `33.33%`, Preview `33.34%` | `D 33 · E 33 · P 33` | All `false` |
| `builtin:live-writing` | **Live Writing** | Editor `30%`, Preview `70%` (Documents hidden, `0%`) | `E 30 · P 70` | `scrollSync: true`, all others `false` |
| `builtin:focus` | **Focus** | Editor `100%` (Documents & Preview hidden, `0%`) | `E 100` | All `false` |
| `builtin:reading` | **Reading** | Documents `25%`, Preview `75%` (Editor hidden, `0%`) | `D 25 · P 75` | All `false` |

Built-in layouts cannot be deleted. Clicking a built-in layout always re-applies its exact panes
and toggles, even if the user only slightly modified it.

---

### 6.3 Percentage Math & Flexbox Geometry

#### Invariants

1. Every hidden pane has width `0`.
2. Every visible pane has width `> 0`.
3. Across all visible panes, `documents + editor + preview === 100` (rounded to 2 decimal places,
   with any rounding remainder absorbed by the last visible pane).
4. If all three panes are hidden, all widths are `0`.

#### Rendering with Nested Flex Containers

`HomePage.vue` places `SidebarWithResizer` next to `ContentArea`, and `ContentArea` wraps the
Editor and Preview panes. Using `flex: <weight> 1 0%` with `min-w-0` avoids pixel rounding drift
and scales automatically on window resize:

- **Outer container** (`[data-testid="homepage-main-content"]`, `flex flex-1 overflow-hidden`):
  - When Documents is visible and at least one content view is shown (`ContentArea` or
    `DocumentNotAvailable`):
    - Documents container: `flex: <w_D> 1 0%; min-width: 0` (removing the fixed `:style="{ width: documentsWidth + 'px' }"` and `flex-shrink-0`)
    - Sidebar resizer: fixed `w-1 flex-shrink-0` (`4px`)
    - `ContentArea` / `DocumentNotAvailable`: `flex: <100 - w_D> 1 0%; min-width: 0`
  - When Documents is hidden:
    - `ContentArea` / `DocumentNotAvailable`: `flex: 1 1 0%; min-width: 0`
  - When Documents is visible and a **Document is open**, but both Editor and Preview are hidden
    (`w_D = 100`):
    - Documents container fills `100%` (`flex: 1 1 0%`) and the sidebar resizer is hidden.
  - When Documents is visible and a **Folder or Recent Documents dashboard** is shown (no Document
    selected):
    - `FolderPreview` always renders in `ContentArea`. If `w_D === 100` (both Editor and Preview
      are hidden), clamp the *rendered* Documents flex weight to `33.33` (with `ContentArea` at
      `66.67`) without mutating stored widths, so the dashboard remains visible and usable.
- **Inner document container** (`ContentArea.vue`, when a Document is selected):
  - When both Editor and Preview are visible:
    - Editor pane: `flex: <w_E> 1 0%; min-width: 0`
    - Editor resizer: fixed `w-1 flex-shrink-0` (`4px`)
    - Preview pane: `flex: <w_P> 1 0%; min-width: 0`
  - When only Editor is visible (`showEditor && !showPreview`):
    - Editor pane: `flex: 1 1 0%; min-width: 0` (fixes the existing bug where Editor stayed at
      `500px`).
  - When only Preview is visible (`!showEditor && showPreview`):
    - Preview pane: `flex: 1 1 0%; min-width: 0`.

> **Verify**: With 3 panes at `33.33 / 33.33 / 33.34` on a `1280px` viewport, the outer split gives
> Documents `33.33%` of `1276px` (`425px`) and `ContentArea` `66.67%` (`851px`). Inside
> `ContentArea`, the remaining `847px` splits `33.33 : 33.34` (`423px` and `424px`). All three
> panes stay within 2px of exact thirds at every viewport width.

#### Manual Toggle Redistribution

The live workspace tracks `lastVisibleWidths` locally (default `{ documents: 25, editor: 50,
preview: 50 }`).

- **Hiding a visible pane** (via View submenu button, sidebar collapse button, or drag-collapse):
  1. Record its current width into `lastVisibleWidths[pane]`.
  2. Set its width to `0`.
  3. Scale remaining visible panes proportionally so they sum to `100` (if one remains, it becomes
     `100`).
- **Showing a hidden pane** (via View submenu button or `Ctrl/Cmd+Shift+F`):
  1. If no other panes are visible, give it `100%`.
  2. Otherwise, take its target share from `lastVisibleWidths[pane]` (or fallback: `25%` for
     Documents, `50%` for Editor/Preview when 1 other pane is visible, `33.33%` when 2 are
     visible), clamped to `[15, 65]` so existing panes are not crushed.
  3. Scale the already-visible panes proportionally to occupy `100 - targetShare`, and normalize to
     sum to `100`.

#### Drag-Resizing & Minimum Widths

- **Minimum pane width floor**:
  - `MIN_PANE_PX = { documents: 160, editor: 180, preview: 180 }`.
  - On narrow desktop viewports (`768px–900px`), cap each pane's effective minimum at
    `Math.min(MIN_PANE_PX[pane], Math.floor((availablePx / visibleCount) * 0.5))` so 3 panes never
    overflow horizontally.
- **Collapse threshold**: `COLLAPSE_THRESHOLD_PX = 60`.
  - Dragging a pane below `60px` snaps that pane closed (`visible = false`), saves its pre-drag
    width to `lastVisibleWidths`, redistributes to remaining panes, and ends the drag.
  - A drag never collapses the last remaining pane (a resizer is only rendered when at least two
    panes are visible).
- **Sidebar resizer drag**:
  - Measures `[data-testid="homepage-main-content"]`'s `clientWidth` minus visible resizer widths.
  - Computes new `documents` share `w_D'`. Clamps so `documents` stays above its minimum AND the
    remaining `ContentArea` keeps enough width for its visible child pane(s)' minimums.
  - Scales visible `editor` and `preview` proportionally to fill `100 - w_D'`, preserving their
    internal split ratio.
  - Updates reactive state live during `mousemove`; writes to `localStorage` once on `mouseup`.
- **Editor/Preview resizer drag**:
  - Measures `[data-testid="content-area-container"]`'s `clientWidth` minus the `4px` resizer
    (fixing the current double-subtraction bug).
  - Keeps `documents` width fixed (`w_D`) and redistributes the pool `P = 100 - w_D` between
    `editor` and `preview`, respecting both panes' minimum widths and collapse thresholds.
  - Updates live during `mousemove`; writes to `localStorage` once on `mouseup`.
- **Keyboard resizing on resizers**:
  - Both resizer handles carry `role="separator"`, `aria-orientation="vertical"`, `tabindex="0"`,
    `aria-label` (`"Resize Documents pane"` / `"Resize Editor and Preview panes"`), and
    `aria-valuenow` / `aria-valuemin` / `aria-valuemax` (integer percentages).
  - `ArrowLeft` / `ArrowRight` nudge the divider by `2%` (`5%` with `Shift`), respecting the same
    minimum bounds (keyboard nudges clamp at the minimum rather than collapsing the pane) and
    persist immediately.

---

### 6.4 Persistence, Sync & Legacy Migration

#### Two-Layer Storage

| Data | Storage | Scope | Synced? |
|---|---|---|---|
| Built-in layouts (4) | Static constants in `workspaceLayouts.js` | App-wide | N/A |
| Custom named layouts | Personal CR-SQLite `settings` table (`id = 'layout.preset.<uuid>'`) | Per account | **Yes** |
| Active layout ID, live widths, `lastVisibleWidths`, pane visibility, workspace toggles | `localStorage` (`panino-workspace-layout:<userId>`) | Per browser & account | **No (device-local)** |

#### Custom Layout Row Format (Synced `settings` Table)

Each saved custom layout is stored as its own row in the personal `settings` table:

- **Row `id`**: `layout.preset.<uuid>` (v4 UUID, e.g. `layout.preset.8f4e2a10-...`)
- **Row `value`**: JSON string:

```json
{
  "version": 1,
  "id": "8f4e2a10-...",
  "name": "Review",
  "panes": {
    "documents": { "visible": true, "width": 20 },
    "editor": { "visible": true, "width": 40 },
    "preview": { "visible": true, "width": 40 }
  },
  "toggles": {
    "scrollSync": true,
    "showStats": true,
    "showMetadata": false,
    "navbarCollapsed": false,
    "viewMenuCollapsed": false,
    "editorMenuCollapsed": false,
    "toolsMenuCollapsed": false
  },
  "createdAt": "2026-12-27T12:00:00.000Z"
}
```

Why one `settings` row per custom layout instead of a new table or a single JSON blob:

1. **Zero schema change & zero rollout friction.** Older cached clients already have the
   `settings` CRR table and ignore unknown `id` rows; sync never stalls on upgrade (same pattern
   as `typewriterStore.js`).
2. **Conflict-free concurrent creation.** Two devices saving custom layouts offline insert
   different UUID row IDs; CR-SQLite merges both without last-writer-wins erasure.
3. **Clean deletion.** `DELETE FROM settings WHERE id = ?` propagates a CR-SQLite tombstone on a
   UUID that is never reused, avoiding delete/re-insert cycles.
4. **Automatic export/import.** `importExportStore.js` already exports `SELECT * FROM settings`,
   so saved layouts are included in personal backups with no extra work.
5. **Never inside `uiSettings`.** `uiStore` rewrites `uiSettings` from a fixed key list, so an
   older client would wipe any new field placed inside `uiSettings`.

#### Device-Local Workspace State (`localStorage`)

Key: `panino-workspace-layout:<userId>` (or `panino-workspace-layout:guest` when unauthenticated).

```json
{
  "version": 1,
  "activeLayoutId": "builtin:live-writing",
  "panes": {
    "documents": { "visible": false, "width": 0 },
    "editor": { "visible": true, "width": 30 },
    "preview": { "visible": true, "width": 70 }
  },
  "lastVisibleWidths": {
    "documents": 25,
    "editor": 30,
    "preview": 70
  },
  "toggles": {
    "scrollSync": true,
    "showStats": false,
    "showMetadata": false,
    "navbarCollapsed": false,
    "viewMenuCollapsed": false,
    "editorMenuCollapsed": false,
    "toolsMenuCollapsed": false
  }
}
```

Note that `localStorage` never stores user-authored layout names or Document data — only numeric
dimensions, booleans, and an opaque `activeLayoutId`.

#### Interaction with Legacy `uiSettings`

Today `uiStore` persists both desktop workspace fields (`showDocuments`, `showEditor`,
`showPreview`, `showStats`, `showMetadata`, `scrollSync`, `navbarCollapsed`, `viewMenuCollapsed`,
`editorMenuCollapsed`, `toolsMenuCollapsed`) and non-layout preferences (`myNotesCollapsed`,
`homeLayout`, `openNotesIn`, `noteSort`) inside `settings.id = 'uiSettings'`.

To prevent devices from clobbering each other's active desktop layout while remaining compatible
with older clients:

1. **One-time bootstrap on upgrade**: On a device with no `panino-workspace-layout:<userId>` in
   `localStorage`, wait for `syncStore.isInitialized` and read `uiSettings` once. If present, seed
   pane visibility and the 7 workspace toggles from `uiSettings`, compute default widths for the
   visible panes (e.g., `33.33 / 33.33 / 33.34` if all 3 are visible; `25 / 75` for Docs+Editor or
   Docs+Preview; `50 / 50` for Editor+Preview; `100` for a single pane), detect whether the result
   matches a built-in layout, and write the initial `localStorage` entry. If `uiSettings` is absent
   (new account), seed directly from **Default** (`builtin:default`).
2. **Returning device**: Load immediately from `localStorage` on startup / user switch without
   waiting for DB init, preventing any pane-width flash.
3. **`uiSettings` writes**: Changing desktop pane visibility, pane widths, or the 7 workspace
   toggles writes **only** to `localStorage` and no longer triggers a synced write to `uiSettings`.
   Changing `myNotesCollapsed`, `homeLayout`, `openNotesIn`, or `noteSort` still writes to
   `uiSettings`, preserving any existing legacy keys already in that row (read-merge-write) so
   older clients keep functioning normally.

#### Remote Sync Handling

`layoutStore` subscribes to `syncStore.onRemoteChangesApplied((dbKey, changes) => ...)`:

- Only reacts when `dbKey === syncStore.personalDbKey` and at least one change touches the
  `settings` table.
- Reloads `SELECT id, value FROM settings WHERE id LIKE 'layout.preset.%'`.
- If the currently `activeLayoutId` referred to a custom layout that was deleted remotely, clears
  `activeLayoutId` to `null` (dropdown label becomes **Custom**) without changing the panes or
  toggles currently on screen.

---

### 6.5 Active Layout Matching

- When the user selects a built-in or custom layout, `activeLayoutId` is set to that layout's ID.
- Whenever any layout-tracked property changes (pane drag, pane toggle, or one of the 7 workspace
  toggles):
  - Compare the live `{ panes, toggles }` snapshot against the layout identified by
    `activeLayoutId` (or if `null`, optionally keep `null` rather than unexpectedly auto-selecting
    another layout; see below).
  - Two snapshots match iff all 3 visibility booleans match, all 7 toggle booleans match, and
    every visible pane's width is within `±0.5%` (`WIDTH_MATCH_TOLERANCE`) of the layout's width.
  - If the live state no longer matches `activeLayoutId`, set `activeLayoutId = null`.
- When `activeLayoutId` is `null` (or points to a deleted custom layout), the View submenu trigger
  displays **Custom** and no item in the dropdown shows a checkmark.
- If the user manually adjusts panes/toggles back to match a built-in or saved layout while
  `activeLayoutId` is `null`, the trigger stays **Custom** until they explicitly pick a layout
  from the dropdown (predictable, avoids surprising label jumps while dragging).

---

### 6.6 UI Specification

All components follow [`docs/architecture/ui-design-system.md`](../../architecture/ui-design-system.md):
`rounded-md` controls, `rounded-lg` menu container, `gray-800`/`gray-900` accent (no blue), and
automatic dark-mode support under `html[data-theme="dark"]`.

#### Placement in View Submenu (`SubMenuBar.vue`)

```text
[Documents] [Editor] [Preview]  |  [Layout: Default ▾]  |  [Styles]  |  [Collapse]
```

- `LayoutMenuButton.vue` sits between the three pane toggles and **Styles**, framed by `.separator`
  dividers.
- Trigger button uses `BaseButton` with:
  - Icon: `LayoutPanelLeft` (`w-4 h-4`, Lucide).
  - Label (`<span class="button-text max-w-[10rem] truncate">`): active layout name (e.g.
    `Default`, `Live Writing`, `Review`) or `Custom`.
  - Trailing chevron (`ChevronDown`, `w-3.5 h-3.5`, hidden when `ui.viewMenuCollapsed` is true).
  - `title`: `"Layout: <name>"` (or `"Layout: Custom"`), ensuring clarity when the View submenu is
    collapsed to icons.
  - ARIA: `aria-haspopup="menu"`, `:aria-expanded="open"`, `data-testid="submenu-view-layout"`.

#### Dropdown Menu (`<Teleport to="body">`)

Teleported to `body` with `position: fixed; z-index: 60` anchored beneath the trigger button and
clamped to viewport bounds (same pattern as `TocMenuButton.vue` and `TypewriterOptions.vue`,
because `SubMenuBar` uses `overflow-x-auto`).

```text
┌────────────────────────────────────────────┐
│ BUILT-IN                                   │  (pn-meta, uppercase, px-3 py-1)
│ ✓  Default               D 33 · E 33 · P 33│
│    Live Writing                 E 30 · P 70│
│    Focus                              E 100│
│    Reading                      D 25 · P 75│
├────────────────────────────────────────────┤  (border-t border-gray-200; only if ≥1 saved)
│ SAVED                                      │
│    Review                D 20 · E 40 · P 40  [🗑]
│    Wide Notes                   D 25 · E 75  [🗑]
├────────────────────────────────────────────┤
│ +  Save current layout…                    │
└────────────────────────────────────────────┘
```

Menu details:

- **Dimension summary** (`formatLayoutDimensions(panes)`):
  - Right-aligned muted metadata (`pn-meta tabular-nums`), showing visible panes left-to-right with
    initials (`D`, `E`, `P`) and rounded integer percentages (e.g., `D 33 · E 33 · P 33`,
    `E 30 · P 70`, `E 100`, `D 25 · P 75`).
  - Screen readers receive full pane names via `aria-label` (e.g., `"Live Writing — Editor 30%, Preview 70%"`).
- **Active checkmark**: `Check` icon (`w-4 h-4`) in a fixed-width leading slot on the currently
  active unmodified layout (`aria-checked="true"` on `role="menuitemradio"`).
- **Custom layout rows**:
  - Sorted alphabetically (`name.localeCompare(..., undefined, { sensitivity: 'base' })`, tie-broken
    by `createdAt` then `id`).
  - Clicking the layout row applies the layout and closes the menu.
  - Inline delete button (`Trash2`, `w-3.5 h-3.5`, `aria-label="Delete layout <name>"`,
    `data-testid="layout-menu-delete-<id>"`) stops propagation so clicking delete never applies the
    layout first.
  - Clicking delete prompts `window.confirm('Delete layout "<name>"?')` (matching
    `StylePresetBar.vue`). On confirm, deletes the row and shows a toast:
    `Deleted layout "<name>".`
- **Save current layout…**:
  - Located in the bottom footer section after a divider (`Plus` icon + `Save current layout…`,
    `data-testid="layout-menu-save-current"`).
  - Disabled when all 3 panes are hidden (tooltip: `"Show at least one pane to save a layout"`) or
    when the user has reached the 50-layout cap (tooltip: `"Maximum of 50 saved layouts reached"`).
  - Clicking closes the dropdown and opens `PromptModal`:
    - `title="Save layout"`
    - `label="Layout name"`
    - `placeholder="e.g. Review"`
    - `confirm-label="Save"`
    - Test IDs: `layout-save-modal-input`, `layout-save-modal-confirm`, `layout-save-modal-cancel`.
  - Validation errors (empty, `> 80` chars, matches a built-in name, or duplicate custom name
    case-insensitively) show a warning toast and keep the modal open.
  - On success, saves the layout, marks it active, closes the modal, and shows a success toast:
    `Saved layout "<name>".`
- **Keyboard & dismiss behavior**:
  - `Escape` closes the dropdown and returns focus to the trigger button.
  - `ArrowDown` / `ArrowUp` move focus across menu items; `Home` / `End` jump to first / last item.
  - Pointer down outside the menu or trigger, or window resize / submenu scroll, closes or
    repositions the menu cleanly.
  - Closing the View submenu closes the dropdown if open.

#### Empty Workspace Guard (All 3 Panes Hidden)

If the user manually toggles off all three panes on desktop (`!showDocuments && !showEditor &&
!showPreview`), `HomePage.vue` displays a centered minimal empty state inside
`homepage-main-content` (`data-testid="workspace-empty-panes"`):

- Copy: `"All workspace panes are hidden."`
- Button (`BaseButton`, `variant="secondary"`): **Restore Default layout**
  (`data-testid="workspace-restore-default-layout"`), which calls
  `layoutStore.applyLayout('builtin:default')`.

---

## 7) Architecture & File Map

| File | Responsibility |
|---|---|
| `frontend/src/utils/workspaceLayouts.js` (new) | Pure constants (`BUILTIN_LAYOUTS`, bounds, keys), width math (`normalizeWidths`, `redistributeOnHide`, `allocateOnShow`, `resizeSidebar`, `resizeEditorPreview`), snapshot matching, name validation, dimension formatting, row & localStorage serialization/sanitization, legacy `uiSettings` bootstrap |
| `frontend/src/store/layoutStore.js` (new) | Pinia store owning `customLayouts`, `widths`, `lastVisibleWidths`, `activeLayoutId`, local persistence, personal `settings` CRUD (`layout.preset.*`), `onRemoteChangesApplied` listener, and `applyLayout` / `saveCurrentLayout` / `deleteCustomLayout` / drag handlers |
| `frontend/src/store/uiStore.js` (modify) | Keep the 10 desktop workspace refs as the public reactive surface; stop syncing those 10 fields to `uiSettings` (preserve existing keys on read-merge-write for non-layout settings); notify `layoutStore` on pane/workspace toggles and provide an atomic `applyWorkspaceState()` setter |
| `frontend/src/components/LayoutMenuButton.vue` (new) | View submenu Layout dropdown trigger, teleported menu (Built-in, Saved with delete, Save current…), keyboard nav, and `PromptModal` integration |
| `frontend/src/components/SubMenuBar.vue` (modify) | Render `<LayoutMenuButton />` in the View submenu |
| `frontend/src/components/HomePage.vue` (modify) | Apply flex weights from `layoutStore` to the sidebar/content split; render the empty-panes restore prompt when all 3 panes are hidden |
| `frontend/src/components/SidebarWithResizer.vue` (modify) | Replace local `documentsWidth = ref(300)` with `layoutStore` flex sizing, drag math, and accessible keyboard resizer |
| `frontend/src/components/ContentArea.vue` (modify) | Replace local `editorWidth = ref(500)` with `layoutStore` flex sizing (fixing single-pane full width and drag measurement), and accessible keyboard resizer |

No backend files are modified.

---

## 8) Security & Privacy Review

| Threat | Mitigation |
|---|---|
| SQL injection via layout IDs or names | All queries against `settings` are parameterized (`?`); custom IDs are generated with `uuidv4()` and matched against `^layout\.preset\.[0-9a-f-]{36}$` |
| XSS via custom layout names | Rendered exclusively via Vue text interpolation (`{{ layout.name }}`), never `v-html` |
| Cross-Space leakage | Custom layouts read/write exclusively through `syncStore.personalRepository()`, never a Space repository |
| Payload bloat / DoS in `settings` | Layout names capped at 80 characters; at most 50 custom layouts per account; stored JSON validated against a fixed allow-listed schema and rejected if `> 4 KB` |
| Cross-account local state bleed | `localStorage` key is scoped to the authenticated user ID (`panino-workspace-layout:<userId>`) and stores no Document data or layout names |

---

## 9) Edge Cases

1. **Corrupted `localStorage` or `settings` row**: Malformed JSON or out-of-range widths in
   `localStorage` fall back cleanly to **Default** (`builtin:default`). A malformed
   `layout.preset.*` row in SQLite is logged and skipped without blocking valid layouts.
2. **Concurrent duplicate names created offline**: Two devices offline create two layouts both
   named `"Work"`. Because each has its own UUID row key, both survive sync; both appear in the
   Saved section (ordered by `createdAt` then `id`) and either can be applied or deleted. Name
   uniqueness is enforced at save time against currently loaded layouts.
3. **Remote deletion of the active custom layout**: Reloading custom layouts after sync clears
   `activeLayoutId` to `null` (label becomes **Custom**) while leaving the user's open panes and
   dimensions undisturbed.
4. **OverType and Typewriter mode reflow**: Switching layouts (e.g., 33% → 100% → 30%) changes
   the editor container width and line wrapping. OverType (`autoResize`) and `useTypewriter`
   (`ResizeObserver`) must recalculate cleanly with no misaligned highlight band or clipped scroll
   region (verified in browser tests).
5. **Scroll Sync activation on layout switch**: Switching to **Live Writing** sets `scrollSync =
   true`, `showEditor = true`, `showPreview = true`; `ContentArea`'s existing watcher attaches
   scroll listeners automatically.
6. **Heading link arrival (`?heading=...`)**: `ContentArea`'s existing watcher depends on
   `ui.showEditor` and `ui.showPreview` and continues to work unchanged when a layout hides
   Preview.
7. **Folder / Recent Documents dashboard**: While viewing a Folder or Recent Docs, `ContentArea`
   renders `FolderPreview`. Dragging the sidebar resizer updates `documents` width and scales the
   inactive `editor`/`preview` shares proportionally so opening a Document afterward honors the new
   sidebar width. If both Editor and Preview are hidden (`w_D = 100`), the rendered sidebar is
   clamped to `33.33%` on dashboard routes so `FolderPreview` stays visible.
8. **Viewport crossing `768px`**: Shrinking below `768px` switches to `PhoneShell`; widening back
   restores the desktop workspace from `layoutStore` without losing widths or active layout.
9. **Search shortcut (`Ctrl/Cmd+Shift+F`)**: When Documents is hidden (e.g. in **Live Writing** or
   **Focus**), pressing the shortcut reveals Documents at its restored width (or `25%`), scales
   remaining visible panes proportionally, and transitions the dropdown label to **Custom**.

---

## 10) Verification & Test Plan

### Unit Tests (`frontend/tests/unit/workspaceLayouts.test.js`)

- `normalizeWidths`: 1, 2, 3, and 0 visible panes; rounding remainder sums to exactly `100`;
  negative / `NaN` / `Infinity` inputs sanitized safely.
- `redistributeOnHide` and `allocateOnShow`: proportional scaling, `lastVisibleWidths` recall,
  fallback widths, clamping to `[15, 65]`.
- `resizeSidebar` and `resizeEditorPreview`: percentage calculation, minimum pixel clamping
  (standard 1280px and narrow 768px viewports), collapse threshold (`< 60px`), preservation of
  internal Editor/Preview ratio when resizing sidebar.
- `layoutsMatch`: exact match, within `±0.5%` tolerance, mismatch on width, pane visibility, or
  any of the 7 toggles.
- `layoutNameError`: empty/whitespace, `> 80` chars, case-insensitive duplicate against built-ins
  and custom layouts, valid names with trimmed whitespace.
- `formatLayoutDimensions`: all 4 built-ins plus custom combinations.
- `parseCustomLayoutRow` and `bootstrapFromLegacyUiSettings`: valid rows, missing fields, broken
  JSON, legacy `uiSettings` migration.

### Store Tests (`frontend/tests/unit/layoutStore.test.js`)

- Fresh user loads **Default** (`33.33 / 33.33 / 33.34`).
- Upgrading user with legacy `uiSettings` bootstraps visibility & toggles once into `localStorage`.
- `applyLayout` updates `uiStore` refs atomically, persists to `localStorage`, and does **not**
  write desktop fields to synced `uiSettings`.
- Manual pane toggle, workspace toggle, or drag transitions `activeLayout` to `null` (**Custom**)
  and persists locally.
- `saveCurrentLayout` writes `layout.preset.<uuid>` to personal `settings`, updates `customLayouts`,
  and activates the new layout; rejects invalid/duplicate names and >50 cap.
- `deleteCustomLayout` removes the row from `settings`; deleting the active layout clears
  `activeLayoutId` without altering visible panes.
- `onRemoteChangesApplied` reloads custom layouts on personal `settings` changes and ignores Space
  or non-`settings` changes.
- Account switch isolates `localStorage` and reloads custom layouts for the new user.

### Component Tests

- `frontend/tests/unit/layoutMenuButton.test.js`:
  - Renders active layout name and **Custom** state; collapses to icon-only when
    `ui.viewMenuCollapsed` is true.
  - Dropdown lists Built-in section, Saved section (when non-empty), dimension hints, and active
    checkmark.
  - Clicking a built-in or custom layout calls `applyLayout` and closes menu.
  - Clicking **Save current layout…** opens `PromptModal`, validates name, saves, and activates.
  - Clicking a custom layout's delete button confirms and deletes without applying the layout.
  - Disabled Save state when 0 panes are visible or cap reached.
  - Keyboard navigation (`ArrowDown`, `ArrowUp`, `Home`, `End`, `Escape`).
- `frontend/tests/unit/subMenuBarViewMenu.test.js`:
  - `LayoutMenuButton` renders inside the View submenu alongside Documents, Editor, Preview,
    Styles, and Collapse.

### Browser Validation

Run against the local dev stack (`http://localhost:5173`):

1. **Desktop `1280×800` (light & dark themes)**:
   - Fresh login shows **Default** (33/33/33%); verify measured bounding-box widths of Documents,
     Editor, and Preview are each ~1/3 of workspace width.
   - Switch to **Live Writing** → Documents hidden, Editor ~30%, Preview ~70%, Scroll Sync active.
   - Switch to **Focus** → Editor fills 100% width (no 500px leftover); verify OverType text wraps
     full width and Typewriter mode highlight aligns if enabled.
   - Switch to **Reading** → Documents ~25%, Preview ~75%.
   - Drag both resizers manually → label becomes **Custom**; reload page → exact dragged widths and
     toggles persist.
   - Drag Documents below 60px → collapses cleanly; press `Ctrl+Shift+F` → re-opens sidebar with
     search focused.
   - Save current layout as `"Review"` → appears under Saved, persists across reload, re-applies
     exact dimensions and toggles after switching away and back; delete `"Review"` → disappears
     while current workspace stays intact.
   - Hide all 3 panes → empty state appears with **Restore Default layout** button; clicking it
     restores 33/33/33%.
2. **Narrow desktop `800×720`**:
   - Verify all 3 panes fit without horizontal overflow and resizer clamping prevents collapse below
     usable width.
3. **Phone `375×812`**:
   - Verify `PhoneShell` renders normally with zero regressions and no desktop layout controls.

---

## 11) Future Follow-ups (Out of Scope for v1)

- **Rename & Update active layout** actions in the dropdown (or a Manage Layouts modal if the list
  of actions grows).
- **Double-click resizer** to equalize adjacent panes.
- **Keyboard shortcuts** to cycle or jump to pinned layouts.
- **Optional Typewriter mode integration** (e.g., opting a layout into turning Typewriter mode on).
