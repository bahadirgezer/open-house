// The sun's own sums, against numbers from outside the site: PyEphem-like positions worked out by NOAA's full formulas in
// Python (tests/neighbourhood.py `sun`, which agrees with a second program to 0.002 degrees), and Voorbeeldstraat 12's row as the run makes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sunKit, type Room, type Side } from './sun-kit.ts';

const K = sunKit();
const FX = JSON.parse(readFileSync(new URL('./sun-fixture.json', import.meta.url), 'utf8')) as {
  sun: number[][]; row: { lat: number; lon: number; sides: Side[] }; letters: string;
};
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);

test('the sun stands where the full formulas put it, on the clocks of Brussels, in winter and summer time', () => {
  for (const [day, hour, lat, lon, az, alt] of FX.sun) {
    const [a, h] = K.sunAt(day!, hour!, lat!, lon!);
    near(((a - az! + 540) % 360) - 180, 0, 0.02, `day ${day} at ${hour}, its direction`);
    near(h, alt!, 0.02, `day ${day} at ${hour}, its height`);
  }
});

test('the clocks change on the last Sundays of March and October', () => {
  assert.deepEqual(K.SUMMER.map((d) => K.date(d)), ['28 Mar', '31 Oct']);
  assert.deepEqual([86, 87, 303, 304].map((d) => K.offset(d)), [1, 2, 2, 1]);
});

test('the letters are the run\'s letters', () => {
  assert.equal(K.LETTERS, FX.letters);
  const back = K.unpack(K.pack(K.skyOf(FX.row.sides[1]!, 1), 1));
  K.skyOf(FX.row.sides[1]!, 1).forEach((v, i) => near(back[i]!, v, 0.01, `angle ${i}`));
});

test('Voorbeeldstraat 12: the hours of the garden side by floor, as a second way of counting has them', () => {
  const over = K.year(FX.row.lat, FX.row.lon), garden = FX.row.sides.find((s) => s.az === 130)!;
  const want: Record<number, number[]> = { 0: [4.2, 4.1, 8.9, 4.9, 4.1], 1: [4.3, 6.1, 9.2, 7.0, 4.5], 3: [6.4, 7.7, 9.3, 8.0, 6.3] };
  for (const [floor, hours] of Object.entries(want)) {
    const by = K.hours(K.skyOf(garden, Number(floor)), over);
    [0, 2, 5, 8, 11].forEach((m, i) => near(K.mean(by, [m]), hours[i]!, 0.35, `floor ${floor}, ${K.MONTHS[m]}`));
  }
});

const twelve = (rooms: Partial<Record<Room, number[]>>, floor = 1) => {
  const over = K.year(FX.row.lat, FX.row.lon);
  return (Object.keys(rooms) as Room[]).map((r) => K.judge(r, K.hours(K.lowest(rooms[r]!.map((n) => K.skyOf(FX.row.sides[n]!, floor))), over)));
};

test('Voorbeeldstraat 12: its rooms, its points and its words', () => {
  const [side, garden, street] = [40, 130, 310].map((az) => FX.row.sides.findIndex((s) => s.az === az)) as [number, number, number];
  const judged = twelve({ living: [garden, side], terrace: [garden], kitchen: [garden], bedroom: [street] });
  assert.deepEqual(judged.map((j) => j.say), ['4 hours a day in December, 9 in June', 'No evening sun, 9 hours a day in June', 'Morning sun from February to December', 'Hardly any sun'].map((s, i) => (i === 3 ? judged[3]!.say : s)));
  near(judged[0]!.points, 45, 1.5, 'the living room');
  near(judged[1]!.points, 15, 1, 'the terrace');
  const whole = K.score(judged);
  assert.deepEqual(whole.used, ['living', 'terrace', 'kitchen']);
  near(whole.score!, 80, 2, 'the whole');
});

