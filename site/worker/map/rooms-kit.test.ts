// The page of rooms as its server draws it and its script draws it again: what stands in every state of a home, what a touch sends, and what it is said
// to have done.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Kind, RoomsData } from '../lib/rooms.ts';
import { ROOMS_CSS } from '../lib/rooms-style.ts';
import { home, photo, room, side, SIDES, unread, view } from './rooms-fixture.ts';
import { roomsKit, type MapFrame, type PageTouch, type Press, type PressBefore, type RoomsKit } from './rooms-kit.ts';

// As the phone has it: its own source, with nothing of what stands beside it in the file.
const K = new Function(`var __name=function(f){return f};return (${String(roomsKit)})()`)() as RoomsKit;
const plain = (html: string) => html.replace(/<noscript>[^]*?<\/noscript>/g, '').replace(/<select[^]*?<\/select>/g, '').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();
const choices = (html: string) => [...html.matchAll(/data-side="([^"]+)" aria-pressed="(\w+)"/g)].map((m) => `${m[1]}${m[2] === 'true' ? '*' : ''}`);
const at = (d: RoomsData, id: string) => d.rooms.find((r) => r.id === id)!;
const part = (html: string, id: string) => { const from = html.indexOf(`id="${id}"`); assert.ok(from > 0, id); return html.slice(html.lastIndexOf('<', from), html.indexOf('</section>', from)); };

