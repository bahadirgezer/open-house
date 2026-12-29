// Two homes become one, and one home becomes two again. The same statements for a merge the
// run sends and for his "Same home"; each join is written down first (the `joins`
// table), with everything that moves, so that taking it apart puts back exactly that.
//
// What moves is the machine's: the listings, the events of those listings, the homes that
// pointed at the one that goes, each hunt's "opportunity" push, the address when the home that
// stays has none, and its place (what the run looked up about where it stands) when the home that
// stays has none and stands where it was read; a place that does not move is dropped, to be looked
// up again. What he did, his answers, marks, notes and steps, never moves: it stays under the id he
// did it on, and the home that stays shows it as History.
//
// A join is every hunt's at once: no statement here names a hunt, so none can miss a hunt made
// between a read and the write.

import { placeMerge, placeMoves } from './lib/place.ts';
import { OWNER_HUNT } from './people.ts';
import { EXTRAS } from './lib/price.ts';

export interface Joined {
  from: string;                 // the home that goes into the other
  into: string;                 // the home that stays
  /** The home `into` is in now, when that is not `into` itself: a join put back inside a later one. */
  home?: string;
  at: number;
  who: 'rule' | 'him';
  rule?: string | null;         // the rule's name, for a join by a rule
  run?: string | null;          // the run that sent it
  /** His click is the statement just before these: the join names it. */
  byClick?: boolean;
  /** Since when the two were one home, when this puts back a join he had taken apart. */
  since?: number | null;
}

/** A home as a join found it: what taking the join apart gives it back. */
export interface Was {
  id: string; first_seen: number | null; address_id: string | null; postcode?: string | null; lat?: number | null; lon?: number | null; street: string | null; number: string | null; box: string | null;
  address_key: string | null; address_slot: number; identity_version: number | null;
}

const WAS = (id: string) => `(SELECT json_object('id', id, 'first_seen', first_seen, 'address_id', address_id, 'postcode', postcode, 'lat', lat, 'lon', lon, 'street', street, 'number', number, 'box', box,
  'address_key', address_key, 'address_slot', address_slot, 'identity_version', identity_version) FROM properties WHERE id = ${id})`;
/** The "opportunity" pushes of a home as they are, an object by hunt ('{}' for none): what each
 *  hunt was told about it, or is about to be. */
const PUSHES = (id: string) => `(SELECT json_group_object(hunt_id, json_object('at', at, 'sent_at', sent_at, 'sending_until', sending_until, 'title', title,
  'message', message, 'click', click, 'line', line, 'held_below', held_below)) FROM pushes WHERE kind = 'opportunity' AND key = ${id})`;

/** Of the current verdicts of the homes `homes` (SQL), the one of each hunt that stands for the home they are
 *  together. Two readings of one flat by one judge differ by hardly more than two readings of
 *  the very same input, so either is as good as reading it again. A judge who saw
 *  the photos before the screen, which reads words; then the newest judge; of one judge a final call before an
 *  assessment, being two readings; then the latest. */
export const STANDS = (homes: string) => BEST(`verdicts WHERE property_id IN (${homes}) AND current = 1`);
const BEST = (from: string) => `SELECT id FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY hunt_id ORDER BY stage = 'screen', judge_at DESC, stage_rank DESC, at DESC, id) AS n FROM (
    SELECT id, hunt_id, stage, stage_rank, at, MAX(at) OVER (PARTITION BY hunt_id, judge_version) AS judge_at FROM ${from})) WHERE n = 1`;
/** The same of a home `?3` as it is without `?1`: of the last verdict given on each home that is in it still. */
const STANDS_WITHOUT = BEST(`(SELECT *, ROW_NUMBER() OVER (PARTITION BY hunt_id, substr(id, 1, instr(id, ':') - 1) ORDER BY at DESC, stage_rank DESC) AS last FROM verdicts
      WHERE property_id IN (SELECT ?3 UNION ALL SELECT id FROM properties WHERE merged_into = ?3 AND id <> ?1)) WHERE last = 1`);
