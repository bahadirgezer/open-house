// The place: what was looked up once about where a home stands (its plot, the road noise at its
// front and in its garden, whether rain floods the plot or the street), as the run sends it,
// checked, stored and read back. And what the pages make of it: bands, classes, sentences, and
// the arithmetic of a map at one scale. Nothing here reaches outside the site.
// house/place.py makes the rows; tiles.ts names the maps' sources.

import type { Env } from '../env.ts';
import { placeKit } from '../map/place-kit.ts';
import { BLANKS, huntSql, notTurnedAway, Refused, shortlistOf } from '../store.ts';
import { BUILDING } from './fold.ts';
import { streetOf } from './html.ts';
import { PAY } from './price.ts';

type Json = Record<string, unknown>;

/** Belgium, with a margin: what tiles.ts serves, and where a point may be. */
export const BELGIUM = { west: 2.5, east: 6.45, south: 49.45, north: 51.55 };
export const inBelgium = (lat: unknown, lon: unknown): boolean =>
  typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)
  && lat >= BELGIUM.south && lat <= BELGIUM.north && lon >= BELGIUM.west && lon <= BELGIUM.east;

export const PRECISION = ['exact', 'street', 'none'];
/** Whose maps cover a point: the Flemish Region, the Brussels-Capital Region. Null on a row is
 *  neither: no noise or flood map covers the place. */
export const REGIONS = ['be-vl', 'be-bru'];
const FIELDS = ['property_id', 'looked_up_at', 'read_lat', 'read_lon', 'region', 'precision', 'parcel_capakey', 'parcel_ring', 'parcel_m2',
  'parcel_source', 'garden_lat', 'garden_lon', 'noise_front', 'noise_garden', 'noise_source', 'flood_plot', 'flood_near', 'flood_source', 'error'];
/** What a lookup reads. A row for a point no map covers, or for a point that is not exact,
 *  holds none of them; Brussels holds none of the Flemish ones. */
const FACTS = ['parcel_capakey', 'parcel_ring', 'parcel_m2', 'parcel_source', 'garden_lat', 'garden_lon', 'noise_front', 'noise_garden',
  'noise_source', 'flood_plot', 'flood_near', 'flood_source'];
const FLEMISH = ['parcel_capakey', 'parcel_ring', 'parcel_m2', 'parcel_source', 'garden_lat', 'garden_lon', 'flood_plot', 'flood_near', 'flood_source'];
const MAX_RING = 400;
const SINCE = Date.UTC(2020, 0, 1);    // no lookup is older than the site
const AHEAD = 5 * 60_000;              // as for a run's clock
const BAND = /^Lden(\d\d)(\d\d)?$/;    // Lden7074: 70 to 74 dB; Lden0040: 40 or less; Lden75: 75 or more

/** A noise band as the map names it, read: [low, high], high null for the open top band. */
export function band(v: unknown): [number, number | null] | null {
  const m = typeof v === 'string' ? BAND.exec(v) : null;
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = m[2] === undefined ? null : Number(m[2]);
  return hi !== null && hi <= lo ? null : [lo, hi];
}

/** A plot's outline, checked: a closed ring of 4 to 400 corners, each a [lat, lon] in Belgium,
 *  enclosing some area. Null when it is anything else. */
export function ringOf(v: unknown): Array<[number, number]> | null {
  if (!Array.isArray(v) || v.length < 4 || v.length > MAX_RING) return null;
  const pts: Array<[number, number]> = [];
  for (const p of v) {
    if (!Array.isArray(p) || p.length !== 2 || !inBelgium(p[0], p[1])) return null;
    pts.push([p[0] as number, p[1] as number]);
  }
  const [a, z] = [pts[0]!, pts[pts.length - 1]!];
  if (a[0] !== z[0] || a[1] !== z[1]) return null;
  return ringM2(pts) >= 1 ? pts : null;
}

/** Square metres inside a ring (shoelace, on a local flat projection). */
export function ringM2(ring: Array<[number, number]>): number {
  const lat0 = ring[0]![0];
  const k = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const p = ring.map(([la, lo]) => [lo * k, la * 110_574]);
  let s = 0;
  for (let i = 1; i < p.length; i++) s += p[i - 1]![0]! * p[i]![1]! - p[i]![0]! * p[i - 1]![1]!;
  return Math.abs(s) / 2;
}

