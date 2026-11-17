// Same home? One pair at a time (/same, /same/{pair}): the two ads side by side, each fact once
// where they agree and split where they differ, then the question with three answers, none
// suggested. Where he meets it: one quiet row on Opportunities and a line on each home's page,
// only while a pair waits. Afterwards: the ads of a joined home, "Not this home", and his past
// answers under Settings, each with Change.
//
// The pairs that wait are a stack: "3 of 50" in the heading,
// and an answer brings the next pair in place, with a line for a few seconds that says what it
// did and offers Undo, which brings that pair back where it was. The place in the stack (`n`)
// is in the address and in every form; the count is the pairs answered on the way plus the
// pairs that wait now.
//
// What the machine says here is what it checked, built from stored fields and from the run's
// evidence: never a likelihood, never a recommendation, never a button marked. The evidence
// comes from the run: only the keys known here are read, each checked for its form, and every
// string is escaped.

import type { Env } from '../env.ts';
import { backTo, mayWrite, pageHunt, type Who } from '../people.ts';
import { CHEVRON_LEFT, dayMonth, esc, euro, fragment, HOME_LABEL, notFound, outLink, page, photo, railSame, seeOther, SOURCE_LABEL, streetLine, streetOf, text } from '../lib/html.ts';
import { listedOf, listedWords } from '../lib/parking.ts';
import { km, townOf } from '../lib/places.ts';
import { carriedOf } from '../joins.ts';
import {
  adsOf, answerPair, answersPage, broughtBy, homeWorld, keysOf, pairPage, SAIDS, SCREENS, separateAd, sidesOf, standingOf, stateOf, waitingRow, type WaitingRow,
  type Ad, type Click, type Home, type Named, type PairPage, type PairRow, type Said, type Side, type Stand, type World,
} from '../same.ts';
import { latestClick, waitingState } from '../same.ts';
import { checkWords, screensWaiting, stackCount, type Waiting } from '../lib/screens.ts';
import { BUILDING_SCRIPT } from '../lib/building-client.ts';
import { buildingAt } from './building.ts';
import { parseObject, tapSeen } from '../store.ts';
import { sameReply } from './property.ts';
import { railState } from './settings.ts';

const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
/** How long after an answer the page still offers Undo beside it. */
export const JUST = 30 * 60_000;
/** How long the line after an answer in the stack stays, with its Undo, unless he is on it. */
export const TOAST_MS = 6000;
const TAP = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = /^[a-z][a-z0-9_-]{0,31}:[A-Za-z0-9_.:-]{1,64}$/;
const HOME_ID = /^[A-Za-z0-9_-]{1,64}$/;
const PAIR_ID = /^[1-9][0-9]{0,8}$/;
/** A place in the stack, as an address or a form names it: 1 to 99999. */
const placeOf = (raw: string | null): number | null => (raw !== null && /^[1-9][0-9]{0,4}$/.test(raw) ? Number(raw) : null);
const and = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const source = (s: string) => SOURCE_LABEL[s] ?? s;
const isHttps = (u: unknown): u is string => typeof u === 'string' && /^https:\/\//.test(u);
const town = (pc: string | null) => (pc ? townOf(pc) ?? pc : '');

// The page's own script, after the live one (lib/html.ts LIVE), which saves each answer and puts
// the stack the server sends back in place. When a part is put in place it says so (swapped);
// then, for the stack: the address becomes the one that shows it again (a reload shows this
// pair), and when another pair came in place the window goes to the top, the heading takes the
// focus, and the line about the answer is said to a screen reader. The new pair slides in only
// when he lets things move. The line goes after TOAST_MS, unless his focus or a mouse is on the
// line itself (on its Undo); then Not sure is back in its place.
export const STACK_SCRIPT = `(()=>{if(!document.getElementById('stack'))return;
document.documentElement.classList.add('stackjs');
const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches,hover=()=>matchMedia('(hover: hover)').matches;let shown='',timer=0;
function fade(s){clearTimeout(timer);const bar=s.querySelector('.askbar[data-toast]');if(!bar)return;
const line=bar.querySelector('.sv'),end=()=>{if(!bar.isConnected)return;if(line&&(line.contains(document.activeElement)||(hover()&&line.matches(':hover')))){timer=setTimeout(end,1000);return}
bar.removeAttribute('data-toast');const said=bar.querySelector('.sv .said');if(said)said.textContent='';bar.querySelectorAll('.sv form').forEach(f=>f.remove());if(!bar.querySelector('form'))bar.remove()};
timer=setTimeout(end,${TOAST_MS})}
function arrived(s,first){const now=s.dataset.pair+'|'+s.dataset.n,moved=!first&&now!==shown;shown=now;
if(s.dataset.url&&location.pathname+location.search!==s.dataset.url)history.replaceState(history.state,'',s.dataset.url);
if(moved){if(!still())s.classList.add('moved');if(scrollY>0)scrollTo(0,0);const h=s.querySelector('h1');if(h)h.focus({preventScroll:true})}
const l=s.querySelector('.askbar .sv .said'),e=s.dataset.pair?null:s.querySelector('.empty1 b'),t=[l?l.textContent:'',e?e.textContent+'.':''].join(' ').replace(/\\s+/g,' ').trim();
if(!first&&t)document.dispatchEvent(new CustomEvent('say',{detail:t}));
fade(s)}
document.addEventListener('swapped',e=>{const s=e.target;if(s&&s.id==='stack')arrived(s,0)});
arrived(document.getElementById('stack'),1)})();`;

// ---------------------------------------------------------------- the run's evidence, read with care

/** What the run counted for a pair, keeping only what this page knows how to say. */
interface Evidence { distance_m: number | null; floor: Record<string, number>; floorFrom: string | null; sameFiles: Array<[string, string]>; looked: Looked | null }
/** What a model said of the photos of both ads (house/look.py), and the ads it looked at, by home. */
interface Looked { says: 'same' | 'other' | 'unsure'; sure: number; why: string; ads: Record<string, unknown>; at: number | null }

function lookedOf(v: unknown): Looked | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { says, sure, why, ads, at } = v as Record<string, unknown>;
  if ((says !== 'same' && says !== 'other' && says !== 'unsure') || typeof sure !== 'number' || !Number.isInteger(sure) || sure < 0 || sure > 100) return null;
  if (typeof why !== 'string' || why.length > 200 || !ads || typeof ads !== 'object' || Array.isArray(ads)) return null;
  return { says, sure, why, ads: ads as Record<string, unknown>, at: typeof at === 'number' && Number.isInteger(at) && at > 0 ? at : null };
}

function evidenceOf(raw: string | null): Evidence {
  const e = raw === null ? {} : parseObject(raw);
  const dist = typeof e.distance_m === 'number' && Number.isFinite(e.distance_m) && e.distance_m >= 0 && e.distance_m < 100_000 ? Math.round(e.distance_m) : null;
  const floor: Record<string, number> = {};
  let floorFrom: string | null = null;
  if (e.floor && typeof e.floor === 'object' && !Array.isArray(e.floor)) {
    for (const [k, v] of Object.entries(e.floor as Record<string, unknown>)) {
      if (k === 'from') floorFrom = v === 'text' || v === 'facts' ? v : null;
      else if (typeof v === 'number' && Number.isInteger(v) && v >= -2 && v <= 200) floor[k] = v;
    }
  }
  const sameFiles = Array.isArray(e.same_files)
    ? e.same_files.filter((p): p is [string, string] => Array.isArray(p) && p.length === 2 && isHttps(p[0]) && isHttps(p[1])).slice(0, 60) : [];
  return { distance_m: dist, floor, floorFrom, sameFiles, looked: lookedOf(e.looked) };
}

