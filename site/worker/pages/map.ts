// The Map tab: every home All homes lists, on a map: each home a dot of its verdict, the opportunities larger with their
// scores, and at the top how many homes are in view, of which verdicts. Best here numbers the best of them in order; a
// home tapped opens its card; and the filters are All homes' own: the same words in the address (lib/filters.ts MAP), the same sheet, menus, chips and count
// (pages/list.ts), and the same remembered set (pages/all.ts), so a filter set on either is set on both.
//
// The server draws the first frame, and without script every mark, number and control is a link to the state it makes.
// The page's script (map/place-client.ts, kind 'tab') moves the map in place, counts what is in view as it moves, opens
// a home's card and Best here in place, and keeps the view in the address.

import type { Env } from '../env.ts';
import { hinted, pageHere, pageHunt, placesOf, searchOf, tagOf, type Who } from '../people.ts';
import { forPlaces, MAP, query, readFilters, type Filters } from '../lib/filters.ts';
import { rideLimit, type Place as HuntPlace } from '../lib/places.ts';
import { CHEVRON_LEFT, CROSS, count, esc, euro, fragment, label, notFound, page, photo, place, STATUS_LABEL, streetLine, text, TIER_LABEL } from '../lib/html.ts';
import { townOf } from '../lib/places.ts';
import { readFit, scoreLine, spreadWords, standLine } from '../lib/draw.ts';
import { addressPath, buildingOf } from '../lib/fold.ts';
import { MAP_CSS } from '../lib/map-style.ts';
import { itsSun, readDots } from '../lib/sun-map.ts';
import { SUNMAP_CSS } from '../lib/sun-map-style.ts';
import { K as SUN } from '../lib/sun.ts';
import { PHONE_WINDOW } from '../lib/place-style.ts';
import { COVERS } from '../map/cover.ts';
import { placeKit, type Box, type Keep, type Pt, type Spot, type Town, type View } from '../map/place-kit.ts';
import { lambertKit } from '../map/lambert.ts';
import { TOWN_AT } from '../map/towns.ts';
import {
  mapHomes, MARKS, parseList, postcodes, propertyView, rowsOf, scoreSpread, tallyHomes, huntsMarks, unreadMarks, unreadOf, type MapHomes,
} from '../store.ts';
import { HOLD, specOf } from '../tiles.ts';
import { keepHunt, MAP_COOKIE, remember, toLast } from './all.ts';
import { countedOf, filterCtx, filtersOf, filterForm, phoneFilters, readOf, row, tierLinks, type Reader } from './list.ts';
import { crewOf } from '../crew.ts';
import { roomAsked, SHEET, sunAsked, sunBack, sunHomeOf, sunSheet, sunSwitch, sunWords } from './map-sun.ts';
import { creditHtml, ZMAX, viewAsked } from './place.ts';
import { MARK_LABEL, sideSaid, tagList } from './property.ts';
import { WORK_PATH } from '../map/ground-work.ts';
import type { Seen } from '../map/sun-sheet.ts';
import { railState } from './settings.ts';
import { countsOf, huntHead, huntName } from './switch.ts';
import { payOf, splitWords } from '../lib/price.ts';

const KIT = placeKit(COVERS);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The map in grey: OpenStreetMap Belgium's, under the GRB close in, as the place's wider view draws it. */
const STACK = ['osm-be', 'plan-grey'].map((k) => specOf(k)!);
/** What the sun map lays on the ground: a map, the photo from the air, the roads' noise and where rain floods (map/ground.ts). */
const { toLambert } = lambertKit();
const LAID = { map: STACK, aerial: ['cloudless', 'aerial'].map((k) => specOf(k)!), noise: ['noise', 'noise-bxl'].map((k) => specOf(k)!), flood: [specOf('flood')!] };
/** What the server's first frame covers: a Mac's map, and a phone's (place-style.ts .cv shows one of the two). */
const COVER: Box = { w: 1440, h: 1100 };
const PHONE: Box = { w: PHONE_WINDOW.w, h: PHONE_WINDOW.h - 56 };
/** The part of a phone's map nothing lies over, round its middle, as the server takes it: 393 by 604 px (Safari's
 *  window less the tabs), less the panel at the top (about 170 px) and 24 px in from the edges. The server opens on its
 *  homes in it and numbers the best in it; the page's script fits them again in the frame there is. */
