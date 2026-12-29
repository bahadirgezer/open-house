// The site over HTTP (http.mjs), with a small site in the place of the real one: it answers what it was asked, and what a test tells it to.

import assert from 'node:assert/strict';
import { request } from 'node:http';
import { connect } from 'node:net';
import { after, before, test } from 'node:test';
import { serverOf } from './http.mjs';

const ADDRESS = 'https://homes.example.org', MB = 1024 * 1024;
let server, port, answer, asked = [];
const left = [], logged = [], log = console.error;
const site = { fetch: async (req, env, ctx) => { asked.push(req); return answer(req, env, ctx); } };

before(async () => {
  server = serverOf(site, { its: 'environment' }, ADDRESS, (work) => left.push(work));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  console.error = (err) => { if (err instanceof Error) logged.push(err); };      // Node says things of itself there too
});
after(() => { console.error = log; server.closeAllConnections(); server.close(); });

/** One request as a browser behind a proxy sends it, and what came back. `body` may be a list of pieces. */
const ask = (path, { method = 'GET', headers = {}, body, host = 'homes.example.org' } = {}) => new Promise((done, fail) => {
  asked = [];
  const req = request({ host: '127.0.0.1', port, path, method, agent: false, headers: { host, ...headers } }, (res) => {
    const all = [];
    res.on('data', (d) => all.push(d)).on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(all) })).on('error', fail);
  }).on('error', fail);
  for (const piece of [body ?? []].flat()) req.write(piece);
  req.end();
});
const say = (words, init) => () => new Response(words, init);

test('the site is asked at its own address, https included, with what the browser sent', async () => {
  answer = async (req, env, ctx) => { ctx.waitUntil(Promise.resolve('later')); return Response.json({ url: req.url, method: req.method, body: await req.text(), env, headers: Object.fromEntries(req.headers) }); };
  const r = await ask('/all?town=2800&town=2801&q=a%2Fb', { method: 'POST', body: ['price=', '380000'], headers: { cookie: 'a=1; b=2', 'content-type': 'application/x-www-form-urlencoded', 'x-live': 'list', te: 'trailers', 'proxy-authorization': 'Basic x', 'cf-ray': 'made up', 'x-forwarded-proto': 'http' } });
  const { headers, ...its } = JSON.parse(r.body);
  assert.deepEqual(its, { url: `${ADDRESS}/all?town=2800&town=2801&q=a%2Fb`, method: 'POST', body: 'price=380000', env: { its: 'environment' } });
  assert.deepEqual(headers, { host: 'homes.example.org', cookie: 'a=1; b=2', 'content-type': 'application/x-www-form-urlencoded', 'x-live': 'list', 'x-forwarded-proto': 'http', 'cf-connecting-ip': '127.0.0.1' });
  assert.deepEqual(await Promise.all(left), ['later'], 'what goes on after the answer is handed over');
});

test('each cookie has a line of its own, and an answer without a body has none', async () => {
  const headers = new Headers({ location: '/', 'x-robots-tag': 'noindex' });
  for (const c of ['a=1; Secure', 'b=2; Expires=Tue, 29 Dec 2026 10:00:00 GMT']) headers.append('set-cookie', c);
  answer = say(null, { status: 303, headers });
  const r = await ask('/login/password', { method: 'POST' });
  assert.deepEqual([r.status, r.headers['set-cookie'], r.headers.location, r.body.length], [303, ['a=1; Secure', 'b=2; Expires=Tue, 29 Dec 2026 10:00:00 GMT'], '/', 0]);
  for (const status of [204, 304]) { answer = say(null, { status }); assert.equal((await ask('/')).status, status); }
  answer = say('a whole page', { headers: { 'content-type': 'text/html' } });
  const head = await ask('/', { method: 'HEAD' });
  assert.deepEqual([head.status, head.headers['content-type'], head.body.length], [200, 'text/html', 0]);
});

test('an answer goes out as it comes, and bytes stay what they are', async () => {
  let go;
  const second = new Promise((done) => { go = done; });
  answer = say(new ReadableStream({ async start(c) { c.enqueue(new Uint8Array([0, 255, 13, 10])); await second; c.enqueue(new Uint8Array([7])); c.close(); } }));
  const all = await new Promise((done, fail) => request({ host: '127.0.0.1', port, path: '/', agent: false, headers: { host: 'homes.example.org' } }, (res) => {
    const got = [];
    res.on('data', (d) => { got.push(...d); if (got.length === 4) go(); }).on('end', () => done(got));      // the rest is made only once the first is here
  }).on('error', fail).end());
  assert.deepEqual(all, [0, 255, 13, 10, 7]);
});

