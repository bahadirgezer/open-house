// A home of one's own in Look: `node look.mjs out/try`, over what `house try` leaves there (house/try_look.py, whose rows tests/test_try_look.py holds to those of the example). The tries here are
// made from the example's own rows and results, as somebody else's: other wishes, another place, and no word of the example's buyers in them.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { root, rows } from '../../bench/example-load.mjs';
import { photoIn } from '../../bench/example-site.mjs';
import { SERVICES, start, together, tries } from '../../bench/own-site.mjs';

const its = rows(), top = mkdtempSync(join(tmpdir(), 'own-')), WISHES = 'A flat by the water, <b>quiet</b> & light, $& and $1.', AT = Date.UTC(2026, 11, 20, 9), up: http.Server[] = [];
const ID = Object.fromEntries(Object.entries(its.names as Record<string, string>).map(([id, name]) => [name, id]));
after(() => { for (const s of up) s.close(); rmSync(top, { recursive: true, force: true }); });

/** The example home `name` in `folder`, as a try left it. `more`: what is otherwise in its file, or in `look`. */
function tried(folder: string, name: string, { look = {}, ...more }: Record<string, any> = {}) {
  const id = ID[name]!, of = (rows: any[]) => rows.filter((r) => (r.property_id ?? r.id) === id), photos: Record<string, string> = {}, shots = `photos/${name}`;
  mkdirSync(join(top, folder, shots), { recursive: true });
  for (const l of of(its.listings)) for (const url of JSON.parse(l.data).photos) {
    const n = url.split('/').at(-1); photos[url] = `${shots}/${n}`; copyFileSync(`${root}examples/photos/${name}/${n}`, join(top, folder, shots, n));
  }
  const doc = { ...JSON.parse(readFileSync(`${root}examples/results/${name}.json`, 'utf8')), ...more,
    look: { at: AT, name: 'first', whose: '/somewhere/my-homes', made_up: false, lacks: [], photos, properties: of(its.properties), listings: of(its.listings), events: of(its.events), sun: of(its.sun), guidance: WISHES,
      hunt: { name: 'My hunt', stations: '[]', places: JSON.stringify([{ id: 'pl_aaaaaa', name: 'Work', limitKm: 6, added: 1, points: [{ name: 'The office', lat: 51.03, lon: 4.48 }] }]) }, ...look } };
  writeFileSync(join(top, folder, `${name}.json`), JSON.stringify(doc));
  return `/p/${id}`;
}

const ask = (url: string, { method = 'GET', headers = {}, body }: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }>((done, fail) => {
  http.request(url, { method, headers, agent: false }, (r) => { const all: Buffer[] = []; r.on('data', (d) => all.push(d)).on('end', () => done({ status: r.statusCode!, headers: r.headers, text: String(Buffer.concat(all)) })); }).on('error', fail).end(body);
});
/** The site over a folder, and what it said on the terminal. */
async function shown(folder: string, more: { maps?: boolean; ask?: typeof fetch } = {}) {
  const said: string[] = [], log = console.log;
  console.log = (...a: unknown[]) => { said.push(a.join(' ')); };
  try {
    const { server, url } = await start(join(top, folder), { port: 18990 + 2 * up.length, ...more });
    up.push(server);
    const get = (path: string, init = {}) => ask(new URL(path, url).href, init), page = async (path: string) => { const r = await get(path); assert.equal(r.status, 200, path); return r.text; };
    return { said, get, page };
  } finally { console.log = log; }
}
const words = (html: string) => html.replace(/<(script|style)[^]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('it shows that home alone, for one’s own wishes, and nothing of the example', async () => {
  const H = tried('one', '02-honest-one'), { page, get } = await shown('one'), first = await page('/');
  assert.match(first, /A flat by the water, &lt;b&gt;quiet&lt;\/b&gt; &amp; light, \$&amp; and \$1\./); assert.match(words(first), /Your places Work The office, 6 km at most/); assert.match(first, new RegExp(`href="${H}"`));
  for (const path of ['/', H, `${H}/trail`, `${H}/rooms`, `/ads/${its.listings.find((l: any) => l.property_id === H.slice(3)).source_id}`]) {
    const html = await page(path);
    assert.doesNotMatch(html, /Lena|made[- ]up|fifteen|bright flat|About this example|Nothing here is for sale|does not exist|href="\/(?:example|all|search|guidance|taste|judges|settings)["?]/i, path);
    for (const [other, id] of Object.entries(ID)) if (`/p/${id}` !== H) assert.ok(!html.includes(id), `${path}: ${other}`);
    assert.doesNotMatch(html, /https?:\/\/site-/, path);
  }
  assert.match(words(await page(H)), /km from Work, in a straight line/);
  for (const path of ['/all', '/search', '/guidance', '/taste', '/judges', '/settings', '/health', '/hunts', `/p/${ID['14-bright-flat']}`]) { const r = await get(path, { headers: { accept: 'text/html' } }); assert.deepEqual([r.status, r.headers.location], [303, '/'], path); }
});

