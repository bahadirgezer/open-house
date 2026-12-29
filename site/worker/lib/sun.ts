// What is kept of the sun over a home: the run's row (its building, sides and skylines), what a person set by hand (rooms, floor,
// building), what the run's reader saw of its rooms in the photos (sun-read.ts), and the score and the map's dots, worked out from the
// three whenever one of them changes. The sums are sun-kit.ts's.

import type { Env } from '../env.ts';
import { streetOf } from './html.ts';
import { BLANKS, CONTRACT, Refused } from '../store.ts';
import { freeFrom, keyOf, onStreet, sideOf, sidesOn } from './sides.ts';
import { buildingOf, cameLast, countsAs, fiveOf, floorSet, isSided, layersOf, likely, OUTDOORS, saidOn, saidSince, saysBuilding, standing, touchedRooms, touchOfBefore, whenOf, type Again, type Did, type HomeReading, type Known, type Layer, type RoomNow, type RoomTouch, type Row, type Said, type Seen, type SidesRead, type Standing, type When } from './rooms.ts';
import { ROOMS, sunKit, type Judged, type Room, type Side, type Skies } from './sun-kit.ts';

export { AT_STREET, freeFrom, keyOf, onStreet, sideOf, sidesOn } from './sides.ts';

type Json = Record<string, unknown>;
export const K = sunKit();

export const WHYS = ['address', 'none', 'two', 'large', 'shut'];
/** Raise it when a point or a rule of the score changes (sun-kit.ts judge): the runs then score every home with rooms set by hand again. */
const SCORING = 5;
/** Raise it when what the map's dots are of changes: of every home, which is a pass by hand (`house sun --apply`) rather than a run's work. */
const DOTTED = 1;
const EVERY = 3;                 // the map's dots carry every third angle of a skyline: 45 letters a home
const ROWS = 40;                 // homes a batch
const RESCORED = 8;              // scores worked out again a call: each is hours over every room, and a request has 10 ms
const REDOTTED = 32;             // homes a call: one with no rooms set has only its dots made, in a tenth of a millisecond
const PAGE = 500;                // homes to work out, a read
export const AGAIN = 20 * 3_600_000;    // a look that failed is asked again this much later
const GROWN = 30 * 86_400_000;   // and one whose address or building nobody knew: a new house comes into the register and on the map in time
const PHOTOS = 60;               // photos of an ad on the page of rooms, as many as its reader takes
const GONE = 60 * 86_400_000;    // a home gone this long keeps no sun
/** Says that hours of sun were written, in the same batch as the write: the map's dots are kept until it moves (lib/sun-map.ts).
 *  A person's touch does not say so: its row tells when it was, and the dots kept before it are followed by the home's own. */
export const moved = (db: D1Database): D1PreparedStatement => db.prepare(`UPDATE data_version SET sun = sun + 1 WHERE one = 1`);
const UNDOS = 20;
/** How long a touch may have waited on a phone: further back than this it was said then. */
const WAITED = 30 * 86_400_000;
const SINCE = Date.UTC(2026, 11, 1);
const AHEAD = 5 * 60_000;

// ---------------------------------------------------------------- sides and rooms

export type Rooms = Partial<Record<Room, string[]>>;
/** Rooms as they are kept, read: what is not a room or not a key is left out. */
export function roomsOf(raw: unknown): Rooms {
  let v: unknown = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { return {}; } }
  const out: Rooms = {};
  if (v === null || typeof v !== 'object') return out;
  for (const r of ROOMS) {
    const keys = (v as Json)[r];
    if (Array.isArray(keys)) out[r] = [...new Set(keys.filter((k) => typeof k === 'string' && /^\d{1,3}s?(c\d{1,2})?$/.test(k)))] as string[];
  }
  return out;
}

/** Who says which side a room is on: a person, the photos of its ads as the run's reader saw them, or the map, which knows where a house has its garden. */
export type From = 'hand' | 'photos' | 'map';
/** A room and the sides it is on, by their number. */
export interface Placed { room: Room; sides: number[]; from: From }

/** What the map says by itself: a house's garden is behind it, on the side the run took for the back; unless its photos show the garden on
 *  other sides, also where they were not sure enough for it to be written. */
export function mapped(sides: Side[], back: number | null, house: boolean, read: Reading | null = null): Rooms {
  const seen = (read?.notes.garden?.sides ?? []).map((k) => sideOf(k, sides)).filter((n) => n >= 0);
  return house && back !== null && sides[back] && (!seen.length || seen.includes(back)) ? { garden: [keyOf(sides[back]!)] } : {};
}

/** Every room anybody placed, on the sides it has on its floor (`on`). What a person set of a room stands whole over what the photos and
 *  the map say of it, "there is none" too: one they set on another floor, to a side that is not free on this one, is not known here. The
 *  photos stand over the map, unless what was seen in them is on no side the home has. */
export function placed(hand: Rooms, read: Rooms, map: Rooms, sides: Side[], on: number[]): Placed[] {
  const here = (keys: string[] = []) => [...new Set(keys.map((k) => sideOf(k, sides)).filter((n) => on.includes(n)))].sort((a, b) => a - b);
  return ROOMS.flatMap((room) => {
    const says: Placed[] = hand[room] ? [{ room, sides: here(hand[room]), from: 'hand' }] : [{ room, sides: here(read[room]), from: 'photos' }, { room, sides: here(map[room]), from: 'map' }];
    return says.filter((p) => p.sides.length).slice(0, 1);
  });
}

/** What a room's side was read from. `sides`: those the reader saw it on, by their keys; `says`: the ways the ad says it faces, in degrees,
 *  and whether what was seen agrees with them; `photos`: the number each has in the sentence `why`, and its address. */
export interface Note { sides: string[]; ad: 'agrees' | 'differs' | null; says: number[]; sure: number | null; how: string | null; named: string | null; photos: Array<[number, string]>; why: string }
/** Why a room is left to a person: the reader was not sure, or the ad says another side and nothing with a name settles it, or nothing shows it. */
export type Left = 'unsure' | 'differs' | 'missing';
/** What the run's reader saw of a home's rooms (sun-read.ts), of the very building its sides are of. */
export interface Reading { at: number; rooms: Rooms; left: Partial<Record<Room, Left>>; notes: Partial<Record<Room, Note>>; floor: number | null; floor_from: string | null }
/** Its columns, over `rd`, and those of the reading of its rooms (home-read.ts), over `hr`. They are written by the site alone, field by field. */
const READING = `rd.at AS read_at, rd.outline AS read_outline, rd.rooms AS read_rooms, rd.left_open AS read_left, rd.notes AS read_notes, rd.floor AS read_floor, rd.floor_from AS read_floor_from, rd.by_room AS read_by_room,
  hr.at AS home_at, hr.reading AS home_reading`;
const its = <T>(v: unknown) => JSON.parse(String(v)) as T;
function readingOf(r: Json | undefined, building: unknown): Reading | null {
  if (!r || r.read_at == null || r.read_outline !== building) return null;
  return { at: Number(r.read_at), rooms: roomsOf(r.read_rooms), left: its(r.read_left), notes: its(r.read_notes), floor: (r.read_floor as number | null) ?? null, floor_from: (r.read_floor_from as string | null) ?? null };
}
/** The same by the rooms of a reading, where they were asked by them; else by the five fixed ones. What the rooms hold counts while it is of the same look: the code of before writes the five alone. */
export function sidesReadOf(r: Json | undefined, building: unknown): SidesRead | null {
  const five = readingOf(r, building);
  if (!five) return null;
  const by = r!.read_by_room ? its<Partial<SidesRead>>(r!.read_by_room) : null, { floor, floor_from } = five;
  if (by && by.at === five.at) return { at: five.at, of: by.of ?? null, were: by.were ?? {}, rooms: by.rooms ?? {}, left: by.left ?? {}, notes: by.notes ?? {}, looks: by.looks ?? {}, kept: by.kept ?? [], floor, floor_from };
  return { at: five.at, of: null, were: {}, rooms: five.rooms as Record<string, string[]>, left: five.left as SidesRead['left'], notes: five.notes as SidesRead['notes'], looks: {}, kept: [], floor, floor_from };
}
export const homeReadingOf = (r: Json | undefined): HomeReading | null => (r?.home_reading ? { ...its<HomeReading>(r.home_reading), at: Number(r.home_at) } : null);
/** Every row that people wrote on a home and on those joined with it (SETS `said`), oldest first. */
const rowsOf = (raw: unknown): Row[] => (raw ? its<Array<{ id: string; at: number; who: string; building: string | null; floor: number | null; rooms: unknown; word: Said | null }>>(raw) : [])
  .map((r) => ({ id: r.id, at: r.at, who: r.who, building: r.building, floor: r.floor, five: roomsOf(r.rooms), said: r.word })).sort((a, b) => a.at - b.at);

// ---------------------------------------------------------------- the floor

/** A floor read from a box number, where it is written by the Flemish rule: two figures of floor, two of door ("0102", "03.02"), or
 *  one of floor and two of door ("201"), with or without the block's letter. */
