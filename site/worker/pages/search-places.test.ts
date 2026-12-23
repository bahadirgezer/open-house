// Places on The search, over HTTP: one Save from the page's script and one form a page without it; what a refusal says; what a member's page never holds; and Undo. School and Work
// are made up, in Mechelen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, seedHunt, seedPerson, seedPlaces, session, T0, testDb } from '../lib/testdb.ts';
import { add } from '../lib/hunts-fixture.ts';
import { clearDrafts, type DraftStorage } from '../lib/html.ts';
import { PAIR, SCHOOL, STATION4 } from '../lib/places-fixture.ts';
import type { Place } from '../lib/places.ts';
import { draftOf } from '../numbers.ts';
import { OWNER, OWNER_HUNT, placesOfHunt } from '../people.ts';
import { currentScope } from '../store.ts';

const MOM = 'u_mom0000000', DAD = 'u_dad0000000', MOMS = 'h_mom0000000';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];
type Fields = Array<[string, string]>;

/** The owner; Mom and Dad in a hunt of their own, where the owner helps, with School pinned and a station's place. */
async function seeded(): Promise<Made> {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  made.raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (2, 1000, 'him', ?, ?, ?)`)
    .run(JSON.stringify({ types: ['house'], postcodes: ['2800', '2801'], price_min: null, price_max: 410000, bedrooms_min: null }), MOMS, MOM);
  await seedPlaces(made.env, MOMS, [SCHOOL, STATION4]);
  return made;
}
const MECHELEN = { lat: 51.0175, lon: 4.4836 };
function home(made: Made, id: string, km: number | null, hunt = OWNER_HUNT, tier = 'maybe') {
  const lon = km === null ? null : MECHELEN.lon + km / 69.95;
  add(made.raw, 'properties', { id, postcode: '2800', price: 300_000, living_m2: 100, bedrooms: 3, type: 'house', lat: km === null ? null : MECHELEN.lat, lon, status: 'for_sale', merged_into: null, first_seen: T0, last_seen: T0 });
  made.raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_n', 'normal', 1000, 1000, 'done')`).run();
  made.raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  add(made.raw, 'verdicts', { id: `${id}:r_n:final:${hunt}`, hunt_id: hunt, property_id: id, run_id: 'r_n', at: T0, stage: 'final', tier, score: 70, why: 'seeded', input_hash: INPUT.hash, judge_version: 'jv', models: 't', raw: null });
}
const ask = async (env: Env, path: string, person = OWNER, init: RequestInit = {}) => browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, path: string, person = OWNER) => { const res = await ask(env, path, person); assert.equal(res.status, 200, path); return res.text(); };
const send = (env: Env, path: string, fields: Fields, person = OWNER, live = false) => {
  const body = new FormData();
  for (const [k, v] of fields) body.append(k, v);
  return ask(env, path, person, { method: 'POST', body, headers: live ? { 'x-live': '1' } : {} });
};
/** A page's own markup, without its script and styles. */
const strip = (page: string) => page.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<script[\s\S]*?<\/script>/g, '');
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const data = (page: string) => JSON.parse(unesc(/data-page="([^"]*)"/.exec(page)![1]!)) as { saved: { places: Place[]; postcodes: string[] }; known: { owner: boolean; reading: Record<string, number>; unsaid: string[] }; base: number; placed: number; rings: object; spots: object };
const places = (list: Place[]) => JSON.stringify(list.map(draftOf));
const text = (page: string) => strip(page).replace(/<span aria-hidden="true">[\s\S]*?<\/span>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

// ---------------------------------------------------------------- the page

test('The search shows its places, each a page of its own, and says the homes once', async () => {
  const made = testDb(), { env } = made;
  for (const [id, km] of [['p_1', 1], ['p_5', 5], ['p_none', null], ['p_far', 9]] as const) home(made, id, km);
  const page = await html(env, '/search');
  assert.match(text(page), /3 homes in the search, 1 of them without a location\./, 'p_far is past Station\'s 5 km');
  const main = strip(page);
  assert.ok(main.indexOf('id="pcmap"') < main.indexOf('>Where<') && main.indexOf('>Where<') < main.indexOf('>Near<') && main.indexOf('>Near<') < main.indexOf('>Type<') && main.indexOf('>Type<') < main.indexOf('>Price<') && main.indexOf('>Price<') < main.indexOf('>Bedrooms'),
    'the map, Where, Near, then Type, Price and Bedrooms');
  assert.match(main, /<a class="rw" id="rw-pl_ourtrain" data-to="place" data-id="pl_ourtrain" href="\/search\/place\/pl_ourtrain"><span class="n">Station<\/span>[\s\S]*?Within 5 km[\s\S]*?<small>Mechelen and 2 more<\/small>/);
  const one = await html(env, '/search/place/pl_ourtrain');
  assert.match(one, /<a class="back" data-to="rest" href="\/search">/);
  assert.match(one, /<h1 class="title" tabindex="-1">Station<\/h1>/);
  assert.match(strip(one), /<title>A place · The search<\/title>/, 'a place\'s name is in no title a browser keeps');
  assert.match(await html(env, '/search/place/new'), /<h1 class="title" tabindex="-1">New place<\/h1>/);
  assert.match(await html(env, '/search/place/new'), /<input type="text" id="pf"[^>]* autocorrect="off"/, 'an iPhone makes "grotesque" of Grote Markt');
  for (const nowhere of ['/search/place/pl_nothere', '/search/place/x', '/search/places']) assert.equal((await ask(env, nowhere)).status, 404, nowhere);
});

test('a member changes the search and reads the places: no page of theirs holds a point, a ring or a home\'s coordinates', async () => {
  const made = await seeded(), { env } = made;
  home(made, 'p_in', 0.2, MOMS); home(made, 'p_past', 9, MOMS); home(made, 'p_none', null, MOMS);
  // Every number of School's spot, however it is written, and the stations' too: nothing says where any place is.
  const spots = [SCHOOL, STATION4].flatMap((p) => p.points).flatMap((q) => [String(q.lat), String(q.lon)]);
  for (const path of ['/search', '/search/where', '/search/homes', '/places', '/settings']) {
    const res = await ask(env, path, MOM), body = await res.text(), own = body.replace(/<script nonce[\s\S]*?<\/script>/, '');
    assert.equal(res.status, 200, path);
    for (const n of spots) assert.ok(!own.includes(n), `${path} holds ${n}`);
    assert.doesNotMatch(own, /A spot in|Too far|too far|data-id="pl_|\/search\/place\//, path);
  }
  const page = data(await html(env, '/search', MOM));
  assert.deepEqual(page.saved.places.map((p) => [p.name, p.limitKm, p.points]), [['School', 3, []], ['Station', 4, []]]);
  assert.deepEqual([page.known.owner, page.known.unsaid, page.rings, page.spots], [false, [], {}, {}]);
  // The homes their page counts: those within every limit, with nothing of where they stand.
  const { homes } = (await (await ask(env, '/search/homes', MOM)).json()) as { homes: unknown[][] };
  assert.deepEqual(homes.map((h) => h.slice(1, 3)), [[0, 0], [null, null]], 'p_past is past School\'s 3 km');
  assert.match(text(await html(env, '/search', MOM)), /2 homes in the search, 1 of them without a location\./, 'and says without script');
  // The owner's page of the same hunt holds them: they set them.
  assert.ok((await html(env, `/search?c=${MOMS}`)).includes(String(SCHOOL.points[0]!.lat)));
  // A place's page is the owner's alone, and a Save of theirs that names places is refused whole.
  assert.equal((await ask(env, `/search/place/${SCHOOL.id}`, MOM)).status, 404);
  for (const part of [[['part', 'places'], ['places', '[]']], [['part', 'place'], ['place', SCHOOL.id], ['remove', '1']], [['part', 'first'], ['first', STATION4.id]]] as Fields[]) {
    const res = await send(env, '/search', [['part', 'type'], ['type', 'apartment'], ['placed', '1'], ...part], MOM, true);
    assert.equal(res.status, 403);
  }
  assert.deepEqual([(await currentScope(env, MOMS)).scope.types, (await placesOfHunt(env, MOMS)).version], [['house'], 1], 'nothing of it is saved, its type neither');
  assert.equal((await send(env, '/search', [['base', '2'], ['part', 'type'], ['type', 'apartment']], MOM)).status, 303, 'the search itself is theirs to change');
});

// ---------------------------------------------------------------- one Save, from the page's script

test('the script\'s Save takes the search and the places at once, and is answered with the search as it is now', async () => {
  const made = testDb(), { env } = made;
  for (const [id, km] of [['p_1', 1], ['p_5', 4.5]] as const) home(made, id, km);
  const [station, centre] = PAIR as [Place, Place];
  const work: Place = { ...SCHOOL, id: 'x', name: 'Work', limitKm: 4 };
  const list = JSON.stringify([draftOf({ ...station, limitKm: 4 }), draftOf(centre), { ...draftOf(work), id: null }]);
  const res = await send(env, '/search', [['base', '1'], ['tap', 'm-00000001'], ['part', 'type'], ['part', 'where'], ['part', 'price'], ['type', 'house'], ['postcode', '2800'], ['price_max', '410000'], ['part', 'places'], ['placed', '1'], ['places', list]], OWNER, true);
  assert.equal(res.status, 200);
  const j = (await res.json()) as { saved: true; scope: number; placed: number; page: ReturnType<typeof data> & { foot: string } };
  assert.deepEqual([j.scope, j.placed, j.page.base, j.page.placed], [2, 2, 2, 2]);
  assert.deepEqual(j.page.saved.places.map((p) => [p.name, p.limitKm]), [['Station', 4], ['Centre', null], ['Work', 4]]);
  const id = j.page.saved.places[2]!.id;
  assert.match(id, /^pl_[a-z]{8}$/);
  assert.ok(j.page.known.reading[id]! > Date.now(), 'a third place has every home judged again: its row says until when');
  assert.match(j.page.foot, /Version 2<span class="now">In use/);
  assert.match(text(await html(env, '/search')), /Work , Within 4 km A spot in Mechelen Judges reading again, until \d+ \w+/);
  // Sent again, its answer lost on the way: the same Save, and what it made, once.
  const again = (await (await send(env, '/search', [['base', '1'], ['tap', 'm-00000001'], ['part', 'type'], ['type', 'house'], ['part', 'places'], ['placed', '1'], ['places', list]], OWNER, true)).json()) as { scope: number; placed: number };
  assert.deepEqual([again.scope, again.placed, (await placesOfHunt(env, OWNER_HUNT)).version], [2, 2, 2]);
  // And its Undo takes both back.
  const undone = (await (await send(env, '/search/undo', [['scope', '2'], ['placed', '2']], OWNER, true)).json()) as { page: ReturnType<typeof data> };
  assert.deepEqual([undone.page.saved.places, undone.page.saved.postcodes, undone.page.known.reading], [PAIR, ['2000', '2800', '2801'], {}]);
});

test('behind another Save, nothing lands and the script gets the search to lay its draft on', async () => {
  const { env } = testDb();
  const [station, centre] = PAIR as [Place, Place], at = (km: number) => places([{ ...station, limitKm: km }, centre]);
  assert.equal((await send(env, '/search', [['part', 'places'], ['placed', '1'], ['places', at(8)]], OWNER, true)).status, 200);
  const res = await send(env, '/search', [['base', '1'], ['part', 'type'], ['type', 'house'], ['part', 'places'], ['placed', '1'], ['places', at(4)]], OWNER, true);
  assert.equal(res.status, 409);
  const j = (await res.json()) as { stale: true; page: ReturnType<typeof data> };
  assert.deepEqual([j.stale, j.page.placed, j.page.saved.places[0]!.limitKm], [true, 2, 8]);
  assert.equal((await currentScope(env, OWNER_HUNT)).version, 1, 'the type it asked for did not land alone');
});

test('a Save or an Undo whose answer was lost is recognised by its tap, and asking saves nothing', async () => {
  const made = testDb(), { env } = made;
  const body: Fields = [['base', '1'], ['tap', 'm-lost0001'], ['placed', '1'], ['part', 'places'], ['places', places([STATION4, { ...SCHOOL, id: 'x' }])]];
  const ask1 = () => send(env, '/search', [['tap', 'm-lost0001'], ['known', '1'], ['part', 'places']], OWNER, true);
  assert.equal((await ask1()).status, 404, 'it never came');
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).version, 1);
  assert.equal((await send(env, '/search', body, OWNER, true)).status, 200);
  const known = await (await ask1()).json() as { placed: number; undo: boolean; page: { saved: { places: Place[] } } };
  assert.deepEqual([known.undo, known.page.saved.places.map((p) => p.name)], [true, ['Station', 'School']]);
  const twice = await (await send(env, '/search', body, OWNER, true)).json() as { placed: number };
  assert.deepEqual([twice.placed, (await placesOfHunt(env, OWNER_HUNT)).version], [2, 2], 'sent again, it is made once');
  const undo = () => send(env, '/search/undo', [['tap', 'm-undo0001'], ['placed', '2']], OWNER, true);
  assert.deepEqual([(await undo()).status, (await undo()).status], [200, 200]);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).version, 3);
  // Two of the same at once, each past its look at the tap before the other landed.
  await send(env, '/search', [['part', 'place'], ['placed', '3'], ['place', 'pl_ourtrain'], ['remove', '1']]);
  const both: Fields = [['tap', 'm-undo0002'], ['placed', '4']];
  let twin: Response | undefined;
  made.between(/UPDATE hunts SET places/, async () => { twin = await send(env, '/search/undo', both, OWNER, true); });
  assert.deepEqual([(await send(env, '/search/undo', both, OWNER, true)).status, twin!.status], [200, 200]);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).version, 5, 'made once');
});

