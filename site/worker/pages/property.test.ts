import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_HUNT } from '../people.ts';
import { browse, get, post, seedVerdicts, session, stepNow, testDb } from '../lib/testdb.ts';

test('the property page shows the verdict, every source, the price history, and escapes all of it', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  raw.exec(`UPDATE verdicts SET why = '<script>alert(1)</script>', unknowns = '["garage?"]', tradeoffs = '["no garage, but 400 m from the ring"]';
            UPDATE listings SET data = '{"description":"<img src=x onerror=1>","photos":["https://img.example/1.jpg"],"epc_label":"B","epc_kwh":114}';
            INSERT INTO reactions (property_id, at, thumb, because) VALUES ('p_a', 1100, -1, '<b>too dark</b>');
            INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-a:a', 900, 'price', '510000', '495000')`);
  const html = await (await browse(env, '/p/p_a', { headers: { cookie: await session(env) } })).text();
  assert.ok(!html.includes('<script>alert(1)') && html.includes('&lt;script&gt;alert(1)'));
  assert.ok(!html.includes('<img src=x') && !html.includes('<b>too dark'));
  assert.ok(html.includes('garage?') && html.includes('400 m from the ring') && html.includes('€ 510.000'));
  assert.match(html, /<img[^>]+src="https:\/\/img\.example\/1\.jpg"[^>]+referrerpolicy="no-referrer"/);
  assert.match(html, /<a[^>]+href="https:\/\/x\/a"[^>]+rel="noreferrer noopener"/);
});

test('a property known from a Site E mail only still renders', async () => {
  const { env, raw } = testDb();
  raw.exec(`INSERT INTO properties (id, postcode, first_seen, last_seen) VALUES ('p_z', '2800', 1, 1);
            INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
            VALUES ('site-e:MK40A', 'p_z', 'site-e', 'MK40A', 'https://www.site-e.test/nl/mechelen-2800/te-koop/huis/MK40A', '{"detail":"mail","photos":[]}', 'h', 'r', 1, 1)`);
  const cookie = await session(env);
  const html = await (await browse(env, '/p/p_z', { headers: { cookie } })).text();
  assert.ok(html.includes('details on Site E only') && html.includes('price unknown') && html.includes('Not judged yet'));
  assert.equal((await browse(env, '/p/p_nope', { headers: { cookie } })).status, 404);
});

