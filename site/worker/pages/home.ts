// Today: the home screen. The title, then one quiet line that says
// when the sources were last read and names any that is not fine, then the strip on how the judges
// do (pages/judges.ts), one link to its page. Then three sections: Unread
// (with Mail's dot), the homes with news he has not read, newest first, with
// how many and Mark all read; his shortlist, with Compare; then the rest of his list. What waits
// for him (Same home?, teaching it his taste, a suggested change) sits before the rest. No
// filters: those are All homes'. A home he reads on Today keeps its place in Unread, without its
// dot, while he is on Today (store.ts STAYS), so the way back lands on the row he left. A row of
// several homes at one address (lib/fold.ts) is in Unread when any of them has news, and is
// unread while any of them is; opening it opens its address, which reads them all.

import type { Env } from '../env.ts';
import { hinted, huntsOf, pageHere, pageHunt, placesOf, searchOf, tagOf, type Who } from '../people.ts';
import { rideLimit } from '../lib/places.ts';
import { called, crewOf, crewsOf, type Crew } from '../crew.ts';
import { ALL, forPlaces, HOME, query, type Filters } from '../lib/filters.ts';
import { ago, clock, esc, fragment, HOME_LABEL, notFound, page, sinceDay, SOURCE_LABEL, streetLine, text } from '../lib/html.ts';
import { lastSevenDays, runsWeek } from '../lib/draw.ts';
import { sourceReport } from '../push.ts';
import {
  homeFacts, keptOnToday, lastCollect, runsByDay, latestReaction, listsOf, propertyView, rowsOf, takenOff, huntsMarks, unreadOf, type Card, type HomeFacts, type ListQuery,
} from '../store.ts';

// As many homes as the list shows before "more in All homes".
const SHOWN = 90;
import { filtersOf, foldHref, markKey, readOf, row } from './list.ts';
import { extrasFor, propertyBody } from './property.ts';
import { newsOf, readParts, unreadHead } from './read.ts';
import { CALIBRATE_TARGET, railState, RUNS_NOT_FINE, type Report } from './settings.ts';
import { countsOf, huntHead, huntName, listLabel, titled, whoseOf, yourOr } from './switch.ts';
import { sameRow } from './same.ts';
import { agreement, alerts, floorFor } from '../judges.ts';
import { judgesStrip } from './judges.ts';
import { welcomeCard } from './welcome.ts';
import { toldCard } from './told.ts';
import { renamedCard } from './hunt-settings.ts';

const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const name = (source: string) => SOURCE_LABEL[source] ?? source;

/** The sources in one quiet line: when a run last read them (a run that only judged is no
 *  check), and any that is not fine, by name, with the way to Health for the owner, whose alone it
 *  is (index.ts). HTML. */
function sourcesLine(report: Report, now: number, owner: boolean): string {
  const checked = report.checked === null ? 'No source has been read yet.' : `Checked ${ago(report.checked, now)}.`;
  const troubled = report.sources.filter((s) => s.problem);
  if (!troubled.length && report.runsFaulty) {
    return `<i class="warn" aria-hidden="true"></i>${esc(`${RUNS_NOT_FINE}. ${checked}`)}${owner ? ' <a class="hit" href="/health">Details</a>' : ''}`;
  }
  if (!troubled.length) {
    const n = report.sources.length;
    return esc(`${checked}${report.checked !== null && n ? ` All ${n} source${n === 1 ? '' : 's'} fine.` : ''}`);
  }
  // A source's name comes from the run: text, like everything else it sends.
  const who = and(troubled.map((s) => name(s.source)));
  const since = troubled.length === 1 ? troubled[0]!.last_ok : null;
  const what = troubled.length > 1 ? `${who} need a look.`
    : troubled[0]!.outcome !== 'ok' ? (since ? `${who} hasn’t worked since ${sinceDay(since, now)}.` : `${who} hasn’t worked yet.`)
      : `${who} needs a look.`;
  return `<i class="warn" aria-hidden="true"></i>${esc(`${what} ${checked}`)}${owner ? ' <a class="hit" href="/health">Details</a>' : ''}`;
}

