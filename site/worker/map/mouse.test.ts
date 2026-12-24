// The maps' own script (place-client.ts) under a mouse, and where it opens the map tab, run as the page runs it: the document
// takes what it is told and shows nothing. Once a name used twice in the script left the map deaf to the button going
// up: it went on with the mouse after it was let go, and a click on a home opened nothing. A finger has its own way in, so a
// phone showed none of it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { PLACE_SCRIPT } from './place-client.ts';

const HOME = 'p_made_up';
type Box = [left: number, top: number, right: number, bottom: number];
type Spot = [id: string, lat: number, lon: number, flags: number, tones: string, best: number];
interface View { lat: number; lon: number; z: number }
interface Map1 { view: View; state: { tap: string | null }; moving: boolean }

/** An element that keeps its classes and its listeners, stands where `at` says, and has the children it is given. */
function element(at: Box, kids: Record<string, unknown> = {}, up: Record<string, unknown> = {}) {
  const heard = new Map<string, ((e: object) => void)[]>(), classes = new Set<string>(), attrs = new Map<string, string>();
  const box = { left: at[0], top: at[1], right: at[2], bottom: at[3], width: at[2] - at[0], height: at[3] - at[1] };
  return { heard, classes, attrs, style: {}, hidden: false, innerHTML: '', textContent: '', clientWidth: box.width, clientHeight: box.height, isConnected: true, children: [],
    classList: { add: (k: string) => void classes.add(k), remove: (...k: string[]) => k.forEach((x) => classes.delete(x)), contains: (k: string) => classes.has(k),
      toggle: (k: string, on: boolean) => void (on ? classes.add(k) : classes.delete(k)) },
    getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => void attrs.set(k, v), removeAttribute: (k: string) => void attrs.delete(k), hasAttribute: (k: string) => attrs.has(k),
    addEventListener: (k: string, f: (e: object) => void) => { if (f) heard.set(k, [...(heard.get(k) ?? []), f]); },   // as a browser: nothing to call is no listener, and no fault
    querySelector: (q: string) => kids[q] ?? null, querySelectorAll: () => [], closest: (q: string) => up[q] ?? null, contains: () => true,
    getBoundingClientRect: () => box, getClientRects: () => [box], insertBefore() {}, appendChild() {}, remove() {}, setPointerCapture() {} };
}

const size = (z: number) => 256 * 2 ** z, yOf = (lat: number, z: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2 * size(z);
const latOf = (y: number, z: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size(z)))) * 180) / Math.PI;
/** Where a place is on the frame, in pixels from its middle. */
const px = (v: View, s: Spot): [number, number] => [((s[2] - v.lon) / 360) * size(v.z), yOf(s[1], v.z) - yOf(v.lat, v.z)];
const MECHELEN = { lat: 51.03, lon: 4.48, z: 14 };

/** The map tab's map, and what a mouse does on it. By itself: over Mechelen, with one home 100 px right of the middle and 50 above it.
 *  `asks`: its address. `frame`: its size. `panel`: what lies over it. `glides`: it goes on after a flick, as time passes (run). `opens`: it is the
 *  map on a home's page instead, and this is where its button leads. */
