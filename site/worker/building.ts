// Same home?, one question an address, its homes side by side. Where two or more
// pairs that wait are between homes at one address, the stack asks once: every home they name is
// a column, sorted so that homes alike stand together, and between each two neighbours he says
// one flat (=), two flats (≠) or nothing. What he says becomes his answer to each pair, as the
// pair's own page takes it (same.ts answerEach): one click a pair in the log, each with its own
// guards, and the screen he saw kept with each click (`building`). Nothing is rewritten, and
// nothing is suggested: no seam is filled in, no button marked.
//
// What his seams say (`plan`): ads joined by = all the way are one flat, Same home. Two flats
// either side of one ≠, or two flats each closed off on both sides (by ≠ or the end of the row),
// are Two homes. Anything else is not said, and the pair waits. Where something keeps two
// neighbours apart already (his Two homes, the run's facts, his Not sure), the seam is ≠ and
// cannot be changed here; nor can = make one flat of homes that something keeps apart, or of
// homes no pair links. The page's script runs this very function, so the page and the server
// never disagree about what a Save stores.
//
// An address with one pair that waits, a pair between two addresses, and a pair one of whose
// sides is in two homes keep the pair's own screen. The stack counts screens.

import type { Env } from './env.ts';
import { many } from './lib/db.ts';
import { BUILDING } from './lib/fold.ts';
import { MOST_COLUMNS, type Screen } from './lib/screens.ts';
import { adsOf, answerEach, waitingState, worldOf, worldStatements, type Ad, type Home, type Json, type Named, type PairRow, type Said, type World } from './same.ts';
/** The most pairs one request answers or takes back: each is its own answer (answerPair), two calls
 *  to the database or more; with the screen read and drawn again, within his 20 a tap (budget.test.ts). */
export const PAIRS_A_STEP = 4;
/** The most clicks one request takes back: taking a join apart reads the home it is in, and the
 *  address it gives back, before it writes (same.ts apart), so three, not four (22 calls measured). */
export const UNDO_A_STEP = 3;
/** Where he answered from, as his clicks record it. */
export const AT_BUILDING = 'building';

// ---------------------------------------------------------------- the screens of the stack

/** The screens of the stack (lib/screens.ts), with the pairs that wait: one read, kept once per change. */
export async function waitingScreens(env: Env): Promise<Screen[]> {
  return (await waitingState(env)).screens;
}

// ---------------------------------------------------------------- one address, read

/** What holds between two homes of an address: w a pair of the screen waits between them; t he
 *  answered Two homes; f the run's facts settled them as two homes; u he was not sure, or took his
 *  answer back (only he joins those); - nothing. One character, so the page carries them as text. */
export type Tie = 'w' | 't' | 'f' | 'u' | '-';
const RANK: Record<Tie, number> = { '-': 0, w: 1, u: 2, f: 3, t: 4 };

/** A home at the address that a pair of the screen names: the home as it is now, its ads, its energy use. */
export interface Column { home: Home; ads: Ad[]; epc: string | null; kwh: number | null }

/** An address's screen: its columns in the order shown, the pairs it asks (by their columns,
 *  x before y), what holds between each two columns (`ties[x][y]`), and the rule of the facts that
 *  keep two apart (`rules`, by "x-y"). */
export interface AtBuilding { key: string; columns: Column[]; pairs: Array<{ pair: PairRow; x: number; y: number }>; ties: string[]; rules: Map<string, string> }

/** What is read of an address: every pair raised between two of its homes (whatever became of
 *  them since), the homes their ads are in now with those ads, and each such home's energy use. */
export interface BuildingRead { key: string; world: World; energy: Map<string, { epc: string | null; kwh: number | null }> }

/** Every home ever stored at the address (merged into another since, or not), by its building key: ?1 the key, ?2 just past it. */
const HOMES_AT = `(SELECT id FROM properties WHERE address_key >= ?1 AND address_key < ?2 AND ${BUILDING('properties')} = ?1)`;

/** The statements that read an address (one call with whatever else the request reads). */
export function buildingStatements(db: D1Database, key: string): D1PreparedStatement[] {
  const upto = `${key.slice(0, -1)}}`;   // "|" and then "}": every key that starts with the building's
  return [
    ...worldStatements(db, `m.a IN ${HOMES_AT} AND m.b IN ${HOMES_AT}`, [key, upto], { light: true, limit: 500 }),
    db.prepare(`SELECT property_id, MIN(epc) AS epc,
        MIN(CASE WHEN CAST(json_extract(data, '$.epc_kwh') AS REAL) > 0 THEN CAST(json_extract(data, '$.epc_kwh') AS REAL) END) AS kwh
      FROM listings WHERE property_id IN (SELECT COALESCE(merged_into, id) FROM properties WHERE id IN ${HOMES_AT}) GROUP BY property_id`).bind(key, upto),
  ];
}

