// The prices on the wider view (Area) lie on nothing: not on one another, not on a dot, not on the home's mark, not
// under what lies over the map (the + and −, the scale bar, the credit, the sheet's edge) and not past the frame. The
// map once had all of these: a dot over a price, a price under the credit and one cut by the sheet. Measured here on
// the kit's own geometry, over crowded views at every zoom; the widths it counts for its letters are measured in a
// browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeKit, type Feat, type Keep, type Other, type Pt, type State, type View } from './place-kit.ts';
import { PLACE_SCRIPT } from './place-client.ts';

const kit = placeKit();
const HOME: Pt = [51.04, 4.47];
const FRAME = { w: 393, h: 470 };
/** What lies over the opened map on a phone, as the page's script measures it: the + and −, the scale bar, a credit of
 *  two lines, and the sheet's rounded edge over the map's foot. */
const KEEP: Keep[] = [
  { x0: FRAME.w / 2 - 12 - 44 - 6, y0: -FRAME.h / 2, x1: FRAME.w / 2, y1: -FRAME.h / 2 + 12 + 89 + 6 },
  { x0: -FRAME.w / 2 + 8, y0: FRAME.h / 2 - 16 - 20, x1: -FRAME.w / 2 + 12 + 150 + 4, y1: FRAME.h / 2 - 16 + 4 },
  { x0: FRAME.w / 2 - 234, y0: FRAME.h / 2 - 16 - 30, x1: FRAME.w / 2, y1: FRAME.h / 2 - 16 + 4 },
  { x0: -FRAME.w / 2, y0: FRAME.h / 2 - 20, x1: FRAME.w / 2, y1: FRAME.h / 2 },
];
const NAME = 'Voorbeeldvest 259';
const featOf = (others: Other[], home: Pt = HOME): Feat => ({
  kind: 'open', home, street: false, ring: null, flood: null, garden: null, named: false, city: null, others, name: NAME, key: '',
});
const stOf = (tap: string | null): State => ({ layer: 'area', noise: false, flood: false, tap });
const drawAt = (feat: Feat, st: State, v: View) => kit.draw(feat, st, v, FRAME, FRAME, null, (t) => `?tap=${t}`, KEEP);

/** A seeded run of numbers in [0, 1) (mulberry32), so a failure can be drawn again. */
function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** `count` homes round the home, `spread` degrees across, some of them several at one address; the nearest first, as
 *  lib/place.ts reads them. */
function homes(seed: number, count: number, spread: number): Other[] {
  const r = rand(seed);
  const euro = () => `€ ${Math.floor(150 + r() * 350)}.${String(Math.floor(r() * 1000)).padStart(3, '0')}`;
  const out: Other[] = [];
  for (let i = 0; i < count; i++) {
    const n = r() < 0.15 ? 2 + Math.floor(r() * 3) : 1;
    out.push({ id: `p_${seed}_${i}`, at: [HOME[0] + (r() - 0.5) * spread, HOME[1] + (r() - 0.5) * spread * 1.6], name: `Voorbeeldlei ${i + 1}`,
      price: n > 1 ? `from ${euro()}` : euro(), ...(n > 1 ? { n } : {}) });
  }
  const far = (o: Other) => Math.hypot(o.at[0] - HOME[0], (o.at[1] - HOME[1]) * 0.63);
  return out.sort((a, b) => far(a) - far(b));
}

