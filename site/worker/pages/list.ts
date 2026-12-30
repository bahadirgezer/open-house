// All homes: every home, with filters, and, when the URL names a home with ?p=, that home
// beside it (desktop) or instead of it (phone). On a desktop the filters are pills, one menu
// each; on a phone, one Filters sheet. The row is shared with the home screen (home.ts).

import type { Env } from '../env.ts';
import { hinted, huntsOf, pageHunt, placesOf, searchOf, tagOf, type Who } from '../people.ts';
import {
  CONDITION, CONDITION_LABEL, conditionKey, EPC, forPlaces, isDefault, KWH, LISTING_STATUS, MINE, query, readFilters, SORTS, SOURCES, SUN_LEAST, TIER_KEYS, TYPES,
  type Filters, type Screen,
} from '../lib/filters.ts';
import {
  CHEVRON_DOWN, count, CROSS, esc, euro, fragment, json, label, MINE_LABEL, notFound, page, photo, place, saidTwice, seeOther, SOURCE_LABEL,
  STATUS_LABEL, streetLine, streetOf, text, TIER_LABEL, TYPE_LABEL,
} from '../lib/html.ts';
import {
  latestReaction, LIST_PAGE, listHomes, postcodes, propertyView, tallyHomes, huntsMarks, unreadOf, type Card, type Tally, type Unread,
} from '../store.ts';
import { extrasFor, minePart, propertyBody } from './property.ts';
import { newsOf, readParts, rowMark, rowSaid, rowWhy } from './read.ts';
import { crewOf, crewsOf, type Crew } from '../crew.ts';
import { catchWords, energyMark, garageWords, kmBeside, kmWords, limitWords, markWords, pricedMark, rideMark, standLine } from '../lib/draw.ts';
import { addressPath, foldAnchor } from '../lib/fold.ts';
import { RIDE_KM, rideLimit, spoken, tenthsBy, WHERE_GROUPS, type Place as HuntPlace, type WhereGroup } from '../lib/places.ts';
import { K as SUN } from '../lib/sun.ts';
import { railState } from './settings.ts';
import { countsOf, huntHead, huntName, listLabel, titled } from './switch.ts';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A hunt's id: what a list's short address keeps of its `c`. */
const HUNT_ID = /^h_[a-z0-9]{10}$/;

const SORT_LABEL: Record<string, string> = {
  best: 'Best first', newest: 'Newest', price_asc: 'Price, low to high', price_desc: 'Price, high to low',
  sun: 'Most sun', per_m2: 'Cheapest per m² for its postcode', longest: 'Longest on the market',
};
/** A sort's name: "Nearest to School" for a place's, by the place's name now. */
const sortLabel = (sort: string, places: readonly HuntPlace[]): string =>
  SORT_LABEL[sort] ?? `Nearest to ${places.find((p) => sort === `near.${p.id}`)?.name ?? 'a place'}`;
/** The sorts, in the menu's order: each place's after the prices, in the order of importance. */
const sortsOf = (places: readonly HuntPlace[]): string[] => [...SORTS.slice(0, 4), ...places.map((p) => `near.${p.id}`), ...SORTS.slice(4)];

export interface ListScreen {
  screen: Screen;
  title: string;
  active: 'home' | 'all';
}

/** The filters on a list URL, or the response that answers it instead: a 400 for a value
 *  outside the lists, or a redirect to the short URL. A GET form sends its empty fields too
 *  ("min_price=&beds="); where an empty key changes nothing, go to the URL a user would bookmark.
 *  A typed price from the Filters sheet (max_typed) becomes max_price there too. */
export function filtersOf(url: URL, screen: Screen): { f: Filters; p: string | null } | Response {
  const f = readFilters(url.searchParams, screen);
  if (typeof f === 'string') return text(f, 400);
  const p = url.searchParams.get('p');
  if (p !== null && !ID.test(p)) return text('unknown home', 400);
  // The short address keeps a hunt's id the address named, as the list will read it.
  const c = url.searchParams.get('c');
  const short = query({ ...f, c: c && HUNT_ID.test(c) ? c : undefined }, screen, p ? { p } : {});
  const kept = new URLSearchParams(short.split('?')[1] ?? '');
  if (url.searchParams.has('max_typed') || [...url.searchParams].some(([k, v]) => v === '' && !kept.has(k))) return seeOther(short);
  return { f, p };
}

/** How many homes these filters show: the Filters sheet's button counts as you change them. */
export async function countHomes(url: URL, env: Env, who: Who, screen: Screen): Promise<Response> {
  const read = readFilters(url.searchParams, screen);
  if (typeof read === 'string') return text(read, 400);
  const f = forPlaces(read, placesOf(who), screen);
  if (typeof f === 'string') return text(f, 400);
  const chosen = f.tier.length ? f.tier : [...TIER_KEYS];
  const counted = (await tallyHomes(env, { ...f, hunt: pageHunt(who), search: searchOf(who), places: placesOf(who) })).filter((t) => chosen.includes(t.tier));
  return json({ n: counted.reduce((sum, t) => sum + t.n, 0), also: alsoWords(counted) });
}

/** `live`: the page asks for the home named by ?p= alone, to open it over the list in place.
 *  `look`: a GET, not a HEAD: the home ?p= names is opened, which counts as a view.
 *  `listed`: the page asks for the list alone (header x-live: list), to put in place of the one
 *  it shows: a sort, a filter, a page of it, chosen in place (lib/html.ts LIVE). The home beside
 *  it stays as it is on screen: it is not read again, and this is no open of it. */
