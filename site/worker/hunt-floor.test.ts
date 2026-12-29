// Each hunt's floor, its line. Every hunt starts at 77, which schema/alert-rule.json names; from then on the site keeps it
// at a share of the hunt's homes (push-line.test.ts). Every hunt whose taste is taught
// claims at its own floor; a hunt not taught claims nothing, and teaching it marks what it holds as told. Moving a floor
// pushes nothing old: a lowering marks as told, in its own batch, every home it makes worth telling, and a raise drops
// only what was never told. How the judges do splits by the hunt's floor for Lena, and shows a member none.
//
// The homes here are p_2x and on: twoHunts' p_1 to p_3 carry claims of their own.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { claimOpportunities, morning } from './push.ts';
import { chosenLine } from './push-line.ts';
import { addReaction, ALERT_FLOOR, claimPushes, markCalibrated, opportunitiesToPush } from './store.ts';
import { agreement } from './judges.ts';
import { makeHunt } from './admin.ts';
import { browse, input, session, setStep, testDb } from './lib/testdb.ts';
import { DAD, MOM, MOMS, pushHunts, twoHunts } from './lib/hunts-fixture.ts';
import type { Env } from './env.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { claimsOf, judged, pass, rows, wire } from './hunt-floor-common.ts';

const RULE = JSON.parse(readFileSync(new URL('../../schema/alert-rule.json', import.meta.url), 'utf8')) as { floor: number };

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels: the day
const LATE = Date.UTC(2026, 10, 25, 22, 0);       // 23:00 the night before
const MORNING = Date.UTC(2026, 10, 26, 7, 0);     // 08:00
const LATER = Date.UTC(2026, 10, 26, 22, 0);      // 23:00 that Thursday
const NEXT = Date.UTC(2026, 10, 27, 7, 0);        // 08:00 on Friday

/** Who is owed `key`, by hunt and then person. */
const owedOf = (raw: DatabaseSync, key: string) => rows(raw, `SELECT hunt_id, person_id FROM deliveries WHERE key = ? ORDER BY hunt_id, person_id`, key).map((r) => [r.hunt_id, r.person_id]);
/** Who was told of homes since `at`, each with how many homes a message held. */
const toldSince = (raw: DatabaseSync, at: number) =>
  rows(raw, `SELECT DISTINCT person_id, items FROM sends WHERE kind = 'opportunity' AND at >= ? ORDER BY person_id, items`, at).map((r) => [r.person_id, r.items]);
const floorOf = (raw: DatabaseSync, hunt: string) => (raw.prepare(`SELECT alert_floor FROM hunts WHERE id = ?`).get(hunt) as { alert_floor: number }).alert_floor;
const setFloor = (raw: DatabaseSync, hunt: string, floor: number) => raw.prepare(`UPDATE hunts SET alert_floor = ? WHERE id = ?`).run(floor, hunt);
/** Each of `people` told of one home, in each message. */
const eachOfOne = (...people: string[]) => [...people].sort().map((p) => [p, 1]);

/** What a judge read of a home: its price, or each portal's; what else the ad says; and what happened to it since it was new. */
const facts = (price: number | null | Record<string, number>, words = '', since: string[] = []) => input(JSON.stringify({
  history: ['new', ...since].map((kind) => ({ kind })), home: { price, status: 'for_sale' }, listings: words ? [{ description: words }] : [] }));

/** A hunt's line moved by Lena's choice (push-line.ts; the shares they choose from are push-line.test.ts's). */
async function saveFloor(env: Env, raw: DatabaseSync, hunt: string, to: number): Promise<void> {
  await env.DB.batch(chosenLine(env.DB, hunt, floorOf(raw, hunt), to, Date.now()));
}

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}

// ---------------------------------------------------------------- where every hunt starts

test('every hunt starts at the floor the shared file names', async () => {
  const { env, raw } = testDb();
  const made = await makeHunt(env, OWNER, 'Lisa', 'help', T);
  assert.equal(typeof made, 'object', String(made));
  assert.deepEqual(rows(raw, `SELECT alert_floor FROM hunts ORDER BY made_at, id`).map((r) => r.alert_floor), [RULE.floor, RULE.floor], 'the owner\'s, and a new one');
  assert.equal(ALERT_FLOOR, RULE.floor);
  assert.deepEqual(rows(raw, `SELECT dflt_value FROM pragma_table_info('hunts') WHERE name = 'alert_floor'`), [{ dflt_value: String(RULE.floor) }], 'and the column\'s');
});

