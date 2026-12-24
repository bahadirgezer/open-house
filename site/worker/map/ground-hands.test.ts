// The sun map's drawing (ground.ts) under a mouse, run as the page runs it: its canvas takes every order and draws nothing. The map on
// the Homes side has the same in mouse.test.ts; this one has its own hands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { GROUND_SOURCE } from './ground.ts';
import { groundKit, type Cam } from './ground-kit.ts';
import { lambertKit } from './lambert.ts';

const K = groundKit(), [U, V] = K.worldOf(51.03, 4.48);

/** A drawing of `frame`, over Mechelen at zoom 16, on a screen that shows a frame every `every` ms. */
function open(frame: [number, number] = [800, 600], every = 8) {
  const [W, H] = frame, heard = new Map<string, ((e: object) => void)[]>(), classes = new Set<string>();
  const host = { clientWidth: W, clientHeight: H, isConnected: true, classList: { add: (k: string) => void classes.add(k), remove: (k: string) => void classes.delete(k), contains: (k: string) => classes.has(k) },
    addEventListener: (k: string, f: (e: object) => void) => heard.set(k, [...(heard.get(k) ?? []), f]), setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  // WebGL that takes every order; its context is lost, so nothing is drawn, and the hands move the camera all the same.
  const gl = new Proxy({}, { get: (_, k) => (k === 'isContextLost' ? () => true : k === 'getActiveUniform' ? () => ({ name: 'u' }) : /^[A-Z]/.test(String(k)) ? 1 : () => 1) });
  let now = 1000, due: ((t: number) => void)[] = [];
  const context = { K, L: lambertKit(), window: {}, matchMedia: () => ({ matches: false }), requestAnimationFrame: (f: (t: number) => void) => due.push(f), cancelAnimationFrame() {},
    setTimeout: () => 1, clearTimeout() {}, performance: { now: () => now }, canvas: { getContext: () => gl, addEventListener() {} }, host,
    o: { u: U, v: V, z: 16, zmin: 8, zmax: 20, hold: [0, 0, 1, 1], layers: { map: [], aerial: [], noise: [], flood: [] }, hit: () => false, miss() {} } } as Record<string, unknown>;
  vm.runInNewContext(`${GROUND_SOURCE};globalThis.g=new Ground(canvas,host,o);g.start()`, context);
  const g = context.g as { ok: boolean; cam: Cam };
  assert.ok(g.ok, 'it has a canvas to draw on, and so its hands');
  const frames = (ms: number) => { let n = 0; for (const end = now + ms; now < end;) { now += every; const f = due; due = []; if (f.length) n++; f.forEach((x) => x(now)); } return n * every; };
  const mouse = (type: string, x: number, y: number) => { for (const f of heard.get(type) ?? []) f({ type, clientX: x, clientY: y, pointerType: 'mouse', pointerId: 1, button: type === 'pointermove' ? -1 : 0, stopPropagation() {}, preventDefault() {} }); };
  /** Time passes for the hand, none of it drawn. */
  const wait = (ms: number) => { now += ms; };
  /** How far the camera went since `from`, in pixels: to the west and to the north, as a drag right and down takes it. */
  const went = (from: Cam) => [from.u - g.cam.u, from.v - g.cam.v].map((k) => Math.round(k * 256 * 2 ** 16)) as [number, number];
  return { g, frames, mouse, wait, went, held: () => classes.has('dragging') };
}

test('the sun map goes with a mouse that holds it, and stays where it is let go', () => {
  const { g, frames, mouse, wait, went, held } = open(), from = { ...g.cam };
  mouse('pointerdown', 400, 300);
  for (let i = 1; i <= 10; i++) { wait(30); mouse('pointermove', 400 + i * 10, 300 + i * 5); }
  assert.ok(held());
  wait(200);                                   // he stops, then lets go
  mouse('pointerup', 500, 350);
  frames(1000);
  assert.deepEqual([went(from), held()], [[100, 50], false]);
  mouse('pointermove', 100, 100); mouse('pointermove', 700, 500); frames(500);
  assert.deepEqual(went(from), [100, 50], 'the mouse goes on without it');
});

/** What a flick of `step` px every 8 ms does after it is let go: how far the map goes on, and for how long. */
function flick(step: number, frame?: [number, number], every?: number): { px: number; ms: number } {
  const { g, frames, mouse, wait, went } = open(frame, every);
  mouse('pointerdown', 100, 300);
  for (let i = 1; i <= 5; i++) { wait(8); mouse('pointermove', 100 + i * step, 300); }
  const from = { ...g.cam };
  mouse('pointerup', 100 + 5 * step, 300);
  const ms = frames(20_000);
  return { px: went(from)[0], ms };
}

test('a flick sends the sun map on, and never further than its frame is long, however quick', () => {
  const some = flick(8), quick = flick(100), phone = flick(60, [390, 700]);
  assert.ok(some.px > 170 && some.px < 200, `${some.px} px after a flick of 1 px a millisecond`);
  assert.ok(quick.px > 700 && quick.px <= 800, `${quick.px} px after one of 12`);
  assert.ok(phone.px > 600 && phone.px <= 700, `${phone.px} px on a phone 700 px long`);
});

test('and it lasts no longer, nor goes elsewhere, on a screen that draws slowly', () => {
  const quick = flick(20), slow = flick(20, undefined, 120);
  assert.ok(quick.ms < 1700, `${quick.ms} ms`);
  assert.ok(Math.abs(slow.ms - quick.ms) <= 240, `${slow.ms} ms where a frame takes 120, ${quick.ms} where it takes 8`);
  assert.ok(Math.abs(slow.px - quick.px) <= 5, `${slow.px} px and ${quick.px}`);
});
