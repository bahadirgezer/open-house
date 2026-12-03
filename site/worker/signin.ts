// Signing in with a code from your email. The email page asks for an address. Every address gets the same answer, in
// its words and in its time, then a GET for the code page: only an invited address gets mail, and
// the mail goes out after the reply (ctx.waitUntil). The address, and where to go after, travel in
// house_signin, a signed cookie for /login/ alone that lasts as long as a code: never in a URL. The
// owner's password stays, at /login/password, behind the same limit on wrong tries as a code. A site
// with no mail set up can send no code: there the sign-in page is the password form itself. One where
// it is half set up does the same, and says so in its log and on Health.

import { LOGIN_URL, safeNext, sessionCookie } from './auth.ts';
import type { Env } from './env.ts';
import { esc, page, seeOther, text } from './lib/html.ts';
import { passwordMatches, readCookie, readSignin, signSignin, type SigninState } from './lib/session.ts';
import { siteName } from './lib/site-address.ts';
import { codeMailText, mailReady, sayHalfSet, sendMail } from './mail.ts';
import { forgetFilters, listStart } from './pages/all.ts';
import { addressOf, askCode, checkCode, CODE_FOR, networkOf, OWNER, tryPassword } from './people.ts';
import type { Preview } from './previews.ts';

export const SIGNIN = 'house_signin';
const CODE_URL = '/login/code';
const AGAIN_URL = '/login/again';
export const PASSWORD_URL = '/login/password';
/** The pages this file answers, before the session's gate (index.ts). */
export const SIGNIN_PATHS: ReadonlySet<string> = new Set([LOGIN_URL, CODE_URL, AGAIN_URL, PASSWORD_URL]);

const ATTRS = `HttpOnly; Secure; SameSite=Lax; Path=${LOGIN_URL}`;
/** A `next` longer than this would make the cookie too big for a browser to keep: it goes to Today instead. */
const NEXT_MAX = 1000;

type Said = 'wrong' | 'expired' | 'wait';
const SAID: Record<Said, string> = {
  wrong: 'That code isn’t right. Check the newest mail.',
  expired: 'That code has run out. Send a new code.',
  wait: 'Too many tries. Wait a few minutes, then send a new code.',
};

type Phone = 'safari' | 'app' | 'android' | 'other';

/** Which words are true on this phone. "Safari" only where it certainly is, on an iPhone:
 *  Safari's version and token, and no other browser's. "This app" on an iPhone that drops Safari's
 *  token: the Home Screen app, or another app's own browser, each keeping its own sign-in. Android,
 *  for the code page's one line of its own. "This browser" everywhere else. */
