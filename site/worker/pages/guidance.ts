// His guidance to the judge: one large field holding his words exactly as he wrote them, a new
// version each time he saves different words, every version kept and open to read or use
// again. A model may suggest; a suggestion shows one at a time, marked against his words, and
// nothing it says becomes his words without his tap (Use this, or Edit it first and Save).

import type { Env } from '../env.ts';
import { backTo, hereOf, pageHunt, placesOf, tagOf, type Here, type Who } from '../people.ts';
import { isYours, possessive } from '../crew.ts';
import { NTH, placeLine } from '../lib/places.ts';
import { CHEVRON_LEFT, clock, dayMonth, DRAFTNOTE, esc, fragment, huntAttr, huntField, notFound, page, seeOther, sinceDay, text } from '../lib/html.ts';
import {
  countedAs, currentPreferences, decideProposal, Newer, preferenceVersion, preferenceVersions, savePreferences, suggestion, tapSeen, versionsOf, waitingSuggestions,
  type Preferences, type Suggestion,
} from '../store.ts';
import { railState } from './settings.ts';
import { huntLine, huntName } from './switch.ts';

export const CHEVRON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';

/** "today 21:40", "yesterday 09:10", "3 Nov 10:00". */
export const saidAt = (at: number, now: number) => `${sinceDay(at, now)} ${clock(at)}`;

/** Who made a version, in his words. */
export function author(v: { author: string; proposal_id: string | null }): string {
  if (v.author === 'start') return 'Starting lines';
  if (v.author === 'accepted') return 'Suggestion you accepted';
  if (v.author === 'moved') return "Moved from the judges' instructions";   // lines of the hunt's that once stood in the prompts
  return v.proposal_id ? 'You, from a suggestion' : 'You';
}

/** Every version, newest first, each opening on its own page: named as the hunt counts it (`nums`,
 *  store.ts versionsOf), its address by the table's number, and, for someone in two or
 *  more hunts, the hunt it is of (`tag`: data-hunt, and the link's `c`). */
export function versionsList(base: string, list: Array<{ version: number; at: number; author: string; proposal_id: string | null }>, now: number, nums: Map<number, number>, tag?: string): string {
  return `<section class="side" id="versions" data-part${huntAttr(tag)}><h2 class="sec">Versions</h2><ul class="vers">${list.map((v, i) =>
    `<li><a href="${base}/v/${v.version}${tag ? `?c=${esc(tag)}` : ''}"><span>Version ${countedAs(nums, v.version)}${i === 0 ? '<span class="now">In use</span>' : ''}</span><span class="who">${
      esc(author(v))}, ${esc(v.author === 'start' ? dayMonth(v.at) : saidAt(v.at, now))}</span></a></li>`).join('')}</ul>
<p class="cap2">Every version is kept. Open one to read it or use it again.</p></section>`;
}

/** The one row that says a suggestion waits: blue, above what it is about. */
export function sugbar(href: string, title: string, s: Suggestion, now: number): string {
  return `<a class="sugbar" href="${href}"><span class="txt"><b>${esc(title)}</b><small>Suggested ${esc(sinceDay(s.at, now))}</small></span>${CHEVRON}</a>`;
}

/** Keep mine, Use this, Edit it first; on a suggestion written before his newer words, no Use this.
 *  `hunt`: the hunt its page was drawn for, which the form names. */
export function sugButtons(action: string, edit: string, s: Suggestion, usable = true, hunt = ''): string {
  if (s.decision) {
    const said: Record<string, string> = { accepted: 'You used it.', rejected: 'You kept yours.', edited: 'You took it into your editor and saved your own words.' };
    return `<p class="cap2">${esc(said[s.decision] ?? '')}</p>`;
  }
  return `<form class="sugact" method="post" action="${action}"><button class="btn quiet" name="decision" value="rejected">Keep mine</button>${
    s.stale || !usable ? '' : '<button class="btn" name="decision" value="accepted">Use this</button>'}${huntField(hunt)}</form>${edit ? `<a class="sugedit" href="${edit}">Edit it first</a>` : ''}`;
}

/** A tap on a suggestion (`kind`: about the guidance or the search; null, either): what was
 *  decided, in which hunt, or the answer when it cannot be done. A suggestion of another hunt is none. */
