// What the site knows about each postcode, for the card on the search's map and for its
// colouring: the homes seen there in the last 30 days, his answers on homes there, and the
// median asking price per m² over 90 days with how many homes it rests on. Every number is the
// database's own; a postcode it knows nothing about is left out, and the card says so.

import type { Env } from '../env.ts';
import { ofHunt, once } from '../lib/cache.ts';
import { json } from '../lib/html.ts';
import { huntSql, PLAUSIBLE, standingThumb } from '../store.ts';

export const SEEN_DAYS = 30;
export const PRICE_DAYS = 90;
const DAY = 86_400_000;
/** A postcode as the map knows them: four digits. Anything else in the column is nobody's. */
const FOUR = `GLOB '[1-9][0-9][0-9][0-9]'`;

export interface PostcodeFacts { seen: number; yes: number; no: number; price: number | null; priced: number }

/** Every home not merged away with a postcode of four digits: its postcode, when it was last
 *  seen, and its price per m² when its price and area are plausible. The data alone, worked out
 *  once per change of it (lib/cache.ts); the windows of SEEN_DAYS and PRICE_DAYS are laid on it
 *  at each look, so they move with the clock and not only with the data. */
async function seenHomes(env: Env): Promise<Array<[string, number, number | null]>> {
  return once(env, 'facts:homes', 'data', async () => (await env.DB.prepare(
    `SELECT postcode, last_seen, CASE WHEN ${PLAUSIBLE} THEN CAST(price AS REAL) / living_m2 END AS v
     FROM properties WHERE merged_into IS NULL AND postcode ${FOUR}`,
  ).all<{ postcode: string; last_seen: number; v: number | null }>()).results.map((r) => [r.postcode, Number(r.last_seen), r.v === null ? null : Number(r.v)]));
}

/** The hunt's answers that stand, per postcode: worked out once per change of the data or the answers, per hunt. */
async function answersByPostcode(env: Env, hunt: string): Promise<Array<{ postcode: string; yes: number; no: number }>> {
  return once(env, ofHunt(hunt, 'facts:answers'), 'answers', async () => (await env.DB.prepare(`SELECT postcode, SUM(thumb = 1) AS yes, SUM(thumb = -1) AS no FROM (
      SELECT p.postcode AS postcode, ${standingThumb(huntSql(hunt))} AS thumb FROM properties p WHERE p.merged_into IS NULL AND p.postcode ${FOUR}
    ) WHERE thumb IS NOT NULL GROUP BY postcode`).all<{ postcode: string; yes: number; no: number }>()).results);
}

/** Per postcode: homes seen in SEEN_DAYS, his answers that stand, and the median price per m² of
 *  the homes seen in PRICE_DAYS whose price and area are plausible. The median: the middle value,
 *  or the mean of the middle two, of each postcode's values in order. With no hunt, no answers. */
export async function postcodeFacts(env: Env, hunt: string | null, now: number): Promise<Record<string, PostcodeFacts>> {
  const [homes, answers] = await Promise.all([seenHomes(env), hunt === null ? [] : answersByPostcode(env, hunt)]);
  const out: Record<string, PostcodeFacts> = {};
  const of = (pc: string) => (out[pc] ??= { seen: 0, yes: 0, no: 0, price: null, priced: 0 });
  const values = new Map<string, number[]>();
  for (const [pc, seen, v] of homes) {
    if (seen >= now - SEEN_DAYS * DAY) of(pc).seen += 1;
    if (v !== null && seen >= now - PRICE_DAYS * DAY) (values.get(pc) ?? values.set(pc, []).get(pc)!).push(v);
  }
  for (const r of answers) Object.assign(of(r.postcode), { yes: Number(r.yes), no: Number(r.no) });
  for (const [pc, vs] of values) {
    vs.sort((a, b) => a - b);
    const n = vs.length, lo = Math.floor((n + 1) / 2), hi = Math.floor((n + 2) / 2);
    Object.assign(of(pc), { price: Math.round(lo === hi ? vs[lo - 1]! : (vs[lo - 1]! + vs[hi - 1]!) / 2), priced: n });
  }
  return out;
}

/** GET /search/facts: the same, as the map's script reads it. Never kept (index.ts). The answers of a hunt the owner is not
 *  in (`away`) are its people's own: none are given. */
export async function factsFile(env: Env, at: { hunt: string; away: string | null }, now: number): Promise<Response> {
  return json({ seen_days: SEEN_DAYS, price_days: PRICE_DAYS, postcodes: await postcodeFacts(env, at.away === null ? at.hunt : null, now) });
}
