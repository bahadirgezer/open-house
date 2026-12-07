// What a push says and opens, for each reader. Someone in one hunt
// reads no hunt's name; someone in two or more reads the hunt's short name first, from their own side ("Yours", "Mom &
// Dad", "Lisa 2"). One home opens its page on its hunt's panel; several open Today for someone in one hunt, and the best
// of them on that hunt's panel for someone in two or more. Every push of one home ends with the judges' line as they
// wrote it, unless it holds a link, an email address or a phone number. The site's own words name no street, no number,
// no floor, and no hunt its reader is not in. The night is everyone's, 22:00 to 08:00.
//
// The streets here are made up: the judges' line may name a street, the site's words never do.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { opportunityText, plainLine, pushWords } from './push-words.ts';
import { ROOM, sendDue, SITE } from './push.ts';
import { claimPushes, type Owed } from './store.ts';
import { euro } from './lib/html.ts';
import { browse, INPUT, seedHunt, session, type Made } from './lib/testdb.ts';
import { readMessage, type TestDevice } from './lib/testpush.ts';
import { DAD, LISA, LISAS, MOM, MOMS, pushHunts, threeHunts, twoHunts } from './lib/hunts-fixture.ts';
import { HUNT_COOKIE } from './shown.ts';
import { OWNER, OWNER_HUNT, whoIs, type Who } from './people.ts';
import type { Env } from './env.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const T = Date.UTC(2026, 10, 26, 12, 0);          // Thursday 26 November, 13:00 in Brussels
const MORNING = Date.UTC(2026, 10, 27, 7, 0);     // 08:00 on Friday
const at = (hour: number, minute: number) => Date.UTC(2026, 10, 26, hour - 1, minute);   // a time on Thursday, Brussels' clock
const LINE = 'Busy road, 0,8 km to School';
const FACTS = `${euro(287_000)}, 2 bedrooms, 97 m²`;

/** A home owed to `person` in `hunt`, as the due read gives it: the home as it is now, in Hombeek unless said. */
const owed = (person: string, hunt: string, key: string, o: Partial<Owed> = {}): Owed => ({
  person, hunt, key, at: T - HOUR, title: `Opportunity: ${key}`, message: `said of ${key}`, click: null,
  postcode: '2811', bedrooms: 2, price: 287_000, living_m2: 97, score: 80, why: LINE, ...o,
});
async function readerOf(env: Env, person: string): Promise<{ who: Who; devices: never[] }> {
  const who = await whoIs(env, person);
  assert.ok(who, person);
  return { who, devices: [] };
}

// ---------------------------------------------------------------- the words

test('one hunt: no hunt\'s name, and a home opens its page with its hunt', async () => {
  const { env } = await twoHunts();
  const mom = await readerOf(env, MOM);
  assert.deepEqual(pushWords(env, mom, MOMS, [owed(MOM, MOMS, 'p_1')], T),
    { title: 'Opportunity: 2 bed in Hombeek', message: `${FACTS}. ${LINE}`, click: `${SITE}/p/p_1?c=${MOMS}&via=push` });
  assert.equal(pushWords(env, mom, MOMS, [owed(MOM, MOMS, 'p_1', { postcode: null, bedrooms: null })], T).title, 'A new opportunity');
});

test('two hunts or more: the short name first, from the reader\'s side', async () => {
  const made = await threeHunts();
  const { env, raw } = made;
  const owner = await readerOf(env, OWNER);
  assert.equal(pushWords(env, owner, OWNER_HUNT, [owed(OWNER, OWNER_HUNT, 'p_1', { postcode: '2801' })], T).title, 'Yours: 2 bed in Heffen');
  assert.equal(pushWords(env, owner, MOMS, [owed(OWNER, MOMS, 'p_1')], T).title, 'Mom & Dad: 2 bed in Hombeek');
  assert.equal(pushWords(env, owner, MOMS, [owed(OWNER, MOMS, 'p_1', { postcode: null, bedrooms: null })], T).title, 'Mom & Dad: a new opportunity');
  const lisa = await readerOf(env, LISA);
  assert.equal(pushWords(env, lisa, LISAS, [owed(LISA, LISAS, 'p_1')], T).title, 'Yours: 2 bed in Hombeek');
  assert.equal(pushWords(env, lisa, MOMS, [owed(LISA, MOMS, 'p_1')], T).title, 'Mom & Dad: 2 bed in Hombeek');
  // Two of the owner's hunts with one name: the second in the owner's order reads "Lisa 2".
  seedHunt(raw, { id: 'h_lisa200000', name: 'Lisa', members: [[OWNER, false, 41]] });
  const again = await readerOf(env, OWNER);
  assert.deepEqual([LISAS, 'h_lisa200000'].map((h) => pushWords(env, again, h, [owed(OWNER, h, 'p_1')], T).title),
    ['Lisa: 2 bed in Hombeek', 'Lisa 2: 2 bed in Hombeek']);
});

