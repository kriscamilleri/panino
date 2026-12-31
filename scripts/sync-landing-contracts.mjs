#!/usr/bin/env node
/**
 * Syncs checksummed contracts from the parent Panino repository into the
 * standalone `landing/` submodule (`landing/synced/`) so Cloudflare Pages
 * can build `panino.sh` and `docs.panino.sh` without checking out the parent repo.
 *
 * Usage:
 *   node scripts/sync-landing-contracts.mjs          # sync files + write manifest
 *   node scripts/sync-landing-contracts.mjs --check  # verify no drift (exits non-zero on drift)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const landingDir = path.join(rootDir, 'landing');
const checkOnly = process.argv.includes('--check');

if (!fs.existsSync(path.join(landingDir, '.git'))) {
  if (checkOnly) {
    console.log('landing/ submodule is not initialized; skipping contract drift check.');
    process.exit(0);
  }
  console.error('landing/ submodule is not initialized.');
  process.exit(1);
}

const syncedDir = path.join(landingDir, 'synced');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

// Export live OpenAPI 3.1 JSON from backend/api-service/addons/ai/openapi.js.
// When backend/api-service/node_modules isn't installed locally (e.g. a clean worktree),
// stub bare runtime-only packages (like multer) and map @panino/content-merge directly to shared/
// so openapi.js can export its static route metadata without booting Express.
async function buildOpenApiJson() {
  const backendNm = path.join(rootDir, 'backend', 'api-service', 'node_modules');
  if (!fs.existsSync(backendNm)) {
    const sharedDirUrl = pathToFileURL(path.join(rootDir, 'shared')).href;
    const sharedPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'shared', 'package.json'), 'utf8'));
    const exportMap = sharedPkg.exports || {};
    const loaderSource = `
      import fs from 'node:fs';
      import { fileURLToPath } from 'node:url';
      const EXPORT_MAP = ${JSON.stringify(exportMap)};
      const SHARED_URL = ${JSON.stringify(sharedDirUrl)};
      const stubExports = new Map();
      export async function resolve(specifier, context, nextResolve) {
        if (specifier === '@panino/content-merge' || specifier.startsWith('@panino/content-merge/')) {
          const key = specifier === '@panino/content-merge' ? '.' : './' + specifier.slice('@panino/content-merge/'.length);
          const rel = EXPORT_MAP[key];
          if (rel) return { url: SHARED_URL + '/' + rel.replace(/^\\.\\//, ''), shortCircuit: true };
        }
        try {
          return await nextResolve(specifier, context);
        } catch (err) {
          if (!specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('node:') && !specifier.startsWith('file:')) {
            const set = new Set();
            if (context.parentURL && context.parentURL.startsWith('file:')) {
              const src = fs.readFileSync(fileURLToPath(context.parentURL), 'utf8');
              const lines = src.split('\\n');
              for (const line of lines) {
                if (!line.includes(specifier)) continue;
                const open = line.indexOf('{');
                const close = line.indexOf('}', open + 1);
                if (open !== -1 && close !== -1) {
                  for (const part of line.slice(open + 1, close).split(',')) {
                    const name = part.trim().split(/\\s+as\\s+/)[0].trim();
                    if (/^[A-Za-z_$][\\w$]*$/.test(name)) set.add(name);
                  }
                }
              }
            }
            const exportsList = [...set].sort().join(',');
            return { url: 'stub://' + encodeURIComponent(specifier) + '?e=' + encodeURIComponent(exportsList), shortCircuit: true };
          }
          throw err;
        }
      }
      export async function load(url, context, nextLoad) {
        if (url.startsWith('stub://')) {
          const parsed = new URL(url);
          const names = (parsed.searchParams.get('e') || '').split(',').filter(Boolean);
          const named = names.map((n) => 'export const ' + n + ' = noop;').join(' ');
          return {
            format: 'module',
            shortCircuit: true,
            source: 'const noop = new Proxy(function(){ return noop; }, { get: () => noop, apply: () => noop, construct: () => noop }); export default noop; ' + named,
          };
        }
        return nextLoad(url, context);
      }
    `;
    register('data:text/javascript,' + encodeURIComponent(loaderSource));
  }
  const modUrl = pathToFileURL(path.join(rootDir, 'backend', 'api-service', 'addons', 'ai', 'openapi.js')).href;
  const mod = await import(modUrl);
  const spec = mod.buildOpenApiDocument('https://app.panino.sh/api/addons/ai/v1');
  return Buffer.from(JSON.stringify(spec, null, 2) + '\n', 'utf8');
}

const copies = [
  ['legal/terms.md', path.join(rootDir, 'shared', 'legal', 'terms.md')],
  ['legal/privacy.md', path.join(rootDir, 'shared', 'legal', 'privacy.md')],
  ['brand/logo-mark.svg', path.join(rootDir, 'shared', 'brand', 'logo-mark.svg')],
  ['brand/logo-lockup.svg', path.join(rootDir, 'shared', 'brand', 'logo-lockup.svg')],
  ['brand/favicon.svg', path.join(rootDir, 'shared', 'brand', 'generated', 'favicon.svg')],
  ['brand/favicon.ico', path.join(rootDir, 'shared', 'brand', 'generated', 'favicon.ico')],
  ['brand/favicon-32x32.png', path.join(rootDir, 'shared', 'brand', 'generated', 'favicon-32x32.png')],
  ['brand/apple-touch-icon.png', path.join(rootDir, 'shared', 'brand', 'generated', 'apple-touch-icon.png')],
  ['brand/icon-192.png', path.join(rootDir, 'shared', 'brand', 'generated', 'icon-192.png')],
  ['brand/icon-512.png', path.join(rootDir, 'shared', 'brand', 'generated', 'icon-512.png')],
  ['brand/maskable-icon-512.png', path.join(rootDir, 'shared', 'brand', 'generated', 'maskable-icon-512.png')],
  ['brand/og-image.png', path.join(rootDir, 'shared', 'brand', 'generated', 'og-image.png')],
];

const desiredFiles = new Map();
for (const [rel, srcPath] of copies) {
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing source file for landing sync: ${srcPath}`);
  }
  desiredFiles.set(rel, fs.readFileSync(srcPath));
}
desiredFiles.set('openapi.json', await buildOpenApiJson());

let drift = [];
for (const [rel, buf] of desiredFiles.entries()) {
  const destPath = path.join(syncedDir, rel);
  if (checkOnly) {
    if (!fs.existsSync(destPath)) {
      drift.push(`missing: landing/synced/${rel}`);
    } else if (sha256(fs.readFileSync(destPath)) !== sha256(buf)) {
      drift.push(`outdated: landing/synced/${rel}`);
    }
  } else {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buf);
  }
}

if (checkOnly) {
  if (drift.length) {
    console.error('Landing contract drift detected:\n - ' + drift.join('\n - '));
    process.exit(1);
  }
  console.log('landing/synced/ contracts are up to date.');
  process.exit(0);
}

let parentCommit = 'unknown';
try {
  parentCommit = execSync('git rev-parse --short HEAD', { cwd: rootDir, encoding: 'utf8' }).trim();
} catch { /* ignore */ }

const manifest = {
  parentCommit,
  files: Object.fromEntries([...desiredFiles.entries()].map(([rel, buf]) => [rel, sha256(buf)])),
};
fs.writeFileSync(path.join(syncedDir, 'sync-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Synced ${desiredFiles.size} contract files into landing/synced/ (parent ${parentCommit}).`);
