// A hunt's places, as its members read them: Settings'
// Places row, last under What you want, and the Places page it opens: who sets them, their order, the guidance's line
// about them, each place's limit and whether a map draws it; no map and no counts. The owner's row is Places and
// search, and opens The search. School is made up (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, DAD, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, seedHunt, seedPlaces, session, spokenText, T0, type Made } from '../lib/testdb.ts';
import { CENTRE, SCHOOL, STATION4 } from '../lib/places-fixture.ts';
import { placesWords } from '../numbers.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

type Env = Made['env'];
const get = async (env: Env, person: string, path: string) => browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } });
const html = async (env: Env, person: string, path: string) => {
  const res = await get(env, person, path);
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
const said = (page: string) => page.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, '\'').replace(/\s+/g, ' ');
/** The rows under What … want, in order: where each opens, its title, its state. */
const wantRows = (page: string) => {
  const group = /<div class="group"><h2>What [^<]*<\/h2>([^]*?)<\/div>\n/.exec(page)![1]!;
  return [...group.matchAll(/<a class="item" href="([^"]*)"><span class="txt">([^<]*)<small[^>]*>([^<]*)<\/small>/g)].map((m) => [m[1], m[2], m[3]]);
};
const GUIDANCE = 'A quiet street, please. Being close to the school matters most; a station nearby is a plus. No flats.';

test('placesWords says the places in order, each with its limit', () => {
  assert.equal(placesWords([SCHOOL, STATION4, CENTRE]), 'School within 3 km, then Station within 4 km, then Centre');
  // In the order of importance, as the lists put them: not the order they were added, which is the judges'.
  // Station was added first here, and School put before it.
  assert.equal(placesWords([{ ...SCHOOL, added: 2 }, { ...STATION4, added: 1 }]), 'School within 3 km, then Station within 4 km');
  assert.equal(placesWords([{ ...SCHOOL, limitKm: 4.5 }]), 'School within 4,5 km');
  assert.equal(placesWords([]), 'none yet');
});

test('the Places page says the places in the order the lists put them, not the order they were added', async () => {
  const { env } = await twoHunts();
  await seedPlaces(env, MOMS, [{ ...SCHOOL, added: 2 }, { ...STATION4, added: 1 }]);   // Station added first, School put first
  const page = await html(env, MOM, '/places');
  assert.match(said(page), /Your lists put School first, then Station\./);
  assert.deepEqual([...page.matchAll(/<h2 id="pl-\d">[^]*?<span class="vh">([^<]*)<\/span>([^<]*)<\/h2>/g)].map((m) => `${m[1]}${m[2]}`),
    ['1st, School', '2nd, Station']);
});

test('Settings says the places under The search, in order, for the owner and every member alike', async () => {
  const { env } = await twoHunts();
  const search = async (person: string) => /<a class="item" href="(\/search[^"]*)"><span class="txt">The search((?:<small[^>]*>[^<]*<\/small>)+)/.exec(await html(env, person, '/settings'))!;
  assert.match((await search(MOM))[2]!, /<small>Near no place yet<\/small>/);
  await seedPlaces(env, MOMS, [SCHOOL, STATION4, CENTRE]);
  for (const person of [MOM, DAD]) assert.match((await search(person))[2]!, /<small>Near School within 3 km, then Station within 4 km, then Centre<\/small>/, person);
  const owner = await search(OWNER);
  assert.equal(owner[1], `/search?c=${OWNER_HUNT}`);
  assert.match(owner[2]!, /<small>Near Station within 5 km, then Centre<\/small>/);
  assert.match(wantRows(await html(env, MOM, '/settings')).at(-1)![1]!, /^Teach it /, 'and no row of their own: they are one question');
});

