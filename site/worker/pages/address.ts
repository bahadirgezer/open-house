// One address, opened (/address/{postcode}/{street}/{number}): the page a row of several homes
// opens (one row per address). Every live home at that street and number, told
// apart as flats by price and energy label (lib/fold.ts flatsOf), each flat with its portals and
// verdicts, and one answer for the whole flat: "One flat, three ads" or "Not the same". Either is
// his answer to every pair the rules raised between that flat's homes, given as Same home? takes
// it (same.ts answerFlat): one click a pair in the log, never a rewrite. His statuses stay on each
// home as he gave them.
//
// His answers stand: no tap here goes against one. A flat two of whose homes he called two homes
// (Two homes, or Not this home, wherever a merge has taken their ads since: store.ts homesAt)
// keeps its place and Not the same, but has no answer that joins it, and says where the rest of
// its pairs are answered in Same home? (on the address's screen, side by side, where it has one). The same holds when the tap comes anyway, from a page drawn before his
// answer: a join of such homes is refused whole, before anything is written.
//
// With his page's script an answer is saved in place (lib/html.ts LIVE): the page's part comes
// back drawn anew, with a line that says what the answer did. Without, the form posts and the page
// comes back saying it. Its way back names the page it returns to (lib/html.ts TRAIL); without
// script it goes to the list it was opened from (`from`), to the row it was opened on.
//
// A request answers at most PAIRS_A_STEP pairs, so that it stays within his 20 calls to the
// database (budget.test.ts). A flat with more is answered in steps: the part comes back saying how
// many are answered and how many are left, with a form for the rest (`data-step`), which his page
// sends at once (STEPS), and so on until none is left. A step that fails leaves the pairs before
// it answered, each its own answer, and the form for the rest stays: the tap again goes on from
// there. Without script the page comes back with that form, and each tap sends the next step.

import type { Env } from '../env.ts';
import { backTo, hinted, pageHunt, placesOf, tagOf, type Who } from '../people.ts';
import type { Station } from '../numbers.ts';
import { many } from '../lib/db.ts';
import { energyMark, rideMark } from '../lib/draw.ts';
import { addressPath, BUILDING, buildingOfPath, flatsOf, foldAnchor, nounOf } from '../lib/fold.ts';
import {
  CHEVRON_LEFT, count, esc, euro, fragment, HOME_LABEL, huntAttr, label, MINE_LABEL, notFound, page, photo, place, railSame, seeOther, SOURCE_LABEL,
  STATUS_LABEL, streetOf, text, TIER_LABEL,
} from '../lib/html.ts';
import { distances, RIDE_KM, rideLimit, rideStations } from '../lib/places.ts';
import { NOTHING_WAITS, type Waiting } from '../lib/screens.ts';
import { answerFlat, SAIDS, waitingState, type Named, type Said } from '../same.ts';
import { homesAt, huntsMarks, type AdThere, type AtAddress, type HomeThere, type OpenedOn, type PairThere } from '../store.ts';
import { buildingHref } from './building.ts';
import { SAID } from './same.ts';
import { railState } from './settings.ts';
import { payOf, splitWords } from '../lib/price.ts';

/** The page's address, as the route reads it: /address/2000/chaussee-du-modele/60. */
export const ADDRESS_PATH = /^\/address\/(\d{4})\/([0-9a-z]+(?:-[0-9a-z]+)*)\/([0-9a-z]+(?:-[0-9a-z]+)*)$/;

const TAP = /^[A-Za-z0-9_-]{8,64}$/;
const KEY = /^[a-z][a-z0-9_-]{0,31}:[A-Za-z0-9_.:-]{1,64}$/;
const PAIR_ID = /^[1-9][0-9]{0,8}$/;
const HOME_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The most pairs one flat's answer gives: a flat of six homes holds 15, and most hold two. A flat
 *  with more pairs has no answer of its own; its pairs are answered in Same home?. */
export const MOST_PAIRS = 15;
/** The most pairs one request answers. Each pair is its own answer (answerPair), two calls to the
 *  database; the request besides is eleven (the pairs checked against the address, the taps kept,
 *  the tidying once, the part drawn anew): four pairs are 19 calls, within his 20 a tap
 *  (budget.test.ts), and a flat of six homes, 15 pairs, is four steps. */
