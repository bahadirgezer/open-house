// The site. Two doors: /api/* for the run, with the bearer token; everything else
// for whoever is signed in, with a session. Nothing but the sign-in pages, robots.txt and the home-screen app's
// manifest, icons and service worker is served without one of them, and every response says it
// is private.

import { handleApi } from './api.ts';
import { COOKIE, LOGIN_URL, loginUrl, logout, signedCookie, signedIn } from './auth.ts';
import { previewPage, SIGNIN_PATHS, signinRoute } from './signin.ts';
import { previewAllowed, previewOf } from './previews.ts';
import type { Env } from './env.ts';
import { networkOf, pageHunt, type Who } from './people.ts';
import { hintOf, shownHunt } from './shown.ts';
import { together } from './lib/db.ts';
import { useAddress } from './lib/site-address.ts';
import { appFile, lastSpent, reopenTo } from './lib/app.ts';
import { fragment, noSuchPage, page, seeOther, text } from './lib/html.ts';
import { renderAll } from './pages/all.ts';
import { renderMap, renderMapHome, renderMapRows, renderMapTowns } from './pages/map.ts';
import { renderMapSun } from './pages/map-sun.ts';
import { renderCompare } from './pages/compare.ts';
import { countHomes } from './pages/list.ts';
import { postSettings, renderSettings } from './pages/settings.ts';
import { postPushes } from './pages/pushes.ts';
import { postTold } from './pages/told.ts';
import { huntsPage } from './pages/hunts.ts';
import { postNotifications, postShare, renderNotifications } from './pages/notifications.ts';
import { ALL, MAP } from './lib/filters.ts';
import { finishCalibration, renderCalibrate } from './pages/calibrate.ts';
import { renderHealth } from './pages/health.ts';
import { renderJudges } from './pages/judges.ts';
import { renderPlaces } from './pages/places.ts';
import { renderOpportunities } from './pages/opportunities.ts';
import { postGuidance, postSuggestion, renderGuidance, renderSuggestion, renderVersion, useVersion, decided } from './pages/guidance.ts';
import { atOf, postSearchSuggestion, renderSearch, renderSearchSuggestion, renderSearchVersion, screenOf, searchHomesFile, useSearchVersion } from './pages/search.ts';
import { findAddress, postSearch, postUndo } from './pages/search-save.ts';
import { postProperty, renderParts, renderProperty } from './pages/property.ts';
import { looks, postReadAll } from './pages/read.ts';
import { postWelcome } from './pages/welcome.ts';
import { postHuntSettings, postRenamed, renderHuntSettings } from './pages/hunt-settings.ts';
import { postSwitch, renderSwitch } from './pages/switch.ts';
import { postPair, postSeparate, renderAnswers, renderPair } from './pages/same.ts';
import { ADDRESS_PATH, postAddress, renderAddress } from './pages/address.ts';
import { BUILDING_PATH, postBuilding, renderBuilding } from './pages/building.ts';
import { cron, MORNING, morning } from './push.ts';
import { failedPage, mergedInto, Refused } from './store.ts';
import { groundTile } from './ground-tiles.ts';
import { tile } from './tiles.ts';
import { renderOthers, renderPlaceMap } from './pages/place.ts';
import { postRooms, renderRooms } from './pages/rooms.ts';
import { renderTrail } from './pages/trail.ts';
import { postSides } from './pages/sun.ts';
import { scriptFile } from './lib/scripts.ts';
import { factsFile } from './map/facts.ts';
import { shapesFile } from './map/shapes.ts';

