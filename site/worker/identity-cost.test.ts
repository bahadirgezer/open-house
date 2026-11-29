// The identity pass (store.ts waiting) looks for the live homes whose address key is not made
// yet, or was made by older rules. It runs after every batch of the run that writes homes, ads,
// pairs or merges, in the address check of a batch with addresses, in the hourly job and on
// Health. Mostly none waits, and a pass that reads every home all the same (SCAN properties)
// costs the more the more homes there are, times the many passes of a run. By its index a pass reads
// only the homes that wait, in the index's own order, so its limit ends the read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDENTITY } from './lib/address.ts';
import { testDb } from './lib/testdb.ts';
import { WAITING_FOR_A_KEY } from './store.ts';

test('the identity pass finds the homes that wait for a key by its index, in its order, not by reading every home', () => {
  const { raw } = testDb();
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${WAITING_FOR_A_KEY}`).all(IDENTITY, 200) as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(plan.some((d) => /SEARCH properties USING (COVERING )?INDEX properties_waiting/.test(d)), plan.join('\n'));
  assert.deepEqual(plan.filter((d) => /SCAN properties|TEMP B-TREE/.test(d)), [], plan.join('\n'));
});
