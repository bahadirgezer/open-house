// The rooms a home really has, as they were read once from its photos and its words. The run (house/reading.py) is handed the homes worth opening that nobody has
// read, or that have an ad or a photo more than when they were; looks once; and every later step takes what it saw from here (home_reads, 0050). What it says is
// told apart by when (`at`): the ids of its rooms and the numbers of its photos are of one reading.

import type { Env } from '../env.ts';
import { CONTRACT, Refused } from '../store.ts';
import { isHttps } from './html.ts';
import { KINDS, OTHERS, OUTSIDE, type HomeReading, type ReadRoom, type Shot } from './rooms.ts';
import { AGAIN, keep, keptBy, moved, STAND_NOW, sumsOf, underLease, whole } from './sun.ts';

type Json = Record<string, unknown>;

const WORTH = 65;             // a home that scores this much in a hunt is worth opening
export const MOST_READ = 40; // homes handed out a call
const ROWS = 8;               // homes a batch: each is scored in it (sun.ts RESCORED)
const PHOTOS = 60;
const SAYS = ['one home', 'several homes', 'drawings only'], REAL = ['photo', 'furnished', 'drawn'], OF = ['this', 'another', 'unknown'], FROM = ['photos', 'plan', 'words'];
const ALARMS = ['bedrooms', 'checker', 'plan', 'several', 'unsure'];
export const READ_WRONG = ['answer', 'photos', 'refused', 'portal'];

// ---------------------------------------------------------------- which homes are to be read

/** Every home worth opening, with how well it did: it scored well in a hunt, stands on a shortlist, or was opened by somebody. */
export const WORTH_OPENING = `(SELECT id, MAX(saved) AS saved, MAX(best) AS best FROM (
          SELECT property_id AS id, 0 AS saved, score AS best FROM verdicts WHERE current = 1 AND score >= ${WORTH}
          UNION ALL SELECT property_id, 1, 0 FROM steps WHERE step IN ('watching', 'visiting', 'offer')
          UNION ALL SELECT COALESCE(q.merged_into, q.id), 0, 0 FROM (SELECT DISTINCT property_id FROM opens) o JOIN properties q ON q.id = o.property_id) GROUP BY id)`;
/** The best first, those on a shortlist before all; and one in four a home whose last look failed: homes whose photos never come would else be every run's first. */
export const IN_ORDER = (most: string, also = '') => `SELECT id${also}, CASE WHEN failed THEN 4 * n ELSE n + (n - 1) / 3 END AS nth
  FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY failed ORDER BY saved DESC, best DESC, first_seen DESC, id) AS n FROM todo) ORDER BY nth LIMIT ${most}`;

const COUNT_OF = `COALESCE(json_array_length(l.data, '$.photos'), 0)`;
/** An ad's photos as JSON: none where it has something else there, for one such ad would else stop every home of an answer. */
export const PHOTOS_OF = (ad: string) => `json(CASE json_type(${ad}.data, '$.photos') WHEN 'array' THEN json_extract(${ad}.data, '$.photos') ELSE '[]' END)`;
/** Those whose photos are to be read: for sale, with a photo, and never read, or by another edition of the reader (?1), or with an ad that was not there then or has another number of photos, or whose photos
 *  did not come the last time, before ?2, for a portal was silent or had none of them left: they may stand at other addresses since; or with a photo that no ad has at its address any more, for a page has them by those of the reading, and another photo may stand in its place: where none does, they are known by their prints, and nobody looks at them. One that is `gone` since the last look is missed once.
 *  Not one whose look at those failed: it keeps the reading of before, addresses and all, and would be every run's first. */
const WAITING = `SELECT p.id, w.saved, w.best, p.first_seen, r.why IS NOT NULL AS failed
  FROM ${WORTH_OPENING} w CROSS JOIN properties p ON p.id = w.id AND p.merged_into IS NULL AND p.status <> 'gone'
    CROSS JOIN listings l ON l.property_id = p.id AND l.gone = 0
    LEFT JOIN home_reads r ON r.property_id = p.id
  GROUP BY p.id
  HAVING SUM(${COUNT_OF}) > 0 AND (r.read_at IS NULL OR r.reader <> ?1 OR (r.why IN ('portal', 'photos') AND r.read_at < ?2) OR SUM(${COUNT_OF} <> COALESCE((SELECT value FROM json_each(r.ads) WHERE key = l.key), 0)) > 0
    OR (r.reading IS NOT NULL AND r.why IS NULL AND EXISTS (SELECT json_extract(f.value, '$.url') FROM json_each(r.reading, '$.photos') f WHERE json_extract(f.value, '$.gone') IS NULL
      EXCEPT SELECT u.value FROM listings x, json_each(x.data, '$.photos') u WHERE x.property_id = p.id)))`;
