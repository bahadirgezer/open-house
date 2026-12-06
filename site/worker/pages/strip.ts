// What each of the reader's hunts holds of one home, the hunt its page opens in, and the strip that says it, a line per hunt. For someone in two or more hunts a home's page reads, over their
// hunts (eight at most: admin.ts MOST_HUNTS), the current verdict in each, the answer that stands,
// whether a note stands, its step, and each hunt's search in force, with the home's own facts, which
// say whether each search has it (inside.ts outside). Asked in one moment, they go to the database as
// one call (lib/db.ts), each statement led by hunt_id. For someone in one hunt nothing of this is read:
// their page names no hunt.

import type { Env } from '../env.ts';
import { pageHunt, placesOf, shownOf, tagOf, type Who } from '../people.ts';
import { huntSql, rideNoSql, type Marks, type Scope, type Unread } from '../store.ts';
import { KM_SAID, outside, whyWords, type Why } from '../inside.ts';
import { called, forName, isYours, possessive, shortName, thumbWord, type Crew } from '../crew.ts';
import { dayMonth, esc, huntAttr, saidTwice, TIER_LABEL } from '../lib/html.ts';
import { townOf } from '../lib/places.ts';
import { reasonOf } from './read.ts';

/** What one hunt holds of the home, the reader's hunts in their order (whoIs). `search`: the hunt's
 *  search in force, null when it has none yet (version 0); `why`: why the home is outside it, null
 *  inside it or with no search. */
export interface Holds { hunt: string; verdict: { tier: string; score: number; at: number } | null;
  answer: { thumb: 1 | -1; person: string; at: number } | null; noted: boolean; step: string | null;
  search: Scope | null; why: Why | null }

/** The reads of what each of `hunts` holds of the home `id`, in this order: the current verdicts, by the
 *  partial index verdicts_one_current, named, since SQLite would take the home's own (verdicts_property) and
 *  read every hunt's, and whose `current = 1` is written so that the index may be taken; the answers not
 *  taken back, the newest of each hunt first (reactions_hunt); the notes that stand (notes_hunt); the
 *  steps (their primary key); each hunt's search in force, its newest version, which `IN (…)` can't say
 *  and a GROUP BY would read every version of (scopes_hunt); and the home's facts. The hunts are
 *  written as literals (store.ts huntSql), each checked to be a hunt's id. */
export function holdsReads(hunts: string[], id: string): Array<{ sql: string; args: unknown[] }> {
  const ids = hunts.map(huntSql).join(', ');
  return [
    { sql: `SELECT hunt_id AS hunt, tier, score, at FROM verdicts INDEXED BY verdicts_one_current WHERE hunt_id IN (${ids}) AND property_id = ?1 AND current = 1
            AND ${rideNoSql('verdicts')} IS NOT 1`, args: [id] },
    { sql: `SELECT hunt_id AS hunt, thumb, person_id AS person, at FROM reactions WHERE hunt_id IN (${ids}) AND property_id = ?1 AND undone_at IS NULL
            ORDER BY hunt_id, at DESC, id DESC`, args: [id] },
    { sql: `SELECT DISTINCT hunt_id AS hunt FROM notes WHERE hunt_id IN (${ids}) AND property_id = ?1 AND removed_at IS NULL`, args: [id] },
    { sql: `SELECT hunt_id AS hunt, step FROM steps WHERE hunt_id IN (${ids}) AND property_id = ?1`, args: [id] },
    { sql: `SELECT h.value AS hunt, s.version, s.json FROM json_each(?1) h JOIN scopes s ON s.hunt_id = h.value
            AND s.version = (SELECT MAX(version) FROM scopes WHERE hunt_id = h.value)`, args: [JSON.stringify(hunts)] },
    { sql: `SELECT postcode, price, bedrooms, type, lat, lon FROM properties WHERE id = ?1`, args: [id] },
  ];
}

type Row = Record<string, unknown>;
/** A search never set: nothing of it is asked (inside.ts outside, version 0). */
const NONE: Scope = { types: [], postcodes: [], price_min: null, price_max: null, bedrooms_min: null };
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/** What each of the reader's hunts holds of the home `id`, in their order. Every read is asked before
 *  anything is awaited, so they go with whatever else is asked in the same moment. */
