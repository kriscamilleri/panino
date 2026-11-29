// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  clockStorageKey,
  isStorageQuotaError,
  mergeDashboardRows,
  migrateLegacyPersonalClock,
  migrateLegacyPersonalPushCursor,
  projectSpaceOutgoingChanges,
  pushCursorStorageKey,
  reconnectDelayMs,
  reconcileMembershipKeys,
  runSequentially,
} from '@/utils/syncRegistry.js';
import {
  MAX_LOCAL_DATABASE_NAME_LENGTH,
  createDatabaseKey,
  legacySpaceDatabaseName,
  localDatabaseName,
  parseDatabaseKey,
} from '@/utils/databaseKey.js';
import { createScopedRepository } from '@/utils/scopedRepository.js';

const harness = vi.hoisted(() => ({
  auth: {
    isAuthenticated: true,
    user: { id: '11111111-1111-4111-8111-111111111111', name: 'Personal User' },
    token: 'token',
    refreshToken: vi.fn(async () => false),
  },
  open: vi.fn(),
  refreshData: vi.fn(async () => {}),
  loadGlobals: vi.fn(async () => {}),
}));

vi.mock('@/vendor/crsqlite-wasm/index.js', () => ({
  default: vi.fn(async () => ({ open: harness.open })),
}));
vi.mock('@/store/authStore', () => ({ useAuthStore: () => harness.auth }));
const localStorageCleanup = vi.hoisted(() => ({
  deleteLocalDatabase: vi.fn(async () => true),
  purgeCachedSpaceResponses: vi.fn(async () => 0),
}));
vi.mock('@/utils/localDatabaseStorage', () => localStorageCleanup);
vi.mock('@/store/docStore', () => ({ useDocStore: () => ({ refreshData: harness.refreshData }) }));
vi.mock('@/store/globalVariablesStore', () => ({
  useGlobalVariablesStore: () => ({ loadGlobals: harness.loadGlobals }),
}));

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  send(value) { this.sent.push(JSON.parse(value)); }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  message(value) { return this.onmessage?.({ data: JSON.stringify(value) }); }
}

function response(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn(async () => body),
  };
}

function fakeDatabase(siteId) {
  const database = {
    siteId,
    exec: vi.fn(async () => {}),
    execO: vi.fn(async (sql) => {
      // Change-table reads filter on crsql_site_id() too, so they come first.
      if (sql.includes('crsql_changes')) return [];
      if (sql.includes('crsql_db_version')) return [{ version: 0 }];
      if (sql.includes('crsql_site_id')) return [{ id: siteId }];
      if (sql.includes("PRAGMA table_info('notes')")) return [{ name: 'pinned' }];
      if (sql.includes("PRAGMA table_info('images')")) return [
        { name: 'size_bytes' }, { name: 'sha256' },
      ];
      if (sql.includes("PRAGMA table_info('globals')")) return [
        { name: 'key' }, { name: 'id' }, { name: 'created_at' },
        { name: 'updated_at' }, { name: 'display_key' },
      ];
      if (sql.includes("PRAGMA table_info('templates')")) return [
        { name: 'name', notnull: 1, dflt_value: "''" },
        { name: 'title_pattern' }, { name: 'default_folder_id' },
      ];
      if (sql.includes("PRAGMA index_list('globals')")) return [];
      if (sql.includes("sqlite_master")) return [];
      if (sql.includes('COUNT(*) AS cnt FROM templates')) return [{ cnt: 1 }];
      return [];
    }),
    onUpdate: vi.fn((handler) => { database.updateHandler = handler; }),
    close: vi.fn(async () => {}),
  };
  return database;
}

const { useSyncStore } = await import('@/store/syncStore.js');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SPACE_ID = '22222222-2222-4222-8222-222222222222';
const PERSONAL_KEY = `user:${USER_ID}`;
const SPACE_KEY = `space:${SPACE_ID}`;
const hex = (uuid) => uuid.replace(/-/g, '');
const spaceFile = (spaceId, userId = USER_ID) => `pn-s-${hex(spaceId)}-${hex(userId).slice(0, 12)}.db`;
const SPACE_FILE = spaceFile(SPACE_ID);

