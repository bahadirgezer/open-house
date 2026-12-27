// Pushes by share: the owner says how good a home must be as a share of all the
// homes the judges have read, and the site keeps the score that share comes to (`hunts.alert_floor`, the line). A score
// means something else whenever the judges change; a share does not.
//
// The step below runs before every claim (push.ts claimOpportunities). It goes up as far as it must at once, since too many
// pushes are what the share is there to stop, and spares every push already claimed. It comes down one point at a time, once
// a day at most, and holds what that brings in: a line that comes down pushes nothing old, only what the judges first called
// an opportunity in the last two days. It never stands above the highest score there is, so some home can always be news. Only when hardly anything passes
// any more, as after a day of scores gone wrong and put right, does it come back at once: a line far too high is silence.
//
// A home judged again goes back to the assessor before its next final call, and after a change of judge the best homes go
// first (house/judge.py _group). So while a run is under way, and after one that had more to call than it could, the finals
// alone say too little: the line never comes down during a run, and counts the opportunities that wait for their call.

import type { Env } from './env.ts';
import { changed } from './lib/cache.ts';
import { ALERT_FLOOR } from './store.ts';

/** What the owner can choose, the best so many of a hundred; 100 is every opportunity. Four and no slider: scores are whole
 *  numbers, and 4%, 5% and 6% can push the very homes that 3% does. */
export const SHARES = [1, 3, 7, 100] as const;
export type Share = (typeof SHARES)[number];
/** Under this many homes a share is a handful, and one home moves it: the line stays where it is. */
export const POOL_LEAST = 500;
const HOUR = 3_600_000, DAY = 24 * HOUR;

/** A hunt's homes whose photos a judge read: how many, the final calls' opportunities among them by score, and by the
 *  assessor's score those that wait for their final call. */
export interface Pool { homes: number; scores: Map<number, number>; waiting?: Map<number, number> }
const from = (scores: Map<number, number> | undefined, line: number): number => { let n = 0; for (const [score, k] of scores ?? []) if (score >= line) n += k; return n; };
/** What passes at a line, and what may once the calls that wait are made. */
const passes = (pool: Pool, line: number): number => from(pool.scores, line);
const mayPass = (pool: Pool, line: number): number => from(pool.scores, line) + from(pool.waiting, line);
/** Whether `n` homes are more than the share and a third of it again (4% for 3%): the room between going up and coming down, so
 *  that a line does not go back and forth over one home. */
const tooMany = (n: number, pool: Pool, share: Share): boolean => n * 300 > pool.homes * share * 4;
/** Whether they are no more than the share and a sixth of it (3,5% for 3%): the line may come down to there (at
 *  the share itself, a stricter judge would leave it a point too high for weeks). */
const fits = (n: number, pool: Pool, share: Share): boolean => n * 600 <= pool.homes * share * 7;
const all = (pool: Pool): number[] => [...pool.scores.keys(), ...(pool.waiting?.keys() ?? [])];
const least = (pool: Pool): number => Math.min(100, ...all(pool));
/** The highest score there is, or `line` where there is none. */
const highest = (pool: Pool, line: number): number => (all(pool).length ? Math.max(...all(pool)) : line);

/** Whether hardly anything passes: less than a third of the share. The line then comes down at once, not a point a day. */
export const silent = (pool: Pool, line: number, share: Share): boolean => share === 100 || (pool.homes >= POOL_LEAST && mayPass(pool, line) * 300 < pool.homes * share);
/** Where the line goes from `line`: up until no more than the share and a third pass, but never above the highest score there
 *  is, whatever share of the homes stands on it; else down while what may then pass still
 *  fits in the share and there is anything under it to let in, one point, or as far as that goes when hardly anything passes. */
export function step(pool: Pool, line: number, share: Share): number {
  if (share === 100) return 0;
  if (pool.homes < POOL_LEAST) return line;
  const top = highest(pool, line);
  let to = Math.min(line, top);
  while (to < top && tooMany(passes(pool, to), pool, share)) to++;
  if (to > line) return to;
  const far = silent(pool, line, share);
  do { if (to <= least(pool) || !fits(mayPass(pool, to - 1), pool, share)) break; to--; } while (far);
  return to;
}
/** The line a share just chosen starts at: the lowest the step would leave where it is, and no lower than the lowest score there
 *  is. With too few homes to tell, the line as it is, or where every hunt starts for one that had none. */
export function lineFor(pool: Pool, line: number, share: Share): number {
  if (share === 100) return 0;
  if (pool.homes < POOL_LEAST) return line || ALERT_FLOOR;
  const low = Math.min(ALERT_FLOOR, least(pool));
  let to = 100;
  while (to > low && !tooMany(mayPass(pool, to - 1), pool, share)) to--;
  return Math.min(to, highest(pool, to));
}

