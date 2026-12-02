// The lists are drawn for one house hunt: Today's
// shortlist, what an answer takes off Today, the step a row says, the verdicts the lists sort and
// count by, the map's spots and the next home to calibrate on are the hunt's alone. A list kept
// once per change (lib/cache.ts) is kept per hunt, so one hunt's is never drawn for another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Env = Parameters<typeof browse>[0];

/** Inserts `row`'s keys and values into `table`. */
function addRow(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** p_1 to p_3, each at a point of its own, judged for the owner's hunt (an opportunity, then two
 *  maybes), and Mom's hunt with verdicts of its own (p_1 a maybe, p_3 an opportunity), p_2 on its
 *  shortlist (Watching), and its Not for me on p_1. The owner said and set nothing. */
async function twoHunts() {
  const made = testDb();
  const { env, raw } = made;
  await seedVerdicts(env, [['p_1', 'opportunity', 80, T0], ['p_2', 'maybe', 60, T0], ['p_3', 'maybe', 55, T0]]);
  raw.exec(`UPDATE properties SET lat = 51.0065 + CAST(substr(id, 3) AS REAL) / 100, lon = 4.4686`);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  for (const [home, tier, score] of [['p_1', 'maybe', 50], ['p_3', 'opportunity', 90]] as const) {
    addRow(raw, 'verdicts', { id: `${home}:r_1:final:moms`, hunt_id: MOMS, property_id: home, run_id: 'r_1', at: T0 + 1, stage: 'final', tier, score,
      why: 'moms', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  }
  addRow(raw, 'steps', { hunt_id: MOMS, person_id: MOM, property_id: 'p_2', step: 'watching', at: T0 + 2 });
  addRow(raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_1', verdict_id: 'p_1:r_1:final:moms', at: T0 + 3, thumb: -1 });
  return made;
}

const page = async (env: Env, person: string, path: string) =>
  (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } })).text();