const MAILED = (l: string): string => `COALESCE(json_extract(${l}.data, '$.detail'), '') = 'mail'`;
/** What may part the thousands of an amount: a dot, a comma, the two apostrophes, a space and the two that do not break. As SQL (house/price.py names has the same). */
const PARTS = [`'.'`, `','`, `''''`, `'’'`, `' '`, 'char(160)', 'char(8239)'];
/** Whether an ad on its site, of the home of the ad `l`, gives the amount `n` in its text, and not as a part of another: 31.200 does not stand in 312.000. */
const NAMED = (n: string): string => `EXISTS (SELECT 1 FROM listings t WHERE t.property_id = l.property_id AND t.gone = 0
  AND ' ' || ${PARTS.reduce((text, part) => `replace(${text}, ${part}, '')`, `json_extract(t.data, '$.description')`)} || ' ' GLOB '*[^0-9]' || CAST(${n} AS TEXT) || '[^0-9]*')`;
/** Whether the price box of the ad `l` is to be taken for a typing error (house/price.py slips): more than a fifth under another ad's, whose amount a text names, while none names
 *  this one. The prices are compared first, so that few texts are read. */
const SLIP = `(EXISTS (SELECT 1 FROM listings o WHERE o.property_id = l.property_id AND o.gone = 0 AND l.price < 0.8 * o.price AND NOT ${MAILED('o')} AND ${NAMED('o.price')}) AND NOT ${NAMED('l.price')})`;
/** Use the lowest live asking price, a typing error left aside. A mail alert fills a gap only. */
export const ASKS = (ids: string) => {
  const its = `FROM listings l WHERE l.property_id = properties.id AND l.gone = 0 AND l.price > 0`;
  const least = `(SELECT l.price ${its} ORDER BY ${MAILED('l')}, ${SLIP}, l.price LIMIT 1)`;
  return `UPDATE properties SET price = ${least} WHERE id IN (${ids}) AND merged_into IS NULL AND EXISTS (SELECT 1 ${its}) AND price IS NOT ${least}`;
};
/** The homes `ids` (SQL) as their ads still there say they stand: under option when one of them says so (some sites never
 *  do, so one is enough), gone when all of them say sold, else for sale. One with no ad there is left to the
 *  database's triggers. */
export const OFFERED = (ids: string) => {
  const its = `FROM listings l WHERE l.property_id = properties.id AND l.gone = 0`;
  const now = `CASE WHEN EXISTS (SELECT 1 ${its} AND l.status = 'under_option') THEN 'under_option'
    WHEN EXISTS (SELECT 1 ${its} AND COALESCE(l.status, '') <> 'sold') THEN 'for_sale' ELSE 'gone' END`;
  return `UPDATE properties SET status = ${now} WHERE id IN (${ids}) AND merged_into IS NULL AND EXISTS (SELECT 1 ${its}) AND status <> ${now}`;
};
/** The home a verdict was given on, whatever home holds it now: the first part of its id (store.ts verdictRow). */
export const GIVEN_ON = (v = 'verdicts') => `substr(${v}.id, 1, instr(${v}.id, ':') - 1)`;

/** The join, as statements for one batch. The first writes it down, with what is about to
 *  move, unless `from` is in the home already: so a merge sent twice is written down once. Every
 *  statement after it is safe to run twice. */
