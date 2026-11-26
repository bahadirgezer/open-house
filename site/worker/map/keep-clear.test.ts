// A line's number on the opened map never sits under its + and −, the box at the top right: each line ends
// in its place's number, and a number under the box cannot be read. The drawing is given the box as a part of the frame to keep clear of: a line that would end under it ends before it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeKit, type Feat, type Keep, type State } from './place-kit.ts';
import { PLACE_SCRIPT } from './place-client.ts';
import { specOf } from '../tiles.ts';
import { FIGURE_BOX, figureKeep } from '../pages/place.ts';

const kit = placeKit();
const HOME: [number, number] = [51.04, 4.47];
const BOX = { w: 393, h: 560 };
/** The + and − box, as the page draws it: 12 px in from the top right, 44 px wide, two buttons high. */
const ZOOM: Keep = { x0: BOX.w / 2 - 12 - 44 - 6, y0: -BOX.h / 2, x1: BOX.w / 2, y1: -BOX.h / 2 + 12 + 89 + 6 };
/** Each line's number, as [x0, y0, x1, y1] round its badge. */
const names = (svg: string) => [...svg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="9" class="nb"\/>/g)]
  .map((m) => [Number(m[1]) - 9, Number(m[2]) - 9, Number(m[1]) + 9, Number(m[2]) + 9]);
const meets = (r: number[], k: Keep) => !(r[0]! > k.x1 || r[2]! < k.x0 || r[1]! > k.y1 || r[3]! < k.y0);

test('a line\'s number keeps clear of the + and − box, wherever its place lies', () => {
  let under = 0, cases = 0;
  for (const z of [15, 16, 17]) {
    for (let dl = -0.02; dl <= 0.02; dl += 0.0025) {
      for (let dn = -0.03; dn <= 0.03; dn += 0.0025) {
        const feat: Feat = { kind: 'open', home: HOME, street: false, ring: null, flood: null, garden: null, named: false, others: [], name: 'Voorbeeldsesteenweg 12', key: 'p_a',
          ways: [{ n: 2, at: [HOME[0] + dl, HOME[1] + dn] }, { n: 3, at: [HOME[0] + dl * 0.7, HOME[1] + dn * 1.3] }] };
        const st: State = { layer: 'map', noise: false, flood: false, tap: null };
        const v = { lat: HOME[0], lon: HOME[1], z };
        const before = names(kit.draw(feat, st, v, BOX, BOX, specOf('flood')!, (t) => `?tap=${t}`));
        if (!before.some((r) => meets(r, ZOOM))) continue;
        cases++;
        const after = names(kit.draw(feat, st, v, BOX, BOX, specOf('flood')!, (t) => `?tap=${t}`, [ZOOM]));
        assert.equal(after.length, before.length, 'every number still drawn');
        for (const r of after) {
          assert.ok(!meets(r, ZOOM), `z ${z}, ${dl.toFixed(4)} ${dn.toFixed(4)}: ${r.map((x) => x.toFixed(0)).join(' ')}`);
          assert.ok(r[0]! >= -BOX.w / 2 && r[2]! <= BOX.w / 2 && r[3]! <= BOX.h / 2, 'and inside the frame');
        }
        under++;
      }
    }
  }
  assert.ok(cases > 20, `the box was in the way in ${cases} of them, so this says something`);
  assert.equal(under, cases);
});

test('the opened map tells the drawing where its + and − box is, on the page and as the script draws it again', () => {
  assert.match(PLACE_SCRIPT, /var open = cfg\.kind === 'open', tab = cfg\.kind === 'tab', whole = open \|\| tab;/);
  assert.match(PLACE_SCRIPT, /zm = whole \? root\.querySelector\('\.zm'\) : null/);
  assert.match(PLACE_SCRIPT, /KIT\.draw\(feat, st, v, box, \{ w: W, h: H \}, flood, function \(t\) \{ return addr\(\{ tap: t \}\); \}, keep\)/);
});

test('on a home\'s page, a line\'s number keeps clear of the map\'s foot, and of the other number', () => {
  // On a phone the figure once kept nothing clear, so "2" sat under the credit; and two places out of the frame in about
  // the same direction printed their numbers over each other, 6.6 px apart.
  const COVER = { w: 440, h: 300 }, foot = figureKeep(FIGURE_BOX), cos = Math.cos((HOME[0] * Math.PI) / 180);
  let met = 0, cases = 0;
  for (const z of [13, 14, 15, 16]) {
    for (let a = 0; a < 360; a += 5) {
      const rad = (a * Math.PI) / 180;
      const at = (d: number): [number, number] => [HOME[0] + 0.3 * Math.cos(rad + d), HOME[1] + (0.3 * Math.sin(rad + d)) / cos];
      const feat: Feat = { kind: 'figure', home: HOME, street: false, ring: null, flood: null, garden: null, named: false, others: [], name: '', key: 'p_x',
        ways: [{ n: 2, at: at(0) }, { n: 3, at: at(0.03) }] };
      const st: State = { layer: 'aerial', noise: false, flood: false, tap: null };
      const v = { lat: HOME[0], lon: HOME[1], z };
      if (names(kit.draw(feat, st, v, FIGURE_BOX, COVER, null, () => '')).some((r) => foot.some((k) => meets(r, k)))) met++;
      const after = names(kit.draw(feat, st, v, FIGURE_BOX, COVER, null, () => '', foot));
      assert.equal(after.length, 2, 'both numbers drawn');
      for (const r of after) {
        assert.ok(!foot.some((k) => meets(r, k)), `z ${z}, ${a}°: ${r.map((x) => x.toFixed(0)).join(' ')} is under the foot`);
        assert.ok(r[0]! >= -FIGURE_BOX.w / 2 && r[2]! <= FIGURE_BOX.w / 2 && r[1]! >= -FIGURE_BOX.h / 2 && r[3]! <= FIGURE_BOX.h / 2, 'inside the frame');
      }
      const [p, q] = after.map((r) => [(r[0]! + r[2]!) / 2, (r[1]! + r[3]!) / 2] as const);
      const apart = Math.hypot(p![0] - q![0], p![1] - q![1]);
      assert.ok(apart >= 19, `z ${z}, ${a}°: the numbers are ${apart.toFixed(1)} px apart`);
      cases++;
    }
  }
  assert.ok(met > 10, `the foot was in the way in ${met} of ${cases}, so this says something`);
});

test('the page\'s script keeps any map\'s words clear of its scale bar and credit, the figure\'s too', () => {
  assert.match(PLACE_SCRIPT, /var keep = \[\][^]*?clearOf\(root\.querySelector\('svg\.scl'\), 4\);\s*if \(attr && attr\.textContent\) clearOf\(attr, 4\);\s*if \(whole\) \{/);
});
