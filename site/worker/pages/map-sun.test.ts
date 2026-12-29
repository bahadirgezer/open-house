// The map's other side, the sun: the page as it is without script, one home's rooms and walls, the
// dots of all of them, and the files its drawing comes in. The drawing itself is tried in a browser; its sums are ground-kit.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { browse, post, postAsIs, seedHunt, seedPerson, session, spokenText, testDb } from '../lib/testdb.ts';
import { FX, GARDEN, homeRead, KEY, rowOf, SIDE, sidesRead, STREET } from '../lib/sun-fixture.ts';
import { K, keyOf } from '../lib/sun.ts';
import { LOADER, scriptFile } from '../lib/scripts.ts';
import { SUN_SCRIPT } from '../lib/sun-client.ts';
import { itsSun } from '../lib/sun-map.ts';
import { COVERS } from '../map/cover.ts';
import { lambertKit } from '../map/lambert.ts';
import { placeKit, type Spot } from '../map/place-kit.ts';
import { MAP_SUN } from '../map/sun-tab.ts';
import { WORK_PATH, WORKER } from '../map/ground-work.ts';
import { openingAt, sunAsked, sunWords } from './map-sun.ts';

const NOW = Date.now();
const KEYS = FX.row.sides.map(keyOf), [NE, SE, NW] = [KEYS[SIDE]!, KEYS[GARDEN]!, KEYS[STREET]!];

