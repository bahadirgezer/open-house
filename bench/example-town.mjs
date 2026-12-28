// The two surveys and the streets drawn into them. Everything here, including the sun squares,
// is in Belgian metres. Only the last step of drawing a picture needs the map's projection.

import file from '../examples/look/town.json' with { type: 'json' };
import made from '../examples/look/streets.json' with { type: 'json' };
import { housesIn, packed, SQUARE } from '../site/worker/ground-tiles.ts';

const cache = new Map(), decoder = new TextDecoder();
const { ground, door, streets } = made;

export function bounds(points) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of points) {
    a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y);
  }
  return [a, b, c, d];
}

const touches = (a, b) => a[0] <= b[2] && a[1] <= b[3] && a[2] >= b[0] && a[3] >= b[1];
export const expand = ([a, b, c, d], n) => [a - n, b - n, c + n, d + n];

function feature(kind, points, width = 0, name = '') {
  return { kind, points, box: bounds(points), width, name };
}

/** The dot product across a roof runs from -1 at one eave to +1 at the other. */
function roof(points, high, drop, angle) {
  const a = Math.cos(angle), b = Math.sin(angle), axis = points.map(([x, y]) => a * x + b * y);
  const low = Math.min(...axis), top = Math.max(...axis), scale = 2 / (top - low);
  return { ...feature('house', points), high, drop, a: a * scale, b: b * scale, c: (low + top) * scale / 2 };
}
export const across = (h, x, y) => x * h.a + y * h.b - h.c;
const above = (h, x, y) => h.high - h.drop * Math.abs(across(h, x, y));

function tree(at, r, high) {
  const t = feature('tree', [at], r);
  t.box = expand(t.box, r);
  t.high = high;
  return t;
}

/** Inverse of build_town.cells. The cache is bounded even when one Worker serves many visitors. */
function read(cell, unit) {
  if (cache.has(cell)) return cache.get(cell);
  const data = atob(cell[4]), out = [];
  let i = 0, x = 0, y = 0;
  function number() {
    let v = 0, n = 0, byte;
    do { byte = data.charCodeAt(i++); v |= (byte & 127) << n; n += 7; } while (byte & 128);
    return v;
  }
  const signed = () => { const n = number(); return ((n >> 1) ^ -(n & 1)) * unit; };
  const point = () => [x += signed(), y += signed()];
  while (i < data.length) {
    const kind = file.kinds[number()];
    for (let left = number(); left; left--) {
      if (kind === 'tree') {
        const h = number();
        out.push(tree(point(), Math.min(6, Math.max(2, Math.round(h / 3))), h));
        continue;
      }
      const house = kind === 'house', place = kind === 'station' || kind === 'place' || kind === 'square', named = place || +kind > 0;
      const value = house || named ? number() : 0, pitch = house && value & 1 ? number() : 0, n = named ? number() : 0;
      const name = n ? decoder.decode(Uint8Array.from(data.slice(i, i + n), (c) => c.charCodeAt(0))) : '';
      i += n;
      const points = [];
      for (let k = place ? 1 : number(); k; k--) points.push(point());
      out.push(house ? roof(points, (value >> 1) / 10, Math.floor(pitch / 100) / 10, (pitch % 100) * Math.PI / 90) : feature(kind, points, value, name));
    }
  }
  if (cache.size >= 96) cache.delete(cache.keys().next().value);
  cache.set(cell, out);
  return out;
}

function street(t) {
  const sin = Math.sin(t.turn), cos = Math.cos(t.turn), changes = file.streets[t.street]?.roofs ?? {};
  const at = (u, v) => [t.x + (v + door) * sin - u * cos, t.y + (v + door) * cos + u * sin];
  const quad = (a, b, c, d) => [at(a, b), at(c, b), at(c, d), at(a, d)];
  const back = (Math.min(...t.blocks.map((b) => b[1])) + 10 + t.blocks[0][1]) / 2;
  const road = feature('4', [-t.long, t.long].map((u) => at(u, t.wide / 2)), t.wide - 1, t.street);
  road.made = true;
  const town = [road], houses = [], trees = t.trees.map(([v, u, r, h]) => tree(at(u, v), r, h));
  // At the western edge of the survey the public example's street comes down to
  // Battelsesteenweg. Its two bends go round the gardens, clear of the motorway.
  if (t.x < 156000 && t.y > 190000) {
    town.push(feature('cover', quad(-248, -64, -80, 60)));
    town.push(feature('4', [road.points[0], at(-166, -34), [155809, 192086], [155679, 192041]], 6));
    town.push(feature('4', [road.points[1], at(155, -52), [155572, 192111], [155646, 192073.5]], 6));
  }
  const district = town.slice();
  t.blocks.forEach(([a, b, c, d, wall, ridge], i) => {
    if (changes[i] === null) return;
    const [high, peak, gable] = changes[i] ?? [wall, ridge];
    const h = roof(quad(a, b, c, d), Math.max(high, peak), Math.max(0, peak - high), (gable ? Math.PI : Math.PI / 2) - t.turn);
    h.made = true;
    h.front = b > 0;
    h.detail = i;
    // Leave a joint in the drawing at each party wall. A little variation along
    // the garden eaves distinguishes the doors even where the skyline has to stay level.
    // The entire roof still casts shade, including the gutter and the joint.
    if (i) {
      const eave = (i * 3 % 7) * .1;
      h.walls = quad(a + .14, b + (d === 0 ? eave : 0), c - .14, d - (d === 0 ? 0 : eave));
    }
    houses.push(h);
    const garden = b > 0 ? quad(a, d, c, d + 13) : d === 0 ? quad(a, back, c, b) : quad(a, b - 4, c, back);
    const plot = feature('plot', garden);
    plot.detail = i;
    town.push(plot);
  });
  for (const [u, v, high] of file.streets[t.street]?.pots ?? []) {
    const pot = roof(quad(u - .65, v - .65, u + .65, v + .65), high, 0, 0);
    pot.pot = true;
    houses.push(pot);
  }
  // Two strokes would fill in the gardens and run across any gap left for the water.
  const blocks = houses.filter((h) => h.made).map((h) => feature('block', h.points));
  return { box: bounds([...town, ...houses, ...trees].flatMap((f) => f.points)), district, blocks, town, houses, trees };
}