// ---------------------------------------------------------------- the claims

test('each taught hunt claims at its own floor', async () => {
  const { env, raw } = await pushHunts();
  setFloor(raw, MOMS, 80);
  for (const hunt of [OWNER_HUNT, MOMS]) {
    judged(raw, 'p_21', hunt, 78, T - HOUR);
    judged(raw, 'p_22', hunt, 82, T - HOUR);
  }
  await claimOpportunities(env, T);
  assert.deepEqual(claimsOf(raw, 'p_21'), [{ hunt_id: OWNER_HUNT, sent: 0, said: 1 }], 'at 78: the owner\'s hunt alone, at 77');
  assert.deepEqual(claimsOf(raw, 'p_22'), [{ hunt_id: MOMS, sent: 0, said: 1 }, { hunt_id: OWNER_HUNT, sent: 0, said: 1 }], 'at 82: in each');
  assert.deepEqual(owedOf(raw, 'p_22'), [...[DAD, MOM, OWNER].sort().map((p) => [MOMS, p]), [OWNER_HUNT, OWNER]], 'each claim reaches its own people');
  assert.deepEqual(owedOf(raw, 'p_21'), [[OWNER_HUNT, OWNER]]);
});

test('a hunt not taught claims nothing; teaching it marks what it holds as told', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  raw.prepare(`UPDATE hunts SET calibrated_at = NULL WHERE id = ?`).run(MOMS);
  judged(raw, 'p_23', MOMS, 90, T - HOUR);
  await pass(env, T, w.send);
  assert.deepEqual(claimsOf(raw, 'p_23'), [], 'not taught: nothing claimed');
  await markCalibrated(env, { person: MOM, hunt: MOMS }, T + MIN);   // Mom finishes the taste
  assert.deepEqual(claimsOf(raw, 'p_23'), [{ hunt_id: MOMS, sent: 1, said: 0 }], 'what it held is marked as told');
  judged(raw, 'p_24', MOMS, 90, T + 2 * MIN);
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(owedOf(raw, 'p_23'), [], 'nobody hears of it');
  assert.deepEqual(claimsOf(raw, 'p_24'), [{ hunt_id: MOMS, sent: 1, said: 1 }], 'what it judged after is pushed');
  assert.deepEqual(toldSince(raw, T + HOUR), eachOfOne(DAD, MOM, OWNER));
});

test('a waiting push for a home under its hunt\'s new floor is dropped', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
  const w = wire(made.devices);
  setFloor(raw, MOMS, 80);
  judged(raw, 'p_22', MOMS, 82, LATE - HOUR);
  await pass(env, LATE, w.send);
  assert.deepEqual(claimsOf(raw, 'p_22'), [{ hunt_id: MOMS, sent: 0, said: 1 }], 'claimed at night, waiting for the morning');
  assert.ok(owedOf(raw, 'p_22').some(([, p]) => p === MOM));
  await saveFloor(env, raw, MOMS, 85);
  await morning(env, MORNING, w.send);
  assert.deepEqual([w.app, w.ntfy], [[], []], 'the morning tells nobody of it');
  await pass(env, MORNING + 17 * MIN, w.send);
  assert.deepEqual([claimsOf(raw, 'p_22'), owedOf(raw, 'p_22')], [[], []], 'and the hourly job drops it, never told');
  assert.deepEqual(toldSince(raw, LATE), []);
});

