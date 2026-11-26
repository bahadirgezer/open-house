// The zoom the opened map's wider view opens at (map/place-kit.ts fitZoom): the closest whole zoom from 11 to 15 at which
// the nearest 15 of his other homes lie in the frame round the home, 48 px in from its sides and 60 from its top and its
// foot. At 13 for every home, a Mac showed a speck of dots in a wide map and a home far from the rest its next one only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeKit, type Pt } from './place-kit.ts';

const kit = placeKit();
const HOME: Pt = [51.04, 4.47];
const PHONE = { w: 393, h: 470 }, MAC = { w: 1224, h: 900 };

/** A seeded run of numbers in [0, 1) (mulberry32). */
function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** `count` homes round the home, `spread` degrees across, the nearest first. */
function round(seed: number, count: number, spread: number): Pt[] {
  const r = rand(seed);
  const out: Pt[] = Array.from({ length: count }, () => [HOME[0] + (r() - 0.5) * spread, HOME[1] + (r() - 0.5) * spread * 1.6]);
  const far = (p: Pt) => Math.hypot(p[0] - HOME[0], (p[1] - HOME[1]) * 0.63);
  return out.sort((a, b) => far(a) - far(b));
}
/** Whether the first 15 lie in the frame at zoom z, the home in its middle, as the fit counts the frame. */
const inside = (pts: Pt[], frame: { w: number; h: number }, z: number, padX = 48) => pts.slice(0, 15).every((p) => {
  const [x, y] = kit.project({ lat: HOME[0], lon: HOME[1], z }, p);
  return Math.abs(x) <= frame.w / 2 - padX && Math.abs(y) <= frame.h / 2 - 60;
});

test('with none of his other homes, the wider view opens at 13, as it did', () => {
  assert.equal(kit.fitZoom(HOME, [], PHONE), 13);
});

test('the nearest 15 lie in the frame at the zoom it opens at, and one of them would not a zoom closer', () => {
  let fits = 0;
  for (let seed = 1; seed <= 60; seed++) {
    for (const spread of [0.004, 0.01, 0.03, 0.08, 0.2]) {
      const pts = round(seed, 40, spread);
      for (const [frame, padX] of [[PHONE, 48], [MAC, 48], [MAC, 330]] as const) {
        const z = kit.fitZoom(HOME, pts, frame, padX);
        assert.ok(Number.isInteger(z) && z >= 11 && z <= 15, `a whole zoom from 11 to 15: ${z}`);
        if (z > 11) assert.ok(inside(pts, frame, z, padX), `seed ${seed}, spread ${spread}, ${frame.w}: all 15 in at ${z}`);
        if (z < 15) assert.ok(!inside(pts, frame, z + 1, padX), `seed ${seed}, spread ${spread}, ${frame.w}: not all at ${z + 1}`);
        fits++;
      }
    }
  }
  assert.equal(fits, 60 * 5 * 3);
});

test('only the nearest 15 count, a Mac\'s frame opens closer than a phone\'s, and the panel over its left side is kept clear of', () => {
  const pts = round(7, 15, 0.02);
  const far: Pt = [HOME[0] + 0.3, HOME[1] + 0.3];
  assert.equal(kit.fitZoom(HOME, [...pts, far], PHONE), kit.fitZoom(HOME, pts, PHONE), 'a 16th far away changes nothing');
  assert.equal(kit.fitZoom(HOME, [far, ...pts], PHONE), 11, 'among the first 15, it does, as far as 11');
  assert.ok(kit.fitZoom(HOME, pts, MAC) > kit.fitZoom(HOME, pts, PHONE), 'a bigger frame, a closer zoom');
  assert.ok(kit.fitZoom(HOME, pts, MAC, 330) <= kit.fitZoom(HOME, pts, MAC), 'the panel\'s width off each side, never closer');
  assert.equal(kit.fitZoom(HOME, [[HOME[0] + 0.0001, HOME[1]]], PHONE), 15, 'homes next door: no closer than 15');
});

test('with no home at all, the map tab opens on a view that holds Brussels, Ghent and Antwerp', () => {
  const v = kit.fitAll([], { x0: -PHONE.w / 2, y0: -PHONE.h / 2, x1: PHONE.w / 2, y1: PHONE.h / 2 }, 8, 16);
  assert.equal(v.z, 8, 'as far out as it goes');
  for (const p of [[50.85, 4.35], [51.05, 3.72], [51.22, 4.4]] as Pt[]) {
    const [x, y] = kit.project(v, p);
    assert.ok(Math.abs(x) < PHONE.w / 2 && Math.abs(y) < PHONE.h / 2, `${p} lies in the frame`);
  }
});
