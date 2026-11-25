// More filters, which tell homes apart: price presets from his own search, the ride to a station,
// energy use on one scale, where in one tap, the state the judges saw, three sorts, and ties broken
// by facts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, testDb } from '../lib/testdb.ts';
import { FX, GARDEN, seedSun } from '../lib/sun-fixture.ts';
import { keyOf } from '../lib/sun.ts';
import { OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const H = 3_600_000;
const DAY = 24 * H;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
/** The homes of a list, in its order: each row links to its own home with p=<id>. */
const ids = (page: string) => {
  const rows = page.split('<ol class="rows"')[1]?.split('</ol>')[0] ?? '';
  return [...new Set([...rows.matchAll(/p=(p_\w+)"/g)].map((m) => m[1]!))];
};
const listed = async (env: Env, path: string) => ids(await html(env, path));
/** The phone's Filters sheet. */
const sheetOf = (page: string) => page.split('<form class="panel sheet"')[1]!.split('</form>')[0]!;
/** The values of a group of radios, in order, the checked one marked with a star. */
const radios = (part: string, name: string) =>
  [...part.matchAll(new RegExp(`<input type="radio" name="${name}" value="([^"]*)"( checked)?>`, 'g'))].map((m) => m[1]! + (m[2] ? '*' : ''));
/** The values of a group of checkboxes, in order, each ticked one marked with a star. */
const boxes = (part: string, name: string) =>
  [...part.matchAll(new RegExp(`<input type="checkbox" name="${name}" value="([^"]*)"[^>]*?( checked)?>`, 'g'))].map((m) => m[1]! + (m[2] ? '*' : ''));
/** What he reads: the markup without its tags. */
const words = (part: string) => part.replace(/<[^>]+>/g, ' ').replace(/&#39;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

interface Home {
  postcode?: string | null; price?: number | null; living?: number | null; lat?: number | null; lon?: number | null;
  tier?: string | null; score?: number; judged?: number; seen?: number; mine?: string | null; status?: string;
  /** Each ad's data; one empty ad when not given. */
  ads?: Array<Record<string, unknown>>;
  /** The judges' condition score on the fit; no fit at all when not given. */
  condition?: number | null;
}
const unknown = { score: null, basis: null, note: null };
function home(raw: DatabaseSync, id: string, o: Home = {}): void {
  const seen = o.seen ?? NOW - 10 * DAY;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1, 1, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, lat, lon, status, first_seen, last_seen)
               VALUES (?, ?, 'Teststraat', ?, 'apartment', 2, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, o.postcode === undefined ? '2800' : o.postcode, id.slice(2), o.price === undefined ? 350000 : o.price, o.living === undefined ? 90 : o.living,
      o.lat ?? null, o.lon ?? null, o.status ?? 'for_sale', seen, seen);
  if (o.mine) setStep(raw, id, o.mine);
  for (const [i, data] of (o.ads ?? [{}]).entries()) {
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                 VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', ?, ?, ?)`)
      .run(`site-a:${id}x${i}`, id, `${id}x${i}`, `https://x/${id}/${i}`, JSON.stringify({ photos: [], ...data }), o.price ?? null, seen, seen);
  }
  if (o.tier === null) return;
  const fit = o.condition === undefined ? null : JSON.stringify({ location: unknown, space: unknown, light: unknown, energy: unknown,
    condition: o.condition === null ? unknown : { score: o.condition, basis: 'photos', note: 'kitchen' }, outdoor: unknown, price: unknown });
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, fit)
               VALUES (?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, 'jv', 't', ?)`)
    .run(`${id}:r_0:final`, id, o.judged ?? seen, o.tier ?? 'maybe', o.score ?? 60, `why ${id}`, INPUT.hash, fit);
}
/** A version of his search, saved as he saves one: the newest is the one in force. */
const search = (raw: DatabaseSync, priceMax: number | null) => raw.prepare(`INSERT INTO scopes (at, author, json) VALUES (?, 'him', ?)`)
  .run(NOW, JSON.stringify({ types: ['house', 'apartment'], postcodes: ['2800'], price_min: null, price_max: priceMax, bedrooms_min: 2 }));

// ---------------------------------------------------------------- 1. price presets from his own search

test('the price presets are five steps of € 25.000 up to the most his search in force allows', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  search(raw, 400_000);
  const sheet = sheetOf(await html(env, '/all'));
  assert.deepEqual(radios(sheet, 'max_price'), ['*', '300000', '325000', '350000', '375000', '400000']);
  assert.match(words(sheet), /Price, up to Any € 300k € 325k € 350k € 375k € 400k Type a price or a minimum/);
  // A maximum he set that is not one of them is the typed one, open.
  const typed = sheetOf(await html(env, '/all?max_price=450000'));
  assert.deepEqual(radios(typed, 'max_price'), ['', '300000', '325000', '350000', '375000', '400000']);
  assert.match(typed, /<details class="typed" open>/);
  assert.match(typed, /name="max_typed"[^>]*value="450000"/);
  assert.match(radios(sheetOf(await html(env, '/all?max_price=375000')), 'max_price').join(), /375000\*/);
});

test('a search without a maximum has five steps of its own', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  search(raw, 400_000);
  search(raw, null);   // the newest version is the one in force: no maximum
  assert.deepEqual(radios(sheetOf(await html(env, '/all')), 'max_price'), ['*', '200000', '300000', '400000', '500000', '750000']);
});

// ---------------------------------------------------------------- 2. how far from a place

/** Homes at known straight-line distances from the nearest of Station's three stations. */
function aroundStations(raw: DatabaseSync): void {
  home(raw, 'p_near', { lat: 51.0265, lon: 4.4836 });    // 1.0 km north of Mechelen's station
  home(raw, 'p_mid', { lat: 51.2487, lon: 4.4211 });     // 3.5 km north of Antwerp-Central
  home(raw, 'p_five', { lat: 51.1992, lon: 4.5040 });    // 5.0 km east of Antwerp-Berchem, its nearest
  home(raw, 'p_far', { lat: 50.93, lon: 4.33 });         // 14.5 km from Mechelen's station
  home(raw, 'p_none');                                   // no coordinates
}
/** Station's limit, as the owner sets it (the lists' tests hold every home, which lifts every place's limit). */
function stationLimit(raw: DatabaseSync, km: number): void {
  raw.prepare(`UPDATE hunts SET places = (SELECT json_group_array(CASE WHEN json_extract(value, '$.id') = 'pl_ourtrain'
    THEN json_set(value, '$.limitKm', ?1) ELSE json(value) END) FROM json_each(hunts.places)) WHERE id = ?2`).run(km, OWNER_HUNT);
}

test('How far from Station, up to a whole km: a straight line to the nearest of its stations; a home without coordinates stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  aroundStations(raw);
  stationLimit(raw, 8);
  assert.deepEqual((await listed(env, '/all')).sort(), ['p_five', 'p_mid', 'p_near', 'p_none'], 'past Station\'s 8 km, a home is not in the search at all');
  for (const [km, want] of [[2, ['p_near', 'p_none']], [3, ['p_near', 'p_none']], [4, ['p_mid', 'p_near', 'p_none']],
    [6, ['p_five', 'p_mid', 'p_near', 'p_none']]] as Array<[number, string[]]>) {
    assert.deepEqual((await listed(env, `/all?near.pl_ourtrain=${km}`)).sort(), want, `${km} km`);
  }
  const page = await html(env, '/all?near.pl_ourtrain=2');
  assert.match(page, /Also shown, in case they match: 1 home with no known location\./);
  assert.match(page, /<a class="fpill" href="\/all" aria-label="Remove Up to 2 km from Station">/, 'an active filter he can remove');
  assert.deepEqual(((await (await as(env, '/all/count?near.pl_ourtrain=2')).json()) as { n: number }).n, 2, 'the sheet counts it');
  // Kept across the other filters: removing one keeps it, written as a place's.
  assert.match(await html(env, '/all?near.pl_ourtrain=3&beds=2'), /<a class="fpill" href="\/all\?near\.pl_ourtrain=3" aria-label="Remove 2\+ bedrooms">/);
  for (const bad of ['abc', '0', '2.5', '51', '-1', '3km']) {
    assert.equal((await as(env, `/all?near.pl_ourtrain=${bad}`)).status, 400, bad);
    assert.equal((await as(env, `/all?station=${bad}`)).status, 400, `station=${bad}`);
  }
  // A place the hunt hasn't, or no longer has, is no filter: the list as it is.
  const gone = await as(env, '/all?near.pl_school=2');
  assert.equal(gone.status, 200, 'a place the hunt hasn\'t');
  assert.deepEqual(ids(await gone.text()), await listed(env, '/all'));
});

test('How far keeps a home whose row says the km it is up to, as a limit\'s edge does: up to 3 km keeps 3,04 km', async () => {
  // Else "up to 3 km" leaves out homes at 3,00 to 3,05 km, each row reading "3,0 km".
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_in', { lat: 51.04484, lon: 4.4836 });    // 3,04 km north of Mechelen's station: its row reads 3,0 km
  home(raw, 'p_out', { lat: 51.04511, lon: 4.4836 });   // 3,07 km: reads 3,1 km
  home(raw, 'p_none');                                  // no coordinates
  stationLimit(raw, 8);
  assert.deepEqual((await listed(env, '/all?near.pl_ourtrain=3')).sort(), ['p_in', 'p_none']);
  assert.equal(((await (await as(env, '/all/count?near.pl_ourtrain=3')).json()) as { n: number }).n, 2, 'the sheet counts it so');
});

test('the sheet offers How far from Station as pills, whole km below its limit, with the homes with no known location counted under them', async () => {
  const { env, raw } = testDb({ anywhere: true });
  aroundStations(raw);
  stationLimit(raw, 8);
  const sheet = sheetOf(await html(env, '/all'));
  assert.deepEqual(radios(sheet, 'near.pl_ourtrain'), ['*', '1', '2', '3', '4', '5', '6', '7']);
  assert.match(words(sheet), /How far from Station, up to Any distance from Station 1 km from Station 2 km from Station 3 km from Station 4 km from Station 5 km from Station 6 km from Station 7 km from Station Centre has no limit, so no filter\. 1 home with no known location stays in\./);
  assert.deepEqual(radios(sheetOf(await html(env, '/all?near.pl_ourtrain=3')), 'near.pl_ourtrain'), ['', '1', '2', '3*', '4', '5', '6', '7']);
  assert.deepEqual(radios(sheetOf(await html(env, '/all?near.pl_ourtrain=12')), 'near.pl_ourtrain'), ['', '1', '2', '3', '4', '5', '6', '7', '12*'], 'a step from a URL is kept as its own pill');
  const desktop = (await html(env, '/all')).split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.deepEqual(radios(desktop, 'near.pl_ourtrain'), ['*', '1', '2', '3', '4', '5', '6', '7'], 'and the desktop has it too');
  // As he taps, the count says it again, for the filters chosen so far.
  const counted = (await (await as(env, '/all/count?near.pl_ourtrain=3')).json()) as { n: number; also: Record<string, string> };
  assert.deepEqual([counted.n, counted.also.near], [2, '1 home with no known location stays in.']);
  assert.equal(((await (await as(env, '/all/count?postcode=2018')).json()) as { also: Record<string, string> }).also.near, '', 'none: nothing said');
});

test('as he taps, the sheet’s script writes the count’s words under the pills, from the latest count he asked for only', async () => {
  const { env, raw } = testDb({ anywhere: true });
  aroundStations(raw);
  stationLimit(raw, 8);
  const page = await html(env, '/all');
  assert.match(sheetOf(page), /<span data-also="near">1 home with no known location stays in\.<\/span>/);
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
  assert.match(js, /let k=0;f\._go=\(\)=>\{const m=\+\+k;/, 'each count he asks for is numbered');
  assert.match(js, /\.then\(j=>\{if\(m!==k\)return;b\.textContent=/, 'an answer overtaken by a later tap is dropped');
  assert.match(js, /f\.querySelectorAll\('\[data-also\]'\)\.forEach\(e=>\{const t=j\.also&&j\.also\[e\.dataset\.also\];if\(typeof t==='string'\)e\.textContent=t\}\)/);
});

// The distance in SQL against the judges' own: lib/places.test.ts, "the SQL measures as the judges do".

// ---------------------------------------------------------------- 3. energy use, on one scale

function energies(raw: DatabaseSync): void {
  home(raw, 'p_low', { postcode: '1083', ads: [{ epc_kwh: 120, epc_label: 'C', region: 'brussels' }] });
  home(raw, 'p_flemish', { ads: [{ epc_kwh: 240, epc_label: 'C', region: 'flanders' }] });   // the same letter, twice the energy
  home(raw, 'p_high', { ads: [{ epc_kwh: 400, epc_label: 'E' }] });
  home(raw, 'p_two', { ads: [{ epc_kwh: 320, epc_label: 'D' }, { epc_kwh: 180, epc_label: 'D' }] });   // the lowest figure its ads state
  home(raw, 'p_zero', { ads: [{ epc_kwh: 0, epc_label: 'B' }] });     // no figure, as on the home's page
  home(raw, 'p_none', { ads: [{ epc_label: 'D' }] });
}

test('Energy use, up to 150, 200, 250 or 300 kWh/m²: one scale across regions; a home without a figure stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  energies(raw);
  for (const [kwh, want] of [[150, ['p_low', 'p_none', 'p_zero']], [200, ['p_low', 'p_none', 'p_two', 'p_zero']],
    [250, ['p_flemish', 'p_low', 'p_none', 'p_two', 'p_zero']], [300, ['p_flemish', 'p_low', 'p_none', 'p_two', 'p_zero']]] as Array<[number, string[]]>) {
    assert.deepEqual((await listed(env, `/all?kwh=${kwh}`)).sort(), want, `${kwh} kWh/m²`);
  }
  const page = await html(env, '/all?kwh=200');
  assert.match(page, /Also shown, in case they match: 2 homes without an energy figure\./);
  assert.match(page, /<a class="fpill" href="\/all" aria-label="Remove Up to 200 kWh\/m²">/);
  const counted = (await (await as(env, '/all/count?kwh=200')).json()) as { n: number; also: Record<string, string> };
  assert.deepEqual([counted.n, counted.also.kwh], [4, '2 homes without a figure stay in.']);
  for (const bad of ['kwh=abc', 'kwh=0', 'kwh=2.5', 'kwh=1001', 'kwh=-5']) assert.equal((await as(env, `/all?${bad}`)).status, 400, bad);
});

test('the sheet offers energy use in place of the letters, and an old URL with letters still works', async () => {
  const { env, raw } = testDb({ anywhere: true });
  energies(raw);
  const sheet = sheetOf(await html(env, '/all'));
  assert.deepEqual(radios(sheet, 'kwh'), ['*', '150', '200', '250', '300']);
  assert.match(words(sheet), /Energy use, up to kWh\/m² a year Any 150 200 250 300 One scale for Flanders and Brussels, where the letters differ\. 2 homes without a figure stay in\./);
  assert.doesNotMatch(sheet, /name="epc"/, 'no letter pills');
  const desktop = (await html(env, '/all')).split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.deepEqual(radios(desktop, 'kwh'), ['*', '150', '200', '250', '300']);
  assert.doesNotMatch(desktop, /name="epc"/);
  // An old URL: the letters still filter, said on a pill he can remove, and kept by the sheet and the bar.
  const res = await as(env, '/all?epc=C');
  assert.equal(res.status, 200);
  const old = await res.text();
  assert.deepEqual(ids(old).sort(), ['p_flemish', 'p_low']);
  assert.match(old, /<a class="fpill" href="\/all" aria-label="Remove EPC C">/);
  assert.match(sheetOf(old), /<input type="hidden" name="epc" value="C">/);
  assert.match(old.split('<form class="filters"')[1]!.split('</form>')[0]!, /<input type="hidden" name="epc" value="C">/);
  assert.match(old, /<a class="chip" href="\/all" aria-label="Remove EPC C">/, 'on a desktop too');
  assert.equal((await as(env, '/all?epc=A&epc=B&kwh=250')).status, 200, 'with energy use beside it');
});

// ---------------------------------------------------------------- 4. where, in one tap

function wheres(raw: DatabaseSync): void {
  home(raw, 'p_mechelen', { postcode: '2800', lat: 51.028, lon: 4.48 });
  home(raw, 'p_heffen', { postcode: '2801' });                          // Mechelen's own postcode: Mechelen, coordinates or not
  home(raw, 'p_bonheiden', { postcode: '2820', lat: 51.019, lon: 4.57 });   // the rest, nearer Mechelen
  home(raw, 'p_bonheiden2', { postcode: '2820' });                           // no coordinates: where the homes of its postcode are
  home(raw, 'p_antwerp', { postcode: '2018' });                               // Antwerp without coordinates
  home(raw, 'p_wijnegem', { postcode: '2110', lat: 51.23, lon: 4.518 });      // the rest, nearer Antwerp
  home(raw, 'p_nowhere', { postcode: null });                             // no postcode: stays
  home(raw, 'p_waver', { postcode: '2860' });                          // no home of its postcode has coordinates: stays
}

test('Where in one tap: Antwerp, around Antwerp, Mechelen, around Mechelen; a home that cannot be placed stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  wheres(raw);
  for (const [where, want] of [['mechelen', ['p_heffen', 'p_mechelen']], ['around_mechelen', ['p_bonheiden', 'p_bonheiden2']],
    ['antwerp', ['p_antwerp']], ['around_antwerp', ['p_wijnegem']]] as Array<[string, string[]]>) {
    assert.deepEqual((await listed(env, `/all?where=${where}`)).sort(), [...want, 'p_nowhere', 'p_waver'].sort(), where);
  }
  const page = await html(env, '/all?where=mechelen');
  assert.match(page, /Also shown, in case they match: 2 homes that don’t say where they are\./);
  assert.match(page, /<a class="fpill" href="\/all" aria-label="Remove Mechelen">/);
  const both = await html(env, '/all?where=around_antwerp&postcode=2800');   // one of Mechelen's two
  assert.match(both, /<a class="fpill" href="\/all\?postcode=2800" aria-label="Remove Around Antwerp">/, 'beside a postcode of another place, each removed on its own');
  assert.match(both, /<a class="fpill" href="\/all\?where=around_antwerp" aria-label="Remove 2800 Mechelen">/);
  assert.match(await html(env, '/all?where=around_antwerp&postcode=2820'), /aria-label="Remove Around Mechelen">/, 'a postcode that is all of its place is that place');
  assert.equal(((await (await as(env, '/all/count?where=around_mechelen')).json()) as { n: number }).n, 4);
  for (const bad of ['where=paris', 'where=MECHELEN', 'where=around']) assert.equal((await as(env, `/all?${bad}`)).status, 400, bad);
});

test('Where takes several places, and postcodes beside them: the homes of any of them (the union)', async () => {
  const { env, raw } = testDb({ anywhere: true });
  wheres(raw);
  const stay = ['p_nowhere', 'p_waver'];   // where they are is not known: they stay, as with one place
  assert.deepEqual((await listed(env, '/all?where=mechelen&where=around_antwerp')).sort(), ['p_heffen', 'p_wijnegem', 'p_mechelen', ...stay].sort());
  assert.deepEqual((await listed(env, '/all?where=antwerp&postcode=2820')).sort(), ['p_antwerp', 'p_bonheiden', 'p_bonheiden2', ...stay].sort(),
    'a postcode beside a place adds its homes');
  assert.deepEqual((await listed(env, '/all?postcode=2820&postcode=2018')).sort(), ['p_antwerp', 'p_bonheiden', 'p_bonheiden2', 'p_nowhere'].sort(), 'postcodes alone, as before');
  assert.equal(((await (await as(env, '/all/count?where=mechelen&where=antwerp')).json()) as { n: number }).n, 5);
  assert.match(await html(env, '/all?where=mechelen&where=antwerp'), /Also shown, in case they match: 2 homes that don’t say where they are\./);
  assert.equal((await as(env, '/all?where=mechelen&where=paris')).status, 400);
});

test('a place he chooses ticks its postcodes below it, so he sees what it holds, and each place is a pill of its own', async () => {
  const { env, raw } = testDb({ anywhere: true });
  wheres(raw);
  const page = await html(env, '/all?where=mechelen&where=around_antwerp');
  const sheet = sheetOf(page);
  assert.deepEqual(boxes(sheet, 'where'), ['', 'antwerp', 'around_antwerp*', 'mechelen*', 'around_mechelen']);
  assert.deepEqual(boxes(sheet, 'postcode'), ['2018', '2110*', '2800*', '2801*', '2820', '2860']);
  assert.match(sheet, /<input type="checkbox" name="postcode" value="2801" data-place="mechelen" checked>/, 'each postcode says its place, for the page script');
  assert.match(sheet, /<details class="typed" open><summary>Choose postcodes<\/summary>/, 'open, to show what the places hold');
  assert.match(page, /<a class="fpill" href="\/all\?where=around_antwerp" aria-label="Remove Mechelen">/);
  assert.match(page, /<a class="fpill" href="\/all\?where=mechelen" aria-label="Remove Around Antwerp">/);
  // Every postcode of a place, ticked one by one, is that place.
  const ticked = await html(env, '/all?postcode=2800&postcode=2801');
  assert.deepEqual(boxes(sheetOf(ticked), 'where'), ['', 'antwerp', 'around_antwerp', 'mechelen*', 'around_mechelen']);
  assert.match(ticked, /<a class="fpill" href="\/all" aria-label="Remove Mechelen">/);
  const desktop = page.split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.match(desktop, /<summary>Around Antwerp, Mechelen/, 'the Where button names them');
});

test('the sheet offers the places above the postcodes, each with its count as the postcode list counts, and the postcodes behind one tap', async () => {
  const { env, raw } = testDb({ anywhere: true });
  wheres(raw);
  const sheet = sheetOf(await html(env, '/all'));
  assert.deepEqual(boxes(sheet, 'where'), ['*', 'antwerp', 'around_antwerp', 'mechelen', 'around_mechelen']);
  assert.match(words(sheet), /Where Anywhere Antwerp Around Antwerp Mechelen Around Mechelen Antwerp 1, around Antwerp 1, Mechelen 2, around Mechelen 2\. Choose postcodes 2018 Antwerp 1 2110 Wijnegem 1 2800 Mechelen 1 2801 Heffen 1 2820 Bonheiden 2 2860 Sint-Katelijne-Waver 1 Energy use/, 'no place has a limit here, so no How far');
  assert.match(sheet, /<details class="typed"><summary>Choose postcodes<\/summary><div class="checks">/, 'closed');
  assert.match(sheetOf(await html(env, '/all?postcode=2820')), /<details class="typed" open><summary>Choose postcodes<\/summary>/, 'open when he chose one');
  assert.deepEqual(boxes(sheetOf(await html(env, '/all?where=antwerp')), 'where'), ['', 'antwerp*', 'around_antwerp', 'mechelen', 'around_mechelen']);
  const desktop = (await html(env, '/all')).split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.deepEqual(boxes(desktop, 'where'), ['*', 'antwerp', 'around_antwerp', 'mechelen', 'around_mechelen']);
  assert.match(desktop, /name="postcode" value="2820"/, 'with the postcodes under them');
  // Around Antwerp only when homes fall there.
  const { env: env2, raw: raw2 } = testDb({ anywhere: true });
  home(raw2, 'p_a', { postcode: '2800' }); home(raw2, 'p_b', { postcode: '2820', lat: 51.019, lon: 4.57 }); home(raw2, 'p_c', { postcode: '2000' });
  assert.deepEqual(boxes(sheetOf(await html(env2, '/all')), 'where'), ['*', 'antwerp', 'mechelen', 'around_mechelen']);
});

test('around which city a postcode is: the nearer centre to its homes, as places.ts distances says', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const { postcodes } = await import('../store.ts');
  const { distances } = await import('../lib/places.ts');
  // A line of postcodes from Antwerp to Mechelen, across the middle, and a few off it; none of them a city's own.
  const points: Array<[number, number]> = [];
  for (let k = 0; k <= 24; k++) points.push([51.2213 + (51.0282 - 51.2213) * (k / 24), 4.3997 + (4.4803 - 4.3997) * (k / 24)]);
  points.push([51.19, 4.55], [51.23, 4.32], [51.05, 4.40], [51.08, 4.63], [51.13, 4.30]);
  points.forEach(([lat, lon], i) => home(raw, `p_g${i}`, { postcode: String(5000 + i), lat, lon }));
  home(raw, 'p_g99', { postcode: String(5000), lat: points[0]![0] + 0.001, lon: points[0]![1] });   // two homes, one place: their mean
  const got = new Map((await postcodes(env)).map((x) => [x.postcode, x.place]));
  points.forEach(([lat, lon], i) => {
    const pc = String(5000 + i);
    const mean: [number, number] = i === 0 ? [lat + 0.0005, lon] : [lat, lon];
    assert.equal(got.get(pc), `around_${distances(mean[0], mean[1], [])!.city.name.toLowerCase()}`, `${pc} at ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
  });
});

// ---------------------------------------------------------------- 5. the state the judges saw

function states(raw: DatabaseSync): void {
  home(raw, 'p_wreck', { condition: 0 });
  home(raw, 'p_dated', { condition: 1 });
  home(raw, 'p_fair', { condition: 2 });
  home(raw, 'p_good', { condition: 3 });
  home(raw, 'p_new', { condition: 4 });
  home(raw, 'p_unseen', { condition: null });   // the judges could not tell
  home(raw, 'p_nofit');                          // a verdict without the seven scores (the screener's)
  home(raw, 'p_unjudged', { tier: null });
}

test('State, from the photos: not a renovation is 2 or more of 4 on the judges’ condition score, ready to live in 3 or more; a home without one stays', async () => {
  const { env, raw } = testDb({ anywhere: true });
  states(raw);
  const unknowns = ['p_nofit', 'p_unjudged', 'p_unseen'];
  assert.deepEqual((await listed(env, '/all?condition=not_a_renovation')).sort(), ['p_fair', 'p_good', 'p_new', ...unknowns].sort());
  assert.deepEqual((await listed(env, '/all?condition=ready')).sort(), ['p_good', 'p_new', ...unknowns].sort());
  const page = await html(env, '/all?condition=ready');
  assert.match(page, /Also shown, in case they match: 3 homes not scored for their state\./);
  assert.match(page, /<a class="fpill" href="\/all" aria-label="Remove Ready to live in">/);
  assert.match(page, /<a class="chip" href="\/all" aria-label="Remove Ready to live in">/, 'on a desktop, under More filters');
  const counted = (await (await as(env, '/all/count?condition=ready')).json()) as { n: number; also: Record<string, string> };
  assert.deepEqual([counted.n, counted.also.condition], [5, '3 homes not scored for their state stay in.']);
  for (const bad of ['condition=great', 'condition=3', 'condition=Ready']) assert.equal((await as(env, `/all?${bad}`)).status, 400, bad);
  const sheet = sheetOf(await html(env, '/all?condition=not_a_renovation'));
  assert.deepEqual(radios(sheet, 'condition'), ['', 'not_a_renovation*', 'ready']);
  assert.match(words(sheet), /State, from the photos Any Not a renovation Ready to live in 3 homes not scored for their state stay in\. Sun, at least/);
  const desktop = (await html(env, '/all')).split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.deepEqual(radios(desktop, 'condition'), ['*', 'not_a_renovation', 'ready']);
});

// ---------------------------------------------------------------- 6. three sorts

test('Nearest a station: the shortest straight line first, a home without coordinates last', async () => {
  const { env, raw } = testDb({ anywhere: true });
  aroundStations(raw);
  assert.deepEqual(await listed(env, '/all?sort=near.pl_ourtrain'), ['p_near', 'p_mid', 'p_five', 'p_far', 'p_none']);
});

test('Cheapest per m² for its postcode: price per m² against the median of the homes it is compared with on its page', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const at = (id: string, postcode: string, perM2: number | null) => home(raw, id, { postcode, living: perM2 === null ? null : 100, price: (perM2 ?? 4000) * 100 });
  // 2800: six homes, their median 4.250 a m². 2018: six, one dear, so the median (3.250) is not the mean (4.000).
  [2990, 3500, 4000, 4500, 5000, 5500].forEach((v) => at(`p_l${v}`, '2800', v));
  [2001, 2500, 2990, 3510, 4000, 8999].forEach((v) => at(`p_a${v}`, '2018', v));
  // Five in a postcode are too few (four others, where the page wants five): Hombeek's are set against Mechelen's
  // twelve (3.450), as is Heffen's one; Lier's one, a town of its own, against every home's nineteen (3.400).
  [2600, 2700, 2800, 2900, 6000].forEach((v) => at(`p_k${v}`, '2811', v));
  at('p_heffen', '2801', 3400);
  at('p_lier', '2500', 2590);   // cheaper than Hombeek’s 2.600 but dearer against its median
  at('p_noarea', '2800', null);
  assert.deepEqual(await listed(env, '/all?sort=per_m2'), [
    'p_a2001', 'p_l2990', 'p_k2600', 'p_lier', 'p_a2500', 'p_k2700', 'p_k2800', 'p_l3500', 'p_k2900', 'p_a2990', 'p_l4000', 'p_heffen',
    'p_l4500', 'p_a3510', 'p_l5000', 'p_a4000', 'p_l5500', 'p_k6000', 'p_a8999', 'p_noarea']);
});

