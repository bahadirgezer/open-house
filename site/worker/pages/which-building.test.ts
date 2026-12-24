// Which building a home is in, asked on the drawing round its address (/p/{id}/rooms?building=, which-building.ts): every house is a link to itself, by
// where it stands and by name, and the one touched is asked about before it is kept. And why a home has no sides, in words.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FX, HOME } from '../lib/sun-fixture.ts';
import { SUN_CSS } from '../lib/sun-style.ts';
import { OWNER } from '../people.ts';
import { ADA, roomsHome as home, SE, wordsOf, type Made } from './home-fixture.ts';

const [other, third] = (FX.plan.houses as Array<[string, number[]]>).filter(([id]) => id).map(([id]) => id) as [string, string], bare = { ...FX.plan, home: undefined }, ASK = '/p/p_a/rooms?building=';
const words = (html: string) => wordsOf(html.slice(html.indexOf('<div class="rs"')));
const partOf = (html: string) => wordsOf(/<section class="sun"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '');

test('every house is a link to itself, on the drawing and by name, the nearest first; the way back is to its floor, where one came from', async () => {
  const ask = await (await home()).html(ASK), near = [...(/<nav class="s-chips"[\s\S]*?<\/nav>/.exec(ask)?.[0] ?? '').matchAll(/<a href="\/p\/p_a\/rooms\?building=(\w+)">([^<]+)<\/a>/g)].map((m) => [m[1]!, m[2]!]);
  assert.match(ask, /<title>Voorbeeldstraat 12: its building[^<]*<\/title>/); assert.match(ask, /Which building is it\?/); assert.match(ask, /<a class="s-up" href="\/p\/p_a\/rooms#floor">/); assert.doesNotMatch(ask, /Not on the map yet/);
  assert.match(ask, new RegExp(`<a href="/p/p_a/rooms\\?building=${other}" tabindex="-1"><path class="s-bd"`)); assert.deepEqual([near.length, near[0]], [8, [FX.row.building, 'At its address']]);
  const metres = near.slice(1).map(([, w]) => Number(/^(\d+) m (north|south|east|west)(-east|-west)?(, \d+ m²)?$/.exec(w!)![1]));
  assert.deepEqual(metres, [...metres].sort((a, b) => a - b)); assert.equal(new Set(near.map(([, w]) => w)).size, 8, 'and no two alike');
});

