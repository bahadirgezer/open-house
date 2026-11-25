// The gone rule on the site. The run counts,
// for each ad it holds, the runs in a row its search should have returned it and did not, and
// sends that number (`missed`); it marks an ad gone only once its page said so, from the first run
// that missed it. It says too which ad for sale its search row shows
// under option. The site stores the number, refuses gone sooner (by name in the ingest, and the database
// itself by a trigger), and makes a home gone when every ad of it is, and for sale again when one
// comes back. An ad of a source no run can count goes with the others.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GONE_AFTER, GONE_BECAUSE, OPTION_GONE_AFTER } from './store.ts';
import { UNCOUNTED } from './lib/sources.ts';
import { browse, get, post, session, T0, testDb } from './lib/testdb.ts';

const HOUR = 3_600_000;
const RULE = JSON.parse(readFileSync(new URL('../../schema/gone-rule.json', import.meta.url), 'utf8'));
/** Run n, started n hours after T0 and finished a minute later. */
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Voorbeeldstraat', number: id.slice(2), price: 300000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, over: object = {}) => {
  const [source, source_id] = key.split(':');
  return { key, property_id, source, source_id, url: `https://x/${source_id}`, data: { postcode: '2800', type: 'house', bedrooms: 3 },
    hash: 'h', row_hash: 'r', price: 300000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
};
const missed = (key: string, property_id: string, missed_runs: number, gone?: string) => ({ key, property_id, missed_runs, ...(gone ? { gone } : {}) });
const goneEvent = (key: string, property_id: string, n: number, because = 'missing') =>
  ({ property_id, listing_key: key, at: T0 + n * HOUR, kind: 'gone', old: null, new: because });
async function send(env: any, body: unknown, expect = 200) {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
}
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...raw.prepare(sql).get(...args) }) as any;
const status = (raw: any, id: string) => one(raw, `SELECT status FROM properties WHERE id = ?`, id).status;
const counted = (raw: any, key: string) => { const l = one(raw, `SELECT missed_runs, gone FROM listings WHERE key = ?`, key); return [l.missed_runs, l.gone]; };

/** p_1 and p_2 hold one ad each, p_3 two. */
async function world() {
  const made = testDb();
  await send(made.env, { run: run(0), properties: [home('p_1'), home('p_2'), home('p_3')],
    listings: [ad('site-a:1', 'p_1'), ad('site-a:2', 'p_2'), ad('site-a:3', 'p_3'), ad('site-b:V3', 'p_3')] });
  return made;
}

// ---------------------------------------------------------------- the count

test('the count is stored as the number the run sends, and a batch sent twice lands where it landed', async () => {
  const { env, raw } = await world();
  const batch = { run: run(1), missed: [missed('site-a:1', 'p_1', 1), missed('site-a:3', 'p_3', 2)] };
  assert.equal((await send(env, batch)).counts.missed, 2);
  await send(env, batch);
  assert.deepEqual([counted(raw, 'site-a:1'), counted(raw, 'site-a:3')], [[1, 0], [2, 0]]);
  await send(env, { run: run(2), missed: [missed('site-a:1', 'p_1', 0)] });            // its search returned it again
  assert.deepEqual(counted(raw, 'site-a:1'), [0, 0]);
});

test('an older run arriving late changes no count', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(2), missed: [missed('site-a:1', 'p_1', 2)] });
  await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 1)] });
  assert.deepEqual(counted(raw, 'site-a:1'), [2, 0]);
});

test('a count never touches what else the site knows of the ad', async () => {
  const { env, raw } = await world();
  const before = one(raw, `SELECT url, data, hash, row_hash, price, status, first_seen, seen_in_search FROM listings WHERE key = 'site-a:1'`);
  await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 1)] });
  assert.deepEqual(one(raw, `SELECT url, data, hash, row_hash, price, status, first_seen, seen_in_search FROM listings WHERE key = 'site-a:1'`), before);
});

// ---------------------------------------------------------------- what is refused

