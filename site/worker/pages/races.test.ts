// Two requests at the same moment, tried many ways. Every call a request makes to the database
// waits a random number of turns first, so two requests fall between each other's calls as they
// do against a database over a network; each schedule is one seed, so a failure can be run
// again. For every pair below, no schedule may give a wrong outcome: a reply that calls a
// stored tap "not applied", a tap left on a home that was merged away, an error for words that
// were saved. RACES sets how many schedules each pair gets (40 here), and
// SHOW_RACES prints what each pair came out as.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, drawn, post, seedVerdicts, session, stepNow, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const SCHEDULES = Number(process.env.RACES ?? 40);
const tap = (n: number) => `r-${String(n).padStart(8, '0')}`;
async function send(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const page = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
function wasOf(html: string, action: string): string {
  const form = new RegExp(`<form[^>]*action="${action.replace(/[/]/g, '\\/')}"[^>]*>[\\s\\S]*?</form>`).exec(html);
  return /<input type="hidden" name="was" value="(\d*)">/.exec(form?.[0] ?? '')?.[1] ?? '';
}

function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
/** The same database, every call to it held back a random number of turns. */
function slowed(env: Env, random: () => number): Env {
  const db = env.DB as any;
  const wait = async () => { for (let i = Math.floor(random() * 5); i > 0; i--) await new Promise((go) => setImmediate(go)); };
  const st = (s: any): any => ({ sql: s.sql, args: s.args, bind: (...a: unknown[]) => st(s.bind(...a)),
    first: async (c?: string) => { await wait(); return s.first(c); }, all: async () => { await wait(); return s.all(); }, run: async () => { await wait(); return s.run(); } });
  return { ...env, DB: { prepare: (sql: string) => st(db.prepare(sql)), batch: async (list: any[]) => { await wait(); return db.batch(list); } } } as unknown as Env;
}

const said = (r: Response) => `${r.status}${r.headers.get('x-stale') === '1' ? ' not applied' : ''}`;
const kinds = (raw: any) => raw.prepare('SELECT kind FROM actions ORDER BY id').all().map((r: any) => r.kind).join(',');
const homes = (raw: any, table: string) => raw.prepare(`SELECT property_id FROM ${table}`).all().map((r: any) => r.property_id).join(',');

/** One pair: what leads up to it, the two requests, and what they must come out as. `one`
 *  answers how this schedule ended, in words; `right` says whether that is an outcome allowed. */
function pair(name: string, one: (env: Env, slow: Env, raw: any) => Promise<string>, right: (outcome: string) => boolean) {
  test(`${name}: no wrong outcome in ${SCHEDULES} schedules`, async () => {
    const seen = new Map<string, number>();
    for (let i = 0; i < SCHEDULES; i++) {
      const { env, raw } = testDb();
      await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
      let outcome: string;
      try { outcome = await one(env, slowed(env, rng(i * 7919 + 13)), raw); } catch (err) { outcome = `threw ${String(err).slice(0, 120)}`; }
      seen.set(outcome, (seen.get(outcome) ?? 0) + 1);
    }
    const tally = [...seen].sort((a, b) => b[1] - a[1]);
    if (process.env.SHOW_RACES) console.log(`\n== ${name}\n${tally.map(([o, n]) => `${String(n).padStart(5)}x  ${right(o) ? '   ' : 'BAD'}  ${o}`).join('\n')}`);
    assert.deepEqual(tally.filter(([o]) => !right(o)), [], name);
  });
}
const twice = <T>(what: () => Promise<T>) => Promise.all([what(), what()]);
const yes = (env: Env) => send(env, '/p/p_a/react', { thumb: '1', home: 'p_a', was: '', tap: tap(1) });
const merge = (env: Env) => post(env, '/api/ingest', { run: { id: 'r_m', kind: 'mac', started: Date.now() - 5000, finished: Date.now() - 4000 }, merges: [{ from: 'p_a', into: 'p_b' }] });

test('these requests say themselves what they name', () => { drawn.fill = false; });

// ---- the same tap sent twice at the same moment: stored once, and both replies say stored
pair('an answer, sent twice at once', async (_env, slow, raw) => {
  const [a, b] = await twice(() => yes(slow));
  return `${said(a)} | ${said(b)} | ${kinds(raw)}`;
}, (o) => o === '200 | 200 | react,status');
pair('a take-back, sent twice at once', async (env, slow, raw) => {
  const was = wasOf(await (await yes(env)).text(), '/p/p_a/react');
  const [a, b] = await twice(() => send(slow, '/p/p_a/react', { thumb: '0', home: 'p_a', was, tap: tap(2) }));
  return `${said(a)} | ${said(b)} | ${kinds(raw)}`;
}, (o) => o === '200 | 200 | react,status,undo,status');
pair('a mark, sent twice at once', async (_env, slow, raw) => {
  const [a, b] = await twice(() => send(slow, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) }));
  return `${said(a)} | ${said(b)} | ${kinds(raw)}`;
}, (o) => o === '200 | 200 | mark');
pair('a step, sent twice at once', async (env, slow, raw) => {
  const was = wasOf(await (await yes(env)).text(), '/p/p_a/status');
  const [a, b] = await twice(() => send(slow, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was, tap: tap(2) }));
  return `${said(a)} | ${said(b)} | ${kinds(raw)}`;
}, (o) => o === '200 | 200 | react,status,status');
pair('a note, its removal and an Undo, each sent twice at once', async (env, slow, raw) => {
  const [a, b] = await twice(() => send(slow, '/p/p_a/note', { body: 'n', home: 'p_a', tap: tap(2) }));
  const at = String(raw.prepare('SELECT at FROM notes').get().at);
  const [c, d] = await twice(() => send(slow, '/p/p_a/unnote', { note_at: at, home: 'p_a', tap: tap(3) }));
  const answered = wasOf(await (await yes(env)).text(), '/p/p_a/react');
  const [e, f] = await twice(() => send(slow, '/p/p_a/undo', { at: answered, home: 'p_a', tap: tap(4) }));
  return `${[a, b, c, d, e, f].map(said).join(' ')} | ${kinds(raw)}`;
}, (o) => o === '200 200 200 200 200 200 | note,unnote,react,status,undo,status');
pair('a guidance save, sent twice at once', async (_env, slow, raw) => {
  const [a, b] = await twice(() => send(slow, '/guidance', { text: 'words A', base: '2', tap: tap(1) }));
  return `${said(a)} | ${said(b)} | versions ${raw.prepare('SELECT COUNT(*) AS n FROM preferences').get().n} | ${kinds(raw)}`;
}, (o) => o === '200 | 200 | versions 3 | prefer');

