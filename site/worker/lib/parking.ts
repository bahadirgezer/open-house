// What is known of a home's parking, for the row he marks it on: it says what is known. The judges
// score seven sides and weigh what the guidance says of a garage inside Place; Parking gets no
// score. It says the judges' reading of the ad where there is one (the verdict's facts,
// schema/verdict.schema.json), else what an ad's details list, else that nothing says, and only
// what is true: "Not in the ad" where the judges read the ad for parking, "Not in the ad's
// details" where only the details were read (a verdict from before the facts, or none at all).
// The details alone never say "Included": a place they list may be sold on top.

import { euro } from './html.ts';

/** The judges' reading of the ad's parking, from a verdict's own JSON (`raw`), with the price it
 *  names for a place on top. Null where the verdict has no facts or they break the contract. */
export interface ParkingFact { parking: 'included' | 'extra' | 'none' | 'unknown'; price: number | null }

const KINDS: ReadonlyArray<ParkingFact['parking']> = ['included', 'extra', 'none', 'unknown'];

export function factOf(raw: unknown): ParkingFact | null {
  let v: unknown;
  try { v = typeof raw === 'string' ? JSON.parse(raw) : null; } catch { return null; }
  const f = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>).facts : null;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const { parking, parking_price: p } = f as Record<string, unknown>;
  if (!KINDS.includes(parking as ParkingFact['parking'])) return null;
  // As store.ts catchesOf reads it for his list's rows: a whole number of euros, only with "extra".
  const price = parking === 'extra' && typeof p === 'number' && Number.isInteger(p) && p > 0 && p < 10_000_000 ? p : null;
  return { parking: parking as ParkingFact['parking'], price };
}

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

/** The Parking row: a word where the judge's rows draw their four dots, or null where nothing is
 *  known (drawn as the other rows draw an unknown), and the line under it. */
export interface ParkingSaid { word: string | null; note: string }

export function parkingSaid(fact: ParkingFact | null, listed: Listed | null): ParkingSaid {
  const what = listed ? listedWords(listed) : '';
  if (fact?.parking === 'included') return { word: 'Included', note: what || 'The ad says one comes with it' };
  if (fact?.parking === 'extra') {
    return { word: fact.price ? `+ ${euro(fact.price)}` : 'Extra', note: what ? `${what}, on top of the price` : 'On top of the price' };
  }
  // A "none" the details contradict is not said: the row says what one ad lists, which is true.
  if (fact?.parking === 'none' && !what) return { word: 'None', note: 'The ad says there is none' };
  if (what) return { word: 'Yes', note: `${what}, in the ad's details` };
  if (listed) return { word: 'None', note: 'The ad\'s details list none' };
  return { word: null, note: fact?.parking === 'unknown' ? 'Not in the ad' : 'Not in the ad\'s details' };
}
