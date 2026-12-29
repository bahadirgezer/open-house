// The small drawn things of the pages: every number drawn in one grammar
// (steps of four, a scale, a line). Each returns inline SVG plus words that say the same, for
// a screen reader and for anyone who would rather read. Every text in an SVG goes through
// esc(); every coordinate is a number computed here, never a string from the data. A figure
// whose data is missing is not drawn, or is drawn as unknown: never as zero.

import { FIT } from '../store.ts';
import { count, dayMonth, esc, euro } from './html.ts';
import { namesTheRow } from './standout.ts';
import { pastLimit, RIDE_KM, spoken, tenthsBy } from './places.ts';
import type { Catches, DayRuns, PriceSpread, Spread } from '../store.ts';
import type { Parked } from './parking.ts';

// ---------------------------------------------------------------- fit

export interface Dim { score: number | null; basis: string | null; note: string | null }
export type Fit = Record<string, Dim>;

/** The dimensions as he reads them, one set everywhere: the key to a row's bars, the rows he
 *  marks, side by side, his History. Short, so a row of them holds on a phone. */
export const DIM_LABEL: Record<string, string> = {
  location: 'Place', space: 'Size', light: 'Light', energy: 'Energy', condition: 'State', outdoor: 'Outside', price: 'Price',
};

/** A verdict's fit as stored (JSON), or null when it has none or it does not read as one.
 *  Ingest checks the shape; this does not trust it twice, it just refuses to guess. */
export function readFit(raw: unknown): Fit | null {
  if (typeof raw !== 'string' || raw === '') return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Fit = {};
  for (const k of FIT) {
    const d = (v as Record<string, unknown>)[k];
    if (!d || typeof d !== 'object') return null;
    const { score, basis, note } = d as Record<string, unknown>;
    out[k] = {
      score: typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 4 ? score : null,
      basis: typeof basis === 'string' ? basis : null,
      note: typeof note === 'string' && note.trim() ? note : null,
    };
  }
  return out;
}

const scoreWords = (d: Dim) => (d.score === null ? 'not known' : `${d.score} of 4`);

// ---------------------------------------------------------------- a row: three marks, a standout, the catches

// Rows that tell homes apart: in place of the seven bars and the
// judges' sentence, three marks drawn on one line, one line of what sets the home apart, and a
// line of what may catch you out. A mark the home has no figure for is left out, never drawn as
// zero. Each mark is one picture for a screen reader, with its words.

/** The sides of a home whose fit notes stand in for a standout, in the order a tie goes by. */
const STAND_DIMS = ['light', 'condition', 'outdoor', 'space'];

/** The line that tells a home apart: the judges' standout (store.ts standoutOf), or until its
 *  verdict has one, the stored fit notes of the strongest and the weakest of light, state,
 *  outside and size, "strong; weak" (one note when only one of them has a score and a note).
 *  A note that names the bedrooms or the living m², which the row shows, is left out by the
 *  judges' own rule for a standout (lib/standout.ts): the next strongest or weakest stands in,
 *  so a size note ("2 bedrooms, 81 m²") rarely does. Null when there is none. */
export function standLine(standout: string | null, fit: unknown): { text: string; from: 'judge' | 'fit' } | null {
  if (standout) return { text: standout, from: 'judge' };
  const f = readFit(fit);
  if (!f) return null;
  const note = (d: Dim) => d.note!.replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '');
  const known = STAND_DIMS.map((k) => f[k]!).filter((d) => d.score !== null && d.note !== null && !namesTheRow(note(d)).length);
  if (!known.length) return null;
  const strong = known.reduce((best, d) => (d.score! > best.score! ? d : best));
  const weak = known.reduce((worst, d) => (d.score! <= worst.score! ? d : worst));
  const text = strong === weak ? note(strong) : `${note(strong)}; ${note(weak)}`;
  return { text: text.charAt(0).toUpperCase() + text.slice(1), from: 'fit' };
}

/** A mark's picture: a short line, 30 by 10. */
const markSvg = (inner: string) => `<svg width="30" height="10" viewBox="0 0 30 10" overflow="visible" aria-hidden="true"><line x1="2" y1="5" x2="28" y2="5" class="ax"/>${inner}</svg>`;
/** A station's name as a row says it, whole: "Mechelen", "Brussels-Central". */
const stationShort = (name: string) => name.replace(/ station$/, '');

/** Energy use beside the label: the letter on its colour, then kWh/m² a year, the one scale for
 *  Flanders and Brussels (a Brussels D can use less than a Flemish C). Either alone when the
 *  other is not known; nothing when neither is. */
