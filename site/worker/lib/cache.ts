// What every page view used to compute anew, computed once per change instead. Where a score or a
// price per m² sits among his homes, which pairs of ads wait, which pairs are about a home, the
// lists: each changes only when the run writes or he answers, and a page view only reads it.
//
// Counters say what changed. The site's (data_version): `data` moves
// with every write of homes, ads, verdicts or pairs (the run's, the hourly tidying's, the answers
// about pairs of ads), and `news` with every event that is news on a home. Each hunt's own
// (hunt_versions): `answers` moves with every answer of the hunt's about a home (yes, no, Undo,
// its shortlist) and with its numbers. READS below says which writes those are. Each number is kept
// with the counters it was computed at (`cached`), and is read only while they still stand: a write
// moves its counter in the same batch as the change itself, so the next page view computes the
// number anew. A number computed while a write lands is kept under the older counter, never the
// newer: at worst it is computed once more.
//
// But for a run at work (changedByRun). It writes about every 45 seconds, for hours, and working out
// anew what a page keeps reads tens of thousands of rows, of the five million a day the free plan allows: so its writes move `data` every
// 15 minutes at most, and all it wrote by then shows at once. When it says its judges are done, when it ends, and when it
// joins two homes or settles that two are not one, `data` moves at once; and his own answers always show at the next view,
// with all a run wrote before them in every list of his hunt. Until it moves, each number stays as it was when first
// worked out: two pages of one list, first looked at ten minutes apart, can differ by what the run wrote in between. A
// home's own page reads the home as it is now, but what it says of others (where its score and its price sit among them,
// which ads may be the same home) is kept like a list.
//
// What a person has read in a hunt (store.ts huntsMarks) is kept under counters of its own: the
// hunt's `pushed`, which moves with every push of an opportunity to it, and the reader's own `unread`
// (reader_versions), which moves with each of their opens and actions in the hunt; never with another
// member's, which change nobody's Unread but theirs. What another member does that changes it (an
// answer, an overrule, a step) moves the hunt's `answers`. The database moves these itself, by
// triggers, in the very statement that writes, as it moves `news`: no write of the Worker or of the run
// says so, or can forget to. (A hunt's own `unread` still moves with every open and action in
// it. Nothing here reads it.)
//
// A number of a hunt (ofHunt) is kept under the site's counters and that hunt's, so an answer or an
// open in one hunt leaves every other hunt's numbers kept; a number of the whole site, under `data`.
//
// A number is kept under the deploy that worked it out, too (buildOf): a deploy may change what a
// number holds, and a number kept by the code before
// it would be read as it was until the next write. The first look after a deploy works it out anew.
//
// Reading a number costs three rows: the site's counters, the hunt's, and the number (two for a
// number of the whole site); a reader's Unread four, with their own counter.

import type { Env } from '../env.ts';

/** What a number depends on: the run's data and the answers about pairs (`data`), or that and the
 *  hunt's answers about homes too (`answers`), or all that, the news, the hunt's pushes and what its
 *  reader has read (`unread`: a reader's Unread, `h:<hunt>:unread:<person>`), or a hunt's answers and
 *  the homes' hours of sun (`sun`: a list sorted or filtered by them). Only a number of a hunt
 *  depends on more than `data`, and a number of a hunt always does (huntOfKey). */
export type On = 'data' | 'answers' | 'unread' | 'sun';

/** What the kept numbers read, by the counter a write to it moves: a whole table, or one column
 *  of a table. A row added or taken away moves the counter of its table; a column changed, the
 *  counter of that column, else of its table, else none (the reason for an answer is read by no
 *  kept number). A write of the Worker to any of these says so in the same batch (changed): to
 *  `answers`, the counter of the row's own hunt (`hunts`: the row is the hunt). The tests hold
 *  every write to this (lib/testdb.ts). A number kept here reads nothing else, but for what a hunt
 *  has read (`unread`), which also reads its opens and actions, the pushes of opportunities and
 *  the events that are news: writes the database says itself. */
export const READS: Record<'data' | 'answers', string[]> = {
  data: ['properties', 'listings', 'verdicts', 'match_candidates', 'joins'],
  answers: ['steps',
    'reactions.property_id', 'reactions.at', 'reactions.thumb', 'reactions.undone_at', 'reactions.undone_by',
    'reactions.verdict_id',   // the verdict answered on: how the judges do (judges.ts)
    'hunts.stations',         // a hunt's numbers (numbers.ts): no kept number reads them yet, and the first that does is held to them
    'hunts.places'],          // a hunt's places (lib/places.ts): a Save moves `answers`, and every kept number that reads them is held to it
};

/** The statement that says what changed: put it last in the write's batch. `data` is the site's;
 *  `answers` the hunt's. What a reader has read, the hunt's pushes and `news` the database moves itself. */
