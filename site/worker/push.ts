// What reaches his phone, and when. The run writes verdicts and health and nothing else; the
// rules here decide what is worth a push. A push is a row in `pushes` before it is a message:
// claimed once under (kind, key), sent when a way takes it (the app or ntfy: the door, below),
// tried again while none does.
// His night is quiet, and the homes of one moment are one push, a run being one
// moment: `sendDue`, once the run's judges are done, when it ends, each hour (of no run still under way) and at 08:00.

import { ntfy, ntfySet, pushWait } from './alarm.ts';
import type { Env } from './env.ts';
import { behind, CAUSES, HISTORY, lastGood, runFaults, sourceFaults, type Cause, type Fault, type HealthPoint, type OldAds, type RunFault } from './faults.ts';
import { SOURCE_LABEL } from './lib/html.ts';
import { municipalityOf } from './lib/places.ts';
import { SITE } from './lib/site-address.ts';
import { moveLines } from './push-line.ts';
import { opportunityText, pushWords } from './push-words.ts';
import {
  claimPush, claimPushes, CRON_MOST, dropUnsentPushes, dueAndDevices, HELD_BACK, lastCollect, healthHistory, holdOwed, holdPush, MOST_HOMES,
  opportunitiesToPush, pruneFailedPages, runHistory, runMarks, settleFaults, settleOwed, settlePush, tidied, tidyPushes, type Due, type Find, type Outcome, type Owed, type RunMarks,
  type Reader, type Sent,
} from './store.ts';
import { appKey, webPush, type Answer, type Device, type Vapid } from './webpush.ts';
export { appKey, SITE };
import { OWNER } from './people.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const HOLD = 60_000;          // how long one sender keeps a push to itself
export const CRON_WAIT = 20_000;     // the longest the hourly check waits for one push: nobody waits for its answer
export const CRON_BUDGET = 35_000;   // after this it starts no new send, so no send outlasts the hold on its push
// The most alarms one pass sends (CRON_MOST): each is two calls to the database, and the rest wait
// for the next pass. The most homes one pass claims for a hunt, and one push tells one person of
// (MOST_HOMES). Both live in store.ts, whose due read takes them.
export { CRON_MOST, MOST_HOMES };
// What one pass may spend. A request may make 50 subrequests on Cloudflare's free
// plan, the database's calls (a batch is one, however many statements it holds) and the network's
// fetches together; past that it fails half-way, and a push that went out but was not marked sent
// goes again. So every pass is given its room by its caller, and starts no message that would not fit.
/** Calls and fetches together, an invocation: 50, less 8 spare. */
export const ROOM = 42;
/** The pass of an ingest after a run's last judge or at its end, or that claims a note: ROOM, less the 30 its own work may take (budget.test.ts BUDGET). */
export const INGEST_ROOM = 12;
/** The hourly job's pass: ROOM, less the most the rest of the job takes. Measured (budget.test.ts):
 *  18, 17 and 18 calls outside its pass in its three common hours, 20 in its costliest, two of each the
 *  push line's (push-line.ts), which most hours is one. The faults of the sources and the runs are read in
 *  four calls and settled in one, however many there are (checkFaults). */
export const CRON_ROOM = 22;
/** Groups, each one person and one hunt, a pass tells. */
export const MOST_TOLD = 4;
/** Web pushes a pass makes: about 0.45 ms of CPU each, of the 10 ms a request has. */
export const MOST_PUSHED = 12;
/** What a pass reads, as dueAndDevices' three statements, counted as three: a margin, not a need. */
const READS = 3;

/** The two jobs of wrangler.jsonc's crons, by the expression that fires them (index.ts
 *  `scheduled`). Every hour at 17 past, the hourly check. At 06:00 and 07:00 UTC, the morning:
 *  one of the two is 08:00 in Brussels in summer, the other in winter (`morning`). */
export const HOURLY = '17 * * * *';
export const MORNING = '0 6,7 * * *';

// ---------------------------------------------------------------- his night

/** His night, on the clocks in Brussels: no push goes out from 22:00 until 08:00. */
export const NIGHT = { from: 22, until: 8 };
let clockface: Intl.DateTimeFormat | undefined;

/** The hour and minute on the clocks in Brussels at `at`, by the zone's own rules: summer time
 *  included, and the mornings the clocks change. */
