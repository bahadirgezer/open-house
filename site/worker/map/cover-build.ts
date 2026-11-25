// Where Flanders' own tiles have something to show, worked out from the site's postcode areas
// (postcodes/belgium-postcodes.topo.json, OpenStreetMap's postal_code relations, simplified by at
// most 250 m: postcodes/SOURCE.md). A postcode is in one region (Brussels 1000–1299, Wallonia
// 1300–1499 and 4000–7999, Flanders the rest), so a region is the union of its postcodes' areas,
// and its edge is every line between one of them and an area outside it or the country's edge.
// map/cover.ts holds the result; map/cover.test.ts builds it again from the shapes and compares.

import type { Cover } from './place-kit.ts';

type LonLat = [number, number];
interface Topo { arcs: number[][][]; transform: { scale: [number, number]; translate: [number, number] }; objects: { postcodes: { geometries: Array<{ id: string; type: string; arcs: number[][] | number[][][] }> } } }

/** The region of a Belgian postcode: 'b' Brussels, 'w' Wallonia, 'f' Flanders. */
export const regionOf = (pc: string): 'b' | 'w' | 'f' => {
  const n = Number(pc);
  return n < 1300 ? 'b' : n < 1500 ? 'w' : n < 4000 ? 'f' : n < 8000 ? 'w' : 'f';
};

/** The cells of the tile grid at zoom `z` over `box` [west, south, east, north]: 2 where the
 *  regions `inside` cover the whole cell and `margin` metres round it, 0 where they cover none of
 *  that, 1 where their edge runs through it. Row by row from the north-west, one digit a cell. */
export function buildCover(topo: Topo, inside: (r: 'b' | 'w' | 'f') => boolean, z: number, box: [number, number, number, number], margin: number): Cover {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcs: LonLat[][] = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => { x += dx!; y += dy!; return [x * sx + tx, y * sy + ty] as LonLat; }); });
  const users: number[][] = arcs.map(() => []);
  const geoms = topo.objects.postcodes.geometries;
  // Each area's rings as points, and its box, to say which area a point is in.
  const rings: LonLat[][][] = geoms.map((g, gi) => {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs) as number[][][];
    const out: LonLat[][] = [];
    for (const p of polys) {
      for (const ring of p) {
        const pts: LonLat[] = [];
        ring.forEach((ai, k) => { const i = ai >= 0 ? ai : ~ai, a = ai >= 0 ? arcs[i]! : [...arcs[i]!].reverse(); users[i]!.push(gi); pts.push(...a.slice(k ? 1 : 0)); });
        out.push(pts);
      }
    }
    return out;
  });
  const boxes = rings.map((rs) => rs.flat().reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]));
  const within = (p: LonLat, rs: LonLat[][]) => {
    let c = false;
    for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i]!, b = r[j]!;
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  const areaAt = (p: LonLat) => boxes.findIndex((b, gi) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3] && within(p, rings[gi]!));
  const isIn = (gi: number) => inside(regionOf(geoms[gi]!.id));
  // The edge: every line with the regions on one side only. A line of one area alone is the country's edge, or a sliver
  // between two areas that the simplifying opened (postcodes/SOURCE.md): 40 m across it, on its other side, is then
  // the regions' land again, and the line is no edge of theirs.
  const across = (a: LonLat[], gi: number) => {
    const [p, q] = [a[0]!, a[1]!], m: LonLat = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const len = Math.hypot((q[0] - p[0]) * 70_000, (q[1] - p[1]) * 111_000) || 1, nx = (-(q[1] - p[1]) * 111_000) / len, ny = ((q[0] - p[0]) * 70_000) / len;
    const side = (k: number): LonLat => [m[0] + (k * 40 * nx) / 70_000, m[1] + (k * 40 * ny) / 111_000];
    const out = within(side(1), rings[gi]!) ? side(-1) : side(1);
    const there = areaAt(out);
    return there >= 0 && isIn(there);
  };
  const segs: Array<[LonLat, LonLat]> = [];
  arcs.forEach((a, i) => {
    const u = users[i]!;
    if (u.filter(isIn).length !== 1 || (u.length === 1 && across(a, u[0]!))) return;
    for (let k = 1; k < a.length; k++) segs.push([a[k - 1]!, a[k]!]);
  });
  const inRegions = (p: LonLat) => {
    let c = false;
    for (const [a, b] of segs) if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    return c;
  };
  const crosses = (r: [number, number, number, number]) => segs.some(([a, b]) => {
    if (Math.max(a[0], b[0]) < r[0] || Math.min(a[0], b[0]) > r[2] || Math.max(a[1], b[1]) < r[1] || Math.min(a[1], b[1]) > r[3]) return false;
    const inside2 = (p: LonLat) => p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3];
    if (inside2(a) || inside2(b)) return true;
    const cut = (p: LonLat, q: LonLat, c: LonLat, d: LonLat) => {
      const o = (u: LonLat, v: LonLat, w: LonLat) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]));
      return o(p, q, c) !== o(p, q, d) && o(c, d, p) !== o(c, d, q);
    };
    const c: LonLat[] = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    return [0, 1, 2, 3].some((k) => cut(a, b, c[k]!, c[(k + 1) % 4]!));
  });
  const k = 2 ** z;
  const col = (lon: number) => Math.floor(((lon + 180) / 360) * k);
  const row = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * k); };
  const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / k))) * 180) / Math.PI;
  const x0 = col(box[0]), x1 = col(box[2]), y0 = row(box[3]), y1 = row(box[1]);
  let cells = '';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const n = lat(y), s = lat(y + 1), w = (x / k) * 360 - 180, e = ((x + 1) / k) * 360 - 180;
      const dLat = margin / 110_574, dLon = margin / (111_320 * Math.cos((((n + s) / 2) * Math.PI) / 180));
      const r: [number, number, number, number] = [w - dLon, s - dLat, e + dLon, n + dLat];
      cells += crosses(r) ? '1' : inRegions([(w + e) / 2, (n + s) / 2]) ? '2' : '0';
    }
  }
  return { z, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1, cells };
}