test('on a wide window the photo from the air lies under the houses; a phone keeps the drawing, and asks for no photo', async () => {
  const ask = await (await home()).html(ASK), air = /<div class="s-air"[^>]*>([\s\S]*?)<\/div>/.exec(ask)!, tiles = [...air[1]!.matchAll(/<img src="\/tiles\/aerial\/20\/(\d+)\/(\d+)" alt="" loading="lazy" decoding="async" style="left:(-?[\d.]+)%;top:(-?[\d.]+)%">/g)].map((m) => m.slice(1).map(Number)), side = Number(/--tile:([\d.]+)%/.exec(air[0])![1]);
  assert.ok(tiles.length >= 25 && tiles.length <= 49, `${tiles.length} tiles`); assert.ok(ask.indexOf('class="s-air"') < ask.indexOf('class="s-bd"'), 'under the houses, which stay links');
  const n = 2 ** 20, { lat, lon } = FX.row as unknown as { lat: number; lon: number }, x = ((lon + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n, its = tiles.find(([a, b]) => a === Math.floor(x) && b === Math.floor(y))!;
  assert.ok(Math.abs(its[2]! + (x % 1) * side - 50) < 0.02 && Math.abs(its[3]! + (y % 1) * side - 50) < 0.02, 'its address is the middle of the photo as of the drawing');
  for (const axis of [2, 3]) assert.ok(Math.min(...tiles.map((t) => t[axis]!)) <= 0 && Math.max(...tiles.map((t) => t[axis]!)) + side >= 100, 'and it reaches as far');
  const [phone, wide] = [SUN_CSS.split(/@media \(min-width:960px\)\{/)[0]!, SUN_CSS.split(/@media \(min-width:960px\)\{/)[1]!]; assert.match(phone, /\.s-air,\.s-by\{display:none\}/); assert.match(wide, /\.s-air,\.s-by\{display:block\}/);
  assert.match(words(ask), /Bron: Luchtopnamen Digitaal Vlaanderen, Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen/);
});

test('the one touched is asked about; kept, its rooms are asked anew on its own walls; and Undo has the old ones back', async () => {
  const { raw, html, data, after, tap } = await home(), was = await after({ do: 'sides', room: 'r5', sides: [SE] }), chosen = await html(ASK + other);
  assert.match(words(chosen), /Is this its building\? The one \d+ m [a-z-]+ of its address\. Which side its rooms are on is asked again\. Use this building/); assert.match(chosen, new RegExp(`name="building" value="${other}"`));
  assert.match(words(await html(ASK + '999999')), /Which building is it\?/, 'one that is not on the drawing is not asked about');
  const kept = await tap(was, { do: 'building', building: other }, false); assert.deepEqual([kept.status, kept.headers.get('location')], [303, '/p/p_a/rooms']);
  const now = await data(); assert.deepEqual([now.sides, now.why, now.which, now.last?.words], [[], 'You pointed out its building. Its sides come by themselves.', { href: ASK, words: 'Choose another building' }, 'building']);
  const owner = (raw.prepare(`SELECT name FROM people WHERE id = ?`).get(OWNER) as { name: string }).name; assert.equal((await data('/p/p_a/rooms', ADA)).why, `${owner} pointed out its building. Its sides come by themselves.`, 'for the other in their hunt it has a name');
  const page = await html(ASK); assert.match(words(page), /This is its building You pointed out its building\. Its sides come by themselves\. Touch another to change it\..*Go by the official register again/); assert.match(page, new RegExp(`building=${other}" tabindex="-1"><path class="s-bd s-ot"`));
  assert.match(partOf(await html('/p/p_a')), /You pointed out its building\. Its sides come by themselves\. Choose another building/);
  const back = await after({ do: 'undo', undo: now.at }); assert.deepEqual([back.rooms, back.score], [was.rooms, was.score]);
  await after({ do: 'building', building: FX.row.building }); assert.deepEqual((await data()).rooms, was.rooms, 'the register’s own, pointed at: as if nobody had pointed');
});

test('who pointed it out is who did, whoever said something of the home since; and sides that were set on a building are back with it', async () => {
  const { data, html, after } = await home(), asked = async (building: string) => /Is this its building\?.*?(?=Use this building)/.exec(words(await html(ASK + building)))![0];
  await after({ do: 'sides', room: 'r5', sides: [SE] }); await after({ do: 'building', building: other }, undefined, ADA); await after({ do: 'name', room: 'r5', name: 'Study' });
  assert.equal((await data()).why, 'Ada pointed out its building. Its sides come by themselves.'); assert.equal((await data('/p/p_a/rooms', ADA)).why, 'You pointed out its building. Its sides come by themselves.');
  assert.match(await asked(FX.row.building), /The one at its address\. The sides set there count again\. $/); assert.doesNotMatch(await asked(third), /asked again|count again/, 'nothing was said of the walls of this one');
  await after({ do: 'building', building: FX.row.building }); const back = (await data()).rooms.find((r) => r.id === 'r5')!; assert.deepEqual([back.name, back.sides, back.by], ['Study', [SE], 'hand']);
  assert.match(await asked(other), /Which side its rooms are on is asked again\. $/);
});

test('of homes that are one, who said the building and the floor that count is who said them last, whichever home was touched since', async () => {
  const { raw, data, after } = await home(), mine = await after({ do: 'floor', floor: 2 }), at = mine.at + 1, did = ['building', 'floor'].map((words) => ({ words, room: null, who: ADA }));
  raw.exec(`INSERT INTO properties (id, type, status, first_seen, last_seen, merged_into) VALUES ('p_b', 'apartment', 'for_sale', 1, 1, 'p_a')`);
  raw.prepare(`INSERT INTO sun_set (property_id, at, person_id, building, floor, rooms, undo, word) VALUES ('p_b', ?1, ?2, ?3, 3, '{}', '[null,null]', ?4)`)
    .run(at, ADA, other, JSON.stringify({ at, building: other, when: { building: at, floor: at }, layers: [], five: {}, did }));
  const now = await after({ do: 'name', room: 'r5', name: 'Study' }); assert.ok(now.at > at);
  assert.deepEqual([now.why, now.floor!.line], ['Ada pointed out its building. Its sides come by themselves.', '3rd floor, set by Ada']);
});

test('the dot is said to be what it is: the address, the ad’s pin, or the building a person chose', async () => {
  const at = await home(); assert.match(words(await at.html(ASK)), /the nearest first\. The dot is its address\./); assert.match(words(await at.html(ASK + other)), /Is this its building\? The one \d+ m [a-z-]+ of its address\./);
  const pin = await home({ sun: { why: 'address', building: null, plan: bare } }); assert.match(words(await pin.html(ASK)), /does not know this address, so its building is not known\. Touch it on the map, or choose here, the nearest first\. The dot is where its ad puts it\./);
  assert.match(words(await pin.html(ASK + other)), /The one \d+ m [a-z-]+ of where its ad puts it\./);
  assert.match(words(await (await home({ sun: { why: 'none', building: null, plan: bare } })).html(ASK)), /The official map does not say which building this home is in\. Touch it on the map, or choose here, the nearest first\. The dot is its address\. Not on the map yet\? Leave it open\./);
  assert.match(await (await home({ sun: { why: 'none', building: null, plan: bare, sides: null } })).html(ASK), /<a class="s-up" href="\/p\/p_a\/rooms">/, 'without sides its rooms begin with what is asked');
  const lettered = await home();       // 12B, where the register has 12 alone: its ad's pin stands in that building, and is what is drawn round
  lettered.raw.exec(`UPDATE properties SET address_id = NULL, lat = (SELECT lat + 0.0000004 FROM sun), lon = (SELECT lon FROM sun)`); assert.match(words(await lettered.html(ASK)), /The dot is where its ad puts it\. ?At its address /, 'its building is known all the same');
  lettered.raw.exec(`UPDATE properties SET address_id = 'be-vl:1'`); assert.match(words(await lettered.html(ASK)), /The dot is its address\./, 'the register’s own point, which is its pin too');
  await at.after({ do: 'building', building: other }); at.raw.prepare(`UPDATE sun SET asked = ?1, building = ?1`).run(other);      // the run has worked that one out, and drawn round it
  assert.match(words(await at.html(ASK)), /The dot is the one chosen now\. ?The one chosen now \d/, 'and it is the first on the list'); assert.match(words(await at.html(ASK + third)), /The one \d+ m [a-z-]+ of the one chosen now\./);
  assert.match(words(await at.html(ASK + other)), /This is its building Touch another to change it\./, 'worked out, it does not say that it is not');
  await at.after({ do: 'building', building: null }); assert.match(words(await at.html(ASK)), /The dot is the one chosen before\. ?The one chosen before /, 'until the next run has the register’s again');
});

test('one that says nothing either can be changed again, one that is very large asks nobody, and without a drawing nothing is asked', async () => {
  const { html, data, after, raw } = await home({ sun: { why: 'large', building: null, plan: bare } }), of = async (made: Made) => (await (await home(made)).data()).which;
  assert.equal((await data()).which, null, 'the home is in it: only which walls are its own is not known');
  await after({ do: 'building', building: other }); raw.prepare(`UPDATE sun SET asked = ?`).run(other); assert.match(partOf(await html('/p/p_a')), /over 2\.000 m².* Choose another building /);
  raw.exec(`UPDATE properties SET status = 'gone'`); raw.exec(`UPDATE sun SET asked = NULL`); assert.match(partOf(await html('/p/p_a')), /You pointed out its building\. The home is off the market since, so its sides are not worked out\. Choose another building/);
  assert.deepEqual([await of({ sun: { why: 'none', building: null, plan: bare } }), await of({ sun: { why: 'none', building: null, plan: null } })], [{ href: ASK, words: 'Show which building it is' }, null]);
  const none = await home({ sun: null, read: HOME }), page = await none.html(ASK); assert.match(page, /class="rms/, 'asked for all the same, it is the page of its rooms');
});