export function energyMark(epc: unknown, kwh: number | null): string {
  const l = epcLetter(epc);
  const k = kwh !== null && Number.isFinite(kwh) && kwh > 0 ? Math.round(kwh) : null;
  if (!l && k === null) return '';
  const words = [l ? `EPC ${l}` : '', k !== null ? `${count(k)} kWh per m² a year` : ''].filter(Boolean).join(', ');
  return `<span class="rmark en" role="img" aria-label="${esc(words)}">${l ? `<span class="epcchip" style="background:${EPC_FILL[l]};color:${EPC_INK[l]}">${l}</span>` : ''}${
    k !== null ? `<span class="kwh">${esc(count(k))}</span>` : ''}</span>`;
}

/** The ride to the nearest major station, in a straight line as the judges and the station filter
 *  measure it, on a line from 0 to the hunt's ride limit (`limit`, its ride_km) with a tick at its
 *  half; further than the limit, the mark is a ring at the line's end. Past the
 *  limit means past its edge, as every list keeps a home (lib/places.ts pastLimit), and `ride.km` comes unrounded:
 *  rounded to 0,01 first, 6,053 km was written "6,0 km". */
export function rideMark(ride: { km: number; station: string } | null, limit = RIDE_KM): string {
  if (!ride || !Number.isFinite(ride.km) || ride.km < 0) return '';
  const most = Number.isFinite(limit) && limit > 0 ? limit : RIDE_KM;
  const over = pastLimit(ride.km, most);
  const x = 2 + (Math.min(ride.km, most) / most) * 26;
  // Each km said the English way, for a screen reader: "7.7 km", not "7,7 km".
  const words = `${spoken(ride.km, 'km')} in a straight line to ${ride.station}${over ? `, farther than ${spoken(most, 'km')}` : ''}`;
  return `<span class="rmark ride${over ? ' over' : ''}" role="img" aria-label="${esc(words)}">${markSvg(`<line x1="15" y1="2.5" x2="15" y2="7.5" class="tk"/><circle cx="${x.toFixed(1)}" cy="5" r="3.2" class="${over ? 'ring' : 'me'}"/>`)}<span>${
    esc(kmWords(ride.km))} ${esc(stationShort(ride.station))}</span></span>`;
}

/** Price per m² against the middle of its postcode's (the tick): the mark sits left of the tick
 *  when cheaper, right when dearer, at the line's end from 50% either way. */
export function pricedMark(vsMiddle: number | null): string {
  if (vsMiddle === null || !Number.isFinite(vsMiddle) || vsMiddle <= 0) return '';
  const pct = Math.round((vsMiddle - 1) * 100);
  const x = 15 + Math.max(-1, Math.min(1, (vsMiddle - 1) / 0.5)) * 13;
  const label = pct === 0 ? 'same' : `${pct > 0 ? '+' : '−'}${pct > 0 ? pct : -pct}%`;
  const words = pct === 0 ? 'Price per m² at the middle of its postcode' : `Price per m² ${pct > 0 ? pct : -pct}% ${pct > 0 ? 'above' : 'below'} the middle of its postcode`;
  return `<span class="rmark ppm" role="img" aria-label="${esc(words)}">${markSvg(`<line x1="15" y1="1" x2="15" y2="9" class="mid"/><circle cx="${x.toFixed(1)}" cy="5" r="3.2" class="me"/>`)}<span>${esc(label)}</span></span>`;
}

/** The key to the marks, said once over a list that draws them, with the ride limit of the hunt it lists; the ride's
 *  words only over rows that draw a ride (only a hunt from before places draws one). */
export const markWords = (limit: number, ride = true): string =>
  `Energy use in kWh/m²; ${ride ? `the ride to the nearest major station, 0 to ${limitWords(limit)} in a straight line; ` : ''}price per m² against the middle of its postcode, the tick.`;

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What may catch you out, in words for the row's last line: let (until when, when said), a garage or a
 *  parking place sold on top ("Garage + € 19.000"; "Parking + € 19.000" where it is outside, or nobody says),
 *  a renovation obligation. */
export function catchWords(c: Catches): string[] {
  const out: string[] = [];
  if (c.let) {
    const [y, m] = (c.let.until ?? '').split('-').map(Number);
    out.push(c.let.until && y && m ? `Let until ${MONTH.format(new Date(Date.UTC(y, m - 1, 1)))}` : 'Let');
  }
  if (c.parking) {
    const what = c.parking.inside ? 'Garage' : 'Parking';
    out.push(c.parking.price ? `${what} + ${euro(c.parking.price)}` : `${what} extra`);
  }
  if (c.renovation) out.push('Renovation obligation');
  return out;
}