/** Unread with nothing unread: when the newest news came, and the week's runs under it, the
 *  silence shown to be watched. */
function allRead(latest: number | null, week: string, now: number): string {
  const day = latest === null ? '' : sinceDay(latest, now);
  const when = latest === null ? '' : ` The newest came ${day === 'today' ? `at ${clock(latest)}` : day === 'yesterday' ? 'yesterday' : `on ${day}`}.`;
  return `<section class="calm"><p>${esc(`All read.${when}`)}</p>${week}</section>`;
}

/** What waits for him: teaching it the hunt's taste until it is taught (once the hunt has judged a
 *  home: nothing judged, nothing to teach), and one quiet row while a suggestion for the guidance
 *  or the search waits. Never a push. Both speak for the hunt's people:
 *  "Teach it Mom & Dad’s taste", as Settings and the taste page do. `whose`: crew.ts whose. `tag`: Today's
 *  hunt, for someone in two or more (people.ts tagOf), which each opens wherever the cookie points. */
function tasks(facts: HomeFacts, whose: string, tag?: string): string {
  const out: string[] = [];
  const first = facts.firstWaiting;
  if (first) {
    const scope = first.kind === 'scope';
    const line = first.rationale || first.diff.split('\n').find((l) => l.startsWith('+'))?.replace(/^\+\s*/, '').trim() || '';
    out.push(`<a class="task" href="/${scope ? 'search' : 'guidance'}/s/${esc(first.id)}${esc(hinted(tag))}"><span class="txt"><b>A suggestion for ${esc(whose)} ${scope ? 'search' : 'guidance'}</b>${
      line ? `<small>${esc(line.length > 90 ? `${line.slice(0, 88)}…` : line)}</small>` : ''}</span>${CHEVRON}</a>`);
  }
  if (!facts.calibrated && facts.judged) {
    const share = Math.min(100, Math.round((facts.reacted / CALIBRATE_TARGET) * 100));
    out.push(`<a class="task" href="/taste${esc(hinted(tag))}"><span class="txt"><b>Teach it ${esc(whose)} taste</b><small>${facts.reacted} of about ${CALIBRATE_TARGET} done</small><span class="meter"><i style="width:${share}%"></i></span></span>${CHEVRON}</a>`);
  }
  return out.join('');
}

/** How far he got with a home on his shortlist: the furthest along first. */
const STEP: Record<string, number> = { offer: 0, visiting: 1, watching: 2 };
const MINE = ['watching', 'visiting', 'offer'];

/** A section's heading: its name, and its count or its link. */
/** The homes someone else took off the shortlist this week (store.ts takenOff):
 *  each a link to its page, full-width, at body size, saying who took it off; in Today's hunt (`tag`, for
 *  someone in two or more). */
function trace(off: Array<{ id: string; by: string; street: string }>, crew: Crew, me: string, yours = 'your', tag?: string): string {
  return off.length ? `<ul class="trace" aria-label="Taken off ${esc(yours)} shortlist this week">${off.map((t) =>
    `<li><a href="/p/${esc(encodeURIComponent(t.id))}${esc(hinted(tag))}">Taken off by ${esc(called(crew, t.by, me))}: <b>${esc(t.street)}</b></a></li>`).join('')}</ul>` : '';
}

const sect = (name: string, side = '') => `<div class="sect"><h2>${esc(name)}</h2>${side}</div>`;

/** `live`: his page asks for the home named by ?p= alone, to open it over the list in place.
 *  `advance`: a GET, not a HEAD: the home ?p= names is opened, and that is his open of it. */
