// The page of a home's rooms (/p/{id}/rooms), as the site hands it out: what it says of every state a home can be in, what a touch answers with script and
// without, and that nothing of where a home stands leaves the site while its ad hides that. How it is drawn is map/rooms-kit.test.ts's, what a touch keeps
// rooms-touch.test.ts's, and which building it is which-building.test.ts's. On real SQL, with a home that nobody lives in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, session } from '../lib/testdb.ts';
import { scriptFile } from '../lib/scripts.ts';
import { FX, HOME, printOf, seedHome, sidesRead, STEPPED } from '../lib/sun-fixture.ts';
import { keyOf, looksOf, saveTouch } from '../lib/sun.ts';
import type { RoomsData } from '../lib/rooms.ts';
import { ROOMS_SCRIPT } from '../map/rooms-client.ts';
import type { PageTouch } from '../map/rooms-kit.ts';
import { OWNER } from '../people.ts';
import { ADA, carried, DRAWN, KEYS, NE, NOW, NW, OF, R, roomsHome as home, roomsWords as words, SE, UNSEEN, type Answer, type Made } from './home-fixture.ts';

const lineOf = (d: RoomsData, id: string) => d.rooms.find((r) => r.id === id)!.line;
const room = (id: string, is: string[], name: string) => ({ id, is, name, floor: null, m2: null, from: 'photos', seen: null, says: null, light: null, why: null });

test('a read home: its rooms in the order one walks, each with its side, who says so and what it adds; and how the home stands as JSON at the same address', async () => {
  const { see, data, html } = await home(), d = await data();
  assert.deepEqual(d.rooms.map((r) => [r.id, r.name, r.sides.join(), r.by, r.photos.join()]), [['r1', 'Living room and kitchen', SE, 'photos', '1,2'], ['r5', 'Terrace', SE, 'photos', '5'], ['r2', 'Bedroom 1', NW, 'photos', '3'], ['r3', 'Bedroom 2', '', null, ''], ['r4', 'Bathroom', '', null, '4']]);
  assert.deepEqual(d.rooms.filter((r) => r.guess).map((r) => [r.id, r.left]), [['r5', 'unsure']], 'the terrace stands on the best guess, and is open still');
  assert.deepEqual([d.name, d.back, d.read, d.why, d.last], ['Voorbeeldstraat 12', { href: '/p/p_a#sun', words: 'Home' }, 'yes', null, null]);
  assert.deepEqual(d.sides.map((s) => [s.key, s.looks, s.street]), [[NE, 'Houses, 7 m', false], [SE, 'Gardens, then houses', false], [NW, 'The street', true]], 'what each side looks on, also of the one nobody read');
  assert.deepEqual([d.score, d.rooms[0]!.sun!.points, d.rooms[0]!.sun!.of, d.rooms[2]!.sun!.used], [80, 65, 65, false], 'a living room that is the kitchen too has the points of both, and then a bedroom has none');
  assert.equal(lineOf(d, 'r1'), 'Photo 1 looks out over the gardens behind the house, and photo 2 shows the same window.');
  assert.equal(lineOf(d, 'r2'), 'The plan in photo 6 has it on the street. The ad says so too.');
  assert.equal(lineOf(d, 'r5'), 'Its photos suggest south-east, not for certain. Photo 5 may be of the back.'); assert.equal(lineOf(d, 'r3'), 'No photo shows it.');
  const live = await see('/p/p_a/rooms', true), page = await html();
  assert.deepEqual([live.headers.get('content-type'), live.headers.get('vary')], ['application/json; charset=utf-8', 'x-live']);
  assert.deepEqual(carried(page).data, d, 'the page is drawn from the same');
  assert.match(words(page), /^Home Rooms ?Voorbeeldstraat 12 .*Living room and kitchen 34 m².*South-east: gardens, then houses · \d hours a day in December, up to \d in June.*No photo shows these Bedroom 2/);
  assert.match(page, /<title>Voorbeeldstraat 12: rooms[^<]*<\/title>/); assert.doesNotMatch(page, /role="dialog"|<dialog/);
});

test('a living room and a place outdoors say their evening too, and where a balcony may hang above, that no map shows it; a bedroom does neither', async () => {
  const { data, tap, html } = await home(), was = await data(), sun = (d: RoomsData, id: string) => d.rooms.find((r) => r.id === id)!.sun!, now = await (await tap(was, { do: 'sides', room: 'r5', sides: [NW] })).json() as Answer;
  const EVENING = /^(Evening sun (all year|in \w+|from \w+ to \w+)|(No|Little) evening sun)$/, ABOVE = 'If a balcony hangs right above, it takes most of June’s sun: no map shows them.';
  assert.match(sun(now, 'r1').evening!, EVENING); assert.match(sun(now, 'r5').evening!, EVENING); assert.notEqual(sun(now, 'r1').evening, sun(now, 'r5').evening, 'one looks at the gardens, one at the street'); assert.equal(sun(now, 'r2').evening, null);
  for (const r of now.rooms) if (r.sun) assert.equal(r.sun.but, r.id !== 'r2' && /up to/.test(r.sun.say) ? ABOVE : null, r.id);
  const low = await home({ sun: { top: 4 } }), under = await low.data(); assert.match(sun(under, 'r1').say, /up to/); assert.equal(sun(under, 'r1').but, ABOVE); assert.ok((await low.html('/p/p_a')).includes(ABOVE), 'as on the home’s own page');
  assert.match(words(await html()), new RegExp(`in June\\. ${sun(was, 'r1').evening}\\.`));
});