export function floorOfBox(box: unknown): number | null {
  const b = String(box ?? '').replace(/\s/g, '').replace(/^[A-Za-z](?=\d)/, '');
  const m = /^(\d{2})(\d{2})$/.exec(b) ?? /^(\d{1,2})[./](\d{1,2})$/.exec(b) ?? /^(\d)(0\d)$/.exec(b);
  return m && Number(m[1]) <= 30 ? Number(m[1]) : null;
}
/** The floor an ad states, as its portal gives it. */
export function floorOfAds(ads: Array<{ data: Json }>): number | null {
  for (const a of ads) {
    const f = a.data.floor;
    if (typeof f === 'number' && Number.isInteger(f) && f >= 0 && f <= 60) return f;
  }
  return null;
}
/** A floor and who says so: a person, its ad (a field of it, or its words as they were read), its box number, its photos; nulls where
 *  nobody does. `ad`: what its ad says, where that is above the highest floor its building is counted to. `not`: one that was said and cannot be
 *  (floorFor). */
export interface Floor { floor: number | null; from: 'hand' | 'ad' | 'box' | 'photos' | null; ad?: number; not?: { floor: number; from: 'ad' | 'box' | 'photos' } }
const NOBODY: Floor = { floor: null, from: null };
/** The floor its ad states, in its field or in its words (`read`), or its box number, or what its photos look like; a house has none to say.
 *  One its building does not have is no floor. But floors are counted from the height of the roof, three metres each, and many are lower:
 *  an ad just above the highest is on the highest. */
export function floorSaid(ads: Array<{ data: Json }>, box: unknown, top: number | null, house: boolean, read: Pick<Reading, 'floor' | 'floor_from'> | null = null): Floor {
  if (house) return NOBODY;
  const field: Floor = { floor: floorOfAds(ads), from: 'ad' }, door: Floor = { floor: floorOfBox(box), from: 'box' }, seen = read?.floor ?? null;
  const words: Floor = { floor: read?.floor_from === 'ad' ? seen : null, from: 'ad' }, photos: Floor = { floor: read?.floor_from === 'ad' ? null : seen, from: 'photos' };
  // Zero can mean an empty field. Prefer the box or the ad's words if they put the flat higher.
  const said = field.floor === 0 && (door.floor || words.floor) ? [words, door, field, photos] : [field, words, door, photos];
  const fits = said.find((f) => f.floor !== null && (top === null || f.floor <= top)), ad = field.floor ?? words.floor;
  if (fits || ad === null || top === null) return fits ?? NOBODY;
  return ad <= top * 1.2 + 1 ? { floor: top, from: 'ad', ad } : { ...NOBODY, ad };
}
/** Its rooms on the floor it is on, and who says that floor: a person's stands over what its ad says. And so do the sides they put its rooms on: a floor that comes later, from its ad or its photos, and on
 *  which one of those sides is built against, is not its floor. */
function roomsAt(k: Omit<Known, 'shown'>, hand: number | null, said: Floor): { floor: Floor; shown: number; standing: Standing } {
  const on = (floor: Floor) => { const shown = shownFloor(floor.floor, k.top, k.house, k.sides); return { floor, shown, standing: standing({ ...k, shown }) }; };
  if (hand !== null) return on({ floor: Math.min(hand, k.top ?? 200), from: 'hand' });
  const at = on(said);
  return k.house || said.floor === null || !at.standing.rooms.some((r) => r.closed.length) ? at : on({ ...NOBODY, not: { floor: said.floor, from: said.from as 'ad' | 'box' | 'photos' } });
}
/** The floor hours are for: the one it is on, held under the roof; where nobody knows, a house's is the ground, and a flat's the first,
 *  or the lowest above it that has a free side. */
export const shownFloor = (floor: number | null, top: number | null, house: boolean, sides: Side[]): number =>
  Math.max(0, Math.min(floor ?? (house ? 0 : Math.max(1, ...(sides.length ? [Math.min(...sides.map(freeFrom))] : []))), top ?? 200));

// ---------------------------------------------------------------- the score

const skies = new Map<string, number[][]>();
/** The year's sun over a place, one for each tenth of a degree: within that it moves less than a skyline is kept to. */
export function yearAt(lat: number, lon: number): number[][] {
  const [a, b] = [Math.round(lat * 10) / 10, Math.round(lon * 10) / 10], key = `${a},${b}`;
  const kept = skies.get(key);
  if (kept) return kept;
  const made = K.year(a, b);
  if (skies.size > 60) skies.clear();
  skies.set(key, made);
  return made;
}
/** What a home's hours are worked out from: its sides, where it stands, its building's highest floor, and the floor they are for. */
export interface Place { sides: Side[]; lat: number; lon: number; top: number | null; house: boolean; shown: number }
const outdoors = (r: Room) => r === 'terrace' || r === 'garden';
/** The floor a room is on. A garden lies on the ground. A house's bedroom is on its first floor and the rest on the ground, or on the
 *  lowest floor that has the side at all. */
export const floorOf = (room: Room, s: Side, h: Place): number =>
  (room === 'garden' ? 0 : h.house ? Math.max(freeFrom(s), room === 'bedroom' ? Math.min(1, h.top ?? 1) : 0) : h.shown);
/** The skyline of a room: the lowest of the sides it is on, from its windows, or from where one sits on a terrace or in a garden.
 *  `bare`: with no tree standing. */
export const skyOfRoom = (p: Pick<Placed, 'room' | 'sides'>, h: Place, bare = false): number[] => K.lowest(p.sides.map((n) => {
  const s = h.sides[n]!;
  return K.skyOf(outdoors(p.room) ? s.air : (bare && s.bare) || s, floorOf(p.room, s, h));
}));
const hoursOf = (p: Pick<Placed, 'room' | 'sides'>, h: Place, bare = false) => K.hours(skyOfRoom(p, h, bare), yearAt(h.lat, h.lon));
/** Whether a balcony may hang right above a room: a flat has a floor above it, or may have. */
export const covered = (h: Place, room: Room): boolean => !h.house && room !== 'garden' && (h.top === null || h.shown < h.top);
export const judged = (rooms: Placed[], h: Place): Judged[] => rooms.map((p) => K.judge(p.room, hoursOf(p, h), covered(h, p.room)));
/** A room's year in words, whatever the room is: "4 hours a day in December, 9 in June". */
export const yearOf = (p: Pick<Placed, 'room' | 'sides'>, h: Place): string => K.ends(hoursOf(p, h), covered(h, p.room));
/** The rooms that trees before their windows take an hour of sun a day from, in some month. */
export const treesBefore = (rooms: Placed[], h: Place): Room[] => rooms.filter((p) => {
  if (outdoors(p.room) || !p.sides.some((n) => h.sides[n]!.bare)) return false;
  const [now, bare] = [hoursOf(p, h), hoursOf(p, h, true)], day = (m: number[]) => m[0]! + m[1]! + m[2]!;
  return now.some((m, i) => day(bare[i]!) - day(m) >= 1);
}).map((p) => p.room);

// ---------------------------------------------------------------- the same, of rooms as they stand (rooms.ts)

