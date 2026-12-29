// Tests only: the site's own tests, with each request sent over HTTP through this host (http.mjs) and each statement through its database (d1.mjs). In site/:
//
//   node --import ./worker/lib/text-modules.mjs --import ./host/through.mjs --test "worker/**/*.test.ts"
//
// A test reaches the site by the site's own `fetch`, and its database through lib/testdb.ts. Both are changed here as they are read, and no file is.

import { readFileSync } from 'node:fs';
import { request as send } from 'node:http';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serverOf } from './http.mjs';

const HERE = JSON.stringify(import.meta.url), D1 = JSON.stringify(new URL('./d1.mjs', import.meta.url).href), DATABASE = '/worker/lib/testdb.ts';
/** What stands in testdb.ts, and what stands there now. Where one of them is changed, this says so. */
const INSTEAD = [
  [`import type { Env } from '../env.ts';`, `import type { Env } from '../env.ts'; import { d1 as hostD1 } from ${D1};`],
  ['const plain = (rows: unknown[])', 'const host = hostD1(db);\n  const plain = (rows: unknown[])'],
  ['return said([sql], () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } }));', 'return said([sql], () => host.prepare(sql).bind(...args).run());'],
  ['const row = said([sql], () => db.prepare(sql).get(...(args as never[])));', 'const row = await said([sql], () => host.prepare(sql).bind(...args).first());'],
  ['return { results: plain(said([sql], () => db.prepare(sql).all(...(args as never[])))) };', 'return said([sql], () => host.prepare(sql).bind(...args).all());'],
  ['return said(list.map((s) => s.sql), () => {', 'return said(list.map((s) => s.sql), () => { return host.batch(list as never) as never;'],
];

registerHooks({
  load(url, context, next) {
    if (!url.endsWith(DATABASE) && !url.endsWith('.test.ts')) return next(url, context);
    let text = readFileSync(fileURLToPath(url), 'utf8').replace(/^import worker from '([^']*index\.ts)';/m, (_, from) => `import itsWorker from '${from}'; import { through } from ${HERE}; const worker = through(itsWorker);`);
    for (const [was, now] of url.endsWith(DATABASE) ? INSTEAD : []) {
      if (!text.includes(was)) throw new Error(`site${DATABASE} no longer has: ${was}`);
      text = text.replace(was, () => now);
    }
    return { format: 'module-typescript', shortCircuit: true, source: text };
  },
});

const up = new WeakMap();      // a server for each environment and address that a test has
export function through(site) {
  return { ...site, async fetch(request, env, ctx) {
    const at = new URL(request.url), all = up.get(env) ?? up.set(env, new Map()).get(env), its = all.get(at.origin) ?? {};
    if (!its.server) {
      its.server = serverOf(site, env, at.origin, (work) => its.ctx?.waitUntil(work));
      await new Promise((done) => its.server.listen(0, '127.0.0.1', done));
      its.server.unref();
      all.set(at.origin, its);
    }
    its.ctx = ctx;
    const headers = Object.fromEntries(request.headers), body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
    if (headers['cf-connecting-ip'] !== undefined) { headers['x-forwarded-for'] = headers['cf-connecting-ip']; delete headers['cf-connecting-ip']; }      // as a proxy says it
    return new Promise((done, fail) => send({ host: '127.0.0.1', port: its.server.address().port, method: request.method, path: request.url.slice(at.origin.length), headers: { ...headers, host: at.host, ...(body && { 'content-length': body.length }) }, agent: false }, (res) => {
      const got = [], back = new Headers();
      for (let i = 0; i < res.rawHeaders.length; i += 2) if (!/^(?:date|connection|keep-alive|transfer-encoding)$/i.test(res.rawHeaders[i])) back.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
      res.on('data', (d) => got.push(d)).on('error', fail).on('end', () => done(new Response([204, 205, 304].includes(res.statusCode) || request.method === 'HEAD' ? null : Buffer.concat(got), { status: res.statusCode, headers: back })));
    }).on('error', fail).end(body));
  } };
}