export function brussels(at: number): { hour: number; minute: number } {
  clockface ??= new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = clockface.formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { hour: part('hour'), minute: part('minute') };
}

/** Whether `at` is in his night. Live it always may be; QUIET_NIGHT 'off' (the tests, and a
 *  local Worker shown the day at night) has none. */
export function night(env: Env, at: number): boolean {
  if (env.QUIET_NIGHT === 'off') return false;
  const { hour } = brussels(at);
  return hour >= NIGHT.from || hour < NIGHT.until;
}

/** When a push claimed at `found` could first go out: then, in his day; at 08:00 after it, in his
 *  night, also the morning the clocks change. How late a push was is counted from here. */
export function firstChance(env: Env, found: number): number {
  if (!night(env, found)) return found;
  const { hour, minute } = brussels(found);
  const hours = hour >= NIGHT.from ? 24 - hour + NIGHT.until : NIGHT.until - hour;
  let at = found - (found % 60_000) + (hours * 60 - minute) * 60_000;
  const h = brussels(at).hour;   // an hour more or less when the clocks changed in the night
  if (h !== NIGHT.until) at += (NIGHT.until - h) * HOUR;
  return at;
}

// ---------------------------------------------------------------- sending

/** Send what is due. Nothing at night: what is due waits, and the first send after 08:00 sends it.
 *  Then the owner's alarms, each on its own, oldest first, at most CRON_MOST; then the homes owed, by
 *  person and hunt, the group with the oldest claim first, at most MOST_TOLD groups: a home alone is its
 *  own push, which opens it; two or more are one push that says how many, the best of them and where the
 *  others are, and opens Today. Each message is taken before it is sent, so an ingest and the cron running
 *  at the same moment send it once, and settled in one call: what it told of goes from what is owed, and
 *  is written down (`sends`). A message no way takes leaves everything it carried due. Which way each goes
 *  is the door's (`deliver`).
 *  `room`: the calls and fetches this pass may make, its own reads included: 3 for what is due, 1 for the
 *  holds of the homes, an alarm 2 calls and a group 1, and a fetch for each device a message goes to, and 1
 *  more where ntfy may carry it (the owner's). A message is not started when it would not fit what is left,
 *  or would take the pass past MOST_PUSHED web pushes: it stays due, for the end of the next run, the next hour or the
 *  morning. An alarm that did not go ends the alarms of the pass: the rest would wait on the same door, and
 *  would take, pass after pass, the room of everyone else's homes.
 *  `budgetMs` is how long the caller will wait in all: no new message starts after it. `waitMs` is how
 *  long one send may take. `alarmsOnly`: the alarms alone, as the run's note asks. */
