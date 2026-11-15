import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './lib/testdb.ts';

test('the migration creates every table', () => {
  const { raw } = testDb();
  const names = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r: any) => r.name);
  for (const t of ['events', 'failed_pages', 'inputs', 'listings', 'mail_seen', 'match_candidates', 'notes', 'out_of_scope', 'properties',
    'proposals', 'pushes', 'reactions', 'runs', 'settings', 'source_health', 'verdicts'])
    assert.ok(names.includes(t), t);
});

test('a listing needs its property, and tier and thumb are checked', () => {
  const { raw } = testDb();
  assert.throws(() => raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
    VALUES ('site-a:1', 'p_missing', 'site-a', '1', 'u', '{}', 'h', 'r', 1, 1)`));
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_1', 1, 1)`);
  raw.exec(`INSERT INTO runs (id, kind, started) VALUES ('r', 'normal', 1); INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  const verdict = (tier: string, stage: string, input: string, judge: string) => () => raw.exec(
    `INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
     VALUES ('v', 'p_1', 'r', 1, '${stage}', '${tier}', 50, 'w', '${input}', '${judge}', 'm')`);
  assert.throws(verdict('great', 'final', 'h', 'j'), 'a tier that is not one');
  assert.throws(verdict('maybe', 'guess', 'h', 'j'), 'a stage that is not one');
  assert.throws(verdict('maybe', 'final', '', 'j'), 'no input');
  assert.throws(verdict('maybe', 'final', 'nope', 'j'), 'an input that is not stored');
  assert.throws(verdict('maybe', 'final', 'h', ''), 'no judge version');
  assert.doesNotThrow(verdict('maybe', 'final', 'h', 'j'));
  assert.throws(() => raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_1', 1, 0)`));
});