export function changed(db: D1Database, what: 'data'): D1PreparedStatement;
export function changed(db: D1Database, what: 'answers', hunt: string): D1PreparedStatement;
export function changed(db: D1Database, what: 'data' | 'answers', hunt?: string): D1PreparedStatement {
  return what === 'data' ? db.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`)
    : db.prepare(`UPDATE hunt_versions SET answers = answers + 1 WHERE hunt_id = ?`).bind(hunt);
}

/** How long after the last time a run's writes reached the lists the next may, while it works. */
export const BEHIND_AT_MOST = 15 * 60_000;

/** The statement a batch of a run says it with, the last of the batch: whether it `wrote` what the kept numbers read, and
 *  whether they are to show it at once (its judges are done, it ended, or it joined two homes or settled that two are not
 *  one). Else `data` moves when it last did BEHIND_AT_MOST ago or longer, and what is written until then waits
 *  (`behind`). A batch that wrote nothing moves it for what waits, once that long has passed; the hourly job (store.ts
 *  tidyPushes) for all that waits: a run's last steps send no batch (its sun, its rooms), and one that stopped sends none. */
export function changedByRun(db: D1Database, now: number, wrote: boolean, atOnce: boolean): D1PreparedStatement {
  const move = 'UPDATE data_version SET data = data + 1, moved_at = ?1, behind = 0 WHERE one = 1';
  if (atOnce) return db.prepare(wrote ? move : `${move} AND behind = 1`).bind(now);
  return db.prepare(wrote ? `UPDATE data_version SET data = data + (moved_at <= ?2), behind = (moved_at > ?2), moved_at = CASE WHEN moved_at <= ?2 THEN ?1 ELSE moved_at END WHERE one = 1`
    : `${move} AND behind = 1 AND moved_at <= ?2`).bind(now, now - BEHIND_AT_MOST);
}

/** The key of a number that reads a hunt's rows (its answers, steps, verdicts or what it has read):
 *  the hunt's id first, so one hunt's number is never read for another, and it is kept under that
 *  hunt's own counters (hunt_versions): an answer or an open in one hunt leaves every other hunt's
 *  numbers kept. Data the run writes, and news on a home, have every hunt's worked out anew. */
export const ofHunt = (hunt: string, key: string): string => `h:${hunt}:${key}`;

/** The hunt a key is a number of (ofHunt), or null for a number of the whole site. A number of the
 *  whole site is kept on `data` alone; a number of a hunt never is, as it reads the hunt's rows. */
export function huntOfKey(key: string, on: On): string | null {
  const hunt = /^h:([^:]+):/.exec(key)?.[1] ?? null;
  if (hunt === null && on !== 'data') throw new Error(`${key}: only a number of a hunt is kept on its ${on} (ofHunt names the hunt)`);
  if (hunt !== null && on === 'data') throw new Error(`${key}: a number of a hunt is kept on its answers, or what it has read, never on the data alone`);
  return hunt;
}

/** The deploy that runs, as the start of the version a number is kept under: its id and a space; none in the tests. */
export const buildOf = (env: Pick<Env, 'BUILD'>): string => (env.BUILD?.id ? `${env.BUILD.id} ` : '');

/** A number of a hunt's answers (versionOf), over the site's counters `c` and the hunt's `v`: the deploy
 *  (?2, buildOf), then `data` and the hunt's `answers`. */
const READ_HUNT = `SELECT c.data AS d, v.answers AS a, NULL AS n, NULL AS p, NULL AS r, k.value FROM data_version c
  JOIN hunt_versions v ON v.hunt_id = ?3
  LEFT JOIN cached k ON k.key = ?1 AND k.version = ?2 || 'd' || c.data || 'a' || v.answers
  WHERE c.one = 1`;
/** The counters a reader's Unread in a hunt is kept under, as SQL over the site's `c`, the hunt's `v`
 *  and the reader's own `r` (a missing row is 0), the hunt and the person bound where it says. */
const READER = `c.data AS d, v.answers AS a, c.news AS n, v.pushed AS p, COALESCE(r.unread, 0) AS r`;
const READER_FROM = (hunt: string, person: string) => `FROM data_version c
  JOIN hunt_versions v ON v.hunt_id = ${hunt}
  LEFT JOIN reader_versions r ON r.hunt_id = ${hunt} AND r.person_id = ${person}`;
/** A reader's Unread in a hunt: the deploy (?2), then `data`, the hunt's `answers`, `news`, the hunt's
 *  `pushed` and the reader's own `unread`. Four rows. */
const READ_UNREAD = `SELECT ${READER}, k.value ${READER_FROM('?3', '?4')}
  LEFT JOIN cached k ON k.key = ?1 AND k.version = ?2 || 'd' || c.data || 'a' || v.answers || 'n' || c.news || 'p' || v.pushed || 'r' || COALESCE(r.unread, 0)
  WHERE c.one = 1`;
/** A number of the whole site: the deploy (?2), then `data`. */
const READ_SITE = `SELECT c.data AS d, NULL AS a, NULL AS n, NULL AS p, NULL AS r, k.value FROM data_version c
  LEFT JOIN cached k ON k.key = ?1 AND k.version = ?2 || 'd' || c.data
  WHERE c.one = 1`;
/** A number of a hunt that reads the homes' sun: as READ_HUNT, then the sun's own counter, which the run's writes move, and when a
 *  person last set a room by hand, which moves no counter (lib/sun.ts moved). Its own counters, so the hours of sun the run writes all
 *  through the day leave every other list kept. Four rows. */
const SUN = `c.sun || '.' || COALESCE(t.at, 0)`;
const READ_SUN = `SELECT c.data AS d, v.answers AS a, NULL AS n, NULL AS p, NULL AS r, ${SUN} AS s, k.value FROM data_version c
  JOIN hunt_versions v ON v.hunt_id = ?3 JOIN (SELECT MAX(at) AS at FROM sun_set) t
  LEFT JOIN cached k ON k.key = ?1 AND k.version = ?2 || 'd' || c.data || 'a' || v.answers || 's' || ${SUN}
  WHERE c.one = 1`;
const STORE = `INSERT INTO cached (key, version, value, at) VALUES (?1, ?2, ?3, ?4)
  ON CONFLICT(key) DO UPDATE SET version = excluded.version, value = excluded.value, at = excluded.at`;

/** The number under `key`, computed by `compute` when the counters it depends on have moved
 *  since it was last kept. `compute` reads through `env` like any other read of the page. */
export async function once<T>(env: Env, key: string, on: On, compute: () => Promise<T>, now = Date.now()): Promise<T> {
  const build = buildOf(env);
  const got = await keptRead(env.DB, key, on, build).first<Kept>();
  if (got?.value != null) return JSON.parse(got.value) as T;
  const value = await compute();
  if (got) await keep(env.DB, key, versionOf(on, got, build), value, now);
  return value;
}

/** The counters, and the number kept under `key` while they stand (null when none is): the site's
 *  `data`; the hunt's `answers` (null for a number of the whole site); and for a reader's Unread, the
 *  site's `news`, the hunt's `pushed` and the reader's own `unread` (null for any other number); and `s`, what
 *  the homes' sun stood at, for a number that reads it. */
export interface Kept { d: number | null; a: number | null; n: number | null; p: number | null; r: number | null; s?: string | null; value: string | null }

/** The key of a reader's Unread in a hunt (store.ts huntsMarks): kept on `unread`. */
export const marksKey = (hunt: string, person: string): string => ofHunt(hunt, `unread:${person}`);

/** The statement that reads the number kept under `key` by this deploy (`build`: buildOf), and the
 *  counters it is read under: a number of a hunt with that hunt's (huntOfKey, which refuses a key
 *  and a dependence that do not go together). */
export function keptRead(db: D1Database, key: string, on: On, build: string): D1PreparedStatement {
  const hunt = huntOfKey(key, on);
  if (hunt === null) return db.prepare(READ_SITE).bind(key, build);
  if (on === 'answers' || on === 'sun') return db.prepare(on === 'sun' ? READ_SUN : READ_HUNT).bind(key, build, hunt);
  const reader = /^h:[^:]+:unread:([^:]+)$/.exec(key)?.[1];
  if (reader === undefined) throw new Error(`${key}: only a reader's Unread is kept on what they have read (marksKey)`);
  return db.prepare(READ_UNREAD).bind(key, build, hunt, reader);
}