/** The homes of every row of a list page, in its order. */
const rows = (html: string) => [...new Set([...html.matchAll(/<li class="row[^"]*"><a href="\/(?:all)?\?p=(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))];
/** The homes of Today's "Your shortlist". */
const shortlist = (html: string) => rows(html.split('<h2>Your shortlist</h2>')[1]?.split('</ol>')[0] ?? '');
/** The homes a row of the page says a step of: "Watching", "Visiting"… */
const stepped = (html: string) => [...html.matchAll(/id="mine-(p_[a-z0-9_]+)"[^>]*><span class="mine">/g)].map((m) => m[1]!);
const count = async (env: Env, person: string, query: string) =>
  ((JSON.parse(await page(env, person, `/all/count?${query}`))) as { n: number }).n;

test('Today and All list only their hunt\'s shortlist, answers and verdicts', async () => {
  const { env } = await twoHunts();
  const his = await page(env, OWNER, '/');
  assert.deepEqual(shortlist(his), [], 'Mom\'s Watching is not on the owner\'s shortlist');
  assert.deepEqual(rows(his), ['p_1', 'p_2', 'p_3'], 'by his verdicts alone; her Not for me takes nothing off his Today');
  assert.deepEqual(stepped(await page(env, OWNER, '/all')), [], 'All homes says no step of his');
  assert.deepEqual([await count(env, OWNER, 'tier=opportunity'), await count(env, OWNER, 'tier=maybe')], [1, 2], 'his verdicts counted, not hers');

  const hers = await page(env, MOM, '/');
  assert.deepEqual(shortlist(hers), ['p_2'], 'her Watching is on her shortlist');
  assert.ok(!rows(hers).includes('p_1'), 'her Not for me takes p_1 off her Today');
  assert.ok(rows(hers).includes('p_3'), 'her opportunity');
  assert.deepEqual(stepped(await page(env, MOM, '/all')), ['p_2'], 'All homes says her step');
  assert.deepEqual([await count(env, MOM, 'tier=opportunity'), await count(env, MOM, 'tier=maybe')], [1, 1], 'her verdicts counted');
});

test('a list kept once per change is kept per hunt: one hunt\'s is never drawn for another', async () => {
  const { env, between } = await twoHunts();
  assert.deepEqual(shortlist(await page(env, MOM, '/')), ['p_2'], 'Mom\'s Today, worked out and kept');
  let worked = 0;
  const watch = () => between(/ AS fold FROM properties p\b/, async () => { worked += 1; });
  watch();
  assert.deepEqual(shortlist(await page(env, OWNER, '/')), [], 'the owner\'s own Today, not the one kept for Mom');
  assert.equal(worked, 1, 'worked out for the owner');
  watch();
  assert.deepEqual(shortlist(await page(env, OWNER, '/')), []);
  assert.equal(worked, 1, 'and kept: the owner\'s next look reads no list');
});

test('the map\'s spots and the next home to calibrate on are the hunt\'s', async () => {
  const { env } = await twoHunts();
  // A spot's flags (store.ts MapSpot): 1 on the hunt's shortlist or its yes, 2 its no.
  const flags = async (person: string) => {
    const json = /<script type="application\/json" class="tm-pts">([^<]*)<\/script>/.exec(await page(env, person, '/all/map'))?.[1] ?? '[]';
    return Object.fromEntries((JSON.parse(json) as Array<[string, number, number, number]>).map((s) => [s[0], s[3] & 3]));
  };
  assert.deepEqual(await flags(OWNER), { p_1: 0, p_2: 0, p_3: 0 }, 'nothing of Mom\'s on the owner\'s map');
  assert.deepEqual(await flags(MOM), { p_1: 2, p_2: 1, p_3: 0 }, 'her Not for me and her Watching');
  // Teach it your taste: how many homes the hunt reacted to, and the home it shows next (its Skip link names it).
  const taste = async (person: string) => {
    const html = await page(env, person, '/taste');
    return [Number(/(\d+) of about/.exec(html)?.[1]), /href="\/taste\?skip=(p_[a-z0-9_]+)"/.exec(html)?.[1] ?? null];
  };
  assert.deepEqual(await taste(OWNER), [0, 'p_1'], 'the owner reacted to nothing: his top opportunity first, whatever Mom said of it');
  assert.deepEqual(await taste(MOM), [1, 'p_3'], 'Mom reacted to p_1: never offered to her again');
});

test('a number kept for one hunt is never read for another: Mom\'s pages are the same whether or not the owner\'s were drawn first', async () => {
  const PAGES = ['/p/p_1', '/judges', '/search/facts', '/', '/all', '/map'];
  /** Each page of Mom's, its main part (or the whole answer when it has none), with no moment of the clock in it. */
  const moms = async (ownerFirst: boolean) => {
    const { env, raw } = await twoHunts();
    // The owner's own numbers: p_2 on his list, and his yes on p_1.
    addRow(raw, 'steps', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_2', step: 'watching', at: T0 + 4 });
    addRow(raw, 'reactions', { hunt_id: OWNER_HUNT, person_id: OWNER, property_id: 'p_1', verdict_id: 'p_1:r_1:final', at: T0 + 5, thumb: 1 });
    if (ownerFirst) {
      const his = await page(env, OWNER, '/p/p_1');
      assert.match(his, /Against your 2 other homes/, 'his score is set against his list: p_2 and p_3');
      assert.match(await page(env, OWNER, '/judges'), /1 of 1<\/b><span>agrees with the judges/);
      assert.match(await page(env, OWNER, '/search/facts'), /"2800":\{[^}]*"yes":1/);
      for (const path of PAGES) await page(env, OWNER, path);
    }
    const out: string[] = [];
    for (const path of PAGES) {
      const text = await page(env, MOM, path);
      out.push((text.match(/<main[\s\S]*<\/main>/)?.[0] ?? text).replace(/\b1\d{12}\b/g, 'T'));
    }
    return out;
  };
  const [after, alone] = [await moms(true), await moms(false)];
  for (const [i, path] of PAGES.entries()) assert.equal(after[i], alone[i], path);
  assert.match(after[0]!, /Against your 1 other home<\/p>/, 'hers against her list: p_3 alone, as she turned p_1 down');
});
