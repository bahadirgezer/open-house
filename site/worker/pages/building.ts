// Same home?, one address (/same/at/{postcode}/{street}/{number}): the screen of the stack for an
// address where two or more pairs wait (side by side). Every home those
// pairs name is a column, sorted so that homes alike stand together; a fact neighbours share is
// written once across them. Between each two neighbours a seam: he taps once for one flat (=),
// twice for two flats (≠), three times for nothing; where something keeps the two apart already
// (his Two homes, the run's facts, his Not sure) the seam is ≠ and says why. Save stores his answer
// to each pair his seams settle (building.ts plan), and the rest wait; Not sure sets every pair
// here aside. Nothing is suggested: no seam is filled in, no button marked.
//
// A Save goes as the address page's answer for a flat goes: PAIRS_A_STEP pairs a request, each its
// own answer with its own guards (same.ts answerEach), the rest sent at once by his page as the
// next step (a form marked data-step), and each click keeps what the screen showed him (`building`:
// the ads of each column, his seams, the Save it was part of). A Save that would make one flat of
// homes something keeps apart is refused whole before anything is written. When it is done the
// next screen of the stack comes in place, with a line that says what the Save did and its Undo,
// which takes back every click of that Save that still stands, the last first, in steps the same
// way. Without script each seam is a plain choice, and each step is a tap.

import type { Env } from '../env.ts';
import type { Who } from '../people.ts';
import { many } from '../lib/db.ts';
import { addressPath, buildingOfPath, nounOf } from '../lib/fold.ts';
import { count, esc, euro, fragment, notFound, outLink, photo, place as town, railSame, seeOther, SOURCE_LABEL, streetOf, text } from '../lib/html.ts';
import { stackCount, type Screen } from '../lib/screens.ts';
import {
  buildingOf, buildingStatements, HELD_SAID, heldApart, ORDER, plan, screenOf, seamsTrace, sendStep, undoStep, type AtBuilding, type BuildingRead, type Column, type Given,
} from '../building.ts';
import { SAIDS, waitingState, type Json, type Named, type Said } from '../same.ts';
import { frontPart, SAID, stackPage, type Toast } from './same.ts';

