// Same home? The pairs the rules could not settle (match_candidates), his answer to each, and
// what the answer does. His answer is a click like every other (actions, kind `same`), stored
// once, in the same write as what it does: Same home joins the homes the two ads are in, Two
// homes keeps the ads apart for good, Not sure sets the pair aside until an ad changes a fact
// he was shown. Any answer can be changed; taking a join apart puts back exactly what it moved.
//
// A pair is about ads. Each side is a list of listing keys (`ads_a`, `ads_b`): the ads he is
// shown, and the ads his click names. Homes are joined and ads are placed afresh after a pair
// is raised, by the rules or by him, so nothing here reads a pair through its two home ids:
// every question is asked of the homes those ads are in now.
//
// Two rules hold whatever writes: no home holds an ad from each side of a pair his word keeps
// apart (`apart`), and the ads he called the same home are in one home. They are checked in
// the write itself (`endGuards`, the same_guard table): a write that would
// leave either broken fails whole, his own and the run's alike.
//
// What a request needs is read in one call (lib/db.ts `many`): the pairs in question, their
// homes, the joins that stand in those homes and their ads. Nothing here is asked once a pair.
// Which pairs wait, and which pairs are about each home, change only when the run writes or he
// answers: they are worked out once per change (lib/cache.ts), and a page reads its pairs by id.

import type { Env } from './env.ts';
import { addressKey, addressParts, IDENTITY } from './lib/address.ts';
import { changed, once } from './lib/cache.ts';
import { many } from './lib/db.ts';
import { BUILDING } from './lib/fold.ts';
import { screensFrom, type ScreenRow, type Waiting } from './lib/screens.ts';
import { apartStatements, carriedOf, joinStatements, type JoinRow, type Restore } from './joins.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { ASKED, checked, parseObject, Refused, tapped, tapSeen, tidied } from './store.ts';

type Json = Record<string, unknown>;
type Row = Record<string, unknown>;

/** Last in every write here that changes a pair, an ad's home or a join: what is worked out once
 *  per change (which pairs wait, which are about each home) is worked out anew. */
const changedData = (db: D1Database): D1PreparedStatement => changed(db, 'data');

export const ANSWERS = ['same', 'different', 'later', 'undo'];
/** Where he was when he answered: the pair's own page, a home's page, his past answers. */
export const SCREENS = ['same', 'home', 'answers'];
type State = 'open' | 'same' | 'different' | 'later';

export interface PairRow {
  id: number; a: string; b: string; reason: string; at: number; decided: string | null; decided_at: number | null;
  evidence: string | null; later_at: number | null; later_facts: string | null; facts: string | null;
  ads_a: string; ads_b: string; his_at: number | null; apart: number; ended_by: number | null;
  /** The rule the run settled the pair by as two homes, by a hard fact; null while it is a question. */
  settled: string | null;
}

export interface Home {
  id: string; postcode: string | null; street: string | null; number: string | null; box: string | null;
  lat: number | null; lon: number | null; type: string | null; bedrooms: number | null; living_m2: number | null; price: number | null;
  main_photo: string | null; merged_into: string | null; first_seen: number; address_key: string | null; address_slot: number;
  address_id: string | null; identity_version: number | null;
}

export interface Ad { key: string; property_id: string; source: string; url: string; price: number | null; gone: number; first_seen: number; data: Json }

/** A join that stands: not taken apart, its home still inside the other. `home` is the home
 *  its listings are in now, which is `kept` or the home `kept` went into later. */
export interface Standing extends JoinRow { home: string }

/** One side of a pair: the home it was raised for (its facts), and its ads wherever they are now. */
export interface Side { home: Home; ads: Ad[] }

/** What one request knows about some pairs: read once, used for every question about them. */
export interface World { pairs: PairRow[]; homes: Map<string, Home>; joins: Standing[]; ads: Ad[] }

/** The ads of both sides, as a form and a click name them. */
export interface Named { a: string[]; b: string[] }

const PAIR = `SELECT m.id, m.a, m.b, m.reason, m.at, m.decided, m.decided_at, m.evidence, m.later_at, m.later_facts, m.facts,
                     m.ads_a, m.ads_b, m.his_at, m.apart, m.ended_by, m.settled FROM match_candidates`;
const HOME = `SELECT id, postcode, street, number, box, lat, lon, type, bedrooms, living_m2, price, main_photo, merged_into, first_seen,
                     address_key, address_slot, address_id, identity_version FROM properties`;
const STANDING = `SELECT j.id, j.at, j.kind, j.kept, j.absorbed, j.who, j.rule, j.action_id, j.listings, j.carried, j.undoes, x.merged_into AS home
  FROM joins j JOIN properties x ON x.id = j.absorbed JOIN properties k ON k.id = j.kept
  WHERE j.kind = 'join' AND NOT EXISTS (SELECT 1 FROM joins u WHERE u.undoes = j.id)
    AND x.merged_into IS NOT NULL AND x.merged_into = COALESCE(k.merged_into, j.kept)`;
const AD = `key, property_id, source, url, price, gone, first_seen`;

// ---------------------------------------------------------------- a pair, read through its ads (SQL)

/** The stored ads of one side of the pair `m`. */
const SIDE = (m: string, side: 'a' | 'b') => `json_each(${m}.ads_${side}) k JOIN listings l ON l.key = k.value`;
/** The home the ads of one side are in now; NULL when that side has no ad. */
const HOME_OF = (m: string, side: 'a' | 'b') => `(SELECT MIN(l.property_id) FROM ${SIDE(m, side)})`;
/** The home the ads of one side are in now is for sale: not gone, not under option. False when
 *  that side has no ad. */
const FOR_SALE = (m: string, side: 'a' | 'b') => `(SELECT p.status FROM properties p WHERE p.id = ${HOME_OF(m, side)}) IS 'for_sale'`;
/** The home named `id` stands for sale by itself: not joined into another, not gone, not under option. */
const STANDS = (id: string) => `EXISTS (SELECT 1 FROM properties p WHERE p.id = ${id} AND p.merged_into IS NULL AND p.status = 'for_sale')`;
/** The homes the ads of one side are in now, as JSON. */
const HOMES_OF = (m: string, side: 'a' | 'b') => `(SELECT json_group_array(DISTINCT l.property_id) FROM ${SIDE(m, side)})`;
/** Some home holds an ad from each side of `m`. */
const TOUCH = (m: string) => `EXISTS (SELECT 1 FROM json_each(${m}.ads_a) ka JOIN listings la ON la.key = ka.value
  JOIN json_each(${m}.ads_b) kb JOIN listings lb ON lb.key = kb.value AND lb.property_id = la.property_id)`;
/** The ads `m` names are in more than one home. */
const SPREAD = (m: string) => `(SELECT COUNT(DISTINCT l.property_id) FROM listings l
  WHERE l.key IN (SELECT value FROM json_each(${m}.ads_a) UNION ALL SELECT value FROM json_each(${m}.ads_b))) > 1`;
/** The two homes the ads of each pair he decided are in now, both ways round, each as one value.
 *  A list about no pair in particular: a statement reads it once, however many pairs it looks
 *  at, and each pair looks itself up in it. A side with no ad is in no home: such a pair is in
 *  no two homes. */
const DECIDED = `(WITH two AS MATERIALIZED (SELECT ${HOME_OF('d', 'a')} AS a, ${HOME_OF('d', 'b')} AS b FROM match_candidates d WHERE d.decided IS NOT NULL)
  SELECT json_array(a, b) FROM two WHERE a IS NOT NULL AND b IS NOT NULL UNION ALL SELECT json_array(b, a) FROM two WHERE a IS NOT NULL AND b IS NOT NULL)`;
/** The ads a home holds, as the JSON a pair stores. */
const ADS_IN = (home: string) => `(SELECT json_group_array(key) FROM (SELECT key FROM listings WHERE property_id = ${home} ORDER BY key))`;

/** The pair `m` waits for him: not decided, not settled by the run (`settled`: its rules now say
 *  two homes, by a hard fact), not set aside (or changed since in a fact he was shown), each side
 *  with an ad, both homes those ads are in for sale (a home gone or under option is not worth his
 *  answer; the pair waits again once it is for sale again), no home holding an ad of both, and
 *  no other pair holding his answer about the same two homes. A pair he never said anything about
 *  waits only while the rules have left its ads in the two homes it was raised between: once they
 *  place an ad elsewhere, or merge a side away, the question as it was asked is gone, and they ask anew.
 *
 *  So such a pair is first asked whether those two homes stand for sale, which the rest of the rule says too: two rows
 *  by their ids, where its ads and the homes they are in are a few, and many an
 *  undecided pair has a home that was joined into another.
 *
 *  The last test looks the pair's two homes up in DECIDED, which a statement reads once for all
 *  the pairs it looks at; a pair he decided does not wait, so what it finds there is another
 *  pair's answer. Checked against each decided pair in turn, as it was, every answer he gave
 *  made each pair that waits read more. */
export const WAITING = `m.decided IS NULL AND m.settled IS NULL
  AND (m.later_at IS NULL OR m.later_facts IS NOT m.facts)
  AND (m.his_at IS NOT NULL OR (${STANDS('m.a')} AND ${STANDS('m.b')}))
  AND ${FOR_SALE('m', 'a')} AND ${FOR_SALE('m', 'b')} AND NOT ${TOUCH('m')}
  AND (m.his_at IS NOT NULL OR (NOT EXISTS (SELECT 1 FROM ${SIDE('m', 'a')} WHERE l.property_id <> m.a)
                               AND NOT EXISTS (SELECT 1 FROM ${SIDE('m', 'b')} WHERE l.property_id <> m.b)))
  AND json_array(${HOME_OF('m', 'a')}, ${HOME_OF('m', 'b')}) NOT IN ${DECIDED}`;