interface Dot { href: string; x: number; y: number; r: number }
interface Word { href: string | null; x: number; y: number; a: string; sel: boolean; words: string }
/** The dots and the words of a drawing, as it draws them. */
function read(svg: string): { dots: Dot[]; words: Word[] } {
  const dots = [...svg.matchAll(/<a href="([^"]*)" aria-label="[^"]*"><circle cx="([-\d.]+)" cy="([-\d.]+)" r="22" class="hit"\/><circle cx="[-\d.]+" cy="[-\d.]+" r="([\d.]+)" class="other[^"]*"\/>/g)]
    .map((m) => ({ href: m[1]!, x: Number(m[2]), y: Number(m[3]), r: Number(m[4]) }));
  const words = [...svg.matchAll(/(?:<a href="([^"]*)" tabindex="-1">)?<text x="([-\d.]+)" y="([-\d.]+)"(?: text-anchor="(\w+)")? class="pin( sel)?">([^<]*)<\/text>/g)]
    .map((m) => ({ href: m[1] ?? null, x: Number(m[2]), y: Number(m[3]), a: m[4] ?? 'start', sel: !!m[5], words: m[6]! }));
  return { dots, words };
}
/** A word's letters, as [x0, y0, x1, y1]: 12.5 px letters (13.5 px for a name) at 7.2 px a character (7.6) and a
 *  capital a quarter more, standing 9.5 px over the line and 2.5 under it (10.3 and 2.7). Without the white edge the kit
 *  adds round them. */
function letters(w: Word): number[] {
  const across = [...w.words].reduce((n, c) => n + (c === c.toLowerCase() ? 1 : 1.25), 0);
  const width = across * (w.sel ? 7.6 : 7.2), x0 = w.a === 'start' ? w.x : w.a === 'end' ? w.x - width : w.x - width / 2;
  return [x0, w.y - (w.sel ? 10.3 : 9.5), x0 + width, w.y + (w.sel ? 2.7 : 2.5)];
}
const meets = (a: number[], b: number[]) => a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!;
/** How far a box is from a point: 0 inside it. */
const gap = (b: number[], x: number, y: number) => Math.hypot(x - Math.max(b[0]!, Math.min(x, b[2]!)), y - Math.max(b[1]!, Math.min(y, b[3]!)));

test('on crowded wider views at every zoom no price lies on a word, a dot, the home\'s mark or what is over the map, nor past its edge', () => {
  let views = 0, prices = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const others = homes(seed, 40, 0.06);
    for (const z of [12, 13, 14, 15, 16, 17]) {
      for (const [dl, dn] of [[0, 0], [0.004, -0.006], [-0.005, 0.004], [0.0015, 0.0025]] as const) {
        for (const tap of [null, others[3]!.id, others[30]!.id]) {
          const v = { lat: HOME[0] + dl, lon: HOME[1] + dn, z };
          const { dots, words } = read(drawAt(featOf(others), stOf(tap), v));
          const home = kit.project(v, HOME);
          views++;
          for (const w of words.filter((x) => !x.sel)) {
            prices++;
            const b = letters(w), at = `seed ${seed}, z ${z}, ${dl} ${dn}, tap ${tap}: "${w.words}" at ${w.x} ${w.y} ${w.a}`;
            assert.ok(b[0]! >= -FRAME.w / 2 && b[1]! >= -FRAME.h / 2 && b[2]! <= FRAME.w / 2 && b[3]! <= FRAME.h / 2, `${at}: inside the frame`);
            for (const k of KEEP) assert.ok(!meets(b, [k.x0, k.y0, k.x1, k.y1]), `${at}: under what lies over the map, ${JSON.stringify(k)}`);
            for (const d of dots) assert.ok(gap(b, d.x, d.y) >= d.r + 1, `${at}: on the dot at ${d.x} ${d.y}`);
            assert.ok(gap(b, home[0], home[1]) >= 10.6, `${at}: on the home's mark`);
            for (const o of words) if (o !== w) assert.ok(!meets(b, letters(o)), `${at}: on "${o.words}"`);
            // Each word is a link to its own home, and lies beside that home's dot.
            const own = dots.find((d) => d.href === w.href);
            assert.ok(own, `${at}: a link to a home drawn`);
            assert.ok(gap(b, own.x, own.y) <= own.r + 6, `${at}: beside its own dot`);
          }
        }
      }
    }
  }
  assert.ok(views === 8 * 6 * 4 * 3 && prices > views * 6, `prices are still drawn: ${prices} in ${views} views`);
});

