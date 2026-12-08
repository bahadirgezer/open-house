// The way back is a person's, not a browser tab's. TRAIL (lib/html.ts) keeps its steps, each tab's last place and the step
// a tap just left in the tab's sessionStorage, and the Home Screen app's last place in localStorage. It once did so
// whoever the page was drawn for. So after the owner logged out and Mom signed in by code in the
// same tab, her first page could name his last page on its back link ("Health", a page of the owner's alone) and send
// her tab bar to his lists, as his filters had them; and in the app on a shared iPad, Dad's Today opened where Mom
// had left hers.
//
// Here the script itself runs, in a model of a browser tab: its storage, its history and a page as the server draws it
// (its tab bar, main[data-person], its back links). What else TRAIL does is pinned by its source (back-keeps-place.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRAIL } from '../lib/html.ts';
import { browse, session } from '../lib/testdb.ts';
import { DAD, MOM, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER } from '../people.ts';

const ORIGIN = 'https://house.test';

// ---------------------------------------------------------------- a page, as much of the DOM as TRAIL reads

class Txt {
  readonly nodeType = 3;
  parent: El | null = null;
  data: string;
  constructor(data: string) { this.data = data; }
  remove(): void { this.parent?.drop(this); }
}

/** One simple selector: a tag, .classes, #id, [attr], [attr="value"]. The model throws on any other (:scope, :not), so a
 *  TRAIL that comes to ask for one fails here instead of being answered "nothing". */
