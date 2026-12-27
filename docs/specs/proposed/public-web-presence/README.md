# Retained Candidate Media Assets — Public Web Presence

> Companion assets for [`../public-web-presence.md`](../public-web-presence.md).
> Captured on 2026-12-27 against a live ephemeral Panino dev stack (`SHARED_SPACES_ENABLED=true`,
> `LIVE_SESSIONS_ENABLED=true`, `CONTENT_MERGE_WRITEBACK_ENABLED=true`) using a throwaway
> freelancer persona (**Maya Lin** + collaborator **Sam Rivera**). Zero real user data.

---

## Asset Inventory

| File | Role on `panino.sh` | Format / Dimensions | Size | Production Notes |
|---|---|---|---|---|
| `panina-recipe.webm` | Hero Card 1 (`▶ Write & format`, default autoplay loop): writing a Classic Maltese Panina recipe, pasting sandwich photo via URL, Ingredients checklist with 1st item checked, adding coloured `#recipe` tag via front matter | VP9 WebM · 1280×800 | ~801 KB | Pair with H.264 `.mp4` fallback (`ffmpeg -i panina-recipe.webm -c:v libx264 -pix_fmt yuv420p -movflags +faststart`) for Safari / older iOS WebViews |
| `panina-recipe-poster.png` | Poster frame for `panina-recipe.webm` & reduced-motion fallback | PNG · 1280×800 | ~280 KB | Convert to WebP (`~75 KB`) + AVIF in `site/` build |
| `live-sync.webm` | Hero Card 2 (`▶ Live sync`): Shared Space (`Pickled Gherkins`), unbroken 3-item checklist, Sam typing `"let me find jamming session photo i took"`, pasting photo URL, backspacing note, adding quote block with date/location, switching cleanly to Dark Mode (unpressed `Light` button) | VP9 WebM · 1280×800 | ~524 KB | Pair with H.264 `.mp4` fallback; set `preload="metadata"` on second card so initial LCP stays fast |
| `live-sync-poster.png` | Poster frame for `live-sync.webm` | PNG · 2560×1600 (2×) | ~531 KB | Downscale/export responsive WebP (`1280w`, `1920w`) |
| `spaces-manage.png` | Hero Card 3 (`Spaces`): Manage Spaces screen showing Invite an editor, Members (`Maya Lin`, `Sam Rivera` with Transfer/Remove), Pending invitations (`jamie@pickledgherkins.band` with Revoke), and Danger zone | PNG · 2560×1600 (2×) | ~169 KB | Convert to WebP/AVIF for production |
| `dark-mode.png` | Hero Card 4 (`Dark mode`): Full Panino dark theme with Pickled Gherkins Launch doc, coloured tags, live session avatars, jamming photo, quote block, and unpressed `Light` toggle | PNG · 2560×1600 (2×) | ~517 KB | Captured with dark-mode preview CSS override via `View → Styles`; see spec §3.3 for follow-up fix in `frontend/src/assets/main.css` |
| `templates.png` | Hero Card 5 (`Templates`): Freelancer templates manager (`Client Proposal`, `Discovery Call Notes`, `Statement of Work`, `Invoice Cover Sheet`) | PNG · 2560×1600 (2×) | ~164 KB | Convert to WebP/AVIF for production |
| `wysiwyg-editor.png` | Hero Card 6 (`WYSIWYG editor`) & Desktop/Tablet UI comparison card: full Editor formatting toolbar open above inline-formatted Markdown & live preview | PNG · 2560×1600 (2×) | ~412 KB | Convert to WebP/AVIF for production |
| `mobile-freelancer.png` | Bento Card 1 & Mobile Web UI comparison card: real Panino mobile web UI with `All notes` / `Shared` filter, coloured tags, checklists, and shared space labels | PNG · 780×1688 (2×) | ~225 KB | Convert to WebP/AVIF (`480w`, `780w`) |

---

## Remaining Asset Before Production Launch

| Asset | Purpose | How to Capture |
|---|---|---|
| `ios-native.png` | Native iOS & iPadOS card in the Multi-Device UI Comparison section | Capture on macOS from Xcode Simulator (`ios/` submodule) running the same Pickled Gherkins / freelancer seed data so visual continuity matches Desktop & Mobile Web |
| `og-image.png` | OpenGraph & Twitter/X social sharing card (`1200×630`) | Generate cleanly from `panina-recipe-poster.png` / `wysiwyg-editor.png` + `panino` wordmark on `#FAF8F4` / `#FFFFFF` card |
| Raster favicons (`favicon.ico`, `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-icon-512.png`) | Cross-browser favicons, Apple Touch Icon, PWA icons | Render from the reworked pure-vector `shared/brand/logo-mark.svg` (Phase 1 prerequisite; replaces placeholder `frontend/public/icon.svg`) and sync into `site/`, `docs-site/`, `frontend/public/icons/`, and `ios/` `AppIcon.appiconset` |

---

## Third-Party Photography Used Inside Demo Documents

Both external images inserted via URL inside the live recordings are royalty-free Unsplash photographs (Unsplash License — free for commercial and non-commercial use without permission):

- **Classic Maltese Panina sandwich:** `https://images.unsplash.com/photo-1509722747041-616f39b57569`
- **Acoustic guitar jamming session:** `https://images.unsplash.com/photo-1510915361894-db8b60106cb1`