export async function renderList(url: URL, env: Env, who: Who, now: number, s: ListScreen, live = false, look = true, listed = false): Promise<Response> {
  const hunt = pageHunt(who);
  const read = filtersOf(url, s.screen);
  if (read instanceof Response) return read;
  const { p } = read;
  // The hunt's places (people.ts placesOf): its rows' km, its sorts and filters by them.
  const huntPlaces = placesOf(who, hunt);
  const fit = forPlaces(read.f, huntPlaces, s.screen);
  if (typeof fit === 'string') return text(fit, 400);
  // The list's hunt, on every address it makes, for someone in two or more (lib/filters.ts Filters.c).
  const f = { ...fit, c: tagOf(who, hunt) };
  const shown = listed ? null : p;

  // Fetch read marks for all hunts and record the open home in one call (store.ts huntsMarks).
  // Both the rail and the switch in the list header need the counts, even on a list-only update.
  const everyHunt = huntsMarks(env, who, now, shown && look ? { id: shown, on: 'all', page: hunt } : undefined);
  const marked = everyHunt.then((m) => m.get(hunt)!);
  // Who is in the hunt (crew.ts), read with the rest: a row names whoever overruled the user. Every hunt's,
  // in one statement, when the strip beside an open home or the rail's rows need them all: the
  // list's crew is taken from it.
  const crews = who.hunts.length > 2 || (who.hunts.length > 1 && shown) ? crewsOf(env, huntsOf(who)) : undefined;
  // Its search and places, as whoIs read them: the list holds the homes in them.
  const search = searchOf(who, hunt);
  const on = { hunt, search, places: huntPlaces };
  const [{ cards, rows, homes, unsaid }, tallies, places, view, latest, rail, marks, crew] = await Promise.all([
    listHomes(env, { ...f, ...on, pairs: who.person.owner }), tallyHomes(env, { ...f, ...on }), postcodes(env), shown ? propertyView(env, hunt, shown) : Promise.resolve(null),
    shown ? latestReaction(env, hunt, shown) : Promise.resolve(null), listed ? Promise.resolve(null) : railState(env, who, now, { marks: everyHunt, crews }),
    marked, crews ? crews.then((m) => m.get(hunt)!) : crewOf(env, hunt),
  ]);
  const reader = { crew, me: who.person.id, tag: tagOf(who, hunt), rideKm: rideLimit(huntPlaces) };
  const unread = new Set(unreadOf(marks, now).map((u) => u.id));
  const news = new Map(marks.rows.map((u) => [u.id, u]));
  const extras = view ? await extrasFor(env, who, hunt, view, now, { waiting: rail?.waiting, crew, marks: everyHunt, crews }, url) : undefined;
  if (shown && !view) return notFound();

  const keepP: Record<string, string> = p ? { p } : {};
  const counted = countedOf(f, tallies);
  const ctx = filterCtx(f, s.screen, keepP, search.scope.price_max, counted, huntPlaces);
  const here = ctx.here;
  const listUrl = here(f);
  const selfUrl = p ? here(f, { p }) : listUrl;

  // Its head says whose homes, with the switch and the other hunt's unread.
  const head = huntHead(who, s.title, countsOf(await everyHunt, now), hunt);

  const list = `<section class="list" aria-label="${esc(listLabel(who, hunt, s.title))}">${head}
${filterForm(ctx, places)}
${phoneFilters(ctx, places)}
<div class="count"><span>${countWords(homes, rows)}${clearAll(ctx)}</span>${sortMenu(ctx)}</div>
${unknownNote(f, counted)}${garageNote(ctx)}${sunNote(ctx, unsaid ?? 0)}
${cards.length ? `${markKey(cards, rideLimit(huntPlaces))}<ol class="rows" data-read>${cards.map((c) => row(c, foldHref(c, s.active, f.c) ?? here(f, { p: c.id }), {
    selected: c.id === p, read: readOf(c, unread, news, reader) })).join('')}</ol>`
    : `<p class="empty">${isDefault(f, s.screen) ? 'Nothing here yet.' : 'No home matches these filters.'}</p>`}
${pager(ctx, cards.length, rows)}</section>`;
  // The list alone, for the page to put in place of the one it shows.
  if (listed) return fragment(list);

  const detail = view
    ? `<section class="detail" aria-label="The home">${propertyBody(view, now, { me: who.person.id, back: selfUrl, list: listUrl, listLabel: s.title, latest, extras, lead: true,
      said: url.searchParams.get('said'), want: url.searchParams.get('want'), read: { unread: unread.has(String(view.property.id)), news: newsOf(marks, String(view.property.id), now) } })}</section>`
    : '<section class="detail empty pick" aria-hidden="true"><p>Choose a home to see it here.</p></section>';

  const title = view ? (streetLine(view.property) || s.title) : s.title;
  // Opened in place: the home, and what opening it changed on the page around it (its dot, the counts).
  if (live && view) return fragment(`${detail.replace('<section class="detail"', `<section class="detail" data-title="${esc(titled(who, hunt, title))}"`)}\n${readParts(marks, now, [{ id: String(view.property.id) }], hunt, tagOf(who, hunt))}`);
  return page(title, `<div class="split">${list}${detail}</div>`, 200, true,
    { active: s.active, bodyClass: `listing${view ? ' detail-open' : ''}`, rail: rail ?? undefined, hunt, list: true, several: who.hunts.length > 1, huntName: huntName(who, hunt) });
}

/** Count homes and, when rows group them, addresses. A home without a full address
 *  gets its own row and counts as one address. */
export function countWords(homes: number, rows: number): string {
  const said = homes === 1 ? '1 home' : `${count(homes)} homes`;
  return rows > 0 && rows < homes ? `${said} at ${rows === 1 ? '1 address' : `${count(rows)} addresses`}` : said;
}

/** What the filters of a screen draw from: its filters, its address for any other set of them, what every link of it
 *  keeps (the home open beside a list), the sheet's price steps, and what a filter keeps for want of a value. One for
 *  a list and one for the map (pages/map.ts): the same controls, each drawn for its own screen's address. */
export interface Ctx {
  f: Filters;
  screen: Screen;
  here: (g: Filters, extra?: Record<string, string>) => string;
  keepP: Record<string, string>;
  /** The sheet's "Price, up to" steps (pricePresets). */
  prices: number[];
  /** Under a filter's pills, how many homes it keeps for want of a value (alsoWords). */
  also: Also;
  /** The hunt's places: a "Nearest to" sort each, and a "How far" filter each with a limit. */
  places: readonly HuntPlace[];
}

/** The tallies of the verdicts chosen: what the filters' counts and notes go by. */
export const countedOf = (f: Filters, tallies: Tally[]): Tally[] => {
  const chosen = f.tier.length ? f.tier : [...TIER_KEYS];
  return tallies.filter((t) => chosen.includes(t.tier));
};

/** The filters' context for a screen: `priceMax` is the search's top price (the sheet's steps end at it). */
export function filterCtx(f: Filters, screen: Screen, keepP: Record<string, string>, priceMax: number | null, counted: Tally[], places: readonly HuntPlace[]): Ctx {
  return { f, screen, here: (g, extra = {}) => query(g, screen, extra), keepP, prices: pricePresets(priceMax), also: alsoWords(counted), places };
}

/** "2 worth a visit, 4 to think about": the title already says Opportunities. */
// ---------------------------------------------------------------- one row

export interface RowMarks {
  selected?: boolean;
  /** Shown beside the list on a desktop without his choosing it: marked there only. */
  picked?: boolean;
  /** The verdict the screen is made of (opportunities, on Today): a row of it does not say it again, only a row that differs. */
  named?: string;
  /** What he has read, on a list that marks it (Today, All homes): the row keeps a gutter for
   *  the dot, which shows while it is unread, and starts its facts with why (`why`: its news,
   *  while unread, or read a moment ago; pages/read.ts). Each home of the row has its dot and its
   *  reason (readOf), so a row of several homes is unread while any of them is. */
  read?: RowRead;
  /** Its number, on the map tab's best in view (pages/map.ts): on its photo, and said first. */
  n?: number;
}

/** Who reads a list, and their hunt's people: a row's sentence of an overrule (pages/read.ts rowSaid)
 *  names whoever did it as the crew calls them. `tag`: the hunt the rows' parts name, for someone in
 *  two or more hunts (people.ts tagOf). */
/** Who reads a list's rows: the hunt's crew, the reader, the hunt's tag, and its ride limit (people.ts rideKmOf). */
export interface Reader { crew: Crew; me: string; tag?: string; rideKm?: number }

/** What the user has read of each home of a row, unread first and the newest news first; and who reads it. */
export interface RowRead { homes: Array<{ id: string; unread: boolean; why: Pick<Unread, 'what' | 'old' | 'new' | 'by'> | null | undefined }>; reader: Reader }

/** What the user has read of a row's homes (pages/read.ts). A row of several homes at one address has
 *  the dot and the reason of each of them, each a part the user's marks redraw: the dots sit on one
 *  another, so the row is unread while any home in it is, and its facts start with the reason of
 *  the first, the unread home with the newest news (lib/style.ts shows that one alone). */
export function readOf(c: Card, unread: Set<string>, news: Map<string, Pick<Unread, 'what' | 'old' | 'new' | 'by' | 'newest'>>, reader: Reader): RowRead {
  const homes = (c.fold?.ids ?? [c.id]).map((id) => ({ id, unread: unread.has(id), why: news.get(id) ?? null }));
  homes.sort((a, b) => Number(b.unread) - Number(a.unread) || (b.why?.newest ?? -1) - (a.why?.newest ?? -1));
  return { homes, reader };
}

