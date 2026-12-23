// A source can report "ok" even when a page change cuts each search short. Compare the rows
// with earlier runs to catch the missing homes. push.ts claims a push for each fault and the
// Health page shows it.
//
// Each rule fires on real loss alone, or it would teach him to ignore it: one odd run is never a fault (two
// running are), and what is usual is worked out from runs that were themselves well, so a loss is not learned as
// the new usual while it lasts. history.test.ts runs them all over five weeks of made-up runs.

import { BY_MAIL, gives } from './lib/sources.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** One source's row of one run, as healthHistory reads it. */
export interface HealthPoint {
  source: string; outcome: string; detail: string; results: number | null; seen: number | null; read: number | null; fill: string; started: number;
  cells: number | null; covered: number | null; checked: number | null; gone: number | null;
}

/** Something wrong. `cause` names it among its source's: each cause has its own push, so one that is said never
 *  hides another (an "HTTP 502" that still stands would otherwise have swallowed the changed page behind it). */
export interface Fault { cause: Cause; said: string; towns?: number }   // `towns`: how many a `parts` names

/** `down`: it does not answer, or did not report. `page`: its pages are not understood any more. `misses`: it
 *  answers, and homes are missing from what it returns. `parts`: some towns are never read to the end. `fields`: its
 *  ads stopped stating a fact. In the order a screen names them. */
export const CAUSES = ['down', 'page', 'misses', 'parts', 'fields'] as const;
export type Cause = (typeof CAUSES)[number];

/** What is wrong with one source, and which causes its newest runs show to be well: a cause in neither is not
 *  known (one bad run, one good one), and a push already sent for it stands. */
export interface Checked { faults: Fault[]; well: Cause[] }

