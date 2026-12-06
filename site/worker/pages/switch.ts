// The switch, and whose homes. For someone in two or more house hunts every page of a hunt says whose homes it shows
// (its h1's second line, and its title's end), and Today, All homes, the Map and Settings carry the one
// switch, with the other hunt's unread; on a computer the rail carries it, on every page. The switch saves
// the hunt last chosen (people.last_hunt), sets this browser's choice (the cookie, shown.ts), and opens
// the page it came from on that hunt, saying once where it switched. Someone in one hunt sees none of it.

import type { Env } from '../env.ts';
import { PLAIN } from '../lib/app.ts';
import { CHEVRON_LEFT, CHEVRON_RIGHT, esc, noSuchPage, page, text } from '../lib/html.ts';
import { crewsOf, forName, homesOf, isYours, possessive, several, shortName, whose, whoseLine, type Crew } from '../crew.ts';
import { shownOf, type Who } from '../people.ts';
import { huntCookie } from '../shown.ts';
import { huntsMarks, unreadCount, type Marks } from '../store.ts';
import { railState } from './settings.ts';

/** Where a switch was made, as the script tells it, and what the page after it says.
 *  Without script, or with anything else, every tab of the browser follows its one cookie. */
const SAID: Record<string, string> = {
  ios: 'Switched in this app. Safari and your laptop keep their own.',
  android: 'Switched on this phone. Your laptop keeps its own.',
  tab: 'Switched in this tab. Your other tabs keep theirs.',
};
const BROWSER = 'Switched in this browser.';

/** Each hunt's unread (store.ts unreadCount), from every hunt's marks as the page read them. */
export const countsOf = (marks: Map<string, Marks>, now: number): Map<string, number> =>
  new Map([...marks].map(([hunt, m]) => [hunt, unreadCount(m, now)]));

/** The short name that ends a page's title, "Today · Mom & Dad", for two or more hunts. */
export const huntName = (who: Who, hunt: string): string | undefined => (who.hunts.length > 1 ? shortName(who, hunt) : undefined);

/** A title as it ends for two or more hunts, where the page's script sets it (a home opened in place). */
export const titled = (who: Who, hunt: string, title: string): string => { const n = huntName(who, hunt); return n ? `${title} · ${n}` : title; };

/** "Your homes", or "Mom & Dad’s homes". */
const homesWords = (who: Who, hunt: string): string => { const w = homesOf(who, hunt); return w.charAt(0).toUpperCase() + w.slice(1); };

/** The h1's second line, read with it: "Today, your homes". Nothing for someone in one hunt. */
export function huntLine(who: Who, hunt: string): string {
  return who.hunts.length > 1 ? `<span class="vh">,</span> <span class="whose">${esc(homesWords(who, hunt))}</span>` : '';
}

/** A list's name for its landmark: "Today, your homes" for two or more hunts, as its h1 reads. */
export const listLabel = (who: Who, hunt: string, title: string): string => (who.hunts.length > 1 ? `${title}, ${homesOf(who, hunt)}` : title);

/** Whose a list's sections are: "your", or "Mom & Dad’s" for two or more hunts when the
 *  hunt isn't theirs. Someone in one hunt reads "your". */
export const yourOr = (who: Who, hunt: string): string => (who.hunts.length > 1 && !isYours(who, hunt) ? possessive(shortName(who, hunt)) : 'your');

/** Whose a hunt's own pages speak for (crew.ts whose), for everyone: "your", or "Mom & Dad’s". */
export function whoseOf(who: Who, hunt: string): { whose: string; name: string } {
  const name = who.hunts.find((m) => m.hunt === hunt)?.name ?? '';
  return { whose: whose(who, { hunt, name, mates: [] }), name };
}

/** "What you want", "What Mom & Dad want", "What Lena wants": a name that joins several people takes "want". */
export function wantWords(who: Who, hunt: string): string {
  const { whose: w, name } = whoseOf(who, hunt);
  return w === 'your' ? 'What you want' : `What ${name} ${several(name) ? 'want' : 'wants'}`;
}