/** The key to the marks of a row, once over a list that draws any, with the ride limit of the hunt it lists, and the
 *  ride's words only over rows that draw a ride; then, once over a list that says any km, that by road it is farther: after the ride's "in a straight line", that alone; over km lines, which don't
 *  say it, that each is a straight line too. */
export function markKey(cards: Card[], rideKm = RIDE_KM): string {
  const marked = cards.some((c) => marksOf(c, rideKm));
  const ridden = cards.some((c) => c.ride);
  const kms = cards.some((c) => c.km && c.km !== 'none');
  const road = kms ? 'Each distance is in a straight line. By road it is farther.' : ridden ? 'By road it is farther.' : '';
  const words = [marked ? markWords(rideKm, ridden) : '', road].filter(Boolean).join(' ');
  return words ? `<p class="markkey">${esc(words)}</p>` : '';
}

/** A row's km: "1,8 km to School", "0,6 km to Station,
 *  Mechelen"; past a limit, on Today's shortlist, why it is not in the search; "No location known". One sentence to a
 *  screen reader, every km in it said the English way (saidTwice). */
function kmLine(c: Card, w: { your: string }): string {
  if (!c.km) return '';
  if (c.km === 'none') return '<span class="kml">No location known</span>';
  const { km, to, limitKm, nearest } = c.km;
  const line = (k: string, limit: (n: number) => string) =>
    `${k} to ${to}${nearest ? `, ${nearest}` : ''}${limitKm === null ? '' : `, farther than its ${limit(limitKm)} limit: not in ${w.your} search`}`;
  return `<span class="kml">${saidTwice(line(kmBeside(km, limitKm), limitWords), line(spoken(km, 'km', tenthsBy(km, limitKm)), (n) => spoken(n, 'km')))}</span>`;
}

/** In a list by the homes' sun, why a row stands where it does: "Sun 82: 4 hours a day in December", its living room's, as its page
 *  has them. */
function sunLine(c: Card): string {
  if (!c.sun) return '';
  const [winter] = (c.sun.say ?? '').split(', ');
  return `<span class="kml">Sun ${c.sun.score}${winter ? `: ${esc(winter[0]!.toLowerCase() + winter.slice(1))}` : ' of 100'}</span>`;
}

/** A row's three marks (lib/draw.ts), each left out when the home has no figure for it; the ride against the hunt's limit. */
const marksOf = (c: Card, rideKm = RIDE_KM) => `${energyMark(c.epc, c.kwh)}${rideMark(c.ride, rideKm)}${pricedMark(c.vsMiddle)}`;

/** What the homes of a row are, in a few words: "3 flats, 9 ads"; "2 flats" when each is one
 *  ad; "4 ads" when they are one flat by its price and label. */
export function foldWords(f: NonNullable<Card['fold']>): string {
  const many = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
  if (f.flats < 2) return many(f.ads, 'ad');
  return f.ads > f.flats ? `${many(f.flats, f.noun)}, ${many(f.ads, 'ad')}` : many(f.flats, f.noun);
}

/** Where a row of several homes goes: the page of their address, saying which list it came
 *  from (for its way back without script), and for someone in two or more hunts the list's hunt
 *  (`tag`), which the address is drawn for. Null when the key makes no address
 *  (lib/fold.ts). */
export function foldHref(c: Card, from: 'home' | 'all', tag?: string): string | null {
  const path = c.fold ? addressPath(c.fold.key) : null;
  return path ? `${path}?from=${from}${hinted(tag, true)}` : null;
}

/** A row's title: the street's name and, kept whole beside it, its number. In a narrow row the
 *  name gives way, never the number. Never the box: the home's own page says it. A street a
 *  portal wrote with its number in it ("Rue X 12 A3", no number of its own) keeps that number
 *  whole too, as does a number that is all a street holds. Without a street (or with a portal's
 *  "non communiquée"), the home's place. Not escaped. */
function rowTitle(c: Card): { name: string; no: string } {
  const street = streetOf(c.street);
  const number = (c.number ?? '').trim();
  if (!street) return { name: place(c.postcode) || 'Address unknown', no: '' };
  if (number) return { name: street, no: number };
  const said = /^(.*\S)\s+(\d\S*(?:\s+\S+){0,2})$/.exec(street);
  return said ? { name: said[1]!, no: said[2]! } : { name: street, no: '' };
}

/** One row of a list, every row in one grid, so that rows tell homes apart:
 *  its street and number (or its place) and price; the facts, with the verdict's word at the
 *  end of their line; three marks (energy use beside the label, the ride to a station, the price
 *  per m² against its postcode's middle); one line of what sets it apart (standLine); and, only
 *  when there is any, a line of what may catch you out, in amber. The judges' sentence is on the
 *  home's own page. A row of several homes at one address (`c.fold`) shows the first of them in
 *  the list's order, says how many there are, and opens their address (`href` is then that
 *  page's: foldHref); its anchor is the address's. The row's link is its anchor (#r-…), where a
 *  way back lands; your status on it is a part an answer redraws (minePart). */
export function row(c: Card, href: string, marks: RowMarks = {}): string {
  const { selected = false, picked = false, named, read, n } = marks;
  const street = streetOf(c.street) !== '';
  const { name, no } = rowTitle(c);
  const fold = c.fold && href.startsWith('/address/') ? c.fold : null;
  // Hide a duplicate status such as Under option only when the news refers to this
  // home. Another home in the same row may have its own news.
  const first = read?.homes[0];
  const dup = first && first.id === c.id && first.why && ['status', 'gone'].includes(first.why.what) ? ' dup' : '';
  const facts = [
    c.status !== 'for_sale' ? `<span class="state ${esc(c.status)}${dup}">${label(STATUS_LABEL, c.status)}</span>` : '',
    c.postcode && street ? `<span>${esc(place(c.postcode))}</span>` : '',
    c.bedrooms !== null ? `<span>${esc(c.bedrooms)} bed</span>` : '',
    c.living_m2 !== null ? `<span>${esc(c.living_m2)} m²</span>` : '',
    minePart(c.id, c.user_status, undefined, read?.reader.tag),
  ].filter(Boolean).join('');
  const tier = c.tier ?? 'none';
  const word = tier === named ? `<span class="vh">${label(TIER_LABEL, tier)}</span>` : `<span class="tw ${esc(tier)}">${label(TIER_LABEL, tier)}</span>`;
  const kml = kmLine(c, { your: 'your' }), sun = sunLine(c);
  const drawn = marksOf(c, read?.reader.rideKm);
  const stand = standLine(c.standout, c.fit);
  const catches = catchWords(c.catches), garage = garageWords(c.parked);
  const words = [
    c.split ? `<span class="pays">${esc(c.split)}</span>` : '',
    fold ? `<span class="fw">${esc(foldWords(fold))}</span>` : '',
    garage ? `<span class="fw">${esc(garage)}</span>` : '',
    ...catches.map((w) => `<span class="catch">${esc(w)}</span>`),
  ].filter(Boolean);
  const anchor = fold ? foldAnchor(fold.key) : `r-${c.id}`;
  // If someone replaced or withdrew your answer, say so after the facts.
  const said = read ? read.homes.map((h) => rowSaid(h.why, read.reader.crew, read.reader.me)).join('') : '';
  return `<li class="row${fold ? ' fold' : ''}${selected ? ' sel' : ''}${picked ? ' picked' : ''}"><a href="${esc(href)}" id="${esc(anchor)}"${fold ? ' data-page' : ''}${selected ? ' aria-current="true"' : ''}>
<span class="ph">${photo(c.main_photo)}${fold ? `<span class="adsn" aria-hidden="true">${esc(count(fold.ads))}</span>` : ''}${
  n ? `<span class="nb">${n}<span class="vh">. </span></span>` : ''}</span>
<span class="body${c.status === 'gone' ? ' gone' : ''}"><span class="top"><span class="street"><span class="sn"${street ? ' lang="nl"' : ''}>${esc(name)}</span>${
  no ? ` <span class="hn">${esc(no)}</span>` : ''}</span><span class="price">${
  c.price === null ? '<span class="faint">No price</span>' : esc(euro(c.price))}</span></span>
<span class="l2"><span class="facts">${read ? read.homes.map((h) => rowWhy(h.id, h.why, read.reader.tag)).join('') : ''}${facts}</span>${word}</span>${
  // Each line after the word is heard as a sentence of its own, never "Opportunity Tall windows…".
  said ? `<span class="vh">. </span>${said}` : ''}${
  kml ? `<span class="vh">. </span>${kml}` : ''}${
  sun ? `<span class="vh">. </span>${sun}` : ''}${
  drawn ? `<span class="vh">. </span><span class="marks">${drawn}</span>` : ''}${
  stand ? `<span class="vh">. </span><span class="stand">${esc(stand.text)}</span>` : ''}${
  words.length ? `<span class="vh">. </span><span class="words">${words.join('<span class="sep">, </span>')}</span>` : ''}</span></a>${
  read ? read.homes.map((h) => rowMark(h.id, h.unread, read.reader.tag)).join('') : ''}</li>`;
}

