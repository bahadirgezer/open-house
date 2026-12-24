// The sun map's sums: a place and its spot in the frame agree both ways, however the map is turned and tilted; the drawing's own rule is
// the same rule; a leaning map is covered by its pictures; heights, houses, trees and shade come out of a square as they stand in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packed } from '../ground-tiles.ts';
import { groundKit, type Cam, type Frame, type Land } from './ground-kit.ts';
import { lambertKit } from './lambert.ts';

const K = groundKit(), L = lambertKit(), [U, V] = K.worldOf(51.0281, 4.4803);
const near = (a: number, b: number, off: number, what: string) => assert.ok(Math.abs(a - b) <= off, `${what}: ${a} is not ${b}`);
const FRAMES: Frame[] = [{ w: 390, h: 700, x: 195, y: 250 }, { w: 1280, h: 720, x: 740, y: 360 }];
const CAMS: Cam[] = [[17, 0, 0], [17.4, 30, 45], [18.6, -118, 65], [16.2, 200, 20]].map(([z, turn, tilt]) => ({ u: U, v: V, z: z!, turn: turn!, tilt: tilt! }));
/** An even run of numbers that is the same every time. */
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

test('a point of the frame and the place on the ground under it are each other, turned and tilted', () => {
  for (const f of FRAMES) for (const cam of CAMS) {
    const e = K.eye(cam, f);
    assert.deepEqual(K.onScreen(e, cam.u, cam.v).slice(0, 2), [f.x, f.y], 'the middle is where the clear part of the frame has it');
    for (const [x, y] of [[0, 0], [f.w, 0], [f.w, f.h], [0, f.h], [f.x, 40], [31, f.y]] as const) {
      const g = K.onGround(e, x, y), [a, b, far] = K.onScreen(e, g[0], g[1]);
      near(a, x, 1e-3, 'across'); near(b, y, 1e-3, 'down');
      assert.ok(far > 0, 'in front of the eye, up to the frame\'s top corners');
    }
  }
  const [lat, lon] = K.placeOf(U, V);
  near(lat, 51.0281, 1e-9, 'latitude'); near(lon, 4.4803, 1e-9, 'longitude');
});

test('turned to the east, the east is up; leaned back, what is far is small and what is tall reaches up', () => {
  const f = FRAMES[0]!, m = 1 / K.metresAt(V, 17), up = (cam: Partial<Cam>, u: number, v: number, high = 0) => K.onScreen(K.eye({ u: U, v: V, z: 17, turn: 0, tilt: 0, ...cam }, f), u, v, high);
  const step = 100 * m / (256 * 2 ** 17);
  near(up({}, U + step, V)[0], f.x + 100 * m, 1e-6, 'east is to the right'); near(up({}, U, V + step)[1], f.y + 100 * m, 1e-6, 'south is down');
  near(up({ turn: 90 }, U + step, V)[1], f.y - 100 * m, 1e-6, 'east is up');
  const [a, b] = [up({ tilt: 60 }, U, V - step), up({ tilt: 60 }, U, V + step)];
  assert.ok(f.y - a[1] < b[1] - f.y && a[2] > b[2], 'the north is further off and smaller');
  assert.ok(up({ tilt: 60 }, U, V, 20 * m)[1] < f.y - 15 * m, 'a tall house reaches up the frame');
  near(up({}, U, V, 20 * m)[1], f.y, 1e-9, 'from straight above it does not');
});

test('what a finger holds stays under it while the map moves, zooms, turns and tilts', () => {
  const roll = dice(7);
  for (const f of FRAMES) for (const cam of CAMS) for (let n = 0; n < 20; n++) {
    const x = roll() * f.w, y = roll() * f.h, at = K.onGround(K.eye(cam, f), x, y), to = [roll() * f.w, roll() * f.h] as const;
    const next = K.held({ ...cam, z: cam.z + roll() - 0.5, turn: cam.turn + roll() * 60, tilt: roll() * 65 }, f, to[0], to[1], at), [a, b] = K.onScreen(K.eye(next, f), at[0], at[1]);
    near(a, to[0], 1e-3, 'across'); near(b, to[1], 1e-3, 'down');
  }
});