test('the rooms with photos stand first, each with its side and why; those no photo shows in one place after them', () => {
  const d = home(), list = K.sections(d, view());
  assert.deepEqual([...list.matchAll(/class="(?:sec|np)[^"]*" id="([^"]+)"/g)].map((m) => m[1]), ['r1', 'r2', 'r4', 'r5', 'r6', 'unseen', 'r3', 'others', 'floor']);
  assert.match(plain(part(list, 'r1')), /^Living room Change West: the street · sun from 14:00 in June The street is seen through its window in photo 1 \. Another side/);
  assert.match(plain(part(list, 'r4')), /^Bedroom, green wall Change Probably east: gardens, then houses/);
  assert.match(plain(part(list, 'r2')), /^Kitchen, white Change Which side\? 3 Outside: a brick wall/, 'why it is open stands in its question, once');
  assert.match(plain(part(list, 'r3')), /The ad names it\. Which side\?/);
  assert.doesNotMatch(plain(part(list, 'r6')), /side|Not known/i);
  assert.match(part(list, 'r1'), /data-big="1" href="#ph1">1</, 'a photo a sentence names is a way to it');
});
test('a photo is drawn from the site it is on, or from this one’s own /photos/, and from nowhere else', () => {
  const drawn = (src: string) => /<img src="([^"]*)"/.exec(K.img(photo(1, 'r1', { src }), 'A room'))?.[1];
  for (const src of ['https://photos.example/1.jpg', '/photos/1234567/1.jpg']) assert.equal(drawn(src), src);
  for (const src of ['http://photos.example/1.jpg', '//photos.example/1.jpg', '/logout', '/photos', 'javascript:alert(1)', 'data:image/png;base64,AA']) assert.equal(drawn(src), undefined, src);
});
test('a room shows what is outside first, and an empty room before the same one furnished by computer', () => {
  const d = home();
  assert.deepEqual(K.photosOf(d, at(d, 'r4')).map((p) => p.n), [5, 4]);
  assert.match(plain(part(K.sections(d, view()), 'r4')), /Furnished by computer\. Outside: trees/);
  assert.deepEqual(K.inOrder(d), [1, 2, 3, 5, 4, 6, 7, 9, 8]);
});
test('the floor plan stands among the photos of a room that is asked; of a room no photo shows in its question alone, so that the list never moves for it; and only the first has an id', () => {
  const d = home();
  assert.match(part(K.sections(d, view()), 'r5'), /Floor plan/);
  assert.doesNotMatch(part(K.sections(d, view()), 'r3'), /Floor plan/);
  assert.equal(K.sections(d, view({ cur: 'r3', opened: 'r3' })).replace(/ aria-current="true"/g, ''), K.sections(d, view()).replace(/ aria-current="true"/g, '')); assert.match(K.dock(d, view({ cur: 'r3' })), /class="skt" data-big="8"/);
  assert.equal(K.sections(d, view({ cur: 'r3' })).match(/id="ph8"/g)!.length, 1);
});
test('the choices keep one order in every room, the street first and then round the compass; who suggests one is said on it', () => {
  const d = home(), asked = K.dock(d, view({ cur: 'r2' }));
  assert.deepEqual(choices(asked), ['270s', '0', '90', '180']);
  assert.deepEqual(choices(K.dock(d, view({ cur: 'r5' }))), ['270s', '0', '90', '180']);
  assert.match(plain(asked), /^Kitchen: what is outside its window\? Its photos suggest east or south, not for certain\./);
  assert.match(plain(asked), /Gardens, then houses East As in the photos A yard South As in the ad and the photos/);
  assert.match(plain(K.dock(d, view({ cur: 'r5' }))), /^Bedroom, bunk bed: what is outside its window\?/, 'two of a kind have their whole name');
  assert.match(plain(K.dock(d, view({ cur: 'r3' }))), /what does it look out on\?/);
});
test('a room with a side asks nothing until it is touched; then the side it has is marked and can stay', () => {
  const d = home();
  assert.equal(K.dock(d, view({ cur: 'r1' })), '');
  const again = K.dock(d, view({ cur: 'r1', opened: 'r1' }));
  assert.deepEqual(choices(again), ['270s*', '0', '90', '180']);
  assert.match(plain(again), /Now: west\./); assert.match(plain(again), /Keep it/);
  const more = K.dock(d, view({ cur: 'r1', opened: 'r1', adding: true }));
  assert.deepEqual(choices(more), ['270s*', '0', '90', '180'], 'asked for a second side, every choice keeps its place');
  assert.deepEqual([...more.matchAll(/<button[^>]*data-side="([^"]+)"[^>]* disabled/g)].map((m) => m[1]), ['270s'], 'and the one it has is no answer');
  assert.doesNotMatch(again, /data-side="[^"]+"[^>]* disabled/);
});
test('of many sides six are choices, and the rest one touch away', () => {
  const many = Array.from({ length: 12 }, (_, i) => side(String(i * 30), i * 30, ['North', 'East', 'South', 'West'][Math.floor(i / 3)]!, `Look ${i}`, [[i * 20, 0, i * 20, 20 + i * 5, 0]], { street: i === 9 }));
  const d = home({ sides: many, rooms: [room('r1', ['living'], 'Living room', { photos: [1], can: many.map((s) => s.key), suggested: ['0'] })] }), few = K.dock(d, view({ cur: 'r1' }));
  assert.equal(choices(few).length, 6); assert.ok(choices(few).includes('0'), 'what the photos suggest is among them');
  assert.match(plain(few), /6 more sides/);
  assert.equal(choices(K.dock(d, view({ cur: 'r1', all: true }))).length, 12);
  assert.equal(choices(few)[0], '270', 'the street first');
});
test('one side is a question with one answer; two of one way are told apart; no side on this floor asks for the floor', () => {
  const one = home({ sides: [SIDES[3]!], rooms: [room('r1', ['living'], 'Living room', { photos: [1], can: ['270s'] })] });
  assert.match(plain(K.dock(one, view({ cur: 'r1' }))), /^Living room: does it look out on the street\? The street West None of these/);
  const twins = home({ sides: [side('90', 90, 'East', 'A yard', [[60, 0, 60, 120, 0]]), side('91', 91, 'East', 'Trees', [[20, 0, 20, 50, 0]])], rooms: [room('r1', ['living'], 'Living room', { photos: [1], can: ['90', '91'], sides: ['90'], by: 'hand' })] });
  assert.match(plain(K.dock(twins, view({ cur: 'r1', opened: 'r1' }))), /Now: east \(12 m wall\)\..*East, 12 m wall.*East, 5 m wall/);
  const shut = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1], can: [] })] });
  assert.match(plain(K.dock(shut, view({ cur: 'r1' }))), /^On the 1st floor every wall of its building stands against another\. Is the floor right\? 1st, from the ad − \+ Choose another building/);
});
test('a home nobody has read is one list and one question: no rooms in it, all names in the bar, and what it has none of is one touch', () => {
  const d = unread(), list = K.sections(d, view({ cur: 'living' })), ask = plain(K.dock(d, view({ cur: 'living' })));
  assert.match(plain(list), /^9 photos, not sorted by room yet\. That comes by itself\. You can say it now\./);
  assert.doesNotMatch(list, /class="sec" id="living"|No photo shows/);
  assert.equal(list.match(/<figure/g)!.length, 9); assert.match(list, /class="shot any" id="ph1" style="--r:1\.500"/);
  assert.match(ask, /^Living room: what is outside its window\? Find its window in the photos\./); assert.match(ask, /The photos don’t show it Change/);
  assert.doesNotMatch(ask, /It has no living room/);
  assert.match(plain(K.dock(d, view({ cur: 'kitchen' }))), /It is one room with the living room It has no kitchen/);
  assert.deepEqual([...K.pills(d, view({ cur: 'living' })).matchAll(/data-jump="([^"]+)"/g)].map((m) => m[1]), ['living', 'terrace', 'kitchen', 'bedroom', 'floor']);
  const said = K.marked(d, { do: 'sides', room: 'living', sides: ['270s'] });
  assert.doesNotMatch(plain(K.dock(said, view({ cur: 'kitchen' }))), /Find its window/, 'only until the first answer');
  assert.match(plain(K.dock(said, view({ cur: 'living' }))), /^Living room: west\. Not saved yet\./); assert.deepEqual(choices(K.dock(said, view({ cur: 'living' }))), ['270s*', '0', '90', '180']);
});
test('the line over the photos of a home nobody has read says what will come of it', () => {
  const top = (more: Partial<RoomsData>, n = 9) => plain(K.sections(unread(more, n), view())).split(' Add a room')[0]!.replace(/( \d)+$/, '');
  assert.equal(top({ read: 'failed' }), '9 photos, not sorted by room: the last try failed. It is tried again by itself. You can say it now.');
  assert.equal(top({ read: 'never' }), '9 photos, not sorted by room. The home is off the market, so nobody sorts them any more.');
  assert.equal(top({ read: 'none' }, 0), 'This ad has no photos.');
  assert.match(plain(K.dock(unread({ read: 'none' }, 0), view({ cur: 'living' }))), /I don’t know/);
  assert.equal(top({ sides: [], why: 'Its ad hides the address.' }), '9 photos, not sorted by room yet. That comes by itself.');
});
test('without a building there is no word of sides: the reason stays under the bar, and the photos have their rooms', () => {
  const d = home({ sides: [], ground: null, score: null, floor: null, why: 'Its ad gives no full address, so nobody can say which way its rooms face. The agent can tell you.', which: { href: 'https://ads.example/1', words: 'Ask the agent' },
    rooms: [room('r1', ['living'], 'Living room', { photos: [1, 2], can: [], line: 'The ad says: living room to the south.' }), room('r5', ['bedroom'], 'Bedroom', { photos: [6], can: [] })] });
  const all = K.page(d, view({ cur: 'r1' }), ''), words = plain(all);
  assert.match(all, /class="rms bare"/); assert.match(words, /The agent can tell you\. Ask the agent/); assert.match(words, /The ad says: living room to the south\./);
  assert.doesNotMatch(words, /Side not known|Which side|Floor and building/); assert.doesNotMatch(all, /class="q"|data-side=/);
});
test('several flats, drawings alone, photos that are left out and those that came since are said', () => {
  const several = home({ shows: 'several homes', photos: [photo(1, 'r1', { of: 'unknown' }), photo(2, 'elsewhere', { of: 'another' })], all: 74 });
  assert.match(plain(K.sections(several, view())), /This ad shows several flats\. Photos that may be of another one say so\./);
  assert.match(plain(K.sections(several, view())), /Perhaps another flat.*Another flat in this ad.*The ad has 74 photos, 2 are here\. Open the ad/);
  assert.match(K.look(several, 1).move, /value="elsewhere"/); assert.doesNotMatch(K.look(home(), 1).move, /value="elsewhere"/);
  const drawn = home({ shows: 'drawings only', photos: [photo(1, 'r1', { real: 'drawn', sees: 'a park' })] });
  assert.match(plain(K.sections(drawn, view())), /These are drawings, not photos\./); assert.doesNotMatch(plain(K.sections(drawn, view())), /Outside:/);
  assert.match(plain(K.dock(drawn, view({ cur: 'r2' }))), /The drawings don’t show it/);
  assert.match(plain(K.sections(home({ photos: [photo(1, 'r1'), photo(2, 'unsorted')] }), view())), /New photos Not sorted by room yet\./);
});
test('a home nobody photographed: why, once; its rooms from what the ad says; the question promises no photo; and what is drawn stands apart', () => {
  const said = (id: string, is: Kind[], name: string, more = {}) => room(id, is, name, { from: 'words', ...more }), drawn = (n: number, at = 'unclear', more = {}) => photo(n, at, { real: 'drawn', of: at === 'unclear' ? 'unknown' : 'this', ...more });
  const d = home({ shows: 'several homes', rooms: [said('r1', ['living', 'kitchen'], 'Living room and kitchen'), said('r2', ['terrace'], 'Terrace', { ad: ['180'], line: 'The ad says south.' }), said('r3', ['bedroom'], 'Bedroom 1'), said('r4', ['bathroom'], 'Bathroom', { can: [], line: 'The ad says: a bathroom with a shower.' })],
    photos: [drawn(1), drawn(2, 'unclear', { shows: 'a kitchen' }), drawn(3, 'plan'), drawn(4, 'drawing', { shows: 'the building' })] }), all = K.sections(d, view({ cur: 'r1' })), words = plain(all), ask = plain(K.dock(d, view({ cur: 'r1' })));
  assert.match(words, /^The ad has no photos of its rooms\. The rooms it shows are drawn, and may be another flat’s\. Its rooms From the ad’s words and facts\. Living room and kitchen Change Which side\?/);
  assert.doesNotMatch(words, /The ad names it|These are drawings|No photo shows these|several flats|Of no room|Drawn|Perhaps another flat/, 'said once, over the list');
  assert.match(words, /Terrace Change Which side\? The ad says south\..*The ad’s pictures 3 Floor plan 4 Drawing 1 2 /); assert.match(ask, /No photo shows it\..*None of these I don’t know/); assert.doesNotMatch(ask, /drawings|in the photos/);
  assert.match(plain(K.pills(d, view())), /Pictures/); assert.match(K.dock(d, view({ cur: 'r1' })), /class="skt" data-big="3"/, 'the plan may tell, so it stands in the question');
  assert.deepEqual([K.look(d, 1).place, K.look(d, 1).words, K.look(d, 2).words, K.look(d, 4).place, K.look(d, 4).words], ['', 'Drawn. Perhaps another flat', 'A kitchen. Drawn. Perhaps another flat', 'Drawing', 'The building'], 'large, where that line is out of sight, it says so itself'); assert.match(K.look(d, 1).move, /Which room is this\?/);
  assert.match(K.sections(d, view({ cur: 'r1', id: 'habcdefgh' })), /value="r3">Bedroom 1/, 'one room with another that has no photo either');
  // One picture put in a room: then the rest are rooms no photo shows, as in any home.
  const one = home({ ...d, photos: [drawn(1, 'r3', { of: 'this' }), drawn(2)], rooms: d.rooms.map((r) => (r.id === 'r3' ? { ...r, photos: [1] } : r)) }); assert.match(plain(K.sections(one, view())), /Bedroom 1.*No photo shows these Living room and kitchen Change The ad names it\..*Other photos/);
  const none = home({ rooms: [], photos: [photo(1, 'front')] }); assert.match(plain(K.sections(none, view())), /^The ad has no photos of its rooms\. Add a room to say which side it is on\. Add a room The ad’s pictures/);
  const house = home({ ...d, house: true }); assert.match(plain(K.sections(house, view())), /may be another house’s\./);
});
test('a balcony that a photo shows only through its door says where, with that photo to open, in the list and in its question', () => {
  const d = home({ rooms: [...home().rooms.filter((r) => r.id !== 'r3'), room('r7', ['balcony'], 'Balcony', { where: 'Past the kitchen door in photo 3.' })] }), list = K.sections(d, view()), its = part(list, 'r7'), ask = K.dock(d, view({ cur: 'r7' }));
  assert.match(plain(list), /No photo of its own Balcony Change Past the kitchen door in photo 3 \. Which side\?/); assert.doesNotMatch(plain(list), /No photo shows/, 'a photo does');
  assert.match(its, /in photo <a class="link" data-big="3" href="#ph3">3<\/a>\./); assert.match(ask, /<p class="h">Past the kitchen door in photo <a class="link" data-big="3" href="#ph3">3<\/a>\.<\/p>/);
  const two = home({ rooms: [...home().rooms, room('r7', ['balcony'], 'Balcony', { where: 'Seen only through a door or a window.' })] }); assert.match(plain(K.sections(two, view())), /No photos of their own Small terrace by the kitchen Change The ad names it\..*Balcony Change Seen only through a door or a window\./);
  assert.match(plain(K.sections(home(), view())), /No photo shows these Small terrace/);
});
test('a number keeps its unit, and what stands beside a name goes to a line of its own as a whole', () => {
  const d = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1], floor: 4, m2: 35.2, line: 'The ad says: 35 m² with a terrace of 14 m deep.' }), room('r4', ['bedroom'], 'Bedroom', { photos: [4], floor: 5 })] }), list = K.sections(d, view());
  assert.match(list, /<h2>Living room <small>4th\u00a0floor, 35\u00a0m²<\/small><\/h2>/); assert.match(list, /The ad says: 35\u00a0m² with a terrace of 14\u00a0m deep\./); assert.match(ROOMS_CSS, /\.sec-h small\{display:inline-block;/);
});
test('what was said of a room whose photos are all gone is told once, quietly, after the rooms', () => {
  const lost = 'What you said of Bedroom 2 is kept, but none of its photos is left, so it counts for nothing.', all = K.sections(home({ lost }), view()), at = all.indexOf(lost);
  assert.ok(at > all.lastIndexOf('class="np"') && at < all.indexOf('class="add"')); assert.match(all, new RegExp(`<p class="rest">${lost.replace(/\./g, '\\.')}</p>`)); assert.doesNotMatch(K.sections(home(), view()), /counts for nothing/);
});
test('what a person said and a later floor or reading undid is asked again, with the way out beside it', () => {
  const d = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1], closed: ['270s'], left: 'unsure', line: 'You said west. On the 1st floor that side is built against.' }), room('r3', ['terrace'], 'Terrace', { photos: [2], denied: true, line: 'You said this home has none, but photo 2 shows one.' }),
    room('r5', ['bedroom'], 'Bedroom', { photos: [6], by: 'hand', end: 'none', line: 'None of the walls fits its photos, you said.' })] }), list = K.sections(d, view());
  assert.match(plain(part(list, 'r1')), /Which side\? You said west\. .* Change the floor/);
  assert.match(plain(part(list, 'r3')), /It has no terrace/);
  assert.match(plain(part(list, 'r5')), /Side not known None of the walls fits its photos, you said\. Say which side · Choose another building/);
});

