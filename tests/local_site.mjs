// The site on this computer for tests/test_here.py, in the place of `wrangler dev`: the Worker itself over HTTP, on an empty database in memory.
//
//   node --import ./site/worker/lib/text-modules.mjs tests/local_site.mjs dev --local --config out/local/wrangler.jsonc

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import worker from '../site/worker/index.ts';
import { testDb } from '../site/worker/lib/testdb.ts';

const file = process.argv.at(-1), its = JSON.parse(readFileSync(file, 'utf8'));
const held = Object.fromEntries(readFileSync(join(dirname(file), '.dev.vars'), 'utf8').trim().split('\n').map((line) => /^(\w+)='(.*)'$/.exec(line).slice(1)));
const env = { ...testDb({ bare: true }).env, ...held, ...its.vars };

createServer(async (req, res) => {
  const sent = [];
  for await (const part of req) sent.push(part);
  const said = await worker.fetch(new Request(its.vars.SITE_URL + req.url, { method: req.method, headers: req.headers, redirect: 'manual', ...(sent.length ? { body: Buffer.concat(sent) } : {}) }), env,
    { waitUntil: (p) => void p.catch(() => {}), passThroughOnException() {} });
  res.writeHead(said.status, [...said.headers].flat()).end(Buffer.from(await said.arrayBuffer()));
}).listen(its.dev.port, 'localhost');