/** Which place a list that asks for a garage shows the home for, where its catch does not say it already: one in the price, one of
 *  the building's, or one of which nobody says whether it is inside. */
export function garageWords(p: Parked | undefined): string {
  const { place } = p ?? { place: null };
  if (!place) return '';
  const ask = place.kind === 'unsaid' ? (p!.outside ? 'outside by the ad’s form' : 'inside or outside: not said') : '';
  const what = place.kind === 'closed' ? 'Garage' : 'Parking';
  const said = place.how === 'included' ? `${what} in the price` : place.how === 'unsaid' ? (p!.by === 'words' ? `${what} in the building` : `${what}, by ${p!.by === 'older' ? 'an older ad’s' : 'the ad’s'} form`) : '';
  return [said, ask].filter(Boolean).join(', ');
}

// ---------------------------------------------------------------- the score

/** Where a score sits among the hunt's other homes, in one sentence under the answers, in the reader's
 *  words for the hunt (`whose`: "your", or "Mom & Dad’s"); empty when there is no other home to set it
 *  against. */
export function spreadWords(sp: { n: number; lower: number; same: number }, whose = 'your'): string {
  if (!sp.n) return '';
  return `Higher than ${count(sp.lower)} of ${whose} ${count(sp.n)} other home${sp.n === 1 ? '' : 's'}${sp.same ? `, the same as ${count(sp.same)}` : ''}.`;
}

/** The score on a line from 0 to 100, among his other homes: a mark each when they are few, else
 *  a bar per 5 points, taller where more of them score. Drawn to be seen: spreadWords says it. */
export function scoreLine(score: number, sp: Spread, tier: string): string {
  const w = 300;
  const clamp = (s: number) => Math.min(100, Math.max(0, Number.isFinite(s) ? s : 0));
  const x = (s: number) => 8 + (clamp(s) / 100) * (w - 16);
  const most = Math.max(1, ...sp.buckets);
  const others = sp.scores
    ? sp.scores.map((s) => `<line x1="${x(s).toFixed(1)}" x2="${x(s).toFixed(1)}" y1="4" y2="20" class="tk"/>`).join('')
    : sp.buckets.map((c, i) => (c ? `<rect x="${(x(i * 5) + 0.5).toFixed(1)}" y="${(20 - (c / most) * 16).toFixed(1)}" width="${((w - 16) / 20 - 1).toFixed(1)}" height="${((c / most) * 16).toFixed(1)}" class="bk"/>` : '')).join('');
  return `<svg class="score ${tier === 'maybe' ? 'maybe' : tier === 'no' ? 'no' : ''}" width="100%" viewBox="0 0 ${w} 34" aria-hidden="true">
${others}<line x1="8" x2="${w - 8}" y1="12" y2="12" class="ax"/><line x1="8" x2="${x(score).toFixed(1)}" y1="12" y2="12" class="fill"/><circle cx="${x(score).toFixed(1)}" cy="12" r="6.5" class="me"/>
<text x="8" y="32">0</text><text x="${w - 8}" y="32" text-anchor="end">100</text></svg>`;
}

// ---------------------------------------------------------------- energy

const EPC_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const EPC_FILL: Record<string, string> = { A: '#1f8f4e', B: '#5aae4a', C: '#a9c23f', D: '#e8c33a', E: '#eb9a35', F: '#e0632f', G: '#c8352b' };
// The letter on its own colour: white where that reads, ink on the light middle of the scale.
const EPC_INK: Record<string, string> = { A: '#fff', B: '#fff', C: '#14181f', D: '#14181f', E: '#14181f', F: '#fff', G: '#fff' };

/** A–G, as listings.epc reads a label: A+ and A++ count as A; anything else is no label. */
export function epcLetter(raw: unknown): string | null {
  const c = typeof raw === 'string' ? raw.trim().toUpperCase().charAt(0) : '';
  return EPC_ORDER.includes(c) ? c : null;
}

/** A small tile with the label's letter, in the scale's colour, for a list row. */
export function epcChip(raw: string): string {
  const l = epcLetter(raw);
  return l ? `<span class="epcchip" style="background:${EPC_FILL[l]};color:${EPC_INK[l]}"><span class="vh">EPC </span>${l}</span>` : '';
}

