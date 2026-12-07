// Each hunt's lists measure to its own places: a member's row says the km to the sorted place, else the first; one "Nearest to" sort a place and a filter
// group a place with a limit, each by the place's id; Compare measures to the first place. The owner's hunt
// (Station, then Centre) says its km the same way, with no ride mark. School is made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, seedPlaces, session, spokenText, testDb } from '../lib/testdb.ts';
import { CENTRE, SCHOOL, STATION, STATION4 } from '../lib/places-fixture.ts';
import { distances, kmTo, spoken, type Place } from '../lib/places.ts';
import { kmWords } from '../lib/draw.ts';
import { OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const DAY = 86_400_000;
const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** A point `km` from School: 210 m east of its meridian (so no page writes School's own coordinates), the rest north. */
const fromSchool = (km: number) => {
  const [s] = SCHOOL.points;
  const dx = 0.003 * 111.19492664455873 * Math.cos((s!.lat * Math.PI) / 180);
  return { lat: s!.lat + Math.sqrt(km * km - dx * dx) / 111.19492664455873, lon: s!.lon + 0.003 };
};
/** The homes: four within School's 3 km, one past it, one with no place, and one far east of Mechelen. */
const HOMES: Array<{ id: string; at: { lat: number; lon: number } | null; price: number }> = [
  { id: 'p_a', at: fromSchool(1.8), price: 329_000 },
  { id: 'p_b', at: fromSchool(0.3), price: 445_000 },
  { id: 'p_c', at: fromSchool(2.6), price: 335_000 },
  { id: 'p_d', at: fromSchool(1.4), price: 395_000 },
  { id: 'p_e', at: null, price: 310_000 },
  { id: 'p_f', at: fromSchool(3.4), price: 389_000 },
  { id: 'p_g', at: { lat: 51.0175, lon: 4.5936 }, price: 300_000 },   // about 7,7 km east of Mechelen's station
];
const MOMS_PLACES: Place[] = [SCHOOL, STATION4, CENTRE];

function home(db: DatabaseSync, h: (typeof HOMES)[number], hunts: string[] = [OWNER_HUNT, MOMS]) {
  const seen = NOW - 10 * DAY;
  db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  db.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, lat, lon, status, first_seen, last_seen)
              VALUES (?, '2800', 'Teststraat', ?, 'apartment', 2, ?, 100, ?, ?, 'for_sale', ?, ?)`).run(h.id, h.id.slice(2), h.price, h.at?.lat ?? null, h.at?.lon ?? null, seen, seen);
  db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
              VALUES (?, ?, 'site-a', ?, ?, '{"photos":[]}', 'h', 'r', ?, ?, ?)`).run(`site-a:${h.id}`, h.id, h.id, `https://x/${h.id}`, h.price, seen, seen);
  // Both hunts judged every one a maybe of 70 in one run: Best first and Today tell them apart by their facts.
  for (const hunt of hunts) {
    db.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                VALUES (?, ?, ?, 'r_0', ?, 'final', 'maybe', 70, 'seeded', ?, 'jv', 't')`).run(`${h.id}:r_0:final:${hunt}`, hunt, h.id, seen, INPUT.hash);
  }
}

/** The owner's hunt (every home in its search) and Mom's own, with `places` and a search of 2800. */
async function world(places: Place[] = MOMS_PLACES): Promise<Made> {
  const made = testDb({ anywhere: true });
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom', members: [[MOM, true, 1]] });
  for (const h of HOMES) home(made.raw, h);
  made.raw.exec(`UPDATE people SET welcomed_at = 1 WHERE id = '${MOM}'`);
  await seedPlaces(made.env, MOMS, places);
  return made;
}

const page = async (env: Env, path: string, person?: string) => {
  const res = await browse(env, path, { headers: { cookie: await session(env, person) } });
  return { status: res.status, html: await res.text() };
};
const html = async (env: Env, path: string, person?: string) => {
  const r = await page(env, path, person);
  assert.equal(r.status, 200, `${path}: ${r.html.slice(0, 200)}`);
  return r.html;
};
/** The homes a list shows, in its order. */
const order = (h: string) => [...h.split('<section class="detail')[0]!.matchAll(/<li class="row[^"]*"><a href="\/(?:all)?\?(?:[^"]*?&amp;)?p=(p_[a-z])"/g)].map((m) => m[1]!);
const rowOf = (h: string, id: string) => new RegExp(`<li class="row[^"]*"><a href="/(?:all)?\\?(?:[^"]*?&amp;)?p=${id}"[\\s\\S]*?</li>`).exec(h)?.[0] ?? '';
/** A row's km line, its markup, as a screen reader says it, and as the screen shows it. */
const kmSpan = (row: string) => /<span class="kml">(?:[^<]|<span[^>]*>[^<]*<\/span>)*<\/span>/.exec(row)?.[0] ?? '';
const kmLine = (row: string) => spokenText(kmSpan(row));
const shown = (row: string) => kmSpan(row).replace(/<span class="vh">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
const km = (at: { lat: number; lon: number }, p: Place) => kmTo(p, at.lat, at.lon).km;

test('a member\'s row says the sorted place\'s km, else the first\'s', async () => {
  const { env } = await world();
  const all = await html(env, '/all', MOM);
  assert.equal(kmLine(rowOf(all, 'p_a')), '1.8 km to School');
  assert.equal(shown(rowOf(all, 'p_a')), '1,8 km to School', 'on screen as the site writes it');
  assert.ok(!all.includes('rmark ride'), 'no ride mark');
  const byCentre = await html(env, `/all?sort=near.${CENTRE.id}`, MOM);
  assert.equal(kmLine(rowOf(byCentre, 'p_a')), `${spoken(km(HOMES[0]!.at!, CENTRE), 'km')} to Centre`, 'a place of centres names none');
  assert.ok(order(all).includes('p_a') && !order(all).includes('p_f'), 'past School\'s limit: not in her lists, and p_a, inside it, is');
});

test('a place of stations names the nearest', async () => {
  const { env } = await world();
  const at = HOMES[0]!.at!;
  const k = kmTo(STATION4, at.lat, at.lon);
  const a = rowOf(await html(env, `/all?sort=near.${STATION4.id}`, MOM), 'p_a');
  assert.equal(kmLine(a), `${spoken(k.km, 'km')} to Station, ${k.nearest.name}`);
  assert.equal(shown(a), `${kmWords(k.km)} to Station, ${k.nearest.name}`);
});

test('a shortlisted home past a limit says the limit the English way too', async () => {
  // School's limit at 2,5 km: on Today's shortlist, the home 3,4 km out says why it is not in her search.
  const { env, raw } = await world([{ ...SCHOOL, limitKm: 2.5 }, STATION4, CENTRE]);
  raw.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES (?, 'p_f', 'watching', ?, ?)`).run(MOMS, MOM, NOW);
  const f = rowOf(await html(env, '/', MOM), 'p_f');
  assert.equal(kmLine(f), '3.4 km to School, farther than its 2.5 km limit: not in your search');
  assert.equal(shown(f), '3,4 km to School, farther than its 2,5 km limit: not in your search');
});