export function buildingOf(key: string, rows: Array<Record<string, unknown>[]>): BuildingRead {
  const energy = new Map(rows[4]!.map((r) => [String(r.property_id), {
    epc: typeof r.epc === 'string' && r.epc ? r.epc : null, kwh: typeof r.kwh === 'number' && r.kwh > 0 ? Math.round(r.kwh) : null }]));
  return { key, world: worldOf(rows.slice(0, 4)), energy };
}

/** The homes the ads of each side of a pair are in now. */
function sideHomes(w: World, p: PairRow): [Set<string>, Set<string>] {
  const at = new Map(w.ads.map((ad) => [ad.key, ad.property_id]));
  const homes = (keys: string[]) => new Set(keys.map((k) => at.get(k)).filter((h): h is string => h !== undefined));
  const named = adsOf(p);
  return [homes(named.a), homes(named.b)];
}

/** The order of the columns: homes linked by pairs that wait stand together, a group by its dearest
 *  home first; in a group, by price (dearest first, none last), then living area, then bedrooms. */
function inOrder(homes: Home[], linked: Array<[string, string]>): Home[] {
  const up = new Map(homes.map((h) => [h.id, h.id]));
  const root = (id: string): string => { let r = id; while (up.get(r) !== r) r = up.get(r)!; return r; };
  for (const [a, b] of linked) up.set(root(a), root(b));
  const by = (x: Home, y: Home) => (y.price ?? -1) - (x.price ?? -1) || (y.living_m2 ?? -1) - (x.living_m2 ?? -1)
    || (y.bedrooms ?? -1) - (x.bedrooms ?? -1) || x.first_seen - y.first_seen || (x.id < y.id ? -1 : 1);
  const sorted = [...homes].sort(by);
  const lead = new Map<string, number>();
  sorted.forEach((h, i) => { if (!lead.has(root(h.id))) lead.set(root(h.id), i); });
  return sorted.map((h, i) => ({ h, g: lead.get(root(h.id))!, i })).sort((x, y) => x.g - y.g || x.i - y.i).map((x) => x.h);
}

/** The address's screen, from what was read and the pairs that wait: null when it has none (fewer
 *  than two pairs it can ask, or more than MOST_COLUMNS homes). Read as screensFrom reads it. A pair the
 *  facts settled since the pairs that wait were read is not asked: it keeps its two homes apart. */
export function screenOf(read: BuildingRead, waiting: number[]): AtBuilding | null {
  const w = read.world;
  const waits = new Set(waiting);
  const asks: Array<{ pair: PairRow; a: string; b: string }> = [];
  for (const p of w.pairs) {
    if (!waits.has(p.id) || p.settled !== null) continue;
    const [ha, hb] = sideHomes(w, p);
    if (ha.size !== 1 || hb.size !== 1) continue;
    const [a, b] = [[...ha][0]!, [...hb][0]!];
    if (a !== b) asks.push({ pair: p, a, b });
  }
  const ids = [...new Set(asks.flatMap((q) => [q.a, q.b]))];
  if (asks.length < 2 || ids.length > MOST_COLUMNS) return null;
  const homes = ids.map((id) => w.homes.get(id)).filter((h): h is Home => h !== undefined);
  if (homes.length !== ids.length) return null;
  const order = inOrder(homes, asks.map((q) => [q.a, q.b]));
  const col = new Map(order.map((h, i) => [h.id, i]));
  const n = order.length;
  const ties: Tie[][] = Array.from({ length: n }, () => Array.from({ length: n }, (): Tie => '-'));
  const rules = new Map<string, string>();
  const tie = (x: number, y: number, t: Tie, rule: string | null = null) => {
    if (x === y || RANK[t] <= RANK[ties[x]![y]!]) return;
    ties[x]![y] = t;
    ties[y]![x] = t;
    if (t === 'f' && rule) rules.set(`${Math.min(x, y)}-${Math.max(x, y)}`, rule);
  };
  const mine = new Set(asks.map((q) => q.pair.id));
  for (const p of w.pairs) {
    const [ha, hb] = sideHomes(w, p);
    const t: Tie | null = p.decided === 'different' ? 't' : p.decided !== null ? null : mine.has(p.id) ? 'w'
      : p.settled !== null ? 'f' : Number(p.apart) === 1 ? 'u' : null;
    if (!t) continue;
    for (const a of ha) for (const b of hb) {
      const [x, y] = [col.get(a), col.get(b)];
      if (x !== undefined && y !== undefined) tie(x, y, t, p.settled);
    }
  }
  const columns = order.map((h): Column => ({ home: h, ads: w.ads.filter((ad) => ad.property_id === h.id), epc: read.energy.get(h.id)?.epc ?? null,
    kwh: read.energy.get(h.id)?.kwh ?? null }));
  const pairs = asks.map((q) => {
    const [x, y] = [col.get(q.a)!, col.get(q.b)!];
    return { pair: q.pair, x: Math.min(x, y), y: Math.max(x, y) };
  });
  return { key: read.key, columns, pairs, ties: ties.map((r) => r.join('')), rules };
}

