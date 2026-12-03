// The run reads each hunt's settings in kind=hunts. The owner sets them on House hunts and people
// (pages/hunts.ts) and the push threshold on Notifications. Only the owner sees these settings
// because they use the owner's plan or affect how the judge assesses homes.
//
// And The search's one Save, of what it asks and of its places together, with its Undo, and the
// homes its page counts.

import type { Env } from './env.ts';
import { buildOf, changed, keep, keptRead, ofHunt, versionOf, type Kept } from './lib/cache.ts';
import { placesOfHunt, type Here } from './people.ts';
import { byAdded, inBelgium, MOST_PLACES, MOST_POINTS, NAME_MAX, newPlaceId, ordinal, placesIn, pointName, publicPoint, fromBefore, OLDER_NAMES, olderKind, type Place, type Point } from './lib/places.ts';
import { limitWords } from './lib/draw.ts';
import { currentScope, Newer, Refused, rideNoSql, scopeVersions, tapped, writeScope, type Save, type Scope } from './store.ts';
import { countsFor, type SearchHome } from './lib/counts.ts';
import { cleanName } from './names.ts';

export interface Station { name: string; lat: number; lon: number }
/** A hunt's numbers; `alertFloor` its line, a final opportunity scoring this or more being pushed, and `pushShare` the
 *  share of its homes the site keeps it at (push-line.ts). */
export interface Numbers { stations: Station[]; rideKm: number; priceCentre: number; pricePerKm: number; share: number; alertFloor: number; pushShare: number }

/** The columns of `hunts` that hold them. */
export interface NumbersRow { stations: string; ride_km: number; price_centre: number; price_per_km: number; budget_share: number; alert_floor: number; push_share: number }

export const NUMBERS_COLUMNS = 'stations, ride_km, price_centre, price_per_km, budget_share, alert_floor, push_share';

export function numbersOf(row: NumbersRow): Numbers {
  const stations = JSON.parse(row.stations) as Station[];
  return {
    stations: stations.map((s) => ({ name: s.name, lat: s.lat, lon: s.lon })),
    rideKm: row.ride_km, priceCentre: row.price_centre, pricePerKm: row.price_per_km, share: row.budget_share, alertFloor: row.alert_floor, pushShare: row.push_share,
  };
}

/** A ride no limit holds: as far as anyone rides. */
const NO_RIDE_LIMIT = 1000;

/** The stations and ride limit contract 2 still sends beside a hunt's places, so
 *  a run from before places judges as it did. By `added`: for a hunt from before places, the first-added place's
 *  locations as the stations and its limit as the ride, or 1000 km for none; for any other places, none,
 *  so such a run skips the hunt as it skips one with no stations yet. */
export function legacyNumbers(places: Place[]): { stations: Station[]; ride_km: number } {
  if (!fromBefore(places)) return { stations: [], ride_km: NO_RIDE_LIMIT };
  const first = byAdded(places)[0]!;
  return { stations: first.points.map((p) => ({ name: p.name ?? '', lat: p.lat, lon: p.lon })), ride_km: first.limitKm ?? NO_RIDE_LIMIT };
}

export async function huntNumbers(env: Env, hunt: string): Promise<Numbers> {
  const row = await env.DB.prepare(`SELECT ${NUMBERS_COLUMNS} FROM hunts WHERE id = ?`).bind(hunt).first<NumbersRow>();
  if (!row) throw new Refused(400, `no hunt ${hunt}`);
  return numbersOf(row);
}

/** A hunt's places in a line: "School within 3 km, then Station within 4 km, then Centre", in their
 *  order of importance, or "none yet". */
export function placesWords(places: Place[]): string {
  return places.length ? places.map((p) => (p.limitKm === null ? p.name : `${p.name} within ${limitWords(p.limitKm)}`)).join(', then ') : 'none yet';
}

const SAY = {
  centre: 'The queue\'s centre is €50,000 to €5,000,000.',
  perKm: 'A kilometre weighs €1,000 to €1,000,000.',
  share: 'The share is 0 to 100%.',
};

/** What a thousands separator may be: a point, a comma, a space, a no-break space or a narrow one. */
const GROUP = '[ .,\\u00a0\\u202f]';
const GROUPED = new RegExp(`^\\d{1,3}(${GROUP})\\d{3}(?:\\1\\d{3})*$`);

/** Whole euros, with or without € and zero cents, thousands written 350.000, 350,000 or 350 000:
 *  one separator throughout, so 1.250,000 (thousands and a decimal both) is read as neither. */
const euros = (v: string): number => {
  const t = v.replace(/€/g, '').trim().replace(/[.,]00$/, '');
  if (/^\d+$/.test(t)) return Number(t);
  if (GROUPED.test(t)) return Number(t.replace(new RegExp(GROUP, 'g'), ''));
  return Number.NaN;
};

