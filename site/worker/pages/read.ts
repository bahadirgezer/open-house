// What he has read, as the pages draw it, as a mail app does: the dot in a row's
// leading gutter, the reason its facts line starts with, Today's Unread heading with Mark all read,
// a home's Mark as unread, and the count on Today's tab. store.ts unreadMarks works out what he
// has read. Each part is drawn by one function, for the page and for the answer to a tap alike,
// and carries its id and data-part: his page's script puts it in place (lib/html.ts LIVE), and a
// swipe on a row posts its mark through the same machinery (lib/html.ts SWIPE).

import type { Env } from '../env.ts';
import { backTo, hereOf, tagOf, type Who } from '../people.ts';
import { called, forName, NOBODY, thumbWord, type Crew } from '../crew.ts';
import { clock, esc, euro, fragment, huntAttr, huntField, label, seeOther, sinceDay, STATUS_LABEL, tabCount, text } from '../lib/html.ts';
import { isUnread, markAllRead, tapSeen, unreadMarks, unreadOf, type Marks, type Unread } from '../store.ts';

/** News that someone else overruled the reader: their answer changed, or taken back. */
const OVERRULED = new Set(['changed', 'taken']);

/** Why a row is unread, in the words its facts line starts with, and the colour they are said in.
 *  Someone else's answer in place of the reader's (`me`), or the reader's taken back, is a sentence
 *  that names who, as the hunt's crew calls them: a row says it on a line of its own (rowSaid), never
 *  in its facts line, which is cut. */
export function reasonOf(u: Pick<Unread, 'what' | 'old' | 'new' | 'by'>, crew: Crew, me: string): { words: string; cls: string } {
  const said = (v: string | null) => `“${thumbWord(v === '1' ? 1 : -1, crew)}”`;
  switch (u.what) {
    case 'changed': return { words: `${called(crew, u.by, me)} changed your answer to ${said(u.new)}. You had said ${said(u.old)}.`, cls: 'u-over' };
    case 'taken': return { words: `${called(crew, u.by, me)} took back your ${said(u.old)}.`, cls: 'u-over' };
    case 'opportunity': return { words: 'New opportunity', cls: 'u-opp' };
    case 'price': case 'ad_price': {
      const n = (v: string | null) => { const x = Number(v); return v !== null && v !== '' && Number.isFinite(x) && x > 0 ? x : null; };
      const [was, is] = [n(u.old), n(u.new)];
      return { words: `${u.what === 'price' ? 'Price' : 'One of its ads is'} down${was !== null && is !== null && is < was ? ` ${euro(was - is)}` : ''}`, cls: 'u-price' };
    }
    case 'status':
      if (u.new === 'under_option') return { words: 'Under option', cls: 'u-opt' };
      if (u.new === 'for_sale') return { words: 'For sale again', cls: 'u-price' };
      if (u.new === 'sold' || u.new === 'gone') return { words: 'Sold', cls: 'u-gone' };
      return { words: `Now ${label(STATUS_LABEL, u.new).toLowerCase()}`, cls: 'u-opt' };
    case 'gone': return { words: 'Sold or withdrawn', cls: 'u-gone' };
    case 'relisted': return { words: 'Back on the market', cls: 'u-price' };
    // Of one ad, while another offers the home: the home stands as it did (store.ts ASIDE).
    case 'ad_back': return { words: 'One of its ads is back', cls: 'u-price' };
    case 'ad_option': return { words: 'Still under option: another of its ads says so', cls: 'u-opt' };
    case 'ad_for_sale': return { words: 'One of its ads is for sale again', cls: 'u-mark' };
    case 'ad_gone': return { words: 'One of its ads is gone', cls: 'u-mark' };
    case 'ad_sold': return { words: 'One of its ads says sold', cls: 'u-opt' };
    default: return { words: 'Marked unread', cls: 'u-mark' };
  }
}

/** The line under a home's facts on its page, when this look read it or it is still unread: what
 *  the news was, and since when. HTML. */