// ---------------------------------------------------------------- filters

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Clear all's address: the screen as it starts, with the home open beside it and the list's hunt (Filters.c). */
function cleared(ctx: Ctx): string {
  const q = new URLSearchParams();
  if (ctx.keepP.p) q.set('p', ctx.keepP.p);
  if (ctx.f.c) q.set('c', ctx.f.c);
  return q.toString() ? `${ctx.screen.path}?${q}` : ctx.screen.path;
}

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
}

/** A postcode in the data: how many homes it holds, and where it is (store.ts postcodes). */
export type Place = { postcode: string; n: number; place: string | null };

/** "Judged as": each verdict, whether it is chosen, and the address with it chosen or not. The list draws them as its
 *  segments; the map as the key of its dots, with how many of each it shows (pages/map.ts). One control either way. */
export function tierLinks(ctx: Ctx): Array<{ tier: string; on: boolean; href: string; words: string }> {
  const { f } = ctx;
  return TIER_KEYS.map((t) => ({ tier: t, on: f.tier.includes(t), href: ctx.here({ ...f, tier: toggle(f.tier, t), page: 1 }, ctx.keepP), words: TIER_LABEL[t]! }));
}

/** The filters as a Mac shows them: "Judged as" (`seg`; the map draws its own, as the key of its dots), the menus, and
 *  the chips of what More filters holds. One GET form to the screen's own address. */
export function filterForm(ctx: Ctx, places: Place[], seg = true): string {
  const { f, screen } = ctx;
  const segs = tierLinks(ctx).map((l) => `<a class="${l.tier}${l.on ? ' on' : ''}" href="${esc(l.href)}" aria-pressed="${l.on}">${esc(l.words)}</a>`).join('');

  // The form says every field outright: a checkbox group left empty sends "key=", so a cleared
  // default stays cleared. Tier and sort come from links, so they ride along hidden.
  const keep = [
    ...(f.tier.length ? f.tier.map((t) => hidden('tier', t)) : screen.defaults.tier?.length ? [hidden('tier', '')] : []),
    ...(f.sort !== (screen.defaults.sort ?? 'newest') ? [hidden('sort', f.sort)] : []),
    ...(['status', 'mine'] as const).filter((k) => screen.defaults[k]?.length).map((k) => hidden(k, '')),
    ...oldLetters(f),
    ...Object.entries(ctx.keepP).map(([k, v]) => hidden(k, v)),
    ...(f.c ? [hidden('c', f.c)] : []),
  ].join('');

  return `<form class="filters" method="get" action="${screen.path}">${keep}
${seg ? `<div class="seg" role="group" aria-label="Judged as">${segs}</div>\n` : ''}<div class="bar">${typeMenu(ctx)}${whereMenu(ctx, places)}${priceMenu(ctx)}${bedsMenu(ctx)}${howFarMenu(ctx)}${energyMenu(ctx)}${moreMenu(ctx)}</div>
${chips(ctx)}</form>`;
}

/** A dropdown: a button that shows its value when set, and a panel with an Apply. */
/** A dropdown: a button that shows its value when set, and a panel with an Apply. A set
 *  value is its own chip: the pill carries an × that removes it. */
function menu(ctx: Ctx, title: string, value: string, body: string, reset: Partial<Filters>, badge = 0): string {
  const set = value !== '' || badge > 0;
  const resetHref = ctx.here({ ...ctx.f, ...reset, page: 1 }, ctx.keepP);
  const dd = `<details class="dd${set ? ' set' : ''}"><summary>${esc(value || title)}${badge ? ` <span class="n">${badge}</span>` : ''}${CHEVRON_DOWN}</summary>
<div class="panel" role="group" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${body}
<div class="act"><a href="${esc(resetHref)}">Reset</a><button class="btn">Apply</button></div></div></details>`;
  return value ? `<span class="pill">${dd}<a class="unset" href="${esc(resetHref)}" aria-label="Remove ${esc(value)}">${CROSS}</a></span>` : dd;
}

/** An option of a filter; `said`, words after its own that only a screen reader hears ("1 km" from School). */
function option(type: 'checkbox' | 'radio', name: string, value: string, labelText: string, checked: boolean, said = ''): string {
  return `<label class="opt"><input type="${type}" name="${esc(name)}" value="${esc(value)}"${checked ? ' checked' : ''}><span>${esc(labelText)}${
    said ? `<span class="vh">${esc(said)}</span>` : ''}</span></label>`;
}

function checkRow(name: string, value: string, labelText: string, checked: boolean, n?: number, group?: string | null): string {
  return `<label class="check"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${group ? ` data-place="${esc(group)}"` : ''}${
    checked ? ' checked' : ''}><span>${esc(labelText)}</span>${
    n === undefined ? '' : `<span class="n">${esc(n)}</span>`}</label>`;
}

const defaultOf = (ctx: Ctx, key: keyof Filters) => ctx.screen.defaults[key];
const isDefaultValue = (ctx: Ctx, key: keyof Filters) =>
  JSON.stringify(ctx.f[key]) === JSON.stringify(defaultOf(ctx, key) ?? BLANK_VALUE[key]);
const BLANK_VALUE: Partial<Record<keyof Filters, unknown>> = {
  tier: [], type: [], postcode: [], minPrice: null, maxPrice: null, beds: null, area: null, epc: [], parking: '', status: [], mine: [], source: [],
  where: [], near: [], kwh: null, condition: null, minSun: null,
};
const resetOf = (ctx: Ctx, ...keys: Array<keyof Filters>): Partial<Filters> =>
  Object.fromEntries(keys.map((k) => [k, defaultOf(ctx, k) ?? BLANK_VALUE[k]])) as Partial<Filters>;

