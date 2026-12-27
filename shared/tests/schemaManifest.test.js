import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  CONTENT_SCHEMA_VERSION,
  MINIMUM_CLIENT_SCHEMA_VERSION,
  CRR_TABLES,
  CLIENT_LOCAL_TABLES,
  TABLES,
  SPACE_ALLOWED_COLUMNS,
  buildClientBootstrapSql,
  exportSchemaManifest,
} from '../schemaManifest.js';
import { PaninoShared } from '../iosBridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

describe('schemaManifest', () => {
  it('defines every CRR and client-local table with valid primary keys', () => {
    expect(CONTENT_SCHEMA_VERSION).toBe(3);
    expect(MINIMUM_CLIENT_SCHEMA_VERSION).toBe(1);

    for (const table of CRR_TABLES) {
      expect(TABLES[table], `missing CRR table ${table}`).toBeDefined();
      expect(TABLES[table].crr).toBe(true);
      const colNames = TABLES[table].columns.map((c) => c.name);
      expect(colNames).toContain(TABLES[table].primaryKey);
    }

    for (const table of CLIENT_LOCAL_TABLES) {
      expect(TABLES[table], `missing local table ${table}`).toBeDefined();
      expect(TABLES[table].crr).toBe(false);
    }
  });

  it('ensures every SPACE_ALLOWED_COLUMNS entry refers to valid CRR tables and columns', () => {
    for (const [table, cols] of Object.entries(SPACE_ALLOWED_COLUMNS)) {
      expect(CRR_TABLES).toContain(table);
      const declared = new Set(TABLES[table].columns.map((c) => c.name));
      for (const col of cols) {
        expect(declared.has(col), `${table}.${col} missing from TABLES`).toBe(true);
      }
    }
  });

  it('generates deterministic client bootstrap SQL with all tables and crsql_as_crr calls', () => {
    const sql = buildClientBootstrapSql();
    expect(sql).toContain('PRAGMA foreign_keys = ON;');
    for (const table of CRR_TABLES) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
      expect(sql).toContain(`SELECT crsql_as_crr('${table}');`);
    }
    for (const table of CLIENT_LOCAL_TABLES) {
      expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
      expect(sql).not.toContain(`SELECT crsql_as_crr('${table}');`);
    }
  });

  it('exports a clean JSON-serializable manifest', () => {
    const manifest = exportSchemaManifest();
    const roundTripped = JSON.parse(JSON.stringify(manifest));
    expect(roundTripped.contentSchemaVersion).toBe(CONTENT_SCHEMA_VERSION);
    expect(roundTripped.crrTables).toEqual([...CRR_TABLES]);
    expect(roundTripped.clientLocalTables).toEqual([...CLIENT_LOCAL_TABLES]);
    expect(roundTripped.spaceAllowedColumns).toEqual(
      Object.fromEntries(
        Object.entries(SPACE_ALLOWED_COLUMNS).map(([t, c]) => [t, [...c]]),
      ),
    );
  });

  it('matches backend db.js CRR_TABLES and sync.js SPACE_CHANGE_ALLOWLIST', () => {
    const dbPath = path.join(repoRoot, 'backend/api-service/db.js');
    const syncPath = path.join(repoRoot, 'backend/api-service/sync.js');
    if (!fs.existsSync(dbPath) || !fs.existsSync(syncPath)) return;

    const dbSrc = fs.readFileSync(dbPath, 'utf8');
    const crrMatch = dbSrc.match(/const CRR_TABLES = \[([\s\S]*?)\];/);
    expect(crrMatch).not.toBeNull();
    const backendCrrTables = [...crrMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(backendCrrTables).toEqual([...CRR_TABLES]);

    const syncSrc = fs.readFileSync(syncPath, 'utf8');
    const allowMatch = syncSrc.match(/export const SPACE_CHANGE_ALLOWLIST = \{([\s\S]*?)\n\};/);
    expect(allowMatch).not.toBeNull();
    const backendAllow = {};
    for (const tableMatch of allowMatch[1].matchAll(/(\w+):\s*new Set\(\[([\s\S]*?)\]\)/g)) {
      const table = tableMatch[1];
      const cols = [...tableMatch[2].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      backendAllow[table] = cols;
    }
    expect(backendAllow).toEqual(
      Object.fromEntries(
        Object.entries(SPACE_ALLOWED_COLUMNS).map(([t, c]) => [t, [...c]]),
      ),
    );
  });

  it('matches frontend syncRegistry.js SPACE_OUTGOING_COLUMNS', () => {
    const registryPath = path.join(repoRoot, 'frontend/src/utils/syncRegistry.js');
    if (!fs.existsSync(registryPath)) return;

    const regSrc = fs.readFileSync(registryPath, 'utf8');
    const outMatch = regSrc.match(/const SPACE_OUTGOING_COLUMNS = new Map\(\[([\s\S]*?)\n\]\);/);
    expect(outMatch).not.toBeNull();
    const frontendAllow = {};
    for (const rowMatch of outMatch[1].matchAll(/\['(\w+)',\s*new Set\(\[([^\]]*)\]\)\]/g)) {
      const table = rowMatch[1];
      const cols = [...rowMatch[2].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      frontendAllow[table] = cols;
    }
    expect(frontendAllow).toEqual(
      Object.fromEntries(
        Object.entries(SPACE_ALLOWED_COLUMNS).map(([t, c]) => [t, [...c]]),
      ),
    );
  });
});

describe('iosBridge', () => {
  it('exposes all domain namespaces and renders the shared golden fixture identically', () => {
    expect(PaninoShared.schemaManifest.CONTENT_SCHEMA_VERSION).toBe(CONTENT_SCHEMA_VERSION);
    expect(typeof PaninoShared.contentMerge.mergeContent).toBe('function');
    expect(typeof PaninoShared.searchText.parseSearchQuery).toBe('function');
    expect(typeof PaninoShared.tableOfContents.insertToc).toBe('function');

    const mdFixture = fs.readFileSync(path.join(__dirname, 'fixtures/document.md'), 'utf8');
    const htmlFixture = fs.readFileSync(path.join(__dirname, 'fixtures/document.html'), 'utf8');
    const prepared = PaninoShared.markdownRender.applyDocumentVariables(mdFixture, {
      globals: { Author: 'Kris', customer: 'ignored by front matter' },
      now: new Date('2026-10-28T09:30:00Z'),
      formatDate: () => '2026-10-28',
      formatTime: () => '09:30',
    });
    const rendered = PaninoShared.markdownRender.renderDocumentHtml(prepared);
    expect(rendered).toBe(htmlFixture);
  });
});