/** The notice after a switch, right after the h1, when the address says `switched`:
 *  what it switched, in words true for the device. A reload says nothing (the script takes it out of the
 *  address). For two or more hunts only. */
export function switchedNotice(who: Who, url: URL | null): string {
  const where = who.hunts.length > 1 ? url?.searchParams.get('switched') ?? null : null;
  return where === null ? '' : `<p class="switched">${esc(Object.hasOwn(SAID, where) ? SAID[where]! : BROWSER)}</p>`;
}

/** A count as drawn: 99+ past 99. */
const many = (n: number): string => (n > 99 ? '99+' : String(n));

/** A switch toward `hunt`, in words: what its button says ("Switch to Mom & Dad", "Switch to yours"),
 *  the hunt's short name, and its name for a screen reader, its own words first (WCAG 2.5.3): "Switch to
 *  Mom & Dad’s homes, 2 unread", "Switch to yours, 2 unread"; at 0, no number and no "unread". */
function toward(who: Who, hunt: string, n: number): { said: string; name: string; label: string; whom: string } {
  const yours = isYours(who, hunt);
  const name = shortName(who, hunt);
  const said = yours ? 'Switch to yours' : `Switch to ${name}`;
  // `whom`: whom a page of that hunt is for, "you" or "Mom & Dad" (crew.ts forName), which the one check's "See
  // this home for …" says (lib/html.ts ASK_SWITCH, from the switch TABS keeps).
  return { said, name, label: `${yours ? said : `Switch to ${possessive(name)} homes`}${n ? `, ${many(n)} unread` : ''}`, whom: forName(who, hunt) };
}

/** The one switch. For two hunts, a button that names where it goes, with that hunt's unread.
 *  For three or more, a link to the switch page, "Switch house hunt", with the other hunts'
 *  unread added up, which switches nothing itself. `page`: the page it is on, which a switch opens again
 *  on the hunt it chose. */
export function switchTo(who: Who, page: string, counts: Map<string, number>): string {
  const shown = shownOf(who);
  if (who.hunts.length > 2) {
    const n = who.hunts.reduce((sum, m) => sum + (m.hunt === shown ? 0 : counts.get(m.hunt) ?? 0), 0);
    return `<p class="switch"><a href="/switch?back=${esc(encodeURIComponent(page))}" aria-label="Switch house hunt${n ? `, ${many(n)} unread in your other house hunts` : ''}">Switch house hunt${
      n ? ` <span class="cnt" aria-hidden="true">${many(n)}</span>` : ''}</a></p>`;
  }
  if (who.hunts.length !== 2) return '';
  const to = who.hunts.find((m) => m.hunt !== shown)!.hunt;
  const n = counts.get(to) ?? 0;
  const { said, name, label, whom } = toward(who, to, n);
  return `<form method="post" action="/switch" class="switch" data-said="${esc(said)}" data-name="${esc(name)}" data-for="${esc(whom)}"><input type="hidden" name="hunt" value="${esc(to)}"><input type="hidden" name="back" value="${esc(page)}">
<button aria-label="${esc(label)}">${esc(said)}${n ? ` <span class="cnt" aria-hidden="true">${many(n)}</span>` : ''}</button></form>`;
}

/** Every hunt of theirs as a row, in the order of their hunts (who.hunts: the one for them
 *  first, then by when they joined), which nothing moves. The one shown is text, read "Yours, Showing
 *  now. For you. Just you."; each other is one form whose button is the whole row: the short name, its
 *  whose line, and its unread (none at 0) before the chevron, named "Switch to Lena’s homes, 3 unread.
 *  You help. Lena and you." A list said to be one (Safari drops its role under list-style: none).
 *  `back`: the page each row opens again on its hunt. `chevron`: the page's rows have one, the rail's none. */
