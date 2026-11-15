// Every home, the rejected ones too, so he can audit what the home screen leaves out.
//
// The filters he last looked at are remembered in this browser, in a cookie only the site
// reads. The All homes tab asks for them (/all?last=1); every list he looks at replaces them,
// and a list he cleared is remembered as cleared. What the cookie holds is read as filters and
// written out again by the site's own rules before anything follows it: it is never a place to
// go, and never shown.

// The Map tab is under /all (pages/map.ts) and reads and writes the same cookie: his filters are
// one set, whichever of the two he set them on.
//
// Whose. Neither cookie names a person, so both are forgotten at Log out and at every sign-in
// (forgetFilters): the tabs lead whoever signs in next in this browser to none of his, however his
// sign-in ended, by Log out, by running out or by Sign out everywhere.

import type { Env } from '../env.ts';
import { looks } from './read.ts';
import type { Who } from '../people.ts';
import { ALL, query, readFilters, type Filters, type Screen } from '../lib/filters.ts';
import { seeOther } from '../lib/html.ts';
import { filtersOf, renderList } from './list.ts';

const COOKIE = 'house_all';
/** The map's own, its view as he left it, which its script writes (map/place-client.ts tabRemember). */
export const MAP_COOKIE = 'house_map';
const YEAR = 31_536_000;

function cookie(value: string): string {
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/all; Max-Age=${value ? YEAR : 0}; HttpOnly; Secure; SameSite=Lax`;
}

/** Both cookies cleared, each on its own path, the only way a browser takes one away: at Log out (auth.ts logout)
 *  and at every sign-in (signin.ts), whoever's they were. */
export function forgetFilters(res: Response): Response {
  res.headers.append('set-cookie', cookie(''));
  res.headers.append('set-cookie', `${MAP_COOKIE}=; Path=/all/map; Max-Age=0; SameSite=Lax; Secure`);
  return res;
}

const LISTED = /^\/all(?:\/map)?(?=[?#]|$)/;
/** Where a sign-in goes, `next`, with nothing of anyone's filters: All homes or the map as they start, on the hunt its
 *  address named, and any other page as it was asked for. A Back into his list after he logged out asks for it signed
 *  out, so the sign-in that follows would land her on his filters, and remember them as hers. */
export function listStart(next: string): string {
  const at = LISTED.exec(next);
  if (!at) return next;
  const c = new URLSearchParams(next.slice(at[0].length).split('#')[0]).get('c');
  return c && /^h_[a-z0-9]{10}$/.test(c) ? `${at[0]}?c=${c}` : at[0];
}

/** The filters his cookie names, on `screen`'s address, as the site itself would write it, or null when it names none.
 *  Read with All homes' defaults, which are the map's too (lib/filters.ts MAP). */
function lastList(request: Request, screen: Screen): string | null {
  const found = (request.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!found) return null;
  let value: string;
  try {
    value = decodeURIComponent(found.slice(COOKIE.length + 1));
  } catch {
    return null;
  }
  if (!value) return null;
  // No limit on its length here: reading it as filters is the gate. A list takes forty values at
  // most, so the longest set the site writes is about 1,100 characters, well inside what a browser
  // keeps; anything that is not a set of filters comes out as no list at all.
  const f = readFilters(new URLSearchParams(value), ALL);
  return typeof f === 'string' ? null : query({ ...f, page: 1 }, screen);
}

/** `?last=1`: to the filters he last had, on `screen` (All homes or the map), or to the screen as it starts; a cookie
 *  that names no filters is cleared on the way. Null when the address does not ask. */
export function toLast(request: Request, url: URL, screen: Screen): Response | null {
  if (!url.searchParams.has('last')) return null;
  const to = lastList(request, screen);
  const res = seeOther(to ?? screen.path);
  if (to === null && (request.headers.get('cookie') ?? '').includes(`${COOKIE}=`)) res.headers.append('set-cookie', cookie(''));
  return res;
}

/** `?last=1`'s redirect, with the hunt its address named: the tab bar's links name the tab's hunt (lib/html.ts
 *  TABS), and a list follows a `c` from its own site (shown.ts shownHunt), not the cookie, which another tab may have
 *  written. A `c` that is no hunt's id is left behind. */
export function keepHunt(res: Response, url: URL): Response {
  const c = url.searchParams.get('c'), to = res.headers.get('location');
  if (c && /^h_[a-z0-9]{10}$/.test(c) && to) res.headers.set('location', `${to}${to.includes('?') ? '&' : '?'}c=${c}`);
  return res;
}

/** What he is looking at now, remembered: the filters alone, without a page, a home open or a map's view. */
export function remember(res: Response, f: Filters): Response {
  // Never the list's hunt: the tab's own link names it, and another tab may show another.
  res.headers.append('set-cookie', cookie(query({ ...f, page: 1, c: undefined }, ALL).slice(ALL.path.length + 1)));
  return res;
}

/** `live`: the home ?p= names, alone, opened in place. `listed`: the list alone, a sort, a filter
 *  or a page of it chosen in place (list.ts renderList): a list he looks at, remembered as one. */
export async function renderAll(request: Request, url: URL, env: Env, who: Who, now: number, live = false, listed = false): Promise<Response> {
  const last = toLast(request, url, ALL);
  if (last) return keepHunt(last, url);
  const res = await renderList(url, env, who, now, { screen: ALL, title: 'All homes', active: 'all' }, live, looks(request), listed && !live);
  const read = filtersOf(url, ALL);
  if (live || res.status !== 200 || read instanceof Response) return res;
  return remember(res, read.f);
}
