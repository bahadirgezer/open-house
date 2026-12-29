// The Garage filter, the list and the home's page use the same evidence. Parking has no score.

import { euro } from './html.ts';

/** Inside; outside; or a place of which nobody says which. */
export type PlaceKind = 'closed' | 'unsaid' | 'open';
export const PLACE_KINDS: readonly PlaceKind[] = ['closed', 'unsaid', 'open'];
/** In the price; on top of it, by choice or not, to buy or to rent; or the building has places and nothing says whether one goes with the home. */
export type PlaceHow = 'included' | 'extra' | 'unsaid';
const HOWS: readonly PlaceHow[] = ['included', 'extra', 'unsaid'];
export interface CarPlace { kind: PlaceKind; how: PlaceHow; price: number | null }

/** The judges' reading of the ad's parking, from a verdict's own JSON (`raw`), with the price it
 *  names for a place on top. Null where the verdict has no facts or they break the contract. `asked`: whether this judge was asked
 *  which kind of place it is. */
export interface ParkingFact { parking: 'included' | 'extra' | 'none' | 'unknown'; price: number | null; kind: PlaceKind | null; asked: boolean }

const KINDS: ReadonlyArray<ParkingFact['parking']> = ['included', 'extra', 'none', 'unknown'];

const parsed = (raw: unknown): unknown => { try { return typeof raw === 'string' ? JSON.parse(raw) : null; } catch { return null; } };
export function factOf(raw: unknown): ParkingFact | null {
  const v = parsed(raw);
  return factIn(v && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify((v as Record<string, unknown>).facts ?? null) : null);
}
/** The same from the verdict's facts alone, as JSON. */
export function factIn(facts: unknown): ParkingFact | null {
  const f = parsed(facts);
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const { parking, parking_price: p, parking_kind: k } = f as Record<string, unknown>;
  if (!KINDS.includes(parking as ParkingFact['parking'])) return null;
  // A whole number of euros, only with "extra".
  const price = parking === 'extra' && typeof p === 'number' && Number.isInteger(p) && p > 0 && p < 10_000_000 ? p : null;
  const kind = (parking === 'included' || parking === 'extra') && PLACE_KINDS.includes(k as PlaceKind) ? (k as PlaceKind) : null;
  return { parking: parking as ParkingFact['parking'], price, kind, asked: k !== undefined };
}

/** A place, a statement that there is none, or no information. */
export type Said = CarPlace | 'none' | null;
/** A separate reading applies while the length and any quoted words still match. */
export const ASKED = (l: string, a: string): string => `(${a}.key IS NOT NULL AND ${a}.chars = length(json_extract(${l}.data, '$.description')) AND (${a}.quote IS NULL OR instr(json_extract(${l}.data, '$.description'), ${a}.quote) > 0))`;
/** An explicit null clears any earlier garage claim. */
export const SAID = (l: string, a: string): string => `CASE WHEN ${ASKED(l, a)}
    THEN json_object('kind', ${a}.kind, 'how', ${a}.how, 'price', ${a}.price) WHEN json_type(${l}.data, '$.parking_said') IN ('object', 'null') THEN json_extract(${l}.data, '$.parking_said')
    ELSE CASE json_extract(${l}.data, '$.garage_said') WHEN 'yes' THEN '{"kind":"closed","how":"included"}' WHEN 'extra' THEN '{"kind":"closed","how":"extra"}' WHEN 'no' THEN '{"how":"none"}' END END`;

export function saidOf(raw: unknown): Said {
  let v: unknown = raw;
  if (typeof raw === 'string') try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { kind, how, price } = v as Record<string, unknown>;
  if (how === 'none') return 'none';
  if (!PLACE_KINDS.includes(kind as PlaceKind) || !HOWS.includes(how as PlaceHow)) return null;
  return { kind: kind as PlaceKind, how: how as PlaceHow, price: how !== 'included' && typeof price === 'number' && Number.isInteger(price) && price > 0 && price < 10_000_000 ? price : null };
}

/** The place that says whether a home has a garage: one inside before one that may be, and that before one outside; then the one that asks least of the
 *  buyer; then the cheapest (house/parking.py best). Of two ads' places see `told`. */
export function bestPlace(places: readonly CarPlace[]): CarPlace | null {
  const rank = (p: CarPlace) => [PLACE_KINDS.indexOf(p.kind), HOWS.indexOf(p.how), p.price ?? Infinity];
  return [...places].sort((x, y) => { const [a, b] = [rank(x), rank(y)]; const i = a.findIndex((n, k) => n !== b[k]); return i < 0 ? 0 : a[i]! - b[i]!; })[0] ?? null;
}