export function phoneOf(ua: string): Phone {
  if (/\biPhone\b/.test(ua)) {
    if (!/ Safari\//.test(ua)) return 'app';
    return /\bVersion\/\d/.test(ua) && !/\b(?:CriOS|FxiOS|EdgiOS|OPiOS|OPT|GSA|DuckDuckGo|YaBrowser|Focus)\//.test(ua) ? 'safari' : 'other';
  }
  return /\bAndroid\b/.test(ua) ? 'android' : 'other';
}

const isHome = (next: string) => next.startsWith('/p/');
/** Where to go after, as a page may name it: a path on this site, short enough for the cookie, and a list as it
 *  starts (pages/all.ts listStart). */
const kept = (raw: string | null) => {
  const next = safeNext(raw || null);
  return next.length > NEXT_MAX ? '/' : listStart(next);
};
/** Where to go after, in a form's body: a sign-in that runs out before its code keeps it. */
const hidden = (next: string) => (next === '/' ? '' : `<input type="hidden" name="next" value="${esc(next)}">`);
const SITE = '<p class="site">house</p>';

/** The email page: what the link opens, and nothing of it. `tags`: a home's link preview, for its head. */
function emailPage(next: string, phone: Phone, said: Said | null, status: number, tags = ''): Response {
  const who = phone === 'safari' ? 'Safari' : phone === 'app' ? 'This app' : 'This browser';
  const alert = said ? `\n<p class="bad" role="alert" id="said">${SAID[said]}</p>` : '';
  return page(isHome(next) ? `A home on ${siteName()}` : 'house', `<div class="login signin">${SITE}
<h1>${isHome(next) ? 'Sign in to open the home you were sent.' : 'Sign in'}</h1>
<p class="soft">${who} doesn’t know you yet. No password: a code by email.</p>${alert}
<form method="post" action="${LOGIN_URL}">${hidden(next)}
<label>Your email<input type="email" name="email" autocomplete="email" autocapitalize="off" spellcheck="false" autofocus required${said ? ' aria-describedby="said"' : ''}></label>
<button class="btn">Send me a code</button></form>
<p class="soft">${phone === 'app' ? 'This app keeps its own sign-in.' : 'This browser stays signed in.'}</p></div>`, status, false, { head: tags, out: true });
}

/** The page a sign-in starts on: the email page, or the owner's password form where no mail is set up. */
function startPage(env: Env, next: string, phone: Phone, said: Said | null, status: number, tags = ''): Response {
  if (mailReady(env)) return emailPage(next, phone, said, status, tags);
  sayHalfSet(env);
  return passwordPage(200, next, tags);
}

/** A home's bare link, opened with no session (index.ts): the email page its
 *  sign-in draws, keeping where the link went as loginUrl keeps it, with the home's preview in its
 *  head (previews.ts): its street, town and price, its photo and the bare link, and nothing of any
 *  hunt. With no preview (an id that names no home, or past the network's previews), the plain page.
 *  With no mail set up, the password form in its place. */
export function previewPage(request: Request, env: Env, url: URL, preview: Preview | null): Response {
  const tags = preview ? ([['og:title', preview.title], ...(preview.image ? [['og:image', preview.image]] : []), ['og:url', preview.url], ['og:type', 'website']] as Array<[string, string]>)
    .map(([property, content]) => `<meta property="${property}" content="${esc(content)}">`).join('') : '';
  return startPage(env, kept(url.pathname + url.search), phoneOf(request.headers.get('user-agent') ?? ''), null, 200, tags);
}

/** The code page: the address shown back, the same small words for every address, one field that
 *  only "Open the home" sends, and two ways out. Past a limit, its heading says to wait. */
function codePage(s: SigninState, phone: Phone, said: Said | null, status: number): Response {
  const alert = said && said !== 'wait' ? `<p class="bad" role="alert" id="said">${SAID[said]}</p>` : '';
  return page('house', `<div class="login signin">${SITE}
<h1>${said === 'wait' ? SAID.wait : `Your code is on its way to <b>${esc(s.email)}</b>.`}</h1>
<p class="soft">Only invited addresses get one. No code in 5 minutes? Look in Spam, or ask the person who sent you the link.</p>${
  phone === 'android' ? '\n<p class="soft">Copy it from the email and come back. This page waits for you.</p>' : ''}
<form method="post" action="${CODE_URL}">${hidden(s.next)}${alert}
<div class="field"><label for="code">The 6-digit code from the email</label><small class="soft" id="hint">Type or paste it.</small>
<input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" autofocus required aria-describedby="${alert ? 'said ' : ''}hint"></div>
<button class="btn">${isHome(s.next) ? 'Open the home' : 'Sign in'}</button></form>
<div class="ways"><form method="post" action="${AGAIN_URL}">${hidden(s.next)}<button class="link">Send a new code</button></form><a href="${LOGIN_URL}">Use another email</a></div></div>`, status, false, { out: true });
}

/** The owner's password form, as it was at /login/. The username is for password managers, which
 *  file a password under one; the server ignores it. `tags`: as emailPage's. */
function passwordPage(status: 200 | 401 | 429, next: string, tags = ''): Response {
  const action = next === '/' ? PASSWORD_URL : `${PASSWORD_URL}?next=${encodeURIComponent(next)}`;
  const said = status === 401 ? 'That password is not right.' : status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : '';
  return page('house', `<form class="login" method="post" action="${esc(action)}"><h1>house</h1>
<input type="text" name="username" autocomplete="username" value="house" class="vh" tabindex="-1" aria-hidden="true">
${said ? `<p class="bad" role="alert">${said}</p>` : ''}
<label>Password<input type="password" name="password" autocomplete="current-password" autofocus required></label>
<button class="btn">Open</button></form>`, status, false, { head: tags, out: true });
}

/** A form's fields; a body that is no form has none. */
async function formOf(request: Request): Promise<(name: string) => string> {
  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    // Not a form: nothing in it.
  }
  return (name) => {
    const v = form?.get(name);
    return typeof v === 'string' ? v : '';
  };
}

/** The sign-in this browser is in the middle of: signed by this site, and asked within a code's 15 minutes. */
async function signinOf(request: Request, env: Env, now: number): Promise<SigninState | null> {
  const s = await readSignin(env.SESSION_SECRET, readCookie(request.headers.get('cookie'), SIGNIN));
  return s && now - s.at <= CODE_FOR ? { ...s, next: kept(s.next) } : null;
}

