// Rebuilds ../belgium-postcodes.topo.json: every Belgian postcode area, simplified for a phone,
// with its names in Dutch, French and, where it is spoken, German. See ../SOURCE.md.
//
//   npm install --ignore-scripts --before=2026-11-01   (once: mapshaper, pinned in package.json)
//   node build.mjs --raw <dir>            uses <dir>/postcodes.json, places.json and municipalities.json
//   node build.mjs --raw <dir> --fetch    first asks OpenStreetMap's Overpass API for all three (three queries)
//   … --finer 2300-2399,8000-8499         keeps the lines of these postcodes finer than the rest (finer.mjs)
//
// Keep the raw downloads in a directory of their own, outside this folder: they are data from the
// network, never code. Nothing else is read from the network.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import { finerOf, inWords, simplify } from './finer.mjs';
import { polygonOf, inside } from './stitch.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const RAW = arg('--raw');
if (!RAW) { console.error('usage: node build.mjs --raw <dir> [--fetch] [--finer <from>-<to>,…]'); process.exit(2); }
const FINER = finerOf(process.argv);
const OUT = path.join(here, '..', 'belgium-postcodes.topo.json');

// ---------------------------------------------------------------- what is asked of OpenStreetMap
// Every postcode area mapped in Belgium (boundary=postal_code), with its ways and nodes.
const Q_AREAS = '[out:json][timeout:500];area["ISO3166-1"="BE"][admin_level=2]->.be;relation["boundary"="postal_code"](area.be);out body;>;out skel qt;';
// The names: villages, towns and their parts, and the municipalities and their sections (with NIS codes).
const Q_NAMES = '[out:json][timeout:300][bbox:49.45,2.50,51.55,6.45];(node["place"~"^(city|town|village|suburb|hamlet|quarter)$"];relation["boundary"="administrative"]["admin_level"~"^(8|9)$"]["ref:INS"];);out tags center;';
// The municipalities, to say which one each postcode belongs to.
const Q_TOWNS = '[out:json][timeout:500];area["ISO3166-1"="BE"][admin_level=2]->.be;relation["boundary"="administrative"]["admin_level"="8"]["ref:INS"](area.be);out body;>;out skel qt;';
const AGENT = 'postcode-map-build/0.1 (one-off extract of Belgian postcode boundaries)';

async function overpass(query, file) {
  // The public instance asks for backoff when it is busy, and for a local instance for heavy use: three
  // queries, a few times a year, with backoff, is the light use it is there for.
  for (const wait of [0, 30, 60, 120, 240]) {
    await new Promise((r) => setTimeout(r, wait * 1000));
    const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'user-agent': AGENT, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query) });
    if (res.ok) { fs.writeFileSync(file, Buffer.from(await res.arrayBuffer())); return; }
    console.error(`overpass: ${res.status}, waiting`);
  }
  throw new Error('overpass: gave up');
}

if (process.argv.includes('--fetch')) {
  fs.mkdirSync(RAW, { recursive: true });
  await overpass(Q_AREAS, path.join(RAW, 'postcodes.json'));
  await overpass(Q_NAMES, path.join(RAW, 'places.json'));
  await overpass(Q_TOWNS, path.join(RAW, 'municipalities.json'));
}

const areas = JSON.parse(fs.readFileSync(path.join(RAW, 'postcodes.json'), 'utf8'));
const names = JSON.parse(fs.readFileSync(path.join(RAW, 'places.json'), 'utf8'));
const townsRaw = JSON.parse(fs.readFileSync(path.join(RAW, 'municipalities.json'), 'utf8'));
const report = { osm_base: areas.osm3s?.timestamp_osm_base, corrections: [], merged: [], problems: [], unnamed: [], no_municipality: [] };

