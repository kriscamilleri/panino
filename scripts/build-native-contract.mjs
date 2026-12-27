#!/usr/bin/env node
/**
 * Build (or verify with `--check`) the versioned native client contract
 * artifacts derived from `shared/` (and `yjs` for `--target ios`) so native
 * clients (`ios/`, `desktop/`) can compile standalone without referencing
 * `../shared/`.
 *
 * Usage:
 *   node scripts/build-native-contract.mjs [--target ios|desktop] [--out <dir>] [--check]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildClientBootstrapSql,
  exportSchemaManifest,
} from '../shared/schemaManifest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const VALID_TARGETS = new Set(['ios', 'desktop']);

function defaultOutDir(target) {
  if (target === 'desktop') {
    const desktopResources = path.join(
      repoRoot,
      'desktop/crates/panino-core/resources/panino-shared',
    );
    return fs.existsSync(path.join(repoRoot, 'desktop'))
      ? desktopResources
      : path.join(repoRoot, 'shared/dist/desktop-contract');
  }
  const iosResources = path.join(repoRoot, 'ios/Sources/PaninoCore/Resources/PaninoShared');
  return fs.existsSync(path.join(repoRoot, 'ios'))
    ? iosResources
    : path.join(repoRoot, 'shared/dist/ios-contract');
}

function parseArgs(argv, { defaultTarget = 'ios' } = {}) {
  let target = defaultTarget;
  let outDir = null;
  let check = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--target' && argv[i + 1]) {
      target = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length);
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = path.resolve(arg.slice('--out='.length));
    }
  }

  if (!VALID_TARGETS.has(target)) {
    throw new Error(
      `Unsupported contract target "${target}". Expected one of: ${[...VALID_TARGETS].join(', ')}.`,
    );
  }

  if (!outDir) {
    outDir = defaultOutDir(target);
  }
  return { target, outDir, check };
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function resolveEsbuildBin() {
  const candidates = [
    process.env.ESBUILD_BIN || null,
    process.env.YJS_RESOLVE_DIR
      ? path.join(path.resolve(process.env.YJS_RESOLVE_DIR), 'node_modules/.bin/esbuild')
      : null,
    path.join(repoRoot, 'frontend/node_modules/.bin/esbuild'),
    path.join(repoRoot, 'shared/node_modules/.bin/esbuild'),
    path.join(repoRoot, 'backend/api-service/node_modules/.bin/esbuild'),
    path.join(repoRoot, 'node_modules/.bin/esbuild'),
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(
    'esbuild binary not found. Run `npm ci` in `frontend/` or `shared/` first so esbuild is available.',
  );
}

function bundleJs(esbuildBin, entryFile, { globalName, stdinSource, resolveDir } = {}) {
  const args = [
    '--bundle',
    '--format=iife',
    '--target=es2022',
    '--platform=neutral',
    '--main-fields=module,main',
    `--global-name=${globalName}`,
    '--minify-syntax',
  ];
  if (stdinSource) {
    args.push('--loader=js');
    return execFileSync(esbuildBin, args, {
      cwd: resolveDir,
      input: stdinSource,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
  }
  args.push(entryFile);
  return execFileSync(esbuildBin, args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

function buildYjsArtifact(esbuildBin, outDir) {
  const yjsResolveCandidates = [
    process.env.YJS_RESOLVE_DIR ? path.resolve(process.env.YJS_RESOLVE_DIR) : null,
    path.join(repoRoot, 'frontend'),
    path.join(repoRoot, 'backend/api-service'),
  ].filter(Boolean);
  const yjsResolveDir = yjsResolveCandidates.find((dir) =>
    fs.existsSync(path.join(dir, 'node_modules/yjs/package.json')),
  );

  if (yjsResolveDir) {
    const yjsPkgPath = path.join(yjsResolveDir, 'node_modules/yjs/package.json');
    const yjsVersion = JSON.parse(fs.readFileSync(yjsPkgPath, 'utf8')).version;
    const yjsBanner = [
      'if (typeof globalThis.crypto === "undefined") {',
      '  globalThis.crypto = {',
      '    subtle: undefined,',
      '    getRandomValues(arr) {',
      '      if (typeof globalThis.__paninoRandomByte === "function") {',
      '        for (let i = 0; i < arr.length; i++) arr[i] = globalThis.__paninoRandomByte();',
      '      } else {',
      '        for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);',
      '      }',
      '      return arr;',
      '    },',
      '  };',
      '}',
      '',
    ].join('\n');
    const yjsBundle = yjsBanner + bundleJs(esbuildBin, null, {
      globalName: 'PaninoYjs',
      resolveDir: yjsResolveDir,
      stdinSource: [
        "import * as Y from 'yjs';",
        'globalThis.PaninoYjs = Y;',
        'const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";',
        'function bytesToBase64(bytes) {',
        '  let out = "";',
        '  for (let i = 0; i < bytes.length; i += 3) {',
        '    const b0 = bytes[i];',
        '    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;',
        '    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;',
        '    const triple = (b0 << 16) | (b1 << 8) | b2;',
        '    out += B64_CHARS[(triple >> 18) & 63];',
        '    out += B64_CHARS[(triple >> 12) & 63];',
        '    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : "=";',
        '    out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : "=";',
        '  }',
        '  return out;',
        '}',
        'function base64ToBytes(b64) {',
        '  const clean = String(b64 || "").replace(/\\s+/g, "");',
        '  const len = clean.length;',
        '  if (!len) return new Uint8Array(0);',
        '  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;',
        '  const out = new Uint8Array(((len * 3) >> 2) - pad);',
        '  let o = 0;',
        '  for (let i = 0; i < len; i += 4) {',
        '    const c0 = B64_CHARS.indexOf(clean[i]);',
        '    const c1 = B64_CHARS.indexOf(clean[i + 1]);',
        '    const c2 = clean[i + 2] === "=" ? 0 : B64_CHARS.indexOf(clean[i + 2]);',
        '    const c3 = clean[i + 3] === "=" ? 0 : B64_CHARS.indexOf(clean[i + 3]);',
        '    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;',
        '    if (o < out.length) out[o++] = (triple >> 16) & 255;',
        '    if (o < out.length) out[o++] = (triple >> 8) & 255;',
        '    if (o < out.length) out[o++] = triple & 255;',
        '  }',
        '  return out;',
        '}',
        'const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;',
        'const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;',
        'const docs = new Map();',
        'let nextDocId = 1;',
        'globalThis.PaninoYjsBridge = {',
        '  createDoc() {',
        '    const id = "ydoc-" + (nextDocId++);',
        '    docs.set(id, new Y.Doc());',
        '    return id;',
        '  },',
        '  destroyDoc(id) {',
        '    const doc = docs.get(id);',
        '    if (doc) { doc.destroy(); docs.delete(id); }',
        '  },',
        '  getText(id) {',
        '    const doc = docs.get(id);',
        '    return doc ? doc.getText("content").toString() : "";',
        '  },',
        '  applyUpdateBase64(id, b64, origin = "remote") {',
        '    const doc = docs.get(id);',
        '    if (!doc) throw new Error("Unknown Y.Doc id: " + id);',
        '    Y.applyUpdate(doc, base64ToBytes(b64), origin);',
        '    return doc.getText("content").toString();',
        '  },',
        '  encodeStateAsUpdateBase64(id) {',
        '    const doc = docs.get(id);',
        '    if (!doc) throw new Error("Unknown Y.Doc id: " + id);',
        '    return bytesToBase64(Y.encodeStateAsUpdate(doc));',
        '  },',
        '  replaceTextMinimallyBase64(id, targetText) {',
        '    const doc = docs.get(id);',
        '    if (!doc) throw new Error("Unknown Y.Doc id: " + id);',
        '    const ytext = doc.getText("content");',
        '    const current = ytext.toString();',
        '    const target = String(targetText ?? "").replace(/\\r\\n?/g, "\\n");',
        '    if (current === target) return null;',
        '    let prefix = 0;',
        '    const shared = Math.min(current.length, target.length);',
        '    while (prefix < shared && current[prefix] === target[prefix]) prefix += 1;',
        '    if (prefix > 0 && isHighSurrogate(current.charCodeAt(prefix - 1))) prefix -= 1;',
        '    let suffix = 0;',
        '    while (suffix < current.length - prefix && suffix < target.length - prefix && current[current.length - 1 - suffix] === target[target.length - 1 - suffix]) suffix += 1;',
        '    if (suffix > 0 && isLowSurrogate(current.charCodeAt(current.length - suffix))) suffix -= 1;',
        '    const before = Y.encodeStateVector(doc);',
        '    doc.transact(() => {',
        '      const removed = current.length - prefix - suffix;',
        '      if (removed) ytext.delete(prefix, removed);',
        '      const inserted = target.slice(prefix, target.length - suffix);',
        '      if (inserted) ytext.insert(prefix, inserted);',
        '    }, "local");',
        '    return bytesToBase64(Y.encodeStateAsUpdate(doc, before));',
        '  },',
        '  mergeUpdatesBase64(updatesB64) {',
        '    const decoded = (updatesB64 || []).map(base64ToBytes);',
        '    if (!decoded.length) return "";',
        '    if (decoded.length === 1) return updatesB64[0];',
        '    return bytesToBase64(Y.mergeUpdates(decoded));',
        '  },',
        '};',
        'export default Y;',
        '',
      ].join('\n'),
    });
    return { yjsBundle, yjsVersion };
  }

  if (outDir) {
    // Preserve an already-bundled `panino-yjs-bundle.js` and its version when
    // rebuilding the iOS shared contract on a host without `frontend/node_modules`.
    const existingYjs = path.join(outDir, 'panino-yjs-bundle.js');
    const existingManifestPath = path.join(outDir, 'contract-manifest.json');
    if (fs.existsSync(existingYjs)) {
      let yjsVersion = null;
      if (fs.existsSync(existingManifestPath)) {
        try {
          yjsVersion = JSON.parse(fs.readFileSync(existingManifestPath, 'utf8')).yjsVersion ?? null;
        } catch {
          yjsVersion = null;
        }
      }
      return {
        yjsBundle: fs.readFileSync(existingYjs, 'utf8'),
        yjsVersion,
      };
    }
  }

  return { yjsBundle: null, yjsVersion: null };
}

export function buildArtifacts({ target = 'ios', outDir = null } = {}) {
  const esbuildBin = resolveEsbuildBin();
  const artifacts = new Map();

  const schemaManifest = exportSchemaManifest();
  artifacts.set(
    'schema-manifest.json',
    `${JSON.stringify(schemaManifest, null, 2)}\n`,
  );
  artifacts.set('client-bootstrap.sql', buildClientBootstrapSql());

  const sharedBundle = bundleJs(
    esbuildBin,
    path.join(repoRoot, 'shared/iosBridge.js'),
    { globalName: 'PaninoSharedBundle' },
  );
  artifacts.set('panino-shared-bundle.js', sharedBundle);

  // Desktop uses native Rust `yrs` directly and intentionally omits `panino-yjs-bundle.js`.
  let yjsVersion = null;
  if (target === 'ios') {
    const yjs = buildYjsArtifact(esbuildBin, outDir);
    yjsVersion = yjs.yjsVersion;
    if (yjs.yjsBundle !== null) {
      artifacts.set('panino-yjs-bundle.js', yjs.yjsBundle);
    }
  }

  for (const fixture of ['document.md', 'document.html']) {
    const src = path.join(repoRoot, 'shared/tests/fixtures', fixture);
    artifacts.set(`fixtures/${fixture}`, fs.readFileSync(src, 'utf8'));
  }

  const files = {};
  for (const [relPath, content] of [...artifacts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    files[relPath] = {
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256: sha256(content),
    };
  }

  const contractManifest =
    target === 'desktop'
      ? {
          contractVersion: 1,
          target: 'desktop',
          contentSchemaVersion: schemaManifest.contentSchemaVersion,
          minimumClientSchemaVersion: schemaManifest.minimumClientSchemaVersion,
          files,
        }
      : {
          contractVersion: 1,
          contentSchemaVersion: schemaManifest.contentSchemaVersion,
          minimumClientSchemaVersion: schemaManifest.minimumClientSchemaVersion,
          yjsVersion,
          files,
        };
  artifacts.set(
    'contract-manifest.json',
    `${JSON.stringify(contractManifest, null, 2)}\n`,
  );

  return artifacts;
}

export function main(argv = process.argv.slice(2), { defaultTarget = 'ios' } = {}) {
  const { target, outDir, check } = parseArgs(argv, { defaultTarget });
  const label = target === 'desktop' ? 'Desktop' : 'iOS';
  const artifacts = buildArtifacts({ target, outDir });

  if (check) {
    const diffs = [];
    for (const [relPath, expected] of artifacts.entries()) {
      const targetPath = path.join(outDir, relPath);
      if (!fs.existsSync(targetPath)) {
        diffs.push(`missing: ${relPath}`);
        continue;
      }
      const actual = fs.readFileSync(targetPath, 'utf8');
      if (actual !== expected) {
        diffs.push(`drifted: ${relPath}`);
      }
    }
    if (target === 'desktop' && fs.existsSync(path.join(outDir, 'panino-yjs-bundle.js'))) {
      diffs.push('unexpected: panino-yjs-bundle.js (Desktop uses native Rust yrs)');
    }
    if (diffs.length > 0) {
      console.error(`${label} contract check failed in ${outDir}:`);
      for (const item of diffs) console.error(`  - ${item}`);
      console.error(`Re-run: npm run ${target}:contract`);
      process.exit(1);
    }
    console.log(`${label} contract verified (${artifacts.size} files in ${outDir}).`);
    return;
  }

  for (const [relPath, content] of artifacts.entries()) {
    const targetPath = path.join(outDir, relPath);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content, 'utf8');
  }
  console.log(`Wrote ${artifacts.size} ${label} contract files to ${outDir}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