test('several homes for someone in two hunts open the best of them on that hunt\'s panel', async () => {
  const { env } = await twoHunts();
  const five = (person: string) => [80, 84, 81, 79, 83].map((score, i) => owed(person, MOMS, `p_${i + 1}`, { score }));
  const owners = pushWords(env, await readerOf(env, OWNER), MOMS, five(OWNER), T);
  assert.equal(owners.title, 'Mom & Dad: 5 new opportunities');
  assert.equal(owners.click, `${SITE}/p/p_2?c=${MOMS}&via=push`, 'the best, on Mom & Dad\'s panel: never a list, whose c would move the tab');
  assert.match(owners.message, /^Best: 2 bed in Hombeek, € 287\.000\. Also /);
  const moms = pushWords(env, await readerOf(env, MOM), MOMS, five(MOM), T);
  assert.deepEqual([moms.title, moms.click], ['5 new opportunities', `${SITE}/?via=push`], 'Mom, in one hunt: Today');
});

test('every push of one home ends with the judges\' line, for every reader and hunt', async () => {
  const { env } = await twoHunts();
  for (const [person, hunt] of [[OWNER, OWNER_HUNT], [OWNER, MOMS], [MOM, MOMS], [DAD, MOMS]] as const) {
    const words = pushWords(env, await readerOf(env, person), hunt, [owed(person, hunt, 'p_1')], T);
    assert.ok(words.message.endsWith(`. ${LINE}`), `${person} in ${hunt}: ${words.message}`);
  }
  assert.equal(pushWords(env, await readerOf(env, MOM), MOMS, [owed(MOM, MOMS, 'p_1', { why: null })], T).message, FACTS, 'no line, no full stop for it');
});

test('a line with a link, an email address or a phone number is dropped', async () => {
  for (const line of ['viewings at example.be', 'see www.example.com', 'https://example.org/x', 'info@example.be', 'call 0470 12 34 56',
    'or +32 470 12 34 56', 'phone 016/12.34.56',
    // Short links, a link with a path on any domain, a bare domain an ad may use, an address
    // written to slip past, and numbers with other marks between their digits.
    'see bit.ly/proef1', 'route goo.gl/maps/abc', 'book at forms.gle/abc', 'chat via wa.me/message/abc', 't.me/proefimmo', 'linktr.ee/proefimmo',
    'viewings: proefimmo.xyz', 'proefimmo.ch', 'proefimmo.me', 'info at proef[.]be', 'info(at)proefimmo(dot)be',
    'call 0470–12–34–56', 'call 0470_12_34_56', 'call 0470·12·34·56']) {
    assert.equal(plainLine(line), null, line);
  }
  for (const line of ['Busy road, Proefstraat', '1,0 km to the station', 'EPC 250 kWh/m², roof from 1998', `asking ${euro(287_000)}`,
    // Eight digits are a date, a year's range or a pair, never a phone number here, which has nine or more.
    'Renovated 2015-2018', 'Renovation obligation 2028-2033', 'Free from 01/03/2026', 'Available 01.03.2026', 'Asbestos certificate 2024-05-01',
    'Built 1965/2010', 'On the 2800-2811 border', `${euro(287_000)} / 97 m² is fair`, '800 m – 1.200 m to the shops']) {
    assert.equal(plainLine(line), line, line);
  }
  assert.equal(plainLine(null), null);
  assert.equal(plainLine('  '), null);
  const { env } = await twoHunts();
  assert.equal(pushWords(env, await readerOf(env, MOM), MOMS, [owed(MOM, MOMS, 'p_1', { why: 'call 0470 12 34 56' })], T).message, FACTS, 'line and all');
});

