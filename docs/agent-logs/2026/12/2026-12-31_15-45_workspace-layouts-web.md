# Web Workspace Layouts — Implementation & Promotion to develop/main

- **Agent:** Antigravity
- **Started:** 2026-12-31 15:25 UTC+1
- **Status:** Complete (merged to `develop` & promoted to `main`)

## Objective

Implement desktop Web Workspace Layouts per `docs/specs/active/workspace-layouts.md`, verify with unit, store, component, and headless Chromium browser tests, then merge both `feature/workspace-layouts` and committed `feature/persistent-sessions` (`7b67d32`) into `develop`, verify the full suite, and promote `develop` into `main`.

## Progress

1. Created clean worktree `.worktrees/workspace-layouts` off `develop` (`39fcc89`) without touching the uncommitted `image-auth-cookie` changes in the main repo checkout.
2. Moved `docs/specs/proposed/workspace-layouts.md` → `docs/specs/active/workspace-layouts.md`.
3. Implemented pure layout domain math (`frontend/src/utils/workspaceLayouts.js`) and Pinia store (`frontend/src/store/layoutStore.js`) with split persistence: synced personal `settings` (`layout.preset.<uuid>`) for named custom layouts and per-user `localStorage` (`panino-workspace-layout:<userId>`) for device-local active layout, widths, visibility, and workspace toggles.
4. Updated `uiStore.js` with `registerLayoutBridge` / `applyWorkspaceState` and read-merge-write on `uiSettings` for non-layout preferences (`myNotesCollapsed`, `homeLayout`, `openNotesIn`, `noteSort`), stopping desktop workspace fields from clobbering synced `uiSettings`.
5. Built `LayoutMenuButton.vue` (teleported menu with Built-in + Saved sections, compact dimension badges, inline delete confirm, Save current layout `PromptModal`, full keyboard navigation, and dark mode styling) and wired it into `SubMenuBar.vue`.
6. Migrated `HomePage.vue`, `SidebarWithResizer.vue`, and `ContentArea.vue` to percentage-based flex weights, fixing the 500px single-pane bug and drag double-subtraction bug, adding the empty-workspace guard (`Restore Default layout`), and adding keyboard-accessible `role="separator"` resizers (`ArrowLeft`/`ArrowRight` ±2%, `Shift` ±5%).
7. Ran headless Chromium browser validation against Vite dev server (`http://localhost:5178/`). Caught and fixed two real browser issues:
   - Vue 3 `$el` on `BaseButton` pointed to its leading HTML comment node; wrapped `<BaseButton>` in `<span ref="wrapperRef">` so `getBoundingClientRect()` and outside-click detection always resolve the real `<button>`.
   - `:global(html[data-theme='dark'])` inside `<style scoped>` did not theme the `<Teleport to="body">` menu; moved `.pn-layout-*` styles to an unscoped `<style>` block and visually confirmed dark-mode rendering.

## Changes Made

- `frontend/src/utils/workspaceLayouts.js` (new)
- `frontend/src/store/layoutStore.js` (new)
- `frontend/src/store/uiStore.js` (modified)
- `frontend/src/components/LayoutMenuButton.vue` (new)
- `frontend/src/components/SubMenuBar.vue` (modified)
- `frontend/src/pages/HomePage.vue` (modified)
- `frontend/src/components/SidebarWithResizer.vue` (modified)
- `frontend/src/components/ContentArea.vue` (modified)
- `frontend/tests/unit/workspaceLayouts.test.js` (new)
- `frontend/tests/unit/layoutStore.test.js` (new)
- `frontend/tests/unit/layoutMenuButton.test.js` (new)
- `frontend/tests/unit/subMenuBarViewMenu.test.js` (new)
- `frontend/tests/unit/homePageRouteSelection.test.js`, `frontend/tests/unit/searchPanel.test.js` (updated store mocks for `layoutStore`)
- `docs/specs/active/workspace-layouts.md` (moved from `proposed/`)

## Tests

### Feature branch (`feature/workspace-layouts`)
- `npm run lint`: passed (0 errors, 0 warnings)
- `npm run test:fe`: 128/128 test files, 1501/1501 tests passed
- `npm --prefix frontend run build`: clean Vite production build (`3.95s`)
- Headless Chromium browser verification (`1280×800` light & dark, `800×720` narrow desktop, `375×812` phone):
  - Default: `1280px` workspace → Docs `425.95px`, Editor `422.95px`, Preview `423.09px` (~33.3% each)
  - Live Writing: Docs hidden, Editor `382.80px` (30%), Preview `893.20px` (70%)
  - Focus: Editor `1280px` (100%), Preview hidden
  - Reading: Docs `319.75px` (25%), Preview `956.25px` (75%)
  - Resizer drag → `Custom` (`440.36px`), Save as `"Review"`, full page reload restores `"Review"` at exact `440.36px`, Delete `"Review"` transitions cleanly to `Custom`
  - Empty-workspace guard renders and `Restore Default layout` restores `Default`
  - Narrow desktop `800×720`: `scrollWidth === clientWidth === 800` (zero horizontal overflow)
  - Phone `375×812`: no desktop layout menu rendered; `PhoneShell` intact
  - 0 uncaught page errors; light & dark menu screenshots visually inspected

### Merged `develop` (`feature/persistent-sessions` + `feature/workspace-layouts`)
- `npm run lint`: passed (0 errors, 0 warnings)
- `npm run test:shared`: 17/17 test files, 224/224 tests passed
- `npm run test:fe`: 129/129 test files, 1512/1512 tests passed
- `npm --prefix frontend run build`: clean Vite production build (`3.87s`)
- `npm run test:be` (Node 24 Docker image): 84/84 test files passed (1 skipped), 1327/1327 tests passed (1 skipped)

## Open Items / Notes

- Uncommitted `image-auth-cookie` changes in the main repo checkout on `feature/persistent-sessions` were intentionally left undisturbed; promotion merges the committed `feature/persistent-sessions` HEAD (`7b67d32`).