/** One of them as its reader is given it: the home's facts, every ad with its photos and words, and by which prints this very edition knew its photos when it last read them. */
const HANDED = `json_object('property_id', p.id, 'type', p.type, 'bedrooms', p.bedrooms, 'living_m2', p.living_m2, 'box', p.box,
  'prints', json((SELECT CASE WHEN r.reader = ?1 AND r.why IS NULL THEN (SELECT json_group_array(json_array(json_extract(f.value, '$.n'), json_extract(f.value, '$.print'))) FROM json_each(r.reading, '$.photos') f) END FROM home_reads r WHERE r.property_id = p.id)),
  'listings', json((SELECT json_group_array(json_object('key', a.key, 'source', a.source, 'gone', json(iif(a.gone, 'true', 'false')), 'data', json_object(
      'photos', ${PHOTOS_OF('a')}, 'description', json_extract(a.data, '$.description'),
      'build_year', json_extract(a.data, '$.build_year'), 'floor', json_extract(a.data, '$.floor'),
      ${['terrace', 'terrace_m2', 'balcony', 'garden', 'garden_m2'].map((k) => `'${k}', json_extract(a.data, '$.${k}')`).join(', ')})))
    FROM (SELECT * FROM listings WHERE property_id = p.id ORDER BY first_seen, key) a)))`;

/** `GET /api/state?kind=readings`: the next `most` of them, and how many there are in all. The database writes each home's text itself, and this Worker reads nothing of it. */
export async function stateReadings(env: Env, reader: string, most: number, now: number): Promise<string> {
  const got = await env.DB.prepare(
    `WITH todo AS MATERIALIZED (${WAITING}) SELECT n.waiting, h.home FROM (SELECT COUNT(*) AS waiting FROM todo) n
     LEFT JOIN (SELECT ${HANDED} AS home, q.nth FROM (${IN_ORDER('?3')}) q CROSS JOIN properties p ON p.id = q.id) h ON 1 ORDER BY h.nth`,
  ).bind(reader, now - AGAIN, most).all<{ waiting: number; home: string | null }>();
  return `{"waiting":${got.results[0]!.waiting},"rows":[${got.results.flatMap((r) => r.home ?? []).join(',')}]}`;
}

// ---------------------------------------------------------------- what was read

/** One home's row as it came: the look, and a reading, or that every photo is one the kept reading has (`same`), or `why` it says nothing. */
interface Look { property_id: string; read_at: number; reader: string; ads: Record<string, number>; why: string | null; error: string | null; trace: string | null; reading: Omit<HomeReading, 'at'> | null; same: Array<[number, string, number, number]> | null }

const isObject = (v: unknown): v is Json => v !== null && typeof v === 'object' && !Array.isArray(v);
/** Words on a line: no control sign, no half of a sign, and none that turns the direction of writing. They come from strangers' ads, and stand on a page. */
export const line = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\p{Cc}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(v);
const orNull = (v: unknown, max: number): boolean => v === null || line(v, max);
const only = (o: Json, keys: string[]): string | null => Object.keys(o).find((k) => !keys.includes(k)) ?? keys.find((k) => !(k in o)) ?? null;
const lines = (v: unknown, most: number, max: number): v is string[] => Array.isArray(v) && v.length <= most && v.every((s) => line(s, max));