test('the photos, the words and the details are of an ad still up; of one that is gone only where no other has them, and then the page says so', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  const cookie = await session(env), data = (n: string, epc: string, more = {}) => JSON.stringify({ description: `Words of the ${n} ad`, photos: [`https://img.example/${n}.jpg`], epc_label: epc, ...more });
  raw.prepare(`UPDATE listings SET first_seen = 1, missed_runs = 3, gone = 1, data = ? WHERE property_id = 'p_a'`).run(data('old', 'E', { build_year: 1988 }));
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES ('site-a:b', 'p_a', 'site-a', 'b', 'https://x/b', ?, 'h', 'r', 2, 2)`).run(data('new', 'B'));
  const page = async () => (await (await browse(env, '/p/p_a', { headers: { cookie } })).text()), GONE = /<p class="note-mail">([^<]*)<\/p>/;
  const shown = (html: string) => /full screen"><img src="([^"]*)"/.exec(html)?.[1];
  let html = await page();
  assert.ok(html.includes('Words of the new ad') && !html.includes('Words of the old ad'));
  assert.equal(shown(html), 'https://img.example/new.jpg');
  assert.ok(html.includes('EPC B') && html.includes('1988'), 'what the ad still up does not say, the old one may');
  assert.doesNotMatch(html, GONE);
  raw.exec(`UPDATE listings SET data = json_remove(data, '$.description') WHERE key = 'site-a:b'`);
  html = await page();
  assert.ok(html.includes('Words of the old ad') && shown(html) === 'https://img.example/new.jpg');
  assert.equal(GONE.exec(html)?.[1], 'The description is from an ad that is gone.');
  raw.exec(`UPDATE listings SET missed_runs = 3, gone = 1`);
  assert.equal(GONE.exec(await page())?.[1], 'The photos and the description are from an ad that is gone.');
});

test('Compare takes the energy use of an ad still for sale before that of one that is gone', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000], ['p_b', 'maybe', 61, 1000]]);
  raw.exec(`UPDATE listings SET data = '{"epc_kwh":111}';
            UPDATE listings SET first_seen = 1, missed_runs = 3, gone = 1, data = '{"epc_kwh":444}' WHERE property_id = 'p_a';
            INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES ('site-a:c', 'p_a', 'site-a', 'c', 'https://x/c', '{"epc_kwh":222}', 'h', 'r', 2, 2)`);
  const html = await (await browse(env, '/compare?a=p_a&b=p_b', { headers: { cookie: await session(env) } })).text();
  assert.ok(/\b222\b/.test(html) && !/\b444\b/.test(html));
});

test('the history says a text was read for the first time where the ad had none, and rewritten where it had one', async () => {
  // A Site A ad with no English text was once stored without words: read since, nobody rewrote it (house/load.py FIRST).
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000], ['p_b', 'maybe', 61, 1000]]);
  const at = Date.now() - 60_000;
  const event = (id: string, said: string | null) => ({ property_id: id, listing_key: `site-a:${id.slice(2)}`, at, kind: 'description', old: null, new: said });
  const res = await post(env, '/api/ingest', { run: { id: 'r_words', kind: 'mac', started: at }, events: [event('p_a', 'first'), event('p_b', null)] });
  assert.equal(res.status, 200, await res.text());
  assert.deepEqual(raw.prepare(`SELECT property_id, new FROM events WHERE kind = 'description' ORDER BY 1`).all().map((r: any) => [r.property_id, r.new]), [['p_a', 'first'], ['p_b', null]]);
  const cookie = await session(env);
  const history = async (id: string) => (await (await browse(env, `/p/${id}`, { headers: { cookie } })).text()).split('<h2>History</h2>')[1]!.split('</ul>')[0]!;
  const [first, second] = [await history('p_a'), await history('p_b')];
  assert.ok(first.includes('Description read for the first time') && !first.includes('rewritten'), first);
  assert.ok(second.includes('Description rewritten') && !second.includes('first time'), second);
});

test('a rewritten ad keeps the words it had, and the History says which ad it was and what changed; the judges are told nothing of it', async () => {
  const { env, raw } = testDb(), cookie = await session(env), T = Date.now() - 9 * 864e5, DAY = 864e5;
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  const ad = (words: string | null) => ({ key: 'site-a:a', property_id: 'p_a', source: 'site-a', source_id: 'a', url: 'https://x.be/a', data: { description: words }, hash: 'h', price: 300000, status: 'for_sale' });
  const send = async (day: number, words: string | null, id = `r_${day}`) => {
    const at = T + day * DAY, res = await post(env, '/api/ingest', { run: { id, kind: 'mac', started: at }, listings: [ad(words)], events: [{ property_id: 'p_a', listing_key: 'site-a:a', at: at + 1, kind: 'description', old: null, new: null }] });
    assert.equal(res.status, 200, await res.text());
  };
  const kept = () => raw.prepare(`SELECT old FROM events WHERE kind = 'description' ORDER BY at`).all().map((r: any) => r.old);
  const history = async () => (await (await browse(env, '/p/p_a', { headers: { cookie } })).text()).split('<h2>History</h2>')[1]!.split('</ul>')[0]!;
  const ONE = 'Licht appartement. Een staanplaats kan in optie gekocht worden (€ 19.000).', TWO = 'Licht appartement. De staanplaats <b>is</b> verplicht (€ 19.000).', THREE = `${TWO} Vrij bij akte.`;
  raw.prepare(`UPDATE listings SET data = ?, last_seen = ? WHERE key = 'site-a:a'`).run(JSON.stringify({ description: ONE }), T);
  await send(1, TWO);
  await send(1, TWO);
  assert.deepEqual(kept(), [ONE], 'sent again, it is the same');
  let said = await history();
  assert.match(said, /Description rewritten in the ad on <a href="https:\/\/x\.be\/a"[^>]*>Site A<\/a> <span class="faint">.*?<\/span><details/);
  assert.ok(said.includes('<b>Before</b>\nEen staanplaats kan in optie gekocht worden (€ 19.000)</p>') && said.includes('<b>After</b>\nDe staanplaats &lt;b&gt;is&lt;/b&gt; verplicht (€ 19.000)</p>') && !said.includes('Licht appartement'), said);
  await send(3, THREE);
  assert.deepEqual(kept(), [ONE, TWO]);
  said = await history();
  assert.equal(said.match(/Vrij bij akte/g)?.length, 1, 'each rewrite says its own change alone');
  raw.exec(`UPDATE runs SET status = 'done', lease_until = NULL`);
  await send(2, ONE, 'r_late');
  assert.deepEqual(kept(), [ONE, null, TWO], 'an older run arriving late does not take the later words for the earlier');
  assert.equal((await history()).match(/<details/g)?.length, 1, 'and where the words were not kept, nothing is said of them');
  const state = await (await get(env, `/api/state?kind=home&id=p_a&hunt=${OWNER_HUNT}`)).text();
  assert.ok(state.includes('Vrij bij akte') && !state.includes('in optie'), state);
});

/** The lines of a home's History, newest first, without their times. */
async function historyOf(env: Parameters<typeof browse>[0], id: string): Promise<string[]> {
  const page = await (await browse(env, `/p/${id}`, { headers: { cookie: await session(env) } })).text();
  return [...page.split('<h2>History</h2>')[1]!.split('</ul>')[0]!.matchAll(/<li>(.*?) <span/g)].map((m) => m[1]!);
}
const eventsOf = async (rows: Array<[string, number, string]>) => {   // each an ad, when, and what; stored in this order
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  for (const key of new Set(rows.map(([k]) => k))) {
    raw.prepare(`INSERT OR IGNORE INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                 VALUES (?, 'p_a', substr(?1, 1, instr(?1, ':') - 1), ?1, 'https://x/', '{}', 'h', 'r', 400000, 1000, 1000)`).run(key);
  }
  for (const [key, at, kind] of rows) raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES ('p_a', ?, ?, ?, '400000')`).run(key, at, kind);
  return env;
};