export function joinStatements(db: D1Database, j: Joined): D1PreparedStatement[] {
  const { from, into } = j;
  const home = j.home ?? into;
  return [
    db.prepare(
      `INSERT INTO joins (at, kind, kept, absorbed, who, rule, run_id, action_id, listings, carried)
       SELECT ?1, 'join', ?2, ?3, ?4, ?5, ?6, CASE WHEN ?7 = 1 THEN (SELECT MAX(id) FROM actions) END,
         json((SELECT json_group_array(key) FROM (SELECT key FROM listings WHERE property_id = ?3 ORDER BY key))),
         json_object(
           'events', json((SELECT json_group_array(id) FROM events WHERE property_id = ?3)),
           'pointing', json((SELECT json_group_array(id) FROM properties WHERE merged_into = ?3)),
           'judged', json((SELECT json_group_array(id) FROM verdicts WHERE property_id IN (?3, ?8) AND current = 1)),
           'push', json_object('from', json(${PUSHES('?3')}), 'kept', json(${PUSHES('?8')})),
           'since', ?9,
           'was', json_array(json(${WAS('?2')}), json(${WAS('?8')})),
           'place', json((SELECT json_object('looked_up_at', looked_up_at) FROM place WHERE property_id = ?3 AND ${placeMoves('?8')})))
       WHERE NOT EXISTS (SELECT 1 FROM properties WHERE id = ?3 AND merged_into = ?8)`,
    ).bind(j.at, into, from, j.who, j.rule ?? null, j.run ?? null, j.byClick ? 1 : 0, home, j.since ?? null),
    db.prepare(`UPDATE properties SET merged_into = ?1 WHERE id = ?2 OR merged_into = ?2`).bind(home, from),
    db.prepare(`UPDATE properties SET first_seen = MIN(first_seen, (SELECT first_seen FROM properties WHERE id = ?1)) WHERE id IN (?2, ?3)`).bind(from, into, home),
    // One home per address holds through a join: a home that stays without an address of its
    // own takes the address of the one that goes, with its place among the homes there, and its
    // postcode. An ad that hides its address may give a different postcode, and the key
    // depends on both the street and the postcode.
    // The register is asked about it anew, for its point.
    db.prepare(`UPDATE properties SET register_checked = NULL, (postcode, street, number, box, address_key, address_slot, identity_version) =
                  (SELECT postcode, street, number, box, address_key, address_slot, identity_version FROM properties WHERE id = ?1)
                WHERE id IN (?2, ?3) AND address_key IS NULL AND (SELECT address_key FROM properties WHERE id = ?1) IS NOT NULL`).bind(from, into, home),
    // The register's id of the address goes along when the home that stays has none and stands at that
    // address, unless another live home holds it (a second home at that address, in another slot). An id
    // of another address would say the register knows the one that stays, and it does not.
    db.prepare(`UPDATE properties SET address_id = (SELECT address_id FROM properties WHERE id = ?1)
                WHERE id IN (?2, ?3) AND address_id IS NULL AND address_key IS (SELECT address_key FROM properties WHERE id = ?1) AND NOT EXISTS (
                  SELECT 1 FROM properties o WHERE o.id <> properties.id AND o.merged_into IS NULL AND o.address_slot = properties.address_slot
                    AND o.address_id = (SELECT address_id FROM properties WHERE id = ?1))`).bind(from, into, home),
    db.prepare(`UPDATE listings SET property_id = ? WHERE property_id = ?`).bind(home, from),
    db.prepare(ASKS('?1')).bind(home),
    db.prepare(EXTRAS('?1')).bind(home),
    db.prepare(OFFERED('?1')).bind(home),
    // An event both homes have (the same kind at the same time) stays where it is: nothing is deleted.
    db.prepare(`UPDATE OR IGNORE events SET property_id = ? WHERE property_id = ?`).bind(home, from),
    // The two were judged as two homes: in each hunt the better founded verdict is the home's from now on, and
    // moves to it if it was the other's. The other one is kept where it was given, no longer current. Sent
    // twice, the home that goes has none left that is current, and nothing changes.
    db.prepare(`UPDATE verdicts SET current = 0 WHERE property_id IN (?1, ?2) AND current = 1 AND id NOT IN (${STANDS('?1, ?2')})`).bind(from, home),
    db.prepare(`UPDATE verdicts SET property_id = ?2 WHERE property_id = ?1 AND current = 1`).bind(from, home),
    // A home a lowered floor holds (numbers.ts saveNumbers) takes in one the hunt was told about: it was told. Of two
    // that are held, the higher floor holds.
    db.prepare(`UPDATE pushes SET held_below = (SELECT CASE WHEN f.held_below IS NULL THEN NULL ELSE MAX(f.held_below, pushes.held_below) END
                  FROM pushes f WHERE f.kind = 'opportunity' AND f.key = ?1 AND f.hunt_id = pushes.hunt_id)
                WHERE kind = 'opportunity' AND key = ?2 AND held_below IS NOT NULL
                  AND EXISTS (SELECT 1 FROM pushes f WHERE f.kind = 'opportunity' AND f.key = ?1 AND f.hunt_id = pushes.hunt_id)`).bind(from, home),
    // What a hunt was told about the home that goes counts for the home that stays, unless that
    // hunt has its own there. Either way the join wrote both down first (`push`), and gives them back.
    db.prepare(`UPDATE OR IGNORE pushes SET key = ? WHERE kind = 'opportunity' AND key = ?`).bind(home, from),
    db.prepare(`DELETE FROM pushes WHERE kind = 'opportunity' AND key = ?`).bind(from),
    // The place is the run's reading of a point: it moves to the home that stays only when that
    // one has none and stands where it was read (place.ts placeMoves). The join writes down the
    // reading that moved (`carried.place`), and taking the join apart gives it back.
    ...placeMerge(db, from, home),
  ];
}

