# Native Desktop App (`panino-desktop`) — Waves 0–5 Implementation

- **Agent:** Antigravity (Lead Coordinator + Parallel Subagents + Read-Only `SA-Verifier`)
- **Start:** 2026-12-27 16:00
- **Status:** In progress (Wave 0A)
- **Branch:** `feature/desktop-native-app` (worktree `.worktrees/desktop-native-app`, branched from `develop` `39fcc89` + merged committed `feature/persistent-sessions` `7b67d32` without disturbing uncommitted work in the main checkout)
- **Spec:** [`docs/specs/active/desktop-native-app.md`](../../../specs/active/desktop-native-app.md)

## Objective

Build the complete native Windows & Linux desktop application (`panino-desktop`) end-to-end across Waves 0 through 5 with full Panino Web & iOS parity, upholding all §5 invariants, §8 parallelization & verifier gates, and §9 3-layer UI & screenshot verification gates.

## Progress

- [x] Inspected `git status` and environment (`rustc 1.92.0`, `cargo 1.92.0`, `node v22.17.1`, `gcc`, `cmake`, `flatpak`, `gh`, Intel `xe` GPU + `libvulkan_intel.so`, Wayland `wayland-0` + XWayland `:1`).
- [x] Created clean git worktree `.worktrees/desktop-native-app` on `feature/desktop-native-app` off `develop` (`39fcc89`) and merged committed `feature/persistent-sessions` (`7b67d32`) cleanly with zero conflicts; left parent checkout untouched.
- [x] Moved `docs/specs/proposed/desktop-native-app.md` → `docs/specs/active/desktop-native-app.md` and initialized `ios/` submodule.
- [ ] Wave 0A (`panino`): Generalized native contract builder, backward-compatible `shared/` hooks, §6 backend/web prerequisites + tests.
- [ ] Gate 0.0 & Wave 0B (`desktop/`): Create `kriscamilleri/panino-desktop` private repo & submodule, 4-crate workspace skeleton, and 4 technical de-risking spikes + Gate 0.Verify.
- [ ] Wave 1 (`panino-core`): Complete headless core + Gate 1.Verify.
- [ ] Wave 2 (`panino-desktop` Alpha): Shell, Workspace Layouts, Library Sidebar, Editor, Blitz Preview + Gate 2.Verify (incl. Layer 3 Light & Dark screenshots).
- [ ] Wave 3: Power features (Styles, PDF, Diffs, Conflicts, Revisions, Templates, Globals, ToC, Image Manager, Import/Export) + Gate 3.Verify.
- [ ] Wave 4: Shared Spaces, Live Yjs Collaboration, Server-Backed Add-ons (`ai`, `github`, `odoo`) + Gate 4.Verify.
- [ ] Wave 5: OS integrations, Hardware-Vulkan Flatpak + Strict Snap + Windows installer + Gate 5.Verify.

## Changes Made

*(Updated at each wave gate.)*

## Tests & Benchmarks

*(Updated at each wave gate.)*

## Verified Screenshots (Layer 3)

*(Updated at Gates 2, 3, 4, and 5.)*

## Open Items / Notes

- Host environment: Docker daemon is not running in this container (`DOCKER BLOCKED/OFF`); Node `v22.17.1` is installed (`.nvmrc` is `24.19.0`); `weston`/`sway`/`Xvfb` are not installed, while live Wayland (`wayland-0`), XWayland (`:1`), Intel `xe` hardware Vulkan (`libvulkan_intel.so`), and ImageMagick `import` are present.