export async function renderHome(env: Env, who: Who, now: number, advance: boolean, url: URL, live = false): Promise<Response> {
  const hunt = pageHunt(who);
  const asked = filtersOf(url, HOME);
  if (asked instanceof Response) return asked;
  // The hunt's places (people.ts placesOf): what its rows and Best first measure to.
  const huntPlaces = placesOf(who, hunt);
  const fit = forPlaces(asked.f, huntPlaces, HOME);
  if (typeof fit === 'string') return text(fit, 400);
  // The list's hunt, on every address Today makes, for someone in two or more (lib/filters.ts Filters.c).
  const read = { ...asked, f: { ...fit, c: tagOf(who, hunt) } };
  // Its search and places, as whoIs read them: Today holds the homes in them, and every home on the hunt's
  // shortlist, in them or not.
  const f: ListQuery = { ...read.f, hunt, search: searchOf(who, hunt), places: huntPlaces, keepShortlist: true, notTurnedDown: true, pairs: who.person.owner };
  const p = read.p;
  const here = (extra: Record<string, string> = {}) => query(read.f, HOME, extra);
  // What he has read in each hunt, his open of the home named among it stored and applied in each
  // (store.ts huntsMarks), asked first, with the rest: the page's hunt's for Today, every hunt's for the rail.
  const everyHunt = huntsMarks(env, who, now, p && advance ? { id: p, on: 'today', page: hunt } : undefined, true);
  const marked = everyHunt.then((m) => m.get(hunt)!);

  // A home opened in place over the list (his page's script) is that home alone: nothing of the
  // list is drawn, so nothing of it is read; with it, what his open changed around it: its
  // row's dot, Unread's count, the tab's.
  if (live && p) {
    const [view, latest, marks] = await Promise.all([propertyView(env, hunt, p), latestReaction(env, hunt, p), marked]);
    if (!view) return notFound();
    const extras = await extrasFor(env, who, hunt, view, now, { row: false, marks: everyHunt }, url);
    const id = String(view.property.id);
    const detail = `<section class="detail" aria-label="The home">${propertyBody(view, now, {
      me: who.person.id, back: here({ p: id }), list: here(), listLabel: HOME_LABEL, latest, extras, lead: true, said: url.searchParams.get('said'),
      read: { unread: unreadOf(marks, now).some((u) => u.id === id), news: newsOf(marks, id, now) } })}</section>`;
    return fragment(`${detail.replace('<section class="detail"', `<section class="detail" data-title="${esc(titled(who, hunt, streetLine(view.property) || HOME_LABEL))}"`)}\n${readParts(marks, now, [{ id }], hunt, tagOf(who, hunt))}`);
  }

  // His shortlist is every home he said yes to that is still for sale, whatever the judge
  // called it; asked in the same moment as the list, so it costs no call of its own. So are the
  // numbers of the strip on how the judges do (pages/judges.ts).
  // The sources are the owner's (Health is his alone): for anyone else only when they were last read
  // (store.ts lastCollect), which names no source and says nothing of trouble.
  const owner = who.person.owner;
  const sources: Promise<Report> = owner ? sourceReport(env, now) : lastCollect(env).then((r) => ({ checked: r?.at ?? null, sources: [], runsFaulty: false }));
  // Who is in the hunt (crew.ts), read with the lists: the home beside them names its people by it,
  // and so do Unread's rows and the homes someone else took off the shortlist this week (`off`). Every
  // hunt's, in one statement, when the strip beside an open home or the rail's rows need them all: the list's crew is taken from it.
  const crews = who.hunts.length > 2 || (who.hunts.length > 1 && p) ? crewsOf(env, huntsOf(who)) : undefined;
  const [[all, mine], report, facts, agreed, alerted, marks, crew, off] = await Promise.all([
    listsOf(env, [f, { ...f, tier: [], mine: MINE }]), sources, homeFacts(env, hunt), agreement(env, hunt, floorFor(who, hunt)), alerts(env, hunt, now), marked,
    crews ? crews.then((m) => m.get(hunt)!) : crewOf(env, hunt),
    takenOff(env, pageHere(who), now),
  ]);
  const cards = all.cards.slice(0, SHOWN);
  const more = all.rows - cards.length;
  const homesOf = (c: Card) => c.fold?.ids ?? [c.id];

  // Each home once, in the first section that claims its row: Unread (what he has not read, and
  // what he read here a moment ago, in its place), then his shortlist, then the rest. A row may
  // be the homes at one address (lib/fold.ts): Unread claims it whole when any of them has news,
  // and it is unread while any of them is. A home with news that neither list shows is drawn as
  // they would draw it (store.ts rowsOf), with any other such home at its address.
  const unread = unreadOf(marks, now);
  const fresh = [...unread, ...keptOnToday(marks, now)];
  const rowOf = new Map<string, Card>();
  for (const c of [...all.cards, ...mine.cards]) for (const id of homesOf(c)) if (!rowOf.has(id)) rowOf.set(id, c);
  const claimed = [...new Set(fresh.flatMap((u) => rowOf.get(u.id) ?? []))];
  const outside = fresh.map((u) => u.id).filter((id) => !rowOf.has(id));
  const taken = new Set([...claimed.flatMap(homesOf), ...outside]);
  const shortlist = mine.cards.filter((c) => !homesOf(c).some((id) => taken.has(id))).sort((a, b) => (STEP[a.user_status ?? ''] ?? 3) - (STEP[b.user_status ?? ''] ?? 3));
  for (const c of shortlist) for (const id of homesOf(c)) taken.add(id);
  const rest = cards.filter((c) => !homesOf(c).some((id) => taken.has(id)));

  // On a desktop the top home is open beside the list, not by his choosing: no open of it.
  const shown = p ?? unread[0]?.id ?? shortlist[0]?.id ?? rest[0]?.id ?? null;
  // The rows of the homes with news that neither list shows are asked with it: no call of their own.
  const folded = new Set([...all.cards, ...mine.cards].flatMap((c) => (c.fold ? [c.fold.key] : [])));
  const [view, latest, others] = await Promise.all([
    shown ? propertyView(env, hunt, shown) : null, shown ? latestReaction(env, hunt, shown) : null, rowsOf(env, f, outside, folded, who.person.owner),
  ]);
  // Same home?: the row that says a pair waits is read with the home shown beside the list, in
  // one call; with no home to show, by itself. A home opened in place needs no row.
  // A home he opened has its strip, from every hunt's marks after the open; the one a desktop shows by itself has none.
  const extras = view ? await extrasFor(env, who, hunt, view, now, { row: !(live && p), crew, ...(p ? { marks: everyHunt, crews } : {}) }, url) : undefined;
  if (p && !view) return notFound();
  // Same home? is the owner's alone (index.ts): anyone else's Today has no row of it, and reads none.
  const waits = extras?.same ? { row: extras.same.row, waiting: extras.same.stack } : owner ? await sameRow(env) : { row: '', waiting: undefined };

  // The rows that are his news say why; a row of Unread keeps saying it, greyed, once read. A row
  // of several homes opens their address (foldHref). Unread's rows, the newest news first.
  const newest = new Map(fresh.map((u) => [u.id, u.newest]));
  const newestOf = (c: Card) => Math.max(...homesOf(c).map((id) => newest.get(id) ?? -1));
  const freshRows = [...claimed, ...others].sort((a, b) => newestOf(b) - newestOf(a) || (a.id < b.id ? -1 : 1));
  const news = new Map(marks.rows.map((u) => [u.id, u]));
  const un = new Set(unread.map((u) => u.id));
  const rowHtml = (c: Card) => row(c, foldHref(c, 'home', tagOf(who, hunt)) ?? here({ p: c.id }), {
    selected: c.id === p, picked: !p && shown !== null && homesOf(c).includes(shown), named: 'opportunity', read: readOf(c, un, news, { crew, me: who.person.id, tag: tagOf(who, hunt), rideKm: rideLimit(huntPlaces) }),
  });
  const rows = (list: Card[], inUnread = false) => `<ol class="rows" data-read${inUnread ? '="unread"' : ''}>${list.map(rowHtml).join('')}</ol>`;
  // The key to the marks, once, over the last list: the first screen is for what is new.
  const lists = [freshRows, shortlist, rest].filter((l) => l.length);
  const key = (list: Card[]) => (list === lists[lists.length - 1] ? markKey([...freshRows, ...shortlist, ...rest], rideLimit(huntPlaces)) : '');

  const unreadPart = `${unreadHead(unread.length, now, hunt, tagOf(who, hunt))}${freshRows.length ? `${key(freshRows)}${rows(freshRows, true)}`
    : allRead(marks.latest ?? null, owner ? runsWeek(await runsByDay(env, lastSevenDays(now))) : '', now)}`;   // the week's runs name failed ones: the owner's
  const compare = shortlist.length > 1
    ? `<a class="link hit" href="/compare?a=${esc(encodeURIComponent(shortlist[0]!.id))}&amp;b=${esc(encodeURIComponent(shortlist[1]!.id))}">Compare</a>` : '';
  // The shortlist ends with what someone else took off it this week, but a home Unread shows (each
  // home once): shown when either has rows.
  const inUnread = new Set([...claimed.flatMap(homesOf), ...outside]);
  const gone = off.filter((t) => !inUnread.has(t.id));
  // Whose the sections are: "your", or "Mom & Dad’s" for the hunt of theirs that isn't.
  const yours = yourOr(who, hunt);
  const Yours = yours.charAt(0).toUpperCase() + yours.slice(1);
  const minePart = shortlist.length || gone.length
    ? `${sect(`${Yours} shortlist`, compare)}${shortlist.length ? `${key(shortlist)}${rows(shortlist)}` : ''}${trace(gone, crew, who.person.id, yours, tagOf(who, hunt))}` : '';
  // All homes has no sort of his shortlist: "Best first" is its nearest.
  const moreHref = query({ ...read.f, sort: 'best' }, ALL);
  const restPart = rest.length ? `${sect(freshRows.length || shortlist.length ? `Also on ${yours} list` : `On ${yours} list`, `<span>${rest.length}</span>`)}${key(rest)}${rows(rest)}${
    more > 0 ? `<p class="more"><a class="link" href="${esc(moreHref)}">${more} more in All homes</a></p>` : ''}` : '';
  // The moment the list was drawn: what Mark all read reads up to (pages/read.ts). After a first
  // sign-in, the welcome after its h1 (pages/welcome.ts): the home beside the list draws none. After
  // it, a change of the hunt's places that moved homes in or out, told once (pages/told.ts).
  // Its head says whose homes, with the switch and the other hunt's unread.
  const list = `<section class="list" aria-label="${esc(listLabel(who, hunt, HOME_LABEL))}" data-drawn="${now}">${huntHead(who, HOME_LABEL, countsOf(await everyHunt, now), hunt, renamedCard(who, hunt, p ? here({ p }) : here()))}${
    welcomeCard(who, crew, p ? here({ p }) : here())}${toldCard(who, hunt)}<p class="quiet">${sourcesLine(report, now, who.person.owner)}</p>
${judgesStrip(agreed, alerted, owner, tagOf(who, hunt))}
${unreadPart}
${minePart}
${waits.row}${tasks(facts, whoseOf(who, hunt).whose, tagOf(who, hunt))}
${restPart}${freshRows.length || shortlist.length || rest.length ? '' : `<p class="empty">Nothing on ${esc(yours)} list yet.</p>`}</section>`;

  const detail = view
    ? `<section class="detail${p ? '' : ' auto'}" aria-label="The home">${propertyBody(view, now, { me: who.person.id, back: here({ p: view.property.id as string }), list: here(), listLabel: HOME_LABEL, latest, extras,
      lead: Boolean(p), said: url.searchParams.get('said'), want: url.searchParams.get('want'), read: { unread: un.has(String(view.property.id)), news: newsOf(marks, String(view.property.id), now) } })}</section>`
    : '<section class="detail empty pick" aria-hidden="true"><p>Nothing to show yet.</p></section>';
  const title = p && view ? (streetLine(view.property) || HOME_LABEL) : HOME_LABEL;
  return page(title, `<div class="split">${list}${detail}</div>`, 200, true,
    { active: 'home', bodyClass: `listing${p ? ' detail-open' : ''}`, rail: await railState(env, who, now, { report, facts, same: waits.waiting, marks: everyHunt, crews }), list: true,
      huntName: huntName(who, hunt) });
}