test('gone sooner than the rule says, or for a reason it does not name, is refused by name and nothing is stored', async () => {
  const { env, raw } = await world();
  const soon = await send(env, { run: run(1), missed: [missed('site-a:3', 'p_3', 1), missed('site-a:1', 'p_1', 0, 'missing')] }, 400);
  assert.match(soon.error, /site-a:1.*only after a run absent/);
  const why = await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 3, 'withdrawn')] }, 400);
  assert.match(why.error, /missing, sold, under_option, others/);
  assert.deepEqual([counted(raw, 'site-a:1'), counted(raw, 'site-a:3')], [[0, 0], [0, 0]]);
});

test('every case of the rule is stored or refused as the rule says', async () => {
  assert.equal(GONE_AFTER, RULE.after);
  assert.equal(OPTION_GONE_AFTER, RULE.after_option);
  assert.deepEqual(GONE_BECAUSE, RULE.because);
  for (const c of RULE.cases) {
    const { env, raw } = await world();
    const key = c.uncounted ? `${UNCOUNTED[0]}:1` : 'site-a:1';
    if (c.uncounted) await send(env, { run: run(0), listings: [ad(key, 'p_1')] });
    await send(env, { run: run(1), missed: [missed(key, 'p_1', c.missed_runs, c.gone ?? undefined)] }, c.stored ? 200 : 400);
    assert.deepEqual(counted(raw, key), c.stored ? [c.missed_runs, c.gone ? 1 : 0] : [0, 0], JSON.stringify(c));
  }
});