export async function decided(
  env: Env, request: Request, who: Who, kind: string | null, id: string, now: number, screen: string,
): Promise<Response | { decision: 'accepted' | 'rejected'; here: Here }> {
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const s = await suggestion(env, here.hunt, id);
  if (!s || (kind !== null && s.kind !== kind)) return notFound();
  const decision = String(form.get('decision') ?? '');
  const tap = String(form.get('tap') ?? '') || null;
  if (decision !== 'accepted' && decision !== 'rejected') return text('decision must be accepted or rejected', 400);
  if (tap !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(tap)) return text('tap must be a plain id', 400);
  const outcome = await decideProposal(env, here, id, decision, now, screen, { tap });
  if (outcome === 'missing') return notFound();
  if (outcome === 'already') return text('already decided', 409);
  if (outcome === 'stale') return text('written before words you saved since: keep yours, or edit it first', 409);
  if (outcome === 'unsearchable') return text('it adds a postcode the watcher cannot search yet: edit it first, or keep yours', 409);
  return { decision, here };
}

// ---------------------------------------------------------------- the marked text

const tokens = (s: string) => s.split(/(\s+)/).filter((t) => t !== '');

/** The longest common subsequence of two lists, as pairs of equal positions. */
function common<T>(a: T[], b: T[]): Array<[number, number]> {
  const n = a.length, m = b.length;
  const len: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i]![j] = a[i] === b[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++; else j++;
  }
  return out;
}

/** One paragraph against another: removed words struck through, added words underlined. */
function words(a: string, b: string): string {
  const x = tokens(a), y = tokens(b);
  if (x.length * y.length > 250_000) return `<del>${esc(a)}</del> <ins>${esc(b)}</ins>`;
  const same = common(x, y);
  let i = 0, j = 0, out = '';
  for (const [ci, cj] of [...same, [x.length, y.length] as [number, number]]) {
    if (i < ci) out += `<del>${esc(x.slice(i, ci).join(''))}</del>`;
    if (j < cj) out += `<ins>${esc(y.slice(j, cj).join(''))}</ins>`;
    if (ci < x.length) out += esc(x[ci]);
    i = ci + 1; j = cj + 1;
  }
  return out;
}

/** His text with a suggestion's change marked. Unchanged paragraphs are shown faint and
 *  shortened; a changed one word by word; a new or removed one whole. */
export function marked(mine: string, theirs: string): string {
  const a = mine.split(/\n{2,}/), b = theirs.split(/\n{2,}/);
  const same = common(a, b);
  const parts: string[] = [];
  const short = (p: string) => `<span class="faint">${esc(p.length > 90 ? `${p.slice(0, 80).trimEnd()}… (unchanged)` : p)}</span>`;
  let i = 0, j = 0;
  for (const [ci, cj] of [...same, [a.length, b.length] as [number, number]]) {
    const gone = a.slice(i, ci), come = b.slice(j, cj);
    const n = Math.max(gone.length, come.length);
    for (let k = 0; k < n; k++) {
      const g = gone[k], c = come[k];
      parts.push(g !== undefined && c !== undefined ? words(g, c) : g !== undefined ? `<del>${esc(g)}</del>` : `<ins>${esc(c)}</ins>`);
    }
    if (ci < a.length) parts.push(short(a[ci]!));
    i = ci + 1; j = cj + 1;
  }
  return `<div class="diffw">${parts.join('\n\n')}</div>`;
}

// ---------------------------------------------------------------- the page

const LEAD = '<p class="lead2">What you tell the judge directly. An answer on a home speaks for that home alone: what should hold for every home, write here.</p>';
const BACK = `<a class="back phone" href="/settings">${CHEVRON_LEFT}Settings</a>`;

/** A typed line break comes from a browser as CR LF: it is his line break, kept as LF. */
const typed = (raw: unknown) => String(raw ?? '').replace(/\r\n/g, '\n');

/** `newer`: a version saved since the page the save came from was drawn, by the table's number; said in words as the hunt counts it. */
/** `line`: the editor opened on a line suggested for a new place (Edit it first): the place's id, and whose words they are. */
interface GuideState { saved?: number; error?: string; newer?: number; draft?: string; from?: Suggestion | null; line?: { place: string; whose: 'your' | 'their' } }