test('lowering a floor pushes nothing old', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
  const w = wire(made.devices);
  setFloor(raw, MOMS, 80);
  judged(raw, 'p_25', MOMS, 78, T - 7 * DAY);
  await pass(env, T - 7 * DAY + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_25'), [], 'at 80, a 78 is no news');

  // The floor to 77: p_25, judged a week ago, is marked as told; p_26, judged after, is pushed.
  await saveFloor(env, raw, MOMS, 77);
  assert.equal(floorOf(raw, MOMS), 77);
  assert.deepEqual(claimsOf(raw, 'p_25'), [{ hunt_id: MOMS, sent: 1, said: 0 }]);
  judged(raw, 'p_26', MOMS, 78, T + MIN);
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(owedOf(raw, 'p_25'), [], 'nobody hears of p_25');
  assert.deepEqual(claimsOf(raw, 'p_26'), [{ hunt_id: MOMS, sent: 1, said: 1 }]);
  assert.deepEqual(toldSince(raw, T + HOUR), eachOfOne(DAD, MOM, OWNER), 'each told of one home: p_26');

  // Raised to 85, then lowered to 77 again: nothing old is pushed. p_27, at 81, waits for the morning when the floor
  // rises, so the rise drops it, never told; p_28, at 79, is judged while the floor is 85, so it was never news.
  judged(raw, 'p_27', MOMS, 81, LATER - HOUR);
  await pass(env, LATER, w.send);
  assert.deepEqual(claimsOf(raw, 'p_27'), [{ hunt_id: MOMS, sent: 0, said: 1 }]);
  await saveFloor(env, raw, MOMS, 85);
  judged(raw, 'p_28', MOMS, 79, LATER + MIN);
  await pass(env, LATER + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_27'), [], 'the rise drops what was never told');
  await saveFloor(env, raw, MOMS, 77);
  await pass(env, NEXT, w.send);
  assert.deepEqual([claimsOf(raw, 'p_27'), claimsOf(raw, 'p_28')], [[{ hunt_id: MOMS, sent: 1, said: 0 }], [{ hunt_id: MOMS, sent: 1, said: 0 }]], 'the lowering marks them again');
  assert.deepEqual(toldSince(raw, LATER), [], 'nothing old is pushed');
});

test('a lowering holds every home it makes news, whatever the home is then', async () => {
  // A home under option, passed on or turned down when the floor goes down is held with
  // the rest, so that coming back on the market, or an answer taken back, never makes an old home news.
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  setFloor(raw, MOMS, 80);
  for (const id of ['p_51', 'p_52', 'p_53']) judged(raw, id, MOMS, 78, T - 20 * DAY);
  raw.prepare(`UPDATE properties SET status = 'under_option' WHERE id = 'p_51'`).run();
  setStep(raw, 'p_52', 'passed', T - 19 * DAY, MOMS, MOM);
  await answer(env, raw, MOM, MOMS, 'p_53', -1, T - 19 * DAY);
  await saveFloor(env, raw, MOMS, 77);
  for (const id of ['p_51', 'p_52', 'p_53']) assert.deepEqual(claimsOf(raw, id), [{ hunt_id: MOMS, sent: 1, said: 0 }], `${id} is held`);

  raw.prepare(`UPDATE properties SET status = 'for_sale' WHERE id = 'p_51'`).run();   // the option fell through
  setStep(raw, 'p_52', null, T + MIN, MOMS, MOM);                                      // Mom takes her pass back
  await answer(env, raw, MOM, MOMS, 'p_53', 1, T + MIN);                               // and would visit p_53 after all
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(toldSince(raw, T), [], 'nothing old is news');
});

test('a home a lowering held is pushed once judged again at the floor it was held under', async () => {
  // The floor from 80 to 77 holds p_55 and p_56, both at 78. Judged again at 79, p_55 is
  // still under the floor it was held under: old, and no news. Judged again at 90, the floor before the lowering would
  // have pushed it, and a lowering never holds back what the floor before it would have pushed.
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  setFloor(raw, MOMS, 80);
  judged(raw, 'p_55', MOMS, 78, T - 7 * DAY);
  judged(raw, 'p_56', MOMS, 78, T - 7 * DAY);
  await saveFloor(env, raw, MOMS, 77);
  judged(raw, 'p_55', MOMS, 79, T + MIN);
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(toldSince(raw, T), [], 'at 79 it is still held');
  judged(raw, 'p_55', MOMS, 90, T + DAY);
  await pass(env, T + DAY + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_55'), [{ hunt_id: MOMS, sent: 1, said: 1 }]);
  assert.deepEqual(owedOf(raw, 'p_55'), [], 'told');
  assert.deepEqual(toldSince(raw, T + DAY), eachOfOne(DAD, MOM, OWNER), 'each told of p_55');

  // Raised to 90, p_56 judged again at 85 meanwhile, then lowered to 77: the floor before this lowering, 90, would not
  // have pushed an 85, so p_56 is held still.
  await saveFloor(env, raw, MOMS, 90);
  judged(raw, 'p_56', MOMS, 85, T + 2 * DAY);
  await pass(env, T + 2 * DAY + HOUR, w.send);
  await saveFloor(env, raw, MOMS, 77);
  await pass(env, T + 2 * DAY + 2 * HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_56'), [{ hunt_id: MOMS, sent: 1, said: 0 }]);
  assert.deepEqual(toldSince(raw, T + 2 * DAY), [], 'nothing old is news');
});

// ---------------------------------------------------------------- How the judges do

/** An answer on a home, as a tap saves it: with the hunt's current verdict it answers. */
async function answer(env: Env, raw: DatabaseSync, person: string, hunt: string, id: string, thumb: 1 | -1, at: number): Promise<void> {
  const v = (raw.prepare(`SELECT id FROM verdicts WHERE hunt_id = ? AND property_id = ? AND current = 1`).get(hunt, id) as { id: string }).id;
  assert.equal(await addReaction(env, { person, hunt }, id, thumb, null, v, at, null, `/p/${id}`, {}), true);
}
/** The page's answers, as their words read: its section, without its tags. */
const answersOf = (page: string) => {
  const from = page.indexOf('<h2 id="j-answers">');
  return page.slice(from, page.indexOf('</section>', from));
};
/** The words of the opportunity row's "not wanted" cell. */
const notWanted = (part: string) => /<th scope="row">Opportunity[^]*?<\/th><td[^>]*>[^]*?<\/td><td class="(?:miss|zero)"><b>\d+<\/b><span>([^<]*)<\/span>/.exec(part)?.[1];

/** A row of the answers' table: its two cells, each as its class, its number and its words. */
const rowOf = (part: string, head: string) => {
  const at = new RegExp(`<th scope="row">${head}</th>((?:<td[^>]*>[^]*?</td>){2})`).exec(part)?.[1] ?? '';
  return [...at.matchAll(/<td class="(\w+)"><b>(\d+)<\/b><span>([^<]*)<\/span><\/td>/g)].map((m) => [m[1], Number(m[2]), m[3]]);
};

test('How the judges do splits by the hunt\'s floor for the owner, and for a member in words', async () => {
  const { env, raw } = await twoHunts();
  setFloor(raw, MOMS, 80);
  judged(raw, 'p_31', MOMS, 82, T - DAY);
  judged(raw, 'p_32', MOMS, 78, T - DAY);
  await answer(env, raw, MOM, MOMS, 'p_31', -1, T - HOUR);
  await answer(env, raw, MOM, MOMS, 'p_32', -1, T - HOUR);
  const owners = answersOf(await html(env, OWNER, `/judges?c=${MOMS}`));
  assert.match(owners, /<th scope="row">Opportunity<small>80 or more<\/small><\/th>/);
  assert.match(owners, /<th scope="row">Opportunity<small>under 80<\/small><\/th>/);
  assert.equal(notWanted(owners), 'alerted, not wanted');
  // One row of every opportunity would tell Mom that p_32, at 78 and never pushed, was "alerted, not wanted", while her
  // headline counts it as an agreement. Her rows split as Lena's do, in words.
  const moms = answersOf(await html(env, MOM, '/judges'));
  assert.doesNotMatch(moms.replace(/<[^>]*>/g, ' '), /\b80\b/, 'a member reads no floor');
  assert.match(moms, /1 of 2<\/b><span>agrees with the judges/);
  assert.deepEqual(rowOf(moms, 'Opportunity<small>pushed</small>'), [['zero', 0, 'agree'], ['miss', 1, 'alerted, not wanted']], 'p_31, pushed');
  assert.deepEqual(rowOf(moms, 'Opportunity<small>held back</small>'), [['zero', 0, 'none held back'], ['ok', 1, 'agree']], 'p_32, held back');
});

test('an agreement kept by one floor is never read by another', async () => {
  const { env, raw } = await twoHunts();
  judged(raw, 'p_32', MOMS, 78, T - DAY);
  await answer(env, raw, MOM, MOMS, 'p_32', -1, T - HOUR);
  const at77 = await agreement(env, MOMS, 77);   // kept: at 77 a 78 is pushed, and Mom would not visit it
  assert.deepEqual([at77.agree, at77.tiers.opportunity, at77.under], [0, { up: 0, down: 1 }, { up: 0, down: 0 }]);
  setFloor(raw, MOMS, 80);   // by hand: no counter of the hunt's moves, so only the floor tells the two apart
  const at80 = await agreement(env, MOMS, 80);
  assert.deepEqual([at80.agree, at80.tiers.opportunity, at80.under], [1, { up: 0, down: 0 }, { up: 0, down: 1 }], 'worked out at 80: held back, and agreed');
  assert.equal((await agreement(env, MOMS, 77)).agree, 0, 'and the one kept at 77 stays 77\'s');
});

// ---------------------------------------------------------------- a new judge's second look

// After a change of judge the run judges a hunt's opportunities again before any other home (house/judge.py _group).
// Many of the homes that pushes would then: ones an older judge's final call held a point or two under the floor, and a new judge
// puts a point over it on the very same input. That is a second draw at the floor, not news.

test('a home another judge left under the floor is no news when a new judge scores it over on the same facts', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  judged(raw, 'p_61', OWNER_HUNT, 76, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });
  judged(raw, 'p_62', OWNER_HUNT, 72, T - 7 * DAY, 'maybe', { judge: 'jv_old' });   // its opportunity lowered by the final call
  await pass(env, T, w.send);
  judged(raw, 'p_61', OWNER_HUNT, 78, T + MIN, 'opportunity', { judge: 'jv_new' });
  judged(raw, 'p_62', OWNER_HUNT, 77, T + MIN, 'opportunity', { judge: 'jv_new' });
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_61'), [], 'at 76, then 78 by another judge on the same input');
  assert.deepEqual(claimsOf(raw, 'p_62'), [], 'a maybe at 72, then 77 by another judge on the same input');
  assert.deepEqual(toldSince(raw, T), [], 'nobody is told');
});

test('a home judged from its photos once and from their reading now, or the other way round, rings as on any other input: near the line it needs two points more', async () => {
  // Such an input has the reading and no photo's address (house/judge.py READING_INPUT). What it leaves out may be the very news, fifteen new photos or other words, so it is never taken for the input of before.
  const made = await pushHunts();
  const { env, raw } = made;
  const read = (price: number, since: string[] = [], seen = 'white kitchen') => input(JSON.stringify({ ...JSON.parse(facts(price, '', since).json), v: 4, reading: { rooms: [seen] } }));
  const seen = (price: number, words = '') => input(JSON.stringify({ ...JSON.parse(facts(price, words).json), v: 2 }));
  const cases: Array<[string, number, number, ReturnType<typeof input>, ReturnType<typeof input>, boolean, string]> = [
    ['p_31', 70, 88, read(379000), seen(379000, 'With fifteen photos more'), true, 'from its reading, then on its photos, with more of them'],
    ['p_32', 62, 88, seen(379000), read(379000), true, 'and the other way round'],
    ['p_33', 76, 78, read(379000), seen(379000), false, 'a near miss, and one over the line: a toss'],
    ['p_34', 76, 78, seen(379000), read(379000), false, 'whichever came first'],
    ['p_35', 76, 79, read(379000), seen(379000), true, 'two over it is no toss'],
    ['p_36', 76, 78, seen(379000), read(359000), true, 'a price cut is news'],
    ['p_37', 76, 78, seen(379000), read(379000, ['status', 'relisted']), true, 'so is a home that is for sale again'],
    ['p_38', 62, 88, read(379000), read(379000), false, 'the very reading of before, by another judge'],
  ];
  judged(raw, 'p_top', MOMS, 95, T - 7 * DAY, 'opportunity', { input: seen(379000) });
  for (const [id, before, after, was, now] of cases) {
    judged(raw, id, MOMS, before, T - 7 * DAY, 'opportunity', { judge: 'jv_old', input: was });
    judged(raw, id, MOMS, after, T + MIN, 'opportunity', { judge: 'jv_new', input: now });
  }
  await claimOpportunities(env, T + HOUR);
  for (const [id, , , , , pushed, why] of cases) assert.equal(claimsOf(raw, id).length, pushed ? 1 : 0, `${id}: ${why}`);
});

test('new facts are news: a home judged again on a changed input is pushed at the floor', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  const cut = facts(359000);
  judged(raw, 'p_63', OWNER_HUNT, 76, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });
  judged(raw, 'p_63', OWNER_HUNT, 78, T + MIN, 'opportunity', { judge: 'jv_new', input: cut });
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_63'), [{ hunt_id: OWNER_HUNT, sent: 1, said: 1 }]);
  assert.deepEqual(toldSince(raw, T), eachOfOne(OWNER), 'the owner is told: a price cut is news');
});