test('a body is read as the site asks for it: none of it for somebody without a token', async () => {
  answer = say('unauthorized', { status: 401 });
  assert.equal((await ask('/api/ingest', { method: 'POST', body: Buffer.alloc(7 * MB) })).status, 401);
  assert.equal(asked[0].bodyUsed, false);
  let first;
  answer = async (req) => { const from = req.body.getReader(); first = (await from.read()).value.length; from.releaseLock(); return new Response('seen'); };
  assert.equal(String((await ask('/api/ingest', { method: 'POST', body: Buffer.alloc(4 * MB) })).body), 'seen');
  assert.ok(first < MB, `the site had ${first} bytes in its hands, and not all four million`);
});

test('a body that weighs too much is refused, said before or found on the way', async () => {
  answer = async (req) => { try { return new Response(String((await req.text()).length)); } catch { return new Response('no form', { status: 400 }); } };
  const whole = { method: 'POST', body: Buffer.alloc(8 * MB, 'a') }, more = { method: 'POST', body: [Buffer.alloc(8 * MB), 'b'] };
  assert.equal(String((await ask('/api/ingest', whole)).body), String(8 * MB));
  assert.equal((await ask('/api/ingest', { ...more, headers: { 'content-length': 8 * MB + 1 } })).status, 413);
  assert.equal(asked.length, 0, 'the site is not even asked');
  assert.equal((await ask('/api/ingest', more)).status, 413, 'nobody said how much it would be');
  assert.equal((await ask('/guidance', { method: 'POST', body: [Buffer.alloc(MB), 'b'] })).status, 413, 'a form may weigh less');
  assert.equal((await ask('/guidance', { method: 'POST', body: Buffer.alloc(MB, 'a') })).status, 200);
});

test('somebody who sends without end is cut off', async () => {
  answer = say('unauthorized', { status: 401 });
  for (const [path, most] of [['/guidance', 8 * MB], ['/api/ingest', 64 * MB]]) {
    const sent = await new Promise((done) => {
      let n = 0;
      const req = request({ host: '127.0.0.1', port, path, method: 'POST', agent: false, headers: { host: 'homes.example.org' } }).on('error', () => {}).on('response', (res) => res.on('error', () => {}).resume()).on('close', () => done(n));
      const more = () => { do n += MB / 4; while (!req.destroyed && req.write(Buffer.alloc(MB / 4))); };
      req.on('drain', more);
      more();
    });
    assert.ok(sent < most + 16 * MB, `${path} took ${sent / MB} MB`);
  }
});

test('a slow sender has the refusal at once and is let go soon after, and nobody holds a line for long', async () => {
  const site = { fetch: async (request) => (request.headers.has('authorization') ? new Response(String((await request.text()).length)) : new Response('unauthorized', { status: 401 })) };
  const up = async (time) => { const its = serverOf(site, {}, 'https://homes.example.org', () => {}, time); await new Promise((done) => its.listen(0, '127.0.0.1', done)); return its; };
  /** Writes these lines, then a letter every 40 milliseconds: when the answer came, when the line ended, and what was said. */
  const drip = (to, head) => new Promise((done) => {
    const from = performance.now(), line = connect(to.address().port, '127.0.0.1'), its = { said: '' };
    const more = setInterval(() => line.write('x'), 40);
    line.on('data', (d) => { its.came ??= performance.now() - from; its.said += d; }).on('error', () => {}).on('close', () => { clearInterval(more); done({ ...its, ended: performance.now() - from }); });
    line.write(head);
  });
  const post = (more, how = 'POST /api/ingest') => `${how} HTTP/1.1\r\nhost: homes.example.org\r\n${more}\r\n`;
  // The times lie far apart, so that a computer that is busy says the same: a second after the answer on the one, and a minute for a request there.
  const one = await up({ head: 60_000, all: 60_000, after: 1000 }), short = await up({ head: 300, all: 700, after: 250 });
  try {
    // A GET and a HEAD have no use for a body, and somebody may send one all the same.
    const [refused, tooMuch, get, head, pieces] = await Promise.all([post('content-length: 5000000\r\n'), post('content-length: 9000000\r\n'), post('content-length: 5000\r\n', 'GET /login/'),
      post('content-length: 5000\r\n', 'HEAD /login/'), `${post('transfer-encoding: chunked\r\n', 'GET /login/')}ffff\r\n`].map((lines) => drip(one, lines)));
    for (const it of [refused, get, pieces]) assert.match(it.said, /^HTTP\/1\.1 401 [^]*unauthorized$/);
    assert.match(head.said, /^HTTP\/1\.1 401 [^]*\r\n\r\n$/);
    assert.match(tooMuch.said, /^HTTP\/1\.1 413 [^]*too much for one request/);
    for (const it of [refused, tooMuch, get, head, pieces]) assert.ok(it.came + 300 < it.ended && it.ended < 20_000, `answered after ${it.came}, let go after ${it.ended}`);
    for (const lines of [post('content-length: 5000000\r\nauthorization: Bearer t\r\n'), 'GET /login/ HTTP/1.1\r\nx-']) {
      const it = await drip(short, lines);
      assert.match(it.said, /^HTTP\/1\.1 408 /);
      assert.ok(it.ended < 20_000, `let go after ${it.ended}`);
    }
  } finally { for (const its of [one, short]) { its.closeAllConnections(); its.close(); } }
});

