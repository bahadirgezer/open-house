// The prints of ads' photos (house/photos.py photo_print): what the run sends of each photo it
// printed, checked and stored by the photo's address, and read back for the ads it asks about.
// What they are for is house/identity.py, one set of photos.

import type { Env } from '../env.ts';
import { Refused } from '../store.ts';

type Json = Record<string, unknown>;

export const PHOTO_KEYS = 25;    // ads one read of their photos asks about (house/site.py PHOTO_KEYS)
const MOST_PHOTOS = 40;          // photos of an ad the run prints (house/photos.py MAX_PHOTOS)
const MAX_URL = 2_000;
const MAX_ERROR = 300;
const MAX_KEY = 240;             // characters of a listing's key
const PRINT = /^[0-9a-f]{32}$/;

/** A print as it is stored: a photo's address with its print, or with why it is no picture. */
export interface PrintRow { url: string; print: string | null; error: string | null }

/** The batch's prints, checked one by one; refused by name when one is anything else. */
export function checkPrints(rows: Json[]): PrintRow[] {
  return rows.map((r, i) => {
    const stray = Object.keys(r).find((k) => k !== 'url' && k !== 'print' && k !== 'error');
    if (stray) throw new Refused(400, `print ${i + 1}: "${stray}" is not part of it`);
    if (typeof r.url !== 'string' || !r.url.startsWith('https://') || r.url.length > MAX_URL) {
      throw new Refused(400, `print ${i + 1}: "url" must be the photo's https address, at most ${MAX_URL} characters`);
    }
    const [print, error] = [r.print ?? null, r.error ?? null];
    if ((print === null) === (error === null)) throw new Refused(400, `print of ${r.url}: a print or an error, one of the two`);
    if (print !== null && (typeof print !== 'string' || !PRINT.test(print))) throw new Refused(400, `print of ${r.url}: "print" must be 32 hex characters`);
    if (error !== null && (typeof error !== 'string' || error.length < 1 || error.length > MAX_ERROR)) {
      throw new Refused(400, `print of ${r.url}: "error" must say why in 1 to ${MAX_ERROR} characters`);
    }
    return { url: r.url, print: print as string | null, error: error as string | null };
  });
}

/** One print stored. A print stands: the picture at an address is the one that was printed. What
 *  was no picture is replaced by what a later batch says of it, a print included. */
export function printStatement(db: D1Database, p: PrintRow, at: number): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO photo_prints (url, print, error, at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(url) DO UPDATE SET print = excluded.print, error = excluded.error, at = excluded.at
     WHERE photo_prints.print IS NULL AND excluded.at >= photo_prints.at`,
  ).bind(p.url, p.print, p.error, at);
}

/** For the run: each of these ads' photos, its first 40 in its order, with the print or the error
 *  held for each (both null: none yet). An ad the site does not have, or one without photos, is
 *  left out. At most PHOTO_KEYS ads a request. Reads only. */
export async function statePhotos(env: Env, keys: string[]): Promise<{ rows: Json[] }> {
  if (keys.length < 1 || keys.length > PHOTO_KEYS) throw new Refused(400, `photos: name 1 to ${PHOTO_KEYS} ads, each as key=`);
  if (keys.some((k) => k.length < 3 || k.length > MAX_KEY || !k.includes(':'))) throw new Refused(400, 'photos: each key is a listing\'s, source:source_id');
  const res = await env.DB.prepare(
    `SELECT l.key, j.value AS url, pp.print, pp.error
     FROM listings l, json_each(l.data, '$.photos') j LEFT JOIN photo_prints pp ON pp.url = j.value
     WHERE l.key IN (SELECT value FROM json_each(?1)) AND j.type = 'text' AND j.key < ${MOST_PHOTOS}
     ORDER BY l.key, j.key`,
  ).bind(JSON.stringify([...new Set(keys)])).all<{ key: string; url: string; print: string | null; error: string | null }>();
  const ads = new Map<string, Json[]>();
  for (const r of res.results) {
    const photos = ads.get(r.key) ?? [];
    photos.push({ url: r.url, print: r.print ?? null, error: r.error ?? null });
    ads.set(r.key, photos);
  }
  return { rows: [...ads].map(([key, photos]) => ({ key, photos })) };
}