let rows;
export function near(layer, box) {
  const result = [], data = file[layer];
  const add = (items) => { for (const item of items) if (touches(item.box, box)) result.push(item); };
  const reach = layer === 'trees' ? expand(box, 6) : box;
  for (const cell of data.cells) if (touches(cell, reach)) add(read(cell, data.metres));
  if (['town', 'district', 'blocks', 'houses', 'trees'].includes(layer)) {
    rows ??= streets.map(street);
    for (const row of rows) if (touches(row.box, box)) add(row[layer]);
  }
  return result;
}

/** Fill the half-open spans between successive crossings at the centre of a row of cells.
 *  The same convention at a party wall gives each sample to exactly one house. */
function scan(h, west, south, out) {
  const p = h.points, ends = [];
  for (let j = Math.max(0, Math.ceil(h.box[1] - south - .5)); j < 256 && j + .5 < h.box[3] - south; j++) {
    const y = south + j + .5;
    ends.length = 0;
    for (let k = 0, last = p.length - 1; k < p.length; last = k++) {
      const [x0, y0] = p[last], [x1, y1] = p[k];
      if ((y0 > y) !== (y1 > y)) ends.push(Math.ceil(x0 + (x1 - x0) * (y - y0) / (y1 - y0) - west - .5));
    }
    ends.sort((a, b) => a - b);
    for (let k = 1; k < ends.length; k += 2) {
      for (let i = Math.max(0, ends[k - 1]); i < 256 && i < ends[k]; i++) {
        const index = (255 - j) * 256 + i;
        out[index] = Math.max(out[index], Math.round((100 + ground + above(h, west + i + .5, y)) * 10));
      }
    }
  }
}

export function square(kind, x, y) {
  const west = x * SQUARE, south = y * SQUARE, box = [west, south, west + SQUARE, south + SQUARE];
  const buildings = kind === 'ground' ? [] : near('houses', box);
  if (kind === 'houses') {
    const features = buildings.filter((h) => !h.pot).map((h) => {
      const ring = h.walls ?? h.points;
      return { geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } };
    });
    return JSON.stringify(housesIn({ features }, west, south));
  }
  const out = new Uint16Array(kind === 'surface' ? 65536 : 4096).fill((100 + ground) * 10);
  if (kind === 'surface') {
    for (const h of buildings) scan(h, west, south, out);
    for (const { points: [[a, b]], width: r, high } of near('trees', box)) {
      for (let j = Math.max(0, Math.floor(b - r - south)); j < 256 && j < b + r - south; j++) {
        const half = Math.sqrt(r * r - (j + south + .5 - b) ** 2);
        for (let i = Math.max(0, Math.ceil(a - half - west - .5)); i < 256 && i + .5 <= a + half - west; i++) {
          const index = (255 - j) * 256 + i;
          out[index] = Math.max(out[index], (100 + ground + high) * 10);
        }
      }
    }
  }
  return packed(out);
}

export function height(x, y) {
  const box = [x, y, x, y];
  let top = 0;
  for (const h of near('houses', box)) {
    let inside = false, prev = h.points.at(-1);
    for (const p of h.points) {
      if ((prev[1] > y) !== (p[1] > y) && x < p[0] + (prev[0] - p[0]) * (y - p[1]) / (prev[1] - p[1])) inside = !inside;
      prev = p;
    }
    if (inside) top = Math.max(top, above(h, x, y));
  }
  for (const t of near('trees', box)) if (Math.hypot(x - t.points[0][0], y - t.points[0][1]) <= t.width) top = Math.max(top, t.high);
  return ground + top;
}