/** The share a form says, or null. */
export const cleanShare = (raw: unknown): Share | null => SHARES.find((s) => String(s) === String(raw ?? '')) ?? null;

// ---------------------------------------------------------------- the database

/** The postcodes each hunt searches now, one key a pair. */
const SEARCHED = `SELECT s.hunt_id || ':' || j.value FROM scopes s, json_each(s.json, '$.postcodes') j WHERE s.version = (SELECT MAX(n.version) FROM scopes n WHERE n.hunt_id = s.hunt_id)`;
/** A verdict `v` of a home `p` that the pool holds: the hunt's current one, by a judge of the photos, on a home for sale that is
 *  no other's, in a postcode the hunt searches: one it no longer does is watched by nobody, and stays for sale with the score
 *  it had. The search's price and its places' limits are left out, so that changing those moves no line. */
const HELD = `v.current = 1 AND v.stage IN ('assess', 'final') AND p.status = 'for_sale' AND p.merged_into IS NULL AND v.hunt_id || ':' || p.postcode IN (${SEARCHED})`;
const POOL = (hunt: string) => `(SELECT COUNT(*) FROM verdicts v JOIN properties p ON p.id = v.property_id WHERE v.hunt_id = ${hunt} AND ${HELD})`;
/** Its opportunities by score: the final calls', and those that wait for theirs. */
const SCORES = (hunts: string) => `SELECT v.hunt_id, v.score, SUM(v.stage = 'final') AS n, SUM(v.stage <> 'final') AS waiting FROM ${hunts} CROSS JOIN verdicts v JOIN properties p ON p.id = v.property_id
      WHERE v.hunt_id = o.id AND ${HELD} AND v.tier = 'opportunity' GROUP BY v.hunt_id, v.score`;
interface ScoreRow { score: number | null; n: number; waiting: number }
const poolOf = (homes: number, rows: ScoreRow[]): Pool => {
  const by = (key: 'n' | 'waiting') => new Map(rows.filter((r) => r.score !== null && r[key] > 0).map((r) => [r.score!, r[key]]));
  return { homes, scores: by('n'), waiting: by('waiting') };
};

/** Moves a hunt's line from `from` (what it was when this was worked out: moved meanwhile, it stays) to `to`. A lower one
 *  pushes nothing old: before it moves, every home with a final verdict in that hunt, its current one or one
 *  before it, that the new line reaches and the old one did not, is held, at `now`, whatever the home is then (under option,
 *  passed on, turned down, joined to another, or back at the assessor for its next call), as markCalibrated marks what a hunt held when taught: sent and saying nothing, so it makes no delivery, no news on Today and
 *  no alert. `since`: only one first called before then; a home called for the first time since is still news. Each hold keeps the line before it (`held_below`), so that a home judged again at that line or more, which that
 *  line would have pushed, is news again (store.ts opportunitiesToPush); a hold already there rises to it. */
