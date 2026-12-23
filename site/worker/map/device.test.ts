// The search's own script (editor.ts) at work: run as the page runs it, against the Worker and a database in memory. A device
// is its storage; the page is a document that takes what it is told and shows nothing. What is held here is the draft against
// the site: a Save whose answer is lost, a page opened again after it, and two devices.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { browse, seedHunt, seedPerson, seedPlaces, session, testDb } from '../lib/testdb.ts';
import { add } from '../lib/hunts-fixture.ts';
import { SCHOOL, STATION4 } from '../lib/places-fixture.ts';
import { OWNER, OWNER_HUNT, placesOfHunt } from '../people.ts';
import { currentScope } from '../store.ts';
import type { Env } from '../env.ts';
import type { Place } from '../lib/places.ts';
import { MAP_SCRIPT } from './client.ts';
import type { Draft } from './search-kit.ts';

type Net = (path: string, init: RequestInit & { body?: FormData }, go: () => Promise<Response>) => Promise<Response>;
interface Page { draft: Draft; waits: boolean; pain: string; did: { scope: number | null; placed: number | null } | null; save(): void; changed(): void; undo(): void; discard(): void; bar(): string | null; type(words: string): { name: string; what: string }[]; pick(i: number): void; box(): string; hint(): string; fire(type: string, e: object): void }

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** Until what was asked of the Worker is answered and taken in. */
const settled = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 1)); };

/** An element that takes everything and shows nothing. */
function element(id: string, attrs: Record<string, string> = {}, dataset: Record<string, string> = {}): Record<string, unknown> {
  const kids = new Map<string, unknown>(), none = () => {};
  return { id, dataset, style: {}, value: '', textContent: '', innerHTML: '', hidden: false, offsetHeight: 10, tagName: 'DIV',
    classList: { add: none, remove: none, toggle: none, contains: () => false },
    getAttribute: (k: string) => attrs[k] ?? null, setAttribute: (k: string, v: string) => { attrs[k] = v; }, removeAttribute: none, hasAttribute: (k: string) => k in attrs,
    appendChild: none, addEventListener: none, focus: none, blur: none, scrollIntoView: none, contains: () => false, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
    querySelector: (q: string) => { if (!kids.has(q)) kids.set(q, element(q)); return kids.get(q); } };
}

/** The page opened on a device (`store`, its localStorage), its requests by `net`, by `person` in `hunt`. */
async function open(env: Env, store: Map<string, string>, net: Net, at = '/search', person = OWNER, hunt = OWNER_HUNT): Promise<Page> {
  const headers = { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' };
  const html = await (await browse(env, at, { headers })).text(), page = unesc(/data-page="([^"]*)"/.exec(html)![1]!);
  const els = new Map<string, unknown>(['sb', 'sh', 'sbar', 'bt', 'bq', 'bs', 'bad', 'pccard', 'pcmap-note', 'pf', 'prs', 'pfs'].map((id) => [id, element(id)]));
  els.set('srch', element('srch', { 'data-page': page }));
  els.set('pcmap', element('pcmap', { 'data-homes': '/search/homes', 'data-facts': '/search/facts', 'data-shapes': '/nowhere' }));
  const location = { pathname: at.split('?')[0]!, search: '' }, main = element('main', {}, { person, hunt }), heard = new Map<string, ((e: object) => void)[]>();
  const step = (state: unknown, _: string, path: string) => { window.history.state = state; location.pathname = path.split('?')[0]!; };
  const window = { history: { state: {} as unknown, pushState: step, replaceState: step, back() {} }, innerHeight: 800, scrollTo() {}, FormData, fetch: true,
    addEventListener: (type: string, f: (e: object) => void) => { heard.set(type, [...(heard.get(type) ?? []), f]); } };
  const context = {
    window, location, fetch: (url: string, init: RequestInit & { body?: FormData } = {}) => net(url, init, async () => browse(env, url, { method: init.method, body: init.body, headers: { ...headers, ...(init.headers as object) } })),
    document: { title: 'The search', activeElement: null, documentElement: element('html'), getElementById: (id: string) => els.get(id) ?? null,
      querySelector: (q: string) => (q === 'main' ? main : q === '#sh h1' ? element('h1') : null), querySelectorAll: () => [], createElement: () => element('x'), createElementNS: () => element('x'),
      createTextNode: () => ({}), dispatchEvent() {}, addEventListener() {} },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    FormData, crypto, Intl, console, clearTimeout, setTimeout: (f: () => void, ms: number) => setTimeout(f, Math.min(ms, 5)), requestAnimationFrame: () => 0,
    CustomEvent: class {}, Event: class {}, CSS: { escape: (x: string) => x }, getComputedStyle: () => ({ fontSize: '16', lineHeight: '20', position: '' }),
  } as Record<string, unknown>;
  const end = MAP_SCRIPT.lastIndexOf('})();');
  vm.runInNewContext(`${MAP_SCRIPT.slice(0, end)};globalThis.page={get draft(){return DRAFT},get waits(){return !!WAIT},get pain(){return PAIN},get did(){return DID},save:save,changed:changed,undo:undo,discard:discard,
    type:function(v){document.getElementById('pf').value=v;typed();return JSON.stringify(OPTS.map(function(x){return{name:x.name,what:x.what}}))},pick:pick,box:function(){return document.getElementById('pf').value},hint:function(){return document.getElementById('pfs').textContent},
    bar:function(){var b=K.bar(SAVED,DRAFT,CNT,KN,Date.now(),SCR.name);return b&&b.shown}};${MAP_SCRIPT.slice(end)}`, context);
  await settled();
  const own = context.page as Page, type = own.type as unknown as (words: string) => string;
  return Object.assign(own as Page, { type: (words: string) => JSON.parse(type(words)), fire: (type: string, e: object) => { for (const f of heard.get(type) ?? []) f(e); } });
}