function open(o: { asks?: string; homes?: Spot[]; frame?: [number, number]; panel?: Box; sun?: boolean; glides?: boolean; opens?: string } = {}) {
  const [W, H] = o.frame ?? [800, 600], all: Box = [0, 0, W, H], none: Box = [0, 0, 0, 0], asks = o.asks ?? '?zoom=14&at=51.03,4.48';
  const homes = o.homes ?? [[HOME, latOf(yOf(MECHELEN.lat, 14) - 50, 14), MECHELEN.lon + (100 / size(14)) * 360, 0, 'o', 80] as Spot];
  const card = element(none), wrap = element(all, { '.tm-card': card, 'script.tm-pts': { textContent: JSON.stringify(homes) }, ...(o.panel ? { '.tm-vw': element(o.panel) } : {}) });
  if (o.sun) wrap.classes.add('insun');
  const btn = element(none), page = element(all, { 'a.btn2': btn });
  if (o.opens) btn.attrs.set('href', o.opens);
  const root = element(all, { 'svg.draw': element(all) }, { '.tm': wrap, '.wf': page }), said = new URLSearchParams(asks), [lat, lon] = (said.get('at') ?? '51.03,4.48').split(',').map(Number);
  const view = { lat, lon, z: Number(said.get('zoom') ?? 14) };      // the server's, of the address
  root.setAttribute('data-map', JSON.stringify({ kind: o.opens ? 'figure' : 'tab', url: true, ...(o.opens ? { feat: { kind: 'figure', home: [51.03, 4.48], street: false, ring: null, flood: null, garden: null, named: false, ways: [], others: [], name: '', key: 'k' }, mid: { front: [51.03, 4.48], garden: null } } : {}), path: '/all/map', view, near: view, area: view, zmax: 19, hold: { z: 17, box: [2.3, 49.4, 6.5, 51.6] }, box: { w: 2000, h: 2000 },
    cover: { w: W, h: H }, state: { layer: 'map', noise: false, flood: false, tap: said.get('tap') }, stacks: { map: [] }, aria: { map: 'Map' }, card: '/all/map/home/', rows: '/all/map/rows', towns: '/all/map/towns' }));
  let now = 1000, due: ((t: number) => void)[] = [];
  const later: ({ f: () => void; at: number } | null)[] = [];   // what waits for the map to come to rest, kept for a home's page alone
  const media = (q: string) => ({ matches: q.includes('reduced-motion') ? !o.glides : W >= 600 });
  vm.runInNewContext(PLACE_SCRIPT, { window: { matchMedia: media }, matchMedia: media, location: { href: `https://house.test/all/map${asks}`, search: asks, protocol: 'https:' }, history: { state: null, replaceState() {} },
    document: { querySelectorAll: (q: string) => (q === '[data-map]' ? [root] : []), createElement: () => element(none), addEventListener() {}, dispatchEvent() {} },
    requestAnimationFrame: (f: (t: number) => void) => due.push(f), setTimeout: (f: () => void, ms: number) => (o.opens ? later.push({ f, at: now + ms }) : 1), clearTimeout: (id: number) => { if (o.opens && id) later[id - 1] = null; }, performance: { now: () => now }, URL, URLSearchParams, CustomEvent: class {}, fetch: () => new Promise(() => {}) });
  const map = (root as unknown as { __pm: Map1 }).__pm;
  /** Time passes, a frame of the screen at a time. */
  const run = (ms: number) => { for (const end = now + ms; now < end;) { now += 8; const f = due; due = []; f.forEach((g) => g(now)); later.forEach((w, i) => { if (w && w.at <= now) { later[i] = null; w.f(); } }); } };
  const mouse = (type: string, x: number, y: number, buttons: number) => {
    for (const f of root.heard.get(type) ?? []) f({ type, clientX: x, clientY: y, buttons, pointerType: 'mouse', pointerId: 1, button: type === 'pointermove' ? -1 : 0, target: root, preventDefault() {} });
  };
  /** A press on the map's + or −. */
  const press = (label: 'Closer' | 'Further') => {
    const a = { closest: (q: string) => (q === 'a' ? a : q === '.zm' ? {} : null), getAttribute: () => label };
    for (const f of root.heard.get('click') ?? []) f({ type: 'click', button: 0, target: a, preventDefault() {} });
    run(400);
  };
  return { map, mouse, press, run, card, leads: () => btn.attrs.get('href'), held: () => root.classes.has('dragging'), where: () => [map.view.lat, map.view.lon].map((k) => k.toFixed(6)).join() };
}

test('the map goes with a mouse that holds it, and stays where it is let go', () => {
  const { mouse, where, held } = open(), before = where();
  mouse('pointerdown', 400, 300, 1);
  mouse('pointermove', 340, 260, 1);
  const moved = where();
  assert.notEqual(moved, before, 'it goes with the mouse');
  assert.ok(held());
  mouse('pointerup', 340, 260, 0);
  assert.ok(!held(), 'let go');
  mouse('pointermove', 600, 500, 0);
  mouse('pointermove', 100, 100, 0);
  assert.equal(where(), moved, 'and it stays there');
});

test('a click with the mouse opens the home it is on, as a finger does, and one beside it closes the card', () => {
  const { map, mouse, where, card } = open(), before = where();
  mouse('pointerdown', 500, 250, 1);
  mouse('pointerup', 500, 250, 0);
  assert.equal(map.state.tap, HOME);
  assert.equal(card.attrs.get('data-id'), HOME);
  mouse('pointermove', 300, 400, 0);
  assert.equal(where(), before, 'a click moves nothing, nor does the mouse after it');
  mouse('pointerdown', 200, 500, 1);
  mouse('pointerup', 200, 500, 0);
  assert.equal(map.state.tap, null);
});

test('a button let go where the map does not hear it, over the panel or outside the window, is known at the mouse\'s next move', () => {
  const { map, mouse, where, held } = open(), before = where();
  mouse('pointerdown', 400, 300, 1);          // held, and off the map before it moved 4 px on it; let go there
  mouse('pointermove', 420, 340, 0);
  mouse('pointermove', 600, 500, 0);
  assert.equal(where(), before, 'the map does not go with a mouse that holds nothing');
  assert.ok(!held());
  assert.equal(map.state.tap, null, 'and that was no click');
  mouse('pointerdown', 400, 300, 1);
  mouse('pointermove', 340, 260, 1);
  assert.notEqual(where(), before, 'and the next press moves it again');
});

test('a flick sends the map on, and never further than its frame is long, however quick', () => {
  const flick = (step: number) => {
    const { map, mouse, run } = open({ glides: true });
    mouse('pointerdown', 100, 300, 1);
    for (let i = 1; i <= 5; i++) { run(8); mouse('pointermove', 100 + i * step, 300, 1); }
    const from = map.view;
    mouse('pointerup', 100 + 5 * step, 300, 0);
    run(3000);
    assert.ok(!map.moving, 'it comes to rest');
    return Math.round(((from.lon - map.view.lon) / 360) * size(14));
  };
  const some = flick(8), quick = flick(100);
  assert.ok(some > 250 && some < 350, `${some} px after a flick of 1 px a millisecond`);
  assert.ok(quick > 700 && quick <= 800, `${quick} px after one of 12`);
});