const textOr = (row: Json, field: string, max: number, no: (f: string, why: string) => Refused): string | null => {
  const v = row[field];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.length < 1 || v.length > max) throw no(field, `must be text of 1 to ${max} characters, or null`);
  return v;
};

/** One place row, as it will be stored. */
export interface PlaceRow {
  property_id: string; looked_up_at: number; read_lat: number; read_lon: number; region: string | null; precision: string; parcel_capakey: string | null; parcel_ring: string | null;
  parcel_m2: number | null; parcel_source: string | null; garden_lat: number | null; garden_lon: number | null;
  noise_front: string | null; noise_garden: string | null; noise_source: string | null; flood_plot: number | null;
  flood_near: number | null; flood_source: string | null; error: string | null;
}

/** Every place row of a batch, checked field by field. A refusal names the row (1-based) and
 *  the field. */
export function checkPlaces(rows: Json[], now: number): PlaceRow[] {
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const id = typeof row.property_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(row.property_id) ? row.property_id : null;
    const no = (field: string, why: string) => new Refused(400, `place ${i + 1} (${id ?? 'no id'}): "${field}" ${why}`);
    if (!id) throw no('property_id', 'must hold only letters, digits, _ and -');
    if (seen.has(id)) throw no('property_id', 'is sent twice in this batch');
    seen.add(id);
    const stray = Object.keys(row).find((k) => !FIELDS.includes(k));
    if (stray) throw no(stray, 'is not part of a place');
    const at = row.looked_up_at;
    if (typeof at !== 'number' || !Number.isInteger(at) || at < SINCE || at > now + AHEAD) throw no('looked_up_at', 'must be a time in milliseconds, not in the future');
    if (typeof row.precision !== 'string' || !PRECISION.includes(row.precision)) throw no('precision', `must be one of ${PRECISION.join(', ')}`);
    // Where it was read, and whose maps cover that point. Both are said, never assumed: a row
    // that leaves the region out is not a row for a home in neither.
    const [rlat, rlon] = [row.read_lat, row.read_lon];
    if (!(typeof rlat === 'number' && Number.isFinite(rlat) && Math.abs(rlat) <= 90)) throw no('read_lat', 'must be the latitude the place was read at');
    if (!(typeof rlon === 'number' && Number.isFinite(rlon) && Math.abs(rlon) <= 180)) throw no('read_lon', 'must be the longitude the place was read at');
    if (row.region === undefined || (row.region !== null && !REGIONS.includes(row.region as string))) throw no('region', `must be one of ${REGIONS.join(', ')}, or null for a home in neither`);
    const region = row.region as string | null;
    if (region !== null && !inBelgium(rlat, rlon)) throw no('read_lat', `must be in Belgium, with read_lon, for a home in ${region}`);
    let ring: string | null = null;
    if (row.parcel_ring != null) {
      const r = ringOf(row.parcel_ring);
      if (!r) throw no('parcel_ring', `must be a closed ring of 4 to ${MAX_RING} [lat, lon] points in Belgium, enclosing an area`);
      ring = JSON.stringify(r.map(([la, lo]) => [Math.round(la * 1e7) / 1e7, Math.round(lo * 1e7) / 1e7]));
    }
    const m2 = row.parcel_m2;
    if (m2 != null && !(typeof m2 === 'number' && Number.isInteger(m2) && m2 > 0 && m2 <= 10_000_000)) throw no('parcel_m2', 'must be a whole number of square metres, or null');
    const [glat, glon] = [row.garden_lat ?? null, row.garden_lon ?? null];
    if (glat !== null || glon !== null) {
      if (!(typeof glat === 'number' && glat >= BELGIUM.south && glat <= BELGIUM.north)) throw no('garden_lat', 'must be a latitude in Belgium, with garden_lon, or both null');
      if (!(typeof glon === 'number' && glon >= BELGIUM.west && glon <= BELGIUM.east)) throw no('garden_lon', 'must be a longitude in Belgium, with garden_lat, or both null');
    }
    for (const f of ['noise_front', 'noise_garden']) {
      if (row[f] != null && !band(row[f])) throw no(f, 'must be a band as the noise map names it (Lden7074, Lden0040, Lden75), or null');
    }
    for (const f of ['flood_plot', 'flood_near']) {
      if (row[f] != null && ![0, 1, 2, 3].includes(row[f] as number)) throw no(f, 'must be a flood class 0, 1, 2 or 3, or null');
    }
    const capakey = textOr(row, 'parcel_capakey', 40, no);
    if (capakey !== null && !/^[0-9A-Z/_-]+$/.test(capakey)) throw no('parcel_capakey', 'must be a CaPaKey such as 12345A0001/00A000');
    if (row.noise_garden != null && glat === null) throw no('noise_garden', 'must be null without a garden point');
    // Nothing arrives as read where nothing can have been: the table holds the same rules.
    const held = (fields: string[]) => fields.find((f) => row[f] != null);
    const unasked = region === null ? held(FACTS) : row.precision !== 'exact' ? held(FACTS) : region === 'be-bru' ? held(FLEMISH) : undefined;
    if (unasked) {
      throw no(unasked, region === null ? 'must be null for a home outside Flanders and Brussels: no map covers it'
        : row.precision !== 'exact' ? 'must be null when the location is not exact: nothing is read at the point'
          : 'must be null in Brussels: the Flemish cadastre and flood map stop at its border');
    }
    return {
      property_id: id, looked_up_at: at, read_lat: rlat, read_lon: rlon, region, precision: row.precision, parcel_capakey: capakey, parcel_ring: ring,
      parcel_m2: (m2 as number | null | undefined) ?? null, parcel_source: textOr(row, 'parcel_source', 300, no),
      garden_lat: glat as number | null, garden_lon: glon as number | null,
      noise_front: (row.noise_front as string | null | undefined) ?? null, noise_garden: (row.noise_garden as string | null | undefined) ?? null,
      noise_source: textOr(row, 'noise_source', 300, no),
      flood_plot: (row.flood_plot as number | null | undefined) ?? null, flood_near: (row.flood_near as number | null | undefined) ?? null,
      flood_source: textOr(row, 'flood_source', 300, no), error: textOr(row, 'error', 1000, no),
    };
  });
}