describe('template initialization', () => {
  it.each(['existing empty table', 'existing populated table', 'new table'])(
    'does not seed a %s before sync or after reopening',
    async (tableState) => {
      setActivePinia(createPinia());
      const store = useSyncStore();
      const database = fakeDatabase('a'.repeat(32));
      const originalExecO = database.execO.getMockImplementation();
      database.execO.mockImplementation(async (sql) => {
        if (sql.includes("PRAGMA table_info('templates')") && tableState === 'new table') return [];
        if (sql.includes('COUNT(*) AS cnt FROM templates')) {
          return [{ cnt: tableState === 'existing populated table' ? 2 : 0 }];
        }
        return originalExecO(sql);
      });

      await store.ensureTemplatesSchema(database);
      await store.ensureTemplatesSchema(database);

      expect(database.exec.mock.calls.some(([sql]) => /\b(?:INSERT\s+INTO|DELETE\s+FROM|UPDATE)\s+templates\b/i.test(sql))).toBe(false);
    },
  );
});

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.clearAllMocks();
  FakeWebSocket.instances = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
});

function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

describe('canonical database keys', () => {
  it('builds, parses, and names only canonical scoped keys', () => {
    expect(createDatabaseKey('user', USER_ID)).toBe(PERSONAL_KEY);
    expect(parseDatabaseKey(SPACE_KEY)).toEqual({ dbKey: SPACE_KEY, kind: 'space', id: SPACE_ID });
    expect(localDatabaseName(PERSONAL_KEY)).toBe(`panino-${USER_ID}.db`);
    // A space's file belongs to one account: two accounts on one browser must
    // not open each other's replica.
    expect(localDatabaseName(SPACE_KEY, USER_ID)).toBe(SPACE_FILE);
    expect(localDatabaseName(SPACE_KEY, USER_ID)).not.toBe(localDatabaseName(SPACE_KEY, SPACE_ID));
    expect(() => localDatabaseName(SPACE_KEY)).toThrow(/belongs to an account/);
    expect(legacySpaceDatabaseName(SPACE_KEY)).toBe(`panino-space-${SPACE_ID}.db`);
  });

  it('keeps every file name short enough for the browser file system to open', () => {
    // wa-sqlite rejects a path over 64 characters, counting the leading slash,
    // and SQLite opens "<name>-journal" beside the database. A name holding
    // two full UUIDs was 89 characters: sqlite3_open_v2 failed and no space
    // could be opened, which only a real browser showed.
    for (const name of [
      localDatabaseName(PERSONAL_KEY),
      localDatabaseName(SPACE_KEY, USER_ID),
      legacySpaceDatabaseName(SPACE_KEY),
    ]) {
      expect(name.length, name).toBeLessThanOrEqual(MAX_LOCAL_DATABASE_NAME_LENGTH);
      expect(`/${name}-journal`.length, name).toBeLessThanOrEqual(64);
    }
    expect(() => parseDatabaseKey(USER_ID)).toThrow(/canonical/);
  });
});

describe('clock migration', () => {
  it('moves the legacy personal clock once without replacing an existing scoped clock', () => {
    const legacy = storage({ crsqlite_clock: '41' });
    expect(migrateLegacyPersonalClock(legacy, PERSONAL_KEY)).toBe(41);
    expect(legacy.getItem(clockStorageKey(PERSONAL_KEY))).toBe('41');
    expect(legacy.getItem('crsqlite_clock')).toBeNull();

    legacy.setItem('crsqlite_clock', '99');
    expect(migrateLegacyPersonalClock(legacy, PERSONAL_KEY)).toBe(41);
    expect(legacy.getItem(clockStorageKey(PERSONAL_KEY))).toBe('41');
    expect(legacy.getItem('crsqlite_clock')).toBeNull();
  });
});