export async function huntsOfHome(env: Env, who: Who, id: string): Promise<Holds[]> {
  const hunts = who.hunts.map((m) => m.hunt);
  const [verdicts, answers, notes, steps, searches, homes] = await Promise.all(
    holdsReads(hunts, id).map(({ sql, args }) => env.DB.prepare(sql).bind(...args).all<Row>().then((r) => r.results)));
  const home = homes[0] ?? {};
  const facts = { postcode: home.postcode == null ? null : String(home.postcode), price: num(home.price), bedrooms: num(home.bedrooms),
    type: typeof home.type === 'string' ? home.type : null, lat: num(home.lat), lon: num(home.lon) };
  return hunts.map((hunt) => {
    const v = verdicts.find((r) => r.hunt === hunt);
    const a = answers.find((r) => r.hunt === hunt);   // the newest of the hunt's comes first
    const s = searches.find((r) => r.hunt === hunt);
    let search: Scope | null = null;
    try {
      search = s ? (JSON.parse(String(s.json)) as Scope) : null;
    } catch {
      search = null;
    }
    return {
      hunt,
      verdict: v ? { tier: String(v.tier), score: Number(v.score), at: Number(v.at) } : null,
      answer: a && (a.thumb === 1 || a.thumb === -1) ? { thumb: a.thumb, person: String(a.person), at: Number(a.at) } : null,
      noted: notes.some((r) => r.hunt === hunt),
      step: (steps.find((r) => r.hunt === hunt)?.step as string | null | undefined) ?? null,
      search,
      // The five checks with a search; each place's limit with or without one.
      why: outside(facts, search ? { version: Number(s?.version ?? 1), scope: search } : { version: 0, scope: NONE }, placesOf(who, hunt)),
    };
  });
}

/** Whether a hunt has the home: inside its search, or answered or noted there. Never by verdict. */
export const hasIt = (h: Holds): boolean => h.answer !== null || h.noted || (h.search !== null && h.why === null);

/** The hunt a home opens in when its address names none of the reader's: the shown hunt
 *  if it has the home; else the first, in their order, where someone answered or noted it; else the
 *  first whose search has it; else the shown hunt, whose page then says the home is outside it. */
export function homeHunt(who: Who, holds: Holds[]): string {
  const shown = shownOf(who);
  if (holds.some((h) => h.hunt === shown && hasIt(h))) return shown;
  return holds.find((h) => h.answer !== null || h.noted)?.hunt ?? holds.find((h) => h.search !== null && h.why === null)?.hunt ?? shown;
}

/** The panel's hunt for a home whose address names none of the reader's hunts: homeHunt, once what each
 *  hunt holds is read (one call); theirs, with nothing read, for someone in one hunt. With a hint
 *  (shown.ts hintOf) a page takes that and never asks this. */
export async function homeHuntOf(env: Env, who: Who, id: string): Promise<string> {
  return who.hunts.length > 1 ? homeHunt(who, await huntsOfHome(env, who, id)) : pageHunt(who);
}

// The strip. On a home's page for someone in two or more hunts, after the facts line and
// before the panel: a line per hunt, in the holds' order, each read as one sentence,
// its parts in one <span role="text"> joined by hidden commas, so VoiceOver on an iPhone says it whole.
// The panel's line is the strip's one part, which every reply redraws; another hunt's is its link,
// "See this home for Mom & Dad ›", drawn once with the page and never redrawn, so the news this visit
// read stays said until the page is loaded again. Two or more other hunts that don't have the home
// (hasIt) fold into one last line, which opens in place.

/** What joins a line's parts: a hidden comma, which a screen reader pauses at, and a real space, where the
 *  line may break between the name and the judge's word (the comma, out of the flow, gives it none). */
const AND = '<span class="vh">,</span> ';
/** "Sara’s or Tom & Eva’s"; "your, Sara’s or Tom & Eva’s". */
const either = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

/** The news this visit read in a hunt: the home's row, read by this look, whose time is `now`
 *  (store.ts lookedAt), from the marks as huntsMarks returns them after the open, kept or worked out
 *  alike. Null when there was none, or the home was read before. */
function readNow(marks: Marks | undefined, id: string, now: number): Unread | null {
  const u = marks?.rows.find((r) => r.id === id);
  return u && u.became !== null && Math.floor(u.became / 2) === now ? u : null;
}

/** One hunt's line, as one sentence: its short name ("shown below" for the panel's); its judge's word and
 *  score, "Not judged", or, outside its search, "Not in their search" and why, "your" for the
 *  reader's own; its answer, as its crew calls whoever gave it, with the day for anyone but the reader;
 *  and for another hunt, the news this visit read, in Today's words, and the way to it. */