/** An ad as its home's parking is read from it. `gone`: taken off its site. */
export interface ParkingAd { gone?: unknown; data: Record<string, unknown>; said: Said }
/** `place`: what can be had, null when nothing can or nothing says; `none`: somebody says there is none; `by`: who says it, `older` an ad taken off its site;
 *  `outside`: of a place nobody else says it of, the form does. */
export interface Parked { place: CarPlace | null; none: boolean; by: 'judges' | 'words' | 'form' | 'older' | null; outside?: true }

/** Each ad that is on its site; every one once none is. */
export const onSite = <T extends { gone?: unknown }>(ads: readonly T[]): readonly T[] => { const up = ads.filter((a) => !a.gone); return up.length ? up : ads; };

/** What some ads say together: by their words, and which kind of place their forms count. */
function told(ads: readonly ParkingAd[]) {
  const forms = ads.map((a) => listedOf([a.data])).filter((l) => l !== null);
  const form: PlaceKind | null = forms.some((l) => l.garage + l.indoor > 0) ? 'closed' : forms.some((l) => l.outdoor > 0) ? 'open' : null;
  const each = ads.flatMap((a) => (a.said && a.said !== 'none' ? [a.said] : [])), first = bestPlace(each);
  // Of one place that one ad names and another sells, the ad that says its price knows more.
  const words = first?.how === 'included' ? bestPlace(each.filter((p) => p.kind === first.kind && p.how === 'extra' && p.price !== null)) ?? first : first;
  // Of a place the words leave open the form may say that it is inside; that it is outside is not believed of the form alone, for that would hide the home
  // from Garage, and some such places cost what none in the open air does. And a driveway the words name beside a garage the form counts is no word
  // against that garage; a place outside that they sell is most likely the one the form has in the wrong box.
  const both = words?.kind === 'open' && words.how !== 'extra' && form === 'closed';
  const place: CarPlace | null = both ? { kind: 'closed', how: 'unsaid', price: null } : words ? { ...words, kind: words.kind === 'unsaid' && form === 'closed' ? 'closed' : words.kind } : form ? { kind: form, how: 'unsaid', price: null } : null;
  return { place, words: words !== null, by: (words && !both ? 'words' : 'form') as 'words' | 'form', none: ads.some((a) => a.said === 'none'), forms: forms.length > 0,
    ...(place?.kind === 'unsaid' && form === 'open' ? { outside: true as const } : {}) };
}

/** What a home has for a car. An ad that was taken off its site speaks only where those on theirs say nothing. PARKED says the same in SQL, for the
 *  filter; lib/parking.test.ts holds the two together. */
export function parkedOf(fact: ParkingFact | null, all: readonly ParkingAd[]): Parked {
  const now = told(onSite(all)), ever = told(all), named = fact?.parking === 'included' || fact?.parking === 'extra' ? fact.parking : null;
  if (named && fact!.kind) return { place: { kind: fact!.kind, how: named, price: fact!.price }, none: false, by: 'judges' };
  if (fact?.asked && fact.parking === 'none') return { place: null, none: true, by: 'judges' };
  if (now.words) {
    // A judge can supply a missing price or say whether a space in the building goes with this home.
    const place = now.place!, useVerdict = named && now.by === 'words' && (place.how === 'unsaid' || named === 'extra');
    return { place: useVerdict ? { kind: place.kind, how: named, price: fact!.price ?? place.price } : place, none: false, by: now.by, ...(now.outside ? { outside: true } : {}) };
  }
  if (named) return { place: { kind: now.place?.kind ?? ever.place?.kind ?? 'unsaid', how: named, price: fact!.price }, none: false, by: 'judges' };
  if (fact?.parking === 'none' || now.none) return { place: null, none: true, by: now.none ? 'words' : 'judges' };
  if (now.place) return { place: now.place, none: false, by: 'form' };
  if (ever.place) return { place: ever.place, none: false, by: 'older' };
  return { place: null, none: ever.none || ever.forms, by: ever.none ? 'older' : ever.forms ? 'form' : null };
}

/** The kind of place a home has ('closed', 'unsaid', 'open'), 'none', or NULL where nothing says: parkedOf in SQL. `raw`: the verdict's own JSON; `l`: the
 *  home's ads folded into one row (PARKED_ADS). */