test('a refusal names the place, and nothing of a draft reaches the logs', async (t) => {
  const { env } = testDb(), logged = t.mock.method(console, 'error', () => {});
  const bad = async (draft: unknown) => { const res = await send(env, '/search', [['part', 'places'], ['placed', '1'], ['places', JSON.stringify(draft)]], OWNER, true); return [res.status, await res.text()]; };
  const work = { id: null, name: 'Work', limit: '3', points: [{ lat: '48.0', lon: '4.7' }] };
  assert.deepEqual(await bad([...PAIR.map(draftOf), work]), [400, JSON.stringify({ refused: 'Work’s location is not in Belgium.' })]);
  assert.deepEqual(await bad([{ ...work, name: '' }]), [400, JSON.stringify({ refused: 'The place needs a name.' })]);
  for (const nothing of [null, 'Work', { 0: {} }, [1]]) assert.equal((await bad(nothing))[0], 400, JSON.stringify(nothing));
  assert.equal((await send(env, '/search', [['part', 'places'], ['placed', '1'], ['places', '{not json']], OWNER, true)).status, 400);
  assert.equal(logged.mock.callCount(), 0);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).version, 1);
});

// ---------------------------------------------------------------- without script

test('without script a place is a form: made, given a point, moved out, renamed, limited and removed, each its own Save with an Undo', async () => {
  const made = testDb(), { env } = made;
  const now = async () => (await placesOfHunt(env, OWNER_HUNT)).places.map((p) => [p.name, p.limitKm, p.points.length]);
  const post = async (fields: Fields) => { const { version } = await placesOfHunt(env, OWNER_HUNT); return send(env, '/search', [['part', 'place'], ['placed', String(version)], ...fields]); };
  let res = await post([['place', ''], ['name', 'Work'], ['limit', '4,5'], ['add', 'Lier station']]);
  assert.equal(res.status, 303);
  const at = res.headers.get('location')!, id = /^\/search\/place\/(pl_[a-z]{8})\?placed=2$/.exec(at)![1]!;
  assert.deepEqual((await now()).at(-1), ['Work', 4.5, 1]);
  const page = strip(await html(env, at));
  assert.match(page, /<form class="didit plain" method="post" action="\/search\/undo">[\s\S]*?<input type="hidden" name="placed" value="2">[\s\S]*?Saved\.<\/p><button class="link">Undo<\/button>/);
  assert.match(page, /<input type="hidden" name="point" value="lier">/);
  // A town, then a spot by its coordinates; then the first point out by its own button.
  await post([['place', id], ['name', 'Work'], ['limit', '4,5'], ['point', 'lier'], ['add', '2811']]);
  const { points } = (await placesOfHunt(env, OWNER_HUNT)).places[2]!;
  await post([['place', id], ['name', 'Office'], ['limit', ''], ['point', 'lier'], ['point', `${points[1]!.lat},${points[1]!.lon}`], ['add', '51,0172 4,4834']]);
  assert.deepEqual((await now()).at(-1), ['Office', null, 3]);
  const three = (await placesOfHunt(env, OWNER_HUNT)).places[2]!.points;
  await post([['place', id], ['name', 'Office'], ['limit', ''], ...three.map((q): [string, string] => ['point', q.key ?? `${q.lat},${q.lon}`]), ['drop', '0']]);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places[2]!.points, three.slice(1));
  // What can't be read is said on its page, and saves nothing.
  res = await post([['place', id], ['name', 'Office'], ['point', '51.0172,4.4834'], ['add', 'Atlantis']]);
  assert.equal(res.status, 400);
  assert.ok((await res.text()).includes('Nothing found for Atlantis. Try a station, a town, or an address in Flanders or Brussels with its number and town.'));
  res = await post([['place', id], ['name', 'Office'], ['limit', 'far'], ['point', '51.0172,4.4834']]);
  assert.ok((await res.text()).includes('Office’s limit is not a distance.'));
  // Which place the lists measure to, with the rest of that page's form.
  const { version } = await placesOfHunt(env, OWNER_HUNT);
  res = await send(env, '/search', [['part', 'first'], ['part', 'type'], ['part', 'price'], ['placed', String(version)], ['base', '1'], ['first', id], ['type', 'house'], ['price_max', '450.000,00'], ['beds', '']]);
  assert.equal(res.headers.get('location'), `/search?saved=2&placed=${version + 1}`);
  assert.deepEqual([(await now())[0]![0], (await currentScope(env, OWNER_HUNT)).scope.price_max], ['Office', 450000]);
  // Removed, and put back by Undo under its own id.
  res = await post([['place', id], ['remove', '1']]);
  assert.match(res.headers.get('location')!, /^\/search\?placed=\d+$/);
  assert.equal((await now()).length, 2);
  res = await send(env, '/search/undo', [['placed', /placed=(\d+)/.exec(res.headers.get('location')!)![1]!]]);
  assert.deepEqual([res.status, res.headers.get('location')], [303, '/search']);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.id, id);
  // Asked once more, there is nothing to take back, and the page says so.
  res = await send(env, '/search/undo', [['placed', '2']]);
  assert.equal(res.status, 409);
  assert.ok((await res.text()).includes('Not undone: the search was changed since.'));
});

