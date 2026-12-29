// Replay the runs in history.test.ts through the Worker's hourly check and collect the alerts.

import { behind, HISTORY, type HealthPoint } from '../faults.ts';
import { cron } from '../push.ts';
import { ntfyInbox, testDb } from './testdb.ts';
import { OWNER_HUNT } from '../people.ts';
import { ALARM } from './site-address.ts';

const MIN = 60_000;
export const HOUR = 60 * MIN;
export interface Health { source: string; outcome: string; detail: string; fill: Record<string, number>; [count: string]: unknown }
export interface Run {
  id: string; kind: string; status: string; started: number; finished: number | null; steps?: Record<string, object>; health?: Health[];
  report?: Record<string, number>; read?: Array<[string, string, number]>;
}
const COUNTS = ['requests', 'results', 'parse_failures', 'blocks', 'seen', 'read', 'cells', 'covered', 'missed', 'checked', 'gone'];
const brussels = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Every push these runs would have sent, as "27 Nov, 14:17 title: message", the nights as they are. `searches`: when the hunt's
 *  search was written, the first and each change of it. */
export async function replay(list: Run[], from: number, until: number, searches: number[]): Promise<string[]> {
  const inbox = ntfyInbox();
  const { env, raw } = testDb();
  delete (env as { QUIET_NIGHT?: string }).QUIET_NIGHT;
  const events: Array<[number, () => void]> = searches.slice(1).map((at, i) => [at, () => raw.prepare(
    `INSERT INTO scopes (hunt_id, person_id, version, at, author, json) SELECT hunt_id, person_id, ?, ?, author, json FROM scopes WHERE version = 1`).run(i + 2, at)]);
  raw.exec(`INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  let homes = 0;
  for (const r of list) {
    events.push([r.started, () => raw.prepare(`INSERT INTO runs (id, kind, started, status) VALUES (?, ?, ?, 'running')`).run(r.id, r.kind, r.started)]);
    events.push([Math.min(r.started + 40 * MIN, r.finished ?? Infinity), () => {   // its sources are read before it judges
      for (const h of r.health ?? []) {
        raw.prepare(`INSERT INTO source_health (run_id, source, outcome, detail, fill, ${COUNTS.join(', ')}) VALUES (?, ?, ?, ?, ?${', ?'.repeat(COUNTS.length)})`)
          .run(r.id, h.source, h.outcome, h.detail, JSON.stringify(h.fill), ...COUNTS.map((k) => h[k] as number | null));
      }
    }]);
    if (r.finished === null) continue;
    events.push([r.finished, () => {
      raw.prepare(`UPDATE runs SET status = ?, finished = ?, steps = ? WHERE id = ?`).run(r.status, r.finished, r.steps ? JSON.stringify(r.steps) : null, r.id);
      if (r.report) {
        raw.prepare(`INSERT INTO run_reports (run_id, hunt_id, judged, new, waiting, unchecked, places_version, only, at) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?)`)
          .run(r.id, OWNER_HUNT, r.report.judged!, r.report.new!, r.report.waiting!, r.report.unchecked!, r.finished);
      }
      for (const [postcode, how, n] of r.read ?? []) {
        for (let i = 0; i < n; i++) {
          const id = `p_${++homes}`;
          raw.prepare(`INSERT INTO properties (id, postcode, first_seen, last_seen) VALUES (?, ?, 1, 1)`).run(id, postcode);
          raw.prepare(`INSERT INTO verdicts (id, property_id, stage, at, tier, score, why, run_id, hunt_id, models, input_hash, judge_version, current)
                       VALUES (?, ?, ?, ?, 'no', 0, 'x', ?, ?, ?, 'h', 'j', 1)`).run(`v_${id}`, id, how === 'assess' ? 'assess' : 'screen', r.started, r.id, OWNER_HUNT, how === 'rules' ? 'rules' : 'sonnet');
        }
      }
    }]);
  }
  events.sort((a, b) => a[0] - b[0]);
  const out: string[] = [];
  let next = 0;
  for (let at = Math.ceil((from - 17 * MIN) / HOUR) * HOUR + 17 * MIN; at <= until; at += HOUR) {
    while (next < events.length && events[next]![0] <= at) events[next++]![1]();
    await cron(env, at);
    for (const m of inbox.splice(0)) out.push(`${brussels.format(at)} ${m.title.replace(ALARM, '')}: ${m.message}`);
  }
  return out;
}

/** The facts Health would have set one portal against another for (faults.ts behind), each with the day it first did. */
export function besideIn(list: Run[]): string[] {
  const bySource = new Map<string, HealthPoint[]>(), first = new Map<string, string>();
  for (const r of list) {
    for (const h of r.health ?? []) bySource.set(h.source, [{ ...h, started: r.started, fill: JSON.stringify(h.fill) } as unknown as HealthPoint, ...bySource.get(h.source) ?? []].slice(0, HISTORY));
    for (const [source, said] of behind(bySource, (s) => s)) for (const [, fact] of said.replace(/^.* ads /, '').matchAll(/\d+ (?:give )?([^(]+) \(/g)) {
      if (!first.has(`${source}: ${fact}`)) first.set(`${source}: ${fact}`, brussels.format(r.started).split(',')[0]!);
    }
  }
  return [...first].map(([what, day]) => `${day} ${what}`);
}
