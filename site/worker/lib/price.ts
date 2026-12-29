// Add the purchases named in the ad (house/price.py). Keep the box for price per m²,
// price changes, hunt budgets and matching homes.

import { euro } from './html.ts';
import { ASKED, PLACE_KINDS, type PlaceKind } from './parking.ts';

/** Displayed total, also used to sort lists. */
export const PAY = (p: string): string => `(${p}.price + ${p}.extra)`;
/** A maximum price excludes optional purchases. */
export const LEAST = (p: string): string => `(${p}.price + ${p}.extra_must)`;

const WHATS = ['place', 'store', 'furniture', 'other'] as const;
export interface Extra { what: (typeof WHATS)[number]; kind: PlaceKind | null; price: number; must: boolean | null }

/** Count each purchase once after setting the asking price. Prefer compulsory purchases,
 *  then indoor parking, then the cheaper space. Keep the last total when all ads have gone. */
export const EXTRAS = (ids: string): string => `WITH said AS (
    SELECT l.property_id AS home, l.price AS box, CASE WHEN ${ASKED('l', 'a')} THEN a.on_top ELSE json_extract(l.data, '$.on_top') END AS on_top
    FROM listings l LEFT JOIN ad_on_top a ON a.key = l.key WHERE l.gone = 0 AND l.property_id IN (${ids})),
  sold AS (
    SELECT s.home, s.box, json_extract(e.value, '$.what') AS what, json_extract(e.value, '$.kind') AS kind, json_extract(e.value, '$.price') AS price, json_extract(e.value, '$.must') AS must,
      json_extract(e.value, '$.held') AS held
    FROM said s, json_each(CASE WHEN json_valid(s.on_top) THEN CASE WHEN json_type(s.on_top) = 'array' THEN s.on_top END END) e WHERE e.type = 'object'),
  valued AS (
    SELECT *, CASE kind ${PLACE_KINDS.map((k, n) => `WHEN '${k}' THEN ${n}`).join(' ')} ELSE 0 END AS worse
    FROM sold WHERE what IN (${WHATS.map((w) => `'${w}'`).join(', ')}) AND typeof(price) = 'integer' AND price > 0 AND price < 1000000),
  ranked AS (
    SELECT v.home, v.what, v.kind, v.price, MIN(v.worse) OVER (PARTITION BY v.home, v.what, v.price) AS better, MAX(v.must) OVER (PARTITION BY v.home, v.what) AS must,
      MAX(COALESCE(v.held, 0) = 1 AND v.box <= h.price) OVER (PARTITION BY v.home, v.what) AS held,
      ROW_NUMBER() OVER (PARTITION BY v.home, v.what ORDER BY COALESCE(v.must, 0) DESC, v.worse, v.price) AS n
    FROM valued v JOIN properties h ON h.id = v.home),
  counted AS (
    SELECT home, what, CASE WHEN what = 'place' THEN CASE better ${PLACE_KINDS.map((k, n) => `WHEN ${n} THEN '${k}'`).join(' ')} END END AS kind, price, must
    FROM ranked WHERE n = 1 AND COALESCE(held, 0) = 0 AND (must = 1 OR (what = 'place' AND better < ${PLACE_KINDS.indexOf('open')}))),
  now AS (
    SELECT h.id, COALESCE(SUM(c.price), 0) AS extra, COALESCE(SUM(CASE WHEN c.must = 1 THEN c.price END), 0) AS musts,
      CASE WHEN COUNT(c.price) > 0 THEN json_group_array(json_object('what', c.what, 'kind', c.kind, 'price', c.price, 'must', c.must)) END AS extras
    FROM properties h LEFT JOIN counted c ON c.home = h.id
    WHERE h.id IN (${ids}) AND EXISTS (SELECT 1 FROM listings l WHERE l.property_id = h.id AND l.gone = 0) GROUP BY h.id)
  UPDATE properties SET extra = now.extra, extra_must = now.musts, extras = now.extras FROM now
  WHERE now.id = properties.id AND (properties.extra <> now.extra OR properties.extra_must <> now.musts OR properties.extras IS NOT now.extras)`;

/** Read the breakdown in display order, ignoring invalid entries. */
export function extrasOf(raw: unknown): Extra[] {
  let v: unknown = raw;
  if (typeof raw === 'string') try { v = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(v)) return [];
  return v.flatMap((e: Record<string, unknown> | null): Extra[] => {
    const { what, kind, price, must } = e ?? {};
    if (!WHATS.includes(what as Extra['what']) || typeof price !== 'number' || !Number.isInteger(price) || price <= 0) return [];
    return [{ what: what as Extra['what'], kind: PLACE_KINDS.includes(kind as PlaceKind) ? (kind as PlaceKind) : null, price, must: must === 1 || must === true ? true : must === 0 || must === false ? false : null }];
  }).sort((a, b) => WHATS.indexOf(a.what) - WHATS.indexOf(b.what));
}

/** Add the extras only when the asking price is known. */
export function payOf(p: { price?: unknown; extra?: unknown }): number | null {
  const box = p.price === null || p.price === undefined || p.price === '' ? NaN : Number(p.price);
  return Number.isFinite(box) ? box + (typeof p.extra === 'number' ? p.extra : 0) : null;
}

/** Show parking as part of the total only when the asking price is known. */
export const placeIn = (p: { price?: unknown; extras?: unknown }): Extra | undefined => (payOf({ price: p.price }) === null ? undefined : extrasOf(p.extras).find((e) => e.what === 'place'));

/** What each is called beside its amount. */
export const nameOf = (e: Extra): string => (e.what === 'place' ? (e.kind === 'closed' ? 'garage' : e.kind === 'open' ? 'place outside' : 'parking') : e.what === 'store' ? 'cellar' : e.what === 'furniture' ? 'furniture' : 'extras');

/** Show the parts below the total. The home’s page spells out compulsory purchases. */
export function splitWords(p: { price?: unknown; extras?: unknown }, full = false): string {
  const parts = extrasOf(p.extras), box = payOf({ price: p.price });
  if (!parts.length || box === null) return '';
  const said = (e: Extra) => (e.must === false ? ', optional' : full && e.must ? ', must be bought' : '');
  return [euro(box), ...parts.map((e) => `${euro(e.price)} ${nameOf(e)}${said(e)}`)].join(' + ');
}

/** Name the extras beside the total in a notification. */
export function withWords(extras: unknown): string {
  const names = extrasOf(extras).map((e) => `the ${nameOf(e)}`);
  return names.length ? `with ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)}` : '';
}
