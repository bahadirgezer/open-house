// Where each town the watcher can search stands, for the Map tab's homes whose ads hide their address (pages/map.ts):
// the point its name is drawn at (the OpenStreetMap place the shapes name the postcode by: postcodes/SOURCE.md), where
// its badge goes, and its outline, simplified to about 100 m, which says whether the middle of the map lies in the
// town. From the site's postcode areas (postcodes/belgium-postcodes.topo.json). map/towns.ts holds the result, and
// map/towns.test.ts builds it again from the shapes and compares, so it changes only with them, or with the towns the
// watcher can search (lib/places.ts).

type LonLat = [number, number];
interface Geometry { id: string; type: string; arcs: number[][] | number[][][]; properties?: { x?: number; y?: number } }
interface Topo { arcs: number[][][]; transform: { scale: [number, number]; translate: [number, number] }; objects: { postcodes: { geometries: Geometry[] } } }
/** A town: where its name stands [lat, lon], and its outline as "lat,lon lat,lon …", 4 decimals, not closed. */
export interface TownAt { at: [number, number]; ring: string }

const R = 6371008.8;

/** The towns of these postcodes, by postcode, each simplified by at most `tolerance` metres. */
export function buildTowns(topo: Topo, codes: string[], tolerance = 100): Record<string, TownAt> {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcs: LonLat[][] = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => { x += dx!; y += dy!; return [x * sx + tx, y * sy + ty] as LonLat; }); });
  const ring = (ids: number[]): LonLat[] => {
    const out: LonLat[] = [];
    for (const i of ids) {
      const pts = i >= 0 ? arcs[i]! : arcs[~i]!.slice().reverse();
      out.push(...(out.length ? pts.slice(1) : pts));
    }
    return out;
  };
  const byId = new Map(topo.objects.postcodes.geometries.map((g) => [g.id, g]));
  const out: Record<string, TownAt> = {};
  for (const pc of [...codes].sort()) {
    const g = byId.get(pc);
    if (!g) continue;
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs) as number[][][];
    // The largest of its parts: a postcode of two pieces is in the town where most of it is.
    const outer = polys.map((p) => ring(p[0]!)).sort((a, b) => area(b) - area(a))[0]!;
    const kept = simplify(outer, tolerance);
    const p = g.properties ?? {};
    const at: [number, number] = typeof p.x === 'number' && typeof p.y === 'number' ? [round(p.y, 5), round(p.x, 5)] : middle(kept);
    out[pc] = { at, ring: kept.map(([lon, lat]) => `${lat.toFixed(4)},${lon.toFixed(4)}`).join(' ') };
  }
  return out;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
/** Metres east and north of a point, near it. */
function local(p: LonLat, o: LonLat): [number, number] {
  const k = Math.cos((o[1] * Math.PI) / 180);
  return [((p[0] - o[0]) * Math.PI / 180) * R * k, ((p[1] - o[1]) * Math.PI / 180) * R];
}
function area(r: LonLat[]): number {
  const o = r[0]!;
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = local(r[i]!, o), [xj, yj] = local(r[j]!, o);
    a += xj * yi - xi * yj;
  }
  return Math.abs(a / 2);
}
function middle(r: LonLat[]): [number, number] {
  const s = r.reduce((m, p) => [m[0] + p[0], m[1] + p[1]], [0, 0]);
  return [round(s[1] / r.length, 5), round(s[0] / r.length, 5)];
}
/** Douglas and Peucker's simplification of a closed ring, in metres, from its first point and the point farthest
 *  from it; the closing point left off. */
function simplify(r: LonLat[], tol: number): LonLat[] {
  const pts = r.length > 1 && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1] ? r.slice(0, -1) : r.slice();
  if (pts.length < 4) return pts;
  const o = pts[0]!, xy = pts.map((p) => local(p, o));
  let far = 1, d = -1;
  xy.forEach((q, i) => { const e = Math.hypot(q[0], q[1]); if (e > d) { d = e; far = i; } });
  const keep = new Set([0, far]);
  const dp = (a: number, b: number) => {
    const [ax, ay] = xy[a]!, [bx, by] = xy[b % xy.length]!, len = Math.hypot(bx - ax, by - ay);
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i]!;
      const e = len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (e > worst) { worst = e; at = i; }
    }
    if (worst > tol) { keep.add(at); dp(a, at); dp(at, b); }
  };
  dp(0, far);
  dp(far, xy.length);
  return [...keep].sort((a, b) => a - b).map((i) => pts[i]!);
}