test('a long address is taken, as Cloudflare takes one', async () => {
  answer = (req) => new Response(String(req.url.length));
  assert.equal((await ask(`/all?${'town=2800&'.repeat(3000)}`)).status, 200);
});

test('another name than the site’s own gets no page, but the run may use one: it brings its token', async () => {
  answer = say('here');
  for (const host of ['127.0.0.1', 'homes.example.org.evil.example', 'homes.example.org:8787']) assert.equal((await ask('/', { host })).status, 421, host);
  assert.equal(asked.length, 0);
  assert.match(String((await ask('/', { host: 'other' })).body), /answers at https:\/\/homes\.example\.org\. A proxy in front of it has to pass that name on/);
  assert.equal((await ask('/', { host: 'HOMES.example.org' })).status, 200);
  for (const path of ['/api/state?kind=meta', '/robots.txt']) assert.equal((await ask(path, { host: 'site:8787' })).status, 200, path);
  assert.equal(asked[0].url, `${ADDRESS}/robots.txt`, 'and the site is still asked at its own address');
});

test('who asks is the other end of the line, or what a proxy on this machine or its network says last', async () => {
  answer = (req) => new Response(req.headers.get('cf-connecting-ip'));
  const who = async (headers) => String((await ask('/', { headers })).body);
  assert.equal(await who({ 'x-forwarded-for': '203.0.113.9' }), '203.0.113.9');
  assert.equal(await who({ 'x-forwarded-for': '198.51.100.1, 203.0.113.9' }), '203.0.113.9', 'the first is what the browser says of itself');
  assert.equal(await who({ 'cf-connecting-ip': '198.51.100.1' }), '127.0.0.1', 'nobody outside can say it');
  const { asker } = await import('./http.mjs');
  const from = (remoteAddress, said) => asker({ socket: { remoteAddress }, headers: said ? { 'x-forwarded-for': said } : {} });
  for (const near of ['127.0.0.1', '::1', '10.1.2.3', '172.18.0.2', '192.168.1.4', '::ffff:172.18.0.2', 'fd00::5', 'fe80::1']) assert.equal(from(near, '203.0.113.9'), '203.0.113.9', near);
  for (const far of ['203.0.113.1', '172.32.0.1', '2001:db8::1', '11.0.0.1']) assert.equal(from(far, '203.0.113.9'), far, 'somebody outside, who may say anything');
  assert.equal(from('::ffff:203.0.113.1'), '203.0.113.1');
});

test('one request that goes wrong says little, is logged, and leaves the site as it was', async () => {
  logged.length = 0;
  answer = () => { throw new Error('the reason'); };
  const r = await ask('/');
  assert.deepEqual([r.status, String(r.body)], [500, 'Something went wrong.\n']);
  assert.match(String(logged[0]), /the reason/);
  answer = say(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('half')); setTimeout(() => c.error(new Error('broken off')), 20); } }));
  await assert.rejects(ask('/'), /aborted|ECONNRESET|socket hang up/, 'half a page does not pass for a whole one');
  answer = say('fine');
  assert.equal((await ask('/')).status, 200);
});

test('somebody who leaves halfway is no fault of the site', async () => {
  logged.length = 0;
  let over;
  const gone = new Promise((done) => { over = done; });
  answer = () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(64 * 1024)); }, cancel: () => over() }));
  await new Promise((done) => { const req = request({ host: '127.0.0.1', port, path: '/', agent: false, headers: { host: 'homes.example.org' } }, (res) => { res.once('data', () => { req.destroy(); done(); }); }).on('error', () => {}).end(); });
  await gone;
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(logged, []);
});

test('what is no request to a site is refused', async () => {
  answer = say('here');
  asked = [];
  const raw = (text) => new Promise((done) => { let got = ''; const line = connect(port, '127.0.0.1', () => line.write(text)); line.on('data', (d) => { got += d; }).on('close', () => done(got.split('\r\n')[0])).on('error', () => {}); });
  for (const first of ['GET http://homes.example.org/ HTTP/1.1', 'OPTIONS * HTTP/1.1', 'TRACE / HTTP/1.1']) assert.equal(await raw(`${first}\r\nHost: homes.example.org\r\n\r\n`), 'HTTP/1.1 400 Bad Request', first);
  assert.equal(asked.length, 0);
  assert.equal((await ask('//evil.example/x')).status, 200);
  assert.equal(asked[0].url, `${ADDRESS}//evil.example/x`, 'a path stays a path');
});