test('what stands straight across is told as its own building where that is a wing of it', () => {
  const s = { ...FX.row.sides[0]!, az: 0, street: null, court: 0, walls: [[0, 0, 100, 0, 0]] }, box = (y: number) => [0, y, 100, y, 100, y + 50, 0, y + 50], own = [0, -100, 100, -100, 100, 0, 0, 0];
  const looks = (home: number[][], houses: number[][], more = {}) => Object.values(looksOf([{ ...s, ...more }], {}, { home: [own, ...home], houses: houses.map((ring) => ['x', ring]) }))[0];
  assert.deepEqual([looks([box(60)], [box(90)]), looks([box(60)], [box(40)]), looks([], [box(90)]), looks([], []), looks([box(60)], [], { street: 3 })], ['Its own building, 6 m', 'Houses, 4 m', 'Houses, 9 m', 'Open, no house near', 'The street']);
  const told = (words: string, home: number[][]) => Object.values(looksOf([s], { [keyOf(s)]: words }, { home: [own, ...home], houses: [] }))[0];
  assert.deepEqual([told('Its own other wing', [box(60)]), told('Its own other wing, 8 m', [box(60)]), told('Its own other wing', []), told('Low roofs', [box(60)])], ['Its own building, 6 m', 'Its own building, 8 m', 'Its own building', 'Low roofs'], 'and in the same words where the run told it');
});

test('of a side that was read from the floor plan the page knows that', async () => {
  assert.deepEqual((await (await home()).data()).rooms.map((r) => [r.id, r.plan]), [['r1', false], ['r5', false], ['r2', true], ['r3', false], ['r4', false]]);
});

test('a bedroom that the ad’s facts count says so, and one the ad names does not', async () => {
  const more = [{ ...room('r6', ['bedroom'], 'Bedroom 3'), from: 'words', why: 'The ad counts 3 bedrooms.' }, { ...room('r7', ['office'], 'Study'), from: 'words' }], { data, html } = await home({ read: { ...HOME, rooms: [...HOME.rooms, ...more] }, sides: null }), d = await data();
  assert.deepEqual(d.rooms.filter((r) => r.from === 'words').map((r) => [r.name, r.counted]), [['Bedroom 3', 'The ad counts 3 bedrooms.'], ['Study', null]]); assert.ok(d.rooms.filter((r) => r.from !== 'words').every((r) => r.counted === null));
  assert.match(words(await html()), /Bedroom 3 Change The ad counts 3 bedrooms\..*Study Change The ad names it\./);
});

test('a touch is kept at once: the answer is the home as it is now, with its sun and its score; sent twice it is one touch; Undo has it back', async () => {
  const { data, tap, kept } = await home(), was = await data(), t = { do: 'sides', room: 'r5', sides: [SE] } as const, got = await tap(was, t), now = await got.json() as Answer;
  assert.deepEqual([got.status, now.room, now.not, now.rooms[1]!.sides, now.rooms[1]!.by, now.last], [200, 'r5', undefined, [SE], 'hand', { words: 'terrace', room: 'r5', who: null }]);
  assert.equal(lineOf(now, 'r5'), 'Set by you.', 'what the photos suggested is what was chosen'); assert.deepEqual([was.score, now.score, now.rooms[1]!.sun!.of], [80, 80, 35], 'a terrace with no sun in the evening: it counted as the guess it was'); assert.deepEqual([was.rooms[1]!.guess, now.rooms[1]!.guess], [true, false]);
  assert.deepEqual(await (await tap(was, t)).json(), { ...now, kept: null }, 'said again it changes nothing, and has no number to take back');
  const other = await (await tap(now, { ...t, sides: [NW] })).json() as Answer;
  assert.equal(lineOf(other, 'r5'), 'Set by you. The photos suggested south-east.');
  const none = await (await tap(other, { do: 'end', room: 'r5', end: 'unseen' })).json() as Answer;
  assert.deepEqual([lineOf(none, 'r5'), none.rooms[1]!.sides], ['Its photos don’t show it, you said.', []]);
  let d = none;
  for (const at of [none.at, other.at, now.at]) { const r = await tap(d, { do: 'undo', undo: d.at }); assert.equal(r.status, 200); d = await r.json() as Answer; assert.notEqual(d.at, at); }
  assert.deepEqual([d.rooms, d.score, d.last, kept()], [was.rooms, was.score, null, 0]);
});

