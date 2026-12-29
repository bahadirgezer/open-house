import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, post, session, setStep, testDb } from '../lib/testdb.ts';

type Home = {
  type?: string | null; postcode?: string | null; price?: number | null; bedrooms?: number | null; living_m2?: number | null;
  status?: string; user_status?: string | null; tier?: string | null; score?: number; first_seen?: number;
  source?: string; data?: Record<string, unknown>; box?: string | null;
};

/** One home with one listing and, unless tier is null, a current verdict. */
function home(raw: DatabaseSync, id: string, h: Home = {}): void {
  const at = h.first_seen ?? 1000;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES ('in', '{}', 1000)`).run();
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, price, status, first_seen, last_seen)
               VALUES (?, ?, 'Teststraat', '1', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, h.postcode === undefined ? '2800' : h.postcode, h.box ?? null, h.type === undefined ? 'house' : h.type,
      h.bedrooms === undefined ? 3 : h.bedrooms, h.living_m2 === undefined ? 120 : h.living_m2,
      h.price === undefined ? 400000 : h.price, h.status ?? 'for_sale', at, at);
  if (h.user_status) setStep(raw, id, h.user_status);
  const gone = h.status === 'gone' ? 1 : 0;   // a gone home's ad is gone too: one with a live ad is listed again
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs)
               VALUES (?, ?, ?, ?, ?, ?, 'h', 'r', ?, ?, ?, ?, ?)`)
    .run(`${h.source ?? 'site-a'}:${id}`, id, h.source ?? 'site-a', id, `https://x/${id}`, JSON.stringify(h.data ?? {}), h.price ?? null, at, at, gone, 3 * gone);
  if (h.tier !== null) {
    raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                 VALUES (?, ?, 'r_1', ?, 'final', ?, ?, 'seeded', 'in', 'jv1', 'test')`).run(`${id}:r_1:final`, id, at, h.tier ?? 'maybe', h.score ?? 50);
  }
}

async function list(env: Parameters<typeof browse>[0], path: string): Promise<{ status: number; html: string; ids: string[] }> {
  const res = await browse(env, path, { headers: { cookie: await session(env) } });
  const html = await res.text();
  // The list's rows, in order: each row links to its own home with p=<id>.
  const rows = html.split('<ol class="rows"')[1]?.split('</ol>')[0] ?? '';
  const ids = [...rows.matchAll(/p=(p_\w+)"/g)].map((m) => m[1]!);
  return { status: res.status, html, ids: [...new Set(ids)] };
}

test('verdict quick filters take several values, and "none" is the unjudged', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_o', { tier: 'opportunity' });
  home(raw, 'p_m', { tier: 'maybe' });
  home(raw, 'p_n', { tier: 'no' });
  home(raw, 'p_u', { tier: null });
  assert.deepEqual((await list(env, '/all?tier=opportunity&tier=none')).ids.sort(), ['p_o', 'p_u']);
  assert.deepEqual((await list(env, '/all')).ids.length, 4);
  assert.equal((await list(env, '/all?tier=great')).status, 400);
});

test('type, postcode and source filter; a home whose value is unknown stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_h', { type: 'house', postcode: '2800', source: 'site-a' });
  home(raw, 'p_a', { type: 'apartment', postcode: '2801', source: 'site-e' });
  home(raw, 'p_x', { type: null, postcode: '2811', source: 'site-b' });
  assert.deepEqual((await list(env, '/all?type=house')).ids.sort(), ['p_h', 'p_x']);
  assert.deepEqual((await list(env, '/all?postcode=2800&postcode=2801')).ids.sort(), ['p_a', 'p_h']);
  assert.deepEqual((await list(env, '/all?source=site-e')).ids, ['p_a']);
  assert.equal((await list(env, '/all?type=castle')).status, 400);
  assert.equal((await list(env, '/all?postcode=30')).status, 400);
  assert.equal((await list(env, '/all?source=ebay')).status, 400);
});

test('price, bedrooms and living area: only a known value that fails excludes, and unknowns are counted', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_cheap', { price: 300000, bedrooms: 1, living_m2: 60 });
  home(raw, 'p_dear', { price: 600000, bedrooms: 4, living_m2: 180 });
  home(raw, 'p_blank', { price: null, bedrooms: null, living_m2: null });
  assert.deepEqual((await list(env, '/all?max_price=500000')).ids.sort(), ['p_blank', 'p_cheap']);
  assert.deepEqual((await list(env, '/all?min_price=400000')).ids.sort(), ['p_blank', 'p_dear']);
  const beds = await list(env, '/all?beds=2');
  assert.deepEqual(beds.ids.sort(), ['p_blank', 'p_dear']);
  assert.match(beds.html, /1 home that doesn’t say how many bedrooms/);
  assert.deepEqual((await list(env, '/all?area=100')).ids.sort(), ['p_blank', 'p_dear']);
  assert.equal((await list(env, '/all?min_price=')).status, 303, 'an empty field is no filter: to the short URL');
  for (const bad of ['max_price=cheap', 'beds=-1', 'beds=2.5', 'area=x', 'min_price=1e9'])
    assert.equal((await list(env, `/all?${bad}`)).status, 400, bad);
});

test('energy label and parking come from the listing data; unknown stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_b', { data: { epc_label: 'B', garage_box: 1 } });
  home(raw, 'p_aplus', { data: { epc_label: 'A+', parking_outdoor: 2 } });
  home(raw, 'p_f', { data: { epc_label: 'F', garage_box: 0, parking_indoor: 0, parking_outdoor: 0 } });
  home(raw, 'p_q', { data: {} });
  assert.deepEqual((await list(env, '/all?epc=A&epc=B')).ids.sort(), ['p_aplus', 'p_b', 'p_q']);
  assert.match((await list(env, '/all?epc=A&epc=B')).html, /1 home without an energy label/);
  assert.deepEqual((await list(env, '/all?parking=garage')).ids.sort(), ['p_b'],
    'a garage only where an ad says one: p_aplus has only a place outside, p_q says nothing');
  assert.deepEqual((await list(env, '/all?parking=garage_or_unsaid')).ids.sort(), ['p_b', 'p_q'],
    'and, asked for, the home of which nothing says');
  assert.deepEqual((await list(env, '/all?parking=any')).ids.sort(), ['p_aplus', 'p_b', 'p_q']);
  assert.equal((await list(env, '/all?epc=Z')).status, 400);
  assert.equal((await list(env, '/all?parking=yes')).status, 400);
});

/** A second ad of a home, with its own data. */
function ad(raw: DatabaseSync, id: string, source: string, data: Record<string, unknown>): void {
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs)
               VALUES (?, ?, ?, ?, ?, ?, 'h', 'r', NULL, 1000, 1000, 0, 0)`).run(`${source}:${id}`, id, source, id, `https://y/${id}`, JSON.stringify(data));
}

