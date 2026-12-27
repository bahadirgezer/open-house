// What the tests of a hunt's floor share: a hunt's verdicts and claims by hand, and the hourly pass with the
// push services stood in for. For tests only.

import type { DatabaseSync } from 'node:sqlite';
import { claimOpportunities, ROOM, sendDue } from './push.ts';
import { tidyPushes } from './store.ts';
import { INPUT, T0 } from './lib/testdb.ts';
import { siteKey, testDevice, type TestDevice } from './lib/testpush.ts';
import { add } from './lib/hunts-fixture.ts';
import type { Env } from './env.ts';

type Row = Record<string, unknown>;
export const rows = (raw: DatabaseSync, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...(args as never[])).map((r) => ({ ...(r as Row) }));
/** The hunts that claimed `key`: whether each claim is sent, and whether it says anything (a mark as told says nothing). */
export const claimsOf = (raw: DatabaseSync, key: string) =>
  rows(raw, `SELECT hunt_id, sent_at IS NOT NULL AS sent, message <> '' AS said FROM pushes WHERE kind = 'opportunity' AND key = ? ORDER BY hunt_id`, key);

/** The hunt's current verdict on `id`: a final `tier` at `score`, judged at `at`, by the judge `by.judge` on the input
 *  `by.input` (one judge and one input unless said). The home is for sale. */
export function judged(raw: DatabaseSync, id: string, hunt: string, score: number, at: number, tier = 'opportunity',
                by: { judge?: string; input?: { hash: string; json: string } } = {}): void {
  const { judge = 'jv', input: seen = INPUT } = by;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(seen.hash, seen.json);
  raw.prepare(`INSERT OR IGNORE INTO properties (id, postcode, street, number, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2801', 'Teststraat', '1', 2, 379000, 90, 'for_sale', ?, ?)`).run(id, at, at);
  raw.prepare(`UPDATE verdicts SET current = 0 WHERE hunt_id = ? AND property_id = ? AND current = 1`).run(hunt, id);
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, ?, 'test')`).run(`${id}:${hunt}:${at}`, hunt, id, at, tier, score, `why ${id}`, seen.hash, judge);
}

/** The push services and ntfy, as the Worker reaches them, each taking what it is sent. */
export function wire(devices: Map<string, TestDevice>) {
  const app: string[] = [];
  const ntfy: string[] = [];
  const owner = new Map([...devices].map(([person, d]) => [d.endpoint, person]));
  const send = (async (url: unknown, init?: RequestInit) => {
    const to = String(url);
    if (to === 'https://ntfy.sh/topic') {
      ntfy.push(String((init!.headers as Record<string, string>).Title));
      return new Response('ok');
    }
    const person = owner.get(to);
    if (person === undefined) throw new Error(`a test tried to reach ${to}`);
    app.push(person);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return { send, app, ntfy };
}

/** The hourly job's pushes, without its checks of the run: every taught hunt's claims, the tidy, then the pass. */
export async function pass(env: Env, now: number, send: typeof fetch): Promise<void> {
  await claimOpportunities(env, now);
  await tidyPushes(env, now);
  await sendDue(env, now, ROOM, send);
}

/** The site's key, and a proven device for each of `people`, kept since T0. */
export async function withDevices(env: Env, raw: DatabaseSync, people: string[]): Promise<Map<string, TestDevice>> {
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  const devices = new Map<string, TestDevice>();
  for (const person of people) {
    const d = await testDevice(`https://web.push.apple.com/${person}-token`);
    add(raw, 'subscriptions', { endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, label: 'iPhone', at: T0, proven_at: T0, person_id: person });
    devices.set(person, d);
  }
  return devices;
}