export function newsLine(u: Unread | null | undefined, now: number, crew: Crew, me: string): string {
  if (!u) return '';
  const r = reasonOf(u, crew, me);
  const day = sinceDay(u.at, now);
  const when = u.what === 'opportunity' ? `, pushed ${day === 'today' ? `at ${clock(u.at)}` : day === 'yesterday' ? 'yesterday' : `on ${day}`}`
    : u.what === 'status' ? ` since ${day === 'today' ? clock(u.at) : day}` : '';
  return `<p class="news ${r.cls}">${esc(r.words + when)}</p>`;
}

/** The news a home's page says: while it is unread, or when the look drawing the page is the one
 *  that read it (an open at `now`). */
export function newsOf(marks: Marks, id: string, now: number): Unread | null {
  const u = marks.rows.find((r) => r.id === id);
  if (!u) return null;
  return isUnread(u) || (u.became !== null && Math.floor(u.became / 2) === now) ? u : null;
}

/** Whether a request is the person's own look at what it shows, which reads it: a GET, not a HEAD,
 *  and not a link followed from another site (Sec-Fetch-Site: cross-site). The session cookie goes
 *  with such a link (SameSite=Lax), so another site could otherwise read a home for them; it shows
 *  them the home, and reads nothing. A push, a link from an app or a typed address is 'none'. */
export const looks = (request: Request): boolean => request.method === 'GET' && request.headers.get('sec-fetch-site') !== 'cross-site';

/** The dot of a home's row, in its leading gutter. `tag`: its hunt, for someone in two or more. */
export function rowMark(id: string, unread: boolean, tag?: string): string {
  return `<span class="rm" id="rm-${esc(id)}" data-part data-home="${esc(id)}"${huntAttr(tag)}>${unread ? '<i class="udot" role="img" aria-label="Unread"></i>' : ''}</span>`;
}

/** The reason a row's facts line starts with: there while the home has news since the line; the
 *  page's styles show it while the home is unread, and in Today's Unread, greyed, once it is read.
 *  None for an overrule, which the row says in a sentence of its own (rowSaid). */
export function rowWhy(id: string, u: Pick<Unread, 'what' | 'old' | 'new'> | null | undefined, tag?: string): string {
  const r = u && !OVERRULED.has(u.what) ? reasonOf({ ...u, by: null }, NOBODY, '') : null;
  return `<b class="ureason${r ? ` ${r.cls}` : ''}" id="ur-${esc(id)}" data-part data-home="${esc(id)}"${huntAttr(tag)}>${r ? esc(r.words) : ''}</b>`;
}

/** The sentence a row says of someone else's answer in place of the reader's, or the reader's taken
 *  back: on a line of its own, at body size, wrapping, never cut. The page's
 *  styles show it as they show the reason (rowWhy): while the home is unread, and in Today's Unread,
 *  greyed, once it is read. Empty for any other news. */
export function rowSaid(u: Pick<Unread, 'what' | 'old' | 'new' | 'by'> | null | undefined, crew: Crew, me: string): string {
  return u && OVERRULED.has(u.what) ? `<span class="uline">${esc(reasonOf(u, crew, me).words)}</span>` : '';
}

/** A home's Mark as unread, or Mark as read while it is unread, at the top of its page. `back`:
 *  where his post returns to, as the page's other forms say it; `home`, as theirs, the home the
 *  page was drawn for (pages/property.ts postProperty); `hunt`, the hunt it was drawn for, and
 *  `tag`, that hunt again for someone in two or more. */
export function readBar(id: string, unread: boolean, back: string, hunt = '', tag?: string, forName?: string): string {
  const words = unread ? 'Mark as read' : 'Mark as unread';
  // For someone in two or more hunts it writes to one of them, and its name says which.
  return `<span class="acts" id="rd-${esc(id)}" data-part data-home="${esc(id)}"${huntAttr(tag)}><form method="post" action="/p/${esc(encodeURIComponent(id))}/read" data-live>`
    + `<input type="hidden" name="to" value="${unread ? 'read' : 'unread'}"><input type="hidden" name="back" value="${esc(back)}"><input type="hidden" name="home" value="${esc(id)}">`
    + `<button class="link hit"${forName ? ` aria-label="${esc(`${words}, for ${forName}`)}"` : ''}>${words}</button>${huntField(hunt)}</form></span>`;
}

