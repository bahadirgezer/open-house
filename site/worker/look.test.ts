// Run `node look.mjs` from an isolated copy without installed packages. All tests use
// the same local HTTP server so the example must work from the copied files alone.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { byName, fill, HUNT, NOW, root, rows } from '../../bench/example-load.mjs';
import { about } from '../../bench/example-pages.mjs';
import { height, picture, square } from '../../bench/example-streets.mjs';
import { CITIES } from './lib/places.ts';
import { sunOf } from './lib/sun.ts';
import { LISTED } from './lib/sources-fixture.ts';
import { testDb } from './lib/testdb.ts';
import { OWNER } from './people.ts';
import { SITE } from './push.ts';
import { tileOf } from './tiles.ts';

/** What Look reads: its own files, the example homes, and the site. Tests, packages and the program's Python are no part of it. */
const NEEDS = ['look.mjs', 'bench/example-answer.mjs', 'bench/example-load.mjs', 'bench/example-pages.mjs', 'bench/example-site.mjs', 'bench/example-streets.mjs', 'bench/example-town.mjs', 'bench/example-labels.mjs', 'bench/open-page.mjs', 'bench/one-flat.mjs', 'bench/ranked.mjs', 'bench/public-files.mjs', 'examples/look', 'examples/results', 'examples/searches', 'examples/photos',
  'site/package.json', 'site/migrations', 'site/postcodes/belgium-postcodes.topo.json', 'site/worker',
  'tests/fixtures/hunt.json',              // testdb.ts loads this fixture even when the example supplies its own hunt.
  ].filter((f) => existsSync(`${root}${f}`));
/** Where supported, allow only local connections. Probe a reserved address (RFC 5737)
 *  to check the restriction before relying on it. */
const CLOSED = ['/usr/bin/sandbox-exec', '-p', '(version 1)(allow default)(deny network*)(allow network-bind network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))'];
const closes = existsSync(CLOSED[0]!) && spawnSync(CLOSED[0]!, [...CLOSED.slice(1), process.execPath, '-e', `require('net').connect({ host: '192.0.2.1', port: 443, timeout: 3000 }).on('error', (e) => process.exit(e.code === 'EPERM' ? 0 : 1)).on('timeout', () => process.exit(1))`]).status === 0;

const ids = Object.fromEntries(Object.entries(rows().names as Record<string, string>).map(([id, name]) => [name, id])), BRIGHT = `/p/${ids['14-bright-flat']}`;
/** The hunts beside Lena and Tom's, in the order a page names them. */
const BESIDE = ['h_robin00000', 'h_nelewout00'], GARDEN = `/p/${ids['09-house-with-garden']}`;
/** The tile that the bright flat stands in, at a zoom. */
const spot = (z: number): [number, number] => tileOf(51.026, 4.486, z);
let folder = '', up: ChildProcess, url = '', said = '';
const get = (path: string, init: RequestInit = {}) => fetchReal(url + path, { redirect: 'manual', ...init });
/** The tests' own fetch is shut (lib/testdb.ts); this one asks the copy, on this computer. */
let fetchReal: typeof fetch;
const page = async (path: string, status = 200) => { const r = await get(path); assert.equal(r.status, status, path); return r.text(); };
const words = (html: string) => html.replace(/&nbsp;/g, ' ').replace(/<(script|style)[^]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const form = (path: string, body: Record<string, string>) => get(path, { method: 'POST', body: new URLSearchParams(body), headers: { 'sec-fetch-site': 'same-origin', 'x-live': '1' } });

before(async () => {
  const http = await import('node:http');
  fetchReal = ((address: string, init: RequestInit = {}) => new Promise((done, fail) => {
    const body = init.body == null ? undefined : String(init.body), type = init.body instanceof URLSearchParams ? { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' } : {};
    http.request(address, { method: init.method ?? 'GET', headers: { ...type, ...(init.headers as Record<string, string>) }, agent: false }, (r) => {
      const all: Buffer[] = []; r.on('data', (d) => all.push(d)).on('end', () => done(new Response(r.statusCode === 204 || (r.statusCode ?? 0) >= 300 && (r.statusCode ?? 0) < 400 ? null : Buffer.concat(all), { status: r.statusCode, headers: Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, String(v)])) })));
    }).on('error', fail).end(body);
  })) as typeof fetch;
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'look-')));
  for (const f of NEEDS) cpSync(`${root}${f}`, join(folder, f), { recursive: true, filter: (from) => !/\.test\.(ts|mjs)$/.test(from) && basename(from) !== 'node_modules' });
  const start = [process.execPath, 'look.mjs', '18790'], [run, ...args] = closes ? [...CLOSED, ...start] : start;
  up = spawn(run!, args, { cwd: folder, env: { PATH: '/usr/bin:/bin', HOME: folder }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise<void>((ok, no) => {
    const hear = (d: Buffer) => { said += d; const at = /http:\/\/127\.0\.0\.1:\d+(?=\/)/.exec(said); if (at) { url = at[0]; ok(); } };
    up.stdout!.on('data', hear); up.stderr!.on('data', hear);
    up.on('exit', (code) => no(new Error(`it stopped with ${code}: ${said}`)));
  });
});
after(() => { up?.kill(); if (folder) rmSync(folder, { recursive: true, force: true }); });

