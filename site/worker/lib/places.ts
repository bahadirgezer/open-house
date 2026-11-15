// Town names for every postcode of Flanders and Brussels (lib/town-names.ts), so a row reads "2801 Heffen".
// A postcode not listed there is shown as its number.
//
// This is also the table of the postcodes the watcher can search. Every portal is searched by
// town, so a postcode whose town it does not know brings nothing: only the ones listed here can
// be added to a search, and the map hatches every other area. Widening this table widens both.

import type { Station } from '../numbers.ts';
import { cleanName } from '../names.ts';
import { TOWN_AT } from '../map/towns.ts';
import { CITIES, PUBLIC, type City, type From } from './cities.ts';
import { CITY_POSTCODES, TOWN_NAMES } from './town-names.ts';

export { CITIES, PUBLIC, type City, type From };

const TOWNS: Record<string, string> = TOWN_NAMES;

export function townOf(postcode: string): string | undefined {
  return TOWNS[postcode];
}

/** Every postcode with a name, for the search's "Add a postcode or town". */
export const PLACES: Array<[string, string]> = Object.entries(TOWNS);

/** Whether the watcher can search a postcode: it knows its town. */
export function searchable(postcode: string): boolean {
  return Object.hasOwn(TOWNS, postcode);
}

/** Why a postcode cannot join a search. */
export const NOT_SEARCHED = (pc: string) => `${pc} can’t be searched yet.`;

/** The postcodes of `next` that may not join a search whose version in force holds `inForce`:
 *  any the watcher cannot search, unless it is in force already (it stays). */
export function unsearchable(next: string[], inForce: string[]): string[] {
  return next.filter((pc) => !searchable(pc) && !inForce.includes(pc));
}

/** The cities the site names in English, by the Dutch name someone may type. */
const DUTCH: Record<string, string> = { gent: 'ghent', antwerpen: 'antwerp', brugge: 'bruges', brussel: 'brussels', oostende: 'ostend' };

/** What was typed to add a place: a postcode of four digits, or a town's name (any case, and
 *  the "2800 Mechelen" a suggestion list offers). Answers its postcodes; none when it is neither. */
export function placesFor(typed: string): string[] {
  const q = typed.trim();
  const pc = /^([1-9]\d{3})\b/.exec(q)?.[1];
  if (pc) return [pc];
  const typedName = q.toLowerCase(), name = DUTCH[typedName] ?? typedName;
  return name ? PLACES.filter(([, town]) => town.toLowerCase() === name).map(([code]) => code) : [];
}

// ---------------------------------------------------------------- where a home is, in km

/** Kilometres between two points in a straight line (haversine). */
export function km(a: [number, number], b: [number, number]): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const NEAR_KM = 100;

/** A station as the site's words name it: the hunt's own name, with "station"
 *  after a town's bare name, so that "2,5 km from Mechelen station" never reads as from the town.
 *  "Brussels-Central" names a station already. */
export const stationName = (name: string): string => (/^\p{L}+$/u.test(name) ? `${name} station` : name);

/** The nearest of a hunt's stations to a home, named as the site names it, and its straight-line km. */
export interface Nearest { name: string; at: [number, number]; km: number }

const point = (lat: unknown, lon: unknown): [number, number] | null => {
  const la = typeof lat === 'number' ? lat : Number.NaN;
  const lo = typeof lon === 'number' ? lon : Number.NaN;
  return !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 ? null : [la, lo];
};

/** The nearest of `stations` (the page's hunt's) and its straight-line km, as the judge measures it;
 *  null without coordinates, or for a hunt with no stations. */
export function nearestStation(lat: unknown, lon: unknown, stations: readonly Station[]): Nearest | null {
  const at = point(lat, lon);
  const all = stations.map((s) => ({ s, p: point(s.lat, s.lon) })).filter((x): x is { s: Station; p: [number, number] } => x.p !== null);
  if (!at || !all.length) return null;
  return all.map(({ s, p }) => ({ name: stationName(s.name), at: p, km: km(at, p) })).reduce((best, s) => (s.km < best.km ? s : best));
}

/** The nearest city and the straight-line km to its centre, and the nearest of `stations` (the page's
 *  hunt's): the station one would ride to, or null for a hunt with none. Null without coordinates. */
