// What a home's link shows anyone holding it, and the words Share sends with it: the street, the town, the price and the
// photo, and nothing of any hunt: no verdict, answer, note or name. The bare /p/<id>, opened with no
// session, is the sign-in page that link leads to (signin.ts previewPage), with these in its head for
// a link preview. An id is `p_` and a hash of a portal and its ad (load.py), so anyone who can make
// one could ask whether the site holds that ad, which says roughly where the hunts look: each network
// gets 30 previews an hour, counted as wrong passwords are (people.ts tryPassword), and after that the
// plain page, the same as for an id that names no home.

import type { Env } from './env.ts';
import { euro, streetLine } from './lib/html.ts';
import { townOf } from './lib/places.ts';
import { payOf } from './lib/price.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Previews a network may see in an hour. */
const PREVIEWS_AN_HOUR = 30;

/** What a link shows: its title, its photo (https alone, or none), and the bare link it stands for. */
export interface Preview { title: string; image: string | null; url: string }

/** "Modelsesteenweg 15, Hombeek · € 315.000": the street, the town and the price, each when known. */
export function shareText(p: { street?: unknown; number?: unknown; box?: unknown; postcode?: unknown; price?: unknown; extra?: unknown }): string {
  const pc = p.postcode === null || p.postcode === undefined || p.postcode === '' ? '' : String(p.postcode);
  const where = [streetLine(p), pc ? townOf(pc) ?? pc : ''].filter(Boolean).join(', ') || 'A home';
  const price = payOf(p);
  return price !== null && price > 0 ? `${where} · ${euro(price)}` : where;
}

/** The home `id` names, or the home it was merged into, as its link shows it on `origin`: one
 *  statement of `properties`, the two rows by their key. Null when the id names no home. */
export async function previewOf(env: Env, id: string, origin: string): Promise<Preview | null> {
  const h = await env.DB.prepare(`SELECT h.id, h.street, h.number, h.box, h.postcode, h.price, h.extra, h.main_photo
      FROM properties p JOIN properties h ON h.id = COALESCE(p.merged_into, p.id) WHERE p.id = ?`).bind(id)
    .first<{ id: string; street: string | null; number: string | null; box: string | null; postcode: string | null; price: number | null; extra: number; main_photo: string | null }>();
  if (!h) return null;
  return { title: shareText(h), image: h.main_photo && /^https:\/\//i.test(h.main_photo) ? h.main_photo : null, url: `${origin}/p/${encodeURIComponent(h.id)}` };
}

/** Whether `network` may see one more preview this hour, counted as it is asked (limits_key): one
 *  batch drops the counts older than a day, as every count's write does (people.ts), and counts this
 *  one while the hour holds fewer than 30. */
export async function previewAllowed(env: Env, network: string, now: number): Promise<boolean> {
  const db = env.DB;
  const [, counted] = await db.batch([
    db.prepare(`DELETE FROM limits WHERE at <= ?`).bind(now - DAY),
    db.prepare(`INSERT INTO limits (key, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM limits WHERE key = ?1 AND at > ?3) < ${PREVIEWS_AN_HOUR}`)
      .bind(`preview:net:${network}`, now, now - HOUR),
  ]);
  return Boolean(counted!.meta.changes);
}
