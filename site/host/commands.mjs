// What each command of serve.mjs does.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copy, copyName, databaseIn, give, given, missing, open, restore, Stopped, take } from './data.mjs';
import { FILE, fresh, PORT, RUN, settings } from './settings.mjs';

const CODE = new URL('../worker/', import.meta.url);
const HERE = 'node site/host/serve.mjs';
const LAST = 10_000;      // milliseconds that a request or a mail under way still gets when the site is stopped

const folderOf = (environment) => resolve(environment.HOUSE_DATA?.trim() || fileURLToPath(new URL('../../data/site', import.meta.url)));

/** Where it listens: this machine alone unless HOUSE_LISTEN says otherwise, and for a site at http://localhost the port of its address. */
export function listenAt(address, environment = process.env) {
  const said = environment.HOUSE_LISTEN?.trim(), own = new URL(address);
  if (!said) return { host: '127.0.0.1', port: own.protocol === 'http:' ? Number(own.port || 80) : PORT };
  const found = /^(?:\[?([^\]]+)\]?:)?(\d{1,5})$/.exec(said);
  if (!found || Number(found[2]) > 65535) throw new Stopped(`HOUSE_LISTEN is ${said}. Give a port, or an address and a port: 0.0.0.0:${PORT}`);
  return { host: found[1] ?? '127.0.0.1', port: Number(found[2]) };
}

/** Which code this is: another one works every number that a page keeps out anew (worker/lib/cache.ts). */
function build() {
  const all = createHash('sha256');
  for (const name of readdirSync(CODE, { recursive: true }).filter((n) => /\.(?:ts|json)$/.test(n) && !/\.test\.ts$/.test(n)).sort()) all.update(name).update(readFileSync(new URL(name.replaceAll('\\', '/'), CODE)));
  return all.digest('hex').slice(0, 16);
}

/** The site's code, which Node reads as it stands. */
async function code() {
  await import('../worker/lib/text-modules.mjs');
  const [{ default: site }, { HOURLY, MORNING }] = await Promise.all([import('../worker/index.ts'), import('../worker/push.ts')]);
  return { site, crons: [HOURLY, MORNING] };
}

/** The site, from its folder to its timers. Answers its address and how to stop it. */
export async function serve(folder, environment = process.env, say = console.log) {
  const its = settings(folder, environment), where = listenAt(its.SITE_URL, environment);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const held = take(folder);
  let db;
  try {
    db = open(databaseIn(folder));
    const names = missing(db);
    if (names.length && given(db).length) say(`This code has new tables: ${names.join(', ')}. The database as it was before them is in ${await copy(databaseIn(folder), () => copyName(folder))}`);
    give(db, names);
    const [{ site, crons }, { d1 }, { serverOf }, { keep }] = await Promise.all([code(), import('./d1.mjs'), import('./http.mjs'), import('./timers.mjs')]);
    const env = { ...its, DB: d1(db), BUILD: { id: build() } }, under = new Set();
    const wait = (work) => { const one = Promise.resolve(work).catch((err) => console.error(err)).finally(() => under.delete(one)); under.add(one); };
    const server = serverOf(site, env, its.SITE_URL, wait);
    // At http://localhost the port is part of the address, and has to change with it. Behind a proxy only the proxy knows it.
    const other = its.SITE_URL.startsWith('https:') ? `name another place: HOUSE_LISTEN=${where.port + 1}` : `give this site another address: SITE_URL='http://localhost:${where.port + 1}' in ${join(folder, FILE)}, and the same in ${RUN} beside it`;
    await new Promise((done, fail) => server.once('error', (err) => fail(err.code === 'EADDRINUSE' ? new Stopped(`Another program answers at ${where.host}:${where.port} already. Stop that one, or ${other}`) : err)).listen(where.port, where.host, done));
    const timers = keep(crons, held, (cron, time) => site.scheduled({ cron, scheduledTime: time, noRetry() {} }, env, { waitUntil: wait }));
    void timers.tick();
    return {
      address: its.SITE_URL, port: server.address().port, host: where.host, timers,
      stop: async () => {
        const shut = new Promise((done) => server.close(done)), late = new Promise((done) => setTimeout(done, LAST).unref());
        await Promise.race([Promise.all([shut, timers.stop()]).then(() => Promise.all(under)), late]);
        server.closeAllConnections();
        db.close();
        held.free();
      },
    };
  } catch (err) {
    if (db?.isOpen) db.close();
    held.free();
    throw err;
  }
}