// ---------------------------------------------------------------- what his seams say

/** What his seams say: the seams as they count (a seam between two homes something keeps apart is
 *  'ne', whatever was sent), the runs of homes joined by = (first, last, closed off on both sides),
 *  his answer to each pair (`pairs`: columns x before y), and the first run that cannot be one flat
 *  (`broken`, -1 when none; `why`, what holds between two of its homes: t, f or u, or - when no
 *  pair links them all).
 *
 *  `ties[x][y]` as screenOf gives it. Self-contained, with no name from outside it: the page's
 *  script runs this very function (lib/building-client.ts), so what the page says a Save stores is
 *  what the server stores. */
export function plan(seams: string[], ties: string[], pairs: Array<[number, number]>): {
  seams: string[]; runs: Array<[number, number, boolean]>; answers: Array<string | null>; broken: number; why: string;
} {
  const n = ties.length;
  const held = (x: number, y: number) => { const t = ties[x] ? ties[x].charAt(y) : ''; return t === 't' || t === 'f' || t === 'u'; };
  const s: string[] = [];
  for (let i = 0; i + 1 < n; i++) s.push(held(i, i + 1) ? 'ne' : seams[i] === 'eq' || seams[i] === 'ne' ? seams[i] : '');
  const runs: Array<[number, number, boolean]> = [];
  for (let i = 0, first = 0; i < n; i++) {
    if (i === n - 1 || s[i] !== 'eq') {
      runs.push([first, i, (first === 0 || s[first - 1] === 'ne') && (i === n - 1 || s[i] === 'ne')]);
      first = i + 1;
    }
  }
  let broken = -1;
  let why = '';
  for (let r = 0; r < runs.length && broken < 0; r++) {
    const [a, b] = runs[r]!;
    for (let x = a; x <= b && broken < 0; x++) {
      for (let y = x + 1; y <= b && broken < 0; y++) if (held(x, y)) { broken = r; why = ties[x]!.charAt(y); }
    }
    const linked = [a];
    for (let k = 0; k < linked.length; k++) {
      for (let j = a; j <= b; j++) if (linked.indexOf(j) < 0 && ties[linked[k]!]!.charAt(j) === 'w') linked.push(j);
    }
    if (broken < 0 && linked.length < b - a + 1) { broken = r; why = '-'; }
  }
  const runOf = (i: number) => { for (let r = 0; r < runs.length; r++) if (runs[r]![0] <= i && i <= runs[r]![1]) return r; return -1; };
  const answers = pairs.map(([x, y]) => {
    const [rx, ry] = [runOf(Math.min(x, y)), runOf(Math.max(x, y))];
    if (rx === ry) return 'same';
    if ((ry === rx + 1 && s[runs[rx]![1]] === 'ne') || (runs[rx]![2] && runs[ry]![2])) return 'different';
    return null;
  });
  return { seams: s, runs, answers, broken, why };
}

/** A seam as the trace keeps it: e one flat, n two flats, f kept apart before he came, - nothing. */
export function seamsTrace(seams: string[], ties: string[]): string {
  return seams.map((v, i) => (/[tfu]/.test(ties[i]!.charAt(i + 1)) ? 'f' : v === 'eq' ? 'e' : v === 'ne' ? 'n' : '-')).join('');
}

/** Why a Save could not make one flat of homes that something keeps apart, as Same home? says it. */
export const HELD_SAID: Record<string, Said> = { t: 'answered_two', f: 'settled', u: 'answered_unsure', '-': 'changed' };