const ROOM = ['id', 'is', 'name', 'floor', 'm2', 'from', 'seen', 'says', 'light', 'why'], SHOT = ['n', 'print', 'url', 'w', 'h', 'in', 'window', 'sees', 'shows', 'real', 'of'];
/** A reading, with nothing but what a page may use of it; the words of what is wrong with it otherwise. */
export function readingFrom(v: unknown): Omit<HomeReading, 'at'> | string {
  if (!isObject(v)) return 'must be an object';
  const stray = only(v, ['shows', 'rooms', 'photos', 'flags', 'missing', 'unsure', 'rang', 'all']);
  if (stray) return `"${stray.slice(0, 40)}" is not part of it, or is not there`;
  const { shows, rooms, photos, flags, missing, unsure, rang, all } = v;
  if (!SAYS.includes(shows as string)) return `"shows" must be one of ${SAYS.join(', ')}`;
  if (!Array.isArray(photos) || !photos.length || photos.length > PHOTOS) return `"photos" must be 1 to ${PHOTOS}`;
  if (!whole(all, photos.length, 9_999)) return '"all" must be how many photos there were';
  if (!Array.isArray(rooms) || rooms.length > 40) return '"rooms" must be at most 40';
  const ids = new Set<string>(), names = new Set<string>(), withPhotos = new Set<string>();
  for (const [i, r] of (rooms as Json[]).entries()) {
    const no = (f: string) => `room ${i + 1}: "${f}"`;
    if (!isObject(r)) return `room ${i + 1} must be an object`;
    const odd = only(r, ROOM);
    if (odd) return `${no(odd.slice(0, 40))} is not part of it, or is not there`;
    if (r.id !== `r${i + 1}`) return `${no('id')} must be r${i + 1}`;
    if (!Array.isArray(r.is) || !r.is.length || r.is.length > 6 || new Set(r.is).size !== r.is.length || !r.is.every((k) => (KINDS as readonly unknown[]).includes(k))) return `${no('is')} must be kinds of room`;
    if (!line(r.name, 60) || names.has(r.name.toLowerCase())) return `${no('name')} must be a name of its own, at most 60 characters`;
    if (r.floor !== null && !whole(r.floor, -3, 60)) return `${no('floor')} must be a floor, or null`;
    if (r.m2 !== null && !(typeof r.m2 === 'number' && r.m2 >= 1 && r.m2 <= 2_000)) return `${no('m2')} must be square metres, or null`;
    if (!FROM.includes(r.from as string)) return `${no('from')} must be one of ${FROM.join(', ')}`;
    for (const f of ['seen', 'says', 'light']) if (!orNull(r[f], 160)) return `${no(f)} must be at most 160 characters on a line, or null`;
    if (!orNull(r.why, 300)) return `${no('why')} must be at most 300 characters on a line, or null`;
    ids.add(r.id as string); names.add(r.name.toLowerCase());
  }
  for (const [i, p] of (photos as Json[]).entries()) {
    const no = (f: string) => `photo ${i + 1}: "${f}"`;
    if (!isObject(p)) return `photo ${i + 1} must be an object`;
    const odd = only(p, SHOT);
    if (odd) return `${no(odd.slice(0, 40))} is not part of it, or is not there`;
    if (p.n !== i + 1) return `${no('n')} must be ${i + 1}: they are numbered from 1 without a gap`;
    if (typeof p.print !== 'string' || !/^[0-9a-f]{32}$/.test(p.print)) return `${no('print')} must be 32 hex digits`;
    if (!line(p.url, 600) || !isHttps(p.url)) return `${no('url')} must be an https address`;
    if (!whole(p.w, 1, 20_000) || !whole(p.h, 1, 20_000)) return `${no('w')} and "h" must be its size`;
    if (typeof p.in !== 'string' || !(ids.has(p.in) || ((OTHERS as readonly string[]).includes(p.in) && p.in !== 'unsorted'))) return `${no('in')} must be one of its rooms, or what else it shows`;
    if (typeof p.window !== 'boolean') return `${no('window')} must be true or false`;
    if (!orNull(p.sees, 160) || !orNull(p.shows, 160)) return `${no('sees')} and "shows" must be at most 160 characters on a line, or null`;
    if (!REAL.includes(p.real as string) || !OF.includes(p.of as string)) return `${no('real')} and "of" must be of ${[...REAL, ...OF].join(', ')}`;
    if (p.of === 'another' && p.in !== 'elsewhere') return `${no('in')} must be elsewhere for a photo of another home`;
    withPhotos.add(p.in);
  }
  // A balcony that a photo shows only through its door has none of its own: `why` says in which it is seen.
  const empty = (rooms as unknown as ReadRoom[]).find((r) => (r.from === 'photos') !== withPhotos.has(r.id) && !(r.from === 'photos' && r.why && r.is.every((k) => OUTSIDE.includes(k))));
  if (empty) return `room ${empty.id.slice(1)}: "from" must be photos where a photo is in it, and only there`;
  if (!Array.isArray(flags) || flags.length > 20 || !flags.every((f) => isObject(f) && !only(f, ['photo', 'what']) && whole(f.photo, 1, photos.length) && line(f.what, 160))) return '"flags" must be at most 20 photos, each with what is seen';
  if (!lines(missing, 12, 200) || !lines(unsure, 12, 200)) return '"missing" and "unsure" must be at most 12 lines each';
  if (!Array.isArray(rang) || new Set(rang).size !== rang.length || !rang.every((a) => ALARMS.includes(a as string))) return `"rang" must be of ${ALARMS.join(', ')}`;
  return { shows: shows as HomeReading['shows'], rooms: rooms as unknown as ReadRoom[], photos: photos as unknown as Shot[], flags: flags as HomeReading['flags'], missing, unsure, rang: rang as string[], all };
}