test('a place\'s form drawn before another Save changes nothing, and comes back as it was typed', async () => {
  const { env } = testDb();
  await send(env, '/search', [['part', 'place'], ['placed', '1'], ['place', 'pl_ourtowns'], ['name', 'Middle'], ['limit', ''], ['point', 'mechelen-centre'], ['point', 'antwerp-centre']]);
  const late = await send(env, '/search', [['part', 'place'], ['placed', '1'], ['place', 'pl_ourtrain'], ['name', 'Station'], ['limit', '4'], ['point', 'mechelen']]);
  assert.equal(late.status, 409);
  const page = await late.text();
  assert.ok(page.includes('Not saved: the search was changed since this page was opened. What you set is kept: save again to save it.'));
  assert.match(page, /name="placed" value="2"/);
  assert.match(page, /name="limit"[^>]* value="4"/);
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).places[0]!.points.length, 3);
  // One another Save removed has no page to come back to: the search says so.
  await send(env, '/search', [['part', 'place'], ['placed', '2'], ['place', 'pl_ourtowns'], ['remove', '1']]);
  const gone = await send(env, '/search', [['part', 'place'], ['placed', '2'], ['place', 'pl_ourtowns'], ['name', 'Middle'], ['limit', '3'], ['point', 'mechelen-centre']]);
  assert.equal(gone.status, 409);
  const rest = await gone.text();
  assert.match(rest, /data-screen="rest"/);
  assert.ok(rest.includes('Not saved: the search was changed since this page was opened. The place is not in it any more.'));
});