/** Compare live price boxes even when the judge includes a compulsory garage. */
const boxed = (pay: number, box: number, mailed?: number) => input(JSON.stringify({ history: [{ kind: 'new' }], home: { price: pay, status: 'for_sale' },
  listings: [{ price: box, gone: false, detail: 'full' }, { price: 300000, gone: true }, ...(mailed ? [{ price: mailed, gone: false, detail: 'mail' }] : [])] }));

test('a near miss needs two points more, unless its price or its status changed', async () => {
  // Rewording an ad can move a score across the line. Require a margin unless
  // the price or status changed, so a small fluctuation alone sends no push.
  const made = await pushHunts();
  const { env, raw } = made;
  const was = facts(379000), reworded = facts(379000, 'Reworded'), cases: Array<[string, number, number, ReturnType<typeof input>, boolean, string]> = [
    ['p_71', 76, 77, reworded, false, 'at the line, for a reworded ad'],
    ['p_72', 76, 78, reworded, false, 'one over it'],
    ['p_73', 76, 79, reworded, true, 'two over it: that is no toss'],
    ['p_74', 76, 77, facts(359000, 'Reworded'), true, 'its price changed'],
    ['p_75', 76, 77, facts(389000), true, 'whichever way'],
    ['p_77', 76, 77, facts(null), true, 'or is no longer said'],
    ['p_80', 76, 77, facts({ 'site-a': 379000, 'site-e': 385000 }), false, 'on a second portal too, which asks more: no news'],
    ['p_81', 76, 77, facts({ 'site-a': 379000, 'site-e': 365000 }), true, 'which asks less: news'],
    ['p_86', 76, 77, boxed(405000, 379000), false, 'the same box, with the garage counted in: no news'],
    ['p_87', 76, 77, boxed(385000, 359000), true, 'a lower box is news, whatever the sum'],
    ['p_88', 76, 77, boxed(405000, 379000, 365000), false, 'an email alert leaves the live asking price unchanged'],
    // The run judges no home that is under option (house/judge.py), so what it reads says for_sale before and after.
    ['p_76', 76, 77, facts(379000, '', ['status', 'relisted']), true, 'under option, and for sale again'],
    ['p_82', 76, 77, facts(379000, '', ['description', 'photos']), false, 'new photos, new words'],
    ['p_83', 74, 77, reworded, false, 'three under the line is a near miss still'],
    ['p_84', 73, 77, reworded, true, 'further under it is none: no toss lifts it that far'],
    ['p_85', 55, 78, facts(379000, 'With photos', ['photos']), true, 'nor one judged before its photos came'],
  ];
  judged(raw, 'p_top', MOMS, 90, T - 7 * DAY, 'opportunity', { input: was });
  for (const [id, before, score, now] of cases) {
    judged(raw, id, MOMS, before, T - 7 * DAY, 'opportunity', { input: was });
    judged(raw, id, MOMS, score, T + MIN, 'opportunity', { input: now });
  }
  judged(raw, 'p_78', MOMS, 77, T + MIN, 'opportunity', { input: was });
  await claimOpportunities(env, T + HOUR);
  for (const [id, , , , pushed, why] of cases) assert.equal(claimsOf(raw, id).length, pushed ? 1 : 0, `${id}: ${why}`);
  assert.equal(claimsOf(raw, 'p_78').length, 1, 'a first call at the line is news');
  // Over the line twice in a row is no toss either: the call before counts, and none further back.
  judged(raw, 'p_72', MOMS, 78, T + 2 * HOUR, 'opportunity', { input: facts(379000, 'Reworded again') });
  await claimOpportunities(env, T + 3 * HOUR);
  assert.equal(claimsOf(raw, 'p_72').length, 1);
  // Every opportunity pushed: there is no line to miss.
  raw.prepare('UPDATE hunts SET alert_floor = 0, push_share = 100 WHERE id = ?').run(MOMS);
  await claimOpportunities(env, T + 4 * HOUR);
  assert.equal(claimsOf(raw, 'p_71').length, 1);
});

