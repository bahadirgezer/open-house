// The words a member of a shared hunt reads, the rail's taste count once a hunt is taught, a hunt's own ride
// limit on its marks, and one Nearest sort a place.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { add, DAD, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, session, T0, type Made } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT, whoIs } from '../people.ts';
import { addReaction, orderOf, tasteFacts } from '../store.ts';
import { kmSql, rideLimit } from '../lib/places.ts';
import { markWords, rideMark } from '../lib/draw.ts';

type Env = Made['env'];
async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
async function tap(env: Env, person: string, path: string, fields: Record<string, string>): Promise<Response> {
  return browse(env, path, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields),
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
}
/** How the judges do's table: its column heads and the opportunity row's cell for "not wanted". */
const columns = (page: string) => [...page.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((m) => m[1]);
/** "Not for me" on a home, as a tap saves it: with the hunt's verdict it answers. */
async function answer(made: Made, person: string, hunt: string, id: string): Promise<void> {
  const v = (made.raw.prepare(`SELECT id FROM verdicts WHERE hunt_id = ? AND property_id = ? AND current = 1`).get(hunt, id) as { id: string }).id;
  assert.equal(await addReaction(made.env, { person, hunt }, id, -1, null, v, T0 + 7_200_000, null, `/p/${id}`, {}), true);
}
const notWanted = (page: string) => /<th scope="row">Opportunity[^]*?<\/th><td[^>]*>[^]*?<\/td><td class="(?:miss|zero)"><b>\d+<\/b><span>([^<]*)<\/span>/.exec(page)?.[1];

test('How the judges do says Not for us in a shared hunt', async () => {
  const made = await twoHunts();
  const { env } = made;
  assert.match(await html(env, MOM, '/judges'), /say Worth a visit or Not for us: each answer/, 'the empty line');
  await answer(made, MOM, MOMS, 'p_3');
  assert.deepEqual(columns(await html(env, MOM, '/judges')), ['Worth a visit', 'Not for us']);
  await answer(made, OWNER, OWNER_HUNT, 'p_1');
  assert.deepEqual(columns(await html(env, OWNER, '/judges')), ['Worth a visit', 'Not for me'], 'the owner\'s hunt, theirs alone');
});

test('a member\'s opportunities read alerted, not wanted, as the owner\'s do', async () => {
  // Every taught hunt is pushed at its floor: what a member would not visit was alerted to them too.
  const made = await twoHunts();
  const { env } = made;
  await answer(made, MOM, MOMS, 'p_3');
  await answer(made, OWNER, OWNER_HUNT, 'p_1');
  assert.equal(notWanted(await html(env, MOM, '/judges')), 'alerted, not wanted');
  assert.equal(notWanted(await html(env, OWNER, `/judges?c=${MOMS}`)), 'alerted, not wanted', 'the owner too, on Mom & Dad\'s');
  assert.equal(notWanted(await html(env, OWNER, '/judges')), 'alerted, not wanted');
});

test('the live ask refusal says to tap it', async () => {
  // Dad takes back what stood, without naming whose it was, and Mom's answer stands there: the page's script
  // redraws the panel with the question, so the words say to tap it, never to reload.
  const { env } = await twoHunts();
  const at = T0 + 7_200_000;
  await addReaction(env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, at, null, '/p/p_1', {});
  const res = await tap(env, DAD, '/p/p_1/react', { thumb: '0', was: String(at), home: 'p_1', hunt: MOMS });
  assert.equal(res.status, 409);
  assert.equal(await res.text(), 'Mom gave that answer while this page was open. Tap it to choose.');
});

test('a tap saved before, replayed after the sign-in changed, is told it was saved, and draws nothing', async () => {
  // A device two people share: the owner's tap was saved, then sent again once Mom had signed in on it.
  const { env } = await twoHunts();
  const sent = { thumb: '1', home: 'p_2', hunt: MOMS, was: '', tap: 'tap-left-0001', person: OWNER };
  assert.equal((await tap(env, OWNER, '/p/p_2/react', sent)).status, 200);
  const again = await tap(env, MOM, '/p/p_2/react', sent);
  assert.equal(again.status, 409);
  const said = await again.text();
  assert.equal(said, 'That change was saved before you signed in again.');
  assert.doesNotMatch(said, /data-part/, 'nothing of that hunt is drawn for whoever holds the device now');
  const never = await tap(env, MOM, '/p/p_2/react', { ...sent, tap: 'tap-left-0002' });
  assert.equal(never.status, 409);
  assert.equal(await never.text(), 'Lena tapped this before you signed in. Nothing was saved.', 'a tap never saved is refused as before');
});

test('the rail reads no answer count once the hunt is taught', async () => {
  const { env, raw } = await twoHunts();
  const said: string[] = [];
  const DB = new Proxy(env.DB, { get: (t, k) => (k === 'prepare' ? (sql: string) => { said.push(sql); return t.prepare(sql); }
    : typeof (t as unknown as Record<PropertyKey, unknown>)[k] === 'function' ? ((t as unknown as Record<PropertyKey, (...a: unknown[]) => unknown>)[k]!).bind(t) : (t as unknown as Record<PropertyKey, unknown>)[k]) });
  for (const hunt of [MOMS, OWNER_HUNT]) add(raw, 'reactions', { property_id: 'p_1', at: T0, thumb: 1, hunt_id: hunt, person_id: OWNER });
  assert.deepEqual(await tasteFacts({ ...env, DB }, MOMS), { calibrated: false, judged: true, reacted: 1 }, 'Mom & Dad\'s, not taught yet');
  assert.equal(said.length, 1, 'one statement');
  assert.match(said[0]!, /CASE WHEN h\.calibrated_at IS NULL OR \?2 THEN \(SELECT COUNT\(DISTINCT property_id\) FROM reactions WHERE hunt_id = \?1 AND undone_at IS NULL\) END AS reacted/,
    'the answers are counted only while the hunt is not taught');
  assert.deepEqual(await tasteFacts(env, OWNER_HUNT), { calibrated: true, judged: true, reacted: 0 }, 'the owner\'s, taught (twoHunts): no count');
  assert.deepEqual(await tasteFacts(env, OWNER_HUNT, true), { calibrated: true, judged: true, reacted: 1, members: 1 }, 'the taste page counts them still, and the hunt\'s people');
  assert.match(await html(env, OWNER, '/taste'), /1 home reacted to so far\./);
});

test('the ride mark measures to the hunt\'s limit', async () => {
  const mark = rideMark({ km: 5, station: 'Mechelen' }, 4);
  assert.match(mark, /class="rmark ride over" role="img" aria-label="5 km in a straight line to Mechelen, farther than 4 km"/, 'said the English way');
  assert.doesNotMatch(rideMark({ km: 5, station: 'Mechelen' }, 6), /farther/, 'within a limit of 6');
  assert.match(rideMark({ km: 2, station: 'Mechelen' }, 4), /<circle cx="15\.0" cy="5" r="3\.2" class="me"\/>/, 'halfway to 4 km: the tick');
  assert.equal(markWords(4), 'Energy use in kWh/m²; the ride to the nearest major station, 0 to 4 km in a straight line; price per m² against the middle of its postcode, the tick.');
  // The lists draw it for a hunt from before places alone, against Station's limit; any other hunt draws no ride, and its limit would be 5.
  const { env } = await twoHunts();
  assert.deepEqual((await whoIs(env, OWNER))!.hunts.map((m) => [m.hunt, rideLimit(m.places)]), [[OWNER_HUNT, 5], [MOMS, 5]]);
});

test('a Nearest sort is built, not swapped', () => {
  // Made-up places in Mechelen: School and Work.
  const school = { id: 'pl_school', name: 'School', limitKm: 3, added: 1, points: [{ lat: 51.0150, lon: 4.4694 }] };
  const work = { id: 'pl_worksq', name: 'Work', limitKm: null, added: 2, points: [{ lat: 51.0177, lon: 4.4834 }, { lat: 51.0150, lon: 4.4730 }] };
  const q = { hunt: OWNER_HUNT, places: [school, work], tier: [], type: [], postcode: [] } as unknown as Parameters<typeof orderOf>[0];
  const toSchool = kmSql('?7', 0, 1, 'p.lat', 'p.lon');
  const toWork = kmSql('?7', 1, 2, 'p.lat', 'p.lon');
  assert.equal(orderOf({ ...q, sort: 'near.pl_worksq' }, undefined, '?7'), `${toWork} IS NULL, ${toWork}, p.price IS NULL, (p.price + p.extra), p.first_seen DESC, p.id`);
  assert.equal(orderOf({ ...q, sort: 'near.pl_gone' }, undefined, '?7'), 'p.first_seen DESC, p.id', 'a place the hunt hasn\'t: newest');
  assert.equal(orderOf({ ...q, sort: 'near.pl_school' }), 'p.first_seen DESC, p.id', 'without the places\' parameter: newest');
  // A sort that holds the word elsewhere keeps it: nothing is swapped over the whole of a sort. Ties go by the first place.
  assert.equal(orderOf({ ...q, sort: 'kept' }, { kept: (s) => `p.NEAR_AT, ${s.facts}` }, '?7'), `p.NEAR_AT, p.price IS NULL, (p.price + p.extra), ${toSchool} IS NULL, ${toSchool}`);
  const source = readFileSync(new URL('../store.ts', import.meta.url), 'utf8');
  const body = /function orderOf\([^]*?\n\}/.exec(source)![0];
  assert.doesNotMatch(body, /replaceAll/);
});

test('a home\'s rank among the hunt\'s other homes says whose they are', async () => {
  // Mom & Dad's panel said "of your 2 other homes", where its judge's line already said Mom & Dad's.
  const { env } = await twoHunts();
  const rank = (page: string) => /Higher than [^<]*? other homes?[^<]*\./.exec(page)?.[0].replace(/&amp;/g, '&');
  assert.match(rank(await html(env, OWNER, `/p/p_1?c=${MOMS}`)) ?? '', /^Higher than 0 of Mom & Dad’s 2 other homes\.$/);
  assert.match(rank(await html(env, OWNER, `/p/p_1?c=${OWNER_HUNT}`)) ?? '', /^Higher than 1 of your 1 other home\.$/);
  assert.match(rank(await html(env, MOM, '/p/p_1')) ?? '', /^Higher than 0 of your 2 other homes\.$/, 'Mom & Dad\'s is Mom\'s own: your');
});
