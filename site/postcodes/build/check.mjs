// Checks ../belgium-postcodes.topo.json against the raw shapes it was built from: what
// simplifying changed per postcode, and whether the areas still tile the country. See ../SOURCE.md.
//
//   node check.mjs --raw <dir>     the same <dir> build.mjs used (postcodes.json), and the same --finer, if it had one

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import { FINE, finerOf, isFiner } from './finer.mjs';
import { polygonOf } from './stitch.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf('--raw'), RAW = i > 0 ? process.argv[i + 1] : null;
if (!RAW) { console.error('usage: node check.mjs --raw <dir> [--finer <from>-<to>,…]'); process.exit(2); }
const FINER = finerOf(process.argv), near = (pc) => isFiner(FINER, pc);
const run = async (cmd, input) => JSON.parse((await mapshaper.applyCommands(cmd + ' -o out.json format=geojson geojson-type=FeatureCollection', { 'in.json': input }))['out.json']);

// The raw shapes, stitched as build.mjs does (with its one correction).
const raw = JSON.parse(fs.readFileSync(path.join(RAW, 'postcodes.json'), 'utf8'));
const nodes = new Map(), ways = new Map(), rels = [];
for (const e of raw.elements) { if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]); else if (e.type === 'way') ways.set(e.id, e.nodes); else rels.push(e); }
const before = new Map();
const feats = rels.map((r) => ({ type: 'Feature', properties: { pc: r.id === 16537783 ? '7032' : String(r.tags.postal_code) }, geometry: polygonOf(r, ways, nodes, []) })).filter((f) => f.geometry);
for (const f of (await run('-i in.json -each "a=this.area/1e6, n=this.partCount"', JSON.stringify({ type: 'FeatureCollection', features: feats }))).features) before.set(f.properties.pc, f.properties);

// The built file.
const topo = JSON.parse(fs.readFileSync(path.join(here, '..', 'belgium-postcodes.topo.json'), 'utf8'));
for (const g of topo.objects.postcodes.geometries) g.properties.pc = g.id;
const after = (await run('-i in.json -each "a=this.area/1e6, n=this.partCount"', JSON.stringify(topo))).features.map((f) => f.properties);
const union = (await run('-i in.json -dissolve', JSON.stringify(topo))).features[0].geometry;
const polys = union.type === 'Polygon' ? [union.coordinates] : union.coordinates;

const parts = [], change = [];
for (const p of after) {
  const q = before.get(p.pc);
  if (q.n !== p.n) parts.push(`${p.pc} ${q.n} -> ${p.n}`);
  change.push({ pc: p.pc, near: near(p.pc), d: Math.abs(p.a - q.a) / q.a, km2: q.a });
}
const sum = after.reduce((s, p) => s + p.a, 0);
const unionKm2 = (await run('-i in.json -dissolve -each "a=this.area/1e6"', JSON.stringify(topo))).features[0].properties.a;
const median = (xs) => xs.sort((x, y) => x - y)[Math.floor(xs.length / 2)];
const worst = (xs) => xs.sort((x, y) => y.d - x.d).slice(0, 3).map((c) => `${c.pc} ${(c.d * 100).toFixed(2)}% of ${c.km2.toFixed(2)} km2`);
const z = change.filter((c) => c.near), o = change.filter((c) => !c.near);
console.log(JSON.stringify({
  postcodes: after.length,
  sum_of_areas_km2: +sum.toFixed(1), union_km2: +unionKm2.toFixed(1), overlap_km2: +(sum - unionKm2).toFixed(2),
  union_pieces: polys.length, union_holes: polys.reduce((s, p) => s + p.length - 1, 0),
  parts_changed: parts,
  ...(FINER.length ? { [`area_change_${FINE}m_zone`]: { median_pct: +(median(z.map((c) => c.d)) * 100).toFixed(3), worst: worst(z) } } : {}),
  [FINER.length ? 'area_change_elsewhere' : 'area_change']: { median_pct: +(median(o.map((c) => c.d)) * 100).toFixed(3), worst: worst(o) },
}, null, 1));
