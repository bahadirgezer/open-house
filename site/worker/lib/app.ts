// The home-screen app: its manifest and its icon. A dark tile, a white house, one lit
// window. The SVG is the source; the PNGs are it rasterised (180 for iOS, 192 and 512 for the
// manifest), kept here as base64 so the Worker serves them with no asset pipeline.
// These say nothing about anybody, so index.ts serves them without a session; nor does the service
// worker that shows the site's own pushes (lib/sw.ts), which is served here with them.

import { SW } from './sw.ts';
import { APP } from './site-address.ts';

export const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#14181f"/><path d="M124 246 256 140l132 106v134a16 16 0 0 1-16 16H140a16 16 0 0 1-16-16z" fill="#fff"/><rect x="220" y="282" width="72" height="72" rx="10" fill="#e3ab52"/></svg>';

const PNG: Record<string, string> = {
  '180': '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',
  '192': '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',
  '512': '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',
};

// start_url: where iOS opens the app when it was closed. iOS reads the manifest once, when the app
// is added to the home screen, so this address stays / for the apps there are; what / answers to a
// launch is the server's (reopenTo).
const MANIFEST = JSON.stringify({
  name: APP,
  short_name: APP,
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  theme_color: '#ffffff',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
  ],
});

// ---------------------------------------------------------------- opened again

/** The screen the home-screen app was last on, which its pages note in this cookie, in the app
 *  alone and only while it is put away (lib/html.ts TRAIL, "The home-screen app opened again"):
 *  in WebKit a Back or a reload in the app asks again for the page as it was first asked for,
 *  Sec-Fetch-Site none for the start address, as a launch does, and finds no cookie then. */
export const LAST_COOKIE = 'house_last';
/** The pages a launch may be taken to: the site's own screens, each by its whole path (no login, no
 *  logout, no count, no address a form posts to), with a query and a fragment of plain characters,
 *  as a page's address is; and Today with a home open over it (TODAY_OPEN). */
const SCREENS = new RegExp('^/(?:all|all/map|same|same/answers|same/[1-9][0-9]{0,8}|same/at/[0-9]{4}/[0-9a-z]+(?:-[0-9a-z]+)*/[0-9a-z]+(?:-[0-9a-z]+)*|compare|settings|notifications|health|judges|taste|(?:guidance|search)(?:/v/[1-9][0-9]{0,8}|/s/[A-Za-z0-9_-]{1,64})?'
  + '|p/[A-Za-z0-9_-]{1,64}(?:/(?:map|rooms|sides))?|address/[0-9]{4}/[0-9a-z]+(?:-[0-9a-z]+)*/[0-9a-z]+(?:-[0-9a-z]+)*)(?=$|[?#])');
/** A path of this site in plain characters: no tab, line break, space or letter beyond ASCII, which
 *  a browser drops or rewrites ("/\t/evil.example" is "//evil.example"), and never //host or /\host. */
export const PLAIN = /^\/(?![\/\\])[!-~]{1,1600}$/;
/** Today with a home open over it, by its id alone, and the hunt it was shown for: Today
 *  itself is where a launch lands anyway, on the app's own hunt (its cookie). */
const TODAY_OPEN = /^\/\?p=[A-Za-z0-9_-]{1,64}(?:&c=h_[a-z0-9]{10})?(?=$|#)/;

/** Where the app opens when it is launched at its start address: the screen it was last on, as its
 *  cookie says, or null for Today. A launch is a navigation of a document nothing on a page asked
 *  for (Sec-Fetch-Site: none), which a tap on Today in the app is not: it comes from the site's own
 *  page. A browser too old to say so is never taken anywhere. The cookie is the page's script's, so
 *  what it holds is read as an address of this site or as nothing: never another site, never a
 *  page that writes, never a place to go that is not one of the site's screens. */
export function reopenTo(request: Request): string | null {
  const h = request.headers;
  if (h.get('sec-fetch-site') !== 'none' || h.get('sec-fetch-mode') !== 'navigate' || (h.get('sec-fetch-dest') ?? 'document') !== 'document') return null;
  const found = (h.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${LAST_COOKIE}=`));
  if (!found) return null;
  let to: string;
  try {
    to = decodeURIComponent(found.slice(LAST_COOKIE.length + 1));
  } catch {
    return null;
  }
  return PLAIN.test(to) && (SCREENS.test(to) || TODAY_OPEN.test(to)) ? to : null;
}

/** The cookie spent, on the answer to a launch: one launch goes to the screen once, and an ask for /
 *  after it that looks like a launch and is not one (a Back, a reload) finds nothing to go to. */
export function lastSpent(url: URL): string {
  return `${LAST_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;
}

function png(b64: string): Response {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': 'image/png' } });
}

/** The few public files, by exact path; null for anything else. */
export function appFile(path: string): Response | null {
  switch (path) {
    case '/sw.js': return new Response(SW, { headers: { 'content-type': 'text/javascript; charset=utf-8' } });   // never kept: index.ts says no-store
    case '/manifest.webmanifest': return new Response(MANIFEST, { headers: { 'content-type': 'application/manifest+json' } });
    case '/icon.svg': return new Response(ICON_SVG, { headers: { 'content-type': 'image/svg+xml' } });
    case '/apple-touch-icon.png': return png(PNG['180']!);
    case '/icon-192.png': return png(PNG['192']!);
    case '/icon-512.png': return png(PNG['512']!);
    default: return null;
  }
}