export const WITHIN_M = 5;   // two points this close are one point: a portal's rounding, not a move

/** SQL for "these two points are within 5 m of each other" (1, 0, or NULL when a point is
 *  missing), each argument a SQL expression. On the flat projection the run uses over a plot:
 *  a degree of latitude is 110 574 m, of longitude 111 320 m × cos(latitude). SQLite is not
 *  promised trigonometry everywhere it runs, so the cosine is its series round 50.5° N, right to
 *  a millionth over Belgium. */
export function within(lat1: string, lon1: string, lat2: string, lon2: string): string {
  return `(${metres2(lat1, lon1, lat2, lon2)} <= ${WITHIN_M * WITHIN_M})`;
}

/** SQL for the square of the metres between two points, on the same projection: for comparing
 *  and ordering distances. */
function metres2(lat1: string, lon1: string, lat2: string, lon2: string): string {
  const d = `(((${lat1}) - 50.5) * 0.017453292519943295)`;
  const k = `(111320 * (0.636078220277764 - 0.77162458338772 * ${d} - 0.318039110138882 * ${d} * ${d}))`;
  const [north, east] = [`(((${lat1}) - (${lat2})) * 110574)`, `(((${lon1}) - (${lon2})) * ${k})`];
  return `(${north} * ${north} + ${east} * ${east})`;
}

/** The statement that stores one place. A row replaces the stored one only when it is not
 *  older; and a look that failed never replaces a complete row of the same kind, read at the same
 *  point with the same precision: the services being down today takes away nothing that was
 *  read before. A row of another precision is not of the same kind. A `street` row is complete
 *  and holds nothing; when the home gains a number and its first exact look fails in part, that
 *  look is stored, with what it did read and its error, or it would be thrown away and asked
 *  again on every run. */
export function placeStatement(db: D1Database, p: PlaceRow): D1PreparedStatement {
  const cols = FIELDS;
  return db.prepare(
    `INSERT INTO place (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
     ON CONFLICT(property_id) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}
     WHERE excluded.looked_up_at >= place.looked_up_at
       AND NOT (excluded.error IS NOT NULL AND place.error IS NULL AND place.precision = excluded.precision
                AND ${within('place.read_lat', 'place.read_lon', 'excluded.read_lat', 'excluded.read_lon')})`,
  ).bind(...cols.map((c) => p[c as keyof PlaceRow]));
}