test('Longest on the market: since the earliest day any of its ads says it was published, or the site first saw it', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const day = (iso: string) => Date.parse(iso);
  home(raw, 'p_since_may', { seen: NOW - 3 * DAY, ads: [{ published: '2026-09-01T09:00:00.000Z' }, { published: '2026-05-01T09:00:00.000Z' }] });
  home(raw, 'p_since_oct', { seen: NOW - 3 * DAY, ads: [{ published: '2026-10-01T10:00:00.0000000' }] });   // as Site B writes it
  home(raw, 'p_seen_only', { seen: NOW - 3 * DAY, ads: [{ published: null }] });
  home(raw, 'p_seen_before', { seen: day('2026-08-01T00:00:00Z'), ads: [{ published: '2026-11-20T00:00:00Z' }] });
  home(raw, 'p_garbled', { seen: NOW - 2 * DAY, ads: [{ published: 'last week' }] });
  home(raw, 'p_year', { seen: NOW - DAY, ads: [{ published: '2026' }] });   // a year alone is no day, not the dawn of time
  assert.deepEqual(await listed(env, '/all?sort=longest'), ['p_since_may', 'p_seen_before', 'p_since_oct', 'p_seen_only', 'p_garbled', 'p_year']);
});

test('the sort menu offers the sorts, Nearest one a place, in plain words', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  const sorts = (await html(env, '/all?sort=longest')).split('<div class="sorts">')[1]!.split('</div>')[0]!;
  assert.deepEqual([...sorts.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ['Best first', 'Newest', 'Price, low to high', 'Price, high to low',
    'Nearest to Station', 'Nearest to Centre', 'Most sun', 'Cheapest per m² for its postcode', 'Longest on the market']);
  assert.match(sorts, /<a href="\/all\?sort=longest" class="on" aria-current="true">Longest on the market<\/a>/);
  assert.match(sheetOf(await html(env, '/all?sort=per_m2')), /<input type="hidden" name="sort" value="per_m2">/, 'the sheet keeps it');
});