test('two choices never say the same: where two sides look on the same, the way stands as strong as that', () => {
  const twins = [side('45', 45, 'North-east', 'Open, no house near', [[0, 0, 0, 150, 0]]), side('225s', 225, 'South-west', 'The street', [[0, 0, 0, 130, 0]], { street: true }), side('225', 225, 'South-west', 'Open, no house near', [[90, 0, 90, 70, 0]]), side('315s', 315, 'North-west', 'The street', [[0, 0, 230, 0, 0]], { street: true })];
  const d = home({ sides: twins, rooms: [room('r1', ['bedroom'], 'Bedroom', { photos: [1], can: twins.map((s) => s.key) }), room('r2', ['kitchen'], 'Kitchen', { photos: [3], can: ['225s', '45'], sides: ['225s'], by: 'photos', sure: 95 })] });
  const says = (html: string) => [...html.matchAll(/data-side="[^"]+"[^>]*><b>([^<]+)<\/b><span><i [^>]*><\/i>([^<]+)<\/span>/g)].map((m) => plain(`${m[1]}: ${m[2]}`).replace(/\u2011/g, '-'));
  assert.deepEqual(says(K.dock(d, view({ cur: 'r1' }))), ['The street: North-west', 'Open, no house near: North-east', 'The street: South-west, 13 m wall', 'Open, no house near: South-west, 7 m wall']);
  assert.deepEqual(says(K.dock(d, view({ cur: 'r2', opened: 'r2' }))), ['Open, no house near: North-east', 'The street: South-west, 13 m wall'], 'one side has one name in every room');
  for (const cur of ['r1', 'r2']) assert.match(K.dock(d, view({ cur, opened: cur })), /class="pick[^"]* alike"/, 'in every question of the home');
  assert.match(plain(K.sections(d, view())), /Kitchen Change South-west: the street/, 'the line begins with the way already');
  const same = twins.map((s) => ({ ...s, way: 'South-west', looks: 'The street' })), all = says(K.dock({ ...d, sides: same }, view({ cur: 'r1' })));
  assert.equal(new Set(all).size, 4, all.join(' | '));
  assert.doesNotMatch(K.dock(home(), view({ cur: 'r2' })), /alike/, 'and where nothing is the same twice it is left alone');
});
test('a guess stands in the list as probable, with its sun, and is asked all the same, where why it is no more than that is said once: no side is chosen yet, and touching the one that was guessed is the answer', () => {
  const why = 'Its photos suggest east, not for certain. Trees stand before its window in photo 5.', guess = (more = {}) => room('r4', ['bedroom'], 'Bedroom, green wall', { photos: [5, 4], sides: ['90'], suggested: ['90'], by: 'photos', guess: true, left: 'unsure', sure: 95, line: why, sun: { say: 'Sun until 11:00 in June', evening: null, but: null, points: 9, of: 20, used: true }, ...more });
  const d = home({ rooms: [...home().rooms.filter((r) => r.id === 'r1'), guess()] }), v = view({ cur: 'r4' });
  assert.match(plain(part(K.sections(d, v), 'r4')), /^Bedroom, green wall Change Probably east: gardens, then houses · sun until 11:00 in June Which side\?/);
  assert.match(K.pills(d, v), /<a [^>]*class="q" aria-label="Bedroom, which side\?"/); assert.equal(K.opens({ ...d, read: 'soon', rooms: [d.rooms[0]!, guess()] })?.id, 'r4', 'where the photos are one list the page opens on it');
  const dock = K.dock(d, v); assert.deepEqual(choices(dock).filter((c) => c.endsWith('*')), []); assert.match(plain(dock), /what is outside its window\? Its photos suggest east, not for certain\./); assert.match(plain(dock), /East As in the photos/); assert.doesNotMatch(plain(dock), /Keep it|Now:/);
  const f: MapFrame = { w: 390, h: 200, small: true, lid: 0, air: true, size: () => [80, 26] }; assert.doesNotMatch(K.chart(d, v, f).over, /class="w on/); assert.match(K.chart(d, v, f).over, /class="w dim/, 'the other sides step back, as in any question');
  const now = K.marked(d, { do: 'sides', room: 'r4', sides: ['90'] }), r = at(now, 'r4'); assert.deepEqual([r.sides, r.by, r.guess, K.waits(r)], [['90'], 'hand', false, false]);
  assert.match(plain(K.sections({ ...d, rooms: [guess({ by: 'photos', guess: false, left: null, sure: 95 })] }, v)), /East: gardens, then houses/, 'one that is sure is not called probable');
  const loose = home({ rooms: [guess({ sure: 50 })] }); assert.match(plain(K.sections(loose, v)), /Perhaps east: gardens, then houses/, 'a guess that is right half the time is not probable'); assert.match(plain(K.sections(home({ rooms: [guess({ sure: null })] }), v)), /Probably east/);
});
test('what the reading was not certain of stands after the rooms, each with the photos it names; nothing where there is nothing', () => {
  const d = home({ doubts: ['The room in photo 6 is counted as a bedroom; it could be a dressing room.', 'The ad names a cellar <b>twice</b>.'] }), list = K.sections(d, view());
  assert.match(plain(part(list, 'doubts')), /^Not certain The room in photo 6 is counted as a bedroom; it could be a dressing room\. The ad names a cellar <b>twice<\/b>\./); assert.match(part(list, 'doubts'), /data-big="6" href="#ph6">6</);
  assert.ok(list.indexOf('id="unseen"') < list.indexOf('id="doubts"') && list.indexOf('id="doubts"') < list.indexOf('id="others"'));
  assert.doesNotMatch(K.sections(home(), view()), /id="doubts"/); assert.doesNotMatch(K.sections(unread({ doubts: ['x'] }), view()), /id="doubts"/, 'nor where no photo stands by room');
});
test('choices stand three in a row where their words allow it, four as two and two', () => {
  const at = (n: number, looks: string, way = 'East') => { const sides = Array.from({ length: n }, (_, i) => side(String(i * 50), i * 50, `${way}${i}`, looks, [[i * 9, 0, i * 9, 100, 0]])); return /class="pick three/.test(K.dock(home({ sides, rooms: [room('r1', ['living'], 'Living room', { photos: [1], can: sides.map((s) => s.key) })] }), view({ cur: 'r1' }))); };
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => at(n, 'Open, no house near')), [false, true, false, true, true]);
  assert.equal(at(3, 'Gardens, then houses'), true); assert.equal(at(3, 'A schoolyard with old chestnuts'), false, 'three lines are too many'); assert.equal(at(3, 'The street', 'North-east, by '), false, 'and so is a long way');
});
test('why a side is open stands whole in the question, and the plan with a room that is known from it alone', () => {
  const why = 'The large window and the door beside it cannot both be matched to the walls. No such pair shows on the street front.', d = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1], left: 'unsure', line: why }), room('r2', ['kitchen'], 'Kitchen', { photos: [3], left: 'differs', suggested: ['90'], ad: ['180'], line: 'The ad says south, its photos show east. The yard is in photo 3.' }),
    room('r3', ['balcony'], 'Balcony', { from: 'plan', sides: ['0'], by: 'photos', sure: 95 }), room('r5', ['bedroom'], 'Bedroom', { photos: [6], line: 'Nobody has looked at its side yet. That comes by itself.' })] });
  assert.ok(plain(K.dock(d, view({ cur: 'r1' }))).includes(why)); assert.match(plain(K.dock(d, view({ cur: 'r2' }))), /The ad says south, its photos show east\. The yard is in photo 3 \./);
  assert.ok(!plain(K.sections(d, view())).includes(why), 'and not in the list as well'); assert.match(K.sections(d, view({ id: 'habcdefgh' })), /<noscript>(?:(?!<\/noscript>)[^])*The large window and the door beside it/, 'without script there is no other place for it');
  assert.doesNotMatch(plain(K.dock(d, view({ cur: 'r5' }))), /Nobody has looked/, 'that is no reason to choose by'); assert.match(plain(part(K.sections(d, view()), 'r5')), /Which side\? Nobody has looked at its side yet\./);
  assert.doesNotMatch(K.dock(d, view({ cur: 'r3' })), /class="skt"/); assert.match(K.dock(d, view({ cur: 'r3', opened: 'r3' })), /class="skt"/);
  assert.match(plain(K.dock(d, view({ cur: 'r3', opened: 'r3' }))), /I don’t know/); assert.doesNotMatch(plain(K.dock(d, view({ cur: 'r3', opened: 'r3' }))), /photos don’t show it/);
});
test('a side that was read from the floor plan is said to be, and its question shows the plan, one touch from large', () => {
  const d = home({ photos: [...home().photos, photo(10, 'plan', { real: 'drawn' })], rooms: [room('r1', ['living'], 'Living room', { photos: [1], sides: ['270s'], suggested: ['270s'], by: 'photos', sure: 95 }), room('r2', ['bedroom'], 'Bedroom 1', { photos: [5], plan: true, sides: ['90'], suggested: ['90'], ad: ['90'], by: 'photos', sure: 91, line: 'The plan in photo 10 has it at the back.' }),
    room('r3', ['balcony'], 'Balcony', { from: 'plan', plan: true, sides: ['0'], suggested: ['0'], by: 'photos', sure: 91 }), room('r5', ['bedroom'], 'Bedroom 2', { from: 'words' })] }), of = (id: string, more = {}) => K.dock(d, view({ cur: id, opened: id, ...more })), sketch = (html: string) => /<a class="skt" data-big="(\d+)"/.exec(html)?.[1];
  assert.deepEqual([sketch(of('r1')), sketch(of('r2')), sketch(of('r3')), sketch(of('r5'))], [undefined, '10', '8', '8'], 'the plan its reason names, else the first; and none where its own photos tell');
  assert.match(plain(of('r1')), /The street West As in the photos/); assert.match(plain(of('r2')), /Gardens, then houses East As in the ad and on the floor plan/); assert.match(plain(of('r3')), /A block, 19 m North As on the floor plan/);
  assert.equal(sketch(K.dock(d, view({ cur: 'r3' }))), undefined, 'where nothing is asked nothing is shown'); assert.equal(sketch(K.dock({ ...d, photos: d.photos.filter((p) => p.in !== 'plan') }, view({ cur: 'r5' }))), undefined);
});
test('a photo of no room says where it is under it, and all of it in the large photo alone', () => {
  const long = 'computer picture of a living room with a dining table and a white open kitchen; which flat is not said';
  const d = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1] })], photos: [photo(1, 'r1', { sees: 'the street' }), photo(2, 'front', { shows: 'front' }), photo(3, 'common', { shows: 'common' }), photo(4, 'back', { shows: 'a garden wall with ivy.' }), photo(5, 'unclear', { real: 'drawn', of: 'unknown', shows: long }), photo(6, 'unclear', { shows: long })] }), caps = [...K.sections(d, view()).matchAll(/id="ph(\d)"[^]*?<\/a>(?:<figcaption>([^<]*)<\/figcaption>)?<\/figure>/g)].map((m) => [m[1], m[2] ?? '']);
  assert.deepEqual(caps, [['1', 'Outside: the street'], ['2', 'The front'], ['4', 'The back'], ['3', 'Shared parts'], ['5', 'Drawn'], ['6', 'Of no room']]);
  const large = (n: number) => [K.look(d, n).place, K.look(d, n).words];
  assert.deepEqual([large(2), large(3), large(4)], [['The front', ''], ['Shared parts', ''], ['The back', 'A garden wall with ivy']], 'the label is over it, and is not said again');
  assert.deepEqual([large(5), large(6)[1]], [['', `${K.cap(long)}. Drawn`], K.cap(long)]);
});
test('a name is cut before what a reader added in brackets too, and a floor never breaks', () => {
  const d = home({ rooms: [...home().rooms, room('r8', ['other'], 'Parking space (optional, extra price)', { photos: [9], floor: 0 }), room('r9', ['bedroom'], 'Attic room', { photos: [8], floor: 3 })] });
  assert.equal(K.brief(d, at(d, 'r8')), 'Parking space'); assert.match(plain(K.pills(d, view())), /Parking space Attic room/);
  assert.match(K.sections(d, view()), /<small>3rd\u00a0floor<\/small>/); assert.match(K.sections(d, view()), /<small>Ground\u00a0floor<\/small>/);
});
test('a line and its receipt say the evening sun beside the year, and that no map shows a balcony above', () => {
  const sun = { say: '2 hours a day in December, up to 7 in June', points: 20, of: 45, used: true, evening: 'Evening sun from April to September', but: 'If a balcony hangs right above, it takes most of June’s sun: no map shows them.' }, was = home(), t: PageTouch = { do: 'sides', room: 'r1', sides: ['90'] };
  const now = home({ at: 105, rooms: was.rooms.map((r) => (r.id === 'r1' ? { ...r, sides: ['90'], by: 'hand', line: 'Set by you.', sun } : r)), last: { words: 'living room', room: 'r1', who: null } });
  assert.match(plain(part(K.sections(now, view()), 'r1')), /East: gardens, then houses · 2 hours a day in December, up to 7 in June\. Evening sun from April to September\. Set by you\. If a balcony hangs right above, it takes most of June’s sun: no map shows them\. Another side/);
  assert.equal(K.did(t, was, now, 'r1').note!.more, '2 hours a day in December, up to 7 in June. Evening sun from April to September.');
  assert.equal(K.did(t, was, home({ ...now, rooms: now.rooms.map((r) => (r.id === 'r1' ? { ...r, sun: { ...sun, evening: null, but: null } } : r)) }), 'r1').note!.more, '2 hours a day in December, up to 7 in June.');
});
test('"Living room and kitchen" of a living room, where the home has one kitchen beside it, makes one room of the two', () => {
  const both: PageTouch = { do: 'is', room: 'r1', is: ['living', 'kitchen'] }, d = home(), join = K.asOne(d, both);
  assert.deepEqual(join, { do: 'join', room: 'r2', into: 'r1' });
  assert.deepEqual(K.marked(d, join).rooms.map((r) => r.name).slice(0, 2), ['Living room and kitchen', 'Small terrace by the kitchen']);
  assert.deepEqual(K.asOne(d, { do: 'is', room: 'r2', is: ['living', 'kitchen'] }), { do: 'join', room: 'r2', into: 'r1' }, 'and so of the kitchen');
  assert.equal(K.asOne({ ...d, rooms: [...d.rooms, room('r7', ['kitchen'], 'Kitchen 2')] }, both), both, 'of two kitchens nobody knows which');
  assert.equal(K.asOne({ ...d, rooms: d.rooms.filter((r) => r.id !== 'r2') }, both), both); assert.deepEqual(K.asOne(d, { do: 'is', room: 'r5', is: ['living', 'kitchen'] }), { do: 'is', room: 'r5', is: ['living', 'kitchen'] });
  assert.deepEqual(K.asOne(d, { do: 'is', room: 'r1', is: ['bedroom'] }), { do: 'is', room: 'r1', is: ['bedroom'] });
});
test('bits of wall under four metres are not drawn, unless the side has nothing longer', () => {
  const bits = (walls: number[][]) => { const d = home({ sides: [side('180', 180, 'South', 'A yard', walls), ...SIDES.filter((s) => s.key !== '180')] }); return K.chart(d, view({ cur: 'r2' }), frame).walls.filter((l) => l[0] === '180').length; };
  assert.equal(bits([[-60, -40, 60, -40, 0], [80, 10, 100, 10, 0]]), 1, 'two metres on another face');
  assert.equal(bits([[0, -40, 30, -40, 0], [50, 10, 62, 10, 0]]), 2, 'nothing longer: all of it');
  assert.equal(bits([[-60, -40, -30, -40, 0], [-30, -40, 0, -42, 0], [80, 10, 100, 10, 0]]), 2, 'pieces that touch are one wall');
  assert.equal(bits([[-60, -40, 60, -40, 3], [80, 10, 100, 10, 0]]), 2, 'the long one is built against on this floor: the short one is all there is, the long one a thin line');
});
test('a room the ad’s facts count says so, and not that the ad names it', () => {
  const d = home({ rooms: [...home().rooms, room('r7', ['bedroom'], 'Bedroom 3', { from: 'words', counted: 'The ad counts 3 bedrooms.' })] });
  assert.match(plain(K.sections(d, view())), /Bedroom 3 Change The ad counts 3 bedrooms\. Which side\?/); assert.match(plain(K.sections(d, view())), /Small terrace by the kitchen Change The ad names it\./);
});