const ON_THE_WIRE = ['property_id', 'read_at', 'reader', 'ads', 'why', 'error', 'reading', 'same', 'trace'];
/** Every row of a batch, checked field by field. A refusal names the row (1-based) and the field. */
export function checkReadings(rows: unknown, now: number): Look[] {
  if (!Array.isArray(rows) || rows.length > ROWS) throw new Refused(400, `"rows" must be at most ${ROWS} homes`);
  const seen = new Set<string>();
  return (rows as Json[]).map((row, i) => {
    const id = isObject(row) && typeof row.property_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(row.property_id) ? row.property_id : null;
    const no = (field: string, why: string) => new Refused(400, `readings ${i + 1} (${id ?? 'no id'}): "${field}" ${why}`);
    if (!id) throw no('property_id', 'must hold only letters, digits, _ and -');
    if (seen.has(id)) throw no('property_id', 'is sent twice in this batch');
    seen.add(id);
    const stray = Object.keys(row).find((k) => !ON_THE_WIRE.includes(k));
    if (stray) throw no(stray.slice(0, 40), 'is not part of it');
    if (!whole(row.read_at, Date.UTC(2026, 11, 1), now + 5 * 60_000)) throw no('read_at', 'must be a time in milliseconds, not in the future');
    if (typeof row.reader !== 'string' || !/^[0-9a-f]{12}$/.test(row.reader)) throw no('reader', 'must be the edition of the reader, 12 hex digits');
    if (!isObject(row.ads) || Object.keys(row.ads).length > 60 || !Object.entries(row.ads).every(([k, n]) => k.length <= 200 && whole(n, 0, 9_999))) throw no('ads', 'must be its ads, each by its key with how many photos it has');
    const why = row.why ?? null, error = row.error ?? null, trace = row.trace ?? null, reading = row.reading ?? null, same = row.same ?? null;
    if (error !== null && !line(error, 300)) throw no('error', 'must be 1 to 300 characters on a line, or null');
    if (trace !== null && (!isObject(trace) || JSON.stringify(trace).length > 12_000)) throw no('trace', 'must be an object of at most 12,000 characters, or null');
    const look = { property_id: id, read_at: row.read_at, reader: row.reader, ads: row.ads as Record<string, number>, error, trace: trace && JSON.stringify(trace), why: null, reading: null, same: null };
    if (why !== null) {
      if (!READ_WRONG.includes(why as string)) throw no('why', `must be one of ${READ_WRONG.join(', ')}, or null`);
      if (reading !== null || same !== null) throw no(reading !== null ? 'reading' : 'same', 'must not be there when there is a "why"');
      return { ...look, why: why as string };
    }
    if ((reading === null) === (same === null)) throw no('reading', 'must be there, or "same", and not both');
    if (same !== null) {
      if (!Array.isArray(same) || !same.length || same.length > PHOTOS || new Set(same.map((p) => (p as unknown[])?.[0])).size !== same.length
        || !same.every((p) => Array.isArray(p) && p.length === 4 && whole(p[0], 1, PHOTOS) && line(p[1], 600) && isHttps(p[1]) && whole(p[2], 1, 20_000) && whole(p[3], 1, 20_000))) throw no('same', 'must be its photos: the number each has, its https address and its size');
      return { ...look, same: same as Look['same'] };
    }
    const its = readingFrom(reading);
    if (typeof its === 'string') throw no('reading', its);
    return { ...look, reading: its };
  });
}

/** What the database has of the homes in a batch: the photos of all their ads, and the reading that is kept. */
const HAVE = `SELECT p.id, (SELECT json_group_array(${PHOTOS_OF('l')}) FROM listings l WHERE l.property_id = p.id) AS photos, r.reading, r.at, r.reader, r.why
  FROM properties p LEFT JOIN home_reads r ON r.property_id = p.id WHERE p.id IN (SELECT value FROM json_each(?)) AND p.merged_into IS NULL`;
