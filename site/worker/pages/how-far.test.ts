// A home's distances: the first place's km under the price, "How far, in a straight line" a row a place, the map's numbered lines to at most two public places,
// a place moved since the verdict, no places yet, and a pin far from its ad's postcode. School is made up, and
// moved (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, HOUR, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, INPUT, seedPlaces, session, spokenText, T0, type Made } from '../lib/testdb.ts';
import { CENTRE, SCHOOL, STATION, STATION4, WORK } from '../lib/places-fixture.ts';
import { kmTo, pointWords, spoken, type Place } from '../lib/places.ts';
import { TOWN_AT } from '../map/towns.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { PLACE_SCRIPT } from '../map/place-client.ts';

type Env = Made['env'];
const NOV_9 = Date.UTC(2026, 10, 9, 10);
const NOV_20 = Date.UTC(2026, 10, 20, 10);
/** A point `km` from School: 210 m east of its meridian (so no page writes School's own coordinates), the rest north. */
const fromSchool = (km: number, school: Place = SCHOOL) => {
  const [s] = school.points;
  const east = 0.003, dx = east * 111.19492664455873 * Math.cos((s!.lat * Math.PI) / 180);
  return { lat: s!.lat + Math.sqrt(km * km - dx * dx) / 111.19492664455873, lon: s!.lon + east };
};
/** School where Lena moved it: to where Work is. */
const MOVED: Place = { ...SCHOOL, points: WORK.points, movedIn: 2 };