test('the drawing\'s rule for a square puts every metre of it where the sums do, high or low', () => {
  const [X, Y] = L.toLambert(51.0281, 4.4803), lay = K.layOf(Math.floor(X / 256), Math.floor(Y / 256), L.toWgs), [w, s] = [Math.floor(X / 256) * 256, Math.floor(Y / 256) * 256], roll = dice(3);
  for (let n = 0; n < 50; n++) {                                            // one straight rule a square, right to a centimetre
    const [x, y] = [roll() * 256, roll() * 256], p = K.worldOf(...L.toWgs(w + x, s + y)), m = K.metresAt(p[1], 0) * 256;
    near((lay[0] + x * lay[2] + y * lay[4] - p[0]) * m, 0, 0.01, 'east'); near((lay[1] + x * lay[3] + y * lay[5] - p[1]) * m, 0, 0.01, 'south');
  }
  for (const f of FRAMES) for (const cam of CAMS) {
    const e = K.eye(cam, f), M = K.matrix(e, lay, 1), pixels = Math.hypot(lay[2], lay[3]) * e.s;
    for (const [x, y, z] of [[10, 20, 0], [200, 30, 9], [120, 250, 31], [128, 128, 3]] as const) {
      const [a, b, c, d] = [0, 1, 2, 3].map((r) => M[r]! * x + M[4 + r]! * y + M[8 + r]! * z + M[12 + r]!) as [number, number, number, number];
      const [sx, sy, far] = K.onScreen(e, lay[0] + x * lay[2] + y * lay[4], lay[1] + x * lay[3] + y * lay[5], z * pixels);
      near((a / d + 1) / 2 * f.w, sx, 0.05, 'across'); near((1 - b / d) / 2 * f.h, sy, 0.05, 'down'); near(d / far, 1, 1e-4, 'how far');
      if (sx > 0 && sx < f.w && sy > 0 && sy < f.h) assert.ok(Math.abs(c / d) < 1, 'what the frame shows is not cut off');
    }
  }
});

test('a leaning map is covered by its pictures: the near ones sharp, the far ones coarser, none that no one sees', () => {
  const zoomFor = (z: number) => Math.min(19, Math.floor(z + 0.5)), all = () => true;
  for (const f of FRAMES) for (const cam of CAMS) {
    const e = K.eye(cam, f), got = K.pictures(e, cam.z, zoomFor, all), over = (z: number, u: number, v: number) => got.some((t) => t[0] === z && t[1] === Math.floor(u * 2 ** z) && t[2] === Math.floor(v * 2 ** z));
    assert.ok(got.length && got.length <= 160, `${got.length} pictures`);
    assert.equal(new Set(got.map(String)).size, got.length, 'each once');
    assert.deepEqual(got.map((t) => t[0]), got.map((t) => t[0]!).sort((a, b) => a - b), 'the furthest out first');
    for (let x = 0; x <= f.w; x += 13) for (let y = 0; y <= f.h; y += 13) {
      const [u, v] = K.onGround(e, x, y), z = [...new Set(got.map((t) => t[0]!))].reverse().find((z) => over(z, u, v));
      assert.ok(z !== undefined, `no picture under ${x}, ${y}`);
      const far = K.onScreen(e, u, v)[2], sharp = zoomFor(cam.z + Math.log2(e.d / far));
      assert.ok(z >= sharp && z <= sharp + 2, `zoom ${z} where ${sharp} is sharp`);
    }
  }
  const flat = K.pictures(K.eye({ ...CAMS[0]!, z: 17.2 }, FRAMES[0]!), 17.2, zoomFor, all);
  assert.ok(flat.every((t) => t[0] === 17) && flat.length <= 15, 'looked at from straight above, those the flat map has');
  assert.deepEqual(K.pictures(K.eye(CAMS[0]!, FRAMES[0]!), 17, () => -1, all), [], 'a layer that is not drawn so far out has none');
  assert.ok(K.pictures(K.eye(CAMS[2]!, FRAMES[1]!), CAMS[2]!.z, zoomFor, (z, x) => x % 2 === 0).every((t) => t[1]! % 2 === 0), 'and none is asked for that the layer does not have');
});