// ---------------------------------------------------------------- what a Save does

/** One answer a Save gives, or a step of it sends: the pair, the ads its two sides named on the
 *  screen, and the answer. */
export interface Given { id: number; ads: Named; answer: 'same' | 'different' | 'later' }

/** Whether these answers, made one flat by flat, would join two homes something keeps apart: his
 *  Two homes, the run's facts, his Not sure (other than about these very pairs). Read on the homes
 *  as they are now, so a step after the first, with some joined already, is checked the same. */
export function heldApart(read: BuildingRead, given: Given[]): Said | null {
  const w = read.world;
  const at = new Map(w.ads.map((ad) => [ad.key, ad.property_id]));
  const homeOf = (keys: string[]) => keys.map((k) => at.get(k)).find((h) => h !== undefined) ?? null;
  const up = new Map<string, string>();
  const root = (id: string): string => { let r = id; while (up.has(r) && up.get(r) !== r) r = up.get(r)!; return r; };
  for (const g of given) {
    if (g.answer !== 'same') continue;
    const [a, b] = [homeOf(g.ads.a), homeOf(g.ads.b)];
    if (a && b) up.set(root(a), root(b));
  }
  const ours = new Set(given.map((g) => g.id));
  let worst: Tie = '-';
  for (const p of w.pairs) {
    if (ours.has(p.id)) continue;
    const t: Tie | null = p.decided === 'different' ? 't' : p.decided !== null ? null : p.settled !== null ? 'f' : Number(p.apart) === 1 ? 'u' : null;
    if (!t || RANK[t] <= RANK[worst]) continue;
    const [ha, hb] = sideHomes(w, p);
    for (const a of ha) for (const b of hb) if (a !== b && root(a) === root(b)) worst = t;
  }
  return worst === '-' ? null : HELD_SAID[worst]!;
}

/** The order a Save's answers go in: the joins first, so that a Two homes after them is about the home they made. */
export const ORDER: Record<Given['answer'], number> = { same: 0, different: 1, later: 2 };

/** Send these answers, the first PAIRS_A_STEP of them, as one step: each as the pair's own page
 *  takes it, with what the screen showed him (`trace`). The rest are for the next step. */
export async function sendStep(env: Env, given: Given[], at: number, trace: Json, tap: string | null): Promise<{ answered: number; said: Said | null; rest: Given[] }> {
  const step = given.slice(0, PAIRS_A_STEP);
  const done = await answerEach(env, step, at, AT_BUILDING, { tap, building: trace });
  return { ...done, rest: given.slice(PAIRS_A_STEP) };
}

// ---------------------------------------------------------------- taking a Save back

/** The clicks of one Save that still stand: his latest on their pair, not an Undo. The last first. */
export async function saveClicks(env: Env, save: string): Promise<Array<{ id: number; pair: number; building: Json }>> {
  const rows = (await env.DB.prepare(`SELECT a.id, json_extract(a.data, '$.pair') AS pair, json_extract(a.data, '$.building') AS building FROM actions a
    WHERE a.kind = 'same' AND json_extract(a.data, '$.building.save') = ?1 AND json_extract(a.data, '$.answer') <> 'undo'
      AND a.id = (SELECT MAX(x.id) FROM actions x WHERE x.kind = 'same' AND json_extract(x.data, '$.pair') = json_extract(a.data, '$.pair'))
    ORDER BY a.id DESC`).bind(save).all<{ id: number; pair: number; building: string }>()).results;
  return rows.map((r) => {
    let building: Json = {};
    try { building = JSON.parse(r.building) as Json; } catch { /* kept as it was checked */ }
    return { id: Number(r.id), pair: Number(r.pair), building };
  });
}

/** Take back up to UNDO_A_STEP clicks of a Save, the last first: each as Undo on the pair's own
 *  page takes it (a join it made is taken apart, an answer only said is taken back). */
export async function undoStep(env: Env, save: string, at: number, tap: string | null): Promise<{ undone: number; said: Said | null; left: number }> {
  const clicks = await saveClicks(env, save);
  const step = clicks.slice(0, UNDO_A_STEP);
  if (!step.length) return { undone: 0, said: null, left: 0 };
  const done = await answerEach(env, step.map((c) => ({ id: c.pair, ads: null, answer: 'undo', undoes: c.id })), at, AT_BUILDING, { tap, building: step[0]!.building });
  return { undone: done.answered, said: done.said, left: clicks.length - step.length };
}
