// Every sentence an ad's event is told in, against what the home's other ad is at that moment: cell by cell,
// on the home's page (History) and in Today's Unread.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, post, seedVerdicts, session, testDb } from '../lib/testdb.ts';
import { unreadMarks, unreadOf } from '../store.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { NOBODY } from '../crew.ts';
import { reasonOf } from './read.ts';

const OWNERS = { person: OWNER, hunt: OWNER_HUNT };
const NOW = Date.now(), H = 3_600_000, SEEN = NOW - 200 * H, BEFORE = NOW - 100 * H, RUN = NOW - H;
/** What the home's other ad is when A's event comes: there is none, or it offers the home, or it says under option or sold,
 *  or it is gone, or it offers the home and came by a join, or it offered the home and was parted off to another. */
const OTHERS = ['none', 'offered', 'option', 'sold', 'gone', 'joined', 'parted'] as const;
type Other = (typeof OTHERS)[number];
type Event = [kind: string, old: string | null, nu: string | null];

function put(raw: DatabaseSync, key: string, at: number, [kind, old, nu]: Event, home = 'p_a') {
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).run(home, key, at, kind, old, nu, at);
}

/** p_a, whose ad A had `was` happen and then `event`, beside the other ad B, which asks € 400.000. */
async function world(other: Other, was: Event[], event: Event) {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, SEEN], ['p_z', 'maybe', 61, SEEN]]);
  put(raw, 'site-a:a', SEEN, ['new', null, '400000']);
  if (other !== 'none') {
    const home = other === 'joined' ? 'p_b' : 'p_a';
    if (other === 'joined') raw.prepare(`INSERT INTO properties (id, postcode, street, number, price, first_seen, last_seen) VALUES ('p_b', '2800', 'Andere', '2', 400000, ?, ?)`).run(SEEN, SEEN);
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status, first_seen, last_seen)
                 VALUES ('site-b:b', ?, 'site-b', 'b', 'https://x/b', '{}', 'h', 'r', 400000, 'for_sale', ?, ?)`).run(home, SEEN, SEEN);
    put(raw, 'site-b:b', SEEN, ['new', null, '400000'], home);
    if (other === 'option') put(raw, 'site-b:b', BEFORE, ['status', 'for_sale', 'under_option']);
    if (other === 'sold') put(raw, 'site-b:b', BEFORE, ['status', 'for_sale', 'sold']);
    if (other === 'gone') put(raw, 'site-b:b', BEFORE, ['gone', null, 'missing']);
    if (other === 'parted') raw.exec(`UPDATE listings SET property_id = 'p_z' WHERE key = 'site-b:b'`);
    if (other === 'joined') {
      const started = NOW - 50 * H;
      const res = await post(env, '/api/ingest', { run: { id: 'r_join', kind: 'mac', started, finished: started + 1 }, merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
      assert.equal(res.status, 200, await res.text());
    }
  }
  was.forEach((e, i) => put(raw, 'site-a:a', BEFORE + (i + 1) * H, e));
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_a', 'page')`).run(RUN - H);
  put(raw, 'site-a:a', RUN, event);
  return { env, raw };
}
type Env = Awaited<ReturnType<typeof world>>['env'];
const pageOf = async (env: Env) => (await browse(env, '/p/p_a', { headers: { cookie: await session(env) } })).text();
const linesOf = (page: string) => [...page.split('<h2>History</h2>')[1]!.split('</ul>')[0]!.matchAll(/<li>(.*?) <span/g)].map((m) => m[1]!);
/** The newest line of the home's History, and what Unread says of it (null: no news). */
async function said(other: Other, was: Event[], event: Event): Promise<[string, string | null]> {
  const { env } = await world(other, was, event);
  const u = unreadOf(await unreadMarks(env, OWNERS, NOW), NOW).find((x) => x.id === 'p_a');
  return [linesOf(await pageOf(env))[0]!, u ? reasonOf(u, NOBODY, '').words : null];
}