test('how far the map leans and how high the houses stand follow how close it is', () => {
  assert.deepEqual([0.3, 1.1, 2.3, 3.5, 9].map((m) => Math.round(K.lean(m))), [65, 65, 33, 0, 0]);
  const phone = FRAMES[0]!, wide = { w: 2000, h: 1100, x: 1000, y: 550 };
  assert.deepEqual([phone, wide].map((f) => Math.round(K.whole(f) * 100)), [Math.round(100000 / Math.max(phone.w, phone.h)), 50], 'the houses that are built are a kilometre of town: that much fills the frame');
  for (const f of [phone, wide]) assert.deepEqual([0.5, 1, 1.25, 1.6].map((m) => Math.round(K.grown(m * K.whole(f), f) * 10)), [10, 10, 5, 0], 'further out they lie down');
});

test('the squares round a spot: as many as it takes, five a side at most, the spot in the middle', () => {
  assert.deepEqual(K.squaresFor(256 * 10 + 5, 256 * 7 + 5, 256 * 10 + 90, 256 * 7 + 90), [10, 7, 1]);
  assert.deepEqual(K.squaresFor(256 * 10 - 40, 256 * 7 + 100, 256 * 10 + 40, 256 * 7 + 150), [9, 6, 2]);
  const [x, y, n] = K.squaresFor(256 * 4, 256 * 4, 256 * 30, 256 * 9);
  assert.deepEqual([x, y, n], [15, 4, 5]);
});

/** Heights and ground of one square, in whole decimetres from 100 m under the sea, rows from north to south. */
const square = (surface: (x: number, y: number) => number | null, ground: (x: number, y: number) => number | null = () => 20) => {
  const s = new Uint16Array(256 * 256), g = new Uint16Array(64 * 64), dm = (v: number | null) => (v === null ? 0 : Math.round((v + 100) * 10));
  for (let r = 0; r < 256; r++) for (let c = 0; c < 256; c++) s[r * 256 + c] = dm(surface(c + 0.5, 255.5 - r));
  for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) g[r * 64 + c] = dm(ground(c * 4 + 2, 254 - r * 4));
  return { surface: s, ground: g };
};
const box = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0, x1 - x0, 0, 0, y1 - y0, x0 - x1, 0].map((v) => v * 10)];

test('heights come back as they were sent, and nothing of the wrong length is read', () => {
  const v = square((x, y) => (x < 3 ? null : 20 + x / 50 + (y > 128 ? 9 : 0))).surface;
  assert.deepEqual(K.unpacked(packed(v), 256), v);
  assert.equal(K.unpacked(new Uint8Array(100), 256), null);
});

test('the land of several squares lies as it does outdoors; where one has not come it is flat, and a hole takes the height beside it', () => {
  const at: Record<string, ReturnType<typeof square>> = { '5,8': square(() => 31, (x) => (x > 200 ? null : 21)), '6,8': square((x, y) => (x < 10 && y > 200 ? 45 : null), () => 22), '5,9': square(() => 24, () => 23) };
  const land = K.landOf(5, 8, 2, (x, y) => at[`${x},${y}`] ?? null), h = (A: Float32Array, x: number, y: number) => K.heightAt(A, land.n, x, y);
  assert.deepEqual([land.n, land.step, land.x, land.y], [512, 1, 5, 8]);
  near(h(land.H, 60, 60), 31, 0.05, 'the south-west square stands south-west'); near(h(land.H, 60, 400), 24, 0.05, 'the one north of it north'); near(h(land.H, 260, 230), 45, 0.05, 'and the one east of it east');
  near(h(land.G, 60, 60), 21, 0.05, 'ground'); near(h(land.G, 230, 60), 21, 0.6, 'a hole in the ground'); near(h(land.H, 400, 60), 22, 0.05, 'nothing scanned: the ground');
  near(h(land.G, 400, 400), 23, 0.6, 'a square that has not come goes on from the one beside it');
  assert.ok(K.landOf(1, 1, 1, () => null).H.every((v) => v === 0), 'nothing at all is flat');
});

const cross = (m: ReturnType<typeof K.meshOf>, i: number) => {
  const [a, b, c] = [0, 1, 2].map((k) => m.order[i * 3 + k]!).map((k) => [m.points[k * 4]!, m.points[k * 4 + 1]!, m.points[k * 4 + 2]!].map((v) => v / 64)) as [number[], number[], number[]];
  const [p, q] = [b, c].map((v) => v.map((w, k) => w - a[k]!)) as [number[], number[]];
  return { a, b, c, n: [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!], way: [0, 1, 2].map((k) => m.ways[m.order[i * 3]! * 4 + k]! / 127), kind: m.ways[m.order[i * 3]! * 4 + 3]! };
};