export async function sendDue(
  env: Env, now: number, room: number, send: typeof fetch = fetch, { budgetMs = Infinity, waitMs = pushWait(env), alarmsOnly = false } = {},
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  if (night(env, now)) return { sent, failed };   // his night: not a call to the database either
  const giveUp = Date.now() + budgetMs;   // by the clock on the wall: `now` is the caller's time, which does not move
  const key = await appKey(env);   // without it no device is tried: ntfy, where it is set, carries the owner's, and nobody else's goes
  const { alarms, owed, readers } = await dueAndDevices(env, now);
  let left = room - READS;
  let pushed = 0;
  const settled = (out: Outcome) => (out.sent ? sent++ : out.dropped ? 0 : failed++);
  for (const p of alarms) {
    const door = doorOf(env, key, readers.get(OWNER), true);
    if (!fetches(door)) break;   // no ntfy, and no device of the owner's yet: the alarms wait for one
    const cost = 2 + fetches(door);
    if (Date.now() >= giveUp || cost > left || pushed + pushes(door) > MOST_PUSHED) return { sent, failed };   // the rest stays due
    left -= cost;
    pushed += pushes(door);
    if (!(await holdPush(env, p.kind, p.key, now, now + HOLD))) { left += cost - 1; pushed -= pushes(door); continue; }   // someone else took it
    const out = await deliver(env, door, { kind: p.kind, title: p.title, message: p.message, click: p.click, found: p.at, items: 1 }, now, send, waitMs);
    await settlePush(env, p.kind, p.key, now, out);
    settled(out);
    if (!out.sent) break;   // its door may take it later: the rest of the alarms wait with it
  }
  if (alarmsOnly) return { sent, failed };
  // The homes owed, by person and hunt, the oldest claim first; as many groups as fit, held in one call.
  const byGroup = new Map<string, Owed[]>();
  for (const o of owed) {
    const k = `${o.person} ${o.hunt}`;
    (byGroup.get(k) ?? byGroup.set(k, []).get(k)!).push(o);
  }
  const oldest = (g: Owed[]) => Math.min(...g.map((o) => o.at));
  const groups = [...byGroup.values()].sort((a, b) => oldest(a) - oldest(b) || a[0]!.person.localeCompare(b[0]!.person) || a[0]!.hunt.localeCompare(b[0]!.hunt));
  left -= 1;   // the holds
  const chosen: Owed[][] = [];
  for (const g of groups) {
    const door = doorOf(env, key, readers.get(g[0]!.person), g[0]!.person === OWNER);
    const cost = 1 + fetches(door);
    if (chosen.length >= MOST_TOLD || cost > left || pushed + pushes(door) > MOST_PUSHED) break;   // it waits for the next pass, and those after it
    left -= cost;
    pushed += pushes(door);
    chosen.push(g);
  }
  if (!chosen.length || Date.now() >= giveUp) return { sent, failed };
  // This pass's hold, its own value: each settle takes the deliveries held by it, wherever a merge moved one
  // while its message was out (store.ts settleOwed). Two passes at one moment differ in it, or hold nothing alike.
  const until = now + HOLD + Math.floor(Math.random() * 1_000);
  const held = new Set((await holdOwed(env, chosen.flat(), now, until)).map((k) => `${k.person} ${k.hunt} ${k.key}`));
  for (const g of chosen) {
    const told = g.filter((o) => held.has(`${o.person} ${o.hunt} ${o.key}`));   // the rest someone else is sending right now
    if (!told.length) continue;
    if (Date.now() >= giveUp) return { sent, failed };   // what is left stays held until the hold lapses, then is due again
    const { person, hunt } = told[0]!;
    // Each reader's own words, from the homes as they are now, and where a tap leads: one home on its hunt's panel,
    // by the key its delivery has now (a merge since its claim moved it to the home that stays); several, Today, or
    // the best of them on that hunt's panel for someone in two or more (push-words.ts).
    const reader = readers.get(person);
    const out = await deliver(env, doorOf(env, key, reader, person === OWNER), {
      kind: 'opportunity', ...pushWords(env, reader, hunt, told, now), found: Math.min(...told.map((h) => h.at)), items: told.length,
    }, now, send, waitMs);
    await settleOwed(env, person, hunt, told.map((h) => h.key), now, out, until);
    settled(out);
  }
  return { sent, failed };
}

// ---------------------------------------------------------------- the door

/** What one message is sent with: the site's key, null without one; its reader's devices proven and not
 *  gone, their own list, so that a device found gone leaves it at once and the rest of the pass does not
 *  try it; and whether ntfy may carry it: the owner's alone, since the topic is the owner's phone, and
 *  only when a topic is set. Without one the owner is told as anyone else is: by the app or not at all. */
interface Door { key: Vapid | null; devices: Device[]; ntfy: boolean }

/** The door to `reader`: their devices, when there is a key to send to them with. */
const doorOf = (env: Env, key: Vapid | null, reader: Reader | undefined, owner: boolean): Door => ({ key, devices: key && reader ? reader.devices : [], ntfy: owner && ntfySet(env) });
/** The web pushes a message through `door` makes. */
const pushes = (door: Door) => door.devices.length;
/** The fetches it may make: a web push a device, and ntfy's one where ntfy may carry it, since the same
 *  pass sends by ntfy when every device refused it for good. */
const fetches = (door: Door) => door.devices.length + (door.ntfy ? 1 : 0);
/** One message, and what it tells of: `found`, the earliest claim, and `items`, how many. */
interface Message { kind: string; title: string; message: string; click: string | null; found: number; items: number }

/** Where a tap on a push leads in the app: the path of its link on this site. Never / alone,
 *  which a launch takes back to the last screen (lib/app.ts reopenTo), and never another site. */
export function tapPath(click: string | null): string {
  const url = new URL(click ?? '/', SITE);
  const path = url.origin === SITE ? url.pathname + url.search : '/';
  return path === '/' ? '/?via=push' : path;
}