export function distances(lat: unknown, lon: unknown, stations: readonly Station[]): { city: City; centre: number; station: Nearest | null } | null {
  const at = point(lat, lon);
  if (!at) return null;
  const near = CITIES.reduce((best, c) => (km(at, c.centreAt) < km(at, best.centreAt) ? c : best));
  const centre = km(at, near.centreAt);
  // Further than this from every city, the coordinates are wrong or the home is not one the site
  // is for: no distance is better than a false one.
  if (centre > NEAR_KM) return null;
  return { city: near, centre, station: nearestStation(at[0], at[1], stations) };
}

// The municipalities whose postcodes count as one town when there are too few homes in one
// postcode to compare a price with. A postcode not listed is a town of its own.
const MUNICIPALITY: Record<string, string> = Object.fromEntries(
  Object.entries(CITY_POSTCODES).flatMap(([city, codes]) => codes.map((pc) => [pc, city])));

/** The town a postcode belongs to, for comparing prices: "Mechelen" for 2801. */
export function municipalityOf(postcode: string): string {
  return MUNICIPALITY[postcode] ?? townOf(postcode) ?? postcode;
}

/** Every postcode of the town a postcode belongs to; just the postcode when it is a town of its own. */
export function postcodesOf(postcode: string): string[] {
  const town = MUNICIPALITY[postcode];
  return town ? Object.keys(MUNICIPALITY).filter((pc) => MUNICIPALITY[pc] === town) : [postcode];
}

/** The postcodes of a town of several: Mechelen's own, or the Brussels-Capital Region's. */
export function townPostcodes(town: string): string[] {
  return Object.keys(MUNICIPALITY).filter((pc) => MUNICIPALITY[pc] === town);
}

/** Where a home is, in one tap: each city proper (its own postcodes, as MUNICIPALITY counts
 *  them: Mechelen's, or the Brussels-Capital Region's), and around it, every other postcode nearer
 *  that city's centre (CITIES), as a whole, by where its homes are (store.ts PLACE). */
export interface WhereGroup { key: string; label: string; city: City; around: boolean }
export const WHERE_GROUPS: WhereGroup[] = CITIES.flatMap((city) => [
  { key: city.name.toLowerCase(), label: city.name, city, around: false },
  { key: `around_${city.name.toLowerCase()}`, label: `Around ${city.name}`, city, around: true },
]);

// ---------------------------------------------------------------- a hunt's places

/** One location of a place. A public one has `from` and its `key` in PUBLIC, with PUBLIC's name and
 *  coordinates; a pinned one has neither, and a name of its own or none. */
export interface Point { name: string | null; lat: number; lon: number; from?: From; key?: string }
/** One of a hunt's places, as `hunts.places` keeps it, the list in its order of importance. */
export interface Place {
  id: string;              // 'pl_' and 6 to 8 lowercase letters: 'pl_station', 'pl_centre', or 8 at random
  name: string;            // 1 to 20 characters, cleanName's rule
  limitKm: number | null;  // a whole number of tenths, 0,5 to 50
  added: number;           // 1 + the largest of the hunt's when added; the order the judges read
  points: Point[];         // 1 to 8; the nearest counts
  movedIn?: number;        // the places_version of its latest move
  was?: Point[];           // the points the judges last read, until a run has read the move: the owner's alone
}

export const MOST_PLACES = 8, MOST_POINTS = 8, NAME_MAX = 20;

const PUBLIC_BY_KEY = new Map(PUBLIC.map((p) => [p.key, p]));
/** A public location by its key in PUBLIC: as a Save takes one, its name, coordinates and `from` the list's. */
export const publicPoint = (key: string): (Point & { from: From; key: string }) | undefined => PUBLIC_BY_KEY.get(key);
const CENTRES = PUBLIC.filter((p) => p.from === 'centre');

const PLACE_ID = /^pl_[a-z]{6,8}$/;
const wholeTenths = (x: number) => Math.abs(x * 10 - Math.round(x * 10)) < 1e-9;
/** A pinned location is in Belgium's box, as a Save takes one. */
export const inBelgium = (lat: number, lon: number): boolean => lat >= 49.4 && lat <= 51.6 && lon >= 2.5 && lon <= 6.5;
/** A location's own name: the run's station rule, 1 to 40 characters and no control character. */
export const pointName = (n: unknown): n is string | null =>
  n === null || (typeof n === 'string' && [...n].length >= 1 && [...n].length <= 40 && !/\p{Cc}/u.test(n));

