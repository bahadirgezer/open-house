// The dots of the sun map: for every home whose sides are known, its score and a skyline in short (lib/sun.ts keptOf), as one text. The
// phone keeps it and works out by itself which of the homes have sun at any moment, so a day slid through asks nothing of the site.
//
// The sun counter (lib/cache.ts) changes only when the run writes. The database builds the
// text directly so the Worker needn't read every home. A room edited by hand gets a later
// line that overrides the original, saving a full rebuild on each edit.

import type { Env } from '../env.ts';
import { buildOf } from './cache.ts';
import { MAP } from './filters.ts';
import { mark } from './named.ts';

/** Open the sun map close to one home from its card or page, with the user's last filters
 *  (pages/map.ts toLastMap). `words`: a moment, a room, or the way back to its page. */
export const itsSun = (id: string, lat: number, lon: number, tag?: string, words: Record<string, string> = {}): string =>
  `${MAP.path}?${new URLSearchParams({ last: '1', zoom: '18.5', at: `${Number(lat.toFixed(6))},${Number(lon.toFixed(6))}`, tap: id, sun: 'now', ...words, ...(tag ? { c: tag } : {}) })}`;

const KEY = 'sun:dots';
/** A line: the home, its score or "-", and its dot; a home that has none any more is its id and "-". */
const LINE = (t: string) => `${t}.property_id || ' ' || COALESCE(${t}.score, '-') || ' ' || COALESCE(${t}.dots, '')`;
/** The home it is of, at the address its sun was worked out for: after its ad named another one it has no dot (as lib/sun.ts readSun). */
const HOME = (t: string) => `JOIN properties p ON p.id = ${t}.property_id AND p.address_key IS ${t}.address_key`;
/** A touch is looked for from a minute before the text was made: the two are written by different machines. */
const EARLY = 60_000;

/** The dots, and the tag that names them: null instead of the text where the tag is the one `known` already. */
export async function readDots(env: Env, now: number, known: (tag: string) => boolean = () => false): Promise<{ tag: string; text: string | null }> {
  const db = env.DB;
  const at = await db.prepare(`SELECT v.sun AS n, t.at AS touched, k.version FROM data_version v JOIN (SELECT MAX(at) AS at FROM sun_set) t LEFT JOIN cached k ON k.key = ? WHERE v.one = 1`)
    .bind(KEY).first<{ n: number; touched: number | null; version: string | null }>();
  const version = `${buildOf(env)}s${at!.n}`, tag = `"${mark(`${version} ${at!.touched ?? 0}`)}"`;
  if (known(tag)) return { tag, text: null };
  const read = [
    db.prepare(`SELECT value FROM cached WHERE key = ?`).bind(KEY),
    db.prepare(`SELECT ${LINE('s')} AS line FROM sun_set t JOIN sun s ON s.property_id = t.property_id ${HOME('s')} WHERE t.at > (SELECT at FROM cached WHERE key = ?) - ${EARLY} ORDER BY t.at`).bind(KEY),
  ];
  const make = db.prepare(`INSERT INTO cached (key, version, value, at) SELECT ?1, ?2, COALESCE(group_concat(${LINE('s')}, char(10)), ''), ?3 FROM sun s ${HOME('s')} WHERE s.dots IS NOT NULL
    ON CONFLICT(key) DO UPDATE SET version = excluded.version, value = excluded.value, at = excluded.at`).bind(KEY, version, now);
  const [text, touched] = (await db.batch<{ value?: string; line?: string }>(at!.version === version ? read : [make, ...read])).slice(-2);
  return { tag, text: [text!.results[0]!.value, ...touched!.results.map((r) => r.line)].filter(Boolean).join('\n') };
}

/** GET /all/map/sun: the dots, a line a home. A phone keeps them, and asks each time by their tag: the same text is neither read nor
 *  sent again. (index.ts lets an answer be kept only when it says for how long.) */
export async function sunDots(request: Request, env: Env, now: number): Promise<Response> {
  // Compressed on the way, its tag comes back as a weak one.
  const known = (request.headers.get('if-none-match') ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''));
  const { tag, text } = await readDots(env, now, (t) => known.includes(t));
  return new Response(text, { status: text === null ? 304 : 200, headers: { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=0, must-revalidate', etag: tag } });
}
