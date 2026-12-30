// One home, as a push opens it: the decision first. A short strip of
// photos; the place and the price on one line, the facts on the next; what the judges called it,
// with its score, their sentence and the red flags; his two answers right under them; then where
// it ranks among his homes. Then what teaches the judge (the reasons, his marks, his notes), the
// ads, the numbers, the facts, every source, and the History, his own doings beside the home's.
// While his answers are out of view, a compact bar with the same two answers waits above the tab
// bar (lib/html.ts BAR). The same body shows on /p/{id}, beside a list (?p=) and on the calibrate
// screen. Every photo opens full screen without script (:target).

import type { Env } from '../env.ts';
import { backTo, hereOf, OWNER, pageHere, pageHunt, placesOf, searchOf, tagOf, type Here, type Who } from '../people.ts';
import { hintOf } from '../shown.ts';
import {
  CHEVRON_LEFT, CHEVRON_RIGHT, change, count, dayMonth, DRAFTNOTE, esc, euro, fragment, HOME_LABEL, huntAttr, huntField, label, MINE_LABEL, notFound, outLink, page, photo, place, present, railSame, saidTwice, seeOther,
  SOURCE_LABEL, sinceDay, STATUS_LABEL, streetLine, text, TIER_LABEL, TYPE_LABEL, when,
} from '../lib/html.ts';
import {
  addNote, addReaction, answersThatCount, giveBack, homeHistory, latestReaction, markHome, MARKS, mergedInto, parseList, priceSpread, propertyExists, removeNote, scoreSpread,
  propertyView, REASONS, setLatestReason, setMark, setUserStatus, shortlisted, stoodOf, takeBack, tapSeen, undoNamed, huntsMarks, unreadMarks, unreadOf, USER_STATUS, verdictById,
  type Did, type EventRow, type Marks, type Named, type PropertyView, type Reaction, type Shortlisted, type Spread, type Stood, type Unread,
} from '../store.ts';
import { rewrite } from '../lib/ad-words.ts';
import { KM_SAID, outside, shortWhy, whyWords, type Why } from '../inside.ts';
import { newsLine, newsOf, readBar, readParts } from './read.ts';
import { DIM_LABEL, epcLetter, epcScale, kmBeside, kmWords, limitWords, ppm2Strip, priceSteps, readFit, scoreLine, spreadWords, type Fit, type Peers } from '../lib/draw.ts';
import { byAdded, howFar, kmTo, municipalityOf, ordinal, pointWords, postcodesOf, spoken, tenthsBy, fromBefore, townOf, type HowFarRow, type Place } from '../lib/places.ts';
import { TOWN_AT } from '../map/towns.ts';
import { railState } from './settings.ts';
import { adsPart, homeSame, sameLine, standsLine, underAd, type HomeSame, type NamedLine } from './same.ts';
import { figureFor, placeFigure, type Figure } from './place.ts';
import { sunPart } from './sun.ts';
import { roomsHref } from './which-building.ts';
import { sunOf, type Sun } from '../lib/sun.ts';
import { labelFor } from '../lib/energy.ts';
import { sentencesOf, textPrice } from '../lib/counted.ts';
import { paidAt, payOf, placeIn, splitWords } from '../lib/price.ts';
import { vatOf } from '../lib/vat.ts';
import { factOf, onSite, parkingLine, parkingSaid } from '../lib/parking.ts';
import { checksOf, CHECKS_FROM, type Check } from '../lib/checks.ts';
import { called, crewOf, crewsOf, forName, homesOf, isYours, listed, NOBODY, others, possessive, shared, shortName, thumbWord, whose, withWhom, type Crew } from '../crew.ts';
import { shareText } from '../previews.ts';
import { welcomeCard } from './welcome.ts';
import { hasIt, homeHunt, homeHuntOf, huntsOfHome, stripLine, stripOf, type Holds } from './strip.ts';
import { huntName } from './switch.ts';


export interface BodyOptions {
  /** Who reads it (their person id): their own answer, notes and doings are "You", and theirs alone
   *  carry Undo and Remove. */
  me: string;
  /** Where his posts return to: a list URL with ?p=, or the calibrate screen. Default: /p/{id}. */
  back?: string;
  /** The list this home was opened from, for the phone's back link. */
  list?: string;
  listLabel?: string;
  /** His latest reaction to this home: it decides what sits under the verdict. */
  latest?: Reaction | null;
  /** What the drawn figures need from beyond the home: extrasFor(). */
  extras?: Extras;
  /** The home is what the screen shows first: its first photo is fetched first. Not for the
   *  home the phone's home screen keeps hidden beside its list. */
  lead?: boolean;
  /** Drawn in answer to a post on the page of a home that has since become this one: the
   *  sections say which home's page they take the place of. */
  was?: string;
  /** What a plain post that was not applied came back with (`?said=`): a code of SAID, or anything. */
  said?: string | null;
  /** What that tap wanted (`?want=`, wantOf): checked when drawn, never shown as it came.
   *  Given (null too) where the page shows the home the tap was on, and the line says who changed what;
   *  not given on the screen that teaches it his taste, which goes on to the next home: the fixed line. */
  want?: string | null;
  /** What he has read of it (pages/read.ts): whether it is unread, for its Mark as unread at the
   *  top, and the news it had, said under its facts while unread or when this look read it. */
  read?: { unread: boolean; news: Unread | null };
  /** Its link named a hunt that is none of the reader's (`?c=`): one line says the page
   *  is their own hunt's. Never which hunt it named, nor anything of it. */
  elsewhere?: boolean;
  /** The welcome card after a first sign-in (pages/welcome.ts), after the home's h1: on its own
   *  page alone, so a page draws it once. */
  welcome?: string;
}

/** What the panel says after a post made without script was not applied: the redirect names one
 *  of these codes, and the page prints the line for it. Nothing from the address is ever shown. */
const SAID = new Map([['old', 'Your last tap was not applied: the page it came from was out of date. This is how it stands now.']]);

/** What a tap not applied wanted, as its plain post's redirect carries it (`want`)
 *  and its live reply is drawn with: the answer's own value ('answer:-1'), a step's ('step:offer') or
 *  a mark's ('mark:light:1'), or the kind alone (an Undo's: 'answer'). Checked when drawn: anything
 *  else is no want at all, and the line is the answer's, ending at "Nothing was changed." */
interface Want { kind: 'answer' | 'step' | 'mark'; side?: string; value: string | null }
function wantOf(raw: string | null | undefined): Want | null {
  const [kind, a, b, ...more] = String(raw ?? '').split(':');
  if (more.length) return null;
  const one = (v: string | undefined, of: string[]) => (v === undefined ? null : of.includes(v) ? v : undefined);
  if (kind === 'answer' && b === undefined) { const value = one(a, ['1', '-1', '0']); return value === undefined ? null : { kind, value }; }
  if (kind === 'step' && b === undefined) { const value = one(a, USER_STATUS); return value === undefined ? null : { kind, value }; }
  if (kind === 'mark' && a !== undefined && MARKS.includes(a)) { const value = one(b, ['1', '-1', '0']); return value === undefined ? null : { kind, side: a, value }; }
  return null;
}

/** The line of a tap not applied: who changed what while the page was open,
 *  from the home's History ("You" in another tab), that nothing was changed, and what to tap again
 *  for what the tap wanted. In the status line alone, and its data-say. */
function staleLine(v: PropertyView, opts: BodyOptions): string {
  const w = wantOf(opts.want) ?? { kind: 'answer', value: null };
  const crew = crewIn(opts);
  const who = (person: string | null | undefined) => called(crew, person ?? '', opts.me);
  const quoted = (s: string) => `“${s}”`;
  const word = (t: unknown) => (t === 1 || t === -1 ? quoted(thumbWord(t, crew)) : 'the answer');
  const hist = (opts.extras?.history ?? []).filter((h) => (h.property_id ?? v.property.id) === v.property.id);
  let changed = '';
  if (w.kind === 'answer') {
    const latest = opts.latest;
    if (latest) changed = `${who(latest.person)} answered while this page was open: ${word(latest.thumb)}.`;
    else {
      const u = hist.find((h) => h.kind === 'undo');
      const r = u && hist.find((h) => h.kind === 'react' && h.at === u.data.reaction_at);
      if (u) changed = `${who(u.person)} took back ${word(r?.data.thumb)} while this page was open.`;
    }
  } else if (w.kind === 'step') {
    const s = hist.find((h) => h.kind === 'status');
    if (s) changed = typeof s.data.to === 'string' && s.data.to ? `${who(s.person)} set ${quoted(label(MINE_LABEL, s.data.to))} while this page was open.`
      : `${who(s.person)} took off ${quoted(label(MINE_LABEL, String(s.data.from ?? 'none')))} while this page was open.`;
  } else {
    const m = hist.find((h) => h.kind === 'mark' && h.data.category === w.side);
    const side = MARK_LABEL[w.side!] ?? String(w.side);
    if (m) changed = m.data.value === 1 || m.data.value === -1 ? `${who(m.person)} marked ${side} as ${m.data.value === 1 ? 'good' : 'bad'} while this page was open.`
      : `${who(m.person)} took the mark off ${side} while this page was open.`;
  }
  // "Tap again" only where tapping the same control again does what the tap wanted: a take-back while the reader's own answer stands, anything else while it does not stand
  // already. Otherwise a second tap does the opposite: sets an answer over someone else's, or takes a
  // step or a mark back off.
  const moot = w.value === null ? true
    : w.kind === 'answer' ? (w.value === '0' ? opts.latest?.person !== opts.me : opts.latest?.thumb === Number(w.value))
      : w.kind === 'step' ? v.property.user_status === w.value
        : ((opts.extras?.marks ?? {})[w.side!] ?? 0) === Number(w.value);
  const again = moot ? ''
    : w.kind === 'answer' ? (w.value === '0' ? ' Tap again if you still want to take it back.' : ` Tap again if you still want ${word(Number(w.value))}.`)
      : w.kind === 'step' ? ` Tap again if you still want ${quoted(label(MINE_LABEL, w.value))}.` : ' Tap again if you still want it.';
  return `${changed || 'It had changed while this page was open.'} Nothing was changed.${again}`;
}

// Missing, empty, or a source's literal "None": never shown as a value.
const has = present;

/** What to count on for a field: what the judge was told, where that was settled (lib/counted.ts), else the first value an ad on its site states, else one that was taken off it. */
function stated(v: PropertyView, field: string): unknown {
  const c = v.counted?.home;
  if (c && field in c && !(c[field] && typeof c[field] === 'object')) return c[field];
  for (const l of [...onSite(v.listings), ...v.listings]) if (has(l.data[field])) return l.data[field];
  return null;
}

// The one-tap reasons he could give before marks took their place, as he read them: his old
// answers in History still say them.
export const REASON_LABEL: Record<string, string> = {
  too_small: 'Too small', no_garage: 'No garage', location: 'Location', price: 'Price', energy: 'Energy', condition: 'Condition', other: 'Other',
  garden: 'Garden', space: 'Space', light: 'Light',
};
/** The eight sides of a home he marks, as he reads them. */
export const MARK_LABEL: Record<string, string> = { ...DIM_LABEL, parking: 'Parking' };

/** How long after an answer the panel still offers Undo beside it, as "just answered". */
const JUST = 30 * 60_000;

/** Whether his posts on this home save in the background (data-live). On the screen that
 *  teaches it his taste an answer moves on to the next home, by design: only the answer posts
 *  as a page; his marks, steps and notes save in place there too. */
const onTaste = (opts: BodyOptions) => /^\/taste/.test(opts.back ?? '');

/** A form's hidden fields: the home its page was drawn for (the server refuses a post to any
 *  other), the hunt it was drawn for, where he is, and which verdict was on screen. A form that sets something (an answer,
 *  a mark, a step) also names what stands for that thing now, `was`: the site's time of it, or
 *  nothing when he never set it. His tap is applied only while that still stands. */
function hidden(v: PropertyView, opts: BodyOptions, verdict = false, was?: number | null): string {
  return `<input type="hidden" name="home" value="${esc(v.property.id)}">${was === undefined ? '' : `<input type="hidden" name="was" value="${esc(was ?? '')}">`}${
    verdict ? `<input type="hidden" name="verdict_id" value="${esc(v.verdict?.id ?? '')}">` : ''}${
    opts.back ? `<input type="hidden" name="back" value="${esc(opts.back)}">` : ''}${huntField(opts.extras?.crew.hunt ?? '')}`;
}

/** What stands on the home, as the panel's forms name it. Without it (a body drawn with no
 *  extras), the forms name nothing, and a tap is applied only where nothing stands. */
const stood = (opts: BodyOptions): Stood => opts.extras?.stood ?? { answer: null, step: null, marks: {} };

/** A button of a control he taps on and off. `on` says whether it is lit; lit, a tap takes it
 *  back (`off`), and unlit, a tap sets it (`v`). Without script the value sent is the one the
 *  button carries; with it, the page's script works the same out at the moment of the tap. */