/** A stored location, or null when it breaks a rule. One whose key the list has is public, with the list's
 *  `from`; any other is pinned and must be in Belgium. */
function pointIn(x: unknown): Point | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Record<string, unknown>;
  const name = p.name ?? null;
  if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !pointName(name)) return null;
  const pub = typeof p.key === 'string' ? PUBLIC_BY_KEY.get(p.key) : undefined;
  if (pub) return { name, lat: p.lat, lon: p.lon, from: pub.from, key: pub.key };
  return inBelgium(p.lat, p.lon) ? { name, lat: p.lat, lon: p.lon } : null;
}

function pointsIn(x: unknown): Point[] | null {
  if (!Array.isArray(x) || x.length < 1 || x.length > MOST_POINTS) return null;
  const points = x.map(pointIn);
  return points.every((p): p is Point => p !== null) ? points : null;
}

/** A stored place, or null when it breaks a rule of a Save's. */
function placeIn(x: unknown, keepWas: boolean): Place | null {
  if (!x || typeof x !== 'object') return null;
  const p = x as Record<string, unknown>;
  if (typeof p.id !== 'string' || !PLACE_ID.test(p.id) || typeof p.name !== 'string') return null;
  const clean = cleanName(p.name, NAME_MAX);
  if ('refused' in clean || clean.name !== p.name) return null;
  const limit = p.limitKm;
  if (limit !== null && (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0.5 || limit > 50 || !wholeTenths(limit))) return null;
  if (typeof p.added !== 'number' || !Number.isInteger(p.added) || p.added < 1) return null;
  const points = pointsIn(p.points);
  if (!points) return null;
  const place: Place = { id: p.id, name: p.name, limitKm: limit, added: p.added, points };
  if (p.movedIn !== undefined) {
    if (typeof p.movedIn !== 'number' || !Number.isInteger(p.movedIn) || p.movedIn < 0) return null;
    place.movedIn = p.movedIn;
  }
  const was = keepWas && p.was !== undefined ? pointsIn(p.was) : null;
  if (was) place.was = was;
  return place;
}

/** A hunt's places as `hunts.places` keeps them, in their order of importance: `was` only when asked for
 *  (the search page for the site administrator and Save), and never a place that breaks a rule, a ninth, or a second of
 *  one id or of one name, ignoring case. Anything but a list is none. */
