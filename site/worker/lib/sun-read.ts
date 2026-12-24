// On which side of its building each room of a home is, as it was seen in its photos. The run's reader (house/sun/rooms.py) is handed the homes worth opening whose sides
// are known and whose rooms were read (home-read.ts), and says of each room that is asked one on which of those sides it is, and in which photo that is to be seen. It is
// kept in a table of its own (sun_read), under what a person says and over what the map says (rooms.ts standing), and the home's score follows in the same write.
// A run of before the rooms were read says it of the five fixed ones: that is taken as it was.

import type { Env } from '../env.ts';
import { CONTRACT, Refused } from '../store.ts';
import { isHttps } from './html.ts';
import { IN_ORDER, line, PHOTOS_OF, WORTH_OPENING } from './home-read.ts';
import { anchorsOf, countsAs, isSided, lookedBefore, SIDED, type HomeReading } from './rooms.ts';
import { AGAIN, homeReadingOf, keep, keptBy, moved, SETS, sidesReadOf, STAND_NOW, sumsOf, underLease, whole, type Left, type Note } from './sun.ts';
import { ROOMS, type Room } from './sun-kit.ts';

type Json = Record<string, unknown>;

export const MOST = 40;       // homes handed out a call
const ROWS = 8;        // homes a batch: each is scored in it, and a request has 10 ms (sun.ts RESCORED)
const PICTURES = 4;    // photos a room's sentence may name

export const LOOKED_WRONG = ['answer', 'photos', 'refused', 'maps'];
const LEFTS: Left[] = ['unsure', 'differs', 'missing'];
const HOWS = ['view', 'plan', 'outside', 'words'];
const FLOORS = ['ad', 'plan', 'photos'];

// ---------------------------------------------------------------- which homes are to be read

/** Every home whose rooms are to be put on its sides: for sale and worth opening, with sides by these sums (?1), of the building a person pointed out where one did, whose rooms were read and of which one is asked
 *  a side, and that this reader (?2) has not looked at as it is now: with another building, or by another reading of its rooms, or for the last time when a map did not answer, before ?3. */
const WAITING = `SELECT p.id, COUNT(*) AS n_ads, SUM(COALESCE(json_array_length(l.data, '$.photos'), 0)) AS n_photos, w.saved, w.best, p.first_seen, r.why IS NOT NULL AS failed
  FROM ${WORTH_OPENING} w
    CROSS JOIN properties p ON p.id = w.id AND p.merged_into IS NULL AND p.status <> 'gone'
    CROSS JOIN sun s ON s.property_id = p.id AND s.sides IS NOT NULL AND s.version >= ?1 AND s.address_key IS p.address_key
    CROSS JOIN home_reads hr ON hr.property_id = p.id AND hr.reading IS NOT NULL
    CROSS JOIN listings l ON l.property_id = p.id AND l.gone = 0
    LEFT JOIN sun_read r ON r.property_id = p.id
    LEFT JOIN ${SETS} t ON t.home = p.id
  WHERE s.asked IS t.building AND (r.read_at IS NULL OR r.reader <> ?2 OR r.building <> s.building OR r.looked_of IS NOT hr.at OR (r.why = 'maps' AND r.read_at < ?3))
    AND EXISTS (SELECT 1 FROM json_each(hr.reading, '$.rooms') q, json_each(q.value, '$.is') k WHERE k.value IN (${SIDED.map((k) => `'${k}'`).join(', ')}))
  GROUP BY p.id`;