// What each filter says on its button and its chip.
function typeText(f: Filters): string {
  return listText(f.type, TYPE_LABEL);
}
/** Where includes each place you chose or whose postcodes you selected in full,
 *  in the order of WHERE_GROUPS, and the postcodes you ticked outside those places. */
function chosenPlaces(f: Filters, places: Place[]): { keys: string[]; loose: string[] } {
  const of = (key: string) => places.filter((x) => x.place === key).map((x) => x.postcode);
  const keys = WHERE_GROUPS.map((g) => g.key)
    .filter((k) => f.where.includes(k) || (of(k).length > 0 && of(k).every((pc) => f.postcode.includes(pc))));
  const held = new Set(keys.flatMap(of));
  return { keys, loose: f.postcode.filter((pc) => !held.has(pc)) };
}
const placeLabel = (key: string) => WHERE_GROUPS.find((g) => g.key === key)?.label ?? key;
/** The Where button's words: the places, then the postcodes beside them. */
function whereWords(f: Filters, places: Place[]): string {
  const { keys, loose } = chosenPlaces(f, places);
  return [...keys.map(placeLabel), whereText({ ...f, postcode: loose })].filter(Boolean).join(', ');
}
function whereText(f: Filters): string {
  if (!f.postcode.length) return '';
  const first = place(f.postcode[0]);
  return f.postcode.length === 1 ? first : `${first} and ${f.postcode.length - 1} more`;
}
function priceText(f: Filters): string {
  if (f.minPrice !== null && f.maxPrice !== null) return `${euro(f.minPrice)} to ${euro(f.maxPrice)}`;
  if (f.maxPrice !== null) return `Up to ${euro(f.maxPrice)}`;
  if (f.minPrice !== null) return `From ${euro(f.minPrice)}`;
  return '';
}
function epcText(f: Filters): string {
  if (!f.epc.length) return '';
  const idx = f.epc.map((e) => EPC.indexOf(e)).sort((a, b) => a - b);
  const run = idx.every((v, i) => i === 0 || v === idx[i - 1]! + 1);
  if (idx.length === 1) return `EPC ${EPC[idx[0]!]}`;
  return run ? `EPC ${EPC[idx[0]!]} to ${EPC[idx[idx.length - 1]!]}` : `EPC ${idx.map((i) => EPC[i]).join(', ')}`;
}
const listText = (values: string[], table: Record<string, string>) => {
  const words = values.map((v, i) => (i === 0 ? table[v] ?? v : (table[v] ?? v).toLowerCase()));
  return words.join(', ');
};
function mineText(f: Filters): string {
  if (!f.mine.length) return '';
  const notPassed = MINE.filter((m) => m !== 'passed');
  if (f.mine.length === notPassed.length && notPassed.every((m) => f.mine.includes(m))) return 'Not passed';
  return listText(f.mine, MINE_LABEL);
}
function parkingText(f: Filters): string {
  return f.parking === 'garage' ? 'With a garage' : f.parking === 'garage_or_unsaid' ? 'With a garage, or not said'
    : f.parking === 'any' ? 'With parking' : '';
}
/** "Up to 1 km from School", each "How far" filter, by its place's name now. */
const nearWords = (f: Filters, places: readonly HuntPlace[]): string[] =>
  f.near.map(([id, km]) => `Up to ${km} km from ${places.find((p) => p.id === id)?.name ?? 'a place'}`);
function kwhText(f: Filters): string {
  return f.kwh === null ? '' : `Up to ${f.kwh} kWh/m²`;
}
const conditionText = (f: Filters) => CONDITION_LABEL[conditionKey(f.condition)] ?? '';
const sunText = (f: Filters) => (f.minSun === null ? '' : `Sun ${f.minSun} or more`);
/** The energy letters an old URL chose: no control offers them now, so a form carries them on
 *  until you remove their pill. */
const oldLetters = (f: Filters) => f.epc.map((e) => hidden('epc', e));


/** Radios for a filter of steps: Any, each step, and a step a URL named that is not one of them,
 *  in its place, so the sheet sends back what it was given. */
function steps(name: string, offered: number[], value: number | null, words: (n: number) => string, said: { any: string; each: string } = { any: '', each: '' }): string {
  const all = value !== null && !offered.includes(value) ? [...offered, value].sort((a, b) => a - b) : offered;
  return `${option('radio', name, '', 'Any', value === null, said.any)}${all.map((n) => option('radio', name, String(n), words(n), value === n, said.each)).join('')}`;
}

/** What a filter keeps for want of a value, said under its pills: the homes of the list as it
 *  stands (the verdicts chosen, every other filter applied). The sheet's count says it again as
 *  you tap. Empty when there are none. */
export interface Also { near: string; kwh: string; condition: string }
function alsoWords(counted: Tally[]): Also {
  const sum = (k: keyof Tally) => counted.reduce((n, t) => n + Number(t[k] ?? 0), 0);
  const stay = (n: number, one: string, many: string) => (n === 0 ? '' : n === 1 ? `1 home ${one} stays in.` : `${count(n)} homes ${many} stay in.`);
  return {
    near: stay(sum('near'), 'with no known location', 'with no known location'),   // as its row says: "No location known"
    kwh: stay(sum('kwh'), 'without a figure', 'without a figure'),
    condition: stay(sum('condition'), 'not scored for its state', 'not scored for their state'),
  };
}
const also = (key: keyof Also, words: string) => `<span data-also="${key}">${esc(words)}</span>`;
/** "How far, in a straight line": first what a filter is, then a group a place with a
 *  limit, its steps stopping before the limit, and a line for each place without one. */
const HOW_FAR_LEAD = (ctx: Ctx) => `<p class="hint lead">These change what you see, not what is judged.${
  ctx.places.some((p) => p.limitKm !== null) ? ' Farther than a place’s limit, a home is not in your search at all.' : ''}</p>`;
const below = (limit: number) => Array.from({ length: Math.ceil(limit) - 1 }, (_, i) => i + 1);
function howFarSets(ctx: Ctx): string {
  return ctx.places.map((p) => {
    if (p.limitKm === null) return `<p class="hint">${esc(`${p.name} has no limit, so no filter.`)}</p>`;
    const offered = below(p.limitKm);
    if (!offered.length) return `<p class="hint">${esc(`${p.name}’s limit is under 1 km, so no filter.`)}</p>`;
    const value = ctx.f.near.find(([id]) => id === p.id)?.[1] ?? null;
    // A heading, as the sheet's other groups have; each option names its place, as a fieldset's legend may go unsaid.
    return `<fieldset class="howfar"><legend><h4>${esc(`How far from ${p.name}, up to`)}</h4></legend><div class="opts">${
      steps(`near.${p.id}`, offered, value, (n) => `${n} km`, { any: ` distance from ${p.name}`, each: ` from ${p.name}` })}</div></fieldset>`;
  }).join('') + `<p class="hint">${also('near', ctx.also.near)}</p>`;
}
const KWH_HEAD = (title: string) => `<h4 class="unit">${title} <small>kWh/m² a year</small></h4>`;
const KWH_HINT = (ctx: Ctx) => `<p class="hint">One scale for Flanders and Brussels, where the letters differ. ${also('kwh', ctx.also.kwh)}</p>`;
/** The state the judges saw, in the sheet and in More filters alike. */
const STATE = (ctx: Ctx) => `<h4>State, from the photos</h4><div class="opts">${option('radio', 'condition', '', 'Any', ctx.f.condition === null)}${
  Object.entries(CONDITION).map(([k, least]) => option('radio', 'condition', k, CONDITION_LABEL[k]!, ctx.f.condition === least)).join('')}</div>
<p class="hint">${also('condition', ctx.also.condition)}</p>`;
/** The sun a home's page gives it, and what its 100 are for, in the sheet and in More filters alike. */
const SUNNY = (ctx: Ctx) => `<h4 class="unit">Sun, at least <small>of 100</small></h4><div class="opts">${steps('min_sun', SUN_LEAST, ctx.f.minSun, String)}</div>
<p class="hint">Of the 100, ${SUN.OF.living} are for the living room, ${SUN.OF.terrace} for a terrace or garden and ${SUN.OF.kitchen} for the kitchen or a bedroom. Only homes whose living room’s side is known.</p>`;

