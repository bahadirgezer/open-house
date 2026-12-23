// The ground's squares: heights and buildings from the official services, packed for the phone, and what is said when one does not answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundTile, heightsIn, housesIn, mapsOf, packed, SQUARE } from './ground-tiles.ts';
import { AGENT } from './tiles.ts';

/** A TIFF as the heights' service writes one: 32-bit numbers in blocks of 128, within a letter in parts. */
function tiff(n: number, at: (x: number, y: number) => number, over: Record<number, number> = {}, leftOut: number[] = []): Uint8Array {
  const B = 128, across = Math.ceil(n / B), blocks = across * across, tags: Array<[number, number, number, number]> = [
    [256, 3, 1, n], [257, 3, 1, n], [258, 3, 1, 32], [259, 3, 1, 1], [277, 3, 1, 1], [322, 3, 1, B], [323, 3, 1, B], [324, 4, blocks, 0], [325, 4, blocks, 0], [339, 3, 1, 3]];
  const dir = 8, lists = dir + 2 + tags.length * 12 + 4, from = lists + blocks * 8, d = new DataView(new ArrayBuffer(from + blocks * B * B * 4));
  d.setUint32(0, 0x002a4949, true);
  d.setUint32(4, dir, true);
  d.setUint16(dir, tags.length, true);
  tags.forEach(([tag, type, count, value], i) => {
    const q = dir + 2 + i * 12, v = over[tag] ?? (tag === 324 ? (blocks === 1 ? from : lists) : tag === 325 ? (blocks === 1 ? B * B * 4 : lists + blocks * 4) : value);
    d.setUint16(q, tag, true); d.setUint16(q + 2, type, true); d.setUint32(q + 4, count, true);
    if (type === 3) d.setUint16(q + 8, v, true); else d.setUint32(q + 8, v, true);
  });
  for (let b = 0; b < blocks; b++) {
    if (leftOut.includes(b)) continue;
    if (blocks > 1) { d.setUint32(lists + b * 4, from + b * B * B * 4, true); d.setUint32(lists + blocks * 4 + b * 4, B * B * 4, true); }
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) d.setFloat32(from + (b * B * B + y * B + x) * 4, at((b % across) * B + x, Math.floor(b / across) * B + y), true);
  }
  const head = new TextEncoder().encode('--wcs\nContent-Type: text/xml\n\n<xml/>\n--wcs\nContent-Type: image/tiff\n\n'), out = new Uint8Array(head.length + d.byteLength);
  out.set(head);
  out.set(new Uint8Array(d.buffer), head.length);
  return out;
}
/** What the phone does with them (map/ground.ts), written once more here: the opposite of packed. */
function unpacked(b: Uint8Array): number[] {
  const n = b.length / 2, out: number[] = [];
  for (let i = 0, v = 0; i < n; i++) { const z = b[i]! | (b[n + i]! << 8); v = (v + ((z >>> 1) ^ -(z & 1))) & 0xffff; out.push(v); }
  return out;
}

test('heights are read out of their blocks to the decimetre, and come back whole from how they are packed', () => {
  const land = (x: number, y: number) => (x === 200 && y === 130 ? -9999 : 24.04 + x / 100 + (y > 100 ? 11.5 : 0) - (x === 5 ? 60 : 0));
  const v = heightsIn(tiff(256, land), 256)!;
  assert.equal(v[0], 1240);
  assert.equal(v[150 * 256 + 140], Math.round((24.04 + 1.4 + 11.5 + 100) * 10), 'a cell of the last block');
  assert.equal(v[130 * 256 + 200], 0, 'nothing where the scan has nothing');
  assert.deepEqual(unpacked(packed(v)), [...v]);
  assert.deepEqual(unpacked(packed(Uint16Array.from([0, 65535, 1, 40000, 0]))), [0, 65535, 1, 40000, 0], 'the widest steps there are');
  assert.equal(heightsIn(tiff(64, () => 10), 64)!.every((h) => h === 1100), true, 'one block, larger than the square');
});

test('anything that is no such picture of heights is none', () => {
  const good = tiff(256, () => 5);
  assert.equal(heightsIn(good.slice(0, good.length - 5000), 256), null, 'cut short');
  assert.equal(heightsIn(good, 64), null, 'of another size');
  for (const [tag, v, words] of [[259, 5, 'squeezed'], [339, 1, 'whole numbers'], [258, 16, 'halves'], [324, 9_999_999, 'pointing outside itself']] as const) assert.equal(heightsIn(tiff(256, () => 5, { [tag]: v }), 256), null, words);
  assert.equal(heightsIn(new TextEncoder().encode('<ows:ExceptionReport/>'), 256), null);
  // Where the scan has nothing (Ostend's seafront) the service leaves a block out: no bytes, at place 0. Those are no heights, not the picture's own head.
  const v = heightsIn(tiff(256, () => 5, {}, [2]), 256)!;
  assert.deepEqual([v[0], v[200 * 256], v[200 * 256 + 200]], [1050, 0, 1050]);
  assert.equal(heightsIn(new Uint8Array(0), 256), null);
});