/** Voorbeeldstraat 12: p_g, whose sun the run worked out, p_h beside it, whose sun nobody knows, and p_u over p_g at the same address. */
async function made() {
  const m = testDb({ anywhere: true });
  const add = (id: string, number: string, box: string | null, key: string | null, lat: number | null, lon: number | null) => m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, status, address_key, first_seen, last_seen, lat, lon, bedrooms, price)
    VALUES (?, '2800', 'Voorbeeldstraat', ?, ?, 'apartment', 'for_sale', ?, 1, ?, ?, ?, 2, 300000)`).run(id, number, box, key, NOW, lat, lon);
  add('p_g', '12', '101', KEY, FX.row.lat, FX.row.lon);
  add('p_h', '14', null, '2800|voorbeeldstraat|14|', 51.0400, 4.4703);
  assert.equal((await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 })).status, 200);
  const send = async (rows: unknown[], more: object = {}) => { const r = await postAsIs(m.env, '/api/sun', { contract: 2, run: 'r_1', rows, ...more }); assert.equal(r.status, 200, await r.clone().text()); };
  const cookie = await session(m.env);
  const see = async (path: string, headers: Record<string, string> = {}) => browse(m.env, path, { headers: { cookie, ...headers } });
  const html = async (path: string) => { const r = await see(path); assert.equal(r.status, 200, path); return r.text(); };
  const tap = async (body: Record<string, string>, id = 'p_g') => assert.equal((await browse(m.env, `/p/${id}/sides`, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual', headers: { cookie, 'x-live': '1' } })).status, 200);
  return { ...m, add, send, cookie, see, html, tap };
}
const NEAR = `zoom=18&at=${FX.row.lat},${FX.row.lon}`, ROW = rowOf(NOW - 60_000);
const bare = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
const sheetOf = (html: string) => /<div class="ms" role="group"[\s\S]*?<\/div><\/section>/.exec(bare(html))?.[0] ?? '';
const words = (html: string) => spokenText(html).replace(/\s+/g, ' ').trim();
const cfgOf = (html: string) => JSON.parse(/<script type="application\/json" class="ms-cfg">([^<]*)<\/script>/.exec(html)![1]!);
/** Each home's dot on the flat map: [its tap, what it says]. */
const dotsOn = (html: string) => [...bare(html).matchAll(/<a href="[^"]*[?&;]tap=(p_\w+)[^"]*"[^>]*>((?:<path [^>]*\/>)+)<\/a>/g)].map((m) => [m[1], Number(/class="sp p(\d)"/.exec(m[2]!)![1])]);

test('the address of the sun: a moment, how the map is turned, a room, layers; what it does not say well is now', () => {
  const ask = (q: string) => sunAsked(new URLSearchParams(q), Date.UTC(2026, 11, 24, 0, 30));
  assert.equal(ask('zoom=13'), null, 'the homes');
  assert.deepEqual(ask('sun=172-2000&look=-20.5,52&room=terrace&lay=pna&back=1'), { day: 172, t: 20, now: false, look: [-20.5, 52], room: 'terrace', lay: 'anp', back: true });
  const now = ask('sun=now')!;
  assert.deepEqual([now.now, now.look, now.room, now.lay, now.back], [true, null, '', '', false]);
  assert.deepEqual(ask('sun=<b>&look=900,90&room=a b&lay=zz'), { ...now, look: [180, 65] }, 'nothing of it reaches the page');
  assert.deepEqual([now.day, now.t], openingAt(Date.UTC(2026, 11, 24, 0, 30)));
  assert.ok(K.sunAt(now.day, now.t, 50.9, 4.4)[1] > 0, 'at night it opens on an hour with sun');
  for (const q of ['sun=172-2000&look=-20.5,52&room=terrace&lay=anp&back=1', 'sun=now', 'sun=355-1230&lay=n']) assert.equal(new URLSearchParams(sunWords(ask(q))).toString(), new URLSearchParams(q).toString(), 'and it is written as it is read');
});

test('the sun map names the missing part of the address', async () => {
  const { raw, see } = await made();
  for (const [street, number, missing] of [['Teststraat', null, 'house number'], [null, null, 'street'], [null, '7', 'street']] as const) {
    raw.prepare(`UPDATE properties SET street = ?, number = ?, address_key = NULL WHERE id = 'p_h'`).run(street, number);
    const home = await (await see('/all/map/sun?id=p_h')).json();
    assert.equal(home.why, `No hours of sun: the ad gives no ${missing}, so its building is not known.`);
  }
  raw.exec(`UPDATE properties SET street = 'Teststraat', number = NULL WHERE id = 'p_h';
    INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
    VALUES ('site-a:1', 'p_h', 'site-a', '1', 'https://portal.test/1', '{"street":null}', 'h', 'h', 1, 1)`);
  assert.match((await (await see('/all/map/sun?id=p_h')).json()).why, /the ad gives no street/);
});

test('the map tab in the sun, without script: each home’s dot yellow or grey, the sheet, and every step of it a link', async () => {
  const { html, send } = await made();
  await send([ROW]);
  const page = await html(`/all/map?${NEAR}&sun=172-1330`), sheet = sheetOf(page);
  assert.match(page, /<div class="tm insun">/);
  assert.deepEqual(dotsOn(page).sort(), [['p_g', 4], ['p_h', 0]], 'sun on a side of one, nothing known of the other');
  assert.deepEqual(dotsOn(await html(`/all/map?${NEAR}&sun=355-0700`)).sort(), [['p_g', 3], ['p_h', 0]], 'before sunrise, none has sun');
  assert.match(words(sheet), /Sun in 1 of 1 home 1 more not known yet 21 Jun 13:30 Living room One of its sides Not known/);
  const steps = [...sheet.matchAll(/<a href="([^"]+)">(A month back|A month on|An hour back|An hour on)</g)].map((m) => [m[2], new URLSearchParams(m[1]!.replace(/&amp;/g, '&').split('?')[1]).get('sun')]);
  assert.deepEqual(steps, [['A month back', '142-1330'], ['A month on', '202-1330'], ['An hour back', '172-1230'], ['An hour on', '172-1430']]);
  assert.deepEqual([...sheet.matchAll(/sun=(\d+-\d+)" data-moment/g)].map((m) => m[1]), ['355-1230', '274-1800', '172-2000']);
  assert.match(bare(page), /<a href="\/all\/map\?zoom=18&amp;at=[^"]*">Homes<\/a> <a href="[^"]*sun=now" class="on" aria-current="true">Sun<\/a>/);
  assert.match(page, /@media \(scripting:enabled\)\{\.ms-steps\{animation:ms-late 0s 4s both\}\}/, 'and where a script should come and does not, after a while');
  assert.equal((page.match(/id="said"/g) ?? []).length, 1);
  assert.equal((page.match(/<script(?! type="application\/json")/g) ?? []).length, 1, 'still one script in the page');
});

test('many dots at once are five lines of points, not a link each; few are links, and the one that is picked stands over them', () => {
  const KIT = placeKit(COVERS), view = { lat: 50.85, lon: 4.36, z: 13 }, cover = { w: 1200, h: 900 }, st = (sun: (s: Spot) => number, tap: string | null = null) => ({ tap, best: [], lit: -1, towns: [], town: null, sun });
  const spots = (n: number) => Array.from({ length: n }, (_, i) => [`p_${i}`, 50.84 + (i % 40) / 2000, 4.34 + Math.floor(i / 40) / 1000, 0, 'm', []] as unknown as Spot), tone = (s: Spot) => Number(s[0].slice(2)) % 5;
  const draw = (n: number, tap: string | null = null) => KIT.drawTab(spots(n), st(tone, tap), view, cover, [], (id) => `/m?tap=${id}`), many = draw(400), few = draw(100);
  assert.deepEqual([(many.match(/<a /g) ?? []).length, (few.match(/<a /g) ?? []).length], [0, 100]);
  assert.deepEqual([...many.matchAll(/class="sp p(\d)"/g)].map((m) => Number(m[1])), [0, 3, 1, 4, 2], 'what is not known lies under what is, and the sun over all');
  assert.equal((many.match(/M-?[\d.]+ -?[\d.]+h0/g) ?? []).length, 80 * (2 + 3 + 2 + 4 + 3), 'each dot its edge, its colour, a ring its hole, a yellow one its line');
  assert.ok(many.length < 400 * 60, `${many.length} characters`);
  assert.match(draw(400, 'p_7'), /<circle [^>]*class="tsel"\/>$/, 'the picked one last');
});

test('a filter sent by a form, without script, comes back to the same sun, place and home', async () => {
  const { env, cookie } = await made();
  const to = async (q: string) => { const r = await browse(env, `/all/map?${q}`, { headers: { cookie }, redirect: 'manual' }); assert.equal(r.status, 303); return new URL(r.headers.get('location')!, 'https://x').searchParams; };
  const got = await to(`beds=2&min_price=&${NEAR}&tap=p_g&sun=172-1330&look=20,40&room=${SE}&lay=n`);
  assert.deepEqual(Object.fromEntries(got), { beds: '2', zoom: '18', at: '51.040012,4.470046', tap: 'p_g', sun: '172-1330', look: '20,40', room: SE, lay: 'n' });
  assert.deepEqual([...(await to(`beds=2&min_price=&${NEAR}`)).keys()], ['beds', 'zoom', 'at'], 'beside the homes the view stays too');
  assert.deepEqual([...(await to('beds=2&min_price=')).keys()], ['beds']);
  assert.deepEqual(Object.fromEntries(await to(`beds=2&min_price=&${NEAR}&tap=<b>&sun=<b>&room=<b>`)), { beds: '2', zoom: '18', at: '51.040012,4.470046', sun: 'now' }, 'and nothing that says nothing');
});

test('two homes in one building are each other’s next, the same spot or not', async () => {
  const { html, send, add } = await made(), next = (h: string) => /data-next="(p_\w+)">([^<]+)</.exec(sheetOf(h))?.slice(1);
  await send([ROW]);
  assert.equal(next(await html(`/all/map?${NEAR}&sun=172-1330&tap=p_g`)), undefined, 'alone in it');
  // A box whose own point the register puts some metres off, inside the same walls.
  const ring = (FX.plan.home[0] as number[]), mid = [0, 1].map((k) => ring.filter((_, i) => i % 2 === k).reduce((a, b) => a + b, 0) / (ring.length / 2) / 10), [lat, lon] = lambertKit().toWgs(FX.row.x + mid[0]! + 0.5, FX.row.y + mid[1]! + 0.5);
  add('p_i', '12', '301', '2800|voorbeeldstraat|12|301', lat, lon);
  assert.deepEqual(next(await html(`/all/map?${NEAR}&sun=172-1330&tap=p_g`)), ['p_i', 'Next of 2']);
});

test('every filter keeps the sun as it is, and the way back to the homes drops it', async () => {
  const { html, send } = await made();
  await send([ROW]);
  const page = bare(await html(`/all/map?${NEAR}&sun=172-1330&look=20,40&lay=n&tap=p_g&room=${SE}&back=1`));
  const form = /<form class="panel sheet"[\s\S]*?<\/form>/.exec(page)![0], hidden = Object.fromEntries([...form.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(hidden, { zoom: '18', at: '51.040012,4.470046', tap: 'p_g', sun: '172-1330', look: '20,40', room: SE, lay: 'n' });
  const homes = new URLSearchParams(/<a href="\/all\/map\?([^"]*)">Homes<\/a>/.exec(page)![1]!.replace(/&amp;/g, '&'));
  assert.deepEqual([...homes.keys()], ['zoom', 'at', 'tap'], 'the view and the home, no more');
  const before = bare(await html(`/all/map?${NEAR}&tap=p_g`));
  assert.match(before, /<div class="tm carded">/);
  assert.match(before, /<a href="\/all\/map\?zoom=18[^"]*tap=p_g[^"]*sun=now">Sun<\/a>/, 'and there from the homes');
  assert.match(before, /data-sun-of="p_g" href="\/all\/map\?last=1&amp;zoom=18\.5&amp;at=51\.04001\d%2C4\.47004\d&amp;tap=p_g&amp;sun=now">Its sun</, 'or close by, from its card');
});

test('one home: whose sun it is, its rooms, its walls in the drawing’s metres; and the same for the page’s script', async () => {
  const { html, see, send, tap } = await made();
  // Its back wall in two pieces, as one with a bend is: a side may be more than one wall.
  const [ax, ay, bx, by, floor] = ROW.sides[GARDEN]!.walls[0] as [number, number, number, number, number], [mx, my] = [Math.round((ax + bx) / 2), Math.round((ay + by) / 2)];
  const BENT = { ...ROW, sides: ROW.sides.map((side, n) => (n === GARDEN ? { ...side, walls: [[ax, ay, mx, my, floor], [mx, my, bx, by, floor]] } : side)) };
  await send([BENT]);
  const at = `/all/map?${NEAR}&sun=172-1330&tap=p_g`, first = await html(at), cfg = cfgOf(first);
  assert.match(words(sheetOf(first)), /Voorbeeldstraat 12 bus 101 South-east side: sun until 15:00 21 Jun 13:30 Any side South-east North-west North-east Set its rooms/, 'any side of it, then each, the most open one before the rest');
  assert.match(words(sheetOf(await html(`/all/map?${NEAR}&sun=172-1900&tap=p_g`))), /Voorbeeldstraat 12 bus 101 North-west side: sun until/, 'in the evening it names the side the sun is on then');
  assert.match(sheetOf(first), /data-room="0" aria-pressed="true">Any side</, 'and it is of any side of the home still: no side was chosen for him');
  assert.match(sheetOf(first), /<div class="ms-rooms lit">/);
  assert.match(sheetOf(await html(`/all/map?${NEAR}&sun=172-2200&tap=p_g`)), /<div class="ms-rooms">/, 'the square is yellow in the sun alone');
  assert.deepEqual([cfg.home.no, cfg.home.rooms.map((r: any) => [r.key, !!r.side, r.sides])], ['12 bus 101', [['any', false, [1, 2, 3]], ...[SE, NW, NE].map((k) => [k, true, undefined])]]);
  assert.deepEqual(cfg.home.rooms[0].walls.length, cfg.home.rooms.slice(1).reduce((n: number, r: any) => n + r.walls.length, 0), 'all its walls');
  assert.match(sheetOf(first), /<a class="ms-ask" href="\/p\/p_g\/rooms">/);
  assert.equal(cfg.home.known, false);
  for (const [room, side] of [['living', SE], ['terrace', SE], ['bedroom', NW], ['kitchen', NE]] as const) await tap({ room, side, on: '1' });
  const page = await html(`${at}&room=bedroom`), home = cfgOf(page).home;
  assert.match(words(sheetOf(page)), /Voorbeeldstraat 12 bus 101 .*Living room Kitchen Terrace Bedroom/);
  assert.match(sheetOf(page), /room=bedroom" data-room="3" aria-pressed="true">Bedroom</);
  assert.deepEqual([home.known, home.ask, home.rooms.map((r: any) => r.key)], [true, ['/p/p_g/rooms', 'Change', 'its rooms'], ['living', 'kitchen', 'terrace', 'bedroom']]);
  assert.deepEqual([home.x, home.y, home.ring.length], [157104.13, 192209.29, 4], 'its point in Belgium’s metres, its outline from there');
  const [living] = home.rooms, wall = living.walls[0], out = [Math.sin((130 * Math.PI) / 180), Math.cos((130 * Math.PI) / 180)];
  assert.deepEqual([living.sky.length, living.walls.length, wall.slice(4, 6)], [133, 2, [3.15, 5.7]], 'on the first floor, by its box number');
  await send([{ ...BENT, plan: { ...ROW.plan, storey: 270 } }]);
  assert.deepEqual(cfgOf(await html(`${at}&room=bedroom`)).home.rooms[0].walls[0].slice(4, 6), [2.85, 5.1], 'as high as the floors of its building are');
  await send([BENT]);
  for (const w of living.walls) {
    assert.ok(w[6] * out[0]! + w[7] * out[1]! > 0.9, 'looking out');
    assert.ok(Math.abs((w[2] - w[0]) * w[6] + (w[3] - w[1]) * w[7]) < 0.1, 'square on the wall');
  }
  const one = await see('/all/map/sun?id=p_g');
  assert.deepEqual([one.status, one.headers.get('content-type'), one.headers.get('cache-control')], [200, 'application/json; charset=utf-8', 'no-store']);
  assert.deepEqual(await one.json(), home, 'the very same');
  assert.equal((await see('/all/map/sun?id=p_none')).status, 404);
  assert.equal((await see('/all/map/sun?id=<b>')).status, 400);
  assert.match(words(sheetOf(await html(`/all/map?${NEAR}&sun=now&tap=p_h`))), /^Voorbeeldstraat 14 Not worked out yet\. It comes by itself, within a day\./, 'why there is none');
  assert.match(sheetOf(await html(`/all/map?${NEAR}&sun=now&tap=p_none`)), /<span class="ms-name"><b>(Sun in|2 homes)/, 'one that is no home: those in view');
});

test('a home whose rooms were read shows those it really has, and an address of before still finds the living room', async () => {
  const { raw, env, html, send, tap } = await made(), at = `/all/map?${NEAR}&sun=172-1330&tap=p_g`;
  await send([ROW]);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES ('site-a:1', 'p_g', 'site-a', '1', 'https://x.test', ?, 'h', 'h', 1, 1)`)
    .run(JSON.stringify({ photos: [1, 2, 3, 4, 5, 6].map((n) => `https://img.test/1/${n}.jpg`) }));
  for (const [path, row] of [['readings', homeRead(NOW - 20)], ['rooms', sidesRead(NOW - 10, NOW - 20)]] as const) { const r = await postAsIs(env, `/api/${path}`, { contract: 2, run: 'r_1', rows: [row] }); assert.equal(r.status, 200, await r.clone().text()); }
  const rooms = async (more = '') => { const page = await html(`${at}${more}`); return [cfgOf(page).home.rooms.map((r: any) => [r.key, r.name]), / data-room="(\d)" aria-pressed="true">/.exec(sheetOf(page))![1]]; };
  // The terrace is on the side the living room is on, as far as its photos tell: from where one sits its sky is another, so it stands by itself.
  assert.deepEqual(await rooms(), [[['r1', 'Living room and kitchen'], ['r5', 'Terrace (probably)'], ['r2', 'Bedroom 1']], '0']);
  for (const [room, n] of [['living', '0'], ['kitchen', '0'], ['bedroom', '2'], ['r2', '2'], ['garden', '0']] as const) assert.deepEqual((await rooms(`&room=${room}`))[1], n, room);
  await tap({ room: 'terrace', side: SE, on: '1' });                    // said by a person, it is on it
  assert.deepEqual((await rooms('&room=terrace')), [[['r1', 'Living room and kitchen'], ['r5', 'Terrace'], ['r2', 'Bedroom 1']], '1']);
});