// ---------------------------------------------------------------- the facts, side by side

const ordinal = (n: number) => (n === 0 ? 'Ground floor' : n < 0 ? `Basement ${-n}` : `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);

const firstOf = (s: Side, field: string): unknown => {
  for (const ad of s.ads) if (ad.data[field] !== null && ad.data[field] !== undefined && ad.data[field] !== '') return ad.data[field];
  return null;
};

/** What a side's ads list for parking, read ad by ad as the home's page reads it (lib/parking.ts):
 *  a garage two of its ads list, as a box and as an indoor place, is one garage. */
function parkingOf(s: Side): string | null {
  const listed = listedOf(s.ads.map((ad) => ad.data));
  return listed ? listedWords(listed) || 'None' : null;
}

const addressOf = (h: Home) => [streetLine(h), town(h.postcode)].filter(Boolean).join(', ');
const photosOf = (s: Side): string[] => s.ads.flatMap((ad) => (Array.isArray(ad.data.photos) ? ad.data.photos.filter(isHttps) : [])).slice(0, 60);
const firstPhoto = (s: Side): string | null => photosOf(s)[0] ?? (isHttps(s.home.main_photo) ? s.home.main_photo : null);
const metres = (a: Home, b: Home): number | null =>
  a.lat !== null && a.lon !== null && b.lat !== null && b.lon !== null ? Math.round(km([a.lat, a.lon], [b.lat, b.lon]) * 1000) : null;

/** Why he is asked: one fixed sentence for each reason the run's rules give (house/identity.py
 *  `compare`, `plan`, `place`), saying what that reason states and nothing more. The run's own
 *  words are never shown, and a reason without a sentence here gets the one that claims
 *  nothing. A sentence never says which answer is likelier. */
const WHY: Record<string, string> = {
  'same address, no box': 'Both ads give the same address, without a box.',
  'same address, different facts': 'Both ads give the same address, and facts that differ.',
  'same building': 'Both ads are in the same building.',
  'same place': 'Both ads are at about the same place on the map.',
  'same street and number, another postcode': 'Both ads give the same street and number, under two postcodes.',
  'same certificate, different address': 'Both ads give the same energy certificate, at two different addresses.',
  'same certificate, different facts': 'Both ads give the same energy certificate, and facts that differ.',
  'same certificate, far apart': 'Both ads give the same energy certificate, at two places far apart.',
  'same certificate, another floor': 'Both ads give the same energy certificate, on two different floors.',
  'one set of photos, different address': 'Both ads show the same photos, at two different addresses.',
  'same facts, other photos': 'Both ads give the same price, living area, bedrooms and energy use, and show different photos.',
  'same facts, one ad a portal': 'Both ads give the same price, living area, bedrooms and energy use.',
  'same facts, different address': 'Both ads give the same price, living area, bedrooms and energy use, at two different addresses.',
  'one set of photos, two prices': 'Both ads show the same photos, at two prices, on one site at the same time.',
  'one set of photos, another energy use': 'Both ads show the same photos, and give a different energy use.',
  'same Brussels certificate': 'Both ads give the same Brussels energy certificate.',
  'same register address': 'The official address register gives both ads the same address.',
  'one of several homes at this address': 'More than one home is stored at this address.',
  'one of several homes with the same photos': 'More than one home is stored with these photos.',
};
const NEUTRAL = 'The rules could not tell whether these are one home.';

export function whyLine(reason: string): string {
  if (/, and you answered on both$/.test(reason)) return 'You answered on both of these, so only you can say whether they are one home.';
  if (/, in a group that is not settled$/.test(reason)) return 'These two are part of a group of ads the rules could not settle.';
  if (/^joined by the rule\b/.test(reason)) return 'The rules had joined these two ads; you took them apart.';
  if (reason === 'joined') return 'These two ads were joined as one home; you took them apart.';
  return Object.hasOwn(WHY, reason) ? WHY[reason]! : NEUTRAL;
}

/** What a model saw in the photos of both ads, while the two sides hold the ads it looked at: a suggestion, said as one. It
 *  joins nothing. The form names the look its page shows (`looked`, when it was made), and his answer keeps that one alone. */
function lookLine(looked: Looked | null, sides: [Side, Side]): string {
  if (!looked) return '';
  const keys = (v: unknown) => (Array.isArray(v) ? v.map(String).sort().join() : null);
  if (sides.some((s) => keys(looked.ads[s.home.id]) !== s.ads.map((ad) => ad.key).sort().join())) return '';
  const says = looked.says === 'unsure' ? ' and cannot tell' : `: probably ${looked.says === 'same' ? 'one home' : 'two homes'}, ${looked.sure}% sure`;
  return `<p class="why look"><b>A model compared the photos${says}.</b> ${esc(looked.why)}</p>`;
}

interface Row { k: string; a: string | null; b: string | null; note?: string; num?: [number | null, number | null] }

function factRows(sa: Side, sb: Side, e: Evidence): Row[] {
  const [a, b] = [sa.home, sb.home];
  const has = (v: string | null) => v !== null && v !== '';
  const where: string[] = [];
  if (!has(a.number) && !has(b.number)) where.push('No number or box in either ad.');
  else if (!has(a.box) && !has(b.box)) where.push('No box in either ad.');
  const m = metres(a, b) ?? e.distance_m;
  if (m !== null) where.push(`Pins ${m} m apart.`);
  const fa = e.floor[a.id], fb = e.floor[b.id];
  const from = e.floorFrom === 'text' ? 'from the text' : null;
  const rows: Row[] = [
    { k: 'Address', a: addressOf(a) || null, b: addressOf(b) || null, note: where.join(' ') },
    { k: 'Floor', a: fa === undefined ? null : ordinal(fa), b: fb === undefined ? null : ordinal(fb), note: from && fa !== undefined && fb !== undefined ? `${from} of both` : from ?? undefined },
    { k: 'Living area', a: a.living_m2 === null ? null : `${a.living_m2} m²`, b: b.living_m2 === null ? null : `${b.living_m2} m²`, num: [a.living_m2, b.living_m2] },
    { k: 'Bedrooms', a: a.bedrooms === null ? null : String(a.bedrooms), b: b.bedrooms === null ? null : String(b.bedrooms) },
    { k: 'Price', a: a.price === null ? null : euro(a.price), b: b.price === null ? null : euro(b.price), num: [a.price, b.price] },
    { k: 'Parking', a: parkingOf(sa), b: parkingOf(sb) },
    { k: 'Agency', a: typeof firstOf(sa, 'agency') === 'string' ? String(firstOf(sa, 'agency')) : null, b: typeof firstOf(sb, 'agency') === 'string' ? String(firstOf(sb, 'agency')) : null },
  ];
  return rows.filter((r) => r.k === 'Address' || r.a !== null || r.b !== null);
}

const same = (x: string | null, y: string | null) => x !== null && y !== null && x.trim().toLowerCase() === y.trim().toLowerCase();

function factsHtml(rows: Row[]): string {
  return `<div class="fx">${rows.map((r) => {
    if (same(r.a, r.b)) {
      return `<div class="fr ag"><span class="k">${esc(r.k)}</span><span class="both">${esc(r.a)}</span>${r.note ? `<span class="nt2">${esc(r.note)}</span>` : ''}</div>`;
    }
    const top = r.num && r.num[0] !== null && r.num[1] !== null && r.num[0] > 0 && r.num[1] > 0 ? Math.max(r.num[0], r.num[1]) : null;
    const val = (v: string | null, n: number | null) => v === null ? '<span class="val none">Not stated</span>'
      : `<span class="val">${esc(v)}${top !== null && n !== null ? `<i class="vb" style="--r:${(n / top).toFixed(3)}" aria-hidden="true"></i>` : ''}</span>`;
    return `<div class="fr df"><span class="k">${esc(r.k)}</span>${val(r.a, r.num?.[0] ?? null)}${val(r.b, r.num?.[1] ?? null)}${r.note ? `<span class="nt3">${esc(r.note)}</span>` : ''}</div>`;
  }).join('')}</div>`;
}

/** The photos: the ones only one ad has, in its column, then the files both ads share, once.
 *  A shared file counts only when it is one of the stored photos of both ads. */
function photoParts(sa: Side, sb: Side, e: Evidence): { top: [string[], string[]]; html: string } {
  const [pa, pb] = [photosOf(sa), photosOf(sb)];
  const shared: string[] = [];
  const inShared = new Set<string>();
  for (const [x, y] of e.sameFiles) {
    const [u, v] = pa.includes(x) && pb.includes(y) ? [x, y] : pa.includes(y) && pb.includes(x) ? [y, x] : [null, null];
    if (u && v && !inShared.has(u)) { shared.push(u); inShared.add(u); inShared.add(v); }
  }
  const [oa, ob] = [pa.filter((u) => !inShared.has(u)), pb.filter((u) => !inShared.has(u))];
  const grid = (us: string[]) => `<div class="pg">${us.slice(0, 12).map((u) => photo(u)).join('')}</div>`;
  const known = e.sameFiles.length > 0;
  const n = shared.length;
  const sharedHtml = n ? `<h2>The same picture in both ads<small>${n}</small></h2><div class="shared">${shared.slice(0, 8).map((u, i) =>
    `<span>${photo(u)}${i === 3 && n > 4 ? `<b class="plus ph">+${n - 3}</b>` : ''}${i === 7 && n > 8 ? `<b class="plus dk">+${n - 7}</b>` : ''}</span>`).join('')}</div>` : '';
  const html = !pa.length && !pb.length ? '' : `<section class="pp"><h2>${known ? 'Photos only in this ad' : 'The photos of each ad'}</h2><div class="ptwo">
<div class="pc"><small>${known ? `${oa.length} of ${pa.length}` : `${pa.length}`}</small>${grid(oa)}</div><div class="pc"><small>${known ? `${ob.length} of ${pb.length}` : `${pb.length}`}</small>${grid(ob)}</div></div>${sharedHtml}</section>`;
  return { top: [[...(pa[0] ? [pa[0]] : []), ...oa.filter((u) => u !== pa[0]).slice(0, 2)], [...(pb[0] ? [pb[0]] : []), ...ob.filter((u) => u !== pb[0]).slice(0, 2)]], html };
}

/** One side: its photos, and every ad of it by name. His answer is about exactly these ads. */
function adColumn(s: Side, pics: string[]): string {
  const fallback = isHttps(s.home.main_photo) ? [s.home.main_photo] : [];
  const shown = pics.length ? pics : fallback;
  const ads = s.ads.map((ad) => `<p class="adsrc"><b>${esc(source(ad.source))}</b>${outLink(ad.url, 'Open ad')}</p>`).join('') || '<p class="adsrc"><b>No ad</b></p>';
  return `<div class="col"><div class="cph">${shown.map((u, i) => photo(u, i === 0)).join('') || '<span class="nph"></span>'}</div>
${ads}</div>`;
}

/** What the page shows of the two sides, in two pieces: why he is asked, the two columns and
 *  the facts; and the photos below the question. */
function shownParts(p: PairRow, st: Stand): { shown: string; photos: string } {
  const [sa, sb] = st.sides;
  const e = evidenceOf(p.evidence);
  const pics = photoParts(sa, sb, e);
  return {
    shown: `<div id="shown-${p.id}"><p class="why">${esc(whyLine(p.reason))}</p>${lookLine(e.looked, st.sides)}
<div class="twin">${adColumn(sa, pics.top[0])}${adColumn(sb, pics.top[1])}</div>
${factsHtml(factRows(sa, sb, e))}</div>`,
    photos: `<div id="photos-${p.id}">${pics.html}</div>`,
  };
}

// ---------------------------------------------------------------- the question

const WORDS: Record<string, string> = { same: 'same home', different: 'two homes', later: 'not sure' };
/** Why an answer did not do what its button says: one fixed line for each code. The reply to
 *  his tap carries the line; without script the redirect carries the code and the time, and
 *  the page prints the line for it. Nothing from an address is ever shown. */
export const SAID: Record<Said, string> = {
  held_join: '<b>Not joined.</b> Another home holds this address; nothing was changed.',
  held_apart: '<b>Not taken apart.</b> Another home holds the address this ad would go back to; nothing was changed.',
  indirect: '<b>Not taken apart.</b> These ads were joined through a third home: take them apart on its page, with Not this home.',
  placed: '<b>Not taken apart.</b> The rules stored these two ads as one home, and there is no join of just these to take apart; nothing was changed.',
  answered_two: '<b>Not joined.</b> You answered that two of these ads are two homes; change that answer first.',
  answered_unsure: '<b>Not joined.</b> Joining these would also join two ads you were not sure about; answer about those first.',
  answered_same: '<b>Not taken apart.</b> That would also take apart two ads you called the same home; change that answer first.',
  joined: '<b>Nothing changed.</b> These two ads are one home now. To take them apart, answer Two homes.',
  out: '<b>Nothing changed.</b> That ad is not part of this home.',
  changed: '<b>Nothing changed.</b> These ads changed while you answered; this is how they stand now.',
  empty: '<b>Nothing changed.</b> One of these two has no ad any more; there is nothing to answer.',
  settled: '<b>Not joined.</b> The facts keep two of these ads apart; nothing was changed.',
};
const saidOf = (raw: string | null): Said | null => (SAIDS.includes(raw as Said) ? (raw as Said) : null);
/** How long after a tap the address it was sent back to may still say why it did nothing. */
const SAID_FOR = 2 * 60_000;
/** A line an address names is said only for a tap of a moment ago: `t` is when, in milliseconds. */
const fresh = (t: string | null | undefined, now: number): boolean => typeof t === 'string' && /^[0-9]{13}$/.test(t) && Math.abs(now - Number(t)) < SAID_FOR;
/** The address a tap without script goes back to, when there is something to say. */
const saying = (path: string, said: Said | null, now: number, extra = ''): string => (said ? `${path}?said=${said}&t=${now}${extra}` : path);

const fieldOf = (name: string, keys: string[]) => `<input type="hidden" name="${name}" value="${esc(keys.join(','))}">`;
/** What the pair's forms carry: where he is, the home whose page it is, the pair they were drawn
 *  for, (for an answer) the ads of both sides as the page shows them, and in the stack its place. */
const hiddenOf = (pair: number, from: string, home: string, back = '', ads: Named | null = null, place: number | null = null, looked: number | null = null) =>
  `<input type="hidden" name="from" value="${esc(from)}">${home ? `<input type="hidden" name="home" value="${esc(home)}">` : ''}<input type="hidden" name="pair" value="${pair}">${
    ads ? fieldOf('ads_a', ads.a) + fieldOf('ads_b', ads.b) : ''}${back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''}${
    place !== null ? `<input type="hidden" name="n" value="${place}">` : ''}${looked !== null ? `<input type="hidden" name="looked" value="${looked}">` : ''}`;

/** The line after an answer in the stack, for a few seconds: what it did, of the pair by its
 *  place ("Pair 3"), with the Undo of that click. Or, after Undo, that the pair is back. After a
 *  Save on an address's screen (pages/building.ts), its own Undo (`form`). */
export interface Toast { line: string; undo: { pair: number; click: number; place: number } | null; form?: string }

const TOLD: Record<string, (k: number) => string> = {
  same: (k) => `<b>Joined.</b> Pair ${k} is one home now.`,
  different: (k) => `<b>Two homes.</b> Pair ${k} is not asked again.`,
  later: (k) => `<b>Set aside.</b> Pair ${k} comes back if an ad changes.`,
};

/** The line about pair `pair`, at place `k`, from his latest click on it: only an answer of a
 *  moment ago, never an Undo, Not this home, or an answer from long before. */
export function toastOf(pair: number, c: Click | null, k: number, now: number): Toast | null {
  if (!c || !Object.hasOwn(TOLD, c.answer) || Math.abs(now - c.at) >= SAID_FOR) return null;
  return { line: TOLD[c.answer]!(k), undo: { pair, click: c.id, place: k } };
}

const undone = (k: number): Toast => ({ line: `<b>Undone.</b> Pair ${k} is back.`, undo: null });

/** Undo of an answer in the stack: a form of the pair it is about, which says that pair's place. */
const undoForm = (u: NonNullable<Toast['undo']>) => `<form method="post" action="/same/${u.pair}" data-live data-said data-once>${hiddenOf(u.pair, 'same', '', '', null, u.place)}<input type="hidden" name="undoes" value="${u.click}"><button class="link" name="answer" value="undo">Undo<span class="vh"> your answer about pair ${u.place}</span></button></form>`;

/** The answer: the question, two equal buttons and the text button, and the one status line.
 *  Every answer names the ads of both sides as this page shows them. "Not sure" is offered only
 *  while the two are two homes: it never takes a join apart. A pair with a side that has no ad
 *  has no question, and no button. `data-once`: his page holds a second tap while the first is
 *  on its way. In the stack (`place`) every form says the place, the status line says what the
 *  answer before did (`toast`, in place of Not sure for a few seconds), and the pair's own line
 *  about an answer of a moment ago is not said: in the stack that answer moved it on. */
function askPart(p: PairRow, now: number, last: Click | null, said: Said | null, more: boolean, st: Stand, place: number | null = null, toast: Toast | null = null): string {
  const state = stateOf(p);
  const just = place === null && last !== null && now - last.at < JUST && last.answer !== 'undo' && !said;
  const { looked } = evidenceOf(p.evidence);
  const hidden = hiddenOf(p.id, 'same', '', '', adsOf(p), place, lookLine(looked, st.sides) ? looked!.at : null);
  const form = `method="post" action="/same/${p.id}" data-live data-said data-once`;
  const btn = (v: string, words: string) => `<button name="answer" value="${v}" aria-pressed="${state === v}"${state === v ? ' class="on"' : ''}>${words}</button>`;
  const lines = said ? SAID[said]
    : toast ? toast.line
      : st.empty ? 'One of these two has no ad any more; there is nothing to answer.'
        : just && state === 'same' ? (st.together ? '<b>Joined.</b> One home now, with both ads.' : '')
          : just && state === 'different' ? '<b>Kept as two homes.</b> Not asked again.'
            : just && state === 'later' ? 'Asked again if either ad changes.'
              : state !== 'open' && p.decided_at !== null ? `Your answer: ${WORDS[state]}, ${esc(dayMonth(p.decided_at))}`
                : state === 'later' && p.later_at !== null ? `Your answer: not sure, ${esc(dayMonth(p.later_at))}` : '';
  const undo = toast?.form ? toast.form : toast?.undo ? undoForm(toast.undo)
    : just ? `<form ${form}>${hiddenOf(p.id, 'same', '')}<input type="hidden" name="undoes" value="${last!.id}"><button class="link" name="answer" value="undo">Undo</button></form>` : '';
  const later = just || st.empty || st.touching.length ? '' : `<form class="lf" ${form}>${hidden}<button class="later" name="answer" value="later">Not sure, ask me later</button></form>`;
  const next = more && (just || state !== 'open') ? `<p class="next"><a class="link" href="${place === null ? '/same' : `/same?n=${place + 1}`}">Next pair</a></p>` : '';
  const answers = st.empty ? '' : `<form class="ans" ${form}>${hidden}${btn('same', 'Same home')}${btn('different', 'Two homes')}</form>${later}`;
  return `<section class="askbar${just ? ' done' : ''}" id="pair-${p.id}" aria-label="Your answer"${toast ? ' data-toast' : ''}><p class="q">Are these two ads for the same home?</p>
${answers}
<div class="sv"><span class="said">${lines ? `<span>${lines}</span>` : ''}</span>${undo}</div>${next}</section>`;
}

/** Whether a line named in an address may be said of the pair as it stands: one that can be
 *  checked is said only while it is true. */
const saidTrue = (said: Said, st: Stand): boolean => (said === 'joined' ? st.touching.length > 0 : said === 'empty' ? st.empty : said !== 'out');

/** The pair's page as one part, the one an answer redraws: the heading, with the place in the
 *  stack and how many there are ("3 of 50"), why he is asked, the two ads and their facts, the
 *  answer, the photos. `data-url` is the address that shows it again; his page's script puts it
 *  in the address bar, and moves to the heading when another pair comes in place. */
function stackPart(p: PairRow, st: Stand, now: number, last: Click | null, said: Said | null, more: boolean, place: number | null, total: number, toast: Toast | null): string {
  const parts = shownParts(p, st);
  const url = place === null || place === 1 ? `/same/${p.id}` : `/same/${p.id}?n=${place}`;
  const count = place === null ? '' : `<span class="vh"> Pair</span> <span class="cnt">${place} of ${total}</span>`;
  return `<div class="stack" id="stack" data-part data-pair="${p.id}" data-n="${place ?? ''}" data-url="${url}">
<header class="sph"><h1 class="title" tabindex="-1">Same home?${count}</h1></header>
${parts.shown}${askPart(p, now, last, said, more, st, place, toast)}${parts.photos}</div>`;
}

/** Nothing left to check: said plainly, with the way back to the home screen; and the line about
 *  the last answer, with its Undo, while it is fresh. */
export function emptyPart(toast: Toast | null): string {
  const bar = toast ? `
<section class="askbar only" aria-label="Your answer" data-toast><div class="sv"><span class="said"><span>${toast.line}</span></span>${toast.form ?? (toast.undo ? undoForm(toast.undo) : '')}</div></section>` : '';
  return `<div class="stack" id="stack" data-part data-pair="" data-n="" data-url="/same">
<header class="sph"><h1 class="title" tabindex="-1">Same home?</h1></header>
<div class="empty1"><b>Nothing left to check</b>Every pair of ads has an answer.</div>
<p class="gohome"><a class="btn" href="/">Back to ${esc(HOME_LABEL)}</a></p>${bar}</div>`;
}

/** The page around the stack: the way back, and the line a screen reader hears when a pair comes in place. */
export async function stackPage(env: Env, who: Who, now: number, part: string, waiting: Waiting): Promise<Response> {
  const body = `<div class="sp"><a class="back phone" href="/">${CHEVRON_LEFT}${esc(HOME_LABEL)}</a>
${part}
</div>`;
  return page('Same home?', body, 200, true, { active: 'home', rail: await railState(env, who, now, { same: waiting }), script: STACK_SCRIPT + BUILDING_SCRIPT });
}

/** The front of the stack, at `place`: the first screen that waits (lib/screens.ts), other than
 *  the one of pair `skip` or the address `skipAt`; an address's screen (pages/building.ts) or a
 *  pair's. `about`: the pair answered just before, at its place, for the line about that answer;
 *  or that line itself (`toast`). Nothing left: said plainly. */
export async function frontPart(env: Env, now: number, place: number, opts: { skip?: number | null; skipAt?: string | null; toast?: Toast | null;
  about?: { pair: number; place: number } | null; known?: Waiting } = {}): Promise<{ part: string; waiting: Waiting }> {
  const state = opts.known ?? (await waitingState(env));
  const next = state.screens.find((s) => (!opts.skipAt || s.at !== opts.skipAt) && (opts.skip == null || !s.pairs.includes(opts.skip))) ?? null;
  let toast = opts.toast ?? null;
  const about = opts.about ?? null;
  if (!next || next.at) {
    if (about) toast = toastOf(about.pair, await latestClick(env, about.pair), about.place, now);
    if (!next) return { part: emptyPart(toast), waiting: state };
    const part = await buildingAt(env, next.at!, state.ids, state.screens, place, toast);
    if (part) return { part, waiting: state };
  }
  const read = await pairPage(env, next.pairs[0]!, { about: about?.pair ?? null, known: state.ids });
  if (about) toast = toastOf(about.pair, read.about, about.place, now);
  const p = read.pair;
  const st = p ? standingOf(read.world, p) : null;
  if (!p || !st) return { part: emptyPart(toast), waiting: state };
  return { part: stackPart(p, st, now, null, null, state.ids.some((w) => w !== p.id), place, stackCount(place, state.screens, { pair: p.id }), toast), waiting: state };
}

/** The pair's page. Without `id`, the first pair that waits; with none waiting, nothing left.
 *  A pair that waits is in the stack, at the place the address names (`n`) or at 1; so is a pair
 *  the address gives a place. `after`: the pair answered just before, for the line about it
 *  (a plain form's answer lands here). */
export async function renderPair(env: Env, who: Who, now: number, id: number | null, url: URL): Promise<Response> {
  const n = placeOf(url.searchParams.get('n'));
  const after = url.searchParams.get('after');
  const about = after !== null && PAIR_ID.test(after) ? Number(after) : null;
  if (id === null) {
    // The front of the stack: the first screen that waits, a pair's or an address's.
    const front = await frontPart(env, now, n ?? 1, { about: about !== null && n !== null && n > 1 ? { pair: about, place: n - 1 } : null });
    return stackPage(env, who, now, front.part, front.waiting);
  }
  const state = await waitingState(env);
  const read = await pairPage(env, id, { about, known: state.ids });
  const p = read.pair;
  const toast = about !== null && n !== null && n > 1 ? toastOf(about, read.about, n - 1, now) : null;
  const st = p ? standingOf(read.world, p) : null;
  if (!p || !st) return notFound();
  // A line named in the address: its fixed words, for a tap of a moment ago, and only while it can be true.
  const named = saidOf(url.searchParams.get('said'));
  const said = named && fresh(url.searchParams.get('t'), now) && saidTrue(named, st) ? named : null;
  const place = n ?? (read.waits ? 1 : null);
  const last = read.clicks.length ? read.clicks[read.clicks.length - 1]! : null;
  const part = stackPart(p, st, now, last, said, read.waiting.some((w) => w !== p.id), place, place === null ? 0 : stackCount(place, state.screens, { pair: p.id }), said ? null : toast);
  return stackPage(env, who, now, part, state);
}

/** What an answer redraws, with his page's script: the stack, and the count in the rail. In the
 *  stack (`place`), an answer that stands brings the next pair that waits in place, one further
 *  on, with the line about the one answered; Undo brings that pair back at its place. Otherwise
 *  the same pair, saying what the answer did, or why it did nothing ("this is how they stand
 *  now" included: the two sides are drawn again too). */
async function pairReply(env: Env, id: number, now: number, said: Said | null, place: number | null, answer: string): Promise<Response> {
  const on = place !== null && said === null && answer !== 'undo';
  const state = await waitingState(env);
  const rail = railSame(state);
  if (on) {
    const front = await frontPart(env, now, place + 1, { skip: id, about: { pair: id, place }, known: state });
    return fragment([front.part, rail].join('\n'));
  }
  const read = await pairPage(env, id, { about: id, known: state.ids });
  const p = read.pair;
  const st = p ? standingOf(read.world, p) : null;
  if (!p || !st) return notFound();
  const last = read.clicks.length ? read.clicks[read.clicks.length - 1]! : null;
  const toast = place !== null && answer === 'undo' && said === null && read.waits ? undone(place) : null;
  return fragment([stackPart(p, st, now, last, said, read.waiting.some((w) => w !== id), place, place === null ? 0 : stackCount(place, state.screens, { pair: p.id }), toast), rail].join('\n'));
}

// ---------------------------------------------------------------- his answers

/** "Voorbeeldsesteenweg, 98 and 95 m²", "Modelstraat 84 bus 0306, Site A and Site B". */
function pairTitle(sa: Side, sb: Side, state: string): string {
  const [a, b] = [sa.home, sb.home];
  const [la, lb] = [streetLine(a), streetLine(b)];
  const where = !la && !lb ? 'Address unknown' : same(la, lb) || !lb ? la : !la ? lb : `${la} and ${lb}`;
  if (state === 'same') {
    const names = [...new Set([...sa.ads, ...sb.ads].map((ad) => source(ad.source)))];
    return [where, and(names)].filter(Boolean).join(', ');
  }
  const m2 = a.living_m2 !== null && b.living_m2 !== null ? (a.living_m2 === b.living_m2 ? `${a.living_m2} m²` : `${a.living_m2} and ${b.living_m2} m²`) : '';
  return [where, m2].filter(Boolean).join(', ');
}

export async function renderAnswers(env: Env, who: Who, now: number): Promise<Response> {
  const { world, waiting } = await answersPage(env);
  const rows: string[] = [];
  for (const p of world.pairs) {
    if (waiting.ids.includes(p.id)) continue;
    const sides = sidesOf(world, p);
    if (!sides) continue;
    const state = stateOf(p);
    const when = p.decided_at ?? p.later_at;
    const thumbs = sides.map((s) => firstPhoto(s)).filter(isHttps).map((u) => photo(u)).join('');
    rows.push(`<li><span class="pr">${thumbs}</span><span class="t">${esc(pairTitle(sides[0], sides[1], state))}<small>Your answer${when ? `, ${esc(dayMonth(when))}` : ''}</small></span>
<span class="a">${state === 'same' ? 'Same home' : state === 'different' ? 'Two homes' : 'Not sure'}<a href="/same/${p.id}">Change<span class="vh"> your answer about ${esc(pairTitle(sides[0], sides[1], state))}</span></a></span></li>`);
  }
  const top = screensWaiting(waiting)
    ? `<a class="task" href="/same"><span class="txt"><b>${checkWords(waiting)}</b></span>${CHEVRON}</a>`
    : '<div class="empty1"><b>Nothing to check</b>Every pair of ads has an answer.</div>';
  const body = `<div class="sp"><a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a><header class="sph"><h1 class="title">Same home?</h1></header>
${top}${rows.length ? `<h2 class="sec2">Your answers</h2><ul class="pa">${rows.join('')}</ul>` : ''}</div>`;
  return page('Same home?', body, 200, true, { active: 'same', rail: await railState(env, who, now, { same: waiting }) });
}

// ---------------------------------------------------------------- where he meets it

/** The quiet row on Opportunities, from the pairs that wait: nothing when none does. It names the
 *  first screen of the stack, the one its tap opens (its first pair is the first that waits), and
 *  counts the screens after it: "Two ads on Teststraat, Heffen, and 4 more", "5 homes at Teststraat 21, Heffen, and 137 more". */
export function rowOf({ world: w, waiting }: WaitingRow): string {
  const p = w.pairs[0];
  const sides = p ? sidesOf(w, p) : null;
  if (!p || !sides) return '';
  const [a, b] = [sides[0].home, sides[1].home];
  const [sa, sb] = [streetOf(a.street), streetOf(b.street)];
  const first = waiting.screens[0];
  const at = first?.at && first.pairs.includes(p.id) ? first : null;
  const street = sa && same(sa, sb) ? (at ? [sa, (a.number ?? '').trim()].filter(Boolean).join(' ') : sa) : '';
  const place = street ? [street, town(a.postcode)].filter(Boolean).join(', ') : '';
  const what = at ? (place ? `${at.homes} homes at ${place}` : `${at.homes} homes at one address`)
    : place ? `Two ads on ${place}` : 'Two ads that may be one home';
  const more = screensWaiting(waiting) - 1;
  const line = `${what}${more > 0 ? `, and ${more} more` : ''}`;
  const thumbs = sides.map((s) => firstPhoto(s)).filter(isHttps).map((u) => photo(u)).join('');
  return `<a class="task same" href="/same"><span class="pr">${thumbs}</span><span class="txt"><b>Same home?</b><small>${esc(line)}</small></span>${CHEVRON}</a>`;
}

/** The row on Opportunities and the pairs that wait, when no home's page is read with it. */
export async function sameRow(env: Env): Promise<{ row: string; waiting: Waiting }> {
  const r = await waitingRow(env);
  return { row: rowOf(r), waiting: r.waiting };
}

/** What a home's page says about the pairs it is in and the ads it has. */
export interface HomeSame {
  id: string;
  waiting: Array<{ pair: number; other: Home; photo: string | null }>;
  apart: Array<{ pair: number; other: Home; at: number | null }>;
  /** Its ads, its own first. `leaves`: the portals of the other ads that leave with this one, when Not this home is offered. */
  ads: Array<{ key: string; source: string; url: string; price: number | null; gone: boolean; photo: string | null; origin: 'first' | 'him' | 'rule' | null; at: number | null;
    group: string[] }>;
  /** Ads taken out of this home a moment ago, with the click that took them. */
  out: Array<{ key: string; source: string; price: number | null; photo: string | null; pair: number; click: number }>;
  /** The homes joined into this one, by id: the portals of the ads that were each one's own. */
  cameFrom: Record<string, string[]>;
  /** The pairs that wait and the screens they make, for the rail. */
  stack: Waiting;
  /** The row on Opportunities, when it was asked for with the home. */
  row: string;
  /** A line to say in the ads' status, already checked to be true. */
  said: Said | null;
}

const shortHome = (h: Home) => [streetLine(h) || addressOf(h) || 'Address unknown', h.living_m2 !== null ? `${h.living_m2} m²` : '', h.price !== null ? euro(h.price) : '']
  .filter(Boolean).join(', ');
const pic = (ad: Ad) => (Array.isArray(ad.data.photos) ? ad.data.photos.find(isHttps) ?? null : null);

/** "the Site B ad", "the Site A and Site B ads", "the 2 Site A ads". */
function adsWords(sources: string[]): string {
  if (sources.length === 1) return `the ${source(sources[0]!)} ad`;
  const names = [...new Set(sources)].map((s) => { const n = sources.filter((x) => x === s).length; return n > 1 ? `${n} ${source(s)}` : source(s); });
  return `the ${and(names)} ads`;
}

/** A line to say on a home's page: from his tap's own reply (`now`), or named in the address it
 *  was sent back to (`t`, when), with the ad a "not part of this home" is about. */
export interface NamedLine { said: string | null; ad: string | null; t?: string | null; now?: boolean }

/** One read for a home's page. `named`: a line to say, shown only for a tap of a moment ago and while it can be true. */
export async function homeSame(env: Env, id: string, now: number, opts: { row?: boolean; waiting?: Waiting; named?: NamedLine } = {}): Promise<HomeSame> {
  const read = await homeWorld(env, id, now, JUST, opts.row ?? false, opts.waiting);
  const w = read.world;
  const out: HomeSame = { id, waiting: [], apart: [], ads: [], out: [], cameFrom: {}, stack: read.waiting, row: read.row ? rowOf(read.row) : '', said: null };
  const apart = new Map<string, { pair: number; other: Home; at: number | null }>();
  for (const p of w.pairs) {
    const sides = sidesOf(w, p);
    if (!sides) continue;
    // About this home: one side has an ad here, and the other has none here.
    const [inA, inB] = sides.map((s) => s.ads.some((ad) => ad.property_id === id));
    if (inA === inB) continue;
    const there = sides[inA ? 1 : 0];
    if (read.waiting.ids.includes(p.id)) {
      out.waiting.push({ pair: p.id, other: there.home, photo: firstPhoto(there) });
    } else if (p.decided === 'different' && there.ads.length) {
      const was = apart.get(there.home.id);
      if (!was || (p.decided_at ?? 0) >= (was.at ?? 0)) apart.set(there.home.id, { pair: p.id, other: there.home, at: p.decided_at });
    }
  }
  out.apart = [...apart.values()];
  const ads = w.ads.filter((ad) => ad.property_id === id);
  const tree = w.joins.filter((j) => j.home === id);                // the joins that stand in this home, the earliest first
  const cameBy = new Map<string, (typeof tree)[number]>();          // each ad, by the join that brought its own home in: the innermost that lists it
  for (const ad of ads) { const j = broughtBy(tree, ad.key); if (j) cameBy.set(ad.key, j); }
  for (const j of tree) {
    const inner = new Set(tree.filter((t) => t.kept === j.absorbed).flatMap(keysOf));
    out.cameFrom[j.absorbed] = [...new Set(ads.filter((ad) => keysOf(j).includes(ad.key) && !inner.has(ad.key)).map((ad) => source(ad.source)))];
  }
  const own = ads.filter((ad) => !cameBy.has(ad.key));
  const firstKey = (own[0] ?? ads[0])?.key;
  // The home's own first ad first, then the others in the order they came.
  const ordered = [...ads].sort((x, y) => Number(y.key === firstKey) - Number(x.key === firstKey));
  out.ads = ordered.map((ad) => {
    const by = cameBy.get(ad.key);
    const keys = by ? keysOf(by) : [];
    // Since when they are one home: a join his Undo put back says when it was first made.
    return { key: ad.key, source: ad.source, url: ad.url, price: ad.price, gone: Boolean(ad.gone), photo: pic(ad),
      origin: by ? (by.who === 'him' ? 'him' : 'rule') : ad.key === firstKey ? 'first' : null, at: by ? carriedOf(by.carried).since ?? by.at : null,
      group: by ? ordered.filter((o) => keys.includes(o.key)).map((o) => o.source) : [] };
  });
  for (const l of read.left) for (const ad of l.ads) out.out.push({ key: ad.key, source: ad.source, price: ad.price, photo: pic(ad), pair: l.pair, click: l.click });
  // A line to say: its fixed words, for a tap of a moment ago. That an ad is not part of this
  // home is said only while that is so, and not of an ad his own tap took out a moment ago:
  // that one is in the list, with its Undo.
  const named = saidOf(opts.named?.said ?? null);
  if (named && (opts.named?.now || fresh(opts.named?.t, now))) {
    const key = opts.named?.ad ?? '';
    if (named !== 'out' || (KEY.test(key) && !ads.some((ad) => ad.key === key) && !out.out.some((o) => o.key === key))) out.said = named;
  }
  return out;
}

/** "the Site B ad", "the Site A and Site B ads": the homes joined into `s` named by the portals
 *  of the ads each brought. */
function adsNamed(from: string[], s: HomeSame): string {
  const names = [...new Set(from.flatMap((id) => s.cameFrom[id] ?? []))];
  const many = from.length > 1 ? 's' : '';
  return names.length ? `the ${and(names)} ad${many}` : many ? 'ads joined to this home' : 'an ad joined to this home';
}

/** The panel's line when the answer that stands for a joined home (store.ts counted: a Worth a
 *  visit when one counts) is not the one lit on its page, `own`: it was said on an ad joined in.
 *  It says which answer stands, never where the home is listed: a home judged "no", or gone, is on
 *  no list whatever he said. Null when his answer on the home itself stands. */
export function standsLine(counted: Array<{ id: string; thumb: number }>, own: number | null, s: HomeSame | undefined): string | null {
  if (!s || !counted.length) return null;
  const stands = Math.max(...counted.map((c) => c.thumb));
  const from = counted.filter((c) => c.thumb === stands && c.id !== s.id).map((c) => c.id);
  if (stands === own || !from.length) return null;
  return `On ${adsNamed(from, s)} you answered ${stands === 1 ? 'worth a visit' : 'not for me'}: that answer stands for this home`;
}

/** A line of a joined home's History that he did under the id of a home joined into it:
 *  "On the Site B ad you answered: not for me". */
export function underAd(words: string | null, from: string | null | undefined, s: HomeSame | undefined): string | null {
  if (words === null || !s || !from || from === s.id) return words;
  const ad = adsNamed([from], s);
  if (/^You wrote: /.test(words)) return `On ${ad} you wrote: ${words.replace(/^You wrote: /, '')}`;
  const rest = words.replace(/^You: /, '');
  return /^(worth a visit|not for me)/.test(rest) ? `On ${ad} you answered: ${rest}` : `On ${ad}: ${rest}`;
}

/** A part of a home's page that an answer about its ads redraws: named for its home, like every other. */
const part = (kind: string, id: string) => `id="${kind}-${esc(id)}" data-part data-home="${esc(id)}"`;

/** Under a home's address: the pair waiting about it, or what he answered, or where else it is advertised. */
export function sameLine(s: HomeSame | undefined, id: string): string {
  if (!s) return `<div ${part('sameline', id)}></div>`;
  const parts: string[] = [];
  for (const w of s.waiting) {
    parts.push(`<a class="alsoq" href="/same/${w.pair}"><span class="mi">${w.photo ? photo(w.photo) : ''}</span><span class="txt"><b>Same home as this ad?</b><small>${esc(shortHome(w.other))}</small></span>${CHEVRON}</a>`);
  }
  for (const a of s.apart) {
    const other = [streetLine(a.other) || addressOf(a.other) || 'another home', a.other.living_m2 !== null ? `${a.other.living_m2} m²` : ''].filter(Boolean).join(', ');
    parts.push(`<p class="quiet1">Not the same home as ${esc(other)} (your answer${a.at ? `, ${esc(dayMonth(a.at))}` : ''}). <a href="/same/${a.pair}">Change</a></p>`);
  }
  const on = s.ads.filter((ad) => !ad.gone);
  if (s.ads.length > 1 && on.length < 2) {
    // Its other ads are gone: where it is still, if anywhere.
    parts.push(`<p class="quiet1">${on.length ? `Now on ${esc(source(on[0]!.source))} alone` : 'None of its ads is on its site any more'}. <a href="#ads-${esc(s.id)}">The ads</a></p>`);
  } else if (s.ads.length > 1) {
    // "Also on Site B and Site C"; a second ad on the home's own portal is "another Site A ad".
    const first = on[0]!.source;
    const names = [...new Set(on.slice(1).filter((ad) => ad.source !== first).map((ad) => source(ad.source)))];
    const again = on.slice(1).filter((ad) => ad.source === first).length;
    const more = again ? `${again === 1 ? 'another' : again} ${source(first)} ad${again === 1 ? '' : 's'}` : '';
    const words = names.length ? `Also on ${and(names)}${more ? `, and in ${more}` : ''}` : `Also in ${more}`;
    parts.push(`<p class="quiet1">${esc(words)}. <a href="#ads-${esc(s.id)}">The ads</a></p>`);
  }
  return `<div ${part('sameline', s.id)}>${parts.join('')}</div>`;
}

/** The ads of a home that has more than one, each with Not this home when a join brought it:
 *  the button takes out the home that ad came with, and names every ad that leaves. The form
 *  says which ads the list shows (`shown`): his answer is about those. */
export function adsPart(s: HomeSame | undefined, id: string, back = ''): string {
  if (!s || (s.ads.length < 2 && !s.out.length && !s.said)) return `<section class="adsec" ${part('ads', id)}></section>`;
  const hidden = `<input type="hidden" name="home" value="${esc(s.id)}">${fieldOf('shown', s.ads.map((ad) => ad.key))}${back ? `<input type="hidden" name="back" value="${esc(back)}">` : ''}`;
  const img = (u: string | null) => (u ? photo(u) : '<span class="nph"></span>');
  const rows = s.ads.map((ad) => {
    const others = ad.group.length > 1 ? (() => { const rest = [...ad.group]; rest.splice(rest.indexOf(ad.source), 1); return rest; })() : [];
    const sub = ad.origin === 'first' ? 'The first ad of this home' : ad.origin === 'him' ? `Joined by you${ad.at ? `, ${dayMonth(ad.at)}` : ''}`
      : ad.origin === 'rule' ? `Joined by the rules${ad.at ? `, ${dayMonth(ad.at)}` : ''}` : '';
    const together = others.length ? `. Leaves together with ${adsWords(others)}` : '';
    const btn = ad.origin === 'him' || ad.origin === 'rule'
      ? `<form method="post" action="/p/${esc(s.id)}/separate" data-live data-said data-once>${hidden}<input type="hidden" name="listing" value="${esc(ad.key)}"><button class="sep">Not this home<span class="vh">: ${esc(adsWords(ad.group))}</span></button></form>` : '';
    return `<li>${img(ad.photo)}<span class="t"><b>${outLink(ad.url, source(ad.source))}</b>, ${ad.gone ? 'gone' : esc(euro(ad.price))}${sub ? `<small>${esc(sub + together)}</small>` : ''}</span>${btn}</li>`;
  });
  for (const o of s.out) {
    rows.push(`<li class="gone">${img(o.photo)}<span class="t"><b>${esc(source(o.source))}</b>, ${esc(euro(o.price))}<small>Its own home again, just now</small></span>
<form method="post" action="/same/${o.pair}" data-live data-said data-once>${hiddenOf(o.pair, 'home', s.id, back)}<input type="hidden" name="undoes" value="${o.click}"><button class="sep" name="answer" value="undo">Undo</button></form></li>`);
  }
  return `<section class="adsec" ${part('ads', s.id)} aria-label="The ads for this home"><h2>The ads for this home</h2><ul class="ads">${rows.join('')}</ul><div class="sv">${
    s.said ? `<span class="said"><span>${SAID[s.said]}</span></span>` : ''}</div></section>`;
}

// ---------------------------------------------------------------- his posts

async function formOf(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

/** POST /same/{pair}: Same home, Two homes, Not sure, or Undo. With his page's script the
 *  answer is the parts it changed; without, a 303 back to where he was, which carries what
 *  there is to say. A form says which pair it was drawn for, and from a home's page which
 *  home: a post that names another is refused whole. */
export async function postPair(request: Request, env: Env, who: Who, id: number, now: number): Promise<Response> {
  const form = await formOf(request);
  if (!form) return text('not a form', 400);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const answer = field('answer');
  if (!['same', 'different', 'later', 'undo'].includes(answer)) return text('answer must be same, different, later or undo', 400);
  const undoes = answer === 'undo' ? Number(field('undoes')) : null;
  if (answer === 'undo' && !(Number.isInteger(undoes) && undoes! > 0)) return text('undoes must name the click to take back', 400);
  const from = SCREENS.includes(field('from')) ? field('from') : 'same';
  const home = field('home');
  if (from === 'home' && !HOME_ID.test(home)) return text('home must be a home', 400);
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const drawn = field('pair');
  if (drawn && drawn !== String(id)) return text('this form was drawn for another pair', 409);
  const place = placeOf(field('n') || null);
  if (field('n') && place === null) return text('n must be a place in the stack, 1 to 99999', 400);
  // The ads the form showed, each side: an answer is about those. A form without them (a page
  // drawn before forms named them) names none, and is answered as a pair that changed.
  let ads: Named | null = null;
  if (form.has('ads_a') && form.has('ads_b')) {
    ads = { a: keysIn(field('ads_a')), b: keysIn(field('ads_b')) };
    if (![...ads.a, ...ads.b].every((k) => KEY.test(k)) || ads.a.length + ads.b.length > 60) return text('ads_a and ads_b must be the keys of ads', 400);
  }
  // The model's look its page showed, by when it was made: his answer keeps no other (same.ts).
  const looked = field('looked') || null;
  if (looked !== null && !/^[1-9][0-9]{0,15}$/.test(looked)) return text('looked must be a time', 400);
  // The pair, and whether it is about the home whose page the form was on: that home, or a home
  // joined into it, is one of its two, or holds one of its ads.
  const family = `(SELECT ?2 UNION SELECT id FROM properties WHERE merged_into = ?2)`;
  const [about, seen] = await Promise.all([
    env.DB.prepare(`SELECT (m.a IN ${family} OR m.b IN ${family} OR EXISTS (SELECT 1 FROM listings l WHERE l.property_id = ?2
                              AND l.key IN (SELECT value FROM json_each(m.ads_a) UNION ALL SELECT value FROM json_each(m.ads_b)))) AS here
                    FROM match_candidates m WHERE m.id = ?1`).bind(id, home).first<{ here: number }>(),
    tap ? tapSeen(env, tap) : false,
  ]);
  if (!about) return notFound();
  if (from === 'home' && !about.here) return text('this form was drawn for another home', 409);
  let said: Said | null = null;
  if (!seen) {
    try {
      said = (await answerPair(env, id, answer, now, from, { tap, undoes, home: from === 'home' ? home : null, ads, looked: looked === null ? null : Number(looked) })).said;
    } catch (err) {
      if (!(tap && (await tapSeen(env, tap)))) throw err;   // the same tap, landed meanwhile
    }
  }
  const live = request.headers.get('x-live') === '1';
  // Back to the panel it was on, in its hunt, with script or without.
  if (from === 'home') return live ? sameReply(env, who, panelHuntOf(who, field('hunt')), home, now, field('back'), { said, ad: null, now: true })
    : seeOther(backTo(who, `${saying(`/p/${home}`, said, now)}#ads-${home}`, panelHuntOf(who, field('hunt'))));
  const stack = from === 'same' ? place : null;
  if (live) return pairReply(env, id, now, said, stack, answer);
  if (stack === null) return seeOther(said ? `${saying(`/same/${id}`, said, now)}#pair-${id}` : from === 'answers' ? '/same/answers' : `/same/${id}#pair-${id}`);
  // In the stack, without script: on to the next pair, which says what this answer did; Undo back to this pair, at its place.
  if (said) return seeOther(`${saying(`/same/${id}`, said, now, `&n=${stack}`)}#pair-${id}`);
  if (answer === 'undo') return seeOther(stack === 1 ? `/same/${id}` : `/same/${id}?n=${stack}`);
  return seeOther(`/same?n=${stack + 1}&after=${id}`);
}

