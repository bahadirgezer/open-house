// Turn OpenStreetMap postcode relations (relations, ways and nodes as Overpass returns them with
// `out body; >; out skel qt;`) into GeoJSON polygons. Rings are joined by node id, so two areas that
// share a way share the very same line. Nothing here reads the network.

/** Join ways into closed rings by their end nodes. Answers the rings and the pieces that would not close. */
export function rings(wayIds, ways) {
  const left = wayIds.map((id) => ways.get(id)).filter((w) => w && w.length > 1).map((w) => w.slice());
  const closed = [], open = [];
  while (left.length) {
    let ring = left.shift();
    let grew = true;
    while (ring[0] !== ring[ring.length - 1] && grew) {
      grew = false;
      const end = ring[ring.length - 1];
      for (let i = 0; i < left.length; i++) {
        const w = left[i];
        if (w[0] === end) { ring = ring.concat(w.slice(1)); }
        else if (w[w.length - 1] === end) { ring = ring.concat(w.slice(0, -1).reverse()); }
        else continue;
        left.splice(i, 1); grew = true; break;
      }
    }
    (ring[0] === ring[ring.length - 1] && ring.length >= 4 ? closed : open).push(ring);
  }
  return { closed, open };
}

/** Signed area of a ring of [x, y], positive when counter-clockwise. */
export function signedArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

/** Whether a point is inside a ring (even-odd). */
export function inside([x, y], r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** One relation as a GeoJSON MultiPolygon: outer rings counter-clockwise, holes clockwise, each hole
 *  in the outer ring that holds it. `problems` collects what could not be used. */
export function polygonOf(rel, ways, nodes, problems) {
  const byRole = (role) => rel.members.filter((m) => m.type === 'way' && (role === 'outer' ? m.role !== 'inner' : m.role === 'inner')).map((m) => m.ref);
  const coords = (ring) => ring.map((id) => nodes.get(id));
  const outer = rings(byRole('outer'), ways), inner = rings(byRole('inner'), ways);
  for (const o of [...outer.open, ...inner.open]) problems.push({ rel: rel.id, pc: rel.tags.postal_code, what: `a piece of ${o.length} nodes that does not close` });
  const outs = outer.closed.map(coords).map((r) => (signedArea(r) < 0 ? r.reverse() : r));
  const polys = outs.map((r) => [r]);
  for (const hole of inner.closed.map(coords)) {
    const h = signedArea(hole) > 0 ? hole.reverse() : hole;
    const home = polys.find((p) => inside(h[0], p[0]));
    if (home) home.push(h); else problems.push({ rel: rel.id, pc: rel.tags.postal_code, what: 'an inner ring outside every outer ring' });
  }
  return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
}