/** The version a save names: the one in force when its page was drawn (the form's `base`). A
 *  form that names none names no version there is. */
export const baseOf = (form: FormData): number => {
  const raw = String(form.get('base') ?? '');
  return /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
};
/** Said when a save named another version than the one in force: nothing was saved. */
const NEWER = (n: number) => `Not saved: version ${n} was saved since you wrote this. Your text is kept here as a draft; save again to put it in place of version ${n}.`;

/** The field and what is said around it: the part a background save redraws. Each version as the
 *  hunt counts it (`nums`); the form's `base`, the table's number. */
function guidePart(now: Preferences, at: number, st: GuideState, nums: Map<number, number>, hunt: string, tag?: string): string {
  const n = (version: number) => countedAs(nums, version);
  const from = st.from && !st.from.decision ? st.from : null;
  const start = now.author === 'start' && !from && st.draft === undefined;
  const line = !from && !st.error ? st.line : undefined;
  const state = from?.stale ? 'Your words as they stand, beside a suggestion written for older ones. Saving makes a new version of your words.'
    : from ? 'The suggestion, in your editor. Change what you like; saving makes it your words.'
    : line ? `The suggested line, in your editor. Change what you like; saving makes it ${line.whose} words.`
    : now.author === 'start' ? 'Write what matters to you in a home, then save your guidance.'
    : `<b>Version ${n(now.version)}</b>, ${now.author === 'accepted' ? 'a suggestion you accepted'
      : now.author === 'moved' ? esc("moved from the judges' instructions") : 'written by you'}, ${esc(saidAt(now.at, at))}.`;
  const said = st.error ? `<p class="bad">${esc(st.error)}</p>`
    : st.saved ? `<p>Saved as version ${n(st.saved)}. The judge reads it from the next run.</p>`
    : line ? '<p>Not saved yet.</p>'
    : now.author === 'start' ? '<p>The judge reads it from the next run.</p>' : '<p>Saved. Edit and save again to make a new version.</p>';
  // A suggestion written for older words is edited from his words as they stand, never from its text.
  const value = st.draft ?? (from && !from.stale ? from.text ?? '' : now.text);
  // What the field is a draft of: his version in force, or a suggestion on it. A draft kept on
  // the phone for other words is never put in this field. Its number is the hunt's, as the page says
  // it: the page's script names it in "You wrote it when version N was in force" (lib/html.ts).
  // The suggested line's field keeps its own draft, so one kept for their words never takes the line's place.
  const draft = from ? `guidance:s:${from.id}:v${n(now.version)}` : line ? `guidance:p:${line.place}:v${n(now.version)}` : `guidance:v${n(now.version)}`;
  return `<section id="guide" data-part${huntAttr(tag)}><p class="gstate">${state}</p>
<form method="post" action="/guidance" data-live${from || line ? '' : ' data-dirty'}><input type="hidden" name="base" value="${now.version}">${from ? `<input type="hidden" name="proposal" value="${esc(from.id)}">` : ''}<label class="vh" for="guide-text">Your guidance</label><textarea id="guide-text" class="guide${start ? ' start' : ''}" name="text" rows="14" maxlength="20000" data-draft="${esc(draft)}">
${esc(value)}</textarea>${DRAFTNOTE}
<div class="gsave">${said}<button class="btn">Save</button></div><div class="sv" data-unsaved="Not saved: no connection. Your text is kept here."></div>${huntField(hunt)}</form></section>`;
}

async function guidancePage(env: Env, who: Who, at: number, st: GuideState, status = 200): Promise<Response> {
  const hunt = pageHunt(who);
  const [now, versions, waiting, rail, nums] = await Promise.all([currentPreferences(env, hunt), preferenceVersions(env, hunt), waitingSuggestions(env, hunt, 'preferences'), railState(env, who, at),
    versionsOf(env, hunt, 'preferences')]);
  const first = waiting[0];
  const bar = first && !st.from ? sugbar(esc(backTo(who, `/guidance/s/${first.id}`, hunt)), 'A suggestion for your words', first, at) : '';
  const body = `<div class="page wide">${BACK}<div class="gwrap"><div><h1 class="title">Guidance${huntLine(who, hunt)}</h1>${LEAD}${bar}${guidePart(now, at, { ...st, error: st.newer ? NEWER(countedAs(nums, st.newer)) : st.error }, nums, hunt, tagOf(who, hunt))}</div>
${versionsList('/guidance', versions, at, nums, tagOf(who, hunt))}</div></div>`;
  return page('Guidance', body, status, true, { active: 'guidance', rail, huntName: huntName(who, hunt) });
}