/** The scale from A to G with the home's step raised; without a label, the scale in outline. */
export function epcScale(letter: string | null, kwh: number | null): string {
  const w = 320, n = 7, gap = 4, cw = (w - gap * (n - 1)) / n, top = 10, ht = 26;
  const at = letter ? EPC_ORDER.indexOf(letter) : -1;
  const words = letter ? `EPC ${letter}${kwh !== null ? `, ${kwh} kWh per m² a year` : ''}.` : kwh !== null ? `No EPC label on file; the listing gives ${kwh} kWh per m² a year.` : 'No EPC on file.';
  const cells = EPC_ORDER.map((l, i) => {
    const x = (i * (cw + gap)).toFixed(2);
    const mid = (i * (cw + gap) + cw / 2).toFixed(2);
    if (at < 0) return `<rect x="${x}" y="${top + 0.75}" width="${(cw - 1).toFixed(2)}" height="${ht - 1.5}" rx="4" class="q"/><text x="${mid}" y="${top + ht / 2 + 4.5}" text-anchor="middle" class="l">${l}</text>`;
    const on = i === at;
    return `<rect x="${x}" y="${on ? 0 : top}" width="${cw.toFixed(2)}" height="${on ? ht + top : ht}" rx="4" fill="${EPC_FILL[l]}" opacity="${on ? 1 : 0.28}"/><text x="${mid}" y="${on ? (ht + top) / 2 + 5 : top + ht / 2 + 4.5}" text-anchor="middle" class="l${on ? ' on' : ''}"${on ? ` style="fill:${EPC_INK[l]}"` : ''}>${l}</text>`;
  }).join('');
  return `<svg class="epc" width="100%" height="${ht + top + 2}" viewBox="0 0 ${w} ${ht + top + 2}" role="img" aria-label="${esc(words)}">${cells}</svg>`;
}

// ---------------------------------------------------------------- price per m²

/** Where a price per m² is compared: the counted spread, and in which set ("in 2800 Mechelen"). */
export interface Peers { spread: PriceSpread; where: string }

/** This home's € per m² as a ring on a line; the homes it is compared with a tick each when
 *  they are few, else a bar per twentieth of their range, taller where more of them are. */
export function ppm2Strip(value: number, peers: Peers): string {
  const sp = peers.spread;
  let lo = Math.min(sp.min, value), hi = Math.max(sp.max, value);
  if (hi - lo < 1) { lo -= 500; hi += 500; }
  const w = 320, y = 22;
  const x = (v: number) => 10 + ((v - lo) / (hi - lo)) * (w - 20);
  const words = `${euro(value)} per m², against ${euro(sp.min)} to ${euro(sp.max)} for ${sp.n} home${sp.n === 1 ? '' : 's'} ${peers.where}.`;
  const step = sp.max > sp.min ? (sp.max - sp.min) / 20 : 0;
  const most = Math.max(1, ...sp.buckets);
  const marks = sp.values
    ? sp.values.map((v) => `<line x1="${x(v).toFixed(1)}" x2="${x(v).toFixed(1)}" y1="${y - 6}" y2="${y + 6}" class="tk"/>`).join('')
    : sp.buckets.map((c, i) => {
      if (!c) return '';
      const x0 = x(sp.min + i * step), x1 = step ? x(sp.min + (i + 1) * step) : x0 + 4;
      const ht = 3 + (c / most) * 13;
      return `<rect x="${x0.toFixed(1)}" y="${(y - ht).toFixed(1)}" width="${Math.max(1.5, x1 - x0 - 1).toFixed(1)}" height="${ht.toFixed(1)}" class="bk"/>`;
    }).join('');
  return `<svg class="strip" width="100%" height="44" viewBox="0 0 ${w} 44" role="img" aria-label="${esc(words)}">
${marks}<line x1="10" x2="${w - 10}" y1="${y}" y2="${y}" class="ax"/>
<circle cx="${x(value).toFixed(1)}" cy="${y}" r="6.5" class="me"/>
<text x="10" y="42" class="lab">${esc(euro(lo))}</text><text x="${w - 10}" y="42" text-anchor="end" class="lab">${esc(euro(hi))}</text></svg>`;
}

// ---------------------------------------------------------------- the asking price over time

export interface PricePoint { at: number; price: number }

/** The asking price as a step line, from when it was first seen; null with one price only. `past`: of an ad
 *  that is gone, which asks nothing now. */
