// How the judges do, measured against his answers and against what reached his phone (judges.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Env } from './env.ts';
import { byHand, seedVerdicts, setStep, testDb } from './lib/testdb.ts';
import { agreement, alerts } from './judges.ts';
import { ALERT_FLOOR } from './store.ts';
import { OWNER_HUNT } from './people.ts';

const H = 3_600_000;
const DAY = 24 * H;
/** Sunday 22 Nov 2026, noon in Brussels. */
const NOW = Date.UTC(2026, 10, 22, 11, 0);
/** Monday 16 Nov 2026, midnight in Brussels: the first of the seven days that end on NOW. */
const MONDAY = Date.UTC(2026, 10, 15, 23, 0);
const T = MONDAY - 3 * DAY;

async function verdictOf(env: Env, id: string, property: string, stage: string, tier: string, jv: string, at: number): Promise<void> {
  await byHand(env).prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done') ON CONFLICT(id) DO NOTHING`)
    .bind(id.split(':')[1], at, at).run();
  // One current verdict a home, as an ingest leaves it: the older one stays, no longer current.
  await byHand(env).prepare(`UPDATE verdicts SET current = 0 WHERE property_id = ?`).bind(property).run();
  // An opportunity at a score that is pushed (store.ts ALERT_FLOOR), a maybe in its band.
  await byHand(env).prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                             VALUES (?, ?, ?, ?, ?, ?, ?, 'seeded', (SELECT hash FROM inputs LIMIT 1), ?, 'test')`)
    .bind(id, property, id.split(':')[1], at, stage, tier, tier === 'opportunity' ? 80 : 60, jv).run();
}

async function answer(env: Env, property: string, verdict: string | null, thumb: 1 | -1, at: number, undone?: number): Promise<void> {
  await byHand(env).prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb, undone_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(property, verdict, at, thumb, undone ?? null).run();
}

async function pushed(env: Env, property: string, sent: number | null, message = 'A garage, and EPC B', kind = 'opportunity'): Promise<void> {
  await byHand(env).prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES (?, ?, ?, ?, 'Opportunity', ?, ?)`)
    .bind(kind, property, sent ?? NOW, sent, message, `/p/${property}`).run();
}

test('his answers are counted on the verdict he saw, the last one that stands on each home', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T], ['p_2', 'opportunity', 78, T], ['p_3', 'maybe', 60, T],
    ['p_4', 'opportunity', 76, T], ['p_5', 'maybe', 66, T], ['p_6', 'maybe', 50, T], ['p_7', 'opportunity', 77, T]]);
  await answer(env, 'p_7', 'p_7:r_1:final', -1, T + H);                // two that stand: only the later counts
  await answer(env, 'p_7', 'p_7:r_1:final', 1, T + 3 * H);
  await answer(env, 'p_1', 'p_1:r_1:final', 1, T + H);
  await answer(env, 'p_2', 'p_2:r_1:final', -1, T + H);
  await answer(env, 'p_3', 'p_3:r_1:final', -1, T + H);
  await answer(env, 'p_4', 'p_4:r_1:final', 1, T + H, T + 2 * H);      // taken back
  await answer(env, 'p_5', 'p_5:r_1:final', -1, T + H, T + 2 * H);     // undone by his next answer
  await answer(env, 'p_5', 'p_5:r_1:final', 1, T + 2 * H);
  await answer(env, 'p_6', null, 1, T + H);                            // no verdict was in front of him
  const a = await agreement(env, OWNER_HUNT, ALERT_FLOOR);
  assert.deepEqual(a.tiers, { opportunity: { up: 2, down: 1 }, maybe: { up: 1, down: 1 }, no: { up: 0, down: 0 } });
  assert.equal(a.answers, 5);
  assert.equal(a.agree, 3, 'the opportunities he would visit, and the maybe he would not');
  assert.deepEqual(a.final, { up: 2, down: 1 }, "the final call's opportunities");
});

test('each version of the judges is counted on its own, the newest first', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T], ['p_2', 'maybe', 60, T], ['p_3', 'maybe', 60, T]]);
  await verdictOf(env, 'p_2:r_2:assess', 'p_2', 'assess', 'opportunity', 'jv2', T + DAY);
  await verdictOf(env, 'p_3:r_2:assess', 'p_3', 'assess', 'maybe', 'jv2', T + DAY);
  await answer(env, 'p_1', 'p_1:r_1:final', 1, T + H);
  await answer(env, 'p_2', 'p_2:r_2:assess', 1, T + DAY + H);
  await answer(env, 'p_3', 'p_3:r_2:assess', -1, T + DAY + 2 * H);
  const a = await agreement(env, OWNER_HUNT, ALERT_FLOOR);
  assert.deepEqual(a.versions, [
    { judge_version: 'jv2', first: T + DAY + H, last: T + DAY + 2 * H, answers: 2, agree: 2 },
    { judge_version: 'jv1', first: T + H, last: T + H, answers: 1, agree: 1 },
  ]);
  assert.deepEqual(a.final, { up: 1, down: 0 }, 'only the final call is counted as the final call');
});

