# Fix VPS Deploy Failure (`ENOSPC` during Docker Build)

- **Agent:** Antigravity
- **Started:** 2026-12-31 16:23 UTC+1
- **Status:** In progress (deploying fix to verify VPS recovery)

## Objective

Investigate and fix the failed `Deploy to VPS` GitHub Actions run (`52986329990`) after promoting `persistent-sessions` and `workspace-layouts` to `main`.

## Root Cause

1. All 5 CI test/build jobs (`lint`, `shared`, `frontend`, `backend`, `build`) passed.
2. On the VPS, `sudo ./deploy.sh` failed at `docker compose up --build -d api-service` with:
   `DefaultProvider: ENOSPC: no space left on device, write` (while downloading `chrome-headless-shell`).
3. Checking prior deploy logs showed:
   - On 2026-11-29 (last successful deploy, run `46314491060`), the VPS already reported `Disk after cleanup: 693M free (97% used)`.
   - On 2026-12-27 (run `52125812863`), the floating `node:24-bookworm-slim` base image digest refreshed (`sha256:873f586f...` → `sha256:57701ab7...`), busting Docker layer 1 and forcing a full rebuild of `apt-get` + `npm ci` + Puppeteer, which failed with `ENOSPC`.
   - `deploy.sh` only pruned `docker images --filter dangling=true` *after* a successful build and never ran `docker builder prune`, so BuildKit cache grew unbounded and prevented self-recovery once free space dropped below ~1.5 GiB.
   - `deploy.sh` also published `frontend/dist` and reloaded Nginx *before* building the backend image, leaving frontend and backend temporarily out of sync whenever the Docker build failed.
   - Production `backend/api-service/Dockerfile` still downloaded both full Chrome and `chrome-headless-shell` (unlike `Dockerfile.test`) and retained `/root/.npm` cache inside image layers (~550 MB extra per build).

## Changes Made

- `deploy.sh`:
  - Added pre-build disk reporting (`df -h /`, `docker system df`) and `docker builder prune -f --keep-storage=1GB` before building `api-service`.
  - When free root disk space is `< 3 GiB`, reclaims BuildKit cache (`docker builder prune -af`), unused Docker images (`docker image prune -af`, never touching the running container's image or volumes), stopped containers (`docker container prune -f`), and `/root/.npm` cache before starting the build.
  - Reordered deployment so `docker compose build api-service` runs *before* copying `frontend/dist` to `/var/www/<DOMAIN>/dist` and reloading Nginx; then swaps the container via `docker compose up -d --no-build api-service`.
  - Added `docker builder prune -f --keep-storage=1GB` to post-deploy cleanup alongside the existing rollback-preserving dangling-image cleanup.
- `backend/api-service/Dockerfile`:
  - Matched `Dockerfile.test`: set `PUPPETEER_CHROME_SKIP_DOWNLOAD=true`, symlinked `chrome-headless-shell` to `/usr/local/bin/chrome-headless-shell`, and set `PUPPETEER_EXECUTABLE_PATH=/usr/local/bin/chrome-headless-shell`.
  - Added `Acquire::Retries=5` to `apt-get update` and cleaned `/root/.npm` + `/tmp/*` inside the same `RUN` layers.
- `.dockerignore`:
  - Excluded `.worktrees`, `docs/`, `ios/`, and `desktop/` from Docker build context.

## Tests

- `bash -n deploy.sh`: passed
- Local production Docker build (`docker build -f backend/api-service/Dockerfile -t panino-api-service:verify .`): built cleanly in 46.8s, final image size `1.10 GB` (`1,103,821,559` bytes)
- In-container Puppeteer PDF smoke test (`page.pdf({ format: 'A4' })`): succeeded (`6880` PDF bytes)
- Live `Deploy to VPS` workflow run: pending push to `main`