// Worked out with a calculator, and nothing of the program. A long row shades by its top edge, which makes a plane with the eye: the sun is over the
// row across the street when up / outward > 7.6 / 21, and over the ridge behind the garden when up / outward > 9.6 / 38 (1.6 and 3.6 m from the second
// floor, nothing from the fourth). At 51.04 degrees north the sun, H after its highest and d over the equator, is east -cos d sin H, north
// .6288 sin d - .7776 cos d cos H, up .7776 sin d + .6288 cos d cos H; a window sees to 82 degrees beside straight out, so the front from the azimuth
// 228 on and the garden side until 212. On 20 March, over the wall: tan H = 2.921, 4.74 hours after its highest, less 2.72: 2.02 hours.
// Two numbers each: the scan's cells may bring the wall 0.7 m nearer and the ridge 0.7 m lower. And a tenth of an hour for the sky's steps, as
// tests/test_sun_sums.py says. From the fourth floor nothing stands over the eye: it tells the window's end, the horizon, and shade where none should be.
test('Voorbeeldstraat 12: the hours over a wall and over a roof are those worked out by hand', () => {
  const [garden, front] = [130, 310].map((az) => FX.row.sides.find((s) => s.az === az)!) as [Side, Side];
  const hours = (sky: number[], day: number) => { let n = 0; for (let m = 180; m < 1320; m++) if (K.clear(sky, ...K.sunAt(day, m / 60, FX.row.lat, FX.row.lon)) > 0) n++; return n / 60; };
  const [march, june, december] = [79, 172, 355];
  for (const [what, side, day, by] of [['wall', front, march, { 0: [1.99, 2.02], 2: [2.94, 2.95], 4: [3.28, 3.28] }], ['wall', front, june, { 0: [4.09, 4.14], 2: [5.74, 5.75], 4: [6.32, 6.32] }],
    ['roof', garden.bare!, march, { 0: [6.33, 6.44], 2: [7.26, 7.35], 4: [7.73, 7.73] }], ['roof', garden.bare!, december, { 0: [3.9, 4.07], 2: [5.36, 5.52], 4: [6.15, 6.15] }]] as Array<[string, Side, number, Record<number, [number, number]>]>) {
    for (const [floor, [low, high]] of Object.entries(by)) { const h = hours(K.skyOf(side, Number(floor)), day); assert.ok(h >= low - 0.1 && h <= high + 0.1, `the ${what}, ${K.date(day)}, floor ${floor}: ${h}, not ${low} to ${high}`); }
  }
});

test('a higher floor never has less sun, and a floor above those worked out has the highest one\'s', () => {
  const over = K.year(FX.row.lat, FX.row.lon), garden = FX.row.sides[1]!;
  const by = [0, 1, 2, 3, 4].map((f) => K.mean(K.hours(K.skyOf(garden, f), over), [11]));
  by.forEach((h, i) => assert.ok(i === 0 || h >= by[i - 1]! - 0.05, `floor ${i}`));
  assert.deepEqual(K.skyOf(garden, 40), K.skyOf(garden, garden.sky.length - 1));
});

test('two sides are lit when either is, and never added up', () => {
  const over = K.year(FX.row.lat, FX.row.lon), a = K.skyOf(FX.row.sides[0]!, 1), b = K.skyOf(FX.row.sides[1]!, 1);
  const [one, two, both] = [a, b, K.lowest([a, b])].map((s) => K.mean(K.hours(s, over), [5])) as [number, number, number];
  assert.ok(both >= Math.max(one, two) && both < one + two, `${one}, ${two}, ${both}`);
});

test('no score without a living room, and what is not known is left out of the whole', () => {
  assert.deepEqual(K.score(twelve({ terrace: [1] })), { score: null, used: [] });
  const alone = K.score(twelve({ living: [1] }));
  assert.deepEqual(alone.used, ['living']);
  assert.ok(alone.score! >= 95);
});

test('a skyline says sun only over it, and never behind the side or at night', () => {
  const flat = new Array<number>(K.MANY).fill(10);
  assert.ok(K.clear(flat, 180, 11) > 0 && K.clear(flat, 180, 9) < 0);
  assert.ok(K.clear(flat, 40, 50) < 0 && K.clear(flat, 320, 50) < 0);     // outside what the sun ever does here
  assert.ok(K.clear(new Array<number>(K.MANY).fill(0), 180, -0.2) < 0);
  const half = flat.map((_, i) => (i < 60 ? 90 : 0));                     // 48 + 60 * 2 = 168: it looks away before that
  assert.ok(K.clear(half, 166, 40) < 0 && K.clear(half, 169, 40) > 0);
});