function typeMenu(ctx: Ctx): string {
  const body = `<div class="opts">${TYPES.map((t) => option('checkbox', 'type', t, TYPE_LABEL[t]!, ctx.f.type.includes(t))).join('')}</div>`;
  return menu(ctx, 'Type', typeText(ctx.f), body, resetOf(ctx, 'type'));
}

/** The places of WHERE_GROUPS that hold homes, or that you chose, each with its homes counted as
 *  the postcode list counts them. */
function groupsOf(f: Filters, places: Place[]): Array<WhereGroup & { n: number }> {
  return WHERE_GROUPS.map((g) => ({ ...g, n: places.filter((x) => x.place === g.key).reduce((sum, x) => sum + x.n, 0) }))
    .filter((g) => g.n > 0 || f.where.includes(g.key));
}
/** Anywhere, and the places, several of which you may tick: they are their union.
 *  The page script keeps Anywhere alone, and ticks a place's postcodes below it, so you see what it holds. */
const whereChips = (f: Filters, groups: WhereGroup[], keys: string[]) =>
  `${option('checkbox', 'where', '', 'Anywhere', !keys.length && !f.postcode.length)}${
    groups.map((g) => option('checkbox', 'where', g.key, g.label, keys.includes(g.key))).join('')}`;
/** "Brussels 1.200, Mechelen 90, around Mechelen 30." */
const groupCounts = (groups: Array<WhereGroup & { n: number }>) => (groups.length
  ? `<p class="hint">${esc(groups.map((g, i) => `${i ? g.label.replace(/^Around /, 'around ') : g.label} ${count(g.n)}`).join(', '))}.</p>` : '');
/** Every postcode in the data, and any you chose that it lacks, as a list to tick: those of the places
 *  you chose ticked, each saying its place. */
function postcodeChecks(f: Filters, places: Place[], keys: string[]): string {
  const known = new Set(places.map((x) => x.postcode));
  const all: Place[] = [...places, ...f.postcode.filter((pc) => !known.has(pc)).map((postcode) => ({ postcode, n: 0, place: null }))];
  return all.length
    ? `<div class="checks">${all.map((x) => checkRow('postcode', x.postcode, place(x.postcode),
      f.postcode.includes(x.postcode) || (x.place !== null && keys.includes(x.place)), x.n, x.place)).join('')}</div>`
    : '<p class="soft">No postcodes yet.</p>';
}

function whereMenu(ctx: Ctx, places: Place[]): string {
  const groups = groupsOf(ctx.f, places);
  const { keys } = chosenPlaces(ctx.f, places);
  const body = `<div class="opts">${whereChips(ctx.f, groups, keys)}</div>${groupCounts(groups)}<h4>Postcodes</h4>${postcodeChecks(ctx.f, places, keys)}`;
  return menu(ctx, 'Where', whereWords(ctx.f, places), body, resetOf(ctx, 'where', 'postcode'));
}

/** What a price filter counts (lib/price.ts LEAST). */
const PRICE_HINT = '<p class="hint">Both limits include compulsory purchases and any VAT shown in the total. An optional garage counts towards the minimum only.</p>';

function priceMenu(ctx: Ctx): string {
  const input = (name: string, value: number | null, ph: string, text: string) =>
    `<label>${text}<input type="number" name="${name}" inputmode="numeric" min="0" step="1" placeholder="${ph}" value="${value ?? ''}"></label>`;
  const body = `<div class="range">${input('min_price', ctx.f.minPrice, 'No minimum', 'Minimum')}${input('max_price', ctx.f.maxPrice, 'No maximum', 'Maximum')}</div>${PRICE_HINT}`;
  return menu(ctx, 'Price', priceText(ctx.f), body, resetOf(ctx, 'minPrice', 'maxPrice'));
}

function bedsMenu(ctx: Ctx): string {
  const body = `<div class="opts">${option('radio', 'beds', '', 'Any', ctx.f.beds === null)}${[1, 2, 3, 4, 5].map((n) =>
    option('radio', 'beds', String(n), `${n}+`, ctx.f.beds === n)).join('')}</div>`;
  return menu(ctx, 'Bedrooms', ctx.f.beds === null ? '' : `${ctx.f.beds}+ bedrooms`, body, resetOf(ctx, 'beds'));
}

function howFarMenu(ctx: Ctx): string {
  if (!ctx.places.some((p) => p.limitKm !== null)) return '';   // a hunt with no limit has no such filter
  return menu(ctx, 'How far', nearWords(ctx.f, ctx.places).join(', '), `${HOW_FAR_LEAD(ctx)}${howFarSets(ctx)}`, resetOf(ctx, 'near'));
}

function energyMenu(ctx: Ctx): string {
  const body = `${KWH_HEAD('Up to')}<div class="opts">${steps('kwh', KWH, ctx.f.kwh, String)}</div>${KWH_HINT(ctx)}`;
  return menu(ctx, 'Energy use', kwhText(ctx.f), body, resetOf(ctx, 'kwh'));
}

const MORE: Array<keyof Filters> = ['area', 'parking', 'condition', 'minSun', 'status', 'mine', 'source'];

function moreMenu(ctx: Ctx): string {
  const { f } = ctx;
  const changed = MORE.filter((k) => !isDefaultValue(ctx, k)).length;
  const body = `<h4>Living area</h4><div class="opts">${option('radio', 'area', '', 'Any', f.area === null)}${[50, 75, 100, 125, 150, 200].map((n) =>
    option('radio', 'area', String(n), `${n}+ m²`, f.area === n)).join('')}</div>
<h4>Garage or parking</h4><div class="opts">${option('radio', 'parking', '', 'Any', f.parking === '')}${
    option('radio', 'parking', 'garage', 'Garage', f.parking === 'garage' || f.parking === 'garage_or_unsaid')}${option('radio', 'parking', 'any', 'Any parking place', f.parking === 'any')}</div>
${STATE(ctx)}
${SUNNY(ctx)}
<h4>On the market</h4><div class="opts">${LISTING_STATUS.map((st) => option('checkbox', 'status', st, STATUS_LABEL[st]!, f.status.includes(st))).join('')}</div>
<h4>Your status</h4><div class="opts">${MINE.map((m) => option('checkbox', 'mine', m, MINE_LABEL[m]!, f.mine.includes(m))).join('')}</div>
<h4>Source</h4><div class="opts">${SOURCES.map((src) => option('checkbox', 'source', src, SOURCE_LABEL[src]!, f.source.includes(src))).join('')}</div>`;
  return menu(ctx, 'More filters', '', body, resetOf(ctx, ...MORE), changed);
}

/** The filters tucked inside More filters, each removable in one tap. The others show their
 *  value on their own pill, with its ×, so a chip would only say it twice. */
