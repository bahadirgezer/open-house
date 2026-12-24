// The door in the site's queue of touches (html.ts LIVE): a page that draws itself, the page of rooms, sends its touches through the queue every page
// has, and gets each answer as data. The queue itself runs here, in a stand-in for the document: only what it asks of one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVE } from './html.ts';

type Given = { tap: string; body: FormData; status: number; data?: unknown; why?: string; back?: string };
type Waits = { tap: string; how: string; back?: string };
interface Door { part: string; got(x: Given): void; paint(): void; send(url: string, fields: [string, string][], home: string): string; wait(): Waits[]; drop(tap: string): boolean }
const PART = 'rooms-p_1', URL_ = '/p/p_1/rooms';
const settle = () => new Promise((r) => setTimeout(r, 15));
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/** An element that keeps what it is given, and is on the screen. */
class El {
  dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; kids: El[] = []; textContent = ''; className = ''; id = ''; type = ''; href = ''; gone = false; content = { querySelectorAll: () => [] };
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  constructor(id = '', data: Record<string, string> = {}) { this.id = id; this.dataset = data; }
  append(...k: El[]) { this.kids.push(...k); }
  prepend(...k: El[]) { this.kids.unshift(...k); }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? (k === 'data-hunt' ? this.dataset.hunt ?? null : null); }
  removeAttribute(k: string) { delete this.attrs[k]; }
  hasAttribute(k: string) { return k in this.attrs; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getClientRects() { return [1]; }
  remove() { this.gone = true; }
}
/** A page with LIVE in it. `there`: the page of rooms is the one that is open. `ask`: how the site answers a touch. */
function open(o: { there?: boolean; storage?: Map<string, string>; ask: (url: string, body: FormData) => Response | Promise<Response> }) {
  const doc = new EventTarget() as EventTarget & Record<string, unknown>, win = new EventTarget(), store = o.storage ?? new Map<string, string>(), said: string[] = [], late: string[] = [], sent: { url: string; body: FormData; live: string | null }[] = [], made: El[] = [];
  const main = new El('', { person: 'u_me', hunt: 'h_1' }), part = new El(PART), here = () => (o.there === false ? [] : [part]);
  Object.assign(doc, { visibilityState: 'visible', title: '', body: new El(), activeElement: null, getElementById: (id: string) => (here().find((p) => p.id === id) ?? made.find((e) => e.id === id && !e.gone) ?? null), createElement: () => { const e = new El(); made.push(e); return e; },
    querySelector: (q: string) => (q === 'main' || q === 'main[data-hunt]' ? main : null), querySelectorAll: (q: string) => (q === '[data-part][id]' ? here() : []) });
  doc.addEventListener('say', (e) => said.push((e as CustomEvent<string>).detail)); doc.addEventListener('late', (e) => late.push((e as CustomEvent<string>).detail));
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  const fetch = async (url: string, init: { body: FormData; headers?: Record<string, string> }) => { if (init.body) sent.push({ url, body: init.body, live: init.headers?.['x-live'] ?? null }); return o.ask(url, init.body); };
  const nav = { onLine: true }, on = win.addEventListener.bind(win), globals: Record<string, unknown> = { document: doc, navigator: nav, window: { fetch, FormData, history: {} }, history: { pushState() {}, replaceState() {}, state: null }, location: { pathname: URL_, search: '', href: `https://x.test${URL_}`, origin: 'https://x.test', reload() {} },
    localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, fetch, addEventListener: on, matchMedia: () => ({ matches: false }), scrollX: 0, scrollY: 0 };
  new Function(...Object.keys(globals), LIVE)(...Object.values(globals));
  const got: Given[] = [], paints: string[][] = [];
  const door = (): Door => { const g = { part: PART, got: (x: Given) => got.push(x), paint: () => paints.push((g as Door).wait().map((w) => w.how)) } as unknown as Door; doc.dispatchEvent(new CustomEvent('door', { detail: g })); return g; };
  return { door, got, paints, said, late, sent, store, nav, words: () => made.filter((e) => !e.gone).map((e) => e.textContent), back: () => win.dispatchEvent(new Event('online')) };
}
/** What a queue left on the phone: a touch another page sent, or could not send. */
const left = (url: string, fields: [string, string][], person = 'u_me', part = PART) => ['q:other', JSON.stringify([{ url, body: [...fields, ['tap', 't_old'], ['person', person], ['hunt', 'h_1']], part, k: { a: url, j: 0, n: '', v: '', i: -1 }, said: 1, n: 5, h: 'Voorbeeldstraat 12' }])] as const;