/** One of them as its reader is given it: the home's facts, every ad with its photos and words, its rooms as they were read and when, and its sums as they are kept. */
const HANDED = `json_object('property_id', p.id, 'type', p.type, 'bedrooms', p.bedrooms, 'living_m2', p.living_m2, 'box', p.box, 'ads', q.n_ads, 'photos', q.n_photos, 'of', hr.at, 'reading', json(hr.reading),
  'listings', json((SELECT json_group_array(json_object('key', a.key, 'source', a.source, 'gone', json(iif(a.gone, 'true', 'false')), 'data', json_object(
      'photos', ${PHOTOS_OF('a')}, 'description', json_extract(a.data, '$.description'),
      'build_year', json_extract(a.data, '$.build_year'), 'floor', json_extract(a.data, '$.floor'),
      'terrace_faces', json_extract(a.data, '$.terrace_faces'), 'garden_faces', json_extract(a.data, '$.garden_faces'))))
    FROM (SELECT * FROM listings WHERE property_id = p.id ORDER BY first_seen, key) a)),
  'sun', json_object('building', s.building, 'top', s.top, 'back', s.back, 'x', s.x, 'y', s.y, 'lat', s.lat, 'lon', s.lon, 'sides', json(s.sides), 'plan', json(s.plan)))`;

/** `GET /api/state?kind=rooms`: the next `most` of them (IN_ORDER), and how many there are in all. The database writes each home's text itself,
 *  and this Worker reads nothing of it: ten homes are 300 KB. */
export async function stateRooms(env: Env, version: number, reader: string, most: number, now: number): Promise<string> {
  const got = await env.DB.prepare(
    `WITH todo AS MATERIALIZED (${WAITING}) SELECT n.waiting, h.home FROM (SELECT COUNT(*) AS waiting FROM todo) n
     LEFT JOIN (SELECT ${HANDED} AS home, q.nth FROM (${IN_ORDER('?4', ', n_ads, n_photos')}) q CROSS JOIN properties p ON p.id = q.id CROSS JOIN sun s ON s.property_id = q.id CROSS JOIN home_reads hr ON hr.property_id = q.id) h ON 1 ORDER BY h.nth`,
  ).bind(version, reader, now - AGAIN, most).all<{ waiting: number; home: string | null }>();
  return `{"waiting":${got.results[0]!.waiting},"rows":[${got.results.flatMap((r) => r.home ?? []).join(',')}]}`;
}

// ---------------------------------------------------------------- what was read

/** One home's row as it came: the look, and what it said, or `why` it said nothing. `of`: the reading whose rooms it is by, or null for a run of before, which says it of the five fixed rooms: there each photo
 *  has its address (Note), here only its number. */
interface Look<N> {
  property_id: string; read_at: number; reader: string; building: string; ads: number; photos: number; of: number | null; why: string | null; error: string | null;
  said: { rooms: Record<string, string[]>; left: Record<string, Left>; notes: Record<string, N>; looks: Record<string, string>; floor: number | null; floor_from: string | null } | null;
}
type Numbered = Omit<Note, 'photos'> & { photos: Array<number | [number, string]> };
const LOOK = ['read_at', 'reader', 'building', 'ads', 'photos', 'looked_of', 'why', 'error'], SAID = ['at', 'outline', 'rooms', 'left_open', 'notes', 'floor', 'floor_from', 'by_room'];
const ON_THE_WIRE = ['property_id', 'read_at', 'reader', 'building', 'ads', 'photos', 'why', 'error', 'rooms', 'left', 'notes', 'floor', 'floor_from'], BY_ROOM = ['of', 'looks'];

const words = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max;
const isSide = (k: unknown): k is string => typeof k === 'string' && /^\d{1,3}s?(c\d{1,2})?$/.test(k);
const isObject = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
const areKeys = (v: unknown): v is string[] => Array.isArray(v) && v.length >= 1 && v.length <= 14 && v.every(isSide) && new Set(v).size === v.length;