function chips(ctx: Ctx): string {
  const { f } = ctx;
  const parts: Array<[keyof Filters, string]> = [
    ['epc', epcText(f)], ['area', f.area === null ? '' : `${f.area}+ m²`], ['parking', parkingText(f)], ['condition', conditionText(f)], ['minSun', sunText(f)],
    ['status', f.status.length ? listText(f.status, STATUS_LABEL) : 'Any market status'], ['mine', mineText(f) || 'Any status of yours'],
    ['source', f.source.length ? `On ${f.source.map((x) => SOURCE_LABEL[x] ?? x).join(', ')}` : ''],
  ];
  const out: string[] = [];
  for (const [key, words] of parts) {
    if (isDefaultValue(ctx, key) || !words) continue;
    const href = ctx.here({ ...f, ...resetOf(ctx, key), page: 1 }, ctx.keepP);
    out.push(`<a class="chip" href="${esc(href)}" aria-label="Remove ${esc(words)}">${esc(words)}${CROSS}</a>`);
  }
  return out.length ? `<div class="chips">${out.join('')}</div>` : '';
}

/** Back to the screen's own starting point, beside the count it changes. */
export function clearAll(ctx: Ctx): string {
  if (isDefault(ctx.f, ctx.screen)) return '';
  return `<a class="clear" href="${esc(cleared(ctx))}">Clear all</a>`;
}

function sortMenu(ctx: Ctx): string {
  const links = sortsOf(ctx.places).map((x) =>
    `<a href="${esc(ctx.here({ ...ctx.f, sort: x, page: 1 }, ctx.keepP))}"${x === ctx.f.sort ? ' class="on" aria-current="true"' : ''}>${esc(sortLabel(x, ctx.places))}</a>`).join('');
  return `<details class="dd sort"><summary><span class="vh">Sort: </span>${esc(sortLabel(ctx.f.sort, ctx.places))}${CHEVRON_DOWN}</summary>
<div class="panel" role="group" aria-label="Sort"><h3>Sort</h3><div class="sorts">${links}</div></div></details>`;
}

// ---------------------------------------------------------------- unknown values and pages

/** Garage leaves out homes with no information on parking: one link brings them
 *  back, and one takes them away again. */
function garageNote(ctx: Ctx): string {
  const to = (parking: string) => esc(ctx.here({ ...ctx.f, parking, page: 1 }, ctx.keepP));
  if (ctx.f.parking === 'garage') {
    return `<p class="unknown">Garage includes indoor spaces and spaces of unspecified kind, even at extra cost. Homes with no information on parking are hidden. <a class="link" href="${to('garage_or_unsaid')}">Show them too</a></p>`;
  }
  return ctx.f.parking === 'garage_or_unsaid' ? `<p class="unknown"><a class="link" href="${to('garage')}">Hide them</a></p>` : '';
}

/** Nobody can say yet where most homes' living room is: the filter leaves them out, as Garage does, with one link that has them
 *  back at the end of the sort; and the sort says how many those are (`n`): their rows have no sun to show. */
function sunNote(ctx: Ctx, n: number): string {
  if (ctx.f.minSun !== null) {
    return `<p class="unknown">Homes whose living room’s side is not known yet are not shown. <a class="link" href="${
      esc(ctx.here({ ...ctx.f, minSun: null, sort: 'sun', page: 1 }, ctx.keepP))}">Show them last</a></p>`;
  }
  return ctx.f.sort === 'sun' && n > 0 ? `<p class="unknown">${n === 1 ? '1 home whose living room’s side is not known yet comes' : `${count(n)} homes whose living room’s side is not known yet come`} last.</p>` : '';
}

/** A filter leaves out only a home known to fail it; this says which ones stayed for want of
 *  a value, in plain words. */
function unknownNote(f: Filters, counted: Tally[]): string {
  const sum = (k: keyof Tally) => counted.reduce((n, t) => n + Number(t[k] ?? 0), 0);
  const notes: string[] = [];
  const add = (on: boolean, n: number, one: string, many: string) => {
    if (on && n > 0) notes.push(n === 1 ? `1 home ${one}` : `${n} homes ${many}`);
  };
  const says = (what: string) => [`that doesn’t say ${what}`, `that don’t say ${what}`] as const;
  add(f.type.length > 0, sum('type'), ...says('house or apartment'));
  add(f.postcode.length > 0 && !f.where.length, sum('postcode'), 'without a postcode', 'without a postcode');
  add(f.where.length > 0, sum('place'), 'that doesn’t say where it is', 'that don’t say where they are');
  add(f.minPrice !== null || f.maxPrice !== null, sum('price'), 'without a price', 'without a price');
  add(f.maxPrice !== null, sum('above'), 'that fits only without its optional garage', 'that fit only without their optional garage');
  add(f.beds !== null, sum('beds'), ...says('how many bedrooms'));
  add(f.area !== null, sum('area'), 'that doesn’t give its living area', 'that don’t give their living area');
  add(f.epc.length > 0, sum('epc'), 'without an energy label', 'without an energy label');
  add(f.parking === 'garage_or_unsaid', sum('garage'), ...says('whether there is a garage'));
  add(f.parking === 'any', sum('parking'), ...says('whether there is parking'));
  add(f.near.length > 0, sum('near'), 'with no known location', 'with no known location');
  add(f.kwh !== null, sum('kwh'), 'without an energy figure', 'without an energy figure');
  add(f.condition !== null, sum('condition'), 'not scored for its state', 'not scored for their state');
  if (!notes.length) return '';
  const joined = notes.length === 1 ? notes[0] : `${notes.slice(0, -1).join(', ')} and ${notes[notes.length - 1]}`;
  return `<p class="unknown">Also shown, in case they match: ${esc(joined)}.</p>`;
}

/** The next and the previous hundred, the home open beside the list kept open, as a sort or a
 *  filter keeps it. */
function pager(ctx: Ctx, shown: number, total: number): string {
  const { f } = ctx;
  const links: string[] = [];
  if (f.page > 1) links.push(`<a href="${esc(ctx.here({ ...f, page: f.page - 1 }, ctx.keepP))}">Previous ${LIST_PAGE}</a>`);
  if (shown === LIST_PAGE && f.page * LIST_PAGE < total) links.push(`<a href="${esc(ctx.here({ ...f, page: f.page + 1 }, ctx.keepP))}">Next ${Math.min(LIST_PAGE, total - f.page * LIST_PAGE)}</a>`);
  return links.length ? `<nav class="more" aria-label="Pages">${links.join('')}</nav>` : '';
}



// ---------------------------------------------------------------- the phone: one Filters sheet

const PRICES = [200_000, 300_000, 400_000, 500_000, 750_000];

/** The sheet's "Price, up to" steps: five of € 25.000, ending at the most the search in force
 *  allows (its price_max), so each one narrows what the watcher brings. A search without a
 *  maximum has five that span what most homes ask. */
export function pricePresets(max: number | null): number[] {
  if (max === null || !Number.isFinite(max) || max <= 0) return PRICES;
  return [4, 3, 2, 1, 0].map((k) => max - k * 25_000).filter((n) => n > 0);
}
const priceWords = (n: number) => (n % 1000 === 0 ? `€ ${n / 1000}k` : euro(n));
const FILTER_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';

/** Every filter that differs from the screen's own start, as words and the URL without it: each place
 *  you chose a pill of its own, taken away with its postcodes, and the postcodes beside them one. */
