// The place, drawn. One figure in The numbers, at one scale for every home: where it is, the way
// to the centre and the station, the plot, what the street sounds like and whether rain floods
// it. "Open the map" goes to /p/{id}/map, a full map for looking into the place. Both are maps
// to move in: the page's script (map/place-client.ts) moves them, zooms them and switches their
// layers in place, with no page load, and keeps the view in the address. The first view is drawn
// here, with the same code the script draws with (map/place-kit.ts), and without script every
// control is still a link to the state it makes. Facts come from the place table, tiles from the
// site's own /tiles/: no map provider is asked anything by his browser. (One picture here does
// come from outside: the photo on a tapped home's card, from the portal that published it, as
// photos do everywhere on the site.) Every number in a style or an SVG attribute is one computed
// here.

import type { Env } from '../env.ts';
import { hinted, placesOf, tagOf, type Who } from '../people.ts';
import { hintOf } from '../shown.ts';
import { homeHuntOf } from './strip.ts';
import { CHEVRON_LEFT, esc, euro, notFound, page, photo, place as placeName, present, saidTwice, seeOther, streetLine, streetOf, TIER_LABEL } from '../lib/html.ts';
import {
  dbMid, dbWords, FLOOD, inBelgium, nearestWords, noBand, NOISE_BANDS, NOISE_BANDS_BXL, NO_OTHERS, othersOf, placeOf, rainShort, rainWords,
  type Band, type Noise, type Other, type Others, type Readings,
} from '../lib/place.ts';
import { PHONE_WINDOW } from '../lib/place-style.ts';
import { distances, kmTo, pointWords, spoken, tenthsBy, type Place } from '../lib/places.ts';
import { kmBeside } from '../lib/draw.ts';
import { listed } from '../crew.ts';
import { nounOf } from '../lib/fold.ts';
import { COVERS } from '../map/cover.ts';
import { placeKit, type Box, type Feat, type Keep, type Spec, type State, type View, type Way } from '../map/place-kit.ts';
import { mergedInto, propertyView } from '../store.ts';
import { HOLD, specOf } from '../tiles.ts';
import { railState } from './settings.ts';
import { payOf } from '../lib/price.ts';

type Json = Record<string, unknown>;
type Pt = [number, number];
export type Layer = 'aerial' | 'map' | 'area';
const LAYER_NAMES: Array<[Layer, string]> = [['aerial', 'Aerial'], ['map', 'Map'], ['area', 'Area']];
export const layerOf = (v: string | null | undefined): Layer => (v === 'map' || v === 'area' ? v : 'aerial');
const KIT = placeKit(COVERS);
/** A number for markup: computed here, rounded, never NaN. */
const n = KIT.n;

export function creditHtml(text: string) { return esc(text).replaceAll('© OpenStreetMap contributors', '<a href="https://www.openstreetmap.org/copyright" rel="noreferrer noopener" target="_blank">© OpenStreetMap contributors</a>').replaceAll('tiles by Champs-Libres', 'tiles by <a href="https://www.champs-libres.coop" rel="noreferrer noopener" target="_blank">Champs-Libres</a>').replaceAll('CC BY-NC-SA 4.0', '<a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" rel="noreferrer noopener" target="_blank">CC BY-NC-SA 4.0</a>'); }

/** What each view draws, bottom first. Aerial: the satellite's picture of the world, under
 *  Flanders' own photos, which cover Brussels too. Map and Area: OpenStreetMap Belgium's open map
 *  at every zoom, under the GRB's grey map close in, for the parcels; the GRB is Flanders' alone.
 *  Area is the map in grey, with his other homes. Where the photos or the GRB have nothing, they
 *  are not asked for, and where they cover the frame the layer under them is not credited
 *  (map/cover.ts, KIT.shown). */
const STACKS: Record<Layer, Spec[]> = (() => {
  const map = ['osm-be', 'plan-grey'].map((k) => specOf(k)!);
  return { aerial: ['cloudless', 'aerial'].map((k) => specOf(k)!), map, area: map };
})();
/** No photo of Flanders reaches a home the run found outside Flanders and Brussels: what its Aerial is instead. */
const SATELLITE = 'No aerial photo reaches here: the Aerial is a satellite\'s picture, 10 m to a pixel.';
/** As close as any map goes: Flanders' photos and the GRB, to zoom 20. Out, as far as the world. */
export const ZMAX = 20;
/** The views a layer opens on: the figure at 17 and the opened map at 18 round the home; the
 *  wider view at 13, round the home and the two places it is measured from. */
const OPENS = { figure: 17, open: 18, area: 13 } as const;

/** A view the address asks for: `zoom`, from 0 to ZMAX in at most two decimals, and `at`, the
 *  middle as "lat,lon". Either may be missing; one that cannot be read is missing. */
export function viewAsked(q: URLSearchParams | undefined): { z?: number; at?: Pt } {
  const out: { z?: number; at?: Pt } = {};
  const z = q?.get('zoom') ?? '';
  if (/^\d{1,2}(\.\d{1,2})?$/.test(z) && Number(z) <= ZMAX) out.z = Number(z);
  const at = /^(-?\d{1,2}(?:\.\d{1,8})?),(-?\d{1,3}(?:\.\d{1,8})?)$/.exec(q?.get('at') ?? '');
  if (at && Math.abs(Number(at[1])) <= 85 && Math.abs(Number(at[2])) <= 180) out.at = [Number(at[1]), Number(at[2])];
  return out;
}
const viewAt = (p: Pt, z: number): View => ({ lat: p[0], lon: p[1], z });

/** The credit of every layer that shows in a frame, bottom first, as the map shows it: of the view's own stack (KIT.shown),
 *  then of what is laid over it. */
const creditsOf = (stack: Spec[], over: Array<Spec | null | false>, v: View, frame: Box): string[] =>
  [...KIT.shown(stack, v, frame), ...over.filter((s): s is Spec => !!s && KIT.tilesFor(s, v, frame).length > 0)].map((s) => s.credit);

/** What the page's script needs to move a map: the view, the views each layer opens on, the
 *  layers, what is drawn over it, and the words that name it. On the map element, as JSON. */