test('a claim says the judges\' line as they wrote it, so it never says nothing', () => {
  // A mark as told says nothing (alerts() counts what says something). A home with no price,
  // bedrooms or size whose line plainLine drops was claimed saying nothing, and How the judges do lost its alert. Nothing
  // shows a claim's words; what a reader reads is pushWords', made as the message goes.
  const find = { hunt: MOMS, id: 'p_1', postcode: null, price: null, bedrooms: null, living_m2: null, why: 'Free from 01/03/2026, call 0470 12 34 56' };
  assert.deepEqual(opportunityText(find), { title: 'A new opportunity', message: 'Free from 01/03/2026, call 0470 12 34 56' });
});

test('the site\'s own words: no street, no number, no floor, no other hunt', async () => {
  const made = await threeHunts();
  const { env, raw } = made;
  raw.prepare(`UPDATE properties SET street = 'Proefstraat', number = '413' WHERE id = 'p_1'`).run();
  raw.prepare(`UPDATE hunts SET alert_floor = 80 WHERE id = ?`).run(MOMS);
  const names = new Map((raw.prepare(`SELECT id, name FROM hunts`).all() as Array<{ id: string; name: string }>).map((h) => [h.id, h.name]));
  for (const person of [OWNER, MOM, DAD, LISA]) {
    const reader = await readerOf(env, person);
    const mine = new Set(reader.who.hunts.map((m) => m.hunt));
    for (const hunt of mine) {
      for (const homes of [[owed(person, hunt, 'p_1', { why: 'A quiet garden' })], [1, 2, 3].map((i) => owed(person, hunt, `p_${i}`, { why: 'A quiet garden' }))]) {
        const words = pushWords(env, reader, hunt, homes, T);
        const said = `${words.title} ${words.message}`;
        for (const never of ['Proefstraat', '413', '77', '80']) assert.ok(!said.includes(never), `${person} in ${hunt}: "${never}" in ${said}`);
        for (const [other, name] of names) if (!mine.has(other)) assert.ok(!said.includes(name), `${person} reads ${name}: ${said}`);
      }
    }
  }
});

test('the found-between words are the night\'s, everyone\'s', async () => {
  // Quiet hours of one's own come later: two homes found at 22:30 and 23:10 say when to every reader,
  // and two found at 21:30 and 21:50, in the day, to nobody.
  const { env } = await twoHunts();
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;   // the night, as live
  for (const person of [OWNER, MOM]) {
    const reader = await readerOf(env, person);
    const night = pushWords(env, reader, MOMS, [owed(person, MOMS, 'p_1', { at: at(22, 30) }), owed(person, MOMS, 'p_2', { at: at(23, 10) })], MORNING);
    assert.match(night.message, /, both found between 22:30 and 23:10\.$/, person);
    const day = pushWords(env, reader, MOMS, [owed(person, MOMS, 'p_1', { at: at(21, 30) }), owed(person, MOMS, 'p_2', { at: at(21, 50) })], MORNING);
    assert.doesNotMatch(day.message, /found/, person);
  }
});

// ---------------------------------------------------------------- through the Worker

/** The push services as the Worker reaches them, each device taking what it is sent. */
function wire(devices: Map<string, TestDevice>) {
  const app: Array<{ person: string; body: Uint8Array }> = [];
  const owner = new Map([...devices].map(([person, d]) => [d.endpoint, person]));
  const send = (async (url: unknown, init?: RequestInit) => {
    const person = owner.get(String(url));
    if (person === undefined) throw new Error(`a test tried to reach ${String(url)}`);
    app.push({ person, body: new Uint8Array(init!.body as Uint8Array) });
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return { send, app };
}

/** p_1 a 2 bed in Hombeek, judged a final opportunity in Mom & Dad's hunt, and claimed there: owed to Mom, Dad and the owner. */
async function theirs(made: Made): Promise<void> {
  const { env, raw } = made;
  raw.prepare(`UPDATE properties SET postcode = '2811', bedrooms = 2, price = 287000, living_m2 = 97 WHERE id = 'p_1'`).run();
  raw.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND key = 'p_1'`).run(MOMS);   // twoHunts' own claim of it, never told
  judged(raw, 'p_1', MOMS);
  await claimPushes(env, [{ hunt: MOMS, kind: 'opportunity', key: 'p_1', title: 'Opportunity: then', message: 'then', click: null }], T - HOUR);
}
function judged(raw: DatabaseSync, id: string, hunt: string): void {
  raw.prepare(`UPDATE verdicts SET current = 0 WHERE hunt_id = ? AND property_id = ? AND current = 1`).run(hunt, id);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_m', ?, 'final', 'opportunity', 85, ?, ?, 'jv', 'test')`).run(`${id}:${hunt}:final`, hunt, id, T - 2 * HOUR, LINE, INPUT.hash);
}
const mainOf = (page: string) => /<main class="main" data-hunt="([^"]*)"/.exec(page)?.[1] ?? null;

