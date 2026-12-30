// Apply the percentage from house/vat.py while the ad still contains the quote.

import { euro } from './html.ts';
import { ASKED } from './parking.ts';

const RATES = [6, 12, 21], PARTS = ['whole', 'building', 'unsaid'] as const;
// The rate that Belgium gives a buyer's only home, and the largest living area for it. house/vat.py has the same two.
const OWN = 6, OWN_MOST_M2 = 175;
// What the run said last of the buyer: config/my.toml only_home, by way of store.ts `startRun`.
const ONLY_HOME = `EXISTS (SELECT 1 FROM settings WHERE key = 'only_home' AND value = 'true')`;

/** A null price marks a conditional rate. Set most for an upper bound, and own where the buyer's lower rate is the one counted. */
export interface Vat { price: number | null; most: boolean; rate: number | null; lower: number | null; part: (typeof PARTS)[number]; own: boolean }

// A change of more than 5% can mean the price now includes or excludes VAT.
const STILL = `(a.box IS NULL OR l.price IS NULL OR CASE a.vat
  WHEN 'on_top' THEN l.price * 100 <= a.box * 105 WHEN 'in_price' THEN l.price * 100 >= a.box * 95 ELSE 1 END)`;

/** Count VAT once per home. Prefer the higher rate, then an exact amount. Skip VAT already included. A buyer who gets the lower rate pays it on the same part of the price. */
export const VATS = (ids: string): string => `SELECT home, part, CASE WHEN own AND per_cent IS NOT NULL THEN ${OWN} ELSE rate END AS rate,
      CASE WHEN own AND rate IS NULL AND (part = 'whole' OR per_cent < 21) THEN 0 ELSE most END AS most,
      CAST(ROUND(box * per_cent / 100 * CASE WHEN own THEN ${OWN}.0 / COALESCE(rate, 21) ELSE 1 END) AS INTEGER) AS price,
      CASE WHEN lower < COALESCE(rate, 21) AND NOT (own AND per_cent IS NOT NULL) THEN lower END AS lower, own FROM (
    SELECT *, COALESCE(lower = ${OWN}, 0) AND m2 <= ${OWN_MOST_M2} AND ${ONLY_HOME} AS own FROM (
      SELECT l.property_id AS home, h.price AS box, MAX(COALESCE(h.living_m2, 0), COALESCE((SELECT MAX(CAST(json_extract(o.data, '$.living_m2') AS REAL)) FROM listings o WHERE o.property_id = h.id AND o.gone = 0), 0)) AS m2, CASE a.vat WHEN 'on_top' THEN a.rate END AS rate, a.part, a.most, a.per_cent,
        MIN(CASE a.vat WHEN 'on_top' THEN COALESCE(a.lower, a.rate) WHEN 'unsaid' THEN a.lower END) OVER (PARTITION BY l.property_id) AS lower,
        MAX(a.vat = 'in_price' AND l.price <= h.price) OVER (PARTITION BY l.property_id) AS held,
        ROW_NUMBER() OVER (PARTITION BY l.property_id ORDER BY a.per_cent IS NULL, COALESCE(a.rate, 21) DESC, a.most, a.per_cent, l.key) AS n
      FROM listings l JOIN ad_vat a ON a.key = l.key JOIN properties h ON h.id = l.property_id
      WHERE l.gone = 0 AND h.price > 0 AND l.property_id IN (${ids}) AND ${STILL} AND instr(json_extract(l.data, '$.description'), a.quote) > 0)
    WHERE n = 1 AND COALESCE(held, 0) = 0 AND (per_cent IS NOT NULL OR lower IS NOT NULL))`;

export function vatOf(raw: unknown): Vat | null {
  let v: unknown = raw;
  if (typeof raw === 'string') try { v = JSON.parse(raw); } catch { return null; }
  const e = (Array.isArray(v) ? v : []).find((x) => x?.what === 'vat') as Record<string, unknown> | undefined;
  if (!e) return null;
  const rate = (n: unknown) => (RATES.includes(n as number) ? (n as number) : null), price = typeof e.price === 'number' && Number.isInteger(e.price) && e.price > 0 ? e.price : null;
  return price === null && rate(e.lower) === null ? null
    : { price, most: e.most === 1 || e.most === true, rate: rate(e.rate), lower: rate(e.lower), part: PARTS.includes(e.part as Vat['part']) ? (e.part as Vat['part']) : 'unsaid', own: e.own === 1 };
}

export function vatWords(v: Vat, full = false): string {
  const some = v.own ? '6% as your only home' : v.lower ? `${v.lower}% for some buyers` : '';
  if (v.price === null) return `VAT may come on top${full && some ? `, ${some}` : ''}`;
  const of = [`${v.rate ? `${v.rate}%` : 'rate not said'}${v.part === 'building' ? ' on the building' : ''}`, v.own ? 'as your only home' : v.rate === 6 ? 'under conditions' : some].filter(Boolean).join(', ');
  return `${v.most ? 'at most ' : ''}${euro(v.price)} VAT${full ? ` (${of})` : ''}`;
}

// ---------------------------------------------------------------- a judge's answer

const KINDS = ['on_top', 'in_price', 'none', 'unsaid'];
/** Validate facts.vat before binding the values to the insert. */
export function vatSaid(raw: unknown): [key: string, ...rest: Array<string | number | null>] | null {
  const s = (raw as { facts?: { vat?: Record<string, unknown> | null } | null } | null | undefined)?.facts?.vat;
  if (!s || typeof s !== 'object') return null;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
  const top = s.per_cent === null ? s.vat !== 'on_top' : s.vat === 'on_top' && typeof s.per_cent === 'number' && s.per_cent > 0 && s.per_cent < 22;
  const holds = typeof s.listing === 'string' && KINDS.includes(s.vat as string) && (s.rate === null || RATES.includes(s.rate as number)) && (s.lower === null || s.lower === 6 || s.lower === 12)
    && PARTS.includes(s.part as Vat['part']) && top && typeof s.most === 'boolean' && typeof s.quote === 'string' && s.quote !== '' && whole(s.chars) && whole(s.edition)
    && (s.box === null || whole(s.box));
  return holds ? [s.listing as string, s.vat as string, s.rate as number | null, s.lower as number | null, s.part as string, s.per_cent as number | null, s.most ? 1 : 0, s.quote as string,
    s.chars as number, s.edition as number, s.box as number | null] : null;
}

const SAID = Array.from({ length: 12 }, (_, n) => `?${n + 2}`).join(', ');          // ?1 is the ad's key

/** Keep the first answer while the text and price still support it. */
export const vatStatement = (db: D1Database, said: NonNullable<ReturnType<typeof vatSaid>>, verdict: string, at: number): D1PreparedStatement => db.prepare(
  `INSERT INTO ad_vat (key, vat, rate, lower, part, per_cent, most, quote, chars, edition, box, said_by, at)
     SELECT l.key, ${SAID} FROM listings l WHERE l.key = ?1 AND length(json_extract(l.data, '$.description')) = ?9
       AND instr(json_extract(l.data, '$.description'), ?8) > 0 AND NOT EXISTS (SELECT 1 FROM ad_vat a WHERE a.key = l.key AND ${ASKED('l', 'a')} AND ${STILL})
   ON CONFLICT(key) DO UPDATE SET vat = excluded.vat, rate = excluded.rate, lower = excluded.lower, part = excluded.part, per_cent = excluded.per_cent, most = excluded.most,
     quote = excluded.quote, chars = excluded.chars, edition = excluded.edition, box = excluded.box, said_by = excluded.said_by, at = excluded.at`).bind(...said, verdict, at);
