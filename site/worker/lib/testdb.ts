// Test only. D1's surface over SQLite (node:sqlite, built into Node 22), with the database file a
// new site runs and the tests' own hunt in it, so the tests run the real statements. D1 is SQLite:
// the engine version differs, not the SQL. Excluded from tsconfig: the Worker never imports this.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import './sources-fixture.ts';
import type { Env } from '../env.ts';
import { changed, READS, type On } from './cache.ts';
import type { Place, Point } from './places.ts';
import type { Scope } from '../store.ts';

/** A new site runs `<number>_init.sql` once, then applies later migrations in number order. */
const FILES: URL[] = (() => {
  const sqlIn = (dir: URL) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.sql')).sort().map((n) => new URL(n, dir)) : []);
  const number = (file: URL) => file.pathname.split('/').pop()!.split('_')[0]!;
  const migrations = sqlIn(new URL('../../migrations/', import.meta.url));
  const [one] = migrations;
  // A new database starts from the checked-in schema before applying later migrations.
  if (!one || number(one) === '0001') throw new Error('the tests need site/migrations/0051_init.sql');
  return [one, ...migrations.filter((m) => number(m) > number(one))];
})();

/** The hunt the tests stand on: Lena and Tom's, made up (the program's tests read it too, tests/hunt_seed.py). */
export const SEED = JSON.parse(readFileSync(new URL('../../../tests/fixtures/hunt.json', import.meta.url), 'utf8')) as {
  owner: string; name: string; started: number; guidance: string[]; search: Scope;
  stations: Array<{ name: string; lat: number; lon: number }>; ride_km: number; price_centre: number; price_per_km: number;
  places: Array<{ id: string; name: string; limit_km: number | null; added: number; points: Point[] }>;
};
/** Its places as the site keeps them. */
export const SEED_PLACES: Place[] = SEED.places.map(({ limit_km, ...p }) => ({ id: p.id, name: p.name, limitKm: limit_km, added: p.added, points: p.points }));

/** Fills Lena's hunt, which the one file leaves empty. The first guidance and the search are from the hunt's first day,
 *  the guidance in force from now. */
