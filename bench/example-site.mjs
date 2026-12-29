// The example hunt, to look at: the site as it is, over the made-up homes of examples/, in memory and on this computer alone. `node look.mjs` starts it.
//
// It needs no package and no Python: the rows and the streets were worked out before (bench/build_look.py, examples/look/), and what the steps left behind (verdicts, readings of photos)
// is in examples/results/. The site's own code draws every page. What is added stands in example-pages.mjs, and the maps in example-streets.mjs.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import http from 'node:http';
import { extname, sep } from 'node:path';
import { session } from '../site/worker/lib/testdb.ts';
import { COOKIE } from '../site/worker/auth.ts';
import { HUNT_COOKIE } from '../site/worker/shown.ts';
import worker from '../site/worker/index.ts';
import { chosen, exampleOf, inHunt, madeUp, ORIGIN, twoSites } from './example-answer.mjs';
import { exampleRoot, fill, NOW, results, rows, searches } from './example-load.mjs';
import { dressed, instead, opening } from './example-pages.mjs';
import { ranks } from './ranked.mjs';
import { picture, square } from './example-streets.mjs';

export { madeUp };

/** What a form of the site sends is a few kB. More than this is not read. */
const MOST = 256 * 1024;
const bodyOf = async (req) => {
  let all = [], size = 0;
  // A little more is still let in, and thrown away, so that the answer reaches whoever sent it.
  for await (const piece of req) { size += piece.length; if (size > 16 * MOST) break; if (size > MOST) all = []; else all.push(piece); }
  return size > MOST ? null : Buffer.concat(all);
};

const PICTURES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
/** A photo, with its kind, or null: only a picture that really lies under its own folder, wherever a name in the data or a link leads. */
export function photoIn(folder, file) {
  try {
    const at = realpathSync.native(file), kind = PICTURES[extname(at).toLowerCase()];
    return kind && at.startsWith(realpathSync.native(folder) + sep) && statSync(at).isFile() ? [kind, readFileSync(at)] : null;
  } catch { return null; }
}

/** The server over a site's database, for whoever holds `cookie`. `its`: the example's rows (example-answer.mjs exampleOf); `tick`: moves a clock that stands still one step on, for each request.
 *  `own`: what is laid over the site's pages instead of the example, for homes of one's own (own-site.mjs). */