/** The counters a reader's Unread in a hunt is kept under as one row, to read in the same batch as a
 *  write that moves one of them (their open). */
export function counters(db: D1Database, hunt: string, person: string): D1PreparedStatement {
  return db.prepare(`SELECT ${READER} ${READER_FROM('?1', '?2')} WHERE c.one = 1`).bind(hunt, person);
}

/** The version a number that depends on `on` is kept under by this deploy (`build`: buildOf), at these counters; null
 *  when one is missing. As READ_HUNT, READ_UNREAD, READ_SUN and READ_SITE write it in SQL. */
export function versionOf(on: On, c: Pick<Kept, 'd' | 'a' | 'n' | 'p' | 'r' | 's'>, build: string): string | null {
  if (c.d == null || (on !== 'data' && c.a == null) || (on === 'unread' && (c.n == null || c.p == null || c.r == null)) || (on === 'sun' && c.s == null)) return null;
  return build + (on === 'data' ? `d${c.d}` : on === 'answers' ? `d${c.d}a${c.a}` : on === 'sun' ? `d${c.d}a${c.a}s${c.s}` : `d${c.d}a${c.a}n${c.n}p${c.p}r${c.r}`);
}

/** Keeps `value` under `key` at `version`. Kept well inside a row of D1 (2 MB, and a character
 *  may take three bytes): one larger is worked out each time rather than fail the reads it is
 *  sent with (lib/db.ts). */
export async function keep(db: D1Database, key: string, version: string | null, value: unknown, now: number): Promise<void> {
  const text = JSON.stringify(value);
  if (version !== null && text.length <= KEPT_AT_MOST) await db.prepare(STORE).bind(key, version, text, now).run();
}
export const KEPT_AT_MOST = 500_000;
