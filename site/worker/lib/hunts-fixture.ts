// Shared fixtures for tests in which a person belongs to several hunts.
//
// twoHunts puts Lena in Lena&Tom and also in Mom & Dad as a helper. Mom & Dad have
// verdicts on p_1 before the run, p_2 after it and p_3 in their hunt alone.
// The run judges p_1 and p_2 for Lena&Tom.
// threeHunts adds Lisa, who helps Mom & Dad and gets help from Lena.
// fiveHunts adds Sara and Tim & Eva, with Lena helping both hunts.
// pushHunts prepares both hunts from twoHunts for notifications.

import type { DatabaseSync } from 'node:sqlite';
import { INPUT, ntfyInbox, post, seedHunt, seedPerson, T0, taught, testDb, verdict, type Made } from './testdb.ts';
import { siteKey, testDevice, type TestDevice } from './testpush.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

// The run claims a push for Lena's opportunity. Make ntfy refuse it so the push stays due and
// no test of these hunts reaches the network or says so in its output.
ntfyInbox(() => false);

export const MOM = 'u_mom0000000';
export const DAD = 'u_dad0000000';
export const MOMS = 'h_mom0000000';
export const LISA = 'u_lisa000000';
export const LISAS = 'h_lisa000000';
export const SARA = 'u_sara000000';
export const SARAS = 'h_sara000000';
export const TIM = 'u_tim0000000';
export const EVA = 'u_eva0000000';
export const TIMS = 'h_tim0000000';
export const HOUR = 3_600_000;

export function add(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}
const home = (id: string) => ({ id, postcode: '2800', price: 400000, bedrooms: 2, living_m2: 90, status: 'for_sale' });

/** Lena helps Mom & Dad, who belong only to their own hunt. */
export async function twoHunts(): Promise<Made> {
  const made = testDb();
  const { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  await taught(env, T0 - HOUR);
  add(raw, 'runs', { id: 'r_m', kind: 'normal', started: T0 - HOUR, finished: T0 - HOUR, status: 'done' });
  add(raw, 'inputs', { hash: INPUT.hash, json: INPUT.json, at: T0 - HOUR });
  for (const id of ['p_1', 'p_2', 'p_3']) add(raw, 'properties', { id, postcode: '2800', price: 400000, status: 'for_sale', first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  const theirs = (id: string, at: number, tier: string, score: number) => add(raw, 'verdicts', { id: `${id}:r_m:assess:moms`, hunt_id: MOMS,
    property_id: id, run_id: 'r_m', at, stage: 'assess', tier, score, why: 'MOMS', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  theirs('p_1', T0 - HOUR, 'maybe', 50);
  theirs('p_2', T0 + 10 * HOUR, 'maybe', 55);
  theirs('p_3', T0 - HOUR, 'opportunity', 88);
  for (const key of ['p_1', 'p_3']) add(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key, at: T0 - HOUR, title: 'Opportunity: MOMS', message: 'theirs', click: `/p/${key}` });
  const res = await post(env, '/api/ingest', { run: { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 60_000 }, properties: [home('p_1'), home('p_2')], inputs: [INPUT],
    verdicts: [verdict({ property_id: 'p_1', stage: 'final', tier: 'opportunity', score: 90 }), verdict({ property_id: 'p_2', stage: 'assess', tier: 'maybe', score: 60 })] });
  if (res.status !== 200) throw new Error(`twoHunts: the run's batch was refused: ${res.status} ${await res.text()}`);
  return made;
}

/** Lisa helps Mom & Dad and has a separate hunt with Lena's help. */
export async function threeHunts(): Promise<Made> {
  const made = await twoHunts();
  seedPerson(made.raw, { id: LISA, email: 'lisa@example.com', name: 'Lisa' });
  seedHunt(made.raw, { id: LISAS, name: 'Lisa', members: [[LISA, true, 10], [OWNER, false, 11]] });
  add(made.raw, 'members', { hunt_id: MOMS, person_id: LISA, for_them: 0, added_by: OWNER, joined: 12 });
  return made;
}

/** Add two more hunts where Lena helps. */
export async function fiveHunts(): Promise<Made> {
  const made = await threeHunts();
  for (const [id, name] of [[SARA, 'Sara'], [TIM, 'Tim'], [EVA, 'Eva']] as const) seedPerson(made.raw, { id, email: `${name.toLowerCase()}@example.com`, name });
  seedHunt(made.raw, { id: SARAS, name: 'Sara', members: [[SARA, true, 20], [OWNER, false, 21]] });
  seedHunt(made.raw, { id: TIMS, name: 'Tim & Eva', members: [[TIM, true, 30], [EVA, true, 31], [OWNER, false, 32]] });
  return made;
}

/** Set the site's key, teach both hunts and give Lena, Mom and Dad a proven device each
 *  since T0. Omit Dad's device with `dad: false`. Clear Lena's earlier claim so the test
 *  starts with nothing due and no delivery recorded. */
export async function pushHunts({ dad = true } = {}): Promise<Made & { devices: Map<string, TestDevice> }> {
  const made = await twoHunts();
  const { env, raw } = made;
  (env as { VAPID_KEY?: string }).VAPID_KEY = (await siteKey()).secret;
  await taught(env, T0 - HOUR, MOMS);
  raw.prepare(`UPDATE pushes SET sent_at = ? WHERE kind = 'opportunity' AND sent_at IS NULL AND hunt_id = ?`).run(T0, OWNER_HUNT);
  raw.prepare(`DELETE FROM deliveries WHERE hunt_id IN (?, ?)`).run(OWNER_HUNT, MOMS);
  raw.exec(`DELETE FROM sends`);
  const devices = new Map<string, TestDevice>();
  for (const person of dad ? [OWNER, MOM, DAD] : [OWNER, MOM]) {
    const d = await testDevice(`https://web.push.apple.com/${person}-token`);
    add(raw, 'subscriptions', { endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth, label: 'iPhone', at: T0, proven_at: T0, person_id: person });
    devices.set(person, d);
  }
  return { ...made, devices };
}

/** Lena's hunts in the order whoIs reads them. */
export const OWNERS_TWO = [OWNER_HUNT, MOMS] as const;