/** A home merged into another. Its place moves to the kept home only when that home has none
 *  and stands within 5 m of the point the place was read at; otherwise it is dropped, and the
 *  next run looks the kept home up where it stands. Never the plot of one point beside the dot
 *  of another. */
export function placeMerge(db: D1Database, from: string, into: string): D1PreparedStatement[] {
  return [
    db.prepare(`UPDATE place SET property_id = ?1 WHERE property_id = ?2 AND ${placeMoves('?1')}`).bind(into, from),
    db.prepare(`DELETE FROM place WHERE property_id = ?`).bind(from),
  ];
}

/** When the place of a home that goes into `into` moves with it, as SQL over that place row
 *  (`place`): `into` has none, and stands within 5 m of where it was read. `into` is SQL: a
 *  parameter or a column. A join writes down that it moved, so taking the join apart gives it
 *  back (joins.ts). */
export function placeMoves(into: string): string {
  return `NOT EXISTS (SELECT 1 FROM place kept WHERE kept.property_id = ${into})
    AND EXISTS (SELECT 1 FROM properties h WHERE h.id = ${into} AND ${within('h.lat', 'h.lon', 'place.read_lat', 'place.read_lon')})`;
}

export const PLACE_PAGE = 500;

/** For the run: every home it may look up (not merged away, not gone, with coordinates), what it
 *  needs to decide how (its type and whether it has a house number), and what its place says
 *  of the last look: when, the point it was read at, its precision and its error. All null for a home never looked up. */
export async function statePlaces(env: Env, after: string): Promise<{ rows: Json[]; next: string | null }> {
  const res = await env.DB.prepare(
    `SELECT p.id AS property_id, p.lat, p.lon, p.type, (p.number IS NOT NULL AND trim(p.number, ${BLANKS}) <> '') AS has_number,
            pl.looked_up_at, pl.error, pl.read_lat, pl.read_lon, pl.precision
     FROM properties p LEFT JOIN place pl ON pl.property_id = p.id
     WHERE p.id > ? AND p.merged_into IS NULL AND p.lat IS NOT NULL AND p.lon IS NOT NULL AND p.status <> 'gone'
     ORDER BY p.id LIMIT ${PLACE_PAGE + 1}`,
  ).bind(after).all<Json>();
  const full = res.results.length > PLACE_PAGE;
  const rows = full ? res.results.slice(0, PLACE_PAGE) : res.results;
  return {
    rows: rows.map((r) => ({
      property_id: r.property_id, lat: r.lat, lon: r.lon, type: r.type ?? null, has_number: r.has_number === 1,
      looked_up_at: r.looked_up_at ?? null, error: r.error ?? null, read_lat: r.read_lat ?? null, read_lon: r.read_lon ?? null, precision: r.precision ?? null,
    })),
    next: full ? String(rows[rows.length - 1]!.property_id) : null,
  };
}

// ---------------------------------------------------------------- reading a place for the pages

export type Band = [number, number | null];

/** Road noise as it was read. `front` and `garden` null: the map has no band at that point,
 *  which on Flanders' maps is "under 55 dB or not mapped". `garden` undefined: the home has no
 *  garden point. */
export interface Noise { front: Band | null; garden: Band | null | undefined }

/** A home's garden point, or null: its row holds none, or the home is an apartment (`home_type`,
 *  the home's own type, which placeOf and othersOf read beside its place). The point is made
 *  from the plot's shape, and the yard behind a block is not a flat's garden: the tool makes none
 *  for an apartment, and a row read while the home was called a house keeps its garden point in
 *  the table and shows none of it. No page says anything of a garden but through this. */
function gardenOf(row: Json): [number, number] | null {
  return row.home_type !== 'apartment' && inBelgium(row.garden_lat, row.garden_lon) ? [row.garden_lat as number, row.garden_lon as number] : null;
}

/** The one rule for whether road noise was read, used by everything that says a noise: the
 *  figure, the opened map's legend and labels, a tapped home's card and the comparison. Null
 *  unless the point was exact, a region's map covers it and the run named the map it read,
 *  which it does only when every point it asked about answered. A null band is a reading only
 *  inside what this returns; anywhere else it is "not read". */
