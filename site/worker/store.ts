// Every SQL statement the Worker runs. D1 is reached nowhere else.

import type { Env } from './env.ts';
import { CLOSED_FROM, OLD_ADS_RUNS, RUNS_BACK, type ClosedArea, type HealthPoint, type OldAds, type RunPoint } from './faults.ts';
import { checkPlaces, placeStatement } from './lib/place.ts';
import { checkPrints, printStatement } from './lib/prints.ts';
import { addressKey, addressParts, IDENTITY, looksMisread } from './lib/address.ts';
import { buildOf, changed, changedByRun, counters, keep, keptRead, marksKey, ofHunt, once, versionOf, type Kept } from './lib/cache.ts';
import { many } from './lib/db.ts';
import { BY_MAIL, UNCOUNTED } from './lib/sources.ts';
import { place, streetLine } from './lib/html.ts';
import { told, type Ad } from './lib/history.ts';
import { COUNTED, countedOf, type Counted } from './lib/counted.ts';
import { factIn, parkedOf, PARKED, PARKED_ADS, SAID as SAID_OF_PARKING, saidOf, type Parked, type ParkingAd, type Said } from './lib/parking.ts';
import { ASKS, GIVEN_ON, joinStatements, OFFERED } from './joins.ts';
import { EXTRAS, fullest, LEAST, PAY, placeIn, splitWords } from './lib/price.ts';
import { vatSaid, vatStatement } from './lib/vat.ts';
import { actedStatement, candidateStatement, candidatesNow, endGuards, holds, keepApart, notActedOn, refreshPrints, settledStatement, stillPlaced, trip, wordOf, wordStatements,
  type Settled, type Word } from './same.ts';
import { distances, kmSql, kmTo, NOT_SEARCHED, pastLimit, placesArg, placesIn, postcodesOf, rideStations, stationsPlace, townPostcodes, unsearchable, WHERE_GROUPS, wireOf,
  withinSql, type Place } from './lib/places.ts';
import { BUILDING, buildingOf, flatsOf, nounOf } from './lib/fold.ts';
import { TOWN_AT } from './map/towns.ts';
import { appKey, type Device } from './webpush.ts';
import { OWNER, OWNER_HUNT, pageHunt, WHO, whoMap, type Here, type Who, type WhoRow } from './people.ts';
import { legacyNumbers, NUMBERS_COLUMNS, numbersOf, type NumbersRow } from './numbers.ts';
import { mayJudge, type Key } from './api.ts';   // read inside functions alone, so the cycle through api.ts is safe

/** The version of the wire between the run and the site. 2: the run carries
 *  the hunt. */
export const CONTRACT = 2;
/** The owner's hunt, as SQL text: whose taste stateMeta tells of. */
const OWNERS_HUNT = huntSql(OWNER_HUNT);
export const MAX_BATCH = 50; // rows per ingest: kept to the 10 ms of CPU the free plan gave

const RUN_KINDS = ['sweep', 'normal', 'mac'];
const BATCH_KEYS = ['contract', 'run', 'properties', 'listings', 'events', 'verdicts', 'health', 'proposals', 'inputs', 'pages', 'merges',
  'candidates', 'skipped', 'mail', 'places', 'register_ids', 'missed', 'register_checked', 'prints', 'settled', 'reports', 'readdressed'];
/** What a judge said and the input it said it on, the counts of runs an ad was absent from its
 *  search (`missed`), an address the register gave nothing for (`register_checked`), the prints
 *  of photos (`prints`, lib/prints.ts) and the pairs the run settled as two homes (`settled`,
 *  same.ts settledStatement): the parts of a batch that cannot change which home is which. A batch of these alone, or of no rows
 *  at all (a run's head, its end), has no look to make, so it does not run the identity pass first
 *  (`tidied`), which reads every home: the judging sends one such batch a verdict, hundreds a
 *  night. Every other part runs the pass as before, and so would a part added later until it is
 *  named here. The hourly cron runs it whatever is sent (push.ts `cron`). */
const NO_IDENTITY = ['verdicts', 'inputs', 'missed', 'register_checked', 'prints', 'settled', 'reports'];
/** The steps of a collecting run's upkeep, in the order it takes them. */
export const UPKEEP_STEPS = ['load', 'dedupe', 'compare', 'addresses', 'place', 'sun', 'readings', 'rooms'];
/** The steps of these that no run is told to take: none. A step that turns out bad is named here, and from that deploy on runs leave it out (house/run.py ASKED_FOR);
 *  a pass by hand does it still, and reports it as ever. */
export const HELD_BACK: string[] = [];
const STEP_OUTCOMES = ['ok', 'stopped', 'skipped'];
const STEP_COUNTS = ['done', 'asked', 'left', 'pairs'];
const MAX_STEP_LINE = 300;       // characters of what a step says of itself
const MAX_KEY = 200;             // characters of an address key
const RUN_STATUS = ['running', 'done', 'failed'];
export const STAGES = ['screen', 'assess', 'final'];   // in the order a home goes through them
/** The dimensions of his taste a judge scores a home on, 0 to 4 each, or unknown. The site draws
 *  them; changing this list changes what the judge is asked, so it raises CONTRACT. */
export const FIT = ['location', 'space', 'light', 'energy', 'condition', 'outdoor', 'price'];
const FIT_BASIS = ['facts', 'text', 'photos'];   // what a score rests on: the listing's facts, its text, its photos
const LEASE = 45 * 60_000;       // how long one write holds the run's place
const MAX_LEASE_MINUTES = 360;
const MAX_INPUT = 200_000;       // characters of one judge input
const MAX_MERGES = 4;            // a merge is some sixteen statements, the two of its place among them
const MAX_EVIDENCE = 4_000;      // characters of what the run counted for one pair, as JSON
const MAX_RULE = 60;             // characters of a rule's name
const MAX_SLOT = 99;             // homes one address may hold, each one stated on purpose
const TIDY = 200;                // homes without a key looked at in one go
const ADDRESS_ID = /^be-(vl|bru):[0-9A-Za-z:.\/-]{1,60}$/;   // an address in the official register: be-vl:7000001
const AHEAD = 5 * 60_000;        // how far a run's clock may be ahead of the site's
const MAX_PAGE = 1_500_000;      // base64 characters of one gzipped failing page: under D1's 2 MB a value
export const PROPERTY_STATUS = ['for_sale', 'under_option', 'gone'];
const EVENT_KINDS = ['new', 'price', 'status', 'description', 'photos', 'gone', 'relisted'];
/** The gone rule: an ad is gone only after this many runs in a row
 *  absent from a search that read its part of his search to the end, and then only for what its
 *  page said: 1, as the page is the proof. The same numbers as schema/gone-rule.json,
 *  which the run reads (house/gone.py); the database refuses an ad marked gone sooner on any write.
 *  An ad of the sources no run can count goes when every other ad of its home has: `others`, theirs alone. */
export const GONE_AFTER = 1;
/** The count for an ad whose page says under option: it is there still, and under option until then. */
export const OPTION_GONE_AFTER = 3;
export const GONE_BECAUSE = ['missing', 'sold', 'under_option', 'others'];
const MISSED_FIELDS = ['key', 'property_id', 'missed_runs', 'gone', 'status'];
const MOST_MISSED = 10_000;
export const TIERS = ['opportunity', 'maybe', 'no'];

type Json = Record<string, unknown>;

export interface IngestBody {
  run?: Json;
  properties?: Json[];
  listings?: Json[];
  events?: Json[];
  verdicts?: Json[];
  health?: Json[];
  contract?: unknown;
  proposals?: Json[];
  inputs?: Json[];
  pages?: Json[];
  merges?: Json[];
  candidates?: Json[];
  skipped?: Json[];
  mail?: Json[];
  places?: Json[];
  register_ids?: Json[];
  missed?: Json[];
  register_checked?: Json[];
  prints?: Json[];
  settled?: Json[];
  reports?: Json[];
  readdressed?: Json[];
}

export type Counts = Record<'properties' | 'listings' | 'events' | 'verdicts' | 'health' | 'proposals' | 'inputs' | 'pages'
  | 'merges' | 'candidates' | 'skipped' | 'mail' | 'places' | 'register_ids' | 'missed' | 'register_checked' | 'prints' | 'settled' | 'reports' | 'readdressed', number>;

/** A batch the run should not have sent. `status` is the HTTP answer. */
export class Refused extends Error {
  status: number;
  extra: Json;

  // Fields are declared, not parameter properties: Node runs these files by stripping types.
  constructor(status: number, message: string, extra: Json = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** Text that says something: an empty or blank one is nothing sent. */
const filled = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
/** SQL: what blanks a text is made of, and a text field that keeps its stored value when it is sent
 *  as nothing: null, '' or blanks only. */
export const BLANKS = "' ' || char(9, 10, 13)";
const KEPT = (field: string) => `${field} = COALESCE(NULLIF(trim(excluded.${field}, ${BLANKS}), ''), ${field})`;
/** SQL, in a property row's upsert: the home stands where the official register puts its address, and the
 *  row leaves that address as it is. Portals can put the same address in different places, so a new ad must
 *  not move the register's pin. */
const PLACED = `(properties.placed_key = excluded.address_key AND properties.lat IS NOT NULL AND properties.lon IS NOT NULL)`;
/** The pin of a home whose address is written anew (`?6` its key): the register's while the address is the one it
 *  was brought for, else the one sent with it, else none when it was the register's for the address before. */
const KEPT_PIN = (x: string, sent: string) => `CASE WHEN placed_key = ?6 THEN ${x} WHEN ${sent} IS NOT NULL THEN ${sent} WHEN placed_key IS NOT NULL THEN NULL ELSE ${x} END`;
/** A pin that was the register's for another address says nothing of this one: what the row says, or none. */
const PINNED = (x: string) => `${x} = CASE WHEN ${PLACED} THEN ${x} WHEN properties.placed_key IS NOT NULL AND excluded.address_key IS NOT NULL THEN excluded.${x} ELSE COALESCE(excluded.${x}, ${x}) END`;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);

/** One of the batch's arrays: absent is empty; anything but a list of objects is refused. */
function rows(v: unknown, name: string): Json[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Refused(400, `"${name}" must be a list`);
  for (const row of v) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new Refused(400, `"${name}" holds something that is not an object`);
  }
  return v as Json[];
}

// Ids travel in URLs (/p/{id}, /preferences/{id}): only what a route can carry.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const RUN_ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const SOURCE = /^[a-z][a-z0-9_-]{0,31}$/;
const DAY = 86_400_000;

function needId(row: Json, field: string, what: string): string {
  const v = need(row, field, what);
  if (!ID.test(v)) throw new Refused(400, `${what}: "${field}" may hold only letters, digits, _ and -`);
  return v;
}

function need(row: Json, field: string, what: string): string {
  const v = str(row[field]);
  if (!v) throw new Refused(400, `${what}: "${field}" is missing`);
  return v;
}

function oneOf(value: unknown, allowed: string[], what: string): string {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Refused(400, `${what}: ${JSON.stringify(value)} is not one of ${allowed.join(', ')}`);
  }
  return value;
}

/** A verdict's fit, checked: exactly the dimensions of FIT, each a whole score 0 to 4 with what
 *  it rests on, or an unknown that claims nothing. Returns the JSON to store, or null. */
function fitOf(v: Json, what: string): string | null {
  const fit = v.fit;
  if (fit == null) return null;
  const no = (why: string) => new Refused(400, `${what}: fit ${why}`);
  if (typeof fit !== 'object' || Array.isArray(fit)) throw no('must be an object with one entry for each dimension');
  const given = fit as Record<string, unknown>;
  const stray = Object.keys(given).find((k) => !FIT.includes(k));
  if (stray) throw no(`has "${stray}", which is not one of ${FIT.join(', ')}`);
  const clean: Record<string, Json> = {};
  for (const name of FIT) {
    const d = given[name];
    if (d === null || typeof d !== 'object' || Array.isArray(d)) throw no(`lacks "${name}": say {"score": null, "basis": null, "note": null} for an unknown`);
    const { score, basis, note, ...rest } = d as Json;
    if (Object.keys(rest).length) throw no(`"${name}" has "${Object.keys(rest)[0]}", which is not part of it`);
    if (score !== null && !(typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 4)) throw no(`"${name}": score must be a whole number 0 to 4, or null`);
    if (score === null ? basis !== null : !FIT_BASIS.includes(basis as string)) {
      throw no(`"${name}": basis must be ${score === null ? 'null for an unknown' : `one of ${FIT_BASIS.join(', ')}`}`);
    }
    if (note !== null && !(typeof note === 'string' && note.length > 0 && note.length <= 80)) throw no(`"${name}": note must be 1 to 80 characters, or null`);
    clean[name] = { score, basis, note };
  }
  return JSON.stringify(clean);
}

const sha32 = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
};

/** A hunt's versions as a run says them (contract 2, `run.hunts`): the judge it judged that hunt
 *  with, its screener, and the version of the hunt's search it collected with. Each is said once a
 *  run: run_hunts keeps the first, and a message naming another is refused. */
export interface RunHunt { hunt: string; judge_version?: string; screen_version?: string; scope_version?: number }

interface RunHead {
  id: string; kind: string; started: number; status: string; finished: number | null;
  summary: string | null; sha: string | null;
  hunts: RunHunt[];               // what this message says of each hunt's versions (runHuntsOf)
  steps: string | null;           // what its upkeep did so far, a step by its name, as JSON (stepsOf)
  only: unknown;                  // a catch-up's one hunt, checked by runHuntsKnown: a hunt's id, or null
  judged: boolean;                // its judges are done, and it goes on (house/upkeep.py _begin): said in one batch, and not stored
}

/** A version of a hunt's judge or screener: the first 12 hex of a SHA-256. */
const VERSION = /^[0-9a-f]{12}$/;
const RUN_HUNT_KEYS = ['hunt', 'judge_version', 'screen_version', 'scope_version'];
/** Contract 1 said these at the top of a run; contract 2 says them per hunt. */
const SAID_PER_HUNT = ['judge_version', 'screen_version', 'scope_version'];

/** What a run says of each hunt's versions, checked for its shape: each hunt once, each version 12
 *  hex, a search's version a whole number. That each hunt is one the site holds, and the key may
 *  write, and that a search's version is that hunt's, is checked against what is stored (runHuntsKnown). */
function runHuntsOf(v: unknown): RunHunt[] {
  if (v == null) return [];
  const list_ = 'run.hunts must be a list, a hunt\'s versions each';
  if (!Array.isArray(v)) throw new Refused(400, list_);
  const named = new Set<string>();
  return v.map((h) => {
    if (h === null || typeof h !== 'object' || Array.isArray(h)) throw new Refused(400, list_);
    const r = h as Json;
    const stray = Object.keys(r).find((k) => !RUN_HUNT_KEYS.includes(k));
    if (stray) throw new Refused(400, `run.hunts: "${stray}" is not part of a hunt's versions`);
    if (typeof r.hunt !== 'string' || !r.hunt) throw new Refused(400, 'run.hunts: "hunt" is required, the hunt the versions are of');
    const hunt = r.hunt.slice(0, 64);
    if (named.has(hunt)) throw new Refused(400, `run.hunts: ${hunt} is named twice`);
    named.add(hunt);
    const out: RunHunt = { hunt: r.hunt };
    for (const k of ['judge_version', 'screen_version'] as const) {
      if (r[k] == null) continue;
      if (typeof r[k] !== 'string' || !VERSION.test(r[k])) throw new Refused(400, `run.hunts: ${hunt}'s ${k} must be 12 hex characters`);
      out[k] = r[k];
    }
    if (r.scope_version != null) {
      if (!Number.isInteger(r.scope_version) || (r.scope_version as number) < 1) {
        throw new Refused(400, `run.hunts: ${hunt}'s scope_version must be a whole number, a version of its search`);
      }
      out.scope_version = r.scope_version as number;
    }
    return out;
  });
}

/** Each hunt a run names is one the site holds and `key` may write, and the search's version it
 *  says it collected with is a version of that hunt's search. */
async function runHuntsKnown(env: Env, key: Key, run: RunHead): Promise<void> {
  if (run.only !== null) {
    try {
      run.only = await knownHunt(env, key, run.only);
    } catch (err) {
      throw err instanceof Refused ? new Refused(400, `run.only: ${err.message}`) : err;
    }
  }
  await Promise.all(run.hunts.map(async (h) => {
    try {
      await knownHunt(env, key, h.hunt);
    } catch (err) {
      throw err instanceof Refused ? new Refused(400, `run.hunts: ${err.message}`) : err;
    }
    if (h.scope_version === undefined) return;
    if (!await env.DB.prepare(`SELECT 1 AS n FROM scopes WHERE hunt_id = ? AND version = ?`).bind(h.hunt, h.scope_version).first()) {
      throw new Refused(400, `run.hunts: scope_version ${h.scope_version} is not a version of ${h.hunt}'s search`);
    }
  }));
}

/** What a collecting run's upkeep did, a step at a time, as the run says it: each step one of
 *  UPKEEP_STEPS, with its outcome (`ok`, `stopped` cut short, `skipped` not run), its counts as whole
 *  numbers (`left` null when not known) and one line of at most 300 characters. The JSON to store,
 *  or null when the run says no step. */
function stepsOf(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Refused(400, 'run: "steps" must be an object, each step under its name');
  const out: Json = {};
  for (const [name, s] of Object.entries(v as Json)) {
    if (!UPKEEP_STEPS.includes(name)) throw new Refused(400, `run: "${name}" is not a step of the run's upkeep (${UPKEEP_STEPS.join(', ')})`);
    if (s === null || typeof s !== 'object' || Array.isArray(s)) throw new Refused(400, `run: step ${name} must be an object`);
    const said = s as Json;
    const stray = Object.keys(said).find((k) => k !== 'outcome' && k !== 'line' && !STEP_COUNTS.includes(k));
    if (stray) throw new Refused(400, `run: step ${name}: "${stray}" is not part of it`);
    const step: Json = { outcome: oneOf(said.outcome, STEP_OUTCOMES, `run: step ${name}: outcome`) };
    for (const k of STEP_COUNTS) {
      const n = said[k];
      if (k === 'left' && n === null) { step[k] = null; continue; }
      if (!Number.isInteger(n) || (n as number) < 0) throw new Refused(400, `run: step ${name}: "${k}" must be a whole number${k === 'left' ? ', or null' : ''}`);
      step[k] = n;
    }
    if (typeof said.line !== 'string' || [...said.line].length > MAX_STEP_LINE) {
      throw new Refused(400, `run: step ${name}: "line" must be text of at most ${MAX_STEP_LINE} characters`);
    }
    step.line = said.line;
    out[name] = step;
  }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

/** The run a request names, checked. A run with an end and no status is done. */
function runHead(run: unknown, now: number): RunHead {
  if (run === null || typeof run !== 'object' || Array.isArray(run)) throw new Refused(400, 'a batch needs a "run"');
  const r = run as Json;
  if (SAID_PER_HUNT.some((k) => Object.hasOwn(r, k))) throw new Refused(400, 'contract 2 names them per hunt, in run.hunts');
  const id = str(r.id);
  if (!id || !RUN_ID.test(id)) throw new Refused(400, 'run: "id" is missing or has characters it may not');
  const started = num(r.started);
  // Milliseconds, and not the future: a wrong unit would silence the 24-hour alarm for good, and
  // a run stamped hours ahead would outrank every real run until the clock caught up.
  if (started === null || started < 1_500_000_000_000 || started > now + AHEAD) {
    throw new Refused(400, 'run: "started" must be a time in milliseconds, not in the future');
  }
  const finished = num(r.finished);
  return {
    id, started, finished, kind: oneOf(r.kind, RUN_KINDS, 'run.kind'),
    status: r.status == null ? (finished === null ? 'running' : 'done') : oneOf(r.status, RUN_STATUS, 'run.status'),
    summary: str(r.summary), sha: str(r.sha), hunts: runHuntsOf(r.hunts), steps: stepsOf(r.steps), only: r.only ?? null, judged: r.judged === true,
  };
}

/** Reads the running runs alone, by runs_running: not every run there ever was. */
const HOLDER = `SELECT id, started, lease_until FROM runs WHERE id <> ? AND status = 'running' AND lease_until > ?
                ORDER BY lease_until DESC LIMIT 1`;

/** One run at a time. Refuses while another run's lease is live; otherwise says whether this
 *  write holds the place. An old run's batch arriving late is stored but holds nothing: it would
 *  keep the next run out. `own` is this run's status so far, if it exists. Each hunt's versions a
 *  run said are said once: a message that names another is refused (run_hunts keeps the first). */
async function standing(env: Env, run: RunHead, now: number): Promise<{ holds: boolean; own: string | null }> {
  const [holder, facts, said] = await Promise.all([
    env.DB.prepare(HOLDER).bind(run.id, now).first<Json>(),
    // The newest other run by runs_started, from its newest end: a row or two, however many runs there were.
    env.DB.prepare(`SELECT (SELECT started FROM runs WHERE id <> ?1 ORDER BY started DESC LIMIT 1) AS newest, (SELECT status FROM runs WHERE id = ?1) AS own`)
      .bind(run.id).first<{ newest: number | null; own: string | null }>(),
    run.hunts.length
      ? env.DB.prepare(`SELECT hunt_id, judge_version, screen_version, scope_version FROM run_hunts WHERE run_id = ?`).bind(run.id)
        .all<{ hunt_id: string; judge_version: string | null; screen_version: string | null; scope_version: number | null }>()
      : null,
  ]);
  for (const h of run.hunts) {
    const stored = said?.results.find((r) => r.hunt_id === h.hunt);
    for (const k of SAID_PER_HUNT as Array<'judge_version' | 'screen_version' | 'scope_version'>) {
      const was = stored?.[k] ?? null;
      if (h[k] !== undefined && was !== null && was !== h[k]) {
        throw new Refused(409, `run.hunts: ${h.hunt}'s ${k} is said once a run, and this run said ${was}`, { run: { id: run.id, hunt: h.hunt, [k]: was } });
      }
    }
  }
  if (holder) throw new Refused(409, 'another run holds the lease', { run: holder });
  return { holds: run.status === 'running' && run.started >= (facts?.newest ?? 0), own: facts?.own ?? null };
}

/** The look above and the write below are two steps, so two runs looking at the same moment
 *  would both pass. This statement goes first in the write: it fails when another run holds the
 *  lease by then, and takes the whole batch down with it. */
function leaseGuard(db: D1Database, run: RunHead, now: number): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO lease_guard (held_by_another_run) SELECT NULL FROM runs WHERE id <> ? AND status = 'running' AND lease_until > ? LIMIT 1`,
  ).bind(run.id, now);
}

/** Run a guarded batch; a tripped guard is the same refusal as the look would have given. */
async function writeGuarded(env: Env, run: RunHead, now: number, statements: D1PreparedStatement[]): Promise<void> {
  try {
    await env.DB.batch([leaseGuard(env.DB, run, now), ...statements]);
  } catch (err) {
    if (!String(err).includes('lease_guard')) throw err;
    throw new Refused(409, 'another run holds the lease', { run: await env.DB.prepare(HOLDER).bind(run.id, now).first<Json>() });
  }
}

/** A later message about a run may add its end, summary and status; an earlier one arriving
 *  late never takes them away. A run that ended stays as it ended: its status and its end are
 *  not changed by any later message, so a failed run is never made a finished one. Its versions
 *  are each hunt's (runHuntStatement); runs.judge_version and runs.scope_version are kept for the
 *  runs before contract 2 alone. A write that holds the place renews the lease
 *  by the length the run asked for when it started (`ms`, else 45 minutes). What its upkeep did
 *  (`steps`) is added to, step by step: a message that arrives late, saying fewer steps, takes
 *  none away. */
function runStatement(db: D1Database, run: RunHead, holds: boolean, now: number, ms: number | null = null): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO runs (id, kind, started, finished, summary, status, lease_until, lease_ms, sha, steps, only)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, only = COALESCE(runs.only, excluded.only),
       steps = CASE WHEN excluded.steps IS NULL THEN runs.steps WHEN runs.steps IS NULL THEN excluded.steps
                    ELSE json_patch(runs.steps, excluded.steps) END,
       finished = CASE WHEN runs.status <> 'running' THEN COALESCE(runs.finished, excluded.finished) ELSE COALESCE(excluded.finished, runs.finished) END,
       summary = COALESCE(excluded.summary, runs.summary),
       status = CASE WHEN runs.status <> 'running' THEN runs.status WHEN excluded.status <> 'running' THEN excluded.status ELSE runs.status END,
       lease_until = CASE WHEN excluded.status <> 'running' OR runs.status <> 'running' THEN NULL
                          WHEN ? = 0 THEN runs.lease_until
                          ELSE MAX(COALESCE(runs.lease_until, 0), ? + COALESCE(excluded.lease_ms, runs.lease_ms, ?)) END,
       lease_ms = COALESCE(excluded.lease_ms, runs.lease_ms),
       sha = COALESCE(excluded.sha, runs.sha)`,
  ).bind(run.id, run.kind, run.started, run.finished, run.summary, run.status,
    holds && run.status === 'running' ? now + (ms ?? LEASE) : null, ms, run.sha, run.steps, run.only as string | null, holds ? 1 : 0, now, LEASE);
}

/** What a run says of one hunt's versions, written once: a version goes in only where none was
 *  said yet, so a message that says again what was said, or says less, writes nothing (standing()
 *  refuses one that says another; this is the same rule at the write). */
export function runHuntStatement(db: D1Database, runId: string, h: RunHunt): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO run_hunts (run_id, hunt_id, judge_version, screen_version, scope_version) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(run_id, hunt_id) DO UPDATE SET judge_version = COALESCE(run_hunts.judge_version, excluded.judge_version),
       screen_version = COALESCE(run_hunts.screen_version, excluded.screen_version), scope_version = COALESCE(run_hunts.scope_version, excluded.scope_version)
     WHERE (run_hunts.judge_version IS NULL AND excluded.judge_version IS NOT NULL) OR (run_hunts.screen_version IS NULL AND excluded.screen_version IS NOT NULL)
        OR (run_hunts.scope_version IS NULL AND excluded.scope_version IS NOT NULL)`,
  ).bind(runId, h.hunt, h.judge_version ?? null, h.screen_version ?? null, h.scope_version ?? null);
}

/** The contract a run's start or batch says, when it says another than this site's. */
const otherContract = (said: unknown, what: string) =>
  new Refused(400, `this site speaks contract ${CONTRACT}; ${what} says ${said === undefined ? 'none' : `contract ${JSON.stringify(said)}`}`);

const ONLY_HOME_SAID = `SELECT value FROM settings WHERE key = 'only_home'`;

/** A run announces itself and takes the lease; the same run again renews it. A run that ended
 *  cannot start again: its id is spent. It says the contract it speaks, which must be this site's,
 *  and each hunt's versions (`hunts`, as a batch's run.hunts). `only_home`, where a new run says so: whether
 *  the buyer owns no other home (lib/vat.ts). When that changes, every stored price is worked out anew. A run
 *  that renews its lease changes nothing of it: its homes are judged by what it said at its start. */
export async function startRun(env: Env, key: Key, body: unknown, now: number) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Refused(400, 'the body is not an object');
  if ((body as Json).contract !== CONTRACT) throw otherContract((body as Json).contract, 'the run');
  const run = { ...runHead(body, now), status: 'running', finished: null };
  const asked = (body as Json).lease_minutes;
  const minutes = asked == null ? null : num(asked);
  if (asked != null && (minutes === null || minutes < 1 || minutes > MAX_LEASE_MINUTES)) throw new Refused(400, `lease_minutes: 1 to ${MAX_LEASE_MINUTES}`);
  const only = (body as Json).only_home;
  if (only !== undefined && typeof only !== 'boolean') throw new Refused(400, 'only_home: true or false');
  await runHuntsKnown(env, key, run);
  const { holds, own } = await standing(env, run, now);
  if (own !== null && own !== 'running') throw new Refused(409, 'this run already ended', { run: { id: run.id, status: own } });
  const before = own === null && only !== undefined ? ((await env.DB.prepare(ONLY_HOME_SAID).first<{ value: string }>())?.value ?? 'false') : null;
  await writeGuarded(env, run, now, [runStatement(env.DB, run, holds, now, minutes === null ? null : minutes * 60_000),
    ...run.hunts.map((h) => runHuntStatement(env.DB, run.id, h)),
    // A run that begins ends every Undo of The search: what a hunt's places were is forgotten. One already under way,
    // renewing its lease, read them at its start, and ends none.
    ...(own === null ? [env.DB.prepare(`UPDATE place_changes SET before = NULL WHERE before IS NOT NULL`)] : []),
    ...(before === null || before === String(only) ? [] : [
      env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('only_home', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).bind(String(only)),
      env.DB.prepare(EXTRAS('SELECT id FROM properties')),
      env.DB.prepare(`UPDATE data_version SET data = data + 1 WHERE one = 1`)])]);
  const [row, counted, meta] = await Promise.all([
    env.DB.prepare(`SELECT lease_until FROM runs WHERE id = ?`).bind(run.id).first<{ lease_until: number | null }>(),
    env.DB.prepare(ONLY_HOME_SAID).first<{ value: string }>(),
    stateMeta(env, now),
  ]);
  return { ok: true, lease_until: row?.lease_until ?? null, only_home: counted?.value === 'true', calibrated: meta.calibrated, last_done: meta.last_run, steps: UPKEEP_STEPS.filter((s) => !HELD_BACK.includes(s)) };
}

/** What a batch held back: a merge that was not made, or an ad that stays in the home his answer
 *  keeps it in, each with the answer of his it would have gone against. */
export type Held = Json;

/** One verdict of a batch as it is stored: its id (home:run:stage:hunt, contract 2) and its
 *  content, in the order of the columns CHANGED compares, ?2 to ?16. The hunt is in the id, so the
 *  same id is always the same hunt's. */
function verdictRow(v: Json, runId: string, at: number) {
  const stage = v.stage as string;
  const content = [v.property_id, stage, at, oneOf(v.tier, TIERS, 'verdict.tier'), num(v.score), need(v, 'why', 'verdict'),
    JSON.stringify(list(v.tradeoffs)), JSON.stringify(list(v.unknowns)), JSON.stringify(list(v.red_flags)),
    str(v.energy), v.input_hash, v.judge_version, str(v.models) ?? '', v.raw == null ? null : JSON.stringify(v.raw),
    fitOf(v, `verdict for ${v.property_id}`)];
  return { id: `${v.property_id}:${runId}:${stage}:${v.hunt}`, property_id: v.property_id as string, hunt: v.hunt as string, stage,
    input_hash: v.input_hash as string, rank: STAGES.indexOf(stage) + 1, content, places: placesRead(v.places, `verdict for ${v.property_id}`) };
}

/** A place's id as the site makes them (lib/places.ts). Checked by shape alone: a Save made while a run
 *  judges removes ids the run still sends. */
const PLACE_ID = /^pl_[a-z]{6,8}$/;

/** What a verdict read of its hunt's places: `[{id, km}]`, at most 8, `km` 0 or
 *  more, or null for a home with no location. Kept as JSON beside the verdict, and not part of what it
 *  said (CHANGED): sent again with other places, a verdict is the same verdict. Null when it read none. */
function placesRead(v: unknown, what: string): string | null {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length > 8) throw new Refused(400, `${what}: "places" must be a list of at most 8 places, each its id and km`);
  return JSON.stringify(v.map((p) => {
    if (p === null || typeof p !== 'object' || Array.isArray(p)) throw new Refused(400, `${what}: "places" must be a list of at most 8 places, each its id and km`);
    const r = p as Json;
    const stray = Object.keys(r).find((k) => k !== 'id' && k !== 'km');
    if (stray) throw new Refused(400, `${what}: places: "${stray.slice(0, 40)}" is not part of a place it read`);
    if (typeof r.id !== 'string' || !PLACE_ID.test(r.id)) throw new Refused(400, `${what}: places: an id is pl_ and 6 to 8 lowercase letters`);
    if (r.km !== null && (typeof r.km !== 'number' || !Number.isFinite(r.km) || r.km < 0)) throw new Refused(400, `${what}: places: ${r.id}'s km must be 0 or more, or null`);
    return { id: r.id, km: r.km };
  }));
}

/** A run's report of one hunt: homes judged, new, waiting and not yet checked,
 *  the places version it read, and whether it was a catch-up of that hunt alone. */
export interface Report { hunt: string; judged: number; new: number; waiting: number; unchecked: number; places: number; only: boolean }
const REPORT_KEYS = ['hunt', 'judged', 'new', 'waiting', 'unchecked', 'places', 'only'];
const REPORT_COUNTS = ['judged', 'new', 'waiting', 'unchecked', 'places'] as const;

/** A batch's reports, checked for their shape as runHuntsOf checks run.hunts: each hunt once, each count a
 *  whole number of 0 or more, `only` true or false. That each hunt is one the site holds, the key may write,
 *  and whose places reached the version the report read is reportsKnown's. */
function reportsOf(list: Json[]): Report[] {
  const named = new Set<string>();
  return list.map((r) => {
    const stray = Object.keys(r).find((k) => !REPORT_KEYS.includes(k));
    if (stray) throw new Refused(400, `reports: "${stray.slice(0, 40)}" is not part of a hunt's report`);
    if (typeof r.hunt !== 'string' || !r.hunt) throw new Refused(400, 'reports: "hunt" is required, the hunt the report is of');
    const hunt = r.hunt.slice(0, 64);
    if (named.has(hunt)) throw new Refused(400, `reports: ${hunt} is named twice`);
    named.add(hunt);
    for (const k of REPORT_COUNTS) {
      if (!Number.isInteger(r[k]) || (r[k] as number) < 0) throw new Refused(400, `reports: ${hunt}'s ${k} must be a whole number, 0 or more`);
    }
    if (typeof r.only !== 'boolean') throw new Refused(400, `reports: ${hunt}'s only must be true or false`);
    return { hunt: r.hunt, judged: r.judged as number, new: r.new as number, waiting: r.waiting as number, unchecked: r.unchecked as number,
      places: r.places as number, only: r.only };
  });
}

/** Each reported hunt is one the site holds and `key` may write, and its places reached the version the
 *  report read. Its places as stored and their version, by hunt, for keepReports. */
async function reportsKnown(env: Env, key: Key, reports: Report[]): Promise<Map<string, { places: string; version: number }>> {
  await Promise.all(reports.map(async (r) => {
    try {
      await knownHunt(env, key, r.hunt);
    } catch (err) {
      throw err instanceof Refused ? new Refused(400, `reports: ${err.message}`) : err;
    }
  }));
  if (!reports.length) return new Map();
  const { results } = await env.DB.prepare(`SELECT id, places, places_version FROM hunts WHERE id IN (${reports.map(() => '?').join(', ')})`)
    .bind(...reports.map((r) => r.hunt)).all<{ id: string; places: string; places_version: number }>();
  const held = new Map(results.map((h) => [h.id, { places: h.places, version: h.places_version }]));
  for (const r of reports) {
    if (r.places > held.get(r.hunt)!.version) throw new Refused(400, `reports: ${r.hunt}'s places ${r.places} is not a version its places have reached`);
  }
  return held;
}

/** The reports kept, one row a hunt under the batch's run: the same batch again keeps one. A place whose
 *  move the run has read (its `movedIn` at most the version the report read) loses its `was`, so "Put
 *  School back" goes; only while the places are still the version read, so a Save made meanwhile leaves it
 *  to the next report. The places as stored are kept as they are, but for that key. */
function keepReports(db: D1Database, runId: string, at: number, reports: Report[], held: Map<string, { places: string; version: number }>): D1PreparedStatement[] {
  return reports.flatMap((r) => {
    const out = [db.prepare(
      `INSERT INTO run_reports (run_id, hunt_id, judged, new, waiting, unchecked, places_version, only, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
       ON CONFLICT (run_id, hunt_id) DO UPDATE SET judged = excluded.judged, new = excluded.new, waiting = excluded.waiting,
         unchecked = excluded.unchecked, places_version = excluded.places_version, only = excluded.only, at = excluded.at`,
    ).bind(runId, r.hunt, r.judged, r.new, r.waiting, r.unchecked, r.places, r.only ? 1 : 0, at)];
    const h = held.get(r.hunt)!;
    let stored: unknown;
    try {
      stored = JSON.parse(h.places);
    } catch {
      return out;
    }
    if (!Array.isArray(stored)) return out;
    const read = (p: unknown): p is Json => p !== null && typeof p === 'object' && Object.hasOwn(p, 'was')
      && Number.isInteger((p as Json).movedIn ?? 0) && (((p as Json).movedIn as number | undefined) ?? 0) <= r.places;
    if (!stored.some(read)) return out;
    const places = stored.map((p) => {
      if (!read(p)) return p;
      const { was: _, ...rest } = p;
      return rest;
    });
    out.push(db.prepare(`UPDATE hunts SET places = ? WHERE id = ? AND places_version = ?`).bind(JSON.stringify(places), r.hunt, h.version),
      changed(db, 'answers', r.hunt));
    return out;
  });
}

/** A verdict stored under id ?1 that does not say exactly ?2 to ?16 (verdictRow). */
const CHANGED = `EXISTS (SELECT 1 FROM verdicts WHERE id = ?1 AND NOT (property_id IS ?2 AND stage IS ?3 AND at IS ?4
  AND tier IS ?5 AND score IS ?6 AND why IS ?7 AND tradeoffs IS ?8 AND unknowns IS ?9 AND red_flags IS ?10 AND energy IS ?11
  AND input_hash IS ?12 AND judge_version IS ?13 AND models IS ?14 AND raw IS ?15 AND fit IS ?16))`;

/** A final call of ?1 (a JSON list of its home, hunt and input) with no assessor's opportunity on
 *  that home and that input in its own hunt: another hunt's assessment never carries it, even on
 *  the very same input. */
const UNCONFIRMED = `EXISTS (SELECT 1 FROM json_each(?1) f WHERE NOT EXISTS (SELECT 1 FROM verdicts a
  WHERE a.hunt_id = json_extract(f.value, '$.hunt') AND a.property_id = json_extract(f.value, '$.property_id') AND a.stage = 'assess'
    AND a.tier = 'opportunity' AND a.input_hash = json_extract(f.value, '$.input_hash')))`;

/** Fails the whole write, under `column` of verdict_guard, when `cond` (SQL) is so. */
function verdictTrip(db: D1Database, column: 'changed' | 'unconfirmed', cond: string, ...args: unknown[]): D1PreparedStatement {
  return db.prepare(`INSERT INTO verdict_guard (${column}) SELECT NULL WHERE ${cond}`).bind(...args);
}

/** Why a batch tripped verdict_guard, naming what tripped it: asked again after the write failed,
 *  with the same conditions, so the refusal says which verdict and why. */
async function verdictRefusal(env: Env, column: string, written: ReturnType<typeof verdictRow>[]): Promise<Refused> {
  const db = env.DB;
  if (column === 'changed') {
    const hit = await many(db, written.map((w) => db.prepare(`SELECT ?1 AS id WHERE ${CHANGED}`).bind(w.id, ...w.content)));
    const ids = hit.flat().map((r) => String(r.id));
    return new Refused(409, `verdict ${ids.join(', ') || 'of this batch'}: already stored with other content. A verdict is written once, `
      + 'under its home, run and stage; the stored one stays as it is, and nothing of this batch is stored');
  }
  // In the batch's own assessments, or stored: the write was undone, so the batch's are looked at here.
  const said = (w: { property_id: string; hunt: string; input_hash: string }) => `${w.hunt} ${w.property_id} ${w.input_hash}`;
  const inBatch = new Set(written.filter((w) => w.stage === 'assess' && w.content[3] === 'opportunity').map(said));
  const finals = written.filter((w) => w.stage === 'final' && !inBatch.has(said(w)));
  const hit = finals.length ? await many(db, finals.map((w) => db.prepare(`SELECT ?2 AS home, ?3 AS input, ?4 AS hunt WHERE ${UNCONFIRMED}`)
    .bind(JSON.stringify([{ property_id: w.property_id, input_hash: w.input_hash, hunt: w.hunt }]), w.property_id, w.input_hash, w.hunt))) : [];
  const which = hit.flat().map((r) => `verdict for ${r.home} in hunt ${r.hunt}: a final call stands only on the assessor's opportunity for the same home, `
    + `in the same hunt, on the same input, and there is none on input ${r.input}`);
  return new Refused(400, which[0] ?? 'a final call of this batch has no assessor\'s opportunity on the same home and input');
}

const runs = (n: number) => (n === 1 ? 'a run' : `${n} runs`);
/** The refusal of an ad marked gone before the rule's count. */
const tooSoon = (what: string, n: number, after = GONE_AFTER) =>
  new Refused(400, `${what}: an ad is gone only after ${runs(after)} absent from its search; this one has ${n}`);

/** The pairs the run settled as two homes (`settled`), checked one by one: each exactly `a`, `b`
 *  and `rule`, the rule's name or null to ask him again; refused by name when one is anything
 *  else. The two are sorted, as a pair is stored. Not looked up: a pair the site does not hold, or
 *  one the site holds under a home joined since into one of the two, is same.ts settledStatement's to see. */
function checkSettled(rows_: Json[]): Settled[] {
  return rows_.map((r, i) => {
    const what = `settled ${i + 1}`;
    const stray = Object.keys(r).find((k) => k !== 'a' && k !== 'b' && k !== 'rule');
    if (stray) throw new Refused(400, `${what}: "${stray}" is not part of it${stray.startsWith('decided') ? '; only you can decide a pair' : ''}`);
    const [a, b] = [needId(r, 'a', what), needId(r, 'b', what)].sort() as [string, string];
    if (a === b) throw new Refused(400, `${what}: ${a} cannot be a pair with itself`);
    const rule = r.rule;
    if (!Object.hasOwn(r, 'rule') || !(rule === null || (typeof rule === 'string' && rule.length > 0 && rule.length <= MAX_RULE))) {
      throw new Refused(400, `settled ${a}, ${b}: "rule" must be the rule's name, 1 to ${MAX_RULE} characters, or null to ask you again`);
    }
    return { a, b, rule };
  });
}

/** The counts of a batch (`missed`), checked: each names an ad the site holds, in the home that
 *  holds it, once; a whole number of runs; gone only for what the rule names, and only at its count;
 *  a `status` only of an ad that is not gone, and only under option: that an ad is for sale is its page's to say. */
async function checkMissed(env: Env, missed: Json[]): Promise<void> {
  if (!missed.length) return;
  for (const m of missed) {
    const stray = Object.keys(m).find((k) => !MISSED_FIELDS.includes(k));
    if (stray) throw new Refused(400, `missed: "${stray}" is not part of it`);
    const key = need(m, 'key', 'missed');
    const n = m.missed_runs;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MOST_MISSED) {
      throw new Refused(400, `missed ${key}: "missed_runs" must be a whole number, 0 or more`);
    }
    if (m.gone != null) {
      if (typeof m.gone !== 'string' || !GONE_BECAUSE.includes(m.gone)) throw new Refused(400, `missed ${key}: "gone" must be one of ${GONE_BECAUSE.join(', ')}`);
      const after = m.gone === 'under_option' ? OPTION_GONE_AFTER : GONE_AFTER;
      if (n < after) throw tooSoon(`missed ${key}`, n, after);
      if (m.gone === 'others' && !UNCOUNTED.includes(key.split(':', 1)[0]!)) throw new Refused(400, `missed ${key}: an ad of a source the run counts is gone only by its own page`);
    }
  }
  const said = missed.find((m) => m.status != null && (m.status !== 'under_option' || m.gone != null));
  if (said) throw new Refused(400, `missed ${said.key}: "status" is what an ad that is not gone says of itself, under_option and nothing else`);
  const keys = missed.map((m) => m.key as string);
  if (new Set(keys).size !== keys.length) throw new Refused(400, 'missed: an ad is counted twice in one batch');
  const found = await env.DB.prepare(`SELECT key, property_id FROM listings WHERE key IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(keys)).all<{ key: string; property_id: string }>();
  const home = new Map(found.results.map((r) => [r.key, r.property_id]));
  for (const m of missed) {
    const at = home.get(m.key as string);
    if (at === undefined) throw new Refused(400, `missed: unknown listing ${m.key}`);
    if (at !== m.property_id) throw new Refused(400, `missed: listing ${m.key} is in home ${at}, not ${m.property_id}`);
  }
}

/** The facts a row was left out of every search for, as the run read them (contract 2): stored with
 *  it, so a later search that would take it knows what it was. A row sent without them is kept as a
 *  row from before facts were kept is, with none (the run reads it again once): one row the run could not give
 *  its facts never costs its batch, and with it the health and the mail of the collect. */
const FACTS = ['postcode', 'type', 'price', 'bedrooms'];
function factsOf(s: Json): string | null {
  const key = need(s, 'key', 'skipped');
  const f = s.facts;
  if (f === undefined || f === null) return null;
  if (typeof f !== 'object' || Array.isArray(f)) throw new Refused(400, `skipped ${key}: "facts" must be postcode, type, price and bedrooms, as read, or null`);
  const said = f as Json;
  const stray = Object.keys(said).find((k) => !FACTS.includes(k));
  if (stray) throw new Refused(400, `skipped ${key}: "${stray}" is not one of its facts`);
  for (const k of ['postcode', 'type']) if (said[k] != null && typeof said[k] !== 'string') throw new Refused(400, `skipped ${key}: "${k}" must be text or null`);
  for (const k of ['price', 'bedrooms']) if (said[k] != null && typeof said[k] !== 'number') throw new Refused(400, `skipped ${key}: "${k}" must be a number or null`);
  return JSON.stringify({ postcode: said.postcode ?? null, type: said.type ?? null, price: said.price ?? null, bedrooms: said.bedrooms ?? null });
}

/** The hunts the rows of a batch name (`what` says whose: "verdict for p_1"), each one the site
 *  holds and `key` may write; refused by the first row that names one that is not. */
async function huntsKnown(env: Env, key: Key, named: Array<[hunt: string, what: string]>): Promise<void> {
  const first = new Map<string, string>();
  for (const [hunt, what] of named) if (!first.has(hunt)) first.set(hunt, what);
  await Promise.all([...first].map(async ([hunt, what]) => {
    try {
      await knownHunt(env, key, hunt);
    } catch (err) {
      throw err instanceof Refused ? new Refused(400, `${what}: ${err.message}`) : err;
    }
  }));
}

/** Store one batch from the run. Validates all of it first; then one transaction. Sending the
 *  same batch again leaves the database as it was. `held`: what of it was not done because an
 *  answer of his says otherwise; everything else of the batch is stored. */
export async function ingest(env: Env, key: Key, body: IngestBody, now: number): Promise<{ counts: Counts; held: Held[]; judged: boolean }> {
  const properties = rows(body.properties, 'properties');
  const listings = rows(body.listings, 'listings');
  const events = rows(body.events, 'events');
  const verdicts = rows(body.verdicts, 'verdicts');
  const health = rows(body.health, 'health');
  const proposals = rows(body.proposals, 'proposals');
  const inputs = rows(body.inputs, 'inputs');
  const pages = rows(body.pages, 'pages');
  const merges = rows(body.merges, 'merges');
  const candidates = rows(body.candidates, 'candidates');
  const skipped = rows(body.skipped, 'skipped');
  const mail = rows(body.mail, 'mail');
  const places = rows(body.places, 'places');
  const registerIds = rows(body.register_ids, 'register_ids');
  const missed = rows(body.missed, 'missed');
  const registerChecked = rows(body.register_checked, 'register_checked');
  const prints = checkPrints(rows(body.prints, 'prints'));
  const settled = checkSettled(rows(body.settled, 'settled'));
  const reports = reportsOf(rows(body.reports, 'reports'));
  const readdressed = checkReaddressed(rows(body.readdressed, 'readdressed'));
  // Only what is named here can be in a batch. His words, his search and his settings are not:
  // the run can suggest (proposals), never write them.
  const stray = Object.keys(body).find((k) => !BATCH_KEYS.includes(k));
  if (stray) throw new Refused(400, `"${stray}" is not part of a batch`);
  const counts: Counts = {
    properties: properties.length, listings: listings.length, events: events.length, verdicts: verdicts.length,
    health: health.length, proposals: proposals.length, inputs: inputs.length, pages: pages.length, merges: merges.length,
    candidates: candidates.length, skipped: skipped.length, mail: mail.length, places: places.length, register_ids: registerIds.length,
    missed: missed.length,
    register_checked: registerChecked.length, prints: prints.length, settled: settled.length, reports: reports.length, readdressed: readdressed.length,
  };
  if (Object.values(counts).reduce((a, b) => a + b, 0) > MAX_BATCH) throw new Refused(413, 'batch too large', { max: MAX_BATCH });

  if (body.contract != null && body.contract !== CONTRACT) throw otherContract(body.contract, 'the batch');
  // A source's name is a short plain word. It is shown on pages and used in addresses.
  for (const [what, list_] of [['listing', listings], ['health', health], ['page', pages], ['mail', mail]] as Array<[string, Json[]]>) {
    for (const row of list_) {
      if (row.source == null && what === 'mail') continue;   // a mail's source may be left out: the site whose ads come by mail
      if (typeof row.source !== 'string' || !SOURCE.test(row.source)) throw new Refused(400, `${what}: "source" must be a short lower-case name, not ${JSON.stringify(row.source)}`);
    }
  }
  // Every batch names its run: the run's start is the time of everything in it, which is what
  // makes a batch sent twice land exactly where it landed the first time.
  const run = runHead(body.run, now);
  const at = run.started;
  await runHuntsKnown(env, key, run);
  const held_ = await reportsKnown(env, key, reports);
  const { holds: holds_ } = await standing(env, run, now);
  if (merges.length > MAX_MERGES) throw new Refused(400, `at most ${MAX_MERGES} merges a batch`);
  // A merge and a pair say only this. A pair never carries a decision: that is his (Same home?).
  for (const [what, list_, keys] of [['merge', merges, ['from', 'into', 'rule']], ['candidate', candidates, ['a', 'b', 'reason', 'evidence']]] as Array<[string, Json[], string[]]>) {
    for (const row of list_) {
      const stray = Object.keys(row).find((k) => !keys.includes(k));
      if (stray) throw new Refused(400, `${what}: "${stray}" is not part of it${stray.startsWith('decided') ? '; only you can decide a pair' : ''}`);
    }
  }
  for (const m of merges) {
    if (m.rule != null && !(typeof m.rule === 'string' && m.rule.length > 0 && m.rule.length <= MAX_RULE)) throw new Refused(400, `merge: "rule" must be the rule's name, 1 to ${MAX_RULE} characters`);
  }
  const evidence = candidates.map((c) => {
    if (c.evidence == null) return null;
    if (typeof c.evidence !== 'object' || Array.isArray(c.evidence)) throw new Refused(400, 'candidate: "evidence" must be an object');
    const text = JSON.stringify(c.evidence);
    if (text.length > MAX_EVIDENCE) throw new Refused(400, `candidate: "evidence" is longer than 4,000 characters as JSON`);
    return text;
  });

  // Every row that points at a property must find it, in this batch or in the database.
  const inBatch = new Set(properties.map((p) => needId(p, 'id', 'property')));
  // A home stands somewhere on the globe, or where it stands is not known. Coordinates off the
  // globe are a reader's mistake (a field misread, a projection taken for degrees): refused by
  // name, so the mistake is seen, and never stored, where they would be read as a place.
  for (const p of properties) {
    const [lat, lon] = [num(p.lat), num(p.lon)];
    if (lat !== null && Math.abs(lat) > 90) throw new Refused(400, `property ${p.id}: "lat" must be a latitude, -90 to 90, not ${lat}`);
    if (lon !== null && Math.abs(lon) > 180) throw new Refused(400, `property ${p.id}: "lon" must be a longitude, -180 to 180, not ${lon}`);
  }
  const pairs = candidates.map((c): [string, string] => {
    const [a, b] = [needId(c, 'a', 'candidate'), needId(c, 'b', 'candidate')].sort() as [string, string];
    if (a === b) throw new Refused(400, `candidate: ${a} cannot be a pair with itself`);
    return [a, b];
  });
  const using: Array<[string, string]> = [    // rows that say something about a home
    ...listings.map((l): [string, string] => [need(l, 'property_id', 'listing'), `listing ${need(l, 'key', 'listing')}`]),
    ...events.map((e): [string, string] => [need(e, 'property_id', 'event'), `event ${e.kind} at ${e.at}`]),
    ...verdicts.map((v): [string, string] => [need(v, 'property_id', 'verdict'), `verdict for ${v.property_id}`]),
    ...pairs.flatMap(([a, b]): Array<[string, string]> => [[a, `candidate ${a}, ${b}`], [b, `candidate ${a}, ${b}`]]),
    ...checkPlaces(places, now).map((p, i): [string, string] => [p.property_id, `place ${i + 1}`]),
    ...registerIds.map((r): [string, string] => [needId(r, 'property_id', 'register id'), `register id for ${r.property_id}`]),
    ...missed.map((m): [string, string] => [need(m, 'property_id', 'missed'), `missed ${m.key}`]),
    ...registerChecked.map((r): [string, string] => [needId(r, 'property_id', 'register check'), `register check for ${r.property_id}`]),
    ...readdressed.map((r): [string, string] => [needId(r, 'property_id', 'readdressed'), `address of ${r.property_id}`]),
  ];
  // An address the register was asked about and gave nothing for: the home, and its key as it was asked.
  for (const r of registerChecked) {
    const stray = Object.keys(r).find((k) => !['property_id', 'address_key', 'lat', 'lon'].includes(k));
    if (stray) throw new Refused(400, `register check for ${r.property_id}: "${stray}" is not part of it`);
    if (typeof r.address_key !== 'string' || !r.address_key || r.address_key.length > MAX_KEY) {
      throw new Refused(400, `register check for ${r.property_id}: "address_key" must be the home's address key, as the site gave it`);
    }
    if (!registerPoint(r)) throw new Refused(400, `register check for ${r.property_id}: "lat" and "lon" are the register's point of the address: both or neither, in degrees`);
  }
  const pointing: Array<[string, string]> = [
    ...using,
    ...merges.flatMap((m): Array<[string, string]> => [[needId(m, 'from', 'merge'), 'merge'], [needId(m, 'into', 'merge'), 'merge']]),
  ];
  const lookUp = [...new Set(pointing.map(([id]) => id))];
  const known = new Map<string, string | null>();   // id → what it was merged into, if anything
  if (lookUp.length) {
    const found = await env.DB.prepare(`SELECT id, merged_into FROM properties WHERE id IN (${lookUp.map(() => '?').join(', ')})`)
      .bind(...lookUp).all<{ id: string; merged_into: string | null }>();
    for (const r of found.results) known.set(r.id, r.merged_into);
  }
  for (const [id, what] of pointing) {
    if (!inBatch.has(id) && !known.has(id)) throw new Refused(400, `${what}: unknown property ${id}`);
  }
  // Merges in one batch must not lean on each other: no home is both merged away and merged
  // into, which rules out chains written in the wrong order and circles.
  const going = new Map(merges.map((m) => [m.from as string, m.into as string]));
  for (const m of merges) {
    const [from, into] = [m.from as string, m.into as string];
    if (from === into) throw new Refused(400, `merge: ${from} cannot be merged into itself`);
    if (going.has(into)) throw new Refused(400, `merge: ${into} is itself merged into ${going.get(into)} in this batch`);
    const target = known.get(into);
    if (target) throw new Refused(400, `merge: ${into} is itself merged into ${target}`);
    const went = known.get(from);
    if (went && went !== into) throw new Refused(400, `merge: ${from} was already merged into ${went}`);
  }
  // A home that was merged away is no longer a home to say anything about. A row for it would
  // sit on a page nobody sees: a listing unread, an opportunity never pushed. The run must use
  // the id the home lives under now (`merged_into`, in the state it pulls).
  for (const [id, what] of using) {
    const went = going.get(id) ?? known.get(id);
    if (went) throw new Refused(400, `${what}: ${id} ${going.has(id) ? 'is' : 'was'} merged into ${went}; use that id`, what.startsWith('address of') ? { property: id } : {});
  }
  for (const l of listings) {
    if (l.key !== `${need(l, 'source', 'listing')}:${need(l, 'source_id', 'listing')}`) {
      throw new Refused(400, `listing ${l.key}: the key must be source:source_id`);
    }
    if (l.gone && (num(l.missed_runs) ?? 0) < GONE_AFTER) throw tooSoon(`listing ${l.key}`, num(l.missed_runs) ?? 0);
  }
  await checkMissed(env, missed);
  // What he said stands over every row, and never stops a batch. A merge that would go against
  // it is not made; an ad that a listing row would place against it stays in the home his
  // answer keeps it in, with the row's other facts stored there; everything else is stored, and
  // the answer lists each under `held`. Judged here on what is read now (same.ts `holds`). The
  // write carries guards that fail it whole when any of that changed meanwhile, and when it
  // would leave an answer of his broken all the same.
  const merging = merges.map((m) => ({ from: m.from as string, into: m.into as string }));
  const readIn = new Map<string, string | null>(listings.map((l) => [l.key as string, null]));   // each listing of the batch: the home it is in, null when new
  let word: Word = { pairs: [], at: new Map() };
  let acted = new Set<string>();
  if (merging.length || listings.length) {
    const read = await many(env.DB, [
      ...wordStatements(env.DB),
      env.DB.prepare(`SELECT key, property_id FROM listings WHERE key IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...readIn.keys()])),
      actedStatement(env.DB, merging.flatMap((m) => [m.from, m.into])),
    ]);
    word = wordOf(read.slice(0, 2));
    for (const r of read[2]!) { readIn.set(String(r.key), String(r.property_id)); word.at.set(String(r.key), String(r.property_id)); }
    acted = new Set(read[3]!.map((r) => String(r.home)));
  }
  const plan = holds(word, merging, listings.map((l) => ({ key: l.key as string, to: l.property_id as string })), acted);
  const made = merging.filter((_, i) => !plan.merges[i]);
  const held: Held[] = [
    ...merging.flatMap((m, i) => (plan.merges[i] ? [{ kind: 'merge', from: m.from, into: m.into, ...plan.merges[i] }] : [])),
    ...listings.flatMap((l) => { const h = plan.listings.get(l.key as string); return h ? [{ kind: 'listing', key: l.key, property_id: plan.at.get(l.key as string) ?? null, wanted: l.property_id, ...h }] : []; }),
  ];

  // An input is stored under the hash of its own text, so the same input is stored once and a
  // verdict's input_hash says exactly what the judge saw.
  const hashes = new Set<string>();
  for (const i of inputs) {
    const [hash, text] = [need(i, 'hash', 'input'), need(i, 'json', 'input')];
    if (text.length > MAX_INPUT) throw new Refused(400, `input ${hash}: longer than ${MAX_INPUT} characters`);
    if ((await sha32(text)) !== hash) throw new Refused(400, `input ${hash}: the hash is not the hash of its text`);
    hashes.add(hash);
  }
  for (const v of verdicts) {
    const what = `verdict for ${v.property_id}`;
    oneOf(v.stage, STAGES, `${what}: stage`);
    need(v, 'input_hash', what);
    need(v, 'judge_version', what);
    if (typeof v.hunt !== 'string' || !v.hunt) throw new Refused(400, `${what}: "hunt" is required, the hunt it judged for`);
    const score = num(v.score);
    if (score === null || score < 0 || score > 100) throw new Refused(400, `${what}: score must be 0 to 100`);
    fitOf(v, what);
  }
  await huntsKnown(env, key, verdicts.map((v) => [v.hunt as string, `verdict for ${v.property_id}`]));
  const unseen = [...new Set(verdicts.map((v) => v.input_hash as string).filter((h) => !hashes.has(h)))];
  if (unseen.length) {
    const found = await env.DB.prepare(`SELECT hash FROM inputs WHERE hash IN (${unseen.map(() => '?').join(', ')})`)
      .bind(...unseen).all<{ hash: string }>();
    const stored = new Set(found.results.map((r) => r.hash));
    for (const v of verdicts) {
      const hash = v.input_hash as string;
      if (!hashes.has(hash) && !stored.has(hash)) throw new Refused(400, `verdict for ${v.property_id}: unknown input ${hash}`);
    }
  }
  for (const p of pages) {
    const body64 = need(p, 'body', 'page');
    if (body64.length > MAX_PAGE || !/^[A-Za-z0-9+/]+={0,2}$/.test(body64)) {
      throw new Refused(400, `page of ${p.source}: "body" must be base64, at most ${MAX_PAGE} characters`);
    }
  }
  for (const h of health) {
    if (h.fill != null && (typeof h.fill !== 'object' || Array.isArray(h.fill))) throw new Refused(400, `health of ${h.source}: "fill" must be an object`);
  }
  for (const p of proposals) {
    suggested(p);
    if (typeof p.hunt !== 'string' || !p.hunt) throw new Refused(400, `proposal ${p.id}: "hunt" is required, the hunt it suggests for`);
  }
  if (proposals.length) {
    // A suggestion is for one hunt, written against a version of that hunt's words that exists:
    // one that names a version to come could be taken as it is once that version is saved, over
    // words it never saw, and one that names another hunt's version was written over another
    // hunt's words. Versions are numbered across the hunts, so the version names its hunt.
    await huntsKnown(env, key, proposals.map((p) => [p.hunt as string, `proposal ${p.id}`]));
    const found = await many(env.DB, proposals.map((p) => env.DB.prepare(`SELECT 1 AS n FROM ${p.kind === 'scope' ? 'scopes' : 'preferences'} WHERE hunt_id = ? AND version = ?`)
      .bind(p.hunt, baseOf(p))));
    proposals.forEach((p, i) => {
      if (!found[i]!.length) throw new Refused(400, `proposal ${p.id}: base_version ${baseOf(p)} is not a version of ${p.hunt}'s ${p.kind === 'scope' ? 'search' : 'guidance'}`);
    });
  }
  const facts = skipped.map(factsOf);

  // One home, one row. Homes stored before that rule get their key first, so the look below
  // sees every address that is held; then each row of this batch is given its own. A batch of
  // verdicts and their inputs alone looks at nothing: it leaves the pass to the next batch that
  // does, and to the hourly cron (NO_IDENTITY).
  if (Object.entries(counts).some(([part, n]) => n > 0 && !NO_IDENTITY.includes(part))) await tidied(env);
  const homes = await addressed(env, properties, at);
  await registered(env, registerIds, properties.length > 0);
  if (readdressed.length && (properties.length || registerIds.length || merges.length)) throw new Refused(400, 'addresses read anew are sent by themselves: a batch with "readdressed" carries no "properties", no "register_ids" and no "merges"');
  const anew = await readdress(env, readdressed);

  const db = env.DB;
  const statements: D1PreparedStatement[] = [runStatement(db, run, holds_, now), ...run.hunts.map((h) => runHuntStatement(db, run.id, h))];
  // What the batch was judged on, said again in the write: every listing still in the home it
  // was read in, every home a merge keeps still a home of its own, and nothing done by him
  // since on a home a merge takes away.
  if (listings.length) statements.push(stillPlaced(db, 'ad_moved', [...readIn].map(([key, home]) => ({ key, home }))));
  if (made.length) {
    statements.push(trip(db, 'into_gone', `EXISTS (SELECT 1 FROM properties WHERE merged_into IS NOT NULL AND id IN (SELECT value FROM json_each(?1)))`, JSON.stringify(made.map((m) => m.into))),
      // and every home a merge takes away still a home of its own, or in this very home already (the batch sent again)
      trip(db, 'from_gone', `EXISTS (SELECT 1 FROM json_each(?1) m JOIN properties p ON p.id = json_extract(m.value, '$.from')
        WHERE p.merged_into IS NOT NULL AND p.merged_into IS NOT json_extract(m.value, '$.into'))`, JSON.stringify(made.map((m) => ({ from: m.from, into: m.into })))),
      notActedOn(db, made.map((m) => m.from)));
  }

  properties.forEach((p, i) => {
    // A field sent empty keeps what was known: a thin source never erases a fuller one. The
    // postcode, street, number and box come from `addressed`, which has done that already, in
    // parts, so the key stored beside them is the key of exactly this row. The type and the photo
    // are kept in the statement (KEPT): empty is null, '' or blanks.
    const home = homes[i]!;
    // The status too: a row that names none is a new home for sale, or the home as it stands. A
    // row that only adds a price does not bring back a home that went away. None is null or a text
    // of blanks; anything else that is not one of the three (true, 0, a list) is refused.
    const none = p.status == null || (typeof p.status === 'string' && filled(p.status) === null);
    const status = none ? null : oneOf(p.status, PROPERTY_STATUS, 'property.status');
    statements.push(db.prepare(
      `INSERT INTO properties (id, postcode, street, number, box, lat, lon, type, bedrooms, living_m2, plot_m2,
                               price, status, main_photo, first_seen, last_seen, address_key, address_slot, address_id, identity_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, 'for_sale'), ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET postcode = COALESCE(excluded.postcode, postcode), street = excluded.street,
         number = excluded.number, box = excluded.box,
         ${PINNED('lat')}, ${PINNED('lon')}, placed_key = CASE WHEN ${PLACED} THEN placed_key END,
         register_checked = CASE WHEN register_checked = excluded.address_key THEN register_checked END, ${KEPT('type')}, bedrooms = COALESCE(excluded.bedrooms, bedrooms),
         living_m2 = COALESCE(excluded.living_m2, living_m2), plot_m2 = COALESCE(excluded.plot_m2, plot_m2),
         price = COALESCE(excluded.price, price), status = COALESCE(?, properties.status),
         ${KEPT('main_photo')}, last_seen = excluded.last_seen,
         address_key = excluded.address_key, address_slot = excluded.address_slot, address_id = excluded.address_id,
         identity_version = excluded.identity_version
       WHERE excluded.last_seen >= properties.last_seen`,   // an older run arriving late changes nothing
    ).bind(p.id, home.postcode, home.street, home.number, home.box, num(p.lat), num(p.lon), filled(p.type),
      num(p.bedrooms), num(p.living_m2), num(p.plot_m2), num(p.price),
      status, filled(p.main_photo), at, at, home.address_key, home.address_slot, home.address_id, IDENTITY, status));
  });

  // The register's id of a home's address, by itself: nothing else about the home is touched, not
  // its status and not when it was last seen, so a pass that only looks addresses up cannot bring
  // a home back or make a later batch of an older run look stale. `registered` has looked. With
  // the id comes the register's point of the address, and that is the home's pin from then on
  // (PLACED), whatever its ads say: of one house's ads, the one whose address was read right
  // had its pin on the building next door, and the one with the right pin was misread. The address
  // asked about is noted with it, so the run does not ask again until it changes; an id that came
  // without its point (from an older run, which sent none) is asked about once more.
  for (const r of registerIds) {
    const [lat, lon] = registerPoint(r)!;
    statements.push(db.prepare(`UPDATE properties SET address_id = ?1,
        lat = COALESCE(?3, lat), lon = COALESCE(?4, lon), placed_key = CASE WHEN ?3 IS NULL THEN placed_key ELSE address_key END,
        register_checked = CASE WHEN ?3 IS NULL THEN register_checked ELSE address_key END
      WHERE id = ?2 AND (address_id IS NULL OR address_id = ?1 OR register_checked IS NOT address_key) AND merged_into IS NULL`)
      .bind(r.address_id, r.property_id, lat, lon));
  }
  // An address the register gave nothing to store for, kept with the key it was asked as: kept only
  // while the home still has that key, so an address that changed meanwhile is asked about by the
  // next run. With its point when the register has the address and another home holds its id: the two
  // stand at one place whether or not they are one home. Nothing else about the home is touched.
  for (const r of registerChecked) {
    const [lat, lon] = registerPoint(r)!;
    statements.push(db.prepare(`UPDATE properties SET register_checked = ?1, lat = COALESCE(?3, lat), lon = COALESCE(?4, lon),
        placed_key = CASE WHEN ?3 IS NULL THEN placed_key ELSE ?1 END WHERE id = ?2 AND address_key = ?1 AND merged_into IS NULL`)
      .bind(r.address_key, r.property_id, lat, lon));
  }

  // A home's address as its own ads give it, written whole: a box left out is no box, which a home's
  // row cannot say (what it does not say stays). Every key of the batch is let go first, so two
  // homes may change places. Not when the home was last seen, not its status, nothing he did.
  if (anew.length) statements.push(db.prepare(`UPDATE properties SET address_key = NULL, address_id = NULL WHERE merged_into IS NULL AND id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(anew.map((h) => h.id))));
  for (const h of anew) {
    statements.push(db.prepare(`UPDATE properties SET postcode = ?2, street = ?3, number = ?4, box = ?5, address_key = ?6, address_slot = ?7, address_id = ?8,
        identity_version = ?9, lat = ${KEPT_PIN('lat', '?10')}, lon = ${KEPT_PIN('lon', '?11')}, placed_key = CASE WHEN placed_key = ?6 THEN placed_key END,
        register_checked = CASE WHEN register_checked = ?6 THEN register_checked END
      WHERE id = ?1 AND merged_into IS NULL`)
      .bind(h.id, h.postcode, h.street, h.number, h.box, h.address_key, h.address_slot, h.address_id, IDENTITY, h.lat, h.lon));
  }

  // The matcher found that one home is another. Its ads and their history move to the home that
  // stays; what he did stays under the id he did it on (joins.ts), and the old id stays behind as
  // a signpost. Written down first (joins), so he can take it apart. Every statement here is safe
  // to run twice.
  for (const m of merges) {
    if (!made.some((x) => x.from === m.from && x.into === m.into)) continue;      // held: he said otherwise
    statements.push(...joinStatements(db, { from: m.from as string, into: m.into as string, at, who: 'rule', rule: str(m.rule), run: run.id }));
  }

  // An ad whose words were rewritten: the event keeps the ones it had (`old`), taken from the ad's row before the new ones are written
  // over them; the events below then find it there. Only words from before this run and other than the new ones: a batch sent again, or an older run arriving late, keeps none.
  const rewritten = new Map(listings.map((l) => [l.key, (l.data as Json | undefined)?.description]));
  for (const e of events) {
    if (e.kind !== 'description' || e.old != null || e.new != null || !rewritten.has(e.listing_key)) continue;
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES (?1, ?2, ?3, 'description',
         (SELECT json_extract(data, '$.description') FROM listings WHERE key = ?2 AND last_seen <= ?4 AND json_extract(data, '$.description') IS NOT ?5), NULL, ?6)`,
    ).bind(e.property_id, e.listing_key, num(e.at) ?? at, at, str(rewritten.get(e.listing_key)), now));
  }

  for (const l of listings) {
    // seen_in_search moves only when a search returned the listing this run; last_seen moves
    // with every write, and is what keeps an older batch from undoing a newer one.
    // An ad held by his answer stays in the home it is in: the row's other facts are stored there.
    const placed = plan.listings.has(l.key as string) ? '' : 'property_id = excluded.property_id, ';
    statements.push(db.prepare(
      `INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, status,
                             missed_runs, gone, first_seen, last_seen, seen_in_search)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET ${placed}url = excluded.url, data = excluded.data,
         hash = excluded.hash, row_hash = excluded.row_hash, price = excluded.price, status = excluded.status,
         missed_runs = excluded.missed_runs, gone = excluded.gone, last_seen = excluded.last_seen,
         seen_in_search = COALESCE(excluded.seen_in_search, seen_in_search)
       WHERE excluded.last_seen >= listings.last_seen`,
    ).bind(l.key, l.property_id, need(l, 'source', 'listing'), need(l, 'source_id', 'listing'), need(l, 'url', 'listing'),
      JSON.stringify(l.data ?? {}), str(l.hash) ?? '', str(l.row_hash) ?? '', num(l.price), str(l.status),
      num(l.missed_runs) ?? 0, l.gone ? 1 : 0, at, at, l.seen === false ? null : at));
  }

  for (const m of missed) {
    // The count the run made, as a number: sent twice, it lands where it landed; from an older run
    // arriving late, it changes nothing. An ad already gone is not counted: it comes back only read
    // in full. Gone takes the home with it when it is the last of its ads (home_gone_with_its_ads).
    // Under option, as its search row says, leaves its row as it was read: its page is still owed.
    statements.push(db.prepare(
      `UPDATE listings SET missed_runs = ?1, gone = ?2, last_seen = ?3, status = COALESCE(?5, status) WHERE key = ?4 AND gone = 0 AND last_seen <= ?3`,
    ).bind(m.missed_runs, m.gone == null ? 0 : 1, at, m.key, str(m.status)));
  }
  // A home of several ads has no row in the batch, and costs what its ads ask now (joins.ts ASKS).
  const sent = new Set(properties.map((p) => p.id));
  const spoke = [...new Set([...listings, ...missed.filter((m) => m.gone != null || m.status != null)].map((l) => l.property_id as string))];
  // And it stands as they say, a home with a row of its own too: that says it of one ad (joins.ts OFFERED).
  const stand = [...new Set([...sent, ...spoke])];
  if (stand.length) statements.push(db.prepare(OFFERED('SELECT value FROM json_each(?1)')).bind(JSON.stringify(stand)));
  const read = spoke.filter((id) => !sent.has(id));
  if (read.length) statements.push(db.prepare(ASKS('SELECT value FROM json_each(?1)')).bind(JSON.stringify(read)));
  // Recalculate extras for every affected home.
  if (stand.length) statements.push(db.prepare(EXTRAS('SELECT value FROM json_each(?1)')).bind(JSON.stringify(stand)));

  for (const e of events) {
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(e.property_id, str(e.listing_key) ?? '', num(e.at) ?? at, oneOf(e.kind, EVENT_KINDS, 'event.kind'),
      e.old == null ? null : String(e.old), e.new == null ? null : String(e.new), now));
  }

  for (const i of inputs) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, ?)`).bind(i.hash, i.json, at));
  }

  const written = verdicts.map((v) => verdictRow(v, run.id, at));
  for (const w of written) {
    // A verdict is written once. The same id again (a batch sent again) must say exactly the same,
    // or nothing of the batch is stored (verdict_guard.changed): what the judge said, and what a
    // push told him, is never rewritten afterwards, by the run or by anyone holding its token.
    statements.push(verdictTrip(db, 'changed', CHANGED, w.id, ...w.content));
    // The current verdict is the latest by run, then by stage, of the verdict's own hunt: another
    // hunt's verdicts are its own, and none of them is moved. A verdict of an older run, or of an
    // earlier stage of the same run, is stored but does not take the place of a later one.
    statements.push(db.prepare(
      `UPDATE verdicts SET current = 0 WHERE hunt_id = ?1 AND property_id = ?2 AND current = 1 AND id <> ?3 AND (at < ?4 OR (at = ?4 AND stage_rank <= ?5))
         AND NOT EXISTS (SELECT 1 FROM verdicts l WHERE l.hunt_id = ?1 AND l.property_id = ?2 AND l.id <> ?3 AND (l.at > ?4 OR (l.at = ?4 AND l.stage_rank > ?5)))`,
    ).bind(w.hunt, w.property_id, w.id, at, w.rank));
    statements.push(db.prepare(
      `INSERT INTO verdicts (id, property_id, stage, at, tier, score, why, tradeoffs, unknowns, red_flags, energy,
                             input_hash, judge_version, models, raw, fit, run_id, hunt_id, places, current)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               CASE WHEN EXISTS (SELECT 1 FROM verdicts WHERE hunt_id = ? AND property_id = ? AND id <> ?
                                 AND (at > ? OR (at = ? AND stage_rank > ?))) THEN 0 ELSE 1 END)
       ON CONFLICT(id) DO UPDATE SET current = excluded.current`,
    ).bind(w.id, ...w.content, run.id, w.hunt, w.places, w.hunt, w.property_id, w.id, at, at, w.rank));
  }
  // A final call is a second opinion on the assessor's opportunity, never a call of its own: it
  // stands only on an assess verdict of that home, in its own hunt, tier opportunity, on the same
  // input, stored before or in this batch (verdict_guard.unconfirmed). Opportunity is the highest
  // tier, so a final on it is never above it. A push (tellable) takes only a final, each taught hunt's
  // at its own floor (claimOpportunities).
  const finals = written.filter((w) => w.stage === 'final').map((w) => ({ property_id: w.property_id, input_hash: w.input_hash, hunt: w.hunt }));
  if (finals.length) statements.push(verdictTrip(db, 'unconfirmed', UNCONFIRMED, JSON.stringify(finals)));
  // Save the VAT and update the total in the same batch as the verdict.
  const taxed = verdicts.flatMap((v, i) => { const said = vatSaid(v.raw); return said ? [{ said, verdict: written[i]!.id }] : []; });
  if (taxed.length) {
    statements.push(...taxed.map((t) => vatStatement(db, t.said, t.verdict, at)),
      db.prepare(EXTRAS('SELECT property_id FROM listings WHERE key IN (SELECT value FROM json_each(?1))')).bind(JSON.stringify(taxed.map((t) => t.said[0]))));
  }
  statements.push(...keepReports(db, run.id, at, reports, held_));

  for (const h of health) {
    statements.push(db.prepare(
      `INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, detail, seen, read, fill,
                                  cells, covered, missed, checked, gone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(run_id, source) DO UPDATE SET requests = excluded.requests, results = excluded.results,
         parse_failures = excluded.parse_failures, blocks = excluded.blocks, outcome = excluded.outcome,
         detail = excluded.detail, seen = excluded.seen, read = excluded.read, fill = excluded.fill,
         cells = excluded.cells, covered = excluded.covered, missed = excluded.missed, checked = excluded.checked, gone = excluded.gone`,
    ).bind(run.id, need(h, 'source', 'health'), num(h.requests) ?? 0, num(h.results) ?? 0, num(h.parse_failures) ?? 0,
      num(h.blocks) ?? 0, need(h, 'outcome', 'health'), str(h.detail) ?? '', num(h.seen), num(h.read), JSON.stringify(h.fill ?? {}),
      num(h.cells), num(h.covered), num(h.missed), num(h.checked), num(h.gone)));
  }

  for (const p of pages) {
    // The first failing page of a source in a run is the one kept.
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO failed_pages (run_id, source, url, outcome, detail, body, at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(run.id, need(p, 'source', 'page'), need(p, 'url', 'page'), need(p, 'outcome', 'page'), str(p.detail) ?? '', p.body, now));
  }

  for (const p of proposals) {
    // INSERT OR IGNORE: a proposal sent again never undoes his decision.
    statements.push(db.prepare(`INSERT OR IGNORE INTO proposals (id, at, diff, rationale, kind, text, base_version, hunt_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(needId(p, 'id', 'proposal'), at, need(p, 'diff', 'proposal'), str(p.rationale), p.kind, suggested(p), baseOf(p), p.hunt));
  }

  candidates.forEach((c, i) => {
    // A pair sent again never undoes what was decided about it: what the run counted is
    // refreshed while he has not decided (not sure is not a decision), and nothing else is ever
    // touched. A pair between two homes that already hold an answer of his is not asked again.
    statements.push(candidateStatement(db, pairs[i]![0], pairs[i]![1], str(c.reason) ?? '', at, evidence[i] ?? null));
  });

  skipped.forEach((s, i) => {
    statements.push(db.prepare(
      `INSERT INTO out_of_scope (key, row_hash, last_seen, facts) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET row_hash = excluded.row_hash, last_seen = excluded.last_seen, facts = excluded.facts
       WHERE excluded.last_seen >= out_of_scope.last_seen`,
    ).bind(need(s, 'key', 'skipped'), need(s, 'row_hash', 'skipped'), at, facts[i]));
  });

  for (const m of mail) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO mail_seen (id, source, at, outcome, listings) VALUES (?, ?, ?, ?, ?)`)
      .bind(need(m, 'id', 'mail'), str(m.source) ?? BY_MAIL[0] ?? 'mail', at, str(m.outcome) ?? 'ok', num(m.listings) ?? 0));
  }

  for (const p of checkPlaces(places, now)) statements.push(placeStatement(db, p));
  for (const p of prints) statements.push(printStatement(db, p, at));
  // A pair the run's rules now settle as two homes leaves his stack; with no rule it is his question
  // again. Never a pair he answered, set aside or opened. After the pairs the batch raises, so a pair
  // raised and settled in one batch ends settled.
  for (const s of settled) statements.push(settledStatement(db, s));

  // As the batch leaves things: a pair he answered about and left undecided, whose ads are now
  // in two homes, is kept apart from here on; and the two rules his answers set hold (same.ts).
  if (merging.length || listings.length) statements.push(keepApart(db), ...endGuards(db));
  // What the pages work out once per change (lib/cache.ts) reads homes, ads, verdicts and pairs:
  // a batch that writes any of them has it worked out anew (a register check writes the home's
  // row, though no page reads it; a pair settled or asked again changes which pairs wait), every 15 minutes at
  // most while the run works (changedByRun). A merge shows at once, so no list names a home that is no more; so does a
  // pair settled, or he could still be asked it, and his answer join what the facts keep apart. A batch with only the
  // run's own news (its health, its inputs, its pages, its steps) leaves it standing, but for what waits.
  const wrote = [properties, listings, verdicts, merges, candidates, registerIds, missed, registerChecked, settled, anew].some((part) => part.length > 0);
  const over = run.judged || run.status !== 'running';   // whether this batch says its run judges no more
  const atOnce = over || merges.length > 0 || settled.length > 0;
  statements.push(changedByRun(db, now, wrote, atOnce));
  // A pair's fingerprint holds whether each of its ads is gone, never a count: only an ad gone this
  // batch has its pairs' fingerprints refreshed below.
  const gone = missed.filter((m) => m.gone != null);

  try {
    await writeGuarded(env, run, now, statements);
  } catch (err) {
    // A verdict that breaks the site's own rules for verdicts (verdict_guard): refused by name,
    // and sent again it is refused again, so no `again`.
    const ruled = /verdict_guard\.([a-z_]+)/.exec(String(err));
    if (ruled) throw await verdictRefusal(env, ruled[1]!, written);
    // An ad marked gone before the rule's count, by a write the look above did not see (gone_guard).
    if (/gone_guard\./.test(String(err))) throw new Refused(400, `an ad is gone only after ${runs(GONE_AFTER)} absent from its search; nothing of the batch is stored`);
    // The look and the write are two steps. A tap of his in between, or a home joined in
    // between, trips a guard of the write (same_guard): nothing of the batch is stored, and
    // sent again it is judged on what is so then.
    const guard = /same_guard\.([a-z_]+)/.exec(String(err));
    if (guard) throw new Refused(409, 'while this batch was being stored, you answered about these ads or a home in the batch was joined. Nothing was stored. Please send the batch again', { again: true, guard: guard[1] });
    // What the look could not see, a home that took the address in between, the unique
    // indexes of a home's address refuse; nothing of the batch is stored.
    if (!/UNIQUE constraint failed: (properties\.address_(key|id)|index 'one_home_per_)/.test(String(err))) throw err;
    throw new Refused(409, 'another home took an address in this batch while it was being stored; send the batch again to be told which', { again: true });
  }
  if (made.length) await tidied(env);   // the home that stays may be the only one at its address now
  // The facts of an ad he was shown may have changed: the pairs he was not sure of that these
  // homes are in get their fingerprint as it is now, so no page has to work it out.
  const touched = [...properties.map((p) => p.id as string), ...listings.map((l) => l.property_id as string), ...pairs.flat(), ...merging.flatMap((m) => [m.from, m.into]),
    ...[...readIn.values()].filter((h): h is string => h !== null), ...gone.map((m) => m.property_id as string), ...anew.map((h) => h.id)];
  if (touched.length) await refreshPrints(env, touched, changedByRun(db, now, true, atOnce));
  return { counts, held, judged: over };
}

// ---------------------------------------------------------------- one home, one row

type Parts = [string | null, string | null, string | null];   // street, number, box
interface Address { postcode: string | null; street: string | null; number: string | null; box: string | null;
  address_key: string | null; address_slot: number; address_id: string | null }
interface Home extends Address { id: string }
/** The register's point of an address, sent with its id: `[lat, lon]`, `[null, null]` when none was
 *  sent, or undefined when it is not one (only one of the two, or not degrees on the globe). */
const registerPoint = (r: Json): [number, number] | [null, null] | undefined => {
  if (r.lat == null && r.lon == null) return [null, null];
  const degrees = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
  return degrees(r.lat, 90) && degrees(r.lon, 180) && !(r.lat === 0 && r.lon === 0) ? [r.lat, r.lon] : undefined;
};

/** The look for register ids sent by themselves (`register_ids`): each must be an id, for a home
 *  that has none, has this one, or has one the register was not asked for by its address as it is now, and no other home not merged away may hold it in the same slot;
 *  a point sent with it must be one. Refuses the whole batch otherwise, naming the home. */
async function registered(env: Env, rows_: Json[], withHomes: boolean): Promise<void> {
  if (!rows_.length) return;
  if (withHomes) throw new Refused(400, 'register ids are sent by themselves: a batch with "register_ids" carries no "properties" (a property row may carry its own "address_id")');
  for (const r of rows_) {
    if (typeof r.address_id !== 'string' || !ADDRESS_ID.test(r.address_id)) {
      throw new Refused(400, `register id for ${r.property_id}: "address_id" must be the register's id of the address, like be-vl:7000001`);
    }
    if (!registerPoint(r)) {
      throw new Refused(400, `register id for ${r.property_id}: "lat" and "lon" are the register's point of the address: both or neither, in degrees`);
    }
  }
  const homes = [...new Set(rows_.map((r) => r.property_id as string))];
  const wanted = [...new Set(rows_.map((r) => r.address_id as string))];
  const [targets, holders] = await Promise.all([
    env.DB.prepare(`SELECT id, address_id, address_slot, register_checked IS address_key AS asked FROM properties WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(homes)).all<{ id: string; address_id: string | null; address_slot: number; asked: number }>(),
    env.DB.prepare(`SELECT id, address_id, address_slot FROM properties WHERE merged_into IS NULL AND address_id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(wanted)).all<{ id: string; address_id: string; address_slot: number }>(),
  ]);
  const byId = new Map(targets.results.map((t) => [t.id, t]));
  const held = holders.results.map((h) => ({ ...h }));          // as stored, then as this batch leaves it
  for (const r of rows_) {
    const [id, registerId] = [r.property_id as string, r.address_id as string];
    const home = byId.get(id)!;
    if (home.address_id !== null && home.address_id !== registerId && home.asked === 1) {
      throw new Refused(400, `register id for ${id}: ${id} has ${home.address_id} already; a home's register id changes only with its address`);
    }
    const other = held.find((h) => h.id !== id && h.address_id === registerId && h.address_slot === home.address_slot);
    if (other) {
      throw new Refused(400, `property ${id}: ${other.id} is already the home with the register's address ${registerId}; merge the two, or state another home at that address with "address_slot"`,
        { property: id, same_as: other.id, address_id: registerId });
    }
    held.push({ id, address_id: registerId, address_slot: home.address_slot });
  }
}

/** The rows of a batch's `readdressed`, checked by their shape: a home, its whole address, its place
 *  among the homes there, and its pin when that moves with it (both of it or neither). */
function checkReaddressed(rows_: Json[]): Json[] {
  const known = ['property_id', 'postcode', 'street', 'number', 'box', 'address_slot', 'lat', 'lon'];
  const seen = new Set<unknown>();
  for (const r of rows_) {
    const what = `address of ${needId(r, 'property_id', 'readdressed')}`;
    const stray = Object.keys(r).find((k) => !known.includes(k));
    if (stray) throw new Refused(400, `${what}: "${stray}" is not part of it`);
    if (seen.has(r.property_id)) throw new Refused(400, `${what}: the home is in the batch twice`);
    seen.add(r.property_id);
    for (const k of ['postcode', 'street', 'number', 'box']) {
      if (r[k] != null && typeof r[k] !== 'string') throw new Refused(400, `${what}: "${k}" must be text or null`);
    }
    if (!(typeof r.address_slot === 'number' && Number.isInteger(r.address_slot) && r.address_slot >= 0 && r.address_slot <= MAX_SLOT)) {
      throw new Refused(400, `${what}: "address_slot" must be a whole number 0 to ${MAX_SLOT}`);
    }
    if (!registerPoint(r)) throw new Refused(400, `${what}: "lat" and "lon" are where the home stands: both or neither, in degrees`);
  }
  return rows_;
}

/** Each home of `readdressed` as it will stand: its address in parts, the key made from them, its
 *  slot, and the register's id only while both stay what they were. Refuses the batch, naming the
 *  home, when another live home holds the address in that slot. */
async function readdress(env: Env, rows_: Json[]): Promise<Array<Home & { lat: number | null; lon: number | null }>> {
  if (!rows_.length) return [];
  const ids = JSON.stringify(rows_.map((r) => r.property_id));
  const was = new Map((await env.DB.prepare(`SELECT id, postcode, address_key, address_slot, address_id FROM properties WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(ids).all<Home>()).results.map((h) => [h.id, h]));
  const out = rows_.map((r) => {
    const id = r.property_id as string, before = was.get(id)!;
    const [street, number, box] = addressParts(str(r.street), str(r.number), str(r.box));
    const postcode = filled(r.postcode) ?? before.postcode, slot = r.address_slot as number;
    const key = addressKey(postcode, street, number, box), [lat, lon] = registerPoint(r)!;
    return { id, postcode, street, number, box, address_key: key, address_slot: slot, lat, lon,
      address_id: key !== null && key === before.address_key && slot === before.address_slot ? before.address_id : null };
  });
  const keys = [...new Set(out.map((h) => h.address_key).filter((k) => k !== null))];
  const held: Array<{ id: string; address_key: string | null; address_slot: number }> = !keys.length ? [] : (await env.DB.prepare(
    `SELECT id, address_key, address_slot FROM properties WHERE merged_into IS NULL AND address_key IN (SELECT value FROM json_each(?1)) AND id NOT IN (SELECT value FROM json_each(?2))`)
    .bind(JSON.stringify(keys), ids).all<Home>()).results;
  // A home that waits for its key holds its address all the same (as in `addressed`).
  const batch = new Set(out.map((h) => h.id));
  if (keys.length) for (const w of await waiting(env, TIDY)) if (w.key !== null && !batch.has(w.id)) held.push({ id: w.id, address_key: w.key, address_slot: w.slot });
  for (const h of out) {
    const other = h.address_key === null ? undefined : held.find((o) => o.address_key === h.address_key && o.address_slot === h.address_slot);
    if (other) {
      throw new Refused(400, `property ${h.id}: ${other.id} is already the home at ${where(h)} ("${h.address_key}"); merge the two, or state another home at that address with "address_slot"`,
        { property: h.id, same_as: other.id, address_key: h.address_key });
    }
    held.push(h);
  }
  return out;
}

interface Stored extends Home { identity_version: number | null; merged_into: string | null; last_seen: number }
/** A live home whose key is not stored, with the parts and the key it would get. */
interface Waiting { id: string; postcode: string | null; parts: Parts; key: string | null; slot: number }
export interface Twice { address_key: string; ids: string[] }

/** "Modelstraat 26 bus 0405, 2800", for a message. */
const where = (a: { postcode: string | null; street: string | null; number: string | null; box: string | null }): string =>
  [[a.street, a.number, a.box ? `bus ${a.box}` : null].filter(Boolean).join(' '), a.postcode].filter(Boolean).join(', ');

/** A street and a house number as the key holds them: equal exactly when they are one building.
 *  Null when either is not known. */
const building = (street: string | null, number: string | null): string | null => addressKey('1000', street, number, null);

/** The address each property row of a batch will hold once written, in the batch's order: its
 *  parts, the key made from them, its slot and the register's id. What a row does not say is
 *  what is stored. Refuses the batch when a row would be a second live home at an address. */
async function addressed(env: Env, properties: Json[], at: number): Promise<Address[]> {
  for (const p of properties) {
    const slot = p.address_slot;
    if (slot != null && !(typeof slot === 'number' && Number.isInteger(slot) && slot >= 0 && slot <= MAX_SLOT)) {
      throw new Refused(400, `property ${p.id}: "address_slot" must be a whole number 0 to ${MAX_SLOT}, not ${JSON.stringify(slot)}`);
    }
    if (p.address_id != null && !(typeof p.address_id === 'string' && ADDRESS_ID.test(p.address_id))) {
      throw new Refused(400, `property ${p.id}: "address_id" must be the register's id of the address, like be-vl:7000001`);
    }
  }
  if (!properties.length) return [];
  const ids = [...new Set(properties.map((p) => p.id as string))];
  const found = await env.DB.prepare(
    `SELECT id, postcode, street, number, box, address_key, address_slot, address_id, identity_version, merged_into, last_seen
     FROM properties WHERE id IN (${ids.map(() => '?').join(', ')})`,
  ).bind(...ids).all<Stored>();
  const rows = new Map(found.results.map((r) => [r.id, r]));   // each home as stored, then as the batch leaves it
  const live: Stored[] = [];                                    // every row that will be written to a home not merged away
  const out = properties.map((p): Address => {
    const id = p.id as string;
    const was = rows.get(id);
    if (was && at < was.last_seen) return was;                  // an older run arriving late: the write will change nothing
    // A row stored before the rule holds its address as a portal wrote it: taken apart first.
    const known: Parts = !was ? [null, null, null] : was.identity_version === IDENTITY ? [was.street, was.number, was.box]
      : addressParts(was.street, was.number, was.box);
    const sent = addressParts(str(p.street), str(p.number), str(p.box));
    // A number is a number of its street: a row that names another street and no number has none.
    const otherStreet = sent[0] !== null && known[0] !== null && building(sent[0], '1') !== building(known[0], '1');
    const [street, number] = [sent[0] ?? known[0], otherStreet ? sent[1] : sent[1] ?? known[1]];
    // The box that is stored is a box of the stored building. A row that names another street
    // or number says where the home is now, and its box is the one it names, or none: a
    // corrected number 64 does not get the box that was known under 62.
    const here = building(street, number);
    const moved = (sent[0] !== null || sent[1] !== null) && (here === null || here !== building(known[0], known[1]));
    const box = moved ? sent[2] : sent[2] ?? known[2];
    const postcode = filled(p.postcode) ?? was?.postcode ?? null;   // sent empty, the one known stays, and so does its key
    const next: Stored = {
      id, postcode, street, number, box, address_key: addressKey(postcode, street, number, box),
      address_slot: (p.address_slot as number | null | undefined) ?? was?.address_slot ?? 0,
      // The register's id is the id of the stored address: it does not follow the home to another one.
      address_id: (p.address_id as string | null | undefined) ?? null,
      identity_version: IDENTITY, merged_into: was?.merged_into ?? null, last_seen: at,
    };
    if (p.address_id == null && was && !moved && next.address_key === was.address_key) next.address_id = was.address_id;
    rows.set(id, next);
    if (next.merged_into === null) live.push(next);
    return next;
  });

  // The look. A home merged away holds nothing, so it is not looked at. The database is taken
  // as it is before this batch, and nothing here is clever about the batch's own merges: a
  // batch that adds a home at a held address and merges or moves the holder away is refused.
  // That takes two batches.
  const keys = [...new Set(live.map((h) => h.address_key).filter((k) => k !== null))];
  const registerIds = [...new Set(live.map((h) => h.address_id).filter((k) => k !== null))];
  if (!keys.length && !registerIds.length) return out;
  const held: Home[] = (await env.DB.prepare(HOLDERS).bind(JSON.stringify(keys), JSON.stringify(registerIds)).all<Home>()).results;
  // A home that waits for its key holds its address all the same: two rows stored before the
  // rule at one address are left without a key by the tidying, and a third must not get in
  // beside them. So the key each would have is made here and looked at like a stored one.
  if (keys.length) {
    for (const w of await waiting(env, TIDY)) {
      if (w.key !== null) held.push({ id: w.id, postcode: w.postcode, street: w.parts[0], number: w.parts[1], box: w.parts[2],
        address_key: w.key, address_slot: w.slot, address_id: null });
    }
  }
  const fix = 'or state another home at that address with "address_slot"';
  const refuse = (h: Home, other: Home, inBatch: boolean, byRegister: boolean) => {
    const home = byRegister ? `the home with the register's address ${h.address_id}` : `the home at ${where(other)} ("${h.address_key}")`;
    return new Refused(400, inBatch
      ? `property ${h.id}: ${other.id} in this batch is also ${home}; send one of the two, ${fix}`
      : `property ${h.id}: ${other.id} is already ${home}; send its listing under ${other.id}, merge the two, ${fix}`,
    { property: h.id, same_as: other.id, ...(byRegister ? { address_id: h.address_id } : { address_key: h.address_key }) });
  };
  live.forEach((h, i) => {
    for (const [inBatch, list] of [[false, held], [true, live.slice(0, i)]] as Array<[boolean, Home[]]>) {
      const others = list.filter((o) => o.id !== h.id && o.address_slot === h.address_slot);
      const same = h.address_key === null ? undefined : others.find((o) => o.address_key === h.address_key);
      if (same) throw refuse(h, same, inBatch, false);
      const registered = h.address_id === null ? undefined : others.find((o) => o.address_id === h.address_id);
      if (registered) throw refuse(h, registered, inBatch, true);
    }
  });
  return out;
}

/** The live homes at any of these addresses, by key (the first parameter) or by the register's id
 *  (the second). `merged_into IS NULL` is said on each side of the OR: each side is then read by its
 *  own index of live homes (one_home_per_address, one_home_per_register_id). Said once for both,
 *  SQLite reads every home, twice a batch. */
export const HOLDERS = `SELECT id, postcode, street, number, box, address_key, address_slot, address_id FROM properties
     WHERE (merged_into IS NULL AND address_key IN (SELECT value FROM json_each(?))) OR (merged_into IS NULL AND address_id IN (SELECT value FROM json_each(?)))`;

/** The live homes whose key is not made yet, or was made by older rules (IDENTITY, the first
 *  parameter), up to the second: the ones never keyed first, then by the rules they were keyed
 *  with and their id. Read by its index in that order, so only the
 *  homes that wait are read; NULL counts as -1, below every IDENTITY. */
export const WAITING_FOR_A_KEY = `SELECT id, postcode, street, number, box, address_slot FROM properties
     WHERE merged_into IS NULL AND COALESCE(identity_version, -1) < ? ORDER BY COALESCE(identity_version, -1), id LIMIT ?`;

/** Live homes whose key is not made yet, or was made by older rules, each with the parts and
 *  the key it would get: the first `limit` of them. */
async function waiting(env: Env, limit: number): Promise<Waiting[]> {
  const rows = (await env.DB.prepare(WAITING_FOR_A_KEY).bind(IDENTITY, limit).all<Stored>()).results;
  return rows.map((r) => {
    const parts = addressParts(r.street, r.number, r.box);
    return { id: r.id, postcode: r.postcode, parts, key: addressKey(r.postcode, ...parts), slot: r.address_slot };
  });
}

/** Of the homes that wait for a key: the ones that can have theirs, and the ones that cannot
 *  because another live home is at that address. */
async function unkeyed(env: Env, limit: number): Promise<{ fill: Waiting[]; twice: Twice[] }> {
  const made = await waiting(env, limit);
  if (!made.length) return { fill: [], twice: [] };
  const keys = [...new Set(made.map((m) => m.key).filter((k) => k !== null))];
  const held = keys.length === 0 ? [] : (await env.DB.prepare(
    `SELECT id, address_key, address_slot FROM properties WHERE merged_into IS NULL AND address_key IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(keys)).all<Stored>()).results;
  const passing = new Set(made.map((m) => m.id));              // their stored keys, if any, are the old rules'
  const at = new Map<string, { address_key: string; ids: string[] }>();   // slot and key → the live homes there
  const put = (key: string, slot: number, id: string) => {
    const place = at.get(`${slot}|${key}`) ?? { address_key: key, ids: [] };
    place.ids.push(id);
    at.set(`${slot}|${key}`, place);
  };
  for (const h of held) if (!passing.has(h.id)) put(h.address_key!, h.address_slot, h.id);
  for (const m of made) if (m.key !== null) put(m.key, m.slot, m.id);
  return {
    fill: made.filter((m) => m.key === null || at.get(`${m.slot}|${m.key}`)!.ids.length === 1),
    twice: [...at.values()].filter((place) => place.ids.length > 1).map((place) => ({ address_key: place.address_key, ids: place.ids.sort() }))
      .sort((a, b) => a.address_key.localeCompare(b.address_key)),
  };
}

/** Give every live home the key of its address, and its address as parts: the homes stored
 *  before the rule, and all of them again when IDENTITY is raised. A home whose address another
 *  live home has, or another home of this pass, is left as it is: the two are one home stored
 *  twice, which the run merges; the site reports them and never picks between them. A home
 *  with no address gets no key. Safe to run any number of times. */
export async function tidyAddresses(env: Env, limit = TIDY): Promise<{ filled: number; twice: Twice[] }> {
  const { fill, twice } = await unkeyed(env, limit);
  if (!fill.length) return { filled: 0, twice };
  // Each statement looks again for itself, so a home keyed in the meantime is not undone and
  // the index is never tripped. A home whose key changes lets its register id go, which was asked for
  // by the address as it was read then (Brussels' ends in the box); the run asks again.
  const done = await env.DB.batch([...fill.map((m) => env.DB.prepare(
    `UPDATE properties SET street = ?, number = ?, box = ?, address_id = CASE WHEN address_key IS ? THEN address_id END, address_key = ?, identity_version = ?
     WHERE id = ? AND merged_into IS NULL AND (identity_version IS NULL OR identity_version < ?)
       AND NOT EXISTS (SELECT 1 FROM properties o WHERE o.id <> properties.id AND o.merged_into IS NULL
                       AND o.address_key = ? AND o.address_slot = properties.address_slot)`,
  ).bind(...m.parts, m.key, m.key, IDENTITY, m.id, IDENTITY, m.key)), changed(env.DB, 'data')]);   // a row's title is its street
  return { filled: done.slice(0, fill.length).reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0), twice };
}

/** Tidy, and never in the way of what comes after: a batch is stored and the hourly check does
 *  its work whether or not this went well. False when it did not; why is in the log. */
export async function tidied(env: Env): Promise<boolean> {
  try {
    await tidyAddresses(env);
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

/** An EPC certificate's number as letters and digits, or null when the text is not one. Only
 *  the Flemish certificate of one dwelling counts: a date, ten digits, RES and a number. One of
 *  those is one home. "In aanvraag", a date, or the certificate of a building's common parts
 *  (GD) is on many homes and says nothing. A number typed with a digit too many or too few is taken
 *  as it stands: every ad of one flat carried the same slip. schema/address-cases.json holds the cases, and the
 *  run reads them the same way (house/identity.py). */
export function certificate(ref: unknown): string | null {
  if (typeof ref !== 'string') return null;
  const plain = ref.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return /^\d{17,19}RES\d{1,2}$/.test(plain) ? plain : null;
}

/** What looks wrong in which home is which, for Health and for whoever puts it right: live homes at
 *  one address (the ones `tidyAddresses` could not give a key); live homes whose listings name the
 *  same EPC certificate; homes whose address still looks misread; homes for sale with the same price,
 *  living area, bedrooms, energy use and postcode that are no pair of the run's (never asked, never
 *  settled); and homes whose ads are two flats'. The last three are read from what is stored, by rules
 *  of their own, so a hole in the run's rules shows here: one flat once stood as two homes
 *  for sixteen days, and nothing said so. A home gone is left out of them. */
export interface IdentityReport { twice: Twice[]; certificates: Array<{ epc_ref: string; ids: string[] }>;
  misread: Array<{ id: string; address: string }>; alike: Array<{ ids: string[]; facts: string }>; mixed: Array<{ id: string; why: string }> }

const APART = 0.15;   // as house/identity.py APART_BEYOND: living areas and prices farther apart than this are two flats'
const isApart = (a: number | null, b: number | null): boolean => !!a && !!b && Math.abs(a - b) / Math.max(a, b) > APART;
const said = (field: string) => `json_extract(l.data, '$.${field}')`;

/** The database does the looking and gives back only what may be wrong: the Worker has 10 ms of its own
 *  a request, and reading every ad here takes several times that. */
export async function identityReport(env: Env): Promise<IdentityReport> {
  interface Ad { id: string; street: string | null; number: string | null; box: string | null; postcode: string | null;
    price: number | null; living_m2: number | null; bedrooms: number | null; kwh: number | null }
  const [{ twice }, refs, odd, alikes, mixes] = await Promise.all([
    unkeyed(env, TIDY),
    env.DB.prepare(
      `SELECT DISTINCT l.property_id AS id, ${said('epc_ref')} AS epc_ref
       FROM listings l JOIN properties p ON p.id = l.property_id
       WHERE p.merged_into IS NULL AND COALESCE(${said('epc_ref')}, '') <> '' ORDER BY l.property_id LIMIT 5000`,
    ).all<{ id: string; epc_ref: unknown }>(),
    // An address with something in it that a street and a house number do not have.
    env.DB.prepare(
      `SELECT id, postcode, street, number, box FROM properties WHERE merged_into IS NULL AND status <> 'gone'
         AND (street GLOB '*[0-9]*' OR number GLOB '*[^0-9A-Za-z]*' OR number GLOB '*[A-Za-z][A-Za-z]*' OR number GLOB '[A-Za-z]*') ORDER BY id LIMIT 500`,
    ).all<{ id: string; postcode: string | null; street: string | null; number: string | null; box: string | null }>(),
    // Two homes for sale alike in every fact, and no pair of the run's, nor of the homes since joined into them: looked for among
    // the pairs by the two homes' own ids and those joined into them (match_candidates' key, a < b), for the few found alike.
    // Read through every pair for each of them, a view would read more than a hundred thousand rows.
    env.DB.prepare(
      `WITH f AS MATERIALIZED (
         SELECT p.id, p.address_key, p.postcode || '|' || p.price || '|' || p.living_m2 || '|' || p.bedrooms || '|' || ${said('epc_kwh')} AS facts
         FROM properties p JOIN listings l ON l.property_id = p.id AND l.gone = 0
         WHERE p.merged_into IS NULL AND p.status = 'for_sale' AND p.price > 0 AND p.living_m2 > 0 AND p.bedrooms IS NOT NULL AND ${said('epc_kwh')} IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM listings n WHERE n.property_id = p.id AND n.gone = 0
             AND (CAST(json_extract(n.data, '$.build_year') AS INTEGER) >= 2025 OR json_extract(n.data, '$.condition') IN ('FIRST_TIME_USED', 'Nieuwbouw', 'Nieuw pand')))
         GROUP BY p.id, facts),
       two AS MATERIALIZED (SELECT facts FROM f GROUP BY facts HAVING COUNT(*) > 1)
       SELECT DISTINCT a.id AS a, b.id AS b, a.facts, a.address_key AS ka, b.address_key AS kb FROM two JOIN f a ON a.facts = two.facts JOIN f b ON b.facts = two.facts AND a.id < b.id
       WHERE NOT EXISTS (SELECT 1 FROM (SELECT a.id UNION ALL SELECT j.id FROM properties j WHERE j.merged_into = a.id) x
         JOIN (SELECT b.id UNION ALL SELECT j.id FROM properties j WHERE j.merged_into = b.id) y
         JOIN match_candidates m ON m.a = min(x.id, y.id) AND m.b = max(x.id, y.id)) ORDER BY a.id, b.id LIMIT 200`,
    ).all<{ a: string; b: string; facts: string; ka: string | null; kb: string | null }>(),
    // The homes whose ads on their site still differ in size, or name two boxes: in the box field, or where
    // the number goes beside a street that ends in one, without the word for it, zeros and dots.
    env.DB.prepare(
      `SELECT l.property_id AS id, ${['street', 'number', 'box', 'postcode', 'price', 'living_m2', 'bedrooms'].map((f) => `${said(f)} AS ${f}`).join(', ')}, ${said('epc_kwh')} AS kwh
       FROM listings l WHERE l.gone = 0 AND l.property_id IN (
         SELECT l.property_id FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.merged_into IS NULL AND p.status <> 'gone' AND l.gone = 0
         GROUP BY l.property_id HAVING COUNT(*) > 1 AND (MIN(${said('living_m2')}) < ${1 - APART} * MAX(${said('living_m2')})
           OR COUNT(DISTINCT ltrim(replace(replace(replace(replace(lower(COALESCE(NULLIF(${said('box')}, ''),
                CASE WHEN ${said('street')} GLOB '*[0-9]' THEN ${said('number')} END)), 'bus', ''), 'bte', ''), '.', ''), ' ', ''), '0')) > 1))
       ORDER BY l.property_id, l.key LIMIT 1000`,
    ).all<Ad>(),
  ]);
  const homes = new Map<string, Set<string>>();
  for (const r of refs.results) {
    const ref = certificate(r.epc_ref);
    if (ref) homes.set(ref, (homes.get(ref) ?? new Set()).add(r.id));
  }
  const certificates = [...homes].filter(([, ids]) => ids.size > 1).map(([epc_ref, ids]) => ({ epc_ref, ids: [...ids].sort() }))
    .sort((a, b) => a.epc_ref.localeCompare(b.epc_ref));
  const misread = odd.results.flatMap((h) => {
    const [street, number, box] = addressParts(h.street, h.number, h.box);   // a home not keyed yet is read as it will be
    return looksMisread(street, number) ? [{ id: h.id, address: where({ postcode: h.postcode, street, number, box }) }] : [];
  });
  const alike = alikes.results.filter((r) => !otherBox(r.ka, r.kb)).map((r) => ({ ids: [r.a, r.b], facts: r.facts }));
  const of = new Map<string, Ad[]>();
  for (const ad of mixes.results) of.set(ad.id, [...(of.get(ad.id) ?? []), ad]);
  const mixed = [...of].flatMap(([id, ads]) => { const why = twoFlats(ads); return why ? [{ id, why }] : []; });
  return { twice, certificates, misread, alike, mixed };
}

/** Two keys of one building that name two boxes: two flats, however alike. */
function otherBox(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  const [x, y] = [a.split('|'), b.split('|')];
  return x[1] === y[1] && x[2] === y[2] && !!x[3] && !!y[3] && x[3] !== y[3];
}

/** Why a home's ads look like two flats, or null (house/identity.py two_flats): two boxes of one
 *  building, or living areas far apart with the price, the bedrooms or the energy use another too. */
function twoFlats(ads: Array<{ street: string | null; number: string | null; box: string | null; postcode: string | null; price: number | null; living_m2: number | null; bedrooms: number | null; kwh: number | null }>): string | null {
  if (ads.length < 2) return null;
  const keys = ads.map((ad) => addressKey(ad.postcode, ...addressParts(ad.street, ad.number, ad.box)));
  for (let i = 0; i < ads.length; i++) {
    for (let j = i + 1; j < ads.length; j++) {
      const [a, b] = [ads[i]!, ads[j]!];
      if (otherBox(keys[i]!, keys[j]!)) return 'two boxes';
      if (isApart(a.living_m2, b.living_m2) && (isApart(a.price, b.price) || (a.bedrooms !== null && b.bedrooms !== null && a.bedrooms !== b.bedrooms)
        || (a.kwh !== null && b.kwh !== null && a.kwh !== b.kwh))) return 'two sizes';
    }
  }
  return null;
}

// ---------------------------------------------------------------- what the run reads

export const PAGE = 500; // rows per state page

type Page = { rows: Json[]; next: string | null };

function page(rows: Json[], cursor: string): Page {
  const full = rows.length > PAGE;
  const kept = full ? rows.slice(0, PAGE) : rows;
  return { rows: kept, next: full ? String(kept[kept.length - 1]![cursor]) : null };
}

export async function stateListings(env: Env, after: string): Promise<Page> {
  // With what the gone rule reads of each ad (house/gone.py): where it is, what it is, its page, when
  // it was last shown and, for one that is gone, when it went (its last write: nothing counts it after);
  // and what identity reads of it where photos may settle a pair: its energy use, the year it was
  // built and its state (house/identity.py, a new build); and the address and the pin it gives, from
  // which the run sees a home that stands at another address than its ads give (house/dedupe.py).
  const res = await env.DB.prepare(
    `SELECT key, property_id, source, url, hash, row_hash, price, status, missed_runs, gone, last_seen, seen_in_search,
            NULLIF(json_extract(data, '$.epc_ref'), '') AS epc_ref, json_extract(data, '$.postcode') AS postcode,
            json_extract(data, '$.street') AS street, json_extract(data, '$.number') AS number, json_extract(data, '$.box') AS box,
            json_extract(data, '$.lat') AS lat, json_extract(data, '$.lon') AS lon,
            json_extract(data, '$.type') AS type, json_extract(data, '$.bedrooms') AS bedrooms,
            json_extract(data, '$.living_m2') AS living_m2, json_extract(data, '$.epc_kwh') AS epc_kwh, json_extract(data, '$.build_year') AS build_year,
            json_extract(data, '$.condition') AS condition
     FROM listings WHERE key > ? ORDER BY key LIMIT ${PAGE + 1}`,
  ).bind(after).all<Json>();
  return page(res.results.map((r) => ({ ...r, gone: r.gone === 1 })), 'key');
}

/** A hunt's id as the site makes them: h_ and ten letters or digits. */
const HUNT_ID = /^h_[a-z0-9]{10}$/;

/** The hunt a read or a write names, when the site holds it and `key` may reach it. Otherwise a
 *  400 that says there is no such hunt: the same for a hunt the key may not reach as for one that
 *  is not there, so a key learns nothing of the hunts beyond its own. */
export async function knownHunt(env: Env, key: Key, hunt: unknown): Promise<string> {
  if (hunt === null || hunt === undefined || hunt === '') throw new Refused(400, 'hunt is required: the id of a hunt kind=hunts lists');
  const no = new Refused(400, `no hunt ${String(hunt).slice(0, 64)}`);
  if (typeof hunt !== 'string' || !HUNT_ID.test(hunt) || !mayJudge(key, hunt)) throw no;
  if (!(await env.DB.prepare(`SELECT 1 FROM hunts WHERE id = ?`).bind(hunt).first())) throw no;
  return hunt;
}

/** Hunts oldest first, then by id: the order kind=hunts gives them in. Put in order here, not by
 *  SQL: no index holds made_at, and D1 counts a sort's rows as read once more. */
const oldestFirst = <T extends { id: string; made_at: number }>(hunts: T[]): T[] =>
  [...hunts].sort((a, b) => a.made_at - b.made_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** The hunts `key` may read, oldest first, then by id. */
async function readableHunts(env: Env, key: Key): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT id, made_at FROM hunts`).all<{ id: string; made_at: number }>();
  return oldestFirst(results).map((h) => h.id).filter((h) => mayJudge(key, h));
}

/** Every hunt `key` may read (kind=hunts), oldest first, then by id: who is in it, everyone who
 *  ever was, by when they joined, so that every name an answer or a note carries can be found; its
 *  guidance and its search as they stand, the search null while it has none; and its numbers
 *  (numbers.ts). The run reads this once, at its start, and keeps it out of its judges' reach. */
export async function stateHunts(env: Env, key: Key): Promise<{ rows: Json[] }> {
  const [hunts, members] = await Promise.all([
    env.DB.prepare(`SELECT id, name, made_at, ${NUMBERS_COLUMNS}, places, places_version FROM hunts`)
      .all<{ id: string; name: string; made_at: number; places: string; places_version: number } & NumbersRow>(),
    env.DB.prepare(`SELECT m.hunt_id, m.person_id, p.name, m.for_them, m.removed_at FROM members m JOIN people p ON p.id = m.person_id ORDER BY m.joined, m.person_id`)
      .all<{ hunt_id: string; person_id: string; name: string; for_them: number; removed_at: number | null }>(),
  ]);
  const rows = await Promise.all(oldestFirst(hunts.results).filter((h) => mayJudge(key, h.id)).map(async (h) => {
    const [guidance, search] = await Promise.all([currentPreferences(env, h.id), currentScope(env, h.id)]);
    const n = numbersOf(h);
    const places = placesIn(h.places);
    return {
      id: h.id, name: h.name, made_at: h.made_at,
      members: members.results.filter((m) => m.hunt_id === h.id).map((m) => ({ id: m.person_id, name: m.name, for_them: m.for_them === 1, removed: m.removed_at !== null })),
      guidance: { version: guidance.version, at: guidance.at, author: guidance.author, text: guidance.text },
      search: search.version === 0 ? null : { version: search.version, at: search.at, author: search.author, scope: search.scope },
      // The stations and ride limit a run from before places reads, worked out from the places (legacyNumbers), then the places themselves.
      numbers: { ...legacyNumbers(places), price_centre: n.priceCentre, price_per_km: n.pricePerKm, share: n.share,
        places: places.map(wireOf), places_version: h.places_version, alert_floor: n.alertFloor },   // read by the run's eval alone
    };
  }));
  return { rows };
}

/** Every home, with what each hunt's current verdict was judged on (`verdicts`, by hunt; `{}` when
 *  no hunt the key may read has one): from that the run knows what to judge again, hunt by hunt,
 *  and from the tier and score which first after a judge change. A merged home is listed too,
 *  pointing at the one it became. `register_checked`: the address key the register was last asked
 *  about and gave nothing for (the run's `addresses` step). One join a hunt, each to at most one
 *  row by verdicts_one_current: a home stays one row whatever the hunts, so LIMIT cuts the page
 *  where it should. (SQLite joins at most 64 tables: 63 hunts.) */
export async function stateProperties(env: Env, key: Key, after: string): Promise<Page> {
  const hunts = await readableHunts(env, key);
  const cols = hunts.map((_, i) => `, v${i}.stage AS h${i}_stage, v${i}.tier AS h${i}_tier, v${i}.score AS h${i}_score, v${i}.input_hash AS h${i}_input_hash, v${i}.judge_version AS h${i}_judge_version`);
  const joins = hunts.map((_, i) => `\n     LEFT JOIN verdicts v${i} ON v${i}.hunt_id = ?${i + 2} AND v${i}.property_id = p.id AND v${i}.current = 1`);
  const res = await env.DB.prepare(
    `SELECT p.id, p.postcode, p.street, p.number, p.box, p.lat, p.lon, p.type, p.bedrooms, p.living_m2, p.price,
            p.status, p.merged_into, p.address_key, p.address_slot, p.address_id, p.register_checked, p.placed_key, p.first_seen${cols.join('')}
     FROM properties p${joins.join('')}
     WHERE p.id > ?1 ORDER BY p.id LIMIT ${PAGE + 1}`,
  ).bind(after, ...hunts).all<Json>();
  return page(res.results.map((r) => {
    const home: Json = {};
    for (const [k, v] of Object.entries(r)) if (!/^h\d+_/.test(k)) home[k] = v;
    const verdicts: Record<string, Json> = {};
    hunts.forEach((hunt, i) => {
      if (r[`h${i}_stage`] != null) {
        verdicts[hunt] = { stage: r[`h${i}_stage`], tier: r[`h${i}_tier`], score: r[`h${i}_score`], input_hash: r[`h${i}_input_hash`], judge_version: r[`h${i}_judge_version`] };
      }
    });
    return { ...home, verdicts };
  }), 'id');
}

/** One home in full, for its judge in `hunt`: the home, every listing with the whole normalised
 *  record, its prices and statuses over time, the hunt's current verdict, and the hunt's answers
 *  that stand and its notes, on the home and on every ad joined into it (each stays under its own
 *  id, as History). An answer and a note say who gave it (`by`, a person id: the run finds the name
 *  in kind=hunts' members); notes run oldest first, and a note taken back is not among them. */
export async function stateHome(env: Env, hunt: string, id: string, withReading = false): Promise<Json | null> {
  if (!ID.test(id)) throw new Refused(400, 'id may hold only letters, digits, _ and -');
  const db = env.DB;
  const property = await db.prepare(
    `SELECT id, postcode, street, number, box, lat, lon, type, bedrooms, living_m2, plot_m2, price, status, merged_into,
            (SELECT step FROM steps WHERE hunt_id = ?2 AND property_id = ?1) AS user_status, first_seen FROM properties WHERE id = ?1`,
  ).bind(id, hunt).first<Json>();
  if (!property) return null;
  const [listings, history, verdicts, answers, notes, read] = await Promise.all([
    db.prepare(`SELECT key, source, url, price, status, gone, hash, data FROM listings WHERE property_id = ? ORDER BY key`).bind(id).all<Json>(),
    db.prepare(`SELECT at, kind, old, new, listing_key FROM events WHERE property_id = ? AND kind IN ('new', 'price', 'status', 'relisted')
                ORDER BY at, id LIMIT 200`).bind(id).all<Json>(),
    // The hunt's verdicts on the home and on the homes joined into it: its own, and what each of the others was judged on. Of an opportunity that still
    // waits for its final call the judge's whole answer too: that call only confirms it or lowers it, and its words stay (house/judge.py assessors).
    // `+hunt_id`: by home, as the answers below; led by the hunt it reads every verdict the hunt ever got.
    db.prepare(`SELECT id, stage, tier, score, input_hash, judge_version, places, CASE WHEN current = 1 AND stage = 'assess' AND tier = 'opportunity' THEN raw END AS raw,
                       current AND property_id = ?1 AS its FROM verdicts
                WHERE +hunt_id = ?2 AND property_id IN (SELECT ?1 UNION ALL SELECT id FROM properties WHERE merged_into = ?1) ORDER BY at DESC, stage_rank DESC`).bind(id, hunt).all<Json>(),
    // `+hunt_id`: the home and its ads are looked up by home, each answer then held to the hunt.
    // Led by the hunt instead, SQLite reads every answer the hunt ever gave (reactions_hunt).
    db.prepare(`SELECT at, thumb, reason, because, person_id AS "by" FROM reactions WHERE +hunt_id = ?2 AND (property_id = ?1 OR property_id IN (SELECT id FROM properties WHERE merged_into = ?1))
                AND undone_at IS NULL ORDER BY at DESC, id DESC LIMIT 50`).bind(id, hunt).all<Json>(),
    // Led by the hunt and the home (notes_hunt), the home's own and its joined ads' each a lookup.
    db.prepare(`SELECT n.at, n.person_id AS "by", n.body AS text FROM notes n
                WHERE n.hunt_id = ?2 AND n.property_id IN (SELECT ?1 UNION ALL SELECT id FROM properties WHERE merged_into = ?1) AND n.removed_at IS NULL
                ORDER BY n.at, n.id`).bind(id, hunt).all<Json>(),
    // What was read once of its photos, for a judge who opens none (house/judge.py FROM_READING). Not where a later look came to nothing:
    // `ads` is that look's, and says nothing of the photos this reading saw.
    withReading ? db.prepare('SELECT at, ads, reading FROM home_reads WHERE property_id = ? AND reading IS NOT NULL AND why IS NULL').bind(id).first<Json>() : null,
  ]);
  return {
    ...(withReading ? { reading: read && { at: read.at, ads: parseObject(read.ads), reading: parseObject(read.reading) } } : {}),
    property, listings: listings.results.map((l) => ({ ...l, gone: l.gone === 1, data: parseObject(l.data) })),
    history: history.results, ...judgedAs(verdicts.results), answers: answers.results, notes: notes.results,
  };
}

/** A home's current verdict, and beside it (`judged`) the last one given on each of the other homes it is made
 *  of (joins.ts GIVEN_ON): with their inputs the run knows whether a judge has read all there is of a joined home
 *  (house/judge.py judged_on). `rows`: the latest first. */
function judgedAs(rows: Json[]): { verdict: Json | null; judged: Json[] } {
  const own = rows.find((v) => v.its === 1);
  if (!own) return { verdict: null, judged: [] };
  const on = (v: Json) => String(v.id).split(':')[0]!;
  const seen = new Set([on(own)]);
  const judged = rows.filter((v) => !seen.has(on(v)) && seen.add(on(v)));
  const said = ({ its: _, raw: _r, ...v }: Json) => v;
  return { verdict: { ...said(own), places: placesOf(own.places), ...(own.raw == null ? {} : { raw: parseObject(own.raw) }) }, judged: judged.map(({ stage, tier, score, input_hash, judge_version }) => ({ stage, tier, score, input_hash, judge_version })) };
}

/** The hunt's answers that stand, for `house eval`: on every home it answered, its latest answer
 *  not taken back (as latestReaction), with the hunt's verdict in front of whoever gave it, or
 *  null when there was none or it is no longer here. An answer stays under the id it was given on,
 *  a home since merged away included, as History. By home, 500 a page, by the hunt's index of
 *  answers (reactions_hunt). Reads only. */
export async function stateAnswers(env: Env, hunt: string, after: string): Promise<Page> {
  const res = await env.DB.prepare(
    `SELECT r.property_id, r.id, r.at, r.thumb, r.reason, r.because, r.verdict_id, r.person_id AS "by",
            v.stage, v.tier, v.score, v.judge_version, v.input_hash
     FROM reactions r LEFT JOIN verdicts v ON v.id = r.verdict_id AND v.hunt_id = r.hunt_id
     WHERE r.hunt_id = ?1 AND r.property_id > ?2 AND r.undone_at IS NULL
       AND r.id = (SELECT s.id FROM reactions s WHERE s.hunt_id = ?1 AND s.property_id = r.property_id AND s.undone_at IS NULL
                   ORDER BY s.at DESC, s.id DESC LIMIT 1)
     ORDER BY r.property_id LIMIT ${PAGE + 1}`,
  ).bind(hunt, after).all<Json>();
  return page(res.results.map(({ property_id, id, at, thumb, reason, because, verdict_id, by, stage, tier, score, judge_version, input_hash }) => ({
    property_id, answer: { id, at, thumb, reason, because, verdict_id, by },
    verdict: stage ? { id: verdict_id, stage, tier, score, judge_version, input_hash } : null,
  })), 'property_id');
}

/** A judge's input, exactly as it is stored under its hash, for `house eval`; null when none is. */
export async function stateInput(env: Env, hash: string): Promise<Json | null> {
  if (!/^[0-9a-f]{32}$/.test(hash)) throw new Refused(400, 'hash must be the 32 hex characters an input is stored under');
  return env.DB.prepare(`SELECT hash, json, at FROM inputs WHERE hash = ?`).bind(hash).first<Json>();
}

/** Rows read once and found outside every search, unless they are a listing by now, each with the
 *  facts it was left out for (null for a row skipped before they were kept). */
export async function stateSkipped(env: Env, after: string): Promise<Page> {
  const res = await env.DB.prepare(
    `SELECT key, row_hash, facts FROM out_of_scope WHERE key > ? AND key NOT IN (SELECT key FROM listings)
     ORDER BY key LIMIT ${PAGE + 1}`,
  ).bind(after).all<Json>();
  return page(res.results.map((r) => ({ ...r, facts: r.facts == null ? null : JSON.parse(r.facts as string) })), 'key');
}

/** The alert mails already read: the newest thousand. */
export async function stateMail(env: Env): Promise<{ rows: Json[] }> {
  const res = await env.DB.prepare(`SELECT id FROM mail_seen ORDER BY at DESC, id LIMIT 1000`).all<Json>();
  return { rows: res.results };
}

/** The pairs the matcher was unsure of, with what was decided about each: his answer, which
 *  the run's rules read before they join or ask. */
export async function stateCandidates(env: Env): Promise<{ rows: Json[] }> {
  return { rows: await candidatesNow(env) };
}

export interface Meta { contract: number; calibrated: boolean; calibrated_at: number | null; last_run: number | null; running: Json | null }

/** `last_run`: when the last run that said it was done ended. `running`: who holds the lease. */
export async function stateMeta(env: Env, now: number): Promise<Meta> {
  const [facts, running] = await Promise.all([
    // Taught: the owner's hunt's taste, as the push gate reads it.
    env.DB.prepare(
      `SELECT (SELECT calibrated_at FROM hunts WHERE id = ${OWNERS_HUNT}) AS calibrated_at,
              (SELECT MAX(COALESCE(finished, started)) FROM runs WHERE status = 'done') AS last_run`,
    ).first<{ calibrated_at: number | null; last_run: number | null }>(),
    env.DB.prepare(`SELECT id, started, lease_until FROM runs WHERE status = 'running' AND lease_until > ?
                    ORDER BY lease_until DESC LIMIT 1`).bind(now).first<Json>(),
  ]);
  return {
    contract: CONTRACT, calibrated: facts?.calibrated_at != null, calibrated_at: facts?.calibrated_at == null ? null : Number(facts.calibrated_at),
    last_run: facts?.last_run ?? null, running: running ?? null,
  };
}

/** The hunt's taste is taught (pages/calibrate.ts Finish): from now on what it judges an opportunity
 *  is news to it, whenever its run started (no clock of the run is compared with the site's), and
 *  what its people saw as one while teaching it is not, so each of those is marked as told, in the
 *  hunt. Only the first time counts, and only once the hunt has judged a home: before its first
 *  verdict there is nothing it was taught on. It never touches another hunt. From then on the hunt is
 *  pushed, at its own floor (push.ts claimOpportunities). */
export async function markCalibrated(env: Env, here: Here, now: number): Promise<void> {
  const untaught = (hunt: string) => `EXISTS (SELECT 1 FROM hunts WHERE id = ${hunt} AND calibrated_at IS NULL)
    AND EXISTS (SELECT 1 FROM verdicts WHERE hunt_id = ${hunt} AND current = 1)`;
  const reacted = await reactedCount(env, here.hunt);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, sent_at, title, message)
       SELECT ?1, 'opportunity', v.property_id, ?2, ?2, 'Seen while calibrating', '' FROM verdicts v
       WHERE v.hunt_id = ?1 AND v.current = 1 AND v.tier = 'opportunity' AND ${untaught('?1')}`,
    ).bind(here.hunt, now),
    act(env.DB, { ...here, at: now, kind: 'calibrated', data: { reacted } }, untaught('?'), [here.hunt, here.hunt]),
    env.DB.prepare(`UPDATE hunts SET calibrated_at = ?2 WHERE id = ?1 AND ${untaught('?1')}`).bind(here.hunt, now),
  ]);
}

/** When the hunt's taste was taught (markCalibrated), or null while it has not been. */
export async function calibratedAt(env: Env, hunt: string): Promise<number | null> {
  return (await env.DB.prepare(`SELECT calibrated_at FROM hunts WHERE id = ?`).bind(hunt).first<{ calibrated_at: number | null }>())?.calibrated_at ?? null;
}

// ---------------------------------------------------------------- pushes, and what the cron checks

export interface Push { kind: string; key: string; title: string; message: string; click: string | null }
/** A push claimed for a hunt: each hunt claims its own, and tells its own people. */
export interface Claim extends Push { hunt: string }

/** The most alarms one pass sends: two calls each (push.ts sendDue), the rest wait for the next pass. */
export const CRON_MOST = 6;
/** The most homes one pass claims for a hunt, and one push tells one person of. The rest wait for the next pass. */
export const MOST_HOMES = 50;

/** Claim an alarm of the owner's hunt: true when this is the first claim of (kind, key), false when it
 *  was claimed before. An alarm makes no delivery: the sender tells the owner of each on its own
 *  (push.ts sendDue). */
export async function claimPush(env: Env, p: Push, now: number): Promise<boolean> {
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, title, message, click) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(OWNER_HUNT, p.kind, p.key, now, p.title, p.message, p.click).run();
  return res.meta.changes > 0;
}

/** Whether the owner's hunt's push `kind` `key` went out: the run's note answers by it (api.ts). */
export async function pushSent(env: Env, kind: string, key: string): Promise<boolean> {
  return (await env.DB.prepare(`SELECT sent_at FROM pushes WHERE hunt_id = ? AND kind = ? AND key = ?`).bind(OWNER_HUNT, kind, key).first<{ sent_at: number | null }>())?.sent_at != null;
}

/** The person `person` hears of the homes of the hunt `hunt` (each SQL: a column or a parameter): they are
 *  in it, not taken out of it, nor off the site (admin.ts removePerson takes every membership with them),
 *  and their pushes are on there. What the due read and its readers ask of a delivery; whether they can
 *  still be told is the door's, which drops what nobody may get (push.ts deliver). */
const hears = (person: string, hunt: string) =>
  `EXISTS (SELECT 1 FROM members m WHERE m.hunt_id = ${hunt} AND m.person_id = ${person} AND m.removed_at IS NULL AND m.pushes_on = 1)`;

/** A device of the member `m`'s (a members row, with `e` its person) the app may push to: proven, not gone,
 *  and kept after their last sign-out everywhere. */
const TOLD_BY_APP = `EXISTS (SELECT 1 FROM subscriptions s WHERE s.person_id = m.person_id AND s.proven_at IS NOT NULL AND s.gone_at IS NULL AND s.at > e.signed_out_before)`;

/** The people to tell of a claim of the hunt `hunt` (SQL text, or a column such as x.hunt_id), as rows of
 *  person ids: each member in it, not taken out of it, nor off the site, with its pushes on there, who can
 *  be told: the site has its key (`app`) and a device of theirs may be pushed to (TOLD_BY_APP); or they are
 *  the owner, whom ntfy carries in every hunt they are in. Someone who cannot be told when a home is
 *  claimed gets no delivery of it, and so nothing to catch up on once they can. The claims' statement and
 *  the tidy's use it. */
export const REACH = (hunt: string, app: boolean): string =>
  `SELECT m.person_id FROM members m JOIN people e ON e.id = m.person_id
   WHERE m.hunt_id = ${hunt} AND m.removed_at IS NULL AND m.pushes_on = 1 AND e.removed_at IS NULL
     AND (m.person_id = '${OWNER}' OR (${app ? 1 : 0} = 1 AND ${TOLD_BY_APP}))`;

/** Whether a push by the app would reach anyone but the owner in some hunt (REACH, with the site's key set). */
export async function othersTold(env: Env): Promise<boolean> {
  return (await env.DB.prepare(`SELECT 1 AS n FROM hunts h WHERE EXISTS (SELECT 1 FROM (${REACH('h.id', true)}) r WHERE r.person_id <> ?) LIMIT 1`).bind(OWNER).first()) !== null;
}

/** Pushes of `here.hunt` on or off for `here.person`; off drops what waits for them there. One call. Turned on again,
 *  nothing claimed meanwhile is told: a claim makes deliveries only for whoever hears its hunt then (REACH), and the
 *  tidy gives the owner only those from before deliveries were kept (tidyStatements, step 4). Those homes wait on the hunt's Today. A sender holding one of theirs as it goes off may still send that one. */
export async function setPushes(env: Env, here: Here, on: boolean): Promise<void> {
  const set = env.DB.prepare(`UPDATE members SET pushes_on = ?3 WHERE hunt_id = ?1 AND person_id = ?2 AND removed_at IS NULL`).bind(here.hunt, here.person, on ? 1 : 0);
  await env.DB.batch(on ? [set] : [set, env.DB.prepare(`DELETE FROM deliveries WHERE person_id = ?2 AND hunt_id = ?1`).bind(here.hunt, here.person)]);
}

/** Every hunt's claims of a pass, and each new claim's deliveries: three statements in one call, however
 *  many claims. A lowering's hold on a home claimed goes first (opportunitiesToPush claims one only once it is
 *  judged at the floor it was held under). A new opportunity claim not sent gets a delivery for each person to
 *  tell (REACH). How many claims were new. */
export async function claimPushes(env: Env, list: Claim[], now: number): Promise<number> {
  if (!list.length) return 0;
  const app = (await appKey(env)) !== null;
  const claims = JSON.stringify(list.map(({ hunt, kind, key, title, message, click }) => ({ hunt, kind, key, title, message, click })));
  const [, made] = await env.DB.batch([
    // A home a lowering held, claimed now that it is judged at the floor it was held under: the hold goes first. The
    // claims lead (CROSS JOIN), each push read by its key: SQLite would rather read every opportunity's push.
    env.DB.prepare(`DELETE FROM pushes WHERE rowid IN (SELECT x.rowid FROM json_each(?1) j
      CROSS JOIN pushes x ON x.kind = 'opportunity' AND x.key = json_extract(j.value, '$.key') AND x.hunt_id = json_extract(j.value, '$.hunt')
      WHERE json_extract(j.value, '$.kind') = 'opportunity' AND x.held_below IS NOT NULL)`).bind(claims),
    env.DB.prepare(`INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, title, message, click, line)
      SELECT json_extract(value, '$.hunt'), json_extract(value, '$.kind'), json_extract(value, '$.key'), ?2,
             json_extract(value, '$.title'), json_extract(value, '$.message'), json_extract(value, '$.click'),
             CASE WHEN json_extract(value, '$.kind') = 'opportunity' THEN (SELECT h.alert_floor FROM hunts h WHERE h.id = json_extract(value, '$.hunt')) END
      FROM json_each(?1)`).bind(claims, now),
    env.DB.prepare(`INSERT OR IGNORE INTO deliveries (person_id, hunt_id, key, at)
      SELECT r.person_id, x.hunt_id, x.key, x.at FROM json_each(?1) j
      JOIN pushes x ON x.kind = 'opportunity' AND x.key = json_extract(j.value, '$.key') AND x.hunt_id = json_extract(j.value, '$.hunt')
      JOIN members r ON r.hunt_id = x.hunt_id AND r.person_id IN (${REACH('x.hunt_id', app)})
      WHERE json_extract(j.value, '$.kind') = 'opportunity' AND x.at = ?2 AND x.sent_at IS NULL`).bind(claims, now),
  ]);
  return made!.meta.changes;
}

/** An alarm still to send, with when it was claimed. */
export interface Due extends Push { at: number; postcode: string | null; bedrooms: number | null; price: number | null; extras?: string | null; score: number | null }

/** One home owed to one person in one hunt: its claim, and the home as it is now. */
export interface Owed {
  person: string; hunt: string; key: string; at: number; title: string; message: string; click: string | null;
  /** The price includes the extras. */
  postcode: string | null; bedrooms: number | null; price: number | null; extras?: string | null; living_m2: number | null; score: number | null; why: string | null;
}

/** One person the pass may tell, as `whoIs` reads them, and their devices: proven, not gone, and kept
 *  after their last sign-out everywhere. */
export interface Reader { who: Who; devices: Device[] }

/** What is due, as three statements bound and ready (dueAndDevices sends them as one batch; a test reads
 *  their plans):
 *  1. The owner's alarms (`person` NULL), at most CRON_MOST, oldest first, read through the claims not
 *     sent (pushes_unsent); then every home owed that no sender holds, driven from the deliveries, leaving
 *     out a home its hunt would no longer claim and a person who no longer hears it (what the tidy drops,
 *     read here so that a pass between two tidies tells nobody of a home sold), and all but the oldest
 *     MOST_HOMES of each person and hunt, so that one person's pile (a device that answers 429 for weeks)
 *     never crowds out another's.
 *  2. The readers: the owner, whose the alarms are, and each person owed a home, by whoIs's statement.
 *  3. Their devices. */
export function dueStatements(db: D1Database, now: number): D1PreparedStatement[] {
  const readers = `SELECT ?2 UNION SELECT d.person_id FROM deliveries d WHERE (d.sending_until IS NULL OR d.sending_until < ?1) AND ${hears('d.person_id', 'd.hunt_id')}`;
  return [
    db.prepare(`SELECT * FROM (SELECT * FROM (SELECT NULL AS person, hunt_id AS hunt, kind, key, at, title, message, click,
                                      NULL AS postcode, NULL AS bedrooms, NULL AS price, NULL AS extras, NULL AS living_m2, NULL AS score, NULL AS why
                               FROM pushes WHERE hunt_id = ?2 AND kind <> 'opportunity' AND sent_at IS NULL AND (sending_until IS NULL OR sending_until < ?1)
                               ORDER BY at, kind, key LIMIT ${CRON_MOST})
      UNION ALL
      SELECT person, hunt, 'opportunity', key, at, title, message, click, postcode, bedrooms, price, extras, living_m2, score, why FROM (
        SELECT d.person_id AS person, d.hunt_id AS hunt, d.key, d.at, x.title, x.message, x.click, p.postcode, p.bedrooms, ${PAY('p')} AS price, p.extras, p.living_m2, v.score, v.why,
               ROW_NUMBER() OVER (PARTITION BY d.person_id, d.hunt_id ORDER BY d.at, d.key) AS n
        FROM deliveries d CROSS JOIN pushes x ON x.kind = 'opportunity' AND x.key = d.key AND x.hunt_id = d.hunt_id
        JOIN properties p ON p.id = d.key JOIN verdicts v ON v.property_id = d.key AND ${tellable('d.hunt_id', claimedAt('d.hunt_id', 'x.line'))}
        WHERE (d.sending_until IS NULL OR d.sending_until < ?1) AND ${hears('d.person_id', 'd.hunt_id')})
      WHERE n <= ${MOST_HOMES})
     ORDER BY person IS NOT NULL, person, hunt, at, kind, key`).bind(now, OWNER_HUNT),
    db.prepare(WHO(readers)).bind(now, OWNER),
    db.prepare(`SELECT s.person_id AS person, s.endpoint, s.p256dh, s.auth FROM subscriptions s JOIN people e ON e.id = s.person_id
                WHERE s.person_id IN (${readers}) AND s.proven_at IS NOT NULL AND s.gone_at IS NULL AND s.at > e.signed_out_before
                ORDER BY s.person_id, s.at, s.endpoint`).bind(now, OWNER),
  ];
}

/** What is due, in one batch of three statements (dueStatements): the owner's alarms, every owed home a
 *  pass may tell now, and each reader in them, with their devices. */
export async function dueAndDevices(env: Env, now: number): Promise<{ alarms: Due[]; owed: Owed[]; readers: Map<string, Reader> }> {
  const [due, who, devices] = await env.DB.batch(dueStatements(env.DB, now));
  const rows = due!.results as Array<Owed & { person: string | null; kind: string }>;
  const alarms: Due[] = rows.filter((r) => r.person === null)
    .map((r) => ({ kind: r.kind, key: r.key, at: r.at, title: r.title, message: r.message, click: r.click, postcode: null, bedrooms: null, price: null, score: null }));
  const owed: Owed[] = rows.filter((r) => r.person !== null).map(({ kind: _, ...r }) => r as Owed);
  const readers = new Map<string, Reader>();
  for (const [id, w] of whoMap(who!.results as WhoRow[])) readers.set(id, { who: w, devices: [] });
  for (const d of devices!.results as Array<Device & { person: string }>) readers.get(d.person)?.devices.push({ endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth });
  return { alarms, owed, readers };
}

/** Take an alarm to send it: true for exactly one caller. The hold lapses after `until`, so a
 *  send that died half way is tried again. */
export async function holdPush(env: Env, kind: string, key: string, now: number, until: number): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE pushes SET sending_until = ? WHERE kind = ? AND key = ? AND hunt_id = ? AND sent_at IS NULL AND (sending_until IS NULL OR sending_until < ?)`,
  ).bind(until, kind, key, OWNER_HUNT, now).run();
  return res.meta.changes > 0;
}

/** One owed home, by its delivery's key. */
export type OwedKey = Pick<Owed, 'person' | 'hunt' | 'key'>;

/** Take owed homes to send them: the ones this caller got, each for exactly one caller. One someone else
 *  holds, or that went out meanwhile, is not among them. The hold lapses after `until`. One call. */
export async function holdOwed(env: Env, owed: OwedKey[], now: number, until: number): Promise<OwedKey[]> {
  if (!owed.length) return [];
  const res = await env.DB.prepare(
    `UPDATE deliveries SET sending_until = ?1
     WHERE (person_id, hunt_id, key) IN (SELECT json_extract(value, '$.person'), json_extract(value, '$.hunt'), json_extract(value, '$.key') FROM json_each(?2))
       AND (sending_until IS NULL OR sending_until < ?3)
     RETURNING person_id AS person, hunt_id AS hunt, key`,
  ).bind(until, JSON.stringify(owed.map(({ person, hunt, key }) => ({ person, hunt, key }))), now).all<OwedKey>();
  return res.results;
}

/** A message a way took: what it said, which way it went, and what it told of (`found`, the
 *  earliest claim; `items`, how many). `endpoint` is the one device of a test. */
export interface Sent {
  id: string; at: number; kind: string; title: string; message: string; click: string | null;
  via: 'app' | 'ntfy'; found: number; items: number; endpoint: string | null;
}

/** What became of one message: what was sent, or null when no way took it, and the devices their push
 *  services said are gone. `dropped`: nobody may get it now (no device left, every one refused it for
 *  good, or no key, for someone ntfy does not carry), so what it carried is not owed any more: no
 *  `sends` row and no `sent_at`. */
export interface Outcome { sent: Sent | null; gone: string[]; dropped?: true }

/** `marks` settles what the message carried (none for a test); the rest writes down what was sent, and to
 *  whom (`person`), and which devices are gone. */
function settling(env: Env, now: number, out: Outcome, marks: D1PreparedStatement[], person: string): D1PreparedStatement[] {
  const s = out.sent;
  return [
    ...marks,
    ...(s ? [env.DB.prepare(`INSERT INTO sends (id, at, kind, title, message, click, via, found, items, endpoint, person_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(s.id, s.at, s.kind, s.title, s.message, s.click, s.via, s.found, s.items, s.endpoint, person)] : []),
    ...(out.gone.length ? [env.DB.prepare(`UPDATE subscriptions SET gone_at = ?1 WHERE endpoint IN (SELECT value FROM json_each(?2)) AND gone_at IS NULL`)
      .bind(now, JSON.stringify(out.gone))] : []),
  ];
}

/** The alarm went out (`out.sent`, written down), or it did not and may be tried again at once. One call. */
export async function settlePush(env: Env, kind: string, key: string, now: number, out: Outcome): Promise<void> {
  await env.DB.batch(settling(env, now, out, [env.DB.prepare(`UPDATE pushes SET sent_at = ?, sending_until = NULL WHERE kind = ? AND key = ? AND hunt_id = ? AND sent_at IS NULL`)
    .bind(out.sent ? now : null, kind, key, OWNER_HUNT)], OWNER));
}

/** Settles one message to `person` for `hunt`. Its homes are the deliveries this pass holds, `held` being
 *  its hold's own value (holdOwed's `until`): whatever a merge, or a join taken apart, did to their keys
 *  while the message was out, the triggers carried them, hold and all, so the settle takes the home that
 *  stays. With no hold, the homes `keys` names. Sent: their deliveries go, each claim it was the first
 *  telling of is marked sent (`pushes.sent_at`: when the hunt first told anyone of the home), and the send
 *  is written down. Dropped: their deliveries go. Otherwise each is due again at once, and a hold another
 *  pass took since is not touched. One call. */
export async function settleOwed(env: Env, person: string, hunt: string, keys: string[], now: number, out: Outcome, held?: number): Promise<void> {
  const db = env.DB;
  const these = held === undefined ? 'key IN (SELECT value FROM json_each(?3))' : 'sending_until = ?3';
  const arg = held === undefined ? JSON.stringify(keys) : held;
  const marks = out.sent || out.dropped
    ? [db.prepare(`DELETE FROM deliveries WHERE person_id = ?1 AND hunt_id = ?2 AND ${these}`).bind(person, hunt, arg)]
    : [db.prepare(`UPDATE deliveries SET sending_until = NULL WHERE person_id = ?1 AND hunt_id = ?2 AND ${these}`).bind(person, hunt, arg)];
  if (out.sent) {
    marks.unshift(db.prepare(`UPDATE pushes SET sent_at = ?4 WHERE hunt_id = ?2 AND kind = 'opportunity' AND sent_at IS NULL
                                AND key IN (SELECT key FROM deliveries WHERE person_id = ?1 AND hunt_id = ?2 AND ${these})`).bind(person, hunt, arg, now));
  }
  await db.batch(settling(env, now, out, marks, person));
}

// ---------------------------------------------------------------- the devices of the site's own pushes

/** The most devices kept that are not gone. */
export const MOST_DEVICES = 5;

/** A device that took the site's pushes, as the page says it: what it is, since when, proven when, gone when. */
export interface Subscription { endpoint: string; label: string; at: number; proven_at: number | null; gone_at: number | null }

/** Every device of the person's kept, gone or not, oldest first. */
export async function subscriptions(env: Env, person: string): Promise<Subscription[]> {
  const res = await env.DB.prepare(`SELECT endpoint, label, at, proven_at, gone_at FROM subscriptions WHERE person_id = ? ORDER BY at, endpoint`).bind(person).all<Subscription>();
  return res.results;
}

/** Keep a device's subscription as the person's: false when it would be their sixth that is not
 *  gone. A device kept before their last sign-out everywhere is told nothing (TOLD_BY_APP) and shown
 *  gone, so it is not counted: its page drops it and Turn on keeps a new one.
 *  The same device again keeps its one row, now theirs, proven still while its keys and its person
 *  are the same and it is not gone; new keys are a new subscription, to be proven by its own test.
 *  One call. */
export async function keepSubscription(env: Env, person: string, d: Device & { label: string }, now: number): Promise<boolean> {
  const res = await env.DB.prepare(
    `INSERT INTO subscriptions (endpoint, p256dh, auth, label, at, person_id)
     SELECT ?1, ?2, ?3, ?4, ?5, ?7 WHERE (SELECT COUNT(*) FROM subscriptions WHERE person_id = ?7 AND gone_at IS NULL AND endpoint <> ?1
                                           AND at > (SELECT signed_out_before FROM people WHERE id = ?7)) < ?6
     ON CONFLICT(endpoint) DO UPDATE SET
       proven_at = CASE WHEN subscriptions.p256dh = excluded.p256dh AND subscriptions.auth = excluded.auth AND subscriptions.gone_at IS NULL
                          AND subscriptions.person_id = excluded.person_id
                        THEN subscriptions.proven_at END,
       p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, at = excluded.at, gone_at = NULL, person_id = excluded.person_id`,
  ).bind(d.endpoint, d.p256dh, d.auth, d.label, now, MOST_DEVICES, person).run();
  return res.meta.changes > 0;
}

/** A device of the person's kept and not gone, with its keys: where their test may go. */
export async function liveSubscription(env: Env, person: string, endpoint: string): Promise<(Device & { label: string }) | null> {
  return env.DB.prepare(`SELECT endpoint, p256dh, auth, label FROM subscriptions WHERE endpoint = ? AND person_id = ? AND gone_at IS NULL`)
    .bind(endpoint, person).first<Device & { label: string }>();
}

/** The person's device, forgotten: nobody else's. */
export async function forgetSubscription(env: Env, person: string, endpoint: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM subscriptions WHERE endpoint = ? AND person_id = ?`).bind(endpoint, person).run();
}

/** What a test did: the send written down when it was taken, the device marked when its push
 *  service said it is gone. One call, or none when there is nothing to write. */
export async function noteTest(env: Env, person: string, now: number, out: Outcome): Promise<void> {
  const statements = settling(env, now, out, [], person);
  if (statements.length) await env.DB.batch(statements);
}

/** A device's receipt of a push it showed: the send seen, once, when it went to that device; the
 *  device proven, when the send was its own test, made since it was kept. A test went to one device
 *  and names it; a push by the app went to every device proven and names none, so a proven
 *  device's receipt is its seen and an unproven one's is nothing. Nothing by ntfy is ever seen: no
 *  receipt comes from there. Only a send that is `person`'s own, to a device of theirs (each person's sends have their own ids). One call. */
export async function receipt(env: Env, id: string, endpoint: string, now: number, person: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(`UPDATE sends SET seen_at = ?3 WHERE id = ?1 AND person_id = ?4 AND seen_at IS NULL AND via = 'app'
      AND (endpoint = ?2 OR (endpoint IS NULL AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.endpoint = ?2 AND s.person_id = ?4 AND s.proven_at IS NOT NULL AND s.gone_at IS NULL)))`)
      .bind(id, endpoint, now, person),
    env.DB.prepare(`UPDATE subscriptions SET proven_at = ?3 WHERE endpoint = ?2 AND person_id = ?4 AND proven_at IS NULL AND gone_at IS NULL
      AND EXISTS (SELECT 1 FROM sends x WHERE x.id = ?1 AND x.person_id = ?4 AND x.endpoint = ?2 AND x.kind = 'test' AND x.at >= subscriptions.at)`)
      .bind(id, endpoint, now, person),
  ]);
}

/** A message sent, as the page lists it. */
export interface SentRow { id: string; at: number; kind: string; title: string; via: 'app' | 'ntfy'; found: number; items: number; endpoint: string | null; seen_at: number | null }

/** The last messages sent to the person, newest first. */
export async function lastSends(env: Env, person: string, limit: number): Promise<SentRow[]> {
  const res = await env.DB.prepare(`SELECT id, at, kind, title, via, found, items, endpoint, seen_at FROM sends WHERE person_id = ? ORDER BY at DESC, id DESC LIMIT ?`)
    .bind(person, limit).all<SentRow>();
  return res.results;
}

/** A message still to go to its reader, as the notifications page lists it: an alarm (`hunt` null), or a hunt's homes. */
export interface WaitingRow { hunt: string | null; kind: string; title: string; at: number; n: number }

/** What waits for one person: a row for each hunt with homes owed them, one message however many
 *  homes (push.ts sendDue), titled as its claim when it is one home and "3 new opportunities" when more; and for the
 *  owner the alarms of the owner's hunt. A helper in the owner's hunt sees no alarm. Since when each waits, oldest first,
 *  at most 10. Read by the person's deliveries (their key) and the claims not sent (pushes_unsent): nobody else's. */
export async function waitingFor(env: Env, who: Who): Promise<WaitingRow[]> {
  const res = await env.DB.prepare(
    `SELECT * FROM (
       SELECT NULL AS hunt, kind, title, at, 1 AS n FROM pushes WHERE ?2 = 1 AND hunt_id = ?3 AND sent_at IS NULL AND kind <> 'opportunity'
       UNION ALL
       SELECT d.hunt_id, 'opportunity', CASE WHEN COUNT(*) = 1 THEN MIN(x.title) ELSE COUNT(*) || ' new opportunities' END, MIN(d.at), COUNT(*)
       FROM deliveries d JOIN pushes x ON x.kind = 'opportunity' AND x.key = d.key AND x.hunt_id = d.hunt_id
       WHERE d.person_id = ?1 GROUP BY d.hunt_id)
     ORDER BY at, hunt LIMIT 10`,
  ).bind(who.person.id, who.person.owner ? 1 : 0, OWNER_HUNT).all<WaitingRow>();
  return res.results;
}

/** Which of `hunts` are taught their taste (markCalibrated), so pushed: the notifications page says why another pushes
 *  nothing yet. By the hunts' key, a row each. */
export async function taughtOf(env: Env, hunts: string[]): Promise<Set<string>> {
  const res = await env.DB.prepare(`SELECT id FROM hunts WHERE id IN (SELECT value FROM json_each(?1)) AND calibrated_at IS NOT NULL`)
    .bind(JSON.stringify(hunts)).all<{ id: string }>();
  return new Set(res.results.map((r) => r.id));
}

/** The alarms of the sources and of the run, as the last look found them (push.ts), in one call: a push claimed for
 *  each fault that has none, those of a cause that is well again dropped, sent or not, and those of one that is
 *  neither dropped only while unsent. All are pushes of kind `source`, by their keys; `click` is where each leads. */
export async function settleFaults(
  env: Env, { claims, well, unsure }: { claims: Array<{ key: string; title: string; message: string }>; well: string[]; unsure: string[] }, click: string, now: number,
): Promise<void> {
  const keys = (list: string[]) => JSON.stringify(list);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM pushes WHERE hunt_id = ?1 AND kind = 'source' AND key IN (SELECT value FROM json_each(?2))`).bind(OWNER_HUNT, keys(well)),
    env.DB.prepare(`DELETE FROM pushes WHERE hunt_id = ?1 AND kind = 'source' AND key IN (SELECT value FROM json_each(?2)) AND sent_at IS NULL`).bind(OWNER_HUNT, keys(unsure)),
    env.DB.prepare(`INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, title, message, click)
      SELECT ?1, 'source', json_extract(value, '$.key'), ?3, json_extract(value, '$.title'), json_extract(value, '$.message'), ?4 FROM json_each(?2)`)
      .bind(OWNER_HUNT, JSON.stringify(claims), now, click),
  ]);
}

/** Drop the owner's hunt's pushes that were claimed and never sent; `key` may be a LIKE pattern.
 *  One already sent stays, so what it said is not said again. */
export async function dropUnsentPushes(env: Env, kind: string, key: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM pushes WHERE hunt_id = ? AND kind = ? AND key LIKE ? AND sent_at IS NULL`).bind(OWNER_HUNT, kind, key).run();
}

/** A home to push in the hunt `hunt`, with what its push says. No street: push.ts opportunityText. */
export interface Find {
  hunt: string; id: string; postcode: string | null; price: number | null; extras?: string | null; bedrooms: number | null; living_m2: number | null; why: string;
}

/** Since when a join's two homes are one: the date of the first join when his Undo put it back
 *  (`carried.since`), else its own. An Undo gives the join back as it was. */
const SINCE = (k: string) => `COALESCE(json_extract(${k}.carried, '$.since'), ${k}.at)`;

/** The hunt `h`'s last word on the ad `j` itself: an answer, or a take-back. 0 when none. An
 *  answer an Undo took back was never said (`undone_by`). */
const SAID_ON = (j: string, h: string) => `COALESCE((SELECT MAX(MAX(r.at, COALESCE(r.undone_at, 0))) FROM reactions r WHERE r.property_id = ${j} AND r.hunt_id = ${h} AND r.undone_by IS NOT 'undo'), 0)`;

/** Whether the join `k` still holds: no row takes it apart (`joins_undoes`). */
const HOLDS = (k: string) => `NOT EXISTS (SELECT 1 FROM joins u WHERE u.undoes = ${k}.id)`;

/** The homes the ad `j` (a column naming a home joined into another) is in, as `up(h, since)`:
 *  the home kept by the join that holds it, the home kept by the join that holds that one, and so
 *  on up to `p`, the home it is in now, each with since when the ad has been part of it (the latest
 *  SINCE of the joins on the way). Found through the joins that hold each home
 *  (`joins_absorbed`): a join the ad has left, by Not this home, Two homes or an Undo, is never
 *  on its way, and no other join is read: in the step, `+k.kind` keeps SQLite on that index,
 *  where inside a list, which asks this for each ad, it would build one of every join each time.
 *  An ad joined before joins were written down has no join that
 *  holds it: its way up is `p`, since 0, also once its home is joined into `p`, so an answer said
 *  on `p` before that join speaks for it too. No answer of his is under such an ad's id, and none
 *  can be: those merges moved his answers to the home that stayed, and no answer is taken on an
 *  id merged away. */
const UP = (j: string, p: string) => `WITH RECURSIVE up(h, since, n) AS (
      SELECT k.kept, ${SINCE('k')}, 1 FROM joins k WHERE k.absorbed = ${j} AND k.kind = 'join' AND ${HOLDS('k')}
      UNION ALL SELECT ${p}, 0, 1 WHERE NOT EXISTS (SELECT 1 FROM joins k WHERE k.absorbed = ${j} AND k.kind = 'join' AND ${HOLDS('k')})
      UNION ALL
      SELECT k.kept, MAX(up.since, ${SINCE('k')}), up.n + 1 FROM up JOIN joins k ON k.absorbed = up.h AND +k.kind = 'join' AND ${HOLDS('k')}
      WHERE up.n < 16)`;

/** Whether what he said on a home the ad `j` is in speaks for it: an answer, or a take-back, on a
 *  home on its way up to `p` (UP) after the ad came into that home and after his last word on the
 *  ad itself. So it does on every home the ad is in, also once that home is joined into another,
 *  and on none it has left. An answer his Undo took back was never said, so it speaks for none. */
const spokenFor = (j: string, p: string, h: string) => `EXISTS (${UP(j, p)}
    SELECT 1 FROM up WHERE EXISTS (SELECT 1 FROM reactions o WHERE o.property_id = up.h AND o.hunt_id = ${h} AND o.undone_by IS NOT 'undo' AND MAX(o.at, COALESCE(o.undone_at, 0)) > MAX(up.since, ${SAID_ON(j, h)})))`;

/** The answers of the hunt `h` that count for the home `p` (each a column or a parameter): a row
 *  for the home and one for each ad joined into it, each with the latest answer standing there, or
 *  null. Every answer read is the hunt's own. What he said
 *  on an ad stays under that ad's id (History), and counts until he answers on a home it is in, or
 *  takes an answer back there, after it came into that home and after his last word on the ad:
 *  from then on what he said on that home speaks for it, also once that home is joined into
 *  another (spokenFor). Until then his answers stand side by side, each said of what he took for a
 *  home of its own. */
export const counted = (p: string, h: string) => `SELECT ${p} AS id,
    (SELECT r.thumb FROM reactions r WHERE r.property_id = ${p} AND r.hunt_id = ${h} AND r.undone_at IS NULL ORDER BY r.at DESC, r.id DESC LIMIT 1) AS thumb
  UNION ALL SELECT j.id,
    (SELECT r.thumb FROM reactions r WHERE r.property_id = j.id AND r.hunt_id = ${h} AND r.undone_at IS NULL ORDER BY r.at DESC, r.id DESC LIMIT 1)
  FROM properties j WHERE j.merged_into = ${p} AND NOT ${spokenFor('j.id', p, h)}`;

/** The hunt `h`'s answer that stands for the home `p` (a list's row): Worth a visit when one of the
 *  answers that count is (counted), else Not for me when one is, else none. So which of two ads the
 *  site saw first never decides it, and a Same home never makes a home he wants vanish. */
export const standingThumb = (h: string) => `(SELECT MAX(c.thumb) FROM (${counted('p.id', h)}) c)`;

/** The hunt `h` said "Not for me" of the home or ad `id`, and it was not taken back. */
const SAID_NO = (h: string, id: string) => `EXISTS (SELECT 1 FROM reactions r WHERE r.hunt_id = ${h} AND r.property_id = ${id} AND r.thumb = -1 AND r.undone_at IS NULL)`;
/** The hunt `h`'s answer that stands for the home `p` (a list's row) is not Not for me. It can only be that where the hunt
 *  said so of the home or of an ad joined into it (counted), and that is asked first: a home nobody answered on costs
 *  nothing, and an ad joined into it one row. Which answer stands is five rows an ad, and was asked of every home. */
const notTurnedDown = (h: string) => `(NOT (${SAID_NO(h, 'p.id')} OR EXISTS (SELECT 1 FROM properties j WHERE j.merged_into = p.id AND ${SAID_NO(h, 'j.id')}))
  OR COALESCE(${standingThumb(h)}, 0) <> -1)`;

/** The hunt `h`'s step on the home `p` (a column or a parameter): watching, visiting, offer or
 *  passed; NULL when it set none, or took its step away. By the key of steps. */
export const stepOf = (h: string, p = 'p.id') => `(SELECT s.step FROM steps s WHERE s.hunt_id = ${h} AND s.property_id = ${p})`;

/** The homes on the hunt `h`'s shortlist, as SQL to test a home's id against: by the shortlist's
 *  own index (steps_shortlist), whose condition this repeats word for word, so SQLite takes it. */
export const shortlistOf = (h: string) => `(SELECT property_id FROM steps WHERE hunt_id = ${h} AND step IN ('watching', 'visiting', 'offer'))`;

/** A hunt as SQL text: its id, quoted, once it is checked to be a hunt's (h_ and ten
 *  lower-case letters or digits), so nothing else can be put in. The lists name their hunt this
 *  way: which of a list's filters, sort and joins read the hunt depends on the filters, and a
 *  parameter bound only then would change how many its statement binds, which D1 refuses. */
export function huntSql(hunt: string): string {
  if (!/^h_[a-z0-9]{10}$/.test(hunt)) throw new Error(`not a hunt: ${JSON.stringify(hunt)}`);
  return `'${hunt}'`;
}
/** The line every hunt starts at: the lowest score of an opportunity that is pushed, near the top of the judges'
 *  scale, so that a phone rings a few times a week and not a few times a day. Each hunt has its own (`hunts.alert_floor`),
 *  which the site keeps at the share of its homes the owner chose (push-line.ts).
 *  An opportunity under its hunt's floor stays one on the site, without a push. schema/alert-rule.json
 *  holds the same number for house eval, and a test holds the two together (alert-floor.test.ts). */
export const ALERT_FLOOR = 77;
/** The line of the hunt `h` (a column or a parameter), by its key. */
const floorOf = (h: string) => `(SELECT f.alert_floor FROM hunts f WHERE f.id = ${h})`;
/** The line a claim still answers to: the one it was claimed at (`line`, a column of its push), which a line that went up since
 *  leaves it (push-line.ts), or the hunt's as it is, where that is lower or the claim kept none. */
const claimedAt = (h: string, line: string) => `COALESCE(MIN(${floorOf(h)}, ${line}), ${floorOf(h)})`;
/** A home worth telling the hunt `h` about, with `v` its verdict and `p` the home: the hunt's current verdict
 *  is a final opportunity that scores `floor` or more, the hunt's own unless said, the home is still for sale
 *  (under option is no news), and the hunt did not pass on it or turn it down. */
export const tellable = (h: string, floor: string = floorOf(h)) => `v.hunt_id = ${h} AND v.current = 1 AND v.stage = 'final' AND v.tier = 'opportunity' AND v.score >= ${floor}
  AND p.status = 'for_sale' AND p.merged_into IS NULL AND COALESCE(${stepOf(h)}, '') <> 'passed'
  AND COALESCE(${standingThumb(h)}, 1) = 1`;

/** The near-miss rule: a home whose last final call was up to MISS points under the line needs NEAR points
 *  over it. A home judged again from just under the line often comes back at it, seldom two points
 *  over it, and one from farther below hardly ever. */
export const NEAR = 2, MISS = 3;
/** Compare live asking prices and status changes. Ignore mail alerts and use the home price for older inputs. */
const read = (i: string, path: string) => `json_each(CASE WHEN json_valid(${i}.json) THEN ${i}.json ELSE '{}' END, '$.${path}') of_input`;
const NEWS = [(i: string) => `COALESCE((SELECT MIN(json_extract(of_input.value, '$.price')) FROM ${read(i, 'listings')} WHERE of_input.type = 'object' AND COALESCE(json_extract(of_input.value, '$.gone'), 0) = 0 AND COALESCE(json_extract(of_input.value, '$.detail'), '') <> 'mail'),
    (SELECT MIN(of_input.value) FROM ${read(i, 'home.price')}))`,
  (i: string) => `(SELECT COUNT(*) FROM ${read(i, 'history')} WHERE json_extract(of_input.value, '$.kind') IN ('status', 'relisted'))`];

/** Every taught hunt's homes to tell now, each at that hunt's own floor, in one statement however many hunts:
 *  worth telling (tellable), and never claimed in that hunt. A hunt not taught claims nothing, and what one
 *  saw while it was taught was claimed then (markCalibrated); a hunt taught before each hunt had its own line had its homes marked
 *  as told then, and a lower line holds what it brings in (push-line.ts lineStatements) until a verdict reaches the floor
 *  it was held under, which that floor would have pushed: then it is news (claimPushes lets the hold go). A second
 *  draw is no news either: a home another judge's final call put under the hunt's floor, on the very input this verdict
 *  read, is not claimed when a new judge scores it over, and a home a lowering holds is weighed against the floor it was
 *  held under, which would not have pushed a second draw. After a change of judge the run judges a hunt's opportunities
 *  again first (house/judge.py _group), since without this many of the homes pushed after a change are ones an older judge had held
 *  just under the line and a new one put just over it on the same facts. New facts are news when the price or the status is among them.
 *  Any other change, a reworded line as much as a new photo, makes a new input too, and near the line that is another toss: so
 *  a near miss (NEAR) needs two points more, or the score of the hunt's best home for sale where that is less. The last call
 *  alone counts: over the line twice in a row is no toss. Both reads take a home's own verdicts, and those of the home its
 *  verdict was given on when a join moved it here, by verdicts_property, a few rows a home, its inputs and its hold by their
 *  keys; the best home is found once a hunt, past the sold ones above it. The hunts lead (CROSS JOIN: SQLite would rather walk every hunt's verdicts by
 *  verdicts_one_current), each taught one's verdicts read by verdicts_current from its floor up. At most `limit`
 *  homes in all, the best first. Its rows are held by budget-rows.test.ts. */
export async function opportunitiesToPush(env: Env, limit: number): Promise<Find[]> {
  const res = await env.DB.prepare(
    `WITH best AS MATERIALIZED (SELECT h.id AS hunt, (SELECT m.score FROM verdicts m JOIN properties q ON q.id = m.property_id
                                                       WHERE m.hunt_id = h.id AND m.current = 1 AND m.tier = 'opportunity' AND m.stage = 'final'
                                                         AND q.status = 'for_sale' AND q.merged_into IS NULL ORDER BY m.score DESC LIMIT 1) AS score FROM hunts h)
     SELECT t.id AS hunt, p.id, p.postcode, ${PAY('p')} AS price, p.extras, p.bedrooms, p.living_m2, v.why
     FROM hunts t CROSS JOIN verdicts v JOIN properties p ON p.id = v.property_id
     WHERE t.calibrated_at IS NOT NULL AND ${tellable('t.id', 't.alert_floor')}
       AND NOT EXISTS (SELECT 1 FROM pushes x WHERE x.hunt_id = t.id AND x.kind = 'opportunity' AND x.key = p.id
                       AND (x.held_below IS NULL OR v.score < x.held_below))
       AND NOT EXISTS (SELECT 1 FROM verdicts was WHERE was.property_id IN (p.id, ${GIVEN_ON('v')}) AND +was.hunt_id = t.id AND was.stage = 'final'
                       AND was.input_hash = v.input_hash AND was.judge_version <> v.judge_version
                       AND was.score < MAX(t.alert_floor, COALESCE((SELECT held.held_below FROM pushes held
                                           WHERE held.kind = 'opportunity' AND held.key = p.id AND held.hunt_id = t.id), 0)))
       AND NOT (v.score < t.alert_floor + ${NEAR}
                AND EXISTS (SELECT 1 FROM verdicts was JOIN inputs a ON a.hash = was.input_hash JOIN inputs b ON b.hash = v.input_hash
                            WHERE was.id = (SELECT e.id FROM verdicts e WHERE e.property_id IN (p.id, ${GIVEN_ON('v')}) AND +e.hunt_id = t.id AND e.stage = 'final' AND e.at < v.at
                                            ORDER BY e.at DESC, e.id DESC LIMIT 1)
                              AND was.input_hash <> v.input_hash AND was.score < t.alert_floor AND was.score >= t.alert_floor - ${MISS}
                              AND ${NEWS.map((x) => `${x('a')} IS ${x('b')}`).join(' AND ')})
                AND v.score < (SELECT best.score FROM best WHERE best.hunt = t.id))
     ORDER BY v.score DESC, p.id, t.id LIMIT ?`,
  ).bind(limit).all<Find>();
  return res.results;
}

/** What the hourly job tidies, as four statements bound and ready (tidyPushes sends them as one batch; a
 *  test reads their plans). Every pass's due read leaves out what this would drop (dueStatements), so an
 *  ingest and the morning spend nothing on it.
 *  1. No longer worth telling: a delivery whose home its hunt would no longer claim goes.
 *  2. No longer anyone's to hear: a delivery whose person is no longer one to tell of its hunt (REACH,
 *     `app`: whether the site has its key) goes.
 *  3. Told to nobody: a claim not sent, of a hunt that exists (so that pushes_unsent leads), whose home is
 *     no longer worth telling, goes, so the home can be claimed afresh if it becomes worth telling again.
 *  4. The claims from before deliveries were kept: an opportunity claim of the owner's hunt with no delivery, not sent and not
 *     held, made from 24 hours before `deliveries_from` (when they began) until the first tidy
 *     (`deliveries_live`, written by the statement before the four), gets the owner's delivery while they
 *     hear that hunt. These are what was made then, or held for the night, with no
 *     delivery: each is told once. After that it
 *     finds nothing more, so pushes turned off and on again bring nothing back. A claim held
 *     mid-send is left to its sender. */
export function tidyStatements(db: D1Database, now: number, app: boolean): D1PreparedStatement[] {
  return [
    db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('deliveries_live', CAST(?1 AS TEXT))`).bind(now),
    db.prepare(`DELETE FROM deliveries WHERE NOT EXISTS (
                  SELECT 1 FROM verdicts v JOIN properties p ON p.id = v.property_id WHERE p.id = deliveries.key AND ${tellable('deliveries.hunt_id', claimedAt('deliveries.hunt_id', `(SELECT x.line FROM pushes x WHERE x.kind = 'opportunity' AND x.key = deliveries.key AND x.hunt_id = deliveries.hunt_id)`))})`).bind(),
    db.prepare(`DELETE FROM deliveries WHERE person_id NOT IN (${REACH('deliveries.hunt_id', app)})`).bind(),
    db.prepare(`DELETE FROM pushes WHERE kind = 'opportunity' AND sent_at IS NULL AND hunt_id IN (SELECT id FROM hunts) AND NOT EXISTS (
                  SELECT 1 FROM verdicts v JOIN properties p ON p.id = v.property_id WHERE p.id = pushes.key AND ${tellable('pushes.hunt_id', claimedAt('pushes.hunt_id', 'pushes.line'))})`).bind(),
    db.prepare(`INSERT OR IGNORE INTO deliveries (person_id, hunt_id, key, at)
      SELECT ?2, x.hunt_id, x.key, x.at FROM (SELECT CAST(f.value AS INTEGER) AS t, CAST(l.value AS INTEGER) AS live
                                              FROM settings f, settings l WHERE f.key = 'deliveries_from' AND l.key = 'deliveries_live') w
      JOIN pushes x ON x.hunt_id = ?3 AND x.kind = 'opportunity' AND x.sent_at IS NULL
      WHERE (x.sending_until IS NULL OR x.sending_until < ?1) AND x.at >= w.t - ${DAY} AND x.at <= w.live
        AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.hunt_id = x.hunt_id AND d.key = x.key) AND ${hears('?2', 'x.hunt_id')}`).bind(now, OWNER, OWNER_HUNT),
  ];
}

/** Tidies what is no longer worth telling, or no longer anyone's to hear, and gives the claims from
 *  before deliveries were kept the owner's (tidyStatements). One batch, run by the hourly job alone. */
export async function tidyPushes(env: Env, now: number): Promise<void> {
  // And what a hunt's places were before their last Save, where no run came to end its Undo: the offer left with its page;
  // and the lists are brought up to date with all a run wrote, one still at work or one that stopped without a word (lib/cache.ts).
  await env.DB.batch([...tidyStatements(env.DB, now, (await appKey(env)) !== null),
    env.DB.prepare('UPDATE place_changes SET before = NULL WHERE before IS NOT NULL AND at < ?').bind(now - 2 * DAY), changedByRun(env.DB, now, false, true)]);
}

export interface RunMark { id: string; at: number }
export interface RunMarks { done: RunMark | null; first: RunMark | null; newest: RunMark | null; held: number | null }

/** The last run that said it was done, the first run ever, and the newest one started, passes by hand from the Mac left out: they
 *  are no run of the schedule, and one would hide that it has stopped. And until when a run under way holds the site (`held`), a pass
 *  too; null when none does. */
export async function runMarks(env: Env): Promise<RunMarks> {
  const db = env.DB;
  const [done, first, newest] = await Promise.all([
    db.prepare(`SELECT id, COALESCE(finished, started) AS at FROM runs WHERE status = 'done' AND kind <> 'mac'
                ORDER BY COALESCE(finished, started) DESC LIMIT 1`).first<RunMark>(),
    db.prepare(`SELECT id, started AS at FROM runs WHERE kind <> 'mac' ORDER BY started LIMIT 1`).first<RunMark>(),
    db.prepare(`SELECT n.id, n.at, h.held FROM (SELECT MAX(lease_until) AS held FROM runs WHERE status = 'running') h
                LEFT JOIN (SELECT id, started AS at FROM runs WHERE kind <> 'mac' ORDER BY started DESC LIMIT 1) n`)
      .first<{ id: string | null; at: number | null; held: number | null }>(),
  ]);
  return { done, first, newest: newest?.id == null ? null : { id: newest.id, at: newest.at! }, held: newest?.held ?? null };
}

/** How each source answered lately, newest first: about ten days of runs, read run by run from the newest (every page of
 *  the owner's reads this, and in the order of the table it was every run there ever was, sorted). `lastDone` is when
 *  the last finished run of every source started (a pass from the Mac reads one source only);
 *  `searchChanged`, when any hunt's search last did: how many homes a run found says something
 *  only against runs of the same search. A new hunt's own catch-up reads another search than
 *  the scheduled runs: it is no part of a source's past. `runsFaulty`: whether an alarm about
 *  the runs themselves stands (faults.ts runFaults), so that no page says all is fine meanwhile: every key of
 *  runFaults is named below. That of a hunt that is no more counts for nothing, for nothing would clear it. */
export async function healthHistory(env: Env): Promise<{ rows: HealthPoint[]; lastDone: number | null; searchChanged: number; runsFaulty: boolean }> {
  const [rows, last, search] = await Promise.all([   // not a batch: a page's statements go together with its others (lib/db.ts)
    env.DB.prepare(
      `SELECT h.source, h.outcome, h.detail, h.results, h.seen, h.read, h.fill, h.cells, h.covered, h.checked, h.gone, r.started
       FROM runs r CROSS JOIN source_health h ON h.run_id = r.id WHERE r.only IS NULL ORDER BY r.started DESC LIMIT 400`,
    ).all<HealthPoint>(),
    lastCollect(env),
    env.DB.prepare(`SELECT (SELECT MAX(at) FROM scopes WHERE hunt_id IN (SELECT id FROM hunts)) AS at,
                           (SELECT COUNT(*) FROM pushes WHERE hunt_id = ? AND kind = 'source'
                              AND (key LIKE 'step:%' OR key IN ('judging', 'old-ads') OR key IN (SELECT 'closed:' || id FROM hunts))) AS runs`)
      .bind(OWNER_HUNT).first<{ at: number | null; runs: number }>(),
  ]);
  return { rows: rows.results, lastDone: last?.at ?? null, searchChanged: search?.at ?? 0, runsFaulty: (search?.runs ?? 0) > 0 };
}

/** What the last runs that collected said of their own work, newest first, and the areas their screener let no home
 *  of through: what faults.ts runFaults reads. In one call. A new hunt's own catch-up (`only`) and the runs not
 *  finished are not among the first; its screener's areas are looked at with the others'. An area is a postcode's
 *  first two digits, in one hunt; one of which any home of the hunt ever got past the screen is left out, and so are
 *  the homes a hunt's own lines left out in code. That look reads the area's homes by their postcode. */
export async function runHistory(env: Env): Promise<{ runs: RunPoint[]; closed: ClosedArea[]; hunts: Array<{ id: string; name: string }>; old: OldAds }> {
  const [runs, closed, hunts, old] = await env.DB.batch([
    env.DB.prepare(
      `SELECT r.started, r.steps, (SELECT json_group_array(json_object('judged', t.judged, 'waiting', t.waiting + t.unchecked)) FROM run_reports t WHERE t.run_id = r.id) AS reports
       FROM runs r WHERE ${COLLECTED} AND r.only IS NULL ORDER BY r.started DESC LIMIT ${RUNS_BACK}`,
    ),
    env.DB.prepare(
      `WITH lately AS (SELECT r.id FROM runs r WHERE r.status = 'done' AND r.kind <> 'mac' ORDER BY r.started DESC LIMIT ${RUNS_BACK}),
            out AS (SELECT v.hunt_id, substr(p.postcode, 1, 2) AS area, p.postcode, COUNT(DISTINCT v.property_id) AS n
                    FROM lately CROSS JOIN verdicts v ON v.run_id = lately.id CROSS JOIN properties p ON p.id = v.property_id
                    WHERE v.stage = 'screen' AND v.models <> 'rules' AND p.postcode IS NOT NULL GROUP BY v.hunt_id, p.postcode)
       SELECT o.hunt_id AS hunt, o.area, SUM(o.n) AS homes, json_group_array(json_array(o.postcode, o.n)) AS postcodes FROM out o
       GROUP BY o.hunt_id, o.area HAVING SUM(o.n) >= ${CLOSED_FROM}
         AND NOT EXISTS (SELECT 1 FROM properties q CROSS JOIN verdicts w ON w.property_id = q.id
                         WHERE q.postcode >= o.area AND q.postcode < o.area || ':' AND w.hunt_id = o.hunt_id AND w.stage <> 'screen')`,
    ),
    env.DB.prepare(`SELECT id, name FROM hunts ORDER BY made_at, id`),
    // The old ads, by the index of the missed ones alone.
    env.DB.prepare(
      `WITH missed AS MATERIALIZED (
         SELECT (SELECT MIN(x.missed_runs) FROM listings x WHERE x.property_id = p.id AND x.gone = 0 AND x.source NOT IN (${UNCOUNTED.map((s) => `'${s}'`).join(', ')})) AS least FROM properties p
         WHERE p.id IN (SELECT l.property_id FROM listings l WHERE l.gone = 0 AND l.missed_runs > 0) AND p.status = 'for_sale' AND p.merged_into IS NULL)
       SELECT COALESCE(SUM(least > 0), 0) AS unseen, COALESCE(SUM(least >= ?1), 0) AS stuck FROM missed`,
    ).bind(OLD_ADS_RUNS),
  ]);
  return { old: old!.results[0] as unknown as OldAds, runs: runs!.results as unknown as RunPoint[], closed: closed!.results as unknown as ClosedArea[], hunts: hunts!.results as unknown as Array<{ id: string; name: string }> };
}

/** How many homes stand for sale: it reads each, so it is kept until a home or an ad changes. */
export const forSale = (env: Env): Promise<number> => once(env, 'for sale', 'data', async () =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM properties WHERE status = 'for_sale' AND merged_into IS NULL`).first<{ n: number }>())!.n);

/** A run that collected, as SQL on `runs r`: it finished, it is the watcher's own (not a pass
 *  from the Mac), and it reported on sources. One definition, for the alarm that nothing was
 *  collected and for what the Search page may say the watcher collected with. */
const COLLECTED = `r.status = 'done' AND r.kind <> 'mac' AND EXISTS (SELECT 1 FROM source_health h WHERE h.run_id = r.id)`;

/** The last finished run that read the sources, for every hunt: its id and when it started (a new hunt's own
 *  catch-up reads its search alone, and is not one). A run that only
 *  judged, or only merged, reports on none; by it no source is missing, and by it alone nothing
 *  was collected either (push.ts checkCollect). */
export async function lastCollect(env: Env): Promise<RunMark | null> {
  return env.DB.prepare(`SELECT r.id, r.started AS at FROM runs r WHERE ${COLLECTED} AND r.only IS NULL ORDER BY r.started DESC LIMIT 1`).first<RunMark>();
}

export async function pruneFailedPages(env: Env, before: number): Promise<void> {
  await env.DB.prepare(`DELETE FROM failed_pages WHERE at < ?`).bind(before).run();
}

/** The page a parser could not read: gzipped, in base64. */
export async function failedPage(env: Env, runId: string, source: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT body FROM failed_pages WHERE run_id = ? AND source = ?`).bind(runId, source).first<{ body: string }>();
  return row?.body ?? null;
}

/** Where a merged home went, or null. */
export async function mergedInto(env: Env, id: string): Promise<string | null> {
  const row = await env.DB.prepare(`SELECT merged_into FROM properties WHERE id = ?`).bind(id).first<{ merged_into: string | null }>();
  return row?.merged_into ?? null;
}

/** What everyone did on the site, in the order they did it, after the action `after`, in the hunts
 *  `key` may read, each row naming its hunt and person: the run learns from this and reads on from
 *  the last id it saw, so nothing reaches it twice and nothing is missed, whatever either clock
 *  says. `asked` is the version of the questions the site asks now. */
export async function actionsAfter(env: Env, key: Key, after: number): Promise<{ rows: Json[]; next: number | null; asked: number }> {
  if (key.hunts !== 'all' && key.hunts.length === 0) return { rows: [], next: null, asked: ASKED };
  const only = key.hunts === 'all' ? '' : ` AND hunt_id IN (${key.hunts.map(() => '?').join(', ')})`;
  const res = await env.DB.prepare(
    `SELECT id, at, kind, property_id, verdict_id, data, asked, screen, hunt_id AS hunt, person_id AS person FROM actions WHERE id > ?${only} ORDER BY id LIMIT ${PAGE + 1}`,
  ).bind(after, ...(key.hunts === 'all' ? [] : key.hunts)).all<Json>();
  const full = res.results.length > PAGE;
  const kept = full ? res.results.slice(0, PAGE) : res.results;
  return { rows: kept.map((r) => ({ ...r, data: parseObject(r.data) })), next: full ? (kept[kept.length - 1]!.id as number) : null, asked: ASKED };
}

// ---------------------------------------------------------------- what he sees

export const USER_STATUS = ['watching', 'visiting', 'offer', 'passed'];
/** How far he got with a home he said yes to. A step hangs on that yes: no answer, no step. */
const STEPS = ['watching', 'visiting', 'offer'];

/** One row of a list: a home, or the homes at one street and number (`fold`), shown by the first
 *  of them in the list's order. What the row draws is that home's. */
export interface Card {
  id: string; postcode: string | null; street: string | null; number: string | null; box: string | null;
  price: number | null; main_photo: string | null; status: string; user_status: string | null;
  type: string | null; bedrooms: number | null; living_m2: number | null; epc: string | null;
  tier: string | null; score: number | null; verdict_at: number | null;
  /** Energy use in kWh/m² a year: the lowest any of its ads states (a figure above zero); null when none does. */
  kwh: number | null;
  /** The ride to the nearest major station, in km in a straight line, and its name; null without coordinates. Only in a
   *  hunt from before places, whose rows stay as they were: its Station's stations. */
  ride: { km: number; station: string } | null;
  /** In any other hunt with places: the km its row says, to the sorted place, else the
   *  first, by its name; past a limit (on Today's shortlist alone: the lists leave such a home out), that place's, with
   *  its limit; for a place of several stations, the nearest one's name. Of a hunt from before places, only when sorted
   *  by its other place, that place's: the ride says Station's. 'none': the home has no location. Null with
   *  no places, and beyond 100 km of every city. */
  km: { km: number; to: string; limitKm: number | null; nearest: string | null } | 'none' | null;
  /** Its price per m² over the middle of its postcode's (middlesPerM2): 1.31 is 31% above; null without a plausible price and area. */
  vsMiddle: number | null;
  /** The judges' standout: one phrase, 1 to 40 characters, that sets it apart; null until a verdict has one. */
  standout: string | null;
  /** The verdict's fit, as stored JSON, while it has no standout: the fit notes stand in (lib/draw.ts standLine). */
  fit: string | null;
  /** Price breakdown, empty when there are no extras. */
  split: string;
  /** What may catch you out (catchesOf). */
  catches: Catches;
  /** What it has for a car (lib/parking.ts), in a list that asks for a garage: its row says which place that is. Absent in any other list. */
  parked?: Parked;
  /** The other homes at its street and number that the list shows with it; null for a home alone there. */
  fold: Fold | null;
  /** Its sun, in a list that sorts or filters by it: its score, of 100, and the year of its living room in words
   *  (lib/sun.ts Kept). Absent in any other list, and while nobody knows which side its living room is on. */
  sun?: { score: number; say: string | null };
}

/** What may catch you out about a home: it is let (until when, when said), its garage or parking place is
 *  sold on top (for how much, when said; `inside`: a garage or another place inside), it carries a renovation obligation. */
export interface Catches { let: { until: string | null } | null; parking: { price: number | null; inside: boolean } | null; renovation: boolean }

/** The homes of one row (lib/fold.ts): its building's key, how many homes and ads, how many
 *  flats they are, what they are called, and each home's id, the first first. */
export interface Fold { key: string; homes: number; ads: number; flats: number; noun: 'flat' | 'house' | 'home'; ids: string[] }

/** One page of a list: its rows, how many rows the list has in all, and how many homes they hold; in the order of their
 *  sun, how many of those come last for want of it (`unsaid`). */
export interface ListPage { cards: Card[]; rows: number; homes: number; unsaid?: number }

export interface EventRow { property_id: string; listing_key: string; at: number; kind: string; old: string | null; new: string | null;
  /** Whether the event is its ad's alone, and the home stands as its other ads have it (ASIDE). */
  aside?: number | null;
  /** Of a `status` event: how the home stood before it, 2 under option, 1 for sale, 0 neither. */
  stood?: number | null;
  /** Of a `new` event: whether its ad was parted from another home, not found (PARTED). */
  parted?: number | null }

// What an ad's event says of its home (pages/history-lines.test.ts has every sentence, and when it is true). An event is one
// ad's; the home is what its ads together say: under option when one of them says so, else for sale when one offers it, else
// off the market (joins.ts OFFERED), at the lowest price an ad that offers it asks. An event that leaves that as it was is
// its ad's alone.

/** The other ads `o` of the home `home` of the event `e` that offered it just `before` the event, or once all of its moment
 *  was said (`after`): SQL from FROM on. An ad's last word by then says it: gone or sold, it offered nothing. One that said
 *  nothing yet and came later was not there. An ad is stored as first seen at its run's start and its event comes later in
 *  that run, so when it was first seen does not say it alone. An event of the home as a whole names no ad, and has none
 *  beside it. `at` is the event's own time, the run's.
 *  Two limits. An ad with no event under its home (one that came by a parting, house/part.py) counts as offered, also if
 *  it had left before the parting. And the ads are those the home holds today: after a join, what happened before it is
 *  read as if the homes had always been one. */
type When = 'before' | 'after';
const ITS = `FROM events s WHERE s.property_id = e.property_id AND s.listing_key = o.key`;
const SIDE = (when: When) => (when === 'before' ? ['<', '>='] : ['<=', '>']) as [string, string];
const BESIDE = (when: When, home: string, at: string) => {
  const [by, later] = SIDE(when);
  return `FROM listings o WHERE e.listing_key <> '' AND o.property_id = ${home} AND o.key <> e.listing_key AND o.first_seen ${by} ${at}
  AND COALESCE((SELECT s.kind <> 'gone' AND NOT (s.kind = 'status' AND s.new IS 'sold') ${ITS} AND s.at ${by} ${at} AND s.kind IN ('new', 'relisted', 'gone', 'status') ORDER BY s.at DESC, s.id DESC LIMIT 1),
    NOT EXISTS (SELECT 1 ${ITS} AND s.kind = 'new' AND s.at ${later} ${at}))`;
};
/** What the ad `o` said of itself then, `status` or `price`: its last event that says it, else what its next change says it
 *  was until then, else its row (an ad found under option has no event that says so). */
const SAID = (when: When, at: string, what: 'status' | 'price') => {
  const [by, later] = SIDE(when);
  const last = what === 'status' ? `SELECT CASE s.kind WHEN 'status' THEN s.new END ${ITS} AND s.kind IN ('new', 'relisted', 'gone', 'status')`
    : `SELECT s.new ${ITS} AND s.kind IN ('new', 'relisted', 'price')`;
  return `COALESCE((${last} AND s.at ${by} ${at} ORDER BY s.at DESC, s.id DESC LIMIT 1),
    (SELECT s.old ${ITS} AND s.at ${later} ${at} AND s.kind = '${what}' ORDER BY s.at, s.id LIMIT 1), o.${what})`;
};
const OFFERED_BESIDE = (when: When, home: string, at: string) => `EXISTS (SELECT 1 ${BESIDE(when, home, at)})`;
/** Whether another ad offered the home then for less than `than`. */
const CHEAPER = (when: When, home: string, at: string, than: string) =>
  `EXISTS (SELECT 1 ${BESIDE(when, home, at)} AND CAST(${SAID(when, at, 'price')} AS REAL) BETWEEN 1 AND CAST(${than} AS REAL) - 0.01)`;   // BETWEEN: looked up once
const STANDS_AT = (v: string) => `CASE ${v} WHEN 'under_option' THEN 2 WHEN 'for_sale' THEN 1 ELSE 0 END`;
/** How the home stood then, by the event's own ad (`own`, its status then) and the others: 2 under option, 1 for sale, 0 neither. */
const STOOD = (when: When, own: string, home = 'e.property_id', at = 'e.at') =>
  `MAX(${STANDS_AT(own)}, COALESCE((SELECT MAX(CASE ${SAID(when, at, 'status')} WHEN 'under_option' THEN 2 ELSE 1 END) ${BESIDE(when, home, at)}), 0))`;
/** Whether the event `e` of the kind `kind` (SQL) is its ad's alone. An ad back: another offered the home before it. One gone: another
 *  offers it after. A status: the home did not move, or not to that. A price: another ad asked less than the old one before
 *  it, or asks less than the new one after it, so the lowest is not this ad's; with no price known, any other ad.
 *  Unread asks it here; a home's page works the same out of the rows it reads (lib/history.ts), for a tenth of the steps. */
export const ASIDE = (kind: string, home = 'e.property_id', at = 'e.at') => `CASE ${kind}
  WHEN 'relisted' THEN ${OFFERED_BESIDE('before', home, at)}
  WHEN 'gone' THEN ${OFFERED_BESIDE('after', home, at)}
  WHEN 'status' THEN ${STOOD('after', 'e.new', home, at)} <> ${STANDS_AT('e.new')} OR ${STOOD('before', 'e.old', home, at)} = ${STANDS_AT('e.new')}
  WHEN 'price' THEN CASE WHEN CAST(e.old AS REAL) > 0 AND CAST(e.new AS REAL) > 0
    THEN ${CHEAPER('before', home, at, 'e.old')} OR ${CHEAPER('after', home, at, 'e.new')} ELSE ${OFFERED_BESIDE('after', home, at)} END END`;
/** Whether the event's ad is the home's still. An ad that was parted off, or taken out again after a join, leaves what it
 *  said meanwhile under the home it was in (house/part.py, joins.ts): that is another home's. */
export const STILL_ITS = (home: string) => `(e.listing_key = '' OR EXISTS (SELECT 1 FROM listings l WHERE l.key = e.listing_key AND l.property_id = ${home}))`;

/** Whether the `new` event `e` is a parting's (house/part.py): of an ad stored before, at the very start of a pass by
 *  hand. A load by hand (house/load.py) stores its new ads at that same moment, and a run's events come after its start. SQL text. */
const PARTED = `(EXISTS (SELECT 1 FROM listings l WHERE l.key = e.listing_key AND l.first_seen < e.at)
  AND EXISTS (SELECT 1 FROM runs r WHERE r.started = e.at AND r.kind = 'mac'))`;

// ---------------------------------------------------------------- what he has read
//
// A home is unread when news reached it after he last had it open. What he has read is never
// stored as such: it is worked out from his opens, his actions and the news, and
// kept like the lists (lib/cache.ts) under the counters, the third of which, `unread`, the
// database moves itself with every open, action, push of an opportunity and event that is news.
//
// The news: a home's opportunity push (claimed: pushes.at, sent or not yet), while he has not
// answered it; and on a home he knew (had opened, or done anything on) before it came: its price
// down, a change of status (under option, for sale again, sold), an ad taken off or back on the
// market. And his own Mark as unread. Not news: a new ad alone, a text or a photo changed, a price
// up, a new score. Anything he does on a home reads it, but Mark as unread; opening it reads it.
// Mark all read reads everything stored up to the moment its page was drawn; nothing stored
// before `settings.looked_at`, a floor that is written no more,
// is unread; nor is news older than NEWS_BACK. A home merged into another is that home: its news,
// his opens and his actions count for the home it became.

/** Where he opened a home (opens.screen): its own page, a push's own link to it (?via=push), the
 *  home opened in place over Today or over All homes, the taste screen. */
export type OpenedOn = 'page' | 'push' | 'today' | 'all' | 'taste';

/** A home with news since the line: what its row says, and whether he has read it since. */
export interface Unread {
  id: string;
  /** The news its row says: 'opportunity' (its push), 'price' (down), 'status', 'gone',
   *  'relisted' (the home is back), 'ad_price', 'ad_option', 'ad_back', 'ad_for_sale', 'ad_sold', 'ad_gone' (one of its ads is, and the home stands as another has it); 'changed' or 'taken', someone else's answer in place of theirs or their answer
   *  taken back by someone else; or 'unread', his Mark as unread, when no other news
   *  since the line is told. */
  what: string;
  /** When the site stored that news, and what it changed from and to: for 'changed' and 'taken',
   *  their own answer ('1' or '-1'), and the one in its place (none for 'taken'). */
  at: number; old: string | null; new: string | null;
  /** Who did it, for 'changed' and 'taken': the person, as the crew names them. Null for news of the site's. */
  by: string | null;
  /** The newest news on the home, his Mark as unread among them. */
  newest: number;
  /** When he last had it open, or did anything on it but Mark as unread. 0: never. */
  readAt: number;
  /** Read since its newest news: when the look that read it was, times two, plus one when it was
   *  on Today (an open there, or a tap). Null while unread, and when he has not looked in STAYS. */
  became: number | null;
  /** Its row, as the lists draw it: Today's Unread draws it from here. */
  card: Card;
}

/** What he has read, as worked out: the homes unread, and those he read in the last STAYS,
 *  newest news first; and when the newest news he was told of came, read or not, before his Mark
 *  all read or after it (null: none since that floor): what Today says once all is read. Worked out
 *  with the page's hunt's alone (readMarks): another hunt's are kept without it (absent). */
export interface Marks { rows: Unread[]; latest?: number | null }

/** How far back news counts. */
const NEWS_BACK = 30 * DAY;

/** The undos of the hunt `hunt` after `after` that put someone else's answer in place of the person
 *  `person`'s, or took it back (`over` names whose), each joined to that answer (`r`) while it
 *  is still undone by it: an Undo that gave it back or put it back leaves none. By the overrules' own
 *  index, whose terms it repeats: the hunt's answers changed and taken back
 *  by their own person, which are many, are not in it. SQL text from `FROM` on; `a` is the undo,
 *  and `join` any table more it is joined to. */
function overruledOf(person: string, hunt: string, after: string, join = ''): string {
  return `actions a INDEXED BY actions_overruled
    JOIN reactions r ON r.hunt_id = ${hunt} AND r.property_id = a.property_id AND r.at = json_extract(a.data, '$.reaction_at') AND r.person_id = ${person} AND r.undone_at = a.at ${join}
    WHERE a.kind = 'undo' AND json_extract(a.data, '$.over') IS NOT NULL AND a.hunt_id = ${hunt} AND a.at > ${after}
      AND json_extract(a.data, '$.over') = ${person} AND json_extract(a.data, '$.how') IN ('answer', 'take-back')`;
}
/** How long a home read on Today keeps its place in Today's Unread, without its dot: a tap that
 *  redraws, the Back button and a reload find it where it was. */
export const STAYS = 30 * 60_000;

/** Of the news of one moment on a home (a run stores all of its own at once), the one its row says: the highest.
 *  First what someone did with his answer, and an opportunity's push. Then what became of the home, as it stands after
 *  that moment: it has left, it is back, it is under option. Then an ad that says sold or under option beside others: the
 *  others may be behind, and it says whether the home can still be had. Then for sale again, and its price. Last what else
 *  one of its ads did, which leaves the home as it was; one that is there now is said before one that no longer is. SQL text. */
const TOLD_FIRST = (n: string) => `CASE ${n}.what WHEN 'taken' THEN 15 WHEN 'changed' THEN 14 WHEN 'opportunity' THEN 13 WHEN 'gone' THEN 12
    WHEN 'relisted' THEN 10 WHEN 'status' THEN CASE ${n}.new WHEN 'sold' THEN 11 WHEN 'under_option' THEN 9 ELSE 6 END WHEN 'ad_sold' THEN 8
    WHEN 'ad_option' THEN 7 WHEN 'price' THEN 5 WHEN 'ad_price' THEN 4 WHEN 'ad_back' THEN 3 WHEN 'ad_for_sale' THEN 2 WHEN 'ad_gone' THEN 1 ELSE 0 END`;

// Every home with news since the line (?1: how far back news counts at most) for the person ?3 in
// the hunt ?4, the hunt's own pushes by their own index, with the news its row says (`why`: the newest news, of one moment's the first by TOLD_FIRST, his Mark as unread only when no other is told, packed to be
// the greatest), the newest of all, when he last looked, the first look since that newest when he
// looked in the last STAYS (?2), and, for a home unread or read in that time, its row. Every read
// goes by an index: the pushes, the events and his marks from the line on, then each home's
// answers, opens and actions, and those of the homes merged into it. What is news, and what
// reads it, is the person's own in the hunt: the hunt's opportunity pushes while the
// hunt has not answered them, and their own opens, actions, Mark as unread and Mark all read.
// Someone else's answer in place of theirs, or their answer taken back by someone else, is
// news for them alone, always told, and who did it goes with it (`who`). It is read by the overrules'
// own index (overruledOf): the hunt's answers changed and taken back by their own person are not in it.
// When he last looked at a home is worked out once, in `told`, which groups by home: worked out in
// `his`, SQLite wrote it out again in each of its three uses, and read his actions on each home three
// times (29 rows a home overruled, 17 this way). `known` is the news told to him, with what it says of the home
// (ASIDE). MATERIALIZED: without it SQLite folds it into `told` and writes those lookups out again for each use of `what`. It
// costs D1 one row more for each news told to him, and saves the steps: 318k against 427k for 472 homes with news, in a test database.
export const UNREAD = `WITH
line AS MATERIALIZED (
  SELECT MAX(?1,
    COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'looked_at'), 0),
    COALESCE((SELECT MAX(CAST(json_extract(data, '$.through') AS INTEGER)) FROM actions INDEXED BY actions_kind WHERE kind = 'read_all' AND at > ?1 AND person_id = ?3 AND hunt_id = ?4), 0)) AS through
),
news AS (
  SELECT COALESCE(p.merged_into, p.id) AS home, x.at, 'opportunity' AS what, NULL AS old, NULL AS new, NULL AS who, NULL AS property_id, NULL AS listing_key, NULL AS said
    FROM pushes x INDEXED BY pushes_hunt_at JOIN properties p ON p.id = x.key
    WHERE x.kind = 'opportunity' AND x.hunt_id = ?4 AND x.at > (SELECT through FROM line) AND x.click IS NOT NULL
  UNION ALL
  SELECT COALESCE(p.merged_into, p.id), COALESCE(e.ingested_at, e.at), e.kind, e.old, e.new, NULL, e.property_id, e.listing_key, e.at
    FROM events e INDEXED BY events_news JOIN properties p ON p.id = e.property_id
    WHERE e.kind IN ('price', 'status', 'gone', 'relisted') AND COALESCE(e.ingested_at, e.at) > (SELECT through FROM line)
      AND (e.kind <> 'price' OR (CAST(e.new AS REAL) > 0 AND CAST(e.new AS REAL) < CAST(e.old AS REAL)))
  UNION ALL
  SELECT COALESCE(p.merged_into, p.id), a.at, 'unread', NULL, NULL, NULL, NULL, NULL, NULL
    FROM actions a INDEXED BY actions_kind JOIN properties p ON p.id = a.property_id
    WHERE a.kind = 'unread' AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.at > (SELECT through FROM line)
  UNION ALL
  SELECT COALESCE(p.merged_into, p.id), a.at,
    CASE json_extract(a.data, '$.how') WHEN 'answer' THEN 'changed' ELSE 'taken' END, CAST(r.thumb AS TEXT),
    CASE json_extract(a.data, '$.how') WHEN 'answer' THEN (SELECT CAST(n.thumb AS TEXT) FROM reactions n
      WHERE n.hunt_id = ?4 AND n.property_id = a.property_id AND n.at = a.at AND n.person_id = a.person_id ORDER BY n.id DESC LIMIT 1) END, a.person_id, NULL, NULL, NULL
    FROM ${overruledOf('?3', '?4', '(SELECT through FROM line)', 'JOIN properties p ON p.id = a.property_id')}
),
known AS MATERIALIZED (
  SELECT e.home, e.at, e.old, e.new, e.who, CASE WHEN ${ASIDE('e.what', 'e.home', 'e.said')} THEN
      CASE e.what WHEN 'relisted' THEN 'ad_back' WHEN 'gone' THEN 'ad_gone' WHEN 'price' THEN 'ad_price'
        ELSE CASE e.new WHEN 'for_sale' THEN 'ad_for_sale' WHEN 'under_option' THEN 'ad_option' ELSE 'ad_sold' END END
    ELSE e.what END AS what
  FROM news e
  WHERE CASE e.what WHEN 'unread' THEN 1 WHEN 'changed' THEN 1 WHEN 'taken' THEN 1
    WHEN 'opportunity' THEN NOT EXISTS (SELECT 1 FROM reactions r WHERE r.hunt_id = ?4 AND r.property_id = e.home AND r.undone_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM properties m CROSS JOIN reactions r ON r.hunt_id = ?4 AND r.property_id = m.id WHERE m.merged_into = e.home AND r.undone_at IS NULL)
    ELSE (EXISTS (SELECT 1 FROM opens o WHERE o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = e.home AND o.at < e.at)
      OR EXISTS (SELECT 1 FROM actions a WHERE a.property_id = e.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.at < e.at)
      OR EXISTS (SELECT 1 FROM properties m CROSS JOIN opens o ON o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = m.id WHERE m.merged_into = e.home AND o.at < e.at)
      OR EXISTS (SELECT 1 FROM properties m JOIN actions a ON a.property_id = m.id WHERE m.merged_into = e.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.at < e.at)
      ) AND ${STILL_ITS('e.home')}
  END
),
told AS (
  SELECT n.home, MAX(n.at) AS newest,
    MAX(printf('%d%015d%02d|', n.what <> 'unread', n.at, ${TOLD_FIRST('n')}) || json_array(n.what, n.at, n.old, n.new, n.who)) AS why,
    MAX(
      COALESCE((SELECT MAX(o.at) FROM opens o WHERE o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = n.home), 0),
      COALESCE((SELECT MAX(a.at) FROM actions a WHERE a.property_id = n.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.kind <> 'unread'), 0),
      COALESCE((SELECT MAX(o.at) FROM properties m CROSS JOIN opens o ON o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = m.id WHERE m.merged_into = n.home), 0),
      COALESCE((SELECT MAX(a.at) FROM properties m JOIN actions a ON a.property_id = m.id WHERE m.merged_into = n.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.kind <> 'unread'), 0)) AS read_at
  FROM known n
  GROUP BY n.home
),
his AS (
  SELECT t.home, t.newest, t.why, t.read_at FROM told t
), looked AS (
  SELECT h.*, CASE WHEN h.newest <= h.read_at AND h.read_at > ?2 THEN (SELECT MIN(v) FROM (
      SELECT o.at * 2 + (o.screen = 'today') AS v FROM opens o WHERE o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = h.home AND o.at >= h.newest
      UNION ALL SELECT o.at * 2 + (o.screen = 'today') FROM properties m CROSS JOIN opens o ON o.person_id = ?3 AND o.hunt_id = ?4 AND o.property_id = m.id
        WHERE m.merged_into = h.home AND o.at >= h.newest
      UNION ALL SELECT a.at * 2 + (a.screen = '/') FROM actions a WHERE a.property_id = h.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.kind <> 'unread' AND a.at >= h.newest
      UNION ALL SELECT a.at * 2 + (a.screen = '/') FROM properties m JOIN actions a ON a.property_id = m.id
        WHERE m.merged_into = h.home AND a.person_id = ?3 AND a.hunt_id = ?4 AND a.kind <> 'unread' AND a.at >= h.newest)) END AS became
  FROM his h
)
SELECT l.home AS id, l.why, l.newest, l.read_at AS readAt, l.became,
  CASE WHEN l.newest > l.read_at OR l.became >= 2 * ?2 THEN (
    SELECT json_object('postcode', p.postcode, 'street', p.street, 'number', p.number, 'box', p.box, 'price', ${PAY('p')},
      'main_photo', p.main_photo, 'status', p.status, 'user_status', ${stepOf('?4')}, 'type', p.type, 'bedrooms', p.bedrooms,
      'living_m2', p.living_m2, 'epc', (SELECT MIN(x.epc) FROM listings x WHERE x.property_id = p.id),
      'tier', v.tier, 'score', v.score, 'why', v.why, 'verdict_at', v.at, 'fit', v.fit)
    FROM properties p LEFT JOIN verdicts v ON v.property_id = p.id AND v.hunt_id = ?4 AND v.current = 1 WHERE p.id = l.home) END AS card
FROM looked l`;

// When the newest news the person ?2 was told of in the hunt ?3 came, their Mark all read or not
// (?1: how far back news counts at most; settings.looked_at too): the newest opportunity push he has not answered, and the
// newest news on a home he knew, each from the newest down by its index, stopping at the first.
export const NEWEST = `WITH line AS MATERIALIZED (
  SELECT MAX(?1, COALESCE((SELECT CAST(value AS INTEGER) FROM settings WHERE key = 'looked_at'), 0)) AS at
)
SELECT MAX(
  COALESCE((SELECT x.at FROM pushes x INDEXED BY pushes_hunt_at JOIN properties p ON p.id = x.key
    WHERE x.kind = 'opportunity' AND x.hunt_id = ?3 AND x.at > (SELECT at FROM line) AND x.click IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM reactions r WHERE r.hunt_id = ?3 AND r.property_id = COALESCE(p.merged_into, p.id) AND r.undone_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM properties m CROSS JOIN reactions r ON r.hunt_id = ?3 AND r.property_id = m.id WHERE m.merged_into = COALESCE(p.merged_into, p.id) AND r.undone_at IS NULL)
    ORDER BY x.at DESC LIMIT 1), 0),
  COALESCE((SELECT COALESCE(e.ingested_at, e.at) FROM events e INDEXED BY events_news JOIN properties p ON p.id = e.property_id
    WHERE e.kind IN ('price', 'status', 'gone', 'relisted') AND COALESCE(e.ingested_at, e.at) > (SELECT at FROM line)
      AND (e.kind <> 'price' OR (CAST(e.new AS REAL) > 0 AND CAST(e.new AS REAL) < CAST(e.old AS REAL)))
      AND (EXISTS (SELECT 1 FROM opens o WHERE o.person_id = ?2 AND o.hunt_id = ?3 AND o.property_id = COALESCE(p.merged_into, p.id) AND o.at < COALESCE(e.ingested_at, e.at))
        OR EXISTS (SELECT 1 FROM actions a WHERE a.property_id = COALESCE(p.merged_into, p.id) AND a.person_id = ?2 AND a.hunt_id = ?3 AND a.at < COALESCE(e.ingested_at, e.at))
        OR EXISTS (SELECT 1 FROM properties m CROSS JOIN opens o ON o.person_id = ?2 AND o.hunt_id = ?3 AND o.property_id = m.id WHERE m.merged_into = COALESCE(p.merged_into, p.id) AND o.at < COALESCE(e.ingested_at, e.at))
        OR EXISTS (SELECT 1 FROM properties m JOIN actions a ON a.property_id = m.id WHERE m.merged_into = COALESCE(p.merged_into, p.id) AND a.person_id = ?2 AND a.hunt_id = ?3 AND a.at < COALESCE(e.ingested_at, e.at)))
      AND ${STILL_ITS('COALESCE(p.merged_into, p.id)')}
    ORDER BY COALESCE(e.ingested_at, e.at) DESC LIMIT 1), 0),
  COALESCE((SELECT a.at FROM ${overruledOf('?2', '?3', '(SELECT at FROM line)')} ORDER BY a.at DESC LIMIT 1), 0)) AS latest`;

/** Whether he has not read it. */
export const isUnread = (u: Pick<Unread, 'newest' | 'readAt'>): boolean => u.newest > u.readAt;

/** NEWEST, asked for the hunt `here`: its row says when the newest news the person was told of there came
 *  (latestOf). The statement's own promise, so what follows it is asked in the same moment (lib/db.ts). */
const newestAsked = (env: Env, here: Here, now: number) =>
  env.DB.prepare(NEWEST).bind(Math.floor((now - NEWS_BACK) / DAY) * DAY, here.person, here.hunt).first<{ latest: number }>();
const latestOf = (row: { latest: number } | null): number | null => (row?.latest ? Number(row.latest) : null);

/** What the person has read in the hunt (`here`), worked out now: UNREAD, and with `latest`, NEWEST, asked
 *  together. Without it, the marks have no `latest`: another hunt's than the page's. */
async function unreadNow(env: Env, here: Here, now: number, latest = true): Promise<Marks> {
  const back = Math.floor((now - NEWS_BACK) / DAY) * DAY;
  const [res, newest] = await Promise.all([
    env.DB.prepare(UNREAD).bind(back, now - STAYS, here.person, here.hunt)
      .all<{ id: string; why: string; newest: number; readAt: number; became: number | null; card: string | null }>(),
    latest ? newestAsked(env, here, now) : undefined,
  ]);
  const rows: Unread[] = [];
  for (const { why, card, ...r } of res.results) {
    if (card === null) continue;     // read, and not in the last STAYS
    const [what, whatAt, old, nu, by] = JSON.parse(why.slice(why.indexOf('|') + 1)) as [string, number, string | null, string | null, string | null];
    rows.push({ ...r, what, at: whatAt, old, new: nu, by: by ?? null, card: { id: r.id, ...(JSON.parse(card) as Omit<Card, 'id'>) } });
  }
  rows.sort((a, b) => b.newest - a.newest || (a.id < b.id ? -1 : 1));
  return newest === undefined ? { rows } : { rows, latest: latestOf(newest) };
}

/** The marks after he looked at `id` at `at` (opened it, or anything but Mark as unread): read,
 *  and when it was unread, read by this look, on Today or not. */
function lookedAt(m: Marks, id: string, at: number, onToday: boolean): Marks {
  return { ...m, rows: m.rows.map((u) => (u.id !== id ? u
    : { ...u, readAt: Math.max(u.readAt, at), became: isUnread(u) ? at * 2 + (onToday ? 1 : 0) : u.became })) };
}

/** A person's open of a home, or of each of the homes at an address (pages/address.ts), and the hunt
 *  of the page it was opened on (`page`: the panel's), the one hunt where that look is "on Today". */
export interface Opened { id: string | string[]; on: OpenedOn; page: string }

/** Whether two reads of a reader's counters differ only in the reader's own (lib/cache.ts counters). */
const onlyTheirs = (a: Kept, b: Kept): boolean =>
  Number(a.d) === Number(b.d) && Number(a.a) === Number(b.a) && Number(a.n) === Number(b.n) && Number(a.p) === Number(b.p);

/** What the person has read in each hunt of `hunts`, kept once per change (lib/cache.ts) for each person
 *  in each hunt, on their own counter there, the hunt's pushes and answers, and the news; with
 *  `open`, their open of that home, or of each of those homes, stored in every one of those hunts:
 *  opening a home reads it in every hunt of theirs, for them alone. In three calls at most,
 *  each the page's own (lib/db.ts: asked in one moment, they go together, in this order):
 *  1. every hunt's kept marks, the open, and every hunt's counters after it;
 *  2. for each hunt whose kept marks moved by just the rows of the open (one a home: the rows are
 *     counted here, not from D1's `changes`, which counts the counters' own moves too), the look
 *     applied (lookedAt; "on Today" only in `open.page`'s hunt) and kept again; with UNREAD and NEWEST
 *     for each hunt whose marks were not kept, or whose counters moved by more than that;
 *  3. those kept, under the counters the first call read: at worst worked out once more.
 *  A hunt whose kept marks moved by none of the open's rows (no such home) is read as kept. When the
 *  newest news came (NEWEST, which Today's "All read" draws) is worked out with the UNREAD of the page's
 *  hunt (`page`) alone: another hunt's marks are kept without it. On Today (`today`), its hunt's marks,
 *  kept without it by another hunt's page, have it worked out on its own in the second call, and are kept
 *  with it again. */
async function readMarks(env: Env, person: string, hunts: string[], now: number, open: Opened | undefined, page: string, today = false): Promise<Map<string, Marks>> {
  const db = env.DB;
  const build = buildOf(env);
  const ids = open && hunts.length ? [...new Set(typeof open.id === 'string' ? [open.id] : open.id)] : [];
  const [got, , after] = await Promise.all([
    Promise.all(hunts.map((hunt) => keptRead(db, marksKey(hunt, person), 'unread', build).first<Kept>())),
    // The screen it was opened on, in the panel's hunt; 'page' in the others, so a home opened from one hunt's
    // Today never sits greyed as read there in another's.
    ids.length ? db.prepare(`INSERT INTO opens (at, property_id, screen, person_id, hunt_id)
        SELECT ?1, p.id, CASE WHEN h.value = ?6 THEN ?3 ELSE 'page' END, ?4, h.value FROM json_each(?2) j JOIN properties p ON p.id = j.value CROSS JOIN json_each(?5) h`)
      .bind(now, JSON.stringify(ids), open!.on, person, JSON.stringify(hunts), open!.page).run() : null,
    Promise.all(ids.length ? hunts.map((hunt) => counters(db, hunt, person).first<Kept>()) : []),
  ]);
  const out = new Map<string, Marks>();
  const anew: Array<{ hunt: string; at: Kept | null }> = [];
  const kept: Array<Promise<void>> = [];
  let late: { at: Kept; marks: Marks } | null = null;   // Today's hunt's, kept by another hunt's page without when its newest came
  hunts.forEach((hunt, i) => {
    const was = got[i] ?? null;
    const is = ids.length ? after[i] ?? null : was;
    if (was?.value == null || is === null || !onlyTheirs(was, is)) { anew.push({ hunt, at: is ?? was }); return; }
    const marks = JSON.parse(was.value) as Marks;
    const by = Number(is.r) - Number(was.r);
    if (by !== 0 && by !== ids.length) { anew.push({ hunt, at: is }); return; }
    const looked = by === 0 ? marks : ids.reduce((m, id) => lookedAt(m, id, now, open!.on === 'today' && hunt === open!.page), marks);
    out.set(hunt, looked);
    if (today && hunt === page && looked.latest === undefined) late = { at: is, marks: looked };
    else if (by !== 0) kept.push(keep(db, marksKey(hunt, person), versionOf('unread', is, build), looked, now));
  });
  const lacking = late as { at: Kept; marks: Marks } | null;
  const [, worked, newest] = await Promise.all([Promise.all(kept), Promise.all(anew.map(({ hunt }) => unreadNow(env, { person, hunt }, now, hunt === page))),
    lacking ? newestAsked(env, { person, hunt: page }, now) : null]);
  await Promise.all([...anew.map(({ hunt, at }, i) => {
    out.set(hunt, worked[i]!);
    return at ? keep(db, marksKey(hunt, person), versionOf('unread', at, build), worked[i], now) : null;
  }), lacking ? (() => {
    const marks = { ...lacking.marks, latest: latestOf(newest ?? null) };
    out.set(page, marks);
    return keep(db, marksKey(page, person), versionOf('unread', lacking.at, build), marks, now);
  })() : null]);
  return new Map(hunts.map((hunt) => [hunt, out.get(hunt)!]));
}

/** What the person (`who`) has read in each of their hunts (marksOf), by hunt, in the order of their
 *  hunts: Today's badge, the rail's, the switch's count and the strip's news each take theirs from it,
 *  so nothing reads a hunt's marks twice in a request. With `open`, their open of that home stored in
 *  every hunt of theirs, and applied to each. When the newest news came is worked out for the page's hunt
 *  alone (`open.page`, else pageHunt); `today`: the page is that hunt's Today, which draws it. */
export function huntsMarks(env: Env, who: Who, now: number, open?: Opened, today = false): Promise<Map<string, Marks>> {
  return readMarks(env, who.person.id, who.hunts.map((m) => m.hunt), now, open, open?.page ?? pageHunt(who), today);
}

/** What the person has read in the one hunt `here` (readMarks), with their open stored in that hunt
 *  alone: a page that reads no other hunt's (a part of a list, a mark's answer). */
export async function unreadMarks(env: Env, here: Here, now: number, open?: { id: string | string[]; on: OpenedOn }): Promise<Marks> {
  return (await readMarks(env, here.person, [here.hunt], now, open && { ...open, page: here.hunt }, here.hunt)).get(here.hunt)!;
}

/** How many homes he has not read in a hunt, at `now`: its Today's badge. */
export const unreadCount = (m: Marks, now: number): number => unreadOf(m, now).length;

/** The homes he has not read, at `now`: newest news first. */
export function unreadOf(m: Marks, now: number): Unread[] {
  const back = Math.floor((now - NEWS_BACK) / DAY) * DAY;
  return m.rows.filter((u) => isUnread(u) && u.newest > back);
}

/** The homes Today keeps in its Unread at `now`, read there in the last STAYS: in their place,
 *  without the dot. */
export function keptOnToday(m: Marks, now: number): Unread[] {
  return m.rows.filter((u) => !isUnread(u) && u.became !== null && u.became % 2 === 1 && Math.floor(u.became / 2) > now - STAYS);
}

/** How long the shortlist says what left it. */
const TRACE = 7 * DAY;

// The homes the hunt ?1 took off its shortlist since ?2: each home's newest change of step from
// Watching, Visiting or Offer made to none of them, who made it and when, the newest first; none that
// is back on the shortlist now. By the status changes' own index, whose
// terms it repeats. The street is the home's, a home merged away being the home it became.
export const TAKEN_OFF = `SELECT t.home AS id, t.who, MAX(t.at) AS at, h.street, h.number, h.box, h.postcode
  FROM (SELECT COALESCE(p.merged_into, p.id) AS home, a.person_id AS who, a.at
        FROM actions a INDEXED BY actions_status JOIN properties p ON p.id = a.property_id
        WHERE a.kind = 'status' AND a.hunt_id = ?1 AND a.at > ?2
          AND json_extract(a.data, '$.from') IN ('watching', 'visiting', 'offer')
          AND COALESCE(json_extract(a.data, '$.to'), '') NOT IN ('watching', 'visiting', 'offer')) t
  JOIN properties h ON h.id = t.home
  WHERE NOT EXISTS (SELECT 1 FROM steps s WHERE s.hunt_id = ?1 AND s.property_id = t.home AND s.step IN ('watching', 'visiting', 'offer'))
  GROUP BY t.home ORDER BY at DESC, t.home LIMIT 200`;

/** The homes someone else took off the hunt's shortlist in the last week, for the person `here`: the
 *  newest first, ten at most, each with who did it and its street. Kept for the hunt (lib/cache.ts):
 *  every change of step is written with the step, which moves the hunt's answers, so what is kept
 *  never misses one; the person and the week are applied when read, so a view costs the kept read alone. */
export async function takenOff(env: Env, here: Here, now: number): Promise<Array<{ id: string; by: string; street: string }>> {
  const kept = await once(env, ofHunt(here.hunt, 'taken-off'), 'answers', async () => {
    const res = await env.DB.prepare(TAKEN_OFF).bind(here.hunt, now - TRACE)
      .all<{ id: string; who: string; at: number; street: string | null; number: string | null; box: string | null; postcode: string | null }>();
    return res.results.map((r) => ({ id: r.id, by: r.who, at: r.at, street: streetLine(r) || place(r.postcode) || 'Address unknown' }));
  }, now);
  return kept.filter((r) => r.by !== here.person && r.at > now - TRACE).slice(0, 10).map(({ id, by, street }) => ({ id, by, street }));
}

/** The person's Mark as read or Mark as unread on a home, in the hunt (`here`): theirs alone.
 *  False when the home was merged away meanwhile: nothing is written. */
export async function markHome(env: Env, here: Here, id: string, to: 'read' | 'unread', at: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  return applied(env.DB, [
    onHome(env.DB, id),
    ...tapped(env.DB, opts.tap, at),
    act(env.DB, { at, kind: to, property: id, data: {}, screen, hunt: here.hunt, person: here.person }),
  ]);
}

/** The person's Mark all read in the hunt (`here`): everything stored up to `through`, the moment
 *  the page they tapped it on was drawn. News that came after it stays unread; so does everything
 *  in their other hunts, and everyone else's. */
export async function markAllRead(env: Env, here: Here, through: number, at: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  return applied(env.DB, [
    ...tapped(env.DB, opts.tap, at),
    act(env.DB, { at, kind: 'read_all', data: { through }, screen, hunt: here.hunt, person: here.person }),
  ]);
}


export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).bind(key, value).run();
}

export interface PropertyView {
  property: Json;
  /** Its ads; `said`: what each one's words say of a place for a car (lib/parking.ts). */
  listings: Array<{ key: string; source: string; url: string; price: number | null; gone: number; first_seen: number; data: Json; said: Said }>;
  verdict: Json | null;
  /** What the home's judge was told to count on where its ads contradict themselves or each other (lib/counted.ts); null where nothing was. */
  counted: Counted | null;
  events: EventRow[];
  reactions: Array<{ at: number; thumb: number; because: string | null; reason?: string | null }>;
  /** Every note the hunt wrote on it, newest first, with its writer; `removed_at` on one its writer
   *  removed, which the panel no longer lists. */
  notes: Array<{ at: number; body: string; removed_at: number | null; person_id: string }>;
}

/** A home as the hunt `hunt` sees it: the home and its ads and history, shared, with the hunt's own
 *  verdict, answers, notes and step. An ad still for sale comes before one that is gone, and so speaks first
 *  wherever one ad speaks for the home. The step stands where the home's own column was read. */
export async function propertyView(env: Env, hunt: string, id: string): Promise<PropertyView | null> {
  const db = env.DB;
  const property = await db.prepare(`SELECT * FROM properties WHERE id = ?`).bind(id).first<Json>();
  if (!property) return null;
  const [listings, verdict, events, reactions, notes, step] = await Promise.all([
    db.prepare(`SELECT l.key, l.source, l.url, l.price, l.status, l.gone, l.data, l.first_seen, ${SAID_OF_PARKING('l', 'a')} AS said
                FROM listings l LEFT JOIN ad_parking a ON a.key = l.key WHERE l.property_id = ? ORDER BY l.gone, l.first_seen, l.key`).bind(id).all<Json>(),
    db.prepare(`SELECT v.*, ${COUNTED('v')} AS counted FROM verdicts v WHERE v.hunt_id = ? AND v.property_id = ? AND v.current = 1`).bind(hunt, id).first<Json>(),
    db.prepare(`SELECT e.property_id, e.listing_key, e.at, e.kind, e.old, e.new, CASE e.kind WHEN 'new' THEN ${PARTED} END AS parted
                FROM events e WHERE e.property_id = ? ORDER BY e.at DESC, e.id DESC`).bind(id).all<EventRow>(),
    db.prepare(`SELECT at, thumb, because, reason FROM reactions WHERE property_id = ? AND hunt_id = ? AND undone_at IS NULL ORDER BY at DESC, id DESC`).bind(id, hunt).all<{ at: number; thumb: number; because: string | null; reason: string | null }>(),
    db.prepare(`SELECT at, body, removed_at, person_id FROM notes WHERE property_id = ? AND hunt_id = ? ORDER BY at DESC, id DESC`).bind(id, hunt).all<{ at: number; body: string; removed_at: number | null; person_id: string }>(),
    db.prepare(`SELECT step, at FROM steps WHERE hunt_id = ? AND property_id = ?`).bind(hunt, id).first<{ step: string; at: number }>(),
  ]);
  return {
    property: { ...property, user_status: step?.step ?? null, user_status_at: step?.at ?? null },
    listings: listings.results.map((l) => ({
      key: String(l.key), source: String(l.source), url: String(l.url), price: num(l.price), gone: Number(l.gone), first_seen: Number(l.first_seen),
      data: parseObject(l.data), said: saidOf(l.said),
    })),
    verdict: verdict && !isRideNo(verdict) ? verdict : null,   // the ride rule's No is no judge's
    counted: countedOf(verdict?.counted),
    events: told(events.results, listings.results as unknown as Ad[]),
    reactions: reactions.results,
    notes: notes.results,
  };
}

/** All that is kept of how a home was worked out, for its trail (pages/trail.ts), as the hunt `hunt` sees it: its ads, what changed, the homes that
 *  became it, every verdict with those given on them, what the judge of the current one read, the trace of its photos' readers, the push and the
 *  answers that count. Its sun is lib/sun.ts sunOf's. */
export interface TrailRows { property: Json; listings: Json[]; events: EventRow[]; joins: Json[]; verdicts: Json[]; input: Json | null; read: Json | null; push: Json | null; answers: Json[] }
export async function trailRows(env: Env, hunt: string, id: string): Promise<TrailRows | null> {
  const db = env.DB, one = `(SELECT ?1 UNION SELECT id FROM properties WHERE merged_into = ?1)`;
  const [property, listings, events, joins, verdicts, input, read, push, answers] = (await db.batch<Json>([
    db.prepare(`SELECT * FROM properties WHERE id = ?1`).bind(id),
    db.prepare(`SELECT key, source, url, price, gone, first_seen, last_seen, data FROM listings WHERE property_id = ?1 ORDER BY gone, first_seen, key`).bind(id),
    db.prepare(`SELECT property_id, listing_key, at, kind, old, new FROM events WHERE property_id = ?1 ORDER BY at`).bind(id),
    db.prepare(`SELECT j.at, j.who, j.rule, j.absorbed, j.listings FROM joins j WHERE j.kept = ?1 AND j.kind = 'join' AND ${HOLDS('j')} ORDER BY j.at, j.id`).bind(id),
    db.prepare(`SELECT id, property_id, at, stage, tier, score, why, tradeoffs, unknowns, red_flags, energy, input_hash, judge_version, models, raw, fit, current
                FROM verdicts WHERE property_id IN ${one} AND +hunt_id = ?2 ORDER BY at, stage_rank`).bind(id, hunt),
    db.prepare(`SELECT i.hash, i.json, i.at FROM verdicts v JOIN inputs i ON i.hash = v.input_hash WHERE v.property_id = ?1 AND +v.hunt_id = ?2 AND v.current = 1`).bind(id, hunt),
    db.prepare(`SELECT read_at, why, error, trace FROM home_reads WHERE property_id = ?1`).bind(id),
    db.prepare(`SELECT at, sent_at, title, message, held_below, line FROM pushes WHERE hunt_id = ?2 AND kind = 'opportunity' AND key IN ${one} ORDER BY sent_at IS NULL, at DESC LIMIT 1`).bind(id, hunt),
    db.prepare(`SELECT at, thumb, because, reason, person_id FROM reactions WHERE property_id = ?1 AND hunt_id = ?2 AND undone_at IS NULL ORDER BY at DESC, id DESC`).bind(id, hunt),
  ])).map((r) => r.results);
  return property?.[0] ? { property: property[0], listings: listings!, events: events as unknown as EventRow[], joins: joins!, verdicts: verdicts!.filter((v) => !isRideNo(v)), input: input![0] ?? null, read: read![0] ?? null, push: push![0] ?? null, answers: answers! } : null;
}

export function parseObject(raw: unknown): Json {
  try {
    const v = JSON.parse(String(raw));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
  } catch {
    return {};
  }
}

/** What a verdict's input read of the hunt's places, as stored ([{"id","km"}]); null when it says none. */
function placesOf(raw: unknown): Json[] | null {
  try {
    const v = JSON.parse(String(raw));
    return Array.isArray(v) ? v.filter((p) => p && typeof p === 'object') : null;
  } catch {
    return null;
  }
}

export function parseList(raw: unknown): string[] {
  try {
    const v = JSON.parse(String(raw));
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

export async function propertyExists(env: Env, id: string): Promise<boolean> {
  return (await env.DB.prepare(`SELECT 1 AS x FROM properties WHERE id = ?`).bind(id).first()) !== null;
}

// ---------------------------------------------------------------- his clicks

/** The version of the questions and options the site puts to him. Every action carries it, so a
 *  later reader knows what he was choosing between. Raise it when a list below changes. */
export const ASKED = 2;   // 2: marks per side of a home, good or bad, in place of one reason an answer
/** The one-tap reasons, by the answer they explain. Fixed lists, so the run can count them;
 *  what he types himself goes in `because`. */
export const REASONS_NO = ['too_small', 'no_garage', 'location', 'price', 'energy', 'condition', 'other'];
export const REASONS_YES = ['location', 'garden', 'space', 'light', 'price', 'energy', 'other'];
export const REASONS = [...new Set([...REASONS_NO, ...REASONS_YES])];
const reasonsFor = (thumb: number) => (thumb === 1 ? REASONS_YES : REASONS_NO);
/** The sides of a home he can mark good or bad: the judge's seven dimensions of fit, and parking. */
export const MARKS = [...FIT, 'parking'];
// Why a status changed: he picked it, or it followed from an answer (a yes puts it on his list; a no in place of a yes
// takes it off), or from taking an answer back.
const CAUSES = ['chosen', 'worth_a_visit', 'not_for_me', 'undo'];

/** His answer to a suggestion: taken as it is, turned down, or taken into his editor and saved as his own words. */
export const DECISIONS = ['accepted', 'rejected', 'edited'];

type ActionKind = 'react' | 'undo' | 'reason' | 'status' | 'note' | 'unnote' | 'decide' | 'calibrated' | 'mark' | 'prefer' | 'scope' | 'same'
  | 'read' | 'unread' | 'read_all';
/** An action of the log, by the person `person` in the hunt `hunt`: every write names both (a
 *  column's default is for the rows from before the hunts). */
interface Action extends Here { at: number; kind: ActionKind; property?: string | null; verdict?: string | null; data: Json; screen?: string | null }

const isText = (max: number) => (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= max;
const orNull = (ok: (v: unknown) => boolean) => (v: unknown) => v === null || ok(v);
const among = (values: unknown[]) => (v: unknown) => values.includes(v);
const isCount = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
/** The ads of the two sides of a pair, as listing keys: `{"a": [...], "b": [...]}`. */
const isKeys = (v: unknown) => Array.isArray(v) && v.length <= 60 && v.every((k) => typeof k === 'string' && k.length > 0 && k.length <= 100);
const isSides = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join() === 'a,b' && isKeys((v as Json).a) && isKeys((v as Json).b);
/** What an answer given on an address's screen of Same home? (building.ts) showed him: the address
 *  (`key`, its building key), the save it was part of (`save`: one id for every click of one Save),
 *  the ads of each column in the order shown (`cols`), and what he left between each two (`seams`:
 *  e one flat, n two flats, f kept apart before he came, - nothing said). Only on those clicks. */
const isBuildingTrace = (v: unknown) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join() !== 'cols,key,save,seams') return false;
  const t = v as Json;
  return isText(120)(t.key) && typeof t.save === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(t.save) && Array.isArray(t.cols) && t.cols.length >= 2
    && t.cols.length <= 16 && t.cols.every((c) => isKeys(c) && (c as unknown[]).length > 0) && typeof t.seams === 'string'
    && new RegExp(`^[enf-]{${t.cols.length - 1}}$`).test(t.seams);
};

/** What each kind of action holds: exactly these fields, each of this form. Nothing is written
 *  to the log that does not fit. */
const SHAPES: Record<ActionKind, Record<string, (v: unknown) => boolean>> = {
  react: { thumb: among([1, -1]), because: orNull(isText(500)), reason: orNull(among(REASONS)) },
  // How it was taken back (undoReaction): an Undo, the answer tapped again, or the other answer in its
  // place; when an Undo put back the answer it had replaced, that answer's time; and someone else's
  // answer given back by the Undo beside its take-back (`give-back`, giveBack). `over`: whose answer it
  // took back or replaced, when it was someone else's; the run reads neither.
  undo: { reaction_at: isCount, how: among(['undo', 'take-back', 'answer', 'give-back']), restores: orNull(isCount),
    over: (v) => v === undefined || (typeof v === 'string' && ID.test(v)) },
  reason: { reason: among(REASONS), reaction_at: isCount },
  status: { from: orNull(among(USER_STATUS)), to: orNull(among(USER_STATUS)), cause: among(CAUSES) },
  note: { body: isText(2000) },
  unnote: { note_at: isCount },                                  // he removed his own note, named by its time
  decide: { proposal_id: (v) => typeof v === 'string' && ID.test(v), decision: among(DECISIONS) },
  calibrated: { reacted: isCount },
  mark: { category: among(MARKS), value: among([1, -1, 0]) },   // 0: he took the mark back
  prefer: { version: isCount },                                  // he wrote, or accepted, this version of his preferences
  scope: { version: isCount },                                   // and of what the watcher looks for
  // Same home? His answer to a pair (same.ts): the pair, its two homes, what he said, the ads of
  // each side as he was shown them, what the run had counted when he said it, the click an undo
  // takes back, the ad he took out, and for "not sure" the fingerprint of what he was shown.
  same: { pair: isCount, a: (v) => typeof v === 'string' && ID.test(v), b: (v) => typeof v === 'string' && ID.test(v),
    answer: among(['same', 'different', 'later', 'undo', 'separate']), evidence: (v) => v === null || (typeof v === 'object' && !Array.isArray(v)),
    undoes: orNull(isCount), listing: orNull(isText(100)), ads: isSides, facts: orNull(isText(64)),
    building: (v) => v === undefined || isBuildingTrace(v) },
  // What he has read: Mark as read and Mark as unread on a home, and Mark all
  // read, up to the moment its page was drawn (store.ts unreadMarks).
  read: {},
  unread: {},
  read_all: { through: isCount },
};

export function checked(kind: ActionKind, data: Json): Json {
  const shape = SHAPES[kind];
  const extra = Object.keys(data).find((k) => !(k in shape));
  if (extra) throw new Refused(400, `${kind}: "${extra}" is not part of it`);
  for (const [field, ok] of Object.entries(shape)) {
    if (!ok(data[field])) throw new Refused(400, `${kind}: "${field}" may not be ${JSON.stringify(data[field])}`);
  }
  return data;
}

/** A named verdict's home is the home written to, or one merged into it: two `?`, both that home. */
const ON_HOME = `(property_id = ? OR EXISTS (SELECT 1 FROM properties x WHERE x.id = verdicts.property_id AND x.merged_into = ?))`;

/** One click of his, as a statement for the log. It goes in the same batch as the change it
 *  made, so the log and the present cannot disagree. Without `verdict` it records the verdict
 *  current at that moment. `onlyIf` (SQL) lets a click that turned out to change nothing, a
 *  second tap on Undo, leave no row. */
function act(db: D1Database, a: Action, onlyIf = '1', args: unknown[] = []): D1PreparedStatement {
  // The verdict in front of whoever acted: their hunt's current one, unless the action names one of
  // the hunt's own on the home, or on a home merged into it, whose page the tap was on (property.ts
  // postProperty). A verdict id is sent with the tap, and can be guessed: home:run:stage.
  return db.prepare(
    `INSERT INTO actions (at, kind, property_id, verdict_id, data, asked, screen, hunt_id, person_id)
     SELECT ?, ?, ?, COALESCE((SELECT id FROM verdicts WHERE id = ? AND hunt_id = ? AND ${ON_HOME}),
                              (SELECT id FROM verdicts WHERE hunt_id = ? AND property_id = ? AND current = 1)), ?, ?, ?, ?, ? WHERE ${onlyIf}`,
  ).bind(a.at, a.kind, a.property ?? null, a.verdict ?? null, a.hunt, a.property ?? null, a.property ?? null, a.hunt, a.property ?? null,
    JSON.stringify(checked(a.kind, a.data)), ASKED, a.screen ?? null, a.hunt, a.person, ...args);
}

/** A tap's id, written in the same batch as the click it made. Taken already, the whole batch
 *  fails and nothing of it is written: a tap sent twice is kept once (taps).
 *  A tap that sets something says on which home and what (`sets`: answer, step, mark:<side>), so
 *  that only his next tap on that very thing can name it. */
export function tapped(db: D1Database, tap: string | null | undefined, at: number, home: string | null = null, sets: string | null = null): D1PreparedStatement[] {
  return tap ? [db.prepare(`INSERT INTO taps (id, at, property_id, sets) VALUES (?, ?, ?, ?)`).bind(tap, at, home, sets)] : [];
}

/** First in every batch that stores a tap on a home: it fails the batch, with everything in it,
 *  when the matcher has merged that home into another since the request looked (stood_guard). So
 *  nothing of his lands on an id nobody sees any more; his page's post then follows the merge. */
export function onHome(db: D1Database, id: string): D1PreparedStatement {
  return db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL FROM properties WHERE id = ? AND merged_into IS NOT NULL`).bind(id);
}

/** A hunt's step on a home, for a tap's batch: set to `to` by `here.person`, or taken away (null),
 *  which keeps the row and its time (what a stale tap is held to, STANDS). `onlyIf` (SQL,
 *  with `args`) writes it only while that holds, as act() does. */
function stepStatement(db: D1Database, here: Here, id: string, to: string | null, at: number, onlyIf = '1', args: unknown[] = []): D1PreparedStatement {
  return db.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) SELECT ?, ?, ?, ?, ? WHERE ${onlyIf}
                     ON CONFLICT(hunt_id, property_id) DO UPDATE SET step = excluded.step, person_id = excluded.person_id, at = excluded.at`)
    .bind(here.hunt, id, to, here.person, at, ...args);
}

/** Whether a tap with this id has already landed. */
export async function tapSeen(env: Env, tap: string): Promise<boolean> {
  return (await env.DB.prepare(`SELECT 1 AS x FROM taps WHERE id = ?`).bind(tap).first()) !== null;
}

/** What a click may carry besides itself: the id of the tap that made it. */
export interface Tap { tap?: string | null }

/** What a tap that sets something names: what stood for that thing when he made it. `at` is
 *  the site's own time of the answer, mark or step his panel showed (null: he had never set
 *  it); `tap` is his own tap before this one on the same thing, when that one had not been
 *  answered yet. The tap is applied only if that is still what stands. No device clock is read. */
export type Named = { at: number | null } | { tap: string };
export interface Names { named?: Named }

/** What stands for each thing a tap can set, as SQL: the site's time of his last change to it,
 *  NULL when he never set it. For a mark that stands it is the mark's own time; taken back, the
 *  time he took it back, so "nothing" after he said something is not the "nothing" from before.
 *  For the answer it is the later of the answer that stands and the last one taken back: the
 *  answer's own time, the time he took it back, or, when his Undo put an older answer back, the
 *  time of that Undo, so a tap named before it (one that sat unsent in another tab) is not
 *  applied over it. A step hangs on the yes it was tapped under, so what stands for the
 *  step is the later of its own time and the answer's: when the answer changes, a step tapped on
 *  a page that showed the old one no longer names what stands. ?1 is the home; for a mark, ?2 is
 *  the side; each is of one hunt, `h`, the placeholder it is given (a step is a hunt's, not the home's). */
// An answer someone else took back and the Undo beside that gave back (giveBack) stands again at
// its own older time: when it came back (`restored_at`) is a change to the answer too.
const answerStands = (h: string) => `NULLIF(MAX(COALESCE((SELECT MAX(at) FROM reactions WHERE property_id = ?1 AND hunt_id = ${h} AND undone_at IS NULL), 0),
                           COALESCE((SELECT MAX(undone_at) FROM reactions WHERE property_id = ?1 AND hunt_id = ${h}), 0),
                           COALESCE((SELECT MAX(restored_at) FROM reactions WHERE property_id = ?1 AND hunt_id = ${h}), 0)), 0)`;
const STANDS = {
  answer: answerStands,
  step: (h: string) => `NULLIF(MAX(COALESCE((SELECT at FROM steps WHERE hunt_id = ${h} AND property_id = ?1), 0), COALESCE(${answerStands(h)}, 0)), 0)`,
  mark: (h: string) => `COALESCE((SELECT at FROM marks WHERE property_id = ?1 AND category = ?2 AND hunt_id = ${h}),
                  (SELECT MAX(at) FROM actions WHERE kind = 'mark' AND json_extract(data, '$.category') = ?2 AND property_id = ?1 AND hunt_id = ${h}))`,
};
// Each is of the home itself. What he did on an ad since joined to it stays under that ad's id, in its
// History: it is not what stands here, and a join changes nothing that does.

/** Whether what a tap names still stands. Null when it does not: the tap is not applied.
 *  Otherwise the statement that goes first in the tap's own batch and fails it, with everything
 *  in it, if that changed between this look and the write (stood_guard): the
 *  rule is held by the write, not by how two requests happen to fall.
 *  A tap named by its id stands for the state it left: it must have been kept, and nothing may
 *  have changed since it landed. It must be his tap on this very thing (`sets`) on this home, or
 *  on a home that has since become it; a post that names any other tap is refused. One on a home
 *  since joined to this one is not refused, and not applied: what it set stays on that ad. */
async function stillStands(env: Env, sql: string, args: [string, ...unknown[]], by: Named | undefined, sets: string): Promise<D1PreparedStatement[] | null> {
  if (!by) return [];
  const db = env.DB;
  const last = `?${args.length + 1}`;
  const [now, tap] = await Promise.all([
    db.prepare(`SELECT ${sql} AS at`).bind(...args).first<{ at: number | null }>(),
    'tap' in by ? db.prepare(`SELECT at, sets, property_id = ?2 AS own, property_id IN (SELECT id FROM properties WHERE merged_into = ?2) AS joined
                              FROM taps WHERE id = ?1`).bind(by.tap, args[0]).first<{ at: number; sets: string | null; own: number | null; joined: number | null }>() : null,
  ]);
  const at = now?.at ?? null;
  if ('tap' in by) {
    if (!tap) return null;
    if (!(tap.own || tap.joined) || tap.sets !== sets) throw new Refused(400, 'after: the tap it names was not a tap on this, on this home');
    if (!tap.own) return null;      // on an ad since joined to this home: what it set stays there, and names nothing here
    if (at !== null && at > tap.at) return null;
    return [db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE (${sql}) > ${last}`).bind(...args, tap.at)];
  }
  if (at !== by.at) return null;
  return [db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE (${sql}) IS NOT ${last}`).bind(...args, by.at)];
}

/** Write a tap's batch. False when its guard failed it: what it names changed at the last
 *  moment, and nothing of it was written. */
async function applied(db: D1Database, statements: D1PreparedStatement[]): Promise<boolean> {
  try {
    if (statements.length) await db.batch(statements);
    return true;
  } catch (err) {
    if (!String(err).includes('stood_guard')) throw err;
    return false;
  }
}

/** What stands on a home, for its panel to draw into each form: his marks, and for each thing a
 *  tap can set there, the time STANDS gives. */
export interface Stood { answer: number | null; step: number | null; marks: Record<string, number | null> }

export async function stoodOf(env: Env, hunt: string, id: string): Promise<{ marks: Record<string, number>; stood: Stood }> {
  const db = env.DB;
  const [rows, backs, answer, step] = await Promise.all([
    db.prepare(`SELECT category, value, at FROM marks WHERE property_id = ? AND hunt_id = ? ORDER BY category`).bind(id, hunt).all<{ category: string; value: number; at: number }>(),
    db.prepare(`SELECT json_extract(data, '$.category') AS category, MAX(at) AS at FROM actions WHERE kind = 'mark'
                  AND property_id = ? AND hunt_id = ? GROUP BY 1`).bind(id, hunt).all<{ category: string; at: number }>(),
    db.prepare(`SELECT ${STANDS.answer('?2')} AS at`).bind(id, hunt).first<{ at: number | null }>(),
    db.prepare(`SELECT ${STANDS.step('?2')} AS at`).bind(id, hunt).first<{ at: number | null }>(),
  ]);
  const marks: Record<string, number | null> = {};
  for (const r of backs.results) marks[r.category] = r.at;
  for (const r of rows.results) marks[r.category] = r.at;      // a mark that stands is named by its own time
  return { marks: Object.fromEntries(rows.results.map((r) => [r.category, r.value])), stood: { answer: answer?.at ?? null, step: step?.at ?? null, marks } };
}

/** His answer to a home. With `shortlist`, a "Worth a visit" also makes it a home he is
 *  watching, unless he already said where he is with it; "Passed" is not where he is with it
 *  any more, since he just said the opposite. An answer in place of the other one takes that
 *  one back in the same write (an `undo` row), so a home has one answer at most; a "Not for
 *  me" in place of a yes takes the home off his list (`passed`, cause `not_for_me`). One
 *  batch: the answer and what it changed land together. */
export async function addReaction(
  env: Env, here: Here, id: string, thumb: 1 | -1, because: string | null, verdictId: string | null, at: number,
  reason: string | null = null, screen: string | null = null, opts: Tap & Names & { shortlist?: boolean } = {},
): Promise<boolean> {
  if (reason !== null && !reasonsFor(thumb).includes(reason)) {
    throw new Refused(400, `reason: ${JSON.stringify(reason)} does not explain a ${thumb === 1 ? 'yes' : 'no'}; it is one of ${reasonsFor(thumb).join(', ')}`);
  }
  const db = env.DB;
  const [guard, prior, was] = await Promise.all([
    stillStands(env, STANDS.answer('?2'), [id, here.hunt], opts.named, 'answer'),
    opts.shortlist ? latestReaction(env, here.hunt, id) : Promise.resolve(null),
    stepNow(env, here.hunt, id),
  ]);
  if (!guard) return false;
  const statements = [onHome(db, id), ...guard, ...tapped(db, opts.tap, at, id, 'answer')];
  if (prior) {
    const live = `EXISTS (SELECT 1 FROM reactions WHERE id = ? AND undone_at IS NULL)`;
    statements.push(
      // Someone else's answer replaced is named: their own was not taken back by them.
      act(db, { ...here, at, kind: 'undo', property: id, data: { reaction_at: prior.at, how: 'answer', restores: null, ...(prior.person !== here.person ? { over: prior.person } : {}) }, screen }, live, [prior.id]),
      db.prepare(`UPDATE reactions SET undone_at = ?, undone_by = 'answer' WHERE id = ? AND undone_at IS NULL`).bind(at, prior.id),
    );
  }
  statements.push(
    act(db, { ...here, at, kind: 'react', property: id, verdict: verdictId, data: { thumb, because, reason }, screen }),
    // The verdict the answer was given on, when it is the hunt's own on this home or on one merged into it (as act()).
    db.prepare(`INSERT INTO reactions (property_id, verdict_id, at, thumb, because, reason, hunt_id, person_id)
                VALUES (?1, (SELECT id FROM verdicts WHERE id = ?2 AND hunt_id = ?7
                             AND (property_id = ?1 OR EXISTS (SELECT 1 FROM properties x WHERE x.id = verdicts.property_id AND x.merged_into = ?1))), ?3, ?4, ?5, ?6, ?7, ?8)`)
      .bind(id, verdictId, at, thumb, because, reason, here.hunt, here.person),
  );
  const to = !opts.shortlist ? undefined
    : thumb === 1 ? (!was || was === 'passed' ? 'watching' : undefined)
    : prior?.thumb === 1 && was !== null && was !== 'passed' ? 'passed' : undefined;
  if (to) {
    statements.push(
      act(db, { ...here, at, kind: 'status', property: id, data: { from: was, to, cause: thumb === 1 ? 'worth_a_visit' : 'not_for_me' }, screen }),
      stepStatement(db, here, id, to, at),
    );
  }
  return applied(db, [...statements, changed(db, 'answers', here.hunt)]);   // the hunt's lists and where a score sits, worked out anew
}

/** The hunt's step on a home as it stands: null when it has none, or had one taken away. */
async function stepNow(env: Env, hunt: string, id: string): Promise<string | null> {
  return (await env.DB.prepare(`SELECT step FROM steps WHERE hunt_id = ? AND property_id = ?`).bind(hunt, id).first<{ step: string | null }>())?.step ?? null;
}

/** A person's note on a home, as they wrote it. False when the home was merged away meanwhile: nothing is written. */
export async function addNote(env: Env, here: Here, id: string, body: string, at: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  return applied(env.DB, [
    onHome(env.DB, id),
    ...tapped(env.DB, opts.tap, at),
    act(env.DB, { ...here, at, kind: 'note', property: id, data: { body }, screen }),
    env.DB.prepare(`INSERT INTO notes (property_id, at, body, hunt_id, person_id) VALUES (?, ?, ?, ?, ?)`).bind(id, at, body, here.hunt, here.person),
  ]);
}

/** A person removes their own note in the hunt, named by its time: anyone else's is not theirs to
 *  remove. The row is kept and says when it was removed; from then on the panel does not list it.
 *  Removed already, or not their note of this home (or the home was merged away meanwhile, and its
 *  notes with it): nothing happens and nothing is logged. Answers whether a note was removed. */
export async function removeNote(env: Env, here: Here, id: string, noteAt: number, at: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  const db = env.DB;
  const note = await db.prepare(`SELECT id FROM notes WHERE property_id = ? AND at = ? AND hunt_id = ? AND person_id = ? AND removed_at IS NULL ORDER BY id LIMIT 1`)
    .bind(id, noteAt, here.hunt, here.person).first<{ id: number }>();
  if (!note) return false;
  const there = `EXISTS (SELECT 1 FROM notes WHERE id = ? AND removed_at IS NULL)`;
  return applied(db, [
    onHome(db, id),
    ...tapped(db, opts.tap, at),
    act(db, { ...here, at, kind: 'unnote', property: id, data: { note_at: noteAt }, screen }, there, [note.id]),
    db.prepare(`UPDATE notes SET removed_at = ? WHERE id = ? AND removed_at IS NULL`).bind(at, note.id),
  ]);
}

/** Where the hunt is with a home. `cause` says whether it was picked or followed from an answer.
 *  False when the step the tap names is no longer the one that stands: nothing is written. */
export async function setUserStatus(
  env: Env, here: Here, id: string, status: string | null, at: number, cause = 'chosen', screen: string | null = null, opts: Tap & Names = {},
): Promise<boolean> {
  const [guard, was] = await Promise.all([stillStands(env, STANDS.step('?2'), [id, here.hunt], opts.named, 'step'), stepNow(env, here.hunt, id)]);
  if (!guard) return false;
  return applied(env.DB, [
    onHome(env.DB, id),
    ...guard,
    ...tapped(env.DB, opts.tap, at, id, 'step'),
    act(env.DB, { ...here, at, kind: 'status', property: id, data: { from: was, to: status, cause }, screen }),
    stepStatement(env.DB, here, id, status, at),
    changed(env.DB, 'answers', here.hunt),
  ]);
}

// ---------------------------------------------------------------- the other screens

export const LIST_PAGE = 100;

/** What the list screens filter on, for one hunt: lib/filters.ts reads and checks the filters from
 *  the URL, and the page names the hunt it is drawn for (people.ts pageHunt). */
export interface ListQuery {
  /** The hunt whose steps, answers and verdicts the list reads. */
  hunt: string;
  tier: string[]; type: string[]; postcode: string[];
  minPrice: number | null; maxPrice: number | null; beds: number | null; area: number | null;
  epc: string[]; parking: string; status: string[]; mine: string[]; source: string[];
  sort: string; page: number;
  /** Leave out a home whose latest reaction in the hunt is "Not for me" (the home screen does). */
  notTurnedDown?: boolean;
  /** false: the flats of a row of several homes come from the address alone, as anyone but the owner
   *  sees them: Same home?'s pairs are the owner's, and are not read. */
  pairs?: boolean;
  /** Where: keys of lib/places.ts WHERE_GROUPS, any of them, and with `postcode` beside them any of
   *  those too (the union); none or absent, anywhere. */
  where?: string[];
  /** How far from a place, up to: each a place's id and the most km, in a straight line to the
   *  nearest of its locations, as the judges measure it. A home with no location stays in. */
  near?: Array<[string, number]>;
  /** At most this much energy use, in kWh/m² a year. */
  kwh?: number | null;
  /** At least this condition score from the judges, 0 to 4. */
  condition?: number | null;
  /** At least this much sun, of 100: it leaves out a home whose sun nobody can say yet, as Garage does. */
  minSun?: number | null;
  /** The hunt's search, its newest version as whoIs read it (people.ts Membership.search), and its places: a
   *  list holds only the homes in them (searchWhere). */
  search: { version: number; scope: Scope };
  places: Place[];
  /** A home on the hunt's shortlist stays, in the search or not: Today's lists. */
  keepShortlist?: boolean;
}

// ---------------------------------------------------------------- the facts the lists filter and sort on, in SQL

/** Kilometres in a degree of latitude, on the sphere places.ts measures on (6,371 km). */
const KM_PER_DEGREE = (6371 * Math.PI) / 180;

/** The square of the straight-line km from a point (`lat`, `lon`: SQL) to `at`, measured flat at
 *  `at`'s latitude: within a tenth of a percent of places.ts km at the distances that matter here,
 *  and with no square root, which SQLite may lack. It is compared with the square of a radius. */
function km2(lat: string, lon: string, at: [number, number]): string {
  const y = KM_PER_DEGREE ** 2;
  const x = (KM_PER_DEGREE * Math.cos((at[0] * Math.PI) / 180)) ** 2;
  return `((${lat} - ${at[0]}) * (${lat} - ${at[0]}) * ${y} + (${lon} - ${at[1]}) * (${lon} - ${at[1]}) * ${x})`;
}

/** The km from the home `p` to place `k` of `q`'s places, by the places' one parameter (`ref`, listWhere's), as the
 *  judges measure it (lib/places.ts kmSql); null without the parameter or the place. */
const placeKm = (q: Pick<ListQuery, 'places'>, ref: string | null, place: Place | undefined): string | null => {
  const k = place ? q.places.indexOf(place) : -1;
  return ref && place && k >= 0 ? kmSql(ref, k, place.points.length, 'p.lat', 'p.lon') : null;
};
/** The place a "Nearest to" sort names, by its id. */
const sortedPlace = (q: Pick<ListQuery, 'places' | 'sort'>): Place | undefined => q.places.find((p) => q.sort === `near.${p.id}`);

/** The judges' score for the state of the home `v` is the verdict of, 0 (a renovation) to 4,
 *  mostly from its photos (verdicts.fit, condition), as lib/draw.ts readFit reads it: NULL when
 *  they gave none, or there is no verdict or no fit. */
const CONDITION_SCORE = `(CASE WHEN json_valid(v.fit) THEN (CASE WHEN json_type(v.fit, '$.condition.score') = 'integer'
  AND json_extract(v.fit, '$.condition.score') BETWEEN 0 AND 4 THEN json_extract(v.fit, '$.condition.score') END) END)`;

const quoted = (postcodes: string[]) => postcodes.map((pc) => `'${pc}'`).join(', ');

/** Each postcode's homes, counted, and where they are on average: what places a postcode around
 *  a city. Only coordinates that are a place on earth count, as places.ts reads them. */
const POSTCODES = `SELECT postcode, COUNT(*) AS n,
    AVG(CASE WHEN lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180 THEN lat END) AS lat,
    AVG(CASE WHEN lat BETWEEN -90 AND 90 AND lon BETWEEN -180 AND 180 THEN lon END) AS lon
  FROM properties WHERE merged_into IS NULL AND postcode IS NOT NULL GROUP BY postcode`;
const AROUND = `LEFT JOIN (${POSTCODES}) pc ON pc.postcode = p.postcode`;

/** Where a home of the postcode `pc` is, as a key of places.ts WHERE_GROUPS, with `lat` and `lon`
 *  the mean of its postcode's homes' coordinates (POSTCODES): a city proper by its own postcodes;
 *  any other postcode, as a whole, around the city whose centre is nearer that mean, as places.ts
 *  distances finds the nearer city. NULL without a postcode, or when no home of its postcode has
 *  coordinates. */
function placeOf(pc: string, lat: string, lon: string): string {
  const proper = WHERE_GROUPS.filter((g) => !g.around)
    .map((g) => `WHEN ${pc} IN (${quoted(townPostcodes(g.city.name))}) THEN '${g.key}'`);
  const around = WHERE_GROUPS.filter((g) => g.around);
  const d = around.map((g) => km2(lat, lon, g.city.centreAt));
  const nearer = d.length === 1 ? `'${around[0]!.key}'`
    : `(CASE MIN(${d.join(', ')}) ${around.map((g, i) => `WHEN ${d[i]} THEN '${g.key}'`).join(' ')} END)`;
  return `(CASE ${proper.join(' ')} WHEN ${lat} IS NULL THEN NULL ELSE ${nearer} END)`;
}
/** Where the home `p` is; read with AROUND. */
const PLACE = placeOf('p.postcode', 'pc.lat', 'pc.lon');

/** The middle price per m² a home is set against for "Cheapest per m² for its postcode": the
 *  median of the homes its page compares it with (priceSpread), from what the home pages keep
 *  (pricesPerM2): its postcode's homes when they are six with it, else its town's, else every
 *  home's. Each postcode of four digits with its middle, and every home's for the rest. Worked out
 *  here, not in SQL: a median there costs D1 a sort of every home three times over. */
export async function middlesPerM2(env: Env): Promise<Middles> {
  const homes = await pricesPerM2(env);
  const median = (values: number[]): number | null => {
    if (!values.length) return null;
    const v = [...values].sort((a, b) => a - b);
    const m = v.length >> 1;
    return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
  };
  const by = new Map<string, number[]>();
  for (const [, pc, v] of homes) if (pc !== null) (by.get(pc) ?? by.set(pc, []).get(pc)!).push(v);
  const all = median(homes.map(([, , v]) => v));
  const postcodes: Array<[string, number]> = [];
  for (const [pc, here] of by) {
    if (!/^\d{4}$/.test(pc)) continue;
    const town = postcodesOf(pc).flatMap((x) => by.get(x) ?? []);
    const middle = here.length >= 6 ? median(here) : town.length >= 6 ? median(town) : all;
    if (middle !== null) postcodes.push([pc, middle]);
  }
  return { postcodes, all };
}

/** The middles per m² (middlesPerM2). */
type Middles = { postcodes: Array<[string, number]>; all: number | null };

/** A home's price per m² against its middle (middlesPerM2): 1.31 is 31% above it; null without a
 *  plausible price and area (PLAUSIBLE) or without a middle. What perM2 says in SQL, for a row. */
export function vsMiddleOf(m: Middles, postcode: string | null, price: number | null, area: number | null): number | null {
  if (m.all === null || price === null || area === null || !(price > 0 && price < 100_000_000 && area > 0 && area < 10_000)) return null;
  const middle = m.postcodes.find(([pc]) => pc === postcode)?.[1] ?? m.all;
  return Math.round(price / area / middle * 10_000) / 10_000;
}

/** The home's price per m² against its middle (middlesPerM2), as SQL: below 1, cheaper per m² than
 *  the middle. NULL without a plausible price and area. Numbers and postcodes of four digits only. */
function perM2(m: Middles): string {
  if (m.all === null) return 'NULL';
  const middle = m.postcodes.length
    ? `(CASE p.postcode ${m.postcodes.map(([pc, v]) => `WHEN '${pc}' THEN ${Number(v)}`).join(' ')} ELSE ${Number(m.all)} END)` : String(Number(m.all));
  return `(CASE WHEN p.price > 0 AND p.price < 100000000 AND p.living_m2 > 0 AND p.living_m2 < 10000
    THEN CAST(p.price AS REAL) / p.living_m2 / ${middle} END)`;
}

/** When an ad says it was published, in ms: a date its portal wrote (not every portal
 *  does), NULL for anything that does not read as one. */
const PUBLISHED = `CASE WHEN json_extract(data, '$.published') GLOB '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]*'
  THEN CAST((julianday(json_extract(data, '$.published')) - 2440587.5) * 86400000 AS INTEGER) END`;

const TIER_FIRST = `CASE v.tier WHEN 'opportunity' THEN 0 WHEN 'maybe' THEN 1 WHEN 'no' THEN 2 ELSE 3 END`;
/** Homes the judges scored alike, told apart by facts: the lower price first, then the
 *  shorter way to the hunt's first place, if it has one (of a hunt from before places, Station's, the ride
 *  as before); a home without the fact after those with it. Best first goes by them alone; Today by when the homes were
 *  judged first (ORDER.home), then by them: a part of each of those sorts (orderOf). */
const byFacts = (km: string | null) => `p.price IS NULL, ${PAY('p')}${km ? `, ${km} IS NULL, ${km}` : ''}`;

/** What a sort is put together from: the hunt's shortlist (a condition on `p`), Best first's tie-break by
 *  facts (byFacts), and the km to the place a "Nearest to" sort names ('NULL' with none). */
interface SortParts { shortlist: string; facts: string; near: string }
/** A sort, built from its parts: each is put where the sort names it, and nothing else in it is touched (a token swapped over the whole of an ORDER broke any order holding its word). */
export type Sort = (parts: SortParts) => string;

// Every sort is one of these, by name: nothing from the request reaches ORDER BY.
const ORDER: Record<string, Sort> = {
  // Best first: the verdict, then the score, equal scores by facts.
  best: (s) => `${TIER_FIRST}, v.score IS NULL, v.score DESC, ${s.facts}, p.first_seen DESC, p.id`,
  // The home screen's: the hunt's shortlist first, so a home it said yes to never falls past the cut;
  // then the opportunities before the maybes, each by score, not by when a portal first showed it.
  // Among equal scores the most recently judged first, so what became an opportunity since he looked
  // is on the screen to be marked new, however dear; the homes one run judged share its time, and go
  // by facts.
  home: (s) => `CASE WHEN ${s.shortlist} THEN 0 ELSE 1 END, ${TIER_FIRST},
         v.score IS NULL, v.score DESC, v.at DESC, ${s.facts}, p.first_seen DESC, p.id`,
  newest: () => 'p.first_seen DESC, p.id',
  price_asc: () => `p.price IS NULL, ${PAY('p')}, p.first_seen DESC, p.id`,
  price_desc: () => `p.price IS NULL, ${PAY('p')} DESC, p.first_seen DESC, p.id`,
  score: () => 'v.score IS NULL, v.score DESC, p.first_seen DESC, p.id',
  // Nearest to a place (near.<id>): the straight line to the nearest of its locations, as the judges measure it; the
  // cheaper of two as near; a home with no location last.
  near: (s) => `${s.near} IS NULL, ${s.near}, p.price IS NULL, ${PAY('p')}, p.first_seen DESC, p.id`,
  // Cheapest per m² for its postcode: against the middle of its postcode's homes (perM2, put in
  // for PER_M2 by listsNow: the order reads it without selecting it).
  per_m2: () => 'PER_M2 IS NULL, PER_M2, p.first_seen DESC, p.id',
  // Most sun: by its score, of 100, a home nobody can say it of after them all.
  sun: () => 'su.score IS NULL, su.score DESC, p.first_seen DESC, p.id',
  // Longest on the market: since the earliest day any of its ads says it was published, or the
  // site first saw it, when that is earlier or no ad says.
  longest: () => 'MIN(COALESCE(l.published, p.first_seen), p.first_seen), p.id',
};

/** The order of a list (ORDER, by its name; "near.<id>" is ORDER.near; newest for any other, and for a place the
 *  hunt hasn't), built with its hunt's shortlist and its places, by their one parameter `ref` (listWhere's, which
 *  pushes it for a list that sorts by them: sortsByPlaces). `sorts`: the table of sorts, ORDER's unless a test gives
 *  its own. */
export function orderOf(q: ListQuery, sorts: Record<string, Sort> = ORDER, ref: string | null = null): string {
  const near = placeKm(q, ref, sortedPlace(q));
  const named = q.sort.startsWith('near.') ? (near ? 'near' : 'newest') : q.sort;
  return (sorts[named] ?? ORDER.newest!)({ shortlist: `p.id IN ${shortlistOf(huntSql(q.hunt))}`, facts: byFacts(placeKm(q, ref, q.places[0])), near: near ?? 'NULL' });
}
/** Whether a list's order measures to its places: a "Nearest to" sort, or Best first's and Today's tie-break, in a hunt
 *  with places (byFacts). */
const sortsByPlaces = (q: ListQuery): boolean => q.places.length > 0 && (q.sort.startsWith('near.') || q.sort === 'best' || q.sort === 'home');

/** The hunt's current verdict on the home `p`, joined as `v`: by its index (verdicts_one_current). */
const VERDICT = (q: Pick<ListQuery, 'hunt'>) => `LEFT JOIN verdicts v ON v.property_id = p.id AND v.hunt_id = ${huntSql(q.hunt)} AND v.current = 1 AND ${rideNoSql('v')} IS NOT 1`;

/** The line of a guidance that the run's ride rule read, word for word: a `rules` screen verdict that quotes it is the ride
 *  rule's No. The rule went with places, and house/rules.py keeps its line in RETIRED; its Noes stay. */
export const RIDE_LINE = 'The nearer to a station, the better.';

/** Whether a verdict is the ride rule's No (house/rules.py): stage `screen`, of the `rules`, quoting the ride
 *  line (`raw.rule`, as stored or parsed). No judge read that home: wherever a list, the "Judged as: No" filter
 *  or a home's page shows a verdict, it shows as "Not judged yet", and the judges read it when a place's limit
 *  lets it in. */
export function isRideNo(v: { stage?: unknown; models?: unknown; raw?: unknown } | null | undefined): boolean {
  if (!v || v.stage !== 'screen' || v.models !== 'rules') return false;
  let raw = v.raw;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  return typeof raw === 'object' && raw !== null && (raw as { rule?: unknown }).rule === RIDE_LINE;
}
/** The same of the verdict `v`, in SQL: 1 for the ride rule's No; 0 or NULL for any other, so a join keeps
 *  a verdict where this IS NOT 1. A CASE, so that `raw` is read only once it is JSON: SQLite may ask the
 *  terms of an AND in any order, and json_extract fails on a `raw` that isn't. */
export const rideNoSql = (v: string): string =>
  `(CASE WHEN ${v}.stage = 'screen' AND ${v}.models = 'rules' AND json_valid(${v}.raw) THEN json_extract(${v}.raw, '$.rule') = '${RIDE_LINE.replaceAll("'", "''")}' ELSE 0 END)`;

/** The hunt's search as one condition of the home `p` in a list's SQL: inside.ts outside, the
 *  same rule. Its five checks from version 1 on, each passed by a value the home doesn't have, in the run's
 *  words (an empty postcode or type is known); then each of its places with a limit, which a home with no
 *  pin passes. Its two parameters, the search's postcodes as one JSON array and the places' (lib/places.ts
 *  placesArg), are pushed onto `args` and named by their numbers, so the search binds two of D1's 100 at
 *  most, whatever its size; the bounds are numbers and the types the run's own, written in. '1' when it
 *  checks nothing. */
export function searchWhere(search: { version: number; scope: Scope }, places: Place[], args: unknown[],
  ref: () => string = () => (args.push(placesArg(places)), `?${args.length}`)): string {
  const parts: string[] = [];
  if (search.version > 0) {
    const s = search.scope;
    args.push(JSON.stringify((s.postcodes ?? []).filter((pc) => typeof pc === 'string')));
    parts.push(`(p.postcode IS NULL OR p.postcode IN (SELECT value FROM json_each(?${args.length})))`);
    const bound = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const highest = bound(s.price_max), lowest = bound(s.price_min), least = bound(s.bedrooms_min);
    if (highest !== null) parts.push(`(p.price IS NULL OR p.price <= ${highest})`);
    if (lowest !== null) parts.push(`(p.price IS NULL OR p.price >= ${lowest})`);
    if (least !== null) parts.push(`(p.bedrooms IS NULL OR p.bedrooms >= ${least})`);
    // A search's [] is every type the run knows; a type it doesn't know, "" included, is outside every search.
    const asked = s.types?.length ? s.types : HOME_TYPES;
    const types = HOME_TYPES.filter((t) => asked.includes(t));
    parts.push(`(p.type IS NULL${types.length ? ` OR p.type IN (${types.map((t) => `'${t}'`).join(', ')})` : ''})`);
  }
  // Each place with a limit, by its place in the one parameter of every place (`ref`: listWhere's, shared with a sort
  // and the "How far" filters; or its own).
  if (places.some((p) => p.limitKm !== null)) {
    const arg = ref();
    places.forEach((p, k) => { if (p.limitKm !== null) parts.push(withinSql(arg, k, p.points.length, 'p.lat', 'p.lon')); });
  }
  return parts.length ? `(${parts.join(' AND ')})` : '1';
}

/** A fold over a home's ads (`d`: their row's name with its dot): of those on their sites, else of all. */
const ON_SITE = (fold: 'MIN' | 'MAX', what: string, d = '') => `COALESCE(${fold}(CASE WHEN ${d}gone = 0 THEN ${what} END), ${fold}(${what}))`;
/** An ad's energy use: a figure above zero. */
const USES = (d: string) => `CASE WHEN CAST(json_extract(${d}data, '$.epc_kwh') AS REAL) > 0 THEN CAST(json_extract(${d}data, '$.epc_kwh') AS REAL) END`;
// A home's listings, folded into one row: the best energy label any of them states, and the lowest
// energy use any of them states in kWh/m² a year (a figure above zero, as the home's page counts one);
// with `published`, the earliest day any of them says it was published. NULL where none states it.
const ADS = (published: boolean) => `LEFT JOIN (SELECT property_id, ${ON_SITE('MIN', 'epc')} AS epc, ${ON_SITE('MIN', USES(''))} AS kwh${
  published ? `, MIN(${PUBLISHED}) AS published` : ''}
             FROM listings GROUP BY property_id) l ON l.property_id = p.id`;

/** A home's hours of sun, folded into a score (lib/sun.ts keptOf): NULL until its sides are known, and where its living room is. Those of
 *  the address it has now: once an ad names another one, or none, it has none until the run has looked there (as lib/sun.ts readSun). */
const SUN = `LEFT JOIN sun su ON su.property_id = p.id AND su.address_key IS p.address_key`;
/** Whether a list is by the homes' sun, sorted or filtered. */
const bySun = (q: Pick<ListQuery, 'minSun'> & { sort?: string }): boolean => q.sort === 'sun' || q.minSun != null;
/** What a list is kept on: its hunt's answers, and the homes' sun where it reads that (lib/cache.ts On). */
const onOf = (qs: ListQuery[]) => (qs.some(bySun) ? 'sun' : 'answers');

/** What its ads say of a place for a car, for a list that asks for one alone. */
const CARS = `LEFT JOIN ${PARKED_ADS} g ON g.property_id = p.id`;
/** What a home has for a car, by the judges, its ads' words and their forms (lib/parking.ts). */
const HAS = PARKED('v.raw', 'g');
/** Garage: a place inside can be had with the home, in the price or on top of it, or one of which nobody says
 *  whether it is inside. */
const HAS_GARAGE = `COALESCE(${HAS} IN ('closed', 'unsaid'), 0)`;
/** Nothing says whether a home has a place for a car. */
const PARKING_UNSAID = `(${HAS} IS NULL)`;

/** The homes, the hunt's verdicts and the ads folded in, and what a filter of `q` reads besides
 *  (where each postcode's homes are); with `sorted`, what its sort reads (the days the ads were
 *  published). */
const listFrom = (q: ListQuery, sorted: boolean) => `FROM properties p
  ${VERDICT(q)}
  ${ADS(sorted && q.sort === 'longest')}${q.parking !== '' ? `\n  ${CARS}` : ''}${q.where?.length ? ` ${AROUND}` : ''}${q.minSun != null ? ` ${SUN}` : ''}`;

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/** The WHERE clause. A filter on a value the data may lack excludes a home only when its value
 *  is known and fails: a home with no stated bedroom count stays in "2+ bedrooms". */
function listWhere(q: ListQuery, withTier: boolean, sorted = false): { sql: string; args: unknown[]; ref: string | null } {
  const where: string[] = ['p.merged_into IS NULL'];   // a merged home lives on under the other id
  const args: unknown[] = [];
  // The hunt's places, one parameter (lib/places.ts placesArg), pushed where a statement first needs it and named by its
  // number after: a "How far" filter, the search's limits, then a sort by them.
  let ref: string | null = null;
  const placesRef = () => (ref ??= (args.push(placesArg(q.places)), `?${args.length}`));
  const known = (col: string, test: string, ...values: unknown[]) => {
    where.push(`(${col} IS NULL OR ${col} ${test})`);
    args.push(...values);
  };
  if (withTier && q.tier.length) {
    const tiers = q.tier.filter((t) => t !== 'none');
    const parts = [...(tiers.length ? [`v.tier IN (${marks(tiers.length)})`] : []), ...(q.tier.includes('none') ? ['v.id IS NULL'] : [])];
    where.push(`(${parts.join(' OR ')})`);
    args.push(...tiers);
  }
  if (q.type.length) known('p.type', `IN (${marks(q.type.length)})`, ...q.type);
  if (q.where?.length) {
    // A home in any place he chose, or of any postcode he chose beside them; one that cannot be
    // placed stays, as with one place.
    const pcs = q.postcode.length ? ' OR p.postcode IN (SELECT value FROM json_each(?))' : '';   // one bound value: a search holds 60
    where.push(`(${PLACE} IS NULL OR ${PLACE} IN (${marks(q.where.length)})${pcs})`);
    args.push(...q.where, ...(q.postcode.length ? [JSON.stringify(q.postcode)] : []));
  } else if (q.postcode.length) known('p.postcode', 'IN (SELECT value FROM json_each(?))', JSON.stringify(q.postcode));
  if (q.minPrice !== null) known(PAY('p'), '>= ?', q.minPrice);
  if (q.maxPrice !== null) known(LEAST('p'), '<= ?', q.maxPrice);
  if (q.beds !== null) known('p.bedrooms', '>= ?', q.beds);
  if (q.area !== null) known('p.living_m2', '>= ?', q.area);
  if (q.epc.length) known('l.epc', `IN (${marks(q.epc.length)})`, ...q.epc);
  // Only “Show them too” includes homes with no word on parking in Garage.
  if (q.parking === 'garage') where.push(HAS_GARAGE);
  if (q.parking === 'garage_or_unsaid') where.push(`(${HAS_GARAGE} OR ${PARKING_UNSAID})`);
  if (q.parking === 'any') known(HAS, `<> 'none'`);
  // Up to its edge, as a limit keeps a home (lib/places.ts pastLimit): "up to 3 km" keeps the homes whose rows read
  // "3,0 km", up to 3,05.
  for (const [id, most] of q.near ?? []) {
    const place = q.places.find((p) => p.id === id);   // lib/filters.ts forPlaces names none the hunt hasn't
    if (place) known(placeKm(q, placesRef(), place)!, '<= ?', most + 0.05);
  }
  if (q.kwh != null) known('l.kwh', '<= ?', q.kwh);
  if (q.condition != null) known(CONDITION_SCORE, '>= ?', q.condition);
  // As Garage: nobody can say yet where most homes' living room is, so only a home known to have the sun stays.
  if (q.minSun != null) { where.push('su.score >= ?'); args.push(q.minSun); }
  if (q.status.length) { where.push(`p.status IN (${marks(q.status.length)})`); args.push(...q.status); }
  if (q.mine.length) {
    // The hunt's step, 'none' for none (no step is called that). Where none will not do, the homes with a step
    // lead: a handful, where every home would be read for its step.
    const h = huntSql(q.hunt), among = `IN (${marks(q.mine.length)})`;
    where.push(q.mine.includes('none') ? `COALESCE(${stepOf(h)}, 'none') ${among}` : `p.id IN (SELECT s.property_id FROM steps s WHERE s.hunt_id = ${h} AND s.step ${among})`);
    args.push(...q.mine);
  }
  if (q.source.length) {
    where.push(`EXISTS (SELECT 1 FROM listings s WHERE s.property_id = p.id AND s.source IN (${marks(q.source.length)}))`);
    args.push(...q.source);
  }
  if (q.notTurnedDown) where.push(notTurnedDown(huntSql(q.hunt)));
  // The hunt's search, its parameters numbered where it stands: every '?' before it took one of
  // `args`, and each after it takes the next. Today keeps a home on the hunt's shortlist, by the shortlist's
  // own index (steps' key), in the search or not.
  const search = searchWhere(q.search, q.places, args, placesRef);
  if (search !== '1') where.push(q.keepShortlist ? `(${search} OR p.id IN ${shortlistOf(huntSql(q.hunt))})` : search);
  if (sorted && sortsByPlaces(q)) placesRef();
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args, ref };
}

/** A list query as the key of what it gives: every field, in one order; its hunt first. Its search by its
 *  version, since saveScope moves no counter; not its places, whose Save moves the hunt's `answers`,
 *  which every list is kept under. */
const queryKey = (q: ListQuery) => JSON.stringify([q.hunt, q.tier, q.type, q.postcode, q.minPrice, q.maxPrice, q.beds, q.area, q.epc, q.parking, q.status,
  q.mine, q.source, q.sort, q.page, q.notTurnedDown ?? false, q.where ?? [], q.near ?? [], q.kwh ?? null, q.condition ?? null, q.pairs ?? true,
  q.search.version, q.keepShortlist ?? false, q.minSun ?? null]);
/** The key a list of `q` is kept under (lib/cache.ts): its hunt's (ofHunt), then `kind` and the query. */
const listKey = (kind: string, qs: ListQuery[]) => ofHunt(qs[0]!.hunt, `${kind}:${qs.map(queryKey).join('|')}`);

/** One page of a list for the list screens: worked out once per change of the data or his
 *  answers (lib/cache.ts), for each list asked for. */
export async function listHomes(env: Env, q: ListQuery): Promise<ListPage> {
  return (await listsOf(env, [q]))[0]!;
}

/** The lists of one screen (Today has two), worked out and kept together: each step's reads of
 *  every list go to the database as one call (lib/db.ts together), and the middles per m² are
 *  worked out once for all of them. A list that can only hold homes the hunt has judged, or homes
 *  it has a step on, is empty while it has none: a new hunt before its first
 *  sweep works out nothing. Whether it has any is asked with what is kept: one call, two rows. */
export async function listsOf(env: Env, qs: ListQuery[]): Promise<ListPage[]> {
  const has = qs.some((q) => needs(q, 'verdicts') || needs(q, 'steps')) ? huntHolds(env, qs[0]!.hunt) : null;
  has?.catch(() => undefined);   // its failure is the list's, when it is waited for below
  return once(env, listKey('rows', qs), onOf(qs), async () => {
    const held = has ? await has : { verdicts: true, steps: true };
    return listsNow(env, qs.map((q) => ((needs(q, 'verdicts') && !held.verdicts) || (needs(q, 'steps') && !held.steps) ? null : q)));
  });
}

/** Whether a list of `q` holds only homes the hunt has judged (a verdict filter without "Not judged"),
 *  or only homes it has a step on (a step filter without "No status"). */
function needs(q: ListQuery, what: 'verdicts' | 'steps'): boolean {
  const chosen = what === 'verdicts' ? q.tier : q.mine;
  return chosen.length > 0 && !chosen.includes('none');
}

/** Whether the hunt has a current verdict, and a step: one statement, a row of each index at most
 *  (verdicts_current, steps' key). */
async function huntHolds(env: Env, hunt: string): Promise<{ verdicts: boolean; steps: boolean }> {
  const row = await env.DB.prepare(`SELECT EXISTS (SELECT 1 FROM verdicts WHERE hunt_id = ?1 AND current = 1) AS verdicts,
      EXISTS (SELECT 1 FROM steps WHERE hunt_id = ?1) AS steps`).bind(hunt).first<{ verdicts: number; steps: number }>();
  return { verdicts: row?.verdicts === 1, steps: row?.steps === 1 };
}

/** Which row a home is in: its building's (lib/fold.ts), or a row of its own without a key. */
const FOLD = `CASE WHEN p.address_key IS NULL THEN 'id:' || p.id ELSE ${BUILDING('p')} END`;

/** What the order of a list joins to its homes: the current verdicts, the ads folded in (ADS), and what they
 *  say of a place for a car (CARS), each only when its filters or sort name it (`v.`, `l.`, `g.`), so a list that reads neither
 *  reads the homes alone; where each postcode's homes are, with a filter on where; their sun, by its sort or filter. */
function orderJoins(q: ListQuery, named: string): string {
  return [
    /\bv\./.test(named) ? VERDICT(q) : '',
    /\bl\./.test(named) ? ADS(q.sort === 'longest') : '',
    /\bg\./.test(named) ? CARS : '',
    q.where?.length ? AROUND : '',
    /\bsu\./.test(named) ? SUN : '',
  ].filter(Boolean).join('\n  ');
}

/** A home of a page as its row shows it (pageHomes). */
interface Listed {
  id: string; postcode: string | null; street: string | null; number: string | null; box: string | null;
  /** List total, asking price and breakdown of extras. */
  price: number | null; alone: number | null; extras: string | null;
  main_photo: string | null; status: string; user_status: string | null; type: string | null; bedrooms: number | null; living_m2: number | null;
  lat: number | null; lon: number | null; tier: string | null; score: number | null; verdict_at: number | null; fit: string | null;
  standout: string | null; facts: string | null; address_key: string | null;
  /** In a list by the homes' sun: its score, and the words beside it. */
  sun?: number | null; sun_say?: string | null;
  /** Its ads, as one JSON array: [best label, how many, lowest kWh/m², renovation obligation]. */
  ad: string | null;
  /** The same ads as its parking is read from them (PARKING_ADS). */
  parking: string | null;
  /** What its judge was told to count on (lib/counted.ts). */
  counted: string | null;
}

/** The rows of each list's page. Every home that matches every filter, in the list's order, by
 *  id and row (FOLD) alone; a row for each building, placed where its first home is, so a row
 *  shows when any of its homes matches and sorts by its best; then the page's homes, what they
 *  show, and the pairs between homes of one row (pageOf). The middles per m² (middlesPerM2)
 *  first when a sort is by them, else with the orders. */
async function listsNow(env: Env, qs: Array<ListQuery | null>): Promise<ListPage[]> {
  const live = qs.filter((q): q is ListQuery => q !== null);
  if (!live.length) return qs.map(() => ({ cards: [], rows: 0, homes: 0 }));   // a null list holds nothing (listsOf)
  const wheres = qs.map((q) => (q ? listWhere(q, true, true) : null));
  const sorts = qs.map((q, i) => (q ? orderOf(q, ORDER, wheres[i]!.ref) : ''));
  // Asked now, so its reads go with the orders'; waited for first only when a sort is by it.
  const middles = middlesPerM2(env);
  middles.catch(() => undefined);   // its failure is the list's, when it is waited for below
  const first = sorts.some((s) => s.includes('PER_M2')) ? await middles : null;
  const ordered = await Promise.all(qs.map((q, i) => {
    if (!q) return { results: [] };
    const { sql, args } = wheres[i]!;
    const order = first ? sorts[i]!.replaceAll('PER_M2', perM2(first)) : sorts[i]!;
    return env.DB.prepare(`SELECT p.id, ${FOLD} AS fold${q.sort === 'sun' ? ', su.score IS NULL AS unsaid' : ''} FROM properties p
  ${orderJoins(q, `${sql} ${order}`)} ${sql} ORDER BY ${order}`).bind(...args).all<{ id: string; fold: string }>();
  }));
  return Promise.all(qs.map((q, i) => (q ? pageOf(env, q, ordered[i]!.results, middles) : { cards: [], rows: 0, homes: 0 })));
}

/** One list's page from its homes in order (listsNow): its rows, what each shows, how many
 *  rows and homes the list holds. Its reads are asked before the middles per m² are waited for. */
async function pageOf(env: Env, q: ListQuery, all: Array<{ id: string; fold: string; unsaid?: number }>, middles: Promise<Middles>): Promise<ListPage> {
  const rows = new Map<string, string[]>(), unsaid = q.sort === 'sun' ? { unsaid: all.filter((h) => h.unsaid).length } : {};
  for (const h of all) (rows.get(h.fold) ?? rows.set(h.fold, []).get(h.fold)!).push(String(h.id));
  const from = (q.page - 1) * LIST_PAGE;
  const page = [...rows.entries()].slice(from, from + LIST_PAGE);
  if (!page.length) return { cards: [], rows: rows.size, homes: all.length, ...unsaid };
  const ids = page.flatMap(([, members]) => members);
  const together = page.filter(([, members]) => members.length > 1).flatMap(([, members]) => members);
  const [homes, links, m] = await Promise.all([
    env.DB.prepare(pageHomes(bySun(q))).bind(JSON.stringify(ids), q.hunt).all<Listed>(),
    together.length && q.pairs !== false ? env.DB.prepare(LINKS).bind(JSON.stringify(together)).all<{ a: string; b: string }>() : null,
    middles,
  ]);
  return { cards: cardsOf(page, homes.results, links?.results ?? [], m, q), rows: rows.size, homes: all.length, ...unsaid };
}

/** The rows of homes that no list of the screen shows (Today's Unread: news on a home the lists
 *  leave out), as a list draws them (pageOf): folded by building among themselves, each row where
 *  the first of its homes is in `ids`; but at a building a list of the screen already shows as a
 *  row of several homes (`apart`, their keys), each is a row of its own, so that no two rows of a
 *  screen are one address's. In one call: the homes as the hunt sees them, the pairs between
 *  them, and the middles per m² (kept). `pairs` false: the flats come from the address alone, as
 *  ListQuery.pairs says. */
export async function rowsOf(env: Env, on: Pick<ListQuery, 'hunt' | 'places'>, ids: string[], apart: Set<string> = new Set(), pairs = true): Promise<Card[]> {
  if (!ids.length) return [];
  const hunt = on.hunt;
  const json = JSON.stringify(ids);
  const [homes, links, m] = await Promise.all([
    env.DB.prepare(pageHomes()).bind(json, hunt).all<Listed>(),
    pairs ? env.DB.prepare(LINKS).bind(json).all<{ a: string; b: string }>() : null,
    middlesPerM2(env),
  ]);
  // Its building's key, as FOLD says it in SQL.
  const keyOf = (h: Listed) => { const b = h.address_key === null ? null : buildingOf(h.address_key); return b === null || apart.has(b) ? `id:${h.id}` : b; };
  const keys = new Map(homes.results.map((h) => [String(h.id), keyOf(h)]));
  const rows = new Map<string, string[]>();
  for (const id of ids) {
    const key = keys.get(id);
    if (key !== undefined && !rows.get(key)?.includes(id)) (rows.get(key) ?? rows.set(key, []).get(key)!).push(id);
  }
  return cardsOf([...rows.entries()], homes.results, links?.results ?? [], m, on);
}

// ---------------------------------------------------------------- the map tab

/** A spot of the map tab (map/place-kit.ts Spot): the homes of one building as one mark. Its first home's id, where it
 *  is (the first of its homes with a point), its flags (1 his own: his shortlist or his yes; 2 his no: his "Not for me"
 *  or Passed; 8 under option; 4, unread, is set by the page: pages/map.ts), and each home's verdict as a letter (o, m,
 *  x for no, u not judged) with its score, in the map's order. All of it is the first home's, but the verdicts. */
export type MapSpot = [string, number, number, number, string, Array<number | null>];
/** The homes of a town whose ads hide their address: no street, so no pin and no register point, only the postcode
 *  (pages/map.ts draws them as the town's badge). Their ids and each one's verdict as a spot's letter, in the map's order. */
export interface MapTown { pc: string; ids: string[]; tones: string }
/** The map tab's homes: the spots with a point, in the map's order; the ids of each spot's homes, its first first (what
 *  the page reads news by: a spot with news on any of its homes is unread); and how many homes match with no point. */
export interface MapHomes { spots: MapSpot[]; ids: string[][]; off: number; towns?: MapTown[] }

const SPOT_TIER: Record<string, string> = { opportunity: 'o', maybe: 'm', no: 'x' };
const SHORTLIST = ['watching', 'visiting', 'offer'];
/** A point to draw a home at: on earth, and not the "0,0" a portal writes for none. */
const onEarth = (lat: unknown, lon: unknown): boolean =>
  typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 85 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

/** Every home All homes lists for these filters (listWhere: the very same homes), each building's as one spot (FOLD),
 *  in the home screen's order (ORDER.home: his shortlist first, then the verdict, the score and the facts), which is the
 *  map's: a spot's first home is its mark, and Best here numbers the spots in view in their order. Worked out once per
 *  change of the data or his answers (lib/cache.ts), as a list is. One read. */
export async function mapHomes(env: Env, q: ListQuery): Promise<MapHomes> {
  const asked = { ...q, sort: 'home', page: 1 };
  return once(env, listKey('map', [asked]), onOf([asked]), () => mapHomesNow(env, asked));
}

async function mapHomesNow(env: Env, q: ListQuery): Promise<MapHomes> {
  const { sql, args, ref } = listWhere(q, true, true);
  const order = orderOf(q, ORDER, ref);
  const h = huntSql(q.hunt);
  // The list's own joins (orderJoins), the verdicts always: the spots say each home's.
  const rows = await env.DB.prepare(`SELECT p.id, ${FOLD} AS fold, p.lat, p.lon, p.status, ${stepOf(h)} AS user_status, v.tier, v.score, ${standingThumb(h)} AS thumb,
    p.postcode, p.street FROM properties p
  ${orderJoins(q, `${sql} ${order} v.`)} ${sql} ORDER BY ${order}`).bind(...args).all<{
    id: string; fold: string; lat: number | null; lon: number | null; status: string; user_status: string | null; tier: string | null; score: number | null; thumb: number | null;
    postcode: string | null; street: string | null;
  }>();
  const folds = new Map<string, typeof rows.results>();
  for (const h of rows.results) (folds.get(h.fold) ?? folds.set(h.fold, []).get(h.fold)!).push(h);
  const spots: MapSpot[] = [], ids: string[][] = [], towns = new Map<string, MapTown>();
  let off = 0;
  for (const homes of folds.values()) {
    const at = homes.find((h) => onEarth(h.lat, h.lon));
    if (!at) {
      // A home whose ad hides its address goes to its town's badge; one with a street but no point yet (a mail's ad
      // before the register placed it) stays among those with no place to draw.
      for (const x of homes) {
        const pc = x.postcode ?? '';
        if ((x.street ?? '').trim() !== '' || !TOWN_AT[pc]) { off++; continue; }
        const t = towns.get(pc) ?? towns.set(pc, { pc, ids: [], tones: '' }).get(pc)!;
        t.ids.push(String(x.id));
        t.tones += x.user_status === 'passed' || x.thumb === -1 ? 'x' : x.tier ? SPOT_TIER[x.tier] ?? 'u' : 'u';
      }
      continue;
    }
    ids.push(homes.map((x) => String(x.id)));
    const h = homes[0]!;
    const flags = (SHORTLIST.includes(h.user_status ?? '') || h.thumb === 1 ? 1 : 0) | (h.user_status === 'passed' || h.thumb === -1 ? 2 : 0)
      | (h.status === 'under_option' ? 8 : 0);
    spots.push([String(h.id), Math.round(at.lat! * 1e6) / 1e6, Math.round(at.lon! * 1e6) / 1e6, flags,
      homes.map((x) => (x.tier ? SPOT_TIER[x.tier] ?? 'u' : 'u')).join(''), homes.map((x) => (x.tier && typeof x.score === 'number' ? x.score : null))]);
  }
  return { spots, ids, off, towns: [...towns.values()] };
}

/** The cards of rows (a building's key, and its homes' ids, the first first) from what pageHomes
 *  and LINKS read of their homes; each one's km to the hunt's places (kmOf), or of a hunt from before places its ride to the nearest
 *  of Station's stations, as before places, and its km to the other place when sorted by it. */
function cardsOf(page: Array<[string, string[]]>, homes: Listed[], links: Array<{ a: string; b: string }>, m: Middles, on: Pick<ListQuery, 'places'> & { sort?: string; parking?: string }): Card[] {
  const stations = stationsPlace(on.places);
  const ridden = rideStations(on.places);
  const sorted = on.sort ? sortedPlace({ places: on.places, sort: on.sort }) : undefined;
  // The sorted place's, else the first's (Distance in lists); none where that is Station of a hunt from before places, whose ride says it.
  const chosen = sorted ?? on.places[0];
  const measured = stations && chosen?.id === stations.id ? undefined : chosen;
  const by = new Map(homes.map((h) => [String(h.id), { ...h, ...adsOf(h.ad) }]));
  const pairs = links.map((l): [string, string] => [String(l.a), String(l.b)]);
  const cards: Card[] = [];
  for (const [key, ids] of page) {
    // A home merged or gone between the two reads is left out; a row left with none, too.
    const members = ids.map((id) => by.get(id)).filter((h) => h !== undefined);
    const h = members[0];
    if (!h) continue;
    const standout = standoutOf(h.standout);
    const near = stations ? distances(h.lat, h.lon, ridden)?.station ?? null : null;
    const said = parkedOf(factIn(h.facts), parkingAds(h.parking)), catches = catchesOf(h.facts, h.reno, said);
    // Use the space in the price breakdown throughout the row.
    const flats = members.length > 1 ? flatsOf(members.map((m) => ({ ...m, price: m.alone })), pairs).length : 1;
    const paid = flats === 1 ? fullest(members) : h;
    const priced = placeIn({ price: paid.alone, extras: paid.extras });
    const parked: Parked = priced ? { place: { kind: priced.kind ?? 'unsaid', how: 'extra', price: priced.price }, none: false, by: 'words', ...(priced.kind === 'unsaid' && said.outside ? { outside: true as const } : {}) } : said;
    const c = countedOf(h.counted)?.home ?? {}, one = (k: string, form: number | null) => (typeof c[k] === 'number' ? (c[k] as number) : form);
    const letter = typeof c.epc_label === 'string' ? /^[A-G]/.exec(c.epc_label.trim().toUpperCase())?.[0] ?? null : null;   // as listings.epc has it (0001)
    cards.push({
      id: h.id, postcode: h.postcode, street: h.street, number: h.number, box: h.box, price: paid.price, main_photo: h.main_photo,
      status: h.status, user_status: h.user_status, type: h.type, bedrooms: one('bedrooms', h.bedrooms), living_m2: one('living_m2', h.living_m2), epc: letter ?? h.epc,
      tier: h.tier, score: h.score, verdict_at: h.verdict_at, kwh: letter ? one('epc_kwh', null) : num(h.kwh),
      ride: near ? { km: near.km, station: near.name } : null,   // unrounded: lib/draw.ts rideMark rounds it once
      // Of a hunt from before places no limit is said beside the km: the ride's ring says Station's.
      km: measured ? kmOf(h.lat, h.lon, measured, stations ? [] : on.places) : null,
      vsMiddle: vsMiddleOf(m, h.postcode, num(h.alone), num(h.living_m2)),
      standout, fit: standout === null ? str(h.fit) : null,
      catches: priced ? { ...catches, parking: null } : catches,          // the split says it
      split: splitWords({ price: paid.alone, extras: paid.extras }),
      ...(on.parking?.startsWith('garage') ? { parked } : {}),
      fold: members.length > 1 ? {
        key, homes: members.length, ads: Math.max(members.length, members.reduce((sum, m) => sum + Number(m.ads ?? 0), 0)),
        flats, noun: nounOf(members.map((m) => m.type)), ids: members.map((m) => m.id),
      } : null,
      ...(typeof h.sun === 'number' ? { sun: { score: h.sun, say: str(h.sun_say) } } : {}),
    });
  }
  return cards;
}

/** A row's km (Card.km): to `measured`, the sorted place or the first; past a limit, to the
 *  first place, in the order of importance, it is past, with that limit. 'none' with no location; null beyond 100 km of
 *  both cities, where no km is said (lib/places.ts distances). A place of several stations names the nearest by the
 *  station's own name ("0,6 km to Station, Mechelen"); a place of centres or of pins, none. */
function kmOf(lat: number | null, lon: number | null, measured: Place, places: Place[]): Card['km'] {
  if (lat === null || lon === null) return 'none';
  if (!distances(lat, lon, [])) return null;
  const far = places.find((p) => p.limitKm !== null && pastLimit(kmTo(p, lat, lon).km, p.limitKm));
  const to = far ?? measured;
  const { km, nearest } = kmTo(to, lat, lon);
  return { km, to: to.name, limitKm: far ? far.limitKm : null, nearest: to.points.length > 1 && nearest?.from === 'station' ? nearest.name : null };
}

/** A home's ads as its parking is read from them (parkingAds), as JSON. */
const PARKING_ADS = `(SELECT json_group_array(json_object('gone', s.gone, 'said', json(${SAID_OF_PARKING('s', 'a')}), 'garage_box', json_extract(s.data, '$.garage_box'),
    'parking_indoor', json_extract(s.data, '$.parking_indoor'), 'parking_outdoor', json_extract(s.data, '$.parking_outdoor')))
  FROM listings s LEFT JOIN ad_parking a ON a.key = s.key WHERE s.property_id = p.id)`;

/** The homes of a page (ids as JSON, ?1) as their rows show them to the hunt ?2, with their sun where the list is by it (`sun`): their facts, its
 *  step and its verdict; the verdict's fit, the judges' standout and facts (in the judge's answer
 *  the run sends as `raw`: schema/verdict.schema.json); and their ads in one array (adsOf). Each
 *  home by its id, its step and verdict by their keys, and its own ads by the index of ads by home,
 *  so a page reads its homes and nothing else. */
const pageHomes = (sun = false): string => `SELECT p.id, p.postcode, p.street, p.number, p.box, ${PAY('p')} AS price, p.price AS alone, p.extras, p.main_photo, p.status, ${stepOf('?2')} AS user_status,
    p.type, p.bedrooms, p.living_m2, p.lat, p.lon, p.address_key, v.tier, v.score, v.at AS verdict_at, v.fit,
    CASE WHEN json_valid(v.raw) THEN CASE WHEN json_type(v.raw, '$.standout') = 'text' THEN json_extract(v.raw, '$.standout') END END AS standout,
    CASE WHEN json_valid(v.raw) THEN CASE WHEN json_type(v.raw, '$.facts') = 'object' THEN json_extract(v.raw, '$.facts') END END AS facts,
    ${COUNTED('v', ['bedrooms', 'living_m2', 'epc_label', 'epc_kwh'])} AS counted,
    (SELECT json_array(${ON_SITE('MIN', 's.epc', 's.')}, COUNT(*), ${ON_SITE('MIN', USES('s.'), 's.')},
        ${ON_SITE('MAX', `CASE json_type(s.data, '$.renovation_obligation') WHEN 'true' THEN 1 WHEN 'false' THEN 0 END`, 's.')})
      FROM listings s WHERE s.property_id = p.id) AS ad, ${PARKING_ADS} AS parking${sun ? ', su.score AS sun, su.say AS sun_say' : ''}
  FROM json_each(?1) j JOIN properties p ON p.id = j.value${sun ? ` ${SUN}` : ''}
  LEFT JOIN verdicts v ON v.property_id = p.id AND v.hunt_id = ?2 AND v.current = 1 AND ${rideNoSql('v')} IS NOT 1`;

/** A home's ads as pageHomes gives them: the best energy label any states, how many there are,
 *  the lowest energy use any states in kWh/m² a year (above zero, as the home's page counts one),
 *  and what they say of a renovation obligation (1: one says there is one; 0: they say there is
 *  none; null: none says). */
function adsOf(ad: unknown): { epc: string | null; ads: number; kwh: number | null; reno: number | null } {
  let v: unknown[] = [];
  try { const parsed: unknown = typeof ad === 'string' ? JSON.parse(ad) : null; if (Array.isArray(parsed)) v = parsed; } catch { /* none */ }
  const [epc, ads, kwh, reno] = v;
  return { epc: typeof epc === 'string' ? epc : null, ads: typeof ads === 'number' ? ads : 0, kwh: num(kwh), reno: reno === 1 || reno === 0 ? reno : null };
}

/** The pairs the rules raised between two of these homes (ids as JSON), other than those he
 *  called two homes: what tells the flats of a building apart (lib/fold.ts flatsOf). Each home's
 *  pairs by the index of pairs (a, b); `+m.b` keeps D1 from trying every b for every a. */
export const LINKS = `SELECT m.a, m.b FROM json_each(?1) j JOIN match_candidates m ON m.a = j.value
  WHERE m.decided IS NOT 'different' AND +m.b IN (SELECT value FROM json_each(?1))`;

/** A home at an address, as its page shows it (pages/address.ts). */
export interface HomeThere {
  id: string; postcode: string | null; street: string | null; number: string | null; box: string | null; price: number | null; extra?: number; extras?: string | null;
  status: string; user_status: string | null; type: string | null; bedrooms: number | null; living_m2: number | null;
  main_photo: string | null; lat: number | null; lon: number | null; epc: string | null; kwh: number | null;
  tier: string | null; score: number | null; first_seen: number;
}
/** An ad of a home there: its portal, its address, whether it is gone, its first photo and agency as the ad says. */
export interface AdThere { key: string; property_id: string; source: string; url: string; gone: number; photo: unknown; agency: unknown }
/** A pair the rules raised between two homes there (Same home?), as it stands. */
export interface PairThere { id: number; a: string; b: string; decided: string | null; ads_a: string; ads_b: string }
/** `two`: the homes there he called two homes, two by two (pages/address.ts: a flat holding two
 *  such homes is not offered the one answer that joins it). */
export interface AtAddress { homes: HomeThere[]; ads: AdThere[]; pairs: PairThere[]; two: Array<[string, string]> }

/** The live homes at one building (a key cut before its box: lib/fold.ts), their ads, the pairs
 *  the rules raised between two of them, and the two of them he called two homes, in one call.
 *  The homes by the index of keys (one_home_per_address): the keys from the building's to the
 *  next one's.
 *
 *  Two homes he called two homes are read from each Two homes of his (and Not this home), by the
 *  homes its ads are in now: his answer is about ads, so it holds for whatever home a merge has
 *  taken them into, whichever two homes the pair was raised between. His answers come by their
 *  index (match_candidates_decided), `CROSS JOIN` keeping them first: without it SQLite starts
 *  from the ads here and builds an index of every pair to find theirs.
 *  `pairs`: the pairs of Same home? between the homes there, and the ones he called two homes, which
 *  only the owner's page reads; without them, every home is a flat of its own. */
export async function homesAt(env: Env, hunt: string, building: string, pairs = true): Promise<AtAddress> {
  const upto = `${building.slice(0, -1)}}`;   // "|" and then "}": every key that starts with the building's
  const h = `(SELECT id FROM properties WHERE merged_into IS NULL AND address_key >= ?1 AND address_key < ?2 AND ${BUILDING('properties')} = ?1)`;
  const [homes, ads, ...same] = await many(env.DB, [
    // Each home with the hunt's step and verdict (?3).
    env.DB.prepare(`SELECT p.id, p.postcode, p.street, p.number, p.box, p.price, p.extra, p.extras, p.status, ${stepOf('?3')} AS user_status, p.type, p.bedrooms, p.living_m2,
        p.main_photo, p.lat, p.lon, p.first_seen, v.tier, v.score, (SELECT MIN(s.epc) FROM listings s WHERE s.property_id = p.id) AS epc,
        (SELECT MIN(CASE WHEN CAST(json_extract(s.data, '$.epc_kwh') AS REAL) > 0 THEN CAST(json_extract(s.data, '$.epc_kwh') AS REAL) END)
           FROM listings s WHERE s.property_id = p.id) AS kwh
      FROM properties p LEFT JOIN verdicts v ON v.property_id = p.id AND v.hunt_id = ?3 AND v.current = 1 WHERE p.id IN ${h}
      ORDER BY p.status <> 'for_sale', p.price IS NULL, ${PAY('p')}, p.first_seen, p.id`).bind(building, upto, hunt),
    env.DB.prepare(`SELECT key, property_id, source, url, gone, json_extract(data, '$.photos[0]') AS photo, json_extract(data, '$.agency') AS agency
      FROM listings WHERE property_id IN ${h} ORDER BY first_seen, key`).bind(building, upto),
    ...(pairs ? [
      env.DB.prepare(`SELECT id, a, b, decided, ads_a, ads_b FROM match_candidates WHERE a IN ${h} AND b IN ${h} ORDER BY id`).bind(building, upto),
      env.DB.prepare(`SELECT DISTINCT la.property_id AS a, lb.property_id AS b FROM match_candidates d
        CROSS JOIN json_each(d.ads_a) ka JOIN listings la ON la.key = ka.value JOIN json_each(d.ads_b) kb JOIN listings lb ON lb.key = kb.value
        WHERE d.decided = 'different' AND la.property_id IN ${h} AND lb.property_id IN ${h}`).bind(building, upto),
    ] : []),
  ]);
  const [found, two] = same;
  return { homes: homes as unknown as HomeThere[], ads: ads as unknown as AdThere[], pairs: (found ?? []) as unknown as PairThere[],
    two: (two ?? []).map((r): [string, string] => [String(r.a), String(r.b)]) };
}

/** The judges' standout as the run sends it (one phrase of 1 to 40 characters), its spaces made
 *  plain; null for anything else, which the fit notes then stand in for. */
export function standoutOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  return text.length >= 1 && text.length <= 40 ? text : null;
}

/** What may catch you out: from the judges' facts (`raw`, schema/verdict.schema.json: the tenancy), from what
 *  the home has for a car (lib/parking.ts parkedOf), and from the ads' own field for a renovation obligation
 *  (`reno`: 1 when an ad says there is one; 0 or null otherwise), which the judges' facts do not carry. A value
 *  outside the contract is not a fact: nothing is said of it. */
export function catchesOf(facts: unknown, reno: unknown, parked: Parked): Catches {
  let f: Json = {};
  try {
    const v = typeof facts === 'string' ? JSON.parse(facts) : null;
    if (v && typeof v === 'object' && !Array.isArray(v)) f = v as Json;
  } catch { /* not a fact */ }
  const until = typeof f.let_until === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(f.let_until) ? f.let_until : null;
  const { place } = parked;
  return { let: f.tenancy === 'let' ? { until } : null, parking: place?.how === 'extra' ? { price: place.price, inside: place.kind === 'closed' } : null, renovation: reno === 1 };
}

/** A home's ads as its parking is read from them (PARKING_ADS), from their JSON. */
function parkingAds(raw: unknown): ParkingAd[] {
  let ads: unknown = null;
  try { ads = JSON.parse(String(raw)); } catch { /* none */ }
  return Array.isArray(ads) ? (ads as Json[]).map((a) => ({ gone: a.gone, data: a, said: saidOf(a.said) })) : [];
}

export interface Tally {
  /** Count homes within the maximum only without their optional garage. */
  tier: string; n: number; type: number; postcode: number; price: number; above: number; beds: number; area: number;
  epc: number; garage: number; parking: number; near: number; kwh: number; place: number; condition: number;
}

/** How many homes match every filter but the verdict, per verdict, and how many of them have
 *  each filtered value unknown. The verdict buttons show the counts; the list, the unknowns. The same
 *  in every order and on every page, so kept once for them all. */
export async function tallyHomes(env: Env, q: ListQuery): Promise<Tally[]> {
  const all = { ...q, sort: 'newest', page: 1 };
  return once(env, listKey('tally', [all]), onOf([all]), () => tallyHomesNow(env, all));
}

async function tallyHomesNow(env: Env, q: ListQuery): Promise<Tally[]> {
  const { sql, args } = listWhere(q, false);
  const res = await env.DB.prepare(
    `SELECT COALESCE(v.tier, 'none') AS tier, COUNT(*) AS n,
            SUM(p.type IS NULL) AS type, SUM(p.postcode IS NULL) AS postcode, SUM(p.price IS NULL) AS price,
            ${q.maxPrice !== null ? `SUM(${PAY('p')} > ${Math.trunc(q.maxPrice)})` : '0'} AS above,
            SUM(p.bedrooms IS NULL) AS beds, SUM(p.living_m2 IS NULL) AS area, SUM(l.epc IS NULL) AS epc,
            ${q.parking !== '' ? `SUM(${PARKING_UNSAID})` : '0'} AS garage, ${q.parking !== '' ? `SUM(${PARKING_UNSAID})` : '0'} AS parking, ${q.places.some((p) => p.limitKm !== null) ? 'SUM(p.lat IS NULL OR p.lon IS NULL)' : '0'} AS near,
            SUM(l.kwh IS NULL) AS kwh, ${q.where?.length ? `SUM(${PLACE} IS NULL)` : '0'} AS place, SUM(${CONDITION_SCORE} IS NULL) AS condition
     ${listFrom(q, false)} ${sql} GROUP BY 1`,
  ).bind(...args).all<Tally>();
  return res.results;
}

/** The postcodes in the data, with how many homes each and where they are (PLACE, null when it
 *  cannot be said): the choices under "Where". */
export async function postcodes(env: Env): Promise<Array<{ postcode: string; n: number; place: string | null }>> {
  return once(env, 'postcodes and places', 'data', async () => (await env.DB.prepare(
    `SELECT postcode, n, ${placeOf('postcode', 'lat', 'lon')} AS place FROM (${POSTCODES}) ORDER BY postcode LIMIT 600`,
  ).all<{ postcode: string; n: number; place: string | null }>()).results);
}

/** How many homes the hunt has reacted to: its answers that stand, by the hunt's index of answers. */
export async function reactedCount(env: Env, hunt: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(DISTINCT property_id) AS n FROM reactions WHERE hunt_id = ? AND undone_at IS NULL`).bind(hunt).first<{ n: number }>();
  return row?.n ?? 0;
}

/** The next home for the hunt to calibrate on: judged for it, still for sale, not yet reacted to
 *  in it, not skipped. The pick cycles a top pick, a borderline one and a confident reject, so he
 *  reacts to the whole range; when a kind has none left it takes the next kind, and at last the
 *  best of any tier. The hunt's verdicts by their index (verdicts_current), in each pick's order. */
export async function calibrationNext(env: Env, hunt: string, reacted: number, skip: string[] = []): Promise<string | null> {
  const skipped = skip.filter((id) => ID.test(id)).slice(0, 80);
  const h = huntSql(hunt);
  const from = `FROM verdicts v JOIN properties p ON p.id = v.property_id
                WHERE v.hunt_id = ${h} AND v.current = 1 AND p.status = 'for_sale' AND p.merged_into IS NULL
                AND NOT EXISTS (SELECT 1 FROM reactions r WHERE r.hunt_id = ${h} AND r.property_id = v.property_id AND r.undone_at IS NULL)
                ${skipped.length ? `AND v.property_id NOT IN (${skipped.map(() => '?').join(', ')})` : ''}`;
  const picks = [
    `SELECT v.property_id AS id ${from} AND v.tier = 'opportunity' ORDER BY v.score DESC, v.property_id LIMIT 1`,
    `SELECT v.property_id AS id ${from} AND v.tier = 'maybe' ORDER BY ABS(v.score - 50), v.property_id LIMIT 1`,
    `SELECT v.property_id AS id ${from} AND v.tier = 'no' ORDER BY v.score, v.property_id LIMIT 1`,
  ];
  const first = picks[reacted % picks.length]!;
  const order = reacted % picks.length === 0
    ? [first, `SELECT v.property_id AS id ${from} ORDER BY v.score DESC, v.property_id LIMIT 1`]
    : [first, ...picks.filter((q) => q !== first), `SELECT v.property_id AS id ${from} ORDER BY v.score DESC, v.property_id LIMIT 1`];
  for (const sql of order) {
    const row = await env.DB.prepare(sql).bind(...skipped).first<{ id: string }>();
    if (row) return row.id;
  }
  return null;
}


/** He accepts or rejects a suggestion. Accepting makes it the newest version of what it is
 *  about, marked as accepted and naming the suggestion; rejecting changes nothing else. Decided,
 *  logged and applied once, however many tabs press the button. Answers what happened: decided now,
 *  already decided, no such proposal, or why it could not be. */
export async function decideProposal(
  env: Env, here: Here, id: string, decision: string, at: number, screen: string | null = null, opts: Tap = {},
): Promise<'decided' | 'already' | 'missing' | 'stale' | 'unsearchable'> {
  const db = env.DB;
  if (decision !== 'accepted' && decision !== 'rejected') throw new Refused(400, 'decision must be accepted or rejected');
  // Another hunt's suggestion is no suggestion here.
  const row = await db.prepare(`SELECT decision, kind, text, base_version FROM proposals WHERE id = ? AND hunt_id = ?`).bind(id, here.hunt)
    .first<{ decision: string | null; kind: string; text: string | null; base_version: number | null }>();
  if (!row) return 'missing';
  if (row.decision !== null) return 'already';
  const kind = row.kind === 'scope' ? 'scopes' : 'preferences';
  const force = await inForce(env, kind, here.hunt);
  // Written for words he has changed since: taking it as it is would undo his newer words.
  if (decision === 'accepted' && (row.base_version === null || row.base_version !== (force.row?.version ?? 0))) return 'stale';
  // A search it would make with a postcode the watcher cannot search: not taken as it is.
  if (decision === 'accepted' && row.kind === 'scope' && row.text !== null) {
    const pcs = (JSON.parse(row.text) as { postcodes?: unknown }).postcodes;
    if (Array.isArray(pcs) && unsearchable(pcs.map(String), (await currentScope(env, here.hunt)).scope.postcodes).length) return 'unsearchable';
  }
  const open = `EXISTS (SELECT 1 FROM proposals WHERE id = ? AND decision IS NULL)`;
  const statements = [...tapped(db, opts.tap, at), act(db, { ...here, at, kind: 'decide', data: { proposal_id: id, decision }, screen }, open, [id])];
  if (decision === 'accepted' && row.text !== null) {
    statements.push(
      kind === 'scopes'
        ? db.prepare(`INSERT INTO scopes (version, at, author, json, proposal_id, hunt_id, person_id) SELECT ?, ?, 'accepted', ?, ?, ?, ? WHERE ${open}`)
          .bind(force.next, at, row.text, id, here.hunt, here.person, id)
        : db.prepare(`INSERT INTO preferences (version, at, author, text, proposal_id, hunt_id, person_id) SELECT ?, ?, 'accepted', ?, ?, ?, ? WHERE ${open}`)
          .bind(force.next, at, row.text, id, here.hunt, here.person, id),
      act(db, { ...here, at, kind: row.kind === 'scope' ? 'scope' : 'prefer', data: { version: force.next }, screen }, open, [id]),
    );
  }
  statements.push(db.prepare(`UPDATE proposals SET decision = ?, decided_at = ? WHERE id = ? AND decision IS NULL`).bind(decision, at, id));
  await db.batch(statements);
  return 'decided';
}

// ---------------------------------------------------------------- his words, his search, his marks

const MAX_PREFERENCES = 20_000;   // characters of his own guidance

export interface Preferences { version: number; at: number; author: string; text: string; proposal_id: string | null }

/** A hunt's guidance before anyone wrote any: nothing, version 0. */
const NO_PREFERENCES: Preferences = { version: 0, at: 0, author: 'start', text: '', proposal_id: null };

/** The hunt's guidance to the judge as it stands: its newest version. */
export async function currentPreferences(env: Env, hunt: string): Promise<Preferences> {
  return (await env.DB.prepare(`SELECT version, at, author, text, proposal_id FROM preferences WHERE hunt_id = ? ORDER BY version DESC LIMIT 1`)
    .bind(hunt).first<Preferences>()) ?? NO_PREFERENCES;
}

/** Every version of the hunt's guidance, newest first: who wrote each and when. */
export async function preferenceVersions(env: Env, hunt: string): Promise<Preferences[]> {
  return (await env.DB.prepare(`SELECT version, at, author, text, proposal_id FROM preferences WHERE hunt_id = ? ORDER BY version DESC LIMIT 50`)
    .bind(hunt).all<Preferences>()).results;
}

/** A version as stored: of a hunt's guidance (`text`) or of its search (`json`). */
interface VersionRow { version: number; at: number; author: string; body: string; proposal_id: string | null }

/** A hunt's version in force of its guidance or of its search (null when it has none yet), and the
 *  number a new version takes. Every hunt's versions are numbered together, a row each, and a run
 *  names the one it used (runs.scope_version): the next is the table's next. Both come from one
 *  statement, so two saves against the same version make the same number, and the table takes it
 *  once (never replaced). */
async function inForce(env: Env, table: 'preferences' | 'scopes', hunt: string): Promise<{ row: VersionRow | null; next: number }> {
  const r = (await env.DB.prepare(table === 'scopes'
    ? `SELECT v.version, v.at, v.author, v.json AS body, v.proposal_id, t.top FROM (SELECT MAX(version) AS top FROM scopes) t
       LEFT JOIN scopes v ON v.version = (SELECT version FROM scopes WHERE hunt_id = ?1 ORDER BY version DESC LIMIT 1)`
    : `SELECT v.version, v.at, v.author, v.text AS body, v.proposal_id, t.top FROM (SELECT MAX(version) AS top FROM preferences) t
       LEFT JOIN preferences v ON v.version = (SELECT version FROM preferences WHERE hunt_id = ?1 ORDER BY version DESC LIMIT 1)`,
  ).bind(hunt).first<Omit<VersionRow, 'version'> & { version: number | null; top: number | null }>())!;
  const row = r.version === null ? null : { version: r.version, at: r.at, author: r.author, body: r.body, proposal_id: r.proposal_id };
  return { row, next: (r.top ?? 0) + 1 };
}

/** A save that named another version than the one in force: nothing was saved. `version` is the one in force. */
export class Newer extends Error {
  version: number;
  constructor(version: number) {
    super(`version ${version} was saved since`);
    this.version = version;
  }
}

/** What a save of his guidance or his search may carry. `base` is the version it was typed
 *  against: the save makes the next version only while that is still the one in force, and
 *  otherwise throws Newer and writes nothing. (The version it would make is base + 1, which the
 *  table takes once, so two saves against the same version cannot both land.) The words are
 *  compared first: words that are the version in force are saved already, whatever version the
 *  save names, and make no new one. */
export type Save = Tap & { proposal?: string | null; as?: Again; base?: number };

/** Write a new version. Another save may have taken that version in the same moment (the
 *  table refuses a version twice: "never replaced"): then nothing of this one
 *  was written, and it is answered like any save against an older version, or as saved when
 *  the words that got there first are these very words. */
async function versioned(env: Env, statements: D1PreparedStatement[], next: number, inForce: () => Promise<{ version: number; same: boolean }>): Promise<{ version: number; made: boolean }> {
  try {
    await env.DB.batch(statements);
    return { version: next, made: true };
  } catch (err) {
    if (!String(err).includes('never replaced')) throw err;
    const now = await inForce();
    if (now.same) return { version: now.version, made: false };
    throw new Newer(now.version);
  }
}

/** He wrote his guidance. It is kept exactly as he wrote it, as a new version; nothing is
 *  tidied, trimmed or reworded. The same words again make no new version. With `proposal`,
 *  he took that suggestion into his editor first: it is decided as `edited` in the same write,
 *  and the version, his, names it (unless it was written for older words: then his editor began
 *  from his own, and the version is simply his). With `as`, he is using an old version again:
 *  the new one keeps saying who wrote the words. Answers the version. */
export async function savePreferences(env: Env, here: Here, text: unknown, at: number, screen: string | null = null, opts: Save = {}): Promise<number> {
  if (typeof text !== 'string' || !text.trim()) throw new Refused(400, 'preferences: there is nothing written');
  if (text.length > MAX_PREFERENCES) throw new Refused(400, `preferences: longer than ${MAX_PREFERENCES} characters`);
  const { row, next } = await inForce(env, 'preferences', here.hunt);
  const now = row ? { version: row.version, at: row.at, author: row.author, text: row.body, proposal_id: row.proposal_id } : NO_PREFERENCES;
  const same = now.text === text;
  if (!same && opts.base !== undefined && opts.base !== now.version) throw new Newer(now.version);
  const edited = await editing(env, here, opts.proposal ?? null, 'preferences', now.version, at, screen, same);
  if (same) {
    if (edited.statements.length) await env.DB.batch([...tapped(env.DB, opts.tap, at), ...edited.statements]);
    return now.version;
  }
  return (await versioned(env, [
    ...tapped(env.DB, opts.tap, at),
    ...edited.statements,
    env.DB.prepare(`INSERT INTO preferences (version, at, author, text, proposal_id, hunt_id, person_id) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(next, at, opts.as?.author ?? 'him', text, opts.as ? opts.as.proposal_id : edited.names, here.hunt, here.person),
    act(env.DB, { ...here, at, kind: 'prefer', data: { version: next }, screen }),
  ], next, async () => { const v = await currentPreferences(env, here.hunt); return { version: v.version, same: v.text === text }; })).version;
}

/** An old version used again: who wrote it, carried to the new version. */
export interface Again { author: string; proposal_id: string | null }

/** The statements that decide a suggestion he saved from: he took it into his editor and saved.
 *  Nothing when there is none; refused when it is not one still open about the same thing. The
 *  decision is `edited`, his own words from it, unless `how.text` is the suggestion's own text,
 *  written for the version in force: what he saves is the suggestion in every field, so it is
 *  `accepted`, and the version is the suggestion's.
 *  `names` is the suggestion the saved version came from: this one, when it was written for the
 *  version in force (`current`), so his editor began from its text; none when it was written for
 *  an older one, where his editor began from his own words. `saved`:
 *  the words he sends are the version in force already; then a suggestion that is decided is
 *  nothing to refuse (the same save, sent twice, decided it the first time). */
async function editing(
  env: Env, here: Here, proposal: string | null, kind: string, current: number, at: number, screen: string | null, saved = false,
  how: { text?: string } = {},
): Promise<{ statements: D1PreparedStatement[]; names: string | null; author: string | null }> {
  if (proposal === null) return { statements: [], names: null, author: null };
  if (!ID.test(proposal)) throw new Refused(400, 'proposal: not an id');
  const row = await env.DB.prepare(`SELECT kind, decision, base_version, text FROM proposals WHERE id = ? AND hunt_id = ?`).bind(proposal, here.hunt)
    .first<{ kind: string; decision: string | null; base_version: number | null; text: string | null }>();
  if (!row || row.kind !== kind) throw new Refused(400, `proposal: no suggestion ${proposal} about ${kind === 'scope' ? 'the search' : 'your guidance'}`);
  if (row.decision !== null && saved) return { statements: [], names: null, author: null };
  if (row.decision !== null) throw new Refused(409, `proposal: ${proposal} is decided already`);
  const fresh = row.base_version === current;
  const decision = fresh && how.text !== undefined && how.text === row.text ? 'accepted' : 'edited';
  const open = `EXISTS (SELECT 1 FROM proposals WHERE id = ? AND decision IS NULL)`;
  return {
    statements: [
      act(env.DB, { ...here, at, kind: 'decide', data: { proposal_id: proposal, decision }, screen }, open, [proposal]),
      env.DB.prepare(`UPDATE proposals SET decision = ?, decided_at = ? WHERE id = ? AND decision IS NULL`).bind(decision, at, proposal),
    ],
    names: fresh ? proposal : null,
    author: decision === 'accepted' ? 'accepted' : null,
  };
}

/** Whether a suggestion was written against other words than the ones in force: the hunt's
 *  guidance, or its search, is no longer the version it names (or it names none). */
async function staleFor(env: Env, hunt: string, kind: string, base: number | null): Promise<boolean> {
  const now = (await env.DB.prepare(kind === 'scope' ? `SELECT version AS v FROM scopes WHERE hunt_id = ? ORDER BY version DESC LIMIT 1`
    : `SELECT version AS v FROM preferences WHERE hunt_id = ? ORDER BY version DESC LIMIT 1`).bind(hunt).first<{ v: number }>())?.v ?? 0;
  return base === null || base !== now;
}

/** A suggestion, whole. */
export interface Suggestion {
  id: string; at: number; kind: string; text: string | null; diff: string; rationale: string | null; decision: string | null; decided_at: number | null;
  /** The version of what it is about that it was written against; null on rows from before. */
  base_version: number | null;
  /** He has set the same thing himself since it was written: it may not be taken as it is. */
  stale: boolean;
}

/** One of the hunt's suggestions; another hunt's is none. */
export async function suggestion(env: Env, hunt: string, id: string): Promise<Suggestion | null> {
  if (!ID.test(id)) return null;
  const row = await env.DB.prepare(`SELECT id, at, kind, text, diff, rationale, decision, decided_at, base_version FROM proposals WHERE id = ? AND hunt_id = ?`)
    .bind(id, hunt).first<Omit<Suggestion, 'stale'>>();
  return row ? { ...row, stale: await staleFor(env, hunt, row.kind, row.base_version) } : null;
}

/** The suggestions about the hunt's guidance or its search that wait, the oldest first: they are
 *  seen one at a time. */
export async function waitingSuggestions(env: Env, hunt: string, kind: string): Promise<Suggestion[]> {
  const res = await env.DB.prepare(`SELECT id, at, kind, text, diff, rationale, decision, decided_at, base_version FROM proposals
                                    WHERE decision IS NULL AND kind = ? AND hunt_id = ? ORDER BY at, id LIMIT 20`).bind(kind, hunt).all<Omit<Suggestion, 'stale'>>();
  return Promise.all(res.results.map(async (r) => ({ ...r, stale: await staleFor(env, hunt, kind, r.base_version) })));
}

/** Each version of a hunt's guidance or search, by the table's number, as the hunt counts it: its first
 *  is its version 1, whatever the table's number. Every hunt's versions are
 *  numbered together in the table (inForce), so Mom's first guidance may be the table's 13th; pages
 *  say the hunt's number, and addresses and forms keep the table's. One read of the hunt's versions
 *  from preferences_hunt or scopes_hunt alone. */
export async function versionsOf(env: Env, hunt: string, table: 'preferences' | 'scopes'): Promise<Map<number, number>> {
  const res = await env.DB.prepare(`SELECT version FROM ${table === 'scopes' ? 'scopes' : 'preferences'} WHERE hunt_id = ? ORDER BY version`).bind(hunt).all<{ version: number }>();
  return new Map(res.results.map((r, i) => [r.version, i + 1]));
}

/** A version as its hunt counts it (versionsOf); a number the hunt does not hold, as it is. */
export const countedAs = (nums: Map<number, number>, version: number): number => nums.get(version) ?? version;

/** One version of the hunt's guidance; another hunt's is none. */
export async function preferenceVersion(env: Env, hunt: string, version: number): Promise<Preferences | null> {
  return env.DB.prepare(`SELECT version, at, author, text, proposal_id FROM preferences WHERE version = ? AND hunt_id = ?`).bind(version, hunt).first<Preferences>();
}

export interface Scope { types: string[]; postcodes: string[]; price_min: number | null; price_max: number | null; bedrooms_min: number | null }
/** The most postcodes a search may hold. */
export const MAX_POSTCODES = 60;
const SCOPE_KEYS = ['types', 'postcodes', 'price_min', 'price_max', 'bedrooms_min'];
const HOME_TYPES = ['house', 'apartment'];

/** What the watcher looks for, checked: exactly these fields, each sensible. */
export function cleanScope(input: unknown): Scope {
  const no = (why: string) => new Refused(400, `search: ${why}`);
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw no('must be an object');
  const v = input as Json;
  const stray = Object.keys(v).find((k) => !SCOPE_KEYS.includes(k));
  if (stray) throw no(`"${stray}" is not part of it`);
  const types = v.types;
  if (!Array.isArray(types) || !types.length || types.some((t) => !HOME_TYPES.includes(t as string))) throw no(`types: one or both of ${HOME_TYPES.join(', ')}`);
  const postcodes = v.postcodes;
  if (!Array.isArray(postcodes) || !postcodes.length || postcodes.length > MAX_POSTCODES || postcodes.some((c) => typeof c !== 'string' || !/^[1-9]\d{3}$/.test(c))) {
    throw no(`postcodes: 1 to ${MAX_POSTCODES} Belgian postcodes of four digits`);
  }
  const amount = (name: string, max: number): number | null => {
    const n = v[name];
    if (n === null || n === undefined) return null;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > max) throw no(`${name}: a whole number up to ${max}, or nothing`);
    return n;
  };
  const [price_min, price_max, bedrooms_min] = [amount('price_min', 10_000_000), amount('price_max', 10_000_000), amount('bedrooms_min', 10)];
  if (price_min !== null && price_max !== null && price_min >= price_max) throw no('the lowest price must be below the highest');
  return { types: HOME_TYPES.filter((t) => types.includes(t)), postcodes: [...new Set(postcodes as string[])].sort(), price_min, price_max, bedrooms_min };
}

export interface ScopeVersion { version: number; at: number; author: string; scope: Scope; proposal_id: string | null }

/** A hunt's search before anyone set one: no place yet, version 0. */
const NO_SCOPE: ScopeVersion = { version: 0, at: 0, author: 'start', scope: { types: [...HOME_TYPES], postcodes: [], price_min: null, price_max: null, bedrooms_min: null }, proposal_id: null };
const scopeOf = (r: { version: number; at: number; author: string; json: string; proposal_id: string | null }): ScopeVersion =>
  ({ version: r.version, at: r.at, author: r.author, scope: JSON.parse(r.json) as Scope, proposal_id: r.proposal_id });

/** What the watcher looks for in the hunt: the newest version of its search. */
export async function currentScope(env: Env, hunt: string): Promise<ScopeVersion> {
  const row = await env.DB.prepare(`SELECT version, at, author, json, proposal_id FROM scopes WHERE hunt_id = ? ORDER BY version DESC LIMIT 1`)
    .bind(hunt).first<{ version: number; at: number; author: string; json: string; proposal_id: string | null }>();
  return row ? scopeOf(row) : NO_SCOPE;
}

/** He set what the watcher looks for. A new version; the same again makes none. With
 *  `proposal`, that suggestion is decided as he saved it (editing): `accepted` when the search
 *  is the suggestion in every field, otherwise `edited`. */
export const saveScope = async (env: Env, here: Here, input: unknown, at: number, screen: string | null = null, opts: Save = {}): Promise<number> =>
  (await writeScope(env, here, input, at, screen, opts)).version;
/** The same, and whether it made that version (`made`): the very search in force makes none, whoever saved it. `more`: what
 *  else the one Save writes, the hunt's places (numbers.ts saveSearch), in the same batch, whole or nothing, its own guard
 *  among them. `back`: the postcodes of a version an Undo puts back, which stay whatever the site's table says of them. */
export async function writeScope(env: Env, here: Here, input: unknown, at: number, screen: string | null = null,
  opts: Save & { more?: D1PreparedStatement[]; back?: string[] } = {}): Promise<{ version: number; made: boolean }> {
  const clean = cleanScope(input);
  const scope = JSON.stringify(clean);
  const { row, next } = await inForce(env, 'scopes', here.hunt);
  const now = row ? scopeOf({ ...row, json: row.body }) : NO_SCOPE;
  // Whatever page it comes from: only a postcode the watcher can search joins it; one in force stays.
  const not = unsearchable(clean.postcodes, [...now.scope.postcodes, ...(opts.back ?? [])]);
  if (not.length) throw new Refused(400, not.map(NOT_SEARCHED).join(' '));
  const same = JSON.stringify(now.scope) === scope;
  if (!same && opts.base !== undefined && opts.base !== now.version) throw new Newer(now.version);
  const edited = await editing(env, here, opts.proposal ?? null, 'scope', now.version, at, screen, same, { text: scope });
  if (same) {
    const rest = [...edited.statements, ...(opts.more ?? [])];
    if (rest.length) await env.DB.batch([...tapped(env.DB, opts.tap, at), ...rest]);
    return { version: now.version, made: false };
  }
  // With more in the batch, the same words saved by another in the same moment are not this Save: the rest of it did not land.
  return versioned(env, [
    ...tapped(env.DB, opts.tap, at),
    ...edited.statements,
    env.DB.prepare(`INSERT INTO scopes (version, at, author, json, proposal_id, hunt_id, person_id) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(next, at, opts.as?.author ?? edited.author ?? 'him', scope, opts.as ? opts.as.proposal_id : edited.names, here.hunt, here.person),
    act(env.DB, { ...here, at, kind: 'scope', data: { version: next }, screen }),
    ...(opts.more ?? []),
  ], next, async () => { const v = await currentScope(env, here.hunt); return { version: v.version, same: !opts.more?.length && JSON.stringify(v.scope) === scope }; });
}

/** The version of the hunt's search the watcher last collected with, and when that run ended: the
 *  newest of the last 20 runs that collected (lastCollect's own definition) whose row of run_hunts
 *  names a version of this hunt's search (a run from before runs named their hunts counts as the owner's hunt's).
 *  A catch-up collects for its hunt alone, so it leaves every other hunt's line as it was. A hunt with a share of 0 is collected by its own catch-up alone:
 *  twenty collecting runs after it, its line says "Not used yet" again, until it is given a share.
 *  A run from before a hunt was made names no search of it, so no floor at its made_at is needed.
 *  The site never infers it from the watcher having read the search.
 *
 *  It reads the runs newest first by runs_started, and each one's row of run_hunts by its key, and
 *  stops at the first that names the search: 4 rows when that is the newest. At most
 *  it reads the last twenty that collected and the runs that only judged between them: budget-rows.test.ts holds it to 200 rows. A hunt with no search
 *  reads nothing: the runs' LIMIT is 0 for it, worked out before their loop (an EXISTS in the WHERE is
 *  not: SQLite checks a subquery there as it goes, and D1 counted 40 rows). CROSS JOIN keeps the runs
 *  the outer loop. */
export interface ScopeUsed { version: number; at: number }

export async function scopeUsed(env: Env, hunt: string): Promise<ScopeUsed | null> {
  const last = await env.DB.prepare(
    `SELECT h.scope_version AS version, COALESCE(r.finished, r.started) AS at
     FROM (SELECT r.id, r.started, r.finished FROM runs r WHERE ${COLLECTED} ORDER BY r.started DESC
           LIMIT CASE WHEN EXISTS (SELECT 1 FROM scopes WHERE hunt_id = ?1) THEN 20 ELSE 0 END) r
     CROSS JOIN run_hunts h ON h.run_id = r.id AND h.hunt_id = ?1
     WHERE h.scope_version IS NOT NULL ORDER BY r.started DESC LIMIT 1`,
  ).bind(hunt).first<{ version: number; at: number }>();
  return last ? { version: last.version, at: last.at } : null;
}

/** Every version of the hunt's search, newest first. */
export async function scopeVersions(env: Env, hunt: string): Promise<ScopeVersion[]> {
  const res = await env.DB.prepare(`SELECT version, at, author, json, proposal_id FROM scopes WHERE hunt_id = ? ORDER BY version DESC LIMIT 50`)
    .bind(hunt).all<{ version: number; at: number; author: string; json: string; proposal_id: string | null }>();
  return res.results.map(scopeOf);
}

/** The version of his guidance, or of his search, a suggestion was written against: required. */
function baseOf(p: Json): number {
  const v = p.base_version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Refused(400, `proposal ${p.id}: base_version must be the version it was written against, a whole number from 1`);
  return v;
}

/** What a suggestion proposes, checked, as it will be stored: the whole text of his preferences,
 *  or the whole search. A suggestion that could not be accepted as it stands is refused. */
function suggested(p: Json): string {
  const kind = oneOf(p.kind, ['preferences', 'scope'], `proposal ${p.id}: kind`);
  const text = need(p, 'text', `proposal ${p.id}`);
  if (kind === 'preferences') {
    if (!text.trim() || text.length > MAX_PREFERENCES) throw new Refused(400, `proposal ${p.id}: text must be 1 to ${MAX_PREFERENCES} characters`);
    return text;
  }
  let scope: unknown;
  try {
    scope = JSON.parse(text);
  } catch {
    throw new Refused(400, `proposal ${p.id}: text must be the proposed search as JSON`);
  }
  return JSON.stringify(cleanScope(scope));
}

/** He marks one side of a home good (1) or bad (-1), or takes the mark back (0). False when
 *  the mark his tap names is no longer the one that stands: nothing is written. Taking back a
 *  mark that is not set is nothing to log: there is no row for it, and only the tap is kept. */
export async function setMark(
  env: Env, here: Here, id: string, category: string, value: 1 | -1 | 0, at: number, screen: string | null = null,
  opts: Tap & Names & { verdict?: string | null } = {},
): Promise<boolean> {
  const guard = await stillStands(env, STANDS.mark('?3'), [id, category, here.hunt], opts.named, `mark:${category}`);
  if (!guard) return false;
  const mark: Action = { ...here, at, kind: 'mark', property: id, verdict: opts.verdict ?? null, data: { category, value }, screen };
  return applied(env.DB, [
    onHome(env.DB, id),
    ...guard,
    ...tapped(env.DB, opts.tap, at, id, `mark:${category}`),
    value === 0 ? act(env.DB, mark, `EXISTS (SELECT 1 FROM marks WHERE property_id = ? AND category = ? AND hunt_id = ?)`, [id, category, here.hunt]) : act(env.DB, mark),
    value === 0
      ? env.DB.prepare(`DELETE FROM marks WHERE property_id = ? AND category = ? AND hunt_id = ?`).bind(id, category, here.hunt)
      : env.DB.prepare(`INSERT INTO marks (property_id, category, value, at, hunt_id, person_id) VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(property_id, category, hunt_id) DO UPDATE SET value = excluded.value, at = excluded.at, person_id = excluded.person_id`)
        .bind(id, category, value, at, here.hunt, here.person),
  ]);
}

/** A hunt's marks on a home as they stand: side → 1 or -1. */
export async function marksOf(env: Env, hunt: string, id: string): Promise<Record<string, number>> {
  const res = await env.DB.prepare(`SELECT category, value FROM marks WHERE property_id = ? AND hunt_id = ? ORDER BY category`).bind(id, hunt).all<{ category: string; value: number }>();
  return Object.fromEntries(res.results.map((r) => [r.category, r.value]));
}

// What the History of the home ?1 in the hunt ?2 reads: the home's own actions of six kinds, and
// those and the notes of the homes joined into it, the newest 200. Each home by the actions' index
// (actions_property), named, so a home's few are found without reading the log by kind, which SQLite
// chose for the OR of the kinds (history-cost.test.ts).
export const HISTORY = `SELECT at, kind, data, property_id, person_id FROM actions INDEXED BY actions_property
  WHERE property_id IN (SELECT ?1 UNION ALL SELECT id FROM properties WHERE merged_into = ?1) AND hunt_id = ?2
    AND (kind IN ('react', 'undo', 'reason', 'status', 'mark', 'unnote') OR (kind = 'note' AND property_id <> ?1))
  ORDER BY id DESC LIMIT 200`;

/** What the hunt's people did on a home, newest first, for its History: their answers, steps and
 *  marks, from the log itself, under this id or the ids of homes found since to be this one; each
 *  with who did it (`person`), which a shared hunt's History says. */
export interface Did { at: number; kind: string; data: Json; property_id?: string | null; person?: string | null }

export async function homeHistory(env: Env, hunt: string, id: string): Promise<Did[]> {
  const res = await env.DB.prepare(HISTORY).bind(id, hunt).all<{ at: number; kind: string; data: string; property_id: string | null; person_id: string }>();
  return res.results.map((r) => ({ at: r.at, kind: r.kind, data: parseObject(r.data), property_id: r.property_id, person: r.person_id }));
}

/** A verdict of the hunt's judge by its id, current or not: what the judge said when the answer was given. Another hunt's: none. */
export async function verdictById(env: Env, hunt: string, id: string): Promise<{ tier: string; score: number; current: number } | null> {
  return env.DB.prepare(`SELECT tier, score, current FROM verdicts WHERE id = ? AND hunt_id = ?`).bind(id, hunt).first<{ tier: string; score: number; current: number }>();
}

export interface HealthRow {
  run_id: string; kind: string; started: number; finished: number | null; status: string; summary: string | null;
  source: string | null; requests: number | null; results: number | null; parse_failures: number | null;
  blocks: number | null; outcome: string | null; detail: string | null;
  seen: number | null; read: number | null; page: number | null;   // page: 1 when a failing page of it was kept
  cells: number | null; covered: number | null; missed: number | null; checked: number | null; gone: number | null;   // the gone rule
  /** How many homes the run judged, a home once in each hunt that judged it: what a run that read
   *  no source did, in his words. */
  judged: number;
  /** The same, hunt by hunt, oldest hunt first: one entry for a run that judged in one hunt. */
  hunts: Array<{ name: string; judged: number }>;
  /** What its upkeep did, a step by its name, as the run said it (JSON), or null. */
  steps: string | null;
}

/** The last 14 runs, a row per source. How many homes a run judged is counted once a run, hunt by
 *  hunt, from that run's verdicts alone (verdicts_run): counted in a
 *  subquery SQLite folded into the join, it was counted again for each source of the run, each
 *  time by reading every verdict. */
export async function healthRows(env: Env): Promise<HealthRow[]> {
  const res = await env.DB.prepare(
    `WITH r AS MATERIALIZED (
       SELECT t.*, (SELECT json_group_array(json_array(u.name, u.made_at, c.n)) FROM (
           SELECT v.hunt_id, COUNT(DISTINCT v.property_id) AS n FROM verdicts v WHERE v.run_id = t.id GROUP BY v.hunt_id) c
         JOIN hunts u ON u.id = c.hunt_id) AS judged_by
       FROM (SELECT * FROM runs ORDER BY started DESC LIMIT 14) t)
     SELECT r.id AS run_id, r.kind, r.started, r.finished, r.status, r.summary, r.steps, h.source, h.requests, h.results, h.parse_failures,
            h.blocks, h.outcome, h.detail, h.seen, h.read, h.cells, h.covered, h.missed, h.checked, h.gone,
            (SELECT 1 FROM failed_pages f WHERE f.run_id = r.id AND f.source = h.source) AS page, r.judged_by
     FROM r LEFT JOIN source_health h ON h.run_id = r.id ORDER BY r.started DESC, h.source`,
  ).all<Omit<HealthRow, 'judged' | 'hunts'> & { judged_by: string | null }>();
  return res.results.map(({ judged_by, ...row }) => {
    const by = (JSON.parse(judged_by ?? '[]') as Array<[string, number, number]>).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
    return { ...row, judged: by.reduce((n, h) => n + h[2], 0), hunts: by.map(([name, , judged]) => ({ name, judged })) };
  });
}

// ---------------------------------------------------------------- his answers, and a home's facts

/** A home `p` the hunt `h` has not turned away: not passed on, and its latest answer that stands
 *  is not "Not for me". The one rule for every list of homes still the hunt's to look at: its list
 *  on the home screen, and its other homes on a map's wider view (lib/place.ts). */
export const notTurnedAway = (h: string) => `COALESCE(${stepOf(h)}, '') <> 'passed' AND ${notTurnedDown(h)}`;

/** An answer, and who gave it (`person`): the panel names it when it is someone else's. */
export interface Reaction { id: number; at: number; thumb: number; because: string | null; reason: string | null; verdict_id: string | null; person: string }

/** The answers among what counts for a home (counted): its page says whose stands when
 *  it is not the one lit there. */
export async function answersThatCount(env: Env, hunt: string, id: string): Promise<Array<{ id: string; thumb: number }>> {
  const res = await env.DB.prepare(`SELECT c.id, c.thumb FROM (${counted('?1', '?2')}) c WHERE c.thumb IS NOT NULL`).bind(id, hunt).all<{ id: string; thumb: number }>();
  return res.results;
}

/** The hunt's latest answer to a home that was not taken back, or null. */
export async function latestReaction(env: Env, hunt: string, id: string): Promise<Reaction | null> {
  return env.DB.prepare(`SELECT id, at, thumb, because, reason, verdict_id, person_id AS person FROM reactions WHERE property_id = ? AND hunt_id = ? AND undone_at IS NULL
                         ORDER BY at DESC, id DESC LIMIT 1`).bind(id, hunt).first<Reaction>();
}

/** Undo his latest answer to a home, and only that one: `at` names it, so a second tap on an
 *  Undo already done changes nothing and leaves no row. The answer is kept, marked undone, and
 *  from then on counts nowhere. `how` says which way, in the log and on the row:
 *  - `take-back`, the lit answer tapped again: he takes it back from then on. His status goes
 *    back to what it was before the answer: the first status change since the answer says what it
 *    changed from ("Worth a visit" set Watching, then he chose Offer made: this puts back what was
 *    there before either). An answer that took the place of another goes back further, to the
 *    status before the answer it replaced, since that one is taken back too.
 *  - `undo`, the Undo beside a fresh answer: that tap is taken back as if he had never made it. The answer it replaced, if any, is his answer again (`restores`
 *    in the log), his status goes back to what it was just before the tap, and for which answers
 *    count on a joined home the answer was never said (SAID_ON, spokenFor).
 *  A status not changed since is left alone; except that a step never outlives the yes it hung
 *  on: when no answer stands afterwards, the home has no step either (Watching, Visiting, Offer
 *  made go; Passed, which is no step, stays). Answers whether anything was undone; false too
 *  when a guard failed the write (what the tap named changed, or the home was merged away). */
export async function undoReaction(
  env: Env, here: Here, id: string, at: number, now: number, screen: string | null = null,
  opts: Tap & { guard?: D1PreparedStatement[]; how?: 'undo' | 'take-back'; over?: string } = {},
): Promise<boolean> {
  const db = env.DB;
  // Everything the walk below needs, read once, of this hunt alone: however often it changed its
  // mind on this home, taking an answer back costs the same.
  const [latest, current, log, answers] = await Promise.all([
    latestReaction(env, here.hunt, id),
    stepNow(env, here.hunt, id),
    db.prepare(`SELECT id, at, kind, data FROM actions WHERE property_id = ? AND hunt_id = ? AND kind IN ('react', 'undo', 'status') ORDER BY id`).bind(id, here.hunt)
      .all<{ id: number; at: number; kind: string; data: string }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM reactions WHERE property_id = ? AND hunt_id = ? AND undone_at IS NULL`).bind(id, here.hunt).first<{ n: number }>(),
  ]);
  if (!latest || latest.at !== at) return false;
  // Undo is only ever your own answer's: someone else's is taken back by answering the question (takeBack).
  if ((opts.how ?? 'take-back') === 'undo' && latest.person !== here.person) return false;
  // The log is the record: the answer's own row, then the first status change after it. An
  // answer that took the place of another (an undo in the same tap) goes back further: to the
  // status before the answer it replaced, since that one is taken back too.
  const did = log.results;
  const firstAfter = (at: number) => {
    let react = -1;
    for (const r of did) if (r.kind === 'react' && r.at === at) react = r.id;      // the last such row: they come in order
    return react < 0 ? undefined : did.find((r) => r.kind === 'status' && r.id > react);
  };
  const replaced = (at: number) => {
    let last: { data: string } | undefined;
    for (const r of did) if (r.kind === 'undo' && r.at === at) last = r;
    return last;
  };
  // Your own answer that took the place of someone else's in its tap, taken back, gives
  // theirs back as an Undo does: taken back alone, it would take theirs with it,
  // unasked, which only the question may do. Its log and its row say 'undo'.
  const swap = replaced(latest.at), swapped = swap ? parseObject(swap.data) : {};
  const overTheirs = latest.person === here.person && swapped.how === 'answer' && typeof swapped.over === 'string' && swapped.over !== here.person;
  const how = (opts.how ?? 'take-back') === 'take-back' && overTheirs ? 'undo' : opts.how ?? 'take-back';
  const priorOf = (at: number) => { const r = replaced(at); const prev = r ? parseObject(r.data).reaction_at : null; return typeof prev === 'number' && prev < at ? prev : null; };
  // An Undo puts back the answer this one replaced in its own tap: the one it marked undone then.
  const restores = how === 'undo' ? priorOf(latest.at) : null;
  let before: string | null | undefined;
  for (let at: number | null = latest.at, steps = 0; at !== null && steps < 10; steps++) {
    const since = firstAfter(at);
    if (since) before = (parseObject(since.data).from as string | null | undefined) ?? null;
    at = how === 'undo' ? null : priorOf(at);       // an Undo goes back to just before its own tap
  }
  let to = before === undefined ? current : before;
  if ((answers?.n ?? 1) <= 1 && restores === null && to !== null && STEPS.includes(to)) to = null;      // no answer will stand: no step
  const live = `EXISTS (SELECT 1 FROM reactions WHERE id = ? AND undone_at IS NULL)`;
  // The answer this takes back must still stand when it is written. One from another tab that
  // lands between this look and this write has taken its place: then nothing is written, and the
  // Undo is told it was not applied, not answered as stored with nothing taken back.
  const stands = db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE NOT ${live}`).bind(latest.id);
  const statements = [onHome(db, id), stands, ...(opts.guard ?? []), ...tapped(db, opts.tap, now, id, 'answer'),
    act(db, { ...here, at: now, kind: 'undo', property: id, data: { reaction_at: latest.at, how, restores, ...(opts.over ? { over: opts.over } : {}) }, screen }, live, [latest.id])];
  if (to !== current) {
    statements.push(
      act(db, { ...here, at: now, kind: 'status', property: id, data: { from: current, to, cause: 'undo' }, screen }, live, [latest.id]),
      stepStatement(db, here, id, to, now, live, [latest.id]),
    );
  }
  if (restores !== null) {
    statements.push(db.prepare(`UPDATE reactions SET undone_at = NULL, undone_by = NULL WHERE id = (
        SELECT id FROM reactions WHERE property_id = ? AND hunt_id = ? AND at = ? AND undone_at = ? ORDER BY id DESC LIMIT 1) AND ${live}`)
      .bind(id, here.hunt, restores, latest.at, latest.id));
  }
  statements.push(db.prepare(`UPDATE reactions SET undone_at = ?, undone_by = ? WHERE id = ? AND undone_at IS NULL`).bind(now, how, latest.id),
    changed(db, 'answers', here.hunt));
  return applied(db, statements);
}

/** The lit answer, tapped again: taken back. False when what the tap names is no longer what stands:
 *  nothing is written. When it names a state in which no answer stands (taken back with Undo a moment
 *  before), there is nothing to take back and that is what was asked for; the tap is kept all the
 *  same, so the tap after it can name it. Someone else's answer is taken back only when the tap names
 *  them (`over`: the question's "Take back Mom’s answer"); otherwise nothing is written and
 *  the answer is 'ask', for the page to ask. Its log names whose it was. */
export async function takeBack(env: Env, here: Here, id: string, now: number, screen: string | null = null, opts: Tap & Names & { over?: string } = {}): Promise<boolean | 'ask'> {
  const [guard, latest] = await Promise.all([stillStands(env, STANDS.answer('?2'), [id, here.hunt], opts.named, 'answer'), latestReaction(env, here.hunt, id)]);
  if (!guard) return false;
  if (!latest) return applied(env.DB, [onHome(env.DB, id), ...guard, ...tapped(env.DB, opts.tap, now, id, 'answer')]);
  const theirs = latest.person !== here.person;
  if (theirs && opts.over !== latest.person) return 'ask';
  return undoReaction(env, here, id, latest.at, now, screen, { tap: opts.tap, guard, how: 'take-back', over: theirs ? latest.person : undefined });
}

/** The Undo beside a take-back of someone else's answer: their answer stands again, at its
 *  own time, as theirs (`restored_at` now, so what stands moves on), and the step goes back to
 *  what the take-back found. Only while that take-back, this person's, is still the last change to the
 *  answer: the batch holds it, and false when it no longer does, with nothing written. Logged as an
 *  undo, `give-back`, naming whose; the run reads neither. */
export async function giveBack(env: Env, here: Here, id: string, reactionAt: number, now: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  const db = env.DB;
  // ?1 the home, ?2 the hunt, ?3 the answer's time, ?4 who gives it back.
  const row = await db.prepare(
    `SELECT r.id, r.person_id, r.undone_at, (SELECT step FROM steps WHERE hunt_id = ?2 AND property_id = ?1) AS step_now,
       (SELECT json_extract(a.data, '$.from') FROM actions a WHERE a.hunt_id = ?2 AND a.property_id = ?1 AND a.kind = 'status' AND a.at = r.undone_at
          AND a.person_id = ?4 AND json_extract(a.data, '$.cause') = 'undo' ORDER BY a.id DESC LIMIT 1) AS step_was,
       EXISTS (SELECT 1 FROM actions a WHERE a.hunt_id = ?2 AND a.property_id = ?1 AND a.kind = 'status' AND a.at = r.undone_at
          AND a.person_id = ?4 AND json_extract(a.data, '$.cause') = 'undo') AS stepped,
       EXISTS (SELECT 1 FROM actions a WHERE a.hunt_id = ?2 AND a.property_id = ?1 AND a.kind = 'undo' AND a.at = r.undone_at AND a.person_id = ?4
          AND json_extract(a.data, '$.how') = 'take-back' AND json_extract(a.data, '$.reaction_at') = r.at) AS theirs
     FROM reactions r WHERE r.property_id = ?1 AND r.hunt_id = ?2 AND r.at = ?3 AND r.undone_by = 'take-back' AND r.person_id <> ?4
     ORDER BY r.id DESC LIMIT 1`,
  ).bind(id, here.hunt, reactionAt, here.person).first<{ id: number; person_id: string; undone_at: number; step_now: string | null; step_was: string | null; stepped: number; theirs: number }>();
  if (!row || !row.theirs) return false;
  // Still the last change: taken back, then, by that take-back, and no answer standing since.
  const still = db.prepare(`INSERT INTO stood_guard (changed_since_he_tapped) SELECT NULL WHERE NOT (
      EXISTS (SELECT 1 FROM reactions WHERE id = ?3 AND undone_by = 'take-back' AND undone_at = ?4)
      AND NOT EXISTS (SELECT 1 FROM reactions WHERE property_id = ?1 AND hunt_id = ?2 AND undone_at IS NULL)
      AND (${answerStands('?2')}) = ?4)`).bind(id, here.hunt, row.id, row.undone_at);
  const statements = [onHome(db, id), still, ...tapped(db, opts.tap, now, id, 'answer'),
    act(db, { ...here, at: now, kind: 'undo', property: id, data: { reaction_at: reactionAt, how: 'give-back', restores: reactionAt, over: row.person_id }, screen })];
  if (row.stepped && row.step_was !== row.step_now) {
    statements.push(
      act(db, { ...here, at: now, kind: 'status', property: id, data: { from: row.step_now, to: row.step_was, cause: 'undo' }, screen }),
      stepStatement(db, here, id, row.step_was, now),
    );
  }
  statements.push(db.prepare(`UPDATE reactions SET undone_at = NULL, undone_by = NULL, restored_at = ?2 WHERE id = ?1`).bind(row.id, now),
    changed(db, 'answers', here.hunt));
  return applied(db, statements);
}

/** Undo beside a fresh answer, which names that answer by its time. 'undone' now; 'nothing'
 *  when no answer stands any more, or the one standing is what an Undo of this answer put back
 *  with nothing changed since (a second tap on it: nothing to say; the tap is kept so the one
 *  after it can name it); 'another' when a different answer stands, which is left alone;
 *  'elsewhere' when the page it came from was of an ad since joined to this home (`drawnHere`
 *  false): the answer it names stays on that ad, as History, and nothing is written; 'moved'
 *  when the home was merged into another meanwhile, where the Undo is tried again. */
export async function undoNamed(
  env: Env, here: Here, id: string, at: number, now: number, screen: string | null = null, opts: Tap = {}, drawnHere = true,
): Promise<'undone' | 'nothing' | 'another' | 'elsewhere' | 'moved'> {
  if (await undoReaction(env, here, id, at, now, screen, { ...opts, how: 'undo' })) return 'undone';
  if (await latestReaction(env, here.hunt, id)) {
    // Taken back by an Undo that is still his last change to the answer: what stands is what that
    // Undo put back, which is what this tap asks for too.
    const same = await env.DB.prepare(`SELECT 1 AS x FROM reactions WHERE property_id = ?1 AND hunt_id = ?3 AND at = ?2 AND undone_by = 'undo' AND undone_at = (${answerStands('?3')})`)
      .bind(id, at, here.hunt).first();
    if (!same) return 'another';
  }
  if (!drawnHere) return 'elsewhere';
  return (await applied(env.DB, [onHome(env.DB, id), ...tapped(env.DB, opts.tap, now, id, 'answer')])) ? 'nothing' : 'moved';
}

/** The one-tap reason for his latest answer to a home. It must be a reason for that answer.
 *  False when the home was merged away meanwhile, and its answer with it: nothing is written. */
export async function setLatestReason(env: Env, here: Here, id: string, reason: string, now: number, screen: string | null = null, opts: Tap = {}): Promise<boolean> {
  const latest = await latestReaction(env, here.hunt, id);
  if (!latest) {
    if (await mergedInto(env, id)) return false;
    throw new Refused(400, 'reason: you need to answer on this home before you can give a reason');
  }
  if (latest.person !== here.person) return false;   // a reason is only ever your own answer's: nothing written
  if (!reasonsFor(latest.thumb).includes(reason)) {
    throw new Refused(400, `reason: ${JSON.stringify(reason)} does not explain a ${latest.thumb === 1 ? 'yes' : 'no'}; it is one of ${reasonsFor(latest.thumb).join(', ')}`);
  }
  return applied(env.DB, [
    onHome(env.DB, id),
    ...tapped(env.DB, opts.tap, now),
    act(env.DB, { ...here, at: now, kind: 'reason', property: id, data: { reason, reaction_at: latest.at }, screen }),
    env.DB.prepare(`UPDATE reactions SET reason = ? WHERE id = ?`).bind(reason, latest.id),
  ]);
}

export interface HomeFacts {
  calibrated: boolean; judged: boolean; reacted: number;
  firstWaiting: { id: string; kind: string; diff: string; rationale: string | null } | null;
}

/** Whether the hunt has taught it its taste, whether it has judged a home yet (there is nothing
 *  to teach it on before its first verdict: no Finish, no task on Today), and on how many homes the
 *  hunt has answered: what the rail, Today and the taste page say. The answers are counted only while
 *  the hunt is not taught, in the same one statement: once taught,
 *  the rail and Today say "Done" and read none of them. The taste page counts them always (`counted`),
 *  for its line and its picks; any other reader gets 0 for a hunt taught. */
export async function tasteFacts(env: Env, hunt: string, counted = false): Promise<{ calibrated: boolean; judged: boolean; reacted: number; members?: number }> {
  const taste = await env.DB.prepare(`SELECT h.calibrated_at IS NOT NULL AS calibrated, EXISTS (SELECT 1 FROM verdicts WHERE hunt_id = ?1 AND current = 1) AS judged,
      CASE WHEN h.calibrated_at IS NULL OR ?2 THEN (SELECT COUNT(DISTINCT property_id) FROM reactions WHERE hunt_id = ?1 AND undone_at IS NULL) END AS reacted,
      CASE WHEN ?2 THEN (SELECT COUNT(*) FROM members WHERE hunt_id = ?1 AND removed_at IS NULL) END AS members
    FROM hunts h WHERE h.id = ?1`).bind(hunt, counted ? 1 : 0).first<{ calibrated: number; judged: number; reacted: number | null; members: number | null }>();
  return { calibrated: taste?.calibrated === 1, judged: taste?.judged === 1, reacted: taste?.reacted ?? 0, ...(taste?.members == null ? {} : { members: taste.members }) };
}

/** What the home screen and Settings say besides the homes, for the hunt. */
export async function homeFacts(env: Env, hunt: string): Promise<HomeFacts> {
  const db = env.DB;
  // Both statements are made before either is waited for: a statement that cannot be
  // made throws here, before there is a promise for nobody to wait on.
  const [first, taste] = await Promise.all([
    db.prepare(`SELECT id, kind, diff, rationale FROM proposals WHERE decision IS NULL AND hunt_id = ? ORDER BY at, id LIMIT 1`).bind(hunt)
      .first<{ id: string; kind: string; diff: string; rationale: string | null }>(),
    tasteFacts(env, hunt),
  ]);
  return { ...taste, firstWaiting: first ?? null };
}

/** Which of these homes the hunt has reacted to at all: by its index of answers. */
export async function reactedAmong(env: Env, hunt: string, ids: string[]): Promise<Set<string>> {
  const some = ids.slice(0, 90); // D1 binds at most 100 values a statement
  if (!some.length) return new Set();
  const res = await env.DB.prepare(`SELECT DISTINCT property_id FROM reactions WHERE hunt_id = ? AND undone_at IS NULL AND property_id IN (${some.map(() => '?').join(', ')})`)
    .bind(hunt, ...some).all<{ property_id: string }>();
  return new Set(res.results.map((r) => r.property_id));
}

// ---------------------------------------------------------------- where a home sits among the others

// The homes on the hunt `h`'s list, as the home screen shows them: its opportunity or maybe, not
// merged away, not gone, not passed on, and not one whose latest answer of its is "Not for me".
const onHisList = (h: string) => `v.hunt_id = ${h} AND v.current = 1 AND v.tier IN ('opportunity', 'maybe') AND p.merged_into IS NULL AND p.status = 'for_sale'
  AND ${notTurnedAway(h)}`;

/** Where a score sits among his other homes: how many score lower, the same and higher; how
 *  many fall in each 5-point bucket (20 of them, 100 counted in the last); and, when there are
 *  few enough to mark one by one, their scores. The database counts; no list of homes comes back. */
export interface Spread { n: number; lower: number; same: number; higher: number; buckets: number[]; scores: number[] | null }
export const FEW_SCORES = 40;

/** Every home on the hunt's list with its score, the lowest first: what each home's page sets its
 *  own score among. Worked out once per change of the data or the answers (lib/cache.ts), per hunt. */
export async function scoresOnHisList(env: Env, hunt: string): Promise<Array<[string, number]>> {
  return once(env, ofHunt(hunt, 'scores'), 'answers', async () => (await env.DB.prepare(
    `SELECT p.id, v.score FROM verdicts v JOIN properties p ON p.id = v.property_id WHERE ${onHisList(huntSql(hunt))} ORDER BY v.score, p.id`,
  ).all<{ id: string; score: number }>()).results.map((r): [string, number] => [String(r.id), Number(r.score)]));
}

export async function scoreSpread(env: Env, hunt: string, id: string, score: number): Promise<Spread> {
  const others = (await scoresOnHisList(env, hunt)).filter(([home]) => home !== id).map(([, s]) => s);
  const counts = Array.from({ length: 20 }, () => 0);
  let lower = 0, same = 0, higher = 0;
  for (const s of others) {
    if (s < score) lower++;
    else if (s === score) same++;
    else higher++;
    counts[Math.min(Math.trunc(s / 5), 19)]! += 1;   // as SQLite's MIN(score / 5, 19): whole numbers
  }
  const n = others.length;
  return { n, lower, same, higher, buckets: counts, scores: n > 0 && n <= FEW_SCORES ? others.slice(0, FEW_SCORES) : null };
}

/** Price per m² of the homes a home is compared with: the same postcode when it has at least
 *  five, else the town's postcodes, else every home. Counted by the database: how many, the
 *  lowest, the highest, how many in each of 20 equal steps between them, and, for a set of 30
 *  or fewer, each value. A price or area that is not a plausible number is left out. */
export interface PriceSpread { scope: 'postcode' | 'town' | 'all'; n: number; min: number; max: number; buckets: number[]; values: number[] | null }
export const FEW_PRICES = 30;
export const PLAUSIBLE = `merged_into IS NULL AND price > 0 AND price < 100000000 AND living_m2 > 0 AND living_m2 < 10000`;

/** Every home with a plausible price and area: its postcode and its price per m², in the order
 *  the table holds them. Worked out once per change of the data (lib/cache.ts). */
export async function pricesPerM2(env: Env): Promise<Array<[string, string | null, number]>> {
  return once(env, 'prices', 'data', async () => (await env.DB.prepare(
    `SELECT id, postcode, (CAST(price AS REAL) / living_m2) AS v FROM properties WHERE ${PLAUSIBLE} ORDER BY rowid`,
  ).all<{ id: string; postcode: string | null; v: number }>()).results.map((r): [string, string | null, number] => [String(r.id), r.postcode, Number(r.v)]));
}

export async function priceSpread(env: Env, id: string, postcode: string | null, town: string[]): Promise<PriceSpread | null> {
  const pc = postcode ?? '';
  const inTown = town.length ? town.slice(0, 60) : [pc];
  const all = (await pricesPerM2(env)).filter(([home]) => home !== id);
  if (!all.length) return null;
  const here = (p: string | null) => p === pc;
  const near = (p: string | null) => p !== null && inTown.includes(p);
  const scope: 'postcode' | 'town' | 'all' = pc && all.filter(([, p]) => here(p)).length >= 5 ? 'postcode'
    : pc && all.filter(([, p]) => near(p)).length >= 5 ? 'town' : 'all';
  const values = all.filter(([, p]) => (scope === 'postcode' ? here(p) : scope === 'town' ? near(p) : true)).map(([, , v]) => v);
  const n = values.length;
  if (n === 0) return null;
  let lo = values[0]!, hi = values[0]!;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const step = hi > lo ? (hi - lo) / 20 : 1;
  const buckets = Array.from({ length: 20 }, () => 0);
  for (const v of values) buckets[Math.min(Math.trunc((v - lo) / step), 19)]! += 1;   // as SQLite's CAST(... AS INTEGER)
  return { scope, n, min: lo, max: hi, buckets, values: n <= FEW_PRICES ? values : null };
}

export interface Shortlisted { id: string; postcode: string | null; street: string | null; number: string | null; box: string | null; user_status: string }

/** The homes the hunt has shortlisted: watching, visiting or with an offer made, the latest step
 *  first. By the shortlist's own index (steps_shortlist), in its order. */
export async function shortlisted(env: Env, hunt: string): Promise<Shortlisted[]> {
  const res = await env.DB.prepare(
    `SELECT p.id, p.postcode, p.street, p.number, p.box, s.step AS user_status FROM steps s JOIN properties p ON p.id = s.property_id
     WHERE s.hunt_id = ? AND s.step IN ('watching', 'visiting', 'offer') AND p.merged_into IS NULL
     ORDER BY s.at DESC, s.property_id LIMIT 20`,
  ).bind(hunt).all<Shortlisted>();
  return res.results;
}

/** Runs started in each of the given days (each `[start, end)`), counted by status: done,
 *  failed, and anything else, which has not finished. The database counts, so a busy week
 *  loses nothing. */
export interface DayRuns { start: number; done: number; failed: number; running: number }

export async function runsByDay(env: Env, days: Array<[number, number]>): Promise<DayRuns[]> {
  const cases = days.map(([a, b], i) => `WHEN started >= ${Math.floor(a)} AND started < ${Math.floor(b)} THEN ${i}`).join(' ');
  const res = await env.DB.prepare(
    `SELECT CASE ${cases} END AS d, status, COUNT(*) AS n FROM runs WHERE started >= ? AND started < ? GROUP BY d, status`,
  ).bind(Math.floor(days[0]![0]), Math.floor(days[days.length - 1]![1])).all<{ d: number | null; status: string; n: number }>();
  const out: DayRuns[] = days.map(([start]) => ({ start, done: 0, failed: 0, running: 0 }));
  for (const r of res.results) {
    if (r.d === null || !out[Number(r.d)]) continue;
    const day = out[Number(r.d)]!;
    if (r.status === 'done') day.done += Number(r.n);
    else if (r.status === 'failed') day.failed += Number(r.n);
    else day.running += Number(r.n);
  }
  return out;
}