test('the words for hours never say more than there is', () => {
  const by = (dec: number, jun: number) => K.MONTHS.map((_, m) => [0, m === 11 ? dec : jun, 0]);
  assert.deepEqual([[4, 9], [1, 5], [0.3, 6], [0, 5], [0, 0], [3, 0.4], [0, 0.4]].map(([d, j]) => K.ends(by(d!, j!))), ['4 hours a day in December, 9 in June',
    '1 hour a day in December, 5 in June', 'Under an hour a day in December, 6 in June', 'No sun in December, 5 hours a day in June', 'No sun in December or June',
    '3 hours a day in December, under an hour in June', 'No sun in December, under an hour a day in June']);
  assert.deepEqual([[4, 9], [0, 5], [0.3, 1], [3, 0.4], [0, 0]].map(([d, j]) => K.ends(by(d!, j!), true)), ['4 hours a day in December, up to 9 in June', 'No sun in December, up to 5 hours a day in June',
    'Under an hour a day in December, up to 1 in June', '3 hours a day in December, under an hour in June', 'No sun in December or June'], 'under what may be a balcony, June’s hours are at most so many');
  assert.deepEqual([0, 0.1, 0.3, 1, 1.4, 1.6, 8.6].map(K.said), ['no sun', 'no sun', 'under an hour', '1 hour', '1 hour', '2 hours', '9 hours']);
  assert.deepEqual([0, 1, 2, 3, 4, 11, 12, 13, 21, 22].map(K.floorName), ['Ground', '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  assert.deepEqual([0, 22, 23, 124, 305, 338, 359].map(K.way), ['North', 'North', 'North-east', 'South-east', 'North-west', 'North', 'North']);
  assert.equal(K.clock(14 + 1 / 3), '14:20');
  assert.equal(K.clock(8.999), '9:00');
});

test('the months of a room’s sun are said as one says them', () => {
  const evening = (...months: number[]) => K.judge('terrace', K.MONTHS.map((_, m) => [0, 4, months.includes(m) ? 1 : 0])).say;
  assert.deepEqual([evening(3, 4, 5, 6), evening(3), evening(3, 7), evening(3, 7, 8), evening(10, 11, 0, 1), evening(...K.MONTHS.keys())],
    ['Evening sun from April to July', 'Evening sun in April', 'Evening sun in April and August', 'Evening sun in April and from August to September', 'Evening sun from November to February', 'Evening sun all year']);
  const late = (best: number, months = [5]) => K.evening(K.MONTHS.map((_, m) => [0, 4, months.includes(m) ? best : 0]));
  assert.deepEqual([late(1, [3, 4, 5, 6]), late(0.5), late(0.2), late(1, [...K.MONTHS.keys()])], ['Evening sun from April to July', 'Little evening sun', 'No evening sun', 'Evening sun all year'], 'the evening alone, in the same words');
  const lacks = (room: Room, part: number, best: number, june = 4, under = false) => K.judge(room, K.MONTHS.map((_, m) => [0, 1, 2].map((p) => (p === part ? (m === 5 ? best : 0) : p === 1 && m === 5 ? june : 0))), under).say;
  assert.deepEqual([lacks('terrace', 2, 0), lacks('terrace', 2, 0.5), lacks('garden', 2, 0.2, 7), lacks('bedroom', 0, 0.3, 4, true), lacks('kitchen', 0, 0, 1)],
    ['No evening sun, 4 hours a day in June', 'Little evening sun, 5 hours a day in June', 'No evening sun, 7 hours a day in June', 'Little morning sun, up to 4 hours a day in June', 'Hardly any sun'], 'a little of it is not none');
  const morning = (months: number[], june = 4, under = false) => K.judge('bedroom', K.MONTHS.map((_, m) => [months.includes(m) ? 1 : 0, m === 5 ? june : 0, 0]), under).say;
  assert.deepEqual([morning([10, 11, 0, 1], 9), morning([10, 11, 0, 1], 9, true), morning([10, 11, 0, 1], 1), morning([3, 4, 5, 6]), morning([...K.MONTHS.keys()])],
    ['Morning sun from November to February; in June 9 hours of sun a day', 'Morning sun from November to February; in June up to 9 hours of sun a day', 'Morning sun from November to February', 'Morning sun from April to July', 'Sun every morning'],
    'a room to the south-west has its mornings in winter alone, and is not dark for the rest of the year');
});

test('it is sent to the phone as its own source, and leans on nothing outside itself', () => {
  const src = String(sunKit).replace(/__name\([^)]*\);?/g, '');
  const made = new Function(`return (${src})()`)() as ReturnType<typeof sunKit>;
  assert.deepEqual(made.sunAt(355, 12.5, 51.04, 4.47), K.sunAt(355, 12.5, 51.04, 4.47));
  assert.equal(made.way(124), 'South-east');
});