test('without script, a refusal loses nothing that was typed', async () => {
  const { env } = testDb();
  let page = await (await send(env, '/search', [['part', 'place'], ['placed', '1'], ['place', 'pl_ourtrain'], ['name', 'Trains'], ['limit', '4'], ['point', 'mechelen'], ['add', 'Atlantis']])).text();
  assert.match(page, /<h1 class="title" tabindex="-1">Trains<\/h1>/);
  assert.match(page, /name="limit"[^>]* value="4"/);
  assert.equal([...strip(page).matchAll(/name="point"/g)].length, 1, 'its points as the form had them');
  page = await (await send(env, '/search', [['part', 'place'], ['placed', '1'], ['place', ''], ['name', 'Work'], ['limit', ''], ['add', 'Atlantis']])).text();
  assert.match(page, /name="name"[^>]* value="Work"/, 'a new place too');
  assert.equal((await placesOfHunt(env, OWNER_HUNT)).version, 1);
});

test('Undo is offered for a Save\'s own versions alone', async () => {
  const made = await seeded(), { env } = made;
  const mine = (person: string, fields: Fields, live = false) => send(env, '/search', [['hunt', MOMS], ['base', '2'], ['placed', '1'], ...fields], person, live);
  assert.equal((await mine(MOM, [['part', 'where'], ['postcode', '2800'], ['postcode', '2801'], ['postcode', '2812']])).status, 303);
  // The owner's page was drawn before it: which place comes first is all of theirs that is saved.
  const res = await mine(OWNER, [['part', 'first'], ['first', STATION4.id]]);
  assert.match(res.headers.get('location')!, /placed=2/);
  assert.doesNotMatch(res.headers.get('location')!, /saved=/);
  assert.equal((await send(env, '/search/undo', [['hunt', MOMS], ['scope', '3']], OWNER)).status, 409, 'nor when asked for');
  assert.deepEqual((await currentScope(env, MOMS)).scope.postcodes, ['2800', '2801', '2812']);
});

