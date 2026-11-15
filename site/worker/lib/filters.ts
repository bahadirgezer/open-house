// The list screens' filters: read from the query string, checked against fixed lists, and
// written back to a query string, so a filtered list is a URL he can bookmark.

import type { ListQuery } from '../store.ts';
import { stationsPlace, WHERE_GROUPS, type Place } from './places.ts';
import { SOURCES } from './sources.ts';
export { SOURCES };

export const TIER_KEYS = ['opportunity', 'maybe', 'no', 'none'] as const;
export const TYPES = ['house', 'apartment'];
// The energy label: old URLs carry it and it still filters, but the sheet offers energy use
// instead (KWH), one scale where the regions' letters differ.
export const EPC = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const PARKING = ['garage', 'garage_or_unsaid', 'any'];   // garage: a garage said; garage_or_unsaid: or nothing said
export const LISTING_STATUS = ['for_sale', 'under_option', 'gone'];
export const MINE = ['none', 'watching', 'visiting', 'offer', 'passed']; // none: he has set no status
// One sort by the verdict, not two he cannot tell apart; then the facts that set homes apart.
export const SORTS = ['best', 'newest', 'price_asc', 'price_desc', 'sun', 'per_m2', 'longest'];
/** One "Nearest to" sort a place, by its id: "near.pl_aschool". */
export const NEAR_SORT = /^near\.(pl_[a-z]{6,8})$/;
/** Where, in taps: a city, or around it (lib/places.ts), several at once. */
export const WHERE = WHERE_GROUPS.map((g) => g.key);
/** How far from a place, up to, in whole km: the sheet offers each below the place's limit
 *  (pages/list.ts howFarSets); a URL may name any of 1 to this. */
export const MOST_KM = 50;
/** Energy use as the sheet offers it, in kWh/m² a year, the same scale in Flanders and Brussels. */
export const KWH = [150, 200, 250, 300];
export const MOST_KWH = 1000;

/** At least so much sun, of 100 (lib/sun.ts). `min_sun` in an address: `sun` there is the moment the sun map shows (pages/map-sun.ts). */
export const SUN_LEAST = [40, 60, 80];

/** The state the judges saw, mostly in the photos: the least of their condition score, 0 to 4. */
export const CONDITION: Record<string, number> = { not_a_renovation: 2, ready: 3 };
export const CONDITION_LABEL: Record<string, string> = { not_a_renovation: 'Not a renovation', ready: 'Ready to live in' };
export const conditionKey = (least: number | null) => Object.keys(CONDITION).find((k) => CONDITION[k] === least) ?? '';

/** The filters of a list: every one is set, to a value or to none. `c`: the list's hunt, for someone in
 *  two or more, which every address the list makes names after the rest, so a
 *  row, a sort, a page or a filter opens on the list's hunt. Never read from an address here (the list
 *  sets it from the hunt it shows), never a filter (isDefault), never remembered (pages/all.ts). */
export type Filters = Omit<ListQuery, 'hunt' | 'search' | 'places' | 'keepShortlist'> & Required<Pick<ListQuery, 'where' | 'near' | 'kwh' | 'condition' | 'minSun'>> & { c?: string };

/** What a screen starts from when he has not chosen filters himself. */
export interface Screen {
  path: '/' | '/all' | '/all/map';
  defaults: Partial<Filters>;
}

// The home screen's own order (store.ts ORDER.home): his shortlist first, then by score. Not one
// of SORTS: no URL asks for it, it is what the home screen is.
export const HOME: Screen = {
  path: '/',
  defaults: { tier: ['opportunity', 'maybe'], status: ['for_sale'], mine: ['watching', 'visiting', 'offer', 'none'], sort: 'home' },
};
export const ALL: Screen = { path: '/all', defaults: { status: ['for_sale'], sort: 'newest' } };   // under option and gone: one tap away
/** The Map tab (pages/map.ts): All homes' filters with All homes' defaults, so a list's address and the map's say the
 *  same homes with the same words; under /all, so the filters All homes remembers (pages/all.ts) are the map's too. */
export const MAP: Screen = { path: '/all/map', defaults: ALL.defaults };