/** Every pair that waits, the oldest first. The open pairs come by their index
 *  (match_candidates_open), in this order, and the rule reads the ads of each. */
export const WAITING_ALL = `SELECT m.id FROM match_candidates m WHERE ${WAITING} ORDER BY m.at, m.id`;

/** Every pair that waits, the oldest first, with what the screens of the stack read of it
 *  (lib/screens.ts): the building of the two homes it was raised between, and the homes each side's
 *  ads are in now. */
export const WAITING_ROWS = `SELECT m.id, ${BUILDING('pa')} AS ba, ${BUILDING('pb')} AS bb, ${HOMES_OF('m', 'a')} AS ha, ${HOMES_OF('m', 'b')} AS hb
  FROM match_candidates m JOIN properties pa ON pa.id = m.a JOIN properties pb ON pb.id = m.b WHERE ${WAITING} ORDER BY m.at, m.id`;
/** The pairs he said are two homes, by the index of the decided ones, with the homes each side's ads are in now. */
const TWO_HOMES_ROWS = `SELECT m.id, ${HOMES_OF('m', 'a')} AS ha, ${HOMES_OF('m', 'b')} AS hb FROM match_candidates m WHERE m.decided = 'different'`;

/** The pairs that wait, the oldest first, the screens of the stack they make (one pair, or the
 *  pairs at one address: lib/screens.ts), and which of them, and of those he said are two homes, each home's page tells
 *  of: worked out once per change of the run's data or of his answers about pairs (lib/cache.ts), not on every page
 *  that shows the count, and in one reading of the pairs. */
export async function waitingState(env: Env): Promise<Waiting> {
  return once(env, 'waiting', 'data', async () => {
    const [waits, two] = await Promise.all([
      env.DB.prepare(WAITING_ROWS).all<{ id: number; ba: string | null; bb: string | null; ha: string; hb: string }>(),
      env.DB.prepare(TWO_HOMES_ROWS).all<{ id: number; ha: string; hb: string }>(),
    ]);
    const rows = waits.results.map((r): ScreenRow => {
      const [a, b] = [listOf(r.ha).sort(), listOf(r.hb).sort()];
      return { id: Number(r.id), ba: r.ba, bb: r.bb, ha: a[0] ?? null, na: a.length, hb: b[0] ?? null, nb: b.length };
    });
    const about: Record<string, number[]> = {};
    for (const r of [...waits.results, ...two.results]) for (const home of new Set([...listOf(r.ha), ...listOf(r.hb)])) (about[home] ??= []).push(Number(r.id));
    const ids = rows.map((r) => r.id);
    return { ids, screens: screensFrom(ids, rows), about };
  });
}

/** Every pair that waits, the oldest first. */
export async function waitingAll(env: Env): Promise<number[]> {
  return (await waitingState(env)).ids;
}

/** The pairs that wait, the oldest first, all of them. A page
 *  reads them with their screens (waitingState), once a request, and every count it draws is of
 *  the screens (lib/screens.ts Waiting); this is for which pairs wait. */
export async function waitingIds(env: Env): Promise<number[]> {
  return waitingAll(env);
}

/** How many pairs he has said something about: those he decided, and those he set aside, each by their own index
 *  (match_candidates_decided, match_candidates_undecided, whose terms this repeats). */