/** How the runs judge a hunt's homes, as House hunts and people saves it: the queue's middle price, a km's weight, and the
 *  hunt's share of each run, null for one that takes what the others leave. */
export interface QueueNumbers { priceCentre: number; pricePerKm: number; share: number | null }

/** The numbers a form says, or the first thing wrong with it, in words. */
export function cleanNumbers(form: URLSearchParams | FormData): QueueNumbers | string {
  const said = (key: string) => String(form.get(key) ?? '');
  const priceCentre = euros(said('price_centre'));
  if (!(priceCentre >= 50_000 && priceCentre <= 5_000_000)) return SAY.centre;
  const pricePerKm = euros(said('price_per_km'));
  if (!(pricePerKm >= 1_000 && pricePerKm <= 1_000_000)) return SAY.perKm;
  if (!form.has('share')) return { priceCentre, pricePerKm, share: null };
  const shareText = said('share').trim().replace(/\s*%$/, '');   // a % at the end, and nowhere else
  const share = /^\d+$/.test(shareText) ? Number(shareText) : Number.NaN;
  if (!(share >= 0 && share <= 100)) return SAY.share;
  return { priceCentre, pricePerKm, share };
}

/** Writes how `hunt`'s homes are judged, and its share, with what is left of 100 to `rest`, the owner's own hunt, or to
 *  none: in one batch. Each statement's WHERE adds the other hunts' shares up again (all but this one's and the rest's), so
 *  two saves at once cannot take the total past 100, and a refused share saves nothing, its numbers neither. The rest
 *  follows the share it was saved with. */
export async function saveNumbers(env: Env, hunt: string, n: QueueNumbers, rest: string | null = null): Promise<'saved' | string> {
  if (n.share === null) {
    await env.DB.batch([env.DB.prepare('UPDATE hunts SET price_centre = ?, price_per_km = ? WHERE id = ?').bind(n.priceCentre, n.pricePerKm, hunt), changed(env.DB, 'answers', hunt)]);
    return 'saved';
  }
  const left = rest === hunt ? null : rest;
  const writes = [env.DB.prepare(`UPDATE hunts SET price_centre = ?4, price_per_km = ?5, budget_share = ?1
    WHERE id = ?2 AND ?1 + (SELECT COALESCE(SUM(budget_share), 0) FROM hunts WHERE id <> ?2 AND id <> COALESCE(?3, '')) <= 100`).bind(n.share, hunt, left, n.priceCentre, n.pricePerKm)];
  if (left !== null) {
    writes.push(env.DB.prepare(`UPDATE hunts SET budget_share = 100 - (SELECT COALESCE(SUM(budget_share), 0) FROM hunts WHERE id <> ?1)
      WHERE id = ?1 AND (SELECT budget_share FROM hunts WHERE id = ?2) = ?3 AND (SELECT COALESCE(SUM(budget_share), 0) FROM hunts WHERE id <> ?1) <= 100`)
      .bind(left, hunt, n.share));
  }
  const [saved] = await env.DB.batch([...writes, ...[hunt, ...(left === null ? [] : [left])].map((h) => changed(env.DB, 'answers', h))]);
  if (saved?.meta.changes === 1) return 'saved';
  const others = await env.DB.prepare(`SELECT COALESCE(SUM(budget_share), 0) AS n FROM hunts WHERE id <> ?1 AND id <> COALESCE(?2, '')`).bind(hunt, left).first<number>('n');
  return `The hunts' shares add up to ${n.share + (others ?? 0)}%: at most 100.`;
}

// ---------------------------------------------------------------- a Save of The search, its places with it

/** A location as a draft names it: a public one by its key in PUBLIC; a pinned one by its coordinates as typed, a point
 *  or a comma before the decimals, with a name of its own or none. */
export type DraftPoint = { key: string } | { lat: string; lon: string; name?: string };
/** A place as a draft holds it, in the order of importance: its id (one of the hunt's places, or none for a new one), its
 *  name, its limit as typed ("6", "6,5" or "6 km"; "" or "none" for no limit) and its locations. */
export interface DraftPlace { id: string | null; name: string; limit: string; points: DraftPoint[] }
/** What a Save changed, place by place, by id (place_changes.what): a removed place keeps its name, a renamed one the
 *  name it had; never a location. "renamed" also says a place's locations took other names of their own. */
export type Change = { kind: 'added' | 'removed' | 'moved' | 'limit' | 'renamed' | 'order'; place: string; name?: string };
/** Why a draft is not saved, in words that name a place by its position, never by its name, with the position
 *  (1 for the first; 9 for a ninth place), by which the page that is answered puts the name back (pages/search-save.ts). */
