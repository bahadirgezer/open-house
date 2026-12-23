// Rooms and sun, on a home's page (sun.ts): what it says in every state a home can be in, and where each of its rows leads. The page it leads to is
// rooms.test.ts's, which building it is which-building.test.ts's. And the page of before, /p/{id}/sides, whose touches are still taken.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { browse, seedHunt, seedPerson, session } from '../lib/testdb.ts';
import { FX, HOME, sidesRead, STEPPED } from '../lib/sun-fixture.ts';
import { K } from '../lib/sun.ts';
import { scriptFile } from '../lib/scripts.ts';
import { SUN_FILE, SUN_SCRIPT } from '../lib/sun-client.ts';
import { SUN_CSS } from '../lib/sun-style.ts';
import { inOne } from './sun.ts';
import { DRAWN, NE, NW, OF, roomsHome as home, SE, UNSEEN, wordsOf, type Made } from './home-fixture.ts';

/** The part on a home's page, and its words. */
const partOf = (html: string) => /<section class="sun"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';
const says = async (made: Made) => wordsOf(partOf(await (await home(made)).html('/p/p_a')));
const notes = sidesRead(1, OF).notes as Record<string, Record<string, unknown>>;

test('a home with no sides says why in one sentence, and offers what a person can do about it', async () => {
  const plan = { ...FX.plan, home: undefined };
  for (const [made, words] of [
    [{ sun: null }, 'Rooms and sun Which way its rooms face is not worked out yet. It comes by itself. Photos by room'],
    [{ sun: null, facts: { street: null, number: null } }, 'Rooms and sun Its ad gives no full address, so nobody can say which way its rooms face. The agent can tell you. Ask the agent Photos by room'],
    [{ sun: { why: 'none', building: null, plan } }, 'Rooms and sun The official map does not say which building this home is in. Show which building it is Photos by room'],
    [{ sun: { why: 'none', building: null, plan: null } }, 'Rooms and sun The official map does not say which building this home is in. Photos by room'],
    [{ sun: { why: 'address', building: null, plan: null } }, 'Rooms and sun The official register does not know this address, so its building is not known. Photos by room'],
    [{ sun: { why: 'two', building: null, plan: null } }, 'Rooms and sun The official register has this address between two buildings. Photos by room'],
    [{ sun: { why: 'large', building: null, plan } }, 'Rooms and sun Its building is over 2.000 m², and which of its walls are this home’s is not known. Photos by room'],
    [{ sun: null, facts: { postcode: '1300' } }, 'Rooms and sun Nobody can say which way its rooms face: the official maps are of Flanders and Brussels only. Photos by room'],
    [{ sun: null, read: null }, 'Rooms and sun Which way its rooms face is not worked out yet. It comes by itself.'],
    [{ sun: null, read: null, facts: { status: 'gone' } }, ''],                 // nothing is promised of a home that is gone
  ] as Array<[Made, string]>) assert.equal(await says(made), words, JSON.stringify(made).slice(0, 80));
  assert.match(await says({ facts: { status: 'gone' } }), /^Rooms and sun 80 of 100 /, 'one that was worked out before it went keeps its sun');
  const none = partOf(await (await home({ sun: { why: 'none', building: null, plan } })).html('/p/p_a')); assert.match(none, /href="\/p\/p_a\/rooms\?building="[^>]*>Show which building it is</);
  assert.match(partOf(await (await home({ sun: null, facts: { number: null } })).html('/p/p_a')), /<a class="btn line" href="https:\/\/portal\.test\/ad" target="_blank" rel="noreferrer">Ask the agent</);
});