interface MapConfig {
  kind: 'figure' | 'open';
  /** Whether the view is kept in the page's address: the home's figure and the opened map; not the two side by side. */
  url: boolean;
  /** The opened map's own address, which its views are written on; the figure writes on the page's. */
  path: string | null;
  view: View; near: View; area: View; zmax: number; hold: typeof HOLD;
  box: Box; cover: Box;
  state: State;
  stacks: Record<Layer, Spec[]>;
  noise: Spec | null; flood: Spec | null;
  feat: Feat;
  aria: Record<string, string>;
  /** Where the map opens round the home at any zoom: on the front, or between it and the garden (centreOf). */
  mid: { front: Pt; garden: Pt | null };
  /** Where his other homes are fetched from when the script shows the wider view, when the page was drawn without
   *  them (they are read for the wider view alone: lib/place.ts othersOf reads thousands of rows); else null. */
  others: string | null;
}
const configAttr = (c: MapConfig) => ` data-map="${esc(JSON.stringify(c))}"`;

/** A part of a sheet that is shown in one state of the map and not in another: when it is shown,
 *  the element itself, marked; when not, kept in a template, inert, for the script to show in place. */
const part = (when: string, on: boolean, html: string): string =>
  (!html ? '' : on ? html.replace(/^<([a-z0-9]+)([^>]*)>/, `<$1$2 data-when="${when}">`) : `<template data-when="${when}">${html}</template>`);


/** What a home's map draws of its hunt's places: a numbered line to each of
 *  the first two public places, a place every location of which is from the site's list, to the nearest of them; and,
 *  by name, the places that have a pinned location, which no map draws. Only public locations are ever here: what is
 *  drawn, where a view opens and what the page's script is sent say nothing of a pinned one. No line to a place the
 *  home is at (within 50 m). None beyond 100 km of both cities, where distances gives no km. */
interface Ways { ways: Way[]; drawn: Array<{ n: number; name: string; nearest: string | null }>; pinned: string[] }
function waysOf(at: Pt, places: readonly Place[]): Ways {
  const out: Ways = { ways: [], drawn: [], pinned: [] };
  const near = distances(at[0], at[1], []) !== null;
  places.forEach((p, i) => {
    if (!p.points.every((q) => q.from)) { out.pinned.push(p.name); return; }
    if (!near || out.ways.length >= 2) return;
    const { km, nearest } = kmTo(p, at[0], at[1]);
    if (km < 0.05) return;
    out.ways.push({ n: i + 1, at: [nearest.lat, nearest.lon] });
    out.drawn.push({ n: i + 1, name: p.name, nearest: p.points.length > 1 ? pointWords(nearest) : null });
  });
  return out;
}
/** The note under the map: "Lines to 2, Station, and 3, Centre. None to School: its spot is kept private, so
 *  no map draws it.", and with no line, "No line to School: …". Nothing for a hunt with no places. The
 *  opened map draws its lines on Aerial and Map with nothing over them (`drawn`: whether it does now), so there its
 *  lines are a part the page's script shows and hides, by `data-when="ways"`. */
function waysNote(w: Ways, drawn: boolean | null = null): string {
  const lines = w.drawn.length ? `${w.drawn.length > 1 ? 'Lines' : 'A line'} to ${w.drawn.map((d) => `${d.n}, ${d.name}`).join(', and ')}.` : '';
  const one = w.pinned.length === 1;
  const none = w.pinned.length ? `${lines ? 'None' : 'No line'} to ${listed(w.pinned)}: ${one ? 'its spot is' : 'their spots are'} kept private, so no map draws ${one ? 'it' : 'them'}.` : '';
  if (!lines && !none) return '';
  if (drawn === null || !lines) return `<p class="mapnote">${esc([lines, none].filter(Boolean).join(' '))}</p>`;
  return none ? `<p class="mapnote">${part('ways', drawn, `<span>${esc(lines)} </span>`)}${esc(none)}</p>` : part('ways', drawn, `<p class="mapnote">${esc(lines)}</p>`);
}
/** The wider view's middle: between the home and the public places its lines go to. */
function areaMiddle(at: Pt, ways: Way[]): Pt {
  const all: Pt[] = [at, ...ways.map((w) => w.at)];
  return [all.reduce((n, p) => n + p[0], 0) / all.length, all.reduce((n, p) => n + p[1], 0) / all.length];
}
/** The stations among a hunt's public locations, for the figure's "2,5 km from Mechelen station". */
const stationsIn = (places: readonly Place[]) => places.flatMap((p) => p.points.filter((q) => q.from === 'station' && q.name !== null)
  .map((q) => ({ name: q.name!, lat: q.lat, lon: q.lon })));
/** His other homes, one dot an address, as a list folds them (lib/fold.ts): the homes at one street and number are
 *  one dot, and a home without a full address is a dot of its own. Nearest first, as they are read; a dot is named
 *  by its first home's id, which a tap on it names (?tap=). */