/** One room's note, with nothing but what a page may use of it; the words of what is wrong with it otherwise. `numbered`: its photos are numbers of the reading. */
function noteOf(v: unknown, numbered: boolean): Numbered | string {
  if (!isObject(v)) return 'must be an object';
  const { sides = [], ad = null, says = [], sure = null, how = null, named = null, photos = [], why } = v;
  if (!words(why, 400)) return '"why" must be text of 1 to 400 characters';
  if (!(Array.isArray(sides) && !sides.length) && !areKeys(sides)) return '"sides" must be sides by their names';
  if (ad !== null && ad !== 'agrees' && ad !== 'differs') return '"ad" must be agrees, differs or null';
  if (!Array.isArray(says) || says.length > 8 || !says.every((d) => whole(d, 0, 359))) return '"says" must be whole degrees';
  if (sure !== null && !whole(sure, 0, 100)) return '"sure" must be 0 to 100, or null';
  if (how !== null && !HOWS.includes(how as string)) return `"how" must be one of ${HOWS.join(', ')}, or null`;
  if (named !== null && !words(named, 160)) return '"named" must be text of 1 to 160 characters, or null';
  if (!Array.isArray(photos) || photos.length > PICTURES || !photos.every((p) => (numbered ? whole(p, 1, 99) : Array.isArray(p) && p.length === 2 && whole(p[0], 1, 99) && words(p[1], 600) && isHttps(p[1])))) {
    return `"photos" must be at most ${PICTURES} photos, each its number${numbered ? '' : ' and its https address'}`;
  }
  return { sides: sides as string[], ad, says: says as number[], sure: sure as number | null, how: how as string | null, named, photos: photos as Numbered['photos'], why };
}

/** Every row of a batch, checked field by field: its words come from strangers' ads. A refusal names the row (1-based) and the field. */
export function checkRooms(rows: unknown, now: number): Array<Look<Numbered>> {
  if (!Array.isArray(rows) || rows.length > ROWS) throw new Refused(400, `"rows" must be at most ${ROWS} homes`);
  const seen = new Set<string>();
  return (rows as Json[]).map((row, i) => {
    const id = isObject(row) && typeof row.property_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(row.property_id) ? row.property_id : null;
    const no = (field: string, why: string) => new Refused(400, `rooms ${i + 1} (${id ?? 'no id'}): "${field}" ${why}`);
    if (!id) throw no('property_id', 'must hold only letters, digits, _ and -');
    if (seen.has(id)) throw no('property_id', 'is sent twice in this batch');
    seen.add(id);
    const of = row.of ?? null, stray = Object.keys(row).find((k) => !ON_THE_WIRE.includes(k) && !(of !== null && BY_ROOM.includes(k)));
    if (stray) throw no(stray.slice(0, 40), 'is not part of it');
    const when = (v: unknown) => whole(v, Date.UTC(2026, 11, 1), now + 5 * 60_000);
    if (!when(row.read_at)) throw no('read_at', 'must be a time in milliseconds, not in the future');
    if (of !== null && !when(of)) throw no('of', 'must be the time of the reading its rooms are of');
    if (typeof row.reader !== 'string' || !/^[0-9a-f]{12}$/.test(row.reader)) throw no('reader', 'must be the version of the reader, 12 hex digits');
    if (!words(row.building, 40)) throw no('building', 'must be the building whose sides it was shown');
    for (const n of ['ads', 'photos']) if (!whole(row[n], 0, 9_999)) throw no(n, 'must be a whole number');
    const why = row.why ?? null, error = row.error ?? null;
    if (error !== null && !words(error, 300)) throw no('error', 'must be text of 1 to 300 characters, or null');
    const look = { property_id: id, read_at: row.read_at as number, reader: row.reader, building: row.building, ads: row.ads as number, photos: row.photos as number, of: of as number | null };
    if (why !== null) {
      if (!LOOKED_WRONG.includes(why as string)) throw no('why', `must be one of ${LOOKED_WRONG.join(', ')}, or null`);
      const said = ['rooms', 'left', 'notes', 'looks', 'floor', 'floor_from'].find((k) => row[k] != null);
      if (said) throw no(said, 'must not be there when there is a "why"');
      return { ...look, why: why as string, error, said: null };
    }
    const { rooms, left, notes, looks = {} } = row, known = (k: string) => (of !== null ? /^r\d{1,2}$/.test(k) : (ROOMS as string[]).includes(k));
    if (!isObject(rooms) || !Object.entries(rooms).every(([r, keys]) => known(r) && areKeys(keys))) throw no('rooms', 'must be rooms, each with its sides by their names');
    if (!isObject(left) || !Object.entries(left).every(([r, k]) => known(r) && !(r in rooms) && LEFTS.includes(k as Left))) throw no('left', `must be rooms not placed, each ${LEFTS.join(', ')}`);
    if (!isObject(notes)) throw no('notes', 'must be a note a room');
    const its: Record<string, Numbered> = {};
    for (const r of [...Object.keys(rooms), ...Object.keys(left)]) {
      const note = noteOf(notes[r], of !== null);
      if (typeof note === 'string') throw no('notes', `of ${r}: ${note}`);
      its[r] = note;
    }
    const other = Object.keys(notes).find((r) => !(r in its));
    if (other) throw no('notes', `"${other.slice(0, 40)}" is no room it placed or left`);
    if (!isObject(looks) || Object.keys(looks).length > 60 || !Object.entries(looks).every(([k, v]) => isSide(k) && line(v, 40))) throw no('looks', 'must be what each side looks on, by its name, in at most 40 characters');
    const floor = row.floor ?? null, from = row.floor_from ?? null;
    if (floor !== null && !whole(floor, 0, 60)) throw no('floor', 'must be a floor, or null');
    if ((from !== null && !FLOORS.includes(from as string)) || (floor !== null && from === null)) throw no('floor_from', `must be one of ${FLOORS.join(', ')} where there is a floor`);
    return { ...look, why: null, error: null, said: { rooms: rooms as Record<string, string[]>, left: left as Record<string, Left>, notes: its, looks: looks as Record<string, string>, floor, floor_from: floor === null ? null : (from as string) } };
  });
}