test('an Undo that is sent twice, or that comes after somebody else’s touch, takes back nothing more, and says only what is true', async () => {
  const { env, data, after, tap } = await home(); await after({ do: 'sides', room: 'r2', sides: [SE] }); const d = await after({ do: 'sides', room: 'r5', sides: [SE] }), undo = { do: 'undo', undo: d.at } as const;
  const once = await after(undo, d), twice = await tap(d, undo), then = await twice.json() as Answer; assert.deepEqual([once.not, twice.status, then.not, then.rooms], [undefined, 409, 'This is how it stands now.', once.rooms]);
  const mine = await after({ do: 'sides', room: 'r5', sides: [SE] }); await saveTouch(env, 'p_a', ADA, { do: 'sides', room: 'r3', sides: [NW] }, NOW + 5, null);
  const late = await tap(mine, { do: 'undo', undo: mine.at }), now = await late.json() as Answer; assert.deepEqual([late.status, now.not, now.rooms.map((r) => r.sides.join())], [409, 'Ada changed something since. This is how it stands now.', [SE, SE, SE, NW, '']]);
  assert.deepEqual(now.last, { words: 'bedroom 2', room: 'r3', who: 'Ada' }, 'the button names hers now');
});

test('each touch is answered with its own number, and one whose answer got lost is not told as another when it comes again', async () => {
  const { data, send } = await home(), d = await data(), as = async (t: PageTouch, tap: string, from = d) => { const r = await send([...R.fields(from, t), ['tap', tap], ['age', '0']]); return { status: r.status, now: await r.json() as Answer }; };
  const a = await as({ do: 'sides', room: 'r5', sides: [NW] }, 'tap-00000001'), b = await as({ do: 'sides', room: 'r3', sides: [SE] }, 'tap-00000002');
  assert.deepEqual([a.now.kept, b.now.kept], [a.now.at, b.now.at]);
  const again = await as({ do: 'sides', room: 'r5', sides: [NW] }, 'tap-00000001');
  assert.deepEqual([again.status, again.now.kept, again.now.at, again.now.room], [200, a.now.kept, b.now.at, 'r5']);
  const undo = { do: 'undo', undo: b.now.at } as const, one = await as(undo, 'tap-00000003', b.now), two = await as(undo, 'tap-00000003', b.now);
  assert.deepEqual([one.status, two.status, two.now.not, two.now.rooms], [200, 200, undefined, one.now.rooms], 'an Undo whose answer got lost did its work');
});

test('a touch that waited without a net is held to when it was said: what was said later stands, and the answer says what, by whom and when', async () => {
  const { env, data, send, tap, after } = await home(), d = await data(), MIN = 60_000, print = d.photos.find((p) => p.n === 4)!.print!;
  const late = async (t: PageTouch, age = 9 * MIN, from = d) => { const r = await send([...R.fields(from, t), ['age', String(age)]]), now = await r.json() as Answer; return [r.status, now.not?.replace(/\d\d:\d\d/, '00:00'), now.gone, now.kept]; };
  await after({ do: 'sides', room: 'r5', sides: [SE] }); await after({ do: 'end', room: 'r2', end: 'none' }); await after({ do: 'name', room: 'r3', name: 'Study' }); await after({ do: 'move', photo: print, to: 'r1' }); await after({ do: 'floor', floor: 3 });
  const no = (words: string) => [409, `Not saved: ${words} later, at 00:00.`, false, null];
  assert.deepEqual(await late({ do: 'sides', room: 'r5', sides: [NW] }), no('you set this room to south-east'));
  assert.deepEqual(await late({ do: 'sides', room: 'r2', sides: [NW] }), [409, 'Not saved: you said later, at 00:00, that none of the walls fits its photos.', false, null]);
  assert.deepEqual(await late({ do: 'name', room: 'r3', name: 'Gast' }), no('this room got another name'));
  assert.deepEqual(await late({ do: 'move', photo: print, to: 'r2' }), no('this photo was put elsewhere'));
  assert.deepEqual(await late({ do: 'floor', floor: 2 }), no('another floor was chosen'));
  assert.deepEqual(await late({ do: 'out', room: 'r3' }), no('something else was said of this room'));
  assert.equal((await tap(d, { do: 'sides', room: 'r5', sides: [NW] })).status, 200, 'a page of before says no age, and is taken as before');
  await saveTouch(env, 'p_a', ADA, { do: 'sides', room: 'r1', sides: [NW] }, Date.now(), null);
  assert.match(String((await late({ do: 'sides', room: 'r1', sides: [SE] }))[1]), /^Not saved: Ada set this room to north-west at/);
});