const COLS = ['property_id', 'read_at', 'reader', 'ads', 'why', 'error', 'trace', 'at', 'reading'];

/** `POST /api/readings`: what was read of a batch of homes, with the scores that follow from it. A home that was taken apart or joined since it was handed out is not stored (`stale`): its photos are not its own any more.
 *  Only the run that holds the lease may write. */
export async function postReadings(env: Env, body: Json, now: number): Promise<{ ok: true; stored: number; stale: string[] }> {
  if (body.contract !== CONTRACT) throw new Refused(400, `this site speaks contract ${CONTRACT}`);
  if (typeof body.run !== 'string' || !body.run) throw new Refused(400, '"run" must be the id of the run that holds the lease');
  const stray = Object.keys(body).find((k) => !['contract', 'run', 'rows'].includes(k));
  if (stray) throw new Refused(400, `"${stray.slice(0, 40)}" is not part of it`);
  const db = env.DB, rows = checkReadings(body.rows, now), ids = (of: Look[]) => JSON.stringify(of.map((r) => r.property_id));
  const have = new Map((rows.length ? (await db.prepare(HAVE).bind(ids(rows)).all<Json>()).results : []).map((h) => [String(h.id), h]));
  /** What is to be kept of a look: null when it is of another home than there is now. */
  const kept = rows.map((r): { r: Look; reading: string | null } | null => {
    const h = have.get(r.property_id);
    if (!h) return null;
    if (r.why) return { r, reading: null };
    const its = new Set((JSON.parse(String(h.photos)) as unknown[][]).flat());
    if (!(r.reading ? r.reading.photos.map((p) => p.url) : r.same!.map((p) => p[1])).every((u) => its.has(u))) return null;
    if (r.reading) return { r, reading: JSON.stringify(r.reading) };
    // The reading that is kept, with the address each photo has now: of this very edition, and of all its photos that are named.
    const was = h.reading && h.reader === r.reader && h.why === null ? (JSON.parse(String(h.reading)) as HomeReading) : null, now_ = new Map(r.same!.map(([n, url, w, h_]) => [n, { url, w, h: h_ }]));
    if (!was || [...now_.keys()].some((n) => n > was.photos.length)) return null;
    return { r, reading: JSON.stringify({ ...was, photos: was.photos.map(({ gone: _, ...p }) => ({ ...p, ...now_.get(p.n) })).map((p) => (its.has(p.url) ? p : { ...p, gone: true as const })) }) };
  });
  const good = kept.flatMap((k) => k ?? []), stale = rows.filter((_, i) => !kept[i]).map((r) => r.property_id);
  const said = good.filter((k) => k.reading), stand = said.length ? (await db.prepare(STAND_NOW).bind(ids(said.map((k) => k.r))).all<Json>()).results : [];
  // A reading of the same photos stays the one it was: its rooms and numbers are those that people and the sides were told by.
  const at = (k: { r: Look }) => (k.r.same ? Number(have.get(k.r.property_id)!.at) : k.r.read_at);
  const scores = stand.map((h) => { const k = said.find((q) => q.r.property_id === h.id)!; return keep(db, h.id, h.looked_up_at, h.at, keptBy(sumsOf(h), { ...h, home_at: at(k), home_reading: k.reading })); });
  const store = good.map((k) => {
    const v: Json = { ...k.r, ads: JSON.stringify(k.r.ads), at: k.reading && at(k), reading: k.reading };
    return db.prepare(`INSERT INTO home_reads (${COLS.join(', ')}) SELECT ${COLS.map((_, i) => `?${i + 1}`).join(', ')} WHERE EXISTS (SELECT 1 FROM properties WHERE id = ?1 AND merged_into IS NULL)
      ON CONFLICT(property_id) DO UPDATE SET ${COLS.slice(1).filter((c) => k.reading || !['trace', 'at', 'reading'].includes(c)).map((c) => `${c} = ${c === 'trace' && k.r.same ? 'home_reads.trace' : `excluded.${c}`}`).join(', ')}`).bind(...COLS.map((c) => v[c] ?? null));
  });
  if (good.length) await underLease(db, body.run, now, [...store, ...scores, ...(scores.length ? [moved(db)] : [])]);
  return { ok: true, stored: good.length, stale };
}