const WORK = (): Place => ({ id: 'new:1', name: 'Work', limitKm: 5, added: 3, points: [{ name: null, lat: 51.03, lon: 4.47 }] });
const online: Net = (_path, _init, go) => go();
const isSave = (path: string, init: { method?: string; body?: FormData }) => path === '/search' && init.method === 'POST' && !init.body!.has('known');
/** The Save lands, and its answer never comes. */
const lost: Net = async (path, init, go) => { if (isSave(path, init)) { await go(); throw new TypeError('no answer'); } return go(); };
const offline: Net = async (path, init, go) => { if (init.method === 'POST') throw new TypeError('offline'); return go(); };
const site = async (env: Env) => (await placesOfHunt(env, OWNER_HUNT)).places.map((p) => `${p.name} ${p.limitKm ?? 'any'}`);
const TWO = ['Station 5', 'Centre any'];

test('a Save, its answer, and what is changed after it', async () => {
  const { env } = testDb(), store = new Map<string, string>(), page = await open(env, store, online);
  page.draft.places.push(WORK()); page.changed();
  assert.match(page.bar()!, /^Work is new\./);
  assert.ok([...store.values()].join().includes('51.03'), 'kept on the device');
  page.save(); await settled();
  assert.deepEqual([page.bar(), page.pain, page.waits, store.size], [null, '', false, 0]);
  assert.deepEqual(await site(env), [...TWO, 'Work 5']);
  assert.match(page.draft.places[2]!.id, /^pl_/);
  page.undo(); await settled();
  assert.deepEqual([await site(env), page.draft.places.length], [TWO, 2]);
});

test('a Save whose answer was lost is asked about first, then what still differs is saved', async () => {
  const { env } = testDb();
  let net = lost;
  const page = await open(env, new Map(), (path, init, go) => net(path, init, go));
  page.draft.places.push(WORK()); page.changed(); page.save(); await settled();
  assert.match(page.pain, /^Not saved: no connection\./);
  assert.equal(page.waits, true);
  page.draft.places[2]!.limitKm = 8; page.changed();
  net = online; page.save(); await settled(); await settled();
  assert.deepEqual([await site(env), page.bar(), page.pain, page.waits], [[...TWO, 'Work 8'], null, '', false]);
});

test('and one that never landed is sent as the draft is now', async () => {
  const { env } = testDb();
  let net = offline;
  const page = await open(env, new Map(), (path, init, go) => net(path, init, go));
  page.draft.price_max = 450000; page.changed(); page.save(); await settled();
  page.draft.price_max = 460000; page.changed();
  net = online; page.save(); await settled(); await settled();
  assert.deepEqual([(await currentScope(env, OWNER_HUNT)).scope.price_max, page.bar(), page.waits], [460000, null, false]);
});