/** A join as written down. */
export interface JoinRow {
  id: number; at: number; kind: string; kept: string; absorbed: string; who: string; rule: string | null;
  action_id: number | null; listings: string; carried: string; undoes: number | null;
}

/** A push as a join found it. */
export interface PushWas { at: number; sent_at: number | null; sending_until: number | null; title: string; message: string; click: string | null; line?: number | null; held_below?: number | null }
/** Each hunt's push on a home, by hunt. */
export type PushesWas = Record<string, PushWas>;
export interface Carried {
  events?: number[]; pointing?: string[]; was?: Was[]; push?: { from: PushesWas; kept: PushesWas } | null; since?: number | null;
  /** The place of the home that went, when it moved to the home that stayed: which reading it was. */
  place?: { looked_up_at: number } | null;
}

export function carriedOf(raw: string): Carried {
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return {};
    const c = v as Carried;
    const pushed = (x: unknown): PushWas | null => (x && typeof x === 'object' && typeof (x as PushWas).title === 'string' && typeof (x as PushWas).at === 'number' ? (x as PushWas) : null);
    // By hunt. A join written down before there were several hunts held the owner's hunt's push alone, as the push
    // itself or null: it is his hunt's.
    const byHunt = (x: unknown): PushesWas => {
      const one = pushed(x);
      if (one) return { [OWNER_HUNT]: one };
      if (!x || typeof x !== 'object') return {};
      return Object.fromEntries(Object.entries(x).flatMap(([hunt, p]) => { const w = pushed(p); return w ? [[hunt, w]] : []; }));
    };
    const p = c.push as { from?: unknown; kept?: unknown } | null | undefined;
    return { events: Array.isArray(c.events) ? c.events : [], pointing: Array.isArray(c.pointing) ? c.pointing : [],
      was: Array.isArray(c.was) ? c.was.filter((w) => w && typeof w === 'object' && typeof w.id === 'string') : [],
      push: p && typeof p === 'object' ? { from: byHunt(p.from), kept: byHunt(p.kept) } : null,
      since: typeof c.since === 'number' ? c.since : null,
      place: c.place && typeof c.place === 'object' && typeof c.place.looked_up_at === 'number' ? { looked_up_at: c.place.looked_up_at } : null };
  } catch {
    return {};
  }
}

/** A home that holds what the home now leaving brought, and gives it back: its address
 *  (`address`), the register's id (`register`), when it was first seen (`seen`), its pin (`pin`). What
 *  it holds is that home's as the caller read it, which two older ways of writing one address may hide
 *  from the database (a home merged away keeps the key an older reading made). */
export interface Restore { was: Was; address: boolean; register: boolean; seen: boolean; pin?: boolean }

/** Take a join apart, as statements for one batch: written down first, then the listings that
 *  moved go back to the home they came from, which is live again in `slot`, with the events of
 *  those listings, the homes that pointed at it and its push. `home` is the home they are in
 *  now. Nothing he did moves, since nothing moved when they were joined. Each home on the way
 *  that borrowed the address gives it back (`restores`) before the home is live again, so the
 *  address is never held twice. The caller has checked that `absorbed` is in `home` now; every
 *  statement says so again, so a change meanwhile moves nothing. */