/** What is kept of a look that said something by the rooms of a reading. A room it leaves open keeps the side, and the note, that an earlier look at this very building gave it (`kept`), unless its ad and
 *  its photos differ: a look that cannot tell takes nothing away. */
function byRoom(r: Look<Numbered>, h: Json, reading: HomeReading, no: (field: string, why: string) => Refused): { by_room: string; rooms: string; left_open: string; notes: string } {
  const said = r.said!, were = anchorsOf(reading), shot = new Map(reading.photos.map((p) => [p.n, p]));
  const odd = [...Object.keys(said.rooms), ...Object.keys(said.left)].find((id) => !were[id]), open = Object.keys(were).find((id) => !said.rooms[id] && !said.left[id]);
  if (odd) throw no('rooms', `${odd} is no room of that reading that is asked a side`);
  if (open) throw no('rooms', `and "left" say nothing of ${open}`);
  const rooms = { ...said.rooms }, left = { ...said.left }, notes: Record<string, Note> = {}, kept: string[] = [];
  for (const [id, note] of Object.entries(said.notes)) {
    if (note.photos.some((n) => !shot.has(n as number))) throw no('notes', `of ${id}: "photos" must be numbers of that reading`);
    notes[id] = { ...note, photos: note.photos.map((n) => [n as number, shot.get(n as number)!.print]) };
  }
  const was = sidesReadOf(h, r.building);
  for (const [id, its] of was ? lookedBefore(was, reading, sumsOf(h).sides ?? []) : []) {
    if (!left[id] || left[id] === 'differs') continue;
    rooms[id] = its.sides; notes[id] = its.note; kept.push(id);
    delete left[id];
  }
  // The same of the five fixed rooms, with each photo's address: for the code of before, should it be put back.
  const five = { rooms: {} as Record<string, string[]>, left: {} as Record<string, Left>, notes: {} as Record<string, Note> };
  for (const room of ROOMS) {
    const its = reading.rooms.filter((q) => were[q.id] && q.is.some((k) => countsAs(k) === room)).map((q) => q.id), on = [...new Set(its.flatMap((id) => rooms[id] ?? []))].slice(0, 14), id = its.find((q) => rooms[q]) ?? its[0];
    if (!id) continue;
    if (on.length) five.rooms[room] = on; else five.left[room] = left[id]!;
    five.notes[room] = { ...notes[id]!, ...(on.length ? { sides: on } : {}), photos: notes[id]!.photos.flatMap(([n, print]) => { const p = reading.photos.find((q) => q.print === print); return p ? [[n, p.url] as [number, string]] : []; }) };
  }
  return { by_room: JSON.stringify({ at: r.read_at, of: r.of, were, rooms, left, notes, looks: said.looks, kept }), rooms: JSON.stringify(five.rooms), left_open: JSON.stringify(five.left), notes: JSON.stringify(five.notes) };
}