export function priceSteps(points: PricePoint[], past = false): { svg: string; words: string } | null {
  if (points.length < 2) return null;
  const w = 320, h = 62, top = 20, bot = h - 12;
  const prices = points.map((p) => p.price);
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const y = (v: number) => (hi === lo ? (top + bot) / 2 : top + ((hi - v) / (hi - lo)) * (bot - top));
  const x = (i: number) => 6 + (i / (points.length - 1)) * (w - 70);   // evenly spaced: the dates are written, not scaled
  let d = `M${x(0).toFixed(1)} ${y(points[0]!.price).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) d += ` H${x(i).toFixed(1)} V${y(points[i]!.price).toFixed(1)}`;
  d += ` H${w - 6}`;
  const marks = points.map((p, i) => {
    const change = i === 0 ? '' : p.price - points[i - 1]!.price;
    const label = i === 0 ? `${dayMonth(p.at)}, ${euro(p.price)}` : `${dayMonth(p.at)}, ${Number(change) < 0 ? '−' : '+'}${euro(Math.abs(Number(change))).replace('€ ', '')}`;
    const cls = i === 0 ? '' : Number(change) < 0 ? ' down' : ' up';
    const ty = i === 0 ? y(p.price) - 7 : y(p.price) + (y(p.price) > (top + bot) / 2 ? -6 : 14);
    return `<circle cx="${x(i).toFixed(1)}" cy="${y(p.price).toFixed(1)}" r="3.5" class="dot${cls}"/><text x="${(x(i) + (i ? 6 : 0)).toFixed(1)}" y="${ty.toFixed(1)}" class="lab${cls}">${esc(label)}</text>`;
  }).join('');
  const first = points[0]!, last = points[points.length - 1]!;
  const words = `Listed at ${euro(first.price)} on ${dayMonth(first.at)}${points.slice(1).map((p) => `, ${euro(p.price)} from ${dayMonth(p.at)}`).join('')}. ${past ? 'Last' : 'Now'} ${euro(last.price)}.`;
  return { svg: `<svg class="strip" width="100%" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(words)}"><path d="${d}" class="line"/>${marks}</svg>`, words };
}

// ---------------------------------------------------------------- distance

/** "4,6 km", "12 km": a decimal with a comma, as the site writes every number (html.ts count). */
const kmWords = (k: number) => `${k < 10 ? k.toFixed(1).replace('.', ',') : count(k)} km`;
/** A limit: "6 km", "4,5 km", "12,5 km": a whole number of tenths, its tenth kept past 10 km. */
const limitWords = (k: number) => `${Number.isInteger(k) ? count(k) : k.toFixed(1).replace('.', ',')} km`;

/** The home at the left of a line, the city's centre and station as ticks at their distance. */
export function distanceLine(d: { city: { centre: string; station: string }; centre: number; station: number }): { svg: string; words: string } {
  const w = 320;
  const far = Math.max(3, Math.ceil(Math.max(d.centre, d.station)));
  const x = (k: number) => 10 + (k / far) * (w - 24);
  const name = (s: string) => s.replace(/^the /, '');
  const tick = (k: number, label: string, up: boolean) => {
    const anchor = x(k) > w - 70 ? 'end' : x(k) < 60 ? 'start' : 'middle';
    return `<line x1="${x(k).toFixed(1)}" x2="${x(k).toFixed(1)}" y1="22" y2="34" class="tk2"/><text x="${x(k).toFixed(1)}" y="${up ? 14 : 50}" text-anchor="${anchor}" class="val">${esc(`${label} ${kmWords(k)}`)}</text>`;
  };
  const words = `${kmWords(d.centre)} to ${d.city.centre} and ${kmWords(d.station)} to ${d.city.station}, in a straight line.`;
  return {
    svg: `<svg class="strip" width="100%" height="56" viewBox="0 0 ${w} 56" role="img" aria-label="${esc(words)}"><line x1="10" x2="${w - 14}" y1="28" y2="28" class="ax"/><circle cx="10" cy="28" r="6" class="me"/>${
      tick(d.centre, name(d.city.centre), true)}${tick(d.station, name(d.city.station), false)}</svg>`,
    words,
  };
}

// ---------------------------------------------------------------- side by side

/** Two homes' fit, mirrored: the first grows left, the second right, filled and outlined. */
export function fitMirror(a: Fit | null, b: Fit | null, names: [string, string]): string {
  const side = (fit: Fit | null, k: string, cls: string, flip: boolean) => {
    const s = fit ? fit[k]!.score : null;
    const cells = [0, 1, 2, 3].map((i) => {
      const x = flip ? 120 - (2 + i * 29) - 26 : 2 + i * 29;
      return `<rect x="${x}" y="2" width="26" height="12" rx="2" class="${s === null ? 'q' : i < s ? cls : 'off'}"/>`;
    }).join('');
    return `<svg width="120" height="16" viewBox="0 0 120 16" aria-hidden="true">${cells}</svg>`;
  };
  const words = (fit: Fit | null, k: string) => (fit ? scoreWords(fit[k]!) : 'not judged');
  return `<ul class="bfly">${FIT.map((k) => `<li><span class="a">${side(a, k, 'on', true)}</span><span class="k">${esc(DIM_LABEL[k])}<span class="vh">: ${esc(names[0])} ${esc(words(a, k))}, ${esc(names[1])} ${esc(words(b, k))}</span></span><span class="b">${side(b, k, 'ring', false)}</span></li>`).join('')}</ul>`;
}