test('a touch goes out with who made it and for whom, and its answer comes back as data', async () => {
  const page = open({ ask: () => json({ id: 'p_1', rooms: [{ name: '<img src=x onerror=alert(1)>' }] }) }), g = page.door();
  const tap = g.send(URL_, [['do', 'sides'], ['room', 'r1'], ['side', '270']], 'Voorbeeldstraat 12');
  assert.deepEqual(g.wait().map((w) => [w.tap, w.how]), [[tap, 'going']]);
  await settle();
  assert.deepEqual([page.sent[0]!.url, page.sent[0]!.live, ...['do', 'room', 'side', 'tap', 'person', 'hunt'].map((k) => page.sent[0]!.body.get(k))], [URL_, '1', 'sides', 'r1', '270', tap, 'u_me', 'h_1']);
  assert.deepEqual(page.got.map((x) => [x.tap, x.status, (x.data as { id: string }).id]), [[tap, 200, 'p_1']]);
  assert.deepEqual([g.wait(), [...page.store.keys()].filter((k) => k.startsWith('q:'))], [[], []], 'nothing waits, and nothing is left on the phone');
});

test('what an ad wrote is never read as markup: the answer goes to the door as it came', async () => {
  const page = open({ ask: () => json({ name: '<article data-part="x" id="x">' }) }), g = page.door();
  g.send(URL_, [['do', 'undo'], ['undo', '3']], '');
  await settle();
  assert.deepEqual(page.got[0]!.data, { name: '<article data-part="x" id="x">' });
  assert.ok(LIVE.indexOf('application/json') < LIVE.indexOf("r.headers.get('x-live')==='1')return r.text().then(h=>{const stale"), 'data is taken before any answer is taken for a part of a page');
});

test('without a net the touches wait in the order they were made, and go when it is back', async () => {
  let net = false;
  const page = open({ ask: () => { if (!net) throw new TypeError('no net'); return json({}); } }), g = page.door();
  for (const room of ['r1', 'r2', 'r3']) { g.send(URL_, [['do', 'end'], ['room', room]], ''); await settle(); }
  assert.deepEqual(g.wait().map((w) => w.how), ['net', 'net', 'net']);
  const kept = JSON.parse([...page.store.entries()].find(([k]) => k.startsWith('q:'))![1]) as { body: [string, string][] }[];
  assert.deepEqual(kept.map((x) => x.body.find(([k]) => k === 'room')![1]), ['r1', 'r2', 'r3'], 'and they are on the phone, should the page be left');
  net = true; page.sent.length = 0; page.back(); await settle(); await settle();
  assert.deepEqual(page.sent.map((s) => s.body.get('room')), ['r1', 'r2', 'r3']);
  assert.equal(page.got.length, 3);
});

test('a touch that waits can be taken back unsent; one on its way cannot', async () => {
  const page = open({ ask: () => { throw new TypeError('no net'); } }), g = page.door(), a = g.send(URL_, [['room', 'r1']], ''), going = g.drop(a);
  await settle();
  const b = g.send(URL_, [['room', 'r2']], ''); await settle();
  assert.deepEqual([going, g.drop(b), g.wait().map((w) => w.tap), g.drop('t_never')], [false, true, [a], false]);
});