export function placesIn(json: string | null, keep?: 'was'): Place[] {
  let list: unknown;
  try {
    list = json === null ? [] : JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const out: Place[] = [];
  for (const x of list) {
    const p = placeIn(x, keep === 'was');
    if (!p || out.length >= MOST_PLACES || out.some((q) => q.id === p.id || q.name.toLowerCase() === p.name.toLowerCase())) continue;
    out.push(p);
  }
  return out;
}

/** A place as contract 2 sends it (kind=hunts numbers.places): `{id, name, limit_km, added, points}`, its
 *  locations as kept. `movedIn` and `was` stay on the site. */
export interface WirePlace { id: string; name: string; limit_km: number | null; added: number; points: Point[] }
export const wireOf = (p: Place): WirePlace => ({ id: p.id, name: p.name, limit_km: p.limitKm, added: p.added, points: p.points });

/** The places in the order they were added: the order the judges read them in. */
export const byAdded = (places: Place[]): Place[] => [...places].sort((a, b) => a.added - b.added);

/** The city centres of the public list, each "lat,lon" as fromBefore compares them (lib/counts.ts writes them again). */
export const centreSpots = (): string[] => CENTRES.map((p) => `${p.lat},${p.lon}`);

/** Which of the two places of a hunt from before places these locations could be, by what they are: all public stations, or city
 *  centres of PUBLIC, each once and at its coordinates. Null for any others. */
export function olderKind(points: Point[]): 'pl_station' | 'pl_centre' | null {
  if (!points.length) return null;
  if (points.every((p) => p.from === 'station')) return 'pl_station';
  const known = centreSpots(), got = points.map((p) => `${p.lat},${p.lon}`);
  return new Set(got).size === got.length && got.every((x) => known.includes(x)) ? 'pl_centre' : null;
}

/** What the two places of a hunt from before places are called as they are made, whoever has the hunt. */
export const OLDER_NAMES = { pl_station: 'Station', pl_centre: 'Centre' } as const;

/** Whether the hunt is one from before places, so its judges read the older input, the one their verdicts stand on: exactly
 *  the two places that were made of it then, 'pl_station' and 'pl_centre', by `added`, the first all stations, the second
 *  city centres of PUBLIC, each once and at its coordinates, in any order. A place made since has an id by lot
 *  (newPlaceId), unless one of the two is there and it takes the other's (numbers.ts cleanPlaces), so no new hunt is one.
 *  Names, keys, limits and the order of importance don't matter.
 *  house/hunt_places.py from_before is the same rule, and tests/fixtures/places.json holds the two to it. */
export function fromBefore(places: Place[]): boolean {
  const [first, second, ...rest] = byAdded(places);
  return first?.id === 'pl_station' && second?.id === 'pl_centre' && !rest.length && olderKind(first.points) === first.id && olderKind(second.points) === second.id;
}

/** Of a hunt from before places, the place of stations the judges read first (byAdded's first): its stations and its limit are the
 *  owner's rows' ride mark and Compare's "To the centre". Null for any other hunt. */
export function stationsPlace(places: Place[]): Place | null {
  return fromBefore(places) ? byAdded(places)[0]! : null;
}
/** Its stations as the ride reads them (distances): a name, as PUBLIC writes it, and where. */
export const stationsOfPlace = (p: Place): Array<{ name: string; lat: number; lon: number }> =>
  p.points.map((q) => ({ name: q.name ?? '', lat: q.lat, lon: q.lon }));
/** The stations a row's ride measures to: Station's of a hunt from before places, none of any other (as a hunt with no stations). */
export const rideStations = (places: Place[]): Array<{ name: string; lat: number; lon: number }> => {
  const s = stationsPlace(places);
  return s ? stationsOfPlace(s) : [];
};
/** The line of a ride mark, in km, where no limit gives it: as a new hunt's own ride starts. */
export const RIDE_KM = 5;
/** The limit a row's ride mark is drawn against: Station's, of a hunt from before places; else RIDE_KM. */
export const rideLimit = (places: Place[]): number => stationsPlace(places)?.limitKm ?? RIDE_KM;

/** The judges' km in a straight line (house/judge.py _km): each coordinate in radians first, R = 6371.0. */
function judgesKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [lat1 * r, lon1 * r, lat2 * r, lon2 * r];
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
  return 2 * 6371.0 * Math.asin(Math.sqrt(h));
}

/** A home's km to a place: to the nearest of its locations, and which; a tie goes to the one listed first. */
export function kmTo(place: Place, lat: number, lon: number): { km: number; nearest: Point } {
  let best = { km: Number.POSITIVE_INFINITY, nearest: place.points[0] };
  for (const p of place.points) {
    const km = judgesKm(lat, lon, p.lat, p.lon);
    if (km < best.km) best = { km, nearest: p };
  }
  return best;
}

/** A location in words, as a home's distances name the nearest of a place's several: a station as the site names one
 *  ("Mechelen station", "Brussels-Central"), a centre by its city ("Mechelen’s Grote Markt", "Brussels’ Grand-Place"),
 *  and a pinned one by its own name, or none. */
export function pointWords(p: Point): string | null {
  if (p.from === 'station') return p.name === null ? null : stationName(p.name);
  if (p.from === 'centre' && p.name !== null) {
    const [city, square] = p.name.split(', ');
    return square ? `${city}${city!.endsWith('s') ? '’' : '’s'} ${square}` : p.name;
  }
  return p.name;
}

/** A row of "How far, in a straight line": the place's number in the hunt's order,
 *  its id and name, the judges' km from the home to its nearest location (null with no pin, or for a home beyond 100 km
 *  of every city's centre, as distances says no km there), its limit, whether the home is past it, and the nearest
 *  location's words for a place of several. */