const answer = (d: RoomsData, t: PageTouch, more: Partial<RoomsData> = {}): RoomsData => ({ ...K.marked(d, t), at: d.at + 5, last: { words: 'kitchen', room: 'r2', who: null }, ...more });
test('a touch names the room as the page shows it, so that it is found when the home is read again', () => {
  const d = home(), f = new Map(K.fields(d, { do: 'sides', room: 'r4', sides: ['90', '180'] }));
  assert.deepEqual([...f], [['do', 'sides'], ['room', 'r4'], ['sides', '90,180'], ['of', 'house-1@100'], ['at', '100'], ['was', JSON.stringify({ is: ['bedroom'], name: 'Bedroom, green wall', photos: [photo(5, '').print, photo(4, '').print] })]]);
  for (const t of [{ do: 'sides', room: 'r4', sides: [] }, { do: 'end', room: 'r4', end: 'none' }, { do: 'name', room: 'r4', name: 'Attic room' }, { do: 'is', room: 'r2', is: ['living', 'kitchen'] }, { do: 'join', room: 'r2', into: 'r1' }, { do: 'out', room: 'r6' },
    { do: 'add', is: ['bedroom'], id: 'habcdefgh' }, { do: 'move', photo: photo(9, '').print!, to: 'r4' }, { do: 'move', photo: photo(9, '').print!, to: 'new:bedroom', id: 'h12345678' }, { do: 'floor', floor: 2 }, { do: 'building', building: null }, { do: 'undo', undo: 100 }] as PageTouch[]) {
    const form = new Map(K.fields(d, t)), back = K.read((n) => form.get(n) ?? null);
    assert.ok(typeof back !== 'string', String(back)); assert.deepEqual(back.touch, t);
    assert.equal(back.seen.of, 'house-1@100');
  }
  const move = new Map(K.fields(d, { do: 'move', photo: photo(9, '').print!, to: 'r4' }));
  assert.equal(move.has('was'), false); assert.equal(JSON.parse(move.get('into_was')!).name, 'Bedroom, green wall');
});
test('what is no touch is refused in words', () => {
  for (const [f, why] of [[{ do: 'sides', room: '../x', sides: '90' }, /Which room/], [{ do: 'sides', room: 'r1', sides: 'west' }, /Which side/], [{ do: 'end', room: 'r1', end: 'x' }, /side/], [{ do: 'name', room: 'r1', name: ' ' }, /name/], [{ do: 'floor', floor: '-1' }, /floor/i], [{ do: 'x' }, /nothing/], [{}, /nothing/]] as Array<[Record<string, string>, RegExp]>) {
    assert.match(String(K.read((n) => f[n] ?? null)), why);
  }
  const f: Record<string, string> = { do: 'out', room: 'r1', was: '{"is":"x"}' }, t = K.read((n) => f[n] ?? null);
  assert.ok(typeof t !== 'string' && t.seen.was === null && t.seen.at === 0);
});
test('a touch brings its own name, how long it waited, and what its own queue made; a page of before brings none of them', () => {
  const of = (more: Record<string, string>) => { const f: Record<string, string> = { do: 'out', room: 'r1', of: 'x@1', at: '5', ...more }, t = K.read((n) => f[n] ?? null); assert.ok(typeof t !== 'string'); return t.seen; };
  assert.deepEqual(of({ tap: 'made-up-tap-0001', age: '3600000', mine: '101,102' }), { of: 'x@1', at: 5, was: null, into: null, tap: 'made-up-tap-0001', age: 3600000, mine: [101, 102] });
  assert.deepEqual(of({}), { of: 'x@1', at: 5, was: null, into: null });
  assert.deepEqual(of({ tap: 'a b', age: '-5', mine: 'x,,7' }), { of: 'x@1', at: 5, was: null, into: null, mine: [7] }, 'what is none is left out');
});
test('an answer is said where the question stood: the side, its sun, and what it did to the score', () => {
  const d = home(), t: PageTouch = { do: 'sides', room: 'r2', sides: ['180'] }, now = answer(d, t, { score: 62 });
  at(now, 'r2').sun = { say: 'Up to 9 hours a day in June', points: 14, of: 20, used: true };
  const { note, to, said } = K.did(t, d, now, 'r2');
  assert.deepEqual(note, { id: 'r2', what: 'Kitchen: south.', more: 'Up to 9 hours a day in June.', then: 'The sun score is 62 of 100, was 50.', side: true, undo: true }); assert.equal(to, 'r2');
  assert.equal(said, 'Kitchen: south. Up to 9 hours a day in June. The sun score is 62 of 100, was 50.');
  const box = K.dock(now, view({ cur: 'r2', note }));
  assert.match(plain(box), /^Undo Kitchen: south\. Up to 9 hours a day in June\. The sun score is 62 of 100, was 50\./); assert.match(plain(box), /Also on another side Next: small terrace by the kitchen$/);
  assert.match(box, /<div class="dq-t"><button[^>]* data-undo>/, 'Undo stands in the first line, where a question has only words: never under a cut, and never where a choice comes');
  assert.deepEqual(choices(box), ['270s', '0', '90', '180*'], 'the choices stay where they were');
  assert.equal(K.undo(now, view({ cur: 'r2', note })), '', 'Undo stands in one place'); assert.match(plain(K.undo(now, view({ cur: 'r1', note }))), /^Undo kitchen$/);
});
test('the score is said when it stays, comes or goes; not where the room carries no points', () => {
  const d = home(), t = (room: string): PageTouch => ({ do: 'sides', room, sides: ['90'] }), then = (from: RoomsData, score: number | null, id = 'r5') => K.did(t(id), from, answer(from, t(id), { score }), id).note!.then;
  assert.equal(then(d, 50), 'The sun score stays at 50 of 100.'); assert.equal(then(home({ score: null }), 62), 'This home now has a sun score: 62 of 100.'); assert.equal(then(d, null), 'It has no sun score until its living room has a side.');
  const study = home({ rooms: [...d.rooms, room('r7', ['office'], 'Study')] });
  assert.equal(then(study, 50, 'r7'), '');
  const end: PageTouch = { do: 'end', room: 'r5', end: 'unseen' }, gone = K.did(end, d, answer(d, end), 'r5').note!;
  assert.deepEqual([gone.what, gone.more, gone.then], ['Bedroom, bunk bed: side not known.', 'It is left out of the score.', '']);
});
test('rooms joined, taken out, renamed and photos moved say so, and the page goes to the room they are in', () => {
  const d = home(), told = (t: PageTouch, id: string | null) => { const q = K.did(t, d, answer(d, t), id); return [q.to, q.note?.what, q.note?.more]; };
  assert.deepEqual(told({ do: 'join', room: 'r2', into: 'r1' }, 'r1'), ['r1', 'Living room and kitchen are now one room. West.', '']);
  assert.equal(at(K.marked(d, { do: 'join', room: 'r2', into: 'r1' }), 'r1').name, 'Living room and kitchen');
  assert.deepEqual(told({ do: 'out', room: 'r5' }, null), ['r6', 'Bedroom, bunk bed is taken out.', 'Its photos are under Other photos.']);
  assert.deepEqual(told({ do: 'out', room: 'r2' }, null), ['r4', 'Kitchen is taken out.', 'Its photos are under Other photos.'], 'on to the next room with photos, not to the terrace that has none');
  assert.deepEqual(told({ do: 'name', room: 'r2', name: 'Cooking corner' }, 'r2'), ['r2', 'Kitchen is now called Cooking corner.', '']);
  assert.deepEqual(told({ do: 'is', room: 'r2', is: ['office'] }, 'r2'), ['r2', 'Kitchen is now study.', '']);
  assert.deepEqual(told({ do: 'add', is: ['bedroom'], id: 'habcdefgh' }, 'habcdefgh'), ['habcdefgh', 'Bedroom 2 is added.', '']);
  assert.deepEqual(told({ do: 'move', photo: photo(9, '').print!, to: 'r2' }, 'r2'), ['r2', 'Photo 9 is now in kitchen.', '']);
  assert.deepEqual(told({ do: 'move', photo: photo(6, '').print!, to: 'unclear' }, null), ['others', 'Photo 6 is now of no room.', '']);
});
test('what one did not look at, or is not there any more, leads nowhere', () => {
  const d = home(), did = (t: PageTouch) => K.did(t, d, answer(d, t), null), out = did({ do: 'out', room: 'r3' });
  assert.deepEqual([out.stay, out.note!.what], [true, 'Small terrace by the kitchen is taken out.']);
  assert.ok(!did({ do: 'out', room: 'r5' }).stay, 'one whose photos went makes room for the next');
  const more = K.marked(d, { do: 'add', is: ['terrace'], id: 'habcdefgh' }), back = K.did({ do: 'undo', undo: more.at }, more, { ...d, at: 120 }, null);
  assert.deepEqual([back.stay, back.to, back.note!.what], [true, null, 'Taken back. Terrace is not there any more.']);
  const building = K.did({ do: 'undo', undo: 100 }, home({ last: { words: 'building', room: null, who: null }, sides: [] }), { ...d, at: 120 }, null);
  assert.deepEqual([building.stay, building.to], [true, null]);
});
test('a photo that was put elsewhere, or back, is where the page goes', () => {
  const d = home(), t: PageTouch = { do: 'move', photo: photo(6, '').print!, to: 'r2' }, there = K.marked(d, t), back = K.did({ do: 'undo', undo: 100 }, there, { ...d, at: 120 }, null);
  assert.deepEqual([K.did(t, d, answer(d, t), 'r2').photo, back.photo, back.to], [6, 6, 'r5']);
  const of: PageTouch = { do: 'move', photo: photo(9, '').print!, to: 'new:office', id: 'habcdefgh' }, made = K.did({ do: 'undo', undo: 100 }, K.marked(d, of), { ...d, at: 120 }, null);
  assert.deepEqual([made.photo, made.to, made.note!.id], [9, 'others', 'others'], 'under Other photos too, when the room that was made for it is gone again');
});
test('what is said while other photos are in view stands in the same place, with its Undo', () => {
  const d = home({ last: { words: 'photo 6', room: null, who: null } }), note = { id: 'others', what: 'Photo 6 is now of no room.', more: '', then: '', side: false, undo: true };
  assert.equal(K.dock(d, view({ cur: 'others' })), '');
  const html = K.dock(d, view({ cur: 'others', note })); assert.match(plain(html), /^Undo Photo 6 is now of no room\.$/); assert.match(html, /data-undo/);
  assert.equal(K.undo(d, view({ cur: 'others', note })), '', 'and is not there twice');
  assert.equal(K.dock(d, view({ cur: 'floor', note: { ...note, id: 'floor', undo: false } })), '', 'the floor says it itself');
});
test('a home without a building says what a touch did, and asks nothing', () => {
  const d = home({ sides: [], floor: null, last: { words: 'kitchen', room: null, who: null }, rooms: home().rooms.map((r) => ({ ...r, can: [], sides: [] })) });
  assert.equal(K.dock(d, view({ cur: 'r1' })), '');
  assert.match(plain(K.dock(d, view({ cur: 'r1', note: { id: 'r1', what: 'Kitchen is taken out.', more: '', then: '', side: false, undo: true } }))), /^Undo Kitchen is taken out\.$/);
  const list = { ...unread(), sides: [], floor: null }; assert.equal(K.dock(list, view({ cur: 'living' })), '');
});
test('Undo says what stands again', () => {
  const d = home({ last: { words: 'kitchen', room: 'r2', who: null } }), put = (id: string, to: object) => ({ ...d, at: 120, last: null, rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...to } : r)) }), back = (was: RoomsData, now: RoomsData) => K.did({ do: 'undo', undo: was.at }, was, now, null);
  assert.equal(back(put('r2', { sides: ['180'], by: 'hand' }), { ...d, at: 130, last: null }).said, 'Taken back. Kitchen: which side?');
  const north = back(d, put('r4', { sides: ['0'], by: 'hand' }));
  assert.deepEqual([north.to, north.note!.what, north.note!.undo], ['r4', 'Taken back. Bedroom, green wall is north again.', false]);
  assert.equal(back(d, put('r2', { name: 'Kitchen' })).note!.what, 'Taken back: kitchen. It is called Kitchen again.');
  assert.equal(back(put('r2', { sides: ['180'], by: 'hand' }), { ...d, at: 130, last: null }).note!.what, 'Taken back: kitchen.');
  assert.equal(back(d, { ...d, at: 120, last: null, floor: { ...d.floor!, shown: 2 } }).said, 'Taken back. 2nd floor again.');
  assert.equal(back({ ...d, rooms: d.rooms.slice(1) }, { ...d, at: 120 }).note!.what, 'Taken back. Living room is there again.');
  assert.equal(back(home({ last: { words: 'building', room: null, who: null }, sides: [] }), { ...d, at: 120 }).note!.what, 'Taken back: its building. Its rooms have their sides again.');
  assert.equal(back(d, d).said, 'Nothing was taken back: it had changed since.');
  // What somebody else changed, and came with the same answer, is not what was taken back.
  const theirs = put('r1', { sides: ['0'], by: 'hand' });
  assert.equal(back({ ...put('r2', { sides: ['180'], by: 'hand' }), last: { words: 'kitchen', room: 'r2', who: null } }, { ...theirs, at: 130 }).said, 'Taken back. Kitchen: which side?');
  const more = K.marked(d, { do: 'add', is: ['terrace'], id: 'habcdefgh' });
  assert.equal(back({ ...put('r2', { sides: ['180'], by: 'hand' }), last: { words: 'kitchen', room: 'r2', who: null } }, { ...more, at: 130 }).said, 'Taken back. Kitchen: which side?', 'nor a room that somebody else added');
});
test('of what is taken back one after the other each is named, not the last alone', () => {
  const told = (what: string, said = what) => ({ note: { id: 'r1', what, more: '', then: '', side: true, undo: false }, to: 'r1', said }), row = (what: string, all: string[]) => K.inARow(told(what), all);
  assert.equal(row('Taken back. Bedroom 1 is north again.', ['living room', 'bedroom 1']).note!.what, 'Taken back: living room, then bedroom 1. Bedroom 1 is north again.');
  assert.equal(row('Taken back: terrace.', ['photo 5', 'living room and kitchen', 'terrace']).note!.what, 'Taken back: photo 5, then living room and kitchen, then terrace.');
  assert.equal(row('Taken back: its building. Its rooms have their sides again.', ['kitchen', 'building']).said, 'Taken back: kitchen, then building. Its rooms have their sides again.');
  assert.equal(row('Undo: kitchen.', ['living room', 'kitchen']).note!.what, 'Undo: living room, then kitchen.');
  assert.equal(row('Taken back. Kitchen is north again.', ['kitchen']).note!.what, 'Taken back. Kitchen is north again.'); assert.equal(row('Taken back. Kitchen is north again.', ['kitchen', 'kitchen']).note!.what, 'Taken back. Kitchen is north again.', 'twice of one room: what stands is what counts');
  assert.deepEqual(K.inARow({ note: null, to: null, said: 'Nothing was taken back: it had changed since.' }, ['a', 'b']), { note: null, to: null, said: 'Nothing was taken back: it had changed since.' });
});
test('a refusal is read over the name that is being written, in the one list too', () => {
  const list = unread(), at = list.rooms.find((r) => r.is[0] === 'bedroom')!.id, note = { id: at, what: 'Not saved: this room got another name later, at 14:12.', more: '', then: '', side: false, undo: false };
  assert.match(plain(K.dock(list, view({ cur: at, naming: at, note }))), /^Not saved: this room got another name later, at 14:12\. What is /);
});
test('where the home was read meanwhile the receipt says so, and a touch nobody can place asks which room it meant', () => {
  const was = unread(), now = home({ rooms: [room('r1', ['living'], 'Living room', { photos: [1], sides: ['270s'], by: 'hand' }), room('r4', ['bedroom'], 'Bedroom 1', { photos: [5] }), room('r5', ['bedroom'], 'Bedroom 2', { photos: [6] })] });
  assert.equal(K.did({ do: 'sides', room: 'living', sides: ['270s'] }, was, now, 'r1').note!.then, 'Its photos were sorted by room meanwhile.');
  const pick = K.meant({ do: 'sides', room: 'bedroom', sides: ['270s'] }, was, now, 'Not kept: there are two bedrooms now.');
  assert.deepEqual(pick, { what: 'Not kept: there are two bedrooms now.', ask: 'Which one looks west?', rooms: ['r4', 'r5'], of: 'room' });
  assert.match(plain(K.dock(now, view({ cur: 'r1', pick }))), /^Not kept: there are two bedrooms now\. Which one looks west\? Bedroom 1 Bedroom 2 None of them$/);
  assert.equal(K.meant({ do: 'sides', room: 'terrace', sides: ['90'] }, was, now, 'x'), null);
  // The second that waited is asked about too: by then the page knows the new rooms only, so its kind comes with the touch.
  const seen = (more: object) => ({ of: 'x@1', at: 1, ...more }), bed = { is: ['bedroom'] as Kind[], name: 'Bedroom', photos: [] };
  assert.deepEqual(K.meant({ do: 'sides', room: 'bedroom', sides: ['90'] }, now, now, 'x', seen({ was: bed })), { what: 'x', ask: 'Which one looks east?', rooms: ['r4', 'r5'], of: 'room' });
  assert.equal(K.meant({ do: 'sides', room: 'bedroom', sides: ['90'] }, now, now, 'x'), null);
  // One that names two rooms is asked about the one that is not found; a photo, where it goes.
  assert.deepEqual(K.meant({ do: 'join', room: 'r1', into: 'bedroom' }, now, { ...now, room: 'r1' }, 'x', seen({ into: bed }))!, { what: 'x', ask: 'Which one is it one with?', rooms: ['r4', 'r5'], of: 'into' });
  assert.deepEqual(K.meant({ do: 'move', photo: K.key(now.photos[0]!), to: 'bedroom' }, now, now, 'x', seen({ into: bed }))!, { what: 'x', ask: 'Which one do you mean?', rooms: ['r4', 'r5'], of: 'to' });
  assert.equal(K.meant({ do: 'move', photo: 'no such photo', to: 'bedroom' }, now, now, 'x', seen({ into: bed })), null, 'a photo that is not there any more goes nowhere');
});
test('an address opens the room it names: by its id of this very reading, or by its kind', () => {
  const d = home();
  assert.equal(K.named(d, 'r4')!.id, 'r4'); assert.equal(K.named(d, 'r4', 'house-1@99'), null); assert.equal(K.named(d, 'bedroom')!.id, 'r4'); assert.equal(K.named(d, 'terrace')!.id, 'r3'); assert.equal(K.named(d, 'garden'), null);
  assert.equal(K.opens(d)!.id, 'r1', 'else the page is at its top, and so is the question'); assert.equal(K.opens(unread())!.id, 'living', 'with one list: the first without a side');
  assert.match(K.page(d, view({ cur: 'r1' }), ''), /--pad:0px/, 'the first room has its side: nothing lies over the list'); assert.match(K.page({ ...d, rooms: d.rooms.map((r) => ({ ...r, sides: [], end: null })) }, view({ cur: 'r1' }), ''), /--pad:[1-9]\d+px/, 'and where it is asked, the list begins under the question');
});