// ---------------------------------------------------------------- the shapes
const nodes = new Map(), ways = new Map(), rels = [];
for (const e of areas.elements) {
  if (e.type === 'node') nodes.set(e.id, [e.lon, e.lat]);
  else if (e.type === 'way') ways.set(e.id, e.nodes);
  else if (e.type === 'relation') rels.push(e);
}
const CODE = /^[1-9]\d{3}$/;
const byCode = new Map();
for (const rel of rels) {
  const t = rel.tags;
  let pc = String(t.postal_code ?? '').trim();
  // A relation whose name and description agree on another code than its postal_code tag is
  // tagged wrongly (2026-11: 16537783 says 7024 and is 7032 Spiennes). Its own words win, and it is logged.
  const said = [t.name, t.description].map((s) => /^([1-9]\d{3})\b/.exec(String(s ?? ''))?.[1]).filter(Boolean);
  if (said.length === 2 && said[0] === said[1] && said[0] !== pc) { report.corrections.push({ rel: rel.id, from: pc, to: said[0], because: `${t.name} / ${t.description}` }); pc = said[0]; }
  if (!CODE.test(pc)) { report.problems.push({ rel: rel.id, what: `postal_code ${pc} is not four digits` }); continue; }
  const geom = polygonOf(rel, ways, nodes, report.problems);
  if (!geom) continue;
  const had = byCode.get(pc);
  if (had) { had.geom.coordinates.push(...geom.coordinates); had.tags.push(t); report.merged.push({ pc, rel: rel.id }); }
  else byCode.set(pc, { pc, geom, tags: [t], rel: rel.id });
}

// ---------------------------------------------------------------- languages, from the postcode
// Brussels is French and Dutch. The German-speaking Community and the municipalities with language
// facilities speak a second language too; every other postcode, its region's one language.
const GERMAN = new Set(['4700', '4701', '4710', '4711', '4720', '4721', '4728', '4730', '4731', '4750', '4760', '4761', '4770', '4771', '4780', '4782', '4783', '4784', '4790', '4791']);
const FR_FACILITIES = new Set(['1620', '1630', '1640', '1780', '1950', '1970', '3790', '3791', '3792', '3793', '3798', '3717', '8957', '9600', '1547', '8587']);
const NL_FACILITIES = new Set(['7780', '7781', '7782', '7783', '7784', '7700', '7711', '7712', '7880', '7850']);
const DE_FACILITIES = new Set(['4950', '4960']);
function regionOf(pc) {
  const n = Number(pc);
  if (n < 1300) return 'brussels';
  if (n < 1500 || (n >= 4000 && n < 8000)) return 'wallonia';
  return 'flanders';
}
function languagesOf(pc) {
  if (GERMAN.has(pc)) return ['de', 'fr'];
  const r = regionOf(pc);
  if (r === 'brussels') return ['fr', 'nl'];
  if (r === 'flanders') return FR_FACILITIES.has(pc) ? ['nl', 'fr'] : ['nl'];
  return NL_FACILITIES.has(pc) ? ['fr', 'nl'] : DE_FACILITIES.has(pc) ? ['fr', 'de'] : ['fr'];
}

// ---------------------------------------------------------------- the names
// A postcode's localities are what its relation says, in bpost's words ("<code> Town - Village",
// "Ath; 7811 Arbre", "Chaudfontaine (Vaux)"). Each word counts once it
// is a village, town or part of one that lies inside the area; its names in other languages come from
// that place. The main name is the biggest such place.
const RANK = { city: 6, town: 5, village: 4, suburb: 3, quarter: 2, hamlet: 1 };
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const places = names.elements.filter((e) => e.type === 'node' && RANK[e.tags.place] && e.tags.name).map((e) => ({ at: [e.lon, e.lat], rank: RANK[e.tags.place], pop: Number(e.tags.population) || 0, tags: e.tags }));

/** The spellings of a place: its name, and each language's, a bilingual "A - B" split in two. */
function spellings(t) {
  const out = new Set();
  for (const k of ['name', 'name:nl', 'name:fr', 'name:de', 'official_name', 'alt_name', 'old_name']) for (const s of String(t[k] ?? '').split(/ - |;/)) if (s.trim()) out.add(fold(s));
  return out;
}
/** How well a word names a place: the same spelling (3), the start of it, "Vaux" for Vaux-sous-Chèvremont (2),
 *  or the place's name inside the word, "Angleur" in "Liège Angleur" (1). */