/** A home of Mom & Dad's (or, with `hunt`, the owner's): for sale in 2800, a house, judged Maybe 71 on 9 Nov unless `judged` is false. */
function home(made: Made, id: string, at: { lat: number; lon: number } | null, o: { postcode?: string; judged?: boolean; hunt?: string; places?: string } = {}) {
  add(made.raw, 'properties', { id, postcode: o.postcode ?? '2800', street: 'Modelsesteenweg', number: '15', price: 329_000, bedrooms: 3, type: 'house', status: 'for_sale',
    lat: at?.lat ?? null, lon: at?.lon ?? null, first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  if (o.judged === false) return;
  add(made.raw, 'verdicts', { id: `${id}:r_m:assess:${o.hunt ?? MOMS}`, hunt_id: o.hunt ?? MOMS, property_id: id, run_id: 'r_m', at: NOV_9, stage: 'assess',
    tier: 'maybe', score: 71, why: 'A solid terraced house.', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test', places: o.places ?? null });
}

async function world(places: Place[], ...homes: Array<[string, { lat: number; lon: number } | null, Parameters<typeof home>[3]?]>): Promise<Made> {
  const made = await twoHunts();
  for (const [id, at, o] of homes) home(made, id, at, o);
  await seedPlaces(made.env, MOMS, places);
  return made;
}

async function get(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
const said = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
/** How far's section, and its rows. */
const howFar = (html: string) => /<section class="hf"[^]*?<\/section>/.exec(html)?.[0] ?? '';
const rows = (html: string) => [...howFar(html).matchAll(/<li[^>]*>[^]*?<\/li>/g)].map((m) => m[0]);
/** What VoiceOver on an iPhone stops on in `html`: one sentence hidden from sight and nothing
 *  else, its words on screen hidden from it; null when it would stop more than once. A hidden span is laid out apart, so
 *  an iPhone reads it apart from the words around it. */
const oneStop = (html: string): string | null => {
  const vh = [...html.matchAll(/<span class="vh">([^<]*)<\/span>/g)];
  return vh.length === 1 && spokenText(html.replace(vh[0]![0], '')) === '' ? spokenText(vh[0]![0]) : null;
};
/** The figure's "Where it is", its right-hand side. */
const whereItIs = (html: string) => /<p class="l"><span>Where it is<\/span><b>([^]*?)<\/b><\/p>/.exec(html)?.[1] ?? '';

test('a home of Mom\'s says the first place\'s km under the price', async () => {
  const { env } = await world([SCHOOL, STATION4], ['p_near', fromSchool(1.8)]);
  const page = await get(env, MOM, '/p/p_near');
  const near = /<p class="near">[^]*?<\/p>/.exec(page)![0];
  assert.match(near, /<span aria-hidden="true"><b>1,8 km<\/b> from School, in a straight line\.<\/span>/, 'as the site writes a km, on screen');
  assert.equal(oneStop(near), '1.8 km from School, in a straight line.', 'and one stop for a screen reader');
});

test('How far is a list to Safari, each row one stop, and a limit\'s tenth is said with a point', async () => {
  // List-style none makes WebKit drop the list; each part of a row was a stop of its
  // own, a lone "." the last; "within its 4,5 km" was read as written.
  const { env } = await world([{ ...SCHOOL, limitKm: 4.5 }, STATION4], ['p_near', fromSchool(1.8)]);
  const page = await get(env, MOM, '/p/p_near');
  assert.match(howFar(page), /<ol role="list">/);
  const [school, station] = rows(page);
  assert.equal(oneStop(school!), '1st, School, 1.8 km, within its 4.5 km.');
  assert.match(school!, /<span class="lw" aria-hidden="true">within its 4,5 km<\/span>/, 'on screen as the site writes it, each part a grid cell hidden from a screen reader');
  assert.equal(oneStop(station!), '2nd, Station, 1.5 km, Mechelen station, within its 4 km.');
});

test('How far lists every place in order, each spoken the English way', async () => {
  const { env } = await world([SCHOOL, STATION4, CENTRE], ['p_near', fromSchool(1.8)], ['p_ghent', { lat: 51.0538, lon: 3.725 }, { judged: false }]);
  const page = await get(env, MOM, '/p/p_near');
  assert.match(howFar(page), /<h2 id="hf-p_near">How far, in a straight line<\/h2>/);
  const [school, station, centre] = rows(page);
  assert.equal(oneStop(school!), '1st, School, 1.8 km, within its 3 km.');
  const toMechelen = kmTo(STATION4, fromSchool(1.8).lat, fromSchool(1.8).lon).km;
  assert.equal(oneStop(station!), `2nd, Station, ${spoken(toMechelen, 'km')}, Mechelen station, within its 4 km.`, 'a place of several names the nearest');
  assert.equal(oneStop(centre!), '3rd, Centre, 0.3 km, Mechelen’s Grote Markt; no limit.');
  assert.match(school!, /<span class="k" aria-hidden="true">1,8 km<\/span>/, 'the km as the site writes it, on screen');
  assert.ok(said(howFar(page)).includes('By road it is farther.'));
  const far = rows(await get(env, MOM, '/p/p_ghent'));
  const km = Math.round(kmTo(SCHOOL, 51.0538, 3.725).km);
  assert.match(far[0]!, /^<li class="far">/);
  assert.equal(oneStop(far[0]!), `1st, School, ${km} km, farther than its 3 km limit.`, 'whole km from 10 km');
  assert.match(far[0]!, new RegExp(`<span class="k" aria-hidden="true">${km} km</span>`));
});

test('a km by a limit is never written as the wrong side of it', async () => {
  // Whole km from 10 km would write 12,3 km as "12 km", past a 12 km limit: there, and only there, it keeps its tenth.
  const work = { ...SCHOOL, name: 'Work', limitKm: 12 };
  const { env } = await world([work], ['p_past', fromSchool(12.3, work)], ['p_far', fromSchool(14.2, work)]);
  const [past] = rows(await get(env, MOM, '/p/p_past'));
  assert.equal(oneStop(past!), '1st, Work, 12.3 km, farther than its 12 km limit.');
  assert.match(past!, /<span class="k" aria-hidden="true">12,3 km<\/span>/);
  const panel = /<p class="whyout">[^]*?<\/p>/.exec(await get(env, MOM, '/p/p_past'))![0];
  assert.ok(said(panel).includes('12,3 km from Work, farther than its 12 km limit.'), 'the panel\'s line too (inside.ts whyWords)');
  assert.equal(oneStop(panel), 'Not in your search: 12.3 km from Work, farther than its 12 km limit.', 'said with a point, in one stop');
  assert.equal(oneStop(rows(await get(env, MOM, '/p/p_far'))[0]!), '1st, Work, 14 km, farther than its 12 km limit.', 'well past it, whole km');
  // Unjudged, the sentence where the verdict would be: the same.
  const near = { ...work, limitKm: 3 };
  const { env: unjudged } = await world([near], ['p_out', fromSchool(3.4, near), { judged: false }]);
  const sentence = /<p class="say soft">[^]*?<\/p>/.exec(await get(unjudged, MOM, '/p/p_out'))![0];
  assert.ok(said(sentence).includes('3,4 km from Work, farther than its 3 km limit. It is not in your search'));
  assert.equal(oneStop(sentence), '3.4 km from Work, farther than its 3 km limit. It is not in your search, so your judge didn’t look at it. You can still answer.');
});

test('the map draws lines to two public places at most, and never to a pinned one', async () => {
  const { env } = await world([SCHOOL, STATION4, CENTRE, { ...STATION, id: 'pl_others', name: 'Trains', added: 4 }], ['p_near', fromSchool(1.8)]);
  const page = await get(env, MOM, '/p/p_near');
  const svg = /<svg class="draw"[^]*?<\/svg>/.exec(page)![0];
  assert.deepEqual([...svg.matchAll(/<text[^>]*class="nt"[^>]*>(\d)<\/text>/g)].map((m) => m[1]), ['2', '3'], 'Station and Centre, by their numbers; Trains is the third public place');
  assert.match(page, /<p class="mapnote">Lines to 2, Station, and 3, Centre\. None to School: its spot is kept private, so no map draws it\.<\/p>/);
  const one = await world([SCHOOL], ['p_near', fromSchool(1.8)]);
  const alone = await get(one.env, MOM, '/p/p_near');
  assert.doesNotMatch(/<svg class="draw"[^]*?<\/svg>/.exec(alone)![0], /class="nt"/, 'School alone: no line');
  assert.match(alone, /<p class="mapnote">No line to School: its spot is kept private, so no map draws it\.<\/p>/);
});

test('the map is a group named by its first line, and only its drawing is hidden', async () => {
  // An iPhone neither stops on a group nor says its name, so the name is the map's
  // first line, hidden from sight, and names the group. Its lines and the places it never draws are its note's alone.
  const { env } = await world([SCHOOL, STATION4, CENTRE], ['p_near', fromSchool(1.8)]);
  const page = await get(env, MOM, '/p/p_near');
  const map = /<div class="map[^"]*" role="group" aria-roledescription="map" aria-labelledby="mn-p_near"[^>]*><span class="vh mname" id="mn-p_near">([^<]*)<\/span>/.exec(page);
  assert.ok(map, 'a group, named by its first child');
  assert.equal(map![1], 'Map of Modelsesteenweg 15, aerial photo');
  const config = JSON.parse(/data-map="([^"]*)"/.exec(page)![1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'")) as { aria: Record<string, string> };
  assert.equal(config.aria.aerial, map![1], 'the page\'s script names it again, from the same words, on every layer');
  assert.match(page, /<svg class="draw"[^>]*aria-hidden="true">/, 'its drawing hidden');
  assert.doesNotMatch(page, /aria-label="Map of/, 'named once');
  const open = await get(env, MOM, '/p/p_near/map');
  assert.match(open, /<div class="om-map map" role="group" aria-roledescription="map" aria-labelledby="omn-p_near"[^>]*><span class="vh mname" id="omn-p_near">Map of Modelsesteenweg 15, aerial photo<\/span>/,
    'the opened map too');
  assert.match(open, /<p class="mapnote"><span data-when="ways">Lines to 2, Station, and 3, Centre\. <\/span>None to School: [^<]*<\/p>/, 'its sheet says what its numbers are, while they are drawn');
  // The wider view, noise and flood draw no line, so the note keeps its lines for the script.
  const area = await get(env, MOM, '/p/p_near/map?place=area');
  assert.match(area, /<span class="vh mname" id="omn-p_near">Map of Modelsesteenweg 15, the wider area, with the other homes<\/span>/, 'nobody\'s "his" to Mom');
  assert.match(area, /<p class="mapnote"><template data-when="ways"><span>Lines to 2, Station, and 3, Centre\. <\/span><\/template>None to School: [^<]*<\/p>/);
  assert.match(PLACE_SCRIPT, /if \(w === 'ways'\) return !area && !noise && !flood;/, 'the script shows them again where it draws them');
  assert.match(PLACE_SCRIPT, /var named = root\.querySelector\('\.mname'\)/, 'and names the map by its first line');
  assert.doesNotMatch(PLACE_SCRIPT, /setAttribute\('aria-label', aria\)/);
});

test('Where it is says a station\'s km as How far does: a tenth under 10 km, whole from 10, never metres, with a point to a screen reader', async () => {
  // Not "570 m" beside a row of "0,6 km", "49,2 km" beside "49 km", and "1,6" read as written.
  const ghent = { lat: 51.0538, lon: 3.725 };
  const mechelen = STATION4.points.find((p) => p.name === 'Mechelen')!;
  const { env } = await world([SCHOOL, STATION4], ['p_by', { lat: mechelen.lat + 0.0051, lon: mechelen.lon }], ['p_ghent', ghent, { judged: false }]);
  const by = whereItIs(await get(env, MOM, '/p/p_by'));
  assert.match(by, /<span aria-hidden="true">0,6 km from Mechelen station<\/span>/);
  assert.equal(oneStop(by), '0.6 km from Mechelen station');
  const page = await get(env, MOM, '/p/p_ghent');
  const toNearest = kmTo(STATION4, ghent.lat, ghent.lon);
  assert.equal(whereItIs(page), `${Math.round(toNearest.km)} km from ${pointWords(toNearest.nearest)}`, 'whole from 10 km, the same on screen and spoken');
  assert.match(rows(page)[1]!, new RegExp(`<span class="k" aria-hidden="true">${Math.round(toNearest.km)} km</span>`), 'as its row says');
});

test('a member\'s map views are the same wherever School is pinned', async () => {
  const views = async (school: Place) => {
    const { env } = await world([school, STATION4], ['p_near', fromSchool(1.8)], ['p_also', fromSchool(1.2)]);
    const pages = [await get(env, MOM, '/p/p_near'), await get(env, MOM, '/p/p_near/map?place=area'), await get(env, MOM, '/compare?a=p_near&b=p_also')];
    for (const html of pages) for (const at of ['51.0146', '4.4745', '51.0172', '4.4834']) assert.ok(!html.includes(at), `${at} is in a page`);
    return pages.map((html) => [...html.matchAll(/data-map="[^"]*"|src="\/tiles\/[^"]*"|<svg class="draw"[^]*?<\/svg>/g)].map((m) => m[0]));
  };
  const here = await views(SCHOOL);
  assert.ok(here.every((parts) => parts.length > 2), 'every view has its map, its tiles and its drawing');
  assert.deepEqual(await views({ ...SCHOOL, points: WORK.points }), here);
});

test('a place moved after the verdict says what the judge read', async () => {
  const made = await world([MOVED, STATION4], ['p_moved', fromSchool(2.1, MOVED), { places: JSON.stringify([{ id: SCHOOL.id, km: 1.8 }, { id: STATION4.id, km: null }]) }]);
  add(made.raw, 'place_changes', { hunt_id: MOMS, version: 2, by: OWNER, at: NOV_20, what: JSON.stringify([{ kind: 'moved', place: SCHOOL.id }]), left_search: 0, came_in: 0 });
  const line = 'Lena changed where School is on the map, on 20 Nov. Your judge read 1,8 km; it is now 2,1 km.';
  const before = await get(made.env, MOM, '/p/p_moved');
  const moved = (html: string) => /<p class="moved">[^]*?<\/p>/.exec(html)![0];
  assert.match(moved(before), new RegExp(`<span aria-hidden="true">${line.replace(/\./g, '\\.')}</span>`), 'on screen as the site writes a km');
  assert.equal(oneStop(moved(before)), 'Lena changed where School is on the map, on 20 Nov. Your judge read 1.8 km; it is now 2.1 km.', 'and said with points, in one stop');
  assert.doesNotMatch(before, /Your answer stays/, 'nobody answered');
  add(made.raw, 'reactions', { hunt_id: MOMS, person_id: MOM, property_id: 'p_moved', verdict_id: `p_moved:r_m:assess:${MOMS}`, at: NOV_20 + HOUR, thumb: -1 });
  const answered = moved(await get(made.env, MOM, '/p/p_moved'));
  assert.ok(said(answered).includes(`${line} Your answer stays.`), 'Mom answered');
  assert.match(oneStop(answered) ?? '', /it is now 2\.1 km\. Your answer stays\.$/);
  // A change row that isn't one says nothing; nor does a verdict that read no places.
  made.raw.prepare(`UPDATE place_changes SET what = '{not json'`).run();
  assert.doesNotMatch(await get(made.env, MOM, '/p/p_moved'), /class="moved"/);
});

test('no places yet: one sentence, no km', async () => {
  const { env } = await world([], ['p_near', fromSchool(1.8)]);
  const page = await get(env, MOM, '/p/p_near');
  assert.ok(said(howFar(page)).includes('No places yet, so no distances. Ask Lena to add the places that matter to you, like the school or a station.'));
  assert.doesNotMatch(page, /class="near"/);
  assert.deepEqual(rows(page), []);
});

test('a pin 56 km from its ad\'s postcode says its location may be wrong', async () => {
  const ghent = { lat: 51.0538, lon: 3.725 };
  const { env } = await world([SCHOOL], ['p_ghent', ghent, { postcode: '2812', judged: false }], ['p_near', fromSchool(1.8), { postcode: '2800' }]);
  const town = TOWN_AT['2812']!.at;
  const km = Math.round(kmTo({ ...SCHOOL, points: [{ name: null, lat: town[0], lon: town[1] }] }, ghent.lat, ghent.lon).km);
  const page = await get(env, MOM, '/p/p_ghent');
  assert.ok(said(page).includes(`The ad says 2812 Muizen, but puts the home ${km} km from there: its location may be wrong.`));
  // Said where the line under the price goes, before any answer, and once (such a home has no
  // line under the price).
  assert.equal(page.split('its location may be wrong').length, 2, 'once');
  assert.ok(page.indexOf('<p class="odd">') < page.indexOf('<section class="v"'), 'above the verdict and the answers');
  assert.doesNotMatch(page, /<p class="near">/, 'in place of the line under the price');
  assert.doesNotMatch(howFar(page), /may be wrong/);
  assert.doesNotMatch(await get(env, MOM, '/p/p_near'), /its location may be wrong/, 'a pin in its own town');
});

test('a street is Dutch to a screen reader', async () => {
  const { env } = await world([SCHOOL], ['p_near', fromSchool(1.8)]);
  assert.match(await get(env, MOM, '/p/p_near'), /<h1 lang="nl">Modelsesteenweg 15<\/h1>/);
});