test('where there is room, each price is drawn over its dot, as before', () => {
  const others: Other[] = ([[0.006, 0], [-0.006, 0], [0, 0.008], [0, -0.008]] as const).map(([a, b], i) => ({
    id: `p_${i}`, at: [HOME[0] + a, HOME[1] + b], name: `Voorbeeldlei ${i + 1}`, price: '€ 300.000' }));
  const { dots, words } = read(drawAt(featOf(others), stOf(null), { lat: HOME[0], lon: HOME[1], z: 14 }));
  assert.equal(dots.length, 4);
  for (const d of dots) {
    const w = words.find((x) => x.href === d.href);
    assert.ok(w, `the price of the dot at ${d.x} ${d.y} is drawn`);
    assert.deepEqual([w.a, w.x, w.y], ['middle', d.x, Math.round((d.y - d.r - 5.5) * 10) / 10]);
  }
  const mine = words.find((x) => x.sel && x.words === NAME);
  assert.ok(mine && mine.href === null && mine.a === 'start', 'the home is named to the right of its mark, as before');
  // A name too long for the right of the mark on a phone is drawn in the middle under it, inside the frame.
  const long = 'Avenue des Cinq Exemples 202';
  const named = read(drawAt({ ...featOf(others), name: long }, stOf(null), { lat: HOME[0], lon: HOME[1], z: 14 })).words.find((x) => x.sel && x.words === long);
  assert.ok(named && named.a === 'middle' && named.x === 0, `in the middle under the mark: ${JSON.stringify(named)}`);
  const b = letters(named);
  assert.ok(b[0]! >= -FRAME.w / 2 && b[2]! <= FRAME.w / 2, 'inside the frame');
});

test('a price with no room over its dot goes to its right, its left, or under it, and is left off only when none is free', () => {
  // Three dots far from the home, in a column 16 px apart, and the view on the middle one: the top one is placed first
  // and keeps its spot over its dot; the middle one's is on that dot, so it goes right.
  const mid: Pt = [HOME[0] + 0.012, HOME[1] + 0.02];
  const v = { lat: mid[0], lon: mid[1], z: 16 };
  const step = kit.pointAt(...(kit.worldPx(mid[0], mid[1], 16).map((c, i) => c + (i ? 16 : 0)) as [number, number]), 16)[0] - mid[0];
  const col = (k: number): Other => ({ id: `p_${k}`, at: [mid[0] + k * step, mid[1]], name: `Voorbeeldlei ${k + 2}`, price: '€ 410.000' });
  let { dots, words } = read(drawAt(featOf([col(-1), col(0)]), stOf(null), v));
  const wordOf = (d: Dot) => words.find((x) => x.href === d.href);
  assert.equal(dots.length, 2);
  assert.equal(wordOf(dots[0]!)!.a, 'middle', 'the first keeps its spot over its dot');
  assert.equal(wordOf(dots[1]!)!.a, 'start', 'the second goes to the right of its dot');
  // A home to the right of the middle dot takes that spot: the middle one's price goes to its left.
  const right: Other = { id: 'p_r', at: kit.pointAt(...(kit.worldPx(mid[0], mid[1], 16).map((c, i) => c + (i ? 0 : 40)) as [number, number]), 16), name: 'Voorbeeldlei 9', price: '€ 250.000' };
  ({ dots, words } = read(drawAt(featOf([col(-1), right, col(0)]), stOf(null), v)));
  assert.equal(wordOf(dots[2]!)!.a, 'end', 'then to its left');
  // A crowd all round it: the price is left off, its dot stays.
  const crowd = [-1, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ id: `p_c${dx}${dy}`, name: 'Voorbeeldlei 1', price: '€ 199.000',
    at: kit.pointAt(...(kit.worldPx(mid[0], mid[1], 16).map((c, i) => c + (i ? dy * 18 : dx * 40)) as [number, number]), 16) } as Other)));
  const sides = [-1, 1].map((dx) => ({ id: `p_s${dx}`, name: 'Voorbeeldlei 1', price: '€ 199.000',
    at: kit.pointAt(...(kit.worldPx(mid[0], mid[1], 16).map((c, i) => c + (i ? 0 : dx * 40)) as [number, number]), 16) } as Other));
  ({ dots, words } = read(drawAt(featOf([...crowd, ...sides, col(0)]), stOf(null), v)));
  const last = dots.find((d) => d.href === '?tap=p_0')!;
  assert.ok(last, 'its dot is drawn');
  assert.equal(wordOf(last), undefined, 'its price is left off');
});