export const PARKED = (raw: string, l: string): string => {
  const fact = (k: string) => `(CASE WHEN json_valid(${raw}) THEN CASE WHEN json_type(${raw}, '$.facts') = 'object' THEN json_extract(${raw}, '$.facts.${k}') END END)`;
  const named = `COALESCE(${fact('parking')} IN ('included', 'extra'), 0)`;
  const told = (p: string) => `CASE WHEN ${l}.${p}_closed = 1 THEN 'closed' WHEN ${l}.${p}_unsaid = 1 THEN CASE WHEN ${l}.${p}_inside = 1 THEN 'closed' ELSE 'unsaid' END
      WHEN ${l}.${p}_open = 1 THEN CASE WHEN ${l}.${p}_inside = 1 AND (${l}.${p}_free = 1 OR ${l}.${p}_sold = 0) THEN 'closed' ELSE 'open' END WHEN ${l}.${p}_inside = 1 THEN 'closed' WHEN ${l}.${p}_outside = 1 THEN 'open' END`;
  return `(CASE WHEN ${named} AND ${fact('parking_kind')} IN (${PLACE_KINDS.map((k) => `'${k}'`).join(', ')}) THEN ${fact('parking_kind')}
    WHEN ${fact('parking')} = 'none' AND json_type(${raw}, '$.facts.parking_kind') IS NOT NULL THEN 'none'
    WHEN ${l}.now_closed = 1 OR ${l}.now_unsaid = 1 OR ${l}.now_open = 1 THEN ${told('now')}
    WHEN ${named} THEN COALESCE(${told('now')}, ${told('ever')}, 'unsaid')
    WHEN ${fact('parking')} = 'none' OR ${l}.now_none = 1 THEN 'none'
    ELSE COALESCE(${told('now')}, ${told('ever')}, CASE WHEN ${l}.ever_none = 1 OR ${l}.ever_form = 1 THEN 'none' END) END)`;
};
/** What the ads of each home say, folded into one row a home, for PARKED: `now_` of those on their sites, else of all; `ever_` of all. What an ad says is
 *  worked out once an ad (MATERIALIZED): written out in each column it made a long list some fifteen times slower. */
export const PARKED_ADS = ((): string => {
  const of: Array<[string, string]> = [...PLACE_KINDS.map((k): [string, string] => [k, `kind = '${k}'`]), ['free', `kind = 'open' AND how = 'included'`], ['sold', `kind = 'open' AND how = 'extra'`], ['none', `how = 'none'`],
    ['inside', `garage > 0`], ['outside', `parking > COALESCE(garage, 0)`], ['form', `parking IS NOT NULL`]];
  return `(WITH said AS MATERIALIZED (SELECT x.property_id, x.gone, x.garage, x.parking, ${SAID('x', 'y')} AS words FROM listings x LEFT JOIN ad_parking y ON y.key = x.key),
      ads AS MATERIALIZED (SELECT property_id, gone, garage, parking, CASE WHEN json_extract(words, '$.how') IN ('included', 'extra', 'unsaid') THEN json_extract(words, '$.kind') END AS kind,
        json_extract(words, '$.how') AS how FROM said)
    SELECT property_id, ${of.flatMap(([name, test]) => [`COALESCE(MAX(CASE WHEN gone = 0 THEN COALESCE(${test}, 0) END), MAX(COALESCE(${test}, 0))) AS now_${name}`, `MAX(COALESCE(${test}, 0)) AS ever_${name}`]).join(', ')}
    FROM ads GROUP BY property_id)`;
})();

/** One ad's details: its garage boxes, indoor places and outdoor places. */
export interface Listed { garage: number; indoor: number; outdoor: number }

/** A count as a source states it: a whole number from 0, or true for one. Anything else (missing,
 *  false, a source's "None", a negative or a fraction) states nothing. */