function toggle(name: string, v: string, on: boolean, words: string, o: { cls?: string; aria?: string; off?: string; by?: string } = {}): string {
  const off = o.off ?? '0';
  const cls = [o.cls ?? '', on ? 'on' : ''].filter(Boolean).join(' ');
  return `<button name="${name}" value="${esc(on ? off : v)}" data-v="${esc(v)}"${off !== '0' ? ` data-off="${esc(off)}"` : ''}${
    o.aria ? ` aria-label="${esc(o.aria)}"` : ''} aria-pressed="${on}"${cls ? ` class="${cls}"` : ''}${o.by ? ` aria-describedby="${esc(o.by)}"` : ''}>${words}</button>`;
}

/** The crew the panel names people by: none drawn without extras, which every word reads as a hunt of one. */
const crewIn = (opts: BodyOptions): Crew => opts.extras?.crew ?? NOBODY;

/** A control's name for someone in two or more hunts: its words, so the words a
 *  Voice Control user says come first, then ", for " and whom it answers for ("Worth a visit, for Mom & Dad").
 *  Undefined for someone in one hunt, whose controls name nobody. */
const forOf = (opts: BodyOptions): string | undefined => opts.extras?.several?.forName;
const named = (words: string, opts: BodyOptions): string | undefined => (forOf(opts) === undefined ? undefined : `${words}, for ${forOf(opts)}`);

/** The answer's own half hour, while Undo is offered beside it: an answer of the reader's, not put
 *  back by an Undo since (its last change to the answer came after it). */
function fresh(now: number, opts: BodyOptions): boolean {
  const latest = opts.latest;
  return !!latest && latest.person === opts.me && now - latest.at < JUST && !((stood(opts).answer ?? 0) > latest.at);
}

/** Whose answer stands, at body size, where the panel names it: someone else's, in any
 *  hunt; the reader's own past its half hour, in a shared hunt. Null where the panel says it as it
 *  always has. The lit answer is described by it (`byId`), and by nothing else. */
function byLine(now: number, opts: BodyOptions): string | null {
  const latest = opts.latest;
  if (!latest) return null;
  const crew = crewIn(opts);
  const mine = latest.person === opts.me;
  if (mine && (!shared(crew) || fresh(now, opts))) return null;
  return `${mine ? 'Your' : possessive(called(crew, latest.person, opts.me))} answer: “${thumbWord(latest.thumb === 1 ? 1 : -1, crew)}”, ${dayMonth(latest.at)}`;
}
const byId = (v: PropertyView) => `by-${v.property.id}`;

/** The answer: two equal buttons. The chosen one filled; tapped again, it is taken back. */
function answer(v: PropertyView, now: number, opts: BodyOptions): string {
  const latest = opts.latest ?? null;
  const live = onTaste(opts) ? '' : ' data-live';
  const by = byLine(now, opts) ? byId(v) : undefined;
  const ask = askPart(v, opts);
  const no = thumbWord(-1, crewIn(opts));
  // For two or more hunts, the line the inline answers get once the floating bar has given way
  // (lib/style.ts body.no-bar): their buttons say it already, so it is for the eye alone.
  const line = forOf(opts) === undefined ? '' : `<p class="afor" aria-hidden="true">${esc(`For ${forOf(opts)}`)}</p>`;
  return `${line}<form class="ans" method="post" action="/p/${esc(v.property.id)}/react"${live} data-toggle data-said data-sets="answer"${ask ? ` data-ask="ask-${esc(v.property.id)}"` : ''}>${hidden(v, opts, true, stood(opts).answer)}${
    toggle('thumb', '-1', latest?.thumb === -1, esc(no), { by: latest?.thumb === -1 ? by : undefined, aria: named(no, opts) })}${
    toggle('thumb', '1', latest?.thumb === 1, 'Worth a visit', { by: latest?.thumb === 1 ? by : undefined, aria: named('Worth a visit', opts) })}</form>${ask}`;
}

/** Whom an answer in the hunt is for, from the reader's side: one of its two people "for
 *  both of you", of three or more "for all of you", its only one "for you", a helper its name. */
function forWhom(c: Crew, me: string): string {
  const theirs = c.mates.filter((m) => m.forThem && !m.removed);
  if (!theirs.some((m) => m.id === me)) return `for ${c.name}`;
  return theirs.length === 1 ? 'for you' : theirs.length === 2 ? 'for both of you' : 'for all of you';
}

/** The question, drawn whenever the lit answer is someone else's: their answer is taken
 *  back only by answering it. Hidden, and open when a tap on it came back asking (`said=ask`). Keep
 *  goes back to the panel; Take back names them (`over`), and the store takes it back for that alone. */
function askPart(v: PropertyView, opts: BodyOptions): string {
  const latest = opts.latest;
  if (!latest || latest.person === opts.me) return '';
  const crew = crewIn(opts);
  const name = called(crew, latest.person, opts.me);
  const id = esc(v.property.id);
  const page = (opts.back ?? `/p/${v.property.id}`).split('#')[0]!;
  return `<div class="ask" id="ask-${id}" role="group" aria-labelledby="ask-${id}-q"${opts.said === 'ask' ? '' : ' hidden'}>
<p id="ask-${id}-q" tabindex="-1">${esc(`${name} said “${thumbWord(latest.thumb === 1 ? 1 : -1, crew)}” ${forWhom(crew, opts.me)}.`)}</p>
<a class="btn" href="${esc(page)}#decide-${id}" data-keep${aria(named(`Keep ${possessive(name)} answer`, opts))}>${esc(`Keep ${possessive(name)} answer`)}</a>
<form method="post" action="/p/${id}/react" data-live data-said data-sets="answer">${hidden(v, opts, true, stood(opts).answer)}<input type="hidden" name="thumb" value="0"><input type="hidden" name="over" value="${esc(latest.person)}"><button class="btn line"${
  aria(named(`Take back ${possessive(name)} answer`, opts))}>${esc(`Take back ${possessive(name)} answer`)}</button></form></div>`;
}

/** An aria-label attribute, or nothing. */
const aria = (label: string | undefined): string => (label === undefined ? '' : ` aria-label="${esc(label)}"`);

/** The reader's own last change to the answer, when it was an undo of some kind (an Undo, a take-back,
 *  a give-back) in its half hour and still the last change: what the status line says of it. */
function lastUndo(v: PropertyView, now: number, opts: BodyOptions): { how: string; over: string | null; reactionAt: number } | null {
  const at = stood(opts).answer;
  if (at === null || now - at >= JUST) return null;
  const d = (opts.extras?.history ?? []).find((h) => h.kind === 'undo' && h.at === at && h.person === opts.me && (h.property_id ?? v.property.id) === v.property.id);
  if (!d || typeof d.data.reaction_at !== 'number') return null;
  return { how: String(d.data.how), over: typeof d.data.over === 'string' ? d.data.over : null, reactionAt: d.data.reaction_at };
}

/** An answer someone gave, by when, as its button says it: from the log (the History's own read). */
function wordOf(v: PropertyView, opts: BodyOptions, person: string, at: number): string | null {
  const thumb = (opts.extras?.history ?? []).find((h) => h.kind === 'react' && h.at === at && h.person === person)?.data.thumb;
  return thumb === 1 || thumb === -1 ? thumbWord(thumb, crewIn(opts)) : null;
}

/** After a yes: how far he got. Visiting, then Offer made, lit one after the other. */
function then(v: PropertyView, opts: BodyOptions): string {
  if (opts.latest?.thumb !== 1) return '';
  const st = v.property.user_status;
  const visiting = st === 'visiting' || st === 'offer';
  return `<form class="then" method="post" action="/p/${esc(v.property.id)}/status" data-live data-toggle data-chain data-sets="step">${hidden(v, opts, false, stood(opts).step)}<span>Then</span>${
    toggle('user_status', 'visiting', visiting, '<i aria-hidden="true"></i>Visiting', { off: 'watching', aria: named('Visiting', opts) })}${
    toggle('user_status', 'offer', st === 'offer', '<i aria-hidden="true"></i>Offer made', { off: 'visiting', aria: named('Offer made', opts) })}</form>`;
}

/** The panel's one line: what his answer did, or what it was; the page's script also says
 *  here that a tap is saving, saved, or not saved. */
function statusLine(v: PropertyView, now: number, opts: BodyOptions): string {
  const latest = opts.latest ?? null;
  const extras = opts.extras;
  const crew = crewIn(opts);
  const together = shared(crew);
  const receipt: string[] = [];   // what a fresh tap of the reader's did: said first
  const lines: string[] = [];     // what else stands, after whose answer it is
  const by = byLine(now, opts);
  let undo = '';
  let say: string | null = null;   // the sentence the live region speaks for a fresh tap (data-say)
  // An Undo says its own receipt (data-said: the status line says what it did, and the page's script speaks it).
  const undoForm = (action: string, at: number, label: string | null) => `<form method="post" action="/p/${esc(v.property.id)}/${action}" data-live data-said data-sets="answer">${
    hidden(v, opts)}<input type="hidden" name="at" value="${esc(at)}"><button class="link"${label ? ` aria-label="${esc(label)}"` : ''}>Undo</button></form>`;
  const sentence = (parts: string[]) => parts.map((p) => (p.endsWith('.') ? p : `${p}.`)).join(' ');
  if (latest) {
    const yes = latest.thumb === 1;
    const mine = latest.person === opts.me;
    // Undo goes back one tap, and only ever the reader's own. Beside an answer an Undo put
    // back none is drawn: a second touch where the first one was takes back nothing more (fresh).
    if (fresh(now, opts)) {
      // A Worth a visit he said on an ad joined in still stands (store.ts counted): his No here does not take it off.
      const held = !yes && (extras?.counted ?? []).some((c) => c.thumb === 1);
      // What the answer did, plainly: a yes puts it on the hunt's shortlist; a no takes it off its list on Today (it stays in All homes).
      const whoseList = extras?.whose ?? 'your';
      // Outside the hunt's search, the receipt ends with why, short: "On your shortlist, above your price".
      const did = `${yes ? `On ${whoseList} shortlist` : held ? (together ? `Your answer: “${thumbWord(-1, crew)}”` : 'Your answer: not for me') : `Off ${whoseList} list`}${
        extras?.out ? `, ${extras.out.short}` : ''}`;
      receipt.push(did);
      // Both sides: a sentence for each other hunt of the reader's that has the home.
      const sides = opts.extras?.several?.sides ?? [];
      receipt.push(...sides);
      if (together) {
        // A shared hunt's receipt says whose answer it replaced, or who sees it.
        const over = (extras?.history ?? []).find((h) => h.kind === 'undo' && h.at === latest.at && h.person === opts.me && h.data.how === 'answer' && typeof h.data.over === 'string');
        const name = over ? called(crew, String(over.data.over), opts.me) : '';
        const word = over && typeof over.data.reaction_at === 'number' ? wordOf(v, opts, String(over.data.over), over.data.reaction_at) : null;
        const seers = others(crew, opts.me);
        const then = over ? (word ? `${name} had said “${word}”.` : '') : seers.length ? `${listed(seers)} ${seers.length === 1 ? 'sees' : 'see'} your answer.` : '';
        if (then) receipt.push(then);
        say = sentence([did, ...sides, then].filter(Boolean));
      } else {
        say = sides.length ? sentence([did, ...sides]) : did;
      }
      undo = undoForm('undo', latest.at, named('Undo', opts) ?? (together ? 'Undo your answer' : null));
    } else if (!by) {
      lines.push(`Your answer: ${yes ? 'worth a visit' : 'not for me'}, ${dayMonth(latest.at)}`);   // his own, in a hunt of one: as it always was
    }
    const was = extras?.answeredUnder;
    if (was) lines.push(`Judged again since ${mine ? 'your' : possessive(called(crew, latest.person, opts.me))} answer: was ${TIER_LABEL[was.tier] ?? was.tier}, ${was.score}`);
  }
  // The reader's own take-back or give-back of someone else's answer, or their Undo, while fresh.
  const last = lastUndo(v, now, opts);
  if (last?.how === 'take-back' && last.over && last.over !== opts.me && !latest) {
    const name = called(crew, last.over, opts.me);
    const word = wordOf(v, opts, last.over, last.reactionAt);
    receipt.push('Taken back', ...(word ? [`${name} had said “${word}”.`] : []));
    say = word ? `You took back ${possessive(name)} “${word}”.` : `You took back ${possessive(name)} answer.`;
    undo = undoForm('giveback', last.reactionAt, named(`Undo, give ${possessive(name)} answer back`, opts) ?? `Undo, give ${possessive(name)} answer back`);
  } else if (last?.how === 'give-back' && last.over) {
    const back = `${possessive(called(crew, last.over, opts.me))} answer is back`;
    receipt.push(back);
    say = `${back}.`;
  } else if (last?.how === 'undo') {
    say = 'Undone.';   // in any hunt: the line it leaves is an older answer's, or none
  }
  const joined = standsLine(extras?.counted ?? [], latest?.thumb ?? null, extras?.same);
  if (joined) lines.push(joined);
  const told = opts.said === 'old' && opts.want !== undefined ? staleLine(v, opts) : SAID.get(opts.said ?? '');
  if (opts.said === 'old') say = told!;   // a tap not applied: its line is what the page's script says
  return `<div class="sv"${say ? ` data-say="${esc(say)}"` : ''}><span class="said">${told ? `<span class="no">${esc(told)}</span>` : ''}${
    receipt.map((l) => `<span>${esc(l)}</span>`).join('')}${by ? `<span class="by" id="${esc(byId(v))}">${esc(by)}</span>` : ''}${
    lines.map((l) => `<span>${esc(l)}</span>`).join('')}</span>${undo}</div>`;
}