export async function renderGuidance(env: Env, who: Who, at: number, url: URL): Promise<Response> {
  const suggest = url.searchParams.get('suggest');
  if (suggest !== null) {
    const s = await placeSuggestion(env, who, at, suggest, url.searchParams.get('edit') === '1');
    if (s) return s;
  }
  const saved = Number(url.searchParams.get('saved'));
  const fromId = url.searchParams.get('from');
  const from = fromId ? await suggestion(env, pageHunt(who), fromId) : null;
  if (fromId && (!from || from.kind !== 'preferences')) return notFound();
  return guidancePage(env, who, at, { saved: Number.isInteger(saved) && saved > 0 ? saved : undefined, from });
}

/** A line for the hunt's guidance on a place it doesn't name, on the place
 *  and the one next to it in the order, the earlier first ("School matters more than Station."), as the site's own
 *  suggestions look. Nothing is saved until Use this; Edit it first opens the editor with it; Keep their words goes back to
 *  the place, whose page on The search opens this until their guidance names it. The owner's, on a hunt they are in, its
 *  places read through placesOf, which holds no location. Null when there is nothing to suggest (placeLine's): the
 *  guidance page as it is. */
async function placeSuggestion(env: Env, who: Who, at: number, id: string, edit: boolean): Promise<Response | null> {
  const hunt = pageHunt(who);
  const places = placesOf(who, hunt);
  if (!who.person.owner) return null;
  const now = await currentPreferences(env, hunt);
  const line = placeLine(now.text, places, id);
  if (line === null) return null;
  const k = places.findIndex((p) => p.id === id);
  const place = places[k]!, next = places[k === 0 ? 1 : k - 1]!;
  const text = `${now.text.trimEnd()}\n\n${line}`;
  const yours = isYours(who, hunt);
  const whose = yours ? 'your' : 'their';
  if (edit) return guidancePage(env, who, at, { draft: text, line: { place: id, whose } });
  const named = yours ? 'your' : possessive(who.hunts.find((m) => m.hunt === hunt)!.name);
  const why = `${place.name} is ${named} ${NTH[k] ?? `number ${k + 1}`} place, ${k === 0 ? 'then' : 'after'} ${next.name}. `
    + `${whose === 'your' ? 'Your' : 'Their'} guidance doesn’t say yet how much ${place.name} matters: here is a line to start from.`;
  const body = `<div class="page"><a class="back" href="${esc(backTo(who, '/guidance', hunt))}">${CHEVRON_LEFT}Guidance</a><span class="kind">Suggested by the site</span>`
    + `<h1 class="title" tabindex="-1" autofocus>A suggestion for ${whose} words</h1><p class="why2">${esc(why)}</p>${marked(now.text, text)}`
    + `<form class="sugact" method="post" action="/guidance"><input type="hidden" name="base" value="${now.version}"><input type="hidden" name="text" value="${esc(text)}">${huntField(hunt)}`
    + `<a class="btn quiet" href="${esc(backTo(who, `/search/place/${id}`, hunt))}">Keep ${whose} words</a><button class="btn">Use this</button></form>`
    + `<a class="sugedit" href="${esc(backTo(who, `/guidance?suggest=${id}&edit=1`, hunt))}">Edit it first</a></div>`;
  return page('A suggestion', body, 200, true, { active: 'guidance', rail: await railState(env, who, at), huntName: huntName(who, hunt) });
}

const NOTHING = 'Write something first: the judge always reads your guidance.';

