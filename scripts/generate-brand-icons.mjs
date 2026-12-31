#!/usr/bin/env node
/**
 * Generates raster favicons, PWA icons, Apple Touch Icon, multi-size favicon.ico,
 * and the 1200x630 OpenGraph social card from shared/brand/logo-mark.svg.
 *
 * Outputs into shared/brand/generated/ and syncs runtime web icons into frontend/public/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const brandDir = path.join(rootDir, 'shared', 'brand');
const outDir = path.join(brandDir, 'generated');
const fePublic = path.join(rootDir, 'frontend', 'public');
const feIcons = path.join(fePublic, 'icons');

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(feIcons, { recursive: true });

const require = createRequire('/home/kris/Development/panino/backend/api-service/package.json');
const puppeteer = require('puppeteer');

const logoSvg = fs.readFileSync(path.join(brandDir, 'logo-mark.svg'), 'utf8');
const maskableSvg = fs.readFileSync(path.join(brandDir, 'logo-maskable.svg'), 'utf8');
const posterPath = path.join(rootDir, 'docs', 'specs', 'active', 'public-web-presence', 'panina-recipe-poster.png');
const posterB64 = fs.existsSync(posterPath)
  ? 'data:image/png;base64,' + fs.readFileSync(posterPath).toString('base64')
  : '';

fs.writeFileSync(path.join(outDir, 'favicon.svg'), logoSvg, 'utf8');
fs.writeFileSync(path.join(fePublic, 'icon.svg'), logoSvg, 'utf8');

const browser = await puppeteer.launch({
  headless: 'new',
  userDataDir: '/tmp/pptr-brand-icons-' + Date.now(),
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-crash-reporter'],
  env: { ...process.env, XDG_CONFIG_HOME: '/tmp/xdg-config', XDG_CACHE_HOME: '/tmp/xdg-cache', HOME: '/tmp' },
});

async function renderSvgToPng(page, svgMarkup, size, destPath, opaqueBg = null) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  const bgStyle = opaqueBg ? `background:${opaqueBg};` : 'background:transparent;';
  await page.setContent(`<!DOCTYPE html><html><body style="margin:0;padding:0;${bgStyle}width:${size}px;height:${size}px;overflow:hidden;">${svgMarkup.replace('<svg ', `<svg style="width:${size}px;height:${size}px;display:block;" `)}</body></html>`);
  await page.screenshot({ path: destPath, omitBackground: !opaqueBg });
}

try {
  const page = await browser.newPage();

  // Standard favicons & PWA icons
  await renderSvgToPng(page, logoSvg, 16, path.join(outDir, 'favicon-16x16.png'));
  await renderSvgToPng(page, logoSvg, 32, path.join(outDir, 'favicon-32x32.png'));
  await renderSvgToPng(page, logoSvg, 48, path.join(outDir, 'favicon-48x48.png'));
  await renderSvgToPng(page, maskableSvg, 180, path.join(outDir, 'apple-touch-icon.png'), '#1F2937');
  await renderSvgToPng(page, logoSvg, 192, path.join(outDir, 'icon-192.png'));
  await renderSvgToPng(page, logoSvg, 512, path.join(outDir, 'icon-512.png'));
  await renderSvgToPng(page, maskableSvg, 512, path.join(outDir, 'maskable-icon-512.png'), '#1F2937');

  // 1200x630 OpenGraph social sharing card
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
  await page.setContent(`<!DOCTYPE html>
  <html><head><style>
    * { box-sizing: border-box; }
    body {
      margin: 0; width: 1200px; height: 630px; overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #F9FAFB; color: #111827;
      display: flex; align-items: center; padding: 56px 60px; gap: 44px;
      border: 1px solid #E5E7EB;
    }
    .left { width: 430px; flex-shrink: 0; display: flex; flex-direction: column; gap: 20px; }
    .brand { display: flex; align-items: center; gap: 14px; }
    .brand svg { width: 52px; height: 52px; display: block; }
    .wordmark { font-size: 32px; font-weight: 800; letter-spacing: -0.03em; color: #111827; }
    h1 { margin: 0; font-size: 46px; line-height: 1.08; font-weight: 800; letter-spacing: -0.03em; color: #111827; }
    p { margin: 0; font-size: 20px; line-height: 1.45; color: #4B5563; }
    .pills { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 6px; }
    .pill { font-size: 14px; font-weight: 600; color: #1F2937; background: #FFFFFF; border: 1px solid #D1D5DB; border-radius: 6px; padding: 6px 12px; }
    .url { font-size: 15px; font-weight: 600; color: #6B7280; padding-top: 6px; }
    .right { flex: 1; border-radius: 14px; overflow: hidden; border: 1px solid #D1D5DB; box-shadow: 0 24px 50px -16px rgba(17,24,39,0.18); background: #FFFFFF; }
    .right img { width: 100%; height: auto; display: block; }
  </style></head><body>
    <div class="left">
      <div class="brand">${logoSvg}<span class="wordmark">panino</span></div>
      <h1>A Markdown document app.</h1>
      <p>Write offline, sync across devices, collaborate in shared spaces, and export clean PDFs.</p>
      <div class="pills">
        <span class="pill">No premium tier</span>
        <span class="pill">Web &amp; iOS</span>
        <span class="pill">Open source</span>
      </div>
      <div class="url">panino.sh</div>
    </div>
    <div class="right">${posterB64 ? `<img src="${posterB64}" />` : ''}</div>
  </body></html>`);
  await page.screenshot({ path: path.join(outDir, 'og-image.png') });
} finally {
  await browser.close();
}

// Pack multi-size favicon.ico (16, 32, 48) cleanly using Python Pillow
execFileSync('python3', ['-c', `
from PIL import Image
import os
out = ${JSON.stringify(outDir)}
im48 = Image.open(os.path.join(out, 'favicon-48x48.png')).convert('RGBA')
im32 = Image.open(os.path.join(out, 'favicon-32x32.png')).convert('RGBA')
im16 = Image.open(os.path.join(out, 'favicon-16x16.png')).convert('RGBA')
im48.save(os.path.join(out, 'favicon.ico'), format='ICO', sizes=[(16,16),(32,32),(48,48)], append_images=[im32, im16])
`]);

// Copy icons into frontend/public/
fs.copyFileSync(path.join(outDir, 'favicon.ico'), path.join(fePublic, 'favicon.ico'));
fs.copyFileSync(path.join(outDir, 'favicon.svg'), path.join(fePublic, 'favicon.svg'));
fs.copyFileSync(path.join(outDir, 'apple-touch-icon.png'), path.join(fePublic, 'apple-touch-icon.png'));
for (const name of ['favicon-16x16.png', 'favicon-32x32.png', 'icon-192.png', 'icon-512.png', 'maskable-icon-512.png']) {
  fs.copyFileSync(path.join(outDir, name), path.join(feIcons, name));
}

console.log('Generated brand icons + og-image.png in shared/brand/generated/ and synced to frontend/public/.');
