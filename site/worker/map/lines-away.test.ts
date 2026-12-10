// A home's lines to its places stay while the map is moved away from the home. The drawing once drew them only while
// the home was in the frame, because it cut each line at the frame's edge as if the line began inside it; and on a wide
// screen, with the home on the screen but outside the part of the frame the numbers keep to, a number fell on the
// home's mark.
// The points are made up: none of them is anyone's home or place.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeKit, type Box, type Feat, type Keep, type Pt, type State, type View } from './place-kit.ts';
import { FIGURE_BOX, figureKeep } from '../pages/place.ts';

const kit = placeKit();
const HOME: Pt = [50, 4];
const Z = 16;
/** A phone's opened map, and the figure as the server draws it: its numbers in the narrowest phone, its tiles round the widest. */
const BOX: Box = { w: 393, h: 560 };
const COVER: Box = { w: 440, h: 300 };
/** The + and − box, as the page draws it: 12 px in from the top right, 44 px wide, two buttons high. */
const ZOOM: Keep = { x0: BOX.w / 2 - 12 - 44 - 6, y0: -BOX.h / 2, x1: BOX.w / 2, y1: -BOX.h / 2 + 12 + 89 + 6 };

/** The view in which the home is drawn at `at`, px from the middle. */
function homeAt(at: [number, number], z = Z): View {
  const [hx, hy] = kit.worldPx(HOME[0], HOME[1], z);
  const [lat, lon] = kit.pointAt(hx - at[0], hy - at[1], z);
  return { lat, lon, z };
}
/** The point drawn `dx` and `dy` px from the home. */
function off(dx: number, dy: number, z = Z): Pt {
  const [hx, hy] = kit.worldPx(HOME[0], HOME[1], z);
  return kit.pointAt(hx + dx, hy + dy, z);
}
const feat = (kind: Feat['kind'], ways: Feat['ways']): Feat => ({ kind, home: HOME, street: false, ring: null, flood: null, garden: null, named: false, others: [], name: 'x', key: 'p_x', ways });
const MAP: State = { layer: 'map', noise: false, flood: false, tap: null };
const AERIAL: State = { layer: 'aerial', noise: false, flood: false, tap: null };

/** The lines drawn (not their halos), each place's dot, and each number, from a drawing. */
const linesOf = (svg: string) => [...svg.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" class="(ln(?: far)?)"(?: stroke-dashoffset="([-\d.]+)")?\/>/g)]
  .map((m) => ({ x1: +m[1]!, y1: +m[2]!, x2: +m[3]!, y2: +m[4]!, cls: m[5]!, offset: m[6] === undefined ? null : +m[6] }));
const dotsOf = (svg: string) => [...svg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="4.5" class="ln-dot"\/>/g)].map((m) => [+m[1]!, +m[2]!]);
const numbersOf = (svg: string) => [...svg.matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)" r="9" class="nb"\/><text [^>]*class="nt">(\d+)<\/text>/g)]
  .map((m) => ({ x: +m[1]!, y: +m[2]!, n: +m[3]! }));
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 0.15, `${what}: ${a}, not ${b}`);

test('moved off its home, the map still draws the line to a place in view: solid, from the frame\'s edge to the place\'s dot and number', () => {
  const svg = kit.draw(feat('open', [{ n: 1, at: off(700, 0) }]), MAP, homeAt([-700, 0]), BOX, BOX, null, () => '');
  const lines = linesOf(svg);
  assert.equal(lines.length, 1, svg);
  const [l] = lines;
  assert.equal(l!.cls, 'ln');
  assert.equal(l!.offset, null, 'a solid line has no dashes to keep in place');
  near(l!.x1, -BOX.w / 2, 'it comes in at the frame\'s edge');
  near(l!.y1, 0, 'on the way from the home');
  near(l!.x2, 0, 'and ends at the place');
  near(l!.y2, 0, 'and ends at the place');
  assert.deepEqual(dotsOf(svg), [[0, 0]]);
  assert.deepEqual(numbersOf(svg), [{ x: 0, y: 0, n: 1 }]);
  assert.match(svg, /class="ln-h"/, 'with its halo');
});