test('a house stands as it was measured: its roof over its ground, its walls round it, each facing out', () => {
  const gable = (x: number) => 20 + 9 - Math.abs(x - 45) * 0.6, land = K.landOf(0, 0, 1, () => square((x, y) => (x > 40 && x < 50 && y > 100 && y < 112 ? gable(x) : 20)));
  for (const coarse of [false, true]) {
    const m = K.meshOf([box(40, 100, 50, 112)], 0, 0, land, coarse);
    let roof = 0, wall = 0, high = 0;
    for (let i = 0; i < m.order.length / 3; i++) {
      const t = cross(m, i), size = Math.hypot(...t.n) / 2;
      if (t.kind === 0) { roof += t.n[2]! / 2; assert.ok(t.way[2]! > 0.5, 'a roof looks up'); high = Math.max(high, t.a[2]!); continue; }
      wall += size;
      const mid = [t.a[0]! + t.way[0]!, t.a[1]! + t.way[1]!];
      assert.ok(mid[0]! < 40.01 || mid[0]! > 49.99 || mid[1]! < 100.01 || mid[1]! > 111.99, `a wall faces out: ${t.a} ${t.way}`);
    }
    near(Math.abs(roof), 120, 0.5, 'all of its outline is roofed');
    near(high, 9, 1.3, 'to its ridge');
    near(wall, 2 * 12 * 6 + 2 * 10 * 7.5, 50, 'and walled from the ground up');
    assert.equal(m.points.length, m.ways.length);
    assert.ok(m.order.every((k) => k < m.points.length / 4));
    near(m.tops[(105 >> 2) * 64 + (45 >> 2)]! / 2, 8.7, 1, 'how high it stands is kept for what lies behind it'); assert.equal(m.tops[0], 0);
  }
  const fine = K.meshOf([box(40, 100, 50, 112)], 0, 0, land), coarse = K.meshOf([box(40, 100, 50, 112)], 0, 0, land, true);
  assert.ok(coarse.points.length < fine.points.length / 2, 'from further off it takes less than half the points');
});

test('the edge of a roof is told for its outline alone, where the scan saw a building', () => {
  const land = K.landOf(0, 0, 1, () => square((x, y) => (x > 40 && x < 50 && y > 100 && y < 112 ? 27 : 20)));
  const rim = K.rimOf([[40, 100], [50, 100], [50, 112], [40, 112]], land)!;
  assert.deepEqual(new Set(rim.map((p) => Math.round(p[2]! * 10))), new Set([70]), 'the edge of its roof is at the roof’s height all round');
  assert.deepEqual([rim.length, rim[0]!.slice(0, 2), rim[7]!.slice(0, 2)], [7 + 8 + 7 + 8, [40, 100], [50, 100]], 'a point every metre and a half, and one at each corner');
  assert.equal(K.rimOf([[140, 100], [150, 100], [150, 112], [140, 112]], land), null);
});

test('a courtyard stays open, and a house newer than the scan stands as its neighbours do', () => {
  const up = (x: number, y: number) => x > 20 && x < 60 && y > 20 && y < 60 && !(x > 30 && x < 50 && y > 30 && y < 50), land = K.landOf(0, 0, 1, () => square((x, y) => (up(x, y) ? 32 : 20)));
  const yard = [box(20, 20, 60, 60)[0]!, [30, 30, 0, 20, 20, 0, 0, -20].map((v) => v * 10)], m = K.meshOf([yard, box(100, 100, 110, 110)], 0, 0, land);
  let roof = 0, young = 0;
  for (let i = 0; i < m.order.length / 3; i++) {
    const t = cross(m, i);
    if (t.kind) { if (t.a[0]! > 29.9 && t.a[0]! < 50.1 && t.a[1]! > 29.9 && t.a[1]! < 50.1) assert.ok((t.a[0]! - 40) * t.way[0]! + (t.a[1]! - 40) * t.way[1]! < 0, 'the walls of the yard face into it'); continue; }
    if (t.a[0]! < 90) roof += Math.abs(t.n[2]!) / 2; else young = t.a[2]!;
  }
  near(roof, 1600 - 400, 1, 'no roof over the yard'); near(young, 12, 0.6, 'the new house');
});