function seedOwner(raw: DatabaseSync): void {
  raw.prepare(`UPDATE people SET name = ? WHERE id = ?`).run(SEED.owner, OWNER);
  raw.prepare(`UPDATE hunts SET name = ?, stations = ?, ride_km = ?, price_centre = ?, price_per_km = ?, places = ?, places_version = 1 WHERE id = ?`)
    .run(SEED.name, JSON.stringify(SEED.stations), SEED.ride_km, SEED.price_centre, SEED.price_per_km, JSON.stringify(SEED_PLACES), OWNER_HUNT);
  raw.prepare(`UPDATE members SET known_name = ?, known_places = 1 WHERE hunt_id = ?`).run(SEED.name, OWNER_HUNT);
  SEED.guidance.forEach((text, i) => raw.prepare(`INSERT INTO preferences (at, author, text, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
    .run(i ? Math.floor(Date.now() / 1000) * 1000 : SEED.started, text, OWNER_HUNT, OWNER));
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`).run(SEED.started, JSON.stringify(SEED.search), OWNER_HUNT, OWNER);
}

/** A new in-memory site with the test ids. Use `bare` to leave the initial hunt empty
 *  as it is before setup. */
export function newDatabase(bare = false): DatabaseSync {
  const raw = new DatabaseSync(':memory:');
  for (const file of FILES) raw.exec(readFileSync(file, 'utf8').replaceAll('h_t000000000', OWNER_HUNT).replaceAll('u_k000000000', OWNER));
  if (!bare) seedOwner(raw);
  return raw;
}

type Row = Record<string, unknown>;

/** What a test puts between two calls to the database: `change` runs once, just before the
 *  first call whose SQL (any statement of a batch) matches (or the `nth` such call), and is
 *  finished before that call starts. A batch is one transaction, as in D1, so nothing ever runs inside one.
 *  `match` is a statement's SQL, or a test of its SQL and the values bound to it: which hunt a
 *  statement worked out, say. */
type Match = RegExp | ((sql: string, args: unknown[]) => boolean);
interface Between { match: Match; change: () => Promise<unknown>; left: number }

/** D1 refuses a statement whose highest parameter number, or count of bound values, is above 100, in
 *  these words; node:sqlite takes up to 32,766. As SQLite numbers them, a bare ? is one more than the
 *  highest number before it, and ?NNN is NNN. A ? inside a string, a quoted name or a comment is none. */
const D1_MOST_VARIABLES = 100;
function refuseAsD1(sql: string, args: unknown[]): void {
  let top = 0;
  const bare = sql.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  for (const m of bare.matchAll(/\?(\d*)/g)) top = m[1] ? Math.max(top, Number(m[1])) : top + 1;
  if (top > D1_MOST_VARIABLES || args.length > D1_MOST_VARIABLES) throw new Error('D1_ERROR: variable number must be between ?1 and ?100');
}

/** The slice of D1 the Worker uses. Rows come back as plain objects, and a batch is one
 *  transaction, as in D1. Every call to the database is counted the way D1 counts it against a
 *  request's limit: a statement run on its own is one, and a batch is one however many
 *  statements it holds. */
function d1(db: DatabaseSync, count: { n: number }, hooks: Between[] = [], held = true) {
  const plain = (rows: unknown[]) => rows.map((r) => ({ ...(r as Row) }));
  const meanwhile = async (statements: Array<{ sql: string; args: unknown[] }>) => {
    for (const h of hooks) {
      const hit = (s: { sql: string; args: unknown[] }) => (h.match instanceof RegExp ? h.match.test(s.sql) : h.match(s.sql, s.args));
      if (h.left < 1 || !statements.some(hit) || --h.left > 0) continue;
      await h.change();
    }
  };
  // Each call of the Worker that writes what the kept numbers read (lib/cache.ts READS) says so
  // in that same call, or the call fails here: a page after it would show the numbers from before.
  const said = <T>(sqls: string[], go: () => T): T => (held ? sayingSo(db, sqls, go) : go());
  const statement = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...next: unknown[]) => statement(sql, next),
    run: async () => { count.n++; refuseAsD1(sql, args); await meanwhile([{ sql, args }]); return said([sql], () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })); },
    first: async (column?: string) => {      // as D1: the first row, or with a column's name that one value of it
      count.n++;
      refuseAsD1(sql, args);
      await meanwhile([{ sql, args }]);
      const row = said([sql], () => db.prepare(sql).get(...(args as never[])));
      if (!row) return null;
      return column === undefined ? { ...(row as Row) } : (row as Row)[column];
    },
    all: async () => { count.n++; refuseAsD1(sql, args); await meanwhile([{ sql, args }]); return { results: plain(said([sql], () => db.prepare(sql).all(...(args as never[])))) }; },
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (list: ReturnType<typeof statement>[]) => {
      count.n++;
      for (const s of list) refuseAsD1(s.sql, s.args);
      await meanwhile(list);
      // As D1 answers a batch: a statement that reads gives its rows, one that writes how many it changed.
      return said(list.map((s) => s.sql), () => {
        const answers: Array<{ results: Row[]; success: true; meta: { changes: number } }> = [];
        db.exec('BEGIN');
        try {
          for (const s of list) {
            if (/^\s*(SELECT|WITH)\b/i.test(s.sql) || /\bRETURNING\b/i.test(s.sql)) {
              answers.push({ results: plain(db.prepare(s.sql).all(...(s.args as never[]))), success: true, meta: { changes: 0 } });
            } else {
              answers.push({ results: [], success: true, meta: { changes: Number(db.prepare(s.sql).run(...(s.args as never[])).changes) } });
            }
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        return answers;
      });
    },
  };
}

/** Notes every write to what the kept numbers read (lib/cache.ts READS), by the counter it should
 *  move, and the hunt of the row it wrote (`hunts`: the row is the hunt): temporary triggers, which
 *  the database's own schema never holds. A column named there moves its counter; a write to any
 *  other column of its table moves `data`. */