test('a page may ask nothing of another address, offers no form, and says no word that is untrue of one try', async () => {
  const H = tried('page', '02-honest-one'), { page, get } = await shown('page'), policy = String((await get(H)).headers['content-security-policy']);
  assert.match(policy, /default-src 'none'/); assert.doesNotMatch(policy, /https?:|\*/);
  const trail = words(await page(`${H}/trail`));
  assert.match(trail, /Not a part of a try: it goes to the judges at once\./); assert.doesNotMatch(trail, /Nothing ruled it out|did not ring|comes by itself/);
  assert.match(await page(H), /form\[method="post"\][^}]*display:none/);
  const kept = await get(`${H}/note`, { method: 'POST', body: 'body=x', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' } });
  assert.equal(kept.status, 405); assert.match(kept.text, /Nothing is saved here/);
});

test('its photos are the copies beside its file, and no other file of the computer', async () => {
  const H = tried('photos', '02-honest-one'), { page, get } = await shown('photos'), src = /<img src="(\/photos\/[^"]+)"/.exec(await page(H))![1]!, r = await get(src);
  assert.equal(r.headers['content-type'], 'image/jpeg');
  for (const path of ['/photos/../../package.json', '/photos/02-honest-one/1.jpg', '/photos/1/99.jpg']) assert.equal((await get(path)).status, 404, path);
});

test('a result that names a file outside its own folder of photos, or a link that leads there, gets nothing, and the terminal no stack', async () => {
  const H = tried('edited', '02-honest-one'), at = join(top, 'edited'), file = join(at, '02-honest-one.json'), own = join(at, 'photos/02-honest-one'), errors: unknown[] = [], loud = console.error;
  const doc = JSON.parse(readFileSync(file, 'utf8')), urls = Object.keys(doc.look.photos), jpg = `${root}examples/photos/02-honest-one/1.jpg`;
  copyFileSync(jpg, join(top, 'secret.jpg')); copyFileSync(jpg, join(at, 'photos/beside.jpg')); mkdirSync(join(at, 'photos/02-honest-one-else')); copyFileSync(jpg, join(at, 'photos/02-honest-one-else/1.jpg'));
  symlinkSync(join(top, 'secret.jpg'), join(own, 'link.jpg')); symlinkSync('/etc/hosts', join(own, 'hosts.jpg')); symlinkSync(top, join(own, 'up')); writeFileSync(join(own, 'words.txt'), 'x'); mkdirSync(join(own, 'folder.jpg'));
  const bad = ['photos/02-honest-one/../../../secret.jpg', '../secret.jpg', join(top, 'secret.jpg'), '/etc/hosts', 'photos/02-honest-one/link.jpg', 'photos/02-honest-one/hosts.jpg', 'photos/02-honest-one/up/secret.jpg', 'photos/beside.jpg', 'photos/02-honest-one-else/1.jpg',
    'photos/02-honest-one/words.txt', 'photos/02-honest-one/folder.jpg', 'photos/02-honest-one', 7, null];
  const src = urls.map((u) => new URL(u).pathname), ask = async (these: unknown[]) => { doc.look.photos = Object.fromEntries(these.map((v, i) => [urls[i], v])); writeFileSync(file, JSON.stringify(doc)); const { get } = await shown('edited'); return Promise.all(these.map((_, i) => get(`/photos${src[i]}`))); };
  console.error = (...a) => { errors.push(a); };
  try {
    for (const some of [bad.slice(0, 7), bad.slice(7)]) for (const [i, r] of (await ask(some)).entries()) { assert.equal(r.status, 404, String(some[i])); assert.equal(r.text, 'no such photo\n'); }
    assert.equal((await ask(['photos/02-honest-one/1.jpg']))[0]!.status, 200, 'and its own is there');
    // The folder itself as a link out of here.
    renameSync(own, join(top, 'moved')); symlinkSync(join(top, 'moved'), own);
    assert.equal((await ask(['photos/02-honest-one/1.jpg']))[0]!.status, 404);
  } finally { console.error = loud; }
  assert.deepEqual(errors, []); assert.ok(H);
  // The example's own photos are held the same way.
  const all = `${root}examples/photos`; assert.ok(photoIn(all, `${all}/02-honest-one/1.jpg`)); assert.equal(photoIn(all, `${all}/../photos.toml`), null); assert.equal(photoIn(all, join(top, 'secret.jpg')), null);
});