const dots = (score: number | null) => `<svg width="74" height="14" viewBox="0 0 74 14" aria-hidden="true">${[0, 1, 2, 3].map((i) =>
  `<circle cx="${7 + i * 20}" cy="7" r="6" class="${score === null ? 'q' : i < score ? 'on' : 'off'}"/>`).join('')}</svg>`;
const BASIS: Record<string, string> = { facts: 'From the facts', text: 'From the text', photos: 'From the photos' };

/** What the judge said of one side: its four dots and its note. The home's rows (marksBlock) and the map's card
 *  (pages/map.ts) draw it alike. */
export function judgeSaid(fit: Fit, k: string): string {
  const d = fit[k];
  if (!d) return `${dots(null)}<span class="vh">Not scored. </span><span class="n q">The judge does not score this yet</span>`;
  const note = d.score === null ? 'Not in the ad' : d.note ?? (d.basis && BASIS[d.basis]) ?? '';
  return `${dots(d.score)}<span class="vh">${d.score === null ? 'not known' : `${d.score} of 4`}. </span><span class="n${d.score === null ? ' q' : ''}">${esc(note)}</span>`;
}

/** Parking, which the judge does not score: what is known of it. A word where the judge's
 *  rows draw their dots, or where nothing says the dots of an unknown as those rows draw one (none on a home the
 *  judge has not seen, whose rows draw none); and the line under it (lib/parking.ts). */
function parkingSays(v: PropertyView, judged: boolean): string {
  const s = parkingSaid(factOf(v.verdict?.raw), v.listings, placeIn(v.property));
  return s.word === null ? `${judged ? dots(null) : ''}<span class="vh">not known. </span><span class="n q">${esc(s.note)}</span>`
    : `<span class="val">${esc(s.word)}</span><span class="n">${esc(s.note)}</span>`;
}

/** A side's row as the judge's rows show it, on the home and on the map's card: Parking what is known of it. */
export const sideSaid = (v: PropertyView, fit: Fit, k: string): string => (k === 'parking' ? parkingSays(v, true) : judgeSaid(fit, k));

/** The eight sides: the judge's rows, each with his − and + at its end. Without the judge's
 *  fit, the eight words alone, and what is known of the parking. */
function marksBlock(v: PropertyView, opts: BodyOptions): string {
  const fit: Fit | null = v.verdict ? readFit(v.verdict.fit) : null;
  const marks = opts.extras?.marks ?? {};
  const id = esc(v.property.id);
  const rows = MARKS.map((k) => {
    const name = MARK_LABEL[k] ?? k;
    const m = marks[k] ?? 0;
    const said = k === 'parking' ? parkingSays(v, fit !== null) : fit ? judgeSaid(fit, k) : '';
    const form = `<form class="pm" method="post" action="/p/${id}/mark/${k}" data-live data-toggle data-sets="mark:${k}">${hidden(v, opts, true, stood(opts).marks[k] ?? null)}${
      toggle('value', '-1', m === -1, '−', { cls: 'bm', aria: named(`${name}: bad`, opts) ?? `${name}: bad` })}${
      toggle('value', '1', m === 1, '+', { cls: 'bp', aria: named(`${name}: good`, opts) ?? `${name}: good` })}</form>`;
    return `<li class="r${m === 1 ? ' p' : m === -1 ? ' m' : ''}${fit || k === 'parking' ? '' : ' bare'}"><span class="k">${esc(name)}</span>${said}${form}</li>`;
  }).join('');
  return `<div class="mk"><h3>${fit ? 'Against your taste' : 'Each side'}<small>+ good, − bad, or leave it</small></h3><ul class="mkr">${rows}</ul></div>`;
}

/** The hunt's notes for the judge, and the field for another. A note is added by its writer's own
 *  act alone: the button, or Cmd/Ctrl+Enter in the field (data-add; the page's script). What he is
 *  typing is kept on his device as a draft for this home (data-draft). Only the writer removes a
 *  note. A shared hunt says who reads them, and starts each with its writer; a hunt of one
 *  says it as it always has, but names a note someone else wrote. */
function notesBlock(v: PropertyView, now: number, opts: BodyOptions): string {
  const id = esc(v.property.id);
  const crew = crewIn(opts);
  const together = shared(crew);
  const notes = v.notes.filter((n) => n.removed_at === null);
  const head = together
    ? `Notes<span class="vh">. </span><span class="rd">${esc(`${listed([...others(crew, opts.me), 'the judge'])} read notes here.`)}</span>`
    : 'Notes for the judge';
  const item = (n: PropertyView['notes'][number]) => {
    const mine = n.person_id === opts.me;
    const who = together || !mine ? `<b class="who">${esc(called(crew, n.person_id, opts.me))}:</b> ` : '';
    const words = together ? 'Remove your note' : 'Remove';
    const remove = mine ? `<form method="post" action="/p/${id}/unnote" data-live>${hidden(v, opts)}<button class="link" name="note_at" value="${esc(n.at)}"${aria(named(words, opts))}>${words}</button></form>` : '';
    return `<li>${who}${esc(n.body)} <span class="faint">${when(n.at, now)}</span>${remove}</li>`;
  };
  // For two or more hunts the label says whose, in words a screen reader reads after it: an aria-label on
  // the field would drop "Notes" from its name.
  const whose = forOf(opts) === undefined ? '' : `<span class="vh">${esc(` For ${forOf(opts)}.`)}</span>`;
  const draft = forOf(opts) === undefined ? DRAFTNOTE : DRAFTNOTE.replace('data-discard>', `data-discard${aria(named('Discard', opts))}>`);
  return `<div class="nt"><label for="note-${id}">${head}${whose}</label>${notes.length ? `<ul>${notes.map(item).join('')}</ul>` : ''}<form method="post" action="/p/${id}/note" data-live data-add>${
    hidden(v, opts)}<textarea id="note-${id}" name="body" rows="1" maxlength="2000" required placeholder="${together ? 'What decided it?' : 'What decided it? The judge reads this.'}" data-draft="note:${id}">\n</textarea>${draft}<div class="nb"><button class="btn quiet"${aria(named('Add note', opts))}>Add note</button></div></form></div>`;
}

/** The photos a home's page has: those of its first ad that has some, thirty at most. And behind them (`more`), in the viewer alone, those that a thing
 *  to check points at and these have not: of another of its ads, while that ad still shows them. */
function galleryOf(v: PropertyView) {
  const of = (l: PropertyView['listings'][number] | undefined) => (Array.isArray(l?.data.photos) ? l.data.photos : []).filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u));
  // Live ads come first. Say when the photos came from an older one.
  const ad = v.listings.find((l) => Array.isArray(l.data.photos) && l.data.photos.length);
  const urls = of(ad).slice(0, 30);
  const shown = new Set(v.listings.flatMap(of));
  const cited = checksFor(v).flatMap((c) => c.where).flatMap((w) => ('url' in w && shown.has(w.url) && !urls.includes(w.url) ? [w.url] : []));
  return { urls, more: [...new Set(cited)], gone: urls.length && ad?.gone };
}

/** The photos: on a phone a short strip, side by side, each with its count; on a desktop a
 *  gallery. Each opens the viewer at itself. `byRoom`: the page that has them room by room
 *  (pages/rooms.ts), of a home whose rooms are read. */
function photos({ urls, more }: { urls: string[]; more: string[] }, lead = false, byRoom: string | null = null): { hero: string; viewer: string } {
  if (!urls.length) return { hero: '', viewer: '' };
  const n = urls.length, rooms = byRoom ? `<a href="${esc(byRoom)}">By room</a>` : '';
  const hero = `<div class="hero" id="top">${urls.map((u, i) => `<a href="#ph-${i + 1}" aria-label="Photo ${i + 1} of ${n}, full screen">${photo(u, lead && i === 0)}<span class="count">${i + 1} / ${n}</span></a>`).join('')}
<span class="alls">${rooms}<a href="#photos">All ${n} photos</a></span></div>`;
  const viewer = `<div class="viewer" id="photos" role="dialog" aria-label="Photos"><div class="vt"><a class="done" href="#top">Done</a><span>${n} photos</span><span>${rooms}</span></div>
<div class="slides">${urls.map((u, i) => `<figure id="ph-${i + 1}">${photo(u)}<figcaption>${i + 1} of ${n}</figcaption></figure>`).join('')}${
    more.map((u, i) => `<figure id="ph-${n + i + 1}">${photo(u)}<figcaption>From another ad of this home</figcaption></figure>`).join('')}</div></div>`;
  return { hero, viewer };
}

/** What the page needs beyond the home itself, counted by the database: where its score sits
 *  among his other homes, the spread of price per m² it is compared with, the rest of his
 *  shortlist; his marks on it, what he did on it, and, when the judge has judged it again
 *  since he answered, what it said then; and its place, as the figure draws it. */
export interface Extras {
  spread: Spread | null; prices: Peers | null; shortlist: Shortlisted[];
  marks?: Record<string, number>; history?: Did[]; answeredUnder?: { tier: string; score: number } | null;
  /** Same home?: the pair waiting about it, his answers, its ads. */
  same?: HomeSame;
  /** What stands for each thing a tap can set on it, for the forms to name (store.ts STANDS). */
  stood?: Stood;
  /** His answers that count for it, on it and on the ads joined into it (store.ts counted). */
  counted?: Array<{ id: string; thumb: number }>;
  place?: Figure;
  /** The sun over it (lib/sun.ts), on a page that draws it. */
  sun?: Sun | null;
  /** Who is in the hunt, to name them (crew.ts), and whose judge its verdicts are from, as the reader
   *  reads it: "your", or "Mom & Dad’s" (crew.ts whose; worked out here, where the reader is known). */
  crew: Crew;
  whose: string;
  /** The site's address, as the page was asked for: Share's link is the bare /p/<id> on it. */
  origin?: string;
  /** The hunt every part of it names (data-hunt), for someone in two or more hunts. */
  tag?: string;
  /** Why the home is outside its hunt's search, by the run's own rule (inside.ts), from the
   *  reader's side: in words ("above your price, up to € 350.000") and short ("above your price"). Null
   *  inside it. Farther than a place's limit, `far` holds the
   *  line under a verdict from before ("Not in your search since 20 Dec: …, since Lena changed where
   *  School is on the map.") and the sentence where no judge looked ("… You can still answer."). */
  out?: { words: string; short: string; far?: { line: string; sentence: string; said: { line: string; sentence: string } } } | null;
  /** How far the home is from each of its hunt's places: none on a part a reply redraws. */
  distance?: Distance;
  /** For someone in two or more hunts alone: whom the panel answers for (crew.ts forName:
   *  "you", "Mom & Dad"), which every control's name ends with; what each of their hunts holds of the home
   *  (pages/strip.ts); and the sentence a receipt adds for each other hunt that has it: "Still on
   *  Mom & Dad’s shortlist.", "Nothing changed on yours.". Without it no part names a hunt.
   *  `strip`: the home's strip, on a page that opened the home and passed every hunt's marks after
   *  the open (extrasFor's `known.marks`); none on a reply, which redraws the panel's line alone. */
  several?: { forName: string; holds: Holds[]; sides: string[]; strip?: string };
}

/** Share: the street, town and price, and the bare link, which never carries a hint, a
 *  verdict or a name. Hidden until the page's script finds the phone can share or copy (lib/html.ts). */
function shareButton(p: Record<string, unknown>, origin: string): string {
  return `<button type="button" class="link share" aria-label="Share this home" data-share="${esc(shareText(p))}" data-url="${esc(`${origin}/p/${encodeURIComponent(String(p.id))}`)}" hidden>${SHARE_ICON}Share</button>`;
}
const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** The line a link from someone else's hunt adds: the same words whatever it named. */
const ELSEWHERE = '<p class="elsewhere">This link was shared from someone else’s house hunt. You see your own.</p>';

/** The extras of a body drawn without any: a hunt of one's words, and "your judge". */
const BARE: Extras = { spread: null, prices: null, shortlist: [], crew: NOBODY, whose: 'your' };

/** `now` is the time of the request. `same`: what the page already knows for the same-home
 *  read (the pairs that wait, a line an address names), and whether the row on Today is wanted
 *  with it. `url`: the page's address, which the place's figure reads. `drawn`: the page
 *  draws the home's place, so its figure is read; the parts a background save redraws do not
 *  hold it, and save the call. */