test('the two points never ask for more than the best home of the hunt has', async () => {
  // At the best 1% the line is 79 and nothing of the day scores 81: some home can always be news.
  const made = await pushHunts();
  const { env, raw } = made, was = facts(379000);
  raw.prepare('UPDATE hunts SET alert_floor = 79 WHERE id = ?').run(MOMS);
  judged(raw, 'p_91', MOMS, 90, T - 7 * DAY, 'opportunity', { input: was });
  raw.prepare(`UPDATE properties SET status = 'gone' WHERE id = 'p_91'`).run();   // sold: no home to be measured by
  judged(raw, 'p_92', MOMS, 78, T - 7 * DAY, 'opportunity', { input: was });
  judged(raw, 'p_92', MOMS, 80, T + MIN, 'opportunity', { input: facts(379000, 'Reworded') });
  judged(raw, 'p_93', MOMS, 78, T - 7 * DAY, 'opportunity', { input: was });
  judged(raw, 'p_93', MOMS, 79, T + MIN, 'opportunity', { input: facts(379000, 'Reworded') });
  await claimOpportunities(env, T + HOUR);
  assert.equal(claimsOf(raw, 'p_92').length, 1, 'the best there is');
  assert.equal(claimsOf(raw, 'p_93').length, 0, 'one under it waits');
});

