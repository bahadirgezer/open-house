// How the judges do: his answers against the verdict that was in front of him, and what reached
// his phone. The agreement is kept once per change (lib/cache.ts): it reads his answers and the
// verdicts they were given on. The alerts are worked out on each view, from the pushes that were
// sent: one row a home ever alerted, a few hundred at most.

import type { Env } from './env.ts';
import { ofHunt, once } from './lib/cache.ts';
import { lastSevenDays } from './lib/draw.ts';
import { ALERT_FLOOR, huntSql, standingThumb, stepOf } from './store.ts';
import type { Who } from './people.ts';

/** With this many answers a change to his words or to the judges is measured before it ships:
 *  `house eval` judges them again and prints what flips. */
export const ANSWERS_TO_MEASURE = 20;

export type Tier = 'opportunity' | 'maybe' | 'no';
export interface Cell { up: number; down: number }
export interface Version { judge_version: string; first: number; last: number; answers: number; agree: number }
export interface Agreement {
  answers: number;            // his answers that stand, each given with a verdict in front of him
  agree: number;              // what is pushed he would visit, or what is held back he would not
  tiers: Record<Tier, Cell>;  // what the judge said, against what he said: the opportunities pushed,
                              // those at the hunt's floor or more
  under: Cell;                // the opportunities under the hunt's floor, held back
  final: Cell;                // the final call's opportunities that are pushed, alone
  versions: Version[];        // by version of the judges, the one answered most recently first
}

const TIERS: readonly Tier[] = ['opportunity', 'maybe', 'no'];
/** What is pushed, as the push rule says it (store.ts, tellable): an opportunity that scores the hunt's
 *  `floor` or more. schema/alert-rule.json holds its cases, and house eval's. */
export const alerted = (tier: Tier, score: number, floor: number): boolean => tier === 'opportunity' && score >= floor;
/** He agrees with the judges when he would visit what is pushed, and would not visit what is held
 *  back: an opportunity under the floor, a maybe or a no. */
const agrees = (tier: Tier, score: number, thumb: number, floor: number) => alerted(tier, score, floor) === (thumb === 1);

/** The push floor of `hunt` for `who`: their membership's (Membership.floor), or the floor every hunt starts at. */
export const floorFor = (who: Who, hunt: string): number => who.hunts.find((m) => m.hunt === hunt)?.floor ?? ALERT_FLOOR;

/** The hunt's answers that stand, each counted once a home (the last of its that stands), on the
 *  verdict in front of whoever gave it, by the hunt's `floor` as it is now (Membership.floor). Kept per
 *  hunt, under the floor's own key: a number kept by another floor is never read (alert-floor.test.ts,
 *  hunt-floor.test.ts). The hunt's answers by its index of answers (reactions_hunt). */
export function agreement(env: Env, hunt: string, floor: number): Promise<Agreement> {
  return once(env, ofHunt(hunt, `judges.agreement.${floor}`), 'answers', async () => {
    const res = await env.DB.prepare(
      `SELECT v.stage, v.tier, v.score, v.judge_version, r.thumb, COUNT(*) AS n, MIN(r.at) AS first, MAX(r.at) AS last
       FROM reactions r JOIN verdicts v ON v.id = r.verdict_id AND v.hunt_id = r.hunt_id
       WHERE r.hunt_id = ?1 AND r.undone_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM reactions s WHERE s.hunt_id = ?1 AND s.property_id = r.property_id AND s.undone_at IS NULL
           AND (s.at > r.at OR (s.at = r.at AND s.id > r.id)))
       GROUP BY v.stage, v.tier, v.score, v.judge_version, r.thumb`,
    ).bind(hunt).all<{ stage: string; tier: Tier; score: number; judge_version: string; thumb: number; n: number; first: number; last: number }>();
    const a: Agreement = {
      answers: 0, agree: 0, final: { up: 0, down: 0 }, under: { up: 0, down: 0 }, versions: [],
      tiers: { opportunity: { up: 0, down: 0 }, maybe: { up: 0, down: 0 }, no: { up: 0, down: 0 } },
    };
    const by = new Map<string, Version>();
    for (const r of res.results) {
      if (!TIERS.includes(r.tier)) continue;
      const side = r.thumb === 1 ? 'up' : 'down';
      const pushed = alerted(r.tier, r.score, floor);
      const agreed = agrees(r.tier, r.score, r.thumb, floor) ? r.n : 0;
      a.answers += r.n;
      a.agree += agreed;
      (r.tier === 'opportunity' && !pushed ? a.under : a.tiers[r.tier])[side] += r.n;
      if (r.stage === 'final' && pushed) a.final[side] += r.n;
      const v = by.get(r.judge_version) ?? { judge_version: r.judge_version, first: r.first, last: r.last, answers: 0, agree: 0 };
      v.first = Math.min(v.first, r.first);
      v.last = Math.max(v.last, r.last);
      v.answers += r.n;
      v.agree += agreed;
      by.set(r.judge_version, v);
    }
    a.versions = [...by.values()].sort((x, y) => y.last - x.last || (x.judge_version < y.judge_version ? -1 : 1));
    return a;
  });
}