export function switchRows(who: Who, crews: Map<string, Crew>, counts: Map<string, number>, back: string, chevron: boolean): string {
  const shown = shownOf(who);
  return `<ul class="group hunts" role="list">${who.hunts.map(({ hunt }) => {
    const line = whoseLine(who, crews.get(hunt) ?? { hunt, name: '', mates: [] });
    if (hunt === shown) {
      return `<li class="on"><div class="item static"><span class="txt"><b>${esc(shortName(who, hunt))}</b><span class="vh">, Showing now.</span><small>${esc(line)}</small></span>`
        + `<span class="now" aria-hidden="true">Showing now</span></div></li>`;
    }
    const n = counts.get(hunt) ?? 0;
    const { said, name, label, whom } = toward(who, hunt, n);
    return `<li><form method="post" action="/switch" data-said="${esc(said)}" data-name="${esc(name)}" data-for="${esc(whom)}"><input type="hidden" name="hunt" value="${esc(hunt)}"><input type="hidden" name="back" value="${esc(back)}">`
      + `<button class="item" aria-label="${esc(`${label}. ${line}`)}"><span class="txt">${esc(name)}<small>${esc(line)}</small></span>${n ? `<span class="cnt" aria-hidden="true">${many(n)}</span>` : ''}${chevron ? CHEVRON_RIGHT : ''}</button></form></li>`;
  }).join('')}</ul>`;
}

/** The address of the request, for what a page draws from it alone (the notice, the switch's way back). */
const addressOf = (who: Who): URL | null => (who.address ? new URL(who.address, 'https://house.invalid') : null);

/** Words an address carries for one page only: the notice's, a refusal's and a want's. */
const ONCE = ['said', 'want', 'switched'] as const;

/** The page a switch opens again: the request's address without its hint, which switchBack sets, and
 *  without what it said once. A hint naming a hunt that isn't theirs is never drawn back into the page. */
function backOf(who: Who): string {
  const u = addressOf(who);
  if (!u) return '/';
  const q = new URLSearchParams(u.search);
  for (const k of ['c', ...ONCE]) q.delete(k);
  const rest = q.toString();
  return rest ? `${u.pathname}?${rest}` : u.pathname;
}

/** The head of a list, or of Settings: the h1 with whose homes, then the notice after a switch, then
 *  the switch, in the order they are read, wrapped by the stylesheet (no CSS `order`). The h1 takes
 *  focus after a switch (tabindex, and lib/html.ts's script). One hunt: the title alone. */
export function huntHead(who: Who, title: string, counts: Map<string, number>, hunt = shownOf(who), card = ''): string {
  const notice = switchedNotice(who, addressOf(who));
  // `card`: a rename to tell of (pages/hunt-settings.ts renamedCard), after the notice, before the switch.
  return `<header class="head${who.hunts.length > 1 ? ' hunted' : ''}"><h1${notice ? ' tabindex="-1"' : ''}>${esc(title)}${huntLine(who, hunt)}</h1>${notice}${card}${
    switchTo(who, backOf(who), counts)}</header>`;
}

/** The rail's top on a computer, on every page. Two hunts: whose homes the lists show, and
 *  the same switch. Three or more: "Your house hunts" and the switch page's rows
 *  without their chevrons, each other row a switch for this tab in one click, in the button's place. */
export function railTop(who: Who, counts: Map<string, number>, crews: Map<string, Crew> = new Map()): string | undefined {
  if (who.hunts.length > 2) return `<div class="rh"><p>Your house hunts</p>${switchRows(who, crews, counts, backOf(who), false)}</div>`;
  return who.hunts.length > 1 ? `<div class="rh"><p>${esc(homesWords(who, shownOf(who)))}</p>${switchTo(who, backOf(who), counts)}</div>` : undefined;
}

/** The pages a switch opens again: Today, All homes, the Map and Settings, each by its
 *  name for the switch page's back link; and a home's own page. Not the parts a list fetches in place,
 *  nor the switch page itself, which listPage (shown.ts) names for their hints. */