export interface HowFarRow { n: number; id: string; name: string; km: number | null; limitKm: number | null; past: boolean; nearest: string | null }

/** A home's distance to each of the hunt's places, in their order of importance. */
export function howFar(places: Place[], lat: number | null, lon: number | null): HowFarRow[] {
  const placed = lat !== null && lon !== null && distances(lat, lon, []) !== null;
  return places.map((p, i) => {
    const to = placed ? kmTo(p, lat!, lon!) : null;
    return { n: i + 1, id: p.id, name: p.name, km: to ? to.km : null, limitKm: p.limitKm, past: to !== null && pastLimit(to.km, p.limitKm),
      nearest: to && p.points.length > 1 ? pointWords(to.nearest) : null };
  });
}

/** Whether a limit leaves a home out. A limit is whole tenths, so this is "the km the judges read,
 *  rounded to 0,1, is more than the limit": 3,04 km is within 3 km, 3,06 is not. */
export const pastLimit = (km: number, limitKm: number | null): boolean => limitKm !== null && km > limitKm + 0.05;

/** Whether a km of 10 or more, written whole, would read as the wrong side of a limit: 12,3 km is past a 12 km limit,
 *  and "12 km" isn't. There, and only there, it keeps its tenth. */
export const tenthsBy = (km: number, limitKm: number | null): boolean =>
  km >= 10 && limitKm !== null && (pastLimit(km, limitKm) ? Math.round(km) <= limitKm : Math.round(km) > limitKm);

/** The one SQL parameter for a hunt's places, under D1's 100: `[[edge, [[lat, lon], …]], …]`, one entry
 *  a place in the list's order, `edge` the limit plus 0,05 or null. The caller pushes it onto its
 *  statement's arguments and names it by its number, `?${args.length}`. */
export const placesArg = (places: Place[]): string =>
  JSON.stringify(places.map((p) => [p.limitKm === null ? null : p.limitKm + 0.05, p.points.map((q) => [q.lat, q.lon])]));

/** The judges' km from (`lat`, `lon`), SQL expressions, to place `k` of `arg` (placesArg's parameter),
 *  which has `count` locations: the nearest's. SQLite works each json_extract of a bound parameter out
 *  once, as a constant. One location is its formula alone: min() of one argument is SQLite's aggregate. */
export function kmSql(arg: string, k: number, count: number, lat: string, lon: string): string {
  const one = (j: number) => {
    const pLat = `json_extract(${arg}, '$[${k}][1][${j}][0]')`;
    const pLon = `json_extract(${arg}, '$[${k}][1][${j}][1]')`;
    return `(2 * 6371.0 * asin(sqrt(pow(sin((radians(${pLat}) - radians(${lat})) / 2), 2) + cos(radians(${lat})) * cos(radians(${pLat})) * pow(sin((radians(${pLon}) - radians(${lon})) / 2), 2))))`;
  };
  const each = Array.from({ length: count }, (_, j) => one(j));
  return each.length === 1 ? each[0] : `min(${each.join(', ')})`;
}

/** Whether a home is within place `k`'s limit, in SQL: true with no limit, and for a home with no pin,
 *  which a limit never leaves out. */
export const withinSql = (arg: string, k: number, count: number, lat: string, lon: string): string =>
  `(json_extract(${arg}, '$[${k}][0]') IS NULL OR ${lat} IS NULL OR ${lon} IS NULL OR ${kmSql(arg, k, count, lat, lon)} <= json_extract(${arg}, '$[${k}][0]'))`;

const grouped = (n: number): string => {
  const [whole, part] = String(n).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (part ? `.${part}` : '');
};

/** Use English punctuation for screen readers even when the display groups thousands
 *  with dots and uses a decimal comma. Round km as on screen (lib/draw.ts kmWords). */
export function spoken(n: number, unit: 'km' | 'euro' | 'homes' | 'count', tenths = false): string {
  if (unit === 'km') return `${grouped(n < 10 || tenths ? Math.round(n * 10) / 10 : Math.round(n))} km`;
  const whole = Math.round(n);
  if (unit === 'euro') return `€${grouped(whole)}`;
  if (unit === 'homes') return `${grouped(whole)} ${whole === 1 ? 'home' : 'homes'}`;
  return grouped(whole);
}