test('what he set since goes to the place he set it on, whatever another device did to the order', async () => {
  const { env } = testDb();
  let net = lost;
  const phone = await open(env, new Map(), (path, init, go) => net(path, init, go));
  phone.draft.places.push(WORK()); phone.changed(); phone.save(); await settled();
  phone.draft.places[2]!.limitKm = 2; phone.changed();
  const mac = await open(env, new Map(), online);
  mac.draft.places.unshift(mac.draft.places.pop()!); mac.changed(); mac.save(); await settled();
  net = online; phone.save(); await settled(); await settled();
  assert.deepEqual(await site(env), ['Work 2', ...TWO]);
});

test('a page opened after a lost answer finds the Save landed, with no place twice', async () => {
  const { env } = testDb(), store = new Map<string, string>(), page = await open(env, store, lost);
  page.draft.places.push(WORK()); page.changed(); page.save(); await settled();
  assert.doesNotMatch(JSON.stringify(JSON.parse([...store.values()][0]!).w), /51\.03/, 'the Save itself is not kept: its tap, and what it was about');
  const again = await open(env, new Map(store), online);
  assert.deepEqual([again.draft.places.map((p) => p.name).join(), again.bar(), again.waits], ['Station,Centre,Work', null, false]);
  assert.equal(again.did!.placed, 2, 'and offers its Undo');
  // Still no connection: the draft is as the site has it, and Save asks again.
  let net = offline;
  const later = await open(env, new Map(store), (path, init, go) => net(path, init, go));
  assert.deepEqual([later.draft.places.length, later.waits], [3, true]);
  later.draft.places[2]!.limitKm = 7; later.changed();
  net = online; later.save(); await settled(); await settled();
  assert.deepEqual([await site(env), later.waits], [[...TWO, 'Work 7'], false]);
});

test('what is typed while the page asks is kept, and a Save that lands late makes no second place', async () => {
  const { env } = testDb(), store = new Map<string, string>(), page = await open(env, store, lost);
  page.draft.places.push(WORK()); page.changed(); page.save(); await settled();
  let answer = () => {};
  const gate = new Promise<void>((r) => { answer = r; });
  const again = await open(env, new Map(store), async (path, init, go) => { if (init.method === 'POST') await gate; return go(); });
  again.draft.price_max = 450000; again.changed(); answer(); await settled();
  assert.deepEqual([again.draft.places.length, again.bar()], [3, 'Up to € 450.000.']);

  const other = testDb(), kept = new Map<string, string>();
  let land = () => {};
  const way = new Promise<void>((r) => { land = r; });
  const first = await open(other.env, kept, async (path, init, go) => { if (isSave(path, init)) { await way; await go(); throw new TypeError('the page is gone'); } return go(); });
  first.draft.places.push(WORK()); first.changed(); first.save();
  const second = await open(other.env, new Map(kept), online);   // reloaded before it landed: not known yet
  assert.match(second.bar()!, /^Work is new\./);
  land(); await settled();
  second.save(); await settled();
  assert.deepEqual([second.draft.places.length, second.bar(), second.pain, await site(other.env)], [3, null, '', [...TWO, 'Work 5']], 'it holds his changes already');
});

test('refused in words, a Save is over; after a fault of the site\'s own, it is asked about', async () => {
  for (const [status, waits] of [[400, false], [500, true]] as const) {
    const { env } = testDb();
    let bad = true;
    const page = await open(env, new Map(), async (path, init, go) => (bad && isSave(path, init) ? new Response('<html>oh no', { status, headers: { 'content-type': 'text/html' } }) : go()));
    page.draft.price_max = 450000; page.changed(); page.save(); await settled();
    assert.deepEqual([page.pain, page.waits], ['Not saved: the site had a problem. Try again in a minute.', waits], String(status));
    page.draft.price_max = 460000; page.changed(); bad = false; page.save(); await settled(); await settled();
    assert.equal((await currentScope(env, OWNER_HUNT)).scope.price_max, 460000, String(status));
  }
});