/** Two values on one shared line: the first a filled dot, the second a ring. A missing value is not drawn. */
export function twoOnALine(a: number | null, b: number | null, fmt: (v: number) => string, words: string): string {
  const known = [a, b].filter((v): v is number => v !== null && Number.isFinite(v));
  if (!known.length) return '';
  let lo = Math.min(...known), hi = Math.max(...known);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.25;
  lo -= pad; hi += pad;
  const w = 320;
  const x = (v: number) => 12 + ((v - lo) / (hi - lo)) * (w - 24);
  const mark = (v: number | null, cls: string) => (v === null || !Number.isFinite(v) ? ''
    : `<circle cx="${x(v).toFixed(1)}" cy="28" r="7" class="${cls}"/><text x="${x(v).toFixed(1)}" y="12" text-anchor="middle" class="val">${esc(fmt(v))}</text>`);
  return `<svg class="strip" width="100%" height="40" viewBox="0 0 ${w} 40" role="img" aria-label="${esc(words)}"><line x1="12" x2="${w - 12}" y1="28" y2="28" class="ax"/>${mark(a, 'me1')}${mark(b, 'me2')}</svg>`;
}

/** Km beside a limit: kmWords, in tenths where whole km would read as the wrong side of it
 *  ("12,3 km, farther than its 12 km limit"; lib/places.ts tenthsBy). */
const kmBeside = (k: number, limitKm: number | null) => (tenthsBy(k, limitKm) ? `${k.toFixed(1).replace('.', ',')} km` : kmWords(k));
export { kmBeside, kmWords, limitWords };

// ---------------------------------------------------------------- a quiet week

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Europe/Brussels' });

/** The seven calendar days ending today, Brussels time, as [start, end) in ms. */
export function lastSevenDays(now: number): Array<[number, number]> {
  const parts = (t: number) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  // Midnight in Brussels on the day `t` falls on: the local clock read back as UTC, minus the time of day.
  const midnight = (t: number) => {
    const p = parts(t);
    const local = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    const offset = local - Math.floor(t / 1000) * 1000;
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)) - offset;
  };
  const today = midnight(now);
  const starts = Array.from({ length: 8 }, (_, i) => midnight(today - (6 - i) * 86_400_000 + 12 * 3_600_000));
  starts[7] = midnight(today + 36 * 3_600_000);
  return starts.slice(0, 7).map((s, i) => [s, starts[i + 1]!]);
}

/** The week, a column a day, a mark a run: a filled dot when it finished, a ring while it has
 *  not, a cross when it failed. More than three in a day: the number, and a cross or a ring
 *  under it when one failed or has not finished. A dash on a day with none. Under it, in words on
 *  the screen, what it counts (a number alone over a day read as anything); a screen reader hears
 *  them once, as the figure's name. */
export function runsWeek(days: DayRuns[]): string {
  const col = 44, w = col * 7;
  const sum = (k: 'done' | 'failed' | 'running') => days.reduce((n, d) => n + d[k], 0);
  const done = sum('done'), failed = sum('failed'), running = sum('running'), total = done + failed + running;
  const words = !total ? 'No runs in the last seven days.'
    : failed + running === 0 ? `${total} run${total === 1 ? '' : 's'} in the last seven days, all finished.`
      : `${total} run${total === 1 ? '' : 's'} in the last seven days: ${[`${done} finished`, failed ? `${failed} failed` : '', running ? `${running} still running` : ''].filter(Boolean).join(', ')}.`;
  const mark = (kind: string, cx: number, cy: number) => kind === 'ok' ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" class="ok"/>`
    : kind === 'run' ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" class="run"/>`
      : `<path d="M${(cx - 3.5).toFixed(1)} ${(cy - 3.5).toFixed(1)}l7 7m0 -7l-7 7" class="bad"/>`;
  const cells = days.map((d, i) => {
    const cx = i * col + col / 2;
    const n = d.done + d.failed + d.running;
    let body: string;
    if (!n) body = `<line x1="${(cx - 4).toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y1="30" y2="30" class="none"/>`;
    else if (n <= 3) body = [...Array(d.failed).fill('bad'), ...Array(d.running).fill('run'), ...Array(d.done).fill('ok')].map((k, j) => mark(k, cx, 30 - j * 11)).join('');
    else body = `<text x="${cx.toFixed(1)}" y="${d.failed || d.running ? 22 : 34}" text-anchor="middle" class="n">${n}</text>${d.failed ? mark('bad', cx, 33) : d.running ? mark('run', cx, 33) : ''}`;
    return `${body}<text x="${cx.toFixed(1)}" y="52" text-anchor="middle"${i === 6 ? ' class="today"' : ''}>${esc(WEEKDAY.format(new Date(d.start + 12 * 3_600_000)))}</text>`;
  }).join('');
  return `<svg class="week" width="100%" height="56" viewBox="0 0 ${w} 56" role="img" aria-label="${esc(words)}">${cells}</svg><p class="cap" aria-hidden="true">${esc(words)}</p>`;
}