export const PAIRS_A_STEP = 4;
/** How long after an answer the page it was sent back to (without script) still says what it did. */
const TOLD_FOR = 2 * 60_000;

/** The list a page of an address was opened from: its way back without script, and its tab. */
const FROM: Record<string, { href: string; label: string; tab: 'home' | 'all' }> = {
  home: { href: '/', label: HOME_LABEL, tab: 'home' },
  all: { href: '/all?last=1', label: 'All homes', tab: 'all' },
};
/** Where he opened the address from, as his opens say it: the list its row is on; else its own page. */
const OPENED_ON: Record<string, OpenedOn> = { home: 'today', all: 'all' };

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const inWords = (n: number) => WORDS[n] ?? count(n);
const source = (s: string) => SOURCE_LABEL[s] ?? s;
const isHttps = (u: unknown): u is string => typeof u === 'string' && /^https:\/\//.test(u);

/** What an answer did, said on the page it redraws: his answer, for how many of the flat's pairs
 *  it stands, why the first that does not, does not, and how many are still to be sent. */
interface Told { answer: 'same' | 'different'; answered: number; of: number; said: Said | null; left: number }

function toldLine(t: Told): string {
  if (t.left) return `<b>${t.answered} of ${t.of} pairs answered</b>, ${t.left} left.`;
  const all = t.answered === t.of;
  const done = t.answer === 'same' ? '<b>One flat now.</b> Its ads are one home.' : '<b>Kept apart.</b> These ads are not asked about again.';
  if (all) return done;
  const part = t.answered ? `${t.answered} of ${t.of} pairs answered. ` : '';
  return `${part}${t.said ? SAID[t.said] : '<b>Nothing changed.</b>'}`;
}

/** A line named in the address a plain form came back to: only for an answer of a moment ago. */
function toldOf(url: URL, now: number): Told | null {
  const q = url.searchParams;
  const t = q.get('t');
  if (!t || !/^[0-9]{13}$/.test(t) || Math.abs(now - Number(t)) >= TOLD_FOR) return null;
  const answer = q.get('did');
  const [answered, of] = [Number(q.get('n')), Number(q.get('of'))];
  if ((answer !== 'same' && answer !== 'different') || !Number.isInteger(answered) || !Number.isInteger(of) || answered < 0 || of < 1 || answered > of) return null;
  const said = q.get('said');
  const left = leftOf(q.get('left'));
  return { answer, answered, of, said: SAIDS.includes(said as Said) ? (said as Said) : null, left: answered + left.length <= of ? left.length : 0 };
}

/** The pairs of a flat still to be sent, as an address names them ("12.13.14"); none when it names them wrong. */
function leftOf(raw: string | null): number[] {
  const ids = raw ? raw.split('.') : [];
  return ids.length <= MOST_PAIRS && ids.every((id) => PAIR_ID.test(id)) ? [...new Set(ids.map(Number))] : [];
}

/** His answer about a flat, partway: the pairs not sent yet, each with the ads its page showed,
 *  the homes the flat had, and what the steps before did. */
interface More { answer: 'same' | 'different'; flat: string[]; pairs: Array<{ id: number; ads: Named }>; done: number; of: number; said: Said | null }

/** The form that sends the next step: the same answer, for the pairs left. */
function stepForm(path: string, from: string, more: More): string {
  const fields = more.pairs.map((p) => `<input type="hidden" name="pair" value="${p.id}"><input type="hidden" name="ads_${p.id}" value="${esc(`${p.ads.a.join(',')}|${p.ads.b.join(',')}`)}">`).join('');
  return `<form class="one" method="post" action="${esc(path)}" data-live data-said data-step><input type="hidden" name="from" value="${esc(from)}"><input type="hidden" name="flat" value="${esc(more.flat.join(','))}"><input type="hidden" name="done" value="${more.done}"><input type="hidden" name="of" value="${more.of}">${
    more.said ? `<input type="hidden" name="said" value="${esc(more.said)}">` : ''}${fields}
<button class="btn" name="answer" value="${more.answer}">${more.answer === 'same' ? 'One flat' : 'Not the same'}: the ${count(more.pairs.length)} left</button></form>`;
}

/** The pairs a plain form left for the next step, read again for the page it came back to: those
 *  at this address, each with its ads as they are now, which this page then shows him. */
