// What the pages round a home read is their hunt's:
// the other homes drawn round it on its map, the homes Side by side offers from it, each home on an
// address's page with its verdict, the alerts How the judges do counts, the answers the search's map
// counts per postcode, and the verdict a click is logged on. Another hunt's verdicts, steps, answers
// and pushes are on the same homes in every test below, so a read that let them through shows here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { addressKey, addressParts } from '../lib/address.ts';
import { addressPath, buildingOf } from '../lib/fold.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
const NOW = Date.now();
const H = 3_600_000;
type Env = Parameters<typeof browse>[0];

function addRow(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** p_1 to p_3, each at a point of its own, judged for the owner's hunt (an opportunity, a maybe, a
 *  no); and Mom in a hunt of her own, whose one verdict calls p_3 an opportunity. */
async function twoHunts() {
  const made = testDb();
  const { env, raw } = made;
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T0], ['p_2', 'maybe', 60, T0], ['p_3', 'no', 30, T0]]);
  raw.exec(`UPDATE properties SET lat = 51.0065 + CAST(substr(id, 3) AS REAL) / 100, lon = 4.4686`);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  addRow(raw, 'verdicts', { id: 'p_3:r_1:final:moms', hunt_id: MOMS, property_id: 'p_3', run_id: 'r_1', at: T0 + 1, stage: 'final', tier: 'opportunity',
    score: 90, why: 'moms', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  return made;
}

const page = async (env: Env, person: string, path: string) =>
  (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } })).text();
let taps = 0;
/** A tap of `person`'s page, as its script sends it (x-live), with its own id. */
const click = async (env: Env, person: string, path: string, fields: Record<string, string>) =>
  browse(env, path, { method: 'POST', body: new URLSearchParams({ tap: `tap-around-${String(++taps).padStart(4, '0')}`, ...fields }), redirect: 'manual',
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });

test('the homes drawn round a home on its map are its hunt\'s: judged worth a look there, never only elsewhere', async () => {
  const { env } = await twoHunts();
  const round = async (person: string) =>
    (JSON.parse(await page(env, person, '/p/p_1/others')) as { others: Array<{ id: string }> }).others.map((o) => o.id).sort();
  assert.deepEqual(await round(OWNER), ['p_2'], 'his maybe; not p_3, a no for his hunt, whatever Mom\'s hunt was told');
  assert.deepEqual(await round(MOM), ['p_3'], 'her opportunity; not p_2, which her hunt never judged');
});

test('Side by side offers the hunt\'s own shortlist alone', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'steps', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', step: 'watching', at: T0 + 10 });
  addRow(raw, 'steps', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_2', step: 'visiting', at: T0 + 5 });
  addRow(raw, 'steps', { hunt_id: MOMS, person_id: MOM, property_id: 'p_3', step: 'watching', at: T0 + 20 });   // Mom's, and the latest
  const sideBySide = (html: string) => [...html.matchAll(/href="\/compare\?a=p_1&amp;b=(p_[a-z0-9_]+)">Side by side with/g)].map((m) => m[1]);
  assert.deepEqual(sideBySide(await page(env, OWNER, '/p/p_1')), ['p_2'], 'his Visiting; not Mom\'s Watching');
});

test('an address\'s page shows each home there with its own hunt\'s verdict, once', async () => {
  const { env, raw } = await twoHunts();
  // p_2 and p_3, two flats of one building: Teststraat 1, boxes 2 and 3.
  const keyOf = (box: string) => addressKey('2800', ...addressParts('Teststraat', '1', box))!;
  for (const id of ['p_2', 'p_3']) raw.prepare(`UPDATE properties SET box = ?, address_key = ? WHERE id = ?`).run(id.slice(2), keyOf(id.slice(2)), id);
  const path = addressPath(buildingOf(keyOf('2')))!;
  /** Each home's line on the page: its id, its verdict's word (a class) and its score. */
  const lines = (html: string) => [...html.matchAll(/<li><a href="\/p\/(p_[a-z0-9_]+)"><span class="src">[^<]*<\/span><span class="tw ([a-z]+)">[^]*?<span class="sc">([^<]*)<\/span><\/a><\/li>/g)]
    .map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(lines(await page(env, OWNER, path)), [['p_2', 'maybe', '60 of 100'], ['p_3', 'no', '30 of 100']], 'his verdicts');
  assert.deepEqual(lines(await page(env, MOM, path)), [['p_2', 'none', ''], ['p_3', 'opportunity', '90 of 100']], 'hers: p_2 not judged in her hunt');
});

test('How the judges do counts its hunt\'s own alerts: another hunt\'s that reached a phone is not the owner\'s', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key: 'p_3', at: NOW - 2 * H, sent_at: NOW - H, title: 'Opportunity', message: 'hers', click: '/p/p_3?via=push' });
  /** What the week's alerts held, in words. */
  const held = (html: string) => /<section class="jsec" aria-labelledby="j-alerts">[^]*?<p class="cap">([^<]*)<\/p><\/section>/.exec(html)?.[1];
  assert.equal(held(await page(env, OWNER, '/judges')), 'No alert has reached your phone yet.');
  assert.equal(held(await page(env, MOM, '/judges')), '1 home in this one alert.', 'hers');
});

test('the search\'s map counts the hunt\'s own answers in each postcode', async () => {
  const { env, raw } = await twoHunts();
  addRow(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', verdict_id: 'p_1:r_1:final', at: T0 + 5, thumb: 1 });
  addRow(raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_2', at: T0 + 6, thumb: -1 });
  const answers = async (person: string) => {
    const facts = JSON.parse(await page(env, person, '/search/facts')) as { postcodes: Record<string, { yes: number; no: number }> };
    return [facts.postcodes['2800']?.yes, facts.postcodes['2800']?.no];
  };
  assert.deepEqual(await answers(MOM), [0, 1], 'her Not for me alone');
  assert.deepEqual(await answers(OWNER), [1, 0], 'his Worth a visit alone');
});

test('a click that names no verdict is logged on its hunt\'s current verdict, or on none: never another hunt\'s', async () => {
  const { env, raw } = await twoHunts();
  for (const [person, hunt, home] of [[MOM, MOMS, 'p_1'], [OWNER, OWNER_HUNT, 'p_1'], [MOM, MOMS, 'p_3']] as const) {
    assert.equal((await click(env, person, `/p/${home}/mark/light`, { value: '1', hunt, home })).status, 200, `${hunt} ${home}`);
  }
  const logged = raw.prepare(`SELECT hunt_id, property_id, verdict_id FROM actions WHERE kind = 'mark' ORDER BY id`).all().map((r) => Object.values(r as object));
  assert.deepEqual(logged, [[MOMS, 'p_1', null], [OWNER_HUNT, 'p_1', 'p_1:r_1:final'], [MOMS, 'p_3', 'p_3:r_1:final:moms']],
    'p_1 is judged for the owner\'s hunt alone: Mom\'s click on it is on no verdict');
});