const PRIVATE: Record<string, string> = {
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

/** A form post must come from this site's own pages. SameSite=Lax keeps another site's post from
 *  carrying the cookie; this keeps out the other subdomains of the site's own domain too, which that cookie rule
 *  counts as same-site. */
function fromHere(request: Request, url: URL): boolean {
  // Sec-Fetch-Site is set by the browser and a page cannot forge it, so when it is there it
  // decides. It has to: these pages carry Referrer-Policy: no-referrer, and under that policy
  // a browser sends the Origin of a form post as the string "null", even from this very site.
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  // A browser too old to send it: only a missing or matching Origin will do. "null" proves
  // nothing here, since a page on another subdomain can make its browser send that too.
  const origin = request.headers.get('origin');
  return !origin || origin === url.origin;
}

/** A hunt's own pages: drawn for their hint, `?c=`, when it names one of the
 *  reader's hunts, and they move nothing; the rail stays the shown hunt's. The Map's facts file, under
 *  /search, is a list's part (shown.ts listPage), not one of them. An address's page, which a list's
 *  row of several homes opens with the list's hunt, is one. */
const OWN_PAGES = /^\/(?:guidance|search|taste|judges|compare|notifications|address)(?:\/(?!facts$).*)?$/;

/** Every secret the site needs is there and holds something. The ntfy topic may be missing: then no push goes by ntfy
 *  (alarm.ts ntfySet). One that is there and empty is a slip, and shuts the site as the others do. */
function configured(env: Env): boolean {
  const needed = [env.SITE_PASSWORD, env.SESSION_SECRET, env.INGEST_TOKEN, ...(env.NTFY_TOPIC === undefined ? [] : [env.NTFY_TOPIC])];
  return needed.every((v) => typeof v === 'string' && v.trim() !== '');
}

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method === 'HEAD' ? 'GET' : request.method;

  if (path === '/robots.txt') return text('User-agent: *\nDisallow: /\n');
  if (path.startsWith('/api/')) return handleApi(request, env);
  // The manifest and the icons, so "Add to Home Screen" makes an app: they say nothing, and
  // the browser fetches the manifest without his cookie.
  if (method === 'GET') {
    const file = appFile(path);
    if (file) return file;
  }

  if (method !== 'GET' && !fromHere(request, url)) return text('cross-site request refused', 403);

  if (path === '/login') return new Response(null, { status: 308, headers: { location: `${LOGIN_URL}${url.search}` } });
  // Every way in: an email and its code, and the owner's password (signin.ts).
  if (SIGNIN_PATHS.has(path)) return signinRoute(request, env, ctx, url, Date.now());

  const now = Date.now();
  // A map tile says nothing of anyone or of any hunt, and one map view asks for dozens: the cookie's
  // own signature lets it through, without the call that reads who is signed in.
  if (path.startsWith('/tiles/')) {
    if (method !== 'GET') return text('method not allowed', 405);
    return (await signedCookie(request, env, now)) ? (await groundTile(path)) ?? tile(path, now) : seeOther(loginUrl(path + url.search));
  }
  // A page's own scripts, the same: they say nothing of anyone (lib/scripts.ts).
  const script = method === 'GET' ? scriptFile(path) : null;
  if (script) return (await signedCookie(request, env, now)) ? script : seeOther(loginUrl('/'));

  // The gate comes before the route table: which pages exist is itself behind the session.
  const s = await signedIn(request, env, now);
  if (!s) {
    // A home's bare link, opened with no session: the sign-in page it leads to, with the home's link
    // preview while the network has previews left this hour (previews.ts).
    // Nothing under it, and no post: those go to sign in, as everything else does.
    const bare = method === 'GET' ? /^\/p\/([A-Za-z0-9_-]+)$/.exec(path) : null;
    if (bare) {
      const allowed = await previewAllowed(env, networkOf(request.headers.get('cf-connecting-ip') ?? ''), now);
      return previewPage(request, env, url, allowed ? await previewOf(env, bare[1]!, url.origin) : null);
    }
    return seeOther(loginUrl(method === 'GET' ? path + url.search : '/'));
  }

  // Which hunt the request shows them (shown.ts): from what the request carries and
  // what whoIs read, nothing more. A hunt's own page is drawn for its hint, the rail for the shown hunt.
  const who: Who = { ...s.who, shown: shownHunt(s.who, url, request.headers.get('cookie'), request.headers.get('sec-fetch-site')), address: path + url.search };
  if (OWN_PAGES.test(path)) who.page = hintOf(who, url) ?? undefined;
  // From here on it is the pages and taps of the person signed in: what they read in the same
  // moment goes to the database as one call (lib/db.ts).
  const res = await signedRoute(request, { ...env, DB: together(env.DB) }, url, method, who, now);
  // A cookie a day old, or one from before people signed in as themselves, goes back renewed:
  // unless the answer sets the cookie itself, as logging out does.
  if (!s.renew || res.headers.getSetCookie().some((c) => c.startsWith(`${COOKIE}=`))) return res;
  const renewed = new Response(res.body, res);
  renewed.headers.append('set-cookie', s.renew);
  return renewed;
}

