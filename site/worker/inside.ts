// A home outside its hunt's search, and why. The run's own rule (house/config.py
// Search.why_out, through house/scope.py outside), by the fixture both sides read (tests/fixtures/search.json),
// so the site never says a home is outside a search the run reads it inside, nor the other way round. A field
// the home does not have fails nothing, and the first check it fails is the reason. A hunt with no search yet
// (store.ts NO_SCOPE, version 0) asks none of those five. Then each of the hunt's places with a limit, in the
// order of importance: a home farther than a limit, by the judges' km, is
// outside too (tests/fixtures/places.json); one with no pin never is. store.ts searchWhere is the same rule in
// the lists' SQL.

import { listed, possessive, several } from './crew.ts';
import { count } from './lib/html.ts';
import { kmBeside, limitWords } from './lib/draw.ts';
import { distances, kmTo, pastLimit, spoken, tenthsBy, type Place } from './lib/places.ts';
import type { Scope } from './store.ts';

export type Why = { kind: 'area' } | { kind: 'above'; price: number } | { kind: 'below'; price: number } | { kind: 'bedrooms'; min: number } | { kind: 'type' }
  /** Farther than a place's limit: the place by its name, the judges' km to its nearest location, and the limit. The km
   *  is null for a pin beyond 100 km of both cities, of which no km is said, as How far says none (lib/places.ts distances). */
  | { kind: 'far'; place: string; km: number | null; limitKm: number };
export interface Facts { postcode: string | null; price: number | null; bedrooms: number | null; type: string | null }

/** The types the run knows (house/config.py TYPES). A search's `[]` is every one of them; a type the run
 *  does not know, "" included, is outside every search; and a search of none of them lets no typed home in. */
const TYPES = ['house', 'apartment'];

/** Why the home is outside the hunt's search, its places' limits included, or null when it is in it. */
export function outside(home: Facts & { lat: number | null; lon: number | null }, search: { version: number; scope: Scope }, places: Place[]): Why | null {
  const why = search.version > 0 ? outsideScope(home, search.scope) : null;
  if (why || home.lat === null || home.lon === null) return why;
  for (const p of places) {
    if (p.limitKm === null) continue;
    const { km } = kmTo(p, home.lat, home.lon);
    if (pastLimit(km, p.limitKm)) return { kind: 'far', place: p.name, km: distances(home.lat, home.lon, []) ? km : null, limitKm: p.limitKm };
  }
  return null;
}

/** The search's five checks, in their order. */
function outsideScope(home: Facts, search: Scope): Why | null {
  const { postcode, price, bedrooms, type } = home;
  if (postcode !== null && !(search.postcodes ?? []).includes(postcode)) return { kind: 'area' };
  const highest = search.price_max ?? null, lowest = search.price_min ?? null, least = search.bedrooms_min ?? null;
  if (price !== null) {
    if (highest !== null && price > highest) return { kind: 'above', price: highest };
    if (lowest !== null && price < lowest) return { kind: 'below', price: lowest };
  }
  if (bedrooms !== null && least !== null && bedrooms < least) return { kind: 'bedrooms', min: least };
  const asked = search.types?.length ? search.types : TYPES;
  if (type !== null && !TYPES.filter((t) => asked.includes(t)).includes(type)) return { kind: 'type' };
  return null;
}

/** A bound as the search shows it: "€ 350.000", and "€ 0" for a bound of nothing (lib/html.ts euro says
 *  "price unknown" there, which a bound is not). */
const bound = (n: number) => `€ ${count(n)}`;
/** "you", "they" and "Mom & Dad" search; "Lena" searches: a name that joins several people (crew.ts several). */
const search = (you: string) => (you === 'you' || you === 'they' || several(you) ? 'search' : 'searches');

/** How a km and a limit are written: as the site writes them on screen (KM_SHOWN: "3,4 km", "4,5 km"), or as a screen
 *  reader is to say them (KM_SAID: "3.4 km"), for saidTwice (lib/html.ts). */
export interface KmWords { km: (k: number, limitKm: number) => string; limit: (k: number) => string }
// Each read when called, never as this module loads: numbers.ts reads this module, and store.ts numbers.ts, while
// lib/draw.ts may still be loading.
export const KM_SHOWN: KmWords = { km: (k, l) => kmBeside(k, l), limit: (k) => limitWords(k) };
export const KM_SAID: KmWords = { km: (k, l) => spoken(k, 'km', tenthsBy(k, l)), limit: (k) => spoken(k, 'km') };

/** Why, from the reader's side: `your` is "your", "Mom & Dad’s" or, in a strip's line, "their"; `you`
 *  "you", "Mom & Dad" or "they". The search's places follow "outside … area" when it has one to three. `say`: how its
 *  km are written (KmWords). */
export function whyWords(why: Why, w: { your: string; you: string }, places: string[] = [], say: KmWords = KM_SHOWN): string {
  switch (why.kind) {
    case 'area': return `outside ${w.your} area${places.length >= 1 && places.length <= 3 ? `, ${listed(places)}` : ''}`;
    case 'above': return `above ${w.your} price, up to ${bound(why.price)}`;
    case 'below': return `below ${w.your} price, from ${bound(why.price)}`;
    case 'bedrooms': return `fewer bedrooms than ${w.your} search, from ${why.min}`;
    case 'type': return `not a type ${w.you} ${search(w.you)}`;
    case 'far': return why.km === null
      ? `far from Flanders and Brussels, farther than ${possessive(why.place)} ${say.limit(why.limitKm)} limit`
      : `${say.km(why.km, why.limitKm)} from ${why.place}, ${shortWhy(why, w, say)}`;
  }
}

/** The same, without its bound or places: where a status line ends with it ("On your shortlist, above your price"). */
export function shortWhy(why: Why, w: { your: string; you: string }, say: KmWords = KM_SHOWN): string {
  switch (why.kind) {
    case 'area': return `outside ${w.your} area`;
    case 'above': return `above ${w.your} price`;
    case 'below': return `below ${w.your} price`;
    case 'bedrooms': return `fewer bedrooms than ${w.your} search`;
    case 'type': return whyWords(why, w);
    case 'far': return `farther than its ${say.limit(why.limitKm)} limit`;
  }
}