const outside_ = (r: Pick<RoomNow, 'is'>) => OUTDOORS.includes(r.is[0]!);
/** The floor a room is on behind a side: a house's room on the lowest floor that has the side at all, where its own has not. */
export const levelOn = (r: Pick<RoomNow, 'is' | 'level'>, s: Side, house: boolean): number => (house && r.is[0] !== 'garden' ? Math.max(freeFrom(s), r.level) : r.level);
/** The skyline of a room on its own floor: the lowest of the sides it is on, from its windows or from where one sits outdoors. `bare`: with no tree standing. */
export const skyAt = (r: Pick<RoomNow, 'is' | 'sides' | 'level'>, h: Omit<Place, 'shown'>, bare = false): number[] => K.lowest(r.sides.map((n) => {
  const s = h.sides[n]!;
  return K.skyOf(outside_(r) ? s.air : (bare && s.bare) || s, levelOn(r, s, h.house));
}));
const hoursAt = (r: Pick<RoomNow, 'is' | 'sides' | 'level'>, h: Omit<Place, 'shown'>, bare = false) => K.hours(skyAt(r, h, bare), yearAt(h.lat, h.lon));
/** What a room is worth. `year`: its year in words, whatever the room is; `evening`: of a living room and a place outdoors that has any sun, its evening; `good`: what makes its points, in words. `points` of `of`: of the kinds the score takes it for, or would; null for one that counts for none. `used`: the score is made of it. */
export interface Worth { year: string; evening: string | null; good: string; points: number | null; of: number | null; used: boolean }
/** Each room that is on a side, and the score they make: the best living room, the best outdoors, and the best of the kitchen and the bedrooms (sun-kit.ts judge, score), one whose side is a guess only where no other of its kind is sure. An open kitchen counts for both. */
export function worthOf(rooms: RoomNow[], h: Omit<Place, 'shown'>): { score: number | null; living: RoomNow | null; say: string | null; by: Map<string, Worth> } {
  const all = rooms.filter((r) => r.sides.length).map((r) => {
    const hours = hoursAt(r, h), over = !h.house && r.is[0] !== 'garden' && (h.top === null || r.level < h.top);
    return { r, year: K.ends(hours, over), evening: (r.is.includes('living') || outside_(r)) && hours.some((m) => m[0]! + m[1]! + m[2]! >= 0.15) ? K.evening(hours) : null, parts: [...new Set(r.is.flatMap((k) => countsAs(k) ?? []))].map((c) => K.judge(c, hours, over)) };
  });
  const best = (of: number) => all.flatMap(({ r, parts }) => parts.filter((p) => p.of === of).map((p) => ({ r, p }))).sort((a, b) => Number(a.r.guess) - Number(b.r.guess) || b.p.points - a.p.points)[0];
  const used = [45, 35, 20].flatMap((of) => best(of) ?? []), living = used.find((q) => q.p.of === 45), sum = (of: Judged[], f: 'points' | 'of') => of.reduce((n, p) => n + p[f], 0), made = used.map((q) => q.p);
  return {
    score: living ? Math.round((sum(made, 'points') / sum(made, 'of')) * 100) : null, living: living?.r ?? null, say: living ? (living.r.guess ? `${likely(living.r.note?.sure ?? null) === 'perhaps' ? 'Perhaps' : 'Probably'} ${living.p.say[0]!.toLowerCase()}${living.p.say.slice(1)}` : living.p.say) : null,
    by: new Map(all.map(({ r, year, evening, parts }) => {
      const mine = living ? used.filter((q) => q.r === r).map((q) => q.p) : [], told = mine.length ? mine : parts.slice(0, 1);
      return [r.id, { year, evening, good: told.map((p) => p.say)[0] ?? year, points: told.length ? sum(told, 'points') : null, of: told.length ? sum(told, 'of') : null, used: mine.length > 0 }];
    })),
  };
}
/** The rooms that trees before their windows take an hour of sun a day from, in some month. */
export const underTrees = (rooms: RoomNow[], h: Omit<Place, 'shown'>): RoomNow[] => rooms.filter((r) => {
  if (outside_(r) || !r.sides.some((n) => h.sides[n]!.bare)) return false;
  const [now, bare] = [hoursAt(r, h), hoursAt(r, h, true)], day = (m: number[]) => m[0]! + m[1]! + m[2]!;
  return now.some((m, i) => day(bare[i]!) - day(m) >= 1);
});

/** `say`: the year of its living room in words, as its page has them (sun-kit.ts ends): what a list says beside the score. */
interface Kept { score: number | null; say: string | null; dots: string | null; scored: string }
/** What the maps, the photos and people said of a home, as a score needs it, the floor its ad or box says, and what those stand on: STANDS_ON, and when its sides and its rooms were read, whatever building it
 *  had by then. `hand`: the floor a person set. */
interface Stood { id: string; sides: Side[] | null; lat: number | null; lon: number | null; top: number | null; back: number | null; house: boolean; read: SidesRead | null; reading: HomeReading | null; rows: Row[];
  said: Floor; hand: number | null; at: number | null; on: string; read_at: number | null; home_at: number | null }
/** A home's rooms from all that is known of it, where only what a score needs is asked: not whether its photos will be read, nor which they are. */
const knownOf = (h: Stood, sides: Side[]): Omit<Known, 'shown'> => ({ home: h.id, house: h.house, top: h.top, sides, reading: h.reading, state: h.reading ? 'yes' : 'soon', newer: false, ads: [], read: h.read, rows: h.rows,
  map: h.house && h.back !== null && sides[h.back] ? { garden: [keyOf(sides[h.back]!)] } : {} });
/** What lists and the map keep of a home, from its sides and its rooms. While nobody knows where its living room is it has no score, and
 *  its dots are of all its sides together: whether the sun is on any of them. */
function keptOf(h: Stood): Kept {
  const many = new Set(h.rows.map((r) => r.id)).size;
  const scored = `${h.at !== null || h.read_at !== null ? SCORING : 0}.${DOTTED}|${h.at ?? 0}${many > 1 ? `+${many}` : ''}|${h.on}${h.read_at === null ? '' : `|${h.read_at}`}${h.home_at === null ? '' : `|r${h.home_at}`}`;
  const none = { score: null, say: null, dots: null, scored };
  if (!h.sides || h.lat === null || h.lon === null) return none;
  const its = roomsAt(knownOf(h, h.sides), h.hand, h.said), at: Place = { sides: h.sides, lat: h.lat, lon: h.lon, top: h.top, house: h.house, shown: its.shown }, { score, living, say } = worthOf(its.standing.rooms, at);
  if (living) return { score, say, dots: K.pack(skyAt(living, at), EVERY), scored };
  const on = sidesOn(h.sides, its.shown, h.house);
  return on.length ? { ...none, dots: K.pack(skyOfRoom({ room: 'living', sides: on }, at), EVERY) } : none;
}

// ---------------------------------------------------------------- what a person set

export interface SetRow { property_id: string; at: number; person_id: string; building: string | null; floor: number | null; rooms: string; undo: string }
/** When a row said its building or its floor (rooms.ts whenOf): one the code of before wrote does not tell, and has its own time. */
const SAID_AT = (what: 'building' | 'floor') => `CASE WHEN json_extract(x.word, '$.at') = x.at THEN COALESCE(json_extract(x.word, '$.when.${what}'), x.at) ELSE x.at END`;
/** The rows of what people set, each with the building and the floor that stand for its home, `home`: of all said of it and of those joined with it, the one said last (rooms.ts buildingOf, floorSet). A
 *  row says that its building is the register's after all in its words: `building` is null there too, as in one that says nothing of it. */
const SAYS = (home: string, from: string) => `SELECT x.property_id, x.person_id, x.rooms, x.undo, x.at, x.word, x.building AS own, x.floor AS own_floor, ${home} AS home,
    FIRST_VALUE(x.building) OVER (PARTITION BY ${home} ORDER BY x.building IS NULL AND (x.word IS NULL OR json_extract(x.word, '$.at') <> x.at OR json_type(x.word, '$.building') IS NULL), ${SAID_AT('building')} DESC) AS building,
    FIRST_VALUE(x.floor) OVER (PARTITION BY ${home} ORDER BY x.floor IS NULL, ${SAID_AT('floor')} DESC) AS floor ${from}`;
/** What people set, a row a home as it stands now: of a home and those joined with it, the newest, and all of them in `said` (rowsOf). A join moves nothing, so taking it apart gives each its own back. */
const SAID = `json_group_array(json_object('id', x.property_id, 'at', x.at, 'who', x.person_id, 'building', x.own, 'floor', x.own_floor, 'rooms', json(x.rooms), 'word', json(x.word))) AS said`;
// The CAST is what makes its join a look-up: a column with no type of its own is compared with every row of it.
export const SETS = `(SELECT CAST(x.home AS TEXT) AS home, x.property_id, x.person_id, x.building, x.floor, x.rooms, x.undo, MAX(x.at) AS at, COUNT(*) AS many, ${SAID}
  FROM (${SAYS('COALESCE(q.merged_into, q.id)', 'FROM sun_set x JOIN properties q ON q.id = x.property_id')}) x GROUP BY 1)`;
/** The floor its ads state: of one still for sale before one that is gone, as sunOf reads them. */
const AD_FLOOR = `(SELECT json_extract(l.data, '$.floor') FROM listings l WHERE l.property_id = p.id AND json_extract(l.data, '$.floor') BETWEEN 0 AND 60 ORDER BY l.gone, l.first_seen, l.key LIMIT 1)`;
/** What a score stands on beside its sides and its rooms, as text: a house or a flat, and what says its floor. */
const STANDS_ON = `COALESCE(p.type, '') || '|' || COALESCE(${AD_FLOOR}, '') || '|' || COALESCE(p.box, '')`;
/** What a home's score and dots are worked out from as things stand, over `p`, `t` (SETS) and `rd` (READING), as keptOf writes it: the
 *  rules (0: no room of it is known from a person or a photo, and new points change nothing of it), when a person last set its rooms and of how many
 *  homes that are one now, STANDS_ON, and when its sides and its rooms were read. */
const SCORED = `CASE WHEN COALESCE(t.at, rd.at) IS NULL THEN '0' ELSE '${SCORING}' END || '.${DOTTED}|' || COALESCE(t.at, 0) || CASE WHEN t.many > 1 THEN '+' || t.many ELSE '' END || '|' || ${STANDS_ON}
  || COALESCE('|' || rd.at, '') || COALESCE('|r' || hr.at, '')`;