test('the Places page: who sets them, the order, the guidance\'s line, each place, no map and no counts', async () => {
  const { env, raw } = await twoHunts();
  await seedPlaces(env, MOMS, [SCHOOL, STATION4, CENTRE]);
  add(raw, 'preferences', { hunt_id: MOMS, version: 40, at: T0, author: 'him', text: GUIDANCE, proposal_id: null });
  const page = await html(env, MOM, '/places');
  assert.match(page, /<h1 class="title">Places<\/h1><p class="who"><b>Lena sets these\. To change one, ask Lena\.<\/b><\/p>/, 'first, bold, at body size');
  const words = said(page);
  assert.ok(words.includes('Your lists put School first, then Station, then Centre.'));
  assert.doesNotMatch(words, /matters most on your lists/, 'the order is not the weight: the guidance is');
  assert.ok(words.includes('Your guidance says: “Being close to the school matters most; a station nearby is a plus.”'), 'its first sentence that names a place');
  assert.deepEqual([...page.matchAll(/<h2[^>]*>([^]*?)<\/h2>/g)].map((m) => spokenText(m[1]!)), ['1st, School', '2nd, Station', '3rd, Centre']);
  assert.ok(words.includes('Homes farther than 3 km from School are not in your search. Its spot is kept private: no map draws it.'));
  assert.ok(words.includes('Mechelen, Antwerp-Central or Antwerp-Berchem station, whichever is nearest. Homes farther than 4 km from them are not in your search. A home’s map draws a line to it.'));
  assert.ok(words.includes('Mechelen’s Grote Markt or Antwerp’s Grote Markt, whichever is nearer. No limit. A home’s map draws a line to it.'));
  assert.ok(words.includes('Distances are in a straight line; by road it is farther.'));
  assert.ok(words.includes('Only you, Dad and Lena see these places. The judges read their names and each home’s km to them.'));
  assert.doesNotMatch(page.replace(/<script[^]*?<\/script>/g, ''), /data-map=|<svg class="draw"|role="group" aria-roledescription="map"/, 'no map (the site\'s script carries the map kit on every page)');
  const own = page.slice(page.indexOf('<div class="page places">')).split('<script')[0]!;
  assert.doesNotMatch(said(own), /\d+ homes?\b/, 'no counts (the rail keeps its own)');
  for (const at of [SCHOOL.points[0]!.lat, SCHOOL.points[0]!.lon]) assert.ok(!page.includes(String(at)), `School's spot, ${at}, is on the page`);
  // A guidance that names none of the places has no line.
  add(raw, 'preferences', { hunt_id: MOMS, version: 41, at: T0 + 1, author: 'him', text: 'A garden. Three bedrooms.', proposal_id: null });
  assert.doesNotMatch(said(await html(env, MOM, '/places')), /Your guidance says/);
});

test('the Places page names the other members, and a third public place no map draws', async () => {
  const { env } = await twoHunts();
  const third = { ...STATION4, id: 'pl_trains', name: 'Trains', added: 4 };
  await seedPlaces(env, MOMS, [SCHOOL, STATION4, CENTRE, third]);
  const words = said(await html(env, DAD, '/places'));
  assert.ok(words.includes('Only you, Mom and Lena see these places.'));
  assert.ok(words.includes('Your lists put School first, then Station, then Centre, then Trains.'));
  assert.match(words, /4th, Trains .*Homes farther than 4 km from them are not in your search\. A home’s map draws lines to two places at most, so none to it\./, 'two at most');
});

test('no places yet', async () => {
  const { env } = await twoHunts();
  const page = await html(env, MOM, '/places');
  assert.ok(said(page).includes('No places yet. Lena sets them. Places are what your homes are measured to, like a school or a station. Once Lena adds them, each home shows how far it is from them, and your judge starts. Ask Lena to add the places that matter to you.'));
  assert.doesNotMatch(page, /<h2/);
});

test('anyone outside the hunt, a former member too, gets no such page; the owner is sent to The search', async () => {
  const { env, raw } = await twoHunts();
  await seedPlaces(env, MOMS, [SCHOOL, STATION4, CENTRE]);
  assert.equal((await get(env, MOM, `/places?c=${OWNER_HUNT}`)).status, 404, 'a hunt Mom isn\'t in');
  seedHunt(raw, { id: 'h_dadsonly00', name: 'Dad', members: [[DAD, true, 4]] });
  raw.prepare(`UPDATE members SET removed_at = ? WHERE hunt_id = ? AND person_id = ?`).run(T0, MOMS, DAD);
  assert.equal((await get(env, DAD, `/places?c=${MOMS}`)).status, 404, 'Dad, no longer in Mom & Dad\'s');
  const owner = await get(env, OWNER, `/places?c=${MOMS}`);
  assert.equal(owner.status, 303);
  assert.equal(owner.headers.get('location'), `/search?c=${MOMS}`);
});
