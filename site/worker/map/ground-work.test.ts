// The sun map's builder (map/ground-work.ts), run as the page's worker runs it: what it says of squares that do not come, that it asks
// for them again when it is told to, and that one it stumbles over does not hold up the others. Its sums are ground-kit.test.ts's.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { WORK_FILE } from './ground-work.ts';

type Said = Record<string, any>;
/** Its way of doing one thing at a time, closed at the end: an open one keeps the test alive. */
const open: MessageChannel[] = [];
class Channel { constructor() { const c = new MessageChannel(); open.push(c); return c; } }
after(() => open.forEach((c) => { c.port1.close(); c.port2.close(); }));
/** The builder with a network of its own: `answer` is asked for every file by its path. */
function builder(answer: (path: string) => Response | Error) {
  const said: Said[] = [], asked: string[] = [], waiting: Array<() => void> = [];
  const world: Record<string, any> = {
    fetch: (path: string) => { asked.push(path); const r = answer(path); return r instanceof Error ? Promise.reject(r) : Promise.resolve(r); },
    postMessage: (m: Said) => { said.push(m); waiting.splice(0).forEach((f) => f()); }, performance, setTimeout, MessageChannel: Channel, console,
  };
  runInNewContext(WORK_FILE, world);
  const until = async (is: (m: Said) => boolean) => { const from = said.length; for (let i = 0; i < 200 && !said.slice(from).some(is); i++) await new Promise<void>((r) => { waiting.push(r); setTimeout(r, 50); }); const m = said.slice(from).find(is); return m && { ...m }; };
  return { said, asked, tell: (m: unknown) => world.onmessage({ data: m }), until, squares: () => new Set(said.filter((m) => m.square).map((m) => m.square.join())).size };
}
const NONE = () => new Response('', { status: 404 }), DONE = (m: Said) => m.left === 0;

test('squares that do not come are counted, and asked for again when it is told to, not before', async () => {
  let away = true;
  const w = builder(() => (away ? new TypeError('Failed to fetch') : NONE()));
  w.tell({ box: [616, 745, 3], forget: [] });
  assert.deepEqual(await w.until(DONE), { left: 0, failed: 9 });
  const asked = w.asked.length;
  assert.equal(w.squares(), 0);
  away = false;
  w.tell({ box: [616, 745, 3], forget: [] });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(w.asked.length, asked, 'not every time the map moves');
  w.tell({ retry: 1 });
  assert.deepEqual(await w.until(DONE), { left: 0, failed: 0 });
  assert.equal(w.squares(), 9, 'where nothing is measured the ground is flat, and that is an answer');
});

test('a square it stumbles over is one that did not come; the others stand', async () => {
  // An outline with a point that is no number: nothing of ours sends one, and it must not stop a neighbourhood.
  const w = builder((path) => (path === '/tiles/houses/617/746' ? new Response('[[null],[5]]', { headers: { 'content-type': 'application/json' } }) : NONE()));
  w.tell({ box: [616, 745, 3], forget: [] });
  assert.deepEqual(await w.until(DONE), { left: 0, failed: 1 });
  assert.equal(w.squares(), 8);
});