function count(raw: unknown): number | null {
  if (raw === true) return 1;
  if (raw === null || raw === undefined || raw === false || raw === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** What the ads' details list, read ad by ad: the ad that lists the most places, as it lists them
 *  Two ads that each list the home's one garage, one as a box and one as an indoor place, make one
 *  garage, never two. Between ads that list as many, the one that names more garage boxes, then
 *  more indoor places: one place two ads name differently is called by its more covered name,
 *  whichever ad comes first, so two homes' facts compare alike (pages/same.ts). Null when no ad
 *  states any of the three. */
export function listedOf(ads: ReadonlyArray<Record<string, unknown>>): Listed | null {
  const rank = (l: Listed) => [l.garage + l.indoor + l.outdoor, l.garage, l.indoor];
  const above = (x: Listed, y: Listed) => {
    const [a, b] = [rank(x), rank(y)];
    const i = a.findIndex((v, k) => v !== b[k]);
    return i >= 0 && a[i]! > b[i]!;
  };
  let best: Listed | null = null;
  for (const d of ads) {
    const [garage, indoor, outdoor] = [count(d.garage_box), count(d.parking_indoor), count(d.parking_outdoor)];
    if (garage === null && indoor === null && outdoor === null) continue;
    const one = { garage: garage ?? 0, indoor: indoor ?? 0, outdoor: outdoor ?? 0 };
    if (!best || above(one, best)) best = one;
  }
  return best;
}

/** "1 garage, 2 outdoor places"; empty when the ad lists none of them. */
export function listedWords(l: Listed): string {
  const n = (k: number, one: string) => (k ? `${k} ${one}${k === 1 ? '' : 's'}` : '');
  return [n(l.garage, 'garage'), n(l.indoor, 'indoor place'), n(l.outdoor, 'outdoor place')].filter(Boolean).join(', ');
}

/** What a place is called where no form counts it, and what is still to be asked of it. */
const CALLED: Record<PlaceKind, string> = { closed: 'A garage or a place inside', open: 'A place outside', unsaid: 'A parking place' };
const SHARED: Record<PlaceKind, string> = { closed: 'a garage or places inside', open: 'places outside', unsaid: 'parking places' };
/** The place of a home in words: as the ads' forms count it where they count one of its kind, else what it is called. */
function called({ place }: Parked, ads: readonly ParkingAd[]): string {
  const l = listedOf(onSite(ads).map((a) => a.data)) ?? listedOf(ads.map((a) => a.data)), kind = place!.kind;
  return l && (kind === 'closed' ? l.garage + l.indoor > 0 : kind === 'open' ? l.outdoor > 0 && l.garage + l.indoor === 0 : false) ? listedWords(l) : CALLED[kind];
}
/** What a buyer has to know beside it: that nobody says whether it is inside, or that only an ad taken off its site names it. */
const beside = ({ place, outside, by }: Parked): string => `${place!.kind !== 'unsaid' ? '' : outside ? ', outside by the ad’s form' : ', inside or outside is not said'}${by === 'older' ? ', by an ad no longer on its site' : ''}`;

/** The Parking row: a word where the judge's rows draw their four dots, or null where nothing is
 *  known (drawn as the other rows draw an unknown), and the line under it. */
export interface ParkingSaid { word: string | null; note: string }

/** Parking and Details use the space counted in the total. */
interface Priced { kind: PlaceKind | null; price: number; must: boolean | null }
const inPrice = (p: Priced, ads: readonly ParkingAd[]): string => called({ place: { kind: p.kind ?? 'unsaid', how: 'extra', price: p.price }, none: false, by: 'words' }, ads);

export function parkingSaid(fact: ParkingFact | null, ads: readonly ParkingAd[], priced?: Priced): ParkingSaid {
  const parked = parkedOf(fact, ads), { place, none, by } = parked;
  if (priced) return { word: euro(priced.price), note: `${inPrice(priced, ads)}, in the price above${priced.must ? ', must be bought' : priced.must === false ? ', optional' : ''}${(priced.kind ?? 'unsaid') === 'unsaid' ? beside({ ...parked, place: { kind: 'unsaid', how: 'extra', price: priced.price } }) : ''}` };
  if (place) {
    const what = called(parked, ads), more = beside(parked);
    if (place.how === 'included') return { word: 'Included', note: `${what}${more}` };
    if (place.how === 'extra') return { word: place.price ? `+ ${euro(place.price)}` : 'Extra', note: `${what}, on top of the price${more}` };
    return by === 'words' ? { word: 'Ask', note: `The building has ${SHARED[place.kind]}${more}. The ad does not say whether one comes with the home` } : { word: 'Yes', note: `${what}${more || ', in the ad\'s details'}` };
  }
  // An ad that says "no garage" often adds that one parks in the street: there is none of the home's own.
  if (none) return { word: 'None of its own', note: by === 'form' ? 'The ad\'s details list none' : 'By the ad’s words, no garage and no place comes with it' };
  return { word: null, note: fact?.parking === 'unknown' ? 'Not in the ad' : 'Not in the ad\'s details' };
}

/** Details' line for a garage and parking: the same place in words of its own; empty where nothing says. */
export function parkingLine(fact: ParkingFact | null, ads: readonly ParkingAd[], priced?: Priced): string {
  const parked = parkedOf(fact, ads), { place, none, by } = parked;
  if (priced) return `${inPrice(priced, ads)}, ${euro(priced.price)} of the price`;
  if (!place) return none ? (by === 'form' ? 'None of its own' : 'None of its own, by the ad’s words') : '';
  const how = place.how === 'included' ? ', in the price' : place.how === 'extra' ? (place.price ? `, for ${euro(place.price)} more` : ', at extra cost') : '';
  return `${place.how === 'unsaid' && by === 'words' ? `The building has ${SHARED[place.kind]}` : `${called(parked, ads)}${how}`}${beside(parked)}`;
}