/** Whether a text names a place: its name as a word of its own, in any case. A hunt's guidance that doesn't
 *  is offered a line on it (pages/guidance.ts), and its page says so (map/search-kit.ts). */
export const mentions = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);

/** The line a new place's suggestion adds to a hunt's guidance, the place and the one next to it in
 *  the order, the earlier first: "School matters more than Station."; null when there is none to suggest: no such place,
 *  none to set it against, or guidance that names it already. What the Save asks before it opens the suggestion, and the
 *  suggestion's page itself. */
export function placeLine(guidance: string, places: readonly { id: string; name: string }[], id: string): string | null {
  const k = places.findIndex((p) => p.id === id);
  if (k < 0 || places.length < 2 || mentions(guidance, places[k]!.name)) return null;
  const [higher, lower] = k === 0 ? [places[0]!, places[1]!] : [places[k - 1]!, places[k]!];
  return `${higher.name} matters more than ${lower.name}.`;
}

// ---------------------------------------------------------------- the towns, as The search draws them

/** The city a postcode is around (CITIES): the nearest by where its town stands, its place in the site's order. */
export function cityAround(postcode: string): { key: string; name: string; at: number } {
  const t = TOWN_AT[postcode];
  const at = t ? CITIES.reduce((best, c, i) => (km(t.at, c.centreAt) < km(t.at, CITIES[best]!.centreAt) ? i : best), 0) : 0;
  const { name } = CITIES[at]!;
  return { key: name.toLowerCase(), name, at };
}

/** A postcode's outline as [lat, lon] pairs (map/towns.ts, simplified to about 100 m); none for one the site doesn't know. */
export const outlineOf = (postcode: string): number[][] => (TOWN_AT[postcode]?.ring ?? '').split(' ').filter(Boolean).map((x) => x.split(',').map(Number));

/** Where a spot of one's own is, in words, from the site's own outlines: "Heffen" for the point its name stands at, as one
 *  picked by its town is; else "A spot in Heffen". Said to the site administrator alone. */
export function spotWords(lat: number, lon: number): string {
  let town = '';
  for (const [pc, t] of Object.entries(TOWN_AT)) {
    if (Math.abs(t.at[0] - lat) < 1e-4 && Math.abs(t.at[1] - lon) < 1e-4) return TOWNS[pc] ?? pc;
    if (Math.abs(t.at[0] - lat) > 0.2 || Math.abs(t.at[1] - lon) > 0.3) continue;
    const ring = outlineOf(pc);
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [yi, xi] = ring[i] as [number, number], [yj, xj] = ring[j] as [number, number];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) town = TOWNS[pc] ?? pc;   // the last that holds it: 3742 lies wholly inside 3740
  }
  return town ? `A spot in ${town}` : 'A spot of yours';
}

/** What someone types to name a point of a place, without script: a station or a city's square of the site's list, a town or
 *  a postcode (the point its name stands at), or "51.03, 4.48"; as a draft names it, or null. */
export function pointTyped(typed: string): { key: string } | { lat: string; lon: string } | null {
  const q = typed.trim().toLowerCase();
  const pair = /^(\d{2}[.,]\d+)[,;\s]+(\d[.,]\d+)$/.exec(q);
  if (pair) return { lat: pair[1]!.replace(',', '.'), lon: pair[2]!.replace(',', '.') };
  const pub = PUBLIC.find((p) => p.name!.toLowerCase() === q.replace(/ station$/, ''));
  if (pub) return { key: pub.key };
  const at = TOWN_AT[placesFor(typed)[0] ?? '']?.at;
  return at ? { lat: String(at[0]), lon: String(at[1]) } : null;
}

/** A place's position in words, the first to the eighth: "School is first now." */
export const NTH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'] as const;

/** An English ordinal: "1st", "2nd", "3rd", "11th", "21st". */
export function ordinal(n: number): string {
  const tens = n % 100, unit = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? 'th' : unit === 1 ? 'st' : unit === 2 ? 'nd' : unit === 3 ? 'rd' : 'th'}`;
}

/** A new place's id: 'pl_' and 8 lowercase letters at random. */
export function newPlaceId(): string {
  return `pl_${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => String.fromCharCode(97 + (b % 26))).join('')}`;
}