async function signinCookie(env: Env, s: SigninState): Promise<string> {
  return `${SIGNIN}=${await signSignin(env.SESSION_SECRET, s)}; ${ATTRS}; Max-Age=${CODE_FOR / 1000}`;
}

/** Asks for a code for the address and answers with a GET for the code page: the same answer for
 *  every address. The mail, if anyone holds the address, goes out after it. */
async function ask(env: Env, ctx: ExecutionContext, s: { email: string; next: string }, network: string, now: number): Promise<Response> {
  const asked = mailReady(env) ? await askCode(env, s.email, network, now) : 'quiet';
  const res = seeOther(CODE_URL);
  res.headers.append('set-cookie', await signinCookie(env, { ...s, wait: asked === 'wait', at: now }));
  if (typeof asked === 'object') {
    const { subject, body } = codeMailText(asked.mail);
    ctx.waitUntil(sendMail(env, { to: asked.mail.to, subject, body }));
  }
  return res;
}

/** The owner's password: the owner's way in when mail is down, behind the same limit as a code. */
async function postPassword(request: Request, env: Env, next: string, network: string, now: number): Promise<Response> {
  const candidate = (await formOf(request))('password');
  // An empty password is never the right one, whatever the secret holds.
  const got = await tryPassword(env, network, now, async () =>
    candidate !== '' && !!env.SITE_PASSWORD && passwordMatches(env.SESSION_SECRET, candidate, env.SITE_PASSWORD));
  if (got !== 'ok') return passwordPage(got === 'wait' ? 429 : 401, next);
  const res = seeOther(next);
  res.headers.set('set-cookie', await sessionCookie(env, OWNER, now, now));   // the password is the owner's alone
  return forgetFilters(res);   // whoever's they were (pages/all.ts, Whose)
}

/** /login/, /login/code, /login/again and /login/password: every way in, before the session's gate. */
export async function signinRoute(request: Request, env: Env, ctx: ExecutionContext, url: URL, now: number): Promise<Response> {
  const path = url.pathname;
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const phone = phoneOf(request.headers.get('user-agent') ?? '');
  const network = networkOf(request.headers.get('cf-connecting-ip') ?? '');

  if (path === PASSWORD_URL) {
    const next = kept(url.searchParams.get('next'));
    if (method === 'GET') return passwordPage(200, next);
    if (method === 'POST') return postPassword(request, env, next, network, now);
  } else if (method === 'GET' && path === LOGIN_URL) {
    // "Use another email" comes back here: where the link went is in the cookie, not the address.
    const next = url.searchParams.has('next') ? kept(url.searchParams.get('next')) : (await signinOf(request, env, now))?.next ?? '/';
    return startPage(env, next, phone, null, 200);
  } else if (method === 'GET' && path === CODE_URL) {
    if (!mailReady(env)) return seeOther(LOGIN_URL);
    const s = await signinOf(request, env, now);
    return s ? codePage(s, phone, s.wait ? 'wait' : null, 200) : seeOther(LOGIN_URL);
  } else if (method === 'POST') {
    const field = await formOf(request);
    if (path === LOGIN_URL) {
      const next = kept(field('next'));
      const typed = field('email');
      if (!typed.trim() || !mailReady(env)) return startPage(env, next, phone, null, 400);
      return ask(env, ctx, { email: addressOf(typed), next }, network, now);
    }
    const s = await signinOf(request, env, now);
    // A browser posts here without the cookie only once it has run out, with its code: start again,
    // keeping where the link went.
    if (!s) return startPage(env, kept(field('next')), phone, 'expired', 401);
    if (path === AGAIN_URL) return ask(env, ctx, s, network, now);
    // A code is six digits, however it was pasted: "482 913" too.
    const got = await checkCode(env, s.email, field('code').replace(/\D/g, ''), network, now);
    if (typeof got === 'string') return codePage(s, phone, got, got === 'wait' ? 429 : 401);
    const res = seeOther(s.next);
    res.headers.append('set-cookie', await sessionCookie(env, got.person, now, now));
    res.headers.append('set-cookie', `${SIGNIN}=; ${ATTRS}; Max-Age=0`);
    return forgetFilters(res);   // whoever's they were (pages/all.ts, Whose)
  }
  return text('method not allowed', 405);
}