test('a hunt with no search yet counts nothing, says where to begin, and has no Undo for its first', async () => {
  const made = testDb(), { env, raw } = made, NEW = 'h_new0000000';
  seedHunt(raw, { id: NEW, name: 'New', members: [[OWNER, true, 9]] });
  home(made, 'p_1', 1);
  const page = await html(env, `/search?c=${NEW}`);
  assert.match(text(page), /0 homes in the search\./);
  assert.deepEqual((await (await ask(env, `/search/homes?hunt=${NEW}`)).json() as { homes: unknown[] }).homes, []);
  const refused = await send(env, '/search', [['hunt', NEW], ['part', 'type'], ['part', 'price'], ['type', 'house'], ['price_max', '410.000'], ['beds', '']]);
  assert.equal(refused.status, 400);
  assert.ok((await refused.text()).includes('Choose where to look first, under Where.'));
  const first = await send(env, '/search', [['hunt', NEW], ['base', '0'], ['part', 'where'], ['add', '2800']]);
  const said = strip(await html(env, first.headers.get('location')!));
  assert.match(said, /Saved\.<\/p><\/form>/, 'said, with nothing to take back to');
});

test('an owner in no part of a hunt reads none of its answers there, and is offered none of its suggestions', async () => {
  const made = testDb(), { env, raw } = made, LISAS = 'h_len0000000', LISA = 'u_len0000000';
  seedPerson(raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(raw, { id: LISAS, name: 'Lisa', members: [[LISA, true, 1]] });
  home(made, 'p_1', 1, LISAS);
  raw.prepare('UPDATE properties SET last_seen = ?').run(Date.now());
  add(raw, 'reactions', { hunt_id: LISAS, person_id: LISA, property_id: 'p_1', at: T0 + 1, thumb: 1 });
  const facts = async (path: string, person: string) => ((await (await ask(env, path, person)).json()) as { postcodes: Record<string, { yes: number }> }).postcodes['2800']!.yes;
  assert.equal(await facts('/search/facts', LISA), 1);
  assert.equal(await facts(`/search/facts?hunt=${LISAS}`, OWNER), 0);
  add(raw, 'proposals', { id: 'pr_1', hunt_id: LISAS, at: T0, diff: '', kind: 'scope', base_version: 0, text: '{}', rationale: 'More homes' });
  assert.doesNotMatch(await html(env, `/search?hunt=${LISAS}`), /\/search\/s\/pr_1/);
  assert.doesNotMatch(await html(env, `/search?hunt=${LISAS}&from=pr_1`), /name="proposal"/);
});

test('no address and no title names a place, only its id', async () => {
  const made = await seeded(), { env } = made;
  for (const path of [`/search?c=${MOMS}`, `/search/place/${SCHOOL.id}?c=${MOMS}`, `/search/where?c=${MOMS}`]) {
    const page = strip(await html(env, path));
    for (const [, url] of page.matchAll(/(?:href|action|data-[a-z]+)="(\/[^"]*)"/g)) assert.doesNotMatch(url!, /School|Station|51\.0|4\.4/, url);
    assert.doesNotMatch(/<title>([^<]*)<\/title>/.exec(page)![1]!, /School|Station/);
  }
});

// ---------------------------------------------------------------- what a device keeps

test('every page clears a draft that isn\'t the reader\'s, and what the pages before left', () => {
  const left = (keys: string[], person: string | null) => {
    const kept = [...keys], store: DraftStorage = { get length() { return kept.length; }, key: (i) => kept[i] ?? null, removeItem: (k) => { kept.splice(kept.indexOf(k), 1); } };
    clearDrafts(store, person);
    return kept;
  };
  const mine = `search-draft:${OWNER}:${OWNER_HUNT}`, moms = `search-draft:${MOM}:${MOMS}`, note = `${OWNER}:draft:note:p_1`;
  const old = [`numbers-draft:${OWNER}:${OWNER_HUNT}`, `${OWNER}:${OWNER_HUNT}:pcmap:draft`];
  assert.deepEqual(left([mine, moms, note, ...old], OWNER), [mine, note]);
  assert.deepEqual(left([mine, moms, note], null), [note], 'signed out: everyone\'s');
});

// ---------------------------------------------------------------- an address, for a point (lib/addresses.ts holds what is asked)

const HALL = { Municipality: 'Mechelen', Zipcode: '2800', Thoroughfarename: 'Grote Markt', Housenumber: '9', Location: { Lat_WGS84: 51.028104090161882, Lon_WGS84: 4.480618529440371 } };
/** The registers' answer for a test, and what was asked of them. */
function registers(t: { mock: { method: typeof import('node:test').mock.method } }, rows: unknown): string[] {
  const heard: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    heard.push(String(url));
    if (rows === null) throw new TypeError('no answer');
    return new Response(JSON.stringify(String(url).includes('vlaanderen') ? { LocationResult: rows } : { result: [] }));
  });
  return heard;
}