test('a line that only crosses the frame is drawn across it, dashed, its number at the edge towards its place, its dashes where they were on the ground', () => {
  const svg = kit.draw(feat('open', [{ n: 1, at: off(1400, 0) }]), MAP, homeAt([-700, 0]), BOX, BOX, null, () => '');
  const lines = linesOf(svg);
  assert.equal(lines.length, 1, svg);
  const [l] = lines;
  assert.equal(l!.cls, 'ln far');
  near(l!.x1, -BOX.w / 2, 'from the frame\'s edge on the home\'s side');
  near(l!.x2, BOX.w / 2, 'to its edge on the place\'s side');
  // Its dashes start as far into their pattern as the line has come from the home, so they stay put as the map moves.
  near(l!.offset ?? NaN, 700 - BOX.w / 2, 'the dashes counted from the home');
  assert.deepEqual(dotsOf(svg), [], 'no dot: the place is not in view');
  assert.deepEqual(numbersOf(svg), [{ x: BOX.w / 2 - 14, y: 0, n: 1 }]);

  // With the home in the frame the line starts at the home, as it always did, and needs no count.
  const home = linesOf(kit.draw(feat('open', [{ n: 1, at: off(1400, 0) }]), MAP, homeAt([0, 0]), BOX, BOX, null, () => ''));
  assert.deepEqual(home.map((x) => [x.x1, x.y1, x.offset]), [[0, 0, null]]);
});