// ---------------------------------------------------------------- how the judges do

const DAY_LONG = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/Brussels' });
const and3 = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

/** The hours from a home's first sighting to its alert, as a figure says them: "68 h", "40 min". */
export function waitWords(hours: number): string {
  return hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : `${count(hours)} h`;
}

/** And as a sentence says them: "68 hours", "40 minutes". */
export function waitLong(hours: number): string {
  const n = hours < 1 ? Math.max(1, Math.round(hours * 60)) : Math.round(hours);
  return `${count(n)} ${hours < 1 ? 'minute' : 'hour'}${n === 1 ? '' : 's'}`;
}

/** The week's alerts against his line, two bars on one scale: this week's amber when it is over
 *  the line (`over`), green when it is not; his line green. HTML. */
export function againstLine(alerts: number, line: number, lineWords: string, over: boolean): string {
  const top = Math.max(alerts, line, 1);
  const width = (v: number) => `${((Math.max(0, v) / top) * 92).toFixed(1)}%`;
  const cls = over ? 'a' : 'g';
  const words = `${alerts ? count(alerts) : 'No'} alert${alerts === 1 ? '' : 's'} this week, against your line of ${lineWords.replace('–', ' to ')} a week.`;
  return `<div class="jline" role="img" aria-label="${esc(words)}"><span>This week</span><span class="tr"><i class="${cls}" style="width:${width(alerts)}"></i></span><b class="${cls}">${esc(count(alerts))}</b>`
    + `<span>Your line</span><span class="tr"><i class="g" style="width:${width(line)}"></i></span><b class="g">${esc(lineWords)}</b></div>`;
}

/** The week's alerts, a column a day as runsWeek draws the runs: a bar the day's alerts with their
 *  number over it, a dash on a day with none, the day under it, today's in bold. Amber when the
 *  week is over his line, green when it is not. */
export function alertsWeek(days: Array<{ start: number; alerts: number }>, over: boolean): string {
  const col = 50, w = col * 7, base = 74, tall = 52;
  const most = Math.max(1, ...days.map((d) => d.alerts));
  const total = days.reduce((n, d) => n + d.alerts, 0);
  const noon = (d: { start: number }) => new Date(d.start + 12 * 3_600_000);
  const words = !total ? 'No alerts in the last seven days.'
    : `${count(total)} alert${total === 1 ? '' : 's'} in the last seven days: ${and3(days.filter((d) => d.alerts).map((d) => `${count(d.alerts)} on ${DAY_LONG.format(noon(d))}`))}.`;
  const cells = days.map((d, i) => {
    const cx = i * col + col / 2;
    const h = d.alerts ? Math.max(3, (d.alerts / most) * tall) : 0;
    const body = d.alerts
      ? `<rect x="${(cx - 16).toFixed(1)}" y="${(base - h).toFixed(1)}" width="32" height="${h.toFixed(1)}" rx="4" class="${over ? 'a' : 'g'}"/><text x="${cx.toFixed(1)}" y="${(base - h - 6).toFixed(1)}" text-anchor="middle" class="n">${esc(count(d.alerts))}</text>`
      : `<line x1="${(cx - 4).toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y1="${base - 1}" y2="${base - 1}" class="none"/>`;
    return `${body}<text x="${cx.toFixed(1)}" y="94" text-anchor="middle"${i === 6 ? ' class="today"' : ''}>${esc(WEEKDAY.format(noon(d)))}</text>`;
  }).join('');
  return `<svg class="jweek" width="100%" viewBox="0 0 ${w} 98" role="img" aria-label="${esc(words)}">${cells}</svg>`;
}

/** The same week, small, for the strip on Today: seven bars, a flat one on a day with none. The
 *  strip says it in words. */