export async function answeredCount(env: Env): Promise<number> {
  return once(env, 'answered', 'data', async () =>
    Number((await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM match_candidates WHERE decided IS NOT NULL)
      + (SELECT COUNT(*) FROM match_candidates WHERE decided IS NULL AND (his_at IS NOT NULL OR later_at IS NOT NULL) AND later_at IS NOT NULL) AS n`).first<{ n: number }>())?.n ?? 0));
}

const listOf = (raw: unknown): string[] => {
  try {
    const v = JSON.parse(String(raw));
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};
const keysOf = (j: { listings: string }): string[] => listOf(j.listings);
export { keysOf };
/** The ads a pair is about. */
export const adsOf = (p: { ads_a: string; ads_b: string }): Named => ({ a: listOf(p.ads_a), b: listOf(p.ads_b) });
const sorted = (keys: string[]): string[] => [...new Set(keys)].sort();
const sameKeys = (x: string[], y: string[]): boolean => JSON.stringify(sorted(x)) === JSON.stringify(sorted(y));

export interface Scope { roots?: string[]; light?: boolean; order?: string; limit?: number }

/** The statements that read a world: the pairs `cond` picks (a condition on `m`, its values
 *  `args` as ?1, ?2…), the homes those pairs were raised between, the homes their ads are in
 *  now, and `roots`; the joins that stand in those homes, and their ads. `light` reads of each
 *  ad only its first photo: enough for a list.
 *
 *  The homes, the joins and the ads are read for the pairs the first statement gives, and for
 *  no other: each statement picks those pairs once (`shown`), by the same condition, order and
 *  limit, and reads the rest from them. The condition is costly (WAITING reads the ads of every
 *  pair it looks at). Asked anew in every part of every statement, it read every pair it holds,
 *  shown or not, eight times for the homes and four times each for the joins and the ads. The
 *  four go in one batch, so they see the same rows, and pick the same pairs. */
export function worldStatements(db: D1Database, cond: string, args: unknown[], scope: Scope = {}): D1PreparedStatement[] {
  const roots = `?${args.length + 1}`;
  const which = `WHERE ${cond} ORDER BY ${scope.order ?? 'm.at, m.id'} LIMIT ${scope.limit ?? 250}`;
  const shown = `WITH shown AS MATERIALIZED (SELECT m.a, m.b, m.ads_a, m.ads_b FROM match_candidates m ${which})`;
  const named = `(SELECT k.value FROM shown s, json_each(s.ads_a) k UNION SELECT k.value FROM shown s, json_each(s.ads_b) k)`;
  const ids = `(SELECT a FROM shown UNION SELECT b FROM shown UNION SELECT value FROM json_each(${roots})
    UNION SELECT property_id FROM listings WHERE key IN ${named})`;
  const now = `(SELECT COALESCE(merged_into, id) FROM properties WHERE id IN ${ids})`;
  const all = [...args, JSON.stringify(scope.roots ?? [])];
  const data = scope.light ? `json_object('photos', json_array(json_extract(data, '$.photos[0]'))) AS data` : 'data';
  return [
    db.prepare(`${PAIR} m ${which}`).bind(...args),
    db.prepare(`${shown} ${HOME} WHERE id IN ${ids} OR id IN ${now}`).bind(...all),
    db.prepare(`${shown} ${STANDING} AND x.merged_into IN ${now} ORDER BY j.id`).bind(...all),
    db.prepare(`${shown} SELECT ${AD}, ${data} FROM listings WHERE property_id IN ${now} ORDER BY first_seen, key`).bind(...all),
  ];
}

const adOf = (r: Row): Ad => ({ ...(r as unknown as Ad), data: parseObject(r.data) });

export function worldOf(rows: Row[][]): World {
  const [pairs, homes, joins, ads] = rows as [Row[], Row[], Row[], Row[]];
  return { pairs: pairs as unknown as PairRow[], homes: new Map((homes as unknown as Home[]).map((h) => [h.id, h])),
    joins: joins as unknown as Standing[], ads: ads.map(adOf) };
}

/** The home a home is in now. */
export const nowOf = (h: Home): string => h.merged_into ?? h.id;

/** Each side of a pair: the home it was raised for, and the ads it names wherever they are now. */
export function sidesOf(w: World, p: { a: string; b: string; ads_a: string; ads_b: string }): [Side, Side] | null {
  const side = (id: string, raw: string): Side | null => {
    const h = w.homes.get(id);
    const keys = listOf(raw);
    return h ? { home: h, ads: w.ads.filter((ad) => keys.includes(ad.key)) } : null;
  };
  const [a, b] = [side(p.a, p.ads_a), side(p.b, p.ads_b)];
  return a && b ? [a, b] : null;
}

/** How the two sides of a pair stand to each other now, read from where their ads are. */
export interface Stand {
  sides: [Side, Side];
  /** The homes that hold any of its ads. */
  homes: string[];
  /** A side has no ad: there is nothing to ask or to answer. */
  empty: boolean;
  /** Every ad of both sides is in one home. */
  together: boolean;
  /** The homes that hold an ad of each side. None: they are two homes. */
  touching: string[];
}

export function standingOf(w: World, p: PairRow): Stand | null {
  const sides = sidesOf(w, p);
  if (!sides) return null;
  const [ha, hb] = sides.map((s) => new Set(s.ads.map((ad) => ad.property_id))) as [Set<string>, Set<string>];
  const homes = [...new Set([...ha, ...hb])];
  const empty = ha.size === 0 || hb.size === 0;
  return { sides, homes, empty, together: !empty && homes.length === 1, touching: [...ha].filter((h) => hb.has(h)) };
}

/** What the pair is now, from what is stored. */
export function stateOf(p: PairRow): State {
  return p.decided === 'same' || p.decided === 'different' ? p.decided : p.later_at !== null ? 'later' : 'open';
}

/** The join that brought this ad to the home it is in: of the joins that stand there and list
 *  it, the innermost (the one whose home no other of them kept), which is the join of the ad's
 *  own home. Taking it apart takes out that home and nothing joined around it. */
export function broughtBy(tree: Standing[], key: string): Standing | null {
  const lists = tree.filter((j) => keysOf(j).includes(key));
  const inner = lists.filter((j) => !lists.some((o) => o !== j && o.kept === j.absorbed));
  return inner.length ? inner.reduce((best, j) => (j.id > best.id ? j : best)) : null;
}

/** The join to take apart so that home `h` no longer holds an ad of each side: the one a click
 *  of his on this pair made, else the innermost join that lists every ad one side has there
 *  and none of the other's. Null when there is none, or when either side could be the one to
 *  leave and he has not said which. */
function separating(w: World, h: string, sides: [Side, Side], clicks: Set<number>): Standing | null {
  const here = (s: Side) => s.ads.filter((ad) => ad.property_id === h).map((ad) => ad.key);
  const [xa, xb] = [here(sides[0]), here(sides[1])];
  const present = new Set(w.ads.filter((ad) => ad.property_id === h).map((ad) => ad.key));
  const lists = (j: Standing) => keysOf(j).filter((k) => present.has(k));
  const takes = (j: Standing, all: string[], none: string[]) => { const keys = lists(j); return all.every((k) => keys.includes(k)) && !none.some((k) => keys.includes(k)); };
  const tree = w.joins.filter((j) => j.home === h);
  const [forA, forB] = [tree.filter((j) => takes(j, xa, xb)), tree.filter((j) => takes(j, xb, xa))];
  const his = [...forA, ...forB].filter((j) => j.action_id !== null && clicks.has(j.action_id));
  if (his.length) return his.reduce((best, j) => (j.id > best.id ? j : best));
  if ((forA.length > 0) === (forB.length > 0)) return null;
  return (forA.length ? forA : forB).reduce((best, j) => (lists(j).length < lists(best).length || (lists(j).length === lists(best).length && j.id > best.id) ? j : best));
}

// ---------------------------------------------------------------- what he is shown

/** The floor the run read for a home of this pair, or null. */
export function floorOf(evidence: string | null, id: string): number | null {
  const floor = evidence === null ? null : parseObject(evidence).floor;
  const v = floor && typeof floor === 'object' && !Array.isArray(floor) ? (floor as Json)[id] : null;
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

const round4 = (v: number | null): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : null);
/** A photo's address without what follows a ? or #: a token on it is not another photo. */
const bare = (u: string): string => u.split(/[?#]/)[0]!;

/** The facts the page shows for one side, as plain values: what "Not sure" is compared on. The
 *  photos as a set (their order and the tokens on their addresses are not facts), the pin to
 *  about ten metres, the floor the run read. */
export function sideFacts(s: Side, floor: number | null): Json {
  const h = s.home;
  const first = (field: string): unknown => { for (const ad of s.ads) if (ad.data[field] != null && ad.data[field] !== '') return ad.data[field]; return null; };
  const photos = s.ads.flatMap((ad) => (Array.isArray(ad.data.photos) ? ad.data.photos.filter((u): u is string => typeof u === 'string') : []));
  return {
    postcode: h.postcode, street: h.street, number: h.number, box: h.box, lat: round4(h.lat), lon: round4(h.lon), floor, living_m2: h.living_m2,
    bedrooms: h.bedrooms, price: h.price, garage_box: first('garage_box'), parking_indoor: first('parking_indoor'), parking_outdoor: first('parking_outdoor'),
    agency: first('agency'), photos: [...new Set(photos.map(bare))].sort(), ads: s.ads.map((ad) => [ad.key, ad.gone]).sort(),
  };
}

/** A fingerprint of what the page showed of both ads: price, area, address, floor, parking,
 *  agency, the photo set. A changed description is not on the page, and does not change it. */
export async function factsPrint(sides: [Side, Side], evidence: string | null): Promise<string> {
  const text = JSON.stringify(sides.map((s) => sideFacts(s, floorOf(evidence, s.home.id))));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Store the fingerprint, as it is now, of every pair he was not sure of that one of these homes
 *  is in, or holds an ad of: after the run sent facts, and after an answer of his moved ads.
 *  The pages only compare what is stored. `say` tells the lists: at once, or as the run's batch does (changedByRun). */
export async function refreshPrints(env: Env, ids: string[], say = changedData(env.DB)): Promise<void> {
  const homes = [...new Set(ids)];
  if (!homes.length) return;
  const among = `(SELECT value FROM json_each(?1))`;
  const cond = `m.decided IS NULL AND m.later_at IS NOT NULL AND (m.a IN ${among} OR m.b IN ${among}
    OR EXISTS (SELECT 1 FROM ${SIDE('m', 'a')} WHERE l.property_id IN ${among}) OR EXISTS (SELECT 1 FROM ${SIDE('m', 'b')} WHERE l.property_id IN ${among}))`;
  const w = worldOf(await many(env.DB, worldStatements(env.DB, cond, [JSON.stringify(homes)])));
  const changed: D1PreparedStatement[] = [];
  for (const p of w.pairs) {
    const sides = sidesOf(w, p);
    if (!sides) continue;
    const print = await factsPrint(sides, p.evidence);
    if (print !== p.facts) changed.push(env.DB.prepare(`UPDATE match_candidates SET facts = ? WHERE id = ? AND decided IS NULL`).bind(print, p.id));
  }
  if (changed.length) await env.DB.batch([...changed, say]);
}

/** A click of his on a pair, as the log holds it: what he answered, the ads it named, and for
 *  "not sure" the fingerprint of what he was shown. */
export interface Click { id: number; at: number; answer: string; undoes: number | null; ads: Named | null; facts: string | null }

const CLICKS = `SELECT id, at, data FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = `;

function clicksOf(rows: Row[]): Click[] {
  return rows.map((r) => {
    const d = parseObject(r.data);
    const ads = d.ads && typeof d.ads === 'object' ? (d.ads as Json) : null;
    return { id: Number(r.id), at: Number(r.at), answer: String(d.answer), undoes: typeof d.undoes === 'number' ? d.undoes : null,
      ads: ads && Array.isArray(ads.a) && Array.isArray(ads.b) ? { a: ads.a.map(String), b: ads.b.map(String) } : null,
      facts: typeof d.facts === 'string' ? d.facts : null };
  });
}

/** The pair as a click left it. */
interface Stood { state: State; later_at: number | null; later_facts: string | null; ads: Named | null }

/** What each click left the pair at, and what it was before: the log, read in order. */
function replay(clicks: Click[]): Map<number, { before: Stood; after: Stood }> {
  const out = new Map<number, { before: Stood; after: Stood }>();
  let now: Stood = { state: 'open', later_at: null, later_facts: null, ads: null };
  for (const c of clicks) {
    const before = now;
    if (c.answer === 'undo') now = (c.undoes !== null && out.get(c.undoes)?.before) || now;
    else {
      const state = c.answer === 'separate' ? 'different' : (c.answer as State);
      now = { state, later_at: state === 'later' ? c.at : null, later_facts: state === 'later' ? c.facts : null, ads: c.ads ?? before.ads };
    }
    out.set(c.id, { before, after: now });
  }
  return out;
}

// ---------------------------------------------------------------- what the pages read

/** The pair's own page: the pair (when `id` is null, the first that waits, other than `skip`),
 *  its two sides in full, his clicks on it, which pairs wait and how many in all (`total`),
 *  whether this pair is one of them (`waits`), and his latest click on the pair `about`: the one
 *  he answered a moment ago, for the line that says what that answer did. One call. */
export interface PairPage { pair: PairRow | null; world: World; clicks: Click[]; waiting: number[]; total: number; waits: boolean; about: Click | null }

export async function pairPage(env: Env, id: number | null, opts: { skip?: number | null; about?: number | null; known?: number[] } = {}): Promise<PairPage> {
  const db = env.DB;
  const skip = opts.skip ?? null;
  const all = opts.known ?? await waitingAll(env);
  const which = id ?? all.find((w) => w !== skip) ?? null;   // the first that waits, other than `skip`
  const rows = await many(db, [
    ...worldStatements(db, 'm.id = ?1', [which]),
    db.prepare(`${CLICKS}?1 ORDER BY id`).bind(which),
    db.prepare(`${CLICKS}?1 ORDER BY id DESC LIMIT 1`).bind(opts.about ?? null),
  ]);
  const world = worldOf(rows.slice(0, 4));
  const pair = world.pairs[0] ?? null;
  return { pair, world, clicks: clicksOf(rows[4]!), waiting: all, total: all.length,
    waits: pair !== null && (id === null || all.includes(id)), about: clicksOf(rows[5]!)[0] ?? null };
}

/** His latest click on a pair, or null: for the line about an answer of a moment ago. */
export async function latestClick(env: Env, pair: number): Promise<Click | null> {
  return clicksOf((await env.DB.prepare(`${CLICKS}?1 ORDER BY id DESC LIMIT 1`).bind(pair).all<Row>()).results)[0] ?? null;
}

/** His answers, the latest first: every pair he said something about, with which pairs wait. One call. */
export async function answersPage(env: Env): Promise<{ world: World; waiting: Waiting }> {
  const [rows, waiting] = await Promise.all([
    many(env.DB, worldStatements(env.DB, `m.decided IS NOT NULL OR m.later_at IS NOT NULL`, [], { light: true, order: 'COALESCE(m.decided_at, m.later_at) DESC, m.id DESC', limit: 200 })),
    waitingState(env),
  ]);
  return { world: worldOf(rows), waiting };
}

/** The row on Today: the first pair that waits, with its sides, and the pairs that wait with
 *  their screens. The row shows the first screen by its first pair, and counts the screens after it. */
export interface WaitingRow { world: World; waiting: Waiting }

function firstStatements(db: D1Database, first: number | null): D1PreparedStatement[] {
  return worldStatements(db, 'm.id = ?1', [first], { light: true });
}

export async function waitingRow(env: Env): Promise<WaitingRow> {
  const waiting = await waitingState(env);
  return { world: worldOf(await many(env.DB, firstStatements(env.DB, waiting.ids[0] ?? null))), waiting };
}

/** A join taken apart from a home a moment ago, by his click: its ads, and the click that Undo names. */
export interface Left { pair: number; click: number; ads: Ad[] }

/** What a home's page needs: the pairs that name an ad of its and wait, or that he said are two homes
 *  (Waiting's `about`), the joins that stand in it, its ads, what he took
 *  out of it a moment ago, and which pairs wait (`known`, when the page has read them already).
 *  With `row`, the pairs that wait too, for the row on Opportunities. One call. */
export interface HomeWorld { world: World; waiting: Waiting; left: Left[]; row: WaitingRow | null }

export async function homeWorld(env: Env, id: string, now: number, just: number, row = false, known?: Waiting): Promise<HomeWorld> {
  const db = env.DB;
  // The pairs that wait, and with them the pairs its page tells of (read already on this page, or read here):
  // worked out once per change, so the world below is read by id.
  const waiting = known ?? await waitingState(env);
  const about = Object.hasOwn(waiting.about, id) ? waiting.about[id]! : [];
  const here = `COALESCE((SELECT merged_into FROM properties WHERE id = j.kept), j.kept) = ?1`;
  // By joins_apart: the few he took out himself since. `+j.id` below keeps SQLite from reading every join there is for its order.
  const recent = `FROM joins j JOIN properties p ON p.id = j.absorbed AND p.merged_into IS NULL
    WHERE j.kind = 'apart' AND j.at > ?2 AND j.action_id IS NOT NULL AND ${here}`;
  // Asked one by one, not as a batch of their own: they go in the call of whatever else the page asks at this moment (lib/db.ts together).
  const rows = (await Promise.all([
    ...worldStatements(db, 'm.id IN (SELECT value FROM json_each(?1))', [JSON.stringify(about)], { roots: [id], light: true }),
    // Taken out a moment ago, and his click is still his latest on that pair: nothing answered since.
    db.prepare(`SELECT j.absorbed, j.listings, j.action_id, json_extract(a.data, '$.pair') AS pair,
                       (SELECT MAX(id) FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = json_extract(a.data, '$.pair')) AS last
                ${recent.replace('WHERE', 'JOIN actions a ON a.id = j.action_id WHERE')} ORDER BY +j.id`).bind(id, now - just),
    db.prepare(`SELECT ${AD}, json_object('photos', json_array(json_extract(data, '$.photos[0]'))) AS data FROM listings
                WHERE property_id IN (SELECT j.absorbed ${recent}) ORDER BY first_seen, key`).bind(id, now - just),
    ...(row ? firstStatements(db, waiting.ids[0] ?? null) : []),
  ].map((statement) => statement.all<Row>()))).map((answer) => answer.results);
  const back = rows[5]!.map(adOf);
  const left: Left[] = [];
  for (const r of rows[4]!) {
    if (Number(r.last) !== Number(r.action_id) || !Number.isInteger(Number(r.pair))) continue;
    const keys = keysOf({ listings: String(r.listings) });
    left.push({ pair: Number(r.pair), click: Number(r.action_id), ads: back.filter((ad) => ad.property_id === r.absorbed && keys.includes(ad.key)) });
  }
  return { world: worldOf(rows.slice(0, 4)), waiting, left, row: row ? { world: worldOf(rows.slice(6, 10)), waiting } : null };
}

// ---------------------------------------------------------------- what his word holds, checked in the write

/** Fails the whole write, under `column` of same_guard, when `cond` (SQL) is so. */
export function trip(db: D1Database, column: string, cond: string, ...args: unknown[]): D1PreparedStatement {
  return db.prepare(`INSERT INTO same_guard (${column}) SELECT NULL WHERE ${cond}`).bind(...args);
}

/** Fails the write when one of these ads is no longer in the home it was read in (`home` null:
 *  not stored then, and still not). */
export function stillPlaced(db: D1Database, column: string, read: Array<{ key: string; home: string | null }>): D1PreparedStatement {
  return trip(db, column, `EXISTS (SELECT 1 FROM json_each(?1) e
    WHERE (SELECT property_id FROM listings WHERE key = json_extract(e.value, '$.key')) IS NOT json_extract(e.value, '$.home'))`, JSON.stringify(read));
}

/** The last statements of every write that joins homes, moves an ad or stores an answer of his
 *  about a pair. As that write leaves things: no home holds an ad from each side of a pair his
 *  word keeps apart, and the ads he called the same home are in one home. Either broken, the
 *  whole write fails and nothing of it is stored. */
export function endGuards(db: D1Database): D1PreparedStatement[] {
  return [
    trip(db, 'apart_in_one', `EXISTS (SELECT 1 FROM match_candidates d WHERE d.apart = 1 AND ${TOUCH('d')})`),
    trip(db, 'same_in_two', `EXISTS (SELECT 1 FROM match_candidates d WHERE d.decided = 'same' AND ${SPREAD('d')})`),
  ];
}

/** A pair he has said something about and has not decided, whose ads are in two homes, is kept
 *  apart from here on: only he joins two ads he has answered about. It goes before the guards
 *  in every write that moves an ad. */
export function keepApart(db: D1Database): D1PreparedStatement {
  return db.prepare(`UPDATE match_candidates SET apart = 1 WHERE his_at IS NOT NULL AND decided IS NULL AND apart = 0
    AND ${HOME_OF('match_candidates', 'a')} IS NOT NULL AND ${HOME_OF('match_candidates', 'b')} IS NOT NULL AND NOT ${TOUCH('match_candidates')}`);
}

/** His own join brought together the ads of a pair he had set aside or taken back: it is not
 *  kept apart any more. A pair he called two homes is not touched: the guard refuses that join. */
const joinedByHim = (db: D1Database): D1PreparedStatement =>
  db.prepare(`UPDATE match_candidates SET apart = 0 WHERE decided IS NULL AND apart = 1 AND ${TOUCH('match_candidates')}`);

/** A pair his word says something about that a write could go against. */
export interface His { id: number; decided: string | null; later: boolean; apart: boolean; a: string[]; b: string[] }
/** Those pairs, and the home each of their ads is in. */
export interface Word { pairs: His[]; at: Map<string, string> }

const HIS = `(m.apart = 1 OR m.decided = 'same')`;

/** Reads `Word`: two statements, for one call with whatever else the request reads. */
export function wordStatements(db: D1Database): D1PreparedStatement[] {
  return [
    db.prepare(`SELECT m.id, m.decided, m.later_at, m.apart, m.ads_a, m.ads_b FROM match_candidates m WHERE ${HIS} ORDER BY m.id LIMIT 2000`),
    db.prepare(`SELECT l.key, l.property_id FROM listings l WHERE l.key IN (
      SELECT k.value FROM match_candidates m, json_each(m.ads_a) k WHERE ${HIS} UNION SELECT k.value FROM match_candidates m, json_each(m.ads_b) k WHERE ${HIS})`),
  ];
}

export function wordOf(rows: Row[][]): Word {
  return {
    pairs: rows[0]!.map((r) => ({ id: Number(r.id), decided: r.decided === null ? null : String(r.decided), later: r.later_at !== null, apart: Number(r.apart) === 1,
      a: listOf(r.ads_a), b: listOf(r.ads_b) })),
    at: new Map(rows[1]!.map((r) => [String(r.key), String(r.property_id)])),
  };
}

const homesOf = (keys: string[], at: Map<string, string>): Set<string> => new Set(keys.map((k) => at.get(k)).filter((h): h is string => h !== undefined));
/** Some home holds an ad from each side of `d`, with every ad where `at` says. */
function touches(d: His, at: Map<string, string>): boolean {
  const a = homesOf(d.a, at);
  for (const h of homesOf(d.b, at)) if (a.has(h)) return true;
  return false;
}
/** The ads `d` names are in more than one home, with every ad where `at` says. */
const spreads = (d: His, at: Map<string, string>): boolean => homesOf([...d.a, ...d.b], at).size > 1;

// ---------------------------------------------------------------- what his answer does

/** Why an answer did not do what its button says, said to him in place. Nothing of it was stored. */
export type Said = 'held_join' | 'held_apart' | 'indirect' | 'placed' | 'answered_two' | 'answered_unsure' | 'answered_same' | 'joined' | 'out' | 'changed' | 'empty'
  | 'settled';
export const SAIDS: Said[] = ['held_join', 'held_apart', 'indirect', 'placed', 'answered_two', 'answered_unsure', 'answered_same', 'joined', 'out', 'changed', 'empty',
  'settled'];

/** His click: the statement for the log. `pair` is looked up in the same write when it was made in it.
 *  Same home? is the owner's, about the ads of the market: what is clicked there is his, in his
 *  hunt, whose log the run reads (contract 1). */
function click(db: D1Database, at: number, pair: { id: number | null; a: string; b: string }, data: Json, home: string | null, screen: string): D1PreparedStatement {
  const json = JSON.stringify(checked('same', { pair: pair.id ?? 0, a: pair.a, b: pair.b, ...data }));
  return db.prepare(
    `INSERT INTO actions (at, kind, property_id, verdict_id, data, asked, screen, hunt_id, person_id)
     VALUES (?1, 'same', ?2, (SELECT id FROM verdicts WHERE hunt_id = ?8 AND property_id = ?2 AND current = 1),
             json_set(?3, '$.pair', (SELECT id FROM match_candidates WHERE a = ?4 AND b = ?5)), ?6, ?7, ?8, ?9)`,
  ).bind(at, home, json, pair.a, pair.b, ASKED, screen, OWNER_HUNT, OWNER);
}

const IN = `(SELECT merged_into FROM properties WHERE id = ?)`;

/** What he did on a home, counted for the home it is in now: its own id and the ids of homes
 *  joined into it. His answers about pairs are not about one home, and do not count; nor do his
 *  marks of what he has read, which say nothing of the home. */
const HIS_ACTS = `a.kind NOT IN ('same', 'read', 'unread', 'read_all')`;
const ACTED = `SELECT COALESCE(p.merged_into, p.id) AS home, COUNT(*) AS n FROM actions a JOIN properties p ON p.id = a.property_id
  WHERE ${HIS_ACTS} AND COALESCE(p.merged_into, p.id) IN (SELECT value FROM json_each(?)) GROUP BY 1`;

/** The homes among `ids` that he has acted on. */
export async function actedOn(env: Env, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await env.DB.prepare(ACTED).bind(JSON.stringify(ids)).all<{ home: string }>()).results.map((r) => r.home));
}
/** The same, as a statement for a call that reads more. */
export const actedStatement = (db: D1Database, ids: string[]): D1PreparedStatement => db.prepare(ACTED).bind(JSON.stringify(ids));

/** Fails a merge's write when he has acted on a home it merges away since that was read. */
export function notActedOn(db: D1Database, homes: string[]): D1PreparedStatement {
  return trip(db, 'acted_meanwhile', `EXISTS (SELECT 1 FROM actions a JOIN properties p ON p.id = a.property_id
    WHERE ${HIS_ACTS} AND COALESCE(p.merged_into, p.id) IN (SELECT value FROM json_each(?1)))`, JSON.stringify(homes));
}

/** The home that stays: the one he has acted on; when several or none, the one seen first. */
function keeper(homes: Home[], acted: Set<string>): Home {
  return [...homes].sort((x, y) => Number(acted.has(y.id)) - Number(acted.has(x.id)) || x.first_seen - y.first_seen || (x.id < y.id ? -1 : 1))[0]!;
}

/** The key a home's address has, or will have once the tidying gives it one. */
const keyOf = (h: Home): string | null => (h.identity_version === IDENTITY ? h.address_key : addressKey(h.postcode, ...addressParts(h.street, h.number, h.box)));

/** The slots other live homes hold at this home's address (by key, or by the register's id).
 *  A home that is about to give the address back (`lends`) or the register's id (`lendsId`) holds neither. */
async function heldSlots(env: Env, h: Home, key: string | null, lends = new Set<string>(), lendsId = new Set<string>()): Promise<Set<number>> {
  const res = (await env.DB.prepare(`${HOME} WHERE merged_into IS NULL AND id <> ? AND (address_key = ? OR address_id = ? OR identity_version IS NULL OR identity_version < ?)`)
    .bind(h.id, key, h.address_id, IDENTITY).all<Home>()).results;
  return new Set(res.filter((o) => (key !== null && keyOf(o) === key && !lends.has(o.id)) || (h.address_id !== null && o.address_id === h.address_id && !lendsId.has(o.id)))
    .map((o) => o.address_slot));
}

const CHANGED = Symbol('changed meanwhile');

/** Take this join apart, as statements; refused when the home cannot come back (no free slot).
 *  Read first: the joins that stand in the home the listings are in, and its homes, so that
 *  each home on the way from the join to that home gives back what it borrowed from the one
 *  that leaves, and the slot is counted without them. When the home is not in there any more
 *  (another tap took it out meanwhile) there is nothing to do here: the caller reads again. */
async function apart(env: Env, j: Standing, at: number): Promise<D1PreparedStatement[] | typeof CHANGED> {
  const rows = await many(env.DB, [
    env.DB.prepare(`${STANDING} AND x.merged_into = ?1 ORDER BY j.id`).bind(j.home),
    env.DB.prepare(`${HOME} WHERE id = ?1 OR merged_into = ?1`).bind(j.home),
  ]);
  const tree = rows[0] as unknown as Standing[];
  const homes = new Map((rows[1] as unknown as Home[]).map((h) => [h.id, h]));
  const gone = homes.get(j.absorbed);
  if (!gone || gone.merged_into !== j.home) return CHANGED;
  const key = keyOf(gone);
  // The way up: the home that kept it, the home that kept that one, as far as the live home.
  const path: string[] = [j.kept];
  const came = new Map<string, Standing>();       // the join by which the home before on the way went into this one
  while (path[path.length - 1] !== j.home && path.length < 8) {
    const up = tree.find((t) => t.absorbed === path[path.length - 1]);
    if (!up) break;
    came.set(up.kept, up);
    path.push(up.kept);
  }
  if (!path.includes(j.home)) path.push(j.home);
  const restores: Restore[] = [];
  for (const id of path) {
    // The home as the join found it: this join's own note of it, or the note of the join that brought the way up into it.
    const was = [...(carriedOf(j.carried).was ?? []), ...(carriedOf(came.get(id)?.carried ?? '{}').was ?? [])].find((x) => x.id === id);
    const now = homes.get(id);
    if (!was || !now) continue;
    const address = was.address_key === null && key !== null && now.address_key === key && now.address_slot === gone.address_slot;
    const register = was.address_id === null && gone.address_id !== null && now.address_id === gone.address_id;
    const seen = was.first_seen !== null && now.first_seen === gone.first_seen && was.first_seen > gone.first_seen;
    const pin = 'lat' in was && (was.lat === null || was.lon === null) && gone.lat !== null && now.lat === gone.lat && now.lon === gone.lon;
    if (address || register || seen || pin) restores.push({ was, address, register, seen, pin });
  }
  const held = await heldSlots(env, gone, key, new Set(restores.filter((r) => r.address).map((r) => r.was.id)), new Set(restores.filter((r) => r.register).map((r) => r.was.id)));
  let slot = gone.address_slot;
  if (held.has(slot)) { slot = 0; while (held.has(slot)) slot++; }
  if (slot > 99) throw new Refused(409, 'no free place at this address');
  return apartStatements(env.DB, j, at, slot, j.home, restores, true);
}

/** The pair as his click leaves it: what he said, and the ads the click named. Two homes keeps
 *  the two sides apart, Same home does not; while he has decided nothing, `keepApart` says it,
 *  in the same write, from where the ads are. */
function project(db: D1Database, pair: { a: string; b: string }, to: { state: State; at: number; ads: Named; later_at?: number | null; later_facts?: string | null; print?: string | null }): D1PreparedStatement {
  const decided = to.state === 'same' || to.state === 'different' ? to.state : null;
  const later = to.state === 'later';
  return db.prepare(`UPDATE match_candidates SET decided = ?1, decided_at = CASE WHEN ?1 IS NULL THEN NULL ELSE ?2 END, later_at = ?3, later_facts = ?4, facts = COALESCE(?5, facts),
                       apart = ?6, his_at = COALESCE(his_at, ?2), ended_by = NULL, ads_a = ?7, ads_b = ?8 WHERE a = ?9 AND b = ?10`)
    .bind(decided, to.at, later ? to.later_at ?? to.at : null, later ? to.later_facts ?? to.print ?? null : null, later ? to.print ?? null : null,
      decided === 'different' ? 1 : 0, JSON.stringify(sorted(to.ads.a)), JSON.stringify(sorted(to.ads.b)), pair.a, pair.b);
}

/** Two homes at one address, one of them not keyed: it is a second home there, stated by him. */
async function stateSecond(env: Env, a: Home, b: Home): Promise<D1PreparedStatement[]> {
  const [ka, kb] = [keyOf(a), keyOf(b)];
  if (ka === null || ka !== kb || a.address_slot !== b.address_slot) return [];
  const keyed = (h: Home) => h.identity_version === IDENTITY && h.address_key !== null;
  const second = keyed(a) && !keyed(b) ? b : keyed(b) && !keyed(a) ? a
    : keyed(a) && keyed(b) ? null : (a.first_seen > b.first_seen || (a.first_seen === b.first_seen && a.id > b.id) ? a : b);
  if (!second) return [];
  const held = await heldSlots(env, second, ka);
  held.add(second === a ? b.address_slot : a.address_slot);
  let s = 0;
  while (held.has(s)) s++;
  return [env.DB.prepare(`UPDATE properties SET address_slot = ? WHERE id = ? AND merged_into IS NULL AND address_slot = ?`).bind(s, second.id, second.address_slot)];
}

export interface Answered { said: Said | null }
/** `settle: false` leaves the tidying after an answer (keys, the prints of pairs set aside) to the
 *  caller, which answers several pairs and settles once (answerFlat). */
export interface AnswerOptions { tap?: string | null; undoes?: number | null; home?: string | null; ads?: Named | null; settle?: boolean; building?: Json | null; looked?: number | null }

/** A pair's evidence as his page showed it: without a model's look (house/look.py) that came after the page, or that its
 *  screen does not show. `looked` is when the look on his page was made. His answers are to show how often it was right. */
function shownTo(evidence: Json, looked: number | null): Json {
  const { looked: was, ...rest } = evidence;
  return was === undefined || (looked !== null && (was as Json | null)?.at === looked) ? evidence : rest;
}

/** His answer to a pair: `same`, `different`, `later`, or `undo` of his click `undoes`. One
 *  write: his click, what it does, and the pair as it leaves it, ending with the guards. A tap
 *  already kept is not kept again. When the answer cannot do what its button says, nothing is
 *  written and `said` says why.
 *
 *  An answer names the ads of both sides (`ads`, as the form showed them): when the pair is
 *  about other ads by now, nothing is stored. An answer equal to how the pair stands, which
 *  would change nothing, writes no click: a double tap is one tap.
 *
 *  Same home joins the homes the named ads are in now, unless another Two homes of his forbids
 *  it; in one home already, it is recorded and joins nothing. Two homes is recorded, and takes
 *  apart the join that holds one side with the other when there is one. Not sure sets the pair
 *  aside; it never takes a join apart, and never frees the rules to join. Undo takes back what
 *  that click did: the joins it made, the taking apart it made, or only the answer. */
export async function answerPair(env: Env, id: number, answer: string, at: number, screen: string, opts: AnswerOptions = {}): Promise<Answered> {
  if (!ANSWERS.includes(answer)) throw new Refused(400, `answer: one of ${ANSWERS.join(', ')}`);
  // What he saw may change between the read and the write (the run, another tab): the write
  // then stores nothing, and the answer is read against what is so now, once more.
  for (let again = 0; again < 2; again++) {
    const done = await answerOnce(env, id, answer, at, screen, opts);
    if (done !== CHANGED) return done;
  }
  return { said: 'changed' };
}

/** A join his click made or took apart, with the join an `apart` took apart and where its two homes are now. */
interface Made extends JoinRow { o_who: string | null; o_rule: string | null; o_at: number | null; o_carried: string | null; kept_in: string | null; absorbed_in: string | null }
const MADE = `SELECT j.id, j.at, j.kind, j.kept, j.absorbed, j.who, j.rule, j.action_id, j.listings, j.carried, j.undoes,
    o.who AS o_who, o.rule AS o_rule, o.at AS o_at, o.carried AS o_carried,
    (SELECT merged_into FROM properties WHERE id = j.kept) AS kept_in, (SELECT merged_into FROM properties WHERE id = j.absorbed) AS absorbed_in
  FROM joins j LEFT JOIN joins o ON o.id = j.undoes WHERE j.action_id = ? ORDER BY j.id`;

async function answerOnce(env: Env, id: number, answer: string, at: number, screen: string, opts: AnswerOptions): Promise<Answered | typeof CHANGED> {
  const db = env.DB;
  const where = (side: 'a' | 'b') => `SELECT l.property_id FROM match_candidates m, json_each(m.ads_${side}) k JOIN listings l ON l.key = k.value WHERE m.id = ?1`;
  const rows = await many(db, [
    ...worldStatements(db, `m.id = ?1`, [id]),
    db.prepare(`${CLICKS}?1 ORDER BY id`).bind(id),
    db.prepare(MADE).bind(opts.undoes ?? -1),
    db.prepare(ACTED.replace('(SELECT value FROM json_each(?))', `(${where('a')} UNION ${where('b')})`)).bind(id),
    ...wordStatements(db),
  ]);
  const w = worldOf(rows.slice(0, 4));
  const pair = w.pairs[0];
  const st = pair ? standingOf(w, pair) : null;
  if (!pair || !st) throw new Refused(404, 'no such pair');
  const clicks = clicksOf(rows[4]!);
  const made = rows[5] as unknown as Made[];
  const acted = new Set(rows[6]!.map((r) => String(r.home)));
  const word = wordOf(rows.slice(7, 9));
  const last = clicks.length ? clicks[clicks.length - 1]! : null;
  const named = adsOf(pair);
  const state = stateOf(pair);
  const apartNow = st.touching.length === 0;

  if (answer !== 'undo') {
    // The form says which ads it showed. Other ads than the pair is about now: nothing is stored.
    if (!opts.ads || !sameKeys(opts.ads.a, named.a) || !sameKeys(opts.ads.b, named.b)) return { said: 'changed' };
    if (st.empty) return { said: 'empty' };
    // An answer the pair already has, that would change nothing, is not a second click.
    if (answer === 'same' && state === 'same' && st.together) return { said: null };
    if (answer === 'different' && state === 'different' && apartNow) return { said: null };
    if (answer === 'later' && state === 'later' && apartNow && pair.later_facts === (await factsPrint(st.sides, pair.evidence))) return { said: null };
  }

  // His other answers this one may not go against, with every ad where it is now.
  const others = word.pairs.filter((d) => d.id !== pair.id);
  // What one home made of these would go against: an ad from each side of another Two homes of his; or of a pair he
  // was not sure about, or took back, unless this pair showed him every ad of it. His Same home lifts his word only
  // about ads he was shown.
  const shown = new Set([...named.a, ...named.b]);
  const forbids = (homes: string[]): Said | null => {
    const next = new Map([...word.at].map(([k, h]) => [k, homes.includes(h) ? homes[0]! : h]));
    if (others.some((d) => d.decided === 'different' && touches(d, next))) return 'answered_two';
    if (others.some((d) => d.decided === null && d.apart && touches(d, next) && ![...d.a, ...d.b].every((k) => shown.has(k)))) return 'answered_unsure';
    return null;
  };
  const leaving = (j: Standing): string[] => { const keys = keysOf(j); return w.ads.filter((ad) => ad.property_id === j.home && keys.includes(ad.key)).map((ad) => ad.key); };
  const splits = (j: Standing): boolean => {             // taking this join apart would take apart ads he called the same home in another pair
    const out = new Set(leaving(j));
    const next = new Map([...word.at].map(([k, h]) => [k, out.has(k) ? j.absorbed : h]));
    return others.some((d) => d.decided === 'same' && !spreads(d, word.at) && spreads(d, next));
  };

  // The write begins with what it was read against: the ads the pair names, his latest click
  // on it, and every ad of it in the home it was read in. What he decided changes only by a
  // click of his on this pair, or with an ad of it moving: those two say it.
  const statements: D1PreparedStatement[] = [
    ...tapped(db, opts.tap, at),
    trip(db, 'moved_meanwhile', `NOT EXISTS (SELECT 1 FROM match_candidates m WHERE m.id = ?1 AND m.ads_a = ?2 AND m.ads_b = ?3)
      OR (SELECT MAX(id) FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = ?1) IS NOT ?4`, pair.id, pair.ads_a, pair.ads_b, last?.id ?? null),
    stillPlaced(db, 'moved_meanwhile', st.sides.flatMap((s) => s.ads.map((ad) => ({ key: ad.key, home: ad.property_id })))),
  ];
  const evidence = pair.evidence === null ? null : shownTo(parseObject(pair.evidence), opts.looked ?? null);
  const record = (facts: string | null = null) => click(db, at, pair, { answer, evidence, undoes: answer === 'undo' ? opts.undoes ?? null : null, listing: null, ads: named, facts,
    ...(opts.building ? { building: opts.building } : {}) }, opts.home ?? null, screen);
  let to: Stood = { state: 'open', later_at: null, later_facts: null, ads: named };
  let print: string | null = null;
  let failing: Said = 'held_join';
  let moves = false;

  if (answer === 'undo') {
    if (!last || last.id !== opts.undoes) return { said: null };   // already undone, or not his latest: nothing to do
    to = { ...replay(clicks).get(last.id)!.before };
    const joined = made.filter((j) => j.kind === 'join').map((j) => w.joins.find((x) => x.id === j.id)).filter((j): j is Standing => j !== undefined);
    const parted = made.filter((j) => j.kind === 'apart');
    if (joined.length) {
      // That click joined them: the joins it made are taken apart.
      if (joined.some(splits)) return { said: 'answered_same' };
      failing = 'held_apart';
      moves = true;
      statements.push(record());
      for (const j of joined) {
        const parts = await apart(env, j, at);
        if (parts === CHANGED) return CHANGED;
        statements.push(...parts);
      }
      if (to.state === 'same') to.state = 'open';
      if (to.state === 'later' && !to.later_facts) print = await factsPrint(st.sides, pair.evidence);
    } else if (parted.length && parted.every((j) => j.absorbed_in === null)) {
      // That click took them apart: they are joined again, the same way round, where they were,
      // by whoever had joined them. Not into a home that holds an ad he called another home.
      const against = parted.map((j) => forbids([j.kept_in ?? j.kept, j.absorbed])).find((x) => x !== null);
      if (against) return { said: against };
      moves = true;
      statements.push(record());
      for (const j of parted) {
        statements.push(
          trip(db, 'moved_meanwhile', `${IN} IS NOT NULL OR ${IN} IS NOT ?`, j.absorbed, j.kept, j.kept_in),
          ...joinStatements(db, { from: j.absorbed, into: j.kept, home: j.kept_in ?? j.kept, at, who: j.o_who === 'rule' ? 'rule' : 'him', rule: j.o_rule, byClick: true,
            since: carriedOf(j.o_carried ?? '{}').since ?? j.o_at }),
        );
      }
      // A Same home of his that this click had ended, by taking its ads apart, stands again.
      statements.push(db.prepare(`UPDATE match_candidates SET decided = 'same', apart = 0, ended_by = NULL WHERE ended_by = ?1 AND decided IS NULL AND NOT ${SPREAD('match_candidates')}`).bind(last.id),
        joinedByHim(db));
    } else {
      statements.push(record());                                    // that click only said something: only that is taken back
      if (to.state === 'same' && !st.together) to.state = 'open';
    }
  } else if (answer === 'same') {
    to.state = 'same';
    if (st.together) {
      statements.push(record());
    } else {
      const against = forbids(st.homes);
      if (against) return { said: against };
      const kept = keeper(st.homes.map((h) => w.homes.get(h)).filter((h): h is Home => h !== undefined), acted);
      // A tap of his landing after the read on a home this joins away, which had nothing of his:
      // the write fails, and the read is made again, so the home he acted on is the one that stays.
      // Before the joins, which would hide that home inside the other.
      const away = st.homes.filter((h) => h !== kept.id && !acted.has(h));
      if (away.length) statements.push(notActedOn(db, away));
      moves = true;
      statements.push(record());
      for (const h of st.homes) if (h !== kept.id) statements.push(...joinStatements(db, { from: h, into: kept.id, at, who: 'him', byClick: true }));
      statements.push(joinedByHim(db));
    }
  } else if (answer === 'different') {
    to.state = 'different';
    if (st.touching.length) {
      const mine = new Set(clicks.map((c) => c.id));
      const joins = st.touching.map((h) => separating(w, h, st.sides, mine));
      if (joins.some((j) => j === null)) return { said: st.touching.some((h) => w.joins.some((j) => j.home === h)) ? 'indirect' : 'placed' };
      if ((joins as Standing[]).some(splits)) return { said: 'answered_same' };
      failing = 'held_apart';
      moves = true;
      statements.push(record());
      for (const j of joins as Standing[]) {
        const parts = await apart(env, j, at);
        if (parts === CHANGED) return CHANGED;
        statements.push(...parts);
      }
    } else {
      statements.push(record());
      const [a, b] = [st.sides[0].home, st.sides[1].home];
      const own = (s: Side) => s.home.merged_into === null && s.ads.every((ad) => ad.property_id === s.home.id);
      if (own(st.sides[0]) && own(st.sides[1])) statements.push(...(await stateSecond(env, a, b)));
    }
  } else {
    if (st.touching.length) return { said: 'joined' };
    print = await factsPrint(st.sides, pair.evidence);
    to = { state: 'later', later_at: at, later_facts: print, ads: named };
    statements.push(record(print));
  }
  statements.push(project(db, pair, { state: to.state, at, ads: to.ads ?? named, later_at: to.later_at, later_facts: to.later_facts, print }), keepApart(db), ...endGuards(db));
  const said = await write(env, statements, failing);
  if (said) return said === 'changed' ? CHANGED : { said };
  if (opts.settle === false) return { said: null };
  // Taken apart, the home that came back may need its key, and a second home at an address its own.
  if (moves || to.state === 'different') await tidied(env);
  // Ads moved between homes, or the pair is set aside again: what it shows now is stored, for the pages to compare.
  if (moves || to.state === 'later') await refreshPrints(env, [pair.a, pair.b, ...st.homes]);
  return { said: null };
}

/** Where he answered from the page of an address (pages/address.ts), as his clicks record it. */
export const AT_ADDRESS = 'address';

/** His answer about one flat at an address (pages/address.ts): "One flat, three ads" (`same`) or
 *  "Not the same" (`different`), given to every pair the rules raised between its homes
 *  (answerEach, from the page of the address). */
export async function answerFlat(env: Env, pairs: Array<{ id: number; ads: Named }>, answer: 'same' | 'different', at: number,
  opts: { tap?: string | null } = {}): Promise<{ answered: number; said: Said | null }> {
  return answerEach(env, pairs.map((p) => ({ ...p, answer })), at, AT_ADDRESS, opts);
}

/** His answers to several pairs from one screen: the page of an address (answerFlat), or an
 *  address's screen of Same home? (building.ts), where each pair has its own answer. Each is his
 *  answer to that pair as the pair's own page takes it (answerPair): one click each in the log, in
 *  the order given, each its own write with its own guards, and a pair whose ads changed meanwhile
 *  is not answered. Nothing is rewritten. The tap is kept once per pair (`tap-pair`), so the same
 *  tap sent again answers only the pairs that were not answered yet. The tidying after the answers
 *  (keys, the prints of pairs set aside) is done once, at the end. `building`: what that screen
 *  showed him, kept with each click. `answered`: the pairs that stand as he said; `said`: why the
 *  first that did not, did not. */
export async function answerEach(env: Env, pairs: Array<{ id: number; ads: Named | null; answer: string; undoes?: number | null }>, at: number, screen: string,
  opts: { tap?: string | null; building?: Json | null } = {}): Promise<{ answered: number; said: Said | null }> {
  const tapOf = (id: number) => (opts.tap ? `${opts.tap}-${id}` : null);
  const taps = pairs.map((p) => tapOf(p.id)).filter((t): t is string => t !== null);
  const landed = new Set(taps.length ? (await env.DB.prepare(`SELECT id FROM taps WHERE id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify(taps)).all<{ id: string }>()).results.map((r) => r.id) : []);
  let answered = 0;
  let said: Said | null = null;
  let wrote = false;
  for (const p of pairs) {
    const tap = tapOf(p.id);
    if (tap && landed.has(tap)) { answered++; continue; }
    let done: Answered;
    try {
      done = await answerPair(env, p.id, p.answer, at, screen, { tap, ads: p.ads, undoes: p.undoes ?? null, settle: false, building: opts.building ?? null });
    } catch (err) {
      if (!(tap && (await tapSeen(env, tap)))) throw err;   // the same tap, landed meanwhile
      done = { said: null };
    }
    if (done.said === null) { answered++; wrote = true; } else said ??= done.said;
  }
  if (wrote) {
    await tidied(env);
    const homes = (await env.DB.prepare(`SELECT DISTINCT COALESCE(p.merged_into, p.id) AS id FROM match_candidates m JOIN properties p ON p.id IN (m.a, m.b)
      WHERE m.id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(pairs.map((p) => p.id))).all<{ id: string }>()).results.map((r) => r.id);
    await refreshPrints(env, homes);
  }
  return { answered, said };
}

/** He takes one ad out of a home: "Not this home". The join that brought that ad's own home in
 *  is taken apart, later joins standing as they are. His answer is about the ads the list
 *  showed (`shown`): those that leave are one side, those that stay the other, and no home may
 *  hold one of each while it stands. It is recorded on the pair of the two homes of that join.
 *  A list that showed other ads than the home holds now stores nothing; an ad that is not in
 *  this home any more (a second tap) changes nothing. */
export async function separateAd(env: Env, home: string, listing: string, at: number, opts: { tap?: string | null; shown?: string[] | null } = {}): Promise<Answered> {
  for (let again = 0; again < 2; again++) {
    const done = await separateOnce(env, home, listing, at, opts);
    if (done !== CHANGED) return done;
  }
  return { said: 'changed' };
}

async function separateOnce(env: Env, home: string, listing: string, at: number, opts: { tap?: string | null; shown?: string[] | null }): Promise<Answered | typeof CHANGED> {
  const db = env.DB;
  const rows = await many(db, [
    db.prepare(`SELECT key, property_id FROM listings WHERE key = ?1 OR property_id = ?2 ORDER BY key`).bind(listing, home),
    db.prepare(`${STANDING} AND x.merged_into = ?1 ORDER BY j.id`).bind(home),
    db.prepare(`${PAIR} m WHERE EXISTS (SELECT 1 FROM joins j JOIN properties x ON x.id = j.absorbed
                  WHERE x.merged_into = ?1 AND ((m.a = j.kept AND m.b = j.absorbed) OR (m.a = j.absorbed AND m.b = j.kept)))`).bind(home),
  ]);
  const ad = rows[0]!.find((r) => r.key === listing);
  if (!ad) throw new Refused(400, `${listing} is not an ad`);
  if (ad.property_id !== home) return { said: 'out' };
  const here = rows[0]!.filter((r) => r.property_id === home).map((r) => String(r.key));
  if (!opts.shown || !sameKeys(opts.shown, here)) return { said: 'changed' };
  // The innermost join that lists it is the one that brought its own home in.
  const j = broughtBy(rows[1] as unknown as Standing[], listing);
  if (!j) throw new Refused(400, `${listing} did not come to ${home} by a join that stands: there is nothing to take apart`);
  const leaves = here.filter((k) => keysOf(j).includes(k));
  const stays = here.filter((k) => !leaves.includes(k));
  const [a, b] = [j.kept, j.absorbed].sort() as [string, string];
  const ads: Named = a === j.absorbed ? { a: leaves, b: stays } : { a: stays, b: leaves };
  const pair = (rows[2] as unknown as PairRow[]).find((p) => p.a === a && p.b === b) ?? null;
  const parts = await apart(env, j, at);
  if (parts === CHANGED) return CHANGED;
  const statements: D1PreparedStatement[] = [
    ...tapped(db, opts.tap, at),
    // What it was read against: the home holds the ads its list showed. That the join still
    // stands there is held by the taking apart itself, which writes nothing otherwise, and by
    // the guards at the end, which then refuse the answer that says they are apart.
    trip(db, 'moved_meanwhile', `${ADS_IN('?1')} IS NOT ?2`, home, JSON.stringify(sorted(here))),
    // A join the rules made has no pair yet: it gets one, and his answer.
    db.prepare(`INSERT OR IGNORE INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(a, b, j.who === 'rule' ? `joined by the rule ${j.rule ?? ''}`.trim() : 'joined', at, JSON.stringify(sorted(ads.a)), JSON.stringify(sorted(ads.b))),
    click(db, at, { id: pair?.id ?? null, a, b }, { answer: 'separate', evidence: pair?.evidence ? parseObject(pair.evidence) : null, undoes: null, listing, ads, facts: null }, home, 'home'),
    ...parts,
    project(db, { a, b }, { state: 'different', at, ads }),
    // Ads he had called the same home, in another pair, that this takes apart: he saw every ad
    // that leaves, so that answer ends here, by this click. Its Undo puts it back. Whether the
    // two sides of that pair are kept apart from here on is `keepApart`'s to say, below: the ad
    // that left may have been one of several on its side, and the rest are still one home.
    db.prepare(`UPDATE match_candidates SET decided = NULL, ended_by = (SELECT MAX(id) FROM actions)
                WHERE decided = 'same' AND NOT (a = ?1 AND b = ?2) AND ${SPREAD('match_candidates')}`).bind(a, b),
    keepApart(db),
    ...endGuards(db),
  ];
  const said = await write(env, statements, 'held_apart');
  if (said) return said === 'changed' ? CHANGED : { said };
  await tidied(env);
  await refreshPrints(env, [a, b, home]);
  return { said: null };
}

/** One write. A guard tripped (what it was read against changed meanwhile, or it would leave
 *  one of his answers broken: `changed`), or an address taken (`held`): nothing of it is stored. */
async function write(env: Env, statements: D1PreparedStatement[], held: Said): Promise<Said | null> {
  try {
    await env.DB.batch([...statements, changedData(env.DB)]);   // and what is worked out once per change, anew
    return null;
  } catch (err) {
    const text = String(err);
    if (text.includes('same_guard')) return 'changed';
    if (/UNIQUE constraint failed: (properties\.address_(key|id)|index 'one_home_per_)/.test(text)) return held;
    throw err;
  }
}

// ---------------------------------------------------------------- what the run reads and sends

/** Pairs the run reads at most: every one the site holds. */
const MOST_PAIRS = 20_000;

/** The pairs as the run reads them: one row for each two homes, on the homes the ads are in
 *  now, with his latest answer that stands between them. `decided` is `same` only while the
 *  ads he named are in one home (the pair is then given under the ids it was raised with), and
 *  `different` only while that is his answer; `decided_at` is when he gave it, null while he
 *  has decided nothing. `apart` says his word keeps the two apart, also
 *  when he has decided nothing (he was not sure, or took an answer back): the rules do not join
 *  those, and need not ask again. `settled` is the rule the run settled the pair by (null while
 *  it is a question), and `his` whether he has said anything about it (his_at): the run settles
 *  or asks again only a pair he has not. `moved`: he has said nothing about it, and its ads are no longer in the two
 *  homes it was raised between, so it does not wait for him (WAITING): the run asks anew, of the homes as they are. */
export async function candidatesNow(env: Env): Promise<Json[]> {
  const now = (x: string) => `COALESCE((SELECT merged_into FROM properties WHERE id = ${x}), ${x})`;
  // The first and the last home the ads of a side are in now, read in one look: two of them, and some of its ads have strayed.
  const homes = (side: 'a' | 'b') => `COALESCE((SELECT MIN(l.property_id) || ' ' || MAX(l.property_id) FROM ${SIDE('m', side)}), ${now(`m.${side}`)})`;
  const res = await env.DB.prepare(
    `SELECT m.id, m.a, m.b, ${homes('a')} AS ha, ${homes('b')} AS hb, ${TOUCH('m')} AS touch,
            m.reason, m.decided, m.decided_at, m.apart, m.evidence, m.settled, m.his_at IS NOT NULL AS his
     FROM match_candidates m ORDER BY m.a, m.b LIMIT ${MOST_PAIRS}`,
  ).all<Row>();
  // A pair of these very homes that he has said something about: no other question comes in its place.
  const his = new Set(res.results.filter((r) => Number(r.his) === 1).map((r) => `${r.a}|${r.b}`));
  const best = new Map<string, { row: Row; a: string; b: string; decided: string | null; rank: number; moved: boolean }>();
  for (const r of res.results) {
    const [[ha, za = ha], [hb, zb = hb]] = [String(r.ha).split(' '), String(r.hb).split(' ')] as [[string, string?], [string, string?]];
    const one = ha === hb || Number(r.touch) === 1;
    const [a, b] = one ? [String(r.a), String(r.b)] : [ha, hb].sort() as [string, string];
    const decided = one ? (r.decided === 'same' ? 'same' : null) : r.decided === 'different' ? 'different' : null;
    const moved = Number(r.his) !== 1 && !his.has(`${a}|${b}`) && (ha !== r.a || za !== r.a || hb !== r.b || zb !== r.b);
    // His answer first, the latest; then a pair his word keeps apart; then one that stands as it was asked; then the pair raised first.
    const rank = decided !== null ? 2e15 + Number(r.decided_at ?? 0) : Number(r.apart) === 1 ? 1e15 : moved ? 0 : 1;
    const was = best.get(`${a}|${b}`);
    if (!was || rank > was.rank) best.set(`${a}|${b}`, { row: r, a, b, decided, rank, moved });
  }
  return [...best.values()].map(({ row, a, b, decided, moved }) => ({ id: row.id, a, b, reason: row.reason, decided, decided_at: decided === null ? null : row.decided_at ?? null,
    apart: decided !== 'same' && Number(row.apart) === 1, evidence: row.evidence == null ? null : parseObject(row.evidence),
    settled: row.settled == null ? null : String(row.settled), his: Number(row.his) === 1, moved }));
}

/** A pair as the run sends it. Its ads are the ads its two homes hold when it is stored, and
 *  again each time the run sends it while he has said nothing about it; so is its reason, which
 *  the rules may word anew. A pair sent again never undoes what he said: once he has said
 *  anything about it, its ads and its reason stay as he was asked; what the run counted is
 *  refreshed while he has not decided, not sure included, and nothing else is touched. A pair between two homes that already hold an answer
 *  of his, whatever ids that pair was raised under, is not stored: he is not asked the same
 *  thing again. */
export function candidateStatement(db: D1Database, a: string, b: string, reason: string, at: number, evidence: string | null): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO match_candidates (a, b, reason, at, evidence, ads_a, ads_b) SELECT ?1, ?2, ?3, ?4, ?5, ${ADS_IN('?1')}, ${ADS_IN('?2')}
     WHERE NOT EXISTS (SELECT 1 FROM match_candidates d WHERE d.decided IS NOT NULL AND NOT (d.a = ?1 AND d.b = ?2)
       AND ((${HOME_OF('d', 'a')} = ?1 AND ${HOME_OF('d', 'b')} = ?2) OR (${HOME_OF('d', 'a')} = ?2 AND ${HOME_OF('d', 'b')} = ?1)))
     ON CONFLICT(a, b) DO UPDATE SET evidence = COALESCE(excluded.evidence, match_candidates.evidence),
       reason = CASE WHEN match_candidates.his_at IS NULL THEN excluded.reason ELSE match_candidates.reason END,
       ads_a = CASE WHEN match_candidates.his_at IS NULL THEN excluded.ads_a ELSE match_candidates.ads_a END,
       ads_b = CASE WHEN match_candidates.his_at IS NULL THEN excluded.ads_b ELSE match_candidates.ads_b END
     WHERE match_candidates.decided IS NULL`,
  ).bind(a, b, reason, at, evidence);
}

/** A pair the run's rules settled as two homes by a hard fact (`rule`, its name), or asked him about
 *  again (`rule` null): as a batch sends it, its two homes sorted (store.ts checkSettled). */
export interface Settled { a: string; b: string; rule: string | null }

/** A pair as the run settles it. A settled pair stops waiting for him (WAITING); with no rule it is
 *  his question again. Only a pair he has said nothing about: not one he answered, set aside or
 *  opened (his_at), whatever the run's rules say of it later. The run names the homes as they are now
 *  (candidatesNow), and a pair may have been raised under a home joined into one of them since: found by
 *  either, or it would wait for him, and be settled again, run after run. A pair the site does not hold
 *  changes nothing; neither does one sent again as it stands. */
export function settledStatement(db: D1Database, s: Settled): D1PreparedStatement {
  const joined = (x: string) => `(SELECT ${x} UNION ALL SELECT id FROM properties WHERE merged_into = ${x})`;
  return db.prepare(`UPDATE match_candidates SET settled = ?1 WHERE decided IS NULL AND his_at IS NULL AND settled IS NOT ?1
    AND ((a IN ${joined('?2')} AND b IN ${joined('?3')}) OR (a IN ${joined('?3')} AND b IN ${joined('?2')}))`)
    .bind(s.rule, s.a, s.b);
}

/** Why a merge or the placing of an ad was not done: the answer of his it would go against. */
export interface Hold { pair: number | null; his: 'different' | 'later' | 'taken_back' | 'same' | 'acted'; reason: string }

const holdOf = (d: His): Hold => d.decided === 'same'
  ? { pair: d.id, his: 'same', reason: `you said these ads are for the same home (pair ${d.id}). They stay together until you take one out` }
  : d.decided === 'different' ? { pair: d.id, his: 'different', reason: `you said these are two homes (pair ${d.id}). Only you can join them` }
    : d.later ? { pair: d.id, his: 'later', reason: `you were unsure about these two ads and set them aside (pair ${d.id}). Only you can join them` }
      : { pair: d.id, his: 'taken_back', reason: `you took back your answer about these two ads (pair ${d.id}). Only you can join them` };

/** What of a batch goes against a standing answer of his, judged on what was read: the merges,
 *  in the order sent, and then the listing rows that place an ad in another home than it is in.
 *  `word.at` holds where every ad his pairs name is, and every stored ad of the batch.
 *
 *  A merge is held when he acted on the home it would merge away, or when it would put an ad
 *  from each side of a pair he keeps apart in one home, counting the merges before it. A
 *  listing row is held when, with every other row placed as sent, a home would hold an ad from
 *  each side of such a pair, or ads he called the same home would be in two homes; rows that
 *  move those ads together are not. The write's own guards check the same of what it leaves. */
export function holds(word: Word, merges: Array<{ from: string; into: string }>, rows: Array<{ key: string; to: string }>, acted: Set<string>):
  { merges: Array<Hold | null>; listings: Map<string, Hold>; at: Map<string, string> } {
  const at = new Map(word.at);         // where each ad is once the merges that are made are made
  const kept = word.pairs.filter((d) => d.apart);
  const out = { merges: [] as Array<Hold | null>, listings: new Map<string, Hold>(), at };
  for (const m of merges) {
    if (acted.has(m.from)) {
      out.merges.push({ pair: null, his: 'acted', reason: acted.has(m.into) ? `you answered on both ${m.from} and ${m.into}. Only you can say whether these are one home`
        : `you answered on ${m.from} but not on ${m.into}, so ${m.from} must be the one that stays` });
      continue;
    }
    const next = new Map([...at].map(([k, h]) => [k, h === m.from ? m.into : h]));
    const against = kept.find((d) => touches(d, next));
    out.merges.push(against ? holdOf(against) : null);
    if (!against) for (const [k, h] of next) at.set(k, h);
  }
  const moves = rows.filter((r) => at.has(r.key) && at.get(r.key) !== r.to);
  const together = word.pairs.filter((d) => d.decided === 'same');
  for (;;) {
    const next = new Map(at);
    for (const mv of moves) if (!out.listings.has(mv.key)) next.set(mv.key, mv.to);
    const against = kept.find((d) => touches(d, next)) ?? together.find((d) => spreads(d, next));
    if (!against) break;
    const named = new Set([...against.a, ...against.b]);
    const mine = moves.filter((mv) => !out.listings.has(mv.key) && named.has(mv.key));
    if (!mine.length) break;       // not of these rows' making: the write's own guard refuses it
    for (const mv of mine) out.listings.set(mv.key, holdOf(against));
  }
  return out;
}

export type { Json };