export interface AlertDay { start: number; alerts: number; homes: number }
export interface Alerts {
  days: AlertDay[];                          // the last seven calendar days in Brussels, oldest first
  week: { alerts: number; homes: number };   // the seven days together
  pushed: number;                            // every home alerted so far
  liked: number; disliked: number; passed: number;   // and what he made of them: Worth a visit, Not for me, passed
  hours: { median: number | null; bins: number[] };  // from the first time a run saw a home to its alert
}
/** Ten hours a bin; the last holds 100 hours and more. */
export const HOUR_BINS = 11;

/** What reached his phone. Each send is one alert, whether it told of one home or of several (a
 *  send stamps all of its homes with one `sent_at`, store.ts). A push marked as told without being
 *  sent (seen while calibrating, taken apart by him) has no message and is not counted, and a home
 *  merged into another is counted as that other. */
export async function alerts(env: Env, hunt: string, now: number): Promise<Alerts> {
  const h = huntSql(hunt);
  const res = await env.DB.prepare(
    `SELECT x.sent_at, p.first_seen, ${stepOf(h)} AS user_status, ${standingThumb(h)} AS thumb
     FROM pushes x JOIN properties p ON p.id = x.key
     WHERE x.kind = 'opportunity' AND x.hunt_id = ${h} AND x.sent_at IS NOT NULL AND x.message <> '' AND p.merged_into IS NULL`,
  ).all<{ sent_at: number; first_seen: number | null; user_status: string | null; thumb: number | null }>();
  const days = lastSevenDays(now).map(([start, end]) => ({ start, end, sends: new Set<number>(), homes: 0 }));
  const bins = new Array<number>(HOUR_BINS).fill(0);
  const waits: number[] = [];
  let liked = 0, disliked = 0, passed = 0;
  for (const r of res.results) {
    const day = days.find((d) => r.sent_at >= d.start && r.sent_at < d.end);
    if (day) {
      day.sends.add(r.sent_at);
      day.homes += 1;
    }
    if (r.thumb === 1) liked += 1;
    else if (r.thumb === -1) disliked += 1;
    else if (r.user_status === 'passed') passed += 1;
    if (r.first_seen != null && r.sent_at >= r.first_seen) {
      const hours = (r.sent_at - r.first_seen) / 3_600_000;
      waits.push(hours);
      bins[Math.min(Math.floor(hours / 10), HOUR_BINS - 1)]! += 1;
    }
  }
  waits.sort((x, y) => x - y);
  const mid = waits.length >> 1;
  const median = !waits.length ? null : waits.length % 2 ? waits[mid]! : (waits[mid - 1]! + waits[mid]!) / 2;
  const all = new Set(days.flatMap((d) => [...d.sends]));
  return {
    days: days.map(({ start, sends, homes }) => ({ start, alerts: sends.size, homes })),
    week: { alerts: all.size, homes: days.reduce((n, d) => n + d.homes, 0) },
    pushed: res.results.length, liked, disliked, passed,
    hours: { median, bins },
  };
}