export async function extrasFor(env: Env, who: Who, hunt: string, v: PropertyView | null, now: number,
  known: Parameters<typeof homeSame>[3] & { crew?: Crew; holds?: Promise<Holds[]> | null; marks?: Promise<Map<string, Marks>>; crews?: Promise<Map<string, Crew>> | null } = {},
  url?: URL, drawn = true): Promise<Extras> {
  if (!v) return BARE;
  const p = v.property;
  const id = String(p.id);
  const score = v.verdict ? Number(v.verdict.score) : null;
  const pc = p.postcode === null || p.postcode === undefined ? null : String(p.postcode);
  // The strip, for two or more hunts on a page that opened the home: every hunt's crew, asked with the
  // rest, in one statement, which the panel's own crew is taken from (no crewOf of its own).
  const striped = who.hunts.length > 1 && known.marks !== undefined;
  const crewsAsked = striped ? known.crews ?? crewsOf(env, who.hunts.map((m) => m.hunt)) : null;
  // Whether the home is outside its hunt's search, its places' limits included, from
  // the search and places whoIs read; farther than a limit, the place's latest move or new limit is read with the rest.
  const search = searchOf(who, hunt);
  const places = placesOf(who, hunt);
  const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const why = outside({ postcode: pc, price: number(p.price), bedrooms: number(p.bedrooms), type: typeof p.type === 'string' ? p.type : null,
    lat: number(p.lat), lon: number(p.lon) }, search, places);
  const farFrom = why?.kind === 'far' ? places.find((x) => x.name === why.place) : undefined;
  // How far it is from each place, and each place moved since its verdict read it, whose move is read with the rest.
  const lat = number(p.lat), lon = number(p.lon);
  const rows = howFar(places, lat, lon);
  const moves = movedSince(v.verdict, places, rows);
  const [spread, prices, shortlist, { marks, stood }, history, latest, same, figure, sun, counted, crew, since, holds, crews, everyHunt, changes] = await Promise.all([
    score === null || !Number.isFinite(score) ? null : scoreSpread(env, hunt, id, score),
    priceSpread(env, id, pc, pc ? postcodesOf(pc) : []),
    shortlisted(env, hunt),
    stoodOf(env, hunt, id),
    homeHistory(env, hunt, id),
    latestReaction(env, hunt, id),
    who.person.owner ? homeSame(env, id, now, known) : undefined,   // Same home? is the owner's alone (index.ts)
    drawn ? figureFor(env, hunt, id, url, undefined, places, tagOf(who, hunt)) : undefined,
    drawn ? sunOf(env, id, v.listings) : undefined,
    answersThatCount(env, hunt, id),
    known.crew ?? (crewsAsked ? crewsAsked.then((m) => m.get(hunt) ?? { hunt, name: '', mates: [] }) : crewOf(env, hunt)),   // never kept (crew.ts): read with the rest, in the same call
    farFrom ? placeChanged(env, hunt, farFrom.id) : null,
    // What each of their hunts holds of it, for two or more: the page's own read when it made one.
    who.hunts.length > 1 ? known.holds ?? huntsOfHome(env, who, id) : null,
    crewsAsked,
    striped ? known.marks : null,
    changesAt(env, hunt, [...new Set(moves.map((m) => m.place.movedIn!))]),
  ]);
  const under = latest?.verdict_id && latest.verdict_id !== v.verdict?.id ? await verdictById(env, hunt, latest.verdict_id) : null;
  const where = !prices ? '' : prices.scope === 'postcode' ? `in ${place(pc)}` : prices.scope === 'town' ? `in ${municipalityOf(pc ?? '')}` : 'among all homes seen';
  const said = whose(who, crew);
  return { spread, prices: prices ? { spread: prices, where } : null, shortlist, marks, history, same, stood, counted,
    answeredUnder: under && v.verdict && !under.current ? { tier: under.tier, score: under.score } : null, place: figure, sun, crew, whose: said, origin: url?.origin,
    tag: tagOf(who, hunt), out: why && outsideWords(why, search.scope.postcodes ?? [], { your: said, you: said === 'your' ? 'you' : crew.name }, crew, who.person.id, since, now),
    distance: {
      rows: rows.some((r) => r.km !== null) ? rows : [], near: nearOf(places, rows, lat, lon),
      none: noneWords(places, rows, lat, lon, who.person.owner ? null : crew.mates.find((m) => m.id === OWNER && !m.removed)?.name ?? ''),
      moved: moves.map((m) => movedWords(m, changes.find((c) => Number(c.version) === m.place.movedIn), Number(v.verdict?.at), crew, who.person.id, said))
        .filter((line): line is Said => line !== null),
      odd: oddWords(pc, lat, lon),
    },
    several: holds ? { forName: forName(who, hunt), holds, sides: sidesOf(who, hunt, holds),
      strip: crews && everyHunt ? stripOf(who, id, hunt, holds, crews, everyHunt, now) : undefined } : undefined };
}

/** A receipt's sentence for each other hunt of the reader's that has the home (pages/strip.ts hasIt), in
 *  their order: "Still on Mom & Dad’s shortlist." while it is on that hunt's shortlist (its answer is "Worth a
 *  visit", or it has a step on it), else "Nothing changed on Mom & Dad’s.", or "… on yours." for the reader's own. */
function sidesOf(who: Who, hunt: string, holds: Holds[]): string[] {
  return holds.filter((h) => h.hunt !== hunt && hasIt(h)).map((h) => {
    const yours = isYours(who, h.hunt);
    const theirs = possessive(shortName(who, h.hunt));
    const listed = h.answer?.thumb === 1 || ['watching', 'visiting', 'offer'].includes(h.step ?? '');
    return listed ? `Still on ${yours ? 'your' : theirs} shortlist.` : `Nothing changed on ${yours ? 'yours' : theirs}.`;
  });
}

/** Why a home is outside its hunt's search, in the reader's words (inside.ts). The search's towns, by name, when it
 *  has one to three. Farther than a place's limit, more words too:
 *  the line under a verdict from before, with the place's latest move or new limit when there is one (`since`),
 *  and the sentence where no judge looked. */
function outsideWords(why: Why, postcodes: string[], w: { your: string; you: string }, crew: Crew, me: string,
  since: PlaceChange | null, now: number): NonNullable<Extras['out']> {
  const towns = postcodes.map((code) => townOf(code) ?? code);
  const words = whyWords(why, w, towns);
  const out = { words, short: shortWhy(why, w) };
  if (why.kind !== 'far') return out;
  const by = since ? called(crew, since.by, me) : '';
  const who = by === 'You' ? 'you' : by;
  // As the screen shows its km, and as a screen reader is to say them (saidTwice).
  const both = (words: string) => ({
    line: since
      ? `Not in ${w.your} search since ${sinceDay(since.at, now)}: ${words}, since ${who} changed ${since.kind === 'moved' ? `where ${why.place} is on the map` : `${possessive(why.place)} limit`}.`
      : `Not in ${w.your} search: ${words}.`,
    sentence: `${words.charAt(0).toUpperCase()}${words.slice(1)}. It is not in ${w.your} search, so ${w.your} judge didn’t look at it. You can still answer.`,
  });
  return { ...out, far: { ...both(words), said: both(whyWords(why, w, towns, KM_SAID)) } };
}

/** A place's latest move or new limit, from the hunt's `place_changes` rows (Save writes them): when, by whom, and which. Each row's `what` is parsed alone, in a try: one that isn't a list of
 *  changes says nothing, and nothing of it reaches an error. */
type PlaceChange = { at: number; by: string | null; kind: 'moved' | 'limit' };
async function placeChanged(env: Env, hunt: string, place: string): Promise<PlaceChange | null> {
  const rows = await env.DB.prepare(`SELECT at, by, what FROM place_changes WHERE hunt_id = ? AND instr(what, ?) > 0 ORDER BY version DESC`)
    .bind(hunt, place).all<{ at: number; by: string | null; what: string }>();
  for (const r of rows.results) {
    let what: unknown;
    try {
      what = JSON.parse(String(r.what));
    } catch {
      continue;
    }
    if (!Array.isArray(what)) continue;
    const c = what.find((x): x is { kind: 'moved' | 'limit' } => typeof x === 'object' && x !== null && (x as { place?: unknown }).place === place
      && ((x as { kind?: unknown }).kind === 'moved' || (x as { kind?: unknown }).kind === 'limit'));
    if (c) return { at: Number(r.at), by: r.by === null ? null : String(r.by), kind: c.kind };
  }
  return null;
}

/** How far a home is from each of its hunt's places:
 *  - `rows`, How far's, one a place in the order of importance; none with no places, no location, or beyond 100 km of
 *    both cities' centres, where `none` says which;
 *  - `near`, the line under the price: the first place's km, or of a hunt from before places the nearest station's;
 *  - `moved`, a line for each place moved since the verdict read its km;
 *  - `odd`, the line for a pin more than 20 km from its ad's postcode's town. */
interface Distance { rows: HowFarRow[]; near: { km: number; to: string } | null; none: string | null; moved: Said[]; odd: string | null }
/** Words as the screen shows their km, and as a screen reader is to say them (saidTwice). */
type Said = { shown: string; said: string };

/** The line under the price: the first place's km and name. A hunt from before places keeps the line it had, which names
 *  the nearest of its stations (the place of stations it has added first). */
function nearOf(places: Place[], rows: HowFarRow[], lat: number | null, lon: number | null): Distance['near'] {
  const first = rows[0];
  if (!first || first.km === null || lat === null || lon === null) return null;
  if (!fromBefore(places)) return { km: first.km, to: first.name };
  const stations = byAdded(places)[0]!;
  const { km, nearest } = kmTo(stations, lat, lon);
  return { km, to: pointWords(nearest) ?? stations.name };
}

/** Why How far has no rows: no places yet, with whom to ask (`owner`: the owner's name in the hunt, '' when
 *  they aren't in it, null for the owner, who adds them), no location, or far from every city. Null with rows. */
function noneWords(places: Place[], rows: HowFarRow[], lat: number | null, lon: number | null, owner: string | null): string | null {
  const add = 'the places that matter to you, like the school or a station.';
  if (!places.length) return `No places yet, so no distances.${owner === null ? ` Add ${add}` : owner ? ` Ask ${owner} to add ${add}` : ''}`;
  if (lat === null || lon === null) return 'Its exact place is not known, so no distances.';
  return rows.some((r) => r.km !== null) ? null : 'The home is far from Flanders and Brussels, so no distances.';
}

/** The places whose km, rounded to 0,1, differs from what the verdict read (`verdicts.places`),
 *  that have been moved. A verdict that read no places, or whose list isn't one, has none. */
type Move = { place: Place; was: number; now: number };
function movedSince(verdict: Record<string, unknown> | null, places: Place[], rows: HowFarRow[]): Move[] {
  if (!verdict || typeof verdict.places !== 'string') return [];
  let read: unknown;
  try {
    read = JSON.parse(verdict.places);
  } catch {
    return [];
  }
  if (!Array.isArray(read)) return [];
  return rows.flatMap((r) => {
    const place = places.find((x) => x.id === r.id);
    const then = read.find((x): x is { km: unknown } => typeof x === 'object' && x !== null && (x as { id?: unknown }).id === r.id);
    const was = typeof then?.km === 'number' && Number.isFinite(then.km) ? then.km : null;
    return place?.movedIn !== undefined && was !== null && r.km !== null && Math.round(was * 10) !== Math.round(r.km * 10)
      ? [{ place, was, now: r.km }] : [];
  });
}

/** The `place_changes` rows of those moves, by key: (the hunt, each place's `movedIn`). None asked, no call. */
type ChangeRow = { version: number; at: number; by: string | null; what: string };
async function changesAt(env: Env, hunt: string, versions: number[]): Promise<ChangeRow[]> {
  if (!versions.length) return [];
  const rows = await env.DB.prepare(`SELECT version, at, by, what FROM place_changes WHERE hunt_id = ?1 AND version IN (SELECT value FROM json_each(?2))`)
    .bind(hunt, JSON.stringify(versions)).all<ChangeRow>();
  return rows.results;
}

/** A moved place's line: "Lena changed where School is on the map, on 20 Nov. Your judge read 1,8 km; it is now
 *  2,1 km." From the move's row, made after the verdict, whose `what` is parsed in a try and names the move: any other
 *  row, or none, says nothing. */
function movedWords(m: Move, row: ChangeRow | undefined, verdictAt: number, crew: Crew, me: string, whose: string): Said | null {
  if (!row || !(Number(row.at) > verdictAt)) return null;
  let what: unknown;
  try {
    what = JSON.parse(String(row.what));
  } catch {
    return null;
  }
  if (!Array.isArray(what) || !what.some((c) => typeof c === 'object' && c !== null && (c as { kind?: unknown }).kind === 'moved' && (c as { place?: unknown }).place === m.place.id)) return null;
  const who = called(crew, row.by === null ? null : String(row.by), me);
  const line = (km: (k: number) => string) =>
    `${who} changed where ${m.place.name} is on the map, on ${dayMonth(Number(row.at))}. ${whose.charAt(0).toUpperCase()}${whose.slice(1)} judge read ${km(m.was)}; it is now ${km(m.now)}.`;
  return { shown: line(kmWords), said: line((k) => spoken(k, 'km')) };
}