/** The screen's address, as the route reads it: /same/at/2000/quai-du-dessin/17. */
export const BUILDING_PATH = /^\/same\/at\/(\d{4})\/([0-9a-z]+(?:-[0-9a-z]+)*)\/([0-9a-z]+(?:-[0-9a-z]+)*)$/;
/** The screen of an address, by its building key. */
export const buildingHref = (key: string): string | null => addressPath(key)?.replace(/^\/address\//, '/same/at/') ?? null;

const TAP = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = /^[a-z][a-z0-9_-]{0,31}:[A-Za-z0-9_.:-]{1,64}$/;
const PAIR_ID = /^[1-9][0-9]{0,8}$/;
const HOME_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAID_FOR = 2 * 60_000;
const placeOf = (raw: string | null): number | null => (raw !== null && /^[1-9][0-9]{0,4}$/.test(raw) ? Number(raw) : null);
const source = (s: string) => SOURCE_LABEL[s] ?? s;
const isHttps = (u: unknown): u is string => typeof u === 'string' && /^https:\/\//.test(u);
const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;

/** The run's names for the facts that settle two homes (house/identity.py two_homes), in his words. */
const RULE_WORDS: Record<string, string> = {
  'another energy use': 'another energy use',
  'another certificate': 'another energy certificate',
  'other bedrooms': 'other bedrooms',
  'living area apart': 'living areas more than 15 % apart',
};

// ---------------------------------------------------------------- the screen

/** "Quai du Dessin 17", from the first column's home. */
function titleOf(b: AtBuilding): string {
  const h = b.columns[0]!.home;
  const street = streetOf(h.street);
  return street ? [street, (h.number ?? '').trim()].filter(Boolean).join(' ') : town(h.postcode) || 'This address';
}

const portals = (c: Column) => [...new Set(c.ads.map((ad) => source(ad.source)))].join(', ');
const short = (c: Column) => [portals(c), c.home.living_m2 !== null ? `${c.home.living_m2} m²` : ''].filter(Boolean).join(' ');
const firstPhoto = (c: Column): string | null =>
  c.ads.map((ad) => (Array.isArray(ad.data.photos) ? ad.data.photos.find(isHttps) : null)).find(isHttps) ?? (isHttps(c.home.main_photo) ? c.home.main_photo : null);

/** Why a seam is ≠ before he came: what keeps the two apart. */
function heldWhy(b: AtBuilding, x: number): string {
  const t = b.ties[x]!.charAt(x + 1);
  if (t === 't') return 'You answered that these two are two homes.';
  if (t === 'u') return 'You were not sure about these two: answer them on their own page.';
  const rule = b.rules.get(`${x}-${x + 1}`);
  return `The facts keep these apart: ${rule && Object.hasOwn(RULE_WORDS, rule) ? RULE_WORDS[rule] : 'a fact that differs'}.`;
}

/** One row of facts: a value neighbours share is written once across them, never across a seam
 *  something keeps apart. Left out when no column states it. */
function factRow(b: AtBuilding, row: number, get: (c: Column) => string | null, none: string): string {
  const values = b.columns.map(get);
  if (values.every((v) => v === null)) return '';
  let html = '';
  for (let i = 0, first = 0; i < values.length; i++) {
    const v = values[i] ?? null;
    if (i + 1 < values.length && v !== null && v === values[i + 1] && !/[tfu]/.test(b.ties[i]!.charAt(i + 1))) continue;
    html += `<span class="bfv${i > first ? ' span' : ''}${v === null ? ' none' : ''}" style="grid-row:${row};grid-column:${2 * first + 1} / ${2 * i + 2}">${esc(v ?? none)}</span>`;
    first = i + 1;
  }
  return html;
}

/** The columns and the seams, and the facts under them. */
function gridHtml(b: AtBuilding): string {
  const n = b.columns.length;
  let html = '';
  b.columns.forEach((c, i) => {
    const pic = firstPhoto(c);
    html += `<a class="bph" href="/p/${esc(c.home.id)}" style="grid-column:${2 * i + 1}" aria-label="${esc(`${short(c)}: its page`)}">${pic ? photo(pic, i < 3) : ''}</a>`;
    html += `<span class="bsrc" style="grid-column:${2 * i + 1}">${c.ads.map((ad) => outLink(ad.url, source(ad.source))).join('') || '<b>No ad</b>'}</span>`;
    if (i + 1 >= n) return;
    const col = 2 * i + 2;
    if (/[tfu]/.test(b.ties[i]!.charAt(i + 1))) {
      const why = heldWhy(b, i);
      html += `<span class="bfx" style="grid-column:${col}"><input type="hidden" name="seam" value="ne" form="bsave"><button type="button" class="bfixed" data-why="${esc(why)}" aria-label="${esc(why)}">≠</button></span>`;
    } else {
      html += `<span class="bsm" style="grid-column:${col}"><select name="seam" form="bsave" aria-label="${esc(`${short(c)} and ${short(b.columns[i + 1]!)}`)}"><option value="">Not said</option><option value="eq">One flat</option><option value="ne">Two flats</option></select></span>`;
    }
  });
  html += factRow(b, 4, (c) => (c.home.price !== null && c.home.price > 0 ? euro(c.home.price) : null), 'No price');
  html += factRow(b, 5, (c) => (c.home.living_m2 !== null ? `${c.home.living_m2} m²` : null), 'Not stated');
  html += factRow(b, 6, (c) => (c.home.bedrooms !== null ? plural(c.home.bedrooms, 'bedroom') : null), 'Not stated');
  html += factRow(b, 7, (c) => (c.kwh !== null ? `${c.kwh} kWh/m²` : c.epc ? `EPC ${c.epc}` : null), 'Not stated');
  const ties = b.ties.join('|');
  const pairs = b.pairs.map((p) => `${p.x}-${p.y}`).join(',');
  return `<div class="bstrip"><div class="bgrid" style="--n:${n - 1}" data-ties="${esc(ties)}" data-pairs="${esc(pairs)}" data-ads="${b.columns.map((c) => c.ads.length || 1).join(',')}">${html}</div></div>`;
}

/** The screen as one part, the one a Save redraws: the heading with the place in the stack, the
 *  address and why he is asked, the columns, and the bar with Save, Not sure and the status line
 *  (`toast`: what the answer before did, with its Undo; `said`: why a Save did nothing). */
export function buildingPart(b: AtBuilding, place: number | null, total: number, toast: Toast | null, said: Said | null, line: string | null = null): string {
  const href = buildingHref(b.key)!;
  const url = place === null || place === 1 ? href : `${href}?n=${place}`;
  const cnt = place === null ? '' : `<span class="vh"> Screen</span> <span class="cnt">${place} of ${total}</span>`;
  const h = b.columns[0]!.home;
  const ads = b.columns.reduce((k, c) => k + c.ads.length, 0);
  const noBox = b.columns.every((c) => c.home.box === null || c.home.box === '');
  const noun = nounOf(b.columns.map((c) => c.home.type));
  const hidden = `<input type="hidden" name="from" value="same">${place !== null ? `<input type="hidden" name="n" value="${place}">` : ''}${
    b.columns.map((c) => `<input type="hidden" name="col" value="${esc(`${c.home.id}=${c.ads.map((ad) => ad.key).sort().join(',')}`)}">`).join('')}`;
  const status = said ? SAID[said] : line ?? (toast ? toast.line : '');
  const undo = !said && !line && toast ? toast.form ?? '' : '';
  return `<div class="stack bld" id="stack" data-part data-pair="at:${esc(b.key)}" data-n="${place ?? ''}" data-url="${esc(url)}">
<header class="sph"><h1 class="title" tabindex="-1">Same home?${cnt}</h1></header>
<div class="bhead" id="shown-at"><h2>${esc(titleOf(b))}</h2><p class="bsub">${esc([town(h.postcode), plural(ads, 'ad')].filter(Boolean).join(', '))}</p>
<p class="why">${esc(`${plural(ads, 'ad')} give this address${noBox ? ' without a box' : ''}. Say which of them are one ${noun}.`)}</p></div>
${gridHtml(b)}
<p class="bhint"><span class="js">Tap between two ads: once <i class="eq">=</i> one ${noun}, twice <i class="ne">≠</i> two, three times to clear. Scroll sideways for all ${b.columns.length}.</span><span class="nojs">Between each two ads, choose one ${noun} or two, then Save.</span></p>
<section class="askbar bbar" aria-label="Your answer"${toast && !said && !line ? ' data-toast' : ''}><div class="sv"><span class="said">${status ? `<span>${status}</span>` : ''}</span>${undo}</div><p class="bline">Say between two ads whether they are one ${noun}, then Save.</p>
<form id="bsave" method="post" action="${esc(href)}" data-live data-said data-once>${hidden}<button class="btn wide" name="answer" value="save">Save</button><button class="later" name="answer" value="later">Not sure, ask me later</button></form></section></div>`;
}

// ---------------------------------------------------------------- a Save partway, and its Undo

/** A Save or its Undo partway: what the next step sends, and what the steps before it did. */
interface More { kind: 'save' | 'undo'; save: string; given: Given[]; done: number; of: number; said: Said | null; cols: string; seams: string }

const traceCols = (cols: string): string[][] => cols.split('|').map((c) => c.split(',').filter(Boolean));

/** The part while a Save (or its Undo) is partway: the address, how far it is, and the form that
 *  sends the next step, which his page sends at once (data-step). */
function stepPart(key: string, title: string, place: number | null, more: More): string {
  const href = buildingHref(key)!;
  const fields = more.given.map((g) => `<input type="hidden" name="pair" value="${g.id}"><input type="hidden" name="ans_${g.id}" value="${g.answer}"><input type="hidden" name="ads_${g.id}" value="${
    esc(`${g.ads.a.join(',')}|${g.ads.b.join(',')}`)}">`).join('');
  const left = more.of - more.done;
  const said = more.said ? `<p>${SAID[more.said]}</p>` : '';
  const words = more.kind === 'save' ? `<b>${more.done} of ${more.of} answers saved.</b> Saving the rest.` : `<b>${more.done} of ${more.of} answers taken back.</b> Taking back the rest.`;
  return `<div class="stack bld" id="stack" data-part data-pair="at:${esc(key)}" data-n="${place ?? ''}" data-url="${esc(place && place > 1 ? `${href}?n=${place}` : href)}">
<header class="sph"><h1 class="title" tabindex="-1">Same home?</h1></header>
<div class="bhead"><h2>${esc(title)}</h2></div>
<div class="bstep"><p>${words}</p>${said}
<form method="post" action="${esc(href)}" data-live data-said data-step><input type="hidden" name="from" value="same">${place !== null ? `<input type="hidden" name="n" value="${place}">` : ''}<input type="hidden" name="save" value="${esc(more.save)}"><input type="hidden" name="done" value="${more.done}"><input type="hidden" name="of" value="${more.of}">${
    more.said ? `<input type="hidden" name="said" value="${esc(more.said)}">` : ''}${more.kind === 'save' ? `<input type="hidden" name="cols" value="${esc(more.cols)}"><input type="hidden" name="seams" value="${esc(more.seams)}">` : ''}${fields}
<button class="btn" name="answer" value="${more.kind === 'save' ? 'step' : 'undo'}">${more.kind === 'save' ? `Save the ${plural(left, 'answer')} left` : `Take back the ${plural(left, 'answer')} left`}</button></form></div></div>`;
}

/** The line after a Save, on the next screen: what it did, and its Undo while any of it stands. */
function savedToast(key: string, title: string, place: number, save: string, answered: number, of: number, said: Said | null, later: boolean, waitsHere: number): Toast {
  const href = buildingHref(key)!;
  const did = later ? `<b>Set aside.</b> ${esc(title)}: asked again if an ad changes.`
    : answered === of ? `<b>Saved.</b> ${plural(answered, 'answer')} about ${esc(title)}.` : `<b>Saved ${answered} of ${of}.</b> ${said ? SAID[said] : ''}`;
  const rest = waitsHere && !later ? ` ${plural(waitsHere, 'pair')} there keep waiting.` : '';
  const form = answered ? `<form method="post" action="${esc(href)}" data-live data-said data-once><input type="hidden" name="from" value="same"><input type="hidden" name="n" value="${place}"><input type="hidden" name="save" value="${esc(save)}"><input type="hidden" name="done" value="0"><input type="hidden" name="of" value="${answered}"><button class="link" name="answer" value="undo">Undo<span class="vh"> your answers about ${esc(title)}</span></button></form>` : '';
  return { line: did + rest, undo: null, form };
}

// ---------------------------------------------------------------- reading

async function readAt(env: Env, key: string): Promise<BuildingRead> {
  return buildingOf(key, await many(env.DB, buildingStatements(env.DB, key)));
}

/** The address's screen at `place`, as a part. Null when it has none now. */
export async function buildingAt(env: Env, key: string, ids: number[], screens: Screen[], place: number | null, toast: Toast | null, said: Said | null = null,
  line: string | null = null): Promise<string | null> {
  const b = screenOf(await readAt(env, key), ids);
  return b ? buildingPart(b, place, place === null ? 0 : stackCount(place, screens, { at: key }), toast, said, line) : null;
}

/** A step of a Save or its Undo, named in the address a plain form came back to. */
function moreOfUrl(url: URL): More | null {
  const q = url.searchParams;
  const save = q.get('save') ?? '';
  const kind = q.get('step') === 'undo' ? 'undo' : q.get('step') === 'save' ? 'save' : null;
  if (!kind || !TAP.test(save)) return null;
  const [done, of] = [Number(q.get('done')), Number(q.get('of'))];
  if (!Number.isInteger(done) || !Number.isInteger(of) || done < 0 || of < done || of > 400) return null;
  const said = SAIDS.includes(q.get('said') as Said) ? (q.get('said') as Said) : null;
  const given: Given[] = [];
  for (const part of (q.get('left') ?? '').split('.').filter(Boolean).slice(0, 400)) {
    const m = /^([1-9][0-9]{0,8})([sdl])$/.exec(part);
    if (!m) return null;
    given.push({ id: Number(m[1]), answer: m[2] === 's' ? 'same' : m[2] === 'd' ? 'different' : 'later', ads: { a: [], b: [] } });
  }
  return { kind, save, given, done, of, said, cols: q.get('tc') ?? '', seams: q.get('ts') ?? '' };
}

/** The ads each pair names now, for a step drawn from an address (the form then names them as he is shown them). */
async function adsNow(env: Env, given: Given[]): Promise<Given[]> {
  if (!given.length) return given;
  const rows = (await env.DB.prepare(`SELECT id, ads_a, ads_b FROM match_candidates WHERE id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(given.map((g) => g.id))).all<{ id: number; ads_a: string; ads_b: string }>()).results;
  const list = (raw: string) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
  const by = new Map(rows.map((r) => [Number(r.id), { a: list(r.ads_a), b: list(r.ads_b) }]));
  return given.filter((g) => by.has(g.id)).map((g) => ({ ...g, ads: by.get(g.id)! }));
}

/** GET: the screen of an address in the stack, at the place the address names (`n`) or at 1; or
 *  a step of a Save or of its Undo named there (a plain form's). No screen here any more: the stack. */
export async function renderBuilding(env: Env, who: Who, now: number, url: URL, parts: [string, string, string]): Promise<Response> {
  const key = buildingOfPath(...parts);
  if (!key) return notFound();
  const n = placeOf(url.searchParams.get('n'));
  const state = await waitingState(env);
  const more = moreOfUrl(url);
  if (more) {
    const read = await readAt(env, key);
    const title = read.world.homes.size ? titleFromRead(read) : 'This address';
    const step = { ...more, given: await adsNow(env, more.given) };
    return stackPage(env, who, now, stepPart(key, title, n, step), state);
  }
  const said = SAIDS.includes(url.searchParams.get('said') as Said) && fresh(url.searchParams.get('t'), now) ? (url.searchParams.get('said') as Said) : null;
  const part = await buildingAt(env, key, state.ids, state.screens, n ?? 1, null, said);
  if (!part) return seeOther(n ? `/same?n=${n}` : '/same');
  return stackPage(env, who, now, part, state);
}

const fresh = (t: string | null, now: number): boolean => typeof t === 'string' && /^[0-9]{13}$/.test(t) && Math.abs(now - Number(t)) < SAID_FOR;

/** The address's name from what was read, when it has no screen to take it from. */
function titleFromRead(read: BuildingRead): string {
  const h = [...read.world.homes.values()].find((x) => x.merged_into === null) ?? [...read.world.homes.values()][0]!;
  const street = streetOf(h.street);
  return street ? [street, (h.number ?? '').trim()].filter(Boolean).join(' ') : town(h.postcode) || 'This address';
}

// ---------------------------------------------------------------- his posts

async function formOf(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

const keysIn = (raw: string): string[] => raw.split(',').map((k) => k.trim()).filter(Boolean);

/** POST: Save (`save`: his seams), Not sure (`later`), the next step of a Save (`step`), or Undo of
 *  a Save (`undo`, its `save` id). A Save or Not sure names the columns it was drawn with (`col`:
 *  each home and its ads): drawn for other homes or ads than stand here now, nothing is stored and
 *  the screen comes back as it is now. A Save that would make one flat of homes something keeps
 *  apart is refused whole, before anything is written. With script the stack's part comes back:
 *  the next step, or when it is done the next screen with what the Save did; without, a 303. */
export async function postBuilding(request: Request, env: Env, now: number, parts: [string, string, string]): Promise<Response> {
  const key = buildingOfPath(...parts);
  if (!key) return notFound();
  const form = await formOf(request);
  if (!form) return text('not a form', 400);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const answer = field('answer');
  if (!['save', 'later', 'step', 'undo'].includes(answer)) return text('answer must be save, later, step or undo', 400);
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const place = placeOf(field('n') || null);
  if (field('n') && place === null) return text('n must be a place in the stack, 1 to 99999', 400);
  const live = request.headers.get('x-live') === '1';
  const href = buildingHref(key)!;
  const at = (q: Record<string, string>) => `${href}?${new URLSearchParams({ ...(place ? { n: String(place) } : {}), ...q })}`;
  const state = await waitingState(env);

  // Undo of a Save: its clicks that still stand, the last first, a step at a time.
  if (answer === 'undo') {
    const save = field('save');
    if (!TAP.test(save)) return text('save must name the Save to take back', 400);
    const [done, of] = [Number(field('done') || '0'), Number(field('of') || '0')];
    if (!Number.isInteger(done) || !Number.isInteger(of) || done < 0 || of < done || of > 400) return text('done and of: the answers taken back so far and in all', 400);
    const r = await undoStep(env, save, now, tap);
    const said = (SAIDS.includes(field('said') as Said) ? (field('said') as Said) : null) ?? r.said;
    const total = Math.max(of, done + r.undone + r.left);
    if (r.left > 0) {
      const more: More = { kind: 'undo', save, given: [], done: done + r.undone, of: total, said, cols: '', seams: '' };
      if (!live) return seeOther(at({ step: 'undo', save, done: String(more.done), of: String(total), ...(said ? { said } : {}) }));
      const read = await readAt(env, key);
      return fragment([stepPart(key, titleFromRead(read), place, more), railSame(await waitingState(env))].join('\n'));
    }
    if (!live) return seeOther(said ? at({ said, t: String(now) }) : place && place > 1 ? `${href}?n=${place}` : href);
    const after = await waitingState(env);
    const read = await readAt(env, key);
    const title = titleFromRead(read);
    const b = screenOf(read, after.ids);
    const toast: Toast = { line: said ? SAID[said] : `<b>Undone.</b> ${esc(title)} is back.`, undo: null };
    const part = b ? buildingPart(b, place ?? 1, stackCount(place ?? 1, after.screens, { at: key }), toast, null)
      : (await frontPart(env, now, place ?? 1, { toast })).part;
    return fragment([part, railSame(after)].join('\n'));
  }

  const read = await readAt(env, key);
  let given: Given[];
  let trace: Json;
  let save: string;
  let done = 0;
  let of = 0;
  let saidBefore: Said | null = null;
  const later = answer === 'later';
  const title = titleFromRead(read);

  /** Nothing stored: the screen as it stands now, saying why. */
  const refuse = async (said: Said | null, line: string | null = null): Promise<Response> => {
    if (!live) return seeOther(said ? at({ said, t: String(now) }) : place && place > 1 ? `${href}?n=${place}` : href);
    const b = screenOf(read, state.ids);
    const part = b ? buildingPart(b, place ?? 1, stackCount(place ?? 1, state.screens, { at: key }), null, said, line)
      : (await frontPart(env, now, place ?? 1, { toast: said ? { line: SAID[said], undo: null } : null })).part;
    return fragment([part, railSame(state)].join('\n'));
  };

  if (answer === 'save' || answer === 'later') {
    const b = screenOf(read, state.ids);
    if (!b) return refuse('changed');
    const drawn = form.getAll('col').map(String);
    const here = b.columns.map((c) => `${c.home.id}=${c.ads.map((ad) => ad.key).sort().join(',')}`);
    if (drawn.length !== here.length || drawn.some((d, i) => d !== here[i])) return refuse('changed');
    const seams = form.getAll('seam').map(String);
    if (seams.length !== b.columns.length - 1 || !seams.every((s) => s === '' || s === 'eq' || s === 'ne')) return text(`seam: one for each two neighbouring columns, ${b.columns.length - 1}`, 400);
    const p = plan(seams, b.ties, b.pairs.map((q) => [q.x, q.y]));
    if (!later && p.broken >= 0) return refuse(HELD_SAID[p.why] ?? 'changed');
    const named = (q: AtBuilding['pairs'][number]): Named => {
      const list = (raw: string) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
      return { a: list(q.pair.ads_a), b: list(q.pair.ads_b) };
    };
    given = b.pairs.map((q, i) => ({ id: q.pair.id, ads: named(q), answer: later ? 'later' : p.answers[i] }))
      .filter((g): g is Given => g.answer === 'same' || g.answer === 'different' || g.answer === 'later');
    if (!given.length) return refuse(null, `<b>Nothing to save.</b> Say between two ads whether they are one ${nounOf(b.columns.map((c) => c.home.type))} first.`);
    given.sort((x, y) => ORDER[x.answer] - ORDER[y.answer] || x.id - y.id);
    save = tap ?? `s${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    trace = { key, save, cols: b.columns.map((c) => c.ads.map((ad) => ad.key)), seams: seamsTrace(p.seams, b.ties) };
    of = given.length;
  } else {
    // The next step of a Save: the pairs it has left, each with its answer and the ads it named.
    save = field('save');
    if (!TAP.test(save)) return text('save must name the Save this step is part of', 400);
    [done, of] = [Number(field('done')), Number(field('of'))];
    if (!Number.isInteger(done) || !Number.isInteger(of) || done < 0 || of < done || of > 400) return text('done and of: the answers saved so far and in all', 400);
    if (field('said') && !SAIDS.includes(field('said') as Said)) return text(`said: one of ${SAIDS.join(', ')}`, 400);
    saidBefore = (field('said') || null) as Said | null;
    const cols = traceCols(field('cols'));
    trace = { key, save, cols, seams: field('seams') };
    given = [];
    const ids = [...new Set(form.getAll('pair').map(String))];
    if (!ids.length || ids.length > 400 || !ids.every((id) => PAIR_ID.test(id))) return text('pair: the pairs this step sends', 400);
    for (const id of ids) {
      const ans = field(`ans_${id}`);
      if (ans !== 'same' && ans !== 'different' && ans !== 'later') return text(`ans_${id} must be same, different or later`, 400);
      const [a = '', b = '', ...rest] = field(`ads_${id}`).split('|');
      const ads = { a: keysIn(a), b: keysIn(b) };
      if (rest.length || ![...ads.a, ...ads.b].every((k) => KEY.test(k)) || ads.a.length + ads.b.length > 60) return text(`ads_${id} must be the keys of the ads of both sides`, 400);
      given.push({ id: Number(id), ads, answer: ans });
    }
    // Every pair must be one raised between two homes at this address. Each is answered as the pair
    // stands now (answerPair), as the address page's steps are: the steps before have joined homes,
    // so these pairs no longer wait as they did.
    const here = new Set(read.world.pairs.map((p) => p.id));
    if (!given.every((g) => here.has(g.id))) return text('this form was drawn for another address', 409);
  }

  const held = heldApart(read, given);
  if (held) {
    if (answer !== 'step') return refuse(held);
    given = [];
    saidBefore ??= held;
  }
  const r = given.length ? await sendStep(env, given, now, trace, tap) : { answered: 0, said: null, rest: [] as Given[] };
  const answered = done + r.answered;
  const said = saidBefore ?? r.said;
  if (r.rest.length) {
    const more: More = { kind: 'save', save, given: r.rest, done: answered, of, said, cols: (trace.cols as string[][]).map((c) => c.join(',')).join('|'), seams: String(trace.seams) };
    if (!live) {
      const left = r.rest.map((g) => `${g.id}${g.answer.charAt(0)}`).join('.');
      return seeOther(at({ step: 'save', save, done: String(answered), of: String(of), left, tc: more.cols, ts: more.seams, ...(said ? { said } : {}) }));
    }
    return fragment([stepPart(key, title, place, more), railSame(await waitingState(env))].join('\n'));
  }
  if (!answered) return refuse(said ?? 'changed');
  // Done: the next screen of the stack, not this address, with what the Save did and its Undo.
  const next = (place ?? 0) + 1;
  if (!live) return seeOther(`/same?n=${next}`);
  const after = await waitingState(env);
  const waitsHere = after.screens.find((s) => s.at === key)?.pairs.length ?? 0;
  const toast = savedToast(key, title, place ?? 1, save, answered, of, said, later, waitsHere);
  const front = await frontPart(env, now, next, { skipAt: key, toast, known: after });
  return fragment([front.part, railSame(after)].join('\n'));
}