test('the database itself refuses an ad marked gone before the count, whatever writes it', async () => {
  const { env, raw } = await world();
  assert.throws(() => raw.exec(`UPDATE listings SET gone = 1 WHERE key = 'site-a:1'`), /gone_guard/);
  assert.throws(() => raw.exec(`UPDATE listings SET gone = 1, missed_runs = 0 WHERE key = 'site-a:1'`), /gone_guard/);
  assert.throws(() => raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, missed_runs, gone, first_seen, last_seen)
    VALUES ('site-a:9', 'p_1', 'site-a', '9', 'u', '{}', 'h', 'r', 0, 1, 1, 1)`), /gone_guard/);
  const whole = await send(env, { run: run(1), listings: [ad('site-a:1', 'p_1', { gone: true, missed_runs: 0 })] }, 400);   // a whole row too
  assert.match(whole.error, /site-a:1.*only after a run absent/);
  assert.deepEqual(counted(raw, 'site-a:1'), [0, 0]);
  raw.exec(`UPDATE listings SET gone = 1, missed_runs = 1 WHERE key = 'site-a:1'`);
  assert.equal(status(raw, 'p_1'), 'gone', 'the first run that misses it is enough');
});

test('a count for an ad the site does not hold, or for another home than the one holding it, is refused', async () => {
  const { env } = await world();
  assert.match((await send(env, { run: run(1), missed: [missed('site-a:9', 'p_1', 1)] }, 400)).error, /unknown listing site-a:9/);
  assert.match((await send(env, { run: run(1), missed: [missed('site-a:1', 'p_2', 1)] }, 400)).error, /site-a:1 is in home p_1, not p_2/);
  assert.match((await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', -1)] }, 400)).error, /whole number/);
  assert.match((await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 1), missed('site-a:1', 'p_1', 2)] }, 400)).error, /twice/);
});

// ---------------------------------------------------------------- the home

test('a home is gone when its one ad is, and the run sees it so', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 3, 'missing')], events: [goneEvent('site-a:1', 'p_1', 1)] });
  assert.deepEqual(counted(raw, 'site-a:1'), [3, 1]);
  assert.equal(status(raw, 'p_1'), 'gone');
  assert.equal(status(raw, 'p_2'), 'for_sale');
  assert.equal(one(raw, `SELECT new FROM events WHERE kind = 'gone' AND listing_key = 'site-a:1'`).new, 'missing');
  const rows = (await (await get(env, '/api/state?kind=properties')).json() as any).rows;
  assert.equal(rows.find((r: any) => r.id === 'p_1').status, 'gone', 'what the judging queue reads: house/judge.py leaves gone homes out');
});

test('a home of two ads stays until both are gone, whatever each one says', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:3', 'p_3', 3, 'sold')] });
  assert.equal(status(raw, 'p_3'), 'for_sale');
  await send(env, { run: run(2), missed: [missed('site-b:V3', 'p_3', 4, 'under_option')] });
  assert.equal(status(raw, 'p_3'), 'gone');
});

test('a home under option is gone too when its ads are', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), properties: [home('p_1', { status: 'under_option' })] });
  await send(env, { run: run(2), missed: [missed('site-a:1', 'p_1', 3, 'under_option')] });
  assert.equal(status(raw, 'p_1'), 'gone');
});

test('an ad read again brings its home back, as for sale or under option', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:3', 'p_3', 3, 'missing'), missed('site-b:V3', 'p_3', 3, 'missing')] });
  assert.equal(status(raw, 'p_3'), 'gone');
  await send(env, { run: run(2), listings: [ad('site-b:V3', 'p_3', { status: 'under_option' })] });   // no home row: a home of two ads
  assert.deepEqual([status(raw, 'p_3'), counted(raw, 'site-b:V3')], ['under_option', [0, 0]]);
  await send(env, { run: run(3), missed: [missed('site-a:1', 'p_1', 3, 'missing')] });
  await send(env, { run: run(4), listings: [ad('site-a:1', 'p_1')] });
  assert.equal(status(raw, 'p_1'), 'for_sale');
});

test('a new ad placed in a gone home brings it back: the same home, listed again', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 3, 'missing')] });
  await send(env, { run: run(2), listings: [ad('site-e:Z1', 'p_1')] });
  assert.equal(status(raw, 'p_1'), 'for_sale');
});

test('an ad no run can count goes with the others and takes its home, and a new mail brings both back', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), listings: [ad('site-e:Z1', 'p_1')] });
  await send(env, { run: run(2), missed: [missed('site-a:1', 'p_1', 3, 'missing')], events: [goneEvent('site-a:1', 'p_1', 2)] });
  assert.equal(status(raw, 'p_1'), 'for_sale', 'the site alone never guesses: the run says it');
  const rows = (await (await get(env, '/api/state?kind=listings')).json() as any).rows;
  assert.deepEqual(rows.filter((r: any) => r.property_id === 'p_1').map((r: any) => [r.key, r.gone, r.last_seen, r.seen_in_search]),
    [['site-a:1', true, run(2).started, run(0).started], ['site-e:Z1', false, run(1).started, run(1).started]], 'when each went and was last shown: what house/gone.py compares');
  await send(env, { run: run(3), missed: [missed('site-e:Z1', 'p_1', 3, 'others')], events: [goneEvent('site-e:Z1', 'p_1', 3, 'others')] });
  assert.deepEqual([status(raw, 'p_1'), counted(raw, 'site-e:Z1')], ['gone', [3, 1]]);
  const page = await (await browse(env, '/p/p_1', { headers: { cookie: await session(env) } })).text();
  assert.match(page, /Off the market: its other ads are gone/);
  await send(env, { run: run(4), listings: [ad('site-e:Z1', 'p_1')] });
  assert.deepEqual([status(raw, 'p_1'), counted(raw, 'site-e:Z1')], ['for_sale', [0, 0]]);
});

test('an ad a run can count is never gone because the others are', async () => {
  const { env, raw } = await world();
  const said = await send(env, { run: run(1), missed: [missed('site-a:3', 'p_3', 3, 'sold'), missed('site-b:V3', 'p_3', 3, 'others')] }, 400);
  assert.match(said.error, /site-b:V3.*its own page/);
  assert.deepEqual([counted(raw, 'site-a:3'), counted(raw, 'site-b:V3'), status(raw, 'p_3')], [[0, 0], [0, 0], 'for_sale']);
});

test('a home gone because its one ad said sold stays gone while that ad says sold', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), properties: [home('p_1', { status: 'gone' })], listings: [ad('site-a:1', 'p_1', { status: 'sold' })] });
  await send(env, { run: run(2), listings: [ad('site-b:S1', 'p_1', { status: 'sold' })] });
  assert.equal(status(raw, 'p_1'), 'gone');
});

test('a gone home leaves his lists and says Gone on its page', async () => {
  const { env } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 3, 'missing')], events: [goneEvent('site-a:1', 'p_1', 1)] });
  const cookie = await session(env);
  const ids = async (path: string) => {   // the list's rows, each linking to its home with p=<id> (pages/filters.test.ts)
    const rows = (await (await browse(env, path, { headers: { cookie } })).text()).split('<ol class="rows"')[1]?.split('</ol>')[0] ?? '';
    return [...new Set([...rows.matchAll(/p=(p_\w+)"/g)].map((m) => m[1]))].sort();
  };
  assert.deepEqual(await ids('/all'), ['p_2', 'p_3']);
  assert.deepEqual(await ids('/all?status=gone'), ['p_1'], 'one tap away');
  const page = await (await browse(env, '/p/p_1', { headers: { cookie } })).text();
  assert.match(page, />Gone</);
  assert.match(page, /Taken off a portal/);
});

// ---------------------------------------------------------------- under option

const option = (key: string, property_id: string, missed_runs = 0) => ({ ...missed(key, property_id, missed_runs), status: 'under_option' });
const adStatus = (raw: any, key: string) => one(raw, `SELECT status FROM listings WHERE key = ?`, key).status;

test('an ad its search row shows under option is so on the site, and so is its home, whatever its other ads say', async () => {
  const { env, raw } = await world();
  const before = one(raw, `SELECT url, data, hash, row_hash, price, first_seen FROM listings WHERE key = 'site-a:3'`);
  const batch = { run: run(1), missed: [option('site-a:3', 'p_3')], events: [{ property_id: 'p_3', listing_key: 'site-a:3', at: T0 + HOUR, kind: 'status', old: 'for_sale', new: 'under_option' }] };
  const cookie = await session(env), list = async () => (await browse(env, '/all', { headers: { cookie } })).text();
  assert.match(await list(), /p=p_3"/, 'it is on his list while it is for sale');
  await send(env, batch);
  await send(env, batch);
  assert.deepEqual([adStatus(raw, 'site-a:3'), adStatus(raw, 'site-b:V3'), status(raw, 'p_3'), status(raw, 'p_1')], ['under_option', 'for_sale', 'under_option', 'for_sale']);
  assert.deepEqual(one(raw, `SELECT url, data, hash, row_hash, price, first_seen FROM listings WHERE key = 'site-a:3'`), before, 'its page is still owed: the row it was read as stays');
  assert.doesNotMatch(await list(), /p=p_3"/, 'his lists show what is for sale');
});

test('a home is for sale again once no ad of it says it is under option', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [option('site-a:3', 'p_3'), option('site-b:V3', 'p_3')] });
  await send(env, { run: run(2), listings: [ad('site-b:V3', 'p_3')] });
  assert.equal(status(raw, 'p_3'), 'under_option', 'the other one still says so');
  await send(env, { run: run(3), listings: [ad('site-a:3', 'p_3')] });
  assert.equal(status(raw, 'p_3'), 'for_sale');
  await send(env, { run: run(4), missed: [option('site-a:3', 'p_3')] });
  await send(env, { run: run(5), missed: [missed('site-a:3', 'p_3', 1, 'missing')] });
  assert.equal(status(raw, 'p_3'), 'for_sale', 'an ad that went says nothing any more');
});

test('a home read whole follows its ads too, and one that is gone stays gone', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), properties: [home('p_1')], listings: [ad('site-a:1', 'p_1'), ad('site-b:V1', 'p_1', { status: 'under_option' })] });
  assert.equal(status(raw, 'p_1'), 'under_option', 'its row says for sale, from the first of its two ads');
  await send(env, { run: run(2), properties: [home('p_2', { status: 'gone' })], listings: [ad('site-a:2', 'p_2', { status: 'sold' })] });
  await send(env, { run: run(3), listings: [ad('site-a:2', 'p_2', { status: 'sold' })] });
  assert.equal(status(raw, 'p_2'), 'gone');
});

test('an ad under option is gone at the third run that misses it, and under option until then', async () => {
  const { env, raw } = await world();
  assert.match((await send(env, { run: run(1), missed: [missed('site-a:1', 'p_1', 1, 'under_option')] }, 400)).error, /site-a:1.*only after 3 runs absent/);
  await send(env, { run: run(1), missed: [option('site-a:1', 'p_1', 1)] });
  assert.deepEqual([adStatus(raw, 'site-a:1'), counted(raw, 'site-a:1'), status(raw, 'p_1')], ['under_option', [1, 0], 'under_option']);
  await send(env, { run: run(3), missed: [missed('site-a:1', 'p_1', 3, 'under_option')] });
  assert.equal(status(raw, 'p_1'), 'gone');
});

test('a home whose ads there all say sold is gone, and back when one of them offers it again', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [missed('site-a:3', 'p_3', 1, 'sold')] });
  await send(env, { run: run(2), listings: [ad('site-b:V3', 'p_3', { status: 'sold' })] });
  assert.equal(status(raw, 'p_3'), 'gone');
  await send(env, { run: run(3), listings: [ad('site-b:V3', 'p_3')] });
  assert.equal(status(raw, 'p_3'), 'for_sale');
});

test('a home\'s own row never says otherwise than its ads', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [option('site-a:3', 'p_3')] });
  await send(env, { run: run(2), properties: [home('p_3')] });
  assert.equal(status(raw, 'p_3'), 'under_option', 'as house part sends the home that stays (house/part.py)');
});

test('the run says of an ad\'s status only that it is under option, never of one that went, nor late', async () => {
  const { env, raw } = await world();
  assert.match((await send(env, { run: run(1), missed: [{ ...missed('site-a:1', 'p_1', 0), status: 'for_sale' }] }, 400)).error, /site-a:1.*under_option/);
  await send(env, { run: run(3), listings: [ad('site-a:1', 'p_1')], missed: [missed('site-a:2', 'p_2', 1, 'missing')] });
  await send(env, { run: run(2), missed: [option('site-a:1', 'p_1')] });
  await send(env, { run: run(4), missed: [option('site-a:2', 'p_2')] });
  assert.deepEqual([adStatus(raw, 'site-a:1'), status(raw, 'p_1'), adStatus(raw, 'site-a:2'), status(raw, 'p_2')], ['for_sale', 'for_sale', 'for_sale', 'gone']);
});

test('two homes joined are under option when an ad of either is, and taken apart each is as its own ads', async () => {
  const { env, raw } = await world();
  await send(env, { run: run(1), missed: [option('site-a:2', 'p_2')] });
  assert.equal(status(raw, 'p_2'), 'under_option');
  await send(env, { run: run(2), merges: [{ from: 'p_2', into: 'p_1', rule: 'same photos' }] });
  assert.equal(status(raw, 'p_1'), 'under_option');
});

// ---------------------------------------------------------------- what the run reads, and Health

test('the listing state says what the gone rule reads of each ad', async () => {
  const { env } = await world();
  const rows = (await (await get(env, '/api/state?kind=listings')).json() as any).rows;
  const r = rows.find((x: any) => x.key === 'site-b:V3');
  assert.deepEqual({ source: r.source, url: r.url, postcode: r.postcode, type: r.type, bedrooms: r.bedrooms, price: r.price, missed_runs: r.missed_runs, gone: r.gone },
    { source: 'site-b', url: 'https://x/V3', postcode: '2800', type: 'house', bedrooms: 3, price: 300000, missed_runs: 0, gone: false });
});

test('Health says how much of his search each source read to the end, and what went', async () => {
  const { env, raw } = await world();
  const health = (source: string, over: object) => ({ source, requests: 30, results: 900, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '',
    seen: 1000, read: 20, fill: {}, ...over });
  await send(env, { run: run(1), health: [health('site-a', { cells: 48, covered: 48, missed: 12, checked: 5, gone: 3 }),
    health('site-d', { cells: 48, covered: 0, missed: 0, checked: 0, gone: 0 }), health('site-e', {})] });
  assert.deepEqual(one(raw, `SELECT cells, covered, missed, checked, gone FROM source_health WHERE source = 'site-a'`),
    { cells: 48, covered: 48, missed: 12, checked: 5, gone: 3 });
  assert.deepEqual(one(raw, `SELECT cells, covered, missed, checked, gone FROM source_health WHERE source = 'site-e'`),
    { cells: null, covered: null, missed: null, checked: null, gone: null });
  const page = await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text();
  assert.match(page, /all of your search read to the end, 12 ads absent, 5 pages checked, 3 gone/);
  assert.match(page, /none of your search read to the end/);
  await send(env, { run: run(2), health: [health('site-b', { cells: 48, covered: 46, missed: 1, checked: 0, gone: 0 })] });
  assert.match(await (await browse(env, '/health', { headers: { cookie: await session(env) } })).text(),
    /46 of 48 parts of your search read to the end, 1 ad absent</);
});