/** Today's Unread heading: how many, and Mark all read while any is. `drawn`: the moment the page
 *  was drawn, which is what Mark all read reads up to (his page's script sends the moment its list
 *  was drawn, when the heading was drawn again since). */
export function unreadHead(n: number, drawn: number, hunt = '', tag?: string): string {
  return `<div class="sect" id="unread-head" data-part${huntAttr(tag)}><h2>Unread${n ? `<span class="cnt">${n}</span>` : ''}</h2>${n
    ? `<form method="post" action="/read-all" data-live data-through><input type="hidden" name="through" value="${drawn}"><input type="hidden" name="back" value="/">`
      + `<button class="link hit">Mark all read</button>${huntField(hunt)}</form>` : ''}</div>`;
}

/** What a change to what he has read redraws: the count on Today's tab, Today's Unread heading,
 *  and of each home named, its row's dot and reason, and with `back` its page's Mark as unread.
 *  The count is the hunt's, and says so for someone in two or more hunts (`tag`): a page whose rail
 *  counts another hunt, as a home's panel for another hunt's does, leaves it.
 *  `forName`: whom Mark as unread writes for, for someone in two or more hunts (crew.ts forName). */
export function readParts(marks: Marks, now: number, homes: Array<{ id: string; back?: string }>, hunt = '', tag?: string, o: { forName?: string } = {}): string {
  const unread = unreadOf(marks, now);
  const un = new Set(unread.map((u) => u.id));
  const of = new Map(marks.rows.map((u) => [u.id, u]));
  return [tabCount(unread.length, tag), unreadHead(unread.length, now, hunt, tag), ...homes.flatMap(({ id, back }) => [
    rowMark(id, un.has(id), tag), rowWhy(id, of.get(id), tag), ...(back === undefined ? [] : [readBar(id, un.has(id), back, hunt, tag, o.forName)]),
  ])].join('\n');
}

/** A tap's id, made on his device: a plain token. */
const TAP = /^[A-Za-z0-9_-]{8,64}$/;
/** A list he may return to: Today or All homes, with its filters. */
const LIST = /^\/(all)?(\?[A-Za-z0-9_=&%.+-]*)?$/;

/** His Mark all read, on Today's Unread heading: everything stored up to the moment the page was
 *  drawn (`through`), never later than now. Sent by his page's script (x-live), the answer is the
 *  parts it changed: every dot it took away, the count, the heading. A tap kept before is not kept
 *  again, and is answered as saved. */
export async function postReadAll(request: Request, env: Env, who: Who, now: number): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  // Read is what this hunt has read: the one its page was drawn for, and only one the person is in.
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const through = field('through');
  if (!/^\d{1,15}$/.test(through)) return text('through must be the moment the page was drawn', 400);
  const raw = field('back');
  const back = LIST.test(raw) ? raw : '/';
  const before = tap && (await tapSeen(env, tap)) ? null : await unreadMarks(env, here, now);
  if (before) {
    try {
      await markAllRead(env, here, Math.min(Number(through), now), now, back.split('?')[0]!, { tap });
    } catch (err) {
      if (!(tap && (await tapSeen(env, tap)))) throw err;   // the same tap, sent twice at once: kept once
    }
  }
  if (request.headers.get('x-live') !== '1') return seeOther(backTo(who, back, here.hunt));
  const after = await unreadMarks(env, here, now);
  const ids = new Set([...(before ? unreadOf(before, now) : []).map((u) => u.id), ...after.rows.map((u) => u.id)]);
  const list = back.split('?')[0]!;
  return fragment(readParts(after, now, [...ids].map((id) => ({ id, back: `${list}?p=${encodeURIComponent(id)}` })), here.hunt, tagOf(who, here.hunt),
    { forName: who.hunts.length > 1 ? forName(who, here.hunt) : undefined }));
}