/** What a home's score is made from beside its sums, over the same three; and its sums, over `s`. */
const BESIDE = `p.id, p.type, p.box, ${AD_FLOOR} AS ad_floor, ${STANDS_ON} AS stands_on, t.at, t.building AS hand_building, t.floor, t.said, ${READING}`;
const SUMS = `s.property_id, s.looked_up_at, s.asked, s.building, s.sides, s.lat, s.lon, s.top, s.back`;
const AND_READ = `LEFT JOIN ${SETS} t ON t.home = p.id LEFT JOIN sun_read rd ON rd.property_id = p.id LEFT JOIN home_reads hr ON hr.property_id = p.id`;
export type Sums = Pick<Stood, 'sides' | 'lat' | 'lon' | 'top' | 'back'> & { asked: unknown; building: unknown };
/** The same of a home's row (SUMS), its sides read. */
export const sumsOf = (r: Json): Sums => ({ sides: r.sides ? (JSON.parse(String(r.sides)) as Side[]) : null, lat: r.lat as number | null, lon: r.lon as number | null, top: r.top as number | null, back: r.back as number | null, asked: r.asked, building: r.building });
/** What is to be kept of a home, from its sums and its row of BESIDE. Rooms on another building's walls say nothing of these, nor do the
 *  walls of a building nobody points at any more. */
export function keptBy(home: Sums, r: Json | undefined): Kept {
  const house = isHouse(r?.type), read = sidesReadOf(r, home.building), n = (v: unknown) => (v as number | null | undefined) ?? null;
  return keptOf({ ...home, id: String(r?.id ?? ''), sides: (r?.hand_building ?? null) === (home.asked ?? null) ? home.sides : null, house, read, reading: homeReadingOf(r), rows: rowsOf(r?.said),
    said: floorSaid([{ data: { floor: r?.ad_floor } }], r?.box, home.top, house, read), hand: n(r?.floor), at: n(r?.at), on: String(r?.stands_on ?? ''), read_at: n(r?.read_at), home_at: n(r?.home_at) });
}
/** The homes named in ?1, a JSON list, with their sums as they are kept. */
export const STAND_NOW = `SELECT ${SUMS}, ${BESIDE} FROM properties p JOIN sun s ON s.property_id = p.id ${AND_READ} WHERE p.id IN (SELECT value FROM json_each(?1)) AND p.merged_into IS NULL`;
/** Its score and dots put in their place, unless its sums have been worked out anew since they were read (`looked`), or a person set something of
 *  it since (`set`: when they last had): what they set brought a score of its own, and the next run makes the two one. */
export const keep = (db: D1Database, id: unknown, looked: unknown, set: unknown, k: Kept): D1PreparedStatement =>
  db.prepare(`UPDATE sun SET score = ?2, say = ?3, dots = ?4, scored = ?5 WHERE property_id = ?1 AND looked_up_at = ?6
                AND ?7 = COALESCE((SELECT MAX(at) FROM sun_set WHERE property_id IN (SELECT ?1 UNION ALL SELECT id FROM properties WHERE merged_into = ?1)), 0)`)
    .bind(id, k.score, k.say, k.dots, k.scored, looked, set ?? 0);

// ---------------------------------------------------------------- the run's side

/** The postcodes of Wallonia, which the maps the sums stand on (Flanders and Brussels) do not reach. */
const WALLONIA = [[1300, 1499], [4000, 7999]] as const;
/** The postcodes of Brussels, whose maps are other services than Flanders'. */
const BRUSSELS = [1000, 1299] as const;
export type Region = 'be-vl' | 'be-bru';
const outside = (postcode: unknown) => WALLONIA.some(([a, b]) => Number(postcode) >= a && Number(postcode) <= b);
/** The homes whose sun is to be worked out: with a street and a number, for sale or under option, in Flanders or Brussels, and never
 *  looked at, or by older sums, for another address or another building, or with a failure a day old, or one from before a person last
 *  set something of it, or a month after its address or its building was not found. ?3: that home, whatever its state. ?4: a month ago. */
const toDo = (region: Region | null) => `FROM properties p LEFT JOIN sun s ON s.property_id = p.id LEFT JOIN ${SETS} t ON t.home = p.id
  LEFT JOIN (SELECT property_id, MAX(COALESCE(score, 0) + CASE tier WHEN 'opportunity' THEN 1000 WHEN 'maybe' THEN 500 ELSE 0 END) AS best
             FROM verdicts WHERE current = 1 GROUP BY property_id) v ON v.property_id = p.id
  WHERE p.merged_into IS NULL AND p.status <> 'gone' AND trim(COALESCE(p.street, ''), ${BLANKS}) <> '' AND trim(COALESCE(p.number, ''), ${BLANKS}) <> ''
    ${WALLONIA.map(([a, b]) => `AND NOT (CAST(COALESCE(p.postcode, '0') AS INTEGER) BETWEEN ${a} AND ${b})`).join(' ')}
    ${region ? `AND CAST(COALESCE(p.postcode, '0') AS INTEGER) ${region === 'be-bru' ? '' : 'NOT '}BETWEEN ${BRUSSELS[0]} AND ${BRUSSELS[1]}` : ''}
    AND CASE WHEN ?3 IS NOT NULL THEN p.id = ?3 WHEN s.property_id IS NULL THEN 1 WHEN s.error IS NOT NULL AND s.looked_up_at >= COALESCE(t.at, 0) THEN s.looked_up_at < ?2
             ELSE s.version < ?1 OR s.address_key IS NOT p.address_key OR s.asked IS NOT t.building OR (s.why IN ('address', 'none') AND s.looked_up_at < ?4) END`;

/** The best first, and one in four a home whose last look failed: homes that can never be read would else be every run's first. */
export async function stateSun(env: Env, version: number, only: string | null, now: number, region: Region | null = null): Promise<{ rows: Json[]; waiting: number }> {
  const got = await env.DB.prepare(
    `SELECT property_id, postcode, street, number, box, lat, lon, type, address_id, address_key, building, waiting,
       (SELECT MAX(CAST(json_extract(l.data, '$.build_year') AS INTEGER)) FROM listings l WHERE l.property_id = todo.property_id) AS year FROM
       (SELECT p.id AS property_id, p.postcode, p.street, p.number, p.box, p.lat, p.lon, p.type, p.address_id, p.address_key, t.building, COUNT(*) OVER () AS waiting,
          s.error IS NOT NULL AS failed, ROW_NUMBER() OVER (PARTITION BY s.error IS NOT NULL ORDER BY COALESCE(v.best, 0) DESC, p.id) AS n ${toDo(region)}) todo
     ORDER BY CASE WHEN failed THEN 4 * n ELSE n + (n - 1) / 3 END LIMIT ${PAGE}`).bind(version, now - AGAIN, only, now - GROWN).all<Json>();
  return { rows: got.results.map(({ waiting: _, ...r }) => r), waiting: Number(got.results[0]?.waiting ?? 0) };
}

/** One home's row as it will be stored. */
interface SunRow {
  property_id: string; looked_up_at: number; version: number; address_key: string | null; asked: string | null; building: string | null; why: string | null;
  top: number | null; back: number | null; guessed: number; x: number | null; y: number | null; lat: number | null; lon: number | null;
  error: string | null; sides: string | null; plan: string | null; read: Side[] | null;
}
const FIELDS = ['property_id', 'looked_up_at', 'version', 'address_key', 'asked', 'building', 'why', 'top', 'back', 'guessed', 'x', 'y', 'lat', 'lon', 'error', 'sides', 'plan'];