const frame: MapFrame = { w: 390, h: 236, lid: 0, small: true, air: true, size: (t) => [t.length * 7 + 21, 28] };
test('the map draws the walls that are free on the room’s own floor, and names each beside its wall', () => {
  const d = home(), up = K.chart(d, view({ cur: 'r2' }), frame), names = (html: string) => [...html.matchAll(/data-wall="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names(up.over).sort(), ['0', '180', '270s', '90'].filter((k) => names(up.over).includes(k)).sort()); assert.ok(names(up.over).length >= 3);
  assert.match(up.cls, /air ask/); assert.match(up.over, /Bron: Luchtopnamen Digitaal Vlaanderen, Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen/); assert.match(K.chart(d, view({ cur: 'r2' }), { ...frame, air: false }).over, /Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen/); assert.match(up.under, /\/tiles\/aerial\/20\//);
  const ground = home({ rooms: d.rooms.map((r) => ({ ...r, level: 0, can: r.can.filter((k) => k !== '0') })) }), low = K.chart(ground, view({ cur: 'r2' }), frame);
  assert.ok(!names(low.over).includes('0')); assert.match(low.over, /class="no" data-k="0"/); assert.equal(low.walls.find((l) => l[0] === '0')![5], false);
  assert.match(K.chart(d, view({ cur: 'r1' }), frame).over, /class="w on" data-k="270s"/);
  assert.doesNotMatch(K.chart(home({ ground: null }), view({ cur: 'r2' }), frame).under, /tiles/);
});
test('no text of an ad or a person becomes markup', () => {
  const bad = '<img src=x onerror=alert(1)>"\'', d = home({ name: bad, why: bad, rooms: [room('r1', ['living'], bad, { photos: [1], line: bad, sun: { say: bad, evening: bad, but: bad, points: null, of: null, used: false }, sides: ['90'] })], photos: [photo(1, 'r1', { sees: bad, flag: bad, src: `https://x/"${bad}` })], sides: SIDES.map((s) => ({ ...s, looks: bad })), last: { words: bad, room: null, who: bad } });
  const all = K.page(d, view({ cur: 'r1', opened: 'r1', id: 'h00000000', here: `/p/x?c=${bad}`, note: { id: 'r1', what: bad, more: bad, then: bad, side: true, undo: false }, told: bad }), '') + K.chart(d, view({ cur: 'r1' }), frame).over + K.look(d, 1).move + K.look(d, 1).img;
  assert.doesNotMatch(all, /<img src=x/); assert.doesNotMatch(all, /onerror=alert\(1\)>/);
});
test('without script every asked room has its question as forms', () => {
  const d = home(), all = K.page(d, view({ cur: 'r2', id: 'habcdefgh' }), ''), r2 = part(all, 'r2');
  assert.match(r2, /<noscript>[^]*name="do" value="sides"[^]*name="was"[^]*<button name="sides" value="270s">The street <small>West<\/small>/); assert.match(r2, /name="end" value="unseen"/);
  assert.match(all, /name="do" value="undo"|name="do" value="floor"/);
  assert.doesNotMatch(K.page(d, view({ cur: 'r2' }), ''), /<form|<noscript/, 'and with script none');
  assert.match(K.page(unread(), view({ cur: 'living', id: 'habcdefgh' }), ''), /<div class="nos" id="living"><b>Living room<\/b>/);
});

test('what else was not kept is said with the question that asks which room was meant, for the answer takes its place', () => {
  const pick = { what: 'Not kept: there are two bedrooms now.', ask: 'Which one do you mean?', rooms: ['r2', 'r3'], of: 'room' as const }, note = { id: 'r2', what: 'Dining room, not kept: that room is not here any more.', more: '', then: '', side: false, undo: false };
  assert.match(plain(K.dock(home(), view({ cur: 'r1', pick, note: { ...note, no: ['dining room'] } }))), /^Not kept: there are two bedrooms now\. Which one do you mean\? Dining room, not kept: that room is not here any more\./);
  assert.doesNotMatch(plain(K.dock(home(), view({ cur: 'r1', pick, note: { ...note, what: 'Kitchen: south-east.' } }))), /south-east/, 'a receipt waits its turn');
});

/** A press on the question's box 5 s after the page came, and what was pressed there before it. */
const press = (o: Partial<Press> = {}): Press => ({ at: 5000, by: 'touch', x: 300, y: 400, on: 'end:unseen:r4', asks: true, ...o });
const before = (ms: number, o: Partial<PressBefore> = {}): PressBefore => ({ ...press(), at: 5000 - ms, on: 'next:r4:r1', ...o });
test('a press means what stands there: the first one, and any that comes once one has seen the question', () => {
  assert.equal(K.meantIt(press(), null, 0), true); assert.equal(K.meantIt(press({ x: 60 }), before(800), 4200), true, 'a calm choice elsewhere, 0.8 s after Next');
  assert.equal(K.meantIt(press({ at: 5700 }), before(0, { on: 'side:90:r1' }), 5000), false, 'a thumb that did not move'); assert.equal(K.meantIt(press({ at: 5700, x: 60 }), before(0, { on: 'side:90:r1' }), 5000), true, 'and one that did');
});
test('nothing on the question or the map counts for 700 ms after it became another one, wherever it is pressed and with what', () => {
  for (const by of ['touch', 'mouse', 'key'] as const) for (const on of ['side:90:r4', 'keep::r4', 'next:r5:r4', 'map']) {
    for (const ms of [0, 60, 200, 390, 600, 699]) assert.equal(K.meantIt(press({ by, on, x: 60 }), before(ms), 5000 - ms), false, `${by} on ${on} after ${ms} ms`);
    assert.equal(K.meantIt(press({ by, on, x: 60 }), before(700), 4300), true, `${by} on ${on} after 700 ms`);
  }
  assert.equal(K.meantIt(press({ at: 4990 }), null, 5000), false, 'nor one that was made before the page had drawn it');
  assert.equal(K.meantIt(press({ asks: false, on: 'jump:r5', x: 60 }), before(200), 4800), true, 'the name of a room is no answer');
});
test('two presses on one place within 700 ms are one, whatever stands there by then', () => {
  for (const by of ['touch', 'mouse'] as const) for (const on of ['undo:', 'big:4', 'jump:r5', 'side:90:r4']) for (const asks of [true, false]) {
    assert.equal(K.meantIt(press({ by, on, asks }), before(600, { by, on }), 0), false, `${by}, ${on}`); assert.equal(K.meantIt(press({ by, on, asks }), before(700, { by, on }), 0), true, `${by}, ${on}, once more and meant`);
  }
  assert.equal(K.meantIt(press({ by: 'key', on: 'undo:', asks: false }), before(300, { by: 'key', on: 'undo:' }), 0), false, 'by the keyboard its place is the control'); assert.equal(K.meantIt(press({ by: 'key', on: 'jump:r5', asks: false }), before(300, { by: 'key', on: 'jump:r4' }), 0), true);
});
test('what has come under a hand that did not move is not pressed by it', () => {
  const thumb = (ms: number, o = {}) => K.meantIt(press(o), before(ms), 5000 - ms), mouse = (ms: number, o = {}, was = {}) => K.meantIt(press({ by: 'mouse', ...o }), before(ms, { by: 'mouse', ...was }), 5000 - ms);
  assert.deepEqual([500, 700, 1000, 1199, 1200].map((ms) => thumb(ms)), [false, false, false, false, true]); assert.equal(thumb(1000, { x: 324 }), false, '24 px are one place'); assert.equal(thumb(1000, { x: 325 }), true);
  assert.deepEqual([500, 700, 1000, 60_000].map((ms) => mouse(ms)), [false, false, false, false]); assert.equal(mouse(1000, {}, { left: true }), true, 'a mouse that was elsewhere meanwhile'); assert.equal(mouse(1000, { y: 425 }), true);
  assert.equal(K.meantIt(press({ by: 'mouse', on: 'big:4', asks: false }), before(1000, { by: 'mouse' }), 4000), true, 'a photo is no answer');
});
test('a wall that asks when it is pressed, and answers when it is pressed again, is not answered by a double press', () => {
  const again = (by: 'touch' | 'mouse', ms: number, was = {}, on = 'map90 of r4') => K.meantIt(press({ by, on }), before(ms, { by, on: 'map90', ...was }), 5000 - ms);
  for (const by of ['touch', 'mouse'] as const) assert.deepEqual([200, 700, 1000, 1199, 1200].map((ms) => again(by, ms)), [false, false, false, false, true], by);
  assert.equal(again('mouse', 700, { left: true }), true, 'a mouse that came back to it'); assert.equal(again('mouse', 60_000, {}, 'map180 of r4'), false, 'another wall that has come under it');
  for (const by of ['touch', 'mouse'] as const) assert.equal(K.meantIt(press({ by, on: 'map90 of r4' }), before(900, { by, on: 'map90' }), 3200), true, `${by}: whoever presses it once a second gets through, though the press before did nothing`);
});
test('− and + of the floor, and the way through the photos, take every press; what comes in their place does not', () => {
  const at = (on: string, was: string, ms: number, turned = 5000 - ms) => K.meantIt(press({ on }), before(ms, { on: was }), turned);
  assert.equal(at('step+', 'step+', 90), true); assert.equal(at('step−', 'step+', 90), true); assert.equal(at('step›', 'step›', 90, 0), true);
  assert.equal(at('side:90:r1', 'step+', 90), false); assert.equal(at('side:90:r1', 'step+', 1000), false); assert.equal(at('step+', 'next:r4:r1', 90), false);
});