test('a press on + or − is always seen: to the next whole zoom that is half a step away at least', () => {
  const from = (z: number, label: 'Closer' | 'Further') => { const o = open({ asks: `?zoom=${z}&at=51.03,4.48` }); o.press(label); return o.map.view.z; };
  assert.deepEqual([9, 9.4, 9.79].map((z) => from(z, 'Closer')), [10, 10, 11]);
  assert.deepEqual([9, 9.4, 9.79].map((z) => from(z, 'Further')), [8, 8, 9]);
});

// ---- where the tab opens
/** Homes as they lie: round Ghent, Brussels and Kortrijk, 20 in each. */
const APART: Spot[] = ([[51.05, 3.72], [50.85, 4.36], [50.83, 3.26]] as const).flatMap(([lat, lon], t) =>
  Array.from({ length: 20 }, (_, i): Spot => [`p_${t}${String(i).padStart(2, '0')}`, lat + 0.04 * Math.sin(i), lon + 0.05 * Math.cos(i * 2), 0, 'm', 60]));
const FRAMES: Record<string, { frame: [number, number]; panel: Box }> = {
  'a phone': { frame: [390, 700], panel: [0, 0, 390, 150] }, 'a laptop': { frame: [664, 783], panel: [16, 14, 376, 332] }, 'a wide screen': { frame: [1384, 1073], panel: [16, 14, 376, 332] },
};

for (const [name, { frame: [W, H], panel }] of Object.entries(FRAMES)) {
  test(`the tab opens on every home, as close as they come beside its panel: ${name}`, () => {
    const { map: { view } } = open({ asks: '', homes: APART, frame: [W, H], panel });
    const at = APART.map((s) => { const p = px(view, s); return [p[0] + W / 2, p[1] + H / 2] as const; });
    for (const [x, y] of at) {
      assert.ok(x >= 0 && x <= W && y >= 0 && y <= H, `a home at ${Math.round(x)},${Math.round(y)}`);
      assert.ok(!(x > panel[0] && x < panel[2] && y > panel[1] && y < panel[3]), 'and none under the panel');
    }
    const wide = Math.max(...at.map((p) => p[0])) - Math.min(...at.map((p) => p[0]));
    assert.ok(wide > 0.7 * (W - 48), `they take ${Math.round(wide)} of ${W} px at zoom ${view.z}`);
    assert.ok(Math.round(view.z) >= view.z, 'its tiles are drawn no larger than they were made');
    assert.equal(view.z, Number(view.z.toFixed(2)), 'and its address says that very zoom');
  });
}

test('an address whose view holds none of the homes, as a map lost by the mouse left it, opens on the homes', () => {
  const lost = '?zoom=11&at=51.25,4.5', o = { homes: APART, ...FRAMES['a laptop']! };
  const all = open({ ...o, asks: '' }).where();
  assert.equal(open({ ...o, asks: lost }).where(), all);
  assert.equal(open({ ...o, asks: '?zoom=11&at=51.03,4.48' }).where(), '51.030000,4.480000', 'one that holds some is as it was left');
  assert.equal(open({ ...o, asks: `${lost}&sun=now`, sun: true }).where(), '51.250000,4.500000', 'and so is the sun over a place he chose');
  assert.equal(open({ ...o, asks: `${lost}&tap=p_000` }).where(), '51.250000,4.500000', 'and a view with a card open');
  assert.equal(open({ ...o, asks: lost, homes: [] }).where(), '51.250000,4.500000', 'and any, where no home is to be shown');
});

test('the button under a home\'s map opens the map on the same house hunt, however the map was moved', () => {
  const { press, run, leads } = open({ opens: `/p/${HOME}/map?c=h_mom0000000` });
  const asked = () => new URL(leads()!, 'https://house.test');
  press('Closer');
  run(500);
  assert.equal(asked().pathname, `/p/${HOME}/map`);
  assert.equal(asked().searchParams.get('c'), 'h_mom0000000', 'the hunt it was drawn for');
  assert.equal(asked().searchParams.get('place'), 'map', 'the layer shown');
  assert.ok(asked().searchParams.get('zoom'), 'and where it was moved to');
  press('Further');
  run(500);
  assert.equal(asked().searchParams.get('zoom'), null, 'back where it opened: no old zoom is left in it');
  assert.equal(asked().searchParams.get('c'), 'h_mom0000000');
  const one = open({ opens: `/p/${HOME}/map` });
  one.press('Closer');
  one.run(500);
  assert.match(one.leads()!, /[?&]zoom=/);
  assert.doesNotMatch(one.leads()!, /[?&]c=/, 'someone in one hunt has none in their links');
});