test('a joined home\'s last call is the last of both its halves', async () => {
  // A join keeps the better founded verdict, which may have been given on the other half: its id says on which (joins.ts GIVEN_ON).
  const made = await pushHunts();
  const { env, raw } = made, was = facts(379000);
  judged(raw, 'p_top', MOMS, 90, T - 7 * DAY, 'opportunity', { input: was });
  judged(raw, 'p_96', MOMS, 60, T - 9 * DAY, 'maybe', { input: was });
  judged(raw, 'p_97', MOMS, 76, T - 7 * DAY, 'opportunity', { input: was });
  judged(raw, 'p_97', MOMS, 77, T + MIN, 'opportunity', { input: facts(379000, 'Reworded') });
  raw.prepare(`UPDATE properties SET merged_into = 'p_96' WHERE id = 'p_97'`).run();
  raw.prepare(`UPDATE verdicts SET current = 0 WHERE property_id = 'p_96'`).run();
  raw.prepare(`UPDATE verdicts SET property_id = 'p_96' WHERE property_id = 'p_97' AND current = 1`).run();
  await claimOpportunities(env, T + HOUR);
  assert.equal(claimsOf(raw, 'p_96').length, 0, '76 on the half that went, 77 for a reworded ad');
});

test('an input that is no JSON, or one of another shape, stops no other home\'s push', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  judged(raw, 'p_94', MOMS, 76, T - 7 * DAY, 'opportunity', { input: input('not json') });
  judged(raw, 'p_94', MOMS, 77, T + MIN, 'opportunity', { input: facts(379000) });
  judged(raw, 'p_95', MOMS, 90, T + MIN, 'opportunity', { input: facts(379000) });
  await claimOpportunities(env, T + HOUR);
  assert.deepEqual([claimsOf(raw, 'p_94').length, claimsOf(raw, 'p_95').length], [1, 1], 'and what cannot be compared is news');
});