test('Garage keeps a home when another ad names the cost, but drops a bicycle garage on update', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_two', { data: { garage_said: 'yes' } });
  ad(raw, 'p_two', 'site-b', { garage_box: 1, garage_said: 'extra' });
  home(raw, 'p_counted', { data: { parking_indoor: 1 } });
  ad(raw, 'p_counted', 'site-b', { garage_said: 'extra' });
  home(raw, 'p_bikes', { data: { garage_said: 'yes', parking_said: null } });
  assert.deepEqual((await list(env, '/all?parking=garage')).ids.sort(), ['p_counted', 'p_two']);
});

/** Store a separate reading for the current description. */
function asked(raw: DatabaseSync, key: string, kind: string | null, how: string | null, price: number | null = null): void {
  raw.prepare(`INSERT INTO ad_parking (key, kind, how, price, quote, chars, edition, at) SELECT key, ?, ?, ?, NULL, length(json_extract(data, '$.description')), 1, 1 FROM listings WHERE key = ?`).run(kind, how, price, key);
}

test('Garage: a place inside counts, in the price or on top of it, by the judges, the words or the form; one outside does not', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const said = (kind: string, how: string, price: number | null = null) => ({ parking_said: { kind, how, price } });
  home(raw, 'p_box', { data: { garage_box: 1 } });
  home(raw, 'p_words', { data: said('closed', 'included') });
  home(raw, 'p_apart', { data: { garage_box: 1, ...said('closed', 'extra', 35000) } });
  home(raw, 'p_before', { data: { garage_said: 'extra' } });               // an ad from an older run
  home(raw, 'p_perhaps', { data: said('unsaid', 'extra', 19000) });
  home(raw, 'p_outside', { data: said('open', 'included') });
  home(raw, 'p_drive', { data: { garage_box: 1, ...said('open', 'included') } });   // a driveway in the words, a garage in the form
  home(raw, 'p_formout', { data: { parking_outdoor: 1, ...said('unsaid', 'extra', 30000) } });
  home(raw, 'p_none', { data: { garage_box: 1, parking_said: { kind: null, how: 'none', price: null } } });
  home(raw, 'p_quiet', { data: {} });
  home(raw, 'p_asked', { data: { description: 'Staanplaats in de kelder voor € 19.000.' } });
  asked(raw, raw.prepare(`SELECT key FROM listings WHERE property_id = 'p_asked'`).get()!.key as string, 'closed', 'extra', 19000);
  home(raw, 'p_judged', { data: {} });
  raw.prepare(`UPDATE verdicts SET raw = ? WHERE property_id = 'p_judged'`).run(JSON.stringify({ facts: { parking: 'extra', parking_price: 20000, tenancy: 'unknown', let_until: null } }));
  const strict = await list(env, '/all?parking=garage');
  assert.deepEqual(strict.ids.sort(), ['p_apart', 'p_asked', 'p_before', 'p_box', 'p_drive', 'p_formout', 'p_judged', 'p_perhaps', 'p_words']);
  assert.match(strict.html, /Garage includes indoor spaces and spaces of unspecified kind, even at extra cost\. Homes with no information on parking are hidden\./);
  assert.match(strict.html, /href="[^"]*parking=garage_or_unsaid[^"]*">Show them too<\/a>/);
  const words = (html: string, id: string) => [...(new RegExp(`id="r-${id}".*?</li>`, 's').exec(html)?.[0] ?? '').matchAll(/<span class="(?:catch|fw)">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(['p_drive', 'p_formout', 'p_words', 'p_apart', 'p_before', 'p_box', 'p_perhaps', 'p_asked', 'p_judged'].map((id) => words(strict.html, id)), [
    ['Garage, by the ad’s form'], ['outside by the ad’s form', 'Parking + € 30.000'],
    ['Garage in the price'], ['Garage + € 35.000'], ['Garage extra'], ['Garage, by the ad’s form'], ['inside or outside: not said', 'Parking + € 19.000'], ['Garage + € 19.000'], ['inside or outside: not said', 'Parking + € 20.000']]);
  const wide = await list(env, '/all?parking=garage_or_unsaid');
  assert.deepEqual(wide.ids.sort(), ['p_apart', 'p_asked', 'p_before', 'p_box', 'p_drive', 'p_formout', 'p_judged', 'p_perhaps', 'p_quiet', 'p_words']);
  assert.match(wide.html, /Also shown, in case they match: 1 home that doesn’t say whether there is a garage\./);
  assert.match(wide.html, /href="[^"]*parking=garage(&amp;[^"]*)?">Hide them<\/a>/);
  assert.match(wide.html, /With a garage, or not said/);
  assert.deepEqual((await list(env, '/all?parking=any')).ids.sort(), ['p_apart', 'p_asked', 'p_before', 'p_box', 'p_drive', 'p_formout', 'p_judged', 'p_outside', 'p_perhaps', 'p_quiet', 'p_words'],
    'any place: one outside too, and a home of which nothing says');
  const all = await list(env, '/all');
  assert.deepEqual([words(all.html, 'p_words'), words(all.html, 'p_apart')], [[], ['Garage + € 35.000']], 'a list that does not ask says only what may catch you out');
});

test('listing status and his own status filter', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_sale');
  home(raw, 'p_opt', { status: 'under_option', user_status: 'visiting' });
  home(raw, 'p_gone', { status: 'gone', user_status: 'passed' });
  assert.deepEqual((await list(env, '/all?status=for_sale&status=under_option')).ids.sort(), ['p_opt', 'p_sale']);
  assert.deepEqual((await list(env, '/all?mine=visiting')).ids, [], 'under option is hidden unless he asks for it');
  assert.deepEqual((await list(env, '/all?mine=visiting&status=for_sale&status=under_option')).ids, ['p_opt']);
  assert.equal((await list(env, '/all?status=sold')).status, 400);
  assert.equal((await list(env, '/all?mine=bought')).status, 400);
});

test('sorts come from a fixed list', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_1', { price: 500000, score: 40, first_seen: 1000, tier: 'maybe' });
  home(raw, 'p_2', { price: 300000, score: 90, first_seen: 2000, tier: 'opportunity' });
  home(raw, 'p_3', { price: null, score: 70, first_seen: 3000, tier: 'maybe' });
  assert.deepEqual((await list(env, '/all?sort=newest')).ids, ['p_3', 'p_2', 'p_1']);
  assert.deepEqual((await list(env, '/all?sort=price_asc')).ids, ['p_2', 'p_1', 'p_3'], 'unknown price last');
  assert.deepEqual((await list(env, '/all?sort=price_desc')).ids, ['p_1', 'p_2', 'p_3']);
  assert.deepEqual((await list(env, '/all?sort=best')).ids, ['p_2', 'p_3', 'p_1'], 'opportunity, then the rest newest first');
  assert.equal((await list(env, '/all?sort=p.price;DROP TABLE properties')).status, 400);
});