const W = 616 * SQUARE, S = 745 * SQUARE;
const ringAt = (x: number, y: number, size = 10) => [[x, y], [x + size, y], [x + size, y + size], [x + size, y + size + 0.004], [x, y + size], [x, y]].map(([a, b]) => [W + a!, S + b!]);
const feature = (type: string, coordinates: unknown) => ({ type: 'Feature', geometry: { type, coordinates } });

test('a building is in the one square its middle is in, its corners in decimetres', () => {
  const got = housesIn({ features: [
    feature('Polygon', [ringAt(20, 30), ringAt(22, 32, 3)]), feature('MultiPolygon', [[ringAt(100, 100)], [ringAt(-6, 40)]]), feature('Polygon', [ringAt(-4, 40)]),
    feature('Point', [W, S]), feature('Polygon', [[[W, S], [W + 1, S], [W, S]]]), { geometry: null }, null] }, W, S);
  assert.deepEqual(got, [
    [[200, 300, 100, 0, 0, 100, -100, 0], [220, 320, 30, 0, 0, 30, -30, 0]],    // with its courtyard; the corner 4 mm on is none
    [[1000, 1000, 100, 0, 0, 100, -100, 0]],
    [[-40, 400, 100, 0, 0, 100, -100, 0]],                                      // its middle is 1 m in; the one whose middle is outside is the next square's
  ]);
  assert.equal(housesIn({ type: 'ExceptionReport' }, W, S), null);
  assert.deepEqual(housesIn({ features: [] }, W, S), [], 'a field is a square without houses');
});

test('Flanders’ map, Brussels’ own, or both where the border runs', () => {
  assert.deepEqual(mapsOf(616, 745), ['vl'], 'Mechelen');
  assert.deepEqual(mapsOf(405, 749), ['vl'], 'Ghent');
  assert.deepEqual(mapsOf(581, 666), ['bxl'], 'the Grand-Place');
  assert.deepEqual(mapsOf(595, 680), ['vl', 'bxl'], 'between Brussels and Machelen');
});

test('a square is asked of the official service once, and kept by the browser', async () => {
  const asked: string[] = [];
  const send = (async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.equal(init.redirect, 'manual');
    assert.equal((init.headers as Record<string, string>)['user-agent'], AGENT);
    return url.includes('/GRB/') ? Response.json({ features: [feature('Polygon', [ringAt(20, 30)])] }) : new Response(tiff(url.includes('DTM') ? 64 : 256, () => 20).slice());
  }) as unknown as typeof fetch;
  const get = async (path: string) => (await groundTile(path, send))!;
  const top = await get('/tiles/surface/616/745');
  assert.equal(top.status, 200);
  assert.match(top.headers.get('content-type')!, /^text\/plain/, 'a kind that is compressed on the way');
  assert.equal(top.headers.get('cache-control'), 'private, max-age=2592000');
  assert.equal(top.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await top.arrayBuffer()).byteLength, 256 * 256 * 2);
  assert.equal((await (await get('/tiles/ground/616/745')).arrayBuffer()).byteLength, 64 * 64 * 2);
  assert.deepEqual(await (await get('/tiles/houses/616/745')).json(), [[[200, 300, 100, 0, 0, 100, -100, 0]]]);
  assert.equal(asked.length, 3);
  assert.match(asked[0]!, /COVERAGEID=DHMVII_DSM_1m.*SUBSET=x\(157696,157952\)&SUBSET=y\(190720,190976\)$/);
  assert.match(asked[1]!, /COVERAGEID=DHMVII_DTM_1m.*&SCALESIZE=x\(64\),y\(64\)$/);
});

test('a source that fails, stalls or answers something else is said, never made up, and not kept', async () => {
  const said: unknown[] = [], was = console.error;
  console.error = (e: unknown) => { said.push(e); };
  try {
    for (const bad of [async () => new Response('down', { status: 503 }), async () => new Response('<xml/>'), async () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example/' } }),
      (_: string, i: RequestInit) => new Promise<Response>((_ok, no) => { i.signal!.addEventListener('abort', () => no(i.signal!.reason)); })]) {
      for (const kind of ['surface', 'houses']) {
        const r = (await groundTile(`/tiles/${kind}/616/745`, bad as unknown as typeof fetch, 20))!;
        assert.deepEqual([r.status, r.headers.get('cache-control')], [502, 'no-store'], kind);
      }
    }
  } finally {
    console.error = was;
  }
  assert.equal(said.length, 8, 'and written in the log');
});

test('only squares of Flanders and Brussels are asked for, and other paths are not this file’s', async () => {
  const never = (async () => { throw new Error('asked'); }) as unknown as typeof fetch;
  for (const path of ['/tiles/surface/20/745', '/tiles/ground/616/400', '/tiles/houses/2000/745']) assert.equal((await groundTile(path, never))!.status, 404, path);
  for (const path of ['/tiles/aerial/18/134000/88000', '/tiles/surface/616', '/tiles/surface/0616/745', '/tiles/surface/616/745/1', '/tiles/surface/-1/745']) assert.equal(await groundTile(path, never), null, path);
});