function words(who: Who, h: Holds, crew: Crew, panel: boolean, news: Unread | null): string {
  const me = who.person.id;
  const w = isYours(who, h.hunt) ? { your: 'your', you: 'you' } : { your: 'their', you: 'they' };
  const word = h.why
    ? `<span class="t none">${esc(`Not in ${w.your} search`)}</span>${AND}<span class="why">${saidTwice(...([undefined, KM_SAID] as const).map((say) =>
      whyWords(h.why!, w, (h.search?.postcodes ?? []).map((pc) => townOf(pc) ?? pc), say)) as [string, string])}</span>`
    : h.verdict ? `<span class="t ${esc(h.verdict.tier)}">${esc(`${TIER_LABEL[h.verdict.tier] ?? h.verdict.tier} ${h.verdict.score}`)}</span>`
      : '<span class="t none">Not judged</span>';
  const a = h.answer;
  const said = a ? `${called(crew, a.person, me)} said “${thumbWord(a.thumb, crew)}”${a.person === me ? '' : `, ${dayMonth(a.at)}`}` : 'No answer yet';
  const parts = [`<span class="nm">${esc(shortName(who, h.hunt))}${panel ? '<small> shown below</small>' : ''}</span>`, word, `<span class="an">${esc(said)}</span>`];
  if (!panel && news) {
    // Today's words, without their last full stop, which the line's comma follows; "New: " before them, but
    // for words that say it already ("New opportunity").
    const told = reasonOf(news, crew, me).words.replace(/\.$/, '');
    parts.push(`<span class="nw">${/^New\b/.test(told) ? '' : '<span class="vh">New: </span>'}${esc(told)}</span>`);
  }
  if (!panel) parts.push(`<span class="see">${esc(`See this home for ${forName(who, h.hunt)}`)} <span aria-hidden="true">›</span></span>`);
  return `<span role="text">${parts.join(AND)}</span>`;
}

/** The panel's line: the strip's one part (`strip-<id>`, naming its hunt, and after a merge the home whose
 *  page it answers: `was`), which a tap's reply, a refused tap's refetch and the 30-minute redraw draw
 *  again, so "You said …" is never stale. No link. */
export function stripLine(who: Who, id: string, panel: string, holds: Holds[], crew: Crew, was?: string): string {
  const h = holds.find((x) => x.hunt === panel);
  if (!h) return '';
  return `<li id="strip-${esc(id)}" data-part data-home="${esc(id)}"${was ? ` data-was="${esc(was)}"` : ''}${huntAttr(tagOf(who, panel))} class="on" aria-current="true">${
    words(who, h, crew, true, null)}</li>`;
}

/** The strip of the home `id`, its panel's hunt `panel`: every hunt's line, from what each holds of the
 *  home, each hunt's crew (crew.ts crewsOf) and each hunt's marks after this visit's open
 *  (store.ts huntsMarks), which say the news it read. It reads nothing of its own. */
export function stripOf(who: Who, id: string, panel: string, holds: Holds[], crews: Map<string, Crew>, marks: Map<string, Marks>, now: number): string {
  const crewOf = (hunt: string): Crew => crews.get(hunt) ?? { hunt, name: '', mates: [] };
  const line = (h: Holds) => (h.hunt === panel ? stripLine(who, id, panel, holds, crewOf(h.hunt))
    : `<li><a href="/p/${esc(id)}?c=${esc(h.hunt)}" data-strip>${words(who, h, crewOf(h.hunt), false, readNow(marks.get(h.hunt), id, now))}</a></li>`);
  // Two or more other hunts that don't have the home fold into one last line; one alone keeps its own.
  const out = holds.filter((h) => h.hunt !== panel && !hasIt(h));
  const folds = out.length >= 2 ? out : [];
  const whose = folds.map((h) => (isYours(who, h.hunt) ? 'your' : possessive(shortName(who, h.hunt))));
  const fold = folds.length ? `<li class="fold"><details><summary>${esc(`Not in ${either(whose)} search`)}</summary><ul role="list">${folds.map(line).join('')}</ul></details></li>` : '';
  return `<nav class="hstrip" aria-label="This home in your house hunts"><ul role="list">${holds.filter((h) => !folds.includes(h)).map(line).join('')}${fold}</ul></nav>`;
}