test('a page holds 100 homes, and the next page the rest', async () => {
  const { env, raw } = testDb({ anywhere: true });
  for (let i = 0; i < 105; i++) home(raw, `p_${String(i).padStart(3, '0')}`, { first_seen: 1000 + i });
  const first = await list(env, '/all');
  assert.equal(first.ids.length, 100);
  assert.match(first.html, /href="\/all\?page=2"/);
  assert.equal((await list(env, '/all?page=2')).ids.length, 5);
});

test('opportunities is the list with Opportunity and Maybe chosen, without gone, under option or passed homes', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_o', { tier: 'opportunity' });
  home(raw, 'p_m', { tier: 'maybe' });
  home(raw, 'p_n', { tier: 'no' });
  home(raw, 'p_gone', { tier: 'opportunity', status: 'gone' });
  home(raw, 'p_passed', { tier: 'opportunity', user_status: 'passed' });
  home(raw, 'p_opt', { tier: 'maybe', status: 'under_option' });
  assert.deepEqual((await list(env, '/')).ids.sort(), ['p_m', 'p_o']);
  // A filter he sets replaces that default only; an empty one clears it.
  assert.deepEqual((await list(env, '/?tier=no')).ids, ['p_n']);
  assert.deepEqual((await list(env, '/?mine=&status=')).ids.sort(), ['p_gone', 'p_m', 'p_o', 'p_opt', 'p_passed']);
  const { html } = await list(env, '/?sort=price_asc');
  assert.match(html, /href="\/\?sort=price_asc&amp;p=p_\w+"/, 'links carry only what differs from the defaults');
});