/** The door: which way one message goes, chosen as it is sent. By
 *  the app when a device is proven: to every one, and sent when one push service took it. A device
 *  gone is never tried again; when none is left, or every one refused it for good, the message goes
 *  by ntfy in the same pass, where ntfy may carry it, so the owner never gets fewer pushes than before;
 *  for anyone else it is dropped: nobody may get it now. One that may have arrived (429, 5xx, no
 *  answer) stays due, and is not sent by ntfy too. */
async function deliver(env: Env, door: Door, m: Message, now: number, send: typeof fetch, waitMs: number): Promise<Outcome> {
  const id = crypto.randomUUID();
  const sent = (via: 'app' | 'ntfy'): Sent => ({ id, at: now, kind: m.kind, title: m.title, message: m.message, click: m.click, via, found: m.found, items: m.items, endpoint: null });
  const gone: string[] = [];
  if (door.key && door.devices.length) {
    const key = door.key;
    const to = [...door.devices];
    const words = { id, title: m.title, body: m.message, url: tapPath(m.click) };
    const answers = await Promise.all(to.map((d) => webPush(key, d, words, now, send, waitMs).catch((err: unknown): Answer => {
      const host = new URL(d.endpoint).host;
      const said = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).split(d.endpoint).join('[device]');
      console.error({ message: 'web push failed', host, error: said.slice(0, 200) });
      return 'later';
    })));
    to.forEach((d, i) => answers[i] === 'gone' && gone.push(d.endpoint));
    for (const g of gone) {   // out of the reader's own list
      const i = door.devices.findIndex((d) => d.endpoint === g);
      if (i >= 0) door.devices.splice(i, 1);
    }
    if (answers.includes('taken')) return { sent: sent('app'), gone };
    if (answers.includes('later')) return { sent: null, gone };
  }
  if (!door.ntfy) return { sent: null, gone, dropped: true };
  // By ntfy, a message of homes opens Today, whatever it tells of: anyone who reads the topic could open
  // a home's link, and a home's link opened with no session shows its street (index.ts, previews.ts). An
  // alarm keeps its own link, which names no home.
  const click = m.kind === 'opportunity' ? `${SITE}/?via=push` : m.click;
  try {
    if (await ntfy(env, { title: m.title, message: m.message, ...(click ? { click } : {}) }, send, waitMs)) return { sent: { ...sent('ntfy'), click }, gone };
  } catch (err) {
    // By the error's name alone: a failed fetch can quote its address, which holds the topic (alarm.ts).
    console.error({ message: 'ntfy failed', error: err instanceof Error ? err.name : typeof err });
  }
  return { sent: null, gone };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Claim a push for every home that became an opportunity in a hunt whose taste is taught, at that hunt's line, moved
 *  first to where its share puts it (push-line.ts), at most `limit` in all: its read and one batch, however many hunts,
 *  and the line's read, with a batch when it moves. A line that could not be moved holds no push back. Each is timed
 *  from this pass, also at night, when it is sent later (the home is unread from its claim: store.ts
 *  unreadMarks). Nothing of a hunt not taught; what its people saw while teaching it was claimed at that
 *  moment, so only what is news to them is left. Its link says it is the push's (?via=push): an open from it
 *  is told apart from the other opens. */
export async function claimOpportunities(env: Env, now: number, limit: number = MOST_HOMES): Promise<number> {
  await moveLines(env, now).catch((err: unknown) => console.error({ message: 'the push line stayed', error: err instanceof Error ? err.message : typeof err }));
  const finds = await opportunitiesToPush(env, limit);
  return claimPushes(env, finds.map((f) => ({ hunt: f.hunt, kind: 'opportunity', key: f.id, ...opportunityText(f), click: `${SITE}/p/${f.id}?via=push` })), now);
}