export interface PlacesRefused { refused: string; at: number }

/** A saved place as a draft names it: its public locations by their keys, its pinned ones by their coordinates. What a
 *  page without script changes one thing of. */
export function draftOf(p: Place): DraftPlace {
  return {
    id: p.id, name: p.name, limit: p.limitKm === null ? '' : String(p.limitKm),
    points: p.points.map((q): DraftPoint => (q.key ? { key: q.key } : { lat: String(q.lat), lon: String(q.lon), ...(q.name === null ? {} : { name: q.name }) })),
  };
}

/** A limit as typed, in km rounded to a whole tenth; null for none; undefined for anything that is not a distance. */
function limitOf(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim().replace(/\s*km$/i, '');
  if (t === '' || t.toLowerCase() === 'none') return null;
  if (!/^\d{1,3}(?:[.,]\d{1,6})?$/.test(t)) return undefined;
  return Math.round(Number(t.replace(',', '.')) * 10) / 10;
}

/** A coordinate as typed, a point or a comma before its decimals, to the 17 a double can print (a map's tap prints 16
 *  about once in nine), so a saved pin comes back through its draft as it was; NaN for anything else. */
const coordinate = (raw: unknown): number => (typeof raw === 'number' ? raw
  : typeof raw === 'string' && /^-?\d{1,3}(?:[.,]\d{1,17})?$/.test(raw.trim()) ? Number(raw.trim().replace(',', '.')) : Number.NaN);

export type PointWrong = 'list' | 'coordinates' | 'belgium' | 'name';
const POINT_WRONG: Record<PointWrong, string> = {
  list: 'location is not on the site’s list.',
  coordinates: 'location is not a pair of coordinates.',
  belgium: 'location is not in Belgium.',
  name: 'location has a name longer than 40 characters, or a line break in it.',
};

/** A draft's location as the hunt keeps it: a public one is PUBLIC's, whatever else the draft says of it; a pinned one is
 *  in Belgium, its name the run's station rule's, or none. */