export const lineStatements = (db: D1Database, hunt: string, from: number, to: number, now: number, since: number | null = null): D1PreparedStatement[] => [
  db.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, held_below)
    SELECT DISTINCT ?1, 'opportunity', v.property_id, ?3, ?3, 'Held at a lower floor', '', h.alert_floor FROM verdicts v JOIN hunts h ON h.id = v.hunt_id
    WHERE v.hunt_id = ?1 AND h.alert_floor = ?4 AND v.current IN (0, 1) AND v.stage = 'final' AND v.tier = 'opportunity' AND v.score >= ?2 AND v.score < h.alert_floor
      AND (?5 IS NULL OR EXISTS (SELECT 1 FROM verdicts f WHERE f.hunt_id = ?1 AND f.property_id = v.property_id AND f.stage = 'final' AND f.at < ?5))
    ON CONFLICT (kind, key, hunt_id) DO UPDATE SET held_below = excluded.held_below WHERE pushes.held_below < excluded.held_below`).bind(hunt, to, now, from, since),
  db.prepare('UPDATE hunts SET alert_floor = ?1, line_down = CASE WHEN ?1 < ?2 THEN ?3 ELSE line_down END WHERE id = ?4 AND alert_floor = ?2').bind(to, from, now, hunt),
  changed(db, 'answers', hunt),
];

interface LineRow extends ScoreRow { hunt: string; share: Share; line: number; down: number | null; homes: number; anew: number; data: number; running: number }
/** The step, for every taught hunt with a share, and any other whose line is not yet where its choice puts it, in one call; two
 *  when a line moves or a pool was counted anew, three when it is counted again before a line moves. On every pass it reads the opportunities, by their index (verdicts_current),
 *  some 250 homes in a hunt of 2.000; the pool, all 2.000 of them, only after the site's data changed, and once an hour at most. */
export async function moveLines(env: Env, now: number): Promise<void> {
  const { results } = await env.DB.prepare(`WITH t AS MATERIALIZED (
      SELECT h.id, h.push_share, h.alert_floor, h.line_down, h.pool, d.data, h.pool IS NULL OR (h.pool_data <> d.data AND h.pool_at <= ?1) AS anew,
        EXISTS (SELECT 1 FROM runs r WHERE r.status = 'running' AND r.lease_until > ?2) AS running
      FROM hunts h JOIN data_version d ON d.one = 1 WHERE h.calibrated_at IS NOT NULL AND (h.push_share < 100 OR h.alert_floor > 0)),
    c AS MATERIALIZED (SELECT t.*, CASE WHEN t.anew THEN ${POOL('t.id')} ELSE t.pool END AS homes FROM t)
    SELECT c.id AS hunt, c.push_share AS share, c.alert_floor AS line, c.line_down AS down, c.homes, c.anew, c.data, c.running, s.score, COALESCE(s.n, 0) AS n, COALESCE(s.waiting, 0) AS waiting
    FROM c LEFT JOIN (${SCORES('t AS o')}) s ON s.hunt_id = c.id`).bind(now - HOUR, now).all<LineRow>();
  const hunts = [...new Set(results.map((r) => r.hunt))].map((hunt) => {
    const rows = results.filter((r) => r.hunt === hunt), h = rows[0]!;
    return { h, rows, to: step(poolOf(h.homes, rows), h.line, h.share) };
  });
  // A pool counted up to an hour ago may be of far fewer homes than there are, as in a first sweep, or of a city the search has
  // left since: it is counted anew before it moves a line, for every hunt in one call.
  const stale = hunts.filter(({ h, to }) => to !== h.line && !h.anew && h.share < 100);
  if (stale.length) {
    const { results: homes } = await env.DB.prepare(`SELECT j.value AS hunt, ${POOL('j.value')} AS n FROM json_each(?) j`).bind(JSON.stringify(stale.map((x) => x.h.hunt))).all<{ hunt: string; n: number }>();
    for (const x of stale) {
      x.h.homes = homes.find((r) => r.hunt === x.h.hunt)?.n ?? x.h.homes;
      x.h.anew = 1;
      x.to = step(poolOf(x.h.homes, x.rows), x.h.line, x.h.share);
    }
  }
  const writes: D1PreparedStatement[] = [];
  for (const { h, rows, to } of hunts) {
    if (h.anew) writes.push(env.DB.prepare('UPDATE hunts SET pool = ?, pool_at = ?, pool_data = ? WHERE id = ?').bind(h.homes, now, h.data, h.hunt));
    // At once for two points or more alone: one point is a day's, or a home at the top that comes and goes would flip it.
    const may = to > h.line || h.share === 100 || (!h.running && ((h.line - to > 1 && silent(poolOf(h.homes, rows), h.line, h.share)) || now - (h.down ?? 0) >= DAY));
    if (to !== h.line && may) writes.push(...lineStatements(env.DB, h.hunt, h.line, to, now, h.share === 100 ? null : now - 2 * DAY));
  }
  if (writes.length) await env.DB.batch(writes);
}

/** A line the owner's own choice moves: a higher one also drops the pushes under it that wait for the morning, as they asked
 *  for fewer, where the step spares them. */
export const chosenLine = (db: D1Database, hunt: string, from: number, to: number, now: number): D1PreparedStatement[] => (to === from ? [] : [
  ...lineStatements(db, hunt, from, to, now),
  ...(to > from ? [db.prepare(`UPDATE pushes SET line = ?1 WHERE hunt_id = ?2 AND kind = 'opportunity' AND line < ?1 AND key IN (SELECT key FROM deliveries WHERE hunt_id = ?2)`).bind(to, hunt)] : []),
]);
/** The owner's choice for a hunt: its share, and the line it starts at (lineFor). The share it has already moves nothing. */
export async function saveShare(env: Env, hunt: string, share: Share, now: number): Promise<void> {
  const [is, scores] = await env.DB.batch([
    env.DB.prepare(`SELECT h.push_share AS share, h.alert_floor AS line, ${POOL('h.id')} AS homes, d.data FROM hunts h JOIN data_version d ON d.one = 1 WHERE h.id = ?`).bind(hunt),
    env.DB.prepare(SCORES('(SELECT ? AS id) AS o')).bind(hunt),
  ]) as [D1Result<{ share: number; line: number; homes: number; data: number }>, D1Result<ScoreRow>];
  const h = is.results[0];
  if (!h || h.share === share) return;
  const to = lineFor(poolOf(h.homes, scores.results), h.line, share);
  await env.DB.batch([
    env.DB.prepare('UPDATE hunts SET push_share = ?, pool = ?, pool_at = ?, pool_data = ? WHERE id = ?').bind(share, h.homes, now, h.data, hunt),
    ...chosenLine(env.DB, hunt, h.line, to, now),
  ]);
}