export function watch(db: DatabaseSync): void {
  if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'data_version'`).get()) return;
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS moved (kind TEXT NOT NULL, hunt TEXT)`);
  const columnsOf = (table: string) => (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as Array<{ name: string }>).map((c) => c.name);
  const tables = new Map<string, Map<string, On>>();   // table -> its columns named, with their counter
  const whole = new Map<string, On>();
  for (const [kind, names] of Object.entries(READS) as Array<[On, string[]]>) {
    for (const name of names) {
      const [table, column] = name.split('.') as [string, string | undefined];
      if (column) (tables.get(table) ?? tables.set(table, new Map()).get(table)!).set(column, kind);
      else whole.set(table, kind);
    }
  }
  let n = 0;
  const huntOf = (table: string, row: 'NEW' | 'OLD') => (table === 'hunts' ? `${row}.id` : columnsOf(table).includes('hunt_id') ? `${row}.hunt_id` : 'NULL');
  const trigger = (table: string, when: string, kind: On) => {
    const rows = when === 'INSERT' ? ['NEW'] as const : when === 'DELETE' ? ['OLD'] as const : ['OLD', 'NEW'] as const;   // a row moved to another hunt moves both
    db.exec(`CREATE TEMP TRIGGER moved_${++n} AFTER ${when} ON main.${table} BEGIN ${
      rows.map((r) => `INSERT INTO moved (kind, hunt) VALUES ('${kind}', ${huntOf(table, r)});`).join(' ')} END`);
  };
  for (const table of new Set([...whole.keys(), ...tables.keys()])) {
    if (!columnsOf(table).length) continue;   // a database from before the migration that made it
    const named = tables.get(table) ?? new Map<string, On>();
    // A row added or taken away: the table's counter, or the counters of the columns it names.
    for (const kind of whole.has(table) ? [whole.get(table)!] : [...new Set(named.values())]) {
      trigger(table, 'INSERT', kind);
      trigger(table, 'DELETE', kind);
    }
    const rest = whole.get(table);
    const others = columnsOf(table).filter((c) => !named.has(c));
    if (rest && others.length) trigger(table, `UPDATE OF ${others.join(', ')}`, rest);
    for (const [column, kind] of named) trigger(table, `UPDATE OF ${column}`, kind);
  }
}

/** Runs one call of the Worker, and fails it if it wrote what the kept numbers read without
 *  moving the counter that says so in the same call: `answers` is said by the counter of the hunt of
 *  the row written (hunt_versions), or by `data`, as a number kept on a hunt's answers is kept
 *  on the data too. So a writer that moves the page's hunt, or Lena's, in place of the row's
 *  fails here. A run at work may say it by leaving word that what it
 *  wrote waits (lib/cache.ts changedByRun): `data` moves for it within 15 minutes. */
function sayingSo<T>(db: DatabaseSync, sqls: string[], go: () => T): T {
  if (!db.prepare(`SELECT 1 FROM sqlite_temp_master WHERE name = 'moved'`).get()) return go();
  const perHunt = !!db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'hunt_versions'`).get();
  const counters = () => {
    const site = db.prepare(`SELECT data, answers FROM data_version`).get() as { data: number; answers: number } | undefined;
    const hunts = perHunt ? (db.prepare(`SELECT hunt_id, answers FROM hunt_versions`).all() as Array<{ hunt_id: string; answers: number }>) : [];
    return { data: site?.data ?? 0, answers: site?.answers ?? 0, hunts: new Map(hunts.map((h) => [h.hunt_id, h.answers])) };
  };
  db.exec(`DELETE FROM moved`);
  const before = counters();
  const out = go();
  const moved = db.prepare(`SELECT DISTINCT kind, hunt FROM moved`).all() as Array<{ kind: On; hunt: string | null }>;
  db.exec(`DELETE FROM moved`);
  if (!moved.length) return out;
  const after = counters();
  const rose = (hunt: string) => (after.hunts.get(hunt) ?? 0) > (before.hunts.get(hunt) ?? 0);
  const said = (hunt: string | null) => (!perHunt ? after.answers > before.answers
    : hunt === null ? [...after.hunts.keys()].some(rose) : rose(hunt));
  const waits = sqls.some((q) => /^UPDATE data_version SET data = data \+ \(moved_at/.test(q))
    && (db.prepare(`SELECT behind FROM data_version`).get() as { behind: number }).behind === 1;
  for (const { kind, hunt } of moved) {
    if (after.data > before.data || waits || (kind === 'answers' && said(hunt))) continue;
    throw new Error(`a call wrote what the kept numbers read (${kind}${hunt ? ` of ${hunt}` : ''}) and did not say so in the same call (lib/cache.ts changed): ${
      sqls.map((q) => q.replace(/\s+/g, ' ').slice(0, 160)).join(' | ')}`);
  }
  return out;
}

/** A fresh in-memory database and an Env over it. `calls()` is how many times the Worker has
 *  called the database since the last `calls()`: what one request cost, when asked around it.
 *  `hold: false` lets a call write what the kept numbers read without saying so: for the tests
 *  of the D1 surface itself (lib/db.test.ts), which write by hand through it. `anywhere`: Lena's
 *  lists hold every home wherever it stands (holdingEveryHome), for a test of the lists that is not about
 *  the hunt's search or places. */
export function testDb(opts: { hold?: boolean; anywhere?: boolean; bare?: boolean } = {}): Made {
  const raw = newDatabase(opts.bare);
  watch(raw);
  if (opts.anywhere) holdingEveryHome(raw, OWNER_HUNT, EVERY_POSTCODE);
  return over(raw, opts.hold ?? true);
}

/** Every postcode a Belgian home can have: 1000 to 9999. */
const EVERY_POSTCODE = Array.from({ length: 9_000 }, (_, i) => String(1_000 + i));

/** A hunt's step on the homes `where` (SQL on properties) names, written by hand as the Worker keeps
 *  it (store.ts stepStatement). Defaults to Lena in Lena&Tom. A null `step`
 *  removes it. Without `at`, a step already there keeps its time, and a new one has 0. */
export function setSteps(raw: DatabaseSync, where: string, step: string | null, at?: number, hunt = OWNER_HUNT, person = OWNER): void {
  raw.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) SELECT ?1, id, ?2, ?3, COALESCE(?4, 0) FROM properties WHERE ${where}
               ON CONFLICT(hunt_id, property_id) DO UPDATE SET step = excluded.step, person_id = excluded.person_id, at = COALESCE(?4, steps.at)`)
    .run(hunt, step, person, at ?? null);
}