test('from a home’s page: the way there, the moment of its little calendar, and the way back', async () => {
  const { html, send, tap } = await made();
  await send([ROW]);
  const part = (h: string) => /<section class="sun"[\s\S]*?<\/section>/.exec(h)![0];
  const link = (h: string) => /<a class="btn line s-map" href="([^"]+)">Open the sun map<\/a>/.exec(part(h))![1]!.replace(/&amp;/g, '&');
  assert.equal(link(await html('/p/p_g')), itsSun('p_g', FX.row.lat, FX.row.lon, undefined, { back: '1' }), 'while its rooms are asked about too');
  await tap({ room: 'living', side: SE, on: '1' });
  await tap({ room: 'terrace', side: NE, on: '1' });
  const home = await html('/p/p_g'), year = JSON.parse(/data-year="([^"]+)"/.exec(part(home))![1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  assert.deepEqual(year.rooms.map((r: any) => r.room), ['living', 'terrace'], 'the calendar says whose sun, for the link');
  const there = await html(link(home).replace('last=1&', ''));
  assert.match(there, /<div class="tm insun from">/);
  assert.match(bare(there), /<div class="ms-bar"><a class="back ms-back" href="\/p\/p_g">[\s\S]*?Voorbeeldstraat 12 bus 101<\/a>/);
  assert.match(sheetOf(there), /<div class="ms-who"><span class="ms-ln"><span class="ms-name"><b>Voorbeeldstraat<\/b> <b class="no">12 bus 101<\/b><\/span>/, 'one way back to it is enough');
  assert.doesNotMatch(bare(await html(`/all/map?${NEAR}&sun=now&tap=p_none&back=1`)), /ms-back/, 'no way back to a home there is not');
  const { env, raw } = await made();
  raw.prepare(`UPDATE properties SET lat = NULL, lon = NULL`).run();
  assert.doesNotMatch(await (await browse(env, '/p/p_g', { headers: { cookie: await session(env) } })).text(), /Open the sun map/, 'a home with no sun of its own leads nowhere');
});