export function pointOf(x: unknown): Point | PointWrong {
  if (!x || typeof x !== 'object') return 'coordinates';
  const o = x as Record<string, unknown>;
  if ('key' in o) {
    const pub = typeof o.key === 'string' ? publicPoint(o.key) : undefined;
    return pub ? { name: pub.name, lat: pub.lat, lon: pub.lon, from: pub.from, key: pub.key } : 'list';
  }
  const lat = coordinate(o.lat), lon = coordinate(o.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'coordinates';
  if (!inBelgium(lat, lon)) return 'belgium';
  const name = o.name === undefined || o.name === null ? '' : typeof o.name === 'string' ? o.name.trim() : null;
  if (name === null) return 'name';
  if (name === '') return { name: null, lat, lon };
  return pointName(name) ? { name, lat, lon } : 'name';
}

/** Where a place's locations are, whatever their order: a move changes it, a rename of a location doesn't. */
const spots = (points: Point[]) => points.map((q) => `${q.lat},${q.lon}`).sort().join(';');
/** The same, with each location's own name. */
const namedSpots = (points: Point[]) => points.map((q) => JSON.stringify([q.lat, q.lon, q.name])).sort().join(';');

/** What `places` changes against `saved`, place by place, by id (place_changes.what): what a Save writes, and an Undo. */
export function changesBetween(saved: Place[], places: Place[]): Change[] {
  const before = new Map(saved.map((p) => [p.id, p])), kept = new Set(places.map((p) => p.id).filter((id) => before.has(id)));
  const what: Change[] = saved.filter((p) => !kept.has(p.id)).map((p) => ({ kind: 'removed', place: p.id, name: p.name }));
  for (const p of places) {
    const old = kept.has(p.id) ? before.get(p.id) : undefined;
    if (!old) {
      what.push({ kind: 'added', place: p.id });
      continue;
    }
    const moved = spots(p.points) !== spots(old.points);
    if (p.name !== old.name || (!moved && namedSpots(p.points) !== namedSpots(old.points))) what.push({ kind: 'renamed', place: p.id, name: old.name });
    if (moved) what.push({ kind: 'moved', place: p.id });
    if (p.limitKm !== old.limitKm) what.push({ kind: 'limit', place: p.id });
  }
  const order = saved.filter((p) => kept.has(p.id)).map((p) => p.id);
  places.filter((p) => kept.has(p.id)).forEach((p, i) => {
    if (order[i] !== p.id) what.push({ kind: 'order', place: p.id });
  });
  return what;
}

/** A draft as the hunt would keep it, read against its places as saved at `version`, and
 *  what it changes; or why it is refused, the first thing wrong in the draft's order. At most 8 places of 1 to 8
 *  locations each; a name by cleanName, none twice in any case; a limit of 0,5 to 50 km or none. A place keeps its id and
 *  turn of adding when the draft names its id once; so does one added at the very locations of a place the draft leaves out,
 *  whatever its name. Where the hunt holds one of the two places of fromBefore and not the other, one added of the other's kind
 *  and under its name (OLDER_NAMES in a later Save) is the other: it takes its id, and Station its turn before Centre. Any other
 *  is new, with an id of its own and the next turn after the largest the hunt has had, and the judges read its name. A move sets
 *  `movedIn` to the version the Save makes, and `was` to where the judges last read the place, until a run reads the move; a move
 *  back there takes `was` away. Removing every place is a Save too. Throws on a draft that is not a list of objects: the POST
 *  answers 400 for it. */
export function cleanPlaces(draft: DraftPlace[], saved: Place[], version: number): { places: Place[]; what: Change[] } | PlacesRefused {
  if (!Array.isArray(draft)) throw new TypeError('a draft is a list of places');
  if (draft.length > MOST_PLACES) return { refused: `At most ${MOST_PLACES} places.`, at: MOST_PLACES + 1 };
  const before = new Map(saved.map((p) => [p.id, p]));
  const kept = new Set<string>(), ids = new Set(draft.map((d) => d?.id)), out = saved.filter((p) => !ids.has(p.id));
  const two = ['pl_station', 'pl_centre'] as const, has = two.filter((id) => before.has(id) && ids.has(id));
  let lost = has.length === 1 ? two.find((id) => id !== has[0])! : null;   // the one of the two that is missing beside the other
  let turn = saved.reduce((n, p) => Math.max(n, p.added), 0);
  const places: Place[] = [];
  for (const [k, d] of draft.entries()) {
    if (!d || typeof d !== 'object') throw new TypeError('a place of a draft is an object');
    const at = k + 1, the = `The ${ordinal(at)} place`;
    const named = typeof d.name === 'string' ? cleanName(d.name, NAME_MAX) : null;
    if (named === null || 'refused' in named) {
      return { refused: named === null || named.refused === 'Give it a name.' ? `${the} needs a name.`
        : named.refused.startsWith('At most') ? `${the}’s name is longer than ${NAME_MAX} characters.`
        : `Only letters, digits, spaces and & ' . , - may be in the ${ordinal(at)} place’s name.`, at };
    }
    const twin = places.findIndex((p) => p.name.toLowerCase() === named.name.toLowerCase());
    if (twin >= 0) return { refused: `Two places can’t share a name: the ${ordinal(twin + 1)} and the ${ordinal(at)}.`, at };
    const limitKm = limitOf(d.limit);
    if (limitKm === undefined) return { refused: `${the}’s limit is not a distance.`, at };
    if (limitKm !== null && !(limitKm >= 0.5 && limitKm <= 50)) return { refused: `${the}’s limit is 0,5 to 50 km.`, at };
    const raw: unknown[] = Array.isArray(d.points) ? d.points : [];
    if (!raw.length) return { refused: `${the} has no location yet.`, at };
    if (raw.length > MOST_POINTS) return { refused: `${the} has more than ${MOST_POINTS} locations.`, at };
    const points: Point[] = [];
    for (const x of raw) {
      const p = pointOf(x);
      if (typeof p === 'string') return { refused: `${the}’s ${POINT_WRONG[p]}`, at };
      points.push(p);
    }
    const byId = typeof d.id === 'string' && !kept.has(d.id) ? before.get(d.id) : undefined;
    const back = !byId && lost !== null && olderKind(points) === lost && named.name.toLowerCase() === (before.get(lost)?.name ?? OLDER_NAMES[lost]).toLowerCase();
    const old = byId ?? out.find((p) => !kept.has(p.id) && spots(p.points) === spots(points)) ?? (back ? before.get(lost!) : undefined);
    if (old?.id === lost || back) lost = null;
    if (!old && back) {
      const id = has[0] === 'pl_centre' ? 'pl_station' : 'pl_centre';
      places.push({ id, name: named.name, limitKm, added: id === 'pl_station' ? before.get('pl_centre')!.added - 1 : ++turn, points });
      continue;
    }
    if (!old) {
      let id = newPlaceId();
      while (before.has(id) || places.some((p) => p.id === id)) id = newPlaceId();
      places.push({ id, name: named.name, limitKm, added: ++turn, points });
      continue;
    }
    kept.add(old.id);
    const place: Place = { id: old.id, name: named.name, limitKm, added: old.added, points };
    if (spots(points) !== spots(old.points)) {
      place.movedIn = version + 1;
      const read = old.was ?? old.points;   // where the judges last read it
      if (spots(points) !== spots(read)) place.was = read;
    } else {
      if (old.movedIn !== undefined) place.movedIn = old.movedIn;
      if (old.was) place.was = old.was;
    }
    places.push(place);
  }
  return { places, what: changesBetween(saved, places) };
}

/** A Save of The search that named places the hunt no longer has as they were: nothing was saved, its search neither. */
export class PlacesMoved extends Error {}

/** First of what a Save writes of a hunt's places: it fails the batch, with everything in it, unless they are still at
 *  `version` (stood_guard). So a search and its places land together or not at all. */
const placesStand = (db: D1Database, hunt: string, version: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM hunts WHERE id = ? AND places_version = ?)`).bind(hunt, version);

/** What changes with a hunt's places, for the batch that saves them over `version`: the change's row (what changed, how
 *  many homes leave the search and come into it, how many the judges read for it and until when, and the whole list as it
 *  was, which the hunt's older rows give up), whoever saves knowing them (Today tells them nothing of their own
 *  Save), the hunt's `answers`, and the places with their version. */
function placesStatements(db: D1Database, here: Here, version: number, places: Place[], what: Change[],
  row: { left: number; came: number; again: number; until: number | null; before: string | null }, now: number): D1PreparedStatement[] {
  const { hunt, person } = here;
  return [
    placesStand(db, hunt, version),
    db.prepare(`UPDATE place_changes SET before = NULL WHERE hunt_id = ? AND before IS NOT NULL`).bind(hunt),
    db.prepare(`INSERT INTO place_changes (hunt_id, version, by, at, what, left_search, came_in, again, until, before) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(hunt, version + 1, person, now, JSON.stringify(what), row.left, row.came, row.again, row.until, row.before),
    db.prepare(`UPDATE members SET known_places = ?1 WHERE hunt_id = ?2 AND person_id = ?3 AND known_places < ?1`).bind(version + 1, hunt, person),
    // A Save that moved homes is the newest to tell: whoIs looks for Saves to tell only below it.
    db.prepare(`UPDATE hunts SET places = ?1, places_version = ?2, places_moved = CASE WHEN ?3 THEN ?2 ELSE places_moved END WHERE id = ?4`)
      .bind(JSON.stringify(places), version + 1, row.left + row.came > 0 ? 1 : 0, hunt),
    changed(db, 'answers', hunt),
  ];
}