test('without --maps there is no map, nobody is asked, and the pages say so where a map would stand', async () => {
  let asked = 0; const H = tried('nomap', '02-honest-one'), { page, get, said } = await shown('nomap', { ask: (async () => { asked++; return new Response(null, { status: 500 }); }) as typeof fetch }), html = await page(H);
  assert.match(said.join('\n'), /Without a map, since nobody is asked\. With one: node look\.mjs .* --maps/);
  assert.equal(html.match(/No map here, since no map service is asked/g)?.length, 2); assert.match(html, /\.wf-m,[^}]*display:none/); assert.doesNotMatch(html, /Open the sun map|data-tab="map"/);
  for (const path of ['/all/map', `${H}/map`]) assert.equal((await get(path)).headers.location, '/', path);
  await get('/tiles/aerial/18/134277/87493'); await get('/tiles/surface/595/829');
  assert.equal(asked, 0);
});

test('with --maps the services are named before anything is asked, and only they are asked', async () => {
  const hosts: string[] = [], H = tried('maps', '02-honest-one');
  const { page, get, said } = await shown('maps', { maps: true, ask: (async (url: string) => { hosts.push(new URL(url).host); return new Response(null, { status: 503 }); }) as unknown as typeof fetch });
  for (const host of Object.keys(SERVICES)) assert.ok(said.join('\n').includes(host), host);
  assert.deepEqual(hosts, []);
  assert.match(await page(H), /The map services see which place you look at\./); assert.match(words(await page('/')), /These services then see which place that is/);
  const log = console.log, told: string[] = [];
  console.log = (t: string) => { told.push(t); };
  try {
    // Down: every other picture says so, a grey map over another one is left clear, and the terminal hears it once.
    const [a, b] = [await get('/tiles/aerial/18/134278/87494'), await get('/tiles/aerial/18/134278/87495')];
    assert.match(a.text, /This picture<.*did not come/); assert.match(b.text, /^<svg/); assert.doesNotMatch(b.text, /did not come/);
    assert.equal((await get('/tiles/plan-grey/18/134278/87494')).headers['content-type'], 'image/png');
    assert.equal((await get('/tiles/surface/595/829')).status, 502);
  } finally { console.log = log; }
  assert.deepEqual([...new Set(hosts)], ['geo.api.vlaanderen.be']); assert.equal(told.length, 1); assert.match(told[0]!, /^geo\.api\.vlaanderen\.be answered 503/);
});