const BLANK: Filters = {
  tier: [], type: [], postcode: [], minPrice: null, maxPrice: null, beds: null, area: null,
  epc: [], parking: '', status: [], mine: [], source: [], sort: 'newest', page: 1,
  where: [], near: [], kwh: null, condition: null, minSun: null,
};

const start = (screen: Screen): Filters => ({ ...BLANK, ...screen.defaults, sort: screen.defaults.sort ?? 'newest' });

/** The filters as a hunt with `places` reads them (people.ts placesOf): a sort or a "How far" filter names a place by its
 *  id. One the hunt no longer has, removed or added again since the site wrote the address, is
 *  no filter, and its sort the screen's own: the home-screen app reopens its last screen at every launch, and a refusal
 *  there was a page with no way out. An address from before places ("Nearest a station",
 *  "station=3") reads as Station's of a hunt from before places, and as none of any other, as a hunt with no stations did. */
export function forPlaces(f: Filters, places: Place[], screen: Screen): Filters | string {
  const stations = stationsPlace(places);
  const near: Array<[string, number]> = [];
  for (const [id, km] of f.near) {
    const to = id === 'station' ? stations?.id ?? null : id;
    if (to === null) continue;
    if (!places.some((p) => p.id === to)) continue;
    if (!near.some(([x]) => x === to)) near.push([to, km]);
  }
  let sort = f.sort;
  if (sort === 'station') sort = stations ? `near.${stations.id}` : screen.defaults.sort ?? 'newest';
  else if (NEAR_SORT.test(sort) && !places.some((p) => `near.${p.id}` === sort)) sort = screen.defaults.sort ?? 'newest';
  return { ...f, near, sort };
}

/** The filters on a URL, or the reason they are refused (answered with a 400). A key absent
 *  from the URL keeps the screen's default; a key present but empty ("status=") clears it. */
export function readFilters(params: URLSearchParams, screen: Screen): Filters | string {
  const f = start(screen);

  const many = (key: string, allowed: readonly string[] | RegExp, what: string): string[] | string => {
    const values = [...new Set(params.getAll(key).filter((v) => v !== ''))];
    // D1 binds at most 100 values a statement. A place on the sheet sends its postcodes with it: as many as a search holds.
    if (values.length > (key === 'postcode' ? 60 : 40)) return `too many values for ${what}`;
    for (const v of values) {
      const ok = Array.isArray(allowed) ? allowed.includes(v) : (allowed as RegExp).test(v);
      if (!ok) return `unknown ${what}`;
    }
    return values;
  };
  const whole = (key: string, max: number, what: string, least = 0): number | null | string => {
    const raw = params.get(key) ?? '';
    if (raw === '') return null;
    if (!/^\d{1,9}$/.test(raw) || Number(raw) > max || Number(raw) < least) {
      return least ? `${what} must be a whole number from ${least} to ${max}` : `${what} must be a whole number up to ${max}`;
    }
    return Number(raw);
  };

  const lists: Array<[keyof Filters, string, readonly string[] | RegExp, string]> = [
    ['tier', 'tier', TIER_KEYS, 'tier'], ['type', 'type', TYPES, 'type'], ['postcode', 'postcode', /^\d{4}$/, 'postcode'],
    ['epc', 'epc', EPC, 'energy label'], ['status', 'status', LISTING_STATUS, 'status'],
    ['mine', 'mine', MINE, 'status of yours'], ['source', 'source', SOURCES, 'source'],
  ];
  for (const [field, key, allowed, what] of lists) {
    if (!params.has(key)) continue;
    const v = many(key, allowed, what);
    if (typeof v === 'string') return v;
    (f[field] as string[]) = v;
  }
  const numbers: Array<[keyof Filters, string, number, string, number?]> = [
    ['minPrice', 'min_price', 100_000_000, 'a price'], ['maxPrice', 'max_price', 100_000_000, 'a price'],
    ['beds', 'beds', 20, 'bedrooms'], ['area', 'area', 100_000, 'living area'],
    ['kwh', 'kwh', MOST_KWH, 'the energy use', 1], ['minSun', 'min_sun', 100, 'the sun', 1],
  ];
  for (const [field, key, max, what, least] of numbers) {
    const v = whole(key, max, what, least);
    if (typeof v === 'string') return v;
    (f[field] as number | null) = v;
  }
  // How far from a place, up to: `near.<id>=<km>`, by the place's id; forPlaces checks it is
  // one of the hunt's. An address from before places says `station=<km>`, which forPlaces reads as Station's.
  const near: Array<[string, number]> = [];   // its own: start's lists are BLANK's, shared by every request
  const old = whole('station', MOST_KM, 'the km to a station', 1);
  if (typeof old === 'string') return old;
  if (old !== null) near.push(['station', old]);
  for (const key of new Set([...params.keys()].filter((k) => k.startsWith('near.')))) {
    const id = key.slice('near.'.length);
    if (!NEAR_SORT.test(key)) return 'unknown place';
    const v = whole(key, MOST_KM, 'the km to a place', 1);
    if (typeof v === 'string') return v;
    if (v !== null && !near.some(([x]) => x === id)) near.push([id, v]);
  }
  f.near = near;
  // The Filters sheet's typed maximum: when he typed one, it is the maximum.
  const typed = whole('max_typed', 100_000_000, 'a price');
  if (typeof typed === 'string') return typed;
  if (typed !== null) f.maxPrice = typed;
  const parking = params.get('parking') ?? '';
  if (parking && !PARKING.includes(parking)) return 'unknown parking';
  f.parking = parking;
  // Several places at once, each once, in his order; Anywhere sends none (where=).
  const where = [...new Set(params.getAll('where').filter(Boolean))];
  if (where.some((w) => !WHERE.includes(w))) return 'unknown place';
  f.where = where;
  const condition = params.get('condition') ?? '';
  if (condition && !Object.hasOwn(CONDITION, condition)) return 'unknown state';
  f.condition = condition ? CONDITION[condition]! : null;
  const sort = params.get('sort') ?? '';
  if (sort && !SORTS.includes(sort) && sort !== 'station' && !NEAR_SORT.test(sort)) return 'unknown sort';
  if (sort) f.sort = sort;
  const page = readPage(params);
  if (page === null) return 'unknown page';
  f.page = page;
  return f;
}