/** One Save of The search: what it asks (`scope`), its places, cleaned by cleanPlaces against the version the page drew
 *  (`places`), or both. */
export interface SearchSave { scope?: unknown; places?: { list: Place[]; what: Change[]; version: number } }
/** What it saved: the search's version now, and whether this Save made it (`made`: the search it found in force it makes no
 *  version of, whoever saved that); the places' version (null when they did not change), and for them the homes the judges
 *  read again or for the first time, and until when. */
export interface SearchSaved { scope: number; made: boolean; placed: number | null; again: number; until: number | null }

/** Saves it, whole or nothing: in one batch, which a search or places saved since `opts.base` and `places.version` fail
 *  (store.ts Newer; PlacesMoved). The homes that leave and come in for the places are counted in the search as this Save
 *  leaves it, never as it was. The homes the page counts are kept again under the counters it moves when only the places
 *  changed, as they hold no place: the next view reads them as kept. */
export async function saveSearch(env: Env, here: Here, save: SearchSave, opts: Save, now: number): Promise<SearchSaved> {
  const { places } = save;
  /** With what it asks, as a version of it; the places alone, in a batch of their own. */
  const write = async (scope: unknown, version: number, more: D1PreparedStatement[]): Promise<{ scope: number; made: boolean }> => {
    if (scope !== undefined) {
      const did = await writeScope(env, here, scope, now, '/search', { ...opts, more });
      return { scope: did.version, made: did.made };
    }
    if (more.length) await env.DB.batch([...tapped(env.DB, opts.tap, now), ...more]);
    return { scope: version, made: false };
  };
  if (!places || !places.what.length) return { ...await write(save.scope, save.scope === undefined ? (await currentScope(env, here.hunt)).version : 0, []), placed: null, again: 0, until: null };
  const [held, search] = await Promise.all([placesOfHunt(env, here.hunt), currentScope(env, here.hunt)]);
  if (held.version !== places.version) throw new PlacesMoved();
  const scope = save.scope === undefined ? search.scope : (save.scope as Scope);
  const same = JSON.stringify(scope) === JSON.stringify(search.scope);
  const asked = same && search.version === 0 ? null : scope;
  const homes = same ? await searchHomes(env, here.hunt, search) : await homesOf(env, here.hunt, scope.postcodes);
  const c = countsFor(homes, { search: asked, places: held.places }, { search: asked, places: places.list });
  const again = c.judgedAgain.length + c.toJudge;
  const cost = again ? await Promise.all([paceOf(env, [here.hunt], now), huntNumbers(env, here.hunt)]) : null;
  const until = cost ? doneBy(cost[0].get(here.hunt)!, cost[1].share, again, now) : null;
  const more = placesStatements(env.DB, here, held.version, places.list, places.what,
    { left: c.leave.length, came: c.comeIn.length, again, until, before: JSON.stringify(held.places) }, now);
  if (same) more.push(keptAgain(env, here.hunt));
  try {
    return { ...await write(save.scope, search.version, more), placed: held.version + 1, again, until };
  } catch (err) {
    if (String(err).includes('stood_guard')) throw new PlacesMoved();
    throw err;
  }
}