describe('sequential registry work', () => {
  it('keeps ordering and continues after one database fails', async () => {
    const active = [];
    let concurrent = 0;
    let maximumConcurrent = 0;
    const results = await runSequentially([PERSONAL_KEY, SPACE_KEY, 'tail'], async (key) => {
      concurrent++;
      maximumConcurrent = Math.max(maximumConcurrent, concurrent);
      active.push(key);
      await Promise.resolve();
      concurrent--;
      if (key === SPACE_KEY) throw new Error('reset');
      return key;
    });

    expect(active).toEqual([PERSONAL_KEY, SPACE_KEY, 'tail']);
    expect(maximumConcurrent).toBe(1);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});

describe('membership and dashboard helpers', () => {
  it('projects outgoing shared-space changes onto the server allowlist', () => {
    const changes = [
      { table: 'notes', cid: 'title', val: 'Draft' },
      { table: 'notes', cid: 'user_id', val: null },
      { table: 'folders', cid: 'user_id', val: null },
      { table: 'folders', cid: 'name', val: 'Ideas' },
      { table: 'users', cid: 'name', val: 'Server profile' },
      { table: 'images', cid: 'filename', val: 'server-owned.png' },
      { table: 'notes', cid: '-1', val: null },
    ];

    expect(projectSpaceOutgoingChanges(changes)).toEqual([
      changes[0],
      changes[3],
      changes[6],
    ]);
    expect(changes).toHaveLength(7);
  });

  it('sends named styles and their defaults to a space', () => {
    const changes = [
      { table: 'style_presets', cid: 'name', val: 'Report' },
      { table: 'style_presets', cid: 'styles', val: '{}' },
      { table: 'style_assignments', cid: 'preset_id', val: 'p1' },
      { table: 'style_assignments', cid: '-1', val: null },
      { table: 'style_presets', cid: 'user_id', val: 'u1' },
    ];
    expect(projectSpaceOutgoingChanges(changes)).toEqual(changes.slice(0, 4));
  });

  it('identifies revoked space databases while retaining personal state', () => {
    const otherSpace = 'space:33333333-3333-4333-8333-333333333333';
    const result = reconcileMembershipKeys([PERSONAL_KEY, SPACE_KEY, otherSpace], PERSONAL_KEY, [
      { spaceId: SPACE_ID },
    ]);
    expect([...result.desired]).toEqual([PERSONAL_KEY, SPACE_KEY]);
    expect(result.revoked).toEqual([otherSpace]);
  });

  it('sorts and limits only after merging database rows', () => {
    const merged = mergeDashboardRows([
      { dbKey: PERSONAL_KEY, rows: [{ id: 'personal-old', updated_at: '2026-01-01T00:00:00Z' }] },
      { dbKey: SPACE_KEY, name: 'Writers', rows: [
        { id: 'space-new', updated_at: '2026-03-01T00:00:00Z' },
        { id: 'space-mid', updated_at: '2026-02-01T00:00:00Z' },
      ] },
    ], { limit: 2 });
    expect(merged.map((row) => row.id)).toEqual(['space-new', 'space-mid']);
    expect(merged[0]).toMatchObject({ dbKey: SPACE_KEY, spaceName: 'Writers' });
  });
});

describe('scoped repositories', () => {
  it('fails loudly for missing scope and rolls back failed transactions', async () => {
    expect(() => createScopedRepository(undefined, () => null)).toThrow(/scope is required/i);

    const exec = vi.fn(async () => {});
    const repository = createScopedRepository(PERSONAL_KEY, () => ({ exec, execO: vi.fn() }));
    await expect(repository.transaction(async () => { throw new Error('write failed'); }))
      .rejects.toThrow('write failed');
    expect(exec.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'ROLLBACK']);
  });

  it('recognizes recoverable quota errors without classifying ordinary failures', () => {
    expect(isStorageQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isStorageQuotaError(new Error('network'))).toBe(false);
  });
});

describe('syncStore registry integration', () => {
  it('opens personal first, migrates its clock, and uses the database-owned site id', async () => {
    localStorage.setItem('crsqlite_clock', '17');
    const personalDb = fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    harness.open.mockResolvedValue(personalDb);
    vi.stubGlobal('fetch', vi.fn(async () => response(404, { code: 'SPACE_NOT_FOUND' })));

    const store = useSyncStore();
    await store.initializeDB();

    expect(harness.open).toHaveBeenCalledTimes(1);
    expect(harness.open.mock.calls[0][0]).toBe(`panino-${USER_ID}.db`);
    expect(store.databases.get(PERSONAL_KEY)).toMatchObject({
      dbKey: PERSONAL_KEY,
      siteId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      clock: 17,
    });
    expect(localStorage.getItem('crsqlite_clock')).toBeNull();
    expect(localStorage.getItem(`crsqlite_clock:${PERSONAL_KEY}`)).toBe('17');
  });

  it('discovers paginated memberships and bootstraps spaces one at a time', async () => {
    const secondSpaceId = '33333333-3333-4333-8333-333333333333';
    const secondKey = `space:${secondSpaceId}`;
    const opened = [];
    harness.open.mockImplementation(async (name) => {
      opened.push(name);
      if (name.includes(hex(SPACE_ID))) return fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
      if (name.includes(hex(secondSpaceId))) return fakeDatabase('cccccccccccccccccccccccccccccccc');
      return fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    });
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (url.includes('/spaces') && url.includes('cursor=')) {
        return response(200, {
          spaces: [{ spaceId: secondSpaceId, name: 'Editors', role: 'editor', members: [] }],
          membershipVersion: 3,
          minimum_client_schema: 1,
          nextCursor: null,
        });
      }
      if (url.includes('/spaces')) {
        return response(200, {
          spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'owner', members: [] }],
          membershipVersion: 3,
          minimum_client_schema: 1,
          nextCursor: 'page-2',
        });
      }
      const body = JSON.parse(options.body);
      return response(200, {
        changes: [],
        clock: body.space === SPACE_ID ? 11 : 22,
        membershipVersion: 3,
      });
    }));

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));

    expect(opened).toEqual([
      `panino-${USER_ID}.db`,
      SPACE_FILE,
      spaceFile(secondSpaceId),
    ]);
    expect(store.databases.get(SPACE_KEY)).toMatchObject({ siteId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', clock: 11 });
    expect(store.databases.get(secondKey)).toMatchObject({ siteId: 'cccccccccccccccccccccccccccccccc', clock: 22 });
  });

  it('continues sequential sync after one database fails without advancing its clock', async () => {
    const personalDb = fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const spaceDb = fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    harness.open.mockImplementation(async (name) => /space-|pn-s-/.test(name) ? spaceDb : personalDb);
    let discoveryCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (url.includes('/spaces')) {
        discoveryCount++;
        return response(200, {
          spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
          membershipVersion: 1,
          minimum_client_schema: 1,
          nextCursor: null,
        });
      }
      const body = JSON.parse(options.body);
      if (body.space) return response(200, { changes: [], clock: 4, membershipVersion: 1 });
      return response(503, { code: 'SYNC_CONNECTION_RESET' });
    }));
    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    localStorage.setItem(`crsqlite_clock:${PERSONAL_KEY}`, '2');
    store.databases.get(PERSONAL_KEY).clock = 2;
    store.databases.get(SPACE_KEY).clock = 3;

    await store.sync();

    expect(store.databases.get(PERSONAL_KEY).clock).toBe(2);
    expect(store.databases.get(SPACE_KEY).clock).toBe(4);
    expect(discoveryCount).toBeGreaterThan(0);
  });

  it('surfaces quota failure and retries the failed space without blocking personal data', async () => {
    let failQuota = true;
    harness.open.mockImplementation(async (name) => {
      if (/space-|pn-s-/.test(name) && failQuota) {
        failQuota = false;
        throw new DOMException('full', 'QuotaExceededError');
      }
      return fakeDatabase(/space-|pn-s-/.test(name)
        ? 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
        : 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    });
    vi.stubGlobal('fetch', vi.fn(async (url) => url.includes('/spaces')
      ? response(200, {
          spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
          membershipVersion: 1,
          minimum_client_schema: 1,
          nextCursor: null,
        })
      : response(200, { changes: [], clock: 1, membershipVersion: 1 })));

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('quota-error'));
    expect(store.isInitialized).toBe(true);
    expect(store.databases.get(PERSONAL_KEY)?.db).toBeTruthy();
    expect(store.databases.get(SPACE_KEY)).toMatchObject({ db: null, status: 'quota-error' });

    await store.retryBootstrap(SPACE_KEY);
    expect(store.bootstrapState.status).toBe('ready');
    expect(store.databases.get(SPACE_KEY)).toMatchObject({ status: 'ready', clock: 1 });
  });

  it('continues one-at-a-time bootstrap after one space hits quota', async () => {
    const secondSpaceId = '33333333-3333-4333-8333-333333333333';
    const secondKey = `space:${secondSpaceId}`;
    harness.open.mockImplementation(async (name) => {
      if (name.includes(hex(SPACE_ID))) throw new DOMException('full', 'QuotaExceededError');
      return fakeDatabase(name.includes(hex(secondSpaceId))
        ? 'cccccccccccccccccccccccccccccccc'
        : 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    });
    vi.stubGlobal('fetch', vi.fn(async (url) => url.includes('/spaces')
      ? response(200, {
          spaces: [
            { spaceId: SPACE_ID, name: 'Full', role: 'editor', members: [] },
            { spaceId: secondSpaceId, name: 'Available', role: 'editor', members: [] },
          ],
          membershipVersion: 1,
          minimum_client_schema: 1,
          nextCursor: null,
        })
      : response(200, { changes: [], clock: 8, membershipVersion: 1 })));

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.completed).toBe(2));

    expect(store.bootstrapState.status).toBe('quota-error');
    expect(store.databases.get(SPACE_KEY)).toMatchObject({ db: null, status: 'quota-error' });
    expect(store.databases.get(secondKey)).toMatchObject({ status: 'ready', clock: 8 });
  });

  it('subscribes only initialized database site ids and resubscribes after reconnect', async () => {
    harness.open.mockImplementation(async (name) => fakeDatabase(/space-|pn-s-/.test(name)
      ? 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
      : 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    vi.stubGlobal('fetch', vi.fn(async (url) => url.includes('/spaces')
      ? response(200, {
          spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
          membershipVersion: 1,
          minimum_client_schema: 1,
          nextCursor: null,
        })
      : response(200, { changes: [], clock: 1, membershipVersion: 1 })));

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    const first = FakeWebSocket.instances[0];
    first.open();
    expect(first.sent.at(-1).payload.databases).toEqual([
      { dbKey: PERSONAL_KEY, siteId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      { dbKey: SPACE_KEY, siteId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    ]);

    store.disconnectWebSocket();
    store.connectWebSocket();
    const second = FakeWebSocket.instances.at(-1);
    second.open();
    expect(second.sent.at(-1).payload.databases).toEqual(first.sent.at(-1).payload.databases);
  });

  it('routes WebSocket pokes by dbKey and refreshes changed subscribe membership versions', async () => {
    harness.open.mockImplementation(async (name) => fakeDatabase(/space-|pn-s-/.test(name)
      ? 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
      : 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    let discoveryCount = 0;
    const fetchSpy = vi.fn(async (url, options = {}) => {
      if (url.includes('/spaces')) {
        discoveryCount++;
        return response(200, {
          spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
          membershipVersion: discoveryCount,
          minimum_client_schema: 1,
          nextCursor: null,
        });
      }
      const body = JSON.parse(options.body);
      return response(200, {
        changes: [],
        clock: body.space ? 9 : 7,
        membershipVersion: 2,
      });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    const socket = FakeWebSocket.instances[0];
    socket.open();

    const beforeSubscribeResponse = discoveryCount;
    await socket.message({
      v: 1,
      type: 'subscribe',
      requestId: '44444444-4444-4444-8444-444444444444',
      ok: true,
      payload: { subscriptions: [], membershipVersion: 3 },
    });
    expect(discoveryCount).toBeGreaterThan(beforeSubscribeResponse);

    fetchSpy.mockClear();
    await socket.message({ v: 1, type: 'sync', payload: { dbKey: SPACE_KEY } });
    // The poke starts a sync without awaiting it; the request follows once the
    // upload batch has been read.
    const syncBodies = () => fetchSpy.mock.calls
      .filter(([url]) => url.includes('/sync'))
      .map(([, options]) => JSON.parse(options.body));
    await vi.waitFor(() => expect(syncBodies()).toHaveLength(1));
    expect(syncBodies()[0].space).toBe(SPACE_ID);
  });

  it('removes revoked registry entries and clears queued work before another retry', async () => {
    const spaceDb = fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    harness.open.mockImplementation(async (name) => /space-|pn-s-/.test(name)
      ? spaceDb
      : fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    let revoked = false;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.includes('/spaces')) {
        return response(200, {
          spaces: revoked ? [] : [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
          membershipVersion: revoked ? 2 : 1,
          minimum_client_schema: 1,
          nextCursor: null,
        });
      }
      return response(200, { changes: [], clock: 1, membershipVersion: 1 });
    }));

    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    const entry = store.databases.get(SPACE_KEY);
    entry.syncPending = true;
    FakeWebSocket.instances[0].open();

    revoked = true;
    await store.refreshMembership();

    expect(entry.syncPending).toBe(false);
    expect(spaceDb.close).toHaveBeenCalled();
    expect(store.databases.has(SPACE_KEY)).toBe(false);
    expect(FakeWebSocket.instances[0].sent.some(
      (message) => message.type === 'unsubscribe' && message.payload.dbKeys[0] === SPACE_KEY,
    )).toBe(true);
  });

  /** One space, registered and synced; `fetch` answers from `server`. */
  async function storeWithSpace(server) {
    const spaceDb = fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    harness.open.mockImplementation(async (name) => /space-|pn-s-/.test(name)
      ? spaceDb
      : fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url.includes('/spaces')) return server.spaces();
      return response(200, { changes: [], clock: 7, membershipVersion: 1 });
    }));
    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    return { store, spaceDb };
  }
  const oneSpace = (version = 1) => response(200, {
    spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
    membershipVersion: version,
    minimum_client_schema: 1,
    nextCursor: null,
  });
  const noSpaces = (version = 2) => response(200, {
    spaces: [], membershipVersion: version, minimum_client_schema: 1, nextCursor: null,
  });

  it('deletes what a space left on this device once access to it has ended', async () => {
    // Closing the handle used to be all that happened: every Document, a second
    // copy of each body and any edits not yet uploaded stayed on disk, and came
    // back (and were uploaded) if the member was invited again.
    const server = { spaces: () => oneSpace() };
    const { store } = await storeWithSpace(server);
    localStorage.setItem(`crsqlite_push_cursor:${SPACE_KEY}`, '5');
    localStorage.setItem(`crsqlite_clock:${PERSONAL_KEY}`, '40');
    localStorage.setItem(`crsqlite_push_cursor:${PERSONAL_KEY}`, '12');
    expect(localStorage.getItem(`crsqlite_clock:${SPACE_KEY}`)).toBe('7');
    localStorageCleanup.deleteLocalDatabase.mockClear();

    server.spaces = () => noSpaces();
    await store.refreshMembership();

    expect(store.databases.has(SPACE_KEY)).toBe(false);
    expect(localStorageCleanup.deleteLocalDatabase.mock.calls.map(([name]) => name)).toEqual([
      SPACE_FILE,
      `panino-space-${SPACE_ID}.db`, // the name used before files were tied to an account
    ]);
    expect(localStorageCleanup.purgeCachedSpaceResponses).toHaveBeenCalledWith(SPACE_ID);
    expect(localStorage.getItem(`crsqlite_clock:${SPACE_KEY}`)).toBeNull();
    expect(localStorage.getItem(`crsqlite_push_cursor:${SPACE_KEY}`)).toBeNull();
    // The personal library is never touched.
    expect(localStorage.getItem(`crsqlite_clock:${PERSONAL_KEY}`)).toBe('40');
    expect(localStorage.getItem(`crsqlite_push_cursor:${PERSONAL_KEY}`)).toBe('12');
    expect(localStorageCleanup.deleteLocalDatabase.mock.calls.flat().some((name) => name === `panino-${USER_ID}.db`)).toBe(false);
  });

  it('still removes the space from the app when deleting its local data fails', async () => {
    const server = { spaces: () => oneSpace() };
    const { store } = await storeWithSpace(server);
    localStorageCleanup.deleteLocalDatabase.mockRejectedValueOnce(new Error('storage busy'));

    server.spaces = () => noSpaces();
    await expect(store.refreshMembership()).resolves.toBeUndefined();

    expect(store.databases.has(SPACE_KEY)).toBe(false);
  });

  it('opens a space this device already holds when it starts without a connection', async () => {
    // First run online: the list is remembered and the space is downloaded.
    const first = await storeWithSpace({ spaces: () => oneSpace() });
    expect(JSON.parse(localStorage.getItem(`panino_spaces:${USER_ID}`)).spaces).toEqual([
      { spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] },
    ]);
    await first.store.resetDatabase?.();

    // Second run: no network at all.
    setActivePinia(createPinia());
    const spaceDb = fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    harness.open.mockImplementation(async (name) => /space-|pn-s-/.test(name)
      ? spaceDb
      : fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.databases.has(SPACE_KEY)).toBe(true));
    await vi.waitFor(() => expect(store.bootstrapState.completed).toBe(1));

    expect(store.databases.get(SPACE_KEY)).toMatchObject({
      name: 'Writers',
      status: 'sync-error',
      error: 'Sync failed. Local changes are safe and will retry.',
    });
    expect(store.databases.get(SPACE_KEY).db).toBe(spaceDb);
    expect(spaceDb.close).not.toHaveBeenCalled();
    expect(store.sharedSpacesAvailable).toBe(true);
  });

  it('does not pretend to hold a space that was never downloaded here', async () => {
    localStorage.setItem(`panino_spaces:${USER_ID}`, JSON.stringify({
      spaces: [{ spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] }],
    }));
    const spaceDb = fakeDatabase('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
    harness.open.mockImplementation(async (name) => /space-|pn-s-/.test(name)
      ? spaceDb
      : fakeDatabase('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.databases.get(SPACE_KEY)?.status).toBe('bootstrap-error'));

    expect(store.databases.get(SPACE_KEY).db).toBeNull();
    expect(spaceDb.close).toHaveBeenCalled();
  });

  it('forgets the remembered list when the server stops offering spaces', async () => {
    const server = { spaces: () => oneSpace() };
    const { store } = await storeWithSpace(server);

    server.spaces = () => response(404, { code: 'SPACE_NOT_FOUND' });
    await store.refreshMembership();

    expect(localStorage.getItem(`panino_spaces:${USER_ID}`)).toBeNull();
  });

  it('subscribes the remaining databases again after the server refuses a request over one revoked space', async () => {
    // The refusal covers the whole request. Without a second request the socket
    // stayed connected with no subscriptions at all.
    const secondSpaceId = '33333333-3333-4333-8333-333333333333';
    const twoSpaces = () => response(200, {
      spaces: [
        { spaceId: SPACE_ID, name: 'Writers', role: 'editor', members: [] },
        { spaceId: secondSpaceId, name: 'Editors', role: 'editor', members: [] },
      ],
      membershipVersion: 1, minimum_client_schema: 1, nextCursor: null,
    });
    const server = { spaces: twoSpaces };
    harness.open.mockImplementation(async (name) => fakeDatabase(
      name.includes(hex(secondSpaceId)) ? 'cccccccccccccccccccccccccccccccc'
        : /space-|pn-s-/.test(name) ? 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' : 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ));
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.includes('/spaces')
      ? server.spaces()
      : response(200, { changes: [], clock: 7, membershipVersion: 1 }))));
    const store = useSyncStore();
    await store.initializeDB();
    await vi.waitFor(() => expect(store.bootstrapState.status).toBe('ready'));
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.sent.length = 0;

    // The first space was revoked while this tab slept.
    server.spaces = () => response(200, {
      spaces: [{ spaceId: secondSpaceId, name: 'Editors', role: 'editor', members: [] }],
      membershipVersion: 2, minimum_client_schema: 1, nextCursor: null,
    });
    await socket.onmessage({ data: JSON.stringify({ v: 1, type: 'subscribe', ok: false, error: { code: 'SPACE_NOT_FOUND' } }) });

    const resent = socket.sent.filter((message) => message.type === 'subscribe');
    expect(resent).toHaveLength(1);
    expect(resent[0].payload.databases.map((entry) => entry.dbKey).sort()).toEqual(
      [PERSONAL_KEY, `space:${secondSpaceId}`].sort(),
    );
    expect(store.databases.has(SPACE_KEY)).toBe(false);
  });

  it('stops resubscribing when the server keeps refusing', async () => {
    const { store } = await storeWithSpace({ spaces: () => oneSpace() });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.sent.length = 0;
    const refuse = () => socket.onmessage({ data: JSON.stringify({ v: 1, type: 'subscribe', ok: false, error: { code: 'SPACE_NOT_FOUND' } }) });

    for (let i = 0; i < 6; i += 1) await refuse();

    expect(socket.sent.filter((message) => message.type === 'subscribe')).toHaveLength(3);
    expect(store.databases.has(SPACE_KEY)).toBe(true);
  });
});