function dotsOf(others: Other[]): Other[][] {
  const by = new Map<string, Other[]>();
  for (const o of others) {
    const k = o.building ? `b:${o.building}` : `h:${o.id}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(o);
  }
  return [...by.values()];
}
/** A dot's price in words: a home's own, or the lowest of the homes at an address, "from" it when they differ. */
function dotPrice(homes: Other[]): string {
  const prices = homes.map((o) => o.price).filter((v): v is number => v !== null);
  if (!prices.length) return '';
  const low = Math.min(...prices);
  return `${prices.some((v) => v !== low) ? 'from ' : ''}${euro(low)}`;
}
/** His other homes, as the drawing names them: a dot of several homes by its address, without a flat's box. */
const othersFeat = (others: Other[]): Feat['others'] => dotsOf(others).map((homes) => {
  const o = homes[0]!;
  return homes.length === 1 ? { id: o.id, at: [o.lat, o.lon], name: streetLine(o) || 'A home', price: dotPrice(homes) }
    : { id: o.id, at: [o.lat, o.lon], name: streetLine({ street: o.street, number: o.number }) || 'An address', price: dotPrice(homes), n: homes.length };
});
/** Each dot's card, by the dot's id: a home's card, or the homes of an address, each its own card. `tag`: the
 *  hunt they are the homes of, for someone in two or more, which each card opens in, as a row of its list. */
const cardsOf = (others: Other[], tag?: string): Array<[string, string]> => dotsOf(others).map((homes) => {
  const o = homes[0]!;
  if (homes.length === 1) return [o.id, otherCard(o, tag)];
  const noun = nounOf(homes.map((h) => h.type));
  return [o.id, `<p class="cgrp">${esc(`${homes.length} ${noun}s at ${streetLine({ street: o.street, number: o.number }) || 'one address'}`)}</p>${homes.map((h) => otherCard(h, tag)).join('')}`];
});

/** A mark's symbol in the sheet, beside what was read there: hollow for the front, as its ring on the map; solid for
 *  the garden, as its dot. Decoration: the words beside it say front or garden. */
const SYMBOL = { front: '<i class="sy sy-f" aria-hidden="true"></i>', garden: '<i class="sy sy-g" aria-hidden="true"></i>' } as const;

// ---------------------------------------------------------------- the noise strip and the rain line

interface StripMark { band: [number, number | null] | null; cls: 'dot' | 'ring' | 'mk2'; label: string }

/** 40 to 80 dB, the noise map's own five bands from 55: for a home, a ring for the front and a filled dot for the
 *  garden, as the marks on its map and in the map's sheet; a dashed ring in the grey for "under 55 or not mapped".
 *  Side by side, a dot for the first home and a ring for the second (mk2), each named by its street. */
function strip(marks: StripMark[], w: number, aria: string, cls = ''): string {
  const lo = 40, hi = 80, y = 26;
  const x = (v: number) => 8 + ((Math.min(hi, Math.max(v, lo)) - lo) / (hi - lo)) * (w - 16);
  const bands = NOISE_BANDS.map(([v, c], i) => `<rect x="${n(x(v))}" y="${y - 5}" width="${n(x(i < 4 ? NOISE_BANDS[i + 1]![0] : hi) - x(v))}" height="10" fill="${c}" opacity=".9"/>`).join('');
  const placed: number[] = [];
  let lower = false;
  const mk = marks.map((m) => {
    const cx = m.band ? x(dbMid(m.band)) : x(48);
    // A label close to one before it goes a line lower. Two homes' streets are long, and close within 160 px; a home's
    // own "Garden" and "Front" are short, and touch within 48: both under 55 dB, in one band, or in the next.
    const close = placed.some((p) => Math.abs(p - cx) < (m.cls === 'mk2' ? 160 : 48));
    placed.push(cx);
    lower ||= close;
    const dy = close ? 40 : 24;
    const tx = cx < 40 ? 4 : cx > w - 40 ? w - 4 : cx;
    const anchor = cx < 40 ? 'start' : cx > w - 40 ? 'end' : 'middle';
    return `<circle cx="${n(cx)}" cy="${y}" r="7" class="${m.band ? m.cls : 'mq'}"/><text x="${n(tx)}" y="${y + dy}" text-anchor="${anchor}" class="dv">${esc(m.label)}</text>`;
  }).join('');
  const h = lower || (marks.length > 1 && marks.some((m) => m.cls === 'mk2')) ? 72 : 56;
  return `<svg class="db${cls}" role="img" aria-label="${esc(aria)}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<rect x="8" y="${y - 5}" width="${w - 16}" height="10" rx="2" class="db-q"/>${bands}`
    + `<text x="8" y="${y - 11}">quiet</text><text x="${n(x(55))}" y="${y - 11}" text-anchor="middle">55</text>`
    + `<text x="${n(x(70))}" y="${y - 11}" text-anchor="middle">70</text><text x="${w - 8}" y="${y - 11}" text-anchor="end">80 dB</text>${mk}</svg>`;
}

/** The strip for a noise that was read (lib/place.ts, noiseRead): never for one that was not. */
function noiseStrips(nz: Noise, region: string | null): string {
  const marks: StripMark[] = [];
  const words: string[] = [`front ${nz.front ? dbWords(nz.front) : noBand(region)}`];
  if (nz.garden !== undefined) {
    marks.push({ band: nz.garden, cls: 'dot', label: 'Garden' });
    words.push(`garden ${nz.garden ? dbWords(nz.garden) : noBand(region)}`);
  }
  marks.push({ band: nz.front, cls: 'ring', label: 'Front' });
  const aria = `Road noise, ${words.join(', ')}`;
  return strip(marks, 358, aria, ' dph') + strip(marks, 244, aria, ' dmac');
}

/** The rain would only say "not read yet": the line waits until there is something to say. */
const rainYet = (r: Readings | null) => rainWords(r)[1] === 'Rain: not read yet.';
/** Nor is the noise read yet: never looked up, or the last try failed. A row that would only say
 *  so waits, unseen, until there is something to say. */
const noiseYet = (r: Readings | null) => !r || (r.region !== null && r.precision === 'exact' && !r.noise && Boolean(r.error));

function rainLine(r: Readings | null, prefix?: string): string {
  const [colour, words, faint] = rainWords(r);
  const said = prefix ? words.replace(/^Rain: /, `${prefix}: `) : words;
  return `<p class="rain"><span class="sq${colour ? '' : ' nil'}"${colour ? ` style="background:${colour}"` : ''}></span><span${faint ? ' class="faint"' : ''}>${esc(said)}</span></p>`;
}

// ---------------------------------------------------------------- the figure

export interface Home { id: string; lat: unknown; lon: unknown; postcode: unknown; street: unknown; number?: unknown; box?: unknown }
// The lookup calls every unnumbered point "street", even when only the town is known.
function approximate(h: Home, r: Readings | null) {
  if (!r || r.precision === 'exact') return null;
  const street = streetOf(h.street);
  if (!(r.adStreet ?? street)) return { head: 'No street given', why: 'the ad gives no street', where: 'the location is approximate' };
  if (!street || r.precision === 'none' || present(h.number)) return { head: 'Location approximate', why: 'the location is not exact', where: 'the location is approximate' };
  return { head: `On ${street}, number not placed`, why: 'the agency gives the street, not the home', where: 'the location known to the street only' };
}

/** `others`: his other homes, read for the wider view only, and null when not read. */
export interface Figure { place: Readings | null; layer: Layer; others: Others | null; back: string; asked: { z?: number; at?: Pt };
  /** The page's hunt's places (people.ts placesOf): the numbered lines to its public ones, and its nearest station. */
  places: readonly Place[];
  /** The panel's hunt, for someone in two or more (people.ts tagOf): the map and the homes round it, which
   *  the figure links to, open on it. */
  tag?: string }

/** What the page of a home needs to draw its place: its readings, the layer and the view he chose,
 *  the hunt's other homes when it opens on the wider view (else the page's script fetches them when
 *  it shows that view: renderOthers), and the address the switch returns to without script. */
export async function figureFor(env: Env, hunt: string, id: string, url: URL | undefined, back: string | undefined, places: readonly Place[], tag?: string): Promise<Figure> {
  const layer = layerOf(url?.searchParams.get('place'));
  const [place, others] = await Promise.all([placeOf(env, id), layer === 'area' ? othersOf(env, hunt, id) : Promise.resolve(null)]);
  return { place, layer, others, back: back ?? `/p/${id}${hinted(tag)}`, asked: viewAsked(url?.searchParams), places, tag };
}

/** GET /p/{id}/others: his other homes, for the wider view the page's script shows in place: as the drawing names
 *  them, the words for how many are drawn, and each one's card for the opened map. What the page itself draws on
 *  the wider view, from the same read. The panel's hunt's homes, as /p/{id} takes it: the
 *  address's `c`, else the hunt that has the home. */
export async function renderOthers(env: Env, who: Who, id: string, url: URL): Promise<Response> {
  const hunt = hintOf(who, url) ?? await homeHuntOf(env, who, id);
  const all = await othersOf(env, hunt, id);
  const body = { others: othersFeat(all.homes), nearest: nearestWords(all), cards: Object.fromEntries(cardsOf(all.homes, tagOf(who, hunt))) };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json; charset=utf-8' } });
}

/** `base` with `?place=` set: the address of the figure on another layer, without script. */
function switchHref(base: string, layer: Layer): string {
  const u = new URL(base, 'https://house.invalid');
  u.searchParams.set('place', layer);
  return `${u.pathname}${u.search}#place`;
}

const PHONE: Box = { w: 342, h: 240 };     // the figure on the narrowest phone; lines and labels stay inside it
export const FIGURE_BOX = PHONE;
/** The foot of a figure, its scale bar and credit (place-style.ts .mfoot): 16 px of bar 12 px up, and under it, where
 *  the credit wraps, a line of 9,5 px words in 3 px of padding: a line's number would sit under the credit.
 *  What the server's drawing keeps its numbers clear of, the width of the frame; the page's script draws again with
 *  the bar and the credit where they are on the screen. */
const FIGURE_FOOT = 48;
export const figureKeep = (box: Box): Keep[] => [{ x0: -box.w / 2, y0: box.h / 2 - FIGURE_FOOT, x1: box.w / 2, y1: box.h / 2 }];
const COVER: Box = { w: 440, h: 300 };     // what its tiles cover: the widest phone, and the Mac's 380 by 300
const OPEN_BOX: Box = { w: 342, h: 420 };
// The opened map's tiles are laid out twice, and CSS shows one set (place-style.ts, .cv): for a
// phone, a window up to 440 px wide and 960 px tall (PHONE_WINDOW), and for anything wider or
// taller, up to the Mac's pane. The phone's set covers the map's frame in the tallest window it
// is shown in: that window less the bar and the sheet at their smallest, which take 156 px
// between them (measured in a browser). `loading="lazy"` alone does not keep a phone to what it
// shows: a browser fetches a lazy image long before it comes into view, and one clipped by the
// map's frame like any other (measured at 390 by 844: all 120 tiles of the wide pane were
// fetched). A lazy image in a box that is not displayed is not fetched; one that is not lazy is.
// With script, the page's script lays out the tiles of the frame there is and nothing more.
const OPEN_COVER: Box = { w: 1440, h: 1100 };
/** Where the + and − sit on the opened map (place-style.ts .zm: 12 px in from the top right, 44 px wide, two buttons of
 *  44 px), with 6 px round them, in the smallest frame: what the server's drawing keeps its words clear of. The page's
 *  script draws again with the box where it is on the screen. */
const ZOOM_BOX = { x0: OPEN_BOX.w / 2 - 12 - 44 - 6, y0: -OPEN_BOX.h / 2, x1: OPEN_BOX.w / 2, y1: -OPEN_BOX.h / 2 + 12 + 89 + 6 };
const OPEN_CHROME = 156;
const OPEN_PHONE: Box = { w: PHONE_WINDOW.w, h: PHONE_WINDOW.h - OPEN_CHROME };

/** The map of the figure: at zoom 17 for every home (13 for the wider view), or at the view the
 *  page's address asks for. `url`: the script keeps the view in the page's address. */
function figureMap(o: { h: Home; at: Pt; r: Readings | null; layer: Layer; others: Other[] | null; key: string; cover?: Box; box?: Box; asked?: { z?: number; at?: Pt }; url?: boolean;
  places?: readonly Place[]; tag?: string }): string {
  const { h, at, r, layer } = o;
  const cover = o.cover ?? COVER, box = o.box ?? PHONE;
  const w = waysOf(at, o.places ?? []);
  const area = layer === 'area';
  const approx = approximate(h, r);
  const near = viewAt(at, OPENS.figure), wide = viewAt(areaMiddle(at, w.ways), OPENS.area);
  const opens = area ? wide : near;
  const asked = o.asked ?? {};
  const view = KIT.clampView({ lat: asked.at?.[0] ?? opens.lat, lon: asked.at?.[1] ?? opens.lon, z: asked.z ?? opens.z }, ZMAX, HOLD);
  // `plot` and `near` are null unless they were read, at an exact point in Flanders. The flood map is drawn only where
  // it was read: the plot if it was, and 20 m round the front if that was.
  const flooded = !!r && (!!r.plot || !!r.near);
  const feat: Feat = {
    kind: 'figure', home: at, street: !!approx, ring: r?.ring ?? null, flood: flooded ? { plot: !!r!.ring && r!.plot !== null, near: r!.near !== null } : null,
    garden: null, named: false, ways: w.ways, others: othersFeat(o.others ?? []), name: '', key: o.key,
  };
  const st: State = { layer, noise: false, flood: false, tap: null };
  const flood = flooded ? specOf('flood')! : null;
  const stacks = STACKS, stack = stacks[layer];
  const drawn = KIT.draw(feat, st, view, box, cover, flood, () => '', figureKeep(box));
  const credit = [...creditsOf(stack, [], view, cover), drawn.includes('<clipPath') ? 'flood, Bron: VMM' : ''].filter(Boolean).join(', ');
  // The map in words: its pin and what is drawn on it. The lines to its places, and which places it never
  // draws, are its note's (waysNote), said once. The page's script names it again from
  // these on every layer it switches to.
  const ariaOf = (l: Layer) => [`Map of ${streetLine(h) || 'the home'}`, l === 'aerial' ? 'aerial photo' : l === 'map' ? 'map' : 'the wider area',
    approx ? `${approx.where}, drawn as a ring of 90 m` : '', l !== 'area' && !approx && r?.ring ? 'the plot outlined' : '',
    l !== 'area' && flooded ? 'flood-prone ground in blue' : ''].filter(Boolean).join(', ');
  const cfg: MapConfig = {
    kind: 'figure', url: o.url ?? false, path: null, view, near, area: wide, zmax: ZMAX, hold: HOLD, box, cover, state: st, stacks, noise: null, flood, feat,
    aria: { aerial: ariaOf('aerial'), map: ariaOf('map'), area: ariaOf('area') }, mid: { front: at, garden: null },
    others: o.url && !o.others ? `/p/${encodeURIComponent(h.id)}/others${hinted(o.tag)}` : null,
  };
  return `<div class="map${layer === 'aerial' ? '' : ' base'}${area ? ' grey' : ''}" ${mapName(`mn-${o.key}`)}${configAttr(cfg)}>${mapNameLine(`mn-${o.key}`, ariaOf(layer))}`
    + KIT.shown(stack, view, cover).map((s) => KIT.tileImgs(s, view, cover, 'b', true)).join('') + KIT.svgOpen(cover) + drawn + '</svg>'
    + `<div class="mfoot">${KIT.scaleSvg(view.lat, view.z)}<small class="attr">${creditHtml(KIT.creditText(credit, feat, st))}</small></div></div>`;
}

/** A map's name: a group, `aria-roledescription="map"`, named by its first line, hidden from sight, which the
 *  page's script writes again as the map changes. An iPhone neither stops on a group nor says its name: it stops on
 *  the line. */
const mapName = (id: string) => `role="group" aria-roledescription="map" aria-labelledby="${esc(id)}"`;
const mapNameLine = (id: string, name: string) => `<span class="vh mname" id="${esc(id)}">${esc(name)}</span>`;

const sw = (on: Layer, href: (l: Layer) => string) => `<nav class="sw" aria-label="Map layer">${LAYER_NAMES.map(([k, l]) =>
  `<a href="${esc(href(k))}"${k === on ? ' class="on" aria-current="true"' : ''}>${l}</a>`).join('')}</nav>`;

const PIN = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

/** The figure on a home's page, where "From the home" was. Never a guess, never a blank box. */
export function placeFigure(h: Home, f: Figure): string {
  const lat = h.lat, lon = h.lon;
  const head = (right: string) => `<p class="l"><span>Where it is</span><b>${right}</b></p>`;
  if (lat == null || lon == null || lat === '' || lon === '') {
    return `<div class="inst wf" id="place">${head('')}<div class="none">Its exact place is not known: no map, no distances, no noise or rain.</div></div>`;
  }
  if (!inBelgium(lat, lon)) {
    return `<div class="inst wf" id="place">${head('')}<div class="none">The location in the ad is not in Belgium: no map, no distances, no noise or rain.</div></div>`;
  }
  const at: Pt = [lat as number, lon as number];
  const r = f.place;
  const d = distances(lat, lon, stationsIn(f.places));
  const approx = approximate(h, r);
  // The station first: his guidance weighs the ride to a major station, the nearest of the hunt's; a
  // hunt with no stations says no km to one.
  const s = d?.station ?? null;
  // The km as How far writes the station's place (kmBeside, by its limit): a tenth under 10 km, whole from 10, never in
  // metres, and said with a point.
  const limit = f.places.flatMap((p) => p.points.filter((q) => q.from === 'station' && q.name !== null).map((q) => ({ p, km: kmTo({ ...p, points: [q] }, at[0], at[1]).km })))
    .sort((x, y) => x.km - y.km)[0]?.p.limitKm ?? null;
  const right = approx ? esc(approx.head)
    : !s ? '' : s.km < 0.05 ? esc(`At ${s.name}`) : saidTwice(`${kmBeside(s.km, limit)} from ${s.name}`, `${spoken(s.km, 'km', tenthsBy(s.km, limit))} from ${s.name}`);
  const map = figureMap({ h, at, r, layer: f.layer, others: f.others?.homes ?? null, key: h.id.replace(/[^A-Za-z0-9_-]/g, ''), asked: f.asked, url: true, places: f.places, tag: f.tag });

  // A band, or "under 55 dB", is said only of a noise that was read; every other state says what it is,
  // except "not read yet": that row waits, unseen, until there is something to say.
  const nz = r?.noise ?? null;
  const unread = (words: string) => `<p class="srow"><span>Road noise</span><b></b></p><p class="nr">${words}</p>`;
  let noise: string;
  if (!r) noise = '';
  else if (r.region === null) noise = unread('No noise or flood map covers this place: it is outside Flanders and Brussels.');
  else if (approx) noise = unread(`Not read: ${approx.why}.`);
  else if (!nz) noise = r.error ? '' : unread('Not read.');
  else if (r.region === 'be-bru' && !nz.front) noise = unread('The noise map has no value at this point.');
  else noise = `<p class="srow"><span>Road noise</span><b>${esc(`${nz.front ? dbWords(nz.front) : 'Under 55 dB or not mapped'} at the front`)}</b></p>${noiseStrips(nz, r.region)}`;

  const under = nz && r!.region === 'be-vl' ? [nz.front ? '' : 'the front', nz.garden === null ? 'the garden' : ''].filter(Boolean) : [];
  const src = ['Same scale for every home; distances in a straight line.',
    !nz ? '' : r!.region === 'be-bru' ? 'Noise: Bruxelles Environnement, 2016, day and night together.'
      : `Noise: 2021 noise map, day and night together${under.length ? `; ${under.join(' and ')} ${under.length > 1 ? 'are' : 'is'} under 55 dB or outside the map` : ''}.`,
    r && (r.plot !== null || r.near !== null) ? 'Rain: VMM, 2023.' : ''].filter(Boolean).join(' ');
  // How many of his other homes the wider view draws, when not all: said there alone. Not read yet, it is an empty
  // slot the page's script fills when it shows the wider view in place (data-nearest).
  const nearest = f.others ? nearestWords(f.others) : '';
  const many = !f.others || nearest ? ` ${part('area', f.layer === 'area', `<span data-nearest>${esc(nearest)}</span>`)}` : '';
  const satellite = r?.region === null ? ` ${part('aerial', f.layer === 'aerial', `<span>${esc(SATELLITE)}</span>`)}` : '';

  return `<div class="inst wf" id="place">${head(right)}<div class="wf-g"><div class="wf-m">${map}${waysNote(waysOf(at, f.places))}</div><div class="wf-r">${sw(f.layer, (l) => switchHref(f.back, l))}${noise}${rainYet(r) ? '' : rainLine(r)}
<a class="btn2" href="/p/${esc(h.id)}/map${esc(hinted(f.tag))}">${PIN}Open the map</a></div></div><p class="src">${esc(src)}${satellite}${many}</p></div>`;
}

// ---------------------------------------------------------------- side by side

/** The compare page's place: both maps at one scale, one noise strip with both fronts, each
 *  home's rain line. Filled is the first home, open the second. Each map moves on its own, and
 *  opens again at the one scale: its view is not kept in the address. */
export function placeCompare(a: Home & { price?: unknown; extra?: unknown }, ra: Readings | null, b: Home & { price?: unknown; extra?: unknown }, rb: Readings | null, places: readonly Place[] = []): string {
  const one = (h: Home & { price?: unknown; extra?: unknown }, r: Readings | null, key: string) => {
    const head = `<p class="sig-h"><i class="key ${key}" aria-hidden="true"></i>${esc(streetLine(h) || 'Address unknown')}<span>${present(h.price) ? esc(euro(payOf(h) ?? Number(h.price))) : ''}</span></p>`;
    if (!inBelgium(h.lat, h.lon)) return `${head}<div class="none">Its exact place is not known: no map.</div>`;
    return head + figureMap({ h, at: [h.lat as number, h.lon as number], r, layer: 'aerial', others: [], key: `${key}-${h.id.replace(/[^A-Za-z0-9_-]/g, '')}`, box: { w: 342, h: 210 }, places });
  };
  const nameA = streetOf(a.street) || 'The first home', nameB = streetOf(b.street) || 'The second home';
  // A home is on the strip only when its noise was read; one that was not is named as not read.
  // A front the map has no band at is "under 55 dB or not mapped" in Flanders, and in Brussels,
  // whose map starts far lower, only a point with no value: that is said, not drawn as quiet.
  const marks: StripMark[] = [];
  const words: string[] = [];
  const notes: string[] = [];
  for (const [r, name, cls] of [[ra, nameA, 'dot'], [rb, nameB, 'mk2']] as Array<[Readings | null, string, 'dot' | 'mk2']>) {
    const nz = r?.noise ?? null;
    if (!nz) notes.push(r && r.region === null ? `No noise map covers ${name}.` : `Not read for ${name}.`);
    else if (!nz.front && r!.region === 'be-bru') notes.push(`The noise map has no value at ${name}.`);
    else {
      marks.push({ band: nz.front, cls, label: name });
      words.push(`${name} ${nz.front ? dbWords(nz.front) : noBand(r!.region)}`);
    }
  }
  const noise = (marks.length ? strip(marks, 358, `Road noise at the front, ${words.join(', ')}`) : '')
    + (notes.length === 2 && !ra?.noise && !rb?.noise && ra?.region !== null && rb?.region !== null ? '<p class="nr">Not read for either home.</p>' : notes.map((w) => `<p class="nr">${esc(w)}</p>`).join(''));
  const rainA = inBelgium(a.lat, a.lon) ? rainLine(ra, nameA) : '', rainB = inBelgium(b.lat, b.lon) ? rainLine(rb, nameB) : '';
  // A row neither home has anything for yet waits; one that has a reading for either says of the
  // other that it was not read, so a home missing from the strip is never taken for a quiet one.
  const rainSaid = (inBelgium(a.lat, a.lon) && !rainYet(ra)) || (inBelgium(b.lat, b.lon) && !rainYet(rb));
  return `<div class="wf cmp-place" id="place"><p class="cap">Both places at one scale: the bar is 50 m in each.</p>
<div class="two">${one(a, ra, 'k1')}${one(b, rb, 'k2')}</div>
${noiseYet(ra) && noiseYet(rb) ? '' : `<p class="srow"><span>Road noise at the front</span><b></b></p>${noise}`}
${rainSaid ? `<p class="srow"><span>Rain</span><b></b></p>${rainA}${rainB}` : ''}</div>`;
}

// ---------------------------------------------------------------- the opened map

/** Where the map of a home opens: on its front point, or between the front and the garden point when both marks
 *  with their names fit in the smallest frame (map/place-kit.ts, which the page's script uses too). */
export const centreOf = KIT.centreOf;

/** GET /p/{id}/map: the place to look into. Full screen on a phone. Every control works in place
 *  with script, and is a link to the state it makes without. */
export async function renderPlaceMap(env: Env, who: Who, id: string, url: URL, now: number): Promise<Response> {
  const became = await mergedInto(env, id);
  if (became) return seeOther(`/p/${encodeURIComponent(became)}/map${url.search}`);
  const q = url.searchParams;
  const layer = layerOf(q.get('place'));
  const area = layer === 'area';
  // The panel's hunt, as /p/{id} takes it: the address's `c`, else the hunt that has the home.
  // Its stations, its homes round it; the rail the shown hunt's (people.ts Who.page). Every link of the map names it.
  const hunt = hintOf(who, url) ?? await homeHuntOf(env, who, id);
  const tag = tagOf(who, hunt);
  // The home, its place and his other homes (the switch shows the wider view in place): asked for in the same moment.
  const [view0, rail, r, read] = await Promise.all([propertyView(env, hunt, id), railState(env, { ...who, page: hunt }, now), placeOf(env, id), area ? othersOf(env, hunt, id) : Promise.resolve(null)]);
  if (!view0) return notFound();
  const p = view0.property as Json & Home;
  const name = streetLine(p) || placeName(p.postcode) || 'The home';
  const backLink = `<a class="back" href="/p/${esc(id)}${esc(hinted(tag))}#place">${CHEVRON_LEFT}Back</a>`;
  if (!inBelgium(p.lat, p.lon)) {
    return page(`${name}: map`, `${backLink}<div class="page"><h1 class="title">No map</h1><p class="soft">Its exact place is not known, so nothing is drawn.</p></div>`, 200, true,
      { active: 'home', bodyClass: 'solo', rail });
  }
  const at: Pt = [p.lat as number, p.lon as number];
  // His other homes are read for the wider view alone; on another view the page's script fetches them when it shows that one.
  const all = read ?? NO_OTHERS, others = all.homes;
  // The stored region decides what can be laid over the map: Brussels has a noise map and no
  // flood map, a home in neither region has neither. And a home with no place stored for the
  // point it stands at has neither yet: a clear overlay would read as quiet and dry, and nobody
  // has looked. What he asked to lay over the map is kept on the wider view, where nothing is
  // laid over it, and is there again when he goes back to the map.
  const covers = r ? r.region : null;
  const noiseSpec = covers !== null ? specOf(covers === 'be-bru' ? 'noise-bxl' : 'noise')! : null;
  const floodSpec = covers === 'be-vl' ? specOf('flood')! : null;
  const noiseAsked = !!noiseSpec && q.get('noise') === '1', floodAsked = !!floodSpec && q.get('flood') === '1';
  const noiseOn = !area && noiseAsked, floodOn = !area && floodAsked;
  const approx = approximate(p, r);
  const nz = r?.noise ?? null;
  const w = waysOf(at, placesOf(who, hunt));
  // The view the address asks for, or the one each layer opens on: Aerial and Map at 18 on the
  // home, the wider view on the home too, with the homes round it and their prices on every side,
  // at the zoom that fits the nearest of them (KIT.fitZoom): here in the smallest frame, and the
  // page's script fits them again in the frame there is. At 13 when they were not read (on another
  // view the script reads them when it shows this one) or there are none. (The figure's wider view
  // is between the home and the two places it is measured from, as it draws the way to each; drawn
  // here too, on a phone the home lay at the frame's foot, under the credit and the sheet.)
  const garden = approx ? null : r?.gardenAt ?? null;
  const dots = othersFeat(others);
  const areaZ = read ? KIT.fitZoom(at, dots.map((o) => o.at), OPEN_BOX) : OPENS.area;
  const middle = (l: Layer, z: number): Pt => (l === 'area' ? at : KIT.centreOf(at, garden, z));
  const opens = (l: Layer) => (l === 'area' ? areaZ : OPENS.open);
  const asked = viewAsked(q);
  const z0 = asked.z ?? opens(layer);
  const view = KIT.clampView(viewAt(asked.at ?? middle(layer, z0), z0), ZMAX, HOLD);
  const near = viewAt(middle('aerial', OPENS.open), OPENS.open), wide = viewAt(middle('area', areaZ), areaZ);
  const tap = area && dots.some((o) => o.id === q.get('tap')) ? q.get('tap') : null;

  // Without script every control is a link to the state it makes. Between Aerial and Map the view
  // stays; the wider view opens on its own, and from it the map opens on the home again.
  const href = (o: { place?: Layer; noise?: boolean; flood?: boolean; zoom?: number; tap?: string | null }) => {
    const u = new URLSearchParams();
    const l = o.place ?? layer;
    if (l !== 'aerial') u.set('place', l);
    if (o.noise ?? noiseAsked) u.set('noise', '1');
    if (o.flood ?? floodAsked) u.set('flood', '1');
    if (l === layer || (l !== 'area' && layer !== 'area')) {
      const z = o.zoom ?? view.z;
      for (const [k, v] of KIT.viewWords(viewAt(asked.at ? [view.lat, view.lon] : middle(l, z), z), opens(l), middle(l, z))) u.set(k, v);
    }
    if (o.tap) u.set('tap', o.tap);
    if (tag) u.set('c', tag);
    const s = u.toString();
    return `/p/${id}/map${s ? `?${s}` : ''}`;
  };

  const feat: Feat = {
    kind: 'open', home: at, street: !!approx, ring: r?.ring ?? null, flood: null, garden: nz && nz.garden !== undefined ? r!.gardenAt : null, named: !!nz,
    ways: w.ways, others: dots, name, key: '',
  };
  const st: State = { layer, noise: noiseAsked, flood: floodAsked, tap };
  const stacks = STACKS, stack = stacks[layer];
  // Of the stack, only what shows in the box: a layer under one that shows over all of it is never asked for (KIT.shown).
  const laid = (cover: Box) => KIT.shown(stack, view, cover).map((s) => KIT.tileImgs(s, view, cover, 'b', true)).join('')
    + (noiseOn ? KIT.tileImgs(noiseSpec!, view, cover, 'ov ov-noise', true) : '') + (floodOn ? KIT.tileImgs(floodSpec!, view, cover, 'ov ov-flood', true) : '');
  const credits = creditsOf(stack, [noiseOn && noiseSpec, floodOn && floodSpec], view, OPEN_COVER).join(', ');
  const zoomLink = (to: number | null, sign: string, words: string) => (to === null
    ? `<span class="off" aria-hidden="true">${sign}</span>` : `<a href="${esc(href({ zoom: to }))}" aria-label="${words}">${sign}</a>`);
  // Its name: what it shows and what is over it. Its lines are its note's (waysNote). The page's script names
  // it again from these.
  const aria = { aerial: `Map of ${name}, aerial photo`, map: `Map of ${name}, map`, area: `Map of ${name}, the wider area, with the other homes`,
    noise: 'road noise over it', flood: 'flood-prone ground from rain over it' };
  const cfg: MapConfig = {
    kind: 'open', url: true, path: `/p/${id}/map`, view, near, area: wide, zmax: ZMAX, hold: HOLD, box: OPEN_BOX, cover: OPEN_COVER, state: st,
    stacks, noise: noiseSpec, flood: floodSpec, feat, aria, mid: { front: at, garden }, others: read ? null : `/p/${encodeURIComponent(id)}/others${hinted(tag)}`,
  };
  const named = [aria[layer], noiseOn ? aria.noise : '', floodOn ? aria.flood : ''].filter(Boolean).join(', ');
  const nameId = `omn-${p.id.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const mapHtml = `<div class="om-map map${layer === 'aerial' ? '' : ' base'}${area ? ' grey' : ''}" ${mapName(nameId)}${configAttr(cfg)}>${mapNameLine(nameId, named)}`
    + `<div class="cv cvw">${laid(OPEN_COVER)}</div><div class="cv cvn">${laid(OPEN_PHONE)}</div>`
    + KIT.svgOpen(OPEN_COVER) + KIT.draw(feat, st, view, OPEN_BOX, OPEN_COVER, null, (t) => href({ tap: t }), [ZOOM_BOX]) + '</svg>'
    + `<div class="zm">${zoomLink(view.z < ZMAX ? Math.min(ZMAX, Math.round((view.z + 1) * 100) / 100) : null, '+', 'Closer')}${
      zoomLink(view.z > 0 ? Math.max(0, Math.round((view.z - 1) * 100) / 100) : null, '−', 'Further')}</div>`
    + `<div class="mfoot">${KIT.scaleSvg(view.lat, view.z)}<small class="attr">${creditHtml(KIT.creditText(credits, feat, st))}</small></div></div>`;

  const toggle = (on: boolean, words: string, to: Parameters<typeof href>[0], disabled: boolean) => (disabled
    ? `<span class="off" aria-disabled="true"><i></i>${words}</span>`
    : `<a href="${esc(href(to))}"${on ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}><i></i>${words}</a>`);
  const toggles = `<div class="tg">${toggle(noiseOn, 'Noise', area ? { place: 'map', noise: true } : { noise: !noiseOn }, !noiseSpec)}${
    toggle(floodOn, 'Flood', area ? { place: 'map', flood: true } : { flood: !floodOn }, !floodSpec)}</div>`;

  // The sheet says what is on, and only that. A part of it that belongs to another state waits in a template, for the
  // page's script to show in place: each layer's legend, the hatching, the wider view's count, and the word that the
  // map is too far out for what is laid over it to be drawn (so a map with nothing over it is never read as quiet).
  const heard = (b: Band | null) => (b ? dbWords(b) : noBand(covers));
  let noiseLegend = '';
  if (noiseSpec) {
    // "70–74 front, 55–59 garden dB" when every point has a band with two ends; otherwise each point in its own words.
    // Each reading opens with the symbol of the mark it was read at, as the map draws it: the front's ring, the garden's
    // dot. The map names the marks; the sheet says what was read at each.
    const points: Array<['front' | 'garden', Band | null]> = !nz ? [] : nz.garden === undefined ? [['front', nz.front]] : [['front', nz.front], ['garden', nz.garden]];
    const ranges = points.every(([, b]) => b !== null && b[0] !== 0 && b[1] !== null);
    // A line may break only where the eye expects it: in the short form between the two points, each with its symbol
    // (and "dB" with the last); in its own words each point on a line of its own, its symbol bound to its first word.
    const value = !nz ? 'Not read' : ranges
      ? points.map(([where, b], i) => `<span class="pt">${SYMBOL[where]}${esc(`${b![0]}–${b![1]} ${where}${i < points.length - 1 ? ',' : ' dB'}`)}</span>`).join(' ')
      : points.map(([where, b]) => `<span class="pl"><span class="nw">${SYMBOL[where]}${where === 'front' ? 'Front' : 'Garden'}</span> ${esc(heard(b))}</span>`).join('');
    // Each region's map in its own bands and colours: Brussels' eight are not Flanders' five.
    const bands = covers === 'be-bru'
      ? NOISE_BANDS_BXL.map(([w, c, dark]) => `<span style="background:${c}"${dark ? ' class="dk"' : ''}>${esc(w)}</span>`).join('')
      : NOISE_BANDS.map(([v, c], i) => `<span style="background:${c}"${i > 2 ? ' class="dk"' : ''}>${i < 4 ? `${v}–${v + 4}` : '75+'}</span>`).join('');
    noiseLegend = `<div class="lgd"><p class="row"><span>Road noise</span><b>${value}</b></p><div class="lgb${covers === 'be-bru' ? ' bx' : ''}">${bands}</div></div>`;
  }
  let floodLegend = '';
  if (floodSpec) {
    const where = !r || r.precision !== 'exact' ? 'Not read' : rainShort(r);
    floodLegend = `<div class="lgd"><p class="row"><span>Flood-prone from rain</span><b>${where}</b></p><div class="lgf">${[1, 2, 3].map((k) =>
      `<p><span class="sq" style="background:${FLOOD[k]![0]}"></span>${esc(FLOOD[k]![1][0]!.toUpperCase() + FLOOD[k]![1].slice(1))}</p>`).join('')}</div></div>`;
  }
  const over = noiseOn || floodOn;
  const far = over && [noiseOn && noiseSpec, floodOn && floodSpec].every((s) => !s || KIT.tileZoom(s, view.z) < 0);
  // A tile of a layer that could not be fetched is drawn hatched (tiles.ts): the legend says what that is.
  let legend = part('noise', noiseOn, noiseLegend) + part('flood', floodOn, floodLegend)
    + part('far', far, noiseSpec || floodSpec ? '<p class="cap">Zoom in to see what is laid over the map: it is drawn from closer in.</p>' : '')
    + part('overlay', over, noiseSpec || floodSpec ? '<p class="hatch"><i></i>Hatched: not read, the map did not load there.</p>' : '');
  if (!r) legend += '<p class="cap">This place has not been looked up yet: no noise or flood map is laid over it.</p>';
  else if (covers === 'be-bru') legend += '<p class="cap">No flood map for Brussels here.</p>';
  else if (covers === null) legend += '<p class="cap">No noise or flood map covers this place.</p>' + part('aerial', layer === 'aerial', `<p class="cap">${esc(SATELLITE)}</p>`);
  if (!read || nearestWords(all)) legend += part('area', area, `<p class="cap" data-nearest>${esc(nearestWords(all))}</p>`);
  if (approx && (noiseSpec || floodSpec)) {
    const why = approx.why.charAt(0).toUpperCase() + approx.why.slice(1);
    legend += part('overlay', over, `<p class="cap">${why}: nothing is read at the point.</p>`);
  }
  // Each dot of his other homes has its card, shown when it is tapped on the wider view: a dot of several homes at
  // one address shows them all.
  const cards = cardsOf(others, tag).map(([id, card]) => (id === tap ? `<div data-card="${esc(id)}">${card}</div>` : `<template data-card="${esc(id)}">${card}</template>`)).join('');

  const body = `<div class="om"><div class="om-ctl"><header class="om-bar">${backLink}<b>${esc(name)}</b><span></span></header>
<div class="om-sheet">${sw(layer, (l) => href({ place: l }))}${waysNote(approx ? { ...w, drawn: [] } : w, !area && !noiseOn && !floodOn)}${toggles}${legend}${cards}</div></div>${mapHtml}</div>`;
  return page(`${name}: map`, body, 200, true, { active: 'home', bodyClass: 'solo mapped', rail });
}

/** A tapped home on the wider view: its photo, street, price, the judge's word and its readings.
 *  What was not read is said to be not read: a card never fills a gap with "under 55" or "not here". */
function otherCard(o: Other, tag?: string): string {
  const r = o.place, approx = approximate(o, r);
  let said: string;
  if (!r) said = '';
  else if (r.region === null) said = 'No noise or flood map covers this place.';
  else if (approx) said = `Not read: ${approx.why}.`;
  else if (!r.noise && r.plot === null && r.near === null && r.region === 'be-vl') said = r.error ? '' : 'Not read.';
  else {
    const noise = !r.noise ? 'Noise not read.' : r.noise.front ? `Front ${dbWords(r.noise.front)}.` : r.region === 'be-bru' ? `Front: ${noBand(r.region)}.` : `Front ${noBand(r.region)}.`;
    const rain = r.region === 'be-bru' ? 'No flood map here.' : `Rain: ${rainShort(r).toLowerCase()}.`;
    said = `${noise} ${rain}`;
  }
  return `<a class="card2" href="/p/${esc(o.id)}${esc(hinted(tag))}"><span class="cph">${photo(o.photo)}</span><span class="ctx"><b>${esc(streetLine(o) || 'A home')}</b>${said ? `<span>${esc(said)}</span>` : ''}</span>`
    + `<span class="cr">${o.price !== null ? esc(euro(o.price)) : ''}${o.tier ? `<br><span class="t ${esc(o.tier)}">${esc(TIER_LABEL[o.tier] ?? o.tier)}</span>` : ''}</span></a>`;
}