/** Why an Undo is not made: something was saved since; a run has started since and may have read it; or it is too late, what
 *  was before being forgotten (store.ts tidyPushes). */
export type NoUndo = 'since' | 'run' | 'late';

/** Undo of a person's own last Save of The search (`did`: the versions it made, of the search and of its places), until the
 *  next run starts: the search as it was before, as a new version of its own, and the places as they were, under their own ids,
 *  with what no run had read yet of them: a move a run has read meanwhile is read. One batch, which a Save or a run since
 *  fails. A hunt's first search has none before it, and no Undo. */
export async function undoSearch(env: Env, here: Here, did: { scope: number | null; placed: number | null }, now: number, tap: string | null = null): Promise<SearchSaved | NoUndo> {
  const [list, held, mineToo] = await Promise.all([did.scope === null ? null : scopeVersions(env, here.hunt), placesOfHunt(env, here.hunt),
    env.DB.prepare(`SELECT 1 AS own WHERE NOT EXISTS (SELECT 1 FROM scopes WHERE hunt_id = ?1 AND version = ?3 AND person_id <> ?2)
      AND NOT EXISTS (SELECT 1 FROM place_changes WHERE hunt_id = ?1 AND version = ?4 AND by <> ?2)`).bind(here.hunt, here.person, did.scope, did.placed).first()]);
  if (!mineToo) return 'since';
  const row = did.placed === null ? null : await env.DB.prepare(`SELECT at, what, left_search, came_in, before FROM place_changes WHERE hunt_id = ? AND version = ?`)
    .bind(here.hunt, did.placed).first<{ at: number; what: string; left_search: number; came_in: number; before: string | null }>();
  if (did.placed !== null && (!row || held.version !== did.placed)) return 'since';
  const [mine, was] = list ?? [];
  if (list && (!mine || !was || mine.version !== did.scope)) return 'since';
  const at = Math.max(mine?.at ?? 0, row?.at ?? 0);
  const ran = await env.DB.prepare(`SELECT 1 AS ran FROM runs WHERE started > ? LIMIT 1`).bind(at).first();
  if (ran) return 'run';
  if (row && row.before === null) return 'late';
  const more = [...tapped(env.DB, tap, now), env.DB.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE EXISTS (SELECT 1 FROM runs WHERE started > ?)`).bind(at)];
  if (row) {
    const read = await env.DB.prepare('SELECT MAX(places_version) AS v FROM run_reports WHERE hunt_id = ?').bind(here.hunt).first<number>('v') ?? 0;
    const places = placesIn(row.before, 'was').map((p) => { const { was: _, ...rest } = p; return p.was && (p.movedIn ?? 0) <= read ? rest : p; });
    more.push(...placesStatements(env.DB, here, held.version, places, changesBetween(held.places, places),
      { left: row.came_in, came: row.left_search, again: 0, until: null, before: null }, now));
    // Nobody is judged for the Save it takes back. And a member told of neither is told of neither; one who read the Save on Today is told it was taken back.
    more.push(env.DB.prepare('UPDATE place_changes SET again = 0, until = NULL WHERE hunt_id = ? AND version = ?').bind(here.hunt, held.version), env.DB.prepare(`UPDATE place_changes SET left_search = 0, came_in = 0 WHERE hunt_id = ?1 AND version IN (?2, ?2 + 1)
      AND NOT EXISTS (SELECT 1 FROM members WHERE hunt_id = ?1 AND person_id <> ?3 AND removed_at IS NULL AND known_places >= ?2)`).bind(here.hunt, held.version, here.person));
  }
  try {
    const scope = was ? (await writeScope(env, here, was.scope, now, '/search', { as: { author: was.author, proposal_id: was.proposal_id }, base: mine!.version, more, back: was.scope.postcodes })).version
      : (await env.DB.batch(more), (await currentScope(env, here.hunt)).version);
    return { scope, made: was !== undefined, placed: row ? held.version + 1 : null, again: 0, until: null };
  } catch (err) {
    if (err instanceof Newer) return 'since';
    if (!String(err).includes('stood_guard')) throw err;
    return (await placesOfHunt(env, here.hunt)).version === held.version ? 'run' : 'since';
  }
}

// ---------------------------------------------------------------- the homes The search counts

/** The homes the run could judge (for sale, not merged into another) in an area: these postcodes, or none; with no `?2`,
 *  every home. One row a home, with its hunt's current verdict, each by its key. */
const HOMES_OF = (area: string) => `SELECT p.id, p.lat, p.lon, p.price, p.postcode, p.bedrooms, p.type, v.stage, v.tier, ${rideNoSql('v')} AS ride_no
  FROM properties p
  LEFT JOIN verdicts v ON v.hunt_id = ?1 AND v.property_id = p.id AND v.current = 1
  WHERE p.merged_into IS NULL AND p.status = 'for_sale' AND ${area} ORDER BY p.id`;
interface HomeRow {
  id: string; lat: number | null; lon: number | null; price: number | null; postcode: string | null; bedrooms: number | null; type: string | null;
  stage: string | null; tier: string | null; ride_no: number | null;
}
const STAGE: Record<string, 1 | 2 | 3> = { screen: 1, assess: 2, final: 3 };
const TIER: Record<string, 1 | 2 | 3> = { no: 1, maybe: 2, opportunity: 3 };

async function homesOf(env: Env, hunt: string, postcodes: string[] | null): Promise<SearchHome[]> {
  const { results } = await env.DB.prepare(HOMES_OF(postcodes ? '(p.postcode IS NULL OR p.postcode IN (SELECT value FROM json_each(?2)))' : '1'))
    .bind(...(postcodes ? [hunt, JSON.stringify(postcodes)] : [hunt])).all<HomeRow>();
  return results.map((r): SearchHome => {
    const verdict = r.stage !== null && r.tier !== null;
    return [r.id, r.lat, r.lon, r.price, r.postcode, r.bedrooms, r.type, verdict ? STAGE[r.stage!] ?? 0 : 0, verdict ? TIER[r.tier!] ?? 0 : 0, r.ride_no === 1 ? 1 : 0];
  });
}

const homesKey = (hunt: string) => ofHunt(hunt, 'search');
/** The homes of the hunt's own area (its search's postcodes, whatever else it asks), which The search counts a draft in:
 *  kept with the version of the search they are of, one list a hunt, and worked out again only after a change (lib/cache.ts).
 *  A hunt that never set a search (version 0) has every home. */
export async function searchHomes(env: Env, hunt: string, search: { version: number; scope: Scope }, now = Date.now()): Promise<SearchHome[]> {
  const build = buildOf(env), got = await keptRead(env.DB, homesKey(hunt), 'answers', build).first<Kept>();
  const kept = got?.value == null ? null : JSON.parse(got.value) as { v: number; homes: SearchHome[] };
  if (kept?.v === search.version) return kept.homes;
  const homes = await homesOf(env, hunt, search.version > 0 ? (search.scope.postcodes ?? []).filter((pc) => typeof pc === 'string') : null);
  if (got) await keep(env.DB, homesKey(hunt), versionOf('answers', got, build), { v: search.version, homes }, now);
  return homes;
}
/** That list kept again under the counters a Save of the places alone has just moved by one, as lib/cache.ts versionOf
 *  writes them: the deploy, then `d` and `a`. */
function keptAgain(env: Env, hunt: string): D1PreparedStatement {
  const answers = '(SELECT answers FROM hunt_versions WHERE hunt_id = ?1)', data = '(SELECT data FROM data_version WHERE one = 1)';
  return env.DB.prepare(`UPDATE cached SET version = ?2 || 'd' || ${data} || 'a' || ${answers} WHERE key = ?3 AND version = ?2 || 'd' || ${data} || 'a' || (${answers} - 1)`)
    .bind(hunt, buildOf(env), homesKey(hunt));
}

/** A hunt's pace: homes judged a day, and new ones (their mean, least and most), by the scheduled
 *  runs over the whole days of the last 7 they reported on; the homes waiting and when, from the newest report; whether
 *  any whole day was reported (`known`), else DEC_PACE; and its catch-up's state. */
export interface Pace {
  judgedPerDay: number; newPerDay: [number, number, number]; waiting: number; lastRun: number | null; known: boolean; catchUp: 'none' | 'running' | 'done';
  /** The run's day: every hunt's judging together, over the same whole days, and never less than DEC_PACE's. A hunt's
   *  own judging is its share of what the run did at the share it had then, or less with its queue run dry: no measure of
   *  what the run can do. */
  runPerDay: number;
}
/** The pace until a run has reported one: homes judged a day, and the new ones among them, their mean, least and most. */
export const DEC_PACE = { judgedPerDay: 170, newPerDay: [50, 40, 60] as [number, number, number] };
const DAY = 86_400_000;
const WEEK = 7 * DAY;
const BRUSSELS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Each hunt's pace, from the run's reports of the last 7 days (run_reports_hunt), the runs under way (runs_running)
 *  and each hunt's places version, in one call. A whole day is one in Brussels the 7 days hold from its start to its
 *  end: not today, nor the day they start in. A catch-up judges past the share, once, armed by hand: its reports are not
 *  the pace. It is running while a run under way, its lease held, is that hunt's alone (`only`); done once a report of
 *  such a run, which ended done, read the places the hunt has now, or newer. A run reports what it judged whether it
 *  ended done or failed: a failed catch-up isn't done. */
export async function paceOf(env: Env, hunts: string[], now: number): Promise<Map<string, Pace>> {
  const list = JSON.stringify(hunts);
  const [reports, running, versions] = await env.DB.batch([
    // Every hunt's, for the run's day; each by run_reports_hunt.
    // A catch-up's report reads its run's end, by the key (a row each): one that failed is not done.
    env.DB.prepare(`SELECT hunt_id, judged, new, waiting, only, places_version, at,
                      CASE WHEN only = 1 THEN (SELECT status FROM runs WHERE runs.id = run_reports.run_id) END AS ended
                    FROM run_reports WHERE hunt_id IN (SELECT id FROM hunts) AND at > ?1 ORDER BY at`).bind(now - WEEK),
    env.DB.prepare(`SELECT only FROM runs WHERE status = 'running' AND lease_until > ?1 AND only IS NOT NULL`).bind(now),
    env.DB.prepare(`SELECT id, places_version FROM hunts WHERE id IN (SELECT value FROM json_each(?1))`).bind(list),
  ]) as [D1Result<{ hunt_id: string; judged: number; new: number; waiting: number; only: number; places_version: number; at: number; ended: string | null }>,
    D1Result<{ only: string }>,
    D1Result<{ id: string; places_version: number }>];
  const under = new Set(running.results.map((r) => r.only));
  const version = new Map(versions.results.map((r) => [r.id, r.places_version]));
  const cut = new Set([BRUSSELS_DAY.format(now), BRUSSELS_DAY.format(now - WEEK)]);
  const run = new Map<string, number>();
  for (const r of reports.results) {
    const day = BRUSSELS_DAY.format(r.at);
    if (!cut.has(day) && r.only !== 1) run.set(day, (run.get(day) ?? 0) + r.judged);
  }
  const runPerDay = Math.max(DEC_PACE.judgedPerDay, run.size ? [...run.values()].reduce((s, x) => s + x, 0) / run.size : 0);
  const out = new Map<string, Pace>();
  for (const hunt of hunts) {
    const mine = reports.results.filter((r) => r.hunt_id === hunt);
    const byDay = new Map<string, { judged: number; fresh: number }>();
    for (const r of mine) {
      const day = BRUSSELS_DAY.format(r.at);
      if (cut.has(day) || r.only === 1) continue;
      const d = byDay.get(day) ?? { judged: 0, fresh: 0 };
      byDay.set(day, { judged: d.judged + r.judged, fresh: d.fresh + r.new });
    }
    const days = [...byDay.values()];
    const newest = mine.at(-1);
    const current = version.get(hunt) ?? 0;
    out.set(hunt, {
      ...(days.length ? {
        judgedPerDay: days.reduce((s, d) => s + d.judged, 0) / days.length,
        newPerDay: [days.reduce((s, d) => s + d.fresh, 0) / days.length, Math.min(...days.map((d) => d.fresh)), Math.max(...days.map((d) => d.fresh))] as [number, number, number],
      } : DEC_PACE),
      runPerDay, waiting: newest?.waiting ?? 0, lastRun: newest?.at ?? null, known: days.length > 0,
      catchUp: under.has(hunt) ? 'running' : mine.some((r) => r.only === 1 && r.ended === 'done' && r.places_version >= current) ? 'done' : 'none',
    });
  }
  return out;
}

/** When a change's homes are judged: first the spare a day, the run's day at the hunt's `share` % less its new
 *  homes a day. A change's homes wait in the run's last group, which it reads only after every new and waiting home
 *  (house/judge.py). Null when new homes take all of the share, less than one a day
 *  left: nothing waiting is judged until the share is larger, and a spare held at one a day gives dates a year on. */
export function doneBy(pace: Pace, share: number, homes: number, now: number): number | null {
  const spare = (pace.runPerDay * share) / 100 - pace.newPerDay[0];
  return spare < 1 ? null : now + Math.ceil((pace.waiting + homes) / spare) * DAY;
}
