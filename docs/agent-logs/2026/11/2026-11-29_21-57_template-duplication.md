# Template duplication investigation

- Agent: Copilot
- Started: 2026-11-29 21:57 +0100
- Status: Fix implemented and verified
- Revision: 69243da

## Objective

Explain why the starter templates appear in repeated groups and can return after deletion.

## Progress

- The screenshot shows repeated sets of Meeting Notes, Project Brief, Journal Entry and Bug
  Report, the exact four starters in `frontend/src/store/syncStore.js`.
- `openDatabaseEntry` calls `ensureTemplatesSchema` before either the personal loading page's
  initial sync or a shared space's bootstrap sync. When the local templates table is empty,
  the schema helper calls `seedDefaultTemplates`, which inserts each starter with a fresh UUID.
- The templates table is a CRR. The different IDs represent different rows and sync does not
  deduplicate them by name. `templateStore.deleteTemplate` deletes by ID, so a later set with
  fresh IDs is not the same set being resurrected.
- Reopening an intentionally empty local table also seeds another set. Existing nonempty local
  tables do not seed on ordinary initialization, so the precise trigger for this user's
  particular batches is not established without device or database history.
- The shipped template specification already notes duplicate seeding across replicas.

## Changes Made

- Browser database initialization no longer inserts templates, even when its table is empty;
  the Templates manager offers the unchanged starter definitions as an explicit action.
- GPT-6.2 Sol review found that the original server-seeding fix caused duplicate starters on
  old clients and could leave new libraries empty during mixed-version deployment. Server
  seeding has been removed. Explicit installation avoids both rollout regressions without
  discarding pending changes from old replicas.
- Existing template rows are not changed or deduplicated.
- Documented the current behavior and old-client rollout limitation in
  `docs/architecture/data-model.md` and the shipped template specification.

## Tests

- `npm run test:fe`: 1,466 tests passed in 124 files.
- `npm run test:be`: 1,305 tests passed, one skipped, in Docker.
- The seven targeted template and sync test files passed 108 tests; changed-file ESLint,
  frontend production build and `git diff --check` passed.
- Browser verification against an isolated backend: an empty library stayed empty on a fresh
  device; the confirmed starter action added four templates which synced to a second replica;
  after deleting all four, both replicas remained empty on reload. The action was visible at
  a 375px viewport. No production data was accessed.
- GPT-6.2 Sol re-reviewed the final approach and reported no significant issues.

## Open Items / Notes

- Existing duplicate starters require manual review and deletion; automatically deleting them
  could destroy user edits or style assignments.
- Older clients can still seed duplicates until they are updated; the new version does not
  add a second automatic source of starters to those libraries.
- The screenshot alone does not establish which devices or initialization events created the
  displayed sets.