test('a tab left open after signing out writes no place back on the device', async () => {
  const { env } = testDb(), store = new Map<string, string>(), page = await open(env, store, online);
  page.draft.places.push(WORK()); page.changed();
  const [key] = [...store.keys()];
  store.clear(); page.fire('storage', { key, newValue: null });
  page.draft.places[2]!.limitKm = 3; page.changed();
  assert.equal(store.size, 0);
  page.save(); await settled();                               // answered as the same person
  page.draft.price_max = 450000; page.changed();
  assert.equal(store.size, 1);
});

test('a member saves the search: their page has none of the places\' points, and asks for none', async () => {
  const MOM = 'u_mom0000000', MOMS = 'h_mom0000000', { env, raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [OWNER, false, 2]] });
  raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (20, 1000, 'him', ?, ?, ?)`)
    .run(JSON.stringify({ types: ['house'], postcodes: ['2800', '2801'], price_min: null, price_max: 410000, bedrooms_min: null }), MOMS, MOM);
  await seedPlaces(env, MOMS, [SCHOOL, STATION4]);
  let net = lost;
  const store = new Map<string, string>(), page = await open(env, store, (path, init, go) => net(path, init, go), '/search', MOM, MOMS);
  page.draft.price_max = 420000; page.changed();
  assert.equal(page.bar(), 'Up to € 420.000.');
  page.save(); await settled();
  assert.equal((await currentScope(env, MOMS)).scope.price_max, 420000);
  net = online; page.save(); await settled();
  assert.deepEqual([page.bar(), page.pain, page.waits, store.size], [null, '', false, 0], 'and hears of a lost answer as anyone does');
  assert.equal((await placesOfHunt(env, MOMS)).version, 1);
});

test('Discard after a lost answer hides nothing that was saved', async () => {
  const { env } = testDb();
  let net = lost;
  const page = await open(env, new Map(), (path, init, go) => net(path, init, go));
  page.draft.places.push(WORK()); page.changed(); page.save(); await settled();
  net = online; page.discard(); await settled();
  assert.deepEqual([page.draft.places.length, page.did!.placed, page.waits], [3, 2, false], 'it landed: Work stands, and Undo is offered');
  page.undo(); await settled();
  assert.deepEqual(await site(env), TWO);
  // One that never landed is taken away.
  net = offline;
  page.draft.places.push(WORK()); page.changed(); page.save(); await settled();
  net = online; page.discard(); await settled(); await settled();
  assert.deepEqual([page.draft.places.length, page.bar(), page.waits, await site(env)], [2, null, false, TWO]);
});

test('Undo takes back one press of Save, not one the site never had', async () => {
  const { env } = testDb();
  let net = offline;
  const page = await open(env, new Map(), (path, init, go) => net(path, init, go));
  page.draft.places[0]!.limitKm = 1; page.changed(); page.save(); await settled();
  page.draft.places[0]!.limitKm = 4; page.changed();
  net = online; page.save(); await settled(); await settled();
  assert.deepEqual(await site(env), ['Station 4', 'Centre any']);
  page.undo(); await settled();
  assert.deepEqual(await site(env), TWO);
});

test('a suggestion being edited: kept by itself over a reload, and decided by the Save that lands', async () => {
  const { env, raw } = testDb(), store = new Map<string, string>(), was = await currentScope(env, OWNER_HUNT);
  add(raw, 'proposals', { id: 'pr_1', hunt_id: OWNER_HUNT, at: 1, diff: '', kind: 'scope', base_version: was.version, text: JSON.stringify({ ...was.scope, price_max: 480000 }), rationale: 'More homes' });
  const from = '/search?from=pr_1', page = await open(env, store, online, from);
  assert.equal(page.draft.price_max, 480000);
  page.draft.price_max = 490000; page.changed();
  assert.equal((await open(env, store, online, from)).draft.price_max, 490000, 'as he left it');
  assert.equal((await open(env, store, online)).draft.price_max, was.scope.price_max, 'and the search\'s own page knows nothing of it');
  // The search is changed elsewhere: his Save is laid on it, and still decides the suggestion.
  const mac = await open(env, new Map(), online);
  mac.draft.bedrooms_min = 3; mac.draft.price_min = 175000; mac.changed(); mac.save(); await settled();
  page.save(); await settled(); page.save(); await settled();
  const now = await currentScope(env, OWNER_HUNT);
  assert.deepEqual([now.scope.price_min, now.scope.price_max, now.scope.bedrooms_min], [175000, 490000, 3]);
  assert.equal(raw.prepare(`SELECT decision FROM proposals WHERE id = 'pr_1'`).get()!.decision, 'edited');
  assert.equal(store.size, 0);
  const late = await browse(env, from, { redirect: 'manual', headers: { cookie: await session(env, OWNER), 'sec-fetch-site': 'same-origin' } });
  assert.deepEqual([late.status, late.headers.get('location')], [303, '/search'], 'decided since: the search, not a page that is not found');
});

test('an address is sent when he picks it, never as he types; its spot becomes the point, and no address is kept', async () => {
  const { env } = testDb(), store = new Map<string, string>(), sent: string[] = [];
  let answer: () => Response = () => Response.json({ found: [{ street: 'Grote Markt 9', town: '2800 Mechelen', lat: 51.0281, lon: 4.48062 }] });
  const page = await open(env, store, async (path, init, go) => { if (path !== '/search/address') return go(); sent.push(String(init.body!.get('q'))); return answer(); }, '/search/place/new');
  for (const half of ['Grote', 'Grote Markt', 'Grote Markt 9', 'Grote Markt 9, Mech']) page.type(half);
  assert.ok(page.type('Grote Markt').length && page.type('Grote Markt').every((x) => x.what === 'City centre'), 'the squares of the site’s list come as before');
  assert.deepEqual(page.type('2800 Mechelen').filter((x) => x.what === 'Address'), []);
  assert.deepEqual(page.type('2800 Mechelen, Grote Markt 9').map((x) => x.what), ['Address'], 'and no town for its postcode');
  const typed = 'Grote Markt 9, Mechelen';
  assert.deepEqual(page.type(typed), [{ name: 'Look up Grote Markt 9, Mechelen', what: 'Address' }]);
  await settled();
  assert.deepEqual(sent, []);
  page.pick(0);
  assert.equal(page.hint(), 'Looking it up…');
  await settled();
  assert.deepEqual([sent, page.box(), page.draft.places.at(-1)!.points.length], [[typed], typed, 0], 'found, and his to pick');
  assert.deepEqual(page.type(typed), [{ name: 'Grote Markt 9', what: '2800 Mechelen' }]);
  page.pick(0);
  assert.equal(JSON.stringify(page.draft.places.at(-1)!.points), JSON.stringify([{ name: null, lat: 51.0281, lon: 4.48062 }]));
  assert.equal(page.box(), '');
  await settled();
  for (const kept of store.values()) assert.doesNotMatch(kept, /Grote Markt 9/);
  assert.deepEqual(sent, [typed], 'asked once');
  // No answer can be asked for again; nothing found says what to do.
  answer = () => Response.json({ lost: true });
  page.type('Markt 1, Brugge'); page.pick(0); await settled();
  assert.deepEqual(page.type('Markt 1, Brugge'), [{ name: 'Try again', what: 'The address register doesn’t answer' }]);
  answer = () => { throw new TypeError('offline'); };
  page.pick(0); await settled();
  assert.deepEqual(page.type('Markt 1, Brugge'), [{ name: 'Try again', what: 'No connection' }]);
  answer = () => new Response('Log in', { status: 403 });
  page.pick(0); await settled();
  assert.deepEqual([page.type('Markt 1, Brugge'), page.hint()], [[], 'Not looked up: you are logged out. Log in in a new tab, then try again here.']);
  page.type('Markt 1, Bruges');
  answer = () => Response.json({ found: [] });
  page.pick(0); await settled();
  assert.deepEqual([page.type('Markt 1, Bruges'), page.hint()], [[], 'Not found in Flanders or Brussels. Check the number and the town, or type its coordinates.']);
  answer = () => Response.json({ many: true });
  page.type('Kerkstraat 5'); page.pick(0); await settled();
  assert.equal(page.hint(), 'Many towns have that street. Add the town.');
  assert.equal(page.draft.places.at(-1)!.points.length, 1);
});
