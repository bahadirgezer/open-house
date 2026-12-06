// Each app and each tab keeps its own hunt. No test here runs the script in a DOM: what it does is pinned by
// its source, what the server answers by its pages, and Back is tried by hand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, type Made } from './lib/testdb.ts';
import { MOM, MOMS, twoHunts } from './lib/hunts-fixture.ts';
import { OWNER } from './people.ts';
import { reopenTo } from './lib/app.ts';
import { HINT, TABS } from './lib/html.ts';
import { listPage } from './shown.ts';
import { addReaction } from './store.ts';

type Env = Made['env'];

const get = async (env: Env, person: string, path: string): Promise<Response> =>
  browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
const page = async (env: Env, person: string, path: string): Promise<string> => {
  const res = await get(env, person, path);
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;
/** Whether `code` holds `piece` as it stands. */
const holds = (code: string, piece: string, what: string) => assert.ok(code.includes(piece), `${what}: ${piece}`);

test('a list\'s address names its hunt, so a reload keeps it', async () => {
  const { env } = await twoHunts();
  const html = await page(env, OWNER, `/?c=${MOMS}`);
  assert.match(html, /<main class="main" data-hunt="h_mom0000000" data-list data-several data-person=/, 'drawn for the hunt its address names');
  holds(scriptOf(html), TABS, 'the page runs the part for two or more hunts');
  holds(TABS, 'const h=tab();if(c!==h){u.searchParams.set(\'c\',h);try{history.replaceState(history.state,\'\',u.pathname+u.search+u.hash)}catch(e){}}',
    'it writes the tab\'s hunt into the address, keeping history.state');
});

test('each entry keeps when it was first loaded', async () => {
  const { env } = await twoHunts();
  const script = scriptOf(await page(env, OWNER, '/'));
  // Written once, when the entry has none, keeping what is there; and on an entry a home opened in place makes.
  holds(script, 'const sev=!!document.querySelector(\'main[data-several]\'),stamp=s=>sev&&!(s&&s.t0)?{t0:Date.now()}:{};', 'TRAIL');
  holds(script, 'if(sev&&!(H.state&&H.state.t0))try{H.replaceState(Object.assign({},H.state,stamp(H.state)),\'\')}catch(e){}', 'TRAIL, as the page loads');
  holds(script, 'H.replaceState(Object.assign({},s,{k:k2},stamp(s)),\'\')', 'TRAIL, as a home opens in place');
});

test('a rail link that names a hunt keeps it past its tab\'s last place', async () => {
  // TRAIL puts each rail link's last place back on it (at:t:<tab>), and a hunt's own page
  // keeps its c in that place. A link that names a hunt (the rail's foot, for two or more) takes its last place only
  // when that names the same hunt: Mom & Dad's guidance, opened from their panel, never stands behind the rail's
  // Guidance on the owner's pages. A link that names none, the tab bar's lists, takes it as before.
  const { env } = await twoHunts();
  const script = scriptOf(await page(env, OWNER, '/'));
  holds(script, 'const hunted=(a,h)=>{try{const c=new URL(a.getAttribute(\'href\'),location.href).searchParams.get(\'c\');return!c||new URL(h,location.href).searchParams.get(\'c\')===c}catch(e){return false}};', 'TRAIL');
  holds(script, 'nav.querySelectorAll(\'a[data-tab]\').forEach(a=>{const pl=js(\'at:t:\'+a.dataset.tab);if(pl&&safe(pl.h)&&hunted(a,pl.h))a.setAttribute(\'href\',pl.h)});', 'TRAIL');
});

test('a list drawn for another hunt than the tab\'s is drawn again, once', () => {
  holds(TABS, 'function follow(){if(!listed||!mine)return;', 'a list page alone');
  holds(TABS, 'if(t&&t!==mine){if(!(fix&&c===fix)){ss(\'fix:\'+me,t);u.searchParams.set(\'c\',t);location.replace(u.pathname+u.search+u.hash);return}ss(\'hunt:\'+me,mine)}',
    'drawn again for the tab\'s hunt, unless it was that hunt\'s and the tab\'s hunt is no longer theirs');
  holds(TABS, 'else if(!t)ss(\'hunt:\'+me,mine);ss(\'fix:\'+me,null);', 'a new tab takes the page\'s hunt');
  holds(TABS, 'follow();addEventListener(\'pageshow\',e=>{if(e.persisted)follow()});', 'on load, and when a page comes back from the cache');
});

test('a list tab in front writes the cookie, and no other page does', async () => {
  holds(TABS, 'const jar=h=>{if(h)try{document.cookie=\'__Host-house_hunt=\'+h+\'; Path=/; Max-Age=34560000; SameSite=Lax; Secure\'}catch(e){}};', 'every attribute');
  holds(TABS, 'jar(h)}', 'as a list loads (follow returns first on any other page)');
  holds(TABS, 'document.addEventListener(\'visibilitychange\',()=>{if(document.visibilityState===\'visible\'&&listed)jar(tab())});', 'and as it comes to the front');
  assert.equal(TABS.split('jar(').length - 1, 2, 'nowhere else');
  // The server never sets it on a page.
  const { env } = await twoHunts();
  for (const path of ['/', `/?c=${MOMS}`, '/all', `/guidance?c=${MOMS}`, '/p/p_1']) {
    assert.equal((await get(env, OWNER, path)).headers.getSetCookie().filter((c) => c.startsWith('__Host-house_hunt=')).length, 0, path);
  }
});

test('the tab\'s links and fetches carry its hunt', () => {
  // The tab bar's links follow the tab's hunt; any other link to a list keeps a c it names.
  holds(TABS, 'if(nav)nav.querySelectorAll(\'a[data-tab]\').forEach(a=>at(a,1));', 'the tab bar');
  holds(TABS, '||!force&&u.searchParams.has(\'c\'))return;u.searchParams.set(\'c\',h);', 'a link that names one keeps it');
  holds(TABS, 'document.addEventListener(\'click\',e=>{const a=e.target.closest&&e.target.closest(\'a[href]\');if(a)at(a,!!a.closest(\'nav.tabs\'))},true);', 'before a click follows it');
  // What the page fetches for itself carries the page's hunt: a GET of a list or its parts, or of a home.
  holds(HINT, 'if(typeof r===\'string\'&&(!o||!o.method||/^get$/i.test(o.method)))try{const u=new URL(r,location.href);', 'GETs alone');
  holds(HINT, 'if(u.origin===location.origin&&(LIST.test(u.pathname)||HOME.test(u.pathname))&&!u.searchParams.has(\'c\')){u.searchParams.set(\'c\',mine);', 'the page\'s hunt, when it names none');
  const list = new RegExp(/LIST=\/(.*?)\/,HOME=/.exec(HINT)![1]!), home = new RegExp(/HOME=\/(.*?)\/;/.exec(HINT)![1]!);
  // show (a home beside a list) and relist; the filter sheet's count; the Map's rows, card and towns; the
  // Map's and the search's /search/facts; fresh and the 30-minute redraw (a home's panel).
  for (const path of ['/', '/all', '/all/map', '/all/count', '/all/map/count', '/all/map/rows', '/all/map/towns', '/all/map/home/p_1', '/search/facts', '/settings']) {
    assert.ok(list.test(path) && listPage(path), path);
  }
  assert.ok(home.test('/p/p_1') && !home.test('/p/p_1/react'), 'a home\'s page');
  assert.ok(!list.test('/guidance') && !home.test('/guidance'), 'a hunt\'s own page names its own');
});

test('the page\'s hunt is on what it fetches before any of its script runs', async () => {
  // The filter sheet asks for its count as the page loads (SCRIPT's bind), which is before TABS: Safari.
  const { env } = await twoHunts();
  const script = scriptOf(await page(env, OWNER, `/all?c=${MOMS}`));
  holds(HINT, 'window.fetch=function(r,o){', 'the hint wraps the page\'s fetch');
  const hint = script.indexOf(HINT), count = script.indexOf('root.querySelectorAll(\'form[data-count]\')');
  assert.ok(hint >= 0 && count > hint, 'and is in place before the sheet asks for its count');
  assert.ok(!TABS.includes('window.fetch'), 'once');
});

test('the tab bar\'s lists keep the tab\'s hunt past their redirect', async () => {
  // All homes and the Map are /all?last=1 and /all/map?last=1 in the tab bar: a 303 to the filters last had.
  // The c the tab put on the link goes with it, or the list is drawn for the cookie's hunt and then again.
  const { env } = await twoHunts();
  const to = async (path: string, cookies = '') => {
    const res = await browse(env, path, { headers: { cookie: `${await session(env, OWNER)}${cookies}`, 'sec-fetch-site': 'same-origin' }, redirect: 'manual' });
    assert.equal(res.status, 303, path);
    return res.headers.get('location');
  };
  assert.equal(await to(`/all?last=1&c=${MOMS}`), `/all?c=${MOMS}`, 'All homes as it starts');
  assert.equal(await to(`/all?last=1&c=${MOMS}`, `; house_all=${encodeURIComponent('tier=opportunity')}`), `/all?tier=opportunity&c=${MOMS}`, 'with the filters last had');
  assert.equal(await to(`/all/map?last=1&c=${MOMS}`), `/all/map?c=${MOMS}`, 'the Map as it starts');
  const map = `house_map=${encodeURIComponent('tier=opportunity&zoom=14&at=51.02,4.5')}`;
  assert.equal(await to(`/all/map?last=1&c=${MOMS}`, `; house_all=${encodeURIComponent('tier=opportunity')}; ${map}`),
    `/all/map?tier=opportunity&zoom=14&at=51.02%2C4.5&c=${MOMS}`, 'the Map as it was left');
  assert.equal(await to('/all?last=1&c=..%2Fx'), '/all', 'a c that is no hunt\'s id is left behind');
  assert.equal(await to('/all?last=1'), '/all', 'and none is made up');
});

test('a reply for another hunt is loaded whole, and a swipe names its row\'s hunt', async () => {
  // A part of another hunt is never put in place.
  const { env } = await twoHunts();
  const script = scriptOf(await page(env, OWNER, '/'));
  // A reply's hunt: its home's panel's (its article's), else its first part's. A panel may hold lines of
  // other hunts (the strip): its own hunt is the one it names on itself.
  holds(script, 'const other=r=>{const a=r&&r.querySelector(\'article[data-shows][data-hunt],[data-part][data-hunt]\');return!!a&&a.getAttribute(\'data-hunt\')!==(M&&M.getAttribute(\'data-hunt\')||\'\')};', 'LIVE');
  assert.match(await page(env, OWNER, `/?p=p_1&c=${MOMS}`), /<article class="d" data-shows="p_1" data-hunt="h_mom0000000">/, 'a panel names its own hunt');
  holds(script, 'if(!d||!cur||other(d))return go();', 'show');
  holds(script, 'if(other(n)){location.href=href;return}', 'relist');
  holds(script, '||(m.getAttribute(\'data-hunt\')||\'\')!==(M&&M.getAttribute(\'data-hunt\')||\'\'))throw new Error(\'page\')', 'the taste page\'s next home');
  holds(script, 'const h=rm.closest(\'[data-hunt]\');if(h)put(\'hunt\',h.getAttribute(\'data-hunt\'));', 'SWIPE: its row\'s mark\'s hunt, else the page\'s');
});

test('the switch keeps its hunt and its words, per person', () => {
  holds(TABS, 'if(!f||!f.matches||!f.matches(\'form[action="/switch"]\'))return;', 'the switch\'s forms');
  holds(TABS, 'w.value=navigator.standalone===true?\'ios\':matchMedia(\'(display-mode: standalone)\').matches&&/Android/.test(navigator.userAgent)?\'android\':\'tab\';', 'where');
  holds(TABS, 'if(!ID.test(to))return;', 'a hunt of the pattern alone');
  holds(TABS, 'ss(\'switched:\'+me,JSON.stringify({at:Date.now(),from:tab()||mine,to,toName:f.dataset.name||\'\',toFor:f.dataset.for||\'\',said:f.dataset.said||\'\'}));ss(\'hunt:\'+me,to)', 'kept by person, its words from data-said, data-name and data-for');
  holds(TABS, 'ID=/^h_[a-z0-9]{10}$/', 'the pattern');
});

test('the notice leaves the address', async () => {
  const { env } = await twoHunts();
  const script = scriptOf(await page(env, OWNER, '/?switched=tab'));
  holds(script, 'const VOL=[\'zoom\',\'at\',\'tap\',\'place\',\'noise\',\'flood\',\'via\',\'said\',\'switched\',\'sun\',\'look\',\'room\',\'lay\',\'back\'];', 'TRAIL never records it');
  holds(script, 'const u=new URL(location.href),out=[\'via\',\'switched\'].filter(x=>u.searchParams.has(x));if(!out.length)return;', 'VIA takes it out');
});

test('the app reopens on its last screen with its hunt', () => {
  const launch = (to: string) => reopenTo(new Request('https://house.test/', { headers: {
    'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', cookie: `house_last=${encodeURIComponent(to)}` } }));
  assert.equal(launch('/all?sort=new&c=h_mom0000000'), '/all?sort=new&c=h_mom0000000');
  assert.equal(launch('/?p=p_1&c=h_mom0000000'), '/?p=p_1&c=h_mom0000000');
  assert.equal(launch('/?p=p_1&c=h_mom0000000#photos'), '/?p=p_1&c=h_mom0000000#photos');
  assert.equal(launch('/?c=../x'), null);
  assert.equal(launch('/?p=p_1&c=x'), null);
  assert.equal(launch('/?p=p_1&c=h_mom0000000&x=1'), null);
});

test('the fetches answer for the hunt they name', async () => {
  const { env, raw } = await twoHunts();
  raw.prepare('UPDATE properties SET last_seen = ?').run(Date.now());   // the facts name a postcode only while homes are seen there
  assert.equal(await addReaction(env, { person: MOM, hunt: MOMS }, 'p_3', 1, null, null, Date.now() - 1000, null, '/p/p_3', {}), true);
  const facts = async (path: string) => JSON.parse(await (await get(env, OWNER, path)).text()) as { postcodes: Record<string, { yes: number }> };
  assert.equal((await facts(`/search/facts?c=${MOMS}`)).postcodes['2800']!.yes, 1, 'Mom & Dad\'s answers');
  assert.equal((await facts('/search/facts')).postcodes['2800']!.yes, 0, 'the owner\'s own');
  const rows = async (path: string) => (await get(env, OWNER, path)).text();
  assert.match(await rows(`/all/map/rows?id=p_1&c=${MOMS}`), /Maybe/, 'Mom & Dad\'s verdict on p_1');
  assert.doesNotMatch(await rows('/all/map/rows?id=p_1'), /Maybe/, 'the owner\'s own');
});

test('someone in one hunt runs none of it', async () => {
  const { env } = await twoHunts();
  const html = await page(env, MOM, '/');
  assert.doesNotMatch(html, /<main [^>]*data-several/);
  assert.ok(TABS.startsWith('(()=>{const M=document.querySelector(\'main[data-several]\'),me=M&&M.dataset.person;if(!M||!me)return;'), 'its first line returns without it');
  assert.ok(HINT.startsWith('(()=>{const M=document.querySelector(\'main[data-several]\'),F=window.fetch,'), 'and the hint\'s');
  assert.ok(/\(\)=>\{const M=document\.querySelector\('main\[data-several\]'\),F=window\.fetch,[^;]*;if\(!M\|\|!F\|\|!mine\)return;/.test(HINT), 'returns before it wraps anything');
});

test('the whole script still parses', async () => {
  const { env } = await twoHunts();
  for (const [who, path] of [[OWNER, '/'], [OWNER, `/all/map?c=${MOMS}`], [OWNER, '/p/p_1'], [MOM, '/']] as const) {
    const script = scriptOf(await page(env, who, path));
    assert.doesNotThrow(() => new Function(script), `${path}, as ${who}`);
  }
});