test('only the hunt\'s own verdicts hold a home back, each under its own floor', async () => {
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  setFloor(raw, MOMS, 80);
  judged(raw, 'p_64', OWNER_HUNT, 70, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });   // under 77, in the owner's hunt
  judged(raw, 'p_64', MOMS, 85, T + MIN, 'opportunity', { judge: 'jv_new' });             // the first in Mom & Dad's
  judged(raw, 'p_65', MOMS, 79, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });         // under their 80
  judged(raw, 'p_65', MOMS, 82, T + MIN, 'opportunity', { judge: 'jv_new' });
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_64'), [{ hunt_id: MOMS, sent: 1, said: 1 }], 'the owner\'s hunt holds nothing back in theirs');
  assert.deepEqual(claimsOf(raw, 'p_65'), [], '79 is under their floor, 80: a second draw');
});

test('a lowering\'s hold weighs a second draw against the floor it was held under', async () => {
  // From 77 to 75, the lowering holds p_67 and p_68, both 76, under 77. A new judge's 77
  // on the same facts reaches the floor p_67 was held under, but that floor would not have pushed it: a second draw.
  // p_68's 77 comes with a price cut: new facts at that floor are news, as the hold has it.
  const made = await pushHunts();
  const { env, raw } = made;
  const w = wire(made.devices);
  judged(raw, 'p_67', MOMS, 76, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });
  judged(raw, 'p_68', MOMS, 76, T - 7 * DAY, 'opportunity', { judge: 'jv_old' });
  await saveFloor(env, raw, MOMS, 75);
  const cut = facts(359000);
  judged(raw, 'p_67', MOMS, 77, T + MIN, 'opportunity', { judge: 'jv_new' });
  judged(raw, 'p_68', MOMS, 77, T + MIN, 'opportunity', { judge: 'jv_new', input: cut });
  await pass(env, T + HOUR, w.send);
  assert.deepEqual(claimsOf(raw, 'p_67'), [{ hunt_id: MOMS, sent: 1, said: 0 }], 'p_67 is held still, saying nothing');
  assert.deepEqual(claimsOf(raw, 'p_68'), [{ hunt_id: MOMS, sent: 1, said: 1 }], 'p_68 is news');
  assert.deepEqual(toldSince(raw, T), eachOfOne(DAD, MOM, OWNER), 'each told of p_68 alone');
});