test('the services that are named are all that the site’s maps ask', () => {
  const inCode = (file: string) => [...readFileSync(`${root}site/worker/${file}`, 'utf8').replace(/^\s*\/\/.*$/gm, '').matchAll(/['`]https:\/\/([\w.-]+)\//g)].map((m) => m[1]!).filter((h) => h !== 'tiles.house.internal');
  assert.deepEqual([...new Set([...inCode('tiles.ts'), ...inCode('ground-tiles.ts')])].sort(), Object.keys(SERVICES).sort());
});

test('what a try did not have is said in a sentence on the home’s page', async () => {
  const none = { verdicts: [], input: '', judge: '' };
  const cases: Array<[string, string, Record<string, any>, RegExp, RegExp | null]> = [
    ['no judge', '02-honest-one', { ...none, look: { failed: 'no verdict: Your limit is reached' } }, /No judge has answered yet: Your limit is reached\. What was read of the photos is kept/, /Your answer counts/],
    ['a later try', '02-honest-one', { later: { at: AT + 86_400_000, failed: 'no verdict: a judge took longer than 15 minutes and was stopped. Try again later' } }, /A later try, on 21 December 2026.*came to no verdict: a judge took longer.*Try again later\. What stands here is of the try of 20 December/, null],
    ['no street', '15-quiet-one', { look: { lacks: ['ad.toml gives no street, so no sun and no walls are known. The judging goes on without.'] } }, /ad\.toml gives no street, so no sun and no walls are known\. (?!The judging)/, /Open the sun map/],
    ['no building', '02-honest-one', { sides: null, look: { sun: [{ property_id: ID['02-honest-one'], looked_up_at: AT, address_key: its.sun.find((s: any) => s.property_id === ID['02-honest-one']).address_key, asked: null, version: its.sun[0].version, why: 'none' }], lacks: ['The official maps answered: there is no building on them at this address.'] } }, /The official maps answered: there is no building.*[Tt]he official maps do not have what is needed of its building/, /comes by itself|once the maps answer/],
    ['no sun', '02-honest-one', { sides: null, look: { sun: [], lacks: ['The official maps did not all answer (the height map: HTTP 503), so no sun and no walls are known.'] } }, /did not all answer \(the height map: HTTP 503\)/, /comes by itself/],
  ];
  for (const [folder, name, more, says, never] of cases) {
    const H = tried(folder, name, more);
    for (const maps of [false, true]) {
      const { page } = await shown(folder, { maps, ask: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch }), html = await page(H);
      assert.match(words(html), says, folder); if (never) assert.doesNotMatch(words(html), never, folder);
      for (const path of [`${H}/trail`, `${H}/rooms`, '/']) await page(path);
    }
  }
});

test('homes tried for the same wishes stand together; another’s are named and not mixed in; changed wishes are said', async () => {
  const A = tried('more', '02-honest-one', { look: { at: AT + 2 } }), B = tried('more', '04-hidden-good-one', { look: { at: AT + 1, name: 'second', guidance: 'Older wishes.' } }), C = tried('more', '01-sunny-flat', { look: { at: AT, name: 'theirs', whose: '/elsewhere' } });
  const all = tries(join(top, 'more')); assert.deepEqual(together(all).map((some) => some.map((r: any) => r.look.name)), [['first', 'second'], ['theirs']]);
  const { page, get, said } = await shown('more'), first = await page('/');
  assert.ok(first.includes(A) && first.includes(B) && !first.includes(C)); assert.match(words(first), /Also tried, for other wishes, and not mixed in here: theirs/); assert.match(said.join('\n'), /Judged for other wishes, and not mixed in: theirs/);
  assert.equal((await get(C)).status, 303);
  assert.match(words(await page(B)), /Your wishes or places changed since this try/); assert.doesNotMatch(words(await page(A)), /changed since this try/);
  const alone = await shown('more/01-sunny-flat.json'); assert.ok((await alone.page('/')).includes(C));
});

test('an example home that was tried has its made-up street for a map, and --maps asks nobody', async () => {
  let asked = 0; const H = tried('made', '02-honest-one', { look: { made_up: true, guidance: its.guidance, hunt: { name: 'L & T', stations: '[]', places: its.hunt.places } } });
  const { page, get, said } = await shown('made', { maps: true, ask: (async () => { asked++; return new Response(null); }) as unknown as typeof fetch });
  assert.match(said.join('\n'), /Its street is made up. The town map is on this computer. No service is asked/); assert.match(await page(H), />Made-up homes\. Nothing here is for sale\.</);
  assert.match((await get('/tiles/osm-be/9/262/171')).text, /^<svg/); assert.equal((await get('/all/map')).status, 200); assert.equal(asked, 0);
});

// A home outside Flanders and Brussels (house/elsewhere.py): what bench/elsewhere.mjs makes of the site's pages.
const HERE = /Belg|Fland|Vlaand|Flem|Brussel|flood|overstrom|noise|official map|height map|comes by itself|worked out yet|undefined/i;
/** The example home as it stood in another country, in that country's money: what a try of there leaves behind. */
const inLeeds = { there: { country: 'GB', name: 'United Kingdom', currency: 'GBP' }, sun: [], lacks: ['No maps of there.'] };

test('the example flat in Porto opens by its one command: its own address, money, label and distances, and nobody is asked for a map', async () => {
  let asked = 0; const { page, get, said } = await shown(relative(top, `${root}examples/elsewhere/porto`), { maps: true, ask: (async () => { asked++; return new Response(null); }) as unknown as typeof fetch });
  const first = await page('/'), H = /href="(\/p\/p_[0-9a-f]+)"/.exec(first)![1]!, home = await page(H), trail = words(await page(`${H}/trail`)), rooms = words(await page(`${H}/rooms`));
  for (const [what, text] of Object.entries({ first: words(first), home: words(home), trail, rooms })) assert.doesNotMatch(text, HERE, what);
  assert.match(words(home), /Rua da Nora Quebrada 57, 3\.º Dto € 318\.000 4350-000, Portugal, apartment, 2 bedrooms, 104 m²/); assert.match(words(home), /1 Station 0,8 km Campanhã, within its 4 km By road it is farther/);
  assert.match(words(home), /This flat is made up, and this is what came of it on 29 December 2026\./); assert.match(words(home), /The program has no maps of where this home is, so it counts no hours of sun/);
  assert.doesNotMatch(home, /id="place"|Open the sun map|data-tab="map"|<h1 lang/); assert.match(home, /<span>Energy<\/span><b>C<\/b><\/p><\/div>/);
  assert.match(trail, /What their words say was left to the judge\./);
  for (const path of ['/all/map', `${H}/map`, `${H}/others`]) assert.deepEqual([(await get(path)).status, (await get(path)).headers.location], [303, '/'], path);
  const shot = await get(/<img src="(\/photos\/[^"]+)"/.exec(home)![1]!); assert.deepEqual([shot.status, shot.headers['content-type']], [200, 'image/jpeg']);
  assert.match(said.join('\n'), /Without a map: the program has none of where this is, and nobody is asked\./); assert.equal(asked, 0);
  assert.equal(first.match(/<p[ >]/g)!.length, first.match(/<\/p>/g)!.length);
});

test('a home in another money has it in every place of its pages, and one in euros beside it keeps its own', async () => {
  const id = ID['02-honest-one']!, own = (rows: any[]) => rows.filter((r) => (r.property_id ?? r.id) === id), row = own(its.properties)[0];
  const input = JSON.stringify({ around: { places: [{ name: 'Work', km: 7.5, nearest: 'The office' }] } });
  const L = tried('money', '02-honest-one', { input, sides: null, look: { ...inLeeds, properties: [{ ...row, street: 'Tenterbeck Rise', number: '28', box: 'Flat 3', postcode: 'LS5 0ZZ', price: 1275000 }],
    listings: own(its.listings).map((l) => ({ ...l, price: 1275000, data: JSON.stringify({ ...JSON.parse(l.data), price: 1275000, epc_label: 'B2', epc_kwh: null, living_ft2: 1915, region: null }) })) } });
  const E = tried('money', '04-hidden-good-one', { look: { at: AT - 1 } }), { page, get, said } = await shown('money'), home = await page(L), text = words(home);
  assert.match(text, /28 Tenterbeck Rise, Flat 3 £1,275,000 LS5 0ZZ, United Kingdom/); assert.match(text, /\(1,915 sq ft\)/); assert.match(text, /1 Work 7\.5 km The office, farther than its 6 km limit/);
  const ads = own(its.listings).map((l) => `/ads/${l.source_id}`), theirs = its.listings.filter((l: any) => l.property_id === E.slice(3)).map((l: any) => `/ads/${l.source_id}`);
  for (const path of [L, `${L}/trail`, ...ads]) { const t = words(await page(path)); assert.match(t, /£1,275,000/, path); assert.doesNotMatch(t, /€ 1|\uE000/, path); }
  for (const path of [E, `${E}/trail`, ...theirs]) { const t = words(await page(path)); assert.match(t, /€ \d{3}\.000/, path); assert.doesNotMatch(t, /£|\uE000/, path); }
  assert.match(home, /<span>Energy<\/span><b>B2<\/b>/); assert.match(text, /LS5 0ZZ, United Kingdom, [^£]*, EPC B2 /); assert.doesNotMatch(await page('/'), /\uE000/);
  // The one in Flanders is on the maps as ever, with the way to ask for them; the other has none in any case.
  assert.match(said.join('\n'), /With one: node look\.mjs .* --maps/); assert.equal((await get(`${L}/map`)).headers.location, '/');
});

test('a home without a point says so, and one whose place is in another country gets its page', async () => {
  const far = JSON.stringify([{ id: 'pl_aaaaaa', name: 'Work', limitKm: 6, added: 1, points: [{ name: null, lat: 53.79, lon: -1.55 }] }]);
  const H = tried('nopoint', '15-quiet-one', { input: JSON.stringify({ around: { places: [{ name: 'Work', km: null }] } }), sides: null, look: { ...inLeeds, hunt: { name: 'My hunt', stations: '[]', places: far } } }), { page } = await shown('nopoint');
  assert.match(words(await page(H)), /Its exact place is not known, so no distances\./); assert.match(words(await page('/')), /Your places Work [^.]*6 km at most/);
});

test('a home elsewhere without a judge’s answer has its page all the same, and says when its distances come', async () => {
  const H = tried('unjudged', '02-honest-one', { verdicts: [], input: '', judge: '', sides: null, look: { ...inLeeds, failed: 'no verdict: Your limit is reached' } }), { page } = await shown('unjudged'), text = words(await page(H));
  assert.match(text, /No judge has answered yet: Your limit is reached\./); assert.match(text, /How far, in a straight line They come with the judge’s answer\./); assert.doesNotMatch(text, /No places/);
  for (const path of ['/', `${H}/trail`, `${H}/rooms`]) assert.doesNotMatch(words(await page(path)), /undefined|comes by itself/, path);
});

test('a folder that is not there, an empty one and a file of before are said in a sentence', () => {
  mkdirSync(join(top, 'empty')); mkdirSync(join(top, 'old')); writeFileSync(join(top, 'old/first.json'), '{"home":"p_1","verdicts":[]}');
  for (const [folder, says] of [['nowhere', /^There is no .*nowhere\. First let a home go through: uv run python -m house try/], ['empty', /^Nothing was tried yet/], ['old', /^Not a try that can be shown: .*first\.json/]] as const) {
    const r = spawnSync(process.execPath, [join(root, 'look.mjs'), join(top, folder)], { encoding: 'utf8' });
    assert.equal(r.status, 1, folder); assert.match(r.stderr, says); assert.doesNotMatch(r.stderr, /\n\s+at /); assert.equal(r.stdout, '');
  }
  const flag = spawnSync(process.execPath, [join(root, 'look.mjs'), '--maps'], { encoding: 'utf8' }); assert.equal(flag.status, 1); assert.match(flag.stderr, /^Type: node look\.mjs/);
  assert.ok(readdirSync(join(top, 'empty')).length === 0);
});
