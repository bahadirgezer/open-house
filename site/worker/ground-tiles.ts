// The ground round a home, for the sun map (map/ground.ts): its heights and its buildings, brought by the site itself as the map's
// pictures are (tiles.ts), so no map provider sees a phone. In squares of 256 m of Belgium's own metres (Lambert 72, EPSG:31370),
// each named by its south-west corner over 256:
//
//   /tiles/surface/{x}/{y}   256 by 256 heights a metre apart, roofs and trees on them: Flanders' laser scan of the winters of 2013 to 2015
//   /tiles/ground/{x}/{y}    64 by 64, four metres apart: the ground under them. The scan covers Brussels too
//   /tiles/houses/{x}/{y}    the outlines of the buildings whose middle is in the square: Flanders' map, Brussels' own, both at the border
//
// Heights are packed for the way (packed): from 260 kB a square to 39 kB. They are numbers and never a picture: private browsing on
// an iPhone shifts what a canvas gives back. A source that does not answer is said (502), for the map to draw that square flat and
// to ask again: a square is never made up.

import { text } from './lib/html.ts';
import { COVERS } from './map/cover.ts';
import { lambertKit } from './map/lambert.ts';
import { placeKit } from './map/place-kit.ts';
import { AGENT, bodyOf, PATIENCE, SAFE, tileOf } from './tiles.ts';

export const SQUARE = 256;
/** Flanders' box in Lambert metres, Brussels in it: a square of it is asked for, any other is none. */
const BOX = [21_900, 152_900, 259_000, 244_200] as const;
const MONTH = 2_592_000;
const HEIGHTS = 'https://geo.api.vlaanderen.be/DHMV/wcs';
const LAMBERT = lambertKit(), KIT = placeKit(COVERS);

/** Each kind of heights: its coverage, and how many cells a square has along a side. */
const GRIDS = { surface: ['DHMVII_DSM_1m', 256], ground: ['DHMVII_DTM_1m', 64] } as const;
type Grid = keyof typeof GRIDS;

/** A square of heights as its source writes it, a TIFF of 32-bit numbers in blocks within a letter in parts, as whole decimetres from
 *  100 m under the sea up; 0 where the scan has nothing. Null when it is anything else. */
export function heightsIn(body: Uint8Array, n: number): Uint16Array | null {
  let at = 0;
  while (at + 4 <= body.length && !(body[at] === 0x49 && body[at + 1] === 0x49 && body[at + 2] === 42 && body[at + 3] === 0)) at++;
  if (at + 8 > body.length) return null;
  const d = new DataView(body.buffer, body.byteOffset + at, body.length - at), size = d.byteLength;
  const dir = d.getUint32(4, true);
  if (dir + 2 > size) return null;
  const tags: Record<number, [number, number, number]> = {};       // tag: its type, its count, where its value stands
  for (let i = 0, q = dir + 2; i < d.getUint16(dir, true) && q + 12 <= size; i++, q += 12) tags[d.getUint16(q, true)] = [d.getUint16(q + 2, true), d.getUint32(q + 4, true), q + 8];
  const one = (tag: number, i = 0): number => {
    const t = tags[tag];
    if (!t || i >= t[1] || (t[0] !== 3 && t[0] !== 4)) return NaN;
    const wide = t[0] === 3 ? 2 : 4, from = wide * t[1] <= 4 ? t[2] : d.getUint32(t[2], true), q = from + wide * i;
    return q + wide > size ? NaN : wide === 2 ? d.getUint16(q, true) : d.getUint32(q, true);
  };
  const [w, h] = [one(322), one(323)];
  if (one(256) !== n || one(257) !== n || one(258) !== 32 || one(259) !== 1 || one(277) !== 1 || one(339) !== 3 || !(w >= 16) || !(h >= 16)) return null;
  const out = new Uint16Array(n * n), across = Math.ceil(n / w);
  for (let b = 0; b < across * Math.ceil(n / h); b++) {
    const from = one(324, b), bytes = one(325, b), x0 = (b % across) * w, y0 = Math.floor(b / across) * h;
    if (bytes === 0) continue;                                 // the service leaves a block out where the scan has nothing
    if (bytes !== w * h * 4 || !(from + bytes <= size)) return null;
    const block = new Float32Array(body.slice(at + from, at + from + w * h * 4).buffer);     // copied to where numbers of four bytes may stand; every machine this runs on has their order
    for (let y = y0; y < Math.min(n, y0 + h); y++) {
      for (let x = x0, q = (y - y0) * w; x < Math.min(n, x0 + w); x++, q++) {
        const v = block[q]!;
        out[y * n + x] = v > -100 && v < 1000 ? (v + 100) * 10 + 0.5 : 0;
      }
    }
  }
  return out;
}

/** Heights for the way: each as its difference from the one before it, the sign in the lowest bit, all the low bytes first and then
 *  all the high ones. Its opposite is map/ground.ts's. */
export function packed(v: Uint16Array): Uint8Array {
  const n = v.length, out = new Uint8Array(n * 2);
  for (let i = 0, was = 0; i < n; i++) {
    const d = ((v[i]! - was) << 16) >> 16, z = ((d << 1) ^ (d >> 15)) & 0xffff;
    out[i] = z & 255;
    out[n + i] = z >> 8;
    was = v[i]!;
  }
  return out;
}