export const whole = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= a && v <= b;
const within = (v: unknown, a: number, b: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const flat = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 6 && v.length <= 1000 && v.length % 2 === 0 && v.every((n) => whole(n, -3000, 3000));
const LETTER = new RegExp(`^[${K.LETTERS.replace(/[\\\]^-]/g, '\\$&')}]*$`);

/** Skylines by floor, at least one that says something. */
const areSkies = (v: unknown): v is Skies => {
  const s = v as Json;
  return s !== null && typeof s === 'object' && whole(s.first, 0, K.MANY) && Array.isArray(s.sky) && s.sky.length >= 1 && s.sky.length <= 30
    && s.sky.every((t) => typeof t === 'string' && (s.first as number) + t.length <= K.MANY && LETTER.test(t));
};
/** Its sides, field by field; the words of what is wrong with them otherwise. */
function sidesOf(v: unknown): Side[] | string {
  if (!Array.isArray(v) || v.length < 1 || v.length > 60) return 'must be 1 to 60 sides';
  for (const [i, s] of (v as Json[]).entries()) {
    const at = `side ${i + 1}`;
    if (s === null || typeof s !== 'object') return `${at} must be an object`;
    if (!whole(s.az, 0, 359)) return `${at}: "az" must be whole degrees, 0 to 359`;
    if (!whole(s.length, 1, 9_999)) return `${at}: "length" must be whole decimetres`;
    if (s.street !== null && !whole(s.street, 0, 99)) return `${at}: "street" must be whole metres, or null`;
    if (!whole(s.court, 0, 60)) return `${at}: "court" must be a whole number`;
    if (!Array.isArray(s.walls) || !s.walls.length || s.walls.length > 200 || !s.walls.every((w) => Array.isArray(w) && w.length === 5 && w.every((n) => whole(n, -3000, 3000)) && whole(w[4], 0, 60))) return `${at}: "walls" must be lines of four whole decimetres and a floor`;
    if (!areSkies(s)) return `${at}: "first" and "sky" must be a skyline a floor, in the letters of house/sun/sky.py`;
    if (!areSkies(s.air)) return `${at}: "air" must be its skylines from outdoors, as "first" and "sky"`;
    if (s.bare !== undefined && !areSkies(s.bare)) return `${at}: "bare" must be its skylines without trees, as "first" and "sky", or not there`;
  }
  const only = (s: Skies): Skies => ({ first: s.first, sky: s.sky });
  return (v as Side[]).map((s) => ({ az: s.az, length: s.length, street: s.street, court: s.court, walls: s.walls, ...only(s), air: only(s.air), ...(s.bare ? { bare: only(s.bare) } : {}) }));
}

/** The drawing round a home, or the words of what is wrong with it. */
function planOf(v: unknown): Json | string {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return 'must be an object';
  const p = v as Json, stray = Object.keys(p).find((k) => !['reach', 'home', 'houses', 'streets', 'storey'].includes(k));
  if (stray) return `"${stray}" is not part of it`;
  if (!whole(p.reach, 100, 2_000)) return '"reach" must be whole decimetres';
  if (p.storey !== undefined && !whole(p.storey, 250, 300)) return '"storey" must be whole centimetres from floor to floor, 250 to 300, or not there';
  if (p.home !== undefined && !(Array.isArray(p.home) && p.home.length && p.home.every(flat))) return '"home" must be rings of whole decimetres';
  if (!Array.isArray(p.houses) || p.houses.length > 600 || !p.houses.every((h) => Array.isArray(h) && h.length === 2 && typeof h[0] === 'string' && h[0].length <= 40 && flat(h[1]))) return '"houses" must be an id and a ring each';
  if (!Array.isArray(p.streets) || p.streets.length > 600 || !p.streets.every((s) => Array.isArray(s) && s.length && s.every(flat))) return '"streets" must be rings of whole decimetres';
  return p;
}

/** Every row of a batch, checked field by field. A refusal names the row (1-based) and the field. */
export function checkSun(rows: unknown, now: number): SunRow[] {
  if (!Array.isArray(rows) || rows.length > ROWS) throw new Refused(400, `"rows" must be at most ${ROWS} homes`);
  const seen = new Set<string>();
  return (rows as Json[]).map((row, i) => {
    const id = row !== null && typeof row === 'object' && typeof row.property_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(row.property_id) ? row.property_id : null;
    const no = (field: string, why: string) => new Refused(400, `sun ${i + 1} (${id ?? 'no id'}): "${field}" ${why}`);
    if (!id) throw no('property_id', 'must hold only letters, digits, _ and -');
    if (seen.has(id)) throw no('property_id', 'is sent twice in this batch');
    seen.add(id);
    const stray = Object.keys(row).find((k) => !FIELDS.includes(k));
    if (stray) throw no(stray, 'is not part of it');
    const text = (f: string, max: number) => {
      const v = row[f] ?? null;
      if (v !== null && (typeof v !== 'string' || !v || v.length > max)) throw no(f, `must be text of 1 to ${max} characters, or null`);
      return v as string | null;
    };
    if (!whole(row.looked_up_at, SINCE, now + AHEAD)) throw no('looked_up_at', 'must be a time in milliseconds, not in the future');
    const head = { property_id: id, looked_up_at: row.looked_up_at, address_key: text('address_key', 300), asked: text('asked', 40), error: text('error', 300) };
    const empty = { version: 0, building: null, why: null, top: null, back: null, guessed: 0, x: null, y: null, lat: null, lon: null, sides: null, plan: null, read: null };
    if (head.error !== null) return { ...head, ...empty };       // a look that failed says that, and nothing else
    if (!whole(row.version, 1, 9_999)) throw no('version', 'must be the number of the sums');
    const why = text('why', 10);
    if (why !== null && !WHYS.includes(why)) throw no('why', `must be one of ${WHYS.join(', ')}, or null`);
    const at = [row.x ?? null, row.y ?? null, row.lat ?? null, row.lon ?? null];
    const nowhere = at.every((v) => v === null);
    if (!nowhere && !(within(at[0], 0, 300_000) && within(at[1], 0, 300_000) && within(at[2], 49.45, 51.55) && within(at[3], 2.5, 6.45))) throw no('x', 'must be a point in Belgium, with y, lat and lon, or all null');
    const building = text('building', 40), sides = why === null ? sidesOf(row.sides) : null;
    if (typeof sides === 'string') throw no('sides', sides);
    if (why === null && (building === null || nowhere)) throw no('building', 'must be named, with its point, for a home with sides');
    if (why !== null && Array.isArray(row.sides) && row.sides.length) throw no('sides', 'must be empty when there is a "why"');
    const plan = nowhere ? null : planOf(row.plan);
    if (typeof plan === 'string') throw no('plan', plan);
    if (row.top != null && !whole(row.top, 0, 200)) throw no('top', 'must be a floor, or null');
    if (row.back != null && !(sides && whole(row.back, 0, sides.length - 1))) throw no('back', 'must be the number of one of its sides, or null');
    if (!whole(row.guessed ?? 0, 0, 999)) throw no('guessed', 'must be a whole number');
    return { ...head, version: row.version, building, why, top: (row.top as number | null | undefined) ?? null, back: (row.back as number | null | undefined) ?? null,
      guessed: (row.guessed as number | undefined) ?? 0, x: at[0] as number | null, y: at[1] as number | null, lat: at[2] as number | null, lon: at[3] as number | null,
      sides: sides && JSON.stringify(sides), plan: plan && JSON.stringify(plan), read: sides };
  });
}

/** Stores a home's row. A look that failed takes nothing away: it leaves what was read before, and says when it failed. */
function sunStatement(db: D1Database, r: SunRow, k: Kept): D1PreparedStatement {
  const row: Json = { ...r, ...k }, cols = [...FIELDS, 'score', 'say', 'dots', 'scored'];
  const kept = cols.filter((c) => !['property_id', 'looked_up_at', 'error'].includes(c));
  return db.prepare(
    `INSERT INTO sun (${cols.join(', ')}) SELECT ${cols.map((_, i) => `?${i + 1}`).join(', ')} WHERE EXISTS (SELECT 1 FROM properties WHERE id = ?1 AND merged_into IS NULL)
     ON CONFLICT(property_id) DO UPDATE SET looked_up_at = excluded.looked_up_at, error = excluded.error${r.error === null ? kept.map((c) => `, ${c} = excluded.${c}`).join('') : ''}`,
  ).bind(...cols.map((c) => row[c] ?? null));
}

/** A reading (`r`) with an ad its home does not have: it was read together with a flat that is another home by now. Where that is said in time it goes at once (joins.ts); not where a run was reading them just then. One joined to another keeps its own. */
const NOT_ITS = `EXISTS (SELECT 1 FROM json_each(r.ads) k WHERE NOT EXISTS (SELECT 1 FROM listings x WHERE x.key = k.key AND x.property_id = r.property_id))
  AND EXISTS (SELECT 1 FROM properties q WHERE q.id = r.property_id AND q.merged_into IS NULL)`;
/** `POST /api/sun`: a batch of homes the run worked out, and (`rescore`) a few whose score or dots no longer stand for what they are of:
 *  after the points changed, an ad told its floor, or homes with rooms set by hand were joined. `true` begins at the first home, and lets go of the homes long gone;
 *  the answer's `next` is what to send to go on after it. Only the run that holds the lease may write. */
export async function postSun(env: Env, body: Json, now: number): Promise<{ ok: true; stored: number; next: string | null }> {
  if (body.contract !== CONTRACT) throw new Refused(400, `this site speaks contract ${CONTRACT}`);
  if (typeof body.run !== 'string' || !body.run) throw new Refused(400, '"run" must be the id of the run that holds the lease');
  const stray = Object.keys(body).find((k) => !['contract', 'run', 'rows', 'rescore'].includes(k));
  if (stray) throw new Refused(400, `"${stray}" is not part of it`);
  if (body.rescore !== undefined && typeof body.rescore !== 'boolean' && typeof body.rescore !== 'string') throw new Refused(400, '"rescore" must be true, or the home to go on after');
  const rows = checkSun(body.rows ?? [], now), db = env.DB, ids = JSON.stringify(rows.map((r) => r.property_id));
  const first = body.rescore === true, after = first ? '' : typeof body.rescore === 'string' ? body.rescore : null;
  if (first) await underLease(db, body.run, now, [
    db.prepare(`DELETE FROM sun WHERE property_id IN (SELECT id FROM properties WHERE status = 'gone' AND last_seen < ?)`).bind(now - GONE),
    db.prepare(`DELETE FROM sun_read WHERE NOT EXISTS (SELECT 1 FROM sun s WHERE s.property_id = sun_read.property_id) OR EXISTS (SELECT 1 FROM home_reads r WHERE r.property_id = sun_read.property_id AND r.at = sun_read.looked_of AND ${NOT_ITS})`),
    db.prepare(`DELETE FROM home_reads AS r WHERE EXISTS (SELECT 1 FROM properties p WHERE p.id = r.property_id AND p.status = 'gone' AND p.last_seen < ?) OR (${NOT_ITS})`).bind(now - GONE)]);
  const [beside, old] = await db.batch<Json>([
    db.prepare(`SELECT ${BESIDE} FROM properties p ${AND_READ} WHERE p.id IN (SELECT value FROM json_each(?))`).bind(ids),
    db.prepare(`SELECT ${SUMS}, ${BESIDE} FROM sun s CROSS JOIN properties p ON p.id = s.property_id AND p.merged_into IS NULL
                ${AND_READ} WHERE s.property_id > ?1 AND s.sides IS NOT NULL AND s.scored IS NOT ${SCORED} ORDER BY s.property_id LIMIT ${REDOTTED + 1}`).bind(after),
  ]);
  const by = new Map(beside!.results.map((r) => [String(r.id), r]));
  const statements = rows.map((r) => sunStatement(db, r, keptBy({ ...r, sides: r.read }, by.get(r.property_id))));
  // As many as a request has time for: up to the ninth with rooms to score.
  const late = old!.results.slice(0, REDOTTED), heavy = late.filter((r) => r.at !== null || r.read_at !== null)[RESCORED], again = heavy ? late.slice(0, late.indexOf(heavy)) : late;
  for (const r of again.filter((r) => !rows.some((q) => q.property_id === r.id))) statements.push(keep(db, r.id, r.looked_up_at, r.at, keptBy(sumsOf(r), r)));
  if (statements.length || first) await underLease(db, body.run, now, [...statements, moved(db)]);
  return { ok: true, stored: rows.length, next: old!.results.length > again.length ? String(again.at(-1)!.id) : null };
}

/** Writes them all, or nothing: the lease is looked at in the write itself, so a run that lost it between two calls writes nothing. */
export async function underLease(db: D1Database, run: string, now: number, statements: D1PreparedStatement[]): Promise<void> {
  const guard = db.prepare(`INSERT INTO lease_guard (held_by_another_run) SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM runs WHERE id = ? AND status = 'running' AND lease_until > ?)`).bind(run, now);
  try {
    await db.batch([guard, ...statements]);
  } catch (err) {
    if (!String(err).includes('lease_guard')) throw err;
    throw new Refused(409, 'this run does not hold the lease', { run: await db.prepare(`SELECT id, started, lease_until FROM runs WHERE status = 'running' AND lease_until > ? ORDER BY lease_until DESC LIMIT 1`).bind(now).first<Json>() });
  }
}

export const isHouse = (type: unknown): boolean => type === 'house';

// ---------------------------------------------------------------- a home's page, and a person's hand

/** The drawing round a home: rings of whole decimetres from its point, x to the east and y to the north, flat. */
/** `storey`: centimetres from floor to floor, where that is less than three metres. */
export interface Plan { reach: number; home?: number[][]; houses: Array<[string, number[]]>; streets: number[][][]; storey?: number }

/** What a page knows of a home's sun. `why`: why it has no sides, a reason of the run's, or `soon` (never worked out, or for another
 *  address or building than now: a run does it, within a day); and where no run will, `never` (the street or house number is missing),
 *  `outside` (Wallonia) or `gone`. */
export interface Sun extends Place {
  id: string; why: string | null;
  home: { street: unknown; adStreet: boolean; number: unknown; box: unknown; postcode: unknown };
  on: number[];                  // the sides it has on the floor shown, by their number
  plan: Plan | null; back: number | null; guessed: number;
  building: string | null;       // the one its drawing is of, when that is of today's address
  register: string | null;       // the one the official register gives, where the drawing is of that
  floor: Floor;                  // the one it is on, and who says so
  said: Floor;                   // the same, without a person's word
  rooms: Rooms;                  // as a person set them
  read: Reading | null;          // as its photos were read, of the building its sides are of
  mapped: Rooms;                 // as the map says
  placed: Placed[];              // each room, by whichever of the three stands
  standing: Standing;            // the rooms it really has, each with its photos and where it is, as everything that shows or scores one takes them
  looks: Record<string, string>; // what each side looks on, by its key, in a few words
  last: Did | null;              // what taking the last touch back would take back
  known: Known;                  // all that its rooms are worked out from
  set: SetRow | null;
  others: boolean;               // a home joined with this one has rooms set of its own
  x: number; y: number;          // its point, in Lambert 72 metres; 0 where nobody knows it
  looked: number;                // when its maps were read
  dot: 'address' | 'ad' | 'building';   // what its drawing is drawn round: its address, else its ad's pin (within a metre); once a person pointed out its building, that
  stands: string;                // what its score stands on beside its rooms (STANDS_ON)
  read_at: number | null;        // when its photos were read, whatever building it had by then
}

/** The rows of a home, in one call. */
const READ_SUN = `SELECT s.*, p.type, p.box, p.street, p.number, p.postcode, p.status, p.address_key AS now_key, ${STANDS_ON} AS stands_on,
    p.address_id IS NULL AND ABS(s.lat - p.lat) < 0.00001 AND ABS(s.lon - p.lon) < 0.00001 AS at_pin,
    t.property_id AS hand_id, t.others, t.at, t.person_id, t.building AS hand_building, t.floor, t.rooms, t.undo, t.said, ${READING}, hr.ads AS home_ads, hr.why AS home_why
  FROM properties p LEFT JOIN sun s ON s.property_id = p.id LEFT JOIN sun_read rd ON rd.property_id = p.id LEFT JOIN home_reads hr ON hr.property_id = p.id
  LEFT JOIN (SELECT x.property_id, x.person_id, x.building, x.floor, x.rooms, x.undo, MAX(x.at) AS at, SUM(x.property_id <> ?1) AS others, ${SAID}
             FROM (${SAYS('1', 'FROM sun_set x WHERE x.property_id IN (SELECT ?1 UNION ALL SELECT id FROM properties WHERE merged_into = ?1)')}) x) t ON t.property_id IS NOT NULL
  WHERE p.id = ?1`;

/** An ad of the home, as its page has it: whether it is still up, the floor it states and its photos. */
export interface Ad { key: string; gone: number | boolean; data: Json }
const photosOf = (a: Ad): string[] => (Array.isArray(a.data.photos) ? (a.data.photos as unknown[]).filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u)) : []);
/** A home's sun as its page has it; null for a home that is not there. `ads`: its ads, for the floor they state and their photos. */
export async function sunOf(env: Env, id: string, ads: Ad[] | null): Promise<Sun | null> {
  const [r, said] = await Promise.all([
    env.DB.prepare(READ_SUN).bind(id).first<Json>(),
    ads ? ads : env.DB.prepare(`SELECT key, gone, json_extract(data, '$.street') AS street, json_extract(data, '$.floor') AS floor, json_extract(data, '$.photos') AS photos FROM listings WHERE property_id = ? ORDER BY gone, first_seen, key`).bind(id).all<Json>()
      .then((q) => q.results.map((l): Ad => ({ key: String(l.key), gone: l.gone === 1, data: { street: l.street, floor: l.floor, photos: l.photos ? JSON.parse(String(l.photos)) : [] } }))),
  ]);
  return r ? readSun(r, id, said) : null;
}