/** The line for a pin that may be wrong: the ad's postcode is a town the site knows (map/towns.ts) and its pin is more than 20 km from that
 *  town's point, by the judges' km. */
function oddWords(pc: string | null, lat: number | null, lon: number | null): string | null {
  const town = pc ? TOWN_AT[pc] : undefined;
  if (!town || lat === null || lon === null) return null;
  const { km } = kmTo({ id: '', name: '', limitKm: null, added: 0, points: [{ name: null, lat: town.at[0], lon: town.at[1] }] }, lat, lon);
  return km > 20 ? `The ad says ${place(pc)}, but puts the home ${kmWords(km)} from there: its location may be wrong.` : null;
}

/** The line under the price: "1,8 km from School, in a straight line.", its km in bold, said "1.8 km" in one
 *  stop (saidTwice). A pin far from its ad's postcode says so there instead, before any answer: a km from a pin that may be wrong is no line to lead with. */
function nearLine(d: Distance | undefined): string {
  if (d?.odd) return `<p class="odd">${esc(d.odd)}</p>`;
  const near = d?.near;
  if (!near) return '';
  if (near.km < 0.05) return `<p class="near">${esc(`At ${near.to}.`)}</p>`;
  const rest = ` from ${near.to}, in a straight line.`;
  return `<p class="near">${saidTwice(`${kmWords(near.km)}${rest}`, `${spoken(near.km, 'km')}${rest}`, `<b>${esc(kmWords(near.km))}</b>${esc(rest)}`)}</p>`;
}

/** "How far, in a straight line", under the verdict, above The numbers: a row a place, its
 *  number, name and km, and under the name the nearest location's name for a place of several, then its limit. A row
 *  is one stop, said as "1st, School, 1.8 km, within its 3 km.", a sentence hidden from sight; each part
 *  on screen is a cell of the row's grid, hidden from a screen reader (an aria-label on a list item isn't read
 *  reliably). The list is a list to Safari, which drops one drawn without its markers. */
function howFarPart(v: PropertyView, d: Distance | undefined): string {
  if (!d) return '';
  const id = esc(v.property.id);
  const row = (r: HowFarRow) => {
    const limit = (w: (k: number) => string) =>
      r.limitKm === null ? 'no limit' : r.past ? `farther than its ${w(r.limitKm)} limit` : `within its ${w(r.limitKm)}`;
    const under = (w: (k: number) => string) => (r.nearest ? `${r.nearest}${r.limitKm === null ? ';' : ','} ${limit(w)}` : limit(w));
    const km = r.km!;
    const said = `${ordinal(r.n)}, ${r.name}, ${spoken(km, 'km', tenthsBy(km, r.limitKm))}, ${under((k) => spoken(k, 'km'))}.`;
    return `<li${r.past ? ' class="far"' : ''}><span class="no" aria-hidden="true">${r.n}</span><span class="nm" aria-hidden="true">${esc(r.name)}</span><span class="k" aria-hidden="true">${
      esc(kmBeside(km, r.limitKm))}</span><span class="lw" aria-hidden="true">${esc(under(limitWords))}</span><span class="vh">${esc(said)}</span></li>`;
  };
  return `<section class="hf" aria-labelledby="hf-${id}"><h2 id="hf-${id}">How far, in a straight line</h2>${
    d.rows.length ? `<ol role="list">${d.rows.map(row).join('')}</ol><p class="cap">By road it is farther.</p>` : `<p class="soft">${esc(d.none ?? '')}</p>`}</section>`;
}

// The judges' reasons. The red flags sit with their sentence, above his answers: he reads what to
// watch out for before he says what he thinks. What he gives up and what to ask the agent come
// under the answers, each under its heading, above the rows he teaches with.
const REASONS_OF: Array<['m' | 'q', string, string, 'tradeoffs' | 'unknowns']> = [
  ['m', '−', 'You give up', 'tradeoffs'], ['q', '?', 'Ask the agent', 'unknowns'],
];
export const tagList = (kind: string, sign: string, list: string[]) => `<ul class="tags">${list.map((t) => `<li class="tag ${kind}"><i aria-hidden="true">${sign}</i>${esc(t)}</li>`).join('')}</ul>`;
/** The red flags, under the judges' sentence. Their heading is for a screen reader: on screen the
 *  red and the "!" say it, as the sentence above them does. */
function flags(v: PropertyView): string {
  const list = v.verdict ? parseList(v.verdict.red_flags) : [];
  return list.length ? `<h3 class="vh">Watch out</h3>${tagList('r', '!', list)}` : '';
}
function reasons(v: PropertyView): string {
  const verdict = v.verdict;
  if (!verdict) return '';
  const groups = REASONS_OF.map(([kind, sign, head, field]) => [kind, sign, head, parseList(verdict[field])] as const).filter(([, , , list]) => list.length);
  return groups.length ? `<div class="reasons">${groups.map(([kind, sign, head, list]) => `<h3>${head}</h3>${tagList(kind, sign, list)}`).join('')}</div>` : '';
}

/** What the page tells of the things to check: those of the verdict that stands, of a home worth going to look at. */
const checksFor = (v: PropertyView): Check[] => (v.verdict && Number(v.verdict.score) >= CHECKS_FROM ? checksOf(v.verdict.raw) : []);

/** The things to check, after what to ask: each what it is, what to ask or to look at, and where it is to be seen: the ad's own words, or the photo,
 *  which opens in the viewer. Nothing where there is none. */
function thingsToCheck(v: PropertyView): string {
  const some = checksFor(v);
  if (!some.length) return '';
  const { urls, more } = galleryOf(v), all = urls.length ? [...urls, ...more] : [];
  const site = (key: string | null) => {
    const ad = v.listings.find((l) => l.key === key);
    return ad ? `${SOURCE_LABEL[ad.source] ?? ad.source}${ad.gone ? ', an ad since taken off' : ''}` : 'An ad of this home';
  };
  const one = (c: Check) => {
    const words = c.where.flatMap((w) => ('words' in w ? [`<p class="ev">“${esc(w.words)}” <span>${esc(site(w.listing))}</span></p>`] : []));
    const pics = c.where.flatMap((w) => {
      if (!('url' in w)) return [];
      const i = all.indexOf(w.url), name = i < urls.length ? `Photo ${i + 1}` : 'Photo in another ad';
      return i < 0 ? ['<span class="lost">A photo that the ad no longer shows</span>'] : [`<a href="#ph-${i + 1}" aria-label="${name}, full screen">${photo(w.url)}<span>${name}</span></a>`];
    });
    return `<li><p class="rk">${esc(c.remark)}</p><p>${esc(c.check)}</p>${words.join('')}${pics.length ? `<div class="pics">${pics.join('')}</div>` : ''}</li>`;
  };
  return `<div class="reasons"><h3>Things to check</h3><ul class="chk">${some.map(one).join('')}</ul></div>`;
}

/** The same two answers in a compact bar, for when the inline ones are out of view: above the tab
 *  bar on a phone, at the foot of the home on a desktop. Hidden until the page's script shows it
 *  (lib/html.ts BAR), which also keeps it saying what the inline answers say: a tap on it is a tap
 *  on them, so there is one form and one state. Without script it never shows. */
function answerBar(v: PropertyView, now: number, opts: BodyOptions): string {
  const thumb = opts.latest?.thumb ?? null;
  const by = byLine(now, opts) ? byId(v) : null;
  const button = (n: number, words: string) => `<button type="button" data-v="${n}" aria-pressed="${thumb === n}"${thumb === n ? ' class="on"' : ''}${
    thumb === n && by ? ` aria-describedby="${esc(by)}"` : ''}${aria(named(words, opts))}>${esc(words)}</button>`;
  const two = `<div class="ans">${button(-1, thumbWord(-1, crewIn(opts)))}${button(1, 'Worth a visit')}</div>`;
  if (forOf(opts) === undefined) return `<div class="ansbar" role="group" aria-label="Your answer" hidden>${two}</div>`;
  // For two or more hunts: whose, in words its group and its buttons say already; and the one button
  // the bar becomes at its first stage (lib/html.ts BAR), which takes focus to the inline answers.
  const whom = `For ${forOf(opts)}`;
  return `<div class="ansbar" role="group" aria-label="${esc(`Your answer, for ${forOf(opts)}`)}" hidden><p class="bfor" aria-hidden="true">${esc(whom)}</p>${
    `<button type="button" class="one" data-one>${esc(`Answer for ${forOf(opts)}`)}</button>`}${two}</div>`;
}

/** A redrawn part's identity: its kind and its home, in its id and in data-home, so a reply can
 *  only ever take the place of that home's part (and, after a merge, data-was: the home whose
 *  page it answers); and, for someone in two or more hunts, its hunt (data-hunt). */
function partOf(kind: string, v: PropertyView, opts: BodyOptions): string {
  const home = esc(v.property.id);
  return `id="${kind}-${home}" data-part data-home="${home}"${opts.was ? ` data-was="${esc(opts.was)}"` : ''}${huntAttr(opts.extras?.tag)}`;
}

// The parts of the page a post on it changes, each drawn by one function for the page and for
// the background save alike. Each carries its id and data-part: the page's script swaps the
// element of that id for the one the server sends.

/** The panel: the verdict, its word and score, the judges' sentence (what the push said) and the
 *  red flags; then the whole act of answering it: the answer, how far he got, the status line;
 *  where the score ranks among his other homes, in words; the rest of the judges' reasons, his
 *  marks on the eight sides beside the judge's rows, and his notes for the judge. He answers under the
 *  sentence, and decides before he teaches. */
function verdictPart(v: PropertyView, now: number, opts: BodyOptions): string {
  const verdict = v.verdict;
  const tier = verdict ? String(verdict.tier) : 'none';
  const extras = opts.extras ?? BARE;
  const rank = verdict && extras.spread ? spreadWords(extras.spread, extras.whose) : '';
  // Whose judge, every hunt: "from your judge", or a helper's "from Mom & Dad’s judge"; and,
  // under the judges' sentence on every home, what that judge reads homes against (its Guidance).
  // It opens on the panel's hunt.
  const guide = `<a class="gd" href="/guidance${extras.tag ? `?c=${esc(extras.tag)}` : ''}">${esc(`What ${extras.whose} judge looks for`)}${CHEVRON_RIGHT}</a>`;
  // Outside its hunt's search: a home its judge will not look at says why, where the verdict
  // line would be; a verdict from before the search changed stands, with one line under it.
  const out = extras.out ?? null;
  // For two or more hunts the panel starts with whose it is, a sticky h2 that labels it, and who answers there.
  // Only the h2 sticks (lib/style.ts), so nothing is cloned and nothing heard twice.
  const id = esc(v.property.id);
  const head = forOf(opts) === undefined ? '' : `<h2 class="for" id="for-${id}" tabindex="-1">${esc(`For ${forOf(opts)}`)}</h2><p class="crew">${esc(withWhom(extras.crew, opts.me))}</p>`;
  // Farther than a place's limit: under a verdict from before, the reader's own
  // "Worth a visit" first, then why it left and when, then what the judge said; with none, that no judge looked.
  const latest = opts.latest ?? null;
  const stays = latest && latest.thumb === 1 && latest.person === opts.me ? `<p class="stays">${esc(`Your answer stays: ${thumbWord(1, extras.crew)}.`)}</p>` : '';
  // A place moved since the verdict read its km, under the judges' sentence; the reader's answer stays.
  const lines = extras.distance?.moved ?? [];
  const answered = latest !== null && latest.person === opts.me && (latest.thumb === 1 || latest.thumb === -1);
  const keeps = answered ? ['Your answer stays.'] : [];
  const moved = lines.length ? `<p class="moved">${saidTwice([...lines.map((l) => l.shown), ...keeps].join(' '), [...lines.map((l) => l.said), ...keeps].join(' '))}</p>` : '';
  return `<section class="v" ${partOf('decide', v, opts)} ${head ? `aria-labelledby="for-${id}"` : 'aria-label="Your answer"'} tabindex="-1">${head}${verdict && out?.far
    ? `${stays}<p class="whyout">${saidTwice(out.far.line, out.far.said.line)}</p><p class="before">${
      esc(`Before, ${extras.whose} judge said ${TIER_LABEL[tier] ?? tier}, ${verdict.score} of 100, on ${dayMonth(Number(verdict.at))}.`)}</p>${guide}`
    : !verdict && out?.far ? `<p class="tierline"><span class="t none">${esc(`Not in ${extras.whose} search`)}</span></p><p class="say soft">${saidTwice(out.far.sentence, out.far.said.sentence)}</p>${guide}`
    : verdict
    ? `<p class="tierline"><span class="t ${esc(tier)}">${label(TIER_LABEL, tier)}</span><span>${esc(`${verdict.score} of 100 from ${extras.whose} judge`)}, ${when(Number(verdict.at), now)}</span></p>${
      out ? `<p class="out">${esc(`Not in ${extras.whose} search: ${out.words}.`)}</p>` : ''}
${has(verdict.why) ? `<p class="say">${esc(verdict.why)}</p>` : ''}${moved}${guide}${flags(v)}`
    : out ? `<p class="tierline"><span class="t none">Not judged</span><span>${esc(`Not in ${extras.whose} search`)}</span></p><p class="say soft">${
      esc(`This home is ${out.words}, so it isn’t on ${extras.whose} list and ${extras.whose} judge hasn’t looked at it. Your answer counts all the same.`)}</p>${guide}`
    : `<p class="tierline"><span class="t none">Not judged yet</span></p><p class="say soft">The judge has not seen it. Your answer counts all the same.</p>${guide}`}
${answer(v, now, opts)}${then(v, opts)}${statusLine(v, now, opts)}${rank ? `<p class="cap rank">${esc(rank)}</p>` : ''}${reasons(v)}${thingsToCheck(v)}${marksBlock(v, opts)}${notesBlock(v, now, opts)}</section>`;
}