test('the first ad of a home is new on the market', async () => {
  assert.deepEqual(await historyOf(await eventsOf([['site-a:a', 1000, 'new']]), 'p_a'), ['New on the market']);
});

test('a further ad of a known home is another ad of it, never new on the market', async () => {
  // Stored in another order than they were found, as after a join: when each was found says which was first.
  assert.deepEqual(await historyOf(await eventsOf([['site-b:b', 3000, 'new'], ['site-a:a', 1000, 'new'], ['site-a:a', 2000, 'photos'], ['site-a:c', 4000, 'new']]), 'p_a'),
    ['Another ad of this home found', 'Another ad of this home found', 'Photos changed', 'New on the market']);
  assert.deepEqual(await historyOf(await eventsOf([['site-a:a', 1000, 'new'], ['site-b:b', 1000, 'new']]), 'p_a'),
    ['Another ad of this home found', 'New on the market'], 'two ads found by one run: the first stored is the first');
});

test('an ad that returns after it was gone is back on the market, not new and not another ad', async () => {
  assert.deepEqual(await historyOf(await eventsOf([['site-a:a', 1000, 'new'], ['site-a:a', 2000, 'gone'], ['site-a:a', 3000, 'relisted']]), 'p_a'),
    ['Back on the market', 'Taken off a portal', 'New on the market']);
});

/** p_a with a second ad, first seen by a run that started at `seen`, and these events: an ad, when, what, and for a status what it is now. */
const twoAds = async (seen: number, rows: Array<[string, number, string, string?]>) => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
               VALUES ('site-b:b', 'p_a', 'site-b', 'b', 'https://x/b', '{}', 'h', 'r', 400000, ?, ?)`).run(seen, seen);
  for (const [key, at, kind, now] of rows) raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES ('p_a', ?, ?, ?, ?)`).run(key, at, kind, now ?? null);
  return (await historyOf(env, 'p_a'))[0];
};
const A = 'site-a:a', B = 'site-b:b';