const stamp = (at: number) => `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** "No run finished for 24 h", once per silence. A run that started and never said it was done
 *  does not count as a run: that is the silence this alarm exists for. */
export async function checkRuns(env: Env, now: number, marks?: RunMarks): Promise<'quiet' | 'alarmed' | 'already' | 'never-ran'> {
  const { done, first, newest } = marks ?? await runMarks(env);
  if (!first || !newest) return 'never-ran';
  if (now - (done ?? first).at <= DAY) return 'quiet';
  const stalled = newest.id !== done?.id && newest.at > (done?.at ?? 0);
  const message = [
    done ? `The last run to finish ended ${stamp(done.at)}.` : `No run has finished yet. The first started ${stamp(first.at)}.`,
    stalled && done ? `One started ${stamp(newest.at)} and did not finish.` : '',
    'Nothing has been checked since.',
  ].filter(Boolean).join(' ');
  const claimed = await claimPush(env, {
    kind: 'silence', key: done?.id ?? 'none', title: 'house-hunt: no run finished for 24 h', message, click: `${SITE}/health`,
  }, now);
  return claimed ? 'alarmed' : 'already';
}

const SILENT = 36 * HOUR;   // two scheduled runs missed

/** "Nothing collected for 36 h", once per silence. Runs that finish without reading a source
 *  (one that only judged; one whose collecting died before it reported) hold off the 24 h alarm
 *  above and blame no source, so without this the watcher could stop watching and say nothing. */
export async function checkCollect(env: Env, now: number): Promise<'quiet' | 'alarmed' | 'already' | 'never'> {
  const last = await lastCollect(env);
  if (!last) return 'never';
  if (now - last.at <= SILENT) {
    await dropUnsentPushes(env, 'silence', 'collect:%');
    return 'quiet';
  }
  const claimed = await claimPush(env, {
    kind: 'silence', key: `collect:${last.id}`, title: 'house-hunt: nothing collected for 36 h',
    message: `The last run that read a source started ${stamp(last.at)}. No run since then read one, so no new listing has been seen.`,
    click: `${SITE}/health`,
  }, now);
  return claimed ? 'alarmed' : 'already';
}

const MISSING_FOR = 6;   // runs, three days of them

export interface SourceState {
  source: string;
  /** What is wrong with it, in a sentence or two; null when nothing is. */
  problem: string | null;
  /** The same, a cause at a time, and the causes its newest runs show to be well (faults.ts). */
  faults: Fault[];
  well: Cause[];
  /** What its ads give much less often than another portal's (faults.ts): said on the Health page, never pushed. */
  behind: string | null;
  /** How its newest run ended. */
  outcome: string;
  /** When the run it last answered OK in started; null if none in about ten days. */
  last_ok: number | null;
  /** When the run it last answered in started: when it was last read. */
  checked: number;
}

/** How each source is doing, by the rules that decide the alarm (faults.ts): for a screen to say "all
 *  sources fine" or name the one that is not. Reads only; claims and pushes nothing.
 *  `runsFaulty`: an alarm about the runs themselves stands, which no source's row shows.
 *  `checked` is when the last run that read the sources started (store.ts lastCollect): a run
 *  that only judged is no check, and one that collects then judges for hours read them at its start. */
export async function sourceReport(env: Env, now: number): Promise<{ checked: number | null; sources: SourceState[]; runsFaulty: boolean }> {
  const bySource = new Map<string, HealthPoint[]>();
  const { rows: history, lastDone, searchChanged, runsFaulty } = await healthHistory(env);
  for (const row of history) {
    const rows = bySource.get(row.source) ?? [];
    if (rows.length < HISTORY) rows.push(row);
    bySource.set(row.source, rows);
  }
  // A source the last six runs did not read is one no longer read: it was said when it went missing, and it goes.
  const since = (rows: HealthPoint[]) => new Set(history.filter((h) => h.started > rows[0]!.started).map((h) => h.started)).size;
  const read = [...bySource].filter(([, rows]) => since(rows) <= MISSING_FOR);
  const beside = behind(new Map(read), (source) => SOURCE_LABEL[source] ?? source);
  const sources = read.map(([source, rows]): SourceState => {
    const { faults, well } = sourceFaults(rows, now, lastDone, searchChanged);
    return {
      source, problem: faults.map((f) => f.said).join(' ') || null, faults, well, behind: beside.get(source) ?? null, outcome: rows[0]!.outcome,
      last_ok: lastGood(rows)?.started ?? null, checked: rows[0]!.started,
    };
  }).sort((a, b) => a.source.localeCompare(b.source));
  return { checked: lastDone, sources, runsFaulty };
}

/** What a push of a source's fault is titled, by its cause. */
const TITLE: Record<Cause, (name: string, f: Fault) => string> = {
  down: (name) => `${name} needs a look`, page: (name) => `${name}'s pages changed`, misses: (name) => `${name} misses homes`,
  parts: (name, f) => `${name} cannot read ${f.towns} town${f.towns === 1 ? '' : 's'}`, fields: (name) => `${name} needs a look`,
};