function activeFilters(ctx: Ctx, places: Place[]): Array<{ words: string; href: string }> {
  const { f } = ctx;
  const { keys: chosen, loose } = chosenPlaces(f, places);
  const go = (where: string[], postcode: string[]) => ctx.here({ ...f, where, postcode, page: 1 }, ctx.keepP);
  const where = [...chosen.map((k) => ({ words: placeLabel(k), href: go(chosen.filter((x) => x !== k), loose) })),
    ...(loose.length ? [{ words: whereText({ ...f, postcode: loose }), href: go(chosen, []) }] : [])];
  const parts: Array<[Array<keyof Filters>, string]> = [
    [['tier'], f.tier.length ? listText(f.tier, TIER_LABEL) : 'Judged or not'],
    [['type'], f.type.length === 1 ? (f.type[0] === 'house' ? 'Houses' : 'Apartments') : typeText(f)],
    [['minPrice', 'maxPrice'], priceText(f)], [['beds'], f.beds === null ? '' : `${f.beds}+ bedrooms`],
    [['kwh'], kwhText(f)], [['epc'], epcText(f)], [['condition'], conditionText(f)], [['minSun'], sunText(f)],
    [['area'], f.area === null ? '' : `${f.area}+ m²`], [['parking'], parkingText(f)],
    [['status'], f.status.length ? listText(f.status, STATUS_LABEL) : 'Any market status'], [['mine'], mineText(f) || 'Any status of yours'],
    [['source'], f.source.length ? `On ${f.source.map((x) => SOURCE_LABEL[x] ?? x).join(', ')}` : ''],
  ];
  const pills = parts.filter(([keys, words]) => words && !keys.every((k) => isDefaultValue(ctx, k)))
    .map(([keys, words]) => ({ keys, words, href: ctx.here({ ...f, ...resetOf(ctx, ...keys), page: 1 }, ctx.keepP) }));
  const head = pills.filter((p) => p.keys.includes('tier') || p.keys.includes('type')).length;   // Where comes after Type, as on the bar
  // Each "How far" filter a pill of its own, after the bedrooms, where How far is on the bar.
  const beds = head + pills.slice(head).filter((p) => p.keys.includes('minPrice') || p.keys.includes('beds')).length;
  const near = f.near.map(([id], i) => ({ words: nearWords(f, ctx.places)[i]!, href: ctx.here({ ...f, near: f.near.filter(([x]) => x !== id), page: 1 }, ctx.keepP) }));
  return [...pills.slice(0, head), ...where, ...pills.slice(head, beds), ...near, ...pills.slice(beds)].map(({ words, href }) => ({ words, href }));
}

/** On a phone: one button that opens every filter in one sheet, and the active ones as pills
 *  you can remove with a tap. The sheet is a GET form like the desktop's; its button says
 *  "Show homes", and with script it updates the count as you go. */
export function phoneFilters(ctx: Ctx, places: Place[]): string {
  const { f, screen } = ctx;
  const active = activeFilters(ctx, places);
  const radio = (name: string, value: string, words: string, on: boolean) => option('radio', name, value, words, on);
  const preset = f.maxPrice === null || ctx.prices.includes(f.maxPrice);
  const keep = [
    ...(f.sort !== (screen.defaults.sort ?? 'newest') ? [hidden('sort', f.sort)] : []),
    ...oldLetters(f),
    ...Object.entries(ctx.keepP).map(([k, v]) => hidden(k, v)),
    ...(f.c ? [hidden('c', f.c)] : []),
  ].join('');
  const groups = groupsOf(f, places);
  const chosen = chosenPlaces(f, places);
  const sheet = `<form class="panel sheet" method="get" action="${screen.path}" data-count="${screen.path}/count" role="group" aria-label="Filters">${keep}
<h3>Filters</h3>${ctx.places.length ? HOW_FAR_LEAD(ctx) : ''}
<h4>Judged as</h4><div class="opts">${TIER_KEYS.map((t) => option('checkbox', 'tier', t, TIER_LABEL[t]!, f.tier.includes(t))).join('')}</div>${
  ctx.places.some((p) => p.limitKm !== null) ? howFarSets(ctx) : ''}
<h4>Type</h4><div class="opts">${radio('type', '', 'Any', f.type.length !== 1)}${TYPES.map((t) => radio('type', t, TYPE_LABEL[t]!, f.type.length === 1 && f.type[0] === t)).join('')}</div>
<h4>Price, up to</h4><div class="opts">${radio('max_price', '', 'Any', f.maxPrice === null)}${ctx.prices.map((n) => radio('max_price', String(n), priceWords(n), f.maxPrice === n)).join('')}</div>
<details class="typed"${preset && f.minPrice === null ? '' : ' open'}><summary>Type a price or a minimum</summary><div class="range">
<label>Minimum<input type="number" name="min_price" inputmode="numeric" min="0" step="1" placeholder="No minimum" value="${f.minPrice ?? ''}"></label>
<label>Maximum<input type="number" name="max_typed" inputmode="numeric" min="0" step="1" placeholder="No maximum" value="${preset ? '' : f.maxPrice ?? ''}"></label></div></details>${PRICE_HINT}
<h4>Bedrooms</h4><div class="opts">${radio('beds', '', 'Any', f.beds === null)}${[1, 2, 3, 4, 5].map((n) => radio('beds', String(n), `${n}+`, f.beds === n)).join('')}</div>
<h4>Where</h4><div class="opts">${whereChips(f, groups, chosen.keys)}</div>${groupCounts(groups)}
<details class="typed"${f.postcode.length || chosen.keys.length ? ' open' : ''}><summary>Choose postcodes</summary>${postcodeChecks(f, places, chosen.keys)}</details>
${KWH_HEAD('Energy use, up to')}<div class="opts">${steps('kwh', KWH, f.kwh, String)}</div>${KWH_HINT(ctx)}
${STATE(ctx)}
${SUNNY(ctx)}
<h4>Living area</h4><div class="opts">${radio('area', '', 'Any', f.area === null)}${[75, 100, 125, 150, 200].map((n) => radio('area', String(n), `${n}+ m²`, f.area === n)).join('')}</div>
<h4>Garage or parking</h4><div class="opts">${radio('parking', '', 'Any', f.parking === '')}${radio('parking', 'garage', 'Garage', f.parking === 'garage' || f.parking === 'garage_or_unsaid')}${radio('parking', 'any', 'Any parking place', f.parking === 'any')}</div>
<h4>On the market</h4><div class="opts">${LISTING_STATUS.map((st) => option('checkbox', 'status', st, STATUS_LABEL[st]!, f.status.includes(st))).join('')}</div>
<h4>Your status</h4><div class="opts">${MINE.map((m) => option('checkbox', 'mine', m, MINE_LABEL[m]!, f.mine.includes(m))).join('')}</div>
<h4>Source</h4><div class="opts">${SOURCES.map((src) => option('checkbox', 'source', src, SOURCE_LABEL[src]!, f.source.includes(src))).join('')}</div>
<div class="act"><a href="${esc(cleared(ctx))}">Clear all</a><button class="btn">Show homes</button></div></form>`;
  const n = active.length;
  const button = `<details class="dd fsheet${n ? ' set' : ''}"><summary>${FILTER_ICON}Filters${n ? ` <span class="n">${n}</span>` : ''}</summary>${sheet}</details>`;
  const pills = active.map((a) => `<a class="fpill" href="${esc(a.href)}" aria-label="Remove ${esc(a.words)}">${esc(a.words)}${CROSS}</a>`).join('');
  return `<div class="fbar">${button}${pills}</div>`;
}