export function readSun(r: Json, id: string, ads: Ad[]): Sun {
  const house = isHouse(r.type), n = (v: unknown) => (typeof v === 'number' ? v : null);
  const set: SetRow | null = r.at == null ? null : { property_id: String(r.hand_id), at: Number(r.at), person_id: String(r.person_id), building: (r.hand_building as string | null) ?? null,
    floor: n(r.floor), rooms: String(r.rooms), undo: String(r.undo) };
  // The drawing is of the address; the sides are of one building of it, the one a person pointed out or else the register's.
  const here = Number(r.version ?? 0) > 0 && r.address_key === r.now_key, fresh = here && (r.asked ?? null) === (set?.building ?? null);
  const sides = fresh && r.sides ? (JSON.parse(String(r.sides)) as Side[]) : [], [top, back] = fresh ? [n(r.top), n(r.back)] : [null, null];
  const read = fresh ? readingOf(r, r.building) : null, by = fresh ? sidesReadOf(r, r.building) : null, said = floorSaid(ads, r.box, top, house, read), rows = rowsOf(r.said), reading = homeReadingOf(r), has = (v: unknown) => String(v ?? '').trim() !== '';
  const { known, floor, shown, standing: stands } = homeOf(r, id, ads, { house, top, back, sides, read: by, rows, reading, hand: set?.floor ?? null, said });
  const rooms = roomsOf(set?.rooms ?? '{}'), map = mapped(sides, back, house, read), on = sidesOn(sides, shown, house), plan = here && r.plan ? (JSON.parse(String(r.plan)) as Plan) : null;
  const own = rows.find((q) => q.id === id), undo = set?.property_id === id ? (JSON.parse(set.undo) as unknown[]) : [], did = own?.said?.at === own?.at ? own?.said?.did ?? [] : [];
  const past = undo as Array<State | null>;
  const live = ads.filter((a) => !a.gone);
  const adStreet = live.length ? live.some((a) => streetOf(a.data.street)) : !!streetOf(r.street);
  return {
    id, house, home: { street: r.street, adStreet, number: r.number, box: r.box, postcode: r.postcode },
    why: fresh ? (r.why as string | null) ?? null : r.status === 'gone' ? 'gone' : !streetOf(r.street) || !has(r.number) ? 'never' : outside(r.postcode) ? 'outside' : 'soon',
    sides, on, plan,
    lat: Number(r.lat ?? 0), lon: Number(r.lon ?? 0), x: Number(r.x ?? 0), y: Number(r.y ?? 0), top, back, guessed: Number(r.guessed ?? 0), building: here ? (r.building as string | null) ?? null : null,
    register: here && r.asked == null ? (r.building as string | null) ?? null : null,
    floor, said, shown, rooms, read, mapped: map, placed: placed(rooms, read?.rooms ?? {}, map, sides, on), set, others: Number(r.others ?? 0) > 0, looked: Number(r.looked_up_at ?? 0),
    dot: here && r.asked != null && r.asked === r.building ? 'building' : here && (r.why === 'address' || r.at_pin) ? 'ad' : 'address', stands: String(r.stands_on ?? ''), read_at: n(r.read_at),
    standing: stands, looks: looksOf(sides, by?.looks ?? {}, plan), known,
    last: undo.length ? (did.length === undo.length ? did.at(-1)! : undone(past, set!, set!.person_id).at(-1)!) : null,
  };
}