const OPTION: Event = ['status', 'for_sale', 'under_option'], SOLD: Event = ['status', 'for_sale', 'sold'];
/** Each event of A, with what is said where the home moved with it, where only the ad did, and beside which other ads that is. */
const CASES: Array<{ name: string; was?: Event[]; event: Event; home: [string, string | null]; ad: [string, string | null]; adBeside: Other[]; but?: Partial<Record<Other, [string, string | null]>> }> = [
  { name: 'a price down', event: ['price', '420000', '410000'], home: ['Price down from € 420.000 to € 410.000', 'Price down € 10.000'],
    ad: ['One of its ads is down from € 420.000 to € 410.000', 'One of its ads is down € 10.000'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'a price down that makes it the lowest', event: ['price', '400000', '390000'], home: ['Price down from € 400.000 to € 390.000', 'Price down € 10.000'], ad: ['', ''], adBeside: [] },
  { name: 'a price up', event: ['price', '400000', '410000'], home: ['Price up from € 400.000 to € 410.000', null],
    ad: ['One of its ads is up from € 400.000 to € 410.000', null], adBeside: ['offered', 'option', 'joined'] },
  { name: 'a price now known', event: ['price', '0', '410000'], home: ['Price now € 410.000', null], ad: ['One of its ads now asks € 410.000', null], adBeside: ['offered', 'option', 'joined'] },
  { name: 'a price not known', event: ['price', '400000', ''], home: ['Price changed', null], ad: ['One of its ads changed its price', null], adBeside: ['offered', 'option', 'joined'] },
  { name: 'under option', event: OPTION, home: ['Now under option, was for sale', 'Under option'], ad: ['Still under option: another of its ads says so', 'Still under option: another of its ads says so'], adBeside: ['option'] },
  { name: 'under option, after sold', was: [SOLD], event: ['status', 'sold', 'under_option'], home: ['Now under option, was sold', 'Under option'],
    ad: ['Still under option: another of its ads says so', 'Still under option: another of its ads says so'], adBeside: ['option'],
    but: { offered: ['Now under option, was for sale', 'Under option'], joined: ['Now under option, was for sale', 'Under option'] } },
  { name: 'for sale, after under option', was: [OPTION], event: ['status', 'under_option', 'for_sale'], home: ['Now for sale, was under option', 'For sale again'],
    ad: ['One of its ads is for sale again', 'One of its ads is for sale again'], adBeside: ['option'] },
  { name: 'for sale, after sold', was: [SOLD], event: ['status', 'sold', 'for_sale'], home: ['Now for sale, was sold', 'For sale again'],
    ad: ['One of its ads is for sale again', 'One of its ads is for sale again'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'sold', event: SOLD, home: ['Now sold, was for sale', 'Sold'], ad: ['One of its ads says sold', 'One of its ads says sold'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'gone', event: ['gone', null, 'missing'], home: ['Taken off a portal', 'Sold or withdrawn'], ad: ['Taken off a portal', 'One of its ads is gone'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'gone with the others', event: ['gone', null, 'others'], home: ['Off the market: its other ads are gone', 'Sold or withdrawn'],
    ad: ['One of its ads is gone', 'One of its ads is gone'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'back', was: [['gone', null, 'missing']], event: ['relisted', null, '400000'], home: ['Back on the market', 'Back on the market'],
    ad: ['One of its ads is back', 'One of its ads is back'], adBeside: ['offered', 'option', 'joined'] },
  { name: 'a description rewritten', event: ['description', null, null], home: ['Description rewritten in the ad on <a href="https://x/a" rel="noreferrer noopener" target="_blank">Site A</a>', null], ad: ['', ''], adBeside: [] },
  { name: 'photos changed', event: ['photos', null, null], home: ['Photos changed', null], ad: ['', ''], adBeside: [] },
];

for (const c of CASES) {
  test(`${c.name}: said of the home where it moved the home, and of the ad where another ad has it as it was`, async () => {
    for (const other of OTHERS) {
      assert.deepEqual(await said(other, c.was ?? [], c.event), c.but?.[other] ?? (c.adBeside.includes(other) ? c.ad : c.home), `beside: ${other}`);
    }
  });
}

test('what an ad said before it was another home’s is not in this home’s History, nor news of it', async () => {
  const { env, raw } = await world('parted', [], ['photos', null, null]);
  put(raw, 'site-b:b', RUN + 1000, ['price', '400000', '350000']);
  assert.deepEqual(linesOf(await pageOf(env)), ['Photos changed', 'New on the market']);
  const marks = await unreadMarks(env, OWNERS, NOW);
  assert.deepEqual(unreadOf(marks, NOW), []);
  assert.equal(marks.latest ?? null, null, 'nor what "All read" counts from');
});

test('the header says what the price was only for a change that brought the home to the price it shows', async () => {
  const was = async (other: Other, event: Event, price: number) => {
    const { env, raw } = await world(other, [], event);
    raw.prepare(`UPDATE properties SET price = ? WHERE id = 'p_a'`).run(price);
    return /<span class="was">([^<]*)</.exec(await pageOf(env))?.[1] ?? null;
  };
  assert.equal(await was('none', ['price', '420000', '410000'], 410000), 'was € 420.000');
  assert.equal(await was('gone', ['price', '420000', '410000'], 410000), 'was € 420.000');
  assert.equal(await was('offered', ['price', '420000', '410000'], 400000), null, 'the home asked € 400.000 all along');
  assert.equal(await was('offered', ['price', '395000', '390000'], 400000), null, 'the ads ask two prices, and the header shows the other one');
});

/** The figure Asking price as it is shown (its title and its number) and as it is spoken; null where there is none. */
const figureOf = (page: string) => {
  const m = /<span>((?:Last asking|Asking) price[^<]*)<\/span><b>([^<]*)<\/b><\/p><svg[^>]*aria-label="([^"]*)"/.exec(page);
  return m && [m[1], m[2], m[3]!.replace(/ on [^,]*, /, ', ').replace(/ from [^.,]*(\d|\w)\. /, '. ')];
};

test('the asking price of one ad beside others is drawn as that ad’s, and of an ad that is gone as the past', async () => {
  const figure = async (other: Other, gone = false) => {
    const { env, raw } = await world(other, [], ['price', '420000', '410000']);
    raw.exec(`UPDATE properties SET price = 410000 WHERE id = 'p_a'`);
    if (gone) raw.exec(`UPDATE listings SET missed_runs = 3, gone = 1 WHERE key = 'site-a:a'`);
    return figureOf(await pageOf(env));
  };
  assert.deepEqual(await figure('none'), ['Asking price', '€ 410.000', 'Listed at € 420.000, € 410.000. Now € 410.000.']);
  assert.deepEqual(await figure('none', true), ['Last asking price', '€ 410.000', 'Listed at € 420.000, € 410.000. Last € 410.000.']);
  assert.deepEqual(await figure('offered'), ['Asking price on Site A', '€ 410.000', 'Listed at € 420.000, € 410.000. Now € 410.000.']);
  assert.deepEqual(await figure('offered', true), ['Last asking price on Site A', '€ 410.000', 'Listed at € 420.000, € 410.000. Last € 410.000.']);
});

test('two ads of one site: the dearer one gone says nothing of what the site asks, and one that is there says it is one ad', async () => {
  const figure = async (gone: boolean) => {
    const { env, raw } = await world('none', [], ['price', '420000', '410000']);
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status, first_seen, last_seen)
                 VALUES ('site-a:c', 'p_a', 'site-a', 'c', 'https://x/c', '{}', 'h', 'r', 395000, 'for_sale', ?, ?)`).run(SEEN, SEEN);
    put(raw, 'site-a:c', SEEN, ['new', null, '395000']);
    raw.exec(`UPDATE properties SET price = 395000 WHERE id = 'p_a'`);
    if (gone) raw.exec(`UPDATE listings SET missed_runs = 3, gone = 1 WHERE key = 'site-a:a'`);
    const page = await pageOf(env);
    return [figureOf(page), /asking price/i.test(page.split('<h2>The numbers</h2>')[1]!.split('<h2>Details</h2>')[0]!)];
  };
  assert.deepEqual(await figure(true), [null, false]);
  assert.deepEqual(await figure(false), [['Asking price in one Site A ad', '€ 410.000', 'Listed at € 420.000, € 410.000. Now € 410.000.'], true]);
});

test('where else a home is advertised: ten shapes of its ads', async () => {
  const shapes: Array<[string, string | null]> = [   // each ad's site, in the order found; a minus: gone
    ['site-a', null], ['site-a site-b', 'Also on Site B.'], ['site-a site-b site-c', 'Also on Site B and Site C.'],
    ['site-a -site-b', 'Now on Site A alone.'], ['-site-a site-b', 'Now on Site B alone.'], ['site-a site-b -site-c', 'Also on Site B.'],
    ['-site-a site-b site-c', 'Also on Site C.'], ['site-a site-a', 'Also in another Site A ad.'], ['site-a -site-a', 'Now on Site A alone.'],
    ['-site-a -site-b', 'None of its ads is on its site any more.'],
  ];
  for (const [ads, line] of shapes) {
    const { env, raw } = testDb();
    await seedVerdicts(env, [['p_a', 'maybe', 62, SEEN]]);
    raw.exec(`DELETE FROM listings`);
    ads.split(' ').forEach((ad, i) => raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status, missed_runs, gone, first_seen, last_seen)
      VALUES (?, 'p_a', ?, ?, 'https://x/', '{}', 'h', 'r', 400000, 'for_sale', ?, ?, ?, ?)`)
      .run(`${ad.replace(/^-/, '')}:${i}`, ad.replace(/^-/, ''), String(i), ad[0] === '-' ? 3 : 0, ad[0] === '-' ? 1 : 0, SEEN + i, SEEN + i));
    assert.equal(/<p class="quiet1">([^<]*) <a href="#ads-/.exec(await pageOf(env))?.[1] ?? null, line, ads);
  }
});