test('without script every touch is a form where its room is, and the page comes back there', async () => {
  const { html, send, data } = await home(), page = await html(), own = page.slice(page.indexOf('<section class="sec" id="r5"')), form = /<form method="post" action="([^"]+)">((?:<input[^>]*>)+)(<button name="sides"[\s\S]*?)<\/form>/.exec(own)!;
  const hidden = [...form[2]!.matchAll(/name="(\w+)" value="([^"]*)"/g)].map((m): [string, string] => [m[1]!, m[2]!.replace(/&quot;/g, '"')]), values = [...form[3]!.matchAll(/<button name="sides" value="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([form[1], values], ['/p/p_a/rooms', [NW, NE, SE]], 'round the compass, the street first');
  const to = await send([...hidden, ['sides', SE]], false);
  assert.deepEqual([to.status, to.headers.get('location')], [303, `/p/p_a/rooms?room=r5&of=p_a%40${OF}#r5`.replace('p_a%40', encodeURIComponent((await data()).of!).replace(String(OF), ''))]);
  assert.deepEqual((await data()).rooms[1]!.sides, [SE]);
  const floor = await send([['do', 'floor'], ['floor', '3']], false); assert.equal(floor.headers.get('location'), '/p/p_a/rooms#floor');
  // Not kept: the page itself, with the reason on it.
  const now = await data(); assert.equal((await send(R.fields(now, { do: 'sides', room: 'r5', sides: [NW] }), true, ADA)).status, 200);
  const late = await send([...hidden, ['sides', NE]], false), says = words(await late.text());
  assert.equal(late.status, 409); assert.match(says, /Not saved: Ada set this room to north-west at \d\d:\d\d\./);
});

test('what cannot be is refused with a sentence, and a touch of who was signed in before on a shared phone is not kept as this one’s', async () => {
  const { data, tap, send, kept } = await home(), d = await data();
  for (const [t, why] of [[{ do: 'sides', room: 'r4', sides: [SE] }, /^A room like this is asked no side$/], [{ do: 'sides', room: 'r1', sides: ['999'] }, /./], [{ do: 'name', room: 'r1', name: '' }, /./]] as Array<[PageTouch, RegExp]>) {
    const r = await tap(d, t); assert.equal(r.status, 400, JSON.stringify(t)); assert.match(await r.text(), why);
  }
  for (const wrong of [[], [['do', 'fly']], [['do', 'sides'], ['sides', SE]], [['do', 'undo'], ['undo', 'x']], [['do', 'building'], ['building', 'a b']]] as Array<Array<[string, string]>>) assert.equal((await send(wrong)).status, 400, JSON.stringify(wrong));
  const late = await send([...R.fields(d, { do: 'sides', room: 'r5', sides: [SE] }), ['person', 'u_someone000']]);
  assert.deepEqual([late.status, await late.text(), kept()], [409, 'Someone tapped this before you signed in. Nothing was saved.', 0]);
});

test('two people at once: the second is told what the first said, and nothing is overwritten; another room of the home is no quarrel', async () => {
  const { env, data, tap } = await home(), before = await data();
  await saveTouch(env, 'p_a', ADA, { do: 'sides', room: 'r5', sides: [NW] }, NOW + 5, null);
  const late = await tap(before, { do: 'sides', room: 'r5', sides: [SE] }), now = await late.json() as Answer;
  assert.equal(late.status, 409); assert.match(now.not!, /^Not saved: Ada set this room to north-west at \d\d:\d\d\.$/);
  assert.deepEqual([now.room, now.rooms[1]!.sides, lineOf(now, 'r5'), now.last?.who], ['r5', [NW], 'Set by Ada. The photos suggested south-east.', 'Ada']);
  assert.equal((await tap(before, { do: 'sides', room: 'r1', sides: [NW] })).status, 200);
  assert.equal((await tap(now, { do: 'sides', room: 'r5', sides: [SE] })).status, 200, 'who has seen it may say otherwise');
  const mine = await (await tap(await data(), { do: 'end', room: 'r2', end: 'none' })).json() as Answer;
  assert.match((await (await tap(before, { do: 'sides', room: 'r2', sides: [SE] }, true, ADA)).json() as Answer).not!, /^Not saved: \S+ said at \d\d:\d\d that none of the walls fits its photos\.$/); assert.equal(mine.rooms[2]!.end, 'none');
});

test('the home is read between two touches: the one finds its room, the other asks which of three', async () => {
  const { raw, data, tap, kept } = await home({ read: null }), first = await data();
  assert.deepEqual([first.read, first.of, R.shown(first).map((r) => r.id), first.photos.every((p) => p.in === 'unsorted')], ['soon', '', ['living', 'terrace', 'kitchen', 'bedroom'], true]);
  seedHome(raw, 'p_a', OF, { ...HOME, rooms: [...HOME.rooms, room('r6', ['bedroom'], 'Bedroom 3')] }, { 'site-a:1': 6 });
  const living = await (await tap(first, { do: 'sides', room: 'living', sides: [NW] })).json() as Answer;
  assert.deepEqual([living.room, living.rooms[0]!.sides, living.read], ['r1', [NW], 'yes']);
  const bedroom = await tap(first, { do: 'sides', room: 'bedroom', sides: [SE] }), now = await bedroom.json() as Answer;
  assert.deepEqual([bedroom.status, now.not, now.room, kept()], [409, 'Not kept: there are three bedrooms now.', null, 1]);
  assert.deepEqual(R.meant({ do: 'sides', room: 'bedroom', sides: [SE] }, first, now, now.not!)!.rooms, ['r2', 'r3', 'r6']);
  const garden = await tap(first, { do: 'sides', room: 'terrace', sides: [SE] }); assert.equal((await garden.json() as Answer).room, 'r5', 'the only one of its kind');
});

