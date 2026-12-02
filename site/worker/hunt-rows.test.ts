// Every row that belongs to a hunt or a person names them: two hunts may each hold their own for one home.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { testDb } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

/** The owner's hunt with one home, a verdict on it, a mark and a push. */
function judged(): DatabaseSync {
  const { raw } = testDb();
  raw.exec(`
    INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_1', 1, 1);
    INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', 1, 2, 'done');
    INSERT INTO inputs (hash, json, at) VALUES ('h1', '{}', 1);
    INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
      VALUES ('p_1:r_1:final', 'p_1', 'r_1', 2, 'final', 'maybe', 60, 'seeded', 'h1', 'jv1', 'test');
    INSERT INTO marks (property_id, category, value, at) VALUES ('p_1', 'light', 1, 7);
    INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', 'p_1', 11, 12, 'Opportunity', 'said', '/p/p_1');
  `);
  return raw;
}

const one = (raw: DatabaseSync, q: string, ...args: Array<string | number>) => ({ ...(raw.prepare(q).get(...args) as Record<string, unknown>) });

/** A verdict made by hand for `hunt`: its run and input with it, and an id of its own per hunt. */
function insertVerdict(raw: DatabaseSync, v: { hunt: string; home: string; current: 0 | 1; run?: string }): void {
  const run = v.run ?? 'r_1';
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', 1, 2, 'done')`).run(run);
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES ('h1', '{}', 1)`).run();
  raw.prepare(`INSERT OR IGNORE INTO properties (id, first_seen, last_seen) VALUES (?, 1, 1)`).run(v.home);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current, hunt_id)
               VALUES (?, ?, ?, 2, 'final', 'maybe', 60, 'by hand', 'h1', 'jv1', 'test', ?, ?)`)
    .run(`${v.home}:${run}:final:${v.hunt}`, v.home, run, v.current, v.hunt);
}

test('a mark and a push are kept per hunt: two hunts may each hold their own for one home', () => {
  const raw = judged();
  raw.exec(`INSERT INTO hunts (id, name, made_by, made_at) VALUES ('h_mom0000000', 'Mom & Dad', '${OWNER}', 1)`);
  raw.exec(`INSERT INTO marks (hunt_id, person_id, property_id, category, value, at) VALUES ('h_mom0000000', '${OWNER}', 'p_1', 'light', -1, 20)`);
  raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, title, message) VALUES ('h_mom0000000', 'opportunity', 'p_1', 21, 'Opportunity', 'said')`);
  assert.equal(one(raw, `SELECT COUNT(*) AS n FROM marks WHERE property_id = 'p_1'`).n, 2);
  assert.equal(one(raw, `SELECT COUNT(*) AS n FROM pushes WHERE key = 'p_1'`).n, 2);
  assert.throws(() => raw.exec(`INSERT INTO marks (hunt_id, person_id, property_id, category, value, at) VALUES ('h_mom0000000', '${OWNER}', 'p_1', 'light', 1, 22)`), /UNIQUE|PRIMARY/);
});

test('two hunts hold a current verdict each for one home; one hunt cannot hold two', () => {
  const raw = judged();
  raw.exec(`INSERT INTO hunts (id, name, made_by, made_at) VALUES ('h_mom0000000', 'Mom & Dad', '${OWNER}', 1)`);
  raw.exec(`UPDATE verdicts SET current = 0`);
  insertVerdict(raw, { hunt: OWNER_HUNT, home: 'p_1', current: 1 });
  insertVerdict(raw, { hunt: 'h_mom0000000', home: 'p_1', current: 1 });
  assert.throws(() => insertVerdict(raw, { hunt: 'h_mom0000000', home: 'p_1', current: 1, run: 'r_2' }), /UNIQUE/);
});

test('the indexes the pages name, and the unread counter on pushes, are there after the rebuild', () => {
  const { raw } = testDb();
  const names = (raw.prepare(`SELECT name FROM sqlite_master WHERE type IN ('index', 'trigger')`).all() as Array<{ name: string }>).map((r) => r.name);
  // A later rebuild of `pushes`, as 0024 did, would drop the deliveries' triggers without an error.
  for (const n of ['pushes_opportunity_at', 'pushes_hunt_at', 'unread_told', 'unread_untold', 'unread_retold', 'verdicts_one_current', 'deliveries_moved', 'deliveries_dropped',
    'reactions_hunt', 'notes_hunt', 'opens_person', 'actions_kind', 'events_news', 'limits_at']) assert.ok(names.includes(n), n);
  // Since 0034 a claimed opportunity moves its hunt's pushes, which Unread is kept
  // under, and for one more release its hunt's unread, which the Worker before it read.
  const hunt = () => ({ ...one(raw, `SELECT unread, pushed FROM hunt_versions WHERE hunt_id = '${OWNER_HUNT}'`) }) as { unread: number; pushed: number };
  const at = hunt();
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_9', 1, 1)`);
  raw.exec(`INSERT INTO pushes (hunt_id, kind, key, at, title, message) VALUES ('${OWNER_HUNT}', 'opportunity', 'p_9', 1, 't', 'm')`);
  assert.deepEqual(hunt(), { unread: at.unread + 1, pushed: at.pushed + 1 }, 'a claimed opportunity still moves what is unread');
});