function names1(word, t) {
  const w = fold(word), wt = tokens(word);
  if (!w) return 0;
  let best = 0;
  for (const s of spellings(t)) {
    if (s === w) return 3;
    if (s.startsWith(w + ' ')) best = Math.max(best, 2);
  }
  // A name inside the word counts only as whole words: "Angleur" in "Liège Angleur", never "Oppem" in
  // "Wezembeek-Oppem".
  for (const k of ['name', 'name:nl', 'name:fr', 'name:de']) for (const s of String(t[k] ?? '').split(' - ')) {
    const st = tokens(s);
    if (st.length > 2 && (' ' + wt + ' ').includes(' ' + st + ' ')) best = Math.max(best, 1);
  }
  return best;
}
/** Lower case, no accents, hyphens kept: words are what spaces separate. */
function tokens(s) { return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9'-]+/g, ' ').trim(); }
/** A place's name in each language, as OpenStreetMap has it; `name` is the name in the area's own language. */
function namesOf(t, own) {
  const out = {};
  for (const lg of ['nl', 'fr', 'de']) if (t[`name:${lg}`]) out[lg] = t[`name:${lg}`];
  if (!String(t.name ?? '').includes(' - ') && t.name && !out[own]) out[own] = t.name;
  return out;
}
/** The words a relation gives for its localities, without codes, notes and punctuation. A note counts
 *  only when it names the postcode ("7134 Épinois, Leval-Trahegnies"), never when it explains a border. */
function wordsOf(tags, pc) {
  for (const t of tags) for (const k of ['description', 'name', 'note']) {
    let s = String(t[k] ?? '').trim();
    if (!/[A-Za-zÀ-ÿ]{2}/.test(s) || (k === 'note' && !s.includes(pc)) || /\b(do not|follow|zoning|includes?|part of|afwijking)\b/i.test(s)) continue;
    // "(ligt in deelgemeente …)" is a remark and goes; "(Vaux)" and "(Petroleum-Zuid - Kiel)" name places.
    s = s.replace(/\(([^)]*)\)?/g, (m, inner) => (/^[A-ZÀ-Ý]/.test(inner.trim()) && !/\s[a-z]{3,}\s[a-z]{3,}/.test(inner) ? `; ${inner}` : ''));
    const parts = s.split(/ - |;|,|\+/).map((w) => w.replace(/\b[1-9]\d{3}\b|[1-9]\d{3}$/g, '').replace(/[*]/g, '').replace(/\s+/g, ' ').trim()).filter((w) => /[A-Za-zÀ-ÿ]{2}/.test(w));
    if (parts.length) return parts;
  }
  return [];
}
const bboxOf = (g) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of g.coordinates) for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
const within = (pt, g) => g.coordinates.some((p) => inside(pt, p[0]) && !p.slice(1).some((h) => inside(pt, h)));

// The municipalities, as shapes: a postcode belongs to the one that holds its label point.
const tNodes = new Map(), tWays = new Map(), towns = [];
for (const e of townsRaw.elements) {
  if (e.type === 'node') tNodes.set(e.id, [e.lon, e.lat]); else if (e.type === 'way') tWays.set(e.id, e.nodes); else if (e.type === 'relation') towns.push(e);
}
const townShapes = towns.map((rel) => ({ ins: String(rel.tags['ref:INS']), tags: rel.tags, geom: polygonOf(rel, tWays, tNodes, report.problems) })).filter((t) => t.geom && /^\d{5}$/.test(t.ins));
for (const t of townShapes) t.box = bboxOf(t.geom);

