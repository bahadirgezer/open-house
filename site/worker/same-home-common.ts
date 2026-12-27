// What the tests of Same home? share: made-up homes and ads, a click as the site's script sends it, and what a page then says.
import assert from 'node:assert/strict';
import { browse, INPUT, post, session, testDb, verdict } from './lib/testdb.ts';

export const T = Date.now() - 3_600_000;
export const RUN = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T + n * 60_000, finished: T + n * 60_000 + 1000 });
export const H = (id: string, number: string) => ({ id, postcode: '2801', street: 'Proefstraat', number, lat: 50.9965, lon: 4.4486, price: 400000, status: 'for_sale', type: 'apartment', bedrooms: 2, living_m2: 90 });
export const ad = (key: string, pid: string) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id: pid, source, source_id, url: `https://www.${source}.test/${source_id}`, data: {}, hash: 'h', row_hash: 'r', price: 400000, status: 'for_sale', missed_runs: 0, gone: false };
};
const pause = () => new Promise((r) => setTimeout(r, 5));
let n = 0;
export async function click(env: any, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `tap-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  const r = await browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  await pause();
  return r;
}
export async function ok(env: any, body: unknown) {
  const r = await post(env, '/api/ingest', body);
  assert.equal(r.status, 200, await r.clone().text());
  return r.json();
}
export const page = async (env: any, id: string) => (await browse(env, `/p/${id}`, { headers: { cookie: await session(env) } })).text();
export async function listed(env: any, id: string) {
  const html = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
  const end = html.indexOf('aria-label="The home"');
  return new RegExp(`${id}(?![0-9a-z_])`).test(html.slice(html.indexOf('aria-label="Today"'), end > 0 ? end : undefined));
}
export const finalFor = (env: any, run: number, home: string, tier = 'opportunity') => ok(env, { run: RUN(run), inputs: [INPUT], verdicts: [verdict({ property_id: home, stage: 'final', tier, score: 88 })] });
export const finish = async (env: any) => {
  const fin = await browse(env, '/taste/finish', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.ok([200, 303].includes(fin.status));
};
/** Answer Same home on the newest pair. */
export async function sameNewest(env: any, raw: any) {
  const id = Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id);
  const r = await click(env, `/same/${id}`, { answer: 'same' });
  assert.equal(r.status, 200);
  return id;
}
export const homes = (raw: any) => raw.prepare(`SELECT id, merged_into FROM properties ORDER BY id`).all().map((r: any) => `${r.id}>${r.merged_into ?? '-'}`).join(' ');
/** The panel's status lines on a home's page, as text. */
export function panelLines(html: string) {
  const m = /<div class="sv"[^>]*>([\s\S]*?)<\/div>/.exec(html);
  return m ? [...m[1]!.matchAll(/<span>([^<]*)<\/span>/g)].map((x) => x[1]!.replace(/&#39;/g, "'")) : [];
}
export const lit = (html: string) => {
  const m = /<form class="ans"[\s\S]*?<\/form>/.exec(html)?.[0] ?? '';
  const on = [...m.matchAll(/<button[^>]*name="thumb"[^>]*>/g)].map((b) => b[0]).filter((b) => /aria-pressed="true"/.test(b));
  return on.map((b) => (/data-v="1"/.test(b) ? 'Worth a visit' : 'Not for me')).join(',') || 'nothing';
};
export { testDb };
