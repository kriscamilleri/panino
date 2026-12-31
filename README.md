# Panino ~ A Pretty Neat Note & Document Management App

A local-first Markdown note and document management app for web and iOS with offline SQLite storage, optional CR-SQLite sync, real-time Shared Spaces, styled PDF export, and a built-in AI/MCP API.

- **Website:** [panino.sh](https://panino.sh)
- **Web App:** [app.panino.sh](https://app.panino.sh)
- **Documentation:** [docs.panino.sh](https://docs.panino.sh)
- **Pricing:** Free & open source with **no premium tier** — supported by voluntary donations on [Patreon](https://patreon.com/panino).

## User Guide

### Features
- 🌐 **Progressive Web App + Native iOS/iPadOS** — Install on desktop/mobile web or use the native SwiftUI iOS app
- 💾 **Local-first SQLite storage** — SQLite WASM + OPFS in the browser and native SQLite on iOS
- 🔄 **Multi-device CR-SQLite sync** — Built-in sync across devices with three-way merge
- 🤝 **Shared Spaces & live collaboration** — Email invitations, owner/editor roles, and real-time Yjs editing with presence indicators
- ✍️ **Markdown + WYSIWYG toolbar** — Live preview, interactive checklists, Typewriter mode, and auto-generated table of contents (`[TOC]`)
- 🏷️ **Coloured YAML tags & `[[Document]]` links** — Custom tag colours, wiki-style autocomplete links, and backlinks
- 🎙️ **Speech dictation** — Dictate directly into the active document
- 🎨 **Preview & Print CSS styles** — Separate screen and A4/Letter PDF print stylesheets with headers, footers, and page numbers
- 📄 **Reusable templates & global variables** — Front-matter metadata variables and workspace-wide placeholders
- 🤖 **Built-in REST API v1 & MCP server** — Connect Claude, ChatGPT, Cursor, or scripts with scoped API keys and revision history
- ☁️ **Add-ons** — Automated GitHub repository backup and optional Odoo ERP integration
- 🖼️ **Image library & revision history** — UUID image uploads, visual revision diffs, and safe Trash restore
- 📦 **Multi-format import/export** — Markdown, HTML, DOCX, PDF, Panino JSON, StackEdit JSON, and Markdown ZIP
- 🌗 **Persistent light and dark appearance** — Synced workspace appearance across views

### Documents

Open `Recent Documents` or a folder to browse and resume your work from Panino's document
dashboard. The same dashboard is available across the workspace, so you can create, find, sort,
and organize documents without leaving the current scope.

The document dashboard includes:
- Quick filtering by document title, folder path, or document excerpt.
- Sorting by modified or created date, with newest- and oldest-first options.
- Pinned documents and a `Pinned` filter to focus on them.
- A `Continue Writing` rail with up to three recently modified pinned documents.
- Creating a blank document or choosing `New from Template`, with new documents placed in the
  currently open folder when applicable.

### Appearance

Use the `Dark` or `Light` control in the navigation bar to choose the workspace appearance.
Panino remembers the preference in the current browser, so it is restored on your next visit
without changing your documents or sync data.

The selected appearance applies across the workspace, including navigation, dialogs, controls,
the markdown editor, and rendered preview. On desktop, the navigation labels can also be
collapsed to keep more room for your workspace; mobile navigation keeps the controls compact.

### Dictate

Open `Tools -> Dictate` with a document selected to speak directly into the active editor. Panino uses the browser's speech recognition support, inserts finalized transcript text at the cursor, and keeps the control in the Tools menu alongside the other document-dependent actions.

Dictation includes:
- One-click start and stop from the Tools menu.
- Live recording feedback with an elapsed timer and waveform.
- Direct insertion into the current document without leaving the editor.
- Browser-level microphone permission handling and unsupported-browser feedback.

### Print

Open `Tools -> Print` with a document selected to move from editing into print preparation. Panino generates a live PDF preview and gives you a separate print-focused style editor, so you can tune the exported layout without changing the on-screen reading experience.

Print customization includes:
- Typography and element-level styling for headings, text, lists, links, tables, code blocks, and images.
- Header and footer controls, including alignment, font size, color, and custom HTML.
- Page layout settings such as page numbers, side margins, header/footer height, and custom print CSS.
- A live PDF preview so you can iterate on the final output before printing or saving.

### Import

Open `Tools -> Import` to bring existing documents and document data into Panino. The import dialog is designed for both quick migrations and raw data recovery, so you can either drop in a file or paste content directly.

Import supports:
- Drag-and-drop JSON uploads.
- Manual file selection from disk.
- Pasting JSON directly into the dialog.
- StackEdit-formatted JSON when you enable the StackEdit import option.

This makes it practical both to restore a previous export and to migrate content from StackEdit-style backups.

### Export

Open `Tools -> Export` to download your workspace in the format that fits your goal. Exports are intended for backup, migration, sharing with other tools, or keeping a markdown copy of your documents outside the app.

Each export includes your document structure and supporting data in a different shape:

- `Panino JSON` for a full Panino backup or migration.
- `StackEdit JSON` for compatibility with StackEdit.
- `Markdown ZIP` for documents as `.md` files in their folder structure, including exported images and metadata.

Panino exports more than document bodies alone. Depending on the format, exports can also include folders, images, settings, and variables so the result is useful for restoring or moving a full workspace.

### Backup

Open `Tools -> Backup` to push a full snapshot of your documents, folders, and images to GitHub. The backup flow is built around a one-time GitHub connection, after which you can select an existing repository or create a new private repository directly from the modal.

The backup workflow includes:
- Connecting or disconnecting your GitHub account.
- Choosing an existing repository with push access.
- Creating a new private repository for backups.
- Running a manual backup immediately.
- Viewing backup status details such as the selected repository, next scheduled backup time, last backup time, last commit SHA, warnings, and errors.

Automatic backups are checked after sync activity rather than by a standalone cron job. Once GitHub is connected and a repository is selected, Panino can perform a daily backup when the last one is older than 24 hours.

### Images

Open `Tools -> Images` to manage the image library attached to your account. This view is useful when you want to understand storage usage, clean up unused assets, or inspect what images are already available for documents.

The image manager provides:
- Thumbnail previews alongside filename, MIME type, size, created date, and usage count.
- Search by filename.
- Sorting by newest, oldest, largest, or smallest.
- Pagination controls for browsing larger libraries.
- Single-image deletion and bulk deletion for selected items.

Because image management is backed by the server-side image library, this tool is intended for connected use rather than purely offline editing.

### Revisions

Open `Tools -> Revisions` with a document selected to inspect that document's saved history over time. Panino shows a list of stored revisions and lets you compare an older revision against the document's current content before deciding what to keep.

Revision history is designed for:
- Reviewing older saved states of the current document.
- Comparing past content against the latest version with a line-based diff view.
- Saving a manual version when you want to preserve a milestone explicitly.
- Restoring a selected revision back into the current document.
- Loading older revisions when the document has a longer history than the first page shows.

This makes revision history useful both for recovery and for intentional versioning during larger edits.

Panino keeps dense short-term history and gradually thins older automatic snapshots:
- Revisions from the most recent 48 hours are kept in full.
- After 48 hours, automatic revisions are pruned down to at most one retained revision per calendar day.
- Manual saved versions are not thinned by the daily pruning rule.
- An overall cap of 200 revisions per document still applies, so very old revisions can be removed once that limit is exceeded.

### Variables

Open `Tools -> Variables` to manage global placeholders that can be reused across your documents. These are useful for values you want to define once and reference repeatedly, such as organization names, addresses, authors, or recurring labels.

Variables support:
- Adding named values that become available across the workspace.
- Editing or deleting existing entries from a single list.
- Reusing the same placeholder in multiple documents.
- Overriding a global value inside a specific document by defining the same key in front matter.

This allows you to combine workspace-wide defaults with per-document customization.

Panino also supports document-level variables defined in a YAML-style front-matter block at the very top of a document. The block is not rendered in the preview or PDF, and you can reference any variable in the document using `{{ Variable Name }}`.

Example:

```markdown
---
layout: post
title: Hit by a Bus
subtitle: The artful management metaphor
author: Kris Camilleri
tags: ['Communication', 'Best practices', 'Artful Management Metaphors']
timeToRead: 5'30"
---

# {{ title }}

By {{ author }}

Reading time: {{ timeToRead }}
```

Global placeholders:
- `{{ GLOBAL_DATE }}`
- `{{ GLOBAL_TIME }}`

## Developer Guide

### Quick Start

### Prerequisites
- Docker & Docker Compose

### Production
```bash
docker compose up -d
```

### Development
```bash
docker compose -f docker-compose.dev.yml up --build
```

For faster frontend development, you can run the frontend locally:
```bash
cd frontend
npm install
npm run dev
```

#### Without Docker (native)

Use this when Docker is not available, for example in a sandboxed container where the Docker
daemon cannot start ("iptables ... Permission denied"). It needs Linux x86_64 (the vendored
CR-SQLite extension), the exact Node version in `.nvmrc`, and a C/C++ toolchain with Python 3 to
build `better-sqlite3`.

```bash
# 1. Node: install the version pinned in .nvmrc (nvm, fnm, or the nodejs.org tarball)
nvm install "$(cat .nvmrc)"   # or: curl https://nodejs.org/dist/v$(cat .nvmrc)/node-v$(cat .nvmrc)-linux-x64.tar.xz

# 2. Dependencies, in the same order as the backend Dockerfile
(cd shared && npm ci --omit=dev)
(cd backend/api-service && npm ci && npm run native:setup)   # builds better-sqlite3, fetches Puppeteer's Chrome
(cd frontend && npm ci)

# 3. Backend on :8000 (dev defaults; JWT_SECRET falls back to a dev value)
cd backend/api-service
NODE_ENV=development FRONTEND_URL=http://localhost:5173 \
  PUBLIC_API_BASE_URL=http://localhost:8000 INTERNAL_API_URL=http://localhost:8000 \
  AI_ADDON_ENABLED=true ODOO_INTEGRATION_ENABLED=true \
  ODOO_CREDENTIAL_ENCRYPTION_KEY=dev-only-odoo-credential-key-not-for-production \
  node index.js

# 4. Frontend on :5173 (separate terminal)
cd frontend
VITE_API_SERVICE_URL=http://localhost:8000 VITE_TURNSTILE_SITE_KEY= npx vite --host 127.0.0.1 --port 5173
```

Notes:

- The backend does not read the root `.env` itself (Docker Compose passes it in), so a native run
  uses only the variables you set on the command line. With no `TURNSTILE_SECRET_KEY` the backend
  skips the captcha check, and an empty `VITE_TURNSTILE_SITE_KEY` hides the widget, so local
  signup works without Cloudflare.
- No SMTP server runs by default, so verification and password-reset emails go nowhere. Start
  MailHog (`localhost:1025`, web UI on `:8025`) and add `SMTP_HOST=localhost SMTP_PORT=1025` if you need them.
- Puppeteer's Chrome (PDF export, headless browser checks) needs the shared libraries listed in
  `backend/api-service/Dockerfile`. If it fails with `libnspr4.so: cannot open shared object file`,
  install them with your package manager, for example
  `sudo apt-get install libnss3 libnspr4 libgbm1 libgtk-3-0 libasound2t64 libxss1 libxtst6 fonts-liberation`.
  Without root, unpack the same packages' `.deb` files (`dpkg-deb -x pkg.deb <dir>`) into a
  scratch directory and start the backend and tests with
  `LD_LIBRARY_PATH=<dir>/usr/lib/x86_64-linux-gnu`. Check what is still missing with
  `ldd <chrome> | grep "not found"`.
- With no fonts installed (no `/etc/fonts`), Chrome lays every PDF out as a single page, and the
  page-count tests fail on unchanged code. Unpack `fonts-liberation` too and point
  `FONTCONFIG_FILE` at a minimal `fonts.conf` whose `<dir>` is the unpacked
  `usr/share/fonts`.
- `backend/api-service/data/` is hardcoded in `db.js`. To keep a throwaway dev run away from a
  checkout's existing databases, run the backend from a copy of `backend/api-service` (symlink
  its `node_modules`, and put `shared/` next to it).

#### Signing in locally

There is no seeded account. Open `http://localhost:5173/#/signup` and create one; any email works
because sign-up does not need email verification. The app uses hash routing, so pages are
`/#/login`, `/#/signup`, and so on (without the `#`, `/signup` just redirects to the sign-in page).
A successful sign-in lands on `/#/` with your name in the top bar and **Sync On**.

### Testing and code quality

All commands run from the repository root:

```bash
npm run doctor      # check your environment before anything else
npm run lint        # ESLint across frontend and backend
npm run test:fe     # frontend tests (runs on the host, fast)
npm run test:be     # backend tests (runs in Docker on Node 24)
npm test            # both suites (does not run lint)
```

Backend tests run inside the Node 24 image defined by
`backend/api-service/Dockerfile.test`, because `better-sqlite3` is a native module built
against a specific Node ABI (the CR-SQLite extension is a SQLite loadable extension, not
Node-ABI bound). Running them on a host with a different Node major fails with an ABI
mismatch — that is an environment condition, not a broken test. The repo pins the intended
version in `.nvmrc`; if you are on Node 24 you can use `npm run test:be:host` to skip Docker,
after running `npm run native:setup` in `backend/api-service` once to build the native
`better-sqlite3` addon and fetch Puppeteer's browser (see `backend/api-service/.npmrc`).

`npm run lint` must report zero errors. Warnings are advisory.

CI runs the same three checks — `lint`, `frontend`, `backend` — on every pull request
targeting `develop` or `main`, and again on a push to `main` before the deploy job starts.

#### Environment Variables

You need to create two environment files to run the application.

#### 1. Root (`/.env`)

This file should be placed in the root directory of the project. It configures the backend services, deployment scripts, and email settings.

```ini
# A long, random, secure string for signing authentication tokens.
JWT_SECRET=generate_a_strong_random_secret
# Cloudflare Turnstile secret used for server-side verification.
TURNSTILE_SECRET_KEY=0x4...SECRET...VI
# Cloudflare Turnstile site key. Needed when running the frontend through docker compose in development.
VITE_TURNSTILE_SITE_KEY=0x4...SITEKEY...f0
# The public URL of your frontend (e.g., https://notes.example.com)
FRONTEND_URL="https://panino.sh"
# The public URL of the API after proxying. This is used to generate the OAuth callback URL.
PUBLIC_API_BASE_URL="https://panino.sh/api"
# Domain name used by the Nginx setup script (e.g., notes.example.com)
DOMAIN="panino.sh"
# Your email address for Let's Encrypt SSL certificate registration.
EMAIL="your-email@example.com"
# --- GitHub OAuth (for GitHub Backup) ---
# One GitHub OAuth app per deployment. For panino.sh, the callback URL should be:
# https://panino.sh/api/addons/github/callback
GITHUB_CLIENT_ID=Iv1.yourgithubclientid
GITHUB_CLIENT_SECRET=your_github_oauth_client_secret
# --- SMTP Server Settings (for password resets) ---
# Hostname of your SMTP server.
SMTP_HOST=smtp.mailgun.org
# Port of your SMTP server (e.g., 587 for TLS, 465 for SSL).
SMTP_PORT=587
# Username for your SMTP server.
SMTP_USER=postmaster@yourdomain.com
# Password or API key for your SMTP server.
SMTP_PASS=your_smtp_password
# The "From" address for emails sent by the application.
SMTP_FROM="Panino <noreply@panino.sh>"
# (Optional) Set to true to skip Let's Encrypt setup and handle SSL manually.
SKIP_SSL=false
```
### 2. Frontend (`/frontend/.env`)

This file is used when running the frontend directly with Vite instead of through Docker Compose. The deployment script (deploy.sh) can generate a production version of this for you, but you may need to create it manually for local development.

```ini
# The backend API URL used by the frontend during development.
VITE_API_SERVICE_URL="http://localhost:8000"
# Your public site key from the Cloudflare Turnstile dashboard.
VITE_TURNSTILE_SITE_KEY=0x4...SITEKEY...f0
```

> #### Where to Get Keys
> - JWT_SECRET: You should generate this yourself. A good method is to run openssl rand -hex 32 in your terminal.
> - TURNSTILE_SECRET_KEY & VITE_TURNSTILE_SITE_KEY: These are obtained for free from the Cloudflare Turnstile dashboard after you add your site.
> - GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET: Create a GitHub OAuth App in GitHub Developer Settings. For the deployed Panino instance at `panino.sh`, use homepage URL `https://panino.sh` and authorization callback URL `https://panino.sh/api/addons/github/callback`.
> - SMTP_*: These settings are provided by your email service (e.g., Mailgun, SendGrid, Amazon SES, or your personal email provider).

### GitHub Backup OAuth Setup

Panino's GitHub Backup is an add-on: setting `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` offers it
on the server, and each user switches it on in `Settings -> Add-ons`. It uses a standard GitHub OAuth App.
Users who connected GitHub before backup became an add-on have it switched on for them, so their
daily backup carries on. Tokens are encrypted with `GITHUB_TOKEN_ENCRYPTION_KEY`, or with `JWT_SECRET`
when that is unset (as in the shipped `docker-compose.yml`). Changing whichever key is in use disconnects
every user, who then has to connect GitHub again.

### How automatic backups run

Automatic GitHub backups are not scheduled with a cron job or a standalone background timer. Instead, they are checked opportunistically after a successful sync for that user.

- Panino checks backup eligibility after sync activity.
- A backup only runs when GitHub is connected, a repository is selected, automatic backups are enabled, and the previous backup is more than 24 hours old.
- Manual backups use the same backup pipeline, but start immediately from `Tools -> Backup`.

This means automatic backups are effectively "once per day while the user is active and syncing," not "once per day regardless of activity."

### Production (`panino.sh`)

Create a GitHub OAuth App with:

- Application name: `Panino`
- Homepage URL: `https://panino.sh`
- Authorization callback URL: `https://panino.sh/api/addons/github/callback`

Set these values in the root `.env` used by production:

```ini
FRONTEND_URL="https://panino.sh"
PUBLIC_API_BASE_URL="https://panino.sh/api"
GITHUB_CLIENT_ID=Iv1.yourgithubclientid
GITHUB_CLIENT_SECRET=your_github_oauth_client_secret
```

Then restart the backend container:

```bash
docker compose up --build -d api-service
```

### Local development

Use a separate GitHub OAuth App for local testing:

- Homepage URL: `http://localhost:5173`
- Authorization callback URL: `http://localhost:8000/addons/github/callback`

Example local `.env` additions:

```ini
FRONTEND_URL="http://localhost:5173"
PUBLIC_API_BASE_URL="http://localhost:8000"
GITHUB_CLIENT_ID=Iv1.localdevclientid
GITHUB_CLIENT_SECRET=your_local_dev_client_secret
```

### Verification

After configuration:

1. Log into Panino.
2. Switch on `GitHub backup` in `Settings -> Add-ons`, then open `Tools -> Backup`.
3. Click `Connect GitHub`.
4. Authorize the app on GitHub and return to Panino.
5. Select or create a repository, then run `Back Up Now`.

### Technology Stack

**Frontend:**
- Vue 3, Vite, Tailwind CSS, Pinia
- Vendored CR-SQLite WASM runtime with `wa-sqlite` and `xplat-api` support modules for the local
  database
- MarkdownIt for rendering

**Backend (optional):**
- Node.js, Express, better-sqlite3 12.11.1 (SQLite 3.53.2)
- Vendored CR-SQLite loadable extension built from the maintained fork
- WebSocket for sync notifications
- JWT authentication
- Puppeteer for PDF generation

### CR-SQLite Runtime

Panino vendors its CR-SQLite runtimes instead of installing the unmaintained
`@vlcn.io/crsqlite` packages. The browser uses the committed CR-SQLite, `wa-sqlite`, and
`xplat-api` modules from `frontend/src/vendor/`; the server loads the committed
`backend/api-service/native/crsqlite.so` extension, built against the fork's SQLite 3.53.4
headers. The backend extension is built for Linux x86_64. On another platform, provide a
compatible build through `CRSQLITE_EXT_PATH`.

The frontend's integration dependency `async-mutex` remains installed from npm. Treat a
CR-SQLite or SQLite rebuild as a sync compatibility change and run the frontend and backend test
suites before deploying it.

### Architecture

Documents are stored locally in SQLite using WebAssembly. The app functions completely offline. When backend sync is enabled, changes are replicated using CR-SQLite's conflict-free replication to a per-user database on the server. WebSocket connections provide real-time sync notifications.

Deeper reference lives under `docs/`:

| Topic | Where |
|---|---|
| How CR-SQLite sync actually works, and its failure modes | [`docs/architecture/crsqlite-sync.md`](docs/architecture/crsqlite-sync.md) |
| Database schema and the `/sync` wire contract | [`docs/architecture/data-model.md`](docs/architecture/data-model.md) |
| Deployment, Nginx, and Docker volumes | [`docs/runbooks/deployment.md`](docs/runbooks/deployment.md) |
| Responding to a sync incident | [`docs/runbooks/sync-incident-response.md`](docs/runbooks/sync-incident-response.md) |
| Contributing conventions for AI agents and humans | [`AGENTS.md`](AGENTS.md) |

## License

AGPL-3.0 - See [LICENSE](LICENSE) for details.