test('a roof ends at the line of its walls and its courtyard, however they lie: round their corners, over a dent, along a narrow yard', () => {
  const turned = (P: number[][], deg: number) => { const a = (deg * Math.PI) / 180; return P.map(([x, y]) => [Math.round((60 + x! * Math.cos(a) - y! * Math.sin(a)) * 10) / 10, Math.round((60 + x! * Math.sin(a) + y! * Math.cos(a)) * 10) / 10]); };
  const flat = (P: number[][]) => P.flatMap((p, i) => { const q = i ? P[i - 1]! : [0, 0]; return [Math.round((p[0]! - q[0]!) * 10), Math.round((p[1]! - q[1]!) * 10)]; });
  const size = (P: number[][]) => Math.abs(P.reduce((a, p, i) => { const q = P[(i + 1) % P.length]!; return a + p[0]! * q[1]! - q[0]! * p[1]!; }, 0)) / 2;
  const whole = [[-22, -22], [22, -22], [22, 22], [-22, 22]], land = K.landOf(0, 0, 1, () => square(() => 32));
  const plans: Record<string, number[][][]> = {
    'a yard': [whole, [[-9, -8], [-9, 9], [10, 9], [10, -8]]], 'a house in the yard': [whole, [[-9, -8], [-9, 9], [2, 9], [2, 1], [10, 1], [10, -8]]], 'a narrow yard': [whole, [[-12, -0.6], [-12, 0.7], [12, 0.7], [12, -0.6]]],
    'a yard open to one side': [[[-22, -22], [22, -22], [22, 22], [10, 22], [10, -8], [-9, -8], [-9, 22], [-22, 22]]], 'small dents': [[[-8, -5], [3, -5], [3, -4.3], [3.8, -4.3], [3.8, -5], [8, -5], [8, 5], [-8, 5]]],
  };
  for (const [name, plan] of Object.entries(plans)) for (const deg of [0, 17, 45, 71]) for (const coarse of [false, true]) {
    const at = plan.map((R) => turned(R, deg)), m = K.meshOf([at.map(flat)], 0, 0, land, coarse);
    let roof = 0;
    for (let i = 0; i < m.order.length / 3; i++) { const t = cross(m, i); if (!t.kind) roof += Math.abs(t.n[2]!) / 2; }
    near(roof, size(at[0]!) - (at[1] ? size(at[1]) : 0), 1.5, `${name}, turned ${deg}${coarse ? ', from further off' : ''}`);
  }
});

test('a colour of either region’s noise map is how loud it says; a mixture of two is the nearest', () => {
  const flanders = [[255, 241, 115], [255, 191, 0], [255, 120, 0], [229, 0, 0], [168, 0, 0]], brussels = [[237, 161, 55], [221, 62, 54], [78, 124, 181], [173, 101, 155], [125, 125, 125]];
  for (const map of [flanders, brussels]) assert.deepEqual(map.map(([r, g, b]) => K.loudness(r!, g!, b!)), [1, 2, 3, 4, 5]);
  assert.deepEqual([[146, 204, 102], [229, 255, 81], [242, 222, 0]].map(([r, g, b]) => K.loudness(r!, g!, b!)), [0, 0, 0], 'under 55 dB, which Flanders does not draw');
  assert.equal(K.loudness(255, 128, 4), 3);
  assert.equal(K.loudness(180, 6, 4), 5);
});

test('trees are the tops of what stands over the ground and is no building; a mast is none', () => {
  const trees = [[80, 60, 14], [84, 71, 9], [150, 200, 22]], crown = (x: number, y: number) => Math.max(0, ...trees.map(([a, b, h]) => h! - Math.hypot(x - a!, y - b!) * 2));
  const m = K.meshOf([box(40, 100, 50, 112)], 0, 0, K.landOf(0, 0, 1, () => square((x, y) => 20 + (x > 40 && x < 50 && y > 100 && y < 112 ? 8 : Math.floor(x) === 200 && Math.floor(y) === 50 ? 30 : crown(x, y)))));
  const got = Array.from({ length: m.trees.length / 4 }, (_, i) => Array.from(m.trees.slice(i * 4, i * 4 + 4)));
  assert.equal(got.length, 3, JSON.stringify(got));
  for (const [x, y, h] of trees) assert.ok(got.some((t) => Math.hypot(t[0]! - x!, t[1]! - y!) < 2.2 && Math.abs(t[2]! - h!) < 1.6 && t[3]! > 1.5 && t[3]! < 5), `${x}, ${y}`);
});