/** The rooms of a home as its page has them: of one nobody has read, with the photos of the ad its sides were read from, else of the one that has most. */
function homeOf(r: Json, id: string, ads: Ad[], h: { house: boolean; top: number | null; back: number | null; sides: Side[]; read: SidesRead | null; rows: Row[]; reading: HomeReading | null; hand: number | null; said: Floor }): ReturnType<typeof roomsAt> & { known: Known } {
  const up = ads.filter((a) => !a.gone), noted = new Set(Object.values(h.read?.notes ?? {}).flatMap((q) => q.photos.map((p) => p[1]))), named = (a: Ad) => photosOf(a).filter((u) => noted.has(u)).length;
  const its = [...(up.some((a) => photosOf(a).length) ? up : ads)].sort((a, b) => named(b) - named(a) || photosOf(b).length - photosOf(a).length)[0], photos = its ? [...new Set(photosOf(its))] : [];
  const was = r.home_ads ? (JSON.parse(String(r.home_ads)) as Record<string, number>) : {};
  const state: Standing['read'] = h.reading ? 'yes' : !photos.length ? 'none' : r.status === 'gone' ? 'never' : r.home_why ? 'failed' : 'soon';
  const known: Omit<Known, 'shown'> = { home: id, house: h.house, top: h.top, sides: h.sides, reading: h.reading, state, ads: photos.slice(0, PHOTOS), read: h.read, rows: h.rows, map: h.house && h.back !== null && h.sides[h.back] ? { garden: [keyOf(h.sides[h.back]!)] } : {},
    newer: h.reading !== null && up.some((a) => photosOf(a).length > 0 && was[a.key] !== (a.data.photos as unknown[]).length) };
  const at = roomsAt(known, h.hand, h.said);
  return { ...at, standing: h.reading ? at.standing : { ...at.standing, all: photos.length }, known: { ...known, shown: at.shown } };
}

/** What each side looks on, by its key: as the maps and the photos were read (`read`), else as far as its drawing tells. Never empty. */
export function looksOf(sides: Side[], read: Record<string, string>, plan: Pick<Plan, 'houses' | 'home'> | null): Record<string, string> {
  const told = new Map(Object.entries(read).map(([k, words]) => [sideOf(k, sides), words]));
  return Object.fromEntries(sides.map((s, n) => {
    const m = plan ? ahead(s, plan) : null, words = told.get(n)?.replace('Its own other wing', 'Its own building');
    return [keyOf(s), words && !(m?.own && words === 'Its own building') ? words : (onStreet(s) ? 'The street' : s.court ? 'The courtyard' : m === null ? 'Open, no house near' : `${m.own ? 'Its own building' : 'Houses'}, ${Math.max(1, Math.round(m.far))} m`)];
  }));
}
/** Metres straight out from the middle of a side's longest wall to the nearest house of its drawing, and whether that is a wing of its own building; null: none within 35 m, which is as far as a drawing is whole. */
function ahead(s: Side, { houses, home }: Pick<Plan, 'houses' | 'home'>): { far: number; own: boolean } | null {
  const long = [...s.walls].sort((a, b) => Math.hypot(b[2]! - b[0]!, b[3]! - b[1]!) - Math.hypot(a[2]! - a[0]!, a[3]! - a[1]!))[0]!;
  const [x, y] = [(long[0]! + long[2]!) / 2, (long[1]! + long[3]!) / 2], [dx, dy] = [Math.sin((s.az * Math.PI) / 180), Math.cos((s.az * Math.PI) / 180)];
  let near = Infinity, own = false;
  for (const [ring, its] of [...houses.map(([, q]) => [q, false] as const), ...(home ?? []).map((q) => [q, true] as const)]) for (let i = 0; i + 1 < ring.length; i += 2) {
    const j = (i + 2) % ring.length, [ax, ay, bx, by] = [ring[i]! - x, ring[i + 1]! - y, ring[j]! - x, ring[j + 1]! - y], ex = bx - ax, ey = by - ay, cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const out = (ax * ey - ay * ex) / cross, along = (ax * dy - ay * dx) / cross;
    if (out > 3 && out < near && along >= 0 && along <= 1) [near, own] = [out, its];
  }
  return near <= 350 ? { far: near / 10, own } : null;
}

/** One touch on Rooms and sides. Each says how things are to stand, never "the other way": a tap sent twice over a bad line is one tap.
 *  `side`: a side by its key. `seen`: the room is where its photos suggest. `undo`: when the state to be taken back was set. */
export type Touch = { room: Room; side: string; on: boolean } | { room: Room; none: boolean } | { room: Room; seen: true } | { floor: number } | { building: string | null } | { undo: number };
/** What was set before a touch, as it is kept to be taken back: `told`: somebody had said which building it is; `layers` without the rooms they were said of, which stay beside them. One set before the rooms were read has neither. */
interface State { building: string | null; told?: boolean; floor: number | null; when?: When; rooms: Rooms; layers?: Array<Omit<Layer, 'were'>> }

/** What each Undo of a row takes back that does not say so itself, as one set before the rows did: by what stood before it and what stood after. */
const undone = (past: Array<State | null>, now: Pick<State, 'building' | 'floor'>, who: string): Did[] => past.map((was, i) => {
  const then = past[i + 1] ?? now;
  return { words: (was?.building ?? null) !== then.building ? 'building' : (was?.floor ?? null) !== then.floor ? 'floor' : 'side of a room', room: null, who };
});

/** The sides, by their number, on which its photos show or suggest a room, of those it has on its floor. */
export const seenOn = (s: Pick<Sun, 'read' | 'sides' | 'on'>, room: Room): number[] =>
  [...new Set((s.read?.notes[room]?.sides ?? []).map((k) => sideOf(k, s.sides)).filter((n) => s.on.includes(n)))].sort((a, b) => a - b);

/** A home's sun once a touch of it is kept. Its photos may have been read between the touch's read and its write, or the touch went back to the building whose
 *  sides are still there: its score is then made again from what stands, for the lists. */
async function after(env: Env, id: string, before: Sun): Promise<Sun> {
  const s = (await sunOf(env, id, null))!, back = s.sides.length > 0 && (s.set?.building ?? null) !== (before.set?.building ?? null);
  if (back || s.read_at !== before.read_at || s.standing.of !== before.standing.of) await env.DB.batch([keep(env.DB, id, s.looked, s.set?.at, keptFor(s, s.known.rows)), moved(env.DB)]);
  return s;
}
/** What is to be kept of a home as its page has it, with these rows of what people set, over the sides there are, unless they are another building's. */
const keptFor = (sun: Sun, rows: Row[]): Kept => keptOf({ id: sun.id, sides: buildingOf(rows) === (sun.set?.building ?? null) && sun.sides.length ? sun.sides : null, lat: sun.lat, lon: sun.lon,
  top: sun.top, back: sun.back, house: sun.house, read: sun.known.read, reading: sun.known.reading, rows, said: sun.said, hand: floorSet(rows), at: rows.at(-1)?.at ?? null, on: sun.stands, read_at: sun.read_at, home_at: sun.known.reading?.at ?? null });

/** What a touch makes of what is set in the home's own row: its building, whether somebody said which (`told`), its floor and the layers to keep; or what `touchedRooms` says when nothing is to be kept.
 *  Of a home that was joined, only what is said of it now: what its other row says stands there, and counts while they are one. */