/** Stores a home's row. A look that says nothing takes nothing away: it leaves what was read before, and says when and why. */
function readStatement(db: D1Database, r: Json): D1PreparedStatement {
  const cols = ['property_id', ...LOOK, ...SAID];
  return db.prepare(
    `INSERT INTO sun_read (${cols.join(', ')}) SELECT ${cols.map((_, i) => `?${i + 1}`).join(', ')} WHERE EXISTS (SELECT 1 FROM properties WHERE id = ?1 AND merged_into IS NULL)
     ON CONFLICT(property_id) DO UPDATE SET ${[...LOOK, ...(r.why === null ? SAID : [])].map((c) => `${c} = excluded.${c}`).join(', ')}`,
  ).bind(...cols.map((c) => r[c] ?? null));
}

/** `POST /api/rooms`: what was read of a batch of homes, with the scores that follow from it. `stale`: those whose rooms were read again, or that were joined with another, since they were handed out: theirs is
 *  not stored. Only the run that holds the lease may write. */
export async function postRooms(env: Env, body: Json, now: number): Promise<{ ok: true; stored: number; stale: string[] }> {
  if (body.contract !== CONTRACT) throw new Refused(400, `this site speaks contract ${CONTRACT}`);
  if (typeof body.run !== 'string' || !body.run) throw new Refused(400, '"run" must be the id of the run that holds the lease');
  const stray = Object.keys(body).find((k) => !['contract', 'run', 'rows'].includes(k));
  if (stray) throw new Refused(400, `"${stray}" is not part of it`);
  const db = env.DB, rows = checkRooms(body.rows, now), stale: string[] = [], store: D1PreparedStatement[] = [], scores: D1PreparedStatement[] = [];
  const stand = new Map((rows.length ? (await db.prepare(STAND_NOW).bind(JSON.stringify(rows.map((r) => r.property_id))).all<Json>()).results : []).map((h) => [String(h.id), h]));
  for (const [i, r] of rows.entries()) {
    const h = stand.get(r.property_id), reading = homeReadingOf(h);
    if (r.of !== null && reading?.at !== r.of) { stale.push(r.property_id); continue; }
    const no = (field: string, why: string) => new Refused(400, `rooms ${i + 1} (${r.property_id}): "${field}" ${why}`), { said, of, ...look } = r;
    const row: Json = { ...look, looked_of: of ?? reading?.at ?? null };       // by a run of before, of a home that has a reading: said, by the five kinds, and done for that run
    // The floor an earlier look read stays where this one could not tell, of the same building: without one the sun is counted for the first.
    const before = said?.floor === null && h?.read_floor != null && h.read_outline === r.building;
    if (said) Object.assign(row, { at: r.read_at, outline: r.building, floor: before ? h!.read_floor : said.floor, floor_from: before ? h!.read_floor_from : said.floor_from }, of !== null ? byRoom(r, h!, reading!, no) : { rooms: JSON.stringify(said.rooms), left_open: JSON.stringify(said.left), notes: JSON.stringify(said.notes), by_room: null });
    store.push(readStatement(db, row));
    if (said && h) scores.push(keep(db, h.id, h.looked_up_at, h.at, keptBy(sumsOf(h), { ...h, read_at: row.at, read_outline: row.outline, read_rooms: row.rooms, read_left: row.left_open, read_notes: row.notes, read_floor: row.floor, read_floor_from: row.floor_from, read_by_room: row.by_room })));
  }
  if (store.length) await underLease(db, body.run, now, [...store, ...scores, ...(scores.length ? [moved(db)] : [])]);
  return { ok: true, stored: store.length, stale };
}