test('the owner looks an address up; nobody else does, and nothing that is no address is sent on', async (t) => {
  const { env } = await seeded(), heard = registers(t, [HALL]);
  const got = await send(env, '/search/address', [['q', 'Grote Markt 9, 2800 Mechelen']], OWNER, true);
  assert.deepEqual(await got.json(), { found: [{ street: 'Grote Markt 9', town: '2800 Mechelen', lat: 51.028, lon: 4.481 }] });
  assert.equal(got.headers.get('cache-control'), 'no-store');
  assert.equal(heard.length, 1);
  assert.equal((await send(env, '/search/address', [['q', 'Grote Markt 9, 2800 Mechelen']], MOM, true)).status, 403);
  for (const no of ['', 'Mechelen', '2800 Mechelen', `Grote Markt 9${' x'.repeat(80)}`]) assert.equal((await send(env, '/search/address', [['q', no]], OWNER, true)).status, 400, no);
  assert.equal((await ask(env, '/search/address?q=Grote%20Markt%209')).status, 405, 'and never in a request’s own address');
  assert.equal(heard.length, 1);
});

test('without script an address typed for a place is its point: the spot is kept, and the address nowhere', async (t) => {
  const made = testDb(), { env } = made, heard = registers(t, [HALL]);
  const work: Fields = [['part', 'place'], ['place', ''], ['placed', '1'], ['name', 'Work']];
  const res = await send(env, '/search', [...work, ['add', 'Grote Markt 9, Mechelen']]);
  assert.equal(res.status, 303);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places.at(-1)!.points, [{ name: null, lat: 51.028, lon: 4.481 }]);
  for (const table of ['hunts', 'place_changes', 'taps']) assert.doesNotMatch(JSON.stringify(made.raw.prepare(`SELECT * FROM ${table}`).all()), /Grote Markt 9/, table);
  assert.equal(heard.length, 1);
  // With its postcode first too: that is no word for the middle of the town.
  const mum = await send(env, '/search', [['part', 'place'], ['place', ''], ['placed', '2'], ['name', 'Mum'], ['add', '2800 Mechelen, Grote Markt 9']]);
  assert.equal(mum.status, 303);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places.at(-1)!.points, [{ name: null, lat: 51.028, lon: 4.481 }]);
  heard.length = 1;
  // Not asked for a form that is refused anyway, nor when the press was Remove on a point.
  const id = (await placesOfHunt(env, OWNER_HUNT)).places.at(-1)!.id, two: Fields = [['part', 'place'], ['place', id], ['placed', '3'], ['name', 'Mum'], ['point', 'mechelen'], ['point', '51.028,4.481'], ['add', 'Grote Markt 9, Mechelen']];
  assert.match(text(await (await send(env, '/search', [...two, ['limit', '900']])).text()), /limit is 0,5 to 50 km/);
  assert.equal((await send(env, '/search', [...two, ['drop', '1']])).status, 303);
  assert.deepEqual((await placesOfHunt(env, OWNER_HUNT)).places.at(-1)!.points.map((q) => q.key), ['mechelen']);
  assert.equal(heard.length, 1);
  // A station, a town, a postcode or coordinates are the site's own to know.
  for (const own of ['Mechelen', '2801', '51.03, 4.48', 'Nowhere']) await send(env, '/search', [['part', 'place'], ['place', ''], ['placed', '1'], ['name', 'Mum'], ['add', own]]);
  assert.equal(heard.length, 1);
});