/** Save: a new version when the words differ; the same words make none. In the background
 *  (x-live) the answer is the redrawn field and versions; as a form, back to the page.
 *  The save names the version it was typed against (`base`). When another version has been
 *  saved since, with other words, nothing is saved: in the background the answer is the page as
 *  it stands, marked x-stale, and his page keeps his text as a draft; as a form, the page again
 *  with his text in the field. Either way the words say a newer version was saved since. Two
 *  saves at the same moment are one of these two, never an error: the one that lost is told a
 *  newer version was saved, or, when its words are the very words that were saved, that they are. */
export async function postGuidance(request: Request, env: Env, who: Who, at: number): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const live = request.headers.get('x-live') === '1';
  const words = typed(form.get('text'));
  const proposal = String(form.get('proposal') ?? '') || null;
  const tap = String(form.get('tap') ?? '') || null;
  if (tap !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(tap)) return text('tap must be a plain id', 400);
  let version: number;
  if (!words.trim()) {
    const from = proposal ? await suggestion(env, here.hunt, proposal) : null;      // the suggestion he is editing stays the one he is editing
    if (live) {
      const [now, nums] = await Promise.all([currentPreferences(env, here.hunt), versionsOf(env, here.hunt, 'preferences')]);
      return fragment(guidePart(now, at, { error: NOTHING, draft: words, from }, nums, here.hunt, tagOf(who, here.hunt)));
    }
    return guidancePage(env, { ...who, page: here.hunt }, at, { error: NOTHING, draft: words, from }, 400);   // the hunt it was typed for
  }
  if (tap && (await tapSeen(env, tap))) {
    version = (await currentPreferences(env, here.hunt)).version;
  } else {
    try {
      version = await savePreferences(env, here, words, at, '/guidance', { tap, proposal, base: baseOf(form) });
    } catch (err) {
      // The same tap, sent again while the first was still on its way, may have landed meanwhile:
      // it is saved, whatever this send found (the version it found newer may be its own).
      if (tap && (await tapSeen(env, tap))) {
        version = (await currentPreferences(env, here.hunt)).version;
      } else if (err instanceof Newer) {
        const [now, versions, from, nums] = await Promise.all([currentPreferences(env, here.hunt), preferenceVersions(env, here.hunt), proposal ? suggestion(env, here.hunt, proposal) : null,
          versionsOf(env, here.hunt, 'preferences')]);
        // In the background the field shows the words in force and his page keeps his own in it;
        // as a form, the field holds his words, the only place they are.
        if (live) return fragment(`${guidePart(now, at, { error: NEWER(countedAs(nums, now.version)), from }, nums, here.hunt, tagOf(who, here.hunt))}\n${versionsList('/guidance', versions, at, nums, tagOf(who, here.hunt))}`, true);
        return guidancePage(env, { ...who, page: here.hunt }, at, { newer: now.version, draft: words, from }, 409);
      } else {
        throw err;
      }
    }
  }
  if (!live) return seeOther(backTo(who, `/guidance?saved=${version}`, here.hunt));
  const [now, versions, nums] = await Promise.all([currentPreferences(env, here.hunt), preferenceVersions(env, here.hunt), versionsOf(env, here.hunt, 'preferences')]);
  return fragment(`${guidePart(now, at, { saved: version }, nums, here.hunt, tagOf(who, here.hunt))}\n${versionsList('/guidance', versions, at, nums, tagOf(who, here.hunt))}`);
}

/** One version, to read, and to use again unless it is the one in force. */
export async function renderVersion(env: Env, who: Who, at: number, n: number, newer = false): Promise<Response> {
  const hunt = pageHunt(who);
  const [v, now, rail, nums] = await Promise.all([preferenceVersion(env, hunt, n), currentPreferences(env, hunt), railState(env, who, at), versionsOf(env, hunt, 'preferences')]);
  if (!v) return notFound();
  const again = v.version === now.version ? '<p class="cap2">This is the version in use.</p>'
    : `<form method="post" action="${esc(backTo(who, `/guidance/v/${v.version}`, hunt))}"><input type="hidden" name="base" value="${now.version}"><button class="btn again">Use this version again</button>${huntField(hunt)}</form>`;
  const said = newer ? `<p class="not">${esc(AGAIN_NEWER(countedAs(nums, now.version)))}</p>` : '';
  const shown = countedAs(nums, v.version);   // the hunt's number; the address keeps the table's
  const body = `<div class="page"><a class="back" href="${esc(backTo(who, '/guidance#versions', hunt))}">${CHEVRON_LEFT}Guidance</a><h1 class="title">Version ${shown}${huntLine(who, hunt)}</h1>
<p class="lead2">${esc(author(v))}, ${esc(v.author === 'start' ? dayMonth(v.at) : saidAt(v.at, at))}.</p><div class="diffw">${esc(v.text)}</div>${said}${again}</div>`;
  return page(`Guidance, version ${shown}`, body, newer ? 409 : 200, true, { active: 'guidance', rail, huntName: huntName(who, hunt) });
}