const SIMPLE = /^([a-z][a-z0-9]*)?((?:[.#][\w-]+|\[[\w-]+(?:=(?:"[^"]*"|[\w-]+))?\])*)$/i;

class El {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly childNodes: Array<El | Txt> = [];
  parent: El | null = null;
  readonly scrollWidth = 0;   // every name fits its link
  readonly clientWidth = 0;
  private readonly attrs = new Map<string, string>();
  constructor(tag: string, attrs: Record<string, string> = {}, ...kids: Array<El | string>) {
    this.tagName = tag.toUpperCase();
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
    this.append(...kids);
  }
  getAttribute(n: string): string | null { return this.attrs.get(n) ?? null; }
  setAttribute(n: string, v: unknown): void { this.attrs.set(n, String(v)); }
  removeAttribute(n: string): void { this.attrs.delete(n); }
  hasAttribute(n: string): boolean { return this.attrs.has(n); }
  get id(): string { return this.getAttribute('id') ?? ''; }
  get href(): string { return new URL(this.getAttribute('href') ?? '', `${ORIGIN}/`).href; }
  get children(): El[] { return this.childNodes.filter((k): k is El => k instanceof El); }
  get dataset(): Record<string, string | undefined> {
    return new Proxy({}, {
      get: (_, k) => this.getAttribute(`data-${String(k)}`) ?? undefined,
      set: (_, k, v) => { this.setAttribute(`data-${String(k)}`, v); return true; },
      deleteProperty: (_, k) => { this.removeAttribute(`data-${String(k)}`); return true; },
    });
  }
  get classList() {
    const has = () => (this.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    return {
      contains: (c: string) => has().includes(c),
      toggle: (c: string, on = !has().includes(c)) => {
        const s = new Set(has());
        if (on) s.add(c); else s.delete(c);
        this.setAttribute('class', [...s].join(' '));
        return on;
      },
    };
  }
  append(...kids: Array<El | Txt | string>): void {
    for (const k of kids) {
      const n = typeof k === 'string' ? new Txt(k) : k;
      n.parent = this;
      this.childNodes.push(n);
    }
  }
  drop(kid: El | Txt): void { this.childNodes.splice(this.childNodes.indexOf(kid), 1); }
  contains(x: El | null): boolean { for (let p = x; p; p = p.parent) if (p === this) return true; return false; }
  getClientRects(): object[] { return [{}]; }   // all of it on screen
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; }
  private one(s: string): boolean {
    const m = SIMPLE.exec(s);
    if (!m) throw new Error(`the model of the page reads no selector like ${s}`);
    if (m[1] && m[1].toUpperCase() !== this.tagName) return false;
    return (m[2]!.match(/[.#][\w-]+|\[[^\]]+\]/g) ?? []).every((p) => {
      if (p[0] === '.') return this.classList.contains(p.slice(1));
      if (p[0] === '#') return this.id === p.slice(1);
      const [, n, v] = /^\[([\w-]+)(?:="?([^"]*)"?)?\]$/.exec(p)!;
      return this.hasAttribute(n!) && (v === undefined || this.getAttribute(n!) === v);
    });
  }
  /** Whether this element is the last of `parts` (simple selectors and the combinators '>' and ' '), read right to left. */
  private ends(parts: string[], i: number): boolean {
    if (!this.one(parts[i]!)) return false;
    if (i === 0) return true;
    if (parts[i - 1] === '>') return !!this.parent && this.parent.ends(parts, i - 2);
    for (let p = this.parent; p; p = p.parent) if (p.ends(parts, i - 1)) return true;
    return false;
  }
  matches(sel: string): boolean {
    return sel.split(',').some((s) => {
      const parts = s.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
      return this.ends(parts, parts.length - 1);
    });
  }
  closest(sel: string): El | null { for (let p: El | null = this; p; p = p.parent) if (p.matches(sel)) return p; return null; }
  querySelectorAll(sel: string): El[] {
    const out: El[] = [];
    const walk = (e: El) => e.children.forEach((c) => { if (c.matches(sel)) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  querySelector(sel: string): El | null { return this.querySelectorAll(sel)[0] ?? null; }
  getElementsByTagName(t: string): El[] { return this.querySelectorAll(t); }
}

/** What a reader reads of an element: its own words, as TRAIL's words() reads a back link. */
const words = (e: El) => e.childNodes.filter((x): x is Txt => x instanceof Txt).map((x) => x.data).join('').trim();

// ---------------------------------------------------------------- the pages, as the server draws them (lib/html.ts page)

const NAV: Array<[string, string]> = [['home', '/'], ['all', '/all?last=1'], ['map', '/all/map?last=1'], ['settings', '/settings']];
const FOOT: Array<[string, string]> = [['guidance', '/guidance'], ['search', '/search'], ['taste', '/taste'], ['judges', '/judges']];
const ADMIN: Array<[string, string]> = [['same', '/same/answers'], ['health', '/health'], ['hunts', '/hunts']];

interface Draw {
  path: string;
  /** Its h1, and the small line in it. */
  title: string; small?: string;
  /** Who it is drawn for (main[data-person]); none on a Not found. */
  person?: string;
  /** The tab it lights (body[data-tab]); none on a Not found. */
  tab?: string;
  /** The rail draws Admin's rows. */
  owner?: boolean;
  /** Its back links, [where, what it says], as the server draws them. */
  backs?: Array<[string, string]>;
  /** Its other links: a row of a list, say. */
  links?: string[];
  /** Where the window stands scrolled as it hides. */
  scrollY?: number;
}

function draw(p: Draw): El {
  const row = ([key, href]: [string, string]) => new El('a', { href, ...(p.tab === key ? { class: 'on', 'aria-current': 'page' } : {}), 'data-tab': key });
  const nav = new El('nav', { class: 'tabs', 'aria-label': 'Sections' }, ...NAV.map(row),
    new El('div', { class: 'foot' }, ...(p.owner ? [...FOOT, ...ADMIN] : FOOT).map(row), new El('a', { href: '/settings' }, 'Settings'),
      new El('form', { method: 'post', action: '/logout' }, new El('button', { class: 'link' }, 'Log out'))));
  const main = new El('main', { class: 'main', ...(p.person ? { 'data-person': p.person } : {}) },
    ...(p.backs ?? []).map(([href, said]) => new El('a', { class: 'back', href }, new El('svg'), said)), new El('h1', {}, p.title, ...(p.small ? [new El('small', {}, p.small)] : [])),
    ...(p.links ?? []).map((href) => new El('a', { href }, href)));
  return new El('html', {}, new El('body', { class: 'nav', ...(p.tab ? { 'data-tab': p.tab } : {}) }, nav, main));
}

// ---------------------------------------------------------------- a browser tab: its storage and history, and TRAIL run on each page

class Store {
  private readonly m = new Map<string, string>();
  get length(): number { return this.m.size; }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
  removeItem(k: string): void { this.m.delete(k); }
}

interface Ev { type: string; target: El | null; defaultPrevented: boolean; preventDefault(): void }
type Listener = (e: Ev) => void;

interface Shown {
  /** Its back links as they read now: [where, what it says]. */
  backs(): Array<[string, string]>;
  /** Where each link of its tab bar goes now, by tab. */
  tabs(): Record<string, string>;
  /** The tabs lit. */
  lit(): string[];
  /** Where the page was scrolled to by its script. */
  scrolled: Array<[number, number]>;
  click(e: El): Ev;
  /** A tap on its link to `href`. */
  follow(href: string): Ev;
  /** A tap on the link of its tab bar to `tab`. */
  tap(tab: string): Ev;
  /** A tap on Log out: SIGN_OUT, which runs first, holds the submit where the browser has push (the app). */
  logOut(push?: boolean): Ev;
  /** The page goes: pagehide. */
  hide(): void;
  doc: El;
}

class Tab {
  readonly session = new Store();
  readonly local = new Store();
  readonly entries: Array<{ url: string; state: unknown }> = [];
  index = -1;
  /** What the page's script asked of history.go and history.back. */
  readonly went: number[] = [];
  readonly app: boolean;
  constructor(app = false) { this.app = app; }

  /** A page loaded in this tab: a new entry of its history. Without the tab bar (the sign-in pages) no trail runs. */
  pass(path: string): void {
    this.entries.splice(this.index + 1);
    this.entries.push({ url: ORIGIN + path, state: null });
    this.index = this.entries.length - 1;
  }

  open(p: Draw): Shown {
    this.pass(p.path);
    return this.show(p);
  }

  /** Back `steps` entries, to a page the server draws again (signed-in pages are no-store): the entry keeps its state. */
  back(steps: number, p: Draw): Shown {
    this.index -= steps;
    assert.equal(new URL(this.entries[this.index]!.url).pathname, new URL(p.path, ORIGIN).pathname, 'Back lands on that page');
    return this.show(p);
  }

  private show(p: Draw): Shown {
    const doc = draw(p), tab = this;
    const nav = doc.querySelector('nav.tabs')!;
    const on = { window: new Map<string, Listener[]>(), document: new Map<string, Listener[]>() };
    const listen = (m: Map<string, Listener[]>) => (type: string, fn: Listener) => { m.set(type, [...(m.get(type) ?? []), fn]); };
    const fire = (type: string, target: El | null, prevented = false): Ev => {
      const e: Ev = { type, target, defaultPrevented: prevented, preventDefault() { e.defaultPrevented = true; } };
      Object.assign(e, { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, persisted: false });
      for (const fn of on.document.get(type) ?? []) fn(e);
      for (const fn of on.window.get(type) ?? []) fn(e);
      return e;
    };
    const url = () => new URL(this.entries[this.index]!.url);
    const location = {
      get href() { return url().href; }, get origin() { return url().origin; }, get protocol() { return url().protocol; },
      get pathname() { return url().pathname; }, get search() { return url().search; }, get hash() { return url().hash; },
    };
    const history = {
      scrollRestoration: 'auto',
      get state() { return tab.entries[tab.index]!.state; },
      get length() { return tab.entries.length; },
      replaceState(s: unknown, _t: string, u?: string) {
        const e = tab.entries[tab.index]!;
        tab.entries[tab.index] = { url: u ? new URL(u, e.url).href : e.url, state: structuredClone(s) };
      },
      pushState(s: unknown, _t: string, u?: string) {
        const at = tab.entries[tab.index]!.url;
        tab.entries.splice(tab.index + 1);
        tab.entries.push({ url: u ? new URL(u, at).href : at, state: structuredClone(s) });
        tab.index++;
      },
      go(n: number) { tab.went.push(n); },
      back() { tab.went.push(-1); },
    };
    const document = {
      title: p.title, body: doc.querySelector('body'), documentElement: doc, cookie: '', visibilityState: 'visible',
      querySelector: (s: string) => doc.querySelector(s), querySelectorAll: (s: string) => doc.querySelectorAll(s),
      getElementById: (id: string) => doc.querySelectorAll('[id]').find((e) => e.id === id) ?? null,
      getElementsByTagName: (t: string) => doc.getElementsByTagName(t),
      addEventListener: listen(on.document),
    };
    const scrolled: Array<[number, number]> = [];
    const globals: Record<string, unknown> = {
      window: { history }, document, history, location, navigator: { standalone: this.app },
      sessionStorage: this.session, localStorage: this.local, addEventListener: listen(on.window),
      matchMedia: (q: string) => ({ matches: this.app && q === '(display-mode: standalone)' }),
      requestAnimationFrame: () => 0, setTimeout: () => 0, clearTimeout: () => undefined,
      scrollTo: (x: number | object, y?: number) => { if (typeof x === 'number') scrolled.push([x, y ?? 0]); },
      scrollX: 0, scrollY: p.scrollY ?? 0, innerHeight: 800, getComputedStyle: () => ({ position: 'static', scrollPaddingLeft: '0' }),
    };
    new Function(...Object.keys(globals), TRAIL)(...Object.values(globals));
    return {
      doc, scrolled,
      backs: () => doc.querySelectorAll('a.back').map((a) => [a.getAttribute('href') ?? '', words(a)]),
      tabs: () => Object.fromEntries(nav.querySelectorAll('a[data-tab]').map((a) => [a.dataset.tab!, a.getAttribute('href') ?? ''])),
      lit: () => nav.querySelectorAll('a[data-tab]').filter((a) => a.classList.contains('on')).map((a) => a.dataset.tab!),
      click: (e) => fire('click', e),
      follow: (href) => fire('click', doc.querySelectorAll('main a[href]').find((a) => a.getAttribute('href') === href) ?? null),
      tap: (key) => fire('click', nav.querySelector(`a[data-tab="${key}"]`)),
      logOut: (push = false) => fire('submit', nav.querySelector('form')!, push),
      hide: () => { fire('pagehide', null); },
    };
  }
}

// ---------------------------------------------------------------- the owner's evening in a tab, then someone else's first page

const MEMBER_TABS = { home: '/', all: '/all?last=1', map: '/all/map?last=1', settings: '/settings', guidance: '/guidance', search: '/search', taste: '/taste', judges: '/judges' };

/** The owner's history in a tab: All homes with his filters, a home from it, then Health; and Log out, from Health. */
function ownersTab(): Tab {
  const tab = new Tab();
  const all = tab.open({ path: '/all?beds=3&max_price=450000', title: 'All homes', person: OWNER, tab: 'all', owner: true, links: ['/p/p_9'] });
  all.follow('/p/p_9');
  all.hide();
  const home = tab.open({ path: '/p/p_9', title: 'Teststraat 9', person: OWNER, tab: 'home', owner: true, backs: [['/#r-p_9', 'Today']] });
  // Back keeps place, within one person's pages: the home's back link goes back to his list, his filters on it.
  assert.deepEqual(home.backs(), [['/all?beds=3&max_price=450000', 'All homes']], 'the owner\'s own way back');
  assert.deepEqual(home.lit(), ['all']);
  home.tap('health');
  home.hide();
  const health = tab.open({ path: '/health', title: 'Health', person: OWNER, tab: 'health', owner: true });
  health.logOut();
  health.hide();
  tab.pass('/login/');   // the sign-in pages: no tab bar, so no trail
  tab.pass('/login/code');
  return tab;
}

test('over a home\'s rooms, whose heading says the home already, the way back to it keeps its own word; a way to another page says that page', () => {
  const rooms = (from: string, title: string) => {
    const tab = new Tab(), first = tab.open({ path: from, title, person: OWNER, tab: 'home', links: ['/p/p_9/rooms'] });
    first.follow('/p/p_9/rooms');
    first.hide();
    return tab.open({ path: '/p/p_9/rooms', title: 'Rooms', small: 'Teststraat 9', person: OWNER, tab: 'home', backs: [['/p/p_9#sun', 'Home']] }).backs();
  };
  assert.deepEqual(rooms('/p/p_9', 'Teststraat 9'), [['/p/p_9', 'Home']]);
  assert.deepEqual(rooms('/all', 'All homes'), [['/all', 'All homes']]);
});

test('after the owner logs out, Mom\'s first page in that tab names nothing of his: its back link, its tab bar and the tab it lights are hers', () => {
  const tab = ownersTab();
  // From a push: login?next=/p/p_1, then the home. The server draws its back link to Today.
  const first = tab.open({ path: '/p/p_1', title: 'Teststraat 1', person: MOM, tab: 'home', backs: [['/#r-p_1', 'Today']] });
  assert.deepEqual(first.backs(), [['/#r-p_1', 'Today']], 'her back link, not "Health" or his address');
  assert.deepEqual(first.tabs(), MEMBER_TABS, 'her tab bar goes where the server sends it, not to his lists');
  assert.deepEqual(first.lit(), ['home'], 'and lights the tab the server lit');
  const back = first.click(first.doc.querySelector('a.back')!);
  assert.equal(back.defaultPrevented, false, 'a tap on Today follows its link');
  assert.deepEqual(tab.went, [], 'and never goes back through history to his pages');
});

test('a Not found shown to Mom in that tab names nothing of the owner\'s either: it names no reader, so it reads no one\'s trail', () => {
  const tab = ownersTab();
  // Health is the owner's alone: to Mom the site answers Not found, which draws the tab bar for no one in particular.
  const none = tab.open({ path: '/health', title: 'Not found' });
  assert.deepEqual(none.tabs(), MEMBER_TABS, 'its tab bar goes where the server sends it');
  assert.deepEqual(none.lit(), []);
});

test('in the Home Screen app, Dad\'s Today opens at its top, not where Mom left hers on the shared iPad', () => {
  const tab = new Tab(true);
  const today = tab.open({ path: '/', title: 'Today', person: MOM, tab: 'home', scrollY: 1200 });
  today.hide();   // she puts the app away, or leaves Today
  const again = tab.open({ path: '/', title: 'Today', person: MOM, tab: 'home', scrollY: 1200 });
  again.logOut(true);   // the app has push: SIGN_OUT holds the submit while it turns this device's pushes off
  again.hide();
  tab.pass('/login/');
  const dads = tab.open({ path: '/', title: 'Today', person: DAD, tab: 'home' });
  assert.deepEqual(dads.scrolled, [], 'nothing of hers is put back on his page');
  dads.logOut(true);
  dads.hide();
  tab.pass('/login/');
  // Her place stays hers, and Dad's pages do not write over it: when she signs in again, her Today opens where she left it.
  const hers = tab.open({ path: '/', title: 'Today', person: MOM, tab: 'home' });
  assert.deepEqual(hers.scrolled, [[0, 1200]], 'hers is still hers');
});

test('Back from Mom\'s first page into the owner\'s pages, drawn again for her, puts back nothing of his place', () => {
  const tab = new Tab();
  const settings = tab.open({ path: '/settings', title: 'Settings', person: OWNER, tab: 'settings', owner: true, scrollY: 900 });
  settings.logOut(true);
  settings.hide();
  tab.pass('/login/');
  tab.open({ path: '/', title: 'Today', person: MOM, tab: 'home' });
  // Two steps back, past the sign-in page: the entry his Settings stood at, its history.state his step's.
  const hers = tab.back(2, { path: '/settings', title: 'Settings', person: MOM, tab: 'settings' });
  assert.deepEqual(hers.scrolled, [], 'his place on Settings is not put back on hers');
  assert.deepEqual(hers.backs(), []);
});

// ---------------------------------------------------------------- what the model rests on: every page names its reader

test('every page of the site with the tab bar names its reader on main, which keys its trail; a Not found names none', async () => {
  const { env } = await twoHunts();
  const get = async (person: string, path: string) => browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  for (const [person, paths] of [[OWNER, ['/', '/all', '/all/map', '/settings', '/guidance', '/p/p_1', '/health', '/hunts']], [MOM, ['/', '/all', '/all/map', '/settings', '/p/p_1']]] as const) {
    for (const path of paths) {
      const res = await get(person, path), html = await res.text();
      assert.equal(res.status, 200, `${path}, as ${person}`);
      assert.match(html, /<nav class="tabs"/, path);
      assert.match(html, new RegExp(`<main class="main"[^>]* data-person="${person}"`), `${path}, as ${person}`);
    }
  }
  const none = await get(MOM, '/health');
  assert.equal(none.status, 404, 'Health is the owner\'s alone');
  const html = await none.text();
  assert.match(html, /<nav class="tabs"/, 'a Not found has the tab bar');
  assert.doesNotMatch(html, /<main[^>]* data-person=/, 'and names no reader');
});