const WFS = {
  vl: (box: string) => `https://geo.api.vlaanderen.be/GRB/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=GRB:GBG&outputFormat=application/json&srsName=EPSG:31370&propertyName=SHAPE&bbox=${box},EPSG:31370`,
  bxl: (box: string) => `https://geoservices-vector.irisnet.be/geoserver/urbisvector/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=urbisvector:Buildings&outputFormat=application/json&srsName=EPSG:31370&bbox=${box},EPSG:31370`,
};
const BRUSSELS = [4.24, 50.76, 4.49, 50.92] as const;   // west, south, east, north
/** Whose map has a square: Flanders', Brussels' own, or both where their border runs near it (map/cover.ts, cells of some 3 km). */
export function mapsOf(x: number, y: number): Array<keyof typeof WFS> {
  let [vl, bxl] = [false, false];
  for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const [lat, lon] = LAMBERT.toWgs((x + i) * SQUARE, (y + j) * SQUARE), [tx, ty] = tileOf(lat, lon, 13);
    const here = (cover: string) => KIT.shows({ name: '', credit: '', min: 13, max: 13, box: [2, 49, 7, 52], cover }, 13, tx, ty);
    const f = here('f');
    if (f > 0) vl = true;
    if (f < 2 && here('fb') > 0 && lon > BRUSSELS[0] && lon < BRUSSELS[2] && lat > BRUSSELS[1] && lat < BRUSSELS[3]) bxl = true;
  }
  return [...(vl ? ['vl' as const] : []), ...(bxl ? ['bxl' as const] : [])];
}

/** The buildings in a map's answer whose middle lies in the square, each a ring and the holes in it, a ring as whole decimetres from
 *  the square's south-west corner: its first corner, then each from the one before. Null when it is no such answer. */
export function housesIn(answer: unknown, west: number, south: number): number[][][] | null {
  const features = (answer as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return null;
  const out: number[][][] = [];
  const ring = (points: unknown): number[] | null => {
    if (!Array.isArray(points)) return null;
    const flat: number[] = [];
    let [px, py] = [0, 0];
    // The last corner repeats the first; one on top of the corner before it is no corner.
    for (const p of points.slice(0, -1) as unknown[]) {
      const [a, b] = Array.isArray(p) ? [Math.round((Number(p[0]) - west) * 10), Math.round((Number(p[1]) - south) * 10)] : [NaN, NaN];
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      if (flat.length && a === px && b === py) continue;
      flat.push(a - px, b - py);
      [px, py] = [a, b];
    }
    return flat.length >= 6 ? flat : null;
  };
  for (const f of features as Array<{ geometry?: { type?: string; coordinates?: unknown } } | null>) {
    const g = f?.geometry, polygons = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of (Array.isArray(polygons) ? polygons : []) as unknown[]) {
      const got = (Array.isArray(rings) ? rings : []).map(ring);
      if (!got[0]) continue;
      let [x, y, x0, y0, x1, y1] = [0, 0, Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < got[0].length; i += 2) {
        x += got[0][i]!; y += got[0][i + 1]!;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
      if (mx >= 0 && mx < SQUARE * 10 && my >= 0 && my < SQUARE * 10) out.push(got.filter((r) => r !== null));
    }
  }
  return out;
}

const PATH = /^\/tiles\/(surface|ground|houses)\/([1-9]\d{0,3})\/([1-9]\d{0,3})$/;
/** Heights are sent as text: the kinds Cloudflare compresses on the way are listed, and plain bytes are not one of them. */
const answer = (body: Uint8Array | string, type: string) => new Response(body, { headers: { 'content-type': type, 'cache-control': `private, max-age=${MONTH}`, ...SAFE } });

/** Answer `GET /tiles/{surface|ground|houses}/{x}/{y}`; null for any other path, which tiles.ts answers. A square kept by the browser is
 *  not asked for again for a month: the scan is what it is, and a building is new now and then. */
export async function groundTile(path: string, send: typeof fetch = fetch, patience = PATIENCE): Promise<Response | null> {
  const m = PATH.exec(path);
  if (!m) return null;
  const [x, y] = [Number(m[2]), Number(m[3])], [w, s] = [x * SQUARE, y * SQUARE];
  if (w + SQUARE <= BOX[0] || w >= BOX[2] || s + SQUARE <= BOX[1] || s >= BOX[3]) return text('no such square', 404);
  const ask = async (url: string): Promise<Uint8Array> => {
    const res = await send(url, { headers: { 'user-agent': AGENT }, redirect: 'manual', signal: AbortSignal.timeout(patience) });
    const bytes = res.ok ? await bodyOf(res, 4) : null;
    if (!bytes) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return bytes;
  };
  try {
    if (m[1] === 'houses') {
      const maps = mapsOf(x, y);
      if (!maps.length) return text('no such square', 404);
      const box = `${w},${s},${w + SQUARE},${s + SQUARE}`;
      const got = await Promise.all(maps.map(async (k) => housesIn(JSON.parse(new TextDecoder().decode(await ask(WFS[k](box)))), w, s)));
      if (got.some((g) => g === null)) throw new Error('an answer that is no list of outlines');
      return answer(JSON.stringify(got.flat()), 'application/json');
    }
    const [what, n] = GRIDS[m[1] as Grid];
    const url = `${HEIGHTS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${what}&FORMAT=image/tiff&SUBSET=x(${w},${w + SQUARE})&SUBSET=y(${s},${s + SQUARE})${n === SQUARE ? '' : `&SCALESIZE=x(${n}),y(${n})`}`;
    const v = heightsIn(await ask(url), n);
    if (!v) throw new Error('an answer without heights');
    return answer(packed(v), 'text/plain; charset=x-user-defined');
  } catch (err) {
    console.error(err);
    return new Response('not now', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...SAFE } });
  }
}