test('on a Mac it ran with every way out closed', (t) => {
  if (!closes) return t.skip('no such rule here: it is no Mac, or this runs within another');
  assert.ok(up.spawnargs.includes(CLOSED[2]!));
});

test('it says where it is and how to stop it, and nothing else', () => {
  assert.match(said, /^Open House, with fifteen made-up homes\. Open this in your browser:\n\n {2}http:\/\/127\.0\.0\.1:\d+\/\n\nTo stop: Ctrl-C\.\n$/);
});

test('node look.mjs --check looks at a page, a photo and a map by itself, and ends with 0, or says what is wrong and ends with 1', () => {
  const run = (cwd: string) => { const all = [process.execPath, 'look.mjs', '--check'], [cmd, ...args] = closes ? [...CLOSED, ...all] : all; return spawnSync(cmd!, args, { cwd, encoding: 'utf8', timeout: 60_000, env: { PATH: '/usr/bin:/bin', HOME: folder } }); };
  const good = run(folder);
  assert.equal(good.status, 0, good.stderr); assert.match(good.stdout, /^Look works: /); assert.equal(good.stderr, '');
  const photo = join(folder, 'examples/photos/14-bright-flat/1.jpg'), away = `${photo}.away`;
  renameSync(photo, away);
  try { const bad = run(folder); assert.equal(bad.status, 1); assert.match(bad.stderr, /^Look does not work: \/photos\/\d+\/1\.jpg answered 404\n$/); } finally { renameSync(away, photo); }
});

test('an old Node, a 23 and a wrong word get one sentence, and no stack of errors', () => {
  const as = (version: string, ...args: string[]) => spawnSync(process.execPath, ['--import', `data:text/javascript,Object.defineProperty(process.versions,'node',{value:'${version}'})`, join(root, 'look.mjs'), ...args], { encoding: 'utf8' });
  for (const old of ['16.20.0', '20.19.4', '22.17.1', '23.11.0']) {
    const r = as(old);
    assert.equal(r.status, 1, old); assert.equal(r.stdout, '');
    assert.equal(r.stderr, `Open House needs Node 22.18 or later (22 or 24). This is Node ${old}. Get a newer one at https://nodejs.org and type the same again.\n`);
  }
  const wrong = as('24.0.0', 'here');
  assert.equal(wrong.status, 1); assert.equal(wrong.stderr, 'Type: node look.mjs, or with a port of your choice: node look.mjs 8790. For a home of your own, after `house try`: node look.mjs out/try [--maps]\n');
});

test('every page says that the homes are made up and nothing is for sale, once', async () => {
  for (const path of ['/', '/all', '/all/map', '/all/map?sun=now', '/search', '/guidance', '/taste', '/judges', '/settings', '/health', '/example', '/ads/2277103', '/nothing-here', BRIGHT, `${BRIGHT}/trail`, `${BRIGHT}/rooms`, `${BRIGHT}/map`]) {
    const html = await (await get(path)).text();
    assert.equal(html.match(/>Made-up homes\. Nothing here is for sale\.</g)?.length, 1, path);
  }
});