function named(pc, geom, tags, label) {
  const langs = languagesOf(pc), own = langs[0];
  const [x0, y0, x1, y1] = bboxOf(geom);
  const inArea = places.filter((p) => p.at[0] >= x0 && p.at[0] <= x1 && p.at[1] >= y0 && p.at[1] <= y1 && within(p.at, geom));
  const town = townShapes.find((t) => label[0] >= t.box[0] && label[0] <= t.box[2] && label[1] >= t.box[1] && label[1] <= t.box[3] && within(label, t.geom));
  const found = [], used = new Set();
  const isTown = (w) => town && names1(w, town.tags) === 3;
  for (const w of wordsOf(tags, pc)) {
    const scored = inArea.map((q) => ({ q, m: names1(w, q.tags) })).filter((x) => x.m);
    const top = Math.max(0, ...scored.map((x) => x.m));
    // An exact or leading match is one place; a word that holds several names ("Lissewege Dudzele",
    // "Liège Angleur") is each of them, its municipality's name left out when there is another.
    let hits = scored.filter((x) => x.m === top).map((x) => x.q).sort((a, b) => b.rank - a.rank || b.pop - a.pop);
    if (top === 3 || top === 2) hits = hits.slice(0, 1);
    else if (hits.length > 1) hits = hits.filter((q) => !(town && names1(q.tags.name, town.tags) === 3)).length ? hits.filter((q) => !(town && names1(q.tags.name, town.tags) === 3)) : hits.slice(0, 1);
    const fresh = hits.filter((q) => !used.has(q));
    if (hits.length && !fresh.length) continue;    // the other language of a locality already found
    for (const q of fresh) { used.add(q); found.push({ word: w, place: q }); }
    if (!hits.length) found.push({ word: w, place: null });
  }
  // The main locality: the biggest place found inside the area. When the first word is the
  // municipality's own name and no place of that name is inside, the postcode is named after the
  // municipality ("2020 Antwerpen (Petroleum-Zuid - Kiel)").
  const ranked = found.filter((f) => f.place).sort((a, b) => b.place.rank - a.place.rank || b.place.pop - a.place.pop);
  let main = ranked[0];
  let how = 'word and place';
  // A postcode of a city's districts is named after the city: when the relation's first word is the
  // municipality and no place of that name is inside ("2020 Antwerpen (Petroleum-Zuid - Kiel)"), or
  // when all it names are quarters of a city of 100,000 ("2018 Brederode - Harmonie - Zurenborg").
  const first = wordsOf(tags, pc)[0];
  const big = town && Number(town.tags.population) >= 100000;
  if (ranked.length && ((first && isTown(first) && !inArea.some((q) => names1(first, q.tags) === 3) && ranked[0].place.rank <= 3) || (big && ranked[0].place.rank <= 2))) {
    main = { word: namesOf(town.tags, own)[own] ?? first, place: null, town: true }; how = 'municipality, its parts inside';
  }
  if (!main && found.length) { main = found[0]; how = 'word only'; }
  if (!main) {
    const p = [...inArea].sort((a, b) => b.rank - a.rank || b.pop - a.pop)[0];
    if (p) { main = { word: p.tags.name, place: p }; how = 'biggest place inside'; }
  }
  const n = main?.town ? namesOf(town.tags, own) : main?.place ? namesOf(main.place.tags, own) : main ? { [own]: main.word } : {};
  if (!n[own] && main) n[own] = main.place ? main.place.tags.name.split(' - ')[0] : main.word;
  for (const lg of langs) if (!n[lg] && n[own]) n[lg] = n[own];
  const out = { l: langs.join(' ') };
  // Dutch and French whenever known; German only where it is spoken.
  for (const lg of ['nl', 'fr', 'de']) if (n[lg] && (lg !== 'de' || langs.includes('de'))) out[lg] = n[lg];
  // The other localities, each once, in the area's own language: a word with no place inside the area
  // is looked up among every place, so its two spellings count as one.
  const nearest = (w) => places.filter((q) => names1(w, q.tags) === 3).sort((a, b) => Math.hypot(a.at[0] - label[0], a.at[1] - label[1]) - Math.hypot(b.at[0] - label[0], b.at[1] - label[1]))[0];
  const otherPlaces = [...ranked.filter((f) => f !== main).map((f) => f.place), ...found.filter((f) => !f.place && f !== main && !isTown(f.word)).map((f) => nearest(f.word) ?? f.word)];
  const others = [...new Set(otherPlaces)].filter((q) => !(main?.place && q === main.place)).map((q) => (typeof q === 'string' ? q : namesOf(q.tags, own)[own] ?? q.tags.name.split(' - ')[0]));
  const seen = new Set([fold(out[own])]);
  const o = others.filter((w) => w && !seen.has(fold(w)) && seen.add(fold(w)));
  if (o.length) out.o = o;
  if (town) out.m = town.ins; else report.no_municipality.push(pc);
  report.naming[how] = (report.naming[how] ?? 0) + 1;
  if (how !== 'word and place') report.unsure.push({ pc, how, name: out[own], o: out.o });
  return { out, town };
}
report.naming = {}; report.unsure = [];