test('an error of the site leaves the touch waiting, and another touch sends it again before itself', async () => {
  let ill = true;
  const page = open({ ask: () => (ill ? new Response('no', { status: 500 }) : json({})) }), g = page.door();
  g.send(URL_, [['room', 'r1']], ''); await settle();
  assert.deepEqual([g.wait().map((w) => w.how), page.got], [['late'], []]);
  ill = false; page.sent.length = 0; g.send(URL_, [['room', 'r2']], ''); await settle(); await settle();
  assert.deepEqual(page.sent.map((s) => s.body.get('room')), ['r1', 'r2']);
});

test('a refusal comes with its reason, and a home that was read again with what it is now', async () => {
  let n = 0;
  const page = open({ ask: () => (n++ ? json({ not: 'Not saved: Anna set this room to east at 14:12.', rooms: [] }, 409) : new Response('A room like this is asked no side', { status: 400 })) }), g = page.door();
  g.send(URL_, [['room', 'r7']], ''); await settle(); g.send(URL_, [['room', 'r1']], ''); await settle();
  assert.deepEqual(page.got.map((x) => [x.status, x.why ?? (x.data as { not: string }).not]), [[400, 'A room like this is asked no side'], [409, 'Not saved: Anna set this room to east at 14:12.']]);
  assert.deepEqual([page.said, g.wait()], [[], []], 'the page says it, where the touch was given, and not the queue beside it');
});

test('an answer that comes before the page of rooms has its script waits for it', async () => {
  const page = open({ storage: new Map([left(URL_, [['do', 'sides'], ['room', 'r1']])]), ask: () => json({ id: 'p_1' }) });
  await settle();
  assert.equal(page.sent.length, 1);
  page.door();
  assert.deepEqual(page.got.map((x) => [x.tap, x.status]), [['t_old', 200]]);
  page.door();
  assert.equal(page.got.length, 1, 'once');
});

test('a touch that is answered on another page is told there, whatever became of it', async () => {
  const good = open({ there: false, storage: new Map([left(URL_, [['room', 'r1']])]), ask: () => json({ id: 'p_1' }) });
  await settle();
  assert.deepEqual([good.late, good.said], [['p_1'], []], 'the home\'s own page draws its sun again');
  const bad = open({ there: false, storage: new Map([left(URL_, [['room', 'r1']])]), ask: () => json({ not: 'Not saved: Anna set this room to east at 14:12.' }, 409) });
  await settle();
  assert.deepEqual(bad.said, ['Not saved: Anna set this room to east at 14:12.']);
  assert.match(bad.words().join('|'), /1 change on Voorbeeldstraat 12 was refused: Not saved: Anna set this room to east at 14:12\./);
});

test('a touch of somebody who was signed in before never reaches the page of who is here now', async () => {
  const page = open({ storage: new Map([left(URL_, [['room', 'r1']], 'u_other')]), ask: () => new Response('Someone tapped this before you signed in. Nothing was saved.', { status: 409 }) }), g = page.door();
  assert.deepEqual(g.wait(), []);
  await settle();
  assert.deepEqual([page.got, page.said], [[], ['Someone tapped this before you signed in. Nothing was saved.']]);
});

test('a touch of the page of before, left on a phone over the deploy, is kept all the same', async () => {
  const page = open({ there: false, storage: new Map([left('/p/p_1/sides', [['living', '270']], 'u_me', 'sides-p_1')]), ask: () => new Response('', { headers: { 'x-live': '1' } }) });
  await settle();
  assert.deepEqual([page.sent.map((s) => s.url), page.late, page.said], [['/p/p_1/sides'], ['p_1'], []]);
});