/** What is wrong with the runs though each ended "done" (faults.ts): for the Health page and the alarm. Reads only. */
export async function runReport(env: Env): Promise<{ faults: RunFault[]; well: string[]; unsure: string[]; old: OldAds }> {
  const { runs, closed, hunts, old } = await runHistory(env);
  return { ...runFaults(runs, closed, hunts, municipalityOf, old.stuck, HELD_BACK), old };
}

/** Claim a push for each fault of a source and of the runs, once per breakage and cause: the claim is dropped when
 *  the newest runs show that cause well again, so the next breakage pushes again. Returns the troubled sources, and
 *  the run's faults by their keys. */
export async function checkFaults(env: Env, now: number): Promise<{ sources: string[]; run: string[] }> {
  const [{ sources }, run] = await Promise.all([sourceReport(env, now), runReport(env)]);
  const key = (source: string, cause: Cause) => (cause === 'down' ? source : `${source}:${cause}`);
  await settleFaults(env, {
    claims: [
      ...sources.flatMap((s) => s.faults
        // A town it never reads to the end is no news beside most of the search: it is said once that is put right.
        .filter((f) => f.cause !== 'parts' || !s.faults.some((other) => other.cause === 'misses'))
        .map((f) => ({ key: key(s.source, f.cause), title: `house-hunt: ${TITLE[f.cause](SOURCE_LABEL[s.source] ?? s.source, f)}`, message: f.said }))),
      ...run.faults.filter((f) => !f.quiet).map((f) => ({ key: f.key, title: `house-hunt: ${f.title}`, message: f.said })),
    ],
    well: [...sources.flatMap((s) => s.well.map((cause) => key(s.source, cause))), ...run.well],
    // Not a fault by the rules, and not well either (bad once, a quiet mail day, a run that found no new
    // mail and so read none): the same breakage may still be going on, so an alarm that was sent stays
    // claimed. One that is still waiting to be sent would no longer be true.
    unsure: [...sources.flatMap((s) => CAUSES.filter((c) => !s.well.includes(c) && !s.faults.some((f) => f.cause === c)).map((c) => key(s.source, c))), ...run.unsure],
  }, `${SITE}/health`, now);
  return { sources: sources.filter((s) => s.problem).map((s) => s.source), run: run.faults.map((f) => f.key) };
}

/** How the jobs nobody waits for send: a push may take 20 s, and none starts after 35 s. */
const unwatched = (env: Env) => ({ budgetMs: CRON_BUDGET, waitMs: Math.min(5 * pushWait(env), CRON_WAIT) });

/** Everything the hourly cron does. At night it checks and claims as by day, and sends nothing. */
export async function cron(env: Env, now: number, send: typeof fetch = fetch) {
  const marks = await runMarks(env);
  const silence = await checkRuns(env, now, marks);
  const collect = await checkCollect(env, now);
  const { sources, run } = await checkFaults(env, now);
  // A run under way tells of its homes itself, in one push (api.ts): told of here too, a backlog's two hours of judging
  // were a push an hour. One that died holds the site until its lease runs out; the hour after, what it left is told of here.
  if (marks.held === null || marks.held <= now) await claimOpportunities(env, now, MOST_HOMES);
  await pruneFailedPages(env, now - 30 * DAY);
  await tidyPushes(env, now);   // the hourly job alone: every pass's due read leaves out what it drops
  const sent = await sendDue(env, now, CRON_ROOM, send, unwatched(env));
  // Last, and never in the way of the checks and the sending above: a home with no key yet,
  // or one made by older rules, gets its key (lib/address.ts). A failure is logged and said here.
  const tidy = (await tidied(env)) ? 'ok' : 'failed';
  return { silence, collect, sources, run, tidy, ...sent };
}

/** The morning: at 08:00 in Brussels, what his night held goes out at once, not with the hourly
 *  check at 08:17. Its triggers are 06:00 and 07:00 UTC (MORNING); the one that finds another hour
 *  in Brussels (07:00 in winter, 09:00 in summer) does nothing, not even a call to the database.
 *  It sends what is due and nothing else: no check, no claim, no identity pass. */
export async function morning(env: Env, now: number, send: typeof fetch = fetch): Promise<{ sent: number; failed: number }> {
  if (brussels(now).hour !== NIGHT.until) return { sent: 0, failed: 0 };
  return sendDue(env, now, ROOM, send, unwatched(env));
}