test('the owner\'s rows say the sorted place\'s km too, else the first\'s, with the nearest of its stations; no ride mark', async () => {
  const { env } = await world();
  const byCentre = await html(env, '/all?sort=near.pl_ourtowns');
  assert.equal(kmLine(rowOf(byCentre, 'p_a')), `${spoken(km(HOMES[0]!.at!, CENTRE), 'km')} to Centre`);
  assert.equal(kmLine(rowOf(byCentre, 'p_e')), 'No location known');
  for (const path of ['/all', '/all?sort=near.pl_ourtrain']) {
    const page = await html(env, path);
    assert.equal(kmLine(rowOf(page, 'p_a')), '1.5 km to Station, Mechelen', path);
    assert.ok(!page.includes('rmark ride'), `${path}: no ride mark`);
  }
});

test('with Centre chosen for the distance in lists, the owner\'s rows say the km to it, as the Save bar says', async () => {
  const { env } = await world();
  await seedPlaces(env, OWNER_HUNT, [CENTRE, STATION]);
  assert.equal(kmLine(rowOf(await html(env, '/all'), 'p_a')), `${spoken(km(HOMES[0]!.at!, CENTRE), 'km')} to Centre`);
  assert.equal(kmLine(rowOf(await html(env, '/all?sort=near.pl_ourtrain'), 'p_a')), '1.5 km to Station, Mechelen', 'sorted by Station, the km to it');
});