const PAGES: Record<string, string> = { '/': 'Today', '/all': 'All homes', '/all/map': 'Map', '/settings': 'Settings' };

/** A home's own page, as the switch opens it again: `/p/<id>`. */
const HOME = /^\/p\/[A-Za-z0-9_-]{1,64}$/;

/** Where a switch opens: the page it came from, a list or a home of theirs, on that hunt;
 *  else Today. The address is built again from its path and its query, never passed on: `c` set (never
 *  added beside another, as `get` reads the first), and the notice's, a refusal's and a want's words
 *  taken out. */
export function switchBack(raw: string, hunt: string): string {
  const today = `/?c=${encodeURIComponent(hunt)}`;
  if (!PLAIN.test(raw)) return today;
  let u: URL;
  try { u = new URL(raw, 'https://house.invalid'); } catch { return today; }
  if (u.origin !== 'https://house.invalid' || !(Object.hasOwn(PAGES, u.pathname) || HOME.test(u.pathname))) return today;
  const q = new URLSearchParams(u.search);
  for (const k of ONCE) q.delete(k);
  q.set('c', hunt);
  return `${u.pathname}?${q}`;
}

/** GET /switch: "Switch house hunt", a back link that switches nothing
 *  and opens the page it came from (switchBack, on the hunt shown), named for that page, and every hunt
 *  as a row. For someone in two hunts it draws the same, reached by its address alone; one hunt has
 *  none. What it reads: every hunt's marks (kept), their crews in one statement, and the rail. A list
 *  (main[data-list]), so it follows the tab's hunt as Settings does: shown again from history after a
 *  switch, it is drawn again for the tab's hunt before it takes a tap. */
export async function renderSwitch(env: Env, who: Who, url: URL, now: number): Promise<Response> {
  if (who.hunts.length < 2) return noSuchPage();
  const shown = shownOf(who);
  const to = switchBack(url.searchParams.get('back') ?? '', shown);
  const there = new URL(to, 'https://house.invalid');
  const words = PAGES[there.pathname] ?? 'Back';
  // The page each row opens again: where the back link goes, without its hint, which a switch sets.
  there.searchParams.delete('c');
  const back = `${there.pathname}${there.search}`;
  const everyHunt = huntsMarks(env, who, now);
  const crews = crewsOf(env, who.hunts.map((m) => m.hunt));
  const rail = await railState(env, who, now, { marks: everyHunt, crews });
  const body = `<div class="page"><a class="back" href="${esc(to)}">${CHEVRON_LEFT}${esc(words)}</a><h1 class="title">Switch house hunt</h1></div>
${switchRows(who, await crews, countsOf(await everyHunt, now), back, true)}`;
  return page('Switch house hunt', body, 200, true, { rail, list: true });
}

/** POST /switch: the hunt to show, from the reader's own hunts, never from the posted
 *  string; the page it came from (`back`); and where it was made (`where`, from the script). A
 *  hunt that isn't theirs is refused with hereOf's words, the same whether it exists or not, and nothing
 *  is written. Someone in one hunt has no switch. */
export async function postSwitch(request: Request, env: Env, who: Who, _now: number): Promise<Response> {
  if (who.hunts.length < 2) return noSuchPage();
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const named = form.get('hunt');
  const m = typeof named === 'string' ? who.hunts.find((h) => h.hunt === named) : undefined;
  if (!m) return text('This house hunt isn\'t yours.', 403);
  await env.DB.prepare(`UPDATE people SET last_hunt = ?1 WHERE id = ?2`).bind(m.hunt, who.person.id).run();
  const back = form.get('back');
  const where = form.get('where');
  const said = typeof where === 'string' && Object.hasOwn(SAID, where) ? where : 'browser';
  return new Response(null, { status: 303, headers: { location: `${switchBack(typeof back === 'string' ? back : '', m.hunt)}&switched=${said}`, 'set-cookie': huntCookie(m.hunt) } });
}
