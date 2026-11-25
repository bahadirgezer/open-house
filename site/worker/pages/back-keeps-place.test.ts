// Back keeps his place: a way back opens where he had scrolled to, on a phone and on a laptop. It is
// lost where the tab bar or a Back link goes forward to a fixed page, where the one that goes back is
// too late, and where a list is kept by its path alone. What the server draws for each is pinned here
// on real SQL, with a few counts and words beside it. What the page's script does with it is measured
// in a browser; the script's rules are pinned below, so none goes without a test failing.

import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, ntfyInbox, post, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { CSS } from '../lib/style.ts';
import { PLACE_CSS } from '../lib/place-style.ts';
import { runsWeek } from '../lib/draw.ts';
import { streetLine } from '../lib/html.ts';

ntfyInbox();
type Env = Parameters<typeof browse>[0];
const see = async (env: Env, path: string, headers: Record<string, string> = {}) =>
  browse(env, path, { redirect: 'manual', headers: { cookie: await session(env), ...headers } });
const html = async (env: Env, path: string, headers: Record<string, string> = {}) => (await see(env, path, headers)).text();
const script = (page: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
/** Every back link of a page: where it goes without script, and what it says. */
const backs = (page: string) => [...page.matchAll(/<a class="back[^"]*" href="([^"]*)"([^>]*)>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<\/a>/g)]
  .map((m) => ({ href: m[1]!.replace(/&amp;/g, '&'), attrs: m[2]!, words: m[3]! }));
let n = 0;
async function tap(env: Env, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `bkp-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
}

// ---------------------------------------------------------------- every back link goes back, or lands on the row

test('without script, every way back lands on the row he came from where there is one: a row is its own anchor (#r-{id})', async () => {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'maybe', 60, 1000]]);
  // Each row's link is the row's anchor, after its href, so every reading of a row stays as it was.
  assert.match(await html(env, '/all'), /<li class="row"><a href="\/all\?p=p_a" id="r-p_a">/);
  assert.match(await html(env, '/'), /<li class="row[^"]*"><a href="\/\?p=p_a" id="r-p_a">/);
  // A home over a list: back to that list, at its row.
  assert.deepEqual(backs(await html(env, '/all?beds=2&p=p_a')).map((b) => b.href), ['/all?beds=2#r-p_a']);
  assert.deepEqual(backs(await html(env, '/all?p=p_b', { 'x-live': '1' })).map((b) => b.href), ['/all#r-p_b'], 'opened in place too');
  assert.deepEqual(backs(await html(env, '/?p=p_a', { 'x-live': '1' })).map((b) => b.href), ['/#r-p_a']);
  // A home's own page (a push opens it): Today, at its row when Today shows it.
  const solo = backs(await html(env, '/p/p_a'));
  assert.deepEqual(solo.map((b) => [b.href, b.words]), [['/#r-p_a', 'Today']]);
  assert.ok(solo.every((b) => !/data-history/.test(b.attrs)), 'one rule for every back link: no mark of its own');
  // Side by side: back to the first home, at the links that open it.
  assert.deepEqual(backs(await html(env, '/compare?a=p_a&b=p_b')).map((b) => b.href), ['/p/p_a#compare-p_a']);
  assert.match(await html(env, '/p/p_a'), /id="compare-p_a"/, 'which is there to land on');
  // A version of his guidance or of the search: back to the list of versions.
  assert.deepEqual(backs(await html(env, '/guidance/v/1')).map((b) => b.href), ['/guidance#versions']);
  assert.match(await html(env, '/guidance'), /<section class="side" id="versions"/);
  assert.deepEqual(backs(await html(env, '/search/v/1')).map((b) => b.href), ['/search#versions']);
  // The map of a home: back to the home's place, as before.
  assert.deepEqual(backs(await html(env, '/p/p_a/map')).map((b) => b.href), ['/p/p_a#place']);
});

test('the tab bar says which tab each of its links is, and every page says its own, so the script can light the tab of the page Back goes to', async () => {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  const all = await html(env, '/all');
  const tabs = all.split('<nav class="tabs"')[1]!.split('</nav>')[0]!;
  assert.deepEqual([...tabs.matchAll(/<a href="([^"]*)"[^>]*data-tab="([a-z]+)"/g)].map((m) => [m[1], m[2]]), [
    ['/', 'home'], ['/all?last=1', 'all'], ['/all/map?last=1', 'map'], ['/settings', 'settings'],
    ['/guidance', 'guidance'], ['/search', 'search'], ['/taste', 'taste'], ['/judges', 'judges'], ['/same/answers', 'same'], ['/health', 'health'], ['/hunts', 'hunts'],
  ]);
  assert.match(tabs, /<a href="\/all\?last=1" class="on" aria-current="page" data-tab="all">/, 'the lit one is still the server\'s');
  for (const [path, tab] of [['/all', 'all'], ['/', 'home'], ['/p/p_a', 'home'], ['/settings', 'settings'], ['/health', 'health'], ['/hunts', 'hunts'], ['/search', 'search'], ['/search/where', 'search'], ['/search/place/pl_ourtrain', 'search'], ['/guidance', 'guidance'], ['/p/p_a/map', 'home']]) {
    assert.match(await html(env, path), new RegExp(`<body class="[^"]*" data-tab="${tab}">`), path);
  }
  const login = await (await browse(env, '/login/')).text();
  assert.doesNotMatch(login, /<body[^>]*data-tab=|<nav class="tabs"/, 'the login page has no tabs');
  assert.match(script(login), /const nav=document\.querySelector\('nav\.tabs'\),H=window\.history;if\(!nav\|\|/, 'and so no trail: a step after it is not linked to it');
});