test('the score, the year of its rooms, the way to the sun map, and a row a room with its photo, its side, its sun and its points', async () => {
  const { html, data } = await home(), part = partOf(await html('/p/p_a')), of = encodeURIComponent((await data()).of!);
  assert.match(wordsOf(part), new RegExp('^Rooms and sun 80 of 100 Open the sun map Read from the photos\\. Touch a room to see why\\. '
    + '2 photos Living room and kitchen South-east: gardens, then houses 4 hours a day in December, up to 9 in June 65 of 65 points '
    + 'Terrace Probably south-east: gardens, then houses No evening sun, up to 10 hours a day in June · is that right\\? 15 of 35 points '
    + 'Bedroom 1 North-west: the street No morning sun, up to 5 hours a day in June '
    + 'Bedroom 2 Which side\\? No photo shows it Floor .* Also Bathroom '));
  assert.deepEqual([...part.matchAll(/<a class="rw" id="rw-(\w+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]), ['r1', 'r5', 'r2', 'r3'].map((r) => [r, `/p/p_a/rooms?room=${r}&amp;of=${of}`]));
  assert.match(part, /<img[^>]+src="https:\/\/img\.test\/1\/1\.jpg"/); assert.match(part, /href="[^"]*back=1[^"]*">Open the sun map</);
  const year = JSON.parse(/data-year="([^"]+)"/.exec(part)![1]!.replace(/&quot;/g, '"')) as { rooms: Array<{ name: string; sky: string; say: string }> };
  assert.deepEqual(year.rooms.map((r) => [r.name, r.sky.length]), [['Living room and kitchen', K.MANY], ['Terrace (probably)', K.MANY], ['Bedroom 1', K.MANY]], 'each with its skyline');
});

test('a side a person said is said to be theirs, one the map gives the map’s, and where the ad says otherwise so does the row', async () => {
  const { html, after, data } = await home({ sides: { notes: { ...notes, r1: { ...notes.r1, ad: 'differs', says: [180] } } } }), row = async (id: string) => wordsOf(new RegExp(`<a class="rw" id="rw-${id}"[\\s\\S]*?</a>`).exec(partOf(await html('/p/p_a')))![0]);
  assert.match(await row('r1'), /^2 photos Living room and kitchen South-east: .* up to 9 in June · the ad says south 65 of 65 points$/);
  await after({ do: 'sides', room: 'r5', sides: [SE] }); assert.match(await row('r5'), /^Terrace South-east: .* · set by you 15 of 35 points$/);
  await after({ do: 'end', room: 'r3', end: 'none' }); assert.match(await row('r3'), /^Bedroom 2 Side not known None of the walls fits, you said$/);
  assert.doesNotMatch(wordsOf(partOf(await html('/p/p_a'))), /Which side\?/, 'answered, it is no question any more');
  await after({ do: 'sides', room: 'r1', sides: [] }); await after({ do: 'end', room: 'r1', end: 'unseen' });
  assert.match(wordsOf(partOf(await html('/p/p_a'))), /^Rooms and sun Say which side the living room is on, and this home gets its sun and its score\. /); assert.equal((await data()).score, null);
  const house = await says({ facts: { type: 'house' }, read: null, sides: null }); assert.match(house, /Garden South-east: .* · from the map/); assert.doesNotMatch(house, / Floor /, 'a house has none to set');
});

test('rooms with the same sun share a picture, and a home with many has a row for those of its score and those that ask', async () => {
  const { html, after } = await home(); await after({ do: 'sides', room: 'r5', sides: [SE] }); await after({ do: 'sides', room: 'r2', sides: [SE] }); await after({ do: 'sides', room: 'r3', sides: [SE] });
  assert.match(partOf(await html('/p/p_a')), /&quot;name&quot;:&quot;Living room and kitchen, bedroom 1, bedroom 2&quot;/, 'the terrace sees more of the sky than a window');
  const more = Array.from({ length: 5 }, (_, i) => ({ id: `r${i + 6}`, is: ['bedroom'], name: `Bedroom ${i + 3}`, floor: 1, m2: null, from: 'photos', seen: null, says: null, light: null, why: null }));
  const big = await home({ facts: { type: 'house' }, read: { ...HOME, rooms: [...HOME.rooms, ...more] }, sides: { rooms: { r1: [SE], r2: [NW], ...Object.fromEntries(more.map((r) => [r.id, [NW]])) }, left: { r3: 'missing', r5: 'unsure' }, notes: { ...notes, ...Object.fromEntries(more.map((r) => [r.id, notes.r2])) } } }), part = partOf(await big.html('/p/p_a'));
  assert.deepEqual([...part.matchAll(/id="rw-(\w+)"/g)].map((m) => m[1]), ['r1', 'r5', 'r3']); assert.match(wordsOf(part), / Also Bedroom 1, 3, 4, 5, 6 and 7, bathroom /);
  assert.deepEqual([inOne(['Bedroom 3', 'Bedroom 4', 'Bathroom']), inOne(['Kitchen', 'Study']), inOne(['Bedroom 2'])], ['Bedroom 3 and 4, bathroom', 'Kitchen, study', 'Bedroom 2']);
});

test('of a home with many rooms each place outdoors has a row, three at most, those that count and those that ask first', async () => {
  const out = (n: number, name: string) => ({ id: `r${n}`, is: ['terrace'], name, floor: 1, m2: null, from: 'photos', seen: null, says: null, light: null, why: null }), beds = [6, 7].map((n) => ({ ...out(n, `Bedroom ${n}`), is: ['bedroom'] }));
  const rows = async (more: ReturnType<typeof out>[], sides: Record<string, string[]>, left: Record<string, string> = {}) => {
    const { html } = await home({ facts: { type: 'house' }, read: { ...HOME, rooms: [...HOME.rooms, ...beds, ...more] }, sides: { rooms: { r1: [SE], r2: [NW], r3: [NW], r6: [NW], r7: [NW], ...sides }, left, notes: Object.fromEntries(['r1', 'r2', 'r3', 'r5', 'r6', 'r7', ...more.map((r) => r.id)].map((id) => [id, notes.r2])) } });
    const part = partOf(await html('/p/p_a')); return [[...part.matchAll(/id="rw-(\w+)"/g)].map((m) => m[1]), / Also ([^<]*?) *$/.exec(wordsOf(part))?.[1]];
  };
  assert.deepEqual((await rows([out(8, 'Side terrace')], { r5: [SE], r8: [NW] }))[0], ['r1', 'r8', 'r5'], 'the one with the evening counts, the other has its row too');
  const [four, also] = await rows([out(8, 'Side terrace'), out(9, 'Roof terrace'), out(10, 'Balcony')], { r5: [NW], r8: [NW], r9: [SE] }, { r10: 'unsure' });
  assert.deepEqual(four, ['r1', 'r5', 'r10', 'r8']); assert.match(also as string, /roof terrace/i, 'the fourth has the least of it, and is named');
});

test('two buttons beside each other keep their distance, also where a phone puts one under the other', async () => {
  const { html } = await home({ sun: { why: 'none', building: null, plan: { ...FX.plan, home: undefined } } }), part = partOf(await html('/p/p_a'));
  assert.match(part, /<div class="s-do"><a class="btn line" [^>]*>Show which building it is<\/a> <a class="btn line" [^>]*>Photos by room<\/a> <\/div>/); assert.match(SUN_CSS, /\.s-do\{display:flex;flex-wrap:wrap;gap:8px\}/);
});

test('nobody has sorted its photos: the five rooms by name, and the first of them is asked', async () => {
  const { html, after } = await home({ read: null }), part = partOf(await html('/p/p_a'));
  assert.match(wordsOf(part), /^Rooms and sun Say which side the living room is on, .* Open the sun map Its photos are not sorted by room yet\. Living room Which side\? .*Terrace Which side\? .*Kitchen Which side\? .*Bedroom Which side\? .*Floor /);
  assert.deepEqual([...part.matchAll(/id="rw-(\w+)"/g)].map((m) => m[1]), ['living', 'terrace', 'kitchen', 'bedroom']); assert.doesNotMatch(part, /class="th"|<img|Photos by room/);
  await after({ do: 'sides', room: 'living', sides: [SE] }); assert.match(wordsOf(partOf(await html('/p/p_a'))), /^Rooms and sun 100 of 100 .*Living room South-east: houses, 34 m .* · set by you 45 of 45 points/);
});

test('no photo is of any of its rooms: that is said, and there is no place kept for one', async () => {
  const { html } = await home({ read: DRAWN, sides: UNSEEN }), page = await html('/p/p_a'), part = partOf(page), words = wordsOf(part);
  assert.match(words, /Open the sun map The ad has no photos of its rooms\. Living room Which side\? Terrace Which side\? The ad says south Bedroom Which side\? Floor /); assert.doesNotMatch(part, /class="th"|class="rw"/); assert.doesNotMatch(page, />By room</);
  assert.match(await (await home()).html('/p/p_a'), />By room</, 'the photos lead to the rooms where they stand by room');
  assert.match(await says({ read: DRAWN, sun: null }), /It comes by itself\. Its rooms$/);
  assert.match(await says({ read: { ...HOME, rooms: [], photos: HOME.photos.map((p) => ({ ...p, in: 'front' })) }, sides: null }), /The ad has no photos of its rooms\. Its rooms Floor /, 'one without rooms still leads to where they are added');
});

test('the floor: who says so; and where every wall is built against, that alone', async () => {
  const floor = async (made: Made) => / Floor (.*?) (Also|No map|Trees|Hours|A building)/.exec(await says(made))![1];
  assert.equal(await floor({ facts: { box: '101' } }), '1st, from its box number'); assert.equal(await floor({}), 'Not in the ad. Shown for the 1st'); assert.equal(await floor({ ad: { floor: 3 } }), '3rd, from the ad');
  assert.equal(await floor({ ad: { floor: 5 } }), '4th, the building’s highest. The ad says 5th'); assert.equal(await floor({ ad: { floor: 9 } }), 'The ad says 9th, but this building has no 9th floor. Shown for the 1st');
  const seen = { rooms: { r1: [NE] }, left: { r2: 'missing', r3: 'missing', r5: 'missing' }, notes: { ...notes, r1: { ...notes.r1, sides: [NE] } } };
  const { html, after } = await home({ sun: { sides: STEPPED }, sides: seen, ad: { floor: 3 } }); assert.match(wordsOf(partOf(await html('/p/p_a'))), /Living room and kitchen North-east: houses, 7 m /);
  await after({ do: 'floor', floor: 1 }); assert.match(wordsOf(partOf(await html('/p/p_a'))), /Living room and kitchen Which side\? Its photos show north-east, but on the 1st floor that side is built against .* Floor 1st, set by you\. The ad says 3rd /);
  const shut = await home({ sun: { sides: FX.row.sides.map((s) => ({ ...s, walls: s.walls.map((w) => [...w.slice(0, 4), 2]) })) }, ad: { floor: 1 } });
  assert.equal(wordsOf(partOf(await shut.html('/p/p_a'))), 'Rooms and sun On the 1st floor every wall of its building stands against another. Floor 1st, from the ad Photos by room');
});

test('what the hours do not know is said once, under them', async () => {
  const said = async (sun: object) => /[^.]* newer than the official heights: [^.]*\./.exec(await says({ sun: { ...sun } }))?.[0].trim();
  assert.deepEqual([await said({ top: 4, guessed: 0 }), await said({ top: 4, guessed: 1 }), await said({ top: 4, guessed: 3 })], [undefined, 'A building close by is newer than the official heights: its height is a guess.', '3 buildings close by are newer than the official heights: their heights are a guess.']);
  assert.deepEqual([await said({ top: null, guessed: 1 }), await said({ top: null, guessed: 2 }), await said({ top: null, guessed: 4 })], ['Its building may be newer than the official heights: its height is a guess.', 'Its building and another close by may be newer than the official heights: their heights are a guess.', 'Its building and 3 others close by may be newer than the official heights: their heights are a guess.']);
  const { html, after } = await home(); assert.match(wordsOf(partOf(await html('/p/p_a'))), /If a balcony hangs right above, it takes most of June’s sun: no map shows them\. Trees stand before the living room and kitchen\. .* Hours are for a clear day\. /);
  assert.doesNotMatch(await says({ read: null }), /Hours are|balconies/, 'and not where there are none');
  await after({ do: 'floor', floor: 4 }); assert.doesNotMatch(wordsOf(partOf(await html('/p/p_a'))), /balconies/, 'under the roof nothing hangs over it');
  for (const [top, own] of [[2, true], [0, false]] as const) assert.equal(/Each room’s hours are for its own floor\./.test(await says({ facts: { type: 'house' }, sun: { top }, read: { ...HOME, rooms: HOME.rooms.map((r) => ({ ...r, floor: r.is.includes('bedroom') ? 1 : 0 })) } })), own, `highest floor ${top}`);
  const house = await home({ facts: { type: 'house' }, sun: { top: 2 }, read: null, sides: null }); await house.after({ do: 'sides', room: 'living', sides: [SE] }); await house.after({ do: 'sides', room: 'bedroom', sides: [SE] });
  assert.match(wordsOf(partOf(await house.html('/p/p_a'))), /The bedroom’s hours are for the first floor, the others’ for the ground floor\./);
});

test('what was read from an ad is words here too, and the hunt one came from is kept through every link', async () => {
  const { env, raw, html, after } = await home({ read: { ...HOME, rooms: HOME.rooms.map((r) => ({ ...r, name: r.id === 'r2' ? 'Bed <img src=x>' : r.name })) } }), [MOM, HERS, MOMS] = ['u_mom0000000', 'h_hers000000', 'h_mom0000000'];
  assert.doesNotMatch(partOf(await html('/p/p_a')), /<img src=x/); await after({ do: 'sides', room: 'r5', sides: [SE] });
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' }); seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] }); seedHunt(raw, { id: HERS, name: 'Mom alone', members: [[MOM, true, 2]] });
  const part = partOf(await (await browse(env, `/p/p_a?c=${HERS}`, { headers: { cookie: await session(env, MOM) } })).text());
  assert.match(wordsOf(part), /Terrace South-east: .* · set by hand /, 'by someone who is not in their hunt');
  const links = [...part.matchAll(/href="(\/p\/p_a\/rooms[^"]*)"/g)].map((m) => m[1]!); assert.ok(links.length > 4 && links.every((h) => h.includes(`c=${HERS}`)), links.join(' '));
});

test('a touch still on its way when its page was left: the home’s page is told once it is kept, and draws this part anew', async () => {
  const { html } = await home(), page = await html('/p/p_a'), js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
  const sidesOf = new Function(`return ${/sidesOf=(it=>\{.*?\});/.exec(js)![1]}`)() as (it: { url: string }) => string;
  assert.deepEqual(['/p/p_a/rooms?c=h_1', '/p/p_a/rooms', '/p/p_a/sides', '/p/p_a/note'].map((url) => sidesOf({ url })), ['p_a', 'p_a', 'p_a', '']);
  assert.match(SUN_FILE, /doc\.addEventListener\('late',function\(e\)\{/); assert.match(page, /<section class="sun" id="sun" data-sun data-of="p_a">/, 'which it finds by the home');
});

test('the script of the sun: one file, named by what is in it, kept for good, and only for who is signed in', async () => {
  const { env, see, html } = await home(), got = await see(SUN_SCRIPT.path);
  assert.doesNotThrow(() => new Function(SUN_FILE)); assert.doesNotMatch(SUN_FILE, /<\/script|undefined\(/);
  assert.deepEqual([got.status, got.headers.get('content-type'), got.headers.get('cache-control'), await got.text()], [200, 'text/javascript; charset=utf-8', 'private, max-age=31536000, immutable', SUN_FILE]);
  assert.equal((await see('/sun-0ldn4me0.js')).headers.get('cache-control'), 'no-store', 'a page from before a deploy gets today’s, not kept under the old name');
  for (const none of ['/sun-.js', '/sun-0ldn4me0.css', '/moon-0ldn4me0.js', '/map-0ldn4me0.js']) assert.equal(scriptFile(none), null, none);
  assert.notEqual((await browse(env, SUN_SCRIPT.path, { headers: {} })).status, 200); assert.ok((await html('/p/p_a')).includes(SUN_SCRIPT.path), 'the home’s page asks for it');
  // The same sums as the words beside the picture: the kit inside the file, run by itself.
  const kit = runInNewContext(`${/var K=\((function[\s\S]*?)\)\(\);\n/.exec(SUN_FILE)![0].replace('var K=', 'K=')}K`, {}) as typeof K;
  assert.deepEqual([...kit.sunAt(172, 13.5, 51.03, 4.48)].map((v) => Math.round(v * 100)), [...K.sunAt(172, 13.5, 51.03, 4.48)].map((v) => Math.round(v * 100)));
});