test('without script an address that fits two towns, or none, or finds no answer, says so, and keeps what was typed', async (t) => {
  const { env } = testDb();
  const typed = (q: string) => send(env, '/search', [['part', 'place'], ['place', ''], ['placed', '1'], ['name', 'Work'], ['add', q]]);
  const says = async (rows: unknown, q: string, words: RegExp) => {
    const heard = registers(t, rows), res = await typed(q), page = text(await res.text());
    assert.equal(res.status, 400);
    assert.match(page, words);
    assert.ok(heard.length);
    t.mock.restoreAll();
  };
  const at = (Zipcode: string, Municipality: string) => ({ ...HALL, Zipcode, Municipality });
  await says([HALL, at('1500', 'Halle')], 'Grote Markt 9', /Found Grote Markt 9, 2800 Mechelen; Grote Markt 9, 1500 Halle\. Type the one you mean\./);
  await says([HALL], 'Grote Markt 9', /Found Grote Markt 9, 2800 Mechelen\. Type the one you mean\./);
  await says([HALL], 'Grote Markt 9, 2801 Mechelen', /Found Grote Markt 9, 2800 Mechelen\. Type the one you mean\./);
  await says(['1500', '1800', '2000', '2200', '2260'].map((z) => at(z, z)), 'Grote Markt 9', /Many towns have that street\. Add the town\./);
  await says([], 'Grote Markt 900, Mechelen', /Nothing found for Grote Markt 900, Mechelen\. Try a station, a town, or an address in Flanders or Brussels with its number and town\./);
  t.mock.method(console, 'error', () => {});
  await says(null, 'Grote Markt 9, Mechelen', /The address register doesn’t answer\. Try again later, or type a town\./);
});