test('a new answer is counted at once; between changes the number is read, not worked out', async () => {
  const { env, calls } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T], ['p_2', 'opportunity', 78, T]]);
  await answer(env, 'p_1', 'p_1:r_1:final', 1, T + H);
  assert.equal((await agreement(env, OWNER_HUNT, ALERT_FLOOR)).answers, 1);
  calls();
  assert.equal((await agreement(env, OWNER_HUNT, ALERT_FLOOR)).answers, 1);
  assert.equal(calls(), 1, 'one read: the counters with the kept number');
  await answer(env, 'p_2', 'p_2:r_1:final', -1, T + 2 * H);
  assert.equal((await agreement(env, OWNER_HUNT, ALERT_FLOOR)).answers, 2);
});

test('alerts: the last seven days, one alert per send, and nothing that never reached his phone', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T], ['p_2', 'opportunity', 80, T], ['p_3', 'opportunity', 80, T],
    ['p_4', 'opportunity', 80, T], ['p_5', 'opportunity', 80, T], ['p_6', 'opportunity', 80, T], ['p_7', 'opportunity', 80, T],
    ['p_8', 'opportunity', 80, T]]);
  await pushed(env, 'p_8', MONDAY + 5 * DAY + 9 * H);           // the same home as p_4, told in the same alert: once
  raw.prepare(`UPDATE properties SET merged_into = 'p_4' WHERE id = 'p_8'`).run();
  await pushed(env, 'p_1', MONDAY + 3 * DAY + 10 * H);          // Thursday, alone
  await pushed(env, 'p_2', MONDAY + 4 * DAY + 18 * H);          // Friday, with p_3: one alert, two homes
  await pushed(env, 'p_3', MONDAY + 4 * DAY + 18 * H);
  await pushed(env, 'p_4', MONDAY + 5 * DAY + 9 * H);           // Saturday
  await pushed(env, 'p_5', null);                               // claimed, never sent
  await pushed(env, 'p_6', MONDAY + 5 * DAY, '');               // seen while calibrating: marked as told, never sent
  await pushed(env, 'p_7', MONDAY - 2 * DAY);                   // before the seven days
  await pushed(env, 'Site A', MONDAY + DAY, 'Site A answered nothing', 'source');
  const x = await alerts(env, OWNER_HUNT, NOW);
  assert.deepEqual(x.days.map((d) => d.alerts), [0, 0, 0, 1, 1, 1, 0]);
  assert.deepEqual(x.days.map((d) => d.homes), [0, 0, 0, 1, 2, 1, 0]);
  assert.equal(x.days[0]!.start, MONDAY);
  assert.deepEqual(x.week, { alerts: 3, homes: 4 });
  assert.equal(x.pushed, 5, 'every home alerted so far, before the seven days too');
});

test('his answers on the alerted homes, and how long each took to reach his phone', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T], ['p_2', 'opportunity', 80, T], ['p_3', 'opportunity', 80, T],
    ['p_4', 'opportunity', 80, T], ['p_5', 'opportunity', 80, T]]);
  for (const [id, hours] of [['p_1', 10], ['p_2', 30], ['p_3', 30], ['p_4', 70], ['p_5', 5]] as const) await pushed(env, id, T + hours * H);
  await answer(env, 'p_1', 'p_1:r_1:final', 1, T + DAY);
  await answer(env, 'p_2', 'p_2:r_1:final', -1, T + DAY);
  setStep(raw, 'p_3', 'passed', T + DAY);
  await answer(env, 'p_5', 'p_5:r_1:final', 1, T + DAY);
  const x = await alerts(env, OWNER_HUNT, NOW);
  assert.deepEqual([x.pushed, x.liked, x.disliked, x.passed], [5, 2, 1, 1]);
  assert.equal(x.hours.median, 30);
  assert.deepEqual(x.hours.bins, [1, 1, 0, 2, 0, 0, 0, 1, 0, 0, 0], 'ten hours a bin, the last 100 h and more');
});