test('an address that is hidden, or a building nobody knows: the rooms and their photos, one honest sentence, and nothing of where it stands', async () => {
  for (const [made, why, which] of [
    [{ sun: null, facts: { street: null, number: null } }, 'Its ad gives no full address, so nobody can say which way its rooms face. The agent can tell you.', 'Ask the agent'],
    [{ sun: { why: 'none', building: null } }, 'The official map does not say which building this home is in.', 'Show which building it is'],
    [{ sun: { why: 'large', building: null, plan: null } }, 'Its building is over 2.000 m², and which of its walls are this home’s is not known.', undefined],
    [{ sun: null }, 'Which way its rooms face is not worked out yet. It comes by itself.', undefined],
  ] as Array<[Made, string, string | undefined]>) {
    const { data, html, tap } = await home(made), d = await data(), page = await html(), its = page.slice(page.indexOf('<div class="rms'), page.indexOf('</script>', page.indexOf('id="rooms-is"')));
    assert.deepEqual([d.why, d.which?.words, d.sides, d.ground, d.floor === null || d.sides.length === 0, d.score, d.rooms.length], [why, which, [], null, true, null, 5], why);
    assert.doesNotMatch(its, new RegExp(`${String(FX.row.lat).slice(0, 6).replace('.', '\\.')}|${String(FX.row.lon).slice(0, 5).replace('.', '\\.')}|"lat"|/tiles/`), 'no point, no tile'); assert.match(its, /class="rms bare"/); assert.doesNotMatch(words(page), /what is outside|Which side/);
    assert.equal((await tap(d, { do: 'name', room: 'r2', name: 'Lisa' })).status, 200, 'its rooms can still be put right');
  }
});

test('a home nobody has read is one list with one question; why it is not read is said, and no time is promised', async () => {
  const said = async (made: Made) => words(await (await home({ read: null, ...made })).html());
  const soon = await said({});
  assert.match(soon, /Living room: what is outside its window\? Find its window in the photos\..*The photos don’t show it.*6 photos, not sorted by room yet\. That comes by itself\. You can say it now\./); assert.doesNotMatch(soon, /within a day|No photo shows|unsorted/);
  assert.match(await said({ failed: true }), /6 photos, not sorted by room: the last try failed\. It is tried again by itself\. You can say it now\./);
  assert.match(await said({ facts: { status: 'gone' } }), /6 photos, not sorted by room\. The home is off the market, so nobody sorts them any more\./);
  assert.match(await said({ photos: 0 }), /Living room: what is outside its window\?.*None of these I don’t know.*This ad has no photos\./);
});

test('several flats in one ad, drawings alone, a photo furnished by computer and one of another flat say so', async () => {
  const shots = (over: Record<number, object>) => HOME.photos.map((p) => ({ ...p, ...over[p.n] }));
  const flats = words(await (await home({ read: { ...HOME, shows: 'several homes', photos: shots({ 2: { of: 'unknown' }, 4: { of: 'another', in: 'elsewhere' } }) } })).html());
  assert.match(flats, /This ad shows several flats\. Photos that may be of another one say so\./); assert.match(flats, /Perhaps another flat/); assert.match(flats, /Another flat in this ad/);
  const drawn = await home({ read: { ...HOME, shows: 'drawings only', photos: shots(Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, { real: 'drawn' }]))) } }), page = words(await drawn.html());
  assert.match(page, /These are drawings, not photos\. What they show outside may be made up\./); assert.equal(lineOf(await drawn.data(), 'r5'), 'Its drawings suggest south-east, not for certain. Photo 5 may be of the back.');
  assert.match(words(await (await home({ read: { ...HOME, photos: shots({ 2: { real: 'furnished' } }) } })).html()), /Furnished by computer/);
});

