// The site as a program of its own (serve.mjs): made, started, used, cut off, started again.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { databaseIn, give, missing, open } from './data.mjs';

const PROGRAM = fileURLToPath(new URL('./serve.mjs', import.meta.url)), ADDRESS = 'https://homes.example.org';
const root = mkdtempSync(join(tmpdir(), 'host-serve-')), running = new Set();
after(() => { for (const p of running) p.kill('SIGKILL'); rmSync(root, { recursive: true }); });
const environment = (at, more) => ({ PATH: process.env.PATH, HOUSE_DATA: at, HOUSE_LISTEN: '0', ...more });

/** A command that ends by itself: how, and what it said. */
function does(at, words, more = {}, node = []) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [...node, PROGRAM, ...words], { env: environment(at, more), encoding: 'utf8', timeout: 30_000 });
  return { status, stdout, stderr };
}

/** The site as it runs, until `kill`. */
async function start(at, more = {}, node = [], args = []) {
  const p = spawn(process.execPath, [...node, PROGRAM, ...args], { env: environment(at, more), stdio: ['ignore', 'pipe', 'pipe'] }), its = { p, said: '' };
  running.add(p);
  its.ended = new Promise((done) => p.once('exit', (code, sign) => { running.delete(p); done([code, sign]); }));
  for (const from of [p.stdout, p.stderr]) from.on('data', (d) => { its.said += d; });
  await new Promise((done, fail) => { p.stdout.on('data', () => /To stop it/.test(its.said) && done()); p.once('exit', () => fail(new Error(its.said))); });
  its.port = Number(/(?:from http:\/\/127\.0\.0\.1|http:\/\/localhost):(\d+)/.exec(its.said)[1]);
  its.kill = (sign) => { p.kill(sign); return its.ended; };
  /** A request as the proxy brings it. `form`: what a page of the site sends. */
  its.ask = (path, { cookie, token, form, json } = {}) => new Promise((done, fail) => {
    const headers = { host: args[0] === 'local' ? `localhost:${its.port}` : 'homes.example.org', 'x-forwarded-for': '203.0.113.9', ...(cookie && { cookie }), ...(token && { authorization: `Bearer ${token}` }), ...(form && { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' }) };
    request({ host: '127.0.0.1', port: its.port, path, method: form || json ? 'POST' : 'GET', headers, agent: false }, (res) => { let body = ''; res.setEncoding('utf8').on('data', (d) => { body += d; }).on('end', () => done({ status: res.statusCode, headers: res.headers, body })).on('error', fail); })
      .on('error', fail).end(form ? String(new URLSearchParams(form)) : json && JSON.stringify(json));
  });
  its.signIn = async (password) => { const r = await its.ask('/login/password', { form: { password } }); return [r.status, r.headers['set-cookie']?.[0].split(';')[0]]; };
  return its;
}

/** A new site's folder, and its secrets. */
function made(name) {
  const at = join(root, name), r = does(at, ['new', ADDRESS]), secrets = parseEnv(readFileSync(join(at, 'site.env'), 'utf8'));
  assert.equal(r.status, 0, r.stderr);
  return { at, secrets, said: r.stdout };
}

test('a new site is made, opened with its password, and has everything still after it was cut off', async () => {
  const { at, secrets, said } = made('new');
  assert.deepEqual([said.split(secrets.SITE_PASSWORD).length - 1, ['SESSION_SECRET', 'INGEST_TOKEN', 'VAPID_KEY'].some((name) => said.includes(secrets[name]))], [1, false], 'the password once, and no other secret');
  const first = await start(at);
  assert.equal(first.said, `The site is at ${ADDRESS}. A proxy brings it there from http://127.0.0.1:${first.port}. All that it keeps is in ${at}. To stop it: Ctrl-C.\n`);
  assert.deepEqual([(await first.ask('/')).status, (await first.signIn('a guess'))[0], (await first.ask('/api/state?kind=meta')).status, (await first.ask('/api/state?kind=meta', { token: 'a guess' })).status], [303, 401, 401, 401]);
  const [status, cookie] = await first.signIn(secrets.SITE_PASSWORD), token = secrets.INGEST_TOKEN;
  assert.equal(status, 303);
  assert.equal((await first.ask('/', { cookie })).status, 200);
  const base = /name="base" value="(\d+)"/.exec((await first.ask('/guidance', { cookie })).body)[1];
  assert.equal((await first.ask('/guidance', { cookie, form: { text: 'Light, and a place for the bicycles.', base } })).status, 303);
  const now = Date.now();
  assert.equal((await first.ask('/api/run/start', { token, json: { contract: 2, id: 'r_1', kind: 'normal', started: now } })).status, 200);
  assert.deepEqual(await first.kill('SIGKILL'), [null, 'SIGKILL']);      // the power fails

  const again = await start(at);
  assert.match((await again.ask('/guidance', { cookie })).body, /Light, and a place for the bicycles\./, 'who was signed in still is, and what was saved is there');
  assert.equal((await again.ask('/api/run/start', { token, json: { contract: 2, id: 'r_2', kind: 'normal', started: now } })).status, 409, 'the run that was at work still holds the site');
  assert.deepEqual([again.said.includes('new tables'), await again.kill('SIGTERM')], [false, [0, null]]);
});

test('one program serves a folder; beside it the site is asked how it is, and copied', async () => {
  const { at } = made('beside'), site = await start(at), its = { HOUSE_LISTEN: String(site.port) };
  assert.deepEqual(does(at, [], { HOUSE_LISTEN: '0' }), { status: 1, stdout: '', stderr: `The site of ${at} runs already.\n` });
  assert.deepEqual(does(at, ['check'], its), { status: 0, stdout: 'The site answers, and so does its database.\n', stderr: '' });
  const [, file] = /^A copy of the database is in (.*copies.house-[\dT-]+\.sqlite)\n$/.exec(does(at, ['copy']).stdout), copied = open(file);
  assert.deepEqual([missing(copied), copied.prepare('SELECT count(*) AS n FROM people').get().n], [[], 1]);
  copied.close();
  assert.equal((await site.ask('/login/')).status, 200);
  await site.kill('SIGINT');
  assert.match(does(at, ['check'], its).stderr, /^The site does not answer at 127\.0\.0\.1:\d+: .*ECONNREFUSED/);
});

test('asked to stop, it answers who is waiting and then ends; asked twice, it ends at once', async () => {
  const { at, secrets } = made('stop'), site = await start(at);
  const slow = (up) => new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: up.port, path: '/login/password', method: 'POST', agent: false, headers: { host: 'homes.example.org', 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' } }, (res) => { res.resume(); done(res.statusCode); }).on('error', fail);
    req.write('password=');
    setTimeout(() => up.p.kill('SIGTERM'), 100);
    setTimeout(() => req.end(secrets.SITE_PASSWORD), 400);
  });
  assert.equal(await slow(site), 303);
  assert.deepEqual(await site.ended, [0, null]);
  const again = await start(at), left = slow(again).catch(() => 'cut off');
  setTimeout(() => again.p.kill('SIGTERM'), 200);
  assert.deepEqual([await again.ended, await left], [[1, null], 'cut off']);
});

test('newer code gives an older database its tables, and first makes a copy', async () => {
  const { at } = made('older'), db = open(databaseIn(at)), all = missing(db);
  give(db, all.slice(0, -1));
  db.close();
  const site = await start(at), [copy] = readdirSync(join(at, 'copies'));
  assert.ok(site.said.startsWith(`This code has new tables: ${all.at(-1)}. The database as it was before them is in ${join(at, 'copies', copy)}\n`), site.said);
  assert.equal((await site.ask('/login/')).status, 200);
  await site.kill('SIGTERM');
  const before = open(join(at, 'copies', copy));
  assert.deepEqual(missing(before), all.slice(-1));
  before.close();
});

test('what goes wrong where nobody waits is logged, and the site goes on', async () => {
  const { at } = made('stray'), site = await start(at, {}, ['--import', `data:text/javascript,process.once('SIGUSR2', () => { Promise.reject(new Error('nobody waited')); })`]);
  site.p.kill('SIGUSR2');
  while (!site.said.includes('nobody waited')) await new Promise((done) => setTimeout(done, 20));
  assert.equal((await site.ask('/login/')).status, 200);
  assert.deepEqual(await site.kill('SIGTERM'), [0, null]);
});

test('what stands in the way is said in a sentence, without a stack of errors', async () => {
  const { at } = made('wrong'), other = createServer().listen(0, '127.0.0.1').unref();
  await new Promise((done) => other.once('listening', done));
  const { port } = other.address(), none = join(root, 'none'), says = (words, why, where = at, more = {}) => { const r = does(where, words, more); assert.deepEqual([r.status, r.stdout, r.stderr.split('\n').length], [1, '', 2], `${words}: ${r.stderr}`); assert.match(r.stderr, why); };
  says([], /^The site does not start without SITE_URL .* To make a new site: node site\/host\/serve\.mjs new https:\/\/YOUR-ADDRESS$/m, none);
  says([], new RegExp(`^Another program answers at 127\\.0\\.0\\.1:${port} already\\. Stop that one, or name another place: HOUSE_LISTEN=${port + 1}$`, 'm'), at, { HOUSE_LISTEN: String(port) });
  says([], new RegExp(`:${port} already\\. Stop that one, or give this site another address: SITE_URL='http://localhost:${port + 1}' in .*site\\.env, and the same in run\\.env beside it$`, 'm'), at, { SITE_URL: `http://localhost:${port}`, HOUSE_LISTEN: '' });
  says([], /^HOUSE_LISTEN is here\. Give a port, or an address and a port: 0\.0\.0\.0:8787$/m, at, { HOUSE_LISTEN: 'here' });
  says(['new'], /^Say where the site will be/m, none);
  says(['new', ADDRESS], /site\.env is there already/);
  says(['copy'], /^There is no .*house\.sqlite\.$/m, made('never').at);
  says(['begin'], /^There is no command begin\./m);
  says(['copy', 'a', 'b'], /^Too many words after copy\.$/m);
  for (const old of ['18.20.8', '22.17.1', '23.11.0']) {
    const r = does(at, [], {}, ['--import', `data:text/javascript,Object.defineProperty(process.versions,'node',{value:'${old}'})`]);
    assert.deepEqual(r, { status: 1, stdout: '', stderr: `This needs Node 22.18 or later (22 or 24). This is Node ${old}. Get a newer one at https://nodejs.org and type the same again.\n` });
  }
  const without = does(at, [], {}, ['--import', `data:text/javascript,Object.defineProperty(process.features,'typescript',{value:false})`]);
  assert.deepEqual([without.status, without.stdout], [1, '']);
  assert.match(without.stderr, /^This Node [\d.]+ was made without what reads TypeScript, .* Get one at https:\/\/nodejs\.org and type the same again\.\n$/);
});


test('a saved search survives a backup and a restore to a fresh site, without replacing an existing database', async () => {
  const source = made('source'), up = await start(source.at);
  const [, cookie] = await up.signIn(source.secrets.SITE_PASSWORD);
  const base = /name="base" value="(\d+)"/.exec((await up.ask('/guidance', { cookie })).body)[1];
  assert.equal((await up.ask('/guidance', { cookie, form: { text: 'Sun on the balcony.', base } })).status, 303);
  const file = join(root, 'saved.sqlite');
  assert.equal(does(source.at, ['copy', file]).status, 0);
  const saved = readFileSync(file);
  await up.kill('SIGTERM');
  assert.equal(does(source.at, ['restore', file]).status, 1);
  const target = made('recovered');
  assert.equal(does(target.at, ['restore', join(source.at, 'host.sqlite')]).status, 1);
  const done = does(target.at, ['restore', file]);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(does(target.at, ['restore', file]).status, 1);
  assert.deepEqual(readFileSync(file), saved);
  const recovered = await start(target.at);
  const [, fresh] = await recovered.signIn(target.secrets.SITE_PASSWORD);
  assert.match((await recovered.ask('/guidance', { cookie: fresh })).body, /Sun on the balcony/);
  await recovered.kill('SIGTERM');
});

test('local makes a loopback site once, keeps its data and ignores deployment variables', async () => {
  const at = join(root, 'local'), portProbe = createServer();
  await new Promise(done => portProbe.listen(0, '127.0.0.1', done));
  const port = portProbe.address().port;
  await new Promise(done => portProbe.close(done));
  const first = await start(at, { HOUSE_LISTEN: '0.0.0.0:0', SITE_URL: ADDRESS }, [], ['local', String(port)]);
  const env = readFileSync(join(at, 'site.env'), 'utf8'), { SITE_PASSWORD, INGEST_TOKEN, SITE_URL } = parseEnv(env);
  assert.equal(SITE_URL, `http://localhost:${port}`);
  assert.equal(first.port, port);
  assert.ok(!first.said.includes(SITE_PASSWORD) && !first.said.includes(INGEST_TOKEN));
  const [status, cookie] = await first.signIn(SITE_PASSWORD);
  assert.equal(status, 303);
  const base = /name="base" value="(\d+)"/.exec((await first.ask('/guidance', { cookie })).body)[1];
  assert.equal((await first.ask('/guidance', { cookie, form: { text: 'Near the park.', base } })).status, 303);
  await first.kill('SIGTERM');
  assert.equal(does(at, ['local', port === 8798 ? '8799' : '8798']).status, 1);
  const again = await start(at, {}, [], ['local']);
  assert.equal(readFileSync(join(at, 'site.env'), 'utf8'), env);
  assert.match((await again.ask('/guidance', { cookie })).body, /Near the park/);
  await again.kill('SIGTERM');
});

test('local refuses an invalid port, a hosted site and a folder with existing files', () => {
  const at = join(root, 'port');
  for (const port of ['-1', '0', '65536', '8.5', 'hostname']) assert.equal(does(at, ['local', port]).status, 1);
  const other = made('remote');
  assert.match(does(other.at, ['local']).stderr, /different site/);
  const mixed = join(root, 'mixed');
  mkdirSync(mixed);
  mkdirSync(join(mixed, 'copies'));
  assert.match(does(mixed, ['local']).stderr, /Existing files were kept/);
  assert.ok(!readdirSync(mixed).includes('site.env'));
});

test('a busy port leaves no password, token or database and a different port works', async () => {
  const at = join(root, 'busy-local'), other = createServer();
  await new Promise(done => other.listen(0, '127.0.0.1', done));
  try {
    const busy = does(at, ['local', String(other.address().port)]);
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, /already in use/);
    assert.deepEqual(readdirSync(at).filter(f => !f.startsWith('host.sqlite')), []);
    const site = await start(at, {}, [], ['local']);
    assert.equal((await site.ask('/login/')).status, 200);
    await site.kill('SIGTERM');
  } finally { other.close(); }
});