describe('upload cursor registry helpers', () => {
  it('keys the push cursor by canonical database key', () => {
    expect(pushCursorStorageKey(PERSONAL_KEY)).toBe(`crsqlite_push_cursor:${PERSONAL_KEY}`);
    expect(pushCursorStorageKey(SPACE_KEY)).toBe(`crsqlite_push_cursor:${SPACE_KEY}`);
    expect(() => pushCursorStorageKey(USER_ID)).toThrow();
  });

  it('moves an unkeyed personal push cursor once and removes the source', () => {
    const values = storage({ crsqlite_push_cursor: '41' });

    migrateLegacyPersonalPushCursor(values, PERSONAL_KEY);
    expect(values.getItem(`crsqlite_push_cursor:${PERSONAL_KEY}`)).toBe('41');
    expect(values.getItem('crsqlite_push_cursor')).toBeNull();

    migrateLegacyPersonalPushCursor(values, PERSONAL_KEY);
    expect(values.getItem(`crsqlite_push_cursor:${PERSONAL_KEY}`)).toBe('41');
  });

  it('never overwrites a keyed cursor with a stale unkeyed one', () => {
    const values = storage({
      crsqlite_push_cursor: '3',
      [`crsqlite_push_cursor:${PERSONAL_KEY}`]: '90',
    });

    migrateLegacyPersonalPushCursor(values, PERSONAL_KEY);

    expect(values.getItem(`crsqlite_push_cursor:${PERSONAL_KEY}`)).toBe('90');
    expect(values.getItem('crsqlite_push_cursor')).toBeNull();
  });

  it('leaves storage untouched when there is nothing to migrate', () => {
    const values = storage();
    migrateLegacyPersonalPushCursor(values, PERSONAL_KEY);
    expect(values.getItem(`crsqlite_push_cursor:${PERSONAL_KEY}`)).toBeNull();
  });
});

describe('reconnectDelayMs', () => {
  it('doubles from one second and caps at thirty', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 40].map(reconnectDelayMs))
      .toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('treats missing or negative attempt counts as the first attempt', () => {
    expect(reconnectDelayMs(undefined)).toBe(1000);
    expect(reconnectDelayMs(-4)).toBe(1000);
  });
});
