// What the hourly job sends first. The page script of the answer panel is held in
// pages/review5.test.ts, the Undo against an answer from another tab in pages/races.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cron } from './push.ts';
import { dueAndDevices } from './store.ts';
import { claimed, ntfyInbox, seedVerdicts, T0, testDb } from './lib/testdb.ts';
import { ALARM } from './lib/site-address.ts';

test('an alarm goes out before pushes that waited longer: "no run finished for 24 h" is not held behind a backlog', async () => {
  const { env, raw } = testDb();
  // Fourteen homes worth telling, each claimed while ntfy was down, with its delivery.
  await seedVerdicts(env, Array.from({ length: 14 }, (_, i): [string, string, number, number] => [`p_${i}`, 'opportunity', 80, T0]));
  for (let i = 0; i < 14; i++) claimed(raw, { key: `p_${i}`, at: T0 + i });
  raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('silence', 'r_1', ?, '${ALARM}no run finished for 24 h', 'm')`).run(T0 + 3_600_000);
  raw.prepare(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('source', 'site-e', ?, 'Site E: blocked', 'm')`).run(T0 + 7_200_000);
  const { alarms, owed } = await dueAndDevices(env, Date.now());
  assert.deepEqual(alarms.map((p) => p.kind), ['silence', 'source'], 'the alarms first, in the order they were claimed');
  assert.deepEqual(owed.map((p) => p.key), Array.from({ length: 14 }, (_, i) => `p_${i}`), 'then the opportunities, oldest first');
  const inbox = ntfyInbox();
  await cron(env, Date.now());
  assert.equal(inbox[0]!.title, `${ALARM}no run finished for 24 h`, 'sent in the first hour, not the third');
});