test('a push for Mom & Dad on the owner\'s device names its hunt and opens its panel', async () => {
  const made = await pushHunts();
  const { env, raw, devices } = made;
  await theirs(made);
  const w = wire(devices);
  await sendDue(env, T, ROOM, w.send);
  const read = new Map(await Promise.all(w.app.map(async (m) => [m.person, await readMessage(m.body, devices.get(m.person)!)] as const)));
  assert.deepEqual([read.get(OWNER)?.title, read.get(OWNER)?.url], ['Mom & Dad: 2 bed in Hombeek', `/p/p_1?c=${MOMS}&via=push`]);
  assert.deepEqual([read.get(MOM)?.title, read.get(DAD)?.title], ['Opportunity: 2 bed in Hombeek', 'Opportunity: 2 bed in Hombeek']);
  // The owner, the app showing their own hunt, opens it: Mom & Dad's panel, and the cookie stays as it was.
  const res = await browse(env, read.get(OWNER)!.url, { headers: { cookie: `${await session(env, OWNER)}; ${HUNT_COOKIE}=${OWNER_HUNT}`, 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200);
  assert.equal(mainOf(await res.text()), MOMS);
  assert.ok(!(res.headers.get('set-cookie') ?? '').includes(HUNT_COOKIE), 'the app\'s hunt is not moved');
  // What was sent is each reader's own words.
  const sent = raw.prepare(`SELECT person_id, title FROM sends WHERE kind = 'opportunity'`).all().map((r) => ({ ...r }) as { person_id: string; title: string });
  assert.deepEqual(new Map(sent.map((r) => [r.person_id, r.title])), new Map([[OWNER, 'Mom & Dad: 2 bed in Hombeek'], [MOM, 'Opportunity: 2 bed in Hombeek'],
    [DAD, 'Opportunity: 2 bed in Hombeek']]));
  assert.equal(sent.length, 3, 'one row each');
});

test('a push\'s link still opens its hunt\'s panel after a merge', async () => {
  const made = await pushHunts();
  const { env, raw, devices } = made;
  await theirs(made);
  const w = wire(devices);
  await sendDue(env, T, ROOM, w.send);
  const url = (await readMessage(w.app.find((m) => m.person === OWNER)!.body, devices.get(OWNER)!)).url;
  raw.prepare(`UPDATE properties SET merged_into = 'p_2' WHERE id = 'p_1'`).run();   // after the push went
  const headers = { cookie: `${await session(env, OWNER)}; ${HUNT_COOKIE}=${OWNER_HUNT}`, 'sec-fetch-site': 'same-origin' };
  const moved = await browse(env, url, { redirect: 'manual', headers });
  assert.equal(moved.status, 303);
  const to = new URL(moved.headers.get('location')!, SITE);
  assert.deepEqual([to.pathname, to.searchParams.get('c'), to.searchParams.get('via')], ['/p/p_2', MOMS, 'push']);
  const page = await browse(env, `${to.pathname}${to.search}`, { headers });
  assert.equal(page.status, 200);
  assert.equal(mainOf(await page.text()), MOMS, 'Mom & Dad\'s panel of the home that stays');
});

test('a push\'s link opened by someone outside that hunt draws their own view', async () => {
  const { env } = await threeHunts();
  const page = await (await browse(env, `/p/p_1?c=${OWNER_HUNT}&via=push`, { headers: { cookie: await session(env, LISA), 'sec-fetch-site': 'same-origin' } })).text();
  assert.match(page, /<p class="elsewhere">This link was shared from someone else’s house hunt\. You see your own\.<\/p>/);
  assert.notEqual(mainOf(page), OWNER_HUNT);
  assert.ok(!page.includes(OWNER_HUNT), 'nothing of the owner\'s hunt, its id neither');
  assert.doesNotMatch(page, /90 of 100/, 'nor the owner\'s verdict');
});