/** The same, on one home. */
export const setStep = (raw: DatabaseSync, id: string, step: string | null, at?: number, hunt = OWNER_HUNT, person = OWNER): void =>
  setSteps(raw, `id = '${id.replace(/'/g, "''")}'`, step, at, hunt, person);

/** A hunt's step on the home as it stands: null when it has none, or had it taken away. */
export function stepNow(raw: DatabaseSync, id: string, hunt = OWNER_HUNT): string | null {
  return (raw.prepare(`SELECT step FROM steps WHERE hunt_id = ? AND property_id = ?`).get(hunt, id) as { step: string | null } | undefined)?.step ?? null;
}

/** Every home with Lena's step on it, as `{ id, user_status }`, by id: what a test compares before and after. */
export const STEPS_BY_HOME = `SELECT p.id, s.step AS user_status FROM properties p LEFT JOIN steps s ON s.property_id = p.id AND s.hunt_id = '${OWNER_HUNT}' ORDER BY p.id`;

/** Write to the database by hand on behalf of the run or a user. Each such
 *  write also says that something changed (lib/cache.ts), as the Worker's own writes do, so the
 *  next page works out anew what it keeps once per change. The Worker itself writes through
 *  `env.DB`, which says nothing of the kind: each of its calls that writes what the kept numbers
 *  read must say so itself, in that call, or the call fails (sayingSo). */