const QUIET = ['ok', 'no_alert_mail'];   // a site that mails its ads sends none on a day with nothing new
const STALE = 5 * DAY;                   // of runs with no mail read. The mailbox holds ten days of them, and Christmas is two without one
/** Runs less far apart than this are one look: three by hand in an afternoon say no more than the first. */
const APART = 4 * HOUR;
export const HISTORY = 40;               // runs of one source looked back on: three weeks at two a day
const MIN_HISTORY = 3;                   // past runs needed before "usually" means anything
const MANY = 50;                         // homes a source usually returns before a fall in them says anything but "none at all"
const FELL = 0.6;                        // of the usual homes: below it they fell. A site whose page changed kept 0.5; no other run of a month was under 0.9
const SHORT = 0.75;                      // of the usual share of his search read to the end
const LATELY = 4;                        // runs in a row, two days of them: a part never read to its end, the pages of absent ads
const NEW_ADS = 30;                      // ads a source would have brought, before none at all says anything
const STILL_FOR = 4 * DAY;               // and how long at least
const STILL_THERE = 10;                  // pages of absent ads read before their answers say anything
const MIN_READ = 20;                     // ads read before a fill rate means anything: one new building is eight flats alike
const MIN_USUAL_FILL = 0.2;
const BESIDE_READ = 100;                 // the newest ads of each portal, when one is set beside the others
const BESIDE = 20;                       // the points by which one gives a fact less often before Health says it
/** Facts that so many pages lack that twenty ads in a row without one are no loss: Health alone sets them beside the other portals'. */
const THIN = ['build_year', 'condition'];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
const percent = (share: number) => `${Math.round(share * 100)}%`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function fillOf(row: HealthPoint): Record<string, number> {
  try {
    const parsed = JSON.parse(row.fill) as unknown;
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** The share of listings stating `field` over these runs, each run counted by how many it read. */
function pooled(rows: HealthPoint[], field: string): number | null {
  let read = 0;
  let stated = 0;
  for (const r of rows) {
    const share = fillOf(r)[field];
    if (typeof share !== 'number' || !r.read) continue;
    read += r.read;
    stated += share * r.read;
  }
  return read ? stated / read : null;
}

/** The newest run in which a source answered as it should: OK, and for a source read from its
 *  mails, with a mail read. A run that found no new mail read none, so it proves nothing. */
export function lastGood(rows: HealthPoint[]): HealthPoint | undefined {
  return rows.find((r) => r.outcome === 'ok' && (!BY_MAIL.includes(r.source) || (r.seen ?? 0) > 0));
}

/** Whether STALE had passed at `now` since its last good run; with none in its history, since its oldest. */
const stale = (rows: HealthPoint[], now: number) => now - (lastGood(rows) ?? rows[rows.length - 1]!).started > STALE;

/** How a number of each run stands against its usual, newest first: true where it fell. The runs are walked
 *  oldest first, and one that fell is left out of the usual of those after it: a loss is measured against what
 *  there was before it, however long it lasts. `value` null: the run says nothing. */
function falls(rows: HealthPoint[], value: (r: HealthPoint) => number | null, fell: (v: number, usual: number) => boolean): Array<Look & { v: number; usual: number }> {
  const good: number[] = [];
  const out: Array<Look & { v: number; usual: number }> = [];
  for (const r of [...rows].reverse()) {
    const v = value(r);
    if (v === null) continue;
    const usual = good.length >= MIN_HISTORY ? median(good) : NaN;
    const down = good.length >= MIN_HISTORY && fell(v, usual);
    if (!down) good.push(v);
    out.push({ v, usual, fell: down, started: r.started });
  }
  return out.reverse();
}

/** What one run shows of one thing: whether it is wrong, and when the run started. */
interface Look { fell: boolean; started: number }

/** Whether something is wrong in every run, newest first, back to one at least APART before the newest: `true` it is a
 *  fault, `false` none of them shows it, `null` some do, or they do not reach back that far. */
function lasting(looks: Look[]): boolean | null {
  const [latest] = looks;
  if (!latest) return false;
  const back = looks.findIndex((r) => latest.started - r.started >= APART);
  const asked = back < 0 ? looks : looks.slice(0, back + 1);
  if (!asked.some((r) => r.fell)) return false;
  return back >= 0 && asked.every((r) => r.fell) ? true : null;
}

/** The parts of his search ("2050 house") a run of a source says it did not read to the end (house/collect.py). */
const unread = (r: HealthPoint) => new Set(/not read to the end: ([^;]+)/.exec(r.detail)?.[1]?.match(/\d{4} (?:house|apartment)\b/g) ?? []);

/** Homes missing from what a source that answered returned, by its own past: its searches not read to the end, far
 *  fewer homes than usual, or ads they lost that are still for sale. `since`: when his search last changed, by
 *  anyone: the homes of another search are no measure of this one's. */
function misses(ok: HealthPoint[], since: number): { said: string[]; state: boolean | null } {
  const [latest] = ok;
  const said: string[] = [];
  const states: Array<boolean | null> = [];
  const share = falls(ok, (r) => (r.cells && r.covered !== null ? r.covered / r.cells : null), (v, usual) => usual > 0 && v < usual * SHORT);
  const short = lasting(share);
  if (short) said.push(`It read ${latest!.covered} of the ${latest!.cells} parts of your search to the end, usually ${Math.round(share[0]!.usual * latest!.cells!)}.`);
  states.push(short);
  // What its searches returned, and of that what is his search's: a filter of ours that lets nothing through shows in the second alone.
  // Set against the runs of the same search: since it last changed, and of as many parts, for a hunt whose share is 0 is
  // left out of the runs with no search changed.
  const here = ok.filter((r) => r.started > since && r.cells === latest!.cells);
  const less = (v: number, usual: number) => (usual >= MANY ? v < usual * FELL : v === 0 && usual >= MIN_HISTORY);
  for (const [value, words] of [[(r: HealthPoint) => r.seen, 'Its searches returned'], [(r: HealthPoint) => r.results, 'Of what its searches returned, your search takes']] as const) {
    const n = falls(here, value, less);
    // Too few runs of this search to say what is usual is not well: an alarm from before it changed stands until then.
    const fell = n.length && n.length <= MIN_HISTORY ? null : lasting(n);
    states.push(fell);
    if (fell && !said.some((s) => s.startsWith('Its searches'))) said.push(`${words} ${plural(n[0]!.v, 'row')}, usually ${Math.round(n[0]!.usual)}.`);
  }
  // An ad is read when it is new or its row changed. None at all, run after run, is a search that shows an old copy, or
  // new ads in a shape the reader passes over. A source is waited for until 30 would have come, and four days at least:
  // Christmas can go by without one.
  const quiet = here.findIndex((r) => r.read !== 0);
  const before = here.slice(quiet < 0 ? here.length : quiet).map((r) => r.read).filter((n): n is number => n !== null);
  const usual = before.length >= MIN_HISTORY ? median(before) : 0;
  const still = usual > 0 && quiet >= Math.ceil(NEW_ADS / usual) && latest!.started - here[quiet - 1]!.started >= STILL_FOR;
  if (still) said.push(`None of its ads was new or changed in the last ${quiet} runs, usually ${Math.round(usual)} a run.`);
  states.push(still ? true : quiet < 0 && here.length > MIN_HISTORY ? null : false);   // none in all the runs looked back on: no usual, and not well
  // An ad absent from its search has its own page read (house/gone.py), and nearly every one is sold or taken off. When
  // most are still for sale it is the search that lost them, whatever its count says. The newest runs until they say
  // enough, and none older than two days: what was read before a repair would stand for weeks.
  let checked = 0, gone = 0;
  for (const r of ok.slice(0, LATELY)) {
    if (checked >= STILL_THERE) break;
    checked += r.checked ?? 0;
    gone += r.gone ?? 0;
  }
  const lost = checked >= STILL_THERE && gone < checked / 2;
  if (lost) said.push(`Of the last ${checked} ads its searches no longer returned, ${gone} ${gone === 1 ? 'was' : 'were'} gone by their own pages. The others are for sale, or could not be read.`);
  states.push(lost ? true : gone < checked * 0.9 ? null : false);   // some of them still for sale: not enough to say, nor well (healthy weeks: 0.96)
  return { said, state: states.includes(true) ? true : states.includes(null) ? null : false };
}

/** What is wrong with a source, from its runs newest first. `lastDone` is when the last finished run in which any
 *  source reported started: a source with no row since then did not report. A run that only judged read no source
 *  and misses none. `since`: when his search last changed. */
export function sourceFaults(rows: HealthPoint[], now: number, lastDone: number | null = null, since = 0): Checked {
  const [latest] = rows;
  if (!latest) return { faults: [], well: [] };
  const one = (cause: Cause, said: string): Checked => ({ faults: [{ cause, said }], well: [] });
  if (lastDone !== null && latest.started < lastDone) return one('down', 'It did not report in the last run.');
  const mail = BY_MAIL.includes(latest.source);   // a mail source has one alarm: its mails stopped, or are not understood
  const bad: Cause = latest.outcome === 'parse_error' && !mail ? 'page' : 'down';
  if (lasting(rows.map((r) => ({ fell: !QUIET.includes(r.outcome), started: r.started }))) === true) {
    const why = latest.detail.replace(/;? ?not read to the end: [^;]*/, '').slice(0, 200);   // the Health page names the towns
    return one(bad, `${bad === 'page' ? 'Its pages could not be read' : `It ended "${latest.outcome}"`} two runs running${why ? `: ${why}` : ''}${/[.)]$/.test(why) ? '' : '.'}`);
  }
  if (mail) {
    // Its rows are the mails that came since the run before, so how many says when the run was,
    // not how the reading went: a site mails twice a day, and the run at 08:00 finds
    // two while the one at 13:00 finds none. What does say it is how long since a mail was read:
    // mails that stop coming and mails no longer understood both show there. Counted to the last finished run, never
    // to this hour: nobody has looked since.
    if (stale(rows, lastDone ?? now)) return one('down', 'No alert mail from it was read for 5 days.');
    const field = fieldLost(rows.filter((r) => r.outcome === 'ok'));
    return { faults: field ? [{ cause: 'fields', said: field }] : [], well: lastGood(rows) === latest ? CAUSES.filter((c) => c !== 'fields' || !field) : [] };
  }
  if (latest.outcome !== 'ok') return { faults: [], well: [] };   // once: the next run says
  // It answered. Did it answer as it usually does? A renamed field or a changed page count
  // parses fine and fails nothing; only its own history shows it.
  const ok = rows.filter((r) => r.outcome === 'ok');
  const faults: Fault[] = [];
  const well: Cause[] = ['down', 'page'];
  const missing = misses(ok, since);
  if (missing.state) faults.push({ cause: 'misses', said: missing.said.join(' ') });
  else if (missing.state === false) well.push('misses');
  // A part or two short is a big town past the page cap, or a town whose name the portal does not know: too small
  // for the share above, and its homes are missed for good. The same part each time: a large search has another one
  // short now and then, when an ad comes while its pages are being read.
  const lately = ok.slice(0, LATELY), last = lately.map(unread);
  const days = lately.length === LATELY && latest.started - lately[LATELY - 1]!.started >= DAY;
  const always = days ? [...last[0]!].filter((part) => last.every((parts) => parts.has(part))) : [];
  if (always.length) {
    const more = always.length > 6 ? ` and ${always.length - 6} more` : '';
    faults.push({ cause: 'parts', towns: new Set(always.map((part) => part.slice(0, 4))).size,
      said: `It has not read these parts of your search to the end in ${LATELY} runs: ${always.slice(0, 6).join(', ')}${more}.` });
  } else if (last.every((parts) => !parts.size)) well.push('parts');   // read now and then, it is the same fault still
  const field = fieldLost(ok);
  if (field) faults.push({ cause: 'fields', said: field }); else well.push('fields');
  return { faults, well };
}

/** The facts a run counts (house/listing.py FILL_FIELDS), as a push says them. */
const FACT: Record<string, string> = {
  price: 'a price', postcode: 'a postcode', bedrooms: 'the bedrooms', living_m2: 'the living area', epc_label: 'an EPC label', lat: 'a map pin', photos: 'photos', description: 'a text', floor: 'the floor',
  build_year: 'the year it was built', condition: 'the condition of the home',
  as_listed: 'the same as their row in its search',   // house/collect.py: a new ad's own page puts it in the search its row was in
};

/** A fact its ads stopped stating, or null. A normal run reads only what is new, often two or three listings: too
 *  few to judge. So the newest runs are pooled until they hold enough, and set against everything before them. */
function fieldLost(ok: HealthPoint[]): string | null {
  let read = 0;
  let cut = 0;
  while (cut < ok.length && read < MIN_READ) read += ok[cut++]!.read ?? 0;
  const [recent, older] = [ok.slice(0, cut), ok.slice(cut)];
  if (read < MIN_READ || older.reduce((n, r) => n + (r.read ?? 0), 0) < MIN_READ) return null;
  for (const field of new Set(recent.flatMap((r) => Object.keys(fillOf(r))))) {   // the pooled runs' own: the newest may have read no ad
    const [share, usual] = [pooled(recent, field), pooled(older, field)];
    if (share === null || usual === null || THIN.includes(field)) continue;
    if (usual >= MIN_USUAL_FILL && share < usual / 2) return `Of its last ${read} ads ${percent(share)} state ${FACT[field] ?? field}, usually ${percent(usual)}.`;
  }
  return null;
}

/** The share of a portal's newest ads that give `field`, in whole points; null while too few were counted. */
function lately(rows: HealthPoint[], field: string): number | null {
  const counted: HealthPoint[] = [];
  let read = 0;
  for (const r of rows) {
    if (read >= BESIDE_READ) break;
    if (r.outcome !== 'ok' || !r.read || !(field in fillOf(r))) continue;   // a fact is counted from some day on
    counted.push(r);
    read += r.read;
  }
  return read < BESIDE_READ ? null : Math.round(pooled(counted, field)! * 100);
}

/** What each portal's ads give much less often than another's, for the Health page alone: only who reads its pages can mend it.
 *  If a reader has always missed a field, fieldLost sees no drop. Comparing portals can reveal that gap. */
export function behind(bySource: ReadonlyMap<string, HealthPoint[]>, name: (source: string) => string): Map<string, string> {
  const said = new Map<string, string[]>();
  for (const [field, fact] of Object.entries(FACT)) {
    if (field === 'as_listed') continue;   // no fact of a home
    const shares = [...bySource].filter(([source]) => !BY_MAIL.includes(source)).flatMap(([source, rows]) => {
      const share = lately(rows, field);
      return share === null ? [] : [{ source, share }];
    }).sort((a, b) => b.share - a.share);
    for (const { source, share } of shares) {
      const most = shares[0]!;
      if (Math.min(most.share, gives(source, field)) - share < BESIDE) continue;
      const facts = said.get(source) ?? [];
      said.set(source, [...facts, `${share} ${facts.length ? '' : 'give '}${fact} (${name(most.source)}: ${most.share})`]);
    }
  }
  return new Map([...said].map(([source, facts]) => [source, `Of 100 of its newest ads ${facts.join(', ')}: look at five of them.`]));
}

// ---------------------------------------------------------------- the run itself

/** What a run that collected said of itself (store.ts runHistory): its steps, and its report of each hunt, as JSON. */
export interface RunPoint { started: number; steps: string | null; reports: string }

/** An area of which the last runs' screener left out every home, and of which none ever got through: the first
 *  two digits of its postcodes, how many homes, and `[postcode, homes]` of each, as JSON. */
export interface ClosedArea { hunt: string; area: string; homes: number; postcodes: string }

/** A fault of the run: its push's key, title and words. `why` is what the run said of it, for the Health page alone: a
 *  push holds the site's own words. `quiet`: it is on that page and is
 *  never pushed: true, and nothing he can do about it on a phone. */
export interface RunFault { key: string; title: string; said: string; why?: string; quiet?: boolean }

export const RUNS_BACK = 4;       // runs read back: two days
export const CLOSED_FROM = 20;    // homes of one area left out before that says anything of the area
const STUCK = 3;                  // runs in a row a step did not do its work, and as many in which it did before it is well
const STUCK_FOR = 8 * HOUR;       // which they span: not three by hand in an afternoon
const MANY_REFUSED = 10;          // homes the site refuses in a run before it is a rule that broke, not a home or two
const FEW_JUDGED = 10;            // of the 90 a run may judge
const ENOUGH_WAIT = 50;
/** So many homes for sale that no search has shown for so many runs: their pages cannot be read, or nobody asks them. One
 *  goes at the first run that misses it, and many at once at the third (house/gone.py). */
export const [OLD_ADS_FROM, OLD_ADS_RUNS] = [20, 5];
/** The homes for sale that no search returned at the last look, and those of them none has for OLD_ADS_RUNS runs. */
export interface OldAds { unseen: number; stuck: number }

/** Each step by its name, as a push says it: its title, and what it costs him, with `n` homes waiting. */
const STEPS: Record<string, { title: string; costs: (n: number) => string }> = {
  dedupe: { title: 'The joining of homes stored twice keeps stopping', costs: () => ' Some homes may show twice.' },
  compare: { title: 'The comparing of photos keeps stopping', costs: () => ' Same home? asks as before, without what the photos say.' },
  addresses: { title: 'The look-up of addresses keeps stopping', costs: (n) => ` New homes still arrive and are judged${n ? `; ${waiting(n)} for ${n === 1 ? 'its' : 'their'} official address` : ''}.` },
  place: { title: 'The look-up of places keeps stopping', costs: (n) => ` New homes still arrive and are judged${n ? `; ${waiting(n)} for ${n === 1 ? 'its' : 'their'} noise and flood facts` : ''}.` },
  sun: { title: 'The hours of sun keep stopping', costs: (n) => ` New homes still arrive and are judged${n ? `; ${waiting(n)} for ${n === 1 ? 'its' : 'their'} hours of sun` : ''}.` },
  readings: { title: 'The reading of homes from their photos keeps stopping', costs: (n) => ` New homes still arrive and are judged${n ? `; ${waiting(n)} for ${n === 1 ? 'its' : 'their'} rooms to be read` : ''}.` },
  rooms: { title: 'The reading of rooms in the photos keeps stopping', costs: (n) => ` New homes still arrive and are judged${n ? `; of ${plural(n, 'home')} nobody has read yet which side the living room is on` : ''}.` },
  load: { title: 'Some homes are not updated', costs: () => '' },
};
const waiting = (n: number) => `${plural(n, 'home')} ${n === 1 ? 'waits' : 'wait'}`;

interface Step { outcome: string; left: number | null; line: string }

function parsed<T>(json: string | null, none: T): T {
  try {
    return (json === null ? none : JSON.parse(json)) as T;
  } catch {
    return none;
  }
}

/** What is wrong with the runs, newest first, though each ended "done"; `town` names a postcode's town. `held`: the steps the site tells
 *  no run to take (store.ts HELD_BACK). What an older run or a pass by hand said of one is no fault, and one that was said is forgotten. */
export function runFaults(
  runs: RunPoint[], closed: ClosedArea[], hunts: Array<{ id: string; name: string }>, town: (postcode: string) => string, stuck = 0, held: string[] = [],
): { faults: RunFault[]; well: string[]; unsure: string[] } {
  const faults: RunFault[] = [];
  const well: string[] = [];
  const unsure: string[] = [];

  for (const [name, { title, costs }] of Object.entries(STEPS)) {
    const key = `step:${name}`;
    if (held.includes(name)) { well.push(key); continue; }
    // A run that does not say this step says nothing of it.
    const each = runs.map((r) => ({ started: r.started, step: parsed<Record<string, Step>>(r.steps, {})[name] })).filter((r) => r.step !== undefined);
    const last = each.slice(0, STUCK);
    const [latest] = last;
    if (!latest) continue;
    if (last.every((r) => r.step!.outcome === 'ok')) { well.push(key); continue; }
    if (last.length < STUCK || last.some((r) => r.step!.outcome === 'ok') || latest.started - last[STUCK - 1]!.started < STUCK_FOR) { unsure.push(key); continue; }
    const { outcome, left, line } = latest.step!;
    const n = Number(left) || 0;
    const said = name === 'load' ? `Three runs running the site refused ${n ? `${plural(n, 'home')}: ${n === 1 ? 'its' : 'their'} new prices and photos are not seen` : 'part of what was read'}.`
      : `Three runs running it ${outcome === 'skipped' ? 'did not run' : 'stopped before its end'}.${costs(n)}`;
    faults.push({ key, title, said, why: line, ...(name === 'load' && n < MANY_REFUSED ? { quiet: true } : {}) });
  }

  // A run judges up to 90 homes. Next to none, twice, with homes waiting, is judges whose answers are all refused,
  // or a hunt passed over because what it needs could not be read: then the run says no report of it.
  // A run that took no step was no scheduled one: `house load`, by hand, which judges nothing.
  const judged = runs.filter((r) => r.steps !== null).map((r) => ({ started: r.started, reports: parsed<Array<{ judged: number; waiting: number }>>(r.reports, []) }));
  const sum = (i: number, k: 'judged' | 'waiting') => judged[i]!.reports.reduce((n, h) => n + h[k], 0);
  const none = (i: number) => (judged[i]!.reports.length ? sum(i, 'judged') < FEW_JUDGED && sum(i, 'waiting') >= ENOUGH_WAIT
    : judged.slice(i + 1).some((older) => older.reports.length > 0));   // no report, where the runs before it had one
  const stopped = lasting(judged.map((r, i) => ({ fell: none(i), started: r.started })));
  if (stopped) {
    const said = judged[0]!.reports.length && judged[1]!.reports.length ? `The last two runs judged ${sum(1, 'judged')} and ${sum(0, 'judged')} homes, and ${sum(0, 'waiting')} wait.`
      : 'The last two runs judged no home for any hunt.';
    faults.push({ key: 'judging', title: 'The judges have nearly stopped', said });
  } else if (stopped === null || !judged[0]?.reports.length) unsure.push('judging');   // neither once, nor from runs that report nothing
  else well.push('judging');

  if (stuck >= OLD_ADS_FROM) {
    faults.push({ key: 'old-ads', title: 'Homes that are gone stay on your lists', said: `No search has shown ${stuck} homes for ${OLD_ADS_RUNS} runs or more, and they still stand for sale.` });
  } else if (stuck > OLD_ADS_FROM / 2) unsure.push('old-ads');     // a page or two that never can say would hold the alarm for good
  else well.push('old-ads');

  // One push a hunt, however many of its areas are shut: a new town the guidance does not name is seldom shut alone.
  for (const hunt of hunts) {
    const key = `closed:${hunt.id}`;
    const areas = closed.filter((c) => c.hunt === hunt.id).sort((a, b) => b.homes - a.homes || a.area.localeCompare(b.area))
      .map((c) => ({ homes: c.homes, each: parsed<Array<[string, number]>>(c.postcodes, []).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }));
    const [first, ...others] = areas;
    if (!first) { well.push(key); continue; }
    const names = first.each.slice(0, 4).map(([postcode]) => postcode).join(', ') + (first.each.length > 4 ? ` and ${first.each.length - 4} more` : '');
    faults.push({
      key, title: `No home around ${town(first.each[0]![0])}${others.length ? ` and ${plural(others.length, 'other area')}` : ''} gets through`,
      said: `${hunts.length > 1 ? `${hunt.name}: ` : ''}The screener left out all ${first.homes} homes it read there (${names}), and none ever got through.${
        others.map((o) => ` The same around ${town(o.each[0]![0])}: ${o.homes}.`).join('')} Does the guidance name the area?`,
    });
  }
  return { faults, well, unsure };
}