const FREE: Keep = { x0: -172, y0: -110, x1: 172, y1: 278 };
const LETTER: Record<string, string> = { opportunity: 'o', maybe: 'm', no: 'x', none: 'u' };
const fmt = (k: number) => count(k);

/** The view words of the map's address, as the page's script writes them (tabAddr): its zoom and middle, Best here, the
 *  home whose card is open, and the towns whose list of homes with a hidden address is open. */
function viewWords(z: number, at: Pt, best: boolean, tap: string | null, town: string | null = null): Record<string, string> {
  const out: Record<string, string> = { zoom: String(Math.round(z * 100) / 100), at: `${Number(at[0].toFixed(6))},${Number(at[1].toFixed(6))}` };
  if (best) out.best = '1';
  if (tap) out.tap = tap;
  if (town) out.town = town;
  return out;
}
/** `town=2800` or `town=2800,2801`: the towns whose list is open, as postcodes the site knows the place of, or none. */
const TOWNS = /^\d{4}(?:,\d{4}){0,19}$/;
function townsAsked(raw: string | null): string[] {
  if (!raw || !TOWNS.test(raw)) return [];
  return [...new Set(raw.split(','))].filter((pc) => TOWN_AT[pc] !== undefined);
}
/** The towns whose homes hide their address, as the map draws them: the postcode, its name, where its badge goes, each
 *  home's verdict letter, and the town's outline (map/towns.ts). */
function townsOf(homes: MapHomes): Town[] {
  return (homes.towns ?? []).flatMap((t) => {
    const at = TOWN_AT[t.pc];
    return at ? [[t.pc, townOf(t.pc) ?? t.pc, at.at[0], at.at[1], t.tones, at.ring] as Town] : [];
  });
}

/** An address of the map with the view, the home and the sun that `url` names, or null where it names no view. */
function withView(to: string, url: URL): string | null {
  const q = url.searchParams, at = viewAsked(q), its = q.get('tap') ?? '', out = new URL(to, url);
  if (at.z === undefined || !at.at) return null;
  for (const [k, v] of Object.entries({ ...viewWords(at.z, at.at, q.get('best') === '1', ID.test(its) ? its : null), ...sunWords(sunAsked(q, Date.now())) })) out.searchParams.set(k, v);
  return out.pathname + out.search;
}

/** `?last=1`, the tab's link: to the filters he last had (All homes' cookie: pages/all.ts), and when the map was last
 *  left with those very filters, to its view, its Best here and its card as he left them (the page's own cookie,
 *  written by its script: map/place-client.ts tabRemember). Every word is read by the site's rules before it is
 *  followed: never a place to go, and never shown. */
