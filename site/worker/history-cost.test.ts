// A home's History (store.ts homeHistory), on every page that shows a home and beside Today's list,
// reads that home's own actions, and those of the homes joined into it, by their index
// (actions_property). Asked as one condition with an OR, SQLite read the log by
// kind (actions_kind), every answer, undo and change of step of every home in every hunt, to find a
// home's few: on a log with 300 of the owner's own answers undone in a month,
// Today read 2,719 rows and a home's page 2,660, over their
// ceilings of 2,500 and 1,500.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './lib/testdb.ts';
import { HISTORY } from './store.ts';

test('a home\'s History reads that home\'s actions by their index, not the whole log', () => {
  const { raw } = testDb();
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${HISTORY}`).all('p_1', 'h_1') as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(plan.some((d) => /SEARCH actions USING (COVERING )?INDEX actions_property \(property_id=\?/.test(d)), plan.join('\n'));
  assert.deepEqual(plan.filter((d) => /SCAN actions|actions USING (COVERING )?INDEX actions_kind/.test(d)), [], plan.join('\n'));
});