// ---------------------------------------------------------------- what the claim read costs

test('the claim read reads each taught hunt by its verdicts\' index, at its own floor', async () => {
  const { raw } = testDb();
  const said: Array<[string, unknown[]]> = [];
  const recorder = { prepare: (sql: string) => ({ bind: (...args: unknown[]) => (said.push([sql, args]), { all: async () => ({ results: [] }) }) }) } as unknown as D1Database;
  await opportunitiesToPush({ DB: recorder } as unknown as Env, 50);
  assert.equal(said.length, 1, 'one statement, however many hunts');
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${said[0]![0]}`).all(...(said[0]![1] as never[])) as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(plan.some((d) => /^SCAN t\b/.test(d)), `the hunts lead, each taught one read in turn: ${plan.join(' | ')}`);
  assert.ok(plan.some((d) => /SEARCH v USING INDEX verdicts_current \(hunt_id=\? AND current=\? AND tier=\? AND score>\?\)/.test(d)), plan.join(' | '));
  assert.ok(plan.some((d) => /SEARCH was USING INDEX verdicts_property \(property_id=\?/.test(d)), `a home's other verdicts by its own key: ${plan.join(' | ')}`);
  assert.ok(plan.some((d) => /SEARCH held USING /.test(d)), `a home's hold by its own key: ${plan.join(' | ')}`);
  assert.ok(!plan.some((d) => /^SCAN (v|p|x|was|held)\b/.test(d)), `no verdict, home or claim is read whole: ${plan.join(' | ')}`);
});

test('a claim lets a lowering\'s hold go by the claim\'s own key, never reading every push', async () => {
  const { raw } = testDb();
  const said: Array<[string, unknown[]]> = [];
  const recorder = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => (said.push([sql, args]), {}) }),
    batch: async (list: unknown[]) => list.map(() => ({ meta: { changes: 0 } })),
  } as unknown as D1Database;
  await claimPushes({ DB: recorder } as unknown as Env, [{ hunt: MOMS, kind: 'opportunity', key: 'p_1', title: 't', message: 'm', click: null }], T);
  assert.equal(said.length, 3, 'the hold, the claims and their deliveries');
  const [sql, args] = said[0]!;
  assert.match(sql, /^DELETE FROM pushes/);
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(plan.some((d) => /SEARCH x USING INDEX sqlite_autoindex_pushes_1 \(kind=\? AND key=\? AND hunt_id=\?\)/.test(d)), plan.join(' | '));
});