function noted(db: DatabaseSync): DatabaseSync {
  const writes = (sql: string) => !/^\s*(SELECT|EXPLAIN|PRAGMA)\b/i.test(sql) || /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
  const changed = () => {
    // `data` is in every kept number's version (lib/cache.ts): moving it says so to all of them. The
    // site's `answers` is read and moved by nothing.
    if (db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'data_version'`).get()) db.exec(`UPDATE data_version SET data = data + 1`);
  };
  const after = <T>(go: () => T): T => { const out = go(); changed(); return out; };
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'exec') return (sql: string) => (writes(sql) ? after(() => target.exec(sql)) : target.exec(sql));
      if (prop === 'prepare') {
        return (sql: string) => {
          const st = target.prepare(sql);
          if (!writes(sql)) return st;
          return new Proxy(st, {
            get(s, p) {
              const v = Reflect.get(s, p, s);
              return typeof v === 'function' && ['run', 'get', 'all', 'iterate'].includes(String(p))
                ? (...args: unknown[]) => after(() => (v as (...a: unknown[]) => unknown).apply(s, args)) : typeof v === 'function' ? v.bind(s) : v;
            },
          });
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

/** What a test gets: the Env, the database itself, the count of calls, and `between`: run
 *  `change` (another request, as the run or another tab would send it) just before the first
 *  call to the database whose SQL matches (the `nth` such call, when given). A race made the
 *  same way every time. */
export interface Made { env: Env; raw: DatabaseSync; calls: () => number; between: (match: Match, change: () => Promise<unknown>, nth?: number) => void }

/** An Env over a database that already holds its tables: for a check against a copy of real rows. */
export function over(db: DatabaseSync, hold = true): Made {
  const raw = noted(db);
  const count = { n: 0 };
  const hooks: Between[] = [];
  const env = {
    DB: d1(db, count, hooks, hold),   // the Worker's own writes say what changed themselves
    SITE_PASSWORD: 'pw',
    SESSION_SECRET: 'sess',
    INGEST_TOKEN: 'tok',
    NTFY_TOPIC: 'topic',
    // Quiet hours hold pushes from 22:00 to 08:00 in Brussels (push.ts). These tests run at
    // any hour, with times picked for other reasons: they have no night, and a test about the
    // night takes this away (push-moments.test.ts).
    QUIET_NIGHT: 'off',
  } as unknown as Env;
  UNCOUNTED.set(env, { DB: d1(db, { n: 0 }, [], false) } as unknown as Env);
  BY_HAND.set(env, d1(raw, { n: 0 }, [], false) as unknown as D1Database);
  return { env, raw, calls: () => { const n = count.n; count.n = 0; return n; }, between: (match, change, nth = 1) => { hooks.push({ match, change, left: nth }); } };
}

/** The same database behind an Env, read without being counted: for what a test looks up on its own account. */
const UNCOUNTED = new WeakMap<Env, Env>();
const BY_HAND = new WeakMap<Env, D1Database>();

/** The database as D1, for what a test writes by hand in D1's terms (a seed, a batch of the
 *  Worker's statements run on their own): not counted, and each write says that something
 *  changed, as `raw` does. */
export function byHand(env: Env): D1Database {
  return BY_HAND.get(env) ?? env.DB;
}

// ---------------------------------------------------------------- calling the Worker

import worker from '../index.ts';

const ORIGIN = 'https://house.test';

/** POST JSON to the Worker as the run does, with the bearer token. A start and a batch say the
 *  contract the run speaks, as its client says it on every call (house/site.py), unless the body
 *  says one itself. A batch to /api/ingest goes as the run sends it: the run makes a final call only
 *  on the assessor's opportunity for the same home, hunt and input (store.ts verdict_guard), so a
 *  final of the batch whose home has no assessment of its hunt in it is sent with that opportunity
 *  just before it (`asTheRunSends`). The tests of those rules send their bodies as they are, with
 *  `postAsIs`. */
export function post(env: Env, path: string, body: unknown, token = 'tok'): Promise<Response> {
  const said = (b: unknown) => (b !== null && typeof b === 'object' && !Array.isArray(b) ? { contract: CONTRACT, ...b } : b);
  if (path === '/api/ingest') return postAsIs(env, path, said(asTheRunSends(body)), token);
  return postAsIs(env, path, path === '/api/run/start' ? said(body) : body, token);
}

/** POST JSON to the Worker exactly as given. */
export function postAsIs(env: Env, path: string, body: unknown, token = 'tok'): Promise<Response> {
  return worker.fetch(new Request(ORIGIN + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }), env);
}

/** The batch with the assessor's opportunity before each final call whose home the batch does not
 *  assess: same home, same input, the final's score and words. A batch with no final is as it was. */
export function asTheRunSends(body: unknown): unknown {
  const b = body as { verdicts?: unknown };
  if (body === null || typeof body !== 'object' || !Array.isArray(b.verdicts)) return body;
  const rows = b.verdicts as Array<Record<string, unknown>>;
  const whose = (v: Record<string, unknown>) => `${String(v.hunt)} ${String(v.property_id)}`;
  const assessed = new Set(rows.filter((v) => v?.stage === 'assess').map(whose));
  const verdicts = rows.flatMap((v) => (v?.stage === 'final' && !assessed.has(whose(v))
    ? [{ ...v, stage: 'assess', tier: 'opportunity', raw: null, fit: undefined }, v] : [v]));
  return { ...body, verdicts };
}

/** GET from the Worker as the run does, with the bearer token. */
export function get(env: Env, path: string, token = 'tok'): Promise<Response> {
  return worker.fetch(new Request(ORIGIN + path, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  }), env);
}

// ---------------------------------------------------------------- ntfy, and nothing else

const offline = (async () => { throw new Error('a test tried to reach the network'); }) as typeof fetch;
// No test reaches the network: a push goes to the stand-in below, or the test fails.
globalThis.fetch = offline;

export interface Pushed { title: string; message: string; click: string | undefined }

/** Stand in for ntfy for the rest of this test file. Returns what it was sent, as it arrives.
 *  `up` says whether ntfy takes the next message. */
export function ntfyInbox(up: () => boolean = () => true): Pushed[] {
  const got: Pushed[] = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    if (String(url) !== 'https://ntfy.sh/topic') throw new Error(`a test tried to reach ${url}`);
    if (!up()) return new Response('no', { status: 500 });
    const headers = init?.headers as Record<string, string>;
    got.push({ title: headers.Title!, message: String(init?.body), click: headers.Click });
    return new Response('ok');
  }) as typeof fetch;
  return got;
}

// ---------------------------------------------------------------- seeding

/** A judge's input as the run sends it: the text, under the first 32 hex of its SHA-256. */
export function input(json: string): { hash: string; json: string } {
  return { hash: createHash('sha256').update(json).digest('hex').slice(0, 32), json };
}
export const INPUT = input('{"listings":[]}');

/** A verdict as the run sends it, for Lena's hunt unless `over` names another; `over`
 *  replaces fields. Send INPUT in the same batch. */
export function verdict(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { property_id: 'p_1', hunt: OWNER_HUNT, stage: 'final', tier: 'maybe', score: 62, why: 'near the ring', tradeoffs: [], unknowns: [],
    red_flags: [], energy: null, input_hash: INPUT.hash, judge_version: 'jv1', models: 'test', ...over };
}

/** A real time in milliseconds for seeded runs: ingest refuses anything that is not one. */
export const T0 = 1_700_000_000_000;

/** Stations for Lena&Tom, used in hand-built list queries (store.ts ListQuery.stations). */
export const OWNER_STATIONS = SEED.stations;

/** What a screen reader says of `html`: the words of everything but what aria-hidden="true" hides, with all it holds (a
 *  .vh's words are said), its tags taken out, its entities read and its spaces folded. */
export function spokenText(html: string): string {
  const VOID = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
  const open: boolean[] = [];   // whether each open element is hidden, its own aria-hidden or a parent's
  let out = '';
  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    const hidden = open.length > 0 && open[open.length - 1]!;
    if (m[4] !== undefined) {
      if (!hidden) out += m[4];
    } else if (m[1]) open.pop();
    else if (!VOID.has(m[2]!.toLowerCase()) && !m[3]!.endsWith('/')) open.push(hidden || /\saria-hidden="true"/.test(m[3]!));
  }
  return out.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/** A list query's search and places for a test that builds one by hand and is not about them: none, so the list holds
 *  every home its filters do (store.ts ListQuery.search, searchWhere). */
export const ANYWHERE = { search: { version: 0, scope: { types: [], postcodes: [], price_min: null, price_max: null, bedrooms_min: null } }, places: [] as Place[] };

/** The hunt's lists hold every home: a new version of its search with `postcodes`,
 *  every postcode of the homes the test has made so far unless said, and no bound; and none of its places with a limit.
 *  For a test of the lists' filters, sorts, rows or costs, whose homes stand anywhere: Lena's search holds a few
 *  postcodes alone, up to a price, and their Station has a limit (tests/fixtures/hunt.json). */
export function holdingEveryHome(raw: DatabaseSync, hunt: string = OWNER_HUNT, postcodes?: string[]): void {
  postcodes ??= raw.prepare(`SELECT DISTINCT postcode FROM properties WHERE postcode IS NOT NULL ORDER BY postcode`).all().map((r) => String((r as { postcode: string }).postcode));
  raw.prepare(`INSERT INTO scopes (at, author, json, hunt_id, person_id) VALUES (?, 'him', ?, ?, ?)`)
    .run(T0, JSON.stringify({ types: [], postcodes, price_min: null, price_max: null, bedrooms_min: null }), hunt, OWNER);
  raw.prepare(`UPDATE hunts SET places = (SELECT json_group_array(json_set(value, '$.limitKm', NULL)) FROM json_each(hunts.places)) WHERE id = ?`).run(hunt);
}

/** One ingest: run r_1 (started and finished at T0), properties p_0..p_{n-1}, each with the
 *  listing site-a:{i}, and a `maybe` verdict for p_0 only. */
export async function seed(env: Env, n: number): Promise<void> {
  const ids = Array.from({ length: n }, (_, i) => i);
  const res = await post(env, '/api/ingest', {
    run: { id: 'r_1', kind: 'normal', started: T0, finished: T0, summary: null },
    inputs: n ? [INPUT] : [],
    properties: ids.map((i) => ({ id: `p_${i}`, postcode: '2800', price: 410000 + i, status: 'for_sale' })),
    listings: ids.map((i) => ({
      key: `site-a:${i}`, property_id: `p_${i}`, source: 'site-a', source_id: String(i), url: `https://x/${i}`,
      data: {}, hash: `h${i}`, row_hash: `r${i}`, price: 410000 + i, status: 'for_sale', missed_runs: 0, gone: false,
    })),
    verdicts: n ? [verdict({ property_id: 'p_0', score: 60, why: 'seeded' })] : [],
  });
  if (res.status !== 200) throw new Error(`seed failed: ${res.status} ${await res.text()}`);
}