test('a line that misses the frame draws nothing: no stroke, and no number at its edge', () => {
  const svg = kit.draw(feat('open', [{ n: 1, at: off(600, 0) }]), MAP, homeAt([-300, -400]), BOX, BOX, null, () => '');
  assert.doesNotMatch(svg, /class="ln/, svg);
  assert.deepEqual(numbersOf(svg), []);
  assert.match(svg, /class="mk-ring"/, 'the home\'s mark is drawn where it is, off the frame');
});

test('on a wide screen, a number keeps clear of the home\'s mark wherever its line has room farther out', () => {
  const box: Box = { w: 342, h: 420 }, cover: Box = { w: 1000, h: 800 };
  // The home on the screen, outside the part the numbers keep to, its line leading away from it: the number goes where
  // the line leaves the frame, 14 px in, and not on the home.
  const west = kit.draw(feat('open', [{ n: 1, at: off(-1400, 0) }]), MAP, homeAt([-300, 0]), box, cover, null, () => '');
  assert.deepEqual(numbersOf(west), [{ x: -cover.w / 2 + 14, y: 0, n: 1 }], west);
  assert.deepEqual(linesOf(west).map((l) => [l.x1, l.x2, l.cls, l.offset]), [[-300, -cover.w / 2, 'ln far', null]], 'from the home, to the frame\'s edge');
  // Its line running through that part: at that part's edge, as before.
  const east = kit.draw(feat('open', [{ n: 1, at: off(1400, 0) }]), MAP, homeAt([-300, 0]), box, cover, null, () => '');
  assert.deepEqual(numbersOf(east), [{ x: box.w / 2 - 14, y: 0, n: 1 }], east);
  // The home in that part, 7 px from its edge, its line leaving there: not 7 px from the home, on its mark,
  // but where the line leaves the frame.
  const edge = kit.draw(feat('open', [{ n: 1, at: off(1400, 0) }]), MAP, homeAt([box.w / 2 - 14 - 7, 0]), box, cover, null, () => '');
  assert.deepEqual(numbersOf(edge), [{ x: cover.w / 2 - 14, y: 0, n: 1 }], edge);
});

test('a line that comes in past the + and − runs on to its place in view, not into a stub beside them', () => {
  // A phone's frame, the + and − where the page has them; the line comes in at the top and passes their corner. It
  // is not to end there, in a stub 76 px long, its number beside the + and −.
  const frame: Box = { w: 390, h: 520 }, zoom: Keep = { x0: 133, y0: -254, x1: 189, y1: -153 };
  const svg = kit.draw(feat('open', [{ n: 1, at: off(130, 700) }]), MAP, homeAt([45, -600]), frame, frame, null, () => '', [zoom]);
  assert.deepEqual(numbersOf(svg), [{ x: 175, y: 100, n: 1 }], svg);
  assert.deepEqual(dotsOf(svg), [[175, 100]]);
  assert.deepEqual(linesOf(svg).map((l) => l.cls), ['ln'], 'solid, to the place');
  // Where the place lies outside the box the words keep to, the number stands at its edge and the line runs on to the place.
  const boxed = kit.draw(feat('open', [{ n: 1, at: off(130, 700) }]), MAP, homeAt([45, -600]), { w: 342, h: 420 }, frame, null, () => '', [zoom]);
  assert.deepEqual(numbersOf(boxed).map((x) => x.x), [342 / 2 - 14], boxed);
  assert.deepEqual(linesOf(boxed).map((l) => [l.x2, l.y2, l.cls]), [[175, 100, 'ln far']]);
});

test('a line from a home under the figure\'s foot is drawn as it always was, its number where it was', () => {
  // The server's figure keeps its numbers clear of its foot, the width of the frame: the wider view opens with the home
  // low in the frame when its places lie north of it. A kept part the home itself lies under is passed over.
  const ways = [{ n: 1, at: off(250, 0) }, { n: 2, at: off(0, -250) }];
  const svg = kit.draw(feat('figure', ways), AERIAL, homeAt([-83, 83]), FIGURE_BOX, COVER, null, () => '', figureKeep(FIGURE_BOX));
  assert.deepEqual(numbersOf(svg), [{ x: FIGURE_BOX.w / 2 - 14, y: 83, n: 1 }, { x: -83, y: -FIGURE_BOX.h / 2 + 14, n: 2 }], svg);
});

test('wherever the map is moved, a line that runs through the frame is drawn, its number in the frame, clear of what lies over the map and of the home', () => {
  const PAD = 14, CLEAR = 11, FAR = 24, E = 0.5;
  const inside = (p: Pt, b: Box, pad: number) => Math.abs(p[0]) <= b.w / 2 - pad && Math.abs(p[1]) <= b.h / 2 - pad;
  const under = (p: Pt, ks: Keep[], grow: number) => ks.some((k) => p[0] > k.x0 - grow && p[0] < k.x1 + grow && p[1] > k.y0 - grow && p[1] < k.y1 + grow);
  const frames = [
    { name: 'the opened map', kind: 'open' as const, st: MAP, box: BOX, cover: BOX, keep: [ZOOM] },
    { name: 'the figure', kind: 'figure' as const, st: AERIAL, box: FIGURE_BOX, cover: COVER, keep: figureKeep(FIGURE_BOX) },
  ];
  let away = 0, drawnAway = 0;
  for (const fr of frames) {
    for (let hx = -1600; hx <= 1600; hx += 200) {
      for (let hy = -1600; hy <= 1600; hy += 200) {
        const home: Pt = [hx, hy];
        for (let a = 0; a < 360; a += 30) {
          for (const d of [300, 1500]) {
            const rad = (a * Math.PI) / 180;
            const to = (k: number): Pt => [d * Math.cos(rad + k), d * Math.sin(rad + k)];
            const ways = [{ n: 1, at: off(...to(0)) }, { n: 2, at: off(...to(0.04)) }];
            const svg = kit.draw(feat(fr.kind, ways), fr.st, homeAt(home), fr.box, fr.cover, null, () => '', fr.keep);
            const numbers = numbersOf(svg);
            const where = `${fr.name}, home at ${hx},${hy}, ${a}°, ${d} px`;
            assert.equal(linesOf(svg).length, numbers.length, `${where}: each line ends in its number`);
            for (const [i, k] of [0, 0.04].entries()) {
              const end: Pt = [hx + to(k)[0], hy + to(k)[1]];
              // Where on its way a number could stand: in the frame, 14 px in, and 11 px clear of what lies over the map,
              // but for a part the home lies under itself, which its words pass over, as they always did.
              const over = fr.keep.filter((q) => !under(home, [q], CLEAR));
              const points = Array.from({ length: 401 }, (_, j): Pt => [home[0] + (end[0] - home[0]) * (j / 400), home[1] + (end[1] - home[1]) * (j / 400)]);
              const room = points.filter((p) => inside(p, fr.cover, PAD + E) && !under(p, over, CLEAR + E));
              const roomy = room.filter((p, j) => j === room.length - 1 && p === points[400] || Math.hypot(p[0] - hx, p[1] - hy) >= FAR + E);
              const mine = numbers.find((x) => x.n === i + 1);
              if (!inside(home, fr.cover, 0)) away++;
              if (room.length) {
                assert.ok(mine, `${where}: line ${i + 1} runs through the frame, so it is drawn`);
                if (!inside(home, fr.cover, 0)) drawnAway++;
              }
              if (!mine) continue;
              const at: Pt = [mine.x, mine.y];
              assert.ok(inside(at, fr.cover, PAD - 0.15), `${where}: number ${i + 1} at ${at} is in the frame`);
              assert.ok(!under(at, over, CLEAR - 0.15), `${where}: number ${i + 1} at ${at} is clear of what lies over the map`);
              if (roomy.length && !(at[0] === end[0] && at[1] === end[1])) {
                assert.ok(Math.hypot(at[0] - hx, at[1] - hy) >= FAR - 0.15, `${where}: number ${i + 1} at ${at} keeps clear of the home, with room farther out`);
              }
              if (roomy.some((p) => inside(p, fr.box, PAD + E))) assert.ok(inside(at, fr.box, PAD - 0.15), `${where}: number ${i + 1} at ${at} keeps to the smallest frame its line runs through`);
            }
          }
        }
      }
    }
  }
  assert.ok(away > 1000 && drawnAway > 300, `the home was out of the frame ${away} times, and its line ran through it ${drawnAway} times, so this says something`);
});