test('the page script: a trail of where he has been, written as it runs; every back link goes back along it; each list keeps its place, by its rows', async () => {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  const js = script(await html(env, '/all'));
  assert.doesNotThrow(() => new Function(js), 'the script is one that runs');
  // The trail is written when the script runs, never at pageshow, after the photos.
  assert.doesNotMatch(js, /addEventListener\('pageshow',\(\)=>\{ss\('prev'/, 'the old race is gone');
  assert.doesNotMatch(js, /a\[data-history\]/, 'one rule, for every back link');
  assert.match(js, /const T=js\('trail'\)\|\|\{\}/, 'the trail, kept for this tab');
  assert.match(js, /T\[k\]=\{u:here\(\),n:name\(\),t:own,s:screen\(\),p\}/, 'a step: its address, its name, its tab, its screen and the step before it');
  assert.match(js, /H\.replaceState\(Object\.assign\(\{\},st,\{k\}\),''\)/, 'named in history, so Back and Forward find it again');
  assert.match(js, /from&&T\[from\.k\]&&Date\.now\(\)-from\.t<60000\?from\.k:''/, 'linked to the step before only when a tap on this site left it');
  assert.match(js, /const from=js\('nav:from'\);ss\('nav:from',null\)/, 'read once, by the page it led to');
  assert.match(js, /const left=\(\)=>ss\('nav:from',JSON\.stringify\(\{k:cur,t:Date\.now\(\)\}\)\)/, 'noted as a link or a form leaves');
  // Every a.back: back along the trail when it holds an earlier page, past the steps of the same screen.
  assert.match(js, /closest\('a\.back'\)/);
  assert.match(js, /if\(back\(g\)\)\{e\.preventDefault\(\);H\.go\(-g\.n\)\}/);
  assert.match(js, /const back=g=>g&&g\.n<H\.length/, 'never further back than history goes: then the plain link');
  assert.match(js, /if\(x&&x\.s!==e\.s\)return\{e:x,n\}/, 'a map\'s layers or the homes of the taste screen are one screen');
  assert.match(js, /a\.setAttribute\('href',g\.e\.u\)/, 'the link names where it goes');
  assert.match(js, /if\(g\.e\.t\)\{light\(g\.e\.t\);/, 'and the tab bar lights that page\'s tab');
  // The row he touched is the first thing to be put back where it was: a paragraph counted from the top lands wrong once the page holds one line more.
  assert.match(js, /hit=a\.closest\('\[id\]'\);left\(\)/, 'the row a link was touched in is remembered');
  assert.match(js, /pl\.a\.unshift\(\['#'\+hit\.id,Math\.round\(y\*10\)\/10,1\]\)/, 'first among what is kept of the place, by its name');
  assert.match(js, /sort\(\(x,y\)=>\(y\[2\]\|\|0\)-\(x\[2\]\|\|0\)\|\|/, 'and tried first on the way back');
  assert.match(js, /Math\.abs\(v-b\[i\]\)<150\),still=\(\)=>!moved&&near\(/, 'the second try is not called off by a shift of a few lines that nobody made');
  // LIVE: a home opened or closed in place is a step of the trail too, and the list's place is kept as it goes.
  assert.match(js, /dispatchEvent\(new CustomEvent\('leaving',\{detail:href\}\)\)/);
  assert.match(js, /dispatchEvent\(new CustomEvent\('shown',\{detail:push&&!wide\(\)\}\)\)/);
  assert.match(js, /dispatchEvent\(new Event\('listback'\)\)/);
  assert.match(js, /history\.replaceState\(Object\.assign\(\{\},history\.state,\{y:Math\.round\(scrollY\)\}\),''\)/, 'the step\'s name stays when the place is noted');
  // The lit tab. A home open over the list: back to the list; on its own page: to the top.
  assert.match(js, /closest\('nav\.tabs a\[data-tab\]'\)/);
  assert.match(js, /if\(H\.state&&H\.state\.home&&!wide\(\)\)\{e\.preventDefault\(\);const g=target\(cur\);if\(back\(g\)\)H\.go\(-g\.n\);else H\.back\(\);return\}/);
  assert.match(js, /up\(\);return/);
  assert.match(js, /ss\('nav:tab',JSON\.stringify\(\{t:t\.dataset\.tab,at:Date\.now\(\)\}\)\)/, 'a tap on a tab is noted, for the page it opens');
  assert.match(js, /nav\.querySelectorAll\('a\[data-tab\]'\)\.forEach\(a=>\{const pl=js\('at:t:'\+a\.dataset\.tab\);if\(pl&&safe\(pl\.h\)&&hunted\(a,pl\.h\)\)a\.setAttribute\('href',pl\.h\)\}\)/,
    'a tab goes to the very page he left there: a list\'s, to that list');
  assert.match(js, /const tabbed=tb&&tb\.t===own&&Date\.now\(\)-tb\.at<60000\?js\('at:t:'\+own\):null/);
  assert.match(js, /tabbed&&tabbed\.u===spot\(\)\?tabbed:null/, 'and lands where he left it, when it is that same page');
  // Places: by the rows in view, the rows he opened marked; kept as he scrolls (once a frame) and as he leaves.
  assert.match(js, /scrollRestoration='manual'/, 'the script, not the engine, puts the list back');
  assert.match(js, /ss\('at:u:'\+pl\.u,JSON\.stringify\(pl\)\)/, 'by the list\'s path and query, without the home open on it');
  assert.match(js, /u\.searchParams\.delete\('p'\)/);
  assert.match(js, /requestAnimationFrame\(\(\)=>\{busy=0;keep\(\)\}\)/, 'at most once a frame');
  assert.match(js, /addEventListener\('pagehide',\(\)=>\{keep\(\);last\(\)\}\)/);
  assert.match(js, /hasAttribute\('data-opened'\)/, 'a row his answer moved is not the one he comes back to');
  assert.match(js, /const order=rows\?a\.filter\(x=>!x\[2\]\)\.concat\(a\.filter\(x=>x\[2\]\)\)/, 'the rows he did not open first');
  // The home shown beside the list is brought into view only when no place was put back and no
  // tap on the site led here: after scrolling on past it, Back lands where he scrolled to, and a new
  // sort or filter (its links keep the home beside) opens at the top.
  assert.match(js, /const sel=!put\(want\)&&!T\[cur\]\.p&&wide\(\)&&list&&list\.querySelector\('\.row\.sel'\)/);
  assert.doesNotMatch(js, /\);\s*const sel=wide\(\)&&list\.querySelector\('\.row\.sel'\)/);
  // After Back, the title is the list's: read from its heading, not from the page's title at load.
  assert.match(js, /let listTitle=lh\?lh\.textContent\.trim\(\):document\.title/);
});

test('the trail puts only pages of this site on a link: never an address that leaves it (//host, /\\host), as login\'s next does not', async () => {
  // A page at //example.org/x answers 404 with the tab bar, so the trail keeps its address; a
  // link given it would open example.org (in a new tab, or past the end of history).
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  const js = script(await html(env, '/all'));
  const rule = /const safe=(u=>[^;]+);/.exec(js)?.[1];
  assert.ok(rule, 'one rule for it');
  const safe = new Function(`return ${rule}`)() as (u: unknown) => boolean;
  for (const u of ['/', '/all?station=3&sort=station', '/p/p_a', '/same/12', '/all?p=p_a#r-p_a']) assert.equal(safe(u), true, u);
  for (const u of ['//example.org/x', '/\\example.org/x', 'https://example.org/', 'javascript:alert(1)', '', null, undefined, 3])
    assert.equal(safe(u), false, String(u));
  assert.match(js, /if\(!g\|\|!bs\.length\|\|!safe\(g\.e\.u\)\)return/, 'a back link');
  assert.match(js, /if\(pl&&safe\(pl\.h\)&&hunted\(a,pl\.h\)\)a\.setAttribute\('href',pl\.h\)/, 'and a tab');
});

test('a back link names the page it goes to only where the name fits: on the map\'s bar (90 px on a phone) it keeps its own word, as iOS does', () => {
  // The script names the page, then measures: a name wider than the link's room gives way to the
  // link's own word, kept from the server's markup.
  const js = /const TRAIL = `([\s\S]*?)`;/.exec(readFileSync(new URL('../lib/html.ts', import.meta.url), 'utf8'))![1]!;
  assert.match(js, /if\(!a\.dataset\.was\)a\.dataset\.was=words\(a\)/, 'its own word, kept once');
  assert.match(js, /say\(on===g\.e\.n\?a\.dataset\.was:g\.e\.n\);if\(a\.scrollWidth>a\.clientWidth\+1\)say\(a\.dataset\.was\)/);
  // The room is measured on one line, and the chevron never gives way to the words.
  assert.match(CSS, /\.back svg\{flex:none\}/);
  assert.match(PLACE_CSS, /\.om-bar \.back\{min-width:0;overflow:hidden;white-space:nowrap\}/);
  // On a laptop the bar is a row: the link keeps its width up to 45% (the street's name gives way, with
  // "…"), so its own word is never squeezed by a long street.
  assert.match(PLACE_CSS, /\.om-bar \.back\{padding-left:0;max-width:45%;flex:none\}/);
});

// ---------------------------------------------------------------- one count of the pairs that wait

const HOUR = 3_600_000;
const pairRun = (i: number) => ({ id: `r_s${i}`, kind: 'normal', started: T0 + i * HOUR, finished: T0 + i * HOUR + 60_000 });
const pairHome = (id: string, i: number) => ({ id, postcode: '2801', street: 'Teststraat', number: String(10 + i), box: null, lat: 51.04 + i / 10000, lon: 4.42,
  type: 'apartment', bedrooms: 2, living_m2: 90, price: 400000 + i * 1000, status: 'for_sale' });
const pairAd = (key: string, property_id: string, i: number) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data: {}, hash: 'h', row_hash: 'r', price: 400000 + i * 1000,
    status: 'for_sale', missed_runs: 0, gone: false };
};

test('Settings, the rail, his answers and Today count the pairs that wait as the pair page does: past fifty', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const N = 53;
  for (let from = 0, batch = 1; from < N; from += 10, batch++) {
    const ids = Array.from({ length: Math.min(10, N - from) }, (_, i) => from + i);
    const res = await post(env, '/api/ingest', { run: pairRun(batch), properties: ids.flatMap((i) => [pairHome(`p_${i}a`, 2 * i), pairHome(`p_${i}b`, 2 * i + 1)]),
      listings: ids.flatMap((i) => [pairAd(`site-a:${i}a`, `p_${i}a`, i), pairAd(`site-e:${i}b`, `p_${i}b`, i)]) });
    assert.equal(res.status, 200, await res.text());
    const c = await post(env, '/api/ingest', { run: pairRun(100 + batch), candidates: ids.map((i) => ({ a: `p_${i}a`, b: `p_${i}b`, reason: 'same place' })) });
    assert.equal(c.status, 200, await c.text());
  }
  assert.equal(Number((raw.prepare('SELECT COUNT(*) AS n FROM match_candidates').get() as { n: number }).n), N);
  const rail = (page: string) => /<small class="sug" id="rail-same" data-part>([^<]*)<\/small>/.exec(page)?.[1];
  const stack = await html(env, '/same');
  assert.match(stack, /<span class="cnt">1 of 53<\/span>/, 'the pair page');
  assert.equal(rail(stack), '53', 'its rail');
  const settings = await html(env, '/settings');
  assert.match(settings, /53 questions to answer/, 'Settings');
  assert.equal(rail(settings), '53');
  assert.match(await html(env, '/same/answers'), /53 questions to answer/, 'his answers');
  assert.match(await html(env, '/'), /and 52 more/, 'the row on Today');
  // An answer in place: the next pair comes, and the rail counts one fewer.
  const first = Number((raw.prepare(`SELECT id FROM match_candidates WHERE a = 'p_0a'`).get() as { id: number }).id);
  const res = await tap(env, `/same/${first}`, { pair: String(first), from: 'same', answer: 'different', n: '1' });
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.match(part, /<span class="cnt">2 of 53<\/span>/);
  assert.equal(rail(part), '52');
});

// ---------------------------------------------------------------- the row shows his answer

test('an answer redraws the row of its home on the list it was opened from: the status it set shows there at once', async () => {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'maybe', 60, 1000]]);
  const row = (page: string, id: string) => new RegExp(`<li class="row[^"]*"><a href="[^"]*p=${id}" id="r-${id}">[\\s\\S]*?</li>`).exec(page)?.[0] ?? '';
  // A row says nothing until he has a status on it; the place where it will is there all the same.
  assert.match(row(await html(env, '/all'), 'p_a'), /<span id="mine-p_a" data-part data-home="p_a" hidden><\/span>/);
  const res = await tap(env, '/p/p_a/react', { thumb: '1', home: 'p_a', back: '/all?p=p_a' });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<span id="mine-p_a" data-part data-home="p_a"><span class="mine">Watching<\/span><\/span>/, 'the reply redraws it');
  assert.match(row(await html(env, '/all'), 'p_a'), /<span id="mine-p_a" data-part data-home="p_a"><span class="mine">Watching<\/span><\/span>/, 'as the list draws it');
  assert.match(row(await html(env, '/'), 'p_a'), /<span class="mine">Watching<\/span>/);
});