// ---------------------------------------------------------------- browsing as a user

import { COOKIE } from '../auth.ts';
import { OWNER, OWNER_HUNT, whoIs, type Here, type Who } from '../people.ts';

/** Default person and hunt for a direct call to a writer. */
export const OWNERS: Here = { person: OWNER, hunt: OWNER_HUNT };
import { CONTRACT, currentPreferences, currentScope, mergedInto, stoodOf } from '../store.ts';
import { signPersonSession } from './session.ts';
import { SITE } from '../push.ts';

/** Forms carry the current value (`was`) and, for guidance or search, the version in force (`base`).
 *  The site applies a post only while that still stands. A test that posts without saying so
 *  posts as a page drawn just then would: browse() fills in what stands now. A test about that
 *  very rule says what it names itself, or turns the filling off (`drawn.fill = false`). */
export const drawn = { fill: true };

async function asDrawn(env: Env, path: string, init: RequestInit): Promise<void> {
  const body = init.body;
  const look = UNCOUNTED.get(env);
  if (!drawn.fill || !look || init.method !== 'POST' || !(body instanceof FormData || body instanceof URLSearchParams)) return;
  const tap = /^\/p\/([A-Za-z0-9_-]+)\/(react|status|mark\/([a-z]+))$/.exec(path);
  if (tap && !body.has('was') && !body.has('after')) {
    let id = tap[1]!;
    for (let next = await mergedInto(look, id), i = 0; next && i < 5; next = await mergedInto(look, id), i++) id = next;
    const { stood } = await stoodOf(look, huntOf(body), id);
    const at = tap[2] === 'react' ? stood.answer : tap[2] === 'status' ? stood.step : stood.marks[tap[3]!] ?? null;
    body.set('was', at === null ? '' : String(at));
  }
  // Same home?: a pair's form names the ads of both sides, and Not this home the ads its list showed.
  const pair = /^\/same\/([0-9]+)$/.exec(path);
  if (pair && !body.has('ads_a') && body.get('answer') !== 'undo') {
    const row = await look.DB.prepare(`SELECT ads_a, ads_b FROM match_candidates WHERE id = ?`).bind(Number(pair[1])).first<{ ads_a: string; ads_b: string }>();
    if (row) for (const side of ['ads_a', 'ads_b'] as const) body.set(side, (JSON.parse(row[side]) as string[]).join(','));
  }
  const separate = /^\/p\/([A-Za-z0-9_-]+)\/separate$/.exec(path);
  if (separate && !body.has('shown')) {
    const here = await look.DB.prepare(`SELECT key FROM listings WHERE property_id = ? ORDER BY key`).bind(separate[1]).all<{ key: string }>();
    body.set('shown', here.results.map((r) => r.key).join(','));
  }
  if (/^\/guidance(\/v\/\d+)?$/.test(path) && !body.has('base')) body.set('base', String((await currentPreferences(look, huntOf(body))).version));
  if (/^\/search(\/v\/\d+)?$/.test(path) && !body.has('base')) body.set('base', String((await currentScope(look, huntOf(body))).version));
}