function readPage(params: URLSearchParams): number | null {
  const raw = params.get('page') ?? '1';
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}

/** The URL for a set of filters on a screen: only what differs from the screen's defaults. */
export function query(f: Filters, screen: Screen, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams();
  const base = start(screen);
  const lists: Array<[keyof Filters, string]> = [['tier', 'tier'], ['type', 'type'], ['postcode', 'postcode'], ['epc', 'epc'],
    ['status', 'status'], ['mine', 'mine'], ['source', 'source']];
  for (const [field, key] of lists) {
    const now = f[field] as string[];
    const was = base[field] as string[];
    if ([...now].sort().join() === [...was].sort().join()) continue;
    if (!now.length) q.append(key, '');
    for (const v of now) q.append(key, v);
  }
  for (const w of f.where) q.append('where', w);
  if (f.minPrice !== null) q.append('min_price', String(f.minPrice));
  if (f.maxPrice !== null) q.append('max_price', String(f.maxPrice));
  if (f.beds !== null) q.append('beds', String(f.beds));
  if (f.area !== null) q.append('area', String(f.area));
  if (f.parking) q.append('parking', f.parking);
  for (const [id, km] of f.near) q.append(id === 'station' ? 'station' : `near.${id}`, String(km));
  if (f.kwh !== null) q.append('kwh', String(f.kwh));
  if (conditionKey(f.condition)) q.append('condition', conditionKey(f.condition));
  if (f.minSun !== null) q.append('min_sun', String(f.minSun));
  if (f.sort !== base.sort) q.append('sort', f.sort);
  if (f.page > 1) q.append('page', String(f.page));
  for (const [k, v] of Object.entries(extra)) q.append(k, v);
  if (f.c) q.append('c', f.c);
  const s = q.toString();
  return s ? `${screen.path}?${s}` : screen.path;
}

function sameAs(a: Filters, b: Filters): boolean {
  const key = (f: Filters) => JSON.stringify(Object.entries({ ...f, page: 0 }).filter(([k]) => k !== 'c').map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v]));
  return key(a) === key(b);
}

export function isDefault(f: Filters, screen: Screen): boolean {
  return sameAs(f, start(screen));
}