async function moreOf(env: Env, building: string, url: URL, told: Told | null): Promise<More | null> {
  const ids = leftOf(url.searchParams.get('left'));
  if (!told || !told.left || !ids.length) return null;
  const rows = (await env.DB.prepare(`SELECT m.id, m.ads_a, m.ads_b FROM match_candidates m JOIN properties a ON a.id = m.a JOIN properties b ON b.id = m.b
    WHERE m.id IN (SELECT value FROM json_each(?1)) AND ${BUILDING('a')} = ?2 AND ${BUILDING('b')} = ?2`)
    .bind(JSON.stringify(ids), building).all<{ id: number; ads_a: string; ads_b: string }>()).results;
  const keys = (raw: string) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
  const byId = new Map(rows.map((r) => [Number(r.id), { id: Number(r.id), ads: { a: keys(r.ads_a), b: keys(r.ads_b) } }]));
  const pairs = ids.map((id) => byId.get(id)).filter((p) => p !== undefined);
  const flat = (url.searchParams.get('flat') ?? '').split('.').filter((id) => HOME_ID.test(id));
  return pairs.length ? { answer: told.answer, flat, pairs, done: told.answered, of: told.of, said: told.said } : null;
}

// The page's own script, after the live one: when the part comes back with a step still to send
// (an answer about a flat partway), it is sent at once, as his tap on it would be. Nothing else
// changes how the page saves; a step that cannot be sent waits there with its form, as any tap.
export const STEPS = `document.addEventListener('swapped',e=>{const f=e.target.querySelector&&e.target.querySelector('form[data-step]');if(f&&f.requestSubmit)f.requestSubmit(f.querySelector('button[name=answer]'))});`;

/** The street and number a page of an address is named by: as the first home's ad writes them. */
function titleOf(h: HomeThere): string {
  const street = streetOf(h.street);
  return street ? [street, (h.number ?? '').trim()].filter(Boolean).join(' ') : place(h.postcode) || 'Address unknown';
}

/** The portals of a home's ads, each once, in the order they came. */
const portalsOf = (ads: AdThere[]) => [...new Set(ads.map((a) => source(a.source)))].join(', ');

/** "82 m², 2 bed"; two values said as such ("82 or 85 m²"). */
function sizeWords(flat: HomeThere[]): string {
  const say = (values: Array<number | null>, unit: string) => {
    const known = [...new Set(values.filter((v): v is number => v !== null))].sort((a, b) => a - b);
    return known.length ? `${known.map((v) => count(v)).join(' or ')} ${unit}` : '';
  };
  return [say(flat.map((h) => h.living_m2), 'm²'), say(flat.map((h) => h.bedrooms), 'bed')].filter(Boolean).join(', ');
}

/** One home of a flat: its portals, the verdict's word and score, its market status when not
 *  for sale, and his status; a link to its own page, in the page's hunt (`tag`). */
function homeLine(h: HomeThere, ads: AdThere[], tag?: string): string {
  const tier = h.tier ?? 'none';
  const extra = [
    h.status !== 'for_sale' ? `<span class="state ${esc(h.status)}">${label(STATUS_LABEL, h.status)}</span>` : '',
    h.user_status ? `<span class="mine">${label(MINE_LABEL, h.user_status)}</span>` : '',
  ].filter(Boolean).join('');
  return `<li><a href="/p/${esc(h.id)}${esc(hinted(tag))}"><span class="src">${esc(portalsOf(ads) || 'No ad')}</span><span class="tw ${esc(tier)}">${label(TIER_LABEL, tier)}</span>${
    extra}<span class="sc">${h.score !== null ? `${esc(h.score)} of 100` : ''}</span></a></li>`;
}

/** The form of one flat: the pairs between its homes, each with the ads of both sides as this
 *  page shows them (an answer is about those, as on a pair's own page), and the two answers;
 *  only Not the same when two of its homes are ones he called two homes (`split`). */