/** Side by side: from a home on his shortlist, to each other one. */
function comparePart(v: PropertyView, opts: BodyOptions): string {
  const p = v.property;
  const extras = opts.extras ?? BARE;
  const mine = typeof p.user_status === 'string' && ['watching', 'visiting', 'offer'].includes(p.user_status);
  const rest = mine ? extras.shortlist.filter((s) => s.id !== p.id).slice(0, 3) : [];
  return `<div ${partOf('compare', v, opts)}>${rest.length ? `<p class="cmp">${rest.map((s) =>
    `<a class="btn line" href="/compare?a=${encodeURIComponent(String(p.id))}&amp;b=${encodeURIComponent(s.id)}${extras.tag ? `&amp;c=${esc(extras.tag)}` : ''}">Side by side with ${esc(streetLine(s) || place(s.postcode) || 'another home')}</a>`).join('')}</p>` : ''}</div>`;
}

/** One thing someone in the hunt did on a home, as a line in its History, starting with who did it:
 *  "You", or their name; null for what another line says. */
function didLine(d: Did, all: Did[], v: PropertyView, crew: Crew, me: string): string | null {
  const x = d.data;
  const who = called(crew, d.person ?? null, me);
  const mine = who === 'You';
  const no = shared(crew) ? 'not for us' : 'not for me';
  switch (d.kind) {
    case 'unnote': {      // the note stays a row; here it is named by how it began
      const body = (v.notes.find((n) => n.at === x.note_at)?.body ?? '').replace(/\s+/g, ' ').trim();
      return body ? `${who}: removed the note “${body.length > 48 ? `${body.slice(0, 46).trimEnd()}…` : body}”` : `${who}: removed a note`;
    }
    case 'react': {
      const reason = typeof x.reason === 'string' && REASON_LABEL[x.reason] ? `, ${REASON_LABEL[x.reason]!.toLowerCase()}` : '';
      const because = typeof x.because === 'string' && x.because ? `, ${x.because}` : '';
      return `${who}: ${x.thumb === 1 ? 'worth a visit' : no}${reason}${because}`;
    }
    case 'undo': {   // an answer in place of the other one takes it back in the same tap: the new answer says it
      if (all.some((o) => o.kind === 'react' && o.at === d.at)) return null;
      // Someone else's answer, taken back or given back: whose, from the reader's side.
      const whoseAnswer = typeof x.over === 'string' ? (x.over === me ? 'your' : possessive(called(crew, x.over, me))) : null;
      if (x.how === 'give-back') return `${who}: gave ${whoseAnswer ?? 'the'} answer back`;
      if (x.how === 'take-back' && whoseAnswer) return `${who}: took back ${whoseAnswer} answer`;
      if (x.how !== 'undo') return `${who}: took ${mine ? 'your' : 'their'} answer back`;
      // An Undo takes back the tap: the answer it replaced, if any, stands again.
      const back = all.find((o) => o.kind === 'react' && o.at === x.restores);
      return back ? `${who}: undid it, back to ${back.data.thumb === 1 ? 'worth a visit' : no}` : `${who}: undid it`;
    }
    case 'reason':
      return typeof x.reason === 'string' && REASON_LABEL[x.reason] ? `${who}: the main reason, ${REASON_LABEL[x.reason]!.toLowerCase()}` : null;
    case 'status': {
      if (x.cause !== 'chosen') return null;   // it followed from an answer, which has its own line
      if (x.to === 'visiting') return x.from === 'offer' ? `${who}: offer taken back` : `${who}: visiting`;
      if (x.to === 'offer') return `${who}: offer made`;
      if (x.to === 'watching') return x.from === 'visiting' || x.from === 'offer' ? `${who}: visit taken back` : null;
      return null;
    }
    case 'note':   // only what was written on an ad joined to this home reaches the History: the notes on the home itself are in its panel
      return typeof x.body === 'string' && x.body ? `${who} wrote: ${x.body}` : null;
    case 'mark': {
      const side = (MARK_LABEL[String(x.category)] ?? String(x.category)).toLowerCase();
      return x.value === 1 ? `${who}: ${side} +` : x.value === -1 ? `${who}: ${side} −` : `${who}: ${side}, mark taken back`;
    }
    default: return null;
  }
}

/** A rewritten ad in the History: which ad it was, and the sentences that went and came where its earlier words were kept (store.ts).
 *  What it was changed to is what its next rewrite kept, else what the ad says now. */
function rewritten(e: EventRow, v: PropertyView): { html: string; more?: string } {
  const ad = v.listings.find((l) => l.key === e.listing_key);
  if (!ad) return { html: change(e, false) };
  const next = v.events.filter((x) => x.kind === 'description' && x.listing_key === e.listing_key && x.at > e.at).sort((a, b) => a.at - b.at)[0];
  const now = next ? next.old : String(ad.data.description ?? '');
  const { went, came } = e.old !== null && now !== null ? rewrite(e.old, now) : { went: [], came: [] };
  const part = (name: string, its: string[]) => (its.length ? `<p><b>${name}</b>\n${its.map(esc).join('\n')}</p>` : '');
  return { html: `${change(e, false)} in the ad on ${outLink(ad.url, SOURCE_LABEL[ad.source] ?? ad.source)}${ad.gone ? ' that is gone' : ''}`,
    ...(went.length || came.length ? { more: `<details class="desc"><summary>What changed</summary>${part('Before', went)}${part('After', came)}</details>` } : {}) };
}

/** The History: what happened to the home and what its hunt's people did on it, newest first. */
function historyPart(v: PropertyView, now: number, opts: BodyOptions): string {
  // A note that is in the panel already (moved there by a merge made before notes stayed where he wrote them) is not said twice.
  const did = (opts.extras?.history ?? []).filter((d) => !(d.kind === 'note' && v.notes.some((n) => n.at === d.at && n.body === d.data.body)));
  const lines: Array<{ at: number; html: string; more?: string }> = [
    ...v.events.map((e, i) => ({ at: e.at, ...(e.kind === 'description' && e.new === null ? rewritten(e, v) : { html: change(e, i < v.events.length - 1) }) })),   // newest first: the last is the home's first
    ...did.map((d) => ({ at: d.at, words: underAd(didLine(d, did, v, crewIn(opts), opts.me), d.property_id, opts.extras?.same) })).filter((d) => d.words !== null).map((d) => ({ at: d.at, html: esc(d.words) })),
  ].sort((a, b) => b.at - a.at);
  return `<div ${partOf('history', v, opts)}>${lines.length ? `<h2>History</h2><ul>${lines.map((l) => `<li>${l.html} <span class="faint">${when(l.at, now)}</span>${l.more ?? ''}</li>`).join('')}</ul>` : ''}</div>`;
}