test('a row says when a home is under option or gone', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_opt', { status: 'under_option' });
  home(raw, 'p_gone', { status: 'gone' });
  const { html } = await list(env, '/all');
  assert.match(html, /Under option/);
  assert.match(html, /Gone/);
});

test('a row names the street and number, the box on the home’s page only, and an unjudged row has no stray punctuation', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_b3', { box: '3', tier: null, bedrooms: null, living_m2: null });
  const { html } = await list(env, '/all');
  assert.match(html, /<span class="sn" lang="nl">Teststraat<\/span> <span class="hn">1<\/span>/);
  assert.ok(!html.includes('bus 3'), 'the box is not in the row');
  assert.match((await list(env, '/all?p=p_b3')).html, /<h1 lang="nl">Teststraat 1 bus 3<\/h1>/, 'the home’s page keeps it');
  // On screen: the stops that only a screen reader hears between two lines (class vh) are meant.
  const row = html.split('<ol class="rows"')[1]!.split('</ol>')[0]!.replace(/<span class="vh">\. <\/span>/g, '');
  const text = row.replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
  assert.ok(text.includes('No location known'), 'the line under the facts');
  for (const line of text) assert.doesNotMatch(line, /^[,.:;]|[,:;]$/, `orphan punctuation in "${line}"`);
});

test('the filter form is a GET form, so a filtered list is a URL', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { price: 300000 });
  const { html } = await list(env, '/all?max_price=500000&beds=2');
  assert.match(html, /<form[^>]+method="get"[^>]+action="\/all"/);
  assert.match(html, /Up to € 500\.000/, 'the price button shows its value');
  assert.match(html, /2\+ bedrooms/);
  // Each active filter has a one-tap removal that keeps the others.
  assert.match(html, /href="\/all\?beds=2"[^>]*aria-label="Remove Up to € 500\.000"/);
  assert.match(html, /href="\/all"[^>]*>Clear all</);
});

test('the list screens escape what the run sent', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_x', { postcode: '2800' });
  raw.exec(`UPDATE properties SET street = '<img src=x onerror=1>'; UPDATE verdicts SET why = '<script>alert(1)</script>'`);
  for (const path of ['/all', '/', '/all?p=p_x']) {
    const { html } = await list(env, path);
    assert.ok(!html.includes('<script>alert(1)') && !html.includes('<img src=x'), path);
  }
});

// ---------------------------------------------------------------- master and detail

test('a list URL with p shows the list and that home, with a way back to the same list', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { price: 300000 });
  home(raw, 'p_b', { price: 350000 });
  const { status, html, ids } = await list(env, '/all?max_price=500000&p=p_b');
  assert.equal(status, 200);
  assert.deepEqual(ids.sort(), ['p_a', 'p_b'], 'the list is still there');
  assert.match(html, /action="\/p\/p_b\/react"/, 'and the home beside it');
  assert.match(html, /class="back" href="\/all\?max_price=500000#r-p_b"/, 'back to the list, without p, at its row');
  assert.match(html, /<li class="row sel"><a href="\/all\?max_price=500000&amp;p=p_b"/, 'its row is marked');
  assert.match(html, /<body class="[^"]*\bdetail-open\b/);
  assert.equal((await list(env, '/all?p=p_nope')).status, 404);
  assert.equal((await list(env, '/all?p=../x')).status, 400);
  assert.equal((await list(env, '/?p=p_a')).status, 200);
});