function flatForm(path: string, from: string, flat: HomeThere[], pairs: PairThere[], ads: number, split: boolean): string {
  const noun = nounOf(flat.map((h) => h.type));
  const sides = (p: PairThere) => {
    const list = (raw: string) => { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
    return `${list(p.ads_a).join(',')}|${list(p.ads_b).join(',')}`;
  };
  const fields = pairs.map((p) => `<input type="hidden" name="pair" value="${p.id}"><input type="hidden" name="ads_${p.id}" value="${esc(sides(p))}">`).join('');
  return `<form class="one" method="post" action="${esc(path)}" data-live data-said data-once><input type="hidden" name="from" value="${esc(from)}"><input type="hidden" name="flat" value="${esc(flat.map((h) => h.id).join(','))}">${fields}
${split ? '' : `<button class="btn" name="answer" value="same">One ${noun}, ${inWords(ads)} ads</button>`}<button class="btn line" name="answer" value="different">Not the same</button></form>`;
}

/** What a flat two of whose homes he called two homes says in place of the answer that would
 *  join them (`two`: how many such two), with the way to its pairs in Same home?: the first of
 *  them that waits, else the first; where Same home? asks it, as the address's line opens it
 *  (lib/screens.ts): on the address's screen, side by side, or on its own page, one pair at a time. */
function splitLine(two: number, own: PairThere[], waiting: Waiting): string {
  const to = own.find((p) => waiting.ids.includes(p.id)) ?? own[0];
  const at = to ? waiting.screens.find((s) => s.at && s.pairs.includes(to.id))?.at : undefined;
  const screen = at ? buildingHref(at) : null;
  const href = screen ?? `/same${to ? `/${to.id}` : ''}`;
  return `<p class="fnote">You said ${two === 1 ? 'two' : 'some'} of these are different homes: the rest are answered ${screen ? 'side by side' : 'one pair at a time'} in <a href="${esc(href)}">Same home?</a></p>`;
}

/** The page's one part, which an answer draws again: the photos, the address and where it is,
 *  then the flats, each with its homes and, when it is several homes, its two answers. While an
 *  answer about a flat is partway (`partly`), the form for its next step takes the place of the
 *  answers of the flat that holds its homes now; a join partway stops at a flat two of whose
 *  homes he called two homes (another tab's answer, meanwhile), saying why. For someone in two or more
 *  hunts (`tag`, the page's hunt: people.ts tagOf), the part, its homes' links and its forms name it, so
 *  an answer's reply is drawn for the same hunt. */
function addressPart(building: string, there: AtAddress, waiting: Waiting, from: string, toldNow: Told | null, partly: More | null, stations: readonly Station[],
  tag?: string, rideKm = RIDE_KM): string {
  const path = `${addressPath(building)!}${hinted(tag)}`;
  const { homes, ads, pairs } = there;
  const adsOf = (id: string) => ads.filter((a) => a.property_id === id);
  const links = pairs.filter((p) => p.decided !== 'different').map((p): [string, string] => [p.a, p.b]);
  const flats = flatsOf(homes, links);
  // How many two of a flat's homes he called two homes, each two once.
  const twoIn = (flat: HomeThere[]) => {
    const ids = new Set(flat.map((x) => x.id));
    return new Set(there.two.filter(([a, b]) => ids.has(a) && ids.has(b)).map(([a, b]) => (a < b ? `${a} ${b}` : `${b} ${a}`))).size;
  };
  // A join partway goes on only while no two of the homes it would make one are such two (as the
  // post checks it: SPLIT), whichever flats his answer has left them in.
  const homeOf = new Map(ads.map((a) => [a.key, a.property_id]));
  const joins = new Set((partly?.pairs ?? []).flatMap((p) => [...p.ads.a, ...p.ads.b].map((k) => homeOf.get(k) ?? '')));
  const stops = partly?.answer === 'same' && there.two.some(([a, b]) => joins.has(a) && joins.has(b));
  const more = stops ? null : partly;
  const told = stops && toldNow ? { ...toldNow, left: 0, said: toldNow.said ?? 'answered_two' } : toldNow;
  const first = homes[0]!;
  // What each flat costs: of two homes that are one, the one whose ads name its garage.
  const paidOf = (flat: HomeThere[]) => flat.find((x) => x.extra) ?? flat[0]!;
  const prices = flats.map((flat) => payOf(paidOf(flat))).filter((v): v is number => v !== null && v > 0);
  const low = prices.length ? Math.min(...prices) : null;
  const agencies = [...new Set(ads.map((a) => (typeof a.agency === 'string' ? a.agency.trim() : '')).filter(Boolean))];
  const sub = [place(first.postcode), `${count(ads.length)} ad${ads.length === 1 ? '' : 's'}${agencies.length === 1 ? ` from ${agencies[0]}` : ''}`].filter(Boolean).join(', ');
  const pics = flats.map((f) => f.map((h) => (isHttps(h.main_photo) ? h.main_photo : adsOf(h.id).map((a) => a.photo).find(isHttps))).find(isHttps)).filter(isHttps).slice(0, 8);
  // The ride to the nearest of the hunt's stations (lib/places.ts rideStations: Station's, of a hunt from before places), from the first
  // home placed; none without them.
  const at = homes.map((h) => distances(h.lat, h.lon, stations)).find((d) => d !== null)?.station ?? null;
  const ride = at ? rideMark({ km: at.km, station: at.name }, rideKm) : '';   // unrounded: rideMark rounds it once
  const nouns = nounOf(homes.map((h) => h.type));
  const answerable = new Set<number>(more?.pairs.map((p) => p.id));   // the pairs a flat's answers give or its line names, or its next step
  const partway = new Set(more?.flat);
  let step = more ? stepForm(path, from, more) : '';
  const flatParts = flats.map((flat) => {
    const h = flat[0]!, paid = paidOf(flat);
    const inFlat = new Set(flat.map((x) => x.id));
    const own = pairs.filter((p) => inFlat.has(p.a) && inFlat.has(p.b) && p.decided !== 'different');
    const n = flat.reduce((sum, x) => sum + adsOf(x.id).length, 0);
    const mine = flat.some((x) => partway.has(x.id));
    const two = flat.length > 1 ? twoIn(flat) : 0;
    const asks = !mine && flat.length > 1 && own.length > 0 && own.length <= MOST_PAIRS;
    if (asks || two) for (const p of own) answerable.add(p.id);
    const form = mine ? step : asks ? flatForm(path, from, flat, own, n, two > 0) : '';
    if (mine) step = '';
    return `<section class="flat" aria-label="${esc(`${paid.price !== null ? euro(payOf(paid)!) : 'No price'}, ${sizeWords(flat)}`)}">
<div class="fh"><b>${paid.price !== null ? esc(euro(payOf(paid)!)) : '<span class="faint">No price</span>'}</b>${energyMark(h.epc, h.kwh)}<span class="fsz">${esc(sizeWords(flat))}</span></div>${splitWords(paid) ? `<p class="pays">${esc(splitWords(paid, true))}</p>` : ''}
<ul>${flat.map((x) => homeLine(x, adsOf(x.id), tag)).join('')}</ul>${two && !mine ? splitLine(two, own, waiting) : ''}${form}</section>`;
  }).join('\n');
  // The pairs that wait here and no flat's answer gives: between two flats, as a rule. They are
  // counted as Same home? asks them, as every count of it is (lib/screens.ts): this address's
  // screen once, however many of its pairs wait here (and it asks the flats' own pairs too), and a
  // pair it cannot ask on its own. The line opens the first of them: the screen, or the pair.
  const waits = pairs.filter((p) => waiting.ids.includes(p.id) && !answerable.has(p.id));
  const asks = waiting.screens.filter((s) => waits.some((p) => s.pairs.includes(p.id)));
  const next = asks[0];
  const href = next ? (next.at ? buildingHref(next.at) : null) ?? `/same/${next.pairs[0]}` : '';
  const many = (k: number, word: string) => `${count(k)} ${word}${k === 1 ? '' : 's'}`;
  const heading = flats.length > 1 ? `${many(flats.length, nouns)}, by price and energy label` : `One ${nouns}, by price and energy label`;
  return `<section class="adpage" id="addr-${esc(foldAnchor(building).slice(2))}" data-part${huntAttr(tag)}>
${pics.length ? `<div class="astrip">${pics.map((u, i) => photo(u, i === 0)).join('')}</div>` : ''}
<div class="ahead"><h1>${esc(titleOf(first))}</h1>${low !== null ? `<span class="big">${prices.length > 1 && prices.some((v) => v !== low) ? 'from ' : ''}${esc(euro(low))}</span>` : ''}</div>
<p class="asub">${esc(sub)}</p>${ride ? `<div class="marks">${ride}</div>` : ''}
<h2>${esc(heading)}</h2>
<div class="sv"><span class="said">${told ? `<span>${toldLine(told)}</span>` : ''}</span></div>${step}
${flatParts}
${asks.length ? `<p class="quiet1">${asks.length === 1 ? '1 question here waits' : `${count(asks.length)} questions here wait`} in <a href="${esc(href)}">Same home?</a></p>` : ''}</section>`;
}

/** GET: the page of one address. */
/** `look`: a GET, not a HEAD: opening the address is then his open of each home it shows. */
export async function renderAddress(env: Env, who: Who, now: number, url: URL, parts: [string, string, string], look = true): Promise<Response> {
  const building = buildingOfPath(...parts);
  if (!building) return notFound();
  const fromKey = Object.hasOwn(FROM, url.searchParams.get('from') ?? '') ? url.searchParams.get('from')! : 'all';
  const from = FROM[fromKey]!;
  // Same home? is the owner's alone (index.ts): anyone else's flats come from the address alone, with
  // no pairs and no answer about them, and an address's ?left= (its pairs) is not read.
  const owner = who.person.owner;
  const told = owner ? toldOf(url, now) : null;
  const [there, more] = await Promise.all([homesAt(env, pageHunt(who), building, owner), owner ? moreOf(env, building, url, told) : null]);
  if (!there.homes.length) return notFound();
  // Opening the address is his open of each home there, in every hunt of his (store.ts huntsMarks), as opening a home
  // is: the row of several homes it was opened from is read as one, as Mail reads a conversation.
  // Opened from Today, it is on Today: the row keeps its place in Unread while he is there.
  const came = url.searchParams.get('from') ?? '';
  const on: OpenedOn = Object.hasOwn(OPENED_ON, came) ? OPENED_ON[came]! : 'page';
  const rail = await railState(env, who, now, { marks: huntsMarks(env, who, now, look ? { id: there.homes.map((h) => h.id), on, page: pageHunt(who) } : undefined) });
  if (told) told.left = more ? more.pairs.length : 0;
  // Its way back, its homes and its forms name its hunt, for someone in two or more.
  const tag = tagOf(who, pageHunt(who));
  const body = `<div class="sp addr"><a class="back" href="${esc(`${from.href}${hinted(tag, from.href.includes('?'))}#${foldAnchor(building)}`)}">${CHEVRON_LEFT}${esc(from.label)}</a>
${addressPart(building, there, rail.waiting ?? NOTHING_WAITS, fromKey, told, more, rideStations(placesOf(who)), tag, rideLimit(placesOf(who)))}</div>`;
  return page(titleOf(there.homes[0]!), body, 200, true, { active: from.tab, rail, script: STEPS });
}

async function formOf(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

/** One of his Two homes (or Not this home) between two of the homes the ads of these pairs are in
 *  now (?1: the pairs' ids, as JSON): the homes a join of these pairs would make one. His answers
 *  by their index, as homesAt reads them (store.ts). */
const SPLIT = `WITH here AS (SELECT l.property_id AS id FROM match_candidates m JOIN json_each(m.ads_a) k JOIN listings l ON l.key = k.value WHERE m.id IN (SELECT value FROM json_each(?1))
    UNION SELECT l.property_id FROM match_candidates m JOIN json_each(m.ads_b) k JOIN listings l ON l.key = k.value WHERE m.id IN (SELECT value FROM json_each(?1)))
  SELECT d.id FROM match_candidates d CROSS JOIN json_each(d.ads_a) ka JOIN listings la ON la.key = ka.value JOIN json_each(d.ads_b) kb JOIN listings lb ON lb.key = kb.value
  WHERE d.decided = 'different' AND la.property_id IN (SELECT id FROM here) AND lb.property_id IN (SELECT id FROM here) LIMIT 1`;

/** POST: his answer for one flat, or its next step. The form names the pairs it was drawn with
 *  and the ads of each: every pair must be one the rules raised between two homes at this
 *  address, or nothing is answered. A join of homes two of which he called two homes is refused
 *  whole, before anything is written (SPLIT): his word stands, whatever the page that sent it
 *  showed. The first PAIRS_A_STEP pairs are answered; the rest come back as the next step, with
 *  what the steps before it did (`done` of `of` answered, the first refusal `said`), so the last
 *  step says what the whole answer did. */
export async function postAddress(request: Request, env: Env, who: Who, now: number, parts: [string, string, string]): Promise<Response> {
  const building = buildingOfPath(...parts);
  if (!building) return notFound();
  const form = await formOf(request);
  if (!form) return text('not a form', 400);
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const answer = field('answer');
  if (answer !== 'same' && answer !== 'different') return text('answer must be same or different', 400);
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const fromKey = Object.hasOwn(FROM, field('from')) ? field('from') : 'all';
  const ids = [...new Set(form.getAll('pair').map(String))];
  if (!ids.length || ids.length > MOST_PAIRS || !ids.every((id) => PAIR_ID.test(id))) return text(`pair: 1 to ${MOST_PAIRS} pairs`, 400);
  const whole = (name: string, otherwise: number) => (field(name) === '' ? otherwise : /^[0-9]{1,2}$/.test(field(name)) ? Number(field(name)) : -1);
  const [before, of] = [whole('done', 0), whole('of', ids.length)];
  if (before < 0 || of < before + ids.length || of > MOST_PAIRS) return text(`done and of: the pairs of the flat answered so far and in all, at most ${MOST_PAIRS}`, 400);
  if (field('said') && !SAIDS.includes(field('said') as Said)) return text(`said: one of ${SAIDS.join(', ')}`, 400);
  const saidBefore = (field('said') || null) as Said | null;
  const flat = field('flat').split(',').filter((id) => HOME_ID.test(id)).slice(0, 60);
  const pairs: Array<{ id: number; ads: Named }> = [];
  for (const id of ids) {
    const [a = '', b = '', ...rest] = field(`ads_${id}`).split('|');
    const keys = (s: string) => s.split(',').map((k) => k.trim()).filter(Boolean);
    const ads = { a: keys(a), b: keys(b) };
    if (rest.length || ![...ads.a, ...ads.b].every((k) => KEY.test(k)) || ads.a.length + ads.b.length > 60) return text(`ads_${id} must be the keys of the ads of both sides`, 400);
    pairs.push({ id: Number(id), ads });
  }
  // Each pair is about two homes at this address (merged into another since, or not); and for a
  // join, whether two of the homes it would make one are ones he called two homes.
  const named = JSON.stringify(pairs.map((p) => p.id));
  const [known, split] = await many(env.DB, [
    env.DB.prepare(`SELECT m.id FROM match_candidates m JOIN properties a ON a.id = m.a JOIN properties b ON b.id = m.b
      WHERE m.id IN (SELECT value FROM json_each(?1)) AND ${BUILDING('a')} = ?2 AND ${BUILDING('b')} = ?2`).bind(named, building),
    ...(answer === 'same' ? [env.DB.prepare(SPLIT).bind(named)] : []),
  ]);
  if (known!.length !== pairs.length) return text('this form was drawn for another address', 409);
  const held = Boolean(split?.length);
  const step = held ? [] : pairs.slice(0, PAIRS_A_STEP);
  const rest = held ? [] : pairs.slice(PAIRS_A_STEP);
  const done = held ? { answered: 0, said: 'answered_two' as Said } : await answerFlat(env, step, answer, now, { tap });
  const told: Told = { answer, answered: before + done.answered, of, said: saidBefore ?? done.said, left: rest.length };
  const more: More | null = rest.length ? { answer, flat, pairs: rest, done: told.answered, of, said: told.said } : null;
  if (request.headers.get('x-live') === '1') {
    const [there, waiting] = await Promise.all([homesAt(env, pageHunt(who), building), waitingState(env)]);
    if (!there.homes.length) return fragment('');
    return fragment([addressPart(building, there, waiting, fromKey, told, more, rideStations(placesOf(who)), tagOf(who, pageHunt(who)), rideLimit(placesOf(who))), railSame(waiting)].join('\n'));
  }
  const back = new URLSearchParams({ from: fromKey, did: answer, n: String(told.answered), of: String(told.of), t: String(now) });
  if (told.said) back.set('said', told.said);
  if (more) {
    back.set('left', more.pairs.map((p) => p.id).join('.'));
    if (flat.length) back.set('flat', flat.join('.'));
  }
  return seeOther(backTo(who, `${addressPath(building)}?${back}`, pageHunt(who)));
}