test('someone in two hunts keeps the one they are in through every link of the sun', async () => {
  const { env, raw, send, tap } = await made(), [MOM, MOMS, HERS] = ['u_mom0000000', 'h_mom0000000', 'h_hers000000'];
  await send([ROW]);
  await tap({ room: 'living', side: SE, on: '1' });
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  seedHunt(raw, { id: HERS, name: 'Mom alone', members: [[MOM, true, 2]] });
  const cookie = await session(env, MOM), see = async (path: string) => (await browse(env, path, { headers: { cookie } })).text();
  for (const c of [MOMS, HERS]) {
    const page = await see(`/all/map?${NEAR}&sun=172-1330&tap=p_g&c=${c}`), links = [...sheetOf(page).matchAll(/href="([^"]+)"/g)].map((m) => m[1]!);
    assert.ok(links.length >= 9, String(links.length));
    for (const l of links) assert.match(l, new RegExp(`[?;]c=${c}(&|$)`), l);
    assert.equal(cfgOf(page).one, `/all/map/sun?c=${c}&id=`);
    assert.equal((JSON.parse(await see(`/all/map/sun?c=${c}&id=p_g`)) as { href: string }).href, `/p/p_g?c=${c}`);
    assert.match(await see(`/p/p_g?c=${c}`), new RegExp(`back=1&amp;c=${c}">Open the sun map<`));
  }
});

