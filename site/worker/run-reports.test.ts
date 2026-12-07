// A run's report per hunt: what it judged, what came new, what waits and what
// it has not checked, and the places version it read, kept under the batch's run, one row a hunt; and a
// move of a place the run has read leaves the owner's "Put School back".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { postAsIs, seedPlaces, T0, testDb } from './lib/testdb.ts';
import { PAIR } from './lib/places-fixture.ts';
import { CONTRACT } from './store.ts';
import { OWNER_HUNT, placesOfHunt } from './people.ts';

type Env = ReturnType<typeof testDb>['env'];
const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((r) => ({ ...(r as object) }));
const RUN = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * 3_600_000, finished: T0 + n * 3_600_000 + 60_000, status: 'done' });
const send = (env: Env, body: Record<string, unknown>) => postAsIs(env, '/api/ingest', { contract: CONTRACT, ...body });
const error = async (res: Response) => ((await res.json()) as { error: string }).error;
const GOOD = { hunt: OWNER_HUNT, judged: 31, new: 12, waiting: 379, unchecked: 1500, places: 1, only: false };

test('a run\'s reports are kept, one a hunt, and the same batch twice keeps one row', async () => {
  const { env, raw } = testDb();
  for (const n of [1, 2]) {
    const res = await send(env, { run: RUN(1), reports: [GOOD] });
    assert.equal(res.status, 200, `sent ${n} times: ${await res.clone().text()}`);
  }
  assert.deepEqual(rows(raw, `SELECT * FROM run_reports`), [
    { run_id: 'r_1', hunt_id: OWNER_HUNT, judged: 31, new: 12, waiting: 379, unchecked: 1500, places_version: 1, only: 0, at: T0 + 3_600_000 }]);
  assert.equal((await send(env, { run: RUN(2), reports: [{ ...GOOD, judged: 0, only: true }] })).status, 200);
  assert.deepEqual(rows(raw, `SELECT run_id, judged, only FROM run_reports ORDER BY run_id`), [
    { run_id: 'r_1', judged: 31, only: 0 }, { run_id: 'r_2', judged: 0, only: 1 }]);
});

test('a report is refused for a key the site doesn\'t know, a hunt it doesn\'t hold, or a version the hunt hasn\'t reached', async () => {
  const { env, raw } = testDb();
  for (const [reports, message] of [
    [[{ ...GOOD, done: 3 }], 'reports: "done" is not part of a hunt\'s report'],
    [[{ ...GOOD, hunt: undefined }], 'reports: "hunt" is required, the hunt the report is of'],
    [[{ ...GOOD, hunt: 'h_nope0000000' }], 'reports: no hunt h_nope0000000'],
    [[GOOD, GOOD], `reports: ${OWNER_HUNT} is named twice`],
    [[{ ...GOOD, places: 2 }], `reports: ${OWNER_HUNT}'s places 2 is not a version its places have reached`],
    [[{ ...GOOD, judged: -1 }], `reports: ${OWNER_HUNT}'s judged must be a whole number, 0 or more`],
    [[{ ...GOOD, waiting: 2.5 }], `reports: ${OWNER_HUNT}'s waiting must be a whole number, 0 or more`],
    [[{ ...GOOD, only: 'no' }], `reports: ${OWNER_HUNT}'s only must be true or false`],
  ] as Array<[unknown[], string]>) {
    const res = await send(env, { run: RUN(1), reports });
    assert.equal(res.status, 400, message);
    assert.equal(await error(res), message);
  }
  assert.deepEqual(rows(raw, `SELECT * FROM run_reports`), []);
  assert.deepEqual(rows(raw, `SELECT id FROM runs`), [], 'nothing of the batch is stored');
});

test('a report takes `was` off a move the run has read, and only that', async () => {
  const { env } = testDb();
  const [station, centre] = PAIR;
  const vilvoorde = { name: 'Vilvoorde', lat: 50.9244, lon: 4.4331, from: 'station' as const, key: 'vilvoorde' };
  await seedPlaces(env, OWNER_HUNT, [{ ...station, points: [...station.points, vilvoorde], movedIn: 2, was: station.points }, centre]);   // version 2
  assert.equal((await send(env, { run: RUN(1), reports: [{ ...GOOD, places: 1 }] })).status, 200);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places[0].was, station.points, 'a run that read version 1 has not read the move');
  assert.equal((await send(env, { run: RUN(2), reports: [{ ...GOOD, places: 2 }] })).status, 200);
  const after = await placesOfHunt(env, OWNER_HUNT);
  assert.equal(after.places[0].was, undefined, 'read: nothing is left to put back');
  assert.equal(after.places[0].movedIn, 2);
  assert.equal(after.places[0].points.length, 4);
  assert.equal(after.version, 2, 'a report saves no new version');
});

test('a report sent while a Save moved the places meanwhile leaves `was` to the next report', async () => {
  const { env, raw, between } = testDb();
  const [station, centre] = PAIR;
  await seedPlaces(env, OWNER_HUNT, [{ ...station, movedIn: 2, was: [station.points[0]] }, centre]);   // version 2
  between(/INSERT INTO run_reports/, () => seedPlaces(env, OWNER_HUNT, [{ ...station, name: 'Trains', movedIn: 2, was: [station.points[0]] }, centre]));   // version 3, meanwhile
  assert.equal((await send(env, { run: RUN(1), reports: [{ ...GOOD, places: 2 }] })).status, 200);
  const after = await placesOfHunt(env, OWNER_HUNT);
  assert.deepEqual(after.places[0].was, [station.points[0]], 'the Save made meanwhile stands as it was saved');
  assert.equal(after.places[0].name, 'Trains');
  assert.deepEqual(rows(raw, `SELECT count(*) AS n FROM run_reports`), [{ n: 1 }], 'the report itself is kept');
});