test('an ad that returns to a home whose other ad never left says the ad is back, not the home', async () => {
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [B, 2000, 'new'], [A, 3000, 'gone'], [A, 4000, 'relisted']]), 'One of its ads is back');
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [B, 2000, 'new'], [A, 3000, 'gone'], [B, 4000, 'gone'], [A, 4000, 'relisted']]), 'One of its ads is back',
    'the other left in the run that brought this one back: the home was offered until then');
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [A, 3000, 'gone'], [A, 4000, 'relisted']]), 'One of its ads is back', 'an ad with no event of its own, as in a home parted from another, never left as far as is known');
});

test('an ad that returns to a home none of whose ads was offered says the home is back', async () => {
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [B, 2000, 'new'], [B, 3000, 'gone'], [A, 3000, 'gone'], [A, 4000, 'relisted']]), 'Back on the market');
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [B, 2000, 'new'], [B, 3000, 'gone'], [A, 3000, 'gone'], [A, 4000, 'relisted'], [B, 4000, 'relisted']]), 'Back on the market', 'both by one run');
  assert.equal(await twoAds(1900, [[A, 1000, 'new'], [B, 2000, 'new'], [B, 3000, 'status', 'sold'], [A, 3000, 'gone'], [A, 4000, 'relisted']]), 'Back on the market', 'the other said it was sold');
  // A run's own start is when it stores an ad as first seen, and its events come later: this ad came with the one that returned.
  assert.equal(await twoAds(3900, [[A, 1000, 'new'], [A, 3000, 'gone'], [A, 4000, 'relisted'], [B, 4000, 'new']]), 'Another ad of this home found');
  assert.equal(await twoAds(3900, [[A, 1000, 'new'], [A, 3000, 'gone'], [B, 4000, 'new'], [A, 4000, 'relisted']]), 'Back on the market', 'an ad found by the same run was not there before it');
});

test('a home parted from another says so, and a home found by a run, by hand or not, is new on the market', async () => {
  const { env, raw } = testDb();
  const T = Date.now() - 86_400_000;
  const home = (id: string, number: string) => ({ id, postcode: '2800', street: 'Modelstraat', number, price: 300000, status: 'for_sale' });
  const ad = (n: string, property_id: string) => ({ key: `site-a:${n}`, property_id, source: 'site-a', source_id: n, url: `https://x/${n}`, data: {}, hash: 'h', row_hash: 'r', price: 300000, status: 'for_sale', missed_runs: 0, gone: false });
  const found = (n: string, property_id: string, at: number) => ({ property_id, listing_key: `site-a:${n}`, at, kind: 'new', old: null, new: '300000' });
  const send = async (id: string, kind: string, started: number, body: object) => {
    const res = await post(env, '/api/ingest', { run: { id, kind, started, finished: started + 60_000 }, ...body });
    assert.equal(res.status, 200, await res.text());
  };
  // As house/run.py loads (its events come after the run's start), as house/load.py does by hand (at its start), as house/part.py parts.
  await send('r_1', 'normal', T, { properties: [home('p_1', '1')], listings: [ad('1', 'p_1'), ad('2', 'p_1')], events: [found('1', 'p_1', T + 5000), found('2', 'p_1', T + 5000)] });
  await send('r_2', 'mac', T + 100_000, { properties: [home('p_3', '3')], listings: [ad('3', 'p_3')], events: [found('3', 'p_3', T + 100_000)] });
  await send('r_3', 'mac', T + 200_000, { properties: [home('p_2', '2')], listings: [{ ...ad('2', 'p_2'), seen: false }], events: [found('2', 'p_2', T + 200_000)] });
  assert.equal(raw.prepare(`SELECT property_id FROM listings WHERE key = 'site-a:2'`).get().property_id, 'p_2');
  assert.deepEqual(await historyOf(env, 'p_1'), ['New on the market'], 'the ad that left took its line along');
  assert.deepEqual(await historyOf(env, 'p_3'), ['New on the market']);
  assert.deepEqual(await historyOf(env, 'p_2'), ['Split off from another home']);
});