// ---- two different taps on one thing at the same moment: exactly one is applied, and the other is told
pair('Undo beside a yes, and No from another tab, at once', async (env, slow, raw) => {
  // One fault this pair is for: the No landed between the Undo's look and its write, and the Undo was
  // answered as stored though it took nothing back and the No stood.
  const answered = wasOf(await (await yes(env)).text(), '/p/p_a/react');
  // His taps come at least a moment after the yes they answer: what stands is stamped by time,
  // and an Undo stored in the very millisecond of its yes would look like that yes standing.
  await new Promise((go) => setTimeout(go, 2));
  const [u, n] = await Promise.all([send(slow, '/p/p_a/undo', { at: answered, home: 'p_a', tap: tap(2) }),
    send(slow, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: answered, tap: tap(3) })]);
  const standing = raw.prepare('SELECT thumb FROM reactions WHERE undone_at IS NULL').all().map((r: any) => r.thumb).join(',') || 'none';
  return `undo ${said(u)} | no ${said(n)} | standing ${standing}`;
}, (o) => o === 'undo 200 | no 200 not applied | standing none' || o === 'undo 200 not applied | no 200 | standing -1');
pair('yes and no at once', async (_env, slow, raw) => {
  const [a, b] = await Promise.all([yes(slow), send(slow, '/p/p_a/react', { thumb: '-1', home: 'p_a', was: '', tap: tap(2) })]);
  return `yes ${said(a)} | no ${said(b)} | ${raw.prepare('SELECT thumb FROM reactions WHERE undone_at IS NULL').all().map((r: any) => r.thumb)} | ${kinds(raw)}`;
}, (o) => o === 'yes 200 | no 200 not applied | 1 | react,status' || o === 'yes 200 not applied | no 200 | -1 | react');

// ---- a tap and a merge of its home at the same moment: never left on a
// home that was merged away. What he did stays under the id he did it on, and a run never merges
// away a home he has acted on: a tap that lands first holds the merge
// (`held`; or 409 when it lands between the merge's look and its write, and the run sends the
// batch again); a merge that lands first takes the tap with it, to the home that stays.
async function mergeEnded(raw: any, m: Response): Promise<string> {
  const into = raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_a'`).get().merged_into;
  const held = m.status === 200 && ((await m.clone().json()).held ?? []).some((h: any) => h.kind === 'merge' && h.from === 'p_a');
  return `merge ${m.status}${held ? ' held' : ''}, p_a ${into ? `in ${into}` : 'stands'}`;
}
/** The three ways a tap and a merge of its home may end: the merge first, the tap with it; the
 *  tap first, the merge held when it read the tap, or refused when the tap came after its read. */
const tapAndMerge = (what: string) => [`200, merge 200, p_a in p_b | ${what} on p_b`,
  `200, merge 200 held, p_a stands | ${what} on p_a`, `200, merge 409, p_a stands | ${what} on p_a`];