/** The page body. */
export function propertyBody(v: PropertyView, now: number, opts: BodyOptions): string {
  const p = v.property;
  const extras = opts.extras ?? BARE;
  const gallery = galleryOf(v);
  const pics = photos(gallery, opts.lead ?? false, extras.sun?.standing.rooms.some((r) => r.photos.length) ? roomsHref(String(p.id), extras.tag) : null);
  const mailOnly = v.listings.length > 0 && v.listings.every((l) => l.data.detail === 'mail');
  const mailedBy = mailOnly ? SOURCE_LABEL[v.listings[0]!.source] ?? v.listings[0]!.source : '';
  const described = v.listings.find((l) => typeof l.data.description === 'string' && l.data.description);
  const old = [gallery.gone ? 'photos' : '', described?.gone ? 'description' : ''].filter(Boolean);
  const ofGone = old.length ? `<p class="note-mail">The ${old.join(' and the ')} ${old[0] === 'photos' ? 'are' : 'is'} from an ad that is gone.</p>` : '';

  // The price and, after a drop or a rise that brought the home to it, what it was: one ad's own change is not the home's (store.ts ASIDE).
  const lastPrice = v.events.find((e) => e.kind === 'price' && e.old !== null && !e.aside);
  const was = lastPrice && Number(lastPrice.new) === Number(p.price) && Number(lastPrice.old) > 0 && Number(lastPrice.old) !== Number(p.price) ? `<span class="was">was ${esc(euro(paidAt(p, Number(lastPrice.old))))}</span>` : '';

  const kwhRaw = Number(stated(v, 'epc_kwh'));
  const kwh = Number.isFinite(kwhRaw) && kwhRaw > 0 ? Math.round(kwhRaw) : null;
  // Where the ads disagree on the label, the one that goes with this energy use: the two may come from two ads.
  const epc = v.counted && has(v.counted.home.epc_label) && typeof v.counted.home.epc_label === 'string' ? v.counted.home.epc_label
    : labelFor(onSite(v.listings.filter((l) => has(l.data.epc_label))).map((l) => l.data.epc_label), kwh, p.postcode);
  const flood = stated(v, 'flood_zone');
  const beds = (v.counted && stated(v, 'bedrooms')) ?? p.bedrooms ?? stated(v, 'bedrooms');
  const living = (v.counted && stated(v, 'living_m2')) ?? p.living_m2 ?? stated(v, 'living_m2');
  const plot = p.plot_m2 ?? stated(v, 'plot_m2');
  const rows: Array<[string, string]> = [
    ['Bedrooms', has(beds) ? esc(beds) : ''],
    ['Living area', has(living) ? `${esc(living)} m²` : ''],
    ['Plot', has(plot) ? `${esc(plot)} m²` : ''],
    ['Garage and parking', esc(parkingLine(factOf(v.verdict?.raw), v.listings, placeIn(p)))],
  ];
  if (has(flood)) rows.push(['Flood risk', flood === 'NON_FLOOD_ZONE' ? 'Not in a flood zone' : label({}, String(flood).toLowerCase())]);
  if (has(stated(v, 'build_year'))) rows.push(['Built', esc(stated(v, 'build_year'))]);
  if (has(stated(v, 'condition'))) rows.push(['Condition', label({}, String(stated(v, 'condition')).toLowerCase())]);
  const facts = `<dl>${rows.map(([k, val]) => `<div><dt>${k}</dt><dd${val ? '' : ' class="faint"'}>${val || 'Not stated'}</dd></div>`).join('')}</dl>`;

  // The judge sees the price before VAT.
  const vat = vatOf(p.extras)?.price, told = sentencesOf(v.counted).map((s) => (vat ? s.replace(/^(Price: € [\d.]+) to pay\./, '$1 before VAT.') : s));
  const guide = textPrice(v.counted), split = splitWords(p, true);

  // The numbers, drawn. First the score among his other homes: the panel says it in words, this
  // draws it, against what it is set.
  const nums: string[] = [];
  const instrument = (title: string, value: string, svg: string) => `<div class="inst"><p class="l"><span>${title}</span><b>${value}</b></p>${svg}</div>`;
  const verdict = v.verdict;
  if (verdict && extras.spread) {
    const n = extras.spread.n;
    nums.push(instrument('Score', `${esc(verdict.score)} of 100`, `${scoreLine(Number(verdict.score), extras.spread, String(verdict.tier))}${
      n ? `<p class="cap">${esc(`Against your ${count(n)} other home${n === 1 ? '' : 's'}`)}</p>` : ''}`));
  }
  const letter = epcLetter(epc);
  // What is shown says what is spoken: with no label, a known energy use is written out too.
  nums.push(instrument('Energy', letter ? `${letter}${kwh !== null ? `, ${kwh} kWh/m²` : ''}` : kwh !== null ? `${kwh} kWh/m², no label on file` : '<span class="faint">No EPC on file</span>',
    epcScale(letter, kwh)));
  const priceNum = Number(p.price), livingNum = Number(living);
  const plausible = (n: number, top: number) => Number.isFinite(n) && n > 0 && n < top;
  const peers = plausible(priceNum, 1e8) && plausible(livingNum, 1e4) ? extras.prices : null;
  if (peers) {
    const value = priceNum / livingNum;
    const n = peers.spread.n;
    nums.push(instrument('Price per m²', esc(euro(value)), `${ppm2Strip(value, peers)}<p class="cap">${esc(`Against ${n} home${n === 1 ? '' : 's'} ${peers.where}`)}</p>`));
  }
  // The asking price over time, per portal: each listing's events are its own series. One
  // portal: its line. Two or more: each portal's own changes in words, never one chained line,
  // which would compare one portal's price with another's as if it had changed.
  const price = (raw: string | null) => { const n = Number(raw); return raw !== null && raw !== '' && plausible(n, 1e8) ? n : null; };
  const changes = v.events.filter((e) => e.kind === 'price' && price(e.old) !== null && price(e.new) !== null).sort((a, b) => a.at - b.at);
  const keys = [...new Set(changes.map((e) => e.listing_key))];
  if (keys.length === 1) {
    // It is what that one ad asked, since it was first seen. Beside other ads the title says whose: an ad that is gone is told
    // of the past, and not at all while the same site has another ad of the home, which asks something else today.
    const ad = v.listings.find((l) => l.key === keys[0]), many = v.listings.length > 1;
    const same = ad ? v.listings.filter((l) => l !== ad && l.source === ad.source && !l.gone).length : 0;
    const site = ad ? esc(SOURCE_LABEL[ad.source] ?? ad.source) : '';
    const past = Boolean(ad?.gone);
    const title = !ad || !many ? (past ? 'Last asking price' : 'Asking price') : past ? `Last asking price on ${site}` : same ? `Asking price in one ${site} ad` : `Asking price on ${site}`;
    const history = [{ at: ad && many ? ad.first_seen : Number(p.first_seen), price: price(changes[0]!.old)! }, ...changes.map((e) => ({ at: e.at, price: price(e.new)! }))];
    const line = past && same ? null : priceSteps(history, past);
    const now = ad && many ? history[history.length - 1]!.price : has(p.price) && plausible(priceNum, 1e8) ? priceNum : null;
    if (line) nums.push(instrument(title, now !== null ? esc(euro(now)) : '', line.svg));
  } else if (keys.length > 1) {
    const source = (key: string) => { const l = v.listings.find((x) => x.key === key); return l ? SOURCE_LABEL[l.source] ?? l.source : 'A portal'; };
    const said = changes.map((e) => `${source(e.listing_key)}: ${euro(price(e.old))} to ${euro(price(e.new))} on ${dayMonth(e.at)}.`).join(' ');
    nums.push(instrument('Asking price, per portal', has(p.price) && plausible(priceNum, 1e8) ? esc(euro(priceNum)) : '', `<p class="cap said">${esc(said)}</p>`));
  }
  if (extras.place) nums.push(placeFigure({ ...p, id: String(p.id) } as Parameters<typeof placeFigure>[0], { ...extras.place, back: opts.back ?? extras.place.back }));

  // The way back to the list: the page's script goes back along his trail when it can (lib/html.ts
  // TRAIL); as a plain link, it lands on this home's row there (#r-{id}, pages/list.ts row).
  const backLink = opts.list
    ? `<a class="back" href="${esc(`${opts.list}#r-${p.id}`)}">${CHEVRON_LEFT}${esc(opts.listLabel ?? 'Back')}</a>` : '';
  // Across from it, Share, and Mark as unread (Mark as read while it is unread), as Mail has it. Share
  // sits outside what Mark as unread redraws, which would bring it back hidden.
  const bar = backLink || opts.read
    ? `<div class="hbar">${backLink}${shareButton(p, extras.origin ?? '')}${opts.read ? readBar(String(p.id), opts.read.unread, opts.back ?? `/p/${p.id}`, extras.crew.hunt, extras.tag, extras.several?.forName) : ''}</div>` : '';
  // The facts on one line under the place and the price: the type, the bedrooms, the area, the
  // energy label; the place too when a street names the home.
  const sub = [streetLine(p) ? place(p.postcode) : '', has(p.type) ? String(TYPE_LABEL[String(p.type)] ?? p.type).toLowerCase() : '',
    has(beds) ? `${beds} bedroom${Number(beds) === 1 ? '' : 's'}` : '', has(living) ? `${living} m²` : '', letter ? `EPC ${letter}` : ''].filter(Boolean).join(', ');
  const state = p.status !== 'for_sale' ? ` <span class="state ${esc(p.status)}">${label(STATUS_LABEL, p.status)}</span>` : '';

  // Same home?'s line (a pair to answer, the other ads) follows the decision, with the ads.
  return `${bar}${pics.hero}
<article class="d" data-shows="${esc(p.id)}"${huntAttr(extras.tag)}><div class="b-top"><div class="b-main"><div class="idl"><h1${streetLine(p) ? ' lang="nl"' : ''}>${esc(streetLine(p) || place(p.postcode) || 'Address unknown')}</h1><span class="big">${
    has(p.price) ? esc(euro(payOf(p) ?? (p.price as number))) : 'Price unknown'}${was}${guide !== null && !was && payOf(p) === Number(p.price) ? `<span class="was">${esc(`${euro(guide)} in the text`)}</span>` : ''}${state}</span></div>${split ? `<p class="sub1 pays">${esc(split)}</p>` : ''}${sub ? `<p class="sub1"><span class="sub">${esc(sub)}</span></p>` : ''}${nearLine(extras.distance)}${opts.welcome ?? ''}${opts.elsewhere ? ELSEWHERE : ''}${
  newsLine(opts.read?.news, now, crewIn(opts), opts.me)}${extras.several?.strip ?? ''}
${mailOnly ? `<p class="note-mail">Known from a ${esc(mailedBy)} alert mail: details on ${esc(mailedBy)} only.</p>` : ''}${ofGone}
${verdictPart(v, now, opts)}${sameLine(extras.same, String(p.id))}${adsPart(extras.same, String(p.id), opts.back)}${comparePart(v, opts)}${howFarPart(v, extras.distance)}</div></div>
${sunPart(extras.sun, { me: opts.me ?? '', crew: extras.crew, tag: extras.tag, ad: v.listings.find((l) => !l.gone && /^https:\/\//.test(l.url))?.url ?? null })}<h2>The numbers</h2><div class="nums">${nums.join('')}</div>
<h2>Details</h2>${facts}${told.length ? `<h3>What counts where the ads differ</h3><ul class="told">${told.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
${(extras.same?.ads.length ?? 0) > 1 ? '' : `<h2>Listed on</h2><ul class="src">${v.listings.map((l) =>
    `<li>${outLink(l.url, SOURCE_LABEL[l.source] ?? l.source)}<span>${l.gone ? '<span class="state gone">Gone</span>' : esc(euro(l.price))}</span></li>`).join('')}</ul>`}
${described ? `<details class="desc"><summary>Description</summary><p>${esc(described.data.description)}</p></details>` : ''}
${historyPart(v, now, opts)}
${v.listings.length ? `<p class="cmp"><a class="btn line" href="/p/${encodeURIComponent(String(p.id))}/trail${extras.tag ? `?c=${esc(extras.tag)}` : ''}">How it was worked out</a></p>` : ''}
${answerBar(v, now, opts)}</article>${pics.viewer}`;
}

/** A home's own page. For someone in two or more hunts it is drawn for its panel's hunt: the address's `c` when it names one of theirs, else the hunt that has the home
 *  (pages/strip.ts homeHunt), never by verdict. The view, the read state and every form follow that hunt;
 *  the rail, Today's badge and the switch stay the shown hunt's. `look`: a GET, not a HEAD, which is the
 *  open of it: from a push's own link when that says so (?via=push, push.ts), else on its page. */
export async function renderProperty(env: Env, who: Who, id: string, now: number, url?: URL, look = true): Promise<Response> {
  // What each hunt holds of the home is asked now: with a hint, the panel's hunt is known already, and it
  // goes with the page's reads; without one, it is read first, to choose the panel's hunt (one call more).
  const hint = url ? hintOf(who, url) : null;
  const holds = who.hunts.length > 1 ? huntsOfHome(env, who, id) : null;
  // Every hunt's crew, for the strip and the rail's rows, asked with what each hunt holds.
  const crews = who.hunts.length > 1 ? crewsOf(env, who.hunts.map((m) => m.hunt)) : null;
  const hunt = hint ?? (holds ? homeHunt(who, await holds) : pageHunt(who));
  // The page's own content is the panel's hunt's, the rail the shown hunt's (people.ts Who.page).
  const at: Who = { ...who, page: hunt };
  // Every hunt's marks, their open of the home stored and applied in each (store.ts huntsMarks): the rail
  // takes its count from them, the panel its hunt's.
  const everyHunt = huntsMarks(env, who, now, look ? { id, on: url?.searchParams.get('via') === 'push' ? 'push' : 'page', page: hunt } : undefined);
  const [view, latest, rail, marks] = await Promise.all([propertyView(env, hunt, id), latestReaction(env, hunt, id),
    railState(env, at, now, { marks: everyHunt, crews: crews ?? undefined }), everyHunt.then((m) => m.get(hunt)!), holds]);
  if (!view) return notFound();
  const q = url?.searchParams;
  const extras = await extrasFor(env, who, hunt, view, now, { waiting: rail.waiting, named: q ? { said: q.get('said'), ad: q.get('ad'), t: q.get('t') } : undefined, holds,
    marks: everyHunt, crews }, url);
  const read = { unread: unreadOf(marks, now).some((u) => u.id === id), news: newsOf(marks, id, now) };
  // A `c` that names none of their hunts: their own hunt's page, and one line that says so. Compared with
  // their hunts as they are known here, never looked up (pageHunt never reads it).
  const c = q?.get('c') ?? null;
  const elsewhere = c !== null && !who.hunts.some((m) => m.hunt === c);
  const welcome = welcomeCard(who, extras.crew, `/p/${view.property.id}`);
  return page(streetLine(view.property) || 'A home', propertyBody(view, now, { me: who.person.id, list: '/', listLabel: HOME_LABEL, latest, extras, lead: true, said: q?.get('said') ?? null, want: q?.get('want') ?? null, read, elsewhere, welcome }),
    200, true, { active: 'home', bodyClass: 'solo', rail, huntName: huntName(who, hunt), homes: who.hunts.length > 1 ? homesOf(who, hunt) : undefined });
}

/** Where a post may return to: the screen that teaches it his taste, or a list screen on
 *  this site. A post returns to the panel (#decide-{home}); the taste screen moves on to the next
 *  home after an answer, so it is not given a place to scroll to. */
export function safeBack(raw: string, id: string, at = ''): string {
  if (/^\/taste(\?skip=[A-Za-z0-9_%,-]*)?$/.test(raw)) return raw;
  const place = at ? `#${at}` : '';
  if (/^\/(all)?(\?[A-Za-z0-9_=&%.+-]*)?$/.test(raw)) return raw + place;
  return `/p/${id}${place}`;
}

/** The list a post came from, without the home it had open: Today when it came from no list. */
function listOf(raw: string): string {
  if (safeBack(raw, '') !== raw || raw.startsWith('/taste')) return '/';
  const [path, query = ''] = raw.split('?') as [string, string | undefined];
  const q = new URLSearchParams(query);
  q.delete('p');
  return q.toString() ? `${path}?${q}` : path;
}

/** A tap's id, made on his device: a plain token. */
const TAP = /^[A-Za-z0-9_-]{8,64}$/;

/** The home a home has become, following the matcher's merges (a few steps at most). */
async function finalHome(env: Env, id: string): Promise<string> {
  let at = id;
  for (let i = 0; i < 5; i++) {
    const next = await mergedInto(env, at);
    if (!next) break;
    at = next;
  }
  return at;
}

/** His status on a home, where a row of a list says it ("Watching"): a part of the row, so an
 *  answer saved in place redraws it there, beside the home on a desktop and under it on a phone
 *  when he comes back. Hidden while he has none. */
export function minePart(id: string, status: unknown, was?: string, tag?: string): string {
  const s = status ? String(status) : '';
  return `<span id="mine-${esc(id)}" data-part data-home="${esc(id)}"${was ? ` data-was="${esc(was)}"` : ''}${huntAttr(tag)}${s ? '' : ' hidden'}>${
    s ? `<span class="mine">${label(MINE_LABEL, s)}</span>` : ''}</span>`;
}

/** The answer to a background save: the parts of the home's page the post changed, drawn as
 *  the page draws them, for his page to put in place; and his status on its row, wherever a list shows it. */
async function liveParts(env: Env, who: Who, hunt: string, id: string, back: string, now: number, was?: string, stale: string | false = false): Promise<Response> {
  const [view, latest] = await Promise.all([propertyView(env, hunt, id), latestReaction(env, hunt, id)]);
  if (!view) return notFound();
  // A tap not applied (`stale`: what it wanted, wantOf): the panel says who changed what.
  const opts: BodyOptions = { me: who.person.id, back: back || undefined, latest, extras: await extrasFor(env, who, hunt, view, now, {}, undefined, false), was,
    ...(stale === false ? {} : { said: 'old', want: stale }) };
  // For two or more hunts, the strip's panel line too: its answer is the one this tap changed.
  const line = opts.extras?.several ? stripLine(who, id, hunt, opts.extras.several.holds, opts.extras.crew, was) : '';
  return fragment([verdictPart(view, now, opts), comparePart(view, opts), historyPart(view, now, opts), minePart(id, view.property.user_status, was, opts.extras?.tag), line].join('\n'), stale !== false);
}

/** The answer to his Mark as read or Mark as unread: the dot, the reason and the Mark as unread
 *  of that home wherever the page shows them, and the counts. */
async function readReply(env: Env, who: Who, here: Here, id: string, back: string, now: number): Promise<Response> {
  // Today's badge, counted for the panel's hunt and naming it: a page whose rail counts another leaves it.
  return fragment(readParts(await unreadMarks(env, here, now), now, [{ id, back: back || `/p/${id}` }], here.hunt, tagOf(who, here.hunt),
    { forName: who.hunts.length > 1 ? forName(who, here.hunt) : undefined }));
}

/** The answer to a background save about a home's ads (Not this home, its Undo): the parts
 *  that changes, each named for this home: the line under the address, the ads, the History
 *  (what he did on an ad that left is no longer this home's), and the count in the rail. */
export async function sameReply(env: Env, who: Who, hunt: string, id: string, now: number, back: string, named: NamedLine): Promise<Response> {
  const [view, latest] = await Promise.all([propertyView(env, hunt, id), latestReaction(env, hunt, id)]);
  if (!view) return notFound();
  const kept = back && safeBack(back, id) === back ? back : '';
  const extras = await extrasFor(env, who, hunt, view, now, { named }, undefined, false);
  const opts: BodyOptions = { me: who.person.id, back: kept || undefined, latest, extras };
  // The panel too: which answer stands for the home changes with the ads in it (store.ts counted).
  const line = extras.several ? stripLine(who, id, hunt, extras.several.holds, extras.crew) : '';
  return fragment([sameLine(extras.same, id), verdictPart(view, now, opts), adsPart(extras.same, id, kept), historyPart(view, now, opts), railSame(extras.same?.stack ?? ''), line].join('\n'));
}

/** The parts of a home's page a post on it redraws, as they stand, asked for by his page's script
 *  (x-live) after a tap the site refused: the control he tapped goes back to what the site
 *  holds. Of a home merged away, the parts of the home it became. `back` as a form carries it. */
export async function renderParts(env: Env, who: Who, page: string, url: URL, now: number): Promise<Response> {
  const id = await finalHome(env, page);
  const raw = url.searchParams.get('back') ?? '';
  // The panel's hunt, as its page drew it: its c (the page's script puts it on every fetch: lib/html.ts
  // HINT), else the hunt that has the home; never the cookie's, which another tab may have moved.
  const hunt = hintOf(who, url) ?? await homeHuntOf(env, who, id);
  return liveParts(env, who, hunt, id, raw && safeBack(raw, id) === raw ? raw : '', now, id !== page ? page : undefined);
}

/** Where a plain post that was not applied goes back to: the same place, saying so (`code` of SAID),
 *  and what the tap wanted (`want`, wantOf), for the line to say what to tap again. */
function saying(to: string, code: string, want = ''): string {
  const [path, place] = to.split('#') as [string, string | undefined];
  return `${path}${path.includes('?') ? '&' : '?'}said=${code}${want ? `&want=${encodeURIComponent(want)}` : ''}${place ? `#${place}` : ''}`;
}

/** His posts on a property: an answer (thumb 1 or -1; 0 takes the one he gave back), its Undo,
 *  a mark on one side (mark/{side}), a note and its removal (unnote), a status; and an old
 *  page's reason. Sent by his page's script (header x-live), the answer is the parts it changed;
 *  sent by the plain form, a 303 back to where he was. A post may carry `tap`, the id his device
 *  made for that tap: a tap already kept is not kept again, and is answered as saved.
 *  A tap that sets something (an answer, a mark, a step) names what it replaces: `was`, the
 *  site's time of what stood in his panel, or `after`, the id of his own tap before it on the
 *  same thing when that one had not been answered yet. It is applied only while that is still
 *  what stands. Otherwise nothing is stored, and the answer is the parts as they are, marked
 *  x-stale for his page to say so (a plain post goes back with `said=old`, and the panel says
 *  so there). A post that names nothing replaces nothing that stands.
 *  A tap whose own id is kept is stored, whatever this request found: sent twice at the same
 *  moment, the second send finds the first one's write, and that is not "not applied". And a
 *  tap never lands on a home that was merged away between this request's look and its write:
 *  the write fails (store.ts onHome), and the tap is tried once more on the home it became. */
export async function postProperty(request: Request, env: Env, who: Who, page: string, action: string, now: number): Promise<Response> {
  if (!(await propertyExists(env, page))) return notFound();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  // The hunt its page was drawn for, and only one the person is in: refused, nothing of it is saved.
  const here = await hereOf(env, who, form);
  if ('status' in here) {
    // A tap made by someone else on this device, sent again once another signed in (a device two people share):
    // when it was saved the first time, it says so, in words alone, so nothing of that hunt is drawn for whoever
    // holds the device now. The person check comes first, as for every tap.
    const by = form.get('person');
    const sent = String(form.get('tap') ?? '').trim();
    if (typeof by === 'string' && by !== '' && by !== who.person.id && TAP.test(sent) && (await tapSeen(env, sent))) {
      return text('That change was saved before you signed in again.', here.status);
    }
    return text(here.words, here.status);
  }
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const live = request.headers.get('x-live') === '1';
  const tap = field('tap') || null;
  if (tap !== null && !TAP.test(tap)) return text('tap must be a plain id', 400);
  const [was, after] = [field('was'), field('after')];
  if (was && !/^\d{1,15}$/.test(was)) return text('was must be the time of what stood, or nothing', 400);
  if (after && !TAP.test(after)) return text('after must be the id of a tap', 400);
  const named: Named = after ? { tap: after } : { at: was ? Number(was) : null };
  // The page may be of a home the matcher has since found to be another: the tap goes there.
  // A form says which home its page showed. A post that names another home than its address
  // (or than a home that has become it) is refused whole: a tap is only ever stored on the home
  // the screen called it.
  const drawnFor = field('home');
  const drew = drawnFor || page;      // the home his page showed
  const [first, shown, seen] = await Promise.all([
    finalHome(env, page), drawnFor && drawnFor !== page ? finalHome(env, drawnFor) : page, tap ? tapSeen(env, tap) : false,
  ]);
  let id = first;
  if (shown !== page && shown !== id) return text('this form was drawn for another home', 409);
  const raw = field('back');
  const kept = raw && safeBack(raw, id) === raw ? raw : '';   // the list or calibrate screen he is on, for the redrawn forms
  const screen = (home: string) => safeBack(raw, home).split(/[?#]/)[0]!;   // where he was: the list, or this home's own page

  // What the post asks for, checked; then done on a home, unless this very tap was kept before.
  // `save` answers false when it wrote nothing there: what the tap named no longer stands, or the
  // home was merged away meanwhile. `quiet`: nothing written is then nothing to say.
  let save: (home: string) => Promise<boolean>;
  let quiet = false;
  let asked: string | null = null;   // the home whose lit answer, someone else's, the tap would have taken back: it asks
  const opts = { tap };
  const side = /^mark\/([a-z]+)$/.exec(action)?.[1];
  if (action === 'react') {
    const thumb = field('thumb');
    if (thumb !== '1' && thumb !== '-1' && thumb !== '0') return text('thumb must be 1, -1, or 0 to take the answer back', 400);
    const reason = field('reason');
    if (reason && !REASONS.includes(reason)) return text('unknown reason', 400);
    save = thumb === '0'
      ? async (home) => {
        // Someone else's answer is taken back only by the question's "Take back" (`over`): else it asks.
        const took = await takeBack(env, here, home, now, screen(home), { ...opts, named, over: field('over') || undefined });
        if (took === 'ask') asked = home;
        return took === true;
      }
      : (home) => addReaction(env, here, home, thumb === '1' ? 1 : -1, field('because').slice(0, 500) || null, field('verdict_id') || null, now, reason || null, screen(home),
        { ...opts, shortlist: true, named });
  } else if (side !== undefined) {
    if (!MARKS.includes(side)) return notFound();
    const value = field('value');
    if (value !== '1' && value !== '-1' && value !== '0') return text('value must be 1, -1, or 0', 400);
    save = (home) => setMark(env, here, home, side, Number(value) as 1 | -1 | 0, now, screen(home), { ...opts, verdict: field('verdict_id') || null, named });
  } else if (action === 'undo') {
    const at = field('at');
    if (!/^\d{1,15}$/.test(at)) return text('at must be the time of the reaction to undo', 400);
    // The answer it names is taken back. Gone already, there is nothing to say; another answer
    // standing in its place is left alone, and his page says this Undo was not applied. So too
    // on the home his page's ad was joined to: the answer it names stays on that ad (History).
    save = async (home) => ['undone', 'nothing'].includes(await undoNamed(env, here, home, Number(at), now, screen(home), opts, home === drew));
  } else if (action === 'giveback') {
    const at = field('at');
    if (!/^\d{1,15}$/.test(at)) return text('at must be the time of the answer to give back', 400);
    // The Undo beside a take-back of someone else's answer gives it back as theirs. On the
    // home its page's ad was joined to, that answer stays on the ad: nothing is given back.
    save = async (home) => home === drew && giveBack(env, here, home, Number(at), now, screen(home), opts);
  } else if (action === 'reason') {
    const reason = field('reason');
    if (!REASONS.includes(reason)) return text('unknown reason', 400);
    // A reason explains the answer his page showed. On the home that page's ad was joined to, that
    // answer stays on the ad (History): the home's latest answer is another, and is left alone.
    save = async (home) => home === drew && setLatestReason(env, here, home, reason, now, screen(home), opts);
  } else if (action === 'note') {
    // As he typed it: nothing trimmed or cut; a browser's CR LF is his line break.
    const body = String(form.get('body') ?? '').replace(/\r\n/g, '\n');
    if (!body.trim()) return text('a note needs text', 400);
    if (body.length > 2000) return text('a note is at most 2000 characters', 400);
    save = (home) => addNote(env, here, home, body, now, screen(home), opts);
  } else if (action === 'unnote') {
    const at = field('note_at');
    if (!/^\d{1,15}$/.test(at)) return text('note_at must be the time of the note to remove', 400);
    quiet = true;      // removed already, or no note of this home: nothing happens, and there is nothing to say
    save = (home) => removeNote(env, here, home, Number(at), now, screen(home), opts);
  } else if (action === 'status') {
    const status = field('user_status');
    if (status !== '' && !USER_STATUS.includes(status)) return text('unknown status', 400);
    save = (home) => setUserStatus(env, here, home, status || null, now, 'chosen', screen(home), { ...opts, named });
  } else if (action === 'read') {
    // Mark as read, Mark as unread: his page's top, or a swipe on its row (lib/html.ts SWIPE).
    const to = field('to');
    if (to !== 'read' && to !== 'unread') return text('to must be read or unread', 400);
    save = (home) => markHome(env, here, home, to, now, screen(home), opts);
  } else {
    return notFound();
  }
  let stored = true;
  if (!seen) {
    // The same tap, sent again while the first was still on its way, may have landed meanwhile.
    const landed = async () => tap !== null && (await tapSeen(env, tap));
    try {
      stored = await save(id);
      if (!stored) {
        const [there, became] = await Promise.all([landed(), finalHome(env, id)]);
        stored = there;
        if (!stored && became !== id) {
          id = became;
          stored = (await save(id)) || (await landed());
          // Merged again in that very moment: kept on his device and sent again, rather than called anything it is not.
          if (!stored && (await mergedInto(env, id))) throw new Error(`a tap on ${page}: its home was merged away twice while it was written`);
        }
      }
    } catch (err) {
      if (!(await landed())) throw err;
      stored = true;
    }
  }
  if (asked !== null) {
    // Nothing saved. A plain post goes back with the question open; the page's script is told to reload.
    if (live) {
      const [latest, crew] = await Promise.all([latestReaction(env, here.hunt, asked), crewOf(env, here.hunt)]);
      // The page's script redraws the panel with the question (Take back, Keep): tapping it chooses.
      return text(`${latest ? called(crew, latest.person, here.person) : 'Someone'} gave that answer while this page was open. Tap it to choose.`, 409);
    }
    return seeOther(saying(backTo(who, safeBack(raw, asked, `ask-${asked}`), here.hunt), 'ask'));
  }
  const said = !stored && !(quiet && id === drew);      // a note his page showed is on that ad: not on the home it became
  if (action === 'read') {
    if (live) return readReply(env, who, here, id, kept, now);
    // Without script: Mark as unread goes back to the list, not to the home, whose page would be
    // another open of it, and read it again; Mark as read goes back to where he was. Either names
    // the hunt it wrote to, for someone in two or more (backTo).
    if (field('to') === 'unread') return seeOther(backTo(who, listOf(raw), here.hunt));
    return seeOther(backTo(who, safeBack(raw, id), here.hunt));
  }
  // What the tap wanted, for the line of a tap not applied: its own value, or its kind alone.
  const wanted = action === 'react' ? `answer:${field('thumb')}` : side !== undefined ? `mark:${side}:${field('value')}`
    : action === 'status' ? (field('user_status') ? `step:${field('user_status')}` : 'step') : 'answer';
  if (live) return liveParts(env, who, here.hunt, id, kept, now, id !== page ? page : undefined, said ? wanted : false);
  const to = backTo(who, safeBack(raw, id, `decide-${id}`), here.hunt);
  return seeOther(said ? saying(to, 'old', wanted) : to);
}