test('the dots: kept as one text, made anew by the run’s own writes alone; a touch follows it', async () => {
  const { env, raw, calls, see, send, tap, add } = await made();
  const ask = async (headers: Record<string, string> = {}) => { const from = calls(), r = await see('/all/map/sun', headers); return { status: r.status, tag: r.headers.get('etag')!, text: r.status === 200 ? await r.text() : null, calls: calls() - from }; };
  const kept = () => raw.prepare(`SELECT version, at FROM cached WHERE key = 'sun:dots'`).get() as { version: string; at: number };
  assert.equal((await ask()).text, '', 'before any run');
  await send([ROW]);
  const one = await ask(), line = one.text!;
  assert.match(line, /^p_g - \S{45}$/);
  assert.equal((await see('/all/map/sun')).headers.get('cache-control'), 'private, max-age=0, must-revalidate', 'a phone keeps it, and asks whether it still stands');
  const made1 = kept();
  assert.deepEqual([(await ask({ 'if-none-match': one.tag })).status, (await ask({ 'if-none-match': `W/${one.tag}` })).status], [304, 304], 'known already, weak or not');
  assert.equal((await ask({ 'if-none-match': '"other"' })).status, 200);
  raw.prepare(`UPDATE properties SET price = 1 WHERE id = 'p_h'`).run();
  await see('/all');
  assert.deepEqual([(await ask()).text, kept()], [line, made1], 'nothing else makes it anew');
  await tap({ room: 'living', side: SE, on: '1' });
  const two = await ask();
  assert.deepEqual([two.text!.split('\n').length, two.text!.split('\n')[0], kept()], [2, line, made1], 'a touch is a later line, and reads no other home');
  assert.match(two.text!.split('\n')[1]!, /^p_g \d+ \S{45}$/);
  assert.notEqual(two.tag, one.tag);
  add('p_u', '12', '201', '2800|voorbeeldstraat|12|201', FX.row.lat, FX.row.lon);
  await send([{ ...ROW, property_id: 'p_u', address_key: '2800|voorbeeldstraat|12|201' }]);
  const three = await ask();
  assert.deepEqual(three.text!.split('\n').map((l) => l.split(' ')[0]).sort(), ['p_g', 'p_g', 'p_u']);
  assert.notEqual(kept().version, made1.version, 'the run’s write moved its counter');
  assert.ok(three.calls <= 6 && two.calls <= 6, `${three.calls} calls`);
  assert.equal((await browse(env, '/all/map/sun', { headers: {}, redirect: 'manual' })).status === 200, false, 'only for who is signed in');
});

