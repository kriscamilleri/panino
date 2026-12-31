/**
 * Canonical replicated schema manifest for Panino clients (Web, Backend, iOS).
 *
 * Every client that speaks Panino's CR-SQLite `/sync` protocol must agree on:
 * - the exact set of CRR tables and their column definitions/defaults,
 * - the client-local non-CRR sync tables (`note_sync_base`, `note_conflicts`),
 * - the exact allowlist of tables/columns permitted in shared-space syncs.
 *
 * Keep aligned with `backend/api-service/db.js`, `backend/api-service/sync.js`,
 * `frontend/src/store/syncStore.js`, and `frontend/src/utils/syncRegistry.js`.
 * Parity is enforced by `shared/tests/schemaManifest.test.js`.
 */

export const CONTENT_SCHEMA_VERSION = 3;
export const MINIMUM_CLIENT_SCHEMA_VERSION = 1;

export const CRR_TABLES = Object.freeze([
  'users',
  'folders',
  'notes',
  'images',
  'settings',
  'globals',
  'templates',
  'style_presets',
  'style_assignments',
  'tags',
]);

export const CLIENT_LOCAL_TABLES = Object.freeze([
  'note_sync_base',
  'note_conflicts',
]);

export const TABLES = Object.freeze({
  users: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'name', sql: 'TEXT' },
      { name: 'email', sql: 'TEXT' },
      { name: 'created_at', sql: 'TEXT' },
    ]),
    indexes: Object.freeze([]),
  }),
  folders: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'user_id', sql: 'TEXT' },
      { name: 'name', sql: 'TEXT' },
      { name: 'parent_id', sql: 'TEXT' },
      { name: 'created_at', sql: 'TEXT' },
    ]),
    indexes: Object.freeze([]),
  }),
  notes: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'user_id', sql: 'TEXT' },
      { name: 'folder_id', sql: 'TEXT' },
      { name: 'title', sql: 'TEXT' },
      { name: 'content', sql: 'TEXT' },
      { name: 'pinned', sql: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'created_at', sql: 'TEXT' },
      { name: 'updated_at', sql: 'TEXT' },
    ]),
    indexes: Object.freeze([]),
  }),
  images: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'user_id', sql: 'TEXT' },
      { name: 'filename', sql: 'TEXT' },
      { name: 'mime_type', sql: 'TEXT' },
      { name: 'path', sql: 'TEXT' },
      { name: 'size_bytes', sql: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'sha256', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'created_at', sql: 'TEXT' },
    ]),
    indexes: Object.freeze([]),
  }),
  settings: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'value', sql: 'TEXT' },
    ]),
    indexes: Object.freeze([]),
  }),
  globals: Object.freeze({
    crr: true,
    primaryKey: 'key',
    columns: Object.freeze([
      { name: 'key', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'id', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'value', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'created_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
      { name: 'display_key', sql: "TEXT NOT NULL DEFAULT ''" },
    ]),
    indexes: Object.freeze([]),
  }),
  templates: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'name', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'content', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'title_pattern', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'default_folder_id', sql: 'TEXT' },
      { name: 'created_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
    ]),
    indexes: Object.freeze([
      'CREATE INDEX IF NOT EXISTS idx_templates_updated ON templates(updated_at DESC);',
    ]),
  }),
  style_presets: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'kind', sql: "TEXT NOT NULL DEFAULT 'preview'" },
      { name: 'name', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'styles', sql: "TEXT NOT NULL DEFAULT '{}'" },
      { name: 'created_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
    ]),
    indexes: Object.freeze([]),
  }),
  style_assignments: Object.freeze({
    crr: true,
    primaryKey: 'id',
    columns: Object.freeze([
      { name: 'id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'target_type', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'target_id', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'kind', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'preset_id', sql: 'TEXT' },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
    ]),
    indexes: Object.freeze([]),
  }),
  tags: Object.freeze({
    crr: true,
    primaryKey: 'name',
    columns: Object.freeze([
      { name: 'name', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'display_name', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'color', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'created_at', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT ''" },
    ]),
    indexes: Object.freeze([]),
  }),
  note_sync_base: Object.freeze({
    crr: false,
    primaryKey: 'note_id',
    columns: Object.freeze([
      { name: 'note_id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'content', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'writeback_count', sql: 'INTEGER NOT NULL DEFAULT 0' },
      { name: 'writeback_window_started_at', sql: 'TEXT' },
      { name: 'updated_at', sql: "TEXT NOT NULL DEFAULT (datetime('now'))" },
    ]),
    indexes: Object.freeze([]),
  }),
  note_conflicts: Object.freeze({
    crr: false,
    primaryKey: 'note_id',
    columns: Object.freeze([
      { name: 'note_id', sql: 'TEXT PRIMARY KEY NOT NULL' },
      { name: 'base_content', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'mine_content', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'theirs_content', sql: "TEXT NOT NULL DEFAULT ''" },
      { name: 'conflict_hunks', sql: "TEXT NOT NULL DEFAULT '[]'" },
      { name: 'created_at', sql: 'TEXT NOT NULL' },
      { name: 'updated_at', sql: 'TEXT NOT NULL' },
      { name: 'merge_attempts', sql: 'INTEGER NOT NULL DEFAULT 0' },
    ]),
    indexes: Object.freeze([]),
  }),
});

/**
 * Exact set of tables and columns a client may upload to a shared space.
 * Mirrors `SPACE_CHANGE_ALLOWLIST` in `backend/api-service/sync.js` and
 * `SPACE_OUTGOING_COLUMNS` in `frontend/src/utils/syncRegistry.js`.
 */
export const SPACE_ALLOWED_COLUMNS = Object.freeze({
  folders: Object.freeze(['id', 'name', 'parent_id', 'created_at']),
  notes: Object.freeze([
    'id',
    'folder_id',
    'title',
    'content',
    'pinned',
    'created_at',
    'updated_at',
  ]),
  globals: Object.freeze([
    'key',
    'id',
    'value',
    'created_at',
    'updated_at',
    'display_key',
  ]),
  templates: Object.freeze([
    'id',
    'name',
    'content',
    'title_pattern',
    'default_folder_id',
    'created_at',
    'updated_at',
  ]),
  style_presets: Object.freeze([
    'id',
    'kind',
    'name',
    'styles',
    'created_at',
    'updated_at',
  ]),
  style_assignments: Object.freeze([
    'id',
    'target_type',
    'target_id',
    'kind',
    'preset_id',
    'updated_at',
  ]),
  tags: Object.freeze([
    'name',
    'display_name',
    'color',
    'created_at',
    'updated_at',
  ]),
});

/**
 * Build a `CREATE TABLE IF NOT EXISTS` DDL statement for a table in `TABLES`.
 * @param {string} tableName
 * @returns {string}
 */
export function buildCreateTableSql(tableName) {
  const def = TABLES[tableName];
  if (!def) throw new Error(`Unknown Panino schema table: ${tableName}`);
  const cols = def.columns.map((col) => `  ${col.name} ${col.sql}`).join(',\n');
  return `CREATE TABLE IF NOT EXISTS ${tableName} (\n${cols}\n);`;
}

/**
 * Build the complete ordered SQL script to bootstrap a fresh client CR-SQLite
 * database (personal or shared space), including CRR registrations and local
 * sync-state tables.
 * @returns {string}
 */
export function buildClientBootstrapSql() {
  const statements = ['PRAGMA foreign_keys = ON;'];

  for (const tableName of CRR_TABLES) {
    statements.push(buildCreateTableSql(tableName));
    for (const indexSql of TABLES[tableName].indexes) {
      statements.push(indexSql);
    }
    statements.push(`SELECT crsql_as_crr('${tableName}');`);
  }

  for (const tableName of CLIENT_LOCAL_TABLES) {
    statements.push(buildCreateTableSql(tableName));
    for (const indexSql of TABLES[tableName].indexes) {
      statements.push(indexSql);
    }
  }

  return `${statements.join('\n\n')}\n`;
}

/**
 * Export a plain JSON-serializable manifest consumed by native clients (iOS).
 */
export function exportSchemaManifest() {
  return {
    contentSchemaVersion: CONTENT_SCHEMA_VERSION,
    minimumClientSchemaVersion: MINIMUM_CLIENT_SCHEMA_VERSION,
    crrTables: [...CRR_TABLES],
    clientLocalTables: [...CLIENT_LOCAL_TABLES],
    spaceAllowedColumns: Object.fromEntries(
      Object.entries(SPACE_ALLOWED_COLUMNS).map(([table, cols]) => [table, [...cols]]),
    ),
    tables: Object.fromEntries(
      Object.entries(TABLES).map(([name, def]) => [
        name,
        {
          crr: def.crr,
          primaryKey: def.primaryKey,
          columns: def.columns.map((c) => ({ name: c.name, sql: c.sql })),
          indexes: [...def.indexes],
        },
      ]),
    ),
  };
}