/** The pages and taps behind the session, for `who`. */
async function signedRoute(request: Request, env: Env, url: URL, method: string, who: Who, now: number): Promise<Response> {
  const path = url.pathname;
  if (path === '/logout') return method === 'POST' ? logout() : text('method not allowed', 405);
  // A list may name a home to show beside it. If the matcher has since found that home is
  // another one, show that one.
  const shown = url.searchParams.get('p');
  if (shown && method === 'GET' && (path === '/' || path === '/all')) {
    const became = await mergedInto(env, shown);
    if (became) {
      url.searchParams.set('p', became);
      return seeOther(path + url.search);
    }
  }
  // With x-live (his page's script), a list with ?p= answers with that home alone; with x-live:
  // list, All homes answers with its list alone, for a sort, a filter or a page chosen in place: list.ts.
  // The map's own is x-live: map. A page with an older script asks it for `list`, has no script or styles for what
  // the map's head holds, and gets the page whole: its script then goes to that address.
  const live = request.headers.get('x-live') === '1';
  const listed = request.headers.get('x-live') === 'list';
  if (path === '/' && method === 'GET') {
    // The home-screen app launched again: on the screen it was last on, before Today is drawn.
    const again = request.method === 'GET' && !url.search ? reopenTo(request) : null;
    if (again) {
      const res = seeOther(again);
      res.headers.append('set-cookie', lastSpent(url));
      return res;
    }
    return renderOpportunities(env, who, now, looks(request), url, live);
  }

  const placeMap = /^\/p\/([A-Za-z0-9_-]+)\/(map|others)$/.exec(path);   // the place, opened, and his other homes for its wider view: pages/place.ts
  if (placeMap) return method !== 'GET' ? text('method not allowed', 405) : placeMap[2] === 'map' ? renderPlaceMap(env, who, placeMap[1]!, url, now) : renderOthers(env, who, placeMap[1]!, url);
  // How a home was worked out, step by step, and where its ads, photos and maps do not agree (pages/trail.ts).
  const trail = /^\/p\/([A-Za-z0-9_-]+)\/trail$/.exec(path);
  if (trail) return method === 'GET' ? renderTrail(env, who, trail[1]!, url, now) : text('method not allowed', 405);
  // The rooms of a home, a page of its own, and each touch on it (pages/rooms.ts). `sides`: that page's older address, which may still be opened or posted to (pages/sun.ts).
  const rooms = /^\/p\/([A-Za-z0-9_-]+)\/(rooms|sides)$/.exec(path);
  if (rooms) {
    if (method !== 'GET' && method !== 'POST') return text('method not allowed', 405);
    if (rooms[2] === 'sides') return method === 'POST' ? postSides(request, env, who, rooms[1]!, url, now) : live ? fragment('') : seeOther(`/p/${rooms[1]}/rooms${url.search}`);
    return method === 'POST' ? postRooms(request, env, who, rooms[1]!, url, now) : renderRooms(env, who, rooms[1]!, url, now, live);
  }
  const property = /^\/p\/([A-Za-z0-9_-]+)(?:\/(react|undo|giveback|reason|note|unnote|status|read|separate|mark\/[a-z]+))?$/.exec(path);
  if (property) {
    const [, id, action] = property;
    if (!action) {
      if (method !== 'GET') return text('method not allowed', 405);
      if (live) return renderParts(env, who, id!, url, now);   // his page's script, after a refused tap: the panel as it stands
      // The matcher found this home is another one: a push's own link stays one, and a hunt's id named
      // stays named, so the home it became opens in that hunt.
      const became = await mergedInto(env, id!);
      if (!became) return renderProperty(env, who, id!, now, url, looks(request));
      const kept = new URLSearchParams();
      if (url.searchParams.get('via') === 'push') kept.set('via', 'push');
      const c = url.searchParams.get('c');
      if (c && /^h_[a-z0-9]{10}$/.test(c)) kept.set('c', c);
      return seeOther(`/p/${became}${kept.toString() ? `?${kept}` : ''}`);
    }
    // Same home? Not this home: the owner's alone, as all of Same home? is; for anyone else no such page.
    if (action === 'separate') return !who.person.owner ? noSuchPage() : method === 'POST' ? postSeparate(request, env, who, id!, now) : text('method not allowed', 405);
    return method === 'POST' ? postProperty(request, env, who, id!, action, now) : text('method not allowed', 405);
  }
  // One address, opened: the homes a row of a list folds into one, and his answer for each flat.
  const address = ADDRESS_PATH.exec(path);
  if (address) {
    const parts: [string, string, string] = [address[1]!, address[2]!, address[3]!];
    // Its answer for a flat is Same home?'s, the owner's alone: anyone else gets no such page.
    return method === 'GET' ? renderAddress(env, who, now, url, parts, looks(request))
      : method === 'POST' ? (who.person.owner ? postAddress(request, env, who, now, parts) : noSuchPage()) : text('method not allowed', 405);
  }
  // Same home?: the owner's alone. For anyone else none of its
  // addresses exists, GET or POST, and nothing of it is read: they fall through to no such page.
  // One pair at a time, and his past answers.
  if (path === '/same' && who.person.owner) return method === 'GET' ? renderPair(env, who, now, null, url) : text('method not allowed', 405);
  if (path === '/same/answers' && who.person.owner) return method === 'GET' ? renderAnswers(env, who, now) : text('method not allowed', 405);
  // Same home?, one address: the stack's screen where two or more pairs wait at one street and number.
  const at = who.person.owner ? BUILDING_PATH.exec(path) : null;
  if (at) {
    const parts: [string, string, string] = [at[1]!, at[2]!, at[3]!];
    return method === 'GET' ? renderBuilding(env, who, now, url, parts) : method === 'POST' ? postBuilding(request, env, now, parts) : text('method not allowed', 405);
  }
  const pair = who.person.owner ? /^\/same\/([1-9][0-9]{0,8})$/.exec(path) : null;
  if (pair) return method === 'GET' ? renderPair(env, who, now, Number(pair[1]), url) : method === 'POST' ? postPair(request, env, who, Number(pair[1]), now) : text('method not allowed', 405);
  if (path === '/compare') return method === 'GET' ? renderCompare(env, who, url, now) : text('method not allowed', 405);
  if (path === '/all' && method === 'GET') return renderAll(request, url, env, who, now, live, listed);
  if (path === '/all/count' && method === 'GET') return countHomes(url, env, who, ALL);
  // The map tab, its Filters sheet's count, a home's card and the rows of the best in view, each in place: pages/map.ts.
  if (path === '/all/map' && method === 'GET') return renderMap(request, url, env, who, now, request.headers.get('x-live') === 'map');
  if (path === '/all/map/count' && method === 'GET') return countHomes(url, env, who, MAP);
  if (path === '/all/map/rows' && method === 'GET') return renderMapRows(env, who, url, now);
  if (path === '/all/map/sun' && method === 'GET') return renderMapSun(request, env, who, url, now);
  if (path === '/all/map/towns' && method === 'GET') return renderMapTowns(env, who, url, now);
  const mapHome = /^\/all\/map\/home\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (mapHome && method === 'GET') return renderMapHome(env, who, mapHome[1]!, url);
  if (path === '/settings' && method === 'GET') return renderSettings(env, who, now);
  if (path === '/settings/email' || path === '/settings/sign-out-everywhere') return method === 'POST' ? postSettings(request, env, who, now, path) : text('method not allowed', 405);
  // A house hunt's pushes on or off, for whoever taps its switch in Settings or turns theirs on again from the
  // notifications page (pages/pushes.ts).
  if (path === '/settings/pushes') return method === 'POST' ? postPushes(request, env, who, now) : text('method not allowed', 405);
  // A house hunt's own settings, and OK on its rename's card: for a member of it in two
  // or more hunts; for anyone else no such page (pages/hunt-settings.ts).
  const huntSettings = /^\/settings\/hunt\/(h_[a-z0-9]{10})(\/renamed)?$/.exec(path);
  if (huntSettings) {
    const [, hunt, ok] = huntSettings;
    if (ok) return method === 'POST' ? postRenamed(request, env, who, hunt!) : text('method not allowed', 405);
    return method === 'GET' ? renderHuntSettings(env, who, hunt!, now, url.searchParams.get('said') ?? undefined)
      : method === 'POST' ? postHuntSettings(request, env, who, hunt!, now) : text('method not allowed', 405);
  }
  // An older address of the owner's places, which are on The search, of the hunt the address names. For
  // anyone else no such page exists.
  if (path === '/numbers' && who.person.owner) {
    const named = url.searchParams.get('hunt');
    return seeOther(`/search${named === null ? '' : `?hunt=${encodeURIComponent(named)}`}`);
  }
  // House hunts and people: the owner's alone; anyone else is answered as an address nothing lives at (pages/hunts.ts).
  if (path === '/hunts') return huntsPage(request, env, who, now);
  // Notifications from the site: the page, his taps on it and the service worker's receipt (pages/notifications.ts).
  if (path === '/notifications') return method === 'GET' ? renderNotifications(request, env, who, now, live) : text('method not allowed', 405);
  if (path === '/notifications/share') return method === 'POST' ? postShare(request, env, who, now) : text('method not allowed', 405);
  const notify = /^\/notifications\/(on|test|off|seen)$/.exec(path);
  if (notify) return method === 'POST' ? postNotifications(request, env, who, now, notify[1] as 'on' | 'test' | 'off' | 'seen') : text('method not allowed', 405);
  // Health, and the pages its parsers could not read: the owner's alone. Run summaries name each hunt. For anyone else no such page exists.
  if (path === '/health' && method === 'GET' && who.person.owner) return renderHealth(env, who, now);
  if (path === '/judges' && method === 'GET') return renderJudges(env, who, now);
  // A hunt's places, as its members read them: the owner is sent to The search.
  if (path === '/places') return method === 'GET' ? renderPlaces(env, who, url, now) : text('method not allowed', 405);
  const failed = /^\/health\/page\/([A-Za-z0-9_.:-]{1,64})\/([a-z0-9_-]{1,32})$/.exec(path);
  if (failed && method === 'GET' && who.person.owner) {
    // The page a parser could not read, as the run sent it: gzipped. For whoever fixes the parser.
    const body = await failedPage(env, failed[1]!, failed[2]!);
    if (body === null) return noSuchPage();
    return new Response(Uint8Array.from(atob(body), (c) => c.charCodeAt(0)), {
      headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${failed[2]}-${failed[1]!.replace(/[^A-Za-z0-9_-]/g, '_')}.html.gz"` },
    });
  }
  if (path === '/taste' && method === 'GET') return renderCalibrate(env, who, now, url, looks(request));
  // Mark all read, on Today's Unread (pages/read.ts).
  if (path === '/read-all') return method === 'POST' ? postReadAll(request, env, who, now) : text('method not allowed', 405);
  // OK on the welcome after a first sign-in (pages/welcome.ts).
  if (path === '/welcome') return method === 'POST' ? postWelcome(request, env, who, now) : text('method not allowed', 405);
  if (path === '/told') return postTold(request, env, who);   // OK on a change of places
  // The switch: for someone in two or more house hunts.
  if (path === '/switch' && method === 'POST') return postSwitch(request, env, who, now);
  if (path === '/switch' && method === 'GET') return renderSwitch(env, who, url, now);
  if (path === '/taste/finish' || path === '/calibrate/finish') return method === 'POST' ? finishCalibration(request, env, who, now) : text('method not allowed', 405);

  // His guidance, and the search: each a page he writes on, its versions, and one suggestion at a time.
  if (path === '/guidance') return method === 'GET' ? renderGuidance(env, who, now, url) : method === 'POST' ? postGuidance(request, env, who, now) : text('method not allowed', 405);
  if (path === '/search' && method === 'POST') return postSearch(request, env, who, now);
  if (path === '/search/address') return method === 'POST' ? findAddress(request, who) : text('method not allowed', 405);
  if (path === '/search/undo') return method === 'POST' ? postUndo(request, env, who, now) : text('method not allowed', 405);
  const screen = screenOf(path);
  if (screen) return method === 'GET' ? renderSearch(env, who, now, url, screen) : text('method not allowed', 405);
  // What its map draws and counts: the hunt's homes (pages/search.ts), what the card says about each postcode
  // (map/facts.ts), and the areas, at an address that names them (map/shapes.ts).
  if (path === '/search/homes') return method === 'GET' ? searchHomesFile(env, who, url) : text('method not allowed', 405);
  if (path === '/search/facts') return method === 'GET' ? factsFile(env, await atOf(env, who, url.searchParams.get('hunt')) ?? { hunt: pageHunt(who), away: null }, now) : text('method not allowed', 405);
  if (path.startsWith('/search/postcodes.')) {
    if (method !== 'GET') return text('method not allowed', 405);
    return (await shapesFile(path)) ?? page('Not found', '<h1>Not found</h1>', 404);
  }
  const yours = /^\/(guidance|search)\/(v|s)\/([A-Za-z0-9_-]{1,64})$/.exec(path);
  if (yours) {
    const [, what, kind, key] = yours as unknown as [string, 'guidance' | 'search', 'v' | 's', string];
    if (method !== 'GET' && method !== 'POST') return text('method not allowed', 405);
    const get = method === 'GET';
    if (kind === 'v') {
      const n = /^\d{1,9}$/.test(key) ? Number(key) : 0;
      if (!n) return page('Not found', '<h1>Not found</h1>', 404);
      if (what === 'guidance') return get ? renderVersion(env, who, now, n) : useVersion(request, env, who, now, n);
      return get ? renderSearchVersion(env, who, now, n) : useSearchVersion(request, env, who, now, n);
    }
    if (what === 'guidance') return get ? renderSuggestion(env, who, now, key) : postSuggestion(request, env, who, now, key);
    return get ? renderSearchSuggestion(env, who, now, key) : postSearchSuggestion(request, env, who, now, key);
  }

  // The old addresses: Calibrate is now Teach it your taste, and Preferences is Guidance. A page
  // still open from before keeps working.
  if (path === '/calibrate' && method === 'GET') return new Response(null, { status: 301, headers: { location: `/taste${url.search}` } });
  if (path === '/preferences' && method === 'GET') return new Response(null, { status: 301, headers: { location: '/guidance' } });
  const proposal = /^\/preferences\/([A-Za-z0-9_-]+)$/.exec(path);
  if (proposal) {
    if (method !== 'POST') return text('method not allowed', 405);
    const done = await decided(env, request, who, null, proposal[1]!, now, '/preferences');
    return done instanceof Response ? done : seeOther('/guidance');
  }

  return noSuchPage();
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    useAddress(env);
    let res: Response;
    try {
      // Shut, not open, when the site is not set up: an empty password would match an empty password.
      res = configured(env) ? await route(request, env, ctx) : text('not configured', 503);
    } catch (err) {
      if (err instanceof Refused) {
        res = text(err.message, err.status);   // a click that does not fit its shape: said plainly, nothing written
      } else {
        // Whatever went wrong stays in the Worker's logs; the answer says nothing and is still private.
        console.error(err);
        res = text('something went wrong', 500);
      }
    }
    const out = new Response(res.body, res);
    // A map tile, or the postcode areas, may stay in his own browser for a while (tiles.ts and
    // map/shapes.ts say so themselves); nothing else is kept anywhere.
    const keeps = (out.headers.get('cache-control') ?? '').startsWith('private, max-age=');
    for (const [name, value] of Object.entries(PRIVATE)) if (!(keeps && name === 'cache-control')) out.headers.set(name, value);
    return out;
  },

  // From wrangler.jsonc's crons. Every hour: is a run overdue, is a source in trouble, is a push
  // still to send? At 06:00 and 07:00 UTC, the morning: what his night held, sent at 08:00 in
  // Brussels (push.ts `morning`). A push ntfy did not take fails this invocation, so it shows in
  // the logs.
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    useAddress(env);
    if (!configured(env)) throw new Error('not configured: a secret is missing or empty');
    // The time the event was due when the clock is behind it. Live it never is; a local Worker
    // can be shown its morning that way (wrangler dev, /cdn-cgi/local/scheduled?cron=…&time=…).
    const now = Math.max(Date.now(), controller.scheduledTime || 0);
    const { failed } = controller.cron === MORNING ? await morning(env, now) : await cron(env, now);
    if (failed) throw new Error(`${failed} push(es) not sent; they stay due`);
  },
};