// ---------------------------------------------------------------- Health at 393 px, and words

test('Health does not scroll sideways on a phone: its tables scroll within their own box', async () => {
  const { env, raw } = testDb({ anywhere: true });
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', ?, ?, 'done')`).run(T0, T0 + 60_000);
  raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, detail) VALUES ('r_1', 'site-a', 3, 9, 0, 0, 'ok', '')`).run();
  assert.match(CSS, /\.tbox\{overflow-x:auto/);
  // Its own name: .tw is the verdict's word on every row, which must never become a box that scrolls.
  assert.doesNotMatch(CSS, /(^|\})\.tw\{[^}]*overflow/);
  const page = await html(env, '/health');
  const tables = page.match(/<table>/g) ?? [];
  assert.ok(tables.length >= 2, 'the sources and a run');
  assert.equal((page.match(/<div class="tbox"><table>/g) ?? []).length, tables.length, 'every table in a box of its own');
});

test('after Not for me the panel says plainly what happened: it is off his list on Today', async () => {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'opportunity', 79, 1000]]);
  assert.match(await html(env, '/'), /p=p_a"[^]*p=p_b"/, 'both on Today before');
  const res = await tap(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' });
  const part = await res.text();
  assert.match(part, /<span class="said"><span>Off your list<\/span><\/span>/);
  assert.doesNotMatch(part, /Opportunities/, 'a screen that is no more is not named');
  const today = await html(env, '/');
  assert.doesNotMatch(today, /p=p_a"/, 'and it is so: Today does not show it');
  assert.match(today, /p=p_b"/, 'and shows the other still');
});

test('the week of runs says in visible words what it counts', () => {
  const day = (i: number, done: number) => ({ start: T0 + i * 86_400_000, done, failed: 0, running: 0 });
  const week = runsWeek([day(0, 7), day(1, 23), day(2, 0), day(3, 1), day(4, 0), day(5, 0), day(6, 2)]);
  const visible = week.replace(/<svg[\s\S]*?<\/svg>/, '').replace(/<[^>]+>/g, '');
  assert.match(visible, /33 runs in the last seven days, all finished\./);
  assert.match(week, /<svg class="week"[^>]*role="img" aria-label="33 runs in the last seven days, all finished\."/, 'the figure\'s name, for a screen reader');
  assert.match(week, /<p class="cap" aria-hidden="true">33 runs/, 'which hears it once');
});

test('"non communiquée" is not a street: the home is named by its place', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'maybe', 60, 1000]]);
  raw.exec(`UPDATE properties SET street = 'non communiquée', number = NULL, postcode = '2800' WHERE id = 'p_a'`);
  raw.exec(`UPDATE properties SET street = 'Non communiqué', number = NULL WHERE id = 'p_b'`);
  assert.equal(streetLine({ street: 'non communiquée', number: null }), '');
  assert.equal(streetLine({ street: 'Niet meegedeeld', number: '4' }), '');
  assert.equal(streetLine({ street: 'Communiquéstraat', number: '4' }), 'Communiquéstraat 4', 'a real street that holds the word is a street');
  const list = await html(env, '/all');
  assert.match(list, /<a href="\/all\?p=p_a" id="r-p_a">[\s\S]*?<span class="sn">2800 Mechelen<\/span>/);
  assert.doesNotMatch(list, /ommuniqu/);
  assert.match(await html(env, '/p/p_a'), /<h1>2800 Mechelen<\/h1>/);
});

test('a street cut short keeps its number with it: the number sits closer to its street than to the price', () => {
  const gap = /\.top\{[^}]*gap:(\d+)px/.exec(CSS)?.[1];
  const margin = /\.top \.hn\{[^}]*margin-left:\.(\d+)em/.exec(CSS)?.[1];
  assert.ok(gap && margin, 'both are set');
  assert.ok(Number(gap) >= 16, `the price stands apart: ${gap}px`);
  assert.ok(Number(`0.${margin}`) * 17 * 3 <= Number(gap), 'the number is at least three times nearer its street');
});