// ---------------------------------------------------------------- simplify, as topology
const features = [...byCode.values()].map(({ pc, geom }) => ({ type: 'Feature', properties: { pc }, geometry: geom }));
const gj = JSON.stringify({ type: 'FeatureCollection', features });
// One interval for the whole country, or a finer one where `--finer` says. Neighbours share each line, so simplifying never opens a gap.
const SIMPLIFY = simplify(FINER);
const QUANT = 20000;
const run = await mapshaper.applyCommands(
  `-i in.json -clean snap-interval=0.00001 ${SIMPLIFY} -each "x=this.innerX, y=this.innerY, a=this.area/1e6" -o out.json format=topojson quantization=${QUANT} id-field=pc`,
  { 'in.json': gj });
const topo = JSON.parse(run['out.json'].toString());
const layer = Object.values(topo.objects)[0];
const municipalities = {};
for (const g of layer.geometries) {
  const p = g.properties, src = byCode.get(g.id);
  const { out, town } = named(g.id, src.geom, src.tags, [p.x, p.y]);
  g.properties = { ...out, x: +p.x.toFixed(3), y: +p.y.toFixed(3) };
  if (town && !municipalities[town.ins]) {
    const langs = out.l.split(' '), n = namesOf(town.tags, langs[0]);
    municipalities[town.ins] = Object.fromEntries(['nl', 'fr', 'de'].filter((lg) => n[lg] && (lg !== 'de' || langs.includes('de'))).map((lg) => [lg, n[lg]]));
  }
}
topo.objects = { postcodes: layer };
topo.municipalities = municipalities;
topo.meta = {
  what: 'Belgian postcode areas',
  source: 'OpenStreetMap, boundary=postal_code relations; names from place nodes and administrative boundaries',
  licence: 'Open Database License (ODbL) 1.0',
  attribution: '© OpenStreetMap contributors',
  osm_base: report.osm_base,
  built: new Date().toISOString().slice(0, 10),
  simplified: `${inWords(FINER)}; quantized to 1/20000 of the extent`,
  properties: { l: 'languages, the area\'s own first', nl: 'Dutch name', fr: 'French name', de: 'German name, where German is spoken', o: 'other localities with this postcode', m: 'municipality, NIS code (see municipalities)', x: 'label point, longitude', y: 'label point, latitude' },
};
const text = JSON.stringify(topo);
fs.writeFileSync(OUT, text);

// ---------------------------------------------------------------- checks
// The union of every area: its holes are places in Belgium no postcode covers, and its area is the
// country's (30,689 km² by Statbel, territorial waters excluded).
const check = await mapshaper.applyCommands('-i in.json -dissolve -o out.json format=geojson geojson-type=FeatureCollection', { 'in.json': gj });
const whole = JSON.parse(check['out.json'].toString()).features[0].geometry;
const R = 6371.0088, rad = Math.PI / 180;
const ringKm2 = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[i][0] - r[j][0]) * rad * (2 + Math.sin(r[j][1] * rad) + Math.sin(r[i][1] * rad)); return Math.abs((s * R * R) / 2); };
const polys = whole.type === 'Polygon' ? [whole.coordinates] : whole.coordinates;
const unionKm2 = polys.reduce((s, p) => s + ringKm2(p[0]) - p.slice(1).reduce((t, h) => t + ringKm2(h), 0), 0);
const holes = polys.flatMap((p) => p.slice(1)).map((h) => ({ km2: +ringKm2(h).toFixed(3), at: h[0].map((v) => +v.toFixed(4)) })).sort((a, b) => b.km2 - a.km2);

const size = { raw: text.length, gzip: zlib.gzipSync(text, { level: 9 }).length, brotli: zlib.brotliCompressSync(text).length };
const pts = topo.arcs.reduce((n, a) => n + a.length, 0);
console.log(JSON.stringify({ postcodes: layer.geometries.length, arcs: topo.arcs.length, points: pts, size, union_km2: Math.round(unionKm2), holes: holes.length, biggest_holes: holes.slice(0, 8), islands: polys.length,
  corrections: report.corrections, merged: report.merged, problems: report.problems.length, naming: report.naming, unsure: report.unsure.length, no_municipality: report.no_municipality, osm_base: report.osm_base }, null, 1));
fs.writeFileSync(path.join(here, 'build-report.json'), JSON.stringify({ ...report, size, points: pts, postcodes: layer.geometries.length, union_km2: Math.round(unionKm2), holes, islands: polys.length }, null, 1));