test('a home nobody photographed: the page says why its rooms have none, and nothing speaks of photos they do not have', async () => {
  const { data, html, tap } = await home({ read: DRAWN, sides: UNSEEN }), d = await data(), page = words(await html());
  assert.match(page, /The ad has no photos of its rooms\. The rooms it shows are drawn, and may be another flat’s\. Its rooms From the ad’s words and facts\./); assert.match(page, /Living room: what is outside its window\? No photo shows it\./);
  assert.deepEqual(d.rooms.map((r) => [r.name, r.line]), [['Living room', ''], ['Terrace', 'The ad says south.'], ['Bedroom', '']], 'what the first line says is not said again of each');
  const end = await (await tap(d, { do: 'end', room: 'r1', end: 'unseen' })).json() as Answer, none = await (await tap(end, { do: 'end', room: 'r2', end: 'none' })).json() as Answer;
  assert.deepEqual([lineOf(none, 'r1'), lineOf(none, 'r2')], ['Not known, you said.', 'None of the walls fits, you said.']);
  for (const [room, says] of [['r1', 'its side is not known'], ['r2', 'none of the walls fits']] as const) assert.match((await (await tap(d, { do: 'sides', room, sides: [SE] }, true, ADA)).json() as Answer).not!, new RegExp(`^Not saved: \\S+ said at \\d\\d:\\d\\d that ${says}\\.$`));
  const set = await (await tap(none, { do: 'sides', room: 'r1', sides: [SE] })).json() as Answer; assert.deepEqual([lineOf(set, 'r1'), set.score! > 0], ['Set by you.', true]);
  const old = await home({ read: DRAWN, sides: null }); assert.match(lineOf(await old.data(), 'r1'), /^Nobody has looked at its side yet\./);
});

test('a balcony that a photo shows only through its door says in which; a room whose photo a person put elsewhere is not said to be seen there', async () => {
  const balcony = (why: string | null) => ({ ...HOME, rooms: [...HOME.rooms, { ...room('r6', ['balcony'], 'Balcony'), why }] }), note = { r6: { sides: [SE], ad: null, says: [], sure: 70, how: 'view', named: null, photos: [2], why: 'The door in photo 2 is beside the window over the gardens.' } }, { left, notes } = sidesRead(1, OF);
  const made = { read: balcony('past the kitchen door in photo 2'), sides: { left: { ...left, r6: 'unsure' }, notes: { ...notes, ...note } } }, { data, html, after } = await home(made), its = (d: RoomsData, id: string) => d.rooms.find((r) => r.id === id)!, d = await data();
  assert.deepEqual([its(d, 'r6').where, its(d, 'r6').line], ['Past the kitchen door in photo 2.', 'The photos suggest south-east, not for certain. The door in photo 2 is beside the window over the gardens.'], 'they are not its own'); assert.match(words(await html()), /No photos of their own .*Balcony.*Past the kitchen door in photo 2 ?\./);
  assert.ok(d.rooms.filter((r) => r.id !== 'r6').every((r) => r.where === null));
  const moved = await after({ do: 'move', photo: printOf(3), to: 'r1' }); assert.deepEqual([its(moved, 'r2').photos, its(moved, 'r2').where], [[], null]);
  const own = await after({ do: 'move', photo: printOf(5), to: 'r6' }); assert.deepEqual([its(own, 'r6').photos, its(own, 'r6').where, its(own, 'r5').where], [[5], null, null]);
});

test('what was said of a room whose photos have all left the ad is told as kept and not counting, by who said it', async () => {
  const { raw, env, data, html, after } = await home(); assert.equal((await data()).lost, null);
  await after({ do: 'sides', room: 'r2', sides: [SE] }); await after({ do: 'name', room: 'r5', name: 'Roof garden' });
  // Its ad is put up anew, and read: another living room and another bathroom are all that it shows.
  const again = (rooms: string[]) => seedHome(raw, 'p_a', OF + 50_000, { ...HOME, rooms: HOME.rooms.filter((r) => rooms.includes(r.id)), photos: HOME.photos.filter((p) => rooms.includes(p.in)).map((p) => ({ ...p, print: printOf(p.n + 40) })) }, { 'site-a:1': 6 });
  again(['r1', 'r4']); const one = await data();
  assert.equal(one.lost, 'What you said of Bedroom 1 and Roof garden is kept, but none of their photos is left, so it counts for nothing.'); assert.match(words(await html()), /it counts for nothing\. Add a room/);
  assert.match((await data('/p/p_a/rooms', ADA)).lost!, /^What \S+ said of Bedroom 1 and /, 'by the name the other knows');
  await saveTouch(env, 'p_a', ADA, { do: 'sides', room: 'r1', sides: [NW] }, NOW + 5, null); assert.match((await data()).lost!, /^What was said of Bedroom 1 and /, 'of two people it does not say which');
});