/** What went to the site, in order: a touch by its room, an Undo by its number. */
const went = (page: ReturnType<typeof open>) => page.sent.map((s) => (s.body.get('do') === 'undo' ? `undo ${s.body.get('undo')}` : String(s.body.get('room'))));
/** A site that keeps each touch, and answers when it is let. `n`: the number the last one got. */
function slow(more: (body: FormData, n: number) => object = (_b, n) => ({ kept: n })) {
  let n = 100;
  const wait: Array<() => void> = [];
  return { let: async () => { wait.shift()?.(); await settle(); }, ask: (_u: string, body: FormData) => new Promise<Response>((r) => wait.push(() => { n++; r(json({ id: 'p_1', at: n, last: { words: 'kitchen', who: null }, ...more(body, n) })); })) };
}

test('a touch taken back while it is on its way: its Undo goes right behind it, with the number it got, and before what was said since', async () => {
  const site = slow(), page = open({ ask: site.ask }), g = page.door(), a = g.send(URL_, [['do', 'sides'], ['room', 'r1'], ['of', 'p_1@5'], ['at', '9']], 'Voorbeeldstraat 12');
  assert.equal(g.drop(a), false, 'it may be there already');
  const back = g.wait()[0]!.back;
  assert.ok(back, 'and the page knows by which name its Undo will answer');
  g.send(URL_, [['do', 'sides'], ['room', 'r2']], '');
  await site.let(); await site.let(); await site.let();
  assert.deepEqual(went(page), ['r1', 'undo 101', 'r2']);
  assert.deepEqual(['of', 'hunt', 'person', 'tap'].map((k) => page.sent[1]!.body.get(k)), ['p_1@5', 'h_1', 'u_me', back]);
  assert.deepEqual(page.got.map((x) => x.tap === back ? 'undo' : x.body.get('room')), ['undo', 'r2'], 'the page never sees the answer in which it stood');
  assert.deepEqual(g.wait(), []);
});

test('such an Undo outlives the page: the next one sends the touch again under its own name, and the Undo behind it', async () => {
  const page = open({ ask: () => new Promise<Response>(() => {}) }), g = page.door(), a = g.send(URL_, [['do', 'sides'], ['room', 'r1']], '');
  g.drop(a);
  const site = slow(), next = open({ there: false, storage: new Map(page.store), ask: site.ask });
  await site.let(); await site.let();
  assert.deepEqual([went(next), next.sent[0]!.body.get('tap')], [['r1', 'undo 101'], a]);
  assert.deepEqual([[...next.store.keys()].filter((k) => k.startsWith('q:')).length, next.said, next.late], [0, [], ['p_1']], 'nothing is left to send, and the home\'s own page draws its sun again');
});

test('only what cannot have left the phone is forgotten when it is taken back', async () => {
  const lost = () => { throw new TypeError('the answer got lost'); };
  const page = open({ ask: lost }), g = page.door(), a = g.send(URL_, [['room', 'r1']], ''); await settle();
  assert.deepEqual([g.drop(a), g.wait().map((w) => [w.how, !!w.back])], [false, [['going', true]]], 'the site may have it: it is asked again at once, for its number');
  const off = open({ ask: lost }); off.nav.onLine = false; const h = off.door(), b = h.send(URL_, [['room', 'r1']], ''); await settle();
  assert.deepEqual([h.drop(b), h.wait()], [true, []], 'the phone had no net at all');
  const old = open({ storage: new Map([left(URL_, [['room', 'r1']])]), ask: lost }), k = old.door(); await settle();
  assert.deepEqual([k.drop('t_old'), !!k.wait()[0]!.back], [false, true], 'another page made it, and may have sent it');
  const two = open({ ask: lost }), m = two.door(); two.nav.onLine = false; const c = m.send(URL_, [['room', 'r1']], ''); await settle();
  [...two.store.keys()].filter((q) => q.startsWith('q:')).forEach((q) => two.store.delete(q));
  assert.equal(m.drop(c), false, 'another page has taken it over');
});

