// The map tab (pages/map.ts): All homes' homes and All homes' filters on a map, its panel and card, and the numbered
// Best here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { ANYWHERE, browse, INPUT, OWNER_STATIONS, session, setStep, testDb } from '../lib/testdb.ts';
import { addressKey, addressParts } from '../lib/address.ts';
import { MAP_CSS } from '../lib/map-style.ts';
import { ALL, MAP, readFilters, type Filters } from '../lib/filters.ts';
import { COVERS } from '../map/cover.ts';
import { placeKit, type Keep, type Spot, type Town } from '../map/place-kit.ts';
import { TOWN_AT } from '../map/towns.ts';
import { PLACE_SCRIPT } from '../map/place-client.ts';
import { listHomes, mapHomes, type ListQuery } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';

const KIT = placeKit(COVERS);

type Home = { lat?: number | null; lon?: number | null; tier?: string | null; score?: number; status?: string; mine?: string | null; number: string; box?: string | null };
function home(db: DatabaseSync, id: string, o: Home) {
  const key = addressKey('2800', ...addressParts('Teststraat', o.number, o.box ?? null));
  db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  db.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, price, status, first_seen, last_seen, address_key, address_slot, lat, lon)
              VALUES (?, '2800', 'Teststraat', ?, ?, 'apartment', 2, 80, 300000, ?, 1000, 1000, ?, 0, ?, ?)`)
    .run(id, o.number, o.box ?? null, o.status ?? 'for_sale', key, o.lat === undefined ? 51.03 : o.lat, o.lon === undefined ? 4.47 : o.lon);
  if (o.mine) setStep(db, id, o.mine);
  // A gone home's ad is gone too: one with a live ad is listed again.
  const gone = o.status === 'gone' ? 1 : 0;
  db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs)
              VALUES (?, ?, 'site-a', ?, ?, '{}', 'h', 'r', 300000, 1000, 1000, ?, ?)`).run(`site-a:${id}`, id, id, `https://x/${id}`, gone, 3 * gone);
  if (o.tier !== null) {
    db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                VALUES (?, ?, 'r_0', 1000, 'final', ?, ?, 'why', ?, 'jv', 't')`).run(`${id}:r_0:final`, id, o.tier ?? 'maybe', o.score ?? 60, INPUT.hash);
  }
}

/** His homes for these tests: his own first (a maybe on his shortlist), two opportunities, a building of two flats (an
 *  opportunity and a maybe), one with no point, one he passed on that the judges said no to, one not judged; and one
 *  under option and one gone, which the map, like All homes, leaves out until they are asked for. */
function seeded() {
  const made = testDb({ anywhere: true });
  const db = made.raw;
  home(db, 'p_own', { number: '1', tier: 'maybe', score: 55, mine: 'watching', lat: 51.031, lon: 4.471 });
  home(db, 'p_top', { number: '2', tier: 'opportunity', score: 88, lat: 51.032, lon: 4.472 });
  home(db, 'p_opp', { number: '3', tier: 'opportunity', score: 77, lat: 51.033, lon: 4.473 });
  home(db, 'p_fa', { number: '5', box: 'A', tier: 'opportunity', score: 80, lat: 51.034, lon: 4.474 });
  home(db, 'p_fb', { number: '5', box: 'B', tier: 'maybe', score: 62, lat: null, lon: null });
  home(db, 'p_far', { number: '7', tier: 'maybe', score: 50, lat: null, lon: null });
  home(db, 'p_opt', { number: '9', tier: 'maybe', score: 58, status: 'under_option', lat: 51.035, lon: 4.475 });
  home(db, 'p_no', { number: '11', tier: 'no', score: 30, mine: 'passed', lat: 51.036, lon: 4.476 });
  home(db, 'p_new', { number: '13', tier: null, lat: 51.037, lon: 4.477 });
  home(db, 'p_gone', { number: '15', tier: 'opportunity', score: 90, status: 'gone', lat: 51.038, lon: 4.478 });
  return made;
}
/** A home whose ad hides its address: its postcode and nothing finer (no street, no number, no point). */
function hidden(db: DatabaseSync, id: string, pc: string, tier: string | null, score = 60) {
  db.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, price, status, first_seen, last_seen, address_slot)
              VALUES (?, ?, NULL, NULL, NULL, 'apartment', 2, 80, 300000, 'for_sale', 1000, 1000, 0)`).run(id, pc);
  db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
              VALUES (?, ?, 'site-b', ?, ?, '{}', 'h', 'r', 300000, 1000, 1000)`).run(`site-b:${id}`, id, id, `https://x/${id}`);
  if (tier !== null) {
    db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                VALUES (?, ?, 'r_0', 1000, 'final', ?, ?, 'why', ?, 'jv', 't')`).run(`${id}:r_0:final`, id, tier, score, INPUT.hash);
  }
}
/** The seed, and three homes whose ads hide the address: an opportunity and a maybe in Mechelen, one not judged in Muizen. */
function withHidden() {
  const made = seeded();
  hidden(made.raw, 'p_h1', '2800', 'opportunity', 79);
  hidden(made.raw, 'p_h2', '2800', 'maybe', 61);
  hidden(made.raw, 'p_h3', '2812', null);
  return made;
}
const townsOf = (html: string): Town[] => JSON.parse(/<script type="application\/json" class="tm-towns">([^<]*)<\/script>/.exec(html)![1]!);
/** The map's filters on a URL, for the owner's hunt. */
const filters = (q: string): ListQuery => ({ ...(readFilters(new URLSearchParams(q), MAP) as Filters), hunt: OWNER_HUNT, stations: OWNER_STATIONS, ...ANYWHERE });
async function page(env: Parameters<typeof browse>[0], path: string, headers: Record<string, string> = {}): Promise<Response> {
  return browse(env, path, { headers: { cookie: await session(env), ...headers } });
}
const pointsOf = (html: string): Spot[] => JSON.parse(/<script type="application\/json" class="tm-pts">([^<]*)<\/script>/.exec(html)![1]!);

test('the map reads its filters as All homes does: the same words, the same defaults, on its own address under /all', () => {
  assert.deepEqual(MAP.defaults, ALL.defaults);
  assert.equal(MAP.path, '/all/map');
  for (const q of ['', 'tier=opportunity&tier=maybe', 'status=', 'where=mechelen&station=3', 'max_price=400000&beds=2']) {
    assert.deepEqual(readFilters(new URLSearchParams(q), MAP), readFilters(new URLSearchParams(q), ALL), q);
  }
});

test('the map shows the very homes All homes lists for the same filters: a building one spot, in the home screen\'s order', async () => {
  const { env } = seeded();
  for (const q of ['', 'tier=opportunity', 'tier=maybe&tier=no', 'status=for_sale&status=under_option&status=gone', 'mine=passed']) {
    const f = filters(q), m = await mapHomes(env, f), l = await listHomes(env, f);
    assert.equal(m.ids.flat().length + m.off, l.homes, `${q || 'as it starts'}: every home All homes lists, drawn or counted`);
    assert.equal(m.ids.length, m.spots.length);
    m.spots.forEach((s, i) => assert.equal(s[0], m.ids[i]![0], 'a spot is its first home'));
  }
  const m = await mapHomes(env, filters(''));
  assert.deepEqual(m.spots.map((s) => s[0]), ['p_own', 'p_top', 'p_fa', 'p_opp', 'p_no', 'p_new'], 'his shortlist, then the verdict and the score (ORDER.home: the judged before the unjudged)');
  const by = new Map(m.spots.map((s) => [s[0], s]));
  assert.deepEqual(by.get('p_fa')!.slice(3), [0, 'om', [80, 62]], 'the building: both flats, the opportunity first; drawn where the first with a point is');
  assert.deepEqual(m.ids[m.spots.findIndex((s) => s[0] === 'p_fa')], ['p_fa', 'p_fb']);
  assert.equal(by.get('p_own')![3], 1, 'his own');
  assert.equal(by.get('p_no')![3], 2, 'his no');
  const asked = new Map((await mapHomes(env, filters('status=for_sale&status=under_option'))).spots.map((s) => [s[0], s]));
  assert.equal(asked.get('p_opt')![3], 8, 'under option, when asked for');
  assert.deepEqual(by.get('p_new')!.slice(4), ['u', [null]], 'not judged');
  assert.equal(m.off, 1, 'a home with no point is counted, not drawn');
  assert.ok(!by.has('p_gone'), 'gone, as All homes leaves it');
  assert.deepEqual((await mapHomes(env, filters('tier=opportunity'))).spots.map((s) => s[0]), ['p_top', 'p_fa', 'p_opp'], 'a filter as All homes\' filter');
});

test('the page: the Map tab lit, All homes\' controls on the map\'s own address, the legend is "Judged as", the homes in the page', async () => {
  const { env } = seeded();
  const res = await page(env, '/all/map?zoom=15&at=51.034,4.474');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<body class="nav tabmap" data-tab="map">/);
  assert.match(html, /<a href="\/all\/map\?last=1" class="on" aria-current="page" data-tab="map">/);
  assert.match(html, /<form class="filters" method="get" action="\/all\/map">/, 'the Mac\'s bar');
  assert.match(html, /<form class="panel sheet" method="get" action="\/all\/map" data-count="\/all\/map\/count"/, 'the phone\'s sheet, counting on the map\'s own address');
  const legend = /<div class="tm-lg"[^>]*>(.*?)<\/div>/s.exec(html)![1]!;
  assert.deepEqual([...legend.matchAll(/<a class="([a-z]+)[^"]*" href="([^"]+)"/g)].map((m) => [m[1], m[2]!.replaceAll('&amp;', '&')]), [
    ['o', '/all/map?tier=opportunity&zoom=15&at=51.034%2C4.474'], ['m', '/all/map?tier=maybe&zoom=15&at=51.034%2C4.474'],
    ['x', '/all/map?tier=no&zoom=15&at=51.034%2C4.474'], ['u', '/all/map?tier=none&zoom=15&at=51.034%2C4.474'],
  ], 'All homes\' "Judged as" links, the view kept');
  const pts = pointsOf(html);
  assert.deepEqual(pts.map((s) => s[0]), (await mapHomes(env, filters(''))).spots.map((s) => s[0]));
  assert.match(html, /<a href="\/all\/map\?zoom=15&amp;at=51\.034%2C4\.474&amp;tap=p_top" aria-label="Opportunity 88">/, 'without script, a mark is a link to its card');
  assert.match(html, /1 home has no place to draw: <a href="\/all">in All homes<\/a>/);
  assert.match(html, /<a class="tm-bh" data-best href="[^"]*best=1" aria-pressed="false">Best here<\/a>/);
  assert.match(res.headers.get('set-cookie') ?? '', /^house_all=; Path=\/all;|house_all=; Path=\/all/, 'his filters remembered for both tabs');
  assert.match(html, /<ol class="rows tm-rows" data-ids="p_own,p_top,p_fa,p_opp"/, 'the best in view: his own and the judges\' opportunities and maybes, not his no, not the unjudged');
});

test('Best here and a card, in the address: numbered marks, and the card of the home tapped', async () => {
  const { env } = seeded();
  const html = await (await page(env, '/all/map?zoom=15&at=51.034,4.474&best=1&tap=p_fa')).text();
  assert.match(html, /<div class="tm best carded">/);
  assert.equal((html.match(/class="tn /g) ?? []).length, 4, 'four numbers: his own, and the judges\' opportunities and maybes');
  assert.match(html, /<div class="tm-card" data-id="p_fa">/);
  assert.match(html, /<h3><a href="\/p\/p_fa">Teststraat 5<\/a><\/h3>/, 'its street and number, never the box');
  assert.match(html, /<a href="\/address\/[^"]+\?from=all">2 homes at this address<\/a>/);
  assert.match(html, /<a class="tm-x" href="\/all\/map\?zoom=15&amp;at=51\.034%2C4\.474&amp;best=1" aria-label="Close">/);
  assert.match(html, /<a class="btn" href="\/p\/p_fa">Open the home<\/a><a class="btn quiet" href="\/p\/p_fa\/map">Its map<\/a>/);
  const fresh = await (await page(env, '/all/map?tap=p_far')).text();
  assert.match(fresh, /<div class="tm-card" hidden>/, 'a home not on the map has no card there');
});

test('a card alone and the rows of the best in view, for the page\'s script: fragments, refused for what is not a home', async () => {
  const { env } = seeded();
  const card = await page(env, '/all/map/home/p_top?n=1');
  assert.equal(card.status, 200);
  assert.equal(card.headers.get('x-live'), '1');
  const c = await card.text();
  assert.doesNotMatch(c, /<html/);
  assert.match(c, /<span class="tw opportunity">Opportunity 88<\/span>/);
  assert.equal((await page(env, '/all/map/home/p_nothing')).status, 404);
  const rows = await page(env, '/all/map/rows?id=p_opp&id=p_top');
  const r = await rows.text();
  assert.deepEqual([...r.matchAll(/<a href="\/all\/map\?tap=(p_\w+)"/g)].map((m) => m[1]), ['p_opp', 'p_top'], 'in the order asked');
  assert.match(r, /<span class="nb">1<span class="vh">\. <\/span><\/span>[^]*<span class="nb">2<span class="vh">/);
  for (const bad of ['', '?id=p_top&id=p_top', `?${Array.from({ length: 11 }, (_, i) => `id=p_${i}`).join('&')}`, '?id=p%20top']) {
    assert.equal((await page(env, `/all/map/rows${bad}`)).status, 400, bad);
  }
});

test('a filter changed in place: the panel and the homes alone, and his filters remembered for All homes too', async () => {
  const { env } = seeded();
  const res = await page(env, '/all/map?tier=opportunity&zoom=15&at=51.034,4.474', { 'x-live': 'map' });
  assert.equal(res.headers.get('x-live'), '1');
  const h = await res.text();
  assert.match(h, /^<section class="tm-top" data-relist /);
  assert.doesNotMatch(h, /<html|data-map=/);
  assert.deepEqual(pointsOf(h).map((s) => s[0]), ['p_top', 'p_fa', 'p_opp']);
  assert.match(res.headers.get('set-cookie') ?? '', /house_all=tier%3Dopportunity; Path=\/all;/);
});

test('a page open since before the sun map asks for its list as it always did: it gets the page whole, and goes there', async () => {
  const { env } = seeded();
  const res = await page(env, '/all/map?tier=opportunity&zoom=15&at=51.034,4.474', { 'x-live': 'list' });
  assert.equal(res.headers.get('x-live'), null, 'without this its script puts nothing in place, and opens the address itself');
  assert.match(await res.text(), /^<!doctype html>/i);
});

test('the tab: to the filters he last had, and to the map as he left it when it was left with those filters', async () => {
  const { env } = seeded();
  const go = async (cookies: string) => {
    const res = await browse(env, '/all/map?last=1', { headers: { cookie: `${await session(env)}; ${cookies}` }, redirect: 'manual' });
    assert.equal(res.status, 303);
    return res.headers.get('location');
  };
  const all = `house_all=${encodeURIComponent('tier=opportunity')}`;
  const left = (q: string) => `house_map=${encodeURIComponent(q)}`;
  assert.equal(await go(all), '/all/map?tier=opportunity');
  assert.equal(await go(`${all}; ${left('tier=opportunity&zoom=14&at=51.03,4.47&best=1&tap=p_top')}`), '/all/map?tier=opportunity&zoom=14&at=51.03%2C4.47&best=1&tap=p_top');
  assert.equal(await go(`${all}; ${left('zoom=14&at=51.03,4.47')}`), '/all/map?tier=opportunity', 'left with other filters: they are not his now');
  assert.equal(await go(`${all}; ${left('tier=opportunity&zoom=14&at=51.03,4.47&tap=<b>')}`), '/all/map?tier=opportunity&zoom=14&at=51.03%2C4.47', 'a tap that is no id is dropped');
  assert.equal(await go(`${all}; ${left('tier=opportunity&zoom=99&at=51.03,4.47')}`), '/all/map?tier=opportunity', 'no view that cannot be read');
  assert.equal(await go(left('zoom=14&at=51.03,4.47')), '/all/map?zoom=14&at=51.03%2C4.47', 'no filters of his: the map as it starts, as he left it');
  assert.equal(await go(left('zoom=14&at=51.03,4.47&town=2800,2812')), '/all/map?zoom=14&at=51.03%2C4.47&town=2800%2C2812', 'and the towns whose list was open');
  assert.equal(await go(left('zoom=14&at=51.03,4.47&town=2800,<b>')), '/all/map?zoom=14&at=51.03%2C4.47', 'a town that is no postcode is dropped');
  // The tab's address, less the list's hunt, which the tab's own link names.
  assert.match(PLACE_SCRIPT, /var q = new URLSearchParams\(a\.split\('\?'\)\[1\] \|\| ''\);\nq\.delete\('c'\);/);
  assert.match(PLACE_SCRIPT, /document\.cookie = 'house_map=' \+ encodeURIComponent\(q\.toString\(\)\) \+ '; Path=\/all\/map; Max-Age=31536000; SameSite=Lax'/);
});

test('the kit: what is in view, Best here, the fit, and the drawing', () => {
  const v = { lat: 51.03, lon: 4.47, z: 15 };
  // Spots round the middle, 40 px apart east and west: x = (i - 3) * 40.
  const px = KIT.metresPerPixel(51.03, 15), dLon = (40 * px) / (111_320 * Math.cos((51.03 * Math.PI) / 180));
  const at = (i: number) => [51.03, 4.47 + (i - 3) * dLon] as const;
  const spots: Spot[] = [
    ['a', ...at(0), 1, 'm', [55]], ['b', ...at(1), 0, 'o', [88]], ['c', ...at(2), 0, 'om', [80, 62]], ['d', ...at(3), 2, 'o', [90]],
    ['e', ...at(4), 0, 'x', [30]], ['f', ...at(5), 0, 'u', [null]], ['g', ...at(6), 8, 'm', [58]],
  ];
  const free: Keep = { x0: -200, y0: -100, x1: 200, y1: 100 };
  const iv = KIT.inView(spots, v, free);
  assert.deepEqual([iv.homes, iv.spots, iv.n], [8, 7, { o: 3, m: 3, x: 1, u: 1 }]);
  assert.equal(iv.best, 90);
  assert.equal(KIT.inView(spots, v, free, [{ x0: -130, y0: -10, x1: -110, y1: 10 }]).spots, 6, 'what lies under the panel is not in view');
  assert.deepEqual(KIT.bestOf(spots, v, free), ['a', 'b', 'c', 'g'], 'his own and the judges\' opportunities and maybes; never his no, the judges\' no or the unjudged');
  assert.deepEqual(KIT.bestOf(spots, v, free, [], 2), ['a', 'b']);
  assert.deepEqual(KIT.bestOf(spots, v, { x0: 0, y0: -100, x1: 200, y1: 100 }), ['g'], 'in view only');
  const fit = KIT.fitAll(spots.map((s) => [s[1], s[2]]), free, 8, 16);
  assert.ok(Math.round(fit.z) >= fit.z, `no larger than its tiles were made: ${fit.z}`);
  for (const s of spots) {
    const p = KIT.project(fit, [s[1], s[2]]);
    assert.ok(p[0] >= free.x0 && p[0] <= free.x1 && p[1] >= free.y0 && p[1] <= free.y1, `${s[0]} in the free part of the frame`);
  }
  const st = { tap: null, best: [] as string[], lit: -1 };
  const svg = KIT.drawTab(spots, st, v, { w: 400, h: 200 }, [], null);
  assert.doesNotMatch(svg, /<a /, 'the page\'s script draws no links: it takes a tap on any spot itself');
  assert.equal((svg.match(/class="tk /g) ?? []).length, 3, 'large: his own and the opportunities he has not said no to');
  assert.match(svg, /<path d="[^"]+" class="td x"\/><path d="[^"]+" class="td u"\/><path d="[^"]+" class="td m"\/>/, 'the rest as dots, a path a colour');
  assert.match(svg, /class="tk m"\/>[^]*class="tmine"|class="tmine"[^]*class="tk m"/, 'his own in a blue ring');
  assert.ok((svg.match(/class="tsc">/g) ?? []).length >= 1, 'scores beside the opportunities');
  const linked = KIT.drawTab(spots, { ...st, best: ['a', 'b'] }, v, { w: 400, h: 200 }, [], (id) => `/all/map?tap=${id}`);
  assert.match(linked, /<a href="\/all\/map\?tap=a" aria-label="1: Maybe 55">/);
  assert.match(linked, /<a href="\/all\/map\?tap=b" aria-label="2: Opportunity 88">/);
  assert.match(linked, /<a href="\/all\/map\?tap=c" aria-label="2 homes, Opportunity 80">/);
});

test('the drawing\'s scores never lie on one another or on what lies over the map, however many there are', () => {
  const v = { lat: 51.03, lon: 4.47, z: 14 };
  const keep: Keep[] = [{ x0: -200, y0: -150, x1: 200, y1: -80 }];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spots: Spot[] = Array.from({ length: 300 }, (_, i) => {
    const p = KIT.pointAt(...((): [number, number] => { const c = KIT.worldPx(51.03, 4.47, 14); return [c[0] + (rnd() - 0.5) * 400, c[1] + (rnd() - 0.5) * 300]; })(), 14);
    return [`s${i}`, p[0], p[1], 0, 'o', [75 + Math.floor(rnd() * 20)]];
  });
  const svg = KIT.drawTab(spots, { tap: null, best: [], lit: -1 }, v, { w: 400, h: 300 }, keep, null);
  const boxes = [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" text-anchor="(\w+)" class="tsc">(\d+)<\/text>/g)].map((m) => {
    const x = Number(m[1]), y = Number(m[2]), w = m[4]!.length * 7.2, x0 = m[3] === 'start' ? x : m[3] === 'end' ? x - w : x - w / 2;
    return [x0, y - 9.5, x0 + w, y + 2.5];
  });
  assert.ok(boxes.length >= 8, `${boxes.length} scores`);
  const meets = (a: number[], b: number[]) => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!;
  boxes.forEach((a, i) => boxes.forEach((b, j) => assert.ok(i === j || !meets(a, b), `score ${i} and ${j}`)));
  for (const b of boxes) assert.ok(!meets(b, [keep[0]!.x0, keep[0]!.y0, keep[0]!.x1, keep[0]!.y1]), 'clear of the panel');
});

test('the page\'s script: the relist of the map keeps its view and Best here and closes a card; the tab link keeps the view', async () => {
  const { env } = seeded();
  const html = await (await page(env, '/all/map')).text();
  const js = /<script nonce="[^"]+">([^]*)<\/script>/.exec(html)![1]!;
  assert.match(js, /const lister=\(\)=>split\?split\.querySelector\(':scope>\.list'\):document\.querySelector\('\[data-relist\]'\);/);
  assert.match(js, /if\(!split\)\{\['zoom','at','best'\]\.forEach\(x=>\{const v=was\.searchParams\.get\(x\);if\(v!==null\)u\.searchParams\.set\(x,v\);else u\.searchParams\.delete\(x\)\}\)\}/);
  assert.match(js, /const m=\+\+lseq;href=sunny\(href\);/, 'and closes a card: sunny() below leaves its home out');
  assert.match(js, /if\(q&&L\.contains\(q\)&&!q\.closest\('\.row,\.ms'\)&&/, 'a link of the sun’s sheet is its own: with its script not there, the page it names');
  // What a filter opens is as the map is now: in the sun with its moment, its turn, its layers and the home that is picked.
  const sunny = (insun: boolean, now: string, href: string) => runInNewContext(`${/const sunny=[\s\S]*?\+u\.search\};/.exec(js)![0]}sunny(${JSON.stringify(href)})`, {
    URL, URLSearchParams, location: { href: `https://h.example${now}`, search: now.slice(now.indexOf('?')) }, document: { querySelector: (q: string) => (q === '.tm' ? { classList: { contains: (c: string) => c === 'insun' && insun } } : null) } });
  const at = '/all/map?type=house&zoom=17&sun=now&tap=p_a', sun = '/all/map?sun=172-2000&look=20%2C40&room=terrace&lay=n&back=1&tap=p_b';
  assert.equal(sunny(true, sun, at), '/all/map?type=house&zoom=17&sun=172-2000&tap=p_b&look=20%2C40&room=terrace&lay=n', 'the way back to a home’s page is left behind');
  assert.equal(sunny(false, '/all/map?tap=p_b', at), '/all/map?type=house&zoom=17', 'on the homes, none of it');
  assert.match(js, /\{h:own==='map'\|\|list&&wide\(\)\?here\(\):pl\.u\}/, 'the Map tab, from another page, back to the very view');
  assert.match(js, /var open = cfg\.kind === 'open', tab = cfg\.kind === 'tab', whole = open \|\| tab;/);
});

