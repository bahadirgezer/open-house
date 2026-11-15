// Signing in, and staying signed in. The cookie names a person, when they signed in and when
// it was last renewed, under an HMAC. It lasts 90 days from last use, renewed
// at most once a day; every request reads the person, so a removed person, or a sign-in from
// before their Sign out everywhere, is refused at once. The ways in are in signin.ts.

import type { Env } from './env.ts';
import { PLAIN } from './lib/app.ts';
import { seeOther } from './lib/html.ts';
import { readCookie, readPersonSession, signPersonSession } from './lib/session.ts';
import { whoIs, type Who } from './people.ts';
import { forgetFilters } from './pages/all.ts';
import { huntCookie } from './shown.ts';

export const COOKIE = 'house_session';

// The one spelling of the sign-in page, trailing slash and all: where a page sends whoever is signed out.
export const LOGIN_URL = '/login/';

/** A sign-in lasts this long from its last use. */
export const SIGNED_IN_FOR = 90 * 86_400_000;
/** A request renews the cookie at most this often. */
export const RENEW_AFTER = 86_400_000;
// Lax, not Strict: a link opened from Mail or WhatsApp arrives signed in. A post from another site
// still carries no cookie, and every post is checked for coming from here (index.ts fromHere).
const ATTRS = 'HttpOnly; Secure; SameSite=Lax; Path=/';

/** The Set-Cookie that signs `person` in: signed in at `signedInAt`, renewed `now`. */
export async function sessionCookie(env: Env, person: string, signedInAt: number, now: number): Promise<string> {
  return `${COOKIE}=${await signPersonSession(env.SESSION_SECRET, { person, signedInAt, renewedAt: now })}; ${ATTRS}; Max-Age=${SIGNED_IN_FOR / 1000}`;
}

/** Who this request is signed in as, with the cookie that renews it when it is due (a day old, or
 *  a v1 cookie from before), or null: no cookie, a forged or expired one, a person removed or in no
 *  hunt, or a sign-in from before their Sign out everywhere. */
export async function signedIn(request: Request, env: Env, now: number): Promise<{ who: Who; renew: string | null } | null> {
  const token = readCookie(request.headers.get('cookie'), COOKIE);
  const s = await readPersonSession(env.SESSION_SECRET, token, now);
  if (!s || now - s.renewedAt > SIGNED_IN_FOR) return null;
  const who = await whoIs(env, s.person);
  if (!who || s.signedInAt < who.person.signedOutBefore) return null;
  const due = !token!.startsWith('2.') || now - s.renewedAt > RENEW_AFTER;
  return { who, renew: due ? await sessionCookie(env, s.person, s.signedInAt, now) : null };
}

/** Whether the cookie is one this site signed and its 90 days have not run out, without reading the
 *  person: for what says nothing of anyone, a map tile. Every other request reads them (signedIn). */
export async function signedCookie(request: Request, env: Env, now: number): Promise<boolean> {
  const s = await readPersonSession(env.SESSION_SECRET, readCookie(request.headers.get('cookie'), COOKIE), now);
  return s !== null && now - s.renewedAt <= SIGNED_IN_FOR;
}

/** Ends every sign-in of the person's, on every device, this one included. Never moves back. */
export async function signOutEverywhere(env: Env, person: string, now: number): Promise<void> {
  await env.DB.prepare(`UPDATE people SET signed_out_before = MAX(signed_out_before, ?) WHERE id = ?`).bind(now, person).run();
}

/** Where to go after logging in: a path on this site, in plain characters (lib/app.ts PLAIN), or the home screen. */
export function safeNext(raw: string | null): string {
  return raw && PLAIN.test(raw) ? raw : '/';
}

/** The login page for someone who asked for `next` without a session. */
export function loginUrl(next: string): string {
  return next === '/' ? LOGIN_URL : `${LOGIN_URL}?next=${encodeURIComponent(next)}`;
}

export function logout(): Response {
  const res = seeOther(LOGIN_URL);
  res.headers.set('set-cookie', `${COOKIE}=; ${ATTRS}; Max-Age=0`);
  res.headers.append('set-cookie', huntCookie(null));   // and this browser's choice of hunt
  return forgetFilters(res);   // and the filters it last had (pages/all.ts, Whose)
}