test('a reaction from the list returns to the list, and only to a list on this site', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  const cookie = await session(env);
  const react = (back: string) => browse(env, '/p/p_a/react',
    { method: 'POST', headers: { cookie }, body: new URLSearchParams({ thumb: '1', back }) });
  // Back to the list, at the decision he just made.
  assert.equal((await react('/all?beds=2&p=p_a')).headers.get('location'), '/all?beds=2&p=p_a#decide-p_a');
  assert.equal((await react('/?beds=2&p=p_a')).headers.get('location'), '/?beds=2&p=p_a#decide-p_a');
  for (const evil of ['//evil.example/', 'https://evil.example/', '/all\\evil', '/allx', '/\t/evil'])
    assert.equal((await react(evil)).headers.get('location'), '/p/p_a#decide-p_a', evil);
});

test('/p/{id} still stands on its own', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  const { status, html } = await list(env, '/p/p_a');
  assert.equal(status, 200);
  assert.match(html, /action="\/p\/p_a\/react"/);
});

// ---------------------------------------------------------------- the reaction form

test('the reaction form cannot record a verdict he did not choose', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  const { html } = await list(env, '/p/p_a');
  const form = html.split('action="/p/p_a/react"')[1]!.split('</form>')[0]!;
  assert.doesNotMatch(form, /<input[^>]+type="(text|search)"/, 'Enter in a one-line field would submit');
  // The decision comes first; a reason is one tap after it (chosen.test.ts). The route still takes `because`.
  assert.ok(form.indexOf('value="-1"') < form.indexOf('value="1"'), 'Not for me comes first');
  assert.match(form, />Not for me</);
  assert.match(form, />Worth a visit</);
});

test('times are relative, with the date and time beside them', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { first_seen: Date.UTC(2026, 10, 14, 9, 5) });
  const { html } = await list(env, '/p/p_a');
  assert.match(html, /<time datetime="2026-11-14T09:05:00\.000Z" title="14 Nov 2026, 10:05">[^<]*ago<\/time>/);
});

// ---------------------------------------------------------------- the store

test('ingest fills the filter columns from the listing data', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const res = await post(env, '/api/ingest', {
    run: { id: 'r_1', kind: 'normal', started: Date.now() - 60_000, finished: null, summary: null },
    properties: [{ id: 'p_1', status: 'for_sale' }],
    listings: [{ key: 'site-a:1', property_id: 'p_1', source: 'site-a', source_id: '1', url: 'https://x/1',
      data: { epc_label: 'a++', garage_box: 1, parking_outdoor: 2 } }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual({ ...raw.prepare('SELECT epc, garage, parking FROM listings').get() }, { epc: 'A', garage: 1, parking: 3 });
});

test('the property page says parking is not stated when no listing states it, and counts it when one does', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_none', { data: { garage_box: null } });
  home(raw, 'p_some', { data: { garage_box: 1, parking_outdoor: 2 } });
  assert.match((await list(env, '/p/p_none')).html, /<dt>Garage and parking<\/dt><dd class="faint">Not stated<\/dd>/);
  assert.match((await list(env, '/p/p_some')).html, /<dd>1 garage, 2 outdoor places<\/dd>/);
});

test('the property page says what a home has for a car: by the words where they name a place, else by the form', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_words', { data: { parking_said: { kind: 'closed', how: 'included', price: null } } });
  home(raw, 'p_apart', { data: { garage_box: 1, parking_said: { kind: 'closed', how: 'extra', price: 35000 } } });
  home(raw, 'p_before', { data: { garage_said: 'extra' } });
  home(raw, 'p_none', { data: { garage_box: 1, garage_said: 'no' } });
  home(raw, 'p_form', { data: { garage_box: 1 } });
  const row = async (id: string) => (await list(env, `/p/${id}`)).html.match(/<dt>Garage and parking<\/dt><dd[^>]*>([^<]*)<\/dd>/)?.[1];
  assert.equal(await row('p_words'), 'A garage or a place inside, in the price');
  assert.equal(await row('p_apart'), '1 garage, for € 35.000 more');
  assert.equal(await row('p_before'), 'A garage or a place inside, at extra cost');
  assert.equal(await row('p_none'), 'None of its own, by the ad’s words');
  assert.equal(await row('p_form'), '1 garage');
});