/** Said on a version's page when "Use this version again" named another version in force than the one there is now. */
export const AGAIN_NEWER = (n: number) => `Not used: version ${n} was saved since this page was opened. It is the one in use now; use this one again if you still want it in its place.`;

/** Use an old version again: a new version with its words. The button names the version in
 *  force when its page was drawn; when another has been saved since, nothing is saved and the
 *  page says so. */
export async function useVersion(request: Request, env: Env, who: Who, at: number, n: number): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { return text('not a form', 400); }
  const here = await hereOf(env, who, form);
  if ('status' in here) return text(here.words, here.status);
  const v = await preferenceVersion(env, here.hunt, n);
  if (!v) return notFound();
  try {
    return seeOther(backTo(who, `/guidance?saved=${await savePreferences(env, here, v.text, at, '/guidance', { as: { author: v.author, proposal_id: v.proposal_id }, base: baseOf(form) })}`, here.hunt));
  } catch (err) {
    if (err instanceof Newer) return renderVersion(env, { ...who, page: here.hunt }, at, n, true);
    throw err;
  }
}

/** A suggestion from before they carried the whole text: its lines, as the run wrote them. */
function oldDiff(diff: string): string {
  return `<div class="diffw">${diff.split('\n').map((line) => line.startsWith('+') ? `<ins>${esc(line)}</ins>` : line.startsWith('-') ? `<del>${esc(line)}</del>` : esc(line)).join('\n')}</div>`;
}

/** One suggestion: why, his words with its change marked, and his three answers. */
export async function renderSuggestion(env: Env, who: Who, at: number, id: string): Promise<Response> {
  const hunt = pageHunt(who);
  const [s, now, rail, nums] = await Promise.all([suggestion(env, hunt, id), currentPreferences(env, hunt), railState(env, who, at), versionsOf(env, hunt, 'preferences')]);
  if (!s || s.kind !== 'preferences') return notFound();
  const stale = !s.stale || s.decision ? '' : s.base_version
    ? `<p class="not">Written for version ${countedAs(nums, s.base_version)} of your words; you have saved version ${countedAs(nums, now.version)} since.</p>`
    : '<p class="not">Written before the version of your words in force now.</p>';
  // Its change is marked against the words it was written for.
  const base = s.base_version ? (await preferenceVersion(env, hunt, s.base_version))?.text ?? now.text : now.text;
  const body = `<div class="page"><a class="back" href="${esc(backTo(who, '/guidance', hunt))}">${CHEVRON_LEFT}Guidance</a><span class="kind">Suggested ${esc(sinceDay(s.at, at))}</span>
<h1 class="title">A suggestion for your words${huntLine(who, hunt)}</h1>${s.rationale ? `<p class="why2">${esc(s.rationale)}</p>` : ''}${stale}
${s.text === null ? oldDiff(s.diff) : marked(base, s.text)}${sugButtons(esc(backTo(who, `/guidance/s/${s.id}`, hunt)), s.text === null ? '' : esc(backTo(who, `/guidance?from=${s.id}`, hunt)), s, true, hunt)}</div>`;
  return page('A suggestion', body, 200, true, { active: 'guidance', rail, huntName: huntName(who, hunt) });
}

export async function postSuggestion(request: Request, env: Env, who: Who, at: number, id: string): Promise<Response> {
  const done = await decided(env, request, who, 'preferences', id, at, '/guidance');
  if (done instanceof Response) return done;
  return seeOther(backTo(who, done.decision === 'accepted' ? `/guidance?saved=${(await currentPreferences(env, done.here.hunt)).version}` : '/guidance', done.here.hunt));
}