export function noiseRead(row: Json): Noise | null {
  if (row.precision !== 'exact' || !REGIONS.includes(row.region as string)) return null;
  if (typeof row.noise_source !== 'string' || row.noise_source === '') return null;
  return { front: band(row.noise_front), garden: gardenOf(row) ? band(row.noise_garden) : undefined };
}

/** A place as the pages draw it: every fact checked again on the way out, so a figure that
 *  cannot be true is not drawn. What was not read is null and stays apart from what was read
 *  and found nothing: `noise` null is not read (noiseRead), `plot` and `near` null are not read
 *  and 0 is read and dry. `region` null is a home no noise or flood map covers. */
export interface Readings {
  at: number;
  precision: string;
  adStreet: boolean | null;
  region: string | null;
  ring: Array<[number, number]> | null;
  m2: number | null;
  noise: Noise | null;
  gardenAt: [number, number] | null;
  plot: number | null;
  near: number | null;
  floodSource: string | null;
  error: string | null;
}

const flood = (v: unknown): number | null => (typeof v === 'number' && [0, 1, 2, 3].includes(v) ? v : null);

export function readings(row: Json | null | undefined): Readings | null {
  if (!row) return null;
  let ring: Array<[number, number]> | null = null;
  try {
    ring = typeof row.parcel_ring === 'string' ? ringOf(JSON.parse(row.parcel_ring)) : null;
  } catch {
    ring = null;
  }
  const region = REGIONS.includes(row.region as string) ? (row.region as string) : null;
  const precision = PRECISION.includes(String(row.precision)) ? String(row.precision) : 'none';
  const streets: unknown[] = row.ad_streets ? JSON.parse(String(row.ad_streets)) : [];
  // Flood is read at an exact point in Flanders and nowhere else, whatever a row says.
  const flooded = region === 'be-vl' && precision === 'exact';
  return {
    at: Number(row.looked_up_at),
    precision,
    adStreet: streets.length ? streets.some(streetOf) : null,
    region,
    ring,
    m2: typeof row.parcel_m2 === 'number' && row.parcel_m2 > 0 ? row.parcel_m2 : null,
    noise: noiseRead(row),
    gardenAt: gardenOf(row),
    plot: flooded ? flood(row.flood_plot) : null,
    near: flooded ? flood(row.flood_near) : null,
    floodSource: typeof row.flood_source === 'string' ? row.flood_source : null,
    error: typeof row.error === 'string' ? row.error : null,
  };
}

/** "The home stands where its place was read", as SQL over `p` (the home) and `pl` (its place):
 *  within 5 m, by the one ruler. NULL, which is no, for a home with no coordinates now. And a
 *  place read at the point of a house number (`exact`) is only ever a home's with a number: one
 *  that has none now (a join taken apart gave it back) shows nothing read at another's door. */
const whereRead = (): string => `${within('p.lat', 'p.lon', 'pl.read_lat', 'pl.read_lon')}
  AND (pl.precision IS NOT 'exact' OR (p.number IS NOT NULL AND trim(p.number, ${BLANKS}) <> ''))`;   // a function: BLANKS is store.ts's, read at call time

// A home can keep a street its current ads omit. Only an inexact place needs their words.
const AD_STREETS = `CASE WHEN pl.precision <> 'exact' THEN
  (SELECT json_group_array(json_extract(l.data, '$.street')) FROM listings l WHERE l.property_id = p.id AND l.gone = 0)
  END AS ad_streets`;

/** A home's place, for a page. A reading belongs to the point it was read at: when a later
 *  listing has moved the home more than 5 m from there, or left it without coordinates, the
 *  stored row is another point's and is not given. Every page then says "not read yet", until
 *  the lookup tool has been where the home stands now. The home's type comes with the row: an
 *  apartment has no garden point (gardenOf). One read, of the home and its place together, so a
 *  page can ask for it beside its other reads. */
export async function placeOf(env: Env, id: string): Promise<Readings | null> {
  return readings(await env.DB.prepare(
    `SELECT pl.*, p.type AS home_type, ${AD_STREETS} FROM place pl JOIN properties p ON p.id = pl.property_id WHERE pl.property_id = ? AND ${whereRead()}`,
  ).bind(id).first<Json>());
}