/** The hunt a test's post is for: the one it names, else Lena's. */
const huntOf = (body: FormData | URLSearchParams): string => String(body.get('hunt') || OWNER_HUNT);

/** What requests left running after their replies (ctx.waitUntil), as the Worker's runtime keeps it. */
const left: Array<Promise<unknown>> = [];
/** The Worker's ExecutionContext, as a test's request gets it: waitUntil keeps the work for `waited`. */
export const CTX = { waitUntil: (p: Promise<unknown>) => void left.push(p), passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
/** Waits for everything requests left running after their replies: the code mails (signin.ts). */
export async function waited(): Promise<void> {
  while (left.length) await Promise.allSettled(left.splice(0));
}

/** A request from a browser carries no bearer token. */
export async function browse(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  await asDrawn(env, path, init);
  return worker.fetch(new Request(ORIGIN + path, init), env, CTX);
}

/** Who `person` is signed in as, Lena unless said: for a test that calls a page itself. */
export async function whoOf(env: Env, person: string = OWNER): Promise<Who> {
  const who = await whoIs(env, person);
  if (!who) throw new Error(`${person} can not sign in`);
  return who;
}

/** The calls every request signed in makes before its page does anything: the one that reads who is
 *  signed in (auth.ts signedIn). The budgets of a page's own calls are on top of it. */
export const GATE = 1;

/** A valid `Cookie` header: `person` signed in just now, Lena unless said. */
export async function session(env: Env, person: string = OWNER): Promise<string> {
  const now = Date.now();
  return `${COOKIE}=${await signPersonSession(env.SESSION_SECRET, { person, signedInAt: now, renewedAt: now })}`;
}

/** A person who can sign in, with their address: in no hunt until seedHunt puts them in one. */
export function seedPerson(raw: DatabaseSync, p: { id: string; email: string; name: string; owner?: boolean }): void {
  raw.prepare(`INSERT INTO people (id, email, name, owner, created) VALUES (?, ?, ?, ?, 0)`).run(p.id, p.email, p.name, p.owner ? 1 : 0);
}

/** A hunt's places, written as a Save writes them: the list, its version moved by
 *  one, and the hunt's `answers` counter moved in the same call. One call on a new hunt leaves it at 1. */
export async function seedPlaces(env: Env, hunt: string, places: Place[]): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`UPDATE hunts SET places = ?, places_version = places_version + 1 WHERE id = ?`).bind(JSON.stringify(places), hunt),
    changed(env.DB, 'answers', hunt),
  ]);
}

