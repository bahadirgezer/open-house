// The site over HTTP, on Node's own server: each request goes to the site's code as Cloudflare hands one over, and its answer goes back as it comes.
//
// Three things that Cloudflare does for a site are done here. A request is what the site's own address says it is, https included, whatever a proxy
// in front speaks to this program. `cf-connecting-ip` says who asks, which the limit on wrong passwords counts by, and nobody outside can set it. And
// a body has a size at which it is refused.

import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MB = 1024 * 1024;
/** What a body may weigh. A run sends at most 2.5 million characters at once (worker/api.ts), of three bytes at the most; a form is a few kB. */
const MOST = { run: 8 * MB, form: MB };
/** An address with all its filters, and the cookies beside it: 16 kB, which is Node's own limit, is not enough for a list of a few hundred postcodes. */
const HEAD = 64 * 1024;
/** A connection that waits is kept for longer than a proxy keeps its own (Caddy: two minutes). Else a proxy sends a request down a line that was just cut. */
const IDLE = 130_000;
/** Milliseconds: for the lines above a request, for the whole of it (8 MB in that time is half a megabit a second), and for what still comes from somebody who has had an answer. */
const TIME = { head: 20_000, all: 120_000, after: 5_000 };
/** What is said between two machines about their connection, and what only Cloudflare may say. */
const NOT_PASSED_ON = /^(?:connection|keep-alive|proxy-.*|te|trailer|transfer-encoding|upgrade|expect|content-length|cf-.*)$/;
const NEAR = /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i;

/** Who asks: the other end of the line. When that is this machine or its own network, a proxy may stand there, and it says last in the row for whom it asks. */
export function asker(req) {
  const end = (req.socket.remoteAddress ?? '').replace(/^::ffff:/i, '');
  const said = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim();
  return said && NEAR.test(end) ? said : end;
}

/** The body, read from the line as the site asks for it: a run without its token is answered before any of it is held here. `over`: it weighs more than `most`.
 *  `rest` lets in what the site did not ask for and throws it away, for a moment: a line that breaks while somebody sends takes the answer with it. */
function bodyOf(req, most, after) {
  const from = req.iterator({ destroyOnReturn: false }), its = { over: Number(req.headers['content-length'] ?? 0) > most };
  let size = 0;
  const piece = async () => { const { done, value } = await from.next(); if (done) return null; size += value.length; its.over ||= size > most; return value; };
  its.stream = new ReadableStream({ pull: async (to) => { const next = await piece(); if (its.over) throw new Error('the body weighs too much'); if (next) to.enqueue(next); else to.close(); } }, { highWaterMark: 0 });
  its.rest = async () => {
    let end;
    const late = new Promise((done) => { end = setTimeout(done, after, true); });
    try { while (size < 8 * most && !await Promise.race([late, piece().then((it) => !it, () => true)])); } finally { clearTimeout(end); }
  };
  return its;
}

/** A server for the site at `address`. `wait` takes what the site goes on with after its answer, such as a mail. */
export function serverOf(site, env, address, wait = () => {}, time = TIME) {
  const { origin, host } = new URL(address);
  const context = { waitUntil: wait, passThroughOnException() {}, props: {} };
  const limits = { keepAliveTimeout: IDLE, maxHeaderSize: HEAD, headersTimeout: time.head, requestTimeout: time.all, connectionsCheckingInterval: Math.min(5_000, time.all) };
  return createServer(limits, async (req, res) => {
    const say = (status, words) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', connection: 'close' }).end(`${words}\n`); };
    const run = req.url.startsWith('/api/');
    if (!req.url.startsWith('/') || !URL.canParse(origin + req.url) || /^(?:TRACE|TRACK)$/i.test(req.method)) return say(400, 'This is no request to a site.');
    // The run may use another name, as between two containers: it brings its token. A browser's sign-in holds for one address alone.
    if (!run && req.url !== '/robots.txt' && req.headers.host?.toLowerCase() !== host) return say(421, `This site answers at ${origin}. A proxy in front of it has to pass that name on.`);
    // A GET and a HEAD have no use for a body. When one comes all the same, the site is not given it, and it ends as every other.
    const body = bodyOf(req, run ? MOST.run : MOST.form, time.after), given = !/^(?:GET|HEAD)$/.test(req.method) && { body: body.stream, duplex: 'half' };
    // To somebody who may still be sending: the whole answer at once, which its length says, and then the end of the line.
    const early = async (status, lines, words) => {
      res.writeHead(status, [...lines, 'content-length', String(words.length), 'connection', 'close']).flushHeaders();
      if (req.method !== 'HEAD' && words.length) res.write(words);
      await body.rest();
      res.end();
    };
    const tooMuch = () => early(413, ['content-type', 'text/plain; charset=utf-8', 'cache-control', 'no-store'], Buffer.from('That is too much for one request.\n'));
    try {
      if (body.over) return await tooMuch();
      const headers = new Headers(Object.entries(req.headers).filter(([name, value]) => typeof value === 'string' && !NOT_PASSED_ON.test(name)));
      headers.set('cf-connecting-ip', asker(req));
      const answer = await site.fetch(new Request(origin + req.url, { method: req.method, headers, redirect: 'manual', ...given }), env, context);
      if (body.over) return await tooMuch();
      const lines = [...answer.headers].flat();      // flat, so that each of several cookies has a line of its own
      if (!req.complete) return await early(answer.status, answer.headers.has('content-length') ? [...answer.headers].filter(([name]) => name !== 'content-length').flat() : lines, Buffer.from(await answer.arrayBuffer()));
      res.writeHead(answer.status, lines);
      if (!answer.body || req.method === 'HEAD') { await answer.body?.cancel(); res.end(); return; }
      await pipeline(Readable.fromWeb(answer.body), res);
    } catch (err) {
      if (req.destroyed && !req.complete || err?.code === 'ERR_STREAM_PREMATURE_CLOSE') return;      // whoever asked has gone
      console.error(err);
      if (res.headersSent) res.destroy();
      else say(500, 'Something went wrong.');
    }
  });
}