export function apartStatements(db: D1Database, join: JoinRow, at: number, slot: number, home: string, restores: Restore[], byClick: boolean): D1PreparedStatement[] {
  const { kept, absorbed } = join;
  const c = carriedOf(join.carried);
  const list = (v: unknown[] | undefined) => JSON.stringify(Array.isArray(v) ? v : []);
  // The join stands as read: its home is in the home it was read in, and nothing took it apart since.
  const still = `(EXISTS (SELECT 1 FROM properties x WHERE x.id = ?1 AND x.merged_into = ?2) AND NOT EXISTS (SELECT 1 FROM joins u WHERE u.undoes = ${Math.trunc(Number(join.id))}))`;
  const back: D1PreparedStatement[] = [];
  for (const r of restores) {
    const w = r.was;
    if (r.address) {
      back.push(db.prepare(`UPDATE properties SET street = ?4, number = ?5, box = ?6, address_key = ?7, address_slot = ?8, identity_version = ?9,
                              postcode = CASE WHEN ?11 = 1 THEN ?10 ELSE postcode END,
                              lat = CASE WHEN placed_key IS NULL THEN lat ELSE ?12 END, lon = CASE WHEN placed_key IS NULL THEN lon ELSE ?13 END, placed_key = NULL, register_checked = NULL
                            WHERE id = ?3 AND ${still} AND address_slot = (SELECT address_slot FROM properties WHERE id = ?1)`)
        .bind(absorbed, home, w.id, w.street, w.number, w.box, w.address_key, w.address_slot, w.identity_version, w.postcode ?? null, 'postcode' in w ? 1 : 0, w.lat ?? null, w.lon ?? null));   // the register's point was the borrowed address's
    }
    if (r.pin) {
      back.push(db.prepare(`UPDATE properties SET lat = NULL, lon = NULL WHERE id = ?3 AND ${still} AND (lat, lon) IS (SELECT lat, lon FROM properties WHERE id = ?1)`).bind(absorbed, home, w.id));
    }
    if (r.register) {
      back.push(db.prepare(`UPDATE properties SET address_id = NULL WHERE id = ?3 AND ${still} AND address_id IS (SELECT address_id FROM properties WHERE id = ?1)`)
        .bind(absorbed, home, w.id));
    }
    if (r.seen) {
      back.push(db.prepare(`UPDATE properties SET first_seen = ?4 WHERE id = ?3 AND ${still} AND first_seen = (SELECT first_seen FROM properties WHERE id = ?1)`)
        .bind(absorbed, home, w.id, w.first_seen));
    }
  }
  // Each hunt's push the home had when it was joined is its push again, as it was: moved back from
  // the home that stayed where that hunt had none of its own there, written again where it had. Two
  // statements however many hunts, each hunt's push named in its JSON (`m`). A home that had none
  // in the hunt of whoever took it apart gets a mark there instead, below.
  const had = c.push?.from ?? {}, hadKept = c.push?.kept ?? {};
  const moved = Object.entries(had).filter(([hunt]) => !hadKept[hunt]).map(([hunt, p]) => ({ hunt, at: p.at, title: p.title }));
  const again = Object.entries(had).filter(([hunt]) => hadKept[hunt]).map(([hunt, p]) => ({ hunt, ...p }));
  const m = (field: string) => `json_extract(m.value, '$.${field}')`;
  if (moved.length) {
    back.push(db.prepare(`UPDATE OR IGNORE pushes SET key = ?1 WHERE kind = 'opportunity' AND key = ?2
                            AND EXISTS (SELECT 1 FROM json_each(?3) m WHERE ${m('hunt')} = pushes.hunt_id AND ${m('at')} = pushes.at AND ${m('title')} = pushes.title)
                            AND ${still}`).bind(absorbed, home, JSON.stringify(moved)));
  }
  if (again.length) {
    back.push(db.prepare(`INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, sent_at, sending_until, title, message, click, line, held_below)
                          SELECT ${m('hunt')}, 'opportunity', ?1, ${m('at')}, ${m('sent_at')}, ${m('sending_until')}, ${m('title')}, ${m('message')}, ${m('click')}, ${m('line')}, ${m('held_below')}
                          FROM json_each(?3) m WHERE ${still}`).bind(absorbed, home, JSON.stringify(again)));
  }
  // Every statement holds only while the join stands as read: a taking apart built on a stale
  // read writes nothing at all, not even its mark. Written down last, and the home made a home
  // of its own just before, so the statements before them can still see how it was.
  return [
    ...back,
    db.prepare(`UPDATE listings SET property_id = ?1 WHERE property_id = ?2 AND key IN (SELECT value FROM json_each(?3)) AND ${still}`).bind(absorbed, home, join.listings),
    db.prepare(`UPDATE OR IGNORE events SET property_id = ?1 WHERE property_id = ?2 AND id IN (SELECT value FROM json_each(?3)) AND ${still}`).bind(absorbed, home, list(c.events)),
    db.prepare(`UPDATE properties SET merged_into = ?1 WHERE merged_into = ?2 AND id IN (SELECT value FROM json_each(?3)) AND ${still}`).bind(absorbed, home, list(c.pointing)),
    // Its place, when the join moved it to the home that stayed and that is still the reading
    // there: read at its own point, it is its own again, and the home that stayed has none.
    ...(c.place ? [db.prepare(`UPDATE place SET property_id = ?1 WHERE property_id = ?2 AND looked_up_at = ?3
                                 AND NOT EXISTS (SELECT 1 FROM place o WHERE o.property_id = ?1) AND ${still}`).bind(absorbed, home, c.place.looked_up_at)] : []),
    // Its rooms: what was read of the home that stays since the two were one was read from the other's photos too, and goes. It is read again.
    ...['sun_read', 'home_reads'].map((read) => db.prepare(`DELETE FROM ${read} WHERE property_id = ?2 AND COALESCE(at, read_at) >= ?3 AND ${still}`).bind(absorbed, home, join.at)),
    // A verdict given on it, or on a home it had taken in before, goes back with it, from the home or from another it
    // took in, where a verdict that did not stand was left. Then each of the two that has none current in a hunt has
    // the best founded of the last ones given on the homes it is made of now. One given since the join stays the home's.
    db.prepare(`UPDATE verdicts SET property_id = ?1, current = 0 WHERE property_id IN (SELECT ?2 UNION ALL SELECT id FROM properties WHERE merged_into = ?2 AND id <> ?1)
                  AND ${GIVEN_ON()} IN (SELECT ?1 UNION ALL SELECT value FROM json_each(?3)) AND ${still}`).bind(absorbed, home, list(c.pointing)),
    ...[absorbed, home].map((id) => db.prepare(`UPDATE verdicts SET current = 1, property_id = ?3 WHERE id IN (${STANDS_WITHOUT})
                  AND NOT EXISTS (SELECT 1 FROM verdicts c WHERE c.hunt_id = verdicts.hunt_id AND c.property_id = ?3 AND c.current = 1)
                  AND ${still}`).bind(absorbed, home, id)),
    // Whoever took it apart is looking at it: in their hunt it is not news to push, and a home
    // that has no push there gets a mark. So does the home that stays, when the verdict it has again is an
    // opportunity of before, over a floor lowered since. Their click is the statement just before these (the
    // join below names it the same way); taken apart by no click, there is no one to spare.
    db.prepare(`INSERT OR IGNORE INTO pushes (hunt_id, kind, key, at, sent_at, title, message)
                SELECT a.hunt_id, 'opportunity', h.value, ?3, ?3, 'Taken apart by you', '' FROM actions a, json_each(json_array(?1, ?2)) h WHERE ?4 = 1 AND a.id = (SELECT MAX(id) FROM actions) AND ${still}
                  AND (h.value = ?1 OR EXISTS (SELECT 1 FROM verdicts v JOIN hunts t ON t.id = v.hunt_id WHERE v.hunt_id = a.hunt_id AND v.property_id = ?2
                    AND v.current = 1 AND v.stage = 'final' AND v.tier = 'opportunity' AND v.score >= t.alert_floor))`)
      .bind(absorbed, home, at, byClick ? 1 : 0),
    db.prepare(`UPDATE properties SET merged_into = NULL, address_slot = ?3 WHERE id = ?1 AND merged_into = ?2 AND ${still}`).bind(absorbed, home, slot),
    db.prepare(ASKS('?1, ?2')).bind(absorbed, home),
    db.prepare(EXTRAS('?1, ?2')).bind(absorbed, home),
    db.prepare(OFFERED('?1, ?2')).bind(absorbed, home),
    db.prepare(`INSERT INTO joins (at, kind, kept, absorbed, who, action_id, listings, carried, undoes)
                SELECT ?1, 'apart', ?2, ?3, 'him', CASE WHEN ?4 = 1 THEN (SELECT MAX(id) FROM actions) END, ?5, '{}', ?6
                WHERE (SELECT merged_into FROM properties WHERE id = ?3) IS NULL AND NOT EXISTS (SELECT 1 FROM joins u WHERE u.undoes = ?6)`)
      .bind(at, kept, absorbed, byClick ? 1 : 0, join.listings, join.id),
  ];
}