export function toLastMap(request: Request, url: URL): Response | null {
  const res = toLast(request, url, MAP);
  if (!res) return null;
  const to = res.headers.get('location') ?? MAP.path;
  // From a home's page to its sun: his last filters, and the view and the moment the link itself names.
  const own = sunAsked(url.searchParams, Date.now()) && withView(to, url);
  if (own) { res.headers.set('location', own); return res; }
  const found = (request.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${MAP_COOKIE}=`));
  if (!found) return res;
  let kept: URLSearchParams;
  try {
    kept = new URLSearchParams(decodeURIComponent(found.slice(MAP_COOKIE.length + 1)));
  } catch {
    return res;
  }
  const f = readFilters(kept, MAP);
  if (typeof f === 'string' || query({ ...f, page: 1 }, MAP) !== to) return res;
  const v = viewAsked(kept);
  if (v.z === undefined || !v.at) return res;
  const tap = kept.get('tap') ?? '', town = townsAsked(kept.get('town')).join(','), sun = sunAsked(kept, Date.now());
  res.headers.set('location', query(f, MAP, { ...viewWords(v.z, v.at, kept.get('best') === '1', ID.test(tap) ? tap : null, town || null), ...sunWords(sun && { ...sun, back: false }) }));
  return res;
}

/** The spots, each with its news (4) where any of its homes is unread; where it is of several, the ids of the others. */
function spotsOf(homes: MapHomes, unread: Set<string>): Spot[] {
  return homes.spots.map((s, i) => {
    const ids = homes.ids[i]!, fresh = ids.some((id) => unread.has(id));
    return ids.length > 1 ? [s[0], s[1], s[2], fresh ? s[3] | 4 : s[3], s[4], s[5], ids.filter((id) => id !== s[0])] : fresh ? [s[0], s[1], s[2], s[3] | 4, s[4], s[5]] : s;
  });
}

/** The map tab, or (`listed`: his page's script, x-live: map, after a filter changed in place: lib/html.ts relist) its
 *  filters and panel alone, with the homes they show. */
export async function renderMap(request: Request, url: URL, env: Env, who: Who, now: number, listed = false): Promise<Response> {
  const last = toLastMap(request, url);
  if (last) return keepHunt(last, url);
  const read = filtersOf(url, MAP);
  if (read instanceof Response) {
    // A filter sent without script goes on to the short address: with the view and the sun it was chosen in.
    const to = read.headers.get('location'), own = to && withView(to, url);
    if (own) read.headers.set('location', own);
    return read;
  }
  const hunt = pageHunt(who);
  // The hunt's places (people.ts placesOf): its rows' km, its "How far" filters.
  const huntPlaces = placesOf(who, hunt);
  const fit = forPlaces(read.f, huntPlaces, MAP);
  if (typeof fit === 'string') return text(fit, 400);
  // The list's hunt, on every address the map makes, for someone in two or more (lib/filters.ts Filters.c).
  const f = { ...fit, c: tagOf(who, hunt) };
  // Its search and places, as whoIs read them: the map draws the homes in them.
  const search = searchOf(who, hunt);
  const on = { hunt, search, places: huntPlaces };
  const q = url.searchParams;
  const asked = viewAsked(q);
  const bestOn = q.get('best') === '1';
  // Its other side: the sun over the same homes, at the moment the address names (pages/map-sun.ts).
  const sun = sunAsked(q, now), moment = sun ?? sunAsked(new URLSearchParams('sun=now'), now)!;

  // Every hunt's marks (store.ts huntsMarks): for the rail, and for the switch's count in the top bar,
  // which the map's part alone redraws too.
  const everyHunt = huntsMarks(env, who, now);
  const marked = everyHunt.then((m) => m.get(hunt)!);
  // Who is in the hunt (crew.ts), read with the rest: a row names whoever overruled him by it.
  const [homes, tallies, places, rail, marks, crew] = await Promise.all([
    mapHomes(env, { ...f, ...on }), tallyHomes(env, { ...f, ...on }), postcodes(env),
    listed ? Promise.resolve(null) : railState(env, who, now, { marks: everyHunt }), marked, crewOf(env, hunt),
  ]);
  const reader = { crew, me: who.person.id, tag: tagOf(who, crew.hunt), rideKm: rideLimit(huntPlaces) };
  const unread = new Set(unreadOf(marks, now).map((u) => u.id));
  const spots = spotsOf(homes, unread);
  // The towns whose homes hide their address; the ones whose list is open, of those; a card of one of their homes.
  const towns = townsOf(homes);
  const opened = townsAsked(q.get('town')).filter((pc) => towns.some((x) => x[0] === pc));
  const town = opened.length ? opened.join(',') : null;
  const hiddenIds = new Set((homes.towns ?? []).filter((x) => opened.includes(x.pc)).flatMap((x) => x.ids));
  const asked0 = q.get('tap');
  // In the sun any home can be picked: he may come from the page of one that these filters leave out.
  const tap = spots.some((s) => s[0] === asked0) || (asked0 !== null && (hiddenIds.has(asked0) || (sun !== null && ID.test(asked0)))) ? asked0 : null;

  // The view the address asks for, or every home in a phone's free frame.
  const fitted = KIT.fitAll(spots.map((s): Pt => [s[1], s[2]]), FREE, 8, 16);
  const view: View = KIT.clampView({ lat: asked.at?.[0] ?? fitted.lat, lon: asked.at?.[1] ?? fitted.lon, z: asked.z ?? fitted.z }, ZMAX, HOLD);
  const at: Pt = [view.lat, view.lon];
  const href = (o: { z?: number; best?: boolean; tap?: string | null; town?: string | null; sun?: Record<string, string> }) =>
    query(f, MAP, { ...viewWords(o.z ?? view.z, at, o.best ?? bestOn, o.tap === undefined ? tap : o.tap, o.town === undefined ? town : o.town), ...(o.sun ?? sunWords(sun)) });
  // Every filter's link and form keeps the view and Best here (with script, the view he moved to: lib/html.ts relist), and in the sun
  // the moment and the home that is picked.
  const keep = { ...viewWords(view.z, at, bestOn, sun ? tap : null), ...sunWords(sun && { ...sun, back: false }) };
  const ctx = filterCtx(f, MAP, keep, search.scope.price_max, countedOf(f, tallies), huntPlaces);

  const iv = KIT.inView(spots, view, FREE);
  const any = f.tier.length > 0;
  const legend = tierLinks(ctx).map((l) => {
    const t = LETTER[l.tier]!, shown = !any || l.on;
    return `<a class="${t}${l.on ? ' on' : ''}${shown ? '' : ' off'}" href="${esc(l.href)}" aria-pressed="${l.on}"><span class="tm-dot ${t}"></span>${
      shown ? `<b data-n="${t}">${fmt(iv.n[t] ?? 0)}</b> ` : ''}${esc(l.words)}</a>`;
  }).join('');
  const most = Math.max(1, ...iv.bins);
  const allHref = query({ ...f, page: 1 }, { ...MAP, path: '/all' });
  // The line under the count: the homes of the towns here whose ads hide their address, a link to their list.
  const here = KIT.townsHere(towns, view, FREE), words = KIT.hiddenWords(here), herePcs = here.map((x) => x[0]).join(',');
  const hereOpp = here.some((x) => x[4].includes('o'));
  const line = `<a class="tm-hid" data-towns="${esc(herePcs)}" href="${esc(href({ town: herePcs || null, tap: null }))}"${words ? '' : ' hidden'}>`
    + `<i class="tm-ho"${hereOpp ? '' : ' hidden'}></i><span>${esc(words)}</span></a>`;
  // For two or more hunts the top bar starts with an h1 of a list's shape: whose homes, and the switch.
  // The sun of the home that is picked, or of those in view. The page's script has its own of a page whose filters changed.
  const [picked, dots] = sun && !listed ? await Promise.all([tap ? sunHomeOf(env, who, tap) : null, readDots(env, now).then((d) => SHEET.dotsOf(d.text!))]) : [null, null];
  const [az, alt] = SUN.sunAt(moment.day, moment.t, ...(view.lat ? [view.lat, view.lon] as const : SHEET.MID));
  const seen: Seen = { lit: 0, of: 0, not: 0 }, same = picked ? SHEET.nextOf(picked, SHEET.mates(picked, spots, toLambert)) : null;
  if (dots && !picked) for (const s of KIT.spotsIn(spots, view, FREE)) SHEET.tone([s[0], ...(s[6] ?? [])], dots, az, alt, seen);
  const toSun = (o: Record<string, string> = {}, more: { tap?: string } = {}) => href({ ...more, town: null, best: false, sun: { ...sunWords({ ...moment, back: false }), ...o } });
  const sheet = sunSheet({ home: picked, room: roomAsked(picked, moment.room), day: moment.day, t: moment.t, seen: dots ? seen : null, here: same, from: moment.back }, (words) => toSun(words),
    { dots: MAP.path + '/sun', one: `${MAP.path}/sun?${tagOf(who, hunt) ? `c=${hunt}&` : ''}id=`, work: WORK_PATH, zmax: ZMAX, hold: HOLD, layers: LAID, home: picked,
      // As on a home's map (pages/place.ts waysOf): a place with a pinned location is on no map, and its spot in no page. Its name is.
      places: huntPlaces.filter((p) => p.points.every((q) => q.from)).map((p) => [p.name, p.limitKm, p.points.map((q) => [q.name, q.lat, q.lon])]),
      unseen: huntPlaces.filter((p) => !p.points.every((q) => q.from)).map((p) => p.name) });
  const head = who.hunts.length > 1 ? `${huntHead(who, 'Map', countsOf(await everyHunt, now), hunt)}\n` : '';
  const top = `<section class="tm-top" data-relist aria-label="Filters, and the homes in view">
${head}<script type="application/json" class="tm-pts">${JSON.stringify(spots).replace(/</g, '\\u003c')}</script>
<script type="application/json" class="tm-towns">${JSON.stringify(towns).replace(/</g, '\\u003c')}</script>
${filterForm(ctx, places, false)}
<div class="tm-vw"><div class="ms-bar">${sun?.back ? sunBack(picked) : ''}${phoneFilters(ctx, places)}${sunSwitch(sun !== null, href({ sun: {} }), href({ town: null, best: false, sun: { sun: 'now' } }))}</div>
<div class="tm-h"><span><b data-n="homes">${fmt(iv.homes)}</b> <span data-n="word">${iv.homes === 1 ? 'home in view' : 'homes in view'}</span></span><span class="tm-best"${
  iv.best === null ? ' hidden' : ''}>best <b>${iv.best ?? ''}</b></span><a class="tm-bh" data-best href="${esc(href({ best: !bestOn, tap: null }))}" aria-pressed="${bestOn}">Best here</a></div>
<div class="tm-bar" aria-hidden="true">${['o', 'm', 'u', 'x'].map((t) => `<i class="${t}" style="flex-grow:${iv.n[t] ?? 0}"${iv.n[t] ? '' : ' hidden'}></i>`).join('')}</div>
<div class="tm-lg" role="group" aria-label="Judged as">${legend}</div>
${line}
<div class="tm-hist" aria-hidden="true">${iv.bins.map((b, i) => `<i class="${iv.tone[i]}" style="height:${Math.round((b / most) * 100)}%"></i>`).join('')}</div>
<div class="tm-ax" aria-hidden="true"><span>Score 40</span><span>The scores in view</span><span>84+</span></div>${
  homes.off ? `\n<p class="tm-off">${homes.off === 1 ? '1 home has' : `${fmt(homes.off)} homes have`} no place to draw: <a href="${esc(allHref)}">in All homes</a></p>` : ''}
${sheet}</div></section>`;
  if (listed) return remember(fragment(top), f);

  // The best in view as the server sees it, for the Mac's list and Best here's strip; the card of the home tapped.
  const ids = sun ? [] : KIT.bestOf(spots, view, FREE, [], 10);
  const tapSpot = tap ? spots.find((s) => s[0] === tap) : undefined;
  const back = tap && hiddenIds.has(tap) && town ? { href: href({ tap: null }), name: opened.length === 1 ? townOf(opened[0]!) ?? opened[0]! : 'The list' } : null;
  const [cards, card] = sun ? [[], ''] : await Promise.all([rowsOf(env, on, ids, undefined, who.person.owner),
    tap ? cardOf(env, hunt, tap, tapSpot ? tapSpot[4].length : 1, href({ tap: null, town: null }), back, tagOf(who, hunt))
      : town ? townList(env, on, homes, opened, href({ tap: null, town: null }), (id) => href({ tap: id }), unread, new Map(marks.rows.map((u) => [u.id, u])), reader, who.person.owner) : '']);
  const news = new Map(marks.rows.map((u) => [u.id, u]));
  const rows = cards.map((c, i) => row(c, href({ tap: c.id, town: null }), { read: readOf(c, unread, news, reader), n: i + 1 })).join('');

  const zoom = (to: number | null, sign: string, words: string) => (to === null
    ? `<span class="off" aria-hidden="true">${sign}</span>` : `<a href="${esc(href({ z: to }))}" aria-label="${words}">${sign}</a>`);
  const laid = (cover: Box) => KIT.shown(STACK, view, cover).map((s) => KIT.tileImgs(s, view, cover, 'b', true)).join('');
  const credits = KIT.shown(STACK, view, COVER).map((s) => s.credit).join(', ');
  const cfg = {
    kind: 'tab', url: true, path: MAP.path, view, near: view, area: view, zmax: ZMAX, hold: HOLD, box: FREE_BOX, cover: COVER,
    state: { layer: 'map', noise: false, flood: false, tap }, stacks: { map: STACK }, noise: null, flood: null, feat: null,
    aria: { map: 'Map of the homes these filters show' }, mid: null, others: null, best: bestOn, card: '/all/map/home/', rows: '/all/map/rows',
    towns: '/all/map/towns', town,
  };
  const mapHtml = `<div class="tm-map map base grey" role="img" aria-label="Map of the homes these filters show" data-map="${esc(JSON.stringify(cfg))}">`
    + `<div class="cv cvw">${laid(COVER)}</div><div class="cv cvn">${laid(PHONE)}</div>`
    + KIT.svgOpen(COVER) + KIT.drawTab(spots, { tap, best: bestOn ? ids : [], lit: -1, towns, town, ...(dots ? { sun: (s: Spot) => SHEET.tone([s[0], ...(s[6] ?? [])], dots, az, alt) } : {}) }, view, COVER, [],
      (id) => href({ tap: id, town: null, ...(sun ? { sun: sunWords({ ...sun, room: '', back: false }) } : {}) }),
      (pcs) => href({ town: pcs, tap: null })) + '</svg>'
    + `<div class="zm">${zoom(view.z < ZMAX ? Math.min(ZMAX, KIT.pressed(view.z, 1)) : null, '+', 'Closer')}${zoom(view.z > 1 ? KIT.pressed(view.z, -1) : null, '−', 'Further')}</div>`
    + `<div class="mfoot">${KIT.scaleSvg(view.lat, view.z)}<small class="attr">${creditHtml(credits)}</small></div></div>`;
  const side = `<aside class="tm-side" aria-label="The best in view"><div class="tm-list"><h2 class="tm-lh">The best in view</h2>
<p class="tm-sub">Yours first, then the judges' order.</p><p class="tm-none"${ids.length ? ' hidden' : ''}>No home of yours, no opportunity and no maybe in view.</p>
<ol class="rows tm-rows" data-ids="${esc(ids.join(','))}">${rows}</ol></div>
<div class="tm-card"${sun ? ' hidden' : tap ? ` data-id="${esc(tap)}"` : town ? ` data-town="${esc(town)}"` : ' hidden'}>${card}</div></aside>`;
  const body = `<div class="tm${bestOn && !sun ? ' best' : ''}${sun ? ` insun${sun.back && picked ? ' from' : ''}` : tap || town ? ' carded' : ''}">${mapHtml}\n${side}\n${top}</div>`;
  return remember(page('Map', body, 200, true, { active: 'map', bodyClass: 'tabmap', rail: rail ?? undefined, css: MAP_CSS + SUNMAP_CSS, hunt, list: true, several: who.hunts.length > 1,
    huntName: huntName(who, hunt) }), f);
}
/** The frame the drawing keeps its words in, as the place's maps have one: here the whole frame, whatever it is. */
const FREE_BOX: Box = { w: 2000, h: 2000 };

/** A home tapped on the map, its card: its photo, place and price, the facts and the verdict's word, what sets it
 *  apart, its score among his homes, the judge's rows, the red flags and what he gives up; how many homes share its
 *  address (`n`, those the filters show), and the ways to the home and to its own map. `close`: the map without it.
 *  `tag`: the map's hunt, for someone in two or more (people.ts tagOf), which each of its ways opens on. */
async function cardOf(env: Env, hunt: string, id: string, n: number, close: string, back: { href: string; name: string } | null = null, tag?: string): Promise<string> {
  const v = await propertyView(env, hunt, id);
  if (!v) return '';
  const p = v.property as Record<string, unknown>;
  const verdict = v.verdict as Record<string, unknown> | null;
  const tier = verdict ? String(verdict.tier) : 'none';
  const score = verdict && typeof verdict.score === 'number' ? verdict.score : null;
  const spread = score !== null && tier !== 'none' ? await scoreSpread(env, hunt, id, score) : null;
  const fit = verdict ? readFit(verdict.fit) : null;
  const stand = verdict ? standLine((verdict.standout as string | null) ?? null, verdict.fit) : null;
  // As its row names it: the street and number, never the box (the home's page says it).
  const name = streetLine({ street: p.street, number: p.number }) || place(p.postcode) || 'The home';
  const facts = [
    p.status !== 'for_sale' ? `<span class="state ${esc(p.status)}">${label(STATUS_LABEL, p.status)}</span>` : '',
    p.postcode && streetLine(p as { street?: unknown }) ? `<span>${esc(place(p.postcode))}</span>` : '',
    typeof p.bedrooms === 'number' ? `<span>${esc(p.bedrooms)} bed</span>` : '',
    typeof p.living_m2 === 'number' ? `<span>${esc(p.living_m2)} m²</span>` : '',
  ].join('');
  const building = typeof p.address_key === 'string' ? addressPath(buildingOf(p.address_key)) : null;
  const split = splitWords(p);
  const flags = verdict ? parseList(verdict.red_flags) : [], gives = verdict ? parseList(verdict.tradeoffs) : [];
  const home = `/p/${encodeURIComponent(id)}`, c = hinted(tag);
  // An ad that hides its address: the card says so, and the home has no map of its own to open.
  const placed = typeof p.lat === 'number' && typeof p.lon === 'number';
  const hidden = !placed && !streetLine(p as { street?: unknown }) ? `<p class="tm-hidn">The ad hides the address: it gives ${esc(place(p.postcode) || 'no postcode')} and nothing finer.</p>` : '';
  return `<div class="tm-ct">${back ? `<a class="back tm-back" href="${esc(back.href)}">${CHEVRON_LEFT}${esc(back.name)}</a>` : ''}<span class="tm-grab" aria-hidden="true"></span><a class="tm-x" href="${esc(close)}" aria-label="Close">${CROSS}</a></div>
${photo(p.main_photo) ? `<a class="tm-pic" href="${home}${c}" tabindex="-1">${photo(p.main_photo)}</a>` : ''}
<div class="tm-t1"><h3><a href="${home}${c}">${esc(name)}</a></h3><span class="tm-pr">${typeof p.price === 'number' ? esc(euro(payOf(p) ?? p.price)) : '<span class="faint">No price</span>'}</span></div>${split ? `<p class="tm-pays">${esc(split)}</p>` : ''}
<div class="tm-t2">${facts}<span class="tw ${esc(tier)}">${label(TIER_LABEL, tier)}${score !== null && tier !== 'none' ? ` ${esc(score)}` : ''}</span></div>
${stand ? `<p class="tm-so">${esc(stand.text)}</p>` : ''}${spread && score !== null ? `<div class="tm-sc">${scoreLine(score, spread, tier)}<p class="tm-spread">${esc(spreadWords(spread))}</p></div>` : ''}
${fit ? `<ul class="mkr tm-fit">${MARKS.map((k) => `<li class="r"><span class="k">${esc(MARK_LABEL[k] ?? k)}</span>${sideSaid(v, fit, k)}</li>`).join('')}</ul>` : ''}
${flags.length ? `<h4 class="vh">Watch out</h4>${tagList('r', '!', flags)}` : ''}${gives.length ? `<h4 class="tm-gh">You give up</h4>${tagList('m', '−', gives.slice(0, 3))}` : ''}
${n > 1 && building ? `<p class="tm-many"><a href="${esc(`${building}?from=all${hinted(tag, true)}`)}">${n} homes at this address</a></p>` : ''}
${hidden}<div class="tm-acts"><a class="btn" href="${home}${c}">Open the home</a>${placed ? `<a class="btn quiet" href="${home}/map${c}">Its map</a><a class="btn quiet" data-sun-of="${esc(id)}" href="${esc(itsSun(id, p.lat as number, p.lon as number, tag))}">Its sun</a>` : ''}</div>`;
}

/** The homes of towns whose ads hide their address (a town's badge, or the line under the count, tapped): what they are,
 *  why the map cannot place them closer, and their rows in the map's order, town by town; each row opens its card. */
async function townList(env: Env, on: { hunt: string; places: HuntPlace[] }, homes: MapHomes, pcs: string[], close: string, rowHref: (id: string) => string,
  unread: Set<string>, news: Parameters<typeof readOf>[2], reader: Reader, pairs: boolean): Promise<string> {
  const towns = pcs.map((pc) => (homes.towns ?? []).find((x) => x.pc === pc)).filter((x): x is NonNullable<typeof x> => !!x);
  const cards = new Map((await rowsOf(env, on, towns.flatMap((x) => x.ids), undefined, pairs)).map((c) => [c.id, c]));
  const k = towns.reduce((s, x) => s + x.ids.length, 0), o = towns.reduce((s, x) => s + x.tones.split('o').length - 1, 0);
  const name = (pc: string) => townOf(pc) ?? pc;
  const one = towns.length === 1 ? towns[0]! : null;
  const head = one ? `${fmt(k)} ${k === 1 ? 'home' : 'homes'} in ${name(one.pc)} ${k === 1 ? 'hides its' : 'hide their'} address` : `${fmt(k)} homes here hide their address`;
  const why = (one ? (k === 1 ? `Its ad gives the postcode ${one.pc} and nothing finer, so the map cannot place it closer than ${name(one.pc)}.`
    : `Their ads give the postcode ${one.pc} and nothing finer, so the map cannot place them closer than ${name(one.pc)}.`)
    : 'Their ads give the postcode and nothing finer, so the map cannot place them closer than their town.')
    + (o && k > 1 ? (o === 1 ? ' One of them is an opportunity.' : ` ${fmt(o)} of them are opportunities.`) : '');
  const rowsOfTown = (ids: string[]) => `<ol class="rows tm-trows">${ids.map((id) => cards.get(id)).filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => row(c, rowHref(c.id), { read: readOf(c, unread, news, reader) })).join('')}</ol>`;
  return `<div class="tm-ct"><span class="tm-grab" aria-hidden="true"></span><a class="tm-x" href="${esc(close)}" aria-label="Close">${CROSS}</a></div>
<h2 class="tm-th">${esc(head)}</h2><p class="tm-why">${esc(why)}</p>
${one ? rowsOfTown(one.ids) : towns.map((x) => `<h3 class="tm-tg">${esc(name(x.pc))} <span>${x.pc}, ${fmt(x.ids.length)}</span></h3>${rowsOfTown(x.ids)}`).join('\n')}`;
}

/** `GET /all/map/home/{id}?n=`: a home's card alone, for the page's script to open in place (`n`: the homes of its spot). */
export async function renderMapHome(env: Env, who: Who, id: string, url: URL): Promise<Response> {
  if (!ID.test(id)) return text('unknown home', 400);
  const n = Number(url.searchParams.get('n') ?? '1');
  // Opened from a town's list (`town`): its way back to that list.
  const pcs = townsAsked(url.searchParams.get('town')), town = pcs.join(',');
  const tag = tagOf(who, pageHunt(who));
  const back = town ? { href: `${MAP.path}?town=${town}${hinted(tag, true)}`, name: pcs.length === 1 ? townOf(pcs[0]!) ?? pcs[0]! : 'The list' } : null;
  const html = await cardOf(env, pageHunt(who), id, Number.isInteger(n) && n >= 1 && n <= 999 ? n : 1, `${MAP.path}${hinted(tag)}`, back, tag);
  return html ? fragment(html) : notFound();
}

/** `GET /all/map/rows?id=…`: the rows of the best in view (1 to 10 homes, in their order), numbered, each a link to its
 *  card on the map, for the Mac's list and Best here's strip. */
export async function renderMapRows(env: Env, who: Who, url: URL, now: number): Promise<Response> {
  const ids = url.searchParams.getAll('id');
  if (!ids.length || ids.length > 10 || !ids.every((id) => ID.test(id)) || new Set(ids).size !== ids.length) return text('unknown homes', 400);
  const [cards, marks, crew] = await Promise.all([rowsOf(env, { hunt: pageHunt(who), places: placesOf(who) }, ids, undefined, who.person.owner), unreadMarks(env, pageHere(who), now), crewOf(env, pageHunt(who))]);
  const unread = new Set(unreadOf(marks, now).map((u) => u.id)), news = new Map(marks.rows.map((u) => [u.id, u]));
  const reader = { crew, me: who.person.id, tag: tagOf(who, crew.hunt), rideKm: rideLimit(placesOf(who)) };
  return fragment(cards.map((c, i) => row(c, `${MAP.path}?tap=${encodeURIComponent(c.id)}`, { read: readOf(c, unread, news, reader), n: i + 1 })).join(''));
}

/** `GET /all/map/towns?town=…` with the map's filters: the list of the homes of these towns whose ads hide their address,
 *  for the page's script to open in place. Refused for a town that is not a postcode, and not found for one whose homes
 *  these filters do not show (the filters changed meanwhile: the page goes to the address instead). */
export async function renderMapTowns(env: Env, who: Who, url: URL, now: number): Promise<Response> {
  const read = readFilters(url.searchParams, MAP);
  if (typeof read === 'string') return text(read, 400);
  const raw = url.searchParams.get('town');
  if (!raw || !TOWNS.test(raw)) return text('unknown towns', 400);
  const hunt = pageHunt(who);
  const places = placesOf(who, hunt);
  const f = forPlaces(read, places, MAP);
  if (typeof f === 'string') return text(f, 400);
  const [homes, marks, crew] = await Promise.all([mapHomes(env, { ...f, hunt, search: searchOf(who, hunt), places }), unreadMarks(env, pageHere(who), now), crewOf(env, hunt)]);
  const pcs = townsAsked(raw).filter((pc) => (homes.towns ?? []).some((x) => x.pc === pc));
  if (!pcs.length) return notFound();
  const unread = new Set(unreadOf(marks, now).map((u) => u.id)), news = new Map(marks.rows.map((u) => [u.id, u]));
  const town = pcs.join(',');
  return fragment(await townList(env, { hunt, places }, homes, pcs, listAddr(f), (id) => listAddr(f, { tap: id, town }), unread, news, { crew, me: who.person.id, tag: tagOf(who, hunt) }, who.person.owner));
}
const listAddr = (f: Filters, extra: Record<string, string> = {}) => query(f, MAP, extra);