/** Whether the site that runs answers as it should: its sign-in page as a browser asks for it, and its database as the run does. */
async function check(folder, environment) {
  const its = settings(folder, environment), { host, port } = listenAt(its.SITE_URL, environment);
  const ask = (path, headers) => new Promise((done, fail) => request({ host: /^(?:0\.0\.0\.0|::)$/.test(host) ? 'localhost' : host, port, path, agent: false, timeout: 10_000, headers: { host: new URL(its.SITE_URL).host, ...headers } }, (res) => { res.resume(); done(res.statusCode); })
    .on('timeout', function () { this.destroy(new Error('no answer in ten seconds')); }).on('error', fail).end()).catch((err) => { throw new Stopped(`The site does not answer at ${host}:${port}: ${err.message}`); });
  const page = await ask('/login/'), data = await ask('/api/state?kind=meta', { authorization: `Bearer ${its.INGEST_TOKEN}` });
  if (page !== 200) throw new Stopped(`The site's sign-in page does not come (${page}).`);
  if (data !== 200) throw new Stopped(`The site answers, and does not give the run what it asks for (${data}).`);
  console.log('The site answers, and so does its database.');
}

/** Local setup is entirely opt-in. Never publish a saved site using a shell's deployment settings. */
async function local(folder, port) {
  if (port !== undefined && (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)) {
    throw new Stopped('Give a port between 1 and 65535.');
  }
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const held = take(folder);
  try {
    if (existsSync(join(folder, FILE))) {
      const site = new URL(settings(folder, {}).SITE_URL);
      if (site.protocol !== 'http:' || site.hostname !== 'localhost') {
        throw new Stopped('That folder already belongs to a different site. Choose an empty HOUSE_DATA folder.');
      }
      if (port && Number(site.port || 80) !== Number(port)) {
        throw new Stopped(`This site already uses ${site.origin}. Leave the port out or choose a fresh HOUSE_DATA folder.`);
      }
      return false;
    }
    if (readdirSync(folder).some(name => !['host.sqlite', 'host.sqlite-journal'].includes(name))) {
      throw new Stopped('Local setup needs an empty folder or a site it already set up. Existing files were kept. Choose an empty HOUSE_DATA folder.');
    }
    // Reserve a free loopback port before writing either settings file. An
    // existing local run often has 8787 already. Never choose a different
    // port if the user requested a specific one.
    const probe = createServer(socket => socket.destroy());
    const bind = number => new Promise((resolve, reject) => {
      probe.once('error', reject).listen(number, '127.0.0.1', resolve);
    });
    try {
      try { await bind(Number(port || PORT)); } catch (err) {
        if (err.code !== 'EADDRINUSE') throw err;
        if (port) throw new Stopped(`Port ${port} is already in use. Try another port or leave it out.`);
        await bind(0);
      }
      await fresh(folder, `http://localhost:${probe.address().port}`);
    } finally {
      if (probe.listening) await new Promise(done => probe.close(done));
    }
    return true;
  } finally { held.free(); }
}

/** A command as it was typed. */
export async function typed(words, environment = process.env) {
  const [what, name, ...more] = words, folder = folderOf(environment);
  if (more.length) throw new Stopped(`Too many words after ${what}.`);
  if (what === undefined || what === 'local') {
    const first = what === 'local' && await local(folder, name);
    process.on('unhandledRejection', (err) => console.error(err));      // as on Cloudflare: what goes wrong in one request, and nobody waited for, takes no other along
    const up = await serve(folder, what === 'local' ? {} : environment);
    if (what === 'local') {
      if (first && process.stdout.isTTY) console.log(`Sign in with this password: ${settings(folder, {}).SITE_PASSWORD}`);
      console.log(`The password is SITE_PASSWORD in ${join(folder, FILE)}. Keep that file private.`);
    }
    console.log(`The site is at ${up.address}${up.address.startsWith('https') ? `. A proxy brings it there from http://${up.host}:${up.port}` : ''}. All that it keeps is in ${folder}. To stop it: Ctrl-C.`);
    let once = false;
    for (const sign of ['SIGINT', 'SIGTERM']) process.on(sign, () => { if (once) process.exit(1); once = true; up.stop().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); }); });
  } else if (what === 'new') {
    if (!name) throw new Stopped(`Say where the site will be: ${HERE} new https://homes.example.org`);
    const its = await fresh(folder, name);
    console.log(`The site at ${its.SITE_URL} has its secrets now, in ${join(folder, FILE)}. Your password, to sign in with:\n\n    ${its.SITE_PASSWORD}\n\nKeep it in your password manager. What the run needs is in ${join(folder, RUN)}. Now start the site: ${HERE}`);
  } else if (what === 'check') await check(folder, environment);
  else if (what === 'copy') console.log(`A copy of the database is in ${await copy(databaseIn(folder), name ? resolve(name) : () => copyName(folder))}`);
  else if (what === 'restore') {
    if (!name) throw new Stopped('Give the path to a backup made by the copy command.');
    await restore(resolve(name), folder);
    console.log('The database is restored. Check the site settings before starting it.');
  }
  else throw new Stopped(`There is no command ${what}. Type ${HERE}, or one of these after it: local, new, check, copy, restore.`);
}