/** A half float as a number. */
const half = (v: number) => { const e = (v >> 10) & 31, m = v & 1023, s = v & 0x8000 ? -1 : 1; return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
const cast = (land: Land, az: number, alt: number) => { const S = new Float32Array(land.n ** 2); return K.shade(land, az, alt, new Uint16Array(land.n ** 2), S); };

test('a house throws its shade away from the sun, as long as the sun is low', () => {
  const land = K.landOf(0, 0, 1, () => square((x, y) => (x > 100 && x < 120 && y > 100 && y < 110 ? 32 : 20))), over = (o: Uint16Array, x: number, y: number) => half(o[(255 - y) * 256 + x]!);
  const noon = cast(land, 180, 45);                                          // the sun in the south, as high as it is long
  for (const [y, h] of [[111, 10], [115, 6], [120, 1]] as const) near(over(noon, 110, y), h, 0.2, `${y - 110} m behind it`);
  assert.ok(over(noon, 110, 124) < -0.9 && over(noon, 110, 95) < -0.9 && over(noon, 95, 115) < -0.9, 'past it, in front of it and beside it the sun is out');
  const evening = cast(land, 270, 15);
  near(over(evening, 141, 105), 12 - 22 * Math.tan(15 * Math.PI / 180), 0.2, 'in the evening it falls to the east'); assert.ok(over(evening, 80, 105) < -0.2);
});

test('the shade is what looking towards the sun gives, from any side and at any height', () => {
  const roll = dice(11), homes = Array.from({ length: 30 }, () => [roll() * 230, roll() * 230, 6 + roll() * 14, 6 + roll() * 14, 4 + roll() * 20] as const);
  const land = K.landOf(0, 0, 1, () => square((x, y) => 20 + y / 60 + Math.max(0, ...homes.map(([a, b, w, h, up]) => (x > a && x < a + w && y > b && y < b + h ? up : 0))), (_, y) => 20 + y / 60));
  let far = 0, many = 0;
  for (const [az, alt] of [[133, 12], [200, 25], [251, 8], [305, 18], [75, 33]] as const) {
    const got = cast(land, az, alt), dx = Math.sin(az * Math.PI / 180), dy = Math.cos(az * Math.PI / 180), fall = Math.tan(alt * Math.PI / 180);
    for (let n = 0; n < 200; n++) {
      const c = 40 + Math.floor(roll() * 176), r = 40 + Math.floor(roll() * 176);
      let high = -1e9;
      for (let t = 1; t < 250; t += 0.25) {
        const x = c + 0.5 + dx * t, y = 255.5 - r + dy * t;
        if (x < 0 || y < 0 || x >= 256 || y >= 256) break;
        high = Math.max(high, land.H[(255 - Math.floor(y)) * 256 + Math.floor(x)]! - t * fall);
      }
      const k = r * 256 + c, lit = land.G[k]! >= high, was = half(got[k]!) <= 0;
      many++;
      if (lit !== was) far++;
    }
  }
  assert.ok(far / many < 0.05, `${far} of ${many} cells of the ground differ: the shade's edge, a cell wide`);
});

test('seen from further off the shade is cast over cells of two metres, each as high as its highest', () => {
  const land = K.landOf(0, 0, 1, () => square((x, y) => (x > 100 && x < 121 && y > 100 && y < 111 ? 32 : 20))), two = K.coarser(land, 2);
  assert.deepEqual([two.n, two.step, two.H.length], [128, 2, 128 * 128]);
  assert.equal(K.coarser(land, 1), land);
  const o = cast(two, 180, 45);
  near(half(o[(127 - 58) * 128 + 55]!), 32 - 20 - 5.5, 1.8, 'the same shade'); assert.ok(half(o[(127 - 64) * 128 + 55]!) < -1);
  assert.ok(cast(land, 180, 60).every((v) => Number.isFinite(half(v))), 'every cell is a number a drawing can read');
});