test('the floor: who says so, and a side that is built against there', async () => {
  const { data, tap } = await home({ sun: { sides: STEPPED }, sides: { rooms: { r1: [NE] }, left: { r2: 'unsure', r3: 'missing', r5: 'missing' }, notes: { ...sidesRead(1, OF).notes, r1: { ...sidesRead(1, OF).notes.r1, sides: [NE] }, r2: { ...sidesRead(1, OF).notes.r2, sides: [NE], ad: null, says: [] } } } }), first = await data();
  assert.deepEqual([first.floor!.line, lineOf(first, 'r2')], ['Not in the ad. Shown for the 1st floor', 'Its photos show north-east, but on the 1st floor that side is built against. The plan in photo 6 has it on the street.']);
  const low = await (await tap(first, { do: 'floor', floor: 2 })).json() as Answer; assert.deepEqual([low.floor!.line, low.last?.words], ['2nd floor, set by you', 'floor']);
  const high = await (await tap(low, { do: 'floor', floor: 3 })).json() as Answer, set = await (await tap(high, { do: 'sides', room: 'r2', sides: [NE] })).json() as Answer, closed = await (await tap(set, { do: 'floor', floor: 1 })).json() as Answer, r = closed.rooms.find((q) => q.id === 'r2')!;
  assert.deepEqual([r.line, r.sides, r.closed], ['You said north-east. On the 1st floor that side is built against.', [], [NE]]);
  const wall = FX.row.sides.map((s) => ({ ...s, walls: s.walls.map((w) => [...w.slice(0, 4), 2]) })), shut = await home({ sun: { sides: wall } }), at = await (await shut.tap(await shut.data(), { do: 'floor', floor: 1 })).json() as Answer;
  assert.ok(at.rooms.every((q) => !q.can.length)); assert.match(words(await shut.html()), /On the 1st floor every wall of its building stands against another\. Is the floor right\?/);
  for (const [floor, line] of [[5, '4th floor, the building’s highest. The ad says 5th'], [9, 'The ad says 9th, but this building has no 9th floor. Shown for the 1st floor'], [3, '3rd floor, from the ad']] as const) assert.equal((await (await home({ ad: { floor } })).data()).floor!.line, line);
});

test('a house has no floor to set, and each of its rooms has its own', async () => {
  const d = await (await home({ facts: { type: 'house' }, sun: { top: 2 }, read: { ...HOME, rooms: HOME.rooms.map((r) => ({ ...r, floor: r.is.includes('bedroom') ? 1 : 0 })) } })).data();
  assert.deepEqual([d.house, d.floor, d.rooms.map((r) => r.level)], [true, null, [0, 0, 1, 1, 0]]);
});