test('Today opens with one flat for three buyers, and its list leads to the two other searches and to what else there is to find', async () => {
  const html = await page('/'), top = /<section class="eg-first"[^]*?<\/section>/.exec(html)![0], guide = /<\/header><div class="eg-strip">[^]*?<\/div>/.exec(html)![0];
  const [from, ranked, to] = [...top.split('<div class="eg-rank">'), guide].map((part) => [...part.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&')));
  assert.deepEqual(from, [`${BRIGHT}/trail`, BRIGHT, `${BRIGHT}?c=h_robin00000`, `${BRIGHT}?c=h_nelewout00`, '/one-flat-three-buyers', `/all/map?sun=355-1230&tap=${ids['14-bright-flat']}&room=r1&back=1`]);
  // Here the code lies beside the pages, so the other doors are a command and a file, and no address elsewhere.
  assert.match(words(top), /To grade a home of your own, run uv run python -m house try --new my-homes\/first.*README\.md.*docs\/parts\.md/);
  for (const hunt of BESIDE) assert.ok(to!.includes(`/?c=${hunt}`));
  for (const name of ['03-typing-error', '08-talks-to-the-ai', '04-hidden-good-one']) assert.ok(to!.includes(`/p/${ids[name]}/trail`), name);
  assert.ok(to!.includes(`${BRIGHT}/rooms?room=r1`) && to!.includes('/example#homes'));
  assert.deepEqual(ranked!.filter((path) => !path.startsWith('/p/')), ['/all?sort=best', ...BESIDE.map((hunt) => `/all?sort=best&c=${hunt}`)]); assert.equal(ranked!.length, 12, 'three homes and the whole list, for each of the three');
  for (const path of [...from!, ...ranked!, ...to!]) await page(path);
  assert.match(words(await page(BRIGHT)), /Before Een staanplaats .* optie .* After De aankoop .* verplicht/, 'its history shows how its ad changed');
});

test('a run has finished: the sites are fine, the homes it found were told in one message, and nothing asks to be looked at', async () => {
  const today = words(await page('/'));
  assert.match(today, /Checked 14 hours ago\. All 2 sources fine\./);
  assert.match(today, /Alerts this week 1 /); assert.match(today, /To your phone 9 h /);
  assert.doesNotMatch(today, /still running|No run yet|needs? a look|not fine/);
  assert.match(words(await page('/judges')), /7 homes in this one alert/);
});

/** The hunt that the tests put in a database (tests/fixtures/hunt.json), in the place of an owner's: Look must not show it for the example's. */
const owners = () => testDb().raw.prepare(`SELECT * FROM hunts`).all() as Array<Record<string, unknown>>;
type Spot = { name: string; lat: number; lon: number };
const spotsOf = (hunt: Record<string, unknown>): Spot[] => [...JSON.parse(String(hunt.stations)) as Spot[], ...(JSON.parse(String(hunt.places)) as Array<{ points: Spot[] }>).flatMap((p) => p.points)];

test('the hunt in the database is the example’s in every column, and nothing of the owner’s is left in it', async () => {
  const its = rows(), env = await fill(its, []), all = async (table: string) => (await env.DB.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>()).results, began = Date.UTC(2026, 9, 1, 8);
  const [hunt, ...more] = await all('hunts');
  assert.deepEqual(more, []);
  // What the site itself decides, the same for every hunt, and what it counts of the homes (pool).
  const { pool, pool_at, pool_data, ...said } = hunt!;
  assert.deepEqual(said, { id: HUNT, made_by: OWNER, ...its.hunt, made_at: began, calibrated_at: began, price_per_km: 20000, budget_share: 100, renamed_by: null, places_version: 1, places_moved: 0, alert_floor: 77, push_share: 3, line_down: null });
  assert.deepEqual(Object.keys(its.hunt).sort(), ['name', 'places', 'price_centre', 'ride_km', 'stations'], 'all that a hunt’s owner sets');
  assert.deepEqual((await all('people')).map(({ id, name, email, created }) => ({ id, name, email, created })), [{ id: OWNER, name: 'You', email: null, created: began }]);
  assert.deepEqual((await all('members')).map(({ known_name, joined }) => ({ known_name, joined })), [{ known_name: its.hunt.name, joined: began }]);
  assert.deepEqual(await all('settings'), [{ key: 'deliveries_from', value: String(began) }], 'not the day on which somebody looks');
});

test('nothing of a hunt that is not the example’s is shown: not a station, a place, the site’s own address or a real site', async () => {
  // That hunt is Lena's too, as the example is, so its name proves nothing here; its stations and places in Antwerp do.
  const mine = new Set(spotsOf(rows().hunt).map((p) => p.name)), spots = owners().flatMap(spotsOf).filter((p) => !mine.has(p.name));
  assert.ok(spots.length >= 3, 'stations and places the example does not have');
  // The sites the program has readers for; with none, those of the tests that no example home is on: the list of sites holds them, the example does not.
  const sites = LISTED.length ? LISTED : ['site-c', 'Site C', 'site-d', 'Site D', 'site-e', 'Site E'];
  const theirs = [...sites, 'house.test', new URL(SITE).host, ...spots.flatMap((p) => [`"lat":${p.lat},`, `${p.lat},${p.lon}`, `“${p.name}”`, `, ${p.name}<`, `"name":"${p.name}"`, `from ${p.name}`])].map((w) => w.toLowerCase());
  const known = new Set([HUNT, OWNER, ...BESIDE]);
  for (const path of ['/', '/all', '/all/map', '/all/map?sun=now', '/guidance', '/search', '/judges', '/taste', '/example', '/health', '/nothing-here', ...Object.values(ids).flatMap((id) => [`/p/${id}`, `/p/${id}/trail`, `/p/${id}/rooms`, `/p/${id}/map`])]) {
    const html = (await (await get(path)).text()).replaceAll('&quot;', '"');
    // The site's scripts are the same for everybody, and list the public stations and cities a place is chosen from (lib/places.ts). What is of a hunt stands in the page, or in a script that is no code.
    const own = html.replace(/<script nonce="[^"]*">[^]*?<\/script>/g, '').toLowerCase();
    assert.deepEqual(theirs.filter((w) => own.includes(w)), [], path);
    if (path === '/') assert.ok(theirs.some((w) => `${own} on ${sites[1]!.toLowerCase()}`.includes(w)), 'and one that did stand there would be found');
    assert.deepEqual([...html.matchAll(/\b[hu]_[a-z0-9]{10}\b/g)].map((m) => m[0]).filter((id) => !known.has(id)), [], path);
  }
  const guidance = words(await page('/guidance'));
  assert.ok(guidance.includes('A home to live in ourselves, for ten years or so')); assert.doesNotMatch(guidance, /Version 2/);
  assert.match(words(await page('/search')), /12 postcodes .*Version 1 ?, set by you, 1 Oct/);
});

test('no page has a way to an address that does not exist', async () => {
  for (const id of Object.values(ids)) for (const path of [`/p/${id}`, `/p/${id}/rooms`, `/p/${id}/trail`, `/p/${id}/map`]) assert.doesNotMatch(await page(path), /(?:href|src|action|"ad")(?:=|":)"https?:\/\/site-/, path);
  assert.match(await page(`/p/${ids['15-quiet-one']}/rooms`), /"href":"\/ads\/\d+","words":"Ask the agent"/);
});

test('the bright flat’s verdict says itself why it asks which way the flat faces, and where on the page the answer is', async () => {
  const card = (html: string) => /<section class="v" [^]*?<\/section>/.exec(html)![0];
  for (const path of [BRIGHT, `/?p=${BRIGHT.slice(3)}`]) { const html = await page(path); assert.match(words(card(html)), /sun direction unknown The judges are not given the calculated sun.*Rooms and sun.*north-east, and the living room gets no sun in December/, path); assert.match(html, /<section class="sun" id="sun"/); }
  // Another home's card says it where its judge asks about the sun, and only there.
  for (const id of Object.values(ids)) { const c = card(await page(`/p/${id}`)), asks = [...c.matchAll(/<li class="tag q"><i[^>]*>\?<\/i>([^<]*)/g)].some((m) => /\bsun\b|\bfac(?:e|es|ing)\b/i.test(m[1]!)); assert.equal(/not given the calculated sun/.test(c), asks || id === ids['14-bright-flat'], id); }
});

test('its sun map opens on a morning with the sun in the room, and December is said in a sentence', async () => {
  const html = await page(BRIGHT);
  assert.match(html, /at=51\.026355%2C4\.485795&amp;tap=[\w-]+&amp;sun=172-1030&amp;look=160%2C30&amp;lay=a&amp;back=1&amp;c=\w+">Open the sun map<\/a><p class="eg-say">It opens on 21 June at 10:30/);
  assert.match(words(html), /On 21 December the sun does not reach that room all day/);
  assert.match(await page('/example'), /sun=172-1030&look=160%2C30&lay=a/);
});

test('the sun map of every home opens in June, at an hour with sun, and the page says when', async () => {
  let maps = 0;
  for (const [name, id] of Object.entries(ids)) for (const path of [`/p/${id}`, `/?p=${id}`]) {
    const html = await page(path); assert.doesNotMatch(html, /tap=[\w-]+&(?:amp;)?sun=now/, `${name} ${path}`);
    const m = new RegExp(`tap=${id}&amp;sun=172-(\\d\\d)(\\d\\d)[^"]*">Open the sun map</a><p class="eg-say">It opens on 21 June at (\\d+):(\\d\\d)`).exec(html);
    if (name === '15-quiet-one') { assert.equal(m, null, 'nobody knows where it stands'); continue; }
    assert.ok(m, `${name} ${path}`); assert.deepEqual([Number(m[1]), m[2]], [Number(m[3]), m[4]]); maps++;
  }
  assert.equal(maps, 28);
});

test('each quote of an ad in how the bright flat was worked out has its English under it, marked as such', async () => {
  const html = await page(`${BRIGHT}/trail`), quotes = [...html.matchAll(/<q>([^<]*)<\/q>(<span class="eg-in">In English: “[^<]+”<\/span>)?/g)], english = JSON.parse(readFileSync(`${root}examples/look/english.json`, 'utf8'));
  assert.ok(quotes.length >= 3); for (const [, words, under] of quotes) assert.ok(under, words);
  assert.deepEqual(new Set(quotes.map((q) => q[1])), new Set(Object.keys(english)), 'and none is for a quote that is not there');
});

test('nobody has an account: no way to sign out and nobody’s Admin; the phone’s fourth tab leads to the page about the example', async () => {
  for (const path of ['/', '/all', BRIGHT, '/guidance', '/example', '/health', '/nothing']) {
    const html = await page(path, path === '/nothing' ? 404 : 200), bar = /<nav class="tabs"[^]*?<\/nav>/.exec(html)![0];
    assert.doesNotMatch(html, /Log out|action="\/logout"/, path); assert.doesNotMatch(bar, />Admin</, path);
    assert.match(bar, /<a href="\/example"[^>]*data-tab="settings"><svg[^]*?<\/svg><span>About<\/span>/, path);
    // On a computer too: whatever the bar leads to is a page worth a look.
    for (const [, to] of bar.matchAll(/href="([^"]+)"/g)) assert.doesNotMatch(await (await fetchReal(url + to!.replaceAll('&amp;', '&'))).text(), /This is not part of the example/, `${path}: ${to}`);
    assert.match(bar, /<div class="foot">[^]*<a href="\/example"[^>]*>About this example<\/a>/, path); assert.doesNotMatch(bar, /Settings|Health|Same home|House hunts and people/, path);
  }
  assert.match(await page('/guidance'), /<a class="back phone" href="\/example">/);
  assert.match(words(await page('/nothing', 404)), /Not found Nothing lives at this address\. Go to Today , or to all fifteen homes/);
  assert.match(await page('/example'), /data-tab="home"[^]*<a href="\/example" class="on" aria-current="page" data-tab="settings">/);
});

test('what a stranger would not know is said: on Today under the figures, and in a list of words', async () => {
  assert.match(words(await page('/')), /answer an alert .*An alert is a home the program told Lena and Tom about .*Final calls: how many of those/);
  const about = words(await page('/example'));
  for (const w of ['Morning sun from November to February', 'sun before 11:00', 'Final calls', 'Alerts per week', 'Sources', 'EPC', 'Bus 101', '€ 342.000 and 1,0 km']) assert.ok(about.includes(w), w);
});

test('The search says why it goes over what Lena and Tom can pay, and the home over it is a no', async () => {
  assert.match(words(await page('/search')), /can pay € 380\.000.*up to € 450\.000 on purpose/);
  assert.equal(rows().search.price_max, 450_000);
  assert.match(words(await page(`/p/${ids['11-over-budget']}`)), /36 of 100/);
});

test('it says how to go on with an ad of one’s own: here with the command, online with the README, and with nothing to look for where the code has no address', async () => {
  const at = (text: string) => /Trying another ad .*/.exec(words(text))![0];
  assert.match(at(await page('/example')), /The program can, here on your computer: uv run python -m house try --new my-homes\/first makes the files.*README\.md/);
  const online = (repo: string) => String(about(ids, true, repo)[1]), repo = 'https://github.com/somebody/something';
  assert.match(online(repo), /on your own computer: <a href="https:\/\/github\.com\/somebody\/something#readme">the project’s README<\/a>/);
  assert.match(at(online('')), /once the project’s code is public\. ?$/); assert.doesNotMatch(at(online('')), /README|house try|look\.mjs/);
  for (const text of [await page('/example'), online(repo), online('')]) assert.doesNotMatch(text, /not out yet|Once it is out/);
});

test('the map opens over the town centre, and has a way to the whole map', async () => {
  const r = await get('/all/map?last=1'), to = r.headers.get('location')!;
  assert.equal(r.status, 303); assert.match(to, /^\/all\/map\?zoom=14\.55&at=51\.027%2C4\.481$/);
  assert.match(await page(to), /href="\/all\/map">The whole map</);
  const moved = await get('/all/map?last=1', { headers: { cookie: 'house_map=zoom%3D12%26at%3D50.9%252C4.4' } });
  assert.match(moved.headers.get('location')!, /zoom=12/, 'whoever moved it finds it as they left it');
});

test('the clock stands still: on the server, however often it is asked, and on the page wherever it tells the time', async () => {
  const at = (html: string) => Number(/data-loaded="(\d+)"/.exec(html)![1]), first = at(await page(BRIGHT));
  await new Promise((ok) => setTimeout(ok, 1500));
  const then = at(await page(BRIGHT));
  assert.ok(then > first && then - first < 100, 'later, so that what comes after stands after, and no more');
  assert.ok(first - NOW < 60_000);
  const script = /<head><meta charset="utf-8"><script>([^]*?)<\/script>/.exec(await page('/'))![1]!, seen = new Function('Date', `${script};return [new Date().getTime(), Date.now(), new Date(5).getTime()]`)(class extends Date {}) as number[];
  assert.ok(seen[0]! - NOW < 60_000 && seen[0]! >= NOW); assert.ok(seen[1]! >= seen[0]!); assert.equal(seen[2], 5);
});

test('the photos on a full screen say too that the homes are made up', async () => assert.match(await page(BRIGHT), /\.viewer::after\{content:"Made-up homes\. Nothing here is for sale\."/));

test('it answers to its own name alone, and to an odd request in a word', async () => {
  const port = Number(new URL(url).port), before = said;
  const raw = (text: string) => new Promise<string>((done, fail) => { let got = ''; const s = connect(port, '127.0.0.1', () => s.write(text)); s.on('data', (d) => { got += d; }).on('close', () => done(got)).on('error', fail); setTimeout(() => s.destroy(), 1500); });
  const ask = (line: string, host = `127.0.0.1:${port}`, more = '') => raw(`${line} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n${more}\r\n`);
  assert.match(await ask('GET /'), /^HTTP\/1\.1 200 /); assert.match(await ask('GET /', `localhost:${port}`), /^HTTP\/1\.1 200 /);
  for (const host of ['evil.example', `evil.example:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`]) assert.match(await ask('GET /', host), /^HTTP\/1\.1 421 /, host);
  for (const path of ['//[', '//evil.example/', 'http://evil.example/']) assert.match(await ask(`GET ${path}`), /^HTTP\/1\.1 400 /, path);
  for (const method of ['TRACE', 'PUT', 'DELETE', 'OPTIONS']) assert.match(await ask(`${method} /`), /^HTTP\/1\.1 405 /, method);
  assert.match(await ask(`POST ${BRIGHT}/note`, undefined, 'Content-Length: 99999999\r\n'), /^HTTP\/1\.1 413 /, 'before any of it is read');
  assert.match(await ask(`POST ${BRIGHT}/note`, undefined, `Transfer-Encoding: chunked\r\n\r\n80000\r\n${'a'.repeat(0x80000)}\r\n0\r\n`), /^HTTP\/1\.1 413 /);
  assert.equal(said, before, 'and nothing is printed');
});

test('no cookie that somebody makes signs them out', async () => {
  for (const cookie of ['house_session=x', 'a=b;house_session=x', 'a=b;  house_session=x', 'house_session="x"; house_session=y', ' house_session =x', 'house_signin=x']) {
    const html = await (await get(BRIGHT, { headers: { cookie } })).text();
    assert.match(html, /How the judges do/, cookie); assert.doesNotMatch(html, /class="login/, cookie);
  }
});

test('every photo of every list and room is there', async () => {
  const shown = new Set<string>();
  for (const path of ['/', '/all', '/all/map', ...Object.values(ids).flatMap((id) => [`/p/${id}`, `/p/${id}/rooms`, `/p/${id}/trail`])]) {
    const html = await page(path), its = [...html.matchAll(/<img[^>]* src="(\/photos\/[^"]+)"/g)].map((m) => m[1]!);
    assert.ok(its.length, `${path} has photos`);
    assert.doesNotMatch(html, /src="https?:/, path);
    its.forEach((s) => shown.add(s));
  }
  assert.doesNotMatch(await page('/all'), /<span class="ph"><\/span>/, 'no row without its photo');
  for (const src of shown) { const r = await get(src); assert.equal(r.status, 200, src); assert.equal(r.headers.get('content-type'), 'image/jpeg'); }
  for (const src of ['/photos/2277103/99.jpg', '/photos/1/1.jpg', '/photos/2277103/../../../../look.mjs']) assert.notEqual((await get(src)).status, 200, src);
});

test('what is about running a site is one page that says so, whatever is asked of it', async () => {
  for (const path of ['/settings', '/settings/hunt/h_0000000000', '/notifications', '/hunts', '/health', '/same', '/same/answers', '/logout', '/login', '/login/password']) assert.match(await page(path), /<h1 class="title">This is not part of the example<\/h1>/, path);
  assert.match(await (await form('/logout', {})).text(), /not part of the example/);
  for (const [path, what] of [['/health', /whether each property site answered/], ['/logout', /signs in and out/], ['/same', /may be of one home/], ['/hunts', /every hunt/]] as Array<[string, RegExp]>) assert.match(words(await page(path)), what, path);
  assert.match(await page('/'), /How the judges do/, 'and nobody was signed out');
});

test('a home is judged for three hunts: its page says what it is worth to each, and leads to each', async () => {
  const strip = (html: string) => words(/<nav class="hstrip"[^]*?<\/nav>/.exec(html)![0]).replace(/ , /g, ' ');
  for (const [c, shown] of [['', 'Lena and Tom'], ['?c=h_robin00000', 'Robin'], ['?c=h_nelewout00', 'Nele and Wout']]) {
    const html = await page(`${GARDEN}${c}`), says = strip(html);
    assert.match(says, new RegExp(`${shown} shown below`)); assert.match(says, /Lena and Tom (?:shown below )?No 39/); assert.match(says, /Robin (?:shown below )?Maybe \d+/); assert.match(says, /Nele and Wout (?:shown below )?Opportunity \d+/);
    assert.equal(html.match(/<main[^>]*data-hunt="(\w+)"/)![1], c ? c.slice(3) : HUNT);
  }
  const theirs = words(await page(`${GARDEN}?c=h_nelewout00`));
  assert.match(theirs, /Nele said “Worth a visit”/); assert.match(theirs, /Judged again since Nele’s answer/); assert.match(theirs, /three free places to park near the door/);
  assert.match(strip(await page(`/p/${ids['12-parking-told-plainly']}`)), /Nele and Wout Not in their search/, 'nor in a run would a judge have seen it');
});

test('which hunt a page shows is said by its address alone: every way to another is a link, and nothing is kept in a cookie or a tab', async () => {
  for (const hunt of BESIDE) for (const path of ['/', '/all', '/guidance', '/search', '/judges', '/taste', '/example', '/ads/2277103', GARDEN, `${GARDEN}/trail`, `${GARDEN}/rooms`, `/switch?back=${encodeURIComponent(GARDEN)}`]) {
    const r = await get(`${path}${path.includes('?') ? '&' : '?'}c=${hunt}`), html = await r.text();
    assert.equal(r.status, 200, path); assert.equal(r.headers.get('set-cookie'), null, path);
    assert.equal(html.match(/<main[^>]*data-hunt="(\w+)"/)![1], hunt, path);
    assert.doesNotMatch(html, /<form[^>]*action="\/switch"|house_hunt=/, path); assert.match(html, /const tab=\(\)=>mine;/, path); assert.match(html, /const jar=\(\)=>\{\};/, path); assert.match(html, /if\(a\)at\(a,a\.hasAttribute\('data-tab'\)\)/, path);
    for (const [, kind, code] of html.matchAll(/<script([^>]*)>([^]*?)<\/script>/g)) if (!/json/.test(kind!)) assert.doesNotThrow(() => new Script(code!), `${path}: a script is as the site wrote it`);
    const own = html.replace(/<script[^]*?<\/script>/g, ''), stray = [...own.matchAll(/ href="(\/(?:|all|guidance|search|judges|taste|example|switch|p\/[^"?]*)(?:\?[^"]*)?)"/g)].map((m) => m[1]!).filter((to) => !/[?;&]c=h_/.test(to));
    assert.deepEqual(stray, [], `${path} leads out of the hunt`);
  }
  const rows = await page(`/switch?back=${encodeURIComponent(GARDEN)}&c=h_robin00000`);
  assert.ok(rows.includes(`href="${GARDEN}?c=h_nelewout00"`) && rows.includes(`href="${GARDEN}?c=${HUNT}"`), 'a switch opens the page it came from');
  for (const path of ['/', '/all', GARDEN]) assert.equal((await page(path)).match(/<main[^>]*data-hunt="(\w+)"/)![1], HUNT, 'and without a hunt in its address a page is Lena and Tom’s');
  assert.match(words(await page('/guidance?c=h_robin00000')), /A place of my own/); assert.doesNotMatch(await page('/guidance?c=h_robin00000'), /A draft/);
});

test('what the example says of the buyers is true of the hunt that is shown', async () => {
  for (const [hunt, who, price] of [['h_robin00000', 'Robin', '330'], ['h_nelewout00', 'Nele and Wout', '450']]) {
    const today = words(await page(`/?c=${hunt}`)), wide = words(/<aside class="eg about"[^]*?<\/aside>/.exec(await page(`/search?c=${hunt}`))![0]);
    assert.match(today, new RegExp(`judged for ${who} ?, who do(?:es)? not exist either`)); assert.match(today, new RegExp(`the program told ${who} about`)); assert.doesNotMatch(today, /told Lena and Tom|your line is/);
    assert.match(wide, new RegExp(`${who}.*€ ${price}\\.000`)); assert.doesNotMatch(wide, /Lena/);
    const strip = /<a class="jstrip"[^>]*>/.exec(await page(`/?c=${hunt}`))![0], judges = await page(`/judges?c=${hunt}`), own = judges.slice(judges.indexOf('<main')).replace(/<script[^]*?<\/script>/g, '');
    assert.doesNotMatch(strip, /your/); assert.doesNotMatch(own, /class="jline"|\byour? (?:line|phone|answers?|words)\b|You haven|you gave/i); assert.match(words(own), new RegExp(`${who}’s answers`));
  }
  assert.match(words(await page('/example')), /Three searches over the same homes Lena and Tom .*Robin .*Nele and Wout/);
});

test('Lena and Tom’s line of alerts stays on their own page, and the first page says what a red number counts', async () => {
  assert.match(words(await page('/judges')), /Your line 2–3/); assert.match(words(await page('/')), /A red number counts the homes in a search with news that nobody has opened yet/);
});

test('buttons work, and what they did is kept while it runs', async () => {
  const before = await page(BRIGHT), one = (name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(before)?.[1] ?? '';
  assert.doesNotMatch(words(before), /On your shortlist/);
  const said = { hunt: one('hunt'), person: one('person'), was: '' };
  assert.ok((await form(`${BRIGHT}/react`, { ...said, thumb: '1' })).status < 400);
  assert.match(words(await page(BRIGHT)), /On your shortlist/);
  assert.match(words(await page('/')), /Your shortlist .*Garenspoelstraat 46/);
  assert.ok((await form(`${BRIGHT}/note`, { hunt: said.hunt, person: said.person, body: 'Ask about the parking' })).status < 400);
  assert.match(words(await page(BRIGHT)), /Ask about the parking/);
  assert.equal((await get(`${BRIGHT}/react`, { method: 'POST', body: new URLSearchParams({ thumb: '1' }), headers: { 'sec-fetch-site': 'cross-site' } })).status, 403, 'another site may press nothing');
});

test('a photo moved to another room is known by the address its ad gave it, however the browser sends it', async () => {
  type Rooms = { data: { of: string; at: number; photos: Array<{ n: number; src: string; print?: string; in: string }>; rooms: Array<{ id: string; name: string }> } };
  const read = async () => (JSON.parse(/<script type="application\/json" id="rooms-is">([^]*?)<\/script>/.exec(await page(`${BRIGHT}/rooms`))![1]!) as Rooms).data;
  const d = await read(), last = d.photos.find((p) => p.n === 9)!, hunt = /name="hunt" value="([^"]*)"/.exec(await page(BRIGHT))![1]!;
  assert.ok(d.photos.every((p) => /^\/photos\/\d+\/\d+\.jpg$/.test(p.src)));
  assert.ok((await form(`${BRIGHT}/rooms`, { do: 'move', photo: last.src, to: d.rooms[0]!.id, of: d.of, at: String(d.at), hunt, tap: 'a-tap-of-the-test' })).status < 400);
  const then = await read();
  assert.equal(then.photos.find((p) => p.n === 9)!.in, d.rooms[0]!.id);
  const mark = '----x', parts = Object.entries({ do: 'move', photo: last.src, to: d.rooms[1]!.id, of: then.of, at: String(then.at), hunt, tap: 'another-of-the-test' }).map(([k, v]) => `--${mark}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('');
  assert.ok((await get(`${BRIGHT}/rooms`, { method: 'POST', body: `${parts}--${mark}--\r\n`, headers: { 'content-type': `multipart/form-data; boundary=${mark}`, 'sec-fetch-site': 'same-origin', 'x-live': '1' } })).status < 400);
  assert.equal((await read()).photos.find((p) => p.n === 9)!.in, d.rooms[1]!.id);
});

test('the maps are drawn here: the streets, the areas under them and the heights', async () => {
  const at = (layer: string, z: number) => `/tiles/${layer}/${z}/${spot(z).join('/')}`;
  const kinds = { [at('osm-be', 16)]: 'image/svg+xml', [at('aerial', 18)]: 'image/svg+xml', [at('cloudless', 8)]: 'image/svg+xml', [at('plan-grey', 18)]: 'image/svg+xml', '/tiles/surface/618/744': 'text/plain; charset=x-user-defined', '/tiles/ground/618/744': 'text/plain; charset=x-user-defined', '/tiles/houses/618/744': 'application/json' };
  for (const [path, type] of Object.entries(kinds)) { const r = await get(path); assert.equal(r.status, 200, path); assert.equal(r.headers.get('content-type'), type, path); }
  assert.match(await (await get(at('osm-be', 17))).text(), /<svg .*Garenspoelstraat/);
  assert.equal((await get(at('noise', 17))).headers.get('x-tile'), 'unread', 'what is not made up is said not to be there');
});

test('every home with a street has its sun, and both hunts of the file and of the database are the example’s', async () => {
  const its = rows(), env = await fill(its, readdirSync(`${root}examples/results`).map((f) => `${root}examples/results/${f}`));
  for (const [id, name] of Object.entries(its.names as Record<string, string>)) assert.equal((await sunOf(env, id, null))?.why ?? null, name === '15-quiet-one' ? 'never' : null, name);
  const all = async (sql: string) => (await env.DB.prepare(sql).all<Record<string, unknown>>()).results;
  assert.deepEqual(await all(`SELECT version, text FROM preferences`), [{ version: 1, text: readFileSync(`${root}examples/wishes.md`, 'utf8') }]);
  assert.deepEqual((await all(`SELECT version, json, hunt_id, person_id FROM scopes`)).map((r) => ({ ...r, json: JSON.parse(String(r.json)) })), [{ version: 1, json: its.search, hunt_id: HUNT, person_id: OWNER }]);
  assert.deepEqual(await all(`SELECT id, status FROM runs`), [{ id: 'r_examples', status: 'done' }]);
  await assert.rejects(() => env.DB.prepare(`DELETE FROM preferences`).run(), /never deleted/, 'the triggers stand again');
});

test('on a Node that knows a numbered value by its name alone, it is given by its name, and a bare one after those', () => {
  assert.deepEqual(byName('SELECT ?, ?', [5, 6]), [5, 6], 'as it was');
  assert.deepEqual(byName('SELECT ?1, ?1, ?2', [5, 6]), [{ '?1': 5, '?2': 6 }]);
  assert.deepEqual(byName('SELECT ?2, ?, ?1', [5, 6, 7]), [{ '?1': 5, '?2': 6 }, 7]);
  assert.deepEqual(byName(`SELECT '?9', ?, ?3 -- ?8`, [5, 6, 7]), [{ '?3': 7 }, 5, 6]);
});

test('the heights are those the sums of the sun were made with', () => {
  const { streets, ground } = JSON.parse(readFileSync(`${root}examples/look/streets.json`, 'utf8')) as { ground: number; streets: Array<{ x: number; y: number; heights: number[][] }> };
  for (const s of streets) {
    assert.ok(s.heights.some(([, , h]) => h! > ground), 'one of them is a roof');
    for (const [x, y, h] of s.heights) assert.ok(Math.abs(height(x!, y!) - h!) < 0.02, `${x}, ${y}: ${height(x!, y!)} is ${h}`);
    // The same in a square as it goes to the page: low bytes, then high ones, each the difference from the one before (ground-tiles.ts packed).
    const [i, j] = [Math.floor(s.x / 256), Math.floor(s.y / 256)], bytes = square('surface', i, j) as Uint8Array, n = 256 * 256, all = new Uint16Array(n);
    for (let k = 0, was = 0; k < n; k++) { const z = bytes[k]! | (bytes[n + k]! << 8); was = (was + ((z >> 1) ^ -(z & 1))) & 0xffff; all[k] = was; }
    const [x, y] = [Math.floor(s.x), Math.floor(s.y)], got = all[(j * 256 + 255 - y) * 256 + (x - i * 256)]! / 10 - 100;
    assert.ok(Math.abs(got - height(x + 0.5, y + 0.5)) <= 0.051, `${got} at ${x}, ${y}`);
  }
  assert.equal(height(150_000, 200_000), ground, 'and flat ground everywhere else');
});

test('a picture is drawn for what the site’s own maps ask, sharp at every zoom, and for nothing else', () => {
  const near = picture('osm-be', 18, ...spot(18))!;
  assert.match(near, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="256" height="256"/); assert.match(near, /Garenspoelstraat/);
  assert.match(picture('osm-be', 9, ...tileOf(...CITIES.find((c) => c.name === 'Brussels')!.centreAt, 9))!, />Brussels</);
  assert.doesNotMatch(picture('aerial', 18, ...spot(18))!, /<text/);
  for (const [layer, z, x, y] of [['noise', 17, ...spot(17)], ['flood', 17, ...spot(17)], ['aerial', 9, ...spot(9)], ['osm-be', 30, 1, 1], ['constructor', 9, ...spot(9)]] as Array<[string, number, number, number]>) assert.equal(picture(layer, z, x, y), null, layer);
});
