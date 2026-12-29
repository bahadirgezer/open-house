// Rows that tell homes apart: under the facts, three marks drawn from what is
// known (energy use beside the label, the ride to the nearest major station, the price per m²
// against its postcode's middle), one line that sets the home apart (the judges' standout, else
// the notes of its fit), and what may catch you out, in amber, only when there is any. A mark
// without its data is left out, never drawn as zero. On the database itself: the verdicts as the
// run stores them, with and without what the judges began to write later (`raw`).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { ANYWHERE, browse, INPUT, OWNER_STATIONS, session, testDb } from '../lib/testdb.ts';
import { CSS } from '../lib/style.ts';
import { listHomes, type ListQuery } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const DAY = 86_400_000;
type Env = Parameters<typeof browse>[0];
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const rowOf = (page: string, id: string) => {
  const row = new RegExp(`<li class="row[^"]*"><a href="/(?:all)?\\?p=${id}"[\\s\\S]*?</li>`).exec(page)?.[0];
  assert.ok(row, `a row for ${id}`);
  return row;
};

interface Home {
  postcode?: string; price?: number | null; living?: number | null; lat?: number | null; lon?: number | null;
  epc?: string | null; kwh?: number | null; reno?: boolean | null; raw?: unknown; fit?: unknown; tier?: string | null; seen?: number;
}
function home(db: DatabaseSync, id: string, o: Home = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  db.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, lat, lon, status, first_seen, last_seen)
              VALUES (?, ?, 'Teststraat', ?, 'apartment', 2, ?, ?, ?, ?, 'for_sale', ?, ?)`)
    .run(id, o.postcode ?? '2800', id.slice(2), o.price === undefined ? 400000 : o.price, o.living === undefined ? 100 : o.living,
      o.lat ?? null, o.lon ?? null, seen, seen);
  const data: Record<string, unknown> = { photos: [] };
  if (o.epc) data.epc_label = o.epc;
  if (o.kwh !== undefined && o.kwh !== null) data.epc_kwh = o.kwh;
  if (o.reno !== undefined && o.reno !== null) data.renovation_obligation = o.reno;
  db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
              VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 400000, ?, ?)`).run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify(data), seen, seen);
  if (o.tier === null) return;
  db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, fit, raw)
              VALUES (?, ?, 'r_0', ?, 'final', ?, 70, 'The judges'' sentence', ?, 'jv', 't', ?, ?)`)
    .run(`${id}:r_0:final`, id, seen, o.tier ?? 'maybe', INPUT.hash, o.fit === undefined ? null : JSON.stringify(o.fit),
      o.raw === undefined ? null : typeof o.raw === 'string' ? o.raw : JSON.stringify(o.raw));
}
const ALL: ListQuery = { hunt: OWNER_HUNT, stations: OWNER_STATIONS, ...ANYWHERE, tier: [], type: [], postcode: [], minPrice: null, maxPrice: null, beds: null, area: null, epc: [], parking: '',
  status: [], mine: [], source: [], sort: 'newest', page: 1 } as unknown as ListQuery;
const known = (score: number, note: string | null = null) => ({ score, basis: 'photos', note });
const FIT = { location: known(3, '600 m from the ring'), space: known(2, 'Small second bedroom'), light: known(4, 'Glass on two sides'),
  energy: known(3), condition: known(3, 'Kitchen from 2015'), outdoor: known(1, 'No outside space'), price: known(3) };
const FACTS = (over: Record<string, unknown> = {}) => ({ parking: 'unknown', parking_price: null, tenancy: 'unknown', let_until: null, ...over });

// ---------------------------------------------------------------- the three marks

test('the energy mark: the letter with kWh/m² a year beside it, either alone, nothing without both', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_both', { epc: 'C', kwh: 180.4 });
  home(raw, 'p_letter', { epc: 'B' });
  home(raw, 'p_use', { kwh: 95 });
  home(raw, 'p_none', {});
  home(raw, 'p_zero', { kwh: 0 });
  const page = await html(env, '/all');
  assert.match(rowOf(page, 'p_both'), /<span class="rmark en" role="img" aria-label="EPC C, 180 kWh per m² a year"><span class="epcchip"[^>]*>C<\/span><span class="kwh">180<\/span><\/span>/);
  assert.match(rowOf(page, 'p_letter'), /<span class="rmark en" role="img" aria-label="EPC B"><span class="epcchip"[^>]*>B<\/span><\/span>/);
  assert.match(rowOf(page, 'p_use'), /<span class="rmark en" role="img" aria-label="95 kWh per m² a year"><span class="kwh">95<\/span><\/span>/);
  assert.ok(!rowOf(page, 'p_none').includes('rmark en'), 'no label and no figure: no mark');
  assert.ok(!rowOf(page, 'p_zero').includes('rmark en'), 'a figure of zero is not a figure: no mark, never a zero drawn');
});

test('the price per m²: a tick at its postcode’s middle, the home left of it when cheaper; without a plausible price and area, no mark', async () => {
  const { env, raw } = testDb({ anywhere: true });
  // Six homes in 2800, so 2800 has a middle of its own (the home's page compares with as many).
  for (const [i, price] of [300000, 350000, 400000, 450000, 500000].entries()) home(raw, `p_${i}`, { price, living: 100 });
  home(raw, 'p_cheap', { price: 280000, living: 100 });
  home(raw, 'p_noarea', { living: null });
  home(raw, 'p_noprice', { price: null });
  const page = await html(env, '/all');
  // The middle of 2.800 to 5.000 a m², six homes: (3.500 + 4.000) / 2 = 3.750.
  assert.match(rowOf(page, 'p_cheap'), /<span class="rmark ppm" role="img" aria-label="Price per m² 25% below the middle of its postcode">[\s\S]*?<span>−25%<\/span><\/span>/);
  assert.match(rowOf(page, 'p_4'), /aria-label="Price per m² 33% above the middle of its postcode"[\s\S]*?<span>\+33%<\/span>/);
  for (const id of ['p_noarea', 'p_noprice']) assert.ok(!rowOf(page, id).includes('rmark ppm'), `${id}: no mark, never "same"`);
  assert.match(page, /<p class="markkey">Energy use in kWh\/m²; price per m² against the middle of its postcode, the tick\.<\/p>/,
    'the list says once what the marks are; no row draws a ride, so not the ride');
});

test('the tick and "Cheapest per m² for its postcode" say the same: the sort’s order is the order of the ticks', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const prices: Array<[string, string, number, number | null]> = [
    ['p_a', '2800', 300000, 100], ['p_b', '2800', 420000, 90], ['p_c', '2800', 380000, 120], ['p_d', '2800', 510000, 100], ['p_e', '2800', 260000, 70],
    ['p_f', '2800', 330000, 95], ['p_g', '2811', 290000, 80], ['p_h', '2811', 310000, 110], ['p_i', '2801', 450000, null], ['p_j', '1000', 380000, 75]];
  for (const [id, postcode, price, living] of prices) home(raw, id, { postcode, price, living });
  const { cards } = await listHomes(env, { ...ALL, sort: 'per_m2' });
  const ticks = cards.map((c) => c.vsMiddle);
  assert.equal(ticks.length, prices.length);
  const known = ticks.filter((t): t is number => t !== null);
  assert.deepEqual(known, [...known].sort((a, b) => a - b), 'cheapest first, as the ticks say');
  assert.deepEqual(ticks.slice(known.length), [null], 'the home without an area last, without a tick');
});

// ---------------------------------------------------------------- the line that sets it apart

test('a row’s line: the judges’ standout when its verdict has one, else the notes of its fit, else none', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_said', { raw: { standout: 'Top floor, terrace over the park', facts: FACTS() }, fit: FIT });
  home(raw, 'p_spaced', { raw: { standout: '  Wide garden,\n 340 m² plot  ' } });
  home(raw, 'p_long', { raw: { standout: 'A standout of forty-one characters, too long' }, fit: FIT });
  home(raw, 'p_number', { raw: { standout: 12 }, fit: FIT });
  home(raw, 'p_broken', { raw: '{"standout": "Unclosed', fit: FIT });
  home(raw, 'p_before', { fit: FIT });                                   // an older verdict: no raw standout
  home(raw, 'p_bare', { fit: { ...FIT, light: known(4), condition: known(3), outdoor: known(1), space: known(2) } });   // no notes
  home(raw, 'p_unjudged', { tier: null });
  const page = await html(env, '/all');
  const line = (id: string) => /<span class="stand">([^<]*)<\/span>/.exec(rowOf(page, id))?.[1] ?? null;
  assert.equal(line('p_said'), 'Top floor, terrace over the park');
  assert.equal(line('p_spaced'), 'Wide garden, 340 m² plot', 'its spaces made plain');
  // Light 4 is the strongest of light, state, outside and size; outside 1 the weakest.
  for (const id of ['p_long', 'p_number', 'p_broken', 'p_before']) assert.equal(line(id), 'Glass on two sides; No outside space', `${id}: the fit notes stand in`);
  assert.equal(line('p_bare'), null, 'no note to stand in: no line, never an empty one');
  assert.equal(line('p_unjudged'), null);
  assert.ok(!page.split('<ol class="rows"')[1]!.includes('The judges’ sentence') && !page.split('<ol class="rows"')[1]!.includes("The judges' sentence"),
    'the sentence is on the home’s page');
});

test('a fit note that names the bedrooms or the living m² says what the row shows: the next strongest or weakest stands in', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const fit = (light: [number, string | null], condition: [number, string | null], outdoor: [number, string | null], space: [number, string | null]) =>
    ({ ...FIT, light: known(...light), condition: known(...condition), outdoor: known(...outdoor), space: known(...space) });
  home(raw, 'p_tie', { fit: fit([3, 'Windows on two sides'], [3, 'Kitchen from 2015'], [3, 'Small paved patio'], [3, '4 bedrooms, 163 m²']) });
  home(raw, 'p_weak', { fit: fit([4, 'Glass on two sides'], [3, 'Kitchen from 2015'], [2, 'Small paved patio'], [1, '4 bedrooms, 163 m²']) });
  home(raw, 'p_strong', { fit: fit([3, 'Windows on two sides'], [2, 'Older kitchen'], [1, 'No outside space'], [4, '131 m² maisonette, 3 bedrooms of 12.5 and 7.5 m²']) });
  home(raw, 'p_studio', { fit: fit([1, 'North-facing'], [3, 'New kitchen'], [2, 'Shared courtyard'], [0, 'studio, 33 m², bedrooms not mentioned']) });
  home(raw, 'p_plot', { fit: fit([2, 'North-facing'], [3, 'New kitchen'], [4, 'Wide garden, 340 m² plot'], [1, '4 bedrooms, 130 to 145 m², sloping ceilings']) });
  home(raw, 'p_room', { fit: fit([2, null], [3, null], [4, 'Loggia off hall and one bedroom'], [1, '4 bedrooms, 163 m²']) });
  home(raw, 'p_only', { fit: fit([2, null], [3, null], [4, null], [1, '4 bedrooms, 163 m²']) });
  const page = await html(env, '/all');
  const line = (id: string) => /<span class="stand">([^<]*)<\/span>/.exec(rowOf(page, id))?.[1] ?? null;
  assert.equal(line('p_tie'), 'Windows on two sides; Small paved patio', 'a tie went to size for the weakest: now outside, the last of the rest');
  assert.equal(line('p_weak'), 'Glass on two sides; Small paved patio', 'size the weakest: the next weakest');
  assert.equal(line('p_strong'), 'Windows on two sides; No outside space', 'size the strongest: the next strongest');
  assert.equal(line('p_studio'), 'New kitchen; North-facing', 'the living m² alone is enough to leave it out');
  assert.equal(line('p_plot'), 'Wide garden, 340 m² plot; North-facing', 'an area that says what it measures stays');
  assert.equal(line('p_room'), null, 'a note of outside that names a bedroom is left out too, and with nothing else, no line');
  assert.equal(line('p_only'), null);
});

// ---------------------------------------------------------------- what may catch you out

test('catches, in amber, only when there are any: let and until when, parking on top and for how much, a renovation obligation', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_let', { raw: { standout: 'Corner flat', facts: FACTS({ tenancy: 'let', let_until: '2027-03' }) } });
  home(raw, 'p_let_open', { raw: { standout: 'Corner flat', facts: FACTS({ tenancy: 'let' }) } });
  home(raw, 'p_park', { raw: { standout: 'Corner flat', facts: FACTS({ parking: 'extra', parking_price: 25000 }) } });
  home(raw, 'p_park_open', { raw: { standout: 'Corner flat', facts: FACTS({ parking: 'extra' }) } });
  home(raw, 'p_included', { raw: { standout: 'Corner flat', facts: FACTS({ parking: 'included', tenancy: 'free' }) } });
  home(raw, 'p_reno', { reno: true });
  home(raw, 'p_no_reno', { reno: false });
  home(raw, 'p_all', { reno: true, raw: { standout: 'Corner flat', facts: FACTS({ tenancy: 'let', let_until: '2026-12', parking: 'extra', parking_price: 18000 }) } });
  home(raw, 'p_odd', { raw: { standout: 'Corner flat', facts: FACTS({ tenancy: 'let', let_until: '2027-13', parking: 'extra', parking_price: -5 }) } });
  home(raw, 'p_before', { fit: FIT });
  const page = await html(env, '/all');
  const words = (id: string) => /<span class="words">([\s\S]*?)<\/span><\/span><\/a>/.exec(rowOf(page, id))?.[1]?.replace(/<span class="sep">, <\/span>/g, ' | ')
    .replace(/<span class="catch">([^<]*)<\/span>/g, '$1') ?? null;
  assert.equal(words('p_let'), 'Let until Mar 2027');
  assert.equal(words('p_let_open'), 'Let', 'no end named: let, no guess');
  assert.equal(words('p_park'), 'Parking + € 25.000');
  assert.equal(words('p_park_open'), 'Parking extra');
  assert.equal(words('p_included'), null, 'parking that comes with it, and no tenant: nothing to say, no line');
  assert.equal(words('p_reno'), 'Renovation obligation', 'from the ad’s own field');
  assert.equal(words('p_no_reno'), null, 'an ad that says there is none');
  assert.equal(words('p_all'), 'Let until Dec 2026 | Parking + € 18.000 | Renovation obligation');
  assert.equal(words('p_odd'), 'Let | Parking extra', 'a month or a price outside the contract is not said');
  assert.equal(words('p_before'), null, 'a verdict from before the facts: nothing said');
  assert.match(rowOf(page, 'p_let'), /<span class="vh">\. <\/span><span class="words"><span class="catch">Let until Mar 2027<\/span><\/span>/, 'a line of its own, heard as a sentence');
  assert.match(CSS, /\.words \.catch\{color:var\(--amber\);/, 'amber, the one colour for a catch');
});