/** His other homes, for the wider view: the shortlist and the homes judged worth a look, with
 *  where they are, their price, the judge's word and their place. */
export interface Other { id: string; street: string | null; number: string | null; box: string | null; postcode: string | null; lat: number; lon: number; price: number | null; tier: string | null; photo: string | null; place: Readings | null;
  /** Its building, as a list folds the homes at one street and number (lib/fold.ts): null without a full address. */
  building: string | null; type: string | null }
/** The ones drawn, nearest first, and how many there are in all: when that is more, the page says so. */
export interface Others { homes: Other[]; total: number }
export const NO_OTHERS: Others = { homes: [], total: 0 };
export const OTHERS_DRAWN = 40;

/** The homes still the hunt's to look at round the home `id`: on its shortlist or judged for it
 *  an opportunity or a maybe, in Belgium, not gone, not merged away, and not turned away in it
 *  (the rule every list uses: store.ts). The nearest to the home first; no more than forty are
 *  drawn, and the count of all of them comes back with them, so a cut is never silent. Each
 *  with its place only while it stands where that was read, as placeOf gives it. */
export async function othersOf(env: Env, hunt: string, id: string): Promise<Others> {
  const h = huntSql(hunt);
  const res = await env.DB.prepare(
    `SELECT p.id, p.street, p.number, p.box, p.postcode, p.lat, p.lon, ${PAY('p')} AS price, p.main_photo AS photo, p.type AS home_type, ${BUILDING('p')} AS fold_key, v.tier, COUNT(*) OVER () AS total, pl.*, ${AD_STREETS}
     FROM properties h JOIN properties p ON p.id <> h.id
       LEFT JOIN verdicts v ON v.property_id = p.id AND v.hunt_id = ${h} AND v.current = 1
       LEFT JOIN place pl ON pl.property_id = p.id AND ${whereRead()}
     WHERE h.id = ? AND p.merged_into IS NULL AND p.status <> 'gone'
       AND p.lat BETWEEN ${BELGIUM.south} AND ${BELGIUM.north} AND p.lon BETWEEN ${BELGIUM.west} AND ${BELGIUM.east}
       AND (p.id IN ${shortlistOf(h)} OR v.tier IN ('opportunity', 'maybe'))
       AND ${notTurnedAway(h)}
     ORDER BY ${metres2('h.lat', 'h.lon', 'p.lat', 'p.lon')}, p.id LIMIT ${OTHERS_DRAWN}`,
  ).bind(id).all<Json>();
  const homes = res.results.filter((r) => inBelgium(r.lat, r.lon)).map((r) => ({
    id: String(r.id), street: r.street as string | null, number: r.number as string | null, box: r.box as string | null,
    postcode: r.postcode as string | null, lat: r.lat as number, lon: r.lon as number,
    price: typeof r.price === 'number' ? r.price : null, tier: (r.tier as string | null) ?? null,
    photo: typeof r.photo === 'string' && /^https:\/\//.test(r.photo) ? r.photo : null,
    place: r.property_id ? readings(r) : null,
    building: typeof r.fold_key === 'string' && r.fold_key.endsWith('|') ? r.fold_key : null, type: typeof r.home_type === 'string' ? r.home_type : null,
  }));
  return { homes, total: Math.max(homes.length, Number(res.results[0]?.total ?? 0)) };
}

/** "The 40 nearest of 45 other homes are drawn." when not all of them are; else nothing. */
export const nearestWords = (o: Others): string => (o.total > o.homes.length ? `The ${o.homes.length} nearest of ${o.total} other homes are drawn.` : '');

// ---------------------------------------------------------------- words

/** VMM's three classes, its own colours, and how they are said. */
export const FLOOD: Record<number, [string, string]> = {
  1: ['#8abcf9', 'a small chance, with climate change'],
  2: ['#2b76e3', 'a small chance'],
  3: ['#00458a', 'a medium chance'],
};
/** The Flemish noise map's own five bands from 55 dB. */
export const NOISE_BANDS: Array<[number, string]> = [[55, '#FFF173'], [60, '#FFBF00'], [65, '#FF7700'], [70, '#E60000'], [75, '#A80000']];
/** Brussels' noise map's own eight bands, as its legend draws them (GetLegendGraphic of
 *  noise_road_lden_16): [words, colour, light text on it]. Blue,
 *  purple and grey are its three loudest. */