/** The keys a form field lists, apart by commas. */
const keysIn = (raw: string): string[] => raw.split(',').map((k) => k.trim()).filter(Boolean);

/** The hunt a reply redraws a home's panel for: the hunt its form names (the page's script puts the panel's
 *  on every tap), once it is one the person is in (people.ts mayWrite), else the page's. Same home? writes
 *  nothing of a hunt's: the hunt says only which panel is drawn again. */
const panelHuntOf = (who: Who, named: string): string => (named && mayWrite(who, named) ? named : pageHunt(who));

/** POST /p/{id}/separate: Not this home, for one ad of a joined home. */
export async function postSeparate(request: Request, env: Env, who: Who, id: string, now: number): Promise<Response> {
  const form = await formOf(request);
  if (!form) return text('not a form', 400);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const listing = field('listing');
  if (!KEY.test(listing)) return text('listing must be the key of an ad', 400);
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const drawn = field('home');
  if (drawn && drawn !== id) return text('this form was drawn for another home', 409);
  // The ads the list showed: his answer is about those. A form without them names none.
  const shown = form.has('shown') ? keysIn(field('shown')) : null;
  if (shown && (!shown.every((k) => KEY.test(k)) || shown.length > 60)) return text('shown must be the keys of ads', 400);
  const [exists, seen] = await Promise.all([
    env.DB.prepare(`SELECT 1 AS x FROM properties WHERE id = ?`).bind(id).first(),
    tap ? tapSeen(env, tap) : false,
  ]);
  if (!exists) return notFound();
  let said: Said | null = null;
  if (!seen) {
    try {
      said = (await separateAd(env, id, listing, now, { tap, shown })).said;
    } catch (err) {
      if (!(tap && (await tapSeen(env, tap)))) throw err;
    }
  }
  return request.headers.get('x-live') === '1' ? sameReply(env, who, panelHuntOf(who, field('hunt')), id, now, field('back'), { said, ad: listing, now: true })
    : seeOther(backTo(who, `${saying(`/p/${id}`, said, now, `&ad=${encodeURIComponent(listing)}`)}#ads-${id}`, panelHuntOf(who, field('hunt'))));
}
