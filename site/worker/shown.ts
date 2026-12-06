// Which hunt a page shows. For someone in two or more hunts, a list is drawn for the first of these
// that names one of their hunts:
//   1. its address's hint, `?c=`, when the request comes from this site (Sec-Fetch-Site same-origin or
//      none, or not sent): a link from another site, a mail's included, never moves what a device's
//      lists show;
//   2. the device's cookie, this app's choice or this browser's (`__Host-house_hunt`: no other
//      subdomain can set one that readCookie, which takes the first match, would read first);
//   3. the server's last chosen (`people.last_hunt`), which only a switch writes;
//   4. the hunt that is for them (the order of the hunts).
// A hint, a cookie or a last chosen that names no hunt of theirs is passed over, never looked up, so
// nothing of that hunt is drawn. Someone in one hunt is shown that hunt, whatever these say.

import type { Who } from './people.ts';
import { readCookie } from './lib/session.ts';

/** The device's choice of hunt: written by a switch, and by a list tab's script coming to the front.
 *  Not HttpOnly, since that script writes it; it holds an id the server checks against the
 *  reader's own hunts, and nothing else. */
export const HUNT_COOKIE = '__Host-house_hunt';

/** The cookie as a switch sets it (pages/switch.ts): 400 days, browsers' cap; this site's alone. Empty and
 *  gone at once (`hunt` null), as logging out sets it (auth.ts). */
export function huntCookie(hunt: string | null): string {
  return `${HUNT_COOKIE}=${hunt ?? ''}; Path=/; Max-Age=${hunt === null ? 0 : 34_560_000}; SameSite=Lax; Secure`;
}

/** The lists, and the parts each fetches in place, whose `c` names the hunt they show: Today, All
 *  homes and the Map (their counts, the Map's rows, card and towns, and its facts file); Settings; and
 *  the switch page. A list sets the tab's hunt; no other page does. */
export const LISTS = /^\/(?:|all|all\/count|all\/map|all\/map\/(?:count|rows|sun|towns|home\/[A-Za-z0-9_-]{1,64})|search\/facts|settings|switch)$/;
export function listPage(path: string): boolean {
  return LISTS.test(path);
}

/** One of the reader's hunts, or nothing: compared with the hunts whoIs read, never looked up. */
const theirs = (who: Who, hunt: string | null | undefined): string | null => (hunt && who.hunts.some((m) => m.hunt === hunt) ? hunt : null);

/** The address's `c`, when it names one of the reader's hunts and they are in two or more: what a
 *  hunt's own page and a home's panel are drawn for. Null for someone in one hunt. */
export function hintOf(who: Who, url: URL): string | null {
  return who.hunts.length > 1 ? theirs(who, url.searchParams.get('c')) : null;
}

/** The hunt the page shows `who`: the rail, the badge, the switch and every list. */
export function shownHunt(who: Who, url: URL, cookies: string | null, fetchSite: string | null): string {
  const first = who.hunts[0]!.hunt;
  if (who.hunts.length < 2) return first;
  const ours = fetchSite === null || fetchSite === 'same-origin' || fetchSite === 'none';
  return (listPage(url.pathname) && ours ? theirs(who, url.searchParams.get('c')) : null)
    ?? theirs(who, readCookie(cookies, HUNT_COOKIE)) ?? theirs(who, who.person.lastHunt) ?? first;
}
