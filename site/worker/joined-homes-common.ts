// What the tests of joined homes share: three homes, their verdicts, and joining and taking apart. For
// tests only.

import assert from 'node:assert/strict';
import { INPUT, ntfyInbox, post, seedHunt, seedPerson, T0, testDb } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';
import { separateAd } from './same.ts';

ntfyInbox();
export const HOUR = 3_600_000, MOM = 'u_mom0000000', MOMS = 'h_mom0000000';
export type Made = ReturnType<typeof testDb>;
export const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
export const send = async ({ env }: Made, n: number, body: object) => {
  const res = await post(env, '/api/ingest', { run: run(n), ...body });
  assert.equal(res.status, 200, await res.clone().text());
};
export const ids = ['a', 'b', 'c'];
export interface V { on: string; at: number; stage?: string; tier?: string; score?: number; judge?: string; hunt?: string; current?: 0 | 1; input?: string }
export const idOf = (v: V) => `p_${v.on}:r_${v.at}:${v.stage ?? 'assess'}:${v.hunt ?? OWNER_HUNT}`;

/** Homes p_a, p_b and p_c, an ad each, with the verdicts given: `at` in hours, one run each. */
export async function world(verdicts: V[], made = testDb()): Promise<Made> {
  const { raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  await send(made, 0, { properties: ids.map((i, n) => ({ id: `p_${i}`, postcode: '2801', street: 'Voorbeeldstraat', number: String(10 + n), type: 'apartment', price: 300000, status: 'for_sale' })),
    listings: ids.map((i) => ({ key: `site-a:${i}`, property_id: `p_${i}`, source: 'site-a', source_id: i, url: `https://www.site-a.test/${i}`, data: {}, hash: 'h', row_hash: 'r', price: 300000, status: 'for_sale', missed_runs: 0, gone: false })) });
  give(made, verdicts);
  return made;
}
export function give({ raw }: Made, verdicts: V[]): void {
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, ?)`).run(INPUT.hash, INPUT.json, T0);
  for (const v of verdicts) {
    raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, status, sha) VALUES (?, 'normal', ?, 'done', 'x')`).run(`r_${v.at}`, T0 + v.at * HOUR);
    raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'x', ?, ?, 't', ?)`)
      .run(idOf(v), v.hunt ?? OWNER_HUNT, `p_${v.on}`, `r_${v.at}`, T0 + v.at * HOUR, v.stage ?? 'assess', v.tier ?? 'maybe', v.score ?? 60, INPUT.hash, v.judge ?? 'j1', v.current ?? 1);
  }
}
export const join = (made: Made, n: number, from: string, into: string) => send(made, n, { merges: [{ from: `p_${from}`, into: `p_${into}`, rule: 'photos' }] });
export const current = ({ raw }: Made, hunt = OWNER_HUNT) => Object.fromEntries((raw.prepare(`SELECT property_id, id FROM verdicts WHERE hunt_id = ? AND current = 1 ORDER BY property_id`).all(hunt) as any[]).map((r) => [r.property_id, r.id]));
export const count = ({ raw }: Made) => (raw.prepare(`SELECT COUNT(*) AS n FROM verdicts`).get() as any).n;
/** He says one ad is not this home's, on the page that shows every ad of it. */
export const apart = async ({ env, raw }: Made, ad: string, from: string) => {
  const shown = (raw.prepare(`SELECT key FROM listings WHERE property_id = ? ORDER BY key`).all(`p_${from}`) as any[]).map((r) => r.key);
  assert.equal((await separateAd(env, `p_${from}`, `site-a:${ad}`, T0 + 900 * HOUR, { shown })).said, null);
};

export const A: V = { on: 'a', at: 5 }, B: V = { on: 'b', at: 9 };
/** B's home judged again, and called an opportunity. */
export const F: V = { on: 'b', at: 9, stage: 'final', tier: 'opportunity', score: 81, judge: 'j2' };
export const costs = ({ raw }: Made) => Object.fromEntries((raw.prepare(`SELECT id, price FROM properties WHERE merged_into IS NULL ORDER BY id`).all() as any[]).map((r) => [r.id, r.price]));
export const advert = (i: string, property_id: string, price: number, gone = false) => ({ key: `site-a:${i}`, property_id, source: 'site-a', source_id: i, url: `https://www.site-a.test/${i}`, data: {}, hash: 'h', row_hash: 'r', price, status: 'for_sale', missed_runs: gone ? 3 : 0, gone });