test('the key names no ride where no row draws one, and says once that each km is a straight line', async () => {
  const { env } = await world();
  const key = (h: string) => /<p class="markkey">([^<]*)<\/p>/.exec(h)?.[1] ?? '';
  for (const who of [MOM, undefined]) {
    const said = key(await html(env, '/all', who));
    assert.doesNotMatch(said, /ride|station/, 'no ride clause');
    assert.match(said, /Each distance is in a straight line\. By road it is farther\.$/);
  }
});

test('a home with no location says so, last in a Nearest sort', async () => {
  const { env } = await world();
  const near = await html(env, `/all?sort=near.${SCHOOL.id}`, MOM);
  assert.deepEqual(order(near), ['p_b', 'p_d', 'p_a', 'p_c', 'p_e']);
  assert.equal(kmLine(rowOf(near, 'p_e')), 'No location known');
  assert.match(near, /<summary><span class="vh">Sort: <\/span>Nearest to School/);
});

test('one Nearest sort a place, by its id; one the hunt no longer has falls back, and a name is refused', async () => {
  const { env } = await world();
  const all = await html(env, '/all', MOM);
  const sorts = [.../<div class="sorts">([^]*?)<\/div>/.exec(all)![1]!.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map((m) => [m[1]!.replace(/&amp;/g, '&'), m[2]!]);
  const nearest = sorts.filter(([, w]) => w.startsWith('Nearest'));
  assert.deepEqual(nearest.map(([, w]) => w), ['Nearest to School', 'Nearest to Station', 'Nearest to Centre'], 'in the order of importance');
  assert.deepEqual(nearest.map(([h]) => new URL(h, 'https://x').searchParams.get('sort')), MOMS_PLACES.map((p) => `near.${p.id}`), 'by id: no name in an address');
  assert.ok(!sorts.some(([, w]) => w === 'Nearest a station'));
  // A place removed, or removed and added again (a new id), since the site wrote the address: the home-screen app reopens
  // its last screen at every launch, so a refusal there was a page with no way out. The
  // screen's own sort, and no such filter, on the list and on the map.
  const gone = await page(env, '/all?sort=near.pl_zzzzzzzz&near.pl_zzzzzzzz=2', MOM);
  assert.equal(gone.status, 200);
  assert.deepEqual(order(gone.html), order(await html(env, '/all', MOM)), 'as /all: its own sort, no How far');
  assert.equal((await page(env, '/all/map?near.pl_zzzzzzzz=2', MOM)).status, 200);
  assert.equal((await page(env, '/all?sort=near.School', MOM)).status, 400, 'a name is no id: no address the site writes');
  // The owner's: Station and Centre. An old address's "Nearest a station" is Nearest to Station in a hunt from before places alone; here it is no sort, as a gone place's.
  const his = await html(env, '/all');
  assert.match(his, />Nearest to Station<\/a><a [^>]*>Nearest to Centre</);
  assert.deepEqual(order(await html(env, '/all?sort=station')), order(his));
});

test('the filter sheet has a fieldset a place with a limit, and its first line', async () => {
  const { env } = await world();
  const all = await html(env, '/all', MOM);
  const sheet = /<form class="panel sheet"[^]*?<\/form>/.exec(all)![0];
  assert.match(sheet, /<h3>Filters<\/h3>\n?<p class="hint lead">These change what you see, not what is judged\. Farther than a place’s limit, a home is not in your search at all\.<\/p>/);
  // A heading each, as the sheet's other groups have; each option names its place to a screen reader, which
  // may not say a fieldset's legend on the way in.
  const sets = [...sheet.matchAll(/<fieldset class="howfar"><legend><h4>([^<]*)<\/h4><\/legend><div class="opts">([^]*?)<\/div><\/fieldset>/g)].map((m) =>
    [m[1], [...m[2]!.matchAll(/<span>([^<]*)<span class="vh">([^<]*)<\/span><\/span>/g)].map((x) => `${x[1]}|${x[2]}`)]);
  assert.deepEqual(sets, [
    ['How far from School, up to', ['Any| distance from School', '1 km| from School', '2 km| from School']],
    ['How far from Station, up to', ['Any| distance from Station', '1 km| from Station', '2 km| from Station', '3 km| from Station']],
  ], 'steps that stop before the limit');
  assert.ok(sheet.includes(`name="near.${SCHOOL.id}"`), 'by id');
  assert.match(sheet, /<p class="hint">Centre has no limit, so no filter\.<\/p>/);
  // Up to 1 km from School: the home that near, and the one with no place, which a filter keeps.
  const within = await html(env, `/all?near.${SCHOOL.id}=1`, MOM);
  assert.deepEqual(order(within).sort(), ['p_b', 'p_e']);
  assert.match(within, /Up to 1 km from School/);
  assert.match(within, /<p class="unknown">Also shown, in case they match: 1 home with no known location\.<\/p>/, 'as its row says "No location known"');
  assert.match(within, /<span data-also="near">1 home with no known location stays in\.<\/span>/);
  assert.doesNotMatch(within, /exact address/);
  assert.deepEqual(order((await page(env, '/all?near.pl_zzzzzzzz=1', MOM)).html), order(await html(env, '/all', MOM)), 'a place the hunt no longer has: no filter');
  assert.equal((await page(env, `/all?near.${SCHOOL.id}=0`, MOM)).status, 400);
});

test('a list says once that by road it is farther', async () => {
  const { env } = await world();
  for (const [path, who] of [['/all', MOM], ['/', MOM], ['/all', undefined]] as const) {
    const list = (await html(env, path, who)).split('<section class="detail')[0]!;
    assert.equal(list.split('By road it is farther.').length - 1, 1, `${path} as ${who ?? 'the owner'}`);
  }
});

test('Compare measures to the first place, the owner\'s to theirs', async () => {
  const { env } = await world();
  const hers = await html(env, '/compare?a=p_a&b=p_e', MOM);
  assert.match(hers, /<p class="l"><span>To School<\/span><\/p>/);
  assert.ok(hers.includes('1,8 km') && hers.includes('No location known'), 'each home\'s km, or none');
  assert.ok(!hers.includes('To Grote Markt'));
  const his = await html(env, '/compare?a=p_a&b=p_d');
  assert.match(his, /<p class="l"><span>To Station<\/span><\/p>/, 'the first of the owner\'s');
});

test('Compare says each km the English way, and each street as Dutch', async () => {
  const { env } = await world();
  const cap = /<p class="cap said">((?:[^<]|<(?!\/p>))*)<\/p>/.exec(await html(env, '/compare?a=p_a&b=p_e', MOM))![1]!;
  assert.equal(spokenText(cap), 'Teststraat a: 1.8 km. Teststraat e: No location known.');
  assert.equal(cap.replace(/<span class="vh">[^]*?<\/span>(?=<\/p>|$)/, '').replace(/<[^>]+>/g, ''), 'Teststraat a: 1,8 km. Teststraat e: No location known.');
  assert.match(cap, /<span lang="nl">Teststraat a<\/span>/);
  const strips = (h: string) => [...h.matchAll(/<svg class="strip"[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]!).filter((w) => / km /.test(w));
  assert.deepEqual(strips(await html(env, '/compare?a=p_a&b=p_d', MOM)), ['1.8 km against 1.4 km to School, in a straight line']);
  const his = strips(await html(env, '/compare?a=p_a&b=p_d'));
  assert.deepEqual(his, ['1.5 km against 1.1 km to Station, in a straight line']);
});

test('no page reads hunts.stations any more', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.startsWith('migrations'));
  const readers = files.filter((f) => /stationsOf\(|h\.stations\b|rideKmOf\(|forStations\(/.test(readFileSync(join(root, f), 'utf8')));
  assert.deepEqual(readers, []);
});

test('a hunt with no verdict reads no list rows', async () => {
  const made = testDb({ anywhere: true });
  for (const h of HOMES) home(made.raw, h, [OWNER_HUNT]);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: 'h_lisa000000', name: 'Lisa', members: [[MOM, true, 1]] });
  made.raw.exec(`UPDATE people SET welcomed_at = 1 WHERE id = '${MOM}'`);
  const ORDERED = /^SELECT p\.id, CASE WHEN p\.address_key IS NULL/;
  const reads = async (go: () => Promise<unknown>) => {
    const seen = { hit: false, live: true };
    made.between(ORDERED, async () => { if (seen.live) seen.hit = true; });
    await go();
    seen.live = false;
    return seen.hit;
  };
  assert.equal(await reads(() => html(made.env, '/', MOM)), false, 'Mom\'s Today: nothing judged, nothing on her shortlist');
  assert.equal(await reads(() => html(made.env, '/')), true, 'his: his lists, worked out');
});