export function serverOf(env, cookie, { tick, own: laid, ...its } = {}) {
  const eg = laid ?? exampleOf(its), { ids } = eg;
  const theirs = (body, type) => { const coded = /urlencoded/.test(type), say = (v) => (coded ? encodeURIComponent(v) : v);
    // How long a tap waited is by the reader's clock, which runs. Here the time stands still, and a tap counts from when it comes.
    const now = body.toString('latin1').replace(/(^|&)age=\d+/, '$1age=0').replace(/(name="age"\r\n\r\n)\d+/, '$10');
    return Buffer.from(eg.heard(now, say), 'latin1'); };
  const ask = (path, { method = 'GET', headers = {}, body } = {}) => worker.fetch(new Request(ORIGIN + path, { method, headers: { ...headers, cookie: [cookie, headers.cookie].filter(Boolean).join('; ') }, body, redirect: 'manual' }), env,
    { waitUntil: (p) => void p.catch(() => {}), passThroughOnException() {} });

  return http.createServer(async (req, res) => {
    const said = (status, type, body, more = {}) => res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...more }).end(req.method === 'HEAD' ? undefined : body);
    const its = (text) => eg.said(text, `http://${req.headers.host}`);
    const page = (html, status = 200, rows = null) => laid ? said(status, 'text/html; charset=utf-8', laid.dressed(its(html)), laid.headers) : said(status, 'text/html; charset=utf-8', dressed(its(html), { ids, still: !!tick, first: !!rows, rows, map: /^\/all\/map/.test(req.url) }), { 'referrer-policy': 'no-referrer' });
    const no = (status, why) => said(status, 'text/plain; charset=utf-8', `${why}\n`, { connection: 'close' });
    // Another site's name that leads to this computer is not this one, and gets no page.
    const port = req.socket.localPort, get = req.method === 'GET' || req.method === 'HEAD';
    if (!['127.0.0.1', 'localhost'].some((name) => req.headers.host === `${name}:${port}` || (port === 80 && req.headers.host === name))) return no(421, `This is at http://127.0.0.1:${port}/`);
    if (!get && req.method !== 'POST') return no(405, 'Only GET, HEAD and POST.');
    if (!/^\/(?!\/)/.test(req.url) || !URL.canParse(req.url, ORIGIN)) return no(400, 'No such address.');
    if (Number(req.headers['content-length'] ?? 0) > MOST) return no(413, 'That is too much.');
    try {
      const at = new URL(req.url, ORIGIN), { pathname } = at, picked = laid ? '' : chosen(at), sent = get ? undefined : await bodyOf(req);
      if (sent === null) return no(413, 'That is too much.');
      tick?.();
      const file = await laid?.file(pathname, sent, req);
      if (file) return said(...file);
      const shot = /^\/photos\/(\d+)\/(\d+)\.jpg$/.exec(pathname), drawn = /^\/tiles\/([a-z-]+)\/(\d+)\/(\d+)(?:\/(\d+))?$/.exec(pathname);
      if (shot) { const folder = eg.folders[shot[1]], path = `photos/${folder}/${shot[2]}.jpg`, from = exampleRoot(path), its = folder && photoIn(from + 'photos', from + path); return its ? said(200, ...its) : said(404, 'text/plain', 'no such photo'); }
      if (drawn) {
        const [, kind, ...at] = drawn, [a, b, c] = at.map(Number);
        if (at[2] === undefined && ['surface', 'ground', 'houses'].includes(kind)) return said(200, kind === 'houses' ? 'application/json' : 'text/plain; charset=x-user-defined', kind === 'houses' ? square(kind, a, b) : Buffer.from(square(kind, a, b)));
        const svg = at[2] === undefined ? null : picture(kind, a, b, c);
        if (svg) return said(200, 'image/svg+xml', svg);
      }
      // A page of its own, in the middle of the site's: with the bar at its side as the site draws it.
      const own = eg.own(pathname);
      if (own) return page(instead(await (await ask('/settings', { headers: { cookie: picked } })).text(), ...own));

      const headers = Object.fromEntries(['content-type', 'x-live', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest'].filter((k) => req.headers[k]).map((k) => [k, req.headers[k]]));
      if (req.headers.origin) headers.origin = req.headers.origin === `http://${req.headers.host}` ? ORIGIN : req.headers.origin;
      // Nobody signs in here: whatever a browser says of that is left out, and only a cookie that is one goes on.
      headers.cookie = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).filter((c) => /^[\w-]+=[^\s"]*$/.test(c) && ![COOKIE, HUNT_COOKIE, 'house_signin'].includes(c.split('=')[0])).concat(picked || []).join('; ');
      const r = await ask(req.url, { method: req.method, headers, body: sent && theirs(sent, headers['content-type'] ?? '') }), type = r.headers.get('content-type') ?? '';
      if (/text\/html/.test(type) && !req.headers['x-live']) return page(await r.text(), r.status, pathname === '/' && r.status === 200 && !laid ? await ranks(env.DB) : null);
      // The tab's link to the map, for who has not moved it: where there is something to see.
      if (pathname === '/all/map' && r.status === 303 && /^\/all\/map(?:\?c=\w+)?$/.test(r.headers.get('location') ?? '') && ids['14-bright-flat']) return res.writeHead(303, { location: picked ? inHunt(opening, at.searchParams.get('c')) : opening, 'cache-control': 'no-store' }).end();
      const head = Object.fromEntries(r.headers), cookies = r.headers.getSetCookie().filter((c) => ![COOKIE, HUNT_COOKIE].includes(c.split('=')[0])).map((c) => c.replace(/; Secure/i, ''));
      for (const k of ['content-security-policy', 'content-length', 'strict-transport-security', 'set-cookie']) delete head[k];
      res.writeHead(r.status, { ...head, ...(cookies.length ? { 'set-cookie': cookies } : {}) }).end(req.method === 'HEAD' ? undefined : /text\/html|json|javascript/.test(type) ? its(await r.text()) : Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      console.error(err);
      if (!res.headersSent) said(500, 'text/plain; charset=utf-8', 'This page could not be drawn.'); else res.end();
    }
  });
}

/** Whether the example at an address answers as it should: its first page, the bright flat's, a photo and a square of the map. Answers what it saw, or throws what is wrong. */
export async function check(url) {
  const ask = (path) => new Promise((done, fail) => http.get(new URL(path, url), { agent: false }, (r) => { const all = []; r.on('data', (d) => all.push(d)).on('end', () => (r.statusCode === 200 ? done(Buffer.concat(all)) : fail(new Error(`${path} answered ${r.statusCode}`)))); }).on('error', fail));
  const must = async (path, ...words) => { const page = String(await ask(path)); for (const w of words) if (!page.includes(w)) throw new Error(`${path} does not say: ${w}`); return page; };
  const its = rows(), flat = Object.keys(its.names).find((id) => its.names[id] === '14-bright-flat'), number = Object.keys(its.photos).find((u) => its.photos[u] === '14-bright-flat').split('/').at(-1), photo = `/photos/${number}/1.jpg`;
  await must('/', '>Made-up homes. Nothing here is for sale.<', `/p/${flat}`);
  await must(`/p/${flat}`, photo);
  if ((await ask(photo)).readUInt16BE(0) !== 0xffd8) throw new Error(`${photo} is not a photo`);
  await must('/tiles/osm-be/9/262/171', '<svg');
  return 'the first page, a home, a photo and a map';
}

/** The example, served at the first free port from `port` on. The time stands at the day the example was made: its runs, its ads and the days between them are of that week,
 *  whenever and for however long somebody looks. Answers its address. */
export async function start(port = 8790) {
  // It moves a thousandth of a second for each request, so that what is done after stands after.
  const Real = Date;
  let now = NOW;
  globalThis.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  const its = rows();
  twoSites(its.listings);
  const env = await fill(its, results(), undefined, searches());
  // The site asks the internet for a map, an address or a push. Here whatever it asks is "not there": nothing leaves this computer.
  globalThis.fetch = async () => new Response(null, { status: 404 });
  return listening(serverOf(env, await session(env), { ...its, tick: () => { now++; } }), port);
}

/** A server at the first free port from `port` on, for this computer alone, and its address. */
export async function listening(server, port) {
  for (let at = port; ; at++) {
    const taken = await new Promise((up) => { server.once('error', up); server.listen(at, '127.0.0.1', () => { server.removeAllListeners('error'); up(null); }); });
    if (!taken) return { server, url: `http://127.0.0.1:${at}/` };
    if (taken.code !== 'EADDRINUSE' || at >= port + 20) throw taken;
  }
}