test('the home\'s name and the home tapped are named however crowded the view, and each word is a link to its home', () => {
  for (const seed of [11, 12, 13]) {
    const others = homes(seed, 40, 0.004);
    for (const z of [13, 15, 17]) {
      const tap = others[5]!.id;
      const { dots, words } = read(drawAt(featOf(others), stOf(tap), { lat: HOME[0], lon: HOME[1], z }));
      assert.ok(words.some((w) => w.sel && w.words === NAME && w.href === null), `seed ${seed} z ${z}: the home is named`);
      const named = words.find((w) => w.sel && w.href === '?tap=null');
      assert.ok(named && named.words === others[5]!.name, `seed ${seed} z ${z}: the home tapped is named, and a tap on its name lets it go`);
      const mine = words.find((w) => w.sel && w.words === NAME)!;
      assert.ok(!meets(letters(named), letters(mine)), `seed ${seed} z ${z}: the two names lie apart, the home's own giving way`);
      assert.ok(dots.some((d) => d.href === '?tap=null' && d.r === 8), 'its dot is the larger one');
    }
  }
});

test('a name in capitals counts as wide as a browser draws it, so no price lies on it', () => {
  // An ad may write its street in capitals. This one is 250.8 px wide in Chromium, where 7.6 px a character counted 228,
  // and a price could stand on its last letters.
  const CAPS = 'BOULEVARD LOUIS EXEMPLE 28-28A', DRAWN = 250.8;
  let near = 0;
  for (const seed of [21, 22, 23, 24, 25, 26]) {
    const others = homes(seed, 40, 0.012).map((o, i) => (i === 2 ? { ...o, name: CAPS } : o));
    const at = others[2]!.at;
    for (const z of [14, 15, 16]) {
      // The view round the home tapped, so it is in the frame and named.
      for (const [dl, dn] of [[0, 0], [0.0008, -0.0012], [-0.0008, 0.0012]] as const) {
        const { words } = read(drawAt(featOf(others), stOf(others[2]!.id), { lat: at[0] + dl, lon: at[1] + dn, z }));
        const named = words.find((w) => w.sel && w.words === CAPS);
        assert.ok(named, `seed ${seed} z ${z}: the home tapped is named`);
        const x0 = named.a === 'start' ? named.x : named.a === 'end' ? named.x - DRAWN : named.x - DRAWN / 2;
        const drawn = [x0, named.y - 10.3, x0 + DRAWN, named.y + 2.7];
        for (const w of words) {
          if (w === named) continue;
          assert.ok(!meets(drawn, letters(w)), `seed ${seed} z ${z} ${dl} ${dn}: "${w.words}" at ${w.x} ${w.y} ${w.a} on the name as drawn`);
          if (gap(drawn, w.x, w.y) < 40) near++;
        }
      }
    }
  }
  assert.ok(near > 50, `prices drawn close round the name: ${near}`);
});

test('the opened map tells the drawing where the scale bar, the credit and the sheet are, after it has drawn them', () => {
  assert.match(PLACE_SCRIPT, /clearOf\(zm, 6\);/);
  assert.match(PLACE_SCRIPT, /clearOf\(root\.querySelector\('svg\.scl'\), 4\);/);
  assert.match(PLACE_SCRIPT, /if \(attr && attr\.textContent\) clearOf\(attr, 4\);/);
  assert.match(PLACE_SCRIPT, /clearOf\(wrap\.querySelector\('\.om-ctl'\), 4, true\);/);
  assert.match(PLACE_SCRIPT, /clearOf\(wrap\.querySelector\('\.om-sheet'\), 4, true\);/);
  const credit = PLACE_SCRIPT.indexOf('attr.textContent = words'), drawing = PLACE_SCRIPT.indexOf('KIT.draw(feat, st, v, box');
  assert.ok(credit > 0 && drawing > credit, 'the credit is written before the drawing is made, so its size is the one measured');
});