/** Create a hunt as Lena and add each member as [person, hunting for themselves, joined at].
 *  Unless `madeAt` is given, keep Lena&Tom first in the oldest-first list. */
export function seedHunt(raw: DatabaseSync, h: { id: string; name: string; members: Array<[person: string, forThem: boolean, joined: number]>; madeAt?: number }): void {
  raw.prepare(`INSERT INTO hunts (id, name, made_by, made_at) VALUES (?1, ?2, ?3, COALESCE(?4, (SELECT made_at + 1 FROM hunts WHERE id = ?5)))`)
    .run(h.id, h.name, OWNER, h.madeAt ?? null, OWNER_HUNT);
  for (const [person, forThem, joined] of h.members) {
    raw.prepare(`INSERT INTO members (hunt_id, person_id, for_them, added_by, joined) VALUES (?, ?, ?, ?, ?)`)
      .run(h.id, person, forThem ? 1 : 0, OWNER, joined);
  }
}

/** Mark training complete at `at` for the specified hunt, defaulting to Lena&Tom.
 *  Push tests may start before the first verdict, when store.ts markCalibrated has no effect. */
export async function taught(env: Env, at: number, hunt: string = OWNER_HUNT): Promise<void> {
  await byHand(env).prepare(`UPDATE hunts SET calibrated_at = ? WHERE id = ?`).bind(at, hunt).run();
}

/** A claim made by hand, of an opportunity not sent, with a delivery for each person named (Lena's by
 *  default), as store.ts claimPushes makes them. A claim inserted by hand without it has
 *  no delivery. */
export function claimed(raw: DatabaseSync, c: { key: string; at: number; hunt?: string; people?: string[] }): void {
  const hunt = c.hunt ?? OWNER_HUNT;
  raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, title, message, click) VALUES (?, 'opportunity', ?, ?, ?, ?, ?)`)
    .run(hunt, c.key, c.at, `Opportunity: ${c.key}`, `said of ${c.key}`, `${SITE}/p/${c.key}?via=push`);
  for (const person of c.people ?? [OWNER]) {
    raw.prepare(`INSERT INTO deliveries (person_id, hunt_id, key, at) VALUES (?, ?, ?, ?)`).run(person, hunt, c.key, c.at);
  }
}

/** For each [id, tier, score, at]: a property, its listing site-a:{suffix} at
 *  https://x/{suffix}, run r_1, and a current verdict made at `at`. */
export async function seedVerdicts(env: Env, rows: Array<[string, string, number, number]>): Promise<void> {
  const db = byHand(env);
  await db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_1', 'normal', 1000, 1000, 'done')`).run();
  await db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).bind(INPUT.hash, INPUT.json).run();
  for (const [id, tier, score, at] of rows) {
    const suffix = id.replace(/^p_/, '');
    await db.prepare(`INSERT INTO properties (id, postcode, street, number, price, first_seen, last_seen)
                      VALUES (?, '2800', 'Teststraat', '1', 410000, ?, ?)`).bind(id, at, at).run();
    await db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                      VALUES (?, ?, 'site-a', ?, ?, '{}', 'h', 'r', 410000, ?, ?)`)
      .bind(`site-a:${suffix}`, id, suffix, `https://x/${suffix}`, at, at).run();
    await db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
                      VALUES (?, ?, 'r_1', ?, 'final', ?, ?, 'seeded', ?, 'jv1', 'test')`)
      .bind(`${id}:r_1:final`, id, at, tier, score, INPUT.hash).run();
  }
}