export const NOISE_BANDS_BXL: Array<[string, string, boolean]> = [
  ['<45', '#92CC66', false], ['45–50', '#E5FF51', false], ['50–55', '#F2DE00', false], ['55–60', '#EDA137', false],
  ['60–65', '#DD3E36', true], ['65–70', '#4E7CB5', true], ['70–75', '#AD659B', true], ['>75', '#7D7D7D', true],
];

/** "70–74 dB", "40 dB or less", "75 dB or more". */
export function dbWords(b: [number, number | null]): string {
  if (b[0] === 0 && b[1] !== null) return `${b[1]} dB or less`;
  if (b[1] === null) return `${b[0]} dB or more`;
  return `${b[0]}–${b[1]} dB`;
}

/** Where a band sits on a 40 to 80 dB line. */
export const dbMid = (b: [number, number | null]): number => (b[0] === 0 ? 42 : b[1] === null ? b[0] + 2.5 : (b[0] + b[1] + 1) / 2);

/** Distances as the figure says them: "570 m" under a kilometre, to ten metres; "1,5 km" above. */
export function kmw(k: number): string {
  return k < 1 ? `${Math.round((k * 1000) / 10) * 10} m` : `${k.toFixed(1).replace('.', ',')} km`;
}

/** What a point with no band means. Flanders' maps begin at 55 dB, so no contour is "under 55 dB
 *  or not mapped" and the map does not say which; Brussels' map runs from 0 dB and has points with
 *  no value at all, so there it is only that. */
export const noBand = (region: string | null): string => (region === 'be-bru' ? 'no value on the map' : 'under 55 dB or not mapped');

/** The rain line: the worst class wins, and each part is said only when it was read. A plot or
 *  a street that was not read is said to be not read, never to be dry.
 *  [square colour or null for a dashed empty square, sentence, faint]. */
export function rainWords(r: Readings | null): [string | null, string, boolean] {
  if (!r) return [null, 'Rain: not read yet.', true];
  if (r.region === null) return [null, 'Rain: no flood map covers this place.', true];
  if (r.region === 'be-bru') return [null, 'Rain: no flood map for Brussels here.', true];
  if (r.precision !== 'exact') return [null, 'Rain: not read.', true];
  const { plot, near } = r;
  if (plot === null && near === null) return [null, r.error ? 'Rain: not read yet.' : 'Rain: not read.', true];
  if (plot) return [FLOOD[plot]![0], `Rain: part of the plot is flood-prone, ${FLOOD[plot]![1]}${near === null ? '; the street was not read' : ''}.`, false];
  if (near) return [FLOOD[near]![0], `Rain: the street floods, ${FLOOD[near]![1]}; ${plot === 0 ? 'the plot does not' : 'the plot was not read'}.`, false];
  if (plot === 0 && near === 0) return [null, 'Rain: not flood-prone, here or in the street.', false];
  return [null, plot === 0 ? 'Rain: the plot is not flood-prone; the street was not read.' : 'Rain: the street is not flood-prone; the plot was not read.', false];
}

/** The same in a few words, for the opened map's legend and a tapped home's card, of a home in
 *  Flanders placed exactly: where it floods, and which part was not read. */
export function rainShort(r: Readings): string {
  const { plot, near } = r;
  if (plot === null && near === null) return 'Not read';
  if (plot) return near === null ? 'Part of the plot; the street not read' : 'Part of the plot';
  if (near) return plot === 0 ? 'The street, not the plot' : 'The street; the plot not read';
  if (plot === 0 && near === 0) return 'Not here';
  return plot === 0 ? 'Not on the plot; the street not read' : 'Not in the street; the plot not read';
}

// ---------------------------------------------------------------- a map at one scale

// The arithmetic of a map is the kit's, which the server and the page's script share (map/place-kit.ts).
const KIT = placeKit();
/** A point's pixel at zoom z in the world of 256 px tiles. */
export const worldPx = KIT.worldPx;
/** Metres on the ground per CSS pixel of a 256 px tile at zoom z, at a latitude. */
export const metresPerPixel = KIT.metresPerPixel;
/** The scale bar: the longest round length that fits in `maxPx`, its length in pixels and words. */
export const scaleBar = KIT.scaleBar;