pair('an answer and a merge of its home at once', async (_env, slow, raw) => {
  const [a, m] = await Promise.all([yes(slow), merge(slow)]);
  return `${said(a)}, ${await mergeEnded(raw, m)} | answer on ${homes(raw, 'reactions')}`;
}, (o) => tapAndMerge('answer').includes(o));
pair('a mark and a merge of its home at once', async (_env, slow, raw) => {
  const [a, m] = await Promise.all([send(slow, '/p/p_a/mark/light', { value: '1', home: 'p_a', was: '', tap: tap(1) }), merge(slow)]);
  return `${said(a)}, ${await mergeEnded(raw, m)} | mark on ${homes(raw, 'marks')}`;
}, (o) => tapAndMerge('mark').includes(o));
pair('a note and a merge of its home at once', async (_env, slow, raw) => {
  const [a, m] = await Promise.all([send(slow, '/p/p_a/note', { body: 'kept?', home: 'p_a', tap: tap(1) }), merge(slow)]);
  return `${said(a)}, ${await mergeEnded(raw, m)} | note on ${homes(raw, 'notes')}`;
}, (o) => tapAndMerge('note').includes(o));
// Here he has acted on the home before: the merge is held whatever the schedule, and his three
// taps all land on the home he made them on.
pair('a step, a note removed and a mark, all three with a merge of their home at once', async (env, slow, raw) => {
  const first = await (await yes(env)).text();
  await send(env, '/p/p_a/note', { body: 'n', home: 'p_a', tap: tap(2) });
  const at = String(raw.prepare('SELECT at FROM notes').get().at);
  const [a, b, c, m] = await Promise.all([
    send(slow, '/p/p_a/status', { user_status: 'visiting', home: 'p_a', was: wasOf(first, '/p/p_a/status'), tap: tap(3) }),
    send(slow, '/p/p_a/unnote', { note_at: at, home: 'p_a', tap: tap(4) }),
    send(slow, '/p/p_a/mark/space', { value: '-1', home: 'p_a', was: '', tap: tap(5) }), merge(slow)]);
  return `${[a, b, c].map(said).join(' ')}, ${await mergeEnded(raw, m)} | step ${stepNow(raw, 'p_a')}, `
    + `notes left ${raw.prepare(`SELECT COUNT(*) AS n FROM notes WHERE removed_at IS NULL`).get().n}, mark on ${homes(raw, 'marks')}, answer on ${homes(raw, 'reactions')}`;
}, (o) => o === '200 200 200, merge 200 held, p_a stands | step visiting, notes left 0, mark on p_a, answer on p_a');

// ---- two saves of his guidance at the same moment: never an error for words that were saved
pair('two saves of his guidance at once, different words', async (_env, slow, raw) => {
  const [a, b] = await Promise.all([send(slow, '/guidance', { text: 'words A', base: '2', tap: tap(1) }), send(slow, '/guidance', { text: 'words B', base: '2', tap: tap(2) })]);
  return `A ${said(a)} | B ${said(b)} | in force: ${raw.prepare('SELECT text FROM preferences ORDER BY version DESC').get().text} | versions ${raw.prepare('SELECT COUNT(*) AS n FROM preferences').get().n}`;
}, (o) => o === 'A 200 | B 200 not applied | in force: words A | versions 3' || o === 'A 200 not applied | B 200 | in force: words B | versions 3');
pair('the same guidance form posted twice at once, without script', async (_env, slow, raw) => {
  const [a, b] = await twice(() => send(slow, '/guidance', { text: 'words A', base: '2' }, false));
  return `${said(a)} | ${said(b)} | versions ${raw.prepare('SELECT COUNT(*) AS n FROM preferences').get().n} | ${kinds(raw)}`;
}, (o) => o === '303 | 303 | versions 3 | prefer');
pair('two saves of his guidance at once, different words, without script', async (_env, slow, raw) => {
  const [a, b] = await Promise.all([send(slow, '/guidance', { text: 'words A', base: '2' }, false), send(slow, '/guidance', { text: 'words B', base: '2' }, false)]);
  return `A ${said(a)} | B ${said(b)} | versions ${raw.prepare('SELECT COUNT(*) AS n FROM preferences').get().n}`;
}, (o) => o === 'A 303 | B 409 | versions 3' || o === 'A 409 | B 303 | versions 3');
pair('the same search form posted twice at once', async (_env, slow, raw) => {
  const [a, b] = await twice(() => send(slow, '/search', { type: 'house', postcode: '2800', base: '1' }, false));
  return `${said(a)} | ${said(b)} | versions ${raw.prepare('SELECT COUNT(*) AS n FROM scopes').get().n}`;
}, (o) => o === '303 | 303 | versions 2');