test('what a person puts right about a room is on the page, and a room there is after all says who denied it', async () => {
  const { data, tap, html } = await home(); let d = await data();
  for (const t of [{ do: 'name', room: 'r2', name: 'Lisa <b>' }, { do: 'join', room: 'r3', into: 'r2' }, { do: 'add', is: ['office'], id: 'habcdefgh' }, { do: 'move', photo: printOf(4), to: 'r1' }, { do: 'out', room: 'r4' }] as PageTouch[]) { const r = await tap(d, t); assert.equal(r.status, 200, JSON.stringify(t)); d = await r.json() as Answer; }
  assert.deepEqual(d.rooms.map((r) => [r.id, r.name, r.photos.length]), [['r1', 'Living room and kitchen', 3], ['r5', 'Terrace', 1], ['r2', 'Lisa <b>', 1], ['habcdefgh', 'Study', 0]]);
  const page = await html(); assert.match(page, /Lisa &#60;b&#62;/); assert.doesNotMatch(page, /Lisa <b>/); assert.match(words(page), /Study.*Added by hand\./);
  const unread = await home({ read: null }), before = await unread.data(), gone = await (await unread.tap(before, { do: 'out', room: 'terrace' })).json() as Answer; assert.ok(!gone.rooms.some((r) => r.id === 'terrace'));
  seedHome(unread.raw, 'p_a', OF, HOME, { 'site-a:1': 6 });
  const read = await unread.data(), terrace = read.rooms.find((r) => r.id === 'r5')!; assert.deepEqual([terrace.denied, terrace.line], [true, 'You said this home has none, but photo 5 shows one.']); assert.match(words(await unread.html()), /It has no terrace/);
});

test('what was read from an ad is words, never markup, on the page and in the data it carries', async () => {
  const bad = '</script><img src=x onerror=alert(1)> & "zon"', { html, data } = await home({ read: { ...HOME, rooms: HOME.rooms.map((r) => ({ ...r, says: bad, seen: bad })), photos: HOME.photos.map((p) => ({ ...p, sees: p.n === 1 ? bad : p.sees })) }, sides: { notes: { ...sidesRead(1, OF).notes, r1: { ...sidesRead(1, OF).notes.r1, why: bad } } } }), page = await html();
  assert.doesNotMatch(page, /<img src=x/); assert.match(page, /&#60;img src=x onerror=alert\(1\)&#62; &#38; &#34;zon&#34;/);
  assert.deepEqual(carried(page).data, await data());
});

test('the address names a room by its id in this very reading or by its kind, and one of another reading opens at the top', async () => {
  const { html, data } = await home(), of = encodeURIComponent((await data()).of!), at = async (q: string) => { const is = carried(await html(`/p/p_a/rooms${q}`)); return [is.cur, is.asked]; };
  assert.deepEqual([await at(''), await at(`?room=r2&of=${of}`), await at('?room=r2'), await at('?room=terrace'), await at('?room=kitchen'), await at('?room=r2&of=older'), await at('?room=cellar')], [['r1', false], ['r2', true], ['r2', true], ['r5', true], ['r1', true], ['r1', false], ['r1', false]]);
});

test('the address of before leads here with what it asked; its touches, which a phone may have kept, are still taken', async () => {
  const { see, send, data, kept } = await home(), old = (more: Array<[string, string]>, live = true) => send(more, live, OWNER, '/p/p_a/sides');
  const to = await see('/p/p_a/sides?room=kitchen'); assert.deepEqual([to.status, to.headers.get('location')], [303, '/p/p_a/rooms?room=kitchen']);
  const a = await old([['room', 'living'], ['side', NW], ['on', '1']]); assert.deepEqual([a.status, a.headers.get('x-live'), await a.text()], [200, '1', ''], 'an answer without parts makes a page of before load anew');
  assert.deepEqual((await data()).rooms[0]!.sides, [NW, SE].sort((x, y) => KEYS.indexOf(x) - KEYS.indexOf(y)), 'a wall more than the one it was read on');
  assert.deepEqual([(await old([['room', 'terrace'], ['none', '1']], false)).headers.get('location'), (await old([['floor', '4']], false)).headers.get('location')], ['/p/p_a/rooms?room=terrace', '/p/p_a/rooms#floor']);
  for (const wrong of [[], [['room', 'cellar'], ['side', SE], ['on', '1']], [['room', 'living']], [['room', 'living'], ['side', 'north'], ['on', '1']], [['room', 'living'], ['side', SE], ['on', 'yes']], [['floor', '-1']], [['floor', 'top']], [['undo', 'x']], [['building', 'a b']]] as Array<Array<[string, string]>>) assert.equal((await old(wrong)).status, 400, JSON.stringify(wrong));
  assert.equal(kept(), 1); assert.equal((await old([['room', 'living'], ['side', SE], ['on', '1'], ['person', 'u_someone000']])).status, 409);
});

test('a home joined to another answers for it, one that is none says so, and signed out is the way in', async () => {
  const { env, raw, see, send, data } = await home();
  raw.exec(`INSERT INTO properties (id, postcode, street, number, type, status, merged_into, first_seen, last_seen) VALUES ('p_old', '2800', 'Voorbeeldstraat', '12', 'apartment', 'for_sale', 'p_a', 1, 1)`);
  const old = await see('/p/p_old/rooms?room=r2'); assert.deepEqual([old.status, old.headers.get('location')], [303, '/p/p_a/rooms?room=r2']); assert.equal((await data('/p/p_old/rooms')).id, 'p_a');
  const got = await send(R.fields(await data(), { do: 'sides', room: 'r5', sides: [SE] }), true, OWNER, '/p/p_old/rooms'); assert.deepEqual([(await got.json() as Answer).id, (await data()).rooms[1]!.sides], ['p_a', [SE]]);
  assert.deepEqual([(await see('/p/p_none/rooms')).status, (await see('/p/p_none/rooms', true)).status, (await send([['do', 'floor'], ['floor', '1']], true, OWNER, '/p/p_none/rooms')).status], [404, 404, 404]);
  assert.equal((await browse(env, '/p/p_a/rooms', { headers: {} })).status, 303); assert.equal((await browse(env, '/p/p_a/rooms', { method: 'PUT', headers: { cookie: await session(env) } })).status, 405);
});

test('its rooms are the home’s for everybody: who is in no hunt of the reader’s has no name, and the hunt one came from is kept through every link', async () => {
  const { env, raw, tap, data } = await home(), [MOM, HERS, MOMS] = ['u_mom0000000', 'h_hers000000', 'h_mom0000000'];
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' }); seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] }); seedHunt(raw, { id: HERS, name: 'Mom alone', members: [[MOM, true, 2]] });
  assert.equal((await tap(await data(), { do: 'sides', room: 'r5', sides: [SE] })).status, 200);
  const page = await (await browse(env, `/p/p_a/rooms?c=${HERS}`, { headers: { cookie: await session(env, MOM) } })).text(), d = carried(page).data;
  assert.deepEqual([lineOf(d, 'r5'), d.last?.who, d.back.href], ['Set by hand.', 'Somebody', `/p/p_a?c=${HERS}#sun`]);
  assert.deepEqual([...new Set([...page.matchAll(/<form method="post" action="(\/p\/p_a\/rooms[^"]*)"/g)].map((m) => m[1]))], [`/p/p_a/rooms?c=${HERS}`]);
});

test('the page’s own script: one file, named by what is in it, kept for good, asked for by the page that holds the rooms', async () => {
  const { env, see, html } = await home(), got = await see(ROOMS_SCRIPT.path), text = await got.text();
  assert.doesNotThrow(() => new Function(text)); assert.doesNotMatch(text, /<\/script/);
  assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('cache-control')], [200, 'text/javascript; charset=utf-8', 'private, max-age=31536000, immutable']);
  assert.ok((await html()).includes(ROOMS_SCRIPT.path)); assert.equal(scriptFile('/rooms-0ldn4me0.css'), null); assert.notEqual((await browse(env, ROOMS_SCRIPT.path, { headers: {} })).status, 200);
});