// ---------------------------------------------------------------- the homes whose ads hide their address: a badge on their town, and a line

test('a home whose ad hides its address goes to its town; one with a street and no point yet is still counted as one with no place', async () => {
  const { env } = withHidden();
  const m = await mapHomes(env, filters(''));
  assert.deepEqual(m.towns, [{ pc: '2800', ids: ['p_h1', 'p_h2'], tones: 'om' }, { pc: '2812', ids: ['p_h3'], tones: 'u' }], 'in the map\'s order, each home\'s verdict');
  assert.equal(m.off, 1, 'p_far: its street is known, its point not yet');
  const all = (await listHomes(env, filters(''))).homes;
  assert.equal(m.ids.flat().length + m.off + m.towns!.reduce((s, x) => s + x.ids.length, 0), all, 'every home All homes lists: drawn, in a town, or counted');
  assert.deepEqual((await mapHomes(env, filters('tier=opportunity'))).towns, [{ pc: '2800', ids: ['p_h1'], tones: 'o' }], 'the filters, as All homes\'');
});

test('the page: a badge for each town, the line under the count, a town\'s list in place of a card, and a card with its way back', async () => {
  const { env } = withHidden();
  const at = 'zoom=13&at=51.02,4.497';
  const html = await (await page(env, `/all/map?${at}`)).text();
  const towns = townsOf(html);
  assert.deepEqual(towns.map((x) => [x[0], x[1], x[2], x[3], x[4]]), [['2800', 'Mechelen', ...TOWN_AT['2800']!.at, 'om'], ['2812', 'Muizen', ...TOWN_AT['2812']!.at, 'u']]);
  assert.equal(towns[0]![5], TOWN_AT['2800']!.ring, 'with its outline');
  assert.match(html, /<a href="\/all\/map\?zoom=13&amp;at=51\.02%2C4\.497&amp;town=2800" aria-label="2 homes in Mechelen whose ads hide the address"><rect [^>]*class="tbr"\/><circle [^>]*class="tbo"\/><text [^>]*class="tbt">2<tspan dx="4" class="tbw">hidden<\/tspan><\/text><\/a>/,
    'without script a badge is a link to its town\'s list; the green dot: an opportunity among them');
  assert.match(html, /aria-label="1 home in Muizen whose ads hide the address"><rect [^>]*class="tbr"\/><text/, 'no dot without an opportunity');
  assert.match(html, /<a class="tm-hid" data-towns="2800,2812" href="\/all\/map\?zoom=13&amp;at=51\.02%2C4\.497&amp;town=2800%2C2812"><i class="tm-ho"><\/i><span>3 more in Mechelen and Muizen hide their address, one an opportunity<\/span><\/a>/);

  const open = await (await page(env, `/all/map?${at}&town=2800`)).text();
  assert.match(open, /<div class="tm carded">/);
  assert.match(open, /<div class="tm-card" data-town="2800">/);
  assert.match(open, /class="tbr on"/, 'its badge lit');
  assert.match(open, /<h2 class="tm-th">2 homes in Mechelen hide their address<\/h2><p class="tm-why">Their ads give the postcode 2800 and nothing finer, so the map cannot place them closer than Mechelen\. One of them is an opportunity\.<\/p>/);
  assert.deepEqual([...open.matchAll(/<li class="row[^"]*"[^>]*>\s*<a href="\/all\/map\?zoom=13&amp;at=51\.02%2C4\.497&amp;tap=(p_\w+)&amp;town=2800"/g)].map((x) => x[1]), ['p_h1', 'p_h2'], 'its homes in the map\'s order, each a link to its card');

  const card = await (await page(env, `/all/map?${at}&town=2800&tap=p_h1`)).text();
  assert.match(card, /<div class="tm-card" data-id="p_h1">/);
  assert.match(card, /<a class="back tm-back" href="\/all\/map\?zoom=13&amp;at=51\.02%2C4\.497&amp;town=2800">[^]*?Mechelen<\/a>/, 'its way back to the list');
  assert.match(card, /<a class="tm-x" href="\/all\/map\?zoom=13&amp;at=51\.02%2C4\.497" aria-label="Close">/, 'closed, the map alone');
  assert.match(card, /<h3><a href="\/p\/p_h1">2800 Mechelen<\/a><\/h3>/, 'named as its row names it');
  assert.match(card, /<p class="tm-hidn">The ad hides the address: it gives 2800 Mechelen and nothing finer\.<\/p><div class="tm-acts"><a class="btn" href="\/p\/p_h1">Open the home<\/a><\/div>/, 'and no map of its own');
  for (const q of ['tap=p_h1', 'town=9999', 'town=2800,abc', 'tier=opportunity&town=2812']) {
    assert.match(await (await page(env, `/all/map?${q}`)).text(), /<div class="tm-card" hidden>/, `${q}: nothing to open`);
  }
});

test('a town\'s list alone and its home\'s card with the way back, for the page\'s script: fragments, with the map\'s filters', async () => {
  const { env } = withHidden();
  const res = await page(env, '/all/map/towns?town=2800,2812');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-live'), '1');
  const h = await res.text();
  assert.doesNotMatch(h, /<html/);
  assert.match(h, /<h2 class="tm-th">3 homes here hide their address<\/h2><p class="tm-why">Their ads give the postcode and nothing finer, so the map cannot place them closer than their town\. One of them is an opportunity\.<\/p>/);
  assert.deepEqual([...h.matchAll(/<h3 class="tm-tg">([^<]+) <span>([^<]+)<\/span><\/h3>/g)].map((x) => [x[1], x[2]]), [['Mechelen', '2800, 2'], ['Muizen', '2812, 1']], 'town by town');
  assert.deepEqual([...h.matchAll(/<a href="\/all\/map\?tap=(p_\w+)&amp;town=2800%2C2812"/g)].map((x) => x[1]), ['p_h1', 'p_h2', 'p_h3']);
  const opp = await (await page(env, '/all/map/towns?tier=opportunity&town=2800')).text();
  assert.match(opp, /<h2 class="tm-th">1 home in Mechelen hides its address<\/h2><p class="tm-why">Its ad gives the postcode 2800 and nothing finer, so the map cannot place it closer than Mechelen\.<\/p>/);
  assert.equal((await page(env, '/all/map/towns?town=abc')).status, 400);
  assert.equal((await page(env, '/all/map/towns')).status, 400);
  assert.equal((await page(env, '/all/map/towns?tier=opportunity&town=2812')).status, 404, 'nothing of that town under these filters: the page goes to the address');
  const card = await (await page(env, '/all/map/home/p_h2?n=1&town=2800')).text();
  assert.match(card, /<a class="back tm-back" href="\/all\/map\?town=2800">[^]*?Mechelen<\/a>/);
  assert.doesNotMatch(await (await page(env, '/all/map/home/p_h2?n=1')).text(), /tm-back/, 'from the map itself, no way back to a list');
});

test('the kit: a badge where each town\'s name stands, the one under a finger, the towns here, and the line\'s words', () => {
  const town = (pc: string, tones: string): Town => [pc, pc === '1180' ? 'Uccle' : pc === '1190' ? 'Forest' : pc, ...TOWN_AT[pc]!.at, tones, TOWN_AT[pc]!.ring];
  const uccle = town('1180', 'oomm'), forest = town('1190', 'm'), ixelles = town('1050', 'umu');
  assert.equal(KIT.hiddenWords([]), '');
  assert.equal(KIT.hiddenWords([forest]), '1 more in Forest hides its address');
  assert.equal(KIT.hiddenWords([town('1190', 'o')]), '1 more in Forest hides its address, an opportunity');
  assert.equal(KIT.hiddenWords([uccle, forest]), '5 more in Uccle and Forest hide their address, 2 of them opportunities');
  assert.equal(KIT.hiddenWords([town('1180', 'om'), forest, ixelles]), '6 more in 3 towns here hide their address, one an opportunity');
  // Close in on Uccle: its badge, with its word, where its name stands; a finger on it finds it.
  const v = { lat: uccle[2], lon: uccle[3], z: 14 }, frame = { w: 393, h: 604 };
  const [m] = KIT.townMarks([uccle], v, frame);
  assert.deepEqual([m!.t[0], m!.small, m!.o], ['1180', false, 2]);
  assert.ok(Math.abs((m!.r[0] + m!.r[2]) / 2) < 0.5 && Math.abs((m!.r[1] + m!.r[3]) / 2) < 0.5, 'round the place its name stands');
  assert.equal(KIT.townAt([uccle], v, frame, 0, 0), '1180');
  assert.equal(KIT.townAt([uccle], v, frame, 0, 60), null);
  // Far out the badges carry their count alone, and one never lies over another: the town with more homes is drawn.
  const far = { lat: 50.81, lon: 4.35, z: 9 };
  const marks = KIT.townMarks([forest, uccle, ixelles], far, frame);
  assert.ok(marks.every((x) => x.small));
  assert.equal(marks[0]!.t[0], '1180', 'the most homes first');
  for (const a of marks) for (const b of marks) if (a !== b) assert.ok(a.r[2] + 4 <= b.r[0] || b.r[2] + 4 <= a.r[0] || a.r[3] + 4 <= b.r[1] || b.r[3] + 4 <= a.r[1]);
  // The town whose list is open never gives way: its lit badge is drawn first, and a finger on it finds it.
  const left = [forest, ixelles].find((t) => !marks.some((x) => x.t[0] === t[0]));
  assert.ok(left, 'far out, a smaller town gives way');
  const lit = KIT.townMarks([forest, uccle, ixelles], far, frame, left![0]);
  assert.equal(lit[0]!.t[0], left![0]);
  assert.equal(KIT.townAt([forest, uccle, ixelles], far, frame, lit[0]!.p[0], lit[0]!.p[1], left![0]), left![0]);
  assert.match(KIT.drawTab([], { tap: null, best: [], lit: -1, towns: [forest, uccle, ixelles], town: left![0] }, far, frame, [], null), /class="tbr on"/);
  assert.doesNotMatch(KIT.drawTab([], { tap: null, best: [], lit: -1, towns: [uccle], town: null }, far, frame, [], null), /hidden/, 'the count alone');
  // Here: a town whose name is in the free part of the frame, or whose outline holds its middle.
  const free: Keep = { x0: -170, y0: -100, x1: 170, y1: 280 };
  assert.deepEqual(KIT.townsHere([forest, uccle, ixelles], { lat: 50.795, lon: 4.36, z: 13 }, free).map((x) => x[0]), ['1180'], 'Uccle\'s name in view; Forest\'s and Ixelles\' out of it');
  assert.deepEqual(KIT.townsHere([forest, uccle, ixelles], { lat: 50.81, lon: 4.35, z: 12 }, free).map((x) => x[0]), ['1180', '1050', '1190'], 'further out, all three: the most homes first');
  const deep = { lat: 50.775, lon: 4.375, z: 17 };
  assert.ok(!KIT.townMarks([uccle], deep, frame).length, 'its name far out of the frame');
  assert.deepEqual(KIT.townsHere([forest, uccle, ixelles], deep, free).map((x) => x[0]), ['1180'], 'and its outline round the middle of the map');
});

test('the best in view has no room for the dot of an unread home, so it shows none: it stood on the list’s title', () => {
  assert.match(MAP_CSS, /\.tm-rows \.udot\{display:none\}/);
});