test('an ad for sale again beside one under option says so of the ad, and of the home where none is', async () => {
  for (const [other, said] of [['under_option', 'One of its ads is for sale again'], ['for_sale', 'Now for sale, was under option']] as const) {
    const { env, raw } = testDb();
    await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status, first_seen, last_seen)
                 VALUES ('site-b:b', 'p_a', 'site-b', 'b', 'https://x/b', '{}', 'h', 'r', 400000, ?, 1000, 1000)`).run(other);
    const event = raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-a:a', ?, 'status', ?, ?)`);
    event.run(2000, 'for_sale', 'under_option');
    event.run(3000, 'under_option', 'for_sale');
    assert.deepEqual(await historyOf(env, 'p_a'), [said, other === 'under_option' ? 'Still under option: another of its ads says so' : 'Now under option, was for sale']);
    if (other !== 'for_sale') continue;
    // The other was found under option, which no event said, and came for sale later: its next event says what it was until then.
    raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES ('p_a', 'site-b:b', 4000, 'status', 'under_option', 'for_sale')`).run();
    assert.deepEqual(await historyOf(env, 'p_a'), ['Now for sale, was under option', 'One of its ads is for sale again', 'Still under option: another of its ads says so']);
  }
});

test('an ad that came by a join counts as the home’s: one that returns beside it did not bring the home back', async () => {
  for (const [left, said] of [[false, 'One of its ads is back'], [true, 'Back on the market']] as const) {
    const { env, raw } = testDb();
    const T = Date.now() - 86_400_000, H = 3_600_000;
    await seedVerdicts(env, [['p_a', 'maybe', 62, T], ['p_b', 'maybe', 61, T]]);
    const event = (n: string, at: number, kind: string) => ({ property_id: `p_${n}`, listing_key: `site-a:${n}`, at, kind, old: null, new: null });
    const send = async (n: number, body: object) => {
      const res = await post(env, '/api/ingest', { run: { id: `r_j${n}`, kind: 'mac', started: T + n * H, finished: T + n * H + 1 }, ...body });
      assert.equal(res.status, 200, await res.text());
    };
    await send(1, { events: [event('a', T + 1000, 'new'), event('b', T + 1000, 'new'), event('a', T + H, 'gone'), ...(left ? [event('b', T + H, 'gone')] : [])] });
    await send(2, { merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
    assert.equal(raw.prepare(`SELECT property_id FROM listings WHERE key = 'site-a:b'`).get().property_id, 'p_a');
    await send(3, { events: [event('a', T + 3 * H, 'relisted')] });
    assert.equal((await historyOf(env, 'p_a'))[0], said);
  }
});

test('his reaction, note and status are stored', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 62, 1000]]);
  const cookie = await session(env);
  const send = (path: string, fields: Record<string, string>) =>
    browse(env, path, { method: 'POST', headers: { cookie }, body: new URLSearchParams(fields) });
  assert.equal((await send('/p/p_a/react', { thumb: '-1', because: 'no garage', verdict_id: 'p_a:r_1:final' })).status, 303);
  assert.equal((await send('/p/p_a/note', { body: 'call the agent' })).status, 303);
  assert.equal((await send('/p/p_a/status', { user_status: 'visiting' })).status, 303);
  assert.deepEqual({ ...raw.prepare('SELECT thumb, because, verdict_id FROM reactions').get() }, { thumb: -1, because: 'no garage', verdict_id: 'p_a:r_1:final' });
  assert.equal(raw.prepare('SELECT body FROM notes').get().body, 'call the agent');
  assert.equal(stepNow(raw, 'p_a'), 'visiting');
  assert.equal((await send('/p/p_a/react', { thumb: '5' })).status, 400);
  assert.equal((await send('/p/p_a/status', { user_status: 'sold' })).status, 400);
  assert.equal((await browse(env, '/p/p_a/react', { method: 'POST', body: new URLSearchParams({ thumb: '1' }) })).status, 303, 'no session: to the login');
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reactions').get().n, 1);
});