// ---------------------------------------------------------------- 6b. the sun

/** Homes with their sun of 100; one whose sides are known and not its living room; and one the maps were never asked of. */
function sunny(raw: DatabaseSync): void {
  for (const [id, score, days, say] of [['p_dark', 21, 1, 'No sun in December, 2 hours a day in June'], ['p_bright', 92, 2, '6 hours a day in December, 11 in June'], ['p_forty', 40, 3, 'Under an hour a day in December, 5 in June'],
    ['p_sixty', 60, 4, null], ['p_noroom', null, 5, null]] as Array<[string, number | null, number, string | null]>) {
    home(raw, id, { seen: NOW - days * DAY });
    raw.prepare(`UPDATE properties SET address_key = ? WHERE id = ?`).run(`2800|teststraat|${days}|`, id);
    seedSun(raw, id);
    raw.prepare(`UPDATE sun SET score = ?, say = ? WHERE property_id = ?`).run(score, say, id);
  }
  home(raw, 'p_never', { seen: NOW - 6 * DAY });
}
const NOTE = /<p class="unknown">(Homes|\d+ homes?) whose living room’s side[^]*?<\/p>/;

test('Most sun: by its score, a home nobody can say it of after them all, and the list says how many those are', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sunny(raw);
  assert.deepEqual(await listed(env, '/all?sort=sun'), ['p_bright', 'p_sixty', 'p_forty', 'p_dark', 'p_noroom', 'p_never'], 'the newer of two not known first');
  assert.match(words(NOTE.exec(await html(env, '/all?sort=sun'))![0]), /^ 2 homes whose living room’s side is not known yet come last\. $/);
  assert.doesNotMatch(await html(env, '/all'), NOTE, 'no other list speaks of it');
  const said = async (path: string) => [...(await html(env, path)).split('<ol class="rows"')[1]!.split('</ol>')[0]!.matchAll(/<span class="kml">(Sun [^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(await said('/all?sort=sun'), ['Sun 92: 6 hours a day in December', 'Sun 60 of 100', 'Sun 40: under an hour a day in December', 'Sun 21: no sun in December'],
    'each row says why it stands there, its December as its page has it; one nobody can say it of says nothing');
  assert.deepEqual([(await said('/all?min_sun=60')).length, await said('/all')], [2, []], 'so does the filter’s list, and no other');
  // With every home's sun known there is nothing to say; with one unknown, one home is said.
  raw.exec(`UPDATE properties SET status = 'gone' WHERE id = 'p_never'; UPDATE data_version SET data = data + 1`);
  assert.match(words(NOTE.exec(await html(env, '/all?sort=sun'))![0]), /^ 1 home whose living room’s side is not known yet comes last\. $/);
  raw.exec(`UPDATE properties SET status = 'gone' WHERE id = 'p_noroom'; UPDATE data_version SET data = data + 1`);
  assert.doesNotMatch(await html(env, '/all?sort=sun'), NOTE);
});

test('Sun, at least: only homes known to have that much; one link has the others back, last', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sunny(raw);
  assert.deepEqual((await listed(env, '/all?min_sun=40')).sort(), ['p_bright', 'p_forty', 'p_sixty'], 'the 40 itself with them');
  assert.deepEqual(await listed(env, '/all?min_sun=60&sort=sun'), ['p_bright', 'p_sixty']);
  const page = await html(env, '/all?min_sun=60&type=apartment');
  const note = NOTE.exec(page)![0];
  assert.match(words(note), /^ Homes whose living room’s side is not known yet are not shown\. Show them last $/);
  assert.match(note, /href="\/all\?type=apartment&amp;sort=sun"/, 'the other filters stay');
  assert.match(page, /<a class="fpill" href="\/all\?type=apartment" aria-label="Remove Sun 60 or more">/);
  assert.match(page, /<a class="chip" href="\/all\?type=apartment" aria-label="Remove Sun 60 or more">/, 'on a desktop, under More filters');
  assert.equal(((await (await as(env, '/all/count?min_sun=60')).json()) as { n: number }).n, 2);
  const sheet = sheetOf(page);
  assert.deepEqual(radios(sheet, 'min_sun'), ['', '40', '60*', '80']);
  assert.match(words(sheet), /Sun, at least of 100 Any 40 60 80 Of the 100, 45 are for the living room, 35 for a terrace or garden and 20 for the kitchen or a bedroom\. Only homes whose living room’s side is known\. Living area/);
  assert.deepEqual(radios(sheetOf(await html(env, '/all?min_sun=55')), 'min_sun'), ['', '40', '55*', '60', '80'], 'one an address names stands among them');
  const desktop = (await html(env, '/all')).split('<form class="filters"')[1]!.split('</form>')[0]!;
  assert.deepEqual(radios(desktop, 'min_sun'), ['*', '40', '60', '80']);
  for (const bad of ['min_sun=0', 'min_sun=101', 'min_sun=lots', 'min_sun=-3']) assert.equal((await as(env, `/all?${bad}`)).status, 400, bad);
  assert.equal((await as(env, '/all?min_sun=&sort=sun')).headers.get('location'), '/all?sort=sun', 'an empty one is taken off the address');
});

test('a room set by hand, its Undo and the run\'s own writes move a home in the sunniest at once; no other list is made anew for them', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sunny(raw);
  const order = ['p_bright', 'p_sixty', 'p_forty', 'p_dark', 'p_noroom', 'p_never'];
  assert.deepEqual(await listed(env, '/all?sort=sun'), order);
  await html(env, '/all');
  const kept = raw.prepare(`SELECT key, version FROM cached WHERE key NOT LIKE '%"sun"%'`).all() as Array<{ key: string }>;
  assert.equal(kept.filter((k) => k.key.includes(':tally:')).length, 1, 'the counts are kept once for every order');
  const side = keyOf(FX.row.sides[GARDEN]!);
  const tap = (form: Record<string, string>) => as(env, '/p/p_noroom/sides', { method: 'POST', body: new URLSearchParams(form), headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' } });
  assert.equal((await tap({ room: 'living', side, on: '1' })).status, 303);
  const score = (raw.prepare(`SELECT score FROM sun WHERE property_id = 'p_noroom'`).get() as { score: number }).score;
  assert.ok(score > 92, `it has its score now: ${score}`);
  assert.deepEqual(await listed(env, '/all?sort=sun'), ['p_noroom', ...order.filter((id) => id !== 'p_noroom')], 'the sunniest, from the next look on');
  await tap({ undo: String((raw.prepare(`SELECT at FROM sun_set`).get() as { at: number }).at) });
  assert.deepEqual(await listed(env, '/all?sort=sun'), order, 'taken back, it is last again');
  // The run's: hours written say so by the sun's counter.
  await env.DB.prepare(`UPDATE sun SET score = 99 WHERE property_id = 'p_dark'`).run();   // not through `raw`, whose writes move every counter
  assert.deepEqual(await listed(env, '/all?sort=sun'), order, 'kept while the counter stands');
  await env.DB.prepare(`UPDATE data_version SET sun = sun + 1`).run();
  assert.deepEqual(await listed(env, '/all?sort=sun'), ['p_dark', 'p_bright', 'p_sixty', 'p_forty', 'p_noroom', 'p_never']);
  await html(env, '/all');
  assert.deepEqual(raw.prepare(`SELECT key, version FROM cached WHERE key NOT LIKE '%"sun"%'`).all(), kept, 'the newest first was read as kept, all along');
});

test('a home whose ad names another address, or none any more, has no sun until a run has looked there: no list and no dot gives it the old one’s', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sunny(raw);
  raw.exec(`UPDATE sun SET dots = 'abc'`);
  const dots = async () => (await (await as(env, '/all/map/sun')).text()).split('\n').map((l) => l.split(' ')[0]!).sort();
  assert.deepEqual(await dots(), ['p_bright', 'p_dark', 'p_forty', 'p_noroom', 'p_sixty']);
  raw.exec(`UPDATE properties SET street = 'Andere straat', address_key = '2800|anderestraat|2|' WHERE id = 'p_bright'; UPDATE properties SET number = NULL, address_key = NULL WHERE id = 'p_sixty'`);
  assert.deepEqual(await listed(env, '/all?sort=sun'), ['p_forty', 'p_dark', 'p_bright', 'p_sixty', 'p_noroom', 'p_never']);
  assert.match(words(NOTE.exec(await html(env, '/all?sort=sun'))![0]), /^ 4 homes whose living room’s side is not known yet come last\. $/);
  assert.deepEqual(await listed(env, '/all?min_sun=40'), ['p_forty']);
  // The dots are one text, made anew once a run wrote hours of sun, as it does after it read the ads.
  raw.exec(`UPDATE data_version SET sun = sun + 1`);
  assert.deepEqual(await dots(), ['p_dark', 'p_forty', 'p_noroom']);
  // The run looked at the new one.
  raw.exec(`UPDATE sun SET address_key = '2800|anderestraat|2|' WHERE property_id = 'p_bright'; UPDATE data_version SET sun = sun + 1`);
  assert.deepEqual([(await listed(env, '/all?sort=sun'))[0], await dots()], ['p_bright', ['p_bright', 'p_dark', 'p_forty', 'p_noroom']]);
});

test('the map holds the same homes as the list under the filter, on both its sides, and its address says it beside the moment', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sunny(raw);
  raw.exec(`UPDATE properties SET lat = 51.02 + rowid / 10000.0, lon = 4.47`);
  const drawn = (page: string) => [...new Set([...page.matchAll(/\["(p_\w+)",51\.\d+,4\.47,/g)].map((m) => m[1]!))].sort();
  assert.deepEqual(drawn(await html(env, '/all/map?min_sun=60')), ['p_bright', 'p_sixty']);
  const page = await html(env, '/all/map?min_sun=60&sun=172-2000');
  assert.deepEqual(drawn(page), ['p_bright', 'p_sixty']);
  assert.match(page, /<input type="hidden" name="sun" value="172-2000">/, 'the sheet of filters keeps the moment');
  assert.match(page, /aria-label="Remove Sun 60 or more"/);
});

// ---------------------------------------------------------------- 7. ties broken by facts

/** Today's homes, in its order, every section. */
const today = async (env: Env) => [...new Set([...(await html(env, '/')).matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_\w+)"/g)].map((m) => m[1]!))];

/** Homes the judges scored alike. A run judges many homes and stores them all at its own time, so
 *  five share one; one more was judged since, dearer than them all. */
function ties(raw: DatabaseSync): void {
  const near = { lat: 51.0265, lon: 4.4836 }, far = { lat: 50.93, lon: 4.33 };   // 1.0 and 14.5 km from Mechelen's station
  const run = NOW - 2 * DAY;
  home(raw, 'p_cheap', { tier: 'opportunity', score: 75, price: 280_000, ...far, judged: run });
  home(raw, 'p_near', { tier: 'opportunity', score: 75, price: 300_000, ...near, judged: run });
  home(raw, 'p_far', { tier: 'opportunity', score: 75, price: 300_000, ...far, judged: run });
  home(raw, 'p_nowhere', { tier: 'opportunity', score: 75, price: 300_000, judged: run });              // no coordinates
  home(raw, 'p_noprice', { tier: 'opportunity', score: 75, price: null, ...near, judged: run });
  home(raw, 'p_dear', { tier: 'opportunity', score: 75, price: 390_000, ...near, judged: NOW - H });  // judged since
  home(raw, 'p_top', { tier: 'opportunity', score: 80, price: 399_000, judged: NOW - 9 * DAY });
  home(raw, 'p_maybe', { tier: 'maybe', score: 75, price: 200_000, judged: NOW - H });
}

test('Best first: equal scores go by price, the lower first, then by the ride to a station, not by when they were judged', async () => {
  const { env, raw } = testDb({ anywhere: true });
  ties(raw);
  assert.deepEqual(await listed(env, '/all?sort=best'), ['p_top', 'p_cheap', 'p_near', 'p_far', 'p_nowhere', 'p_dear', 'p_noprice', 'p_maybe']);
});

test('Today, the screen of what is new: among equal scores the latest judged first, as before; judged together, the cheaper first, then the nearer a station', async () => {
  const { env, raw } = testDb({ anywhere: true });
  ties(raw);
  assert.deepEqual(await today(env), ['p_top', 'p_dear', 'p_cheap', 'p_near', 'p_far', 'p_nowhere', 'p_noprice', 'p_maybe']);
  home(raw, 'p_mine', { tier: 'maybe', score: 50, price: 450_000, mine: 'watching' });
  assert.deepEqual((await today(env))[0], 'p_mine', 'his shortlist still comes first');
});

test('Today’s cut of 90 keeps an opportunity just judged at a common score, though it is dearer than the rest; of those judged together, the cheapest', async () => {
  const { env, raw } = testDb({ anywhere: true });
  for (let i = 0; i < 92; i++) {
    home(raw, `p_${String(i).padStart(3, '0')}`, { tier: 'opportunity', score: 75, price: 300_000 + i * 1_000, judged: NOW - 2 * DAY });
  }
  home(raw, 'p_new', { tier: 'opportunity', score: 75, price: 399_000, judged: NOW - H });
  const shown = await today(env);
  assert.equal(shown.length, 90);
  assert.deepEqual(shown.slice(0, 4), ['p_new', 'p_000', 'p_001', 'p_002']);
  assert.ok(['p_089', 'p_090', 'p_091'].every((id) => !shown.includes(id)), 'the three dearest of the earlier run are past the cut');
});