test('a touch that was not kept, or changed nothing, has nothing to take back, on this page or another', async () => {
  for (const [more, status] of [[{ not: 'Not saved: Ada set this room to east at 14:12.' }, 409], [{ kept: null }, 200]] as const) for (const there of [true, false]) {
    const body: [string, string][] = [['do', 'sides'], ['room', 'r1'], ['at', '9']], first = open({ ask: () => new Promise<Response>(() => {}) }), f = first.door();
    f.drop(f.send(URL_, body, 'Voorbeeldstraat 12'));
    const page = open({ there, storage: new Map(first.store), ask: () => json({ id: 'p_1', at: 50, last: { words: 'terrace', who: null }, ...more }, status) });
    if (there) page.door();
    await settle();
    assert.deepEqual([went(page), page.said, page.words()], [['r1'], [], []], `${status} ${there}`);
    if (there) assert.deepEqual(page.got.map((x) => [x.status, !!x.back]), [[status, true]]);
  }
  const page = open({ ask: () => new Response('A room like this is asked no side', { status: 400 }) }), g = page.door(), a = g.send(URL_, [['room', 'r7']], ''); g.drop(a); await settle();
  assert.deepEqual([went(page), page.got.map((x) => [x.status, !!x.back]), g.wait()], [['r7'], [[400, true]], []]);
});

test('a site of before names no number: the home’s own is taken when it is news, and the last change is the reader’s', async () => {
  for (const [data, sent] of [[{ at: 12, last: { words: 'kitchen', who: null } }, ['r1', 'undo 12']], [{ at: 9, last: { words: 'terrace', who: null } }, ['r1']], [{ at: 12, last: { words: 'terrace', who: 'Ada' } }, ['r1']]] as const) {
    const page = open({ ask: () => json({ id: 'p_1', ...data }) }), g = page.door(); g.drop(g.send(URL_, [['do', 'sides'], ['room', 'r1'], ['at', '9']], '')); await settle(); await settle();
    assert.deepEqual(went(page), sent);
  }
});

test('a touch says how long it has waited at the moment it goes, and which words its own queue made while it did', async () => {
  let net = false, n = 100;
  const page = open({ ask: () => { if (!net) throw new TypeError('no net'); return json({ id: 'p_1', at: ++n, kept: n }); } }), g = page.door();
  for (const room of ['r1', 'r2', 'r3']) g.send(URL_, [['do', 'sides'], ['room', room]], '');
  await new Promise((r) => setTimeout(r, 60)); net = true; page.sent.length = 0; page.back(); await settle(); await settle();
  const ages = page.sent.map((s) => Number(s.body.get('age')));
  assert.ok(ages.length === 3 && ages.every((a) => a >= 55 && a < 5000), ages.join());
  assert.deepEqual(page.sent.map((s) => s.body.get('mine')), [null, '101', '101,102']);
});

test('what another page of the site left behind goes as it was made, with nothing added', async () => {
  const note = left('/p/p_1/note', [['body', 'Mooi licht']], 'u_me', 'v-p_1'), page = open({ there: false, storage: new Map([note]), ask: () => new Response('', { headers: { 'x-live': '1' } }) });
  await settle();
  assert.deepEqual([...page.sent[0]!.body.keys()], ['body', 'tap', 'person', 'hunt']);
});

test('an Undo after an error of the site, or without a net, does not wait for "Try again": both go at once', async () => {
  for (const fail of [() => new Response('x', { status: 500 }), () => { throw new TypeError('no net'); }]) {
    let n = 0;
    const page = open({ ask: () => (++n === 1 ? fail() : json({ id: 'p_1', at: 100 + n, kept: 100 + n })) }), g = page.door(), a = g.send(URL_, [['do', 'sides'], ['room', 'r1']], ''); await settle();
    assert.equal(g.wait().length, 1);
    g.drop(a); await settle(); await settle();
    assert.deepEqual([went(page), g.wait()], [['r1', 'r1', 'undo 102'], []]);
  }
});