export function alertsSpark(days: Array<{ alerts: number }>, over: boolean): string {
  const most = Math.max(1, ...days.map((d) => d.alerts));
  const bars = days.map((d, i) => {
    const h = d.alerts ? Math.max(3, (d.alerts / most) * 22) : 2;
    return `<rect x="${i * 10}" y="${(22 - h).toFixed(1)}" width="7" height="${h.toFixed(1)}" rx="${d.alerts ? 2 : 1}" class="${d.alerts ? (over ? 'a' : 'g') : 'none'}"/>`;
  }).join('');
  return `<svg class="jspark" width="67" height="22" viewBox="0 0 67 22" aria-hidden="true">${bars}</svg>`;
}

/** A part of a whole as a ring: the part green from the top, the rest red. With no whole, the ring
 *  in outline: unknown, never zero. The words are where it is shown. */
export function shareRing(part: number, whole: number): string {
  const r = 15, around = 2 * Math.PI * r;
  const open = `<svg class="jring" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">`;
  if (!whole) return `${open}<circle cx="18" cy="18" r="${r}" class="q"/></svg>`;
  const share = Math.min(1, Math.max(0, part / whole));
  const arc = share >= 1 ? `<circle cx="18" cy="18" r="${r}" class="ra"/>`
    : share > 0 ? `<circle cx="18" cy="18" r="${r}" class="ra" stroke-dasharray="${(share * around).toFixed(2)} ${around.toFixed(2)}" transform="rotate(-90 18 18)"/>` : '';
  return `${open}<circle cx="18" cy="18" r="${r}" class="rt"/>${arc}</svg>`;
}

/** Hours as the hour bins scale them: 0 to 110, the last bin's 100 and more at its end. */
const SPAN = 110;

/** The time to his phone, small, for the strip: on a line of 0 to 110 hours, the half of the homes
 *  that reached it soonest, from the first of them (`from`, the start of the first bin that holds
 *  one) to the median, and the median as a mark. Unknown: the line alone, dashed. */
export function medianMark(median: number | null, from: number | null): string {
  const w = 96, x = (h: number) => 2 + (Math.min(Math.max(h, 0), SPAN) / SPAN) * (w - 4);
  const open = `<svg class="jmed" width="100%" viewBox="0 0 ${w} 22" aria-hidden="true">`;
  if (median === null) return `${open}<line x1="2" x2="${w - 2}" y1="11" y2="11" class="q"/></svg>`;
  const a = x(Math.min(from ?? 0, median)), b = x(median);
  const half = b - a >= 2 ? `<rect x="${a.toFixed(1)}" y="7" width="${(b - a).toFixed(1)}" height="8" rx="${Math.min(4, (b - a) / 2).toFixed(1)}" class="half"/>` : '';
  return `${open}<line x1="2" x2="${w - 2}" y1="11" y2="11" class="ax"/>${half}<line x1="${b.toFixed(1)}" x2="${b.toFixed(1)}" y1="3" y2="19" class="mk"/></svg>`;
}

/** The hours from a home's first sighting to its alert: ten hours a bar, the last bar 100 and more;
 *  a flat bar where none fell; the median a dashed line; the days marked under them. */
export function hourBins(bins: number[], median: number | null): string {
  const w = 330, n = bins.length, bw = w / n, base = 72, tall = 62;
  const most = Math.max(1, ...bins);
  const x = (h: number) => (Math.min(Math.max(h, 0), SPAN) / SPAN) * w;
  const bars = bins.map((c, i) => {
    const h = c ? Math.max(2, (c / most) * tall) : 2;
    return `<rect x="${(i * bw + 1.5).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, h / 2).toFixed(1)}" class="${c ? 'on' : 'none'}"/>`;
  }).join('');
  const mark = median === null ? '' : `<line x1="${x(median).toFixed(1)}" x2="${x(median).toFixed(1)}" y1="2" y2="${base + 2}" class="med"/>`;
  const days = ([[0, '0'], [24, '1 day'], [48, '2 days'], [72, '3 days'], [96, '4 days']] as const)
    .map(([h, label]) => `<text x="${x(h).toFixed(1)}" y="90">${esc(label)}</text>`).join('');
  const homes = bins.reduce((s, c) => s + c, 0);
  const each = bins.map((c, i) => (!c ? '' : `${count(c)} ${i === n - 1 ? `in ${(n - 1) * 10} hours or more` : i === 0 ? 'within 10 hours' : `in ${i * 10} to ${(i + 1) * 10} hours`}`)).filter(Boolean);
  const words = !homes || median === null ? 'No alert to measure yet.'
    : `From first seen to alert, for ${count(homes)} home${homes === 1 ? '' : 's'}: half took ${waitLong(median)} or less. ${and3(each)}.`;
  return `<svg class="jhours" width="100%" viewBox="0 0 ${w} 94" role="img" aria-label="${esc(words)}">${bars}${mark}${days}</svg>`;
}
