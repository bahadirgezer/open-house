// Read the checks the run verified against the ads and photos. Ignore malformed entries.

import { isHttps } from './html.ts';

/** Show checks from the same score as the room reading. */
export const CHECKS_FROM = 65;

export type Place = { listing: string | null; words: string } | { url: string };
export interface Check { remark: string; check: string; where: Place[] }

const line = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.replace(/\s+/g, ' ').trim() : null);

function placeOf(w: unknown): Place | null {
  if (!w || typeof w !== 'object') return null;
  const { listing, words, url } = w as Record<string, unknown>;
  const said = line(words);
  return isHttps(url) ? { url } : said ? { listing: typeof listing === 'string' ? listing : null, words: said } : null;
}

/** The entries of a verdict, from its answer as stored. Older verdicts have no checks. */
export function checksOf(raw: unknown): Check[] {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try { v = JSON.parse(raw); } catch { return []; }
  }
  const some = v && typeof v === 'object' ? (v as { checks?: unknown }).checks : null;
  return (Array.isArray(some) ? some : []).slice(0, 5).flatMap((c: Record<string, unknown> | null): Check[] => {
    const remark = line(c?.remark), check = line(c?.check), where = (Array.isArray(c?.where) ? c.where : []).slice(0, 2).map(placeOf);
    return remark && check && where.length && where.every((w) => w !== null) ? [{ remark, check, where: where as Place[] }] : [];
  });
}