type Next = { building: string | null; told: boolean; floor: number | null; when: When; layers: Layer[]; did: Did };
function nextOf(sun: Sun, t: Exclude<Touch, { undo: number }> | RoomTouch, person: string, at: number, seen: Seen | null): Next | { same: string | null } | { again: Again } {
  const known = sun.known, own = known.rows.find((r) => r.id === sun.id), did = (words: string): Did => ({ words, room: null, who: person });
  const its = { building: own?.building ?? null, told: !!own && saysBuilding(own), floor: own?.floor ?? null, when: own ? whenOf(own) : {}, layers: own ? layersOf(own) : [] };
  const past = (what: 'floor' | 'building'): { again: Again } | null => { const last = cameLast(known.rows, what); return saidSince(known.rows, seen, last) ? { again: { why: 'later', room: null, at: last } } : null; };
  if ('floor' in t) {
    const to = Math.max(0, Math.min(t.floor, sun.top ?? 200));
    return sun.house || to === floorSet(known.rows) ? { same: null } : past('floor') ?? { ...its, floor: to, when: { ...its.when, floor: at }, did: did('floor') };
  }
  if ('building' in t) {
    const to = t.building === sun.register ? null : t.building;
    return to === buildingOf(known.rows) ? { same: null } : past('building') ?? { ...its, building: to, told: true, when: { ...its.when, building: at }, layers: saidOn(its.layers, its.building), did: did('building') };       // other walls: its rooms are asked anew
  }
  const touch = 'do' in t ? t : touchOfBefore(known, t);
  if (!touch) return { same: null };
  const made = touchedRooms(known, touch, person, at, seen);
  if ('no' in made) throw new Refused(400, made.no);
  return 'layers' in made ? { ...its, layers: made.layers, did: made.did } : made;
}
/** The room a touch is on, by its id now, whatever becomes of it. */
function roomOn(sun: Sun, t: Exclude<Touch, { undo: number }> | RoomTouch, person: string, seen: Seen | null): string | null {
  try { const made = nextOf(sun, t, person, 0, seen); return 'same' in made ? made.same : 'again' in made ? made.again.room : made.did.room; } catch { return null; }
}
/** The state before the last touch, each layer with the rooms it was said of. One the code of before wrote says the five alone: of them, what differs from what stands beside the words. */
function backOf(was: State, own: Row, at: number): Next {
  const now = own.said?.layers ?? [], were = (l: { of: string }, i: number): Layer['were'] => (now[i]?.of === l.of ? now[i].were : Object.assign({}, ...now.filter((q) => q.of === l.of).map((q) => q.were)));
  return { building: was.building, told: was.told ?? was.building !== null, floor: was.floor, when: was.when ?? {}, layers: was.layers ? was.layers.map((l, i) => ({ ...l, were: were(l, i) })) : layersOf({ ...own, at, five: roomsOf(was.rooms) }), did: { words: '', room: null, who: own.who } };
}

/** What came of a touch. `again`: it was not kept, and why. `room`: the room it was on, by its id now. `kept`: when it came, the number by which it is taken back; null where nothing was written of it. */
export interface Touched { sun: Sun; again: Again | null; room: string | null; kept: number | null }
/** Keeps one touch: what the person set, the score and the dots that follow from it, in one write. Two people, or one person's two
 *  quick taps, are kept in turn: a write that finds the row changed since it was read is made again on what is there now. `on`: the page it was made on.
 *  A touch that comes twice, its first answer lost on the way, is kept once (`taps`), also when it was taken back in between. */
export async function saveTouch(env: Env, id: string, person: string, t: Touch | RoomTouch, now: number, on: Seen | null = null): Promise<Touched | null> {
  const tap = on?.tap ?? null, seen = on && on.age !== undefined ? { ...on, said: now - Math.max(0, Math.min(on.age, WAITED)) } : on;
  for (let tries = 0; tries < 4; tries++) {
    const db = env.DB, [sun, last] = await Promise.all([sunOf(env, id, null), db.prepare(`SELECT MAX(at) AS at, (SELECT undo FROM sun_set WHERE property_id = ?1) AS undo, (SELECT at FROM sun_set WHERE property_id = ?1) AS mine, (SELECT at FROM taps WHERE id = ?2) AS tapped FROM sun_set`)
      .bind(id, tap).first<{ at: number | null; undo: string | null; mine: number | null; tapped: number | null }>()]);
    if (!sun) return null;
    if (last?.tapped != null) return { sun, again: null, room: 'undo' in t ? null : roomOn(sun, t, person, seen), kept: last.tapped };
    // Later than every other home's too, whatever the clock of the machine that wrote those: lists and dots go by the newest (lib/cache.ts SUN).
    const own = sun.known.rows.find((r) => r.id === id), at = Math.max(now, (last?.at ?? 0) + 1), read = sun.set?.at ?? 0, newest = sun.set?.property_id === id;
    if ((own?.at ?? null) !== (last?.mine ?? null)) continue;       // two questions, and somebody else's touch between them: what can be taken back is not of what stands
    const past = own && last?.undo ? (JSON.parse(last.undo) as Array<State | null>) : [];
    const did = own?.said && own.said.at === own.at && own.said.did.length === past.length ? own.said.did : undone(past, own!, person);
    let next: Next | null;
    if ('undo' in t) {
      // What is taken back is a touch of this very home, and only while nothing newer was said of one joined with it.
      if (!newest || !past.length || read !== t.undo) return { sun, again: null, room: null, kept: null };
      const was = past.at(-1)!;
      next = was && backOf(was, own!, at);
    } else {
      const made = nextOf(sun, t, person, at, seen);
      if ('same' in made) return { sun, again: null, room: made.same, kept: null };
      if ('again' in made) return { sun, again: made.again, room: made.again.room, kept: null };
      next = made;
    }
    const room = 'undo' in t ? did.at(-1)!.room : next!.did.room;
    const others = sun.known.rows.filter((r) => r.id !== id);
    // Only on the row that was read, or on none: one written since, and one taken back since, are looked at again. The touch is told as kept under the same condition, in the same batch.
    const still = `COALESCE((SELECT at FROM sun_set WHERE property_id = ?1), 0) = ?2`, from = own?.at ?? 0;
    const told = db.prepare(`INSERT INTO taps (id, at, property_id, sets) SELECT ?3, ?4, ?1, 'rooms' WHERE ?3 IS NOT NULL AND ${still} ON CONFLICT(id) DO NOTHING`).bind(id, from, tap, at);
    // Taken back to nothing said of this home at all: its row goes, and its score is that without it. What was said of one joined with it stands as it did.
    if (next === null) {
      const [, gone] = await db.batch([told, db.prepare(`DELETE FROM sun_set WHERE property_id = ? AND at = ?`).bind(id, read), keep(db, id, sun.looked, others.at(-1)?.at, keptFor(sun, others)), moved(db)]);
      if (!gone!.meta.changes) continue;
      return { sun: await after(env, id, sun), again: null, room, kept: at };
    }
    const to = next, kept: State | null = own ? { building: own.building, ...(saysBuilding(own) ? { told: true } : {}), floor: own.floor, when: whenOf(own), rooms: own.five, layers: layersOf(own).map(({ were: _, ...l }) => l) } : null;
    const undo = 'undo' in t ? past.slice(0, -1) : [...past, kept].slice(-UNDOS);
    // When it was said, where that is not when it came: a second's difference is the net's.
    const late = { ...Object.fromEntries(Object.entries(own?.said?.late ?? {}).filter(([came]) => Number(came) > now - WAITED)), ...(!('undo' in t) && seen?.said !== undefined && at - seen.said > 1000 ? { [at]: seen.said } : {}) };
    const said: Said = { at, ...(to.told ? { building: to.building } : {}), when: to.when, layers: to.layers, five: {}, did: 'undo' in t ? did.slice(0, -1) : [...did, to.did].slice(-UNDOS), ...(Object.keys(late).length ? { late } : {}) }, mine: Row = { id, at, who: person, building: to.building, floor: to.floor, five: {}, said };
    // The five kinds as they now stand, beside the words: for the code of before.
    said.five = mine.five = fiveOf({ ...sun.known, rows: [...others, mine] });
    const k = keptFor(sun, [...others, mine]);
    const [, wrote] = await db.batch([told,
      db.prepare(`INSERT INTO sun_set (property_id, at, person_id, building, floor, rooms, undo, word) SELECT ?1, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE ${still} ON CONFLICT(property_id) DO UPDATE
        SET at = excluded.at, person_id = excluded.person_id, building = excluded.building, floor = excluded.floor, rooms = excluded.rooms, undo = excluded.undo, word = excluded.word`)
        .bind(id, from, at, person, to.building, to.floor, JSON.stringify(mine.five), JSON.stringify(undo), JSON.stringify(said)),
      // Its score, unless the run has put other sides there since: the run then scores it by its rooms itself.
      db.prepare(`UPDATE sun SET score = ?2, say = ?3, dots = ?4, scored = ?5 WHERE property_id = ?1 AND looked_up_at = ?7 AND EXISTS (SELECT 1 FROM sun_set WHERE property_id = ?1 AND at = ?6)`).bind(id, k.score, k.say, k.dots, k.scored, at, sun.looked)]);
    if (wrote!.meta.changes) return { sun: await after(env, id, sun), again: null, room, kept: at };
  }
  throw new Refused(409, 'this home is being changed by someone else: try again');
}