test('a run that writes nothing new, a score made anew, a touch taken back: each moves the counter when a dot may have changed', async () => {
  const { raw, send, tap } = await made(), n = () => (raw.prepare(`SELECT sun FROM data_version`).get() as { sun: number }).sun;
  const from = n();
  await send([ROW]);
  assert.ok(n() > from, 'a home worked out');
  const then = n();
  await tap({ room: 'living', side: SE, on: '1' });
  assert.equal(n(), then, 'a room set by hand follows the text');
  const at = (raw.prepare(`SELECT at FROM sun_set`).get() as { at: number }).at;
  await tap({ undo: String(at), at: 'living' });
  assert.equal(raw.prepare(`SELECT 1 FROM sun_set`).get(), undefined);
  assert.ok(n() > then, 'taken back to nothing set, there is no touch left to follow it');
});

test('its files: named by what is in them, whole, and asked for only by a page that shows the sun', async () => {
  const { html, see, env, send } = await made();
  await send([ROW]);
  for (const f of [SUN_SCRIPT, MAP_SUN, WORKER]) {
    assert.doesNotThrow(() => new Function(f.text), f.name);
    assert.doesNotMatch(f.text, /<\/script|\bimport\b *[({'"]|undefined\(|__name(?!=function|=\()\w/, f.name);
    const got = await see(f.path);
    assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('cache-control')], [200, 'text/javascript; charset=utf-8', 'private, max-age=31536000, immutable'], f.name);
    assert.equal(await got.text(), f.text);
    assert.notEqual((await browse(env, f.path, { headers: {}, redirect: 'manual' })).status, 200, 'only for who is signed in');
  }
  assert.equal(WORK_PATH, WORKER.path);
  assert.equal(cfgOf(await html(`/all/map?${NEAR}&sun=now`)).work, WORK_PATH);
  assert.equal((await scriptFile(MAP_SUN.path.replace(/-[a-z0-9]+\.js$/, '-0ldn4me0.js'))!.text()), MAP_SUN.text, 'an older name gets today’s');
  const policy = (await see('/all/map')).headers.get('content-security-policy')!;
  assert.match(policy, /worker-src 'self'/);
  assert.match(policy, /script-src 'nonce-[0-9a-f]+'(;|$)/, 'and no script but by its nonce');
});

test('the page’s script asks for a file once, when the page holds what it is for; the map’s that does not come opens the switch’s own link, or without a network leads back', async () => {
  const run = (has: string[], reached = true) => {
    const on: Record<string, Array<(e: any) => void>> = {}, added: any[] = [], location = { href: 'here' }, sent: string[] = [];
    const document = { currentScript: { nonce: 'n1' }, querySelector: (q: string) => (has.includes(q) ? {} : null), createElement: () => ({ remove() {} }), head: { append: (s: any) => added.push(s) }, addEventListener: (k: string, f: (e: any) => void) => (on[k] ??= []).push(f), dispatchEvent: (e: Event) => sent.push(e.type) };
    runInNewContext(LOADER, { document, location, Event, fetch: () => (reached ? Promise.resolve({}) : Promise.reject(new TypeError('Failed to fetch'))) });
    return { added, location, sent, say: (type: string, detail?: unknown) => on[type]!.forEach((f) => f({ type, detail })), src: () => added.map((s) => s.src) };
  };
  assert.deepEqual(run([]).src(), []);
  assert.deepEqual(run(['[data-sun]']).src(), [SUN_SCRIPT.path]);
  const has = [] as string[], page = run(has);
  has.push('.tm.insun');
  page.say('sunmap', '/all/map?sun=now');
  page.say('listed');
  page.say('sunmap', '/all/map?sun=now');
  assert.deepEqual([page.src(), page.added[0].nonce], [[MAP_SUN.path], 'n1'], 'once');
  page.added[0].onerror();
  await new Promise((r) => setTimeout(r));
  assert.deepEqual([page.location.href, page.sent], ['/all/map?sun=now', []]);
  page.say('sunmap', '/x');
  assert.equal(page.src().length, 2, 'and may be asked for again');
  const away = run(has, false);
  away.say('sunmap', '/x');
  away.added[0].onerror();
  await new Promise((r) => setTimeout(r));
  assert.deepEqual([away.location.href, away.sent], ['here', []], 'the page opened in the sun has no switch to go back by: its flat map and its steps stand');
});
