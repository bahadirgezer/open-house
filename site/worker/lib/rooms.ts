// The rooms a home really has, as they stand: what its photos and words say of them (home_reads), on which sides of its building each is (sun_read), and
// over both what a person said (sun_set). Everything here is a pure function of the three.

import { keyOf, sideOf, sidesOn, turned } from './sides.ts';
import { ROOMS, type Room, type Side } from './sun-kit.ts';

export const KINDS = ['living', 'dining', 'kitchen', 'bedroom', 'bathroom', 'toilet', 'office', 'hall', 'stairs', 'storage', 'laundry', 'terrace', 'balcony', 'garden', 'court', 'garage', 'cellar', 'attic', 'other'] as const;
export type Kind = (typeof KINDS)[number];
/** The kinds of room that are asked a side: where one sits, sleeps or works. */
export const SIDED: readonly Kind[] = ['living', 'dining', 'kitchen', 'bedroom', 'office', 'terrace', 'balcony', 'garden', 'court'];
export const OUTDOORS: readonly Kind[] = ['terrace', 'balcony', 'garden', 'court'];
/** Where a photo of no room goes. `unsorted`: nobody has read this home's photos yet. */
export const OTHERS = ['front', 'back', 'common', 'plan', 'view', 'area', 'drawing', 'card', 'elsewhere', 'unclear', 'unsorted'] as const;
export type Other = (typeof OTHERS)[number];

// ---------------------------------------------------------------- the reading, as it is kept

export interface ReadRoom { id: string; is: Kind[]; name: string; floor: number | null; m2: number | null; from: 'photos' | 'plan' | 'words'; seen: string | null; says: string | null; light: string | null; why: string | null }
/** A photo. `n`: its number in this reading's sentences. `print`: what it is known by, whatever reads it next. `in`: a room's id, or one of OTHERS. `gone`: no ad had it any more at the last look. */
export interface Shot { n: number; print: string; url: string; w: number; h: number; in: string; window: boolean; sees: string | null; shows: string | null; real: 'photo' | 'furnished' | 'drawn'; of: 'this' | 'another' | 'unknown'; gone?: true }
export interface HomeReading { at: number; shows: 'one home' | 'several homes' | 'drawings only'; rooms: ReadRoom[]; photos: Shot[]; flags: Array<{ photo: number; what: string }>; missing: string[]; unsure: string[]; rang: string[]; all: number }

/** A room as it was when something was said: by this it is found again in whatever is read next (heirs). */
export interface Anchor { is: Kind[]; name: string; photos: string[] }

/** What settled a room's side. `photos`: the number each has in the sentence `why`, and its print; one of before the photos were read by room has its address. */
export interface Note { sides: string[]; ad: 'agrees' | 'differs' | null; says: number[]; sure: number | null; how: string | null; named: string | null; photos: Array<[number, string]>; why: string }
export type Left = 'unsure' | 'differs' | 'missing';
/** What was read of the sides, by the rooms of a reading (`of`, its `at`), or by the five fixed rooms of before (null). `were`: the rooms of that reading. `looks`: what each side looks on, by its name.
 *  `kept`: the rooms an earlier look placed, and the last one left open. */
export interface SidesRead { at: number; of: number | null; were: Record<string, Anchor>; rooms: Record<string, string[]>; left: Record<string, Left>; notes: Record<string, Note>; looks: Record<string, string>; kept: string[]; floor: number | null; floor_from: string | null }

// ---------------------------------------------------------------- what a person said

/** The five fixed rooms of before, each on the sides it is on; an empty list: there is none. */
export type Five = Partial<Record<Room, string[]>>;
/** What a person said of a room. `side`: where it is, whole; `on` empty and no `end`: what was said of it before is taken back; `walls`: the building it was said on, once its row is of another (saidOn).
 *  `out`: there is no such room; false: there is one after all. `at`: when each of the others was said: of homes that are one, what was said last stands, whichever of them was touched last. */
export interface Word { side?: { on: string[]; end?: 'none' | 'unseen'; at: number; who: string; walls?: string | null }; name?: string; is?: Kind[]; into?: string; out?: boolean; added?: true; at?: Partial<Record<Told, number>> }
type Told = 'name' | 'is' | 'into' | 'out';
/** What was said on one reading. `of`: which, "<property_id>@<at>"; empty: nobody had read the home. `were`: its rooms then. `photos`: a print (or, of a home nobody had read, an address), and the room or the one of OTHERS it was moved to; `at`: when. */
export interface Layer { of: string; were: Record<string, Anchor>; rooms: Record<string, Word>; photos: Record<string, string>; at?: Record<string, number> }
/** What a touch was, for whoever takes it back: "bedroom 1". */
export interface Did { words: string; room: string | null; who: string }
/** `at`: the row's it was written with; `building`: the one a person pointed out, or null, that it is the register's after all; not there: nobody said which. `when`: when that and the floor were said. `five`: the five rooms as they were written beside it.
 *  `late`: of what waited on a phone without a net, when it was said, by when it came, which is the time its words have. */
export interface Said { at: number; building?: string | null; when?: When; layers: Layer[]; five: Five; did: Did[]; late?: Record<string, number> }
export interface When { building?: number; floor?: number }

/** One touch on the page of rooms: how things are to stand, never "the other way". `id`: made up by whoever drew the page. */
export type RoomTouch =
  | { do: 'sides'; room: string; sides: string[] } | { do: 'end'; room: string; end: 'none' | 'unseen' }
  | { do: 'name'; room: string; name: string } | { do: 'is'; room: string; is: Kind[] } | { do: 'join'; room: string; into: string } | { do: 'out'; room: string }
  | { do: 'add'; is: Kind[]; id: string } | { do: 'move'; photo: string; to: string; id?: string };   // `to`: a room's id, one of OTHERS, or "new:<kind>", whose id is `id`
/** The page a touch was made on: the reading its ids are of, when somebody had last set something, and the rooms it names as they looked there. `tap`: the id its phone gave it. `age`: how
 *  long it had waited there when it was sent, in ms; `said`: when that was, by the site's clock. `mine`: when the touches came that its own queue sent since. */
export interface Seen { of: string; at: number; was?: Anchor | null; into?: Anchor | null; tap?: string; age?: number; said?: number; mine?: number[] }

// ---------------------------------------------------------------- as they stand

/** A room as everything that shows, scores or draws one takes it. */
export interface RoomNow {
  id: string; is: Kind[]; name: string; floor: number | null; m2: number | null;
  from: 'photos' | 'plan' | 'words' | 'hand' | 'before';   // who says there is such a room: `before`, one of the five fixed ones
  seen: string | null; says: string | null; light: string | null;
  photos: number[];                  // the numbers of its photos, those with something to see outside first
  level: number;                     // the floor its hours are for
  can: number[];                     // the sides it may be on, by their number in Sun.sides: those free on its floor
  sides: number[];                   // those it is on
  guess: boolean;                    // `sides` is the best guess, for want of any that is sure: its photos suggest it and `left` says why it is still open. It has its sun, counts where no other room of its kind is sure, and is asked all the same
  by: 'hand' | 'photos' | 'map' | null;   // who says so; null: nobody does
  who: string | null; at: number;    // the person who said it, and when
  end: 'none' | 'unseen' | null;     // a person said that nobody can tell
  closed: number[];                  // the sides a person said, and that are built against on its floor
  suggested: number[];               // the sides its photos show or suggest, also where a person or doubt stands over them
  ad: number[];                      // the sides its ad names
  denied: boolean;                   // a person said there is none, before its photos were read
  before: boolean;                   // its side is of an earlier look, and the last one left it open
  left: Left | null; note: Note | null;   // the note's numbers and its sentence are of the photos as they are numbered now
}
/** A photo as it stands. `in`: the room it is in now, or one of OTHERS. `print`: null on a home nobody has read. */
export interface PhotoNow { n: number; print: string | null; url: string; w: number | null; h: number | null; in: string; window: boolean; sees: string | null; shows: string | null; real: Shot['real']; of: Shot['of']; flag: string | null }
/** `lost`: the rooms a person said something of that no photo shows any more: it is kept, and counts for nothing. `read`: whether its photos stand by room; or will ('soon'), were tried in vain ('failed'), never will (off the market), or are none. `newer`: an ad came since. `all`: how many photos it has. `doubts`: what its reader was not certain of, a sentence each, the photos in it by their numbers. */
export interface Standing { of: string; read: 'yes' | 'soon' | 'failed' | 'never' | 'none'; shows: HomeReading['shows'] | null; newer: boolean; all: number; rooms: RoomNow[]; photos: PhotoNow[]; lost: string[]; doubts: string[] }

/** The best guess of a room's side in a word, by how sure its reader is of it, in a hundred. */
export const likely = (sure: number | null): 'probably' | 'perhaps' => (sure !== null && sure < 60 ? 'perhaps' : 'probably');

// ---------------------------------------------------------------- kinds and photos

const TERRACES: readonly Kind[] = ['terrace', 'balcony', 'court'];      // one reader's balcony is another's terrace
export const OUTSIDE: readonly Kind[] = [...TERRACES, 'garden'];
const LIVED: readonly Kind[] = ['living', 'dining', 'kitchen', 'bedroom', 'office'];
const NAMES: Record<Kind, string> = { living: 'Living room', dining: 'Dining room', kitchen: 'Kitchen', bedroom: 'Bedroom', bathroom: 'Bathroom', toilet: 'Toilet', office: 'Study', hall: 'Hall', stairs: 'Stairs', storage: 'Storage',
  laundry: 'Laundry room', terrace: 'Terrace', balcony: 'Balcony', garden: 'Garden', court: 'Courtyard', garage: 'Garage', cellar: 'Cellar', attic: 'Attic', other: 'Another room' };
/** Which of the five a kind of room is for the sums and the points; null: it counts for none. */
export const countsAs = (k: Kind): Room | null => (TERRACES.includes(k) ? 'terrace' : (ROOMS as string[]).includes(k) ? (k as Room) : null);
/** Where each of the five fixed rooms of before goes among the rooms of a reading: the first room of the first of these kinds there is. */
const GOES: Record<Room, ReadonlyArray<readonly Kind[]>> = { living: [['living']], kitchen: [['kitchen']], bedroom: [['bedroom']], garden: [['garden'], ['court'], ['terrace']], terrace: [TERRACES, ['garden']] };
export const isSided = (is: readonly Kind[]): boolean => is.some((k) => SIDED.includes(k));
const alike = (a: Kind, b: Kind): boolean => a === b || (TERRACES.includes(a) && TERRACES.includes(b));
const isOne = (is: readonly Kind[], kind: Kind): boolean => is.some((k) => alike(k, kind));
/** The order a page has them in: the living room, the kitchen, what is outside, bedrooms, the rest. */
const rankOf = (is: readonly Kind[]): number => { const n = [['living'], ['kitchen'], ['dining'], OUTDOORS, ['bedroom'], ['office'], ['bathroom']].findIndex((g) => is.some((k) => g.includes(k))); return n < 0 ? 7 : n; };
const nameOf = (is: readonly Kind[]): string => (is.includes('living') && is.includes('kitchen') ? 'Living room and kitchen' : NAMES[is[0] ?? 'other']);

const PRINT_BITS = 10;      // house/identity.py PHOTO_BITS: two prints this near are one photo
const ones = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
const IS_PRINT = /^[0-9a-f]{32}$/;
/** Whether two photos are one, by their prints; of an address, only when it is the same. */
export function samePhoto(a: string, b: string): boolean {
  if (a === b) return true;
  if (!IS_PRINT.test(a) || !IS_PRINT.test(b)) return false;
  let far = 0;
  for (let i = 0; i < 32; i += 8) far += ones(parseInt(a.slice(i, i + 8), 16) ^ parseInt(b.slice(i, i + 8), 16));
  return far <= PRINT_BITS;
}
/** The photo something was said of, by its print or its address, as it is numbered now. */
const photoOf = <T extends { print: string | null; url: string }>(key: string, photos: T[]): T | undefined =>
  photos.find((p) => p.print === key || p.url === key) ?? photos.find((p) => p.print !== null && samePhoto(p.print, key));

// ---------------------------------------------------------------- what is known of a home

/** A row of what people set, of this home or of one joined with it. `building`: the one they pointed out; `floor`: the one they set. */
export interface Row { id: string; at: number; who: string; building: string | null; floor: number | null; five: Five; said: Said | null }
/** Whether a row says which building it is: one a person pointed out, or that it is the register's after all. */
export const saysBuilding = (r: Row): boolean => r.building !== null || (r.said?.at === r.at && r.said.building !== undefined);
/** When each was said, of those it says; one the code of before wrote has the time of its row. */
export const whenOf = (r: Row): When => { const its = r.said?.at === r.at ? r.said.when : undefined; return { ...(saysBuilding(r) ? { building: its?.building ?? r.at } : {}), ...(r.floor !== null ? { floor: its?.floor ?? r.at } : {}) }; };
const lastOf = (rows: Row[], what: keyof When): Row | undefined => rows.filter((r) => whenOf(r)[what] !== undefined).sort((a, b) => whenOf(a)[what]! - whenOf(b)[what]!).at(-1);
/** Which building a home is, by what people said of it and of those joined with it: the one said last (sun.ts SETS); null: the register's. */
export const buildingOf = (rows: Row[]): string | null => lastOf(rows, 'building')?.building ?? null;
/** Its floor, the same way. */
export const floorSet = (rows: Row[]): number | null => lastOf(rows, 'floor')?.floor ?? null;
/** When either came; 0: nobody said it. */
export const cameLast = (rows: Row[], what: keyof When): number => { const r = lastOf(rows, what); return r ? whenOf(r)[what]! : 0; };
/** When what came at `at` was said. */
export const saidAt = (rows: Row[], at: number): number => rows.map((r) => r.said?.late?.[at]).find((q) => q !== undefined) ?? at;
/** Whether what stands of a thing, and came at `last`, was said after a touch that comes only now: on another phone, say, while this one had no net. What the page showed when it was touched is never that, nor what its own queue brought. */
export const saidSince = (rows: Row[], seen: Seen | null, last: number): boolean => seen?.said !== undefined && last > seen.at && !seen.mine?.includes(last) && saidAt(rows, last) > seen.said;
/** The layers of a row that is to be of another building: each side in them says from now on which one it was said on. It counts again when that one does. */
export const saidOn = (layers: Layer[], building: string | null): Layer[] => layers.map((l) => ({ ...l,
  rooms: Object.fromEntries(Object.entries(l.rooms).map(([id, w]) => [id, w.side && w.side.walls === undefined ? { ...w, side: { ...w.side, walls: building } } : w])) }));
/** All that its rooms are worked out from. `shown`: the floor its hours are for. `ads`: its photos' addresses, where nobody has read them. `rows`: oldest first. `map`: a house's garden, behind it. */
export interface Known {
  home: string; house: boolean; top: number | null; shown: number; sides: Side[];
  reading: HomeReading | null; state: Standing['read']; newer: boolean; ads: string[]; read: SidesRead | null; rows: Row[]; map: Five;
}
interface Plain { id: string; is: Kind[]; name: string; floor: number | null; m2: number | null; from: RoomNow['from']; seen: string | null; says: string | null; light: string | null }
/** The rooms before a person said anything: those of the reading, or the five fixed ones. */
interface Base { of: string; read: boolean; rooms: Plain[]; photos: PhotoNow[] }
const plain = (id: string, is: Kind[], name: string, from: RoomNow['from']): Plain => ({ id, is, name, floor: null, m2: null, from, seen: null, says: null, light: null });

function baseOf(k: Known): Base {
  if (k.reading) {
    const flag = new Map<number, string>();
    for (const f of k.reading.flags) flag.set(f.photo, [flag.get(f.photo), f.what].filter(Boolean).join('; '));      // one photo may show two things
    return { of: `${k.home}@${k.reading.at}`, read: true, rooms: k.reading.rooms.map(({ why: _, ...r }) => r), photos: k.reading.photos.map((p) => ({ ...p, flag: flag.get(p.n) ?? null })) };
  }
  // A garden is asked of a house, and of a flat on the ground; and where somebody or its photos already said so.
  const garden = k.house || k.shown === 0 || !!k.read?.rooms.garden || k.rows.some((r) => layersOf(r).some((l) => l.rooms.garden?.side || Object.values(l.were).some((a) => a.is[0] === 'garden' && l.of)));
  return { of: '', read: false, rooms: ROOMS.filter((r) => r !== 'garden' || garden).map((r) => plain(r, [r], NAMES[r], 'before')),
    photos: k.ads.map((url, i) => ({ n: i + 1, print: null, url, w: null, h: null, in: 'unsorted', window: false, sees: null, shows: null, real: 'photo', of: 'unknown', flag: null })) };
}

/** What a row says, a layer for each reading it was said on. A row of before says it of the five; and so does one the code of before wrote since: there, only what differs from what stood beside the words. */
export function layersOf(r: Row): Layer[] {
  const said = r.said, now = r.five, was = said?.five ?? {};
  if (said?.at === r.at) return said.layers;
  const before = said ? ((said.building ?? null) === r.building ? said.layers : saidOn(said.layers, said.building ?? null)) : [];
  const rooms: Record<string, Word> = {};
  for (const room of ROOMS) {
    if (JSON.stringify(now[room]) === JSON.stringify(was[room])) continue;
    // Not said to be none there, it is one the home has, whatever was said here before.
    rooms[room] = now[room]?.length === 0 ? { out: true, at: { out: r.at } } : { side: { on: now[room] ?? [], at: r.at, who: r.who }, ...(said ? { out: false, at: { out: r.at } } : {}) };
  }
  const were = Object.fromEntries(ROOMS.map((room): [string, Anchor] => [room, { is: [room], name: NAMES[room], photos: [] }]));
  return [...before, ...(Object.keys(rooms).length ? [{ of: '', were, rooms, photos: {} }] : [])];
}

// ---------------------------------------------------------------- which room is which

/** A room of then. `kinds`: what it was, and the use a person gave it; `asked`: both are asked a side. `photos`: those it had, as a person left them; `now`: of these, those the home has; `seen`: those it was read with, before they moved any. */
interface Then { id: string; a: Anchor; kinds: Kind[]; asked: boolean; photos: string[]; now: Set<PhotoNow>; seen: Set<PhotoNow> }
type Now = Pick<Plain, 'id' | 'is' | 'name'>;
const thenOf = (were: Record<string, Anchor>, photos: PhotoNow[], l: Pick<Layer, 'photos' | 'rooms'> = { photos: {}, rooms: {} }): Then[] => Object.entries(were).map(([id, a]) => {
  const put = l.photos, its = [...a.photos.filter((p) => (put[p] ?? id) === id), ...Object.keys(put).filter((p) => put[p] === id && !a.photos.includes(p))], here = (keys: string[]) => new Set(keys.flatMap((p) => photoOf(p, photos) ?? []));
  const use = l.rooms[id]?.is ?? a.is;
  return { id, a, kinds: [...new Set([a.is[0] ?? 'other', use[0] ?? 'other'])], asked: isSided(a.is) && isSided(use), photos: its, now: here(its), seen: here(a.photos) };
});
const isLike = (o: Then, r: Now): boolean => o.kinds.some((q) => isOne(r.is, q)), alikeOf = (o: Then, q: Then): boolean => o.kinds.some((x) => q.kinds.some((y) => alike(x, y)));
/** Each room of now that has photos of one of then: of its kind before one that is not, then the one with the most, then the one they fill more, then the order. One that is asked a side is one that was. Counted as they were read and as a
 *  person left them, for the next reading may make the same mistake or none; for a room of another kind only as they were read: a photo a person took out of the living room says nothing of the living room. */
const byPhotos = <R extends Now>(old: Then[], rooms: readonly R[], photos: PhotoNow[]) => old.flatMap((o, i) => rooms.map((r, j) => {
  const like = isLike(o, r), its = (of: Iterable<PhotoNow>) => [...of].filter((p) => p.in === r.id).length;
  return { o, r, i, j, like, n: its(o.seen) + (like ? its(o.now) : 0), all: its(photos) };
})).filter((p) => p.n > 0 && (!p.o.asked || isSided(p.r.is))).sort((p, q) => Number(q.like) - Number(p.like) || q.n - p.n || p.all - q.all || p.i - q.i || p.j - q.j);

/** Which room of now each room of then is: by its photos, one to one; into an open space that two of them are now; and one without photos by its kind. */
export const heirs = (were: Record<string, Anchor>, rooms: readonly Now[], photos: PhotoNow[]): Map<string, string> => heirsOf(thenOf(were, photos), rooms, photos, new Set());
/** The same of rooms a person said something of. `added`: those they added. */
function heirsOf(old: Then[], rooms: readonly Now[], photos: PhotoNow[], added: ReadonlySet<string>): Map<string, string> {
  const to = new Map<string, string>(), taken = new Set<string>(), pairs = byPhotos(old, rooms, photos);
  const give = (o: { id: string }, r: { id: string }) => { to.set(o.id, r.id); taken.add(r.id); };
  for (const p of pairs) if (!to.has(p.o.id) && !taken.has(p.r.id)) give(p.o, p.r);
  for (const o of old) {
    if (to.has(o.id) || !(o.now.size + o.seen.size) || o.kinds.includes('bedroom') || added.has(o.id)) continue;       // one a person made of a photo of the open space stays one
    const open = pairs.find((p) => p.o === o && p.like);
    if (open) to.set(o.id, open.r.id);
  }
  // `lost`: it had photos, of which the home has none: another flat's, taken out of the ad, or an ad put up anew.
  const lost = (o: Then) => o.a.photos.length > 0 && o.photos.length > 0 && !o.now.size, last = (o: Then) => (added.has(o.id) ? 2 : lost(o) ? 1 : 0);
  for (const o of [...old].sort((p, q) => last(p) - last(q))) {
    if (to.has(o.id) || (o.now.size && o.a.photos.length)) continue;       // its photos are here, in no room of its own
    const all = rooms.filter((r) => isLike(o, r)), free = all.filter((r) => !taken.has(r.id)), others = old.filter((q) => q !== o && alikeOf(q, o)), found = others.every((q) => to.has(q.id)), named = free.find((r) => r.name === o.a.name);
    // A lost one only where nothing else can be meant: it is the only one of its kind; or each of the others is found, and the one that is left has its name or no photos.
    // One a person added, where the reading had none: once each of the others is found, so that it takes nobody's place.
    const one = lost(o) ? ((all.length === 1 && !others.length) || (found && free.length === 1 && (named || !photos.some((p) => p.in === free[0]!.id))) ? free[0] : undefined) : added.has(o.id) && !found ? undefined : named ?? free[0];
    if (one) give(o, one);
  }
  return to;
}

/** Of the kinds one of the five goes to, the first that the home has. */
const goesTo = (room: Room, rooms: readonly Now[]): readonly Kind[] => GOES[room].find((kinds) => rooms.some((r) => r.is.some((k) => kinds.includes(k)))) ?? [];
/** The first room of them. */
const settles = (room: Room, rooms: Plain[]): Plain | undefined => { const kinds = goesTo(room, rooms); return rooms.find((r) => r.is.some((k) => kinds.includes(k))); };

/** What is known of the side of a room when one said of its kind looks for the room it is meant of: as a person set it (surer than any photo), else as its photos were read. */
interface Knows { on: (r: Plain) => number[]; sure: (r: Plain) => number; open: (r: Plain) => boolean }
const knows = (sides: Side[], looked: Map<string, Looked>, set: (id: string) => Word['side'] | null = () => null): Knows => {
  const on = (r: Plain) => (set(r.id)?.on ?? looked.get(r.id)?.sides ?? []).map((q) => sideOf(q, sides));
  return { on, sure: (r) => (set(r.id) ? 101 : looked.get(r.id)?.note?.sure ?? 0), open: (r) => !set(r.id) && !on(r).length };
};
/** Each side said of "bedroom" to a bedroom of its own, while there are enough: the one that is on it, the surest; else one of which nothing is known; else the least sure. */
function spread(keys: string[], bedrooms: Plain[], sides: Side[], { on, sure, open }: Knows): Map<string, string[]> {
  const out = new Map<string, string[]>(), left = [...bedrooms], rest: string[] = [];
  const give = (key: string, r: Plain) => { out.set(r.id, [...(out.get(r.id) ?? []), key]); left.splice(left.indexOf(r), 1); };
  for (const key of keys) {
    const its = left.filter((r) => on(r).includes(sideOf(key, sides))).sort((a, b) => sure(b) - sure(a))[0];
    if (its) give(key, its); else rest.push(key);
  }
  for (const key of rest) {
    const r = left.find(open) ?? [...left].sort((a, b) => sure(a) - sure(b))[0];
    if (r) give(key, r); else out.set(bedrooms[0]!.id, [...(out.get(bedrooms[0]!.id) ?? []), key]);
  }
  return out;
}

/** Where what was said on a home nobody had read goes once somebody has: which room each of the five is, and each that a person added there. By the photos they put in it; else by its kind, each to one of its own while there are
 *  enough: the one that is on a side they said (the surest), else one that is open, else the least sure; where no side was said, the first. An added one for which none is left stands by itself. `beds`: several sides of "bedroom", each on its own. */
function settled(l: Layer, old: Then[], added: ReadonlySet<string>, b: Base, sides: Side[], its: Knows): { to: Map<string, string>; beds: Map<string, string[]> } {
  const to = new Map<string, string>(), taken = new Set<string>(), own = new Set<string>(), said = (o: Then) => (l.rooms[o.id]?.side?.on ?? []).map((q) => sideOf(q, sides)), { on, sure, open } = its;
  const give = (o: Then, r: Plain) => { to.set(o.id, r.id); taken.add(r.id); if (added.has(o.id)) own.add(r.id); };
  for (const p of byPhotos(old, b.rooms, b.photos)) {
    if (!to.has(p.o.id) && !taken.has(p.r.id) && (added.has(p.o.id) || p.r.is.some((k) => GOES[p.o.id as Room].flat().includes(k)))) give(p.o, p.r);
  }
  const best = (of: Plain[], o: Then, rest = of): Plain | undefined => {
    const sayd = said(o), by = (some: Plain[]) => [...some].sort((x, y) => sure(x) - sure(y));
    return sayd.length ? by(of).filter((r) => on(r).some((n) => sayd.includes(n))).at(-1) ?? rest.find(open) ?? by(rest)[0] : rest[0];
  };
  // What has a side chooses first; and a garden before a terrace, for it has fewer to choose from.
  const wait = old.filter((o) => !to.has(o.id)).sort((x, y) => Number(y.id === 'garden') - Number(x.id === 'garden')), beds = new Map<string, string[]>();
  for (const o of [true, false].flatMap((has) => [false, true].flatMap((of) => wait.filter((q) => said(q).length > 0 === has && added.has(q.id) === of)))) {
    if (added.has(o.id)) {
      if (o.now.size) continue;                     // its photos are here, in no room of its own
      const free = b.rooms.filter((r) => !taken.has(r.id) && isLike(o, r)), left = wait.filter((q) => !added.has(q.id) && !to.has(q.id) && !l.rooms[q.id]?.out && alikeOf(q, o)).length;
      const r = free.length > left ? best(free, o, free.slice(left)) : undefined;       // the first is left for the one there was
      if (r) give(o, r);
      continue;
    }
    const kinds = goesTo(o.id as Room, b.rooms.filter((r) => !own.has(r.id))), all = b.rooms.filter((r) => !own.has(r.id) && r.is.some((k) => kinds.includes(k))), free = all.filter((r) => !taken.has(r.id)), of = free.length ? free : all;
    if (o.id === 'bedroom' && said(o).length > 1 && of.length) {
      for (const [now, keys] of spread(l.rooms.bedroom!.side!.on, of, sides, its)) { beds.set(now, keys); taken.add(now); }
      to.set(o.id, [...beds.keys()][0]!);
    } else { const r = best(of, o); if (r) give(o, r); }
  }
  return { to, beds };
}

// ---------------------------------------------------------------- what the photos say of the sides

/** `own`: the photos the room had in the reading its sides were read by; null: of one of the five, nobody knew them. */
interface Looked { sides: string[]; left: Left | null; note: Note | null; before: boolean; own: string[] | null }
/** What was read of the sides, by the rooms of now. */
function lookedOf(k: Known, b: Base): Map<string, Looked> {
  const r = k.read, out = new Map<string, Looked>();
  if (!r) return out;
  const put = (id: string, its: Looked) => {
    const had = out.get(id);
    out.set(id, had ? { sides: [...new Set([...had.sides, ...its.sides])], left: had.sides.length || its.sides.length ? null : had.left ?? its.left, note: had.sides.length || !its.sides.length ? had.note ?? its.note : its.note, before: had.before || its.before, own: had.own && its.own && [...had.own, ...its.own] } : its);
  };
  const to = r.of === null ? null : k.reading?.at === r.of ? new Map(b.rooms.map((q) => [q.id, q.id])) : heirs(r.were, b.rooms, b.photos);
  for (const id of new Set([...Object.keys(r.rooms), ...Object.keys(r.left)])) {
    const its: Looked = { sides: r.rooms[id] ?? [], left: r.left[id] ?? null, note: r.notes[id] ?? null, before: r.kept.includes(id), own: r.of === null ? null : r.were[id]?.photos ?? [] };
    if (to) { const now = to.get(id); if (now) put(now, its); continue; }
    if (!b.read) { put(id, its); continue; }
    if (id === 'terrace' && r.rooms.garden && settles('garden', b.rooms) === settles('terrace', b.rooms)) continue;
    // One of the five of before, by its kind: of several rooms like it, the one whose photos it was seen in.
    const first = settles(id as Room, b.rooms), kinds = first && GOES[id as Room].find((g) => first.is.some((q) => g.includes(q))), named = (q: Plain) => (its.note?.photos ?? []).filter(([, key]) => photoOf(key, b.photos)?.in === q.id).length;
    const like = kinds ? b.rooms.filter((q) => q.is.some((x) => kinds.includes(x))).sort((x, y) => named(y) - named(x)) : [], one = like[0];
    if (id === 'bedroom' && like.length && its.sides.length > 1) for (const [now, sides] of spread(its.sides, like, k.sides, knows(k.sides, new Map()))) put(now, { ...its, sides, note: its.note && { ...its.note, sides } });
    else if (one) put(one.id, its);
  }
  return out;
}

/** Where an earlier look (`was`) had the rooms of a reading, by their ids now, each with the note of then: for those the last look leaves open. Not where a photo of its own that it named is known by now to be of another room, or any
 *  of another home; one of the room beside it, through whose window it was seen, shows it still. */
export function lookedBefore(was: SidesRead, reading: HomeReading, sides: Side[]): Map<string, { sides: string[]; note: Note }> {
  const k: Known = { home: '', house: false, top: null, shown: 0, sides, reading, state: 'yes', newer: false, ads: [], read: was, rows: [], map: {} }, b = baseOf(k), out = new Map<string, { sides: string[]; note: Note }>();
  for (const [id, its] of lookedOf(k, b)) {
    const where = (keys: string[]) => keys.flatMap((key) => photoOf(key, b.photos)?.in ?? []), all = (its.note?.photos ?? []).map(([, key]) => key), own = where(all.filter((key) => !its.own || its.own.includes(key)));
    if (!its.note || !its.sides.length || where(all).includes('elsewhere') || (own.some((at) => b.rooms.some((r) => r.id === at)) && !own.includes(id))) continue;
    out.set(id, { sides: its.sides, note: { ...its.note, photos: its.note.photos.map(([n, key]) => [n, photoOf(key, b.photos)?.print ?? key]) } });
  }
  return out;
}
/** The rooms of a reading that are asked a side, each as it is found again in the next. */
export const anchorsOf = (r: Pick<HomeReading, 'rooms' | 'photos'>): Record<string, Anchor> =>
  Object.fromEntries(r.rooms.filter((q) => isSided(q.is)).map((q) => [q.id, { is: q.is, name: q.name, photos: r.photos.filter((p) => p.in === q.id).map((p) => p.print) }]));

/** A note with its photos, and the numbers in its sentence, as they are numbered now. */
export function noteNow(n: Note, photos: PhotoNow[]): Note {
  const now = new Map(n.photos.flatMap(([was, key]) => { const p = photoOf(key, photos); return p ? [[was, p.n] as const] : []; }));
  const why = n.why.replace(/\b(photos?) (\d+(?:(?:, | and |, and | to | or )\d+)*)/gi, (_, word: string, list: string) => {
    const all = list.split(/, and |, | and | or /).flatMap((q) => { const [a, z] = q.split(' to ').map(Number) as [number, number?]; return z === undefined ? [a] : Array.from({ length: Math.max(0, Math.min(60, z - a + 1)) }, (_v, i) => a + i); });
    const its = [...new Set(all.flatMap((q) => now.get(q) ?? []))], many = its.length > 1;
    const said = !its.length ? (all.length > 1 ? 'photos of before' : 'a photo of before') : `${many ? 'photos' : 'photo'} ${many ? `${its.slice(0, -1).join(', ')} and ${its.at(-1)}` : its[0]}`;
    return /^P/.test(word) ? said[0]!.toUpperCase() + said.slice(1) : said;
  });
  return { ...n, photos: n.photos.flatMap(([was, key]) => (now.has(was) ? [[now.get(was)!, key] as [number, string]] : [])), why };
}

// ---------------------------------------------------------------- what people said, laid over it

/** `at`: when each of the others was said. `by`: the row that says its side. */
interface Laid { side: NonNullable<Word['side']> | null; by: string | null; name: string | null; is: Kind[] | null; into: string | null; out: boolean; denied: boolean; at: Record<Told, number> }
/** A word on the room it stands on: whose row says it, in which of its layers, of which room there. `on`: the sides it says of this one; null: its name and its use. */
interface Stood { row: string; layer: number; id: string; now: string; on: string[] | null }
interface Over { rooms: Plain[]; words: Map<string, Laid>; moved: Map<number, string>; when: Map<number, number>; added: Set<string>; stood: Stood[]; lost: Set<string> }
/** A room of then that no room of now is, on its own: a name of its own, made from where it was said, so it is the same each time. */
function ownId(of: string, id: string): string {
  if (/^h/.test(id)) return id;
  let h = 0x811c9dc5;
  for (const c of `${of} ${id}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return `h${h.toString(16).padStart(8, '0')}`;
}
/** A side that was said: on these, or that nobody can tell. An empty one takes back what was said before. */
const says = (s: Word['side'] | null): boolean => !!s && (s.on.length > 0 || !!s.end);

/** Of each room what was said of it last, whichever row or reading it was said on. */
function laidOver(k: Known, b: Base, looked: Map<string, Looked>): Over {
  const rooms = [...b.rooms], words = new Map<string, Laid>(), moved = new Map<number, string>(), anew = new Set<string>(), stood: Stood[] = [], lost = new Set<string>(), when = new Map<number, number>(), building = buildingOf(k.rows);
  const word = (id: string): Laid => { let w = words.get(id); if (!w) words.set(id, w = { side: null, by: null, name: null, is: null, into: null, out: false, denied: false, at: { name: 0, is: 0, into: 0, out: 0 } }); return w; };
  const side = (id: string, s: NonNullable<Word['side']>, by: string, with_: Set<string>) => {
    const w = word(id);
    if (w.side && with_.has(id)) { const on = [...new Set([...w.side.on, ...s.on])]; w.side = { ...(s.at > w.side.at ? s : w.side), on, end: on.length ? undefined : w.side.end ?? s.end }; }
    else if (!w.side || s.at >= w.side.at) { w.side = s; w.by = by; }
    with_.add(id);
  };
  // What was said of the five, on a home that is read now, last: it goes to rooms of which nothing was said by themselves.
  const all = k.rows.flatMap((row) => layersOf(row).map((l, layer) => ({ row, l, layer, ofFive: l.of === '' && b.read })));
  for (const { row, l, layer, ofFive } of [...all.filter((q) => !q.ofFive), ...all.filter((q) => q.ofFive)]) {
    const added = new Set(Object.entries(l.rooms).flatMap(([id, w]) => (w.added ? [id] : [])));
    // A room they made and took back again is none.
    const old = thenOf(Object.fromEntries(Object.entries(l.were).filter(([id]) => !id.startsWith('h') || l.rooms[id])), b.photos, l), then = new Map(old.map((o) => [o.id, o]));
    // Set by itself on the home beside this one, or since: a side said of its kind alone is of another one, if there is one.
    const last = Math.max(0, ...Object.values(l.rooms).map((w) => w.side?.at ?? 0)), set = (id: string) => { const w = words.get(id); return w && says(w.side) && (w.by !== row.id || w.side!.at > last) ? w.side : null; };
    const here = l.of === b.of, five = ofFive ? settled(l, old, added, b, k.sides, knows(k.sides, looked, set)) : null, with_ = new Set<string>();
    const to = here ? new Map(rooms.map((r) => [r.id, r.id])) : five ? five.to : b.read ? heirsOf(old, b.rooms, b.photos, added) : new Map<string, string>();
    if (!here && !b.read) for (const { id, a } of old) { const r = !added.has(id) && (l.rooms[id]?.is ?? a.is).map(countsAs).find((c) => c && b.rooms.some((q) => q.id === c)); if (r) to.set(id, r); }
    for (const [id, w] of Object.entries(l.rooms)) {
      const o = then.get(id), a = o?.a ?? { is: w.is ?? ['other' as Kind], name: w.name ?? NAMES.other }, its = [...(o?.now ?? [])];
      let now = to.get(id);
      if (!now) {
        // Of a room of a reading that no photo of the home shows any more, nothing is known. One they made stands, and one of the five: of those a photo is an address, and the reading may have it from another ad.
        const said = w.added || w.side?.on.length || w.name || w.is || its.some((p) => !o!.seen.has(p)), gone = b.read && l.of && !w.added && o?.photos.length && !its.length;
        if (said && gone && !w.out) lost.add(w.name ?? a.name);
        if (!said || gone) continue;
        now = ownId(l.of, id); to.set(id, now);
        if (!rooms.some((r) => r.id === now)) rooms.push(plain(now, w.is ?? a.is, w.name ?? a.name, 'hand'));
        if (w.added) anew.add(now);
        if (!here) for (const p of its) if (!when.has(p.n)) moved.set(p.n, now);
      }
      const say = word(now), s = w.side, note = (at: string, on: string[] | null) => stood.push({ row: row.id, layer, id, now: at, on });
      const newer = (what: Told): boolean => { const at = w.at?.[what] ?? row.at; return at >= say.at[what] && ((say.at[what] = at), true); };
      // Said on another building's walls, it says nothing of these. Where the garden and the terrace of before come to one room, the garden's stands.
      if (s && (s.walls === undefined ? row.building : s.walls) === building && !(five && id === 'terrace' && l.rooms.garden?.side?.on.length && to.get('garden') === now)) {
        for (const [at, on] of id === 'bedroom' && five?.beds.size ? five.beds : [[now, s.on] as const]) { side(at, { ...s, on }, row.id, with_); note(at, on); }
      }
      // Of a kitchen that is a part of an open space now, "no such room" and "a laundry" are not said of the whole, nor its name, which the living room's is; and "no garden" is not said of the terrace.
      const whole = rooms.find((r) => r.id === now)!.is, part = !here && [...to].some(([q, at]) => q !== id && at === now && !l.rooms[q]?.out), name = w.name && (!part || alike(whole[0] ?? 'other', a.is[0] ?? 'other')) ? w.name : null, is = part ? null : w.is;
      if (name || is) note(now, null);
      if (name && newer('name')) say.name = name;
      if (is) { if (newer('is')) say.is = is; }
      else if (w.added && !say.at.is && !isOne(whole, a.is[0] ?? 'other')) say.is = a.is;       // the use it was added with, whatever its photos are read as
      if (w.out && (part || (five && !added.has(id) && !isOne(whole, id as Kind)))) continue;
      // Said when nobody had seen it in a photo, it takes nothing away that photos show now: it is told.
      if (w.out !== undefined && newer('out')) { say.denied = w.out && !here && b.photos.some((p) => p.in === now) && ![...its, ...(o?.seen ?? [])].some((p) => p.in === now); say.out = w.out && !say.denied; }
    }
    for (const [id, w] of Object.entries(l.rooms)) {
      const now = to.get(id), into = w.into && to.get(w.into), at = w.at?.into ?? row.at;
      if (now && into && into !== now && at >= word(now).at.into) { word(now).into = into; word(now).at.into = at; }
    }
    for (const [key, where] of Object.entries(l.photos)) {
      const p = photoOf(key, b.photos), now = (OTHERS as readonly string[]).includes(where) ? where : to.get(where), at = l.at?.[key] ?? row.at;
      if (!p || !now || at < (when.get(p.n) ?? 0)) continue;
      // Put in "Bedroom" when nobody had read the home: it stays in the bedroom it is read in.
      const kinds = five && (ROOMS as string[]).includes(where) ? goesTo(where as Room, b.rooms) : [];
      moved.set(p.n, b.rooms.some((r) => r.id === p.in && r.is.some((q) => kinds.includes(q))) ? p.in : now); when.set(p.n, at);
    }
  }
  // Said to be none, and since then put on a side, named or given a use: there is one after all.
  for (const w of words.values()) if (Math.max(says(w.side) ? w.side!.at : 0, w.at.name, w.at.is, w.at.into) > w.at.out) w.out = w.denied = false;
  return { rooms, words, moved, when, added: anew, stood, lost };
}

// ---------------------------------------------------------------- all of it together

/** A home's rooms with all that was said of them: what stands, and what a touch is written over, are both made of it. `root`: the room one is a part of. */
interface Work extends Over { base: Base; looked: Map<string, Looked>; root: (id: string) => string }
function workOf(k: Known): Work {
  const base = baseOf(k), looked = lookedOf(k, base), over = laidOver(k, base, looked), ids = new Set(over.rooms.map((r) => r.id));
  const root = (id: string): string => {
    for (let at = id, i = 0; i <= ids.size; i++) { const next = over.words.get(at)?.into; if (!next || next === at || !ids.has(next)) return at; at = next; }
    return id;                         // joined in a ring: each stands by itself
  };
  return { ...over, base, looked, root };
}

/** The rooms of a home as they stand, and its photos in them. */
export const standing = (k: Known): Standing => stand(k, workOf(k));
function stand(k: Known, { base: b, looked, rooms, words, moved, lost, root }: Work): Standing {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const photos = b.photos.map((p): PhotoNow => {
    const at = moved.get(p.n) ?? p.in, r = byId.has(at) ? root(at) : at;
    return { ...p, in: words.get(r)?.out ? 'unclear' : r };
  });
  const lived = b.rooms.filter((r) => r.floor !== null && r.is.some((q) => LIVED.includes(q))).map((r) => Math.max(0, r.floor!)), low = lived.length ? Math.min(...lived) : null, most = k.top ?? 200;
  const levelOf = (is: Kind[], floor: number | null): number => {
    if (is[0] === 'garden') return 0;
    if (k.house) return Math.max(0, Math.min(most, floor ?? (is.includes('bedroom') && !is.includes('living') ? 1 : 0)));
    return Math.min(most, k.shown + (floor === null || low === null ? 0 : Math.max(0, floor - low)));
  };
  const behind = settles('garden', b.rooms), made = new Set<string>(), order = new Map(rooms.map((r, i) => [r.id, i]));
  const out = rooms.filter((r) => root(r.id) === r.id && !words.get(r.id)?.out).map((r): RoomNow => {
    const all = [r, ...rooms.filter((q) => q.id !== r.id && root(q.id) === r.id)], w = words.get(r.id), kinds = (q: Plain) => words.get(q.id)?.is ?? q.is;
    const is = all.length > 1 && !w?.is ? [...new Set(all.flatMap(kinds))].sort((a, z) => rankOf([a]) - rankOf([z])) : kinds(r);
    // A room that a person made, joined or gave another use has the name of its use, until they give it one (below); and so has one that only their word makes, where another has its name.
    if (!w?.name && (w?.is || r.name === '' || (r.from === 'hand' && rooms.some((q) => q.id !== r.id && q.name.toLowerCase() === r.name.toLowerCase())) || (all.length > 1 && is.includes('living') && is.includes('kitchen')))) made.add(r.id);
    const level = levelOf(is, r.floor), can = k.house ? k.sides.map((_, n) => n) : sidesOn(k.sides, level, false), sided = isSided(is);
    const free = (keys: string[]) => [...new Set(keys.map((q) => sideOf(q, k.sides)).filter((n) => can.includes(n)))].sort((x, y) => x - y);
    // Of rooms that are one: every side a person put any of them on, else that nobody can tell; else what was read of them together.
    const says = all.flatMap((q) => words.get(q.id)?.side ?? []).sort((x, y) => x.at - y.at), on = [...new Set(says.flatMap((s) => s.on))], last = says.at(-1);
    const end = on.length ? null : says.filter((s) => s.end).at(-1)?.end ?? null, hand = sided && (on.length > 0 || end !== null);
    const seen = all.flatMap((q) => looked.get(q.id) ?? []), note = (seen.find((s) => s.sides.length && s.note) ?? seen.find((s) => s.note))?.note ?? null;
    const its = free(seen.flatMap((s) => s.sides)), suggested = free(note?.sides.length ? note.sides : seen.flatMap((s) => s.sides));
    // Where a house has its garden the map knows, unless its photos show it elsewhere, sure or not.
    const map = all.some((q) => q === behind) ? free(k.map.garden ?? []).filter((n) => !suggested.length || suggested.includes(n)) : [];
    const left = hand || its.length ? null : seen.find((s) => s.left)?.left ?? null, guess = sided && !hand && !its.length && !map.length && suggested.length > 0 && (left === 'unsure' || left === 'differs');
    const sides = !sided ? [] : hand ? free(on) : its.length ? its : guess ? suggested : map;
    return {
      id: r.id, is, name: w?.name ?? r.name, floor: r.floor, m2: r.m2 ?? all.find((q) => q.m2 !== null)?.m2 ?? null, from: r.from, seen: r.seen, says: r.says ?? all.find((q) => q.says)?.says ?? null, light: r.light,
      photos: photos.filter((p) => p.in === r.id).sort((x, y) => Number(y.window && y.sees !== null) - Number(x.window && x.sees !== null) || x.n - y.n).map((p) => p.n),
      level, can, sides, guess, by: end && sided ? 'hand' : !sides.length ? null : hand ? 'hand' : its.length || guess ? 'photos' : 'map', who: hand ? last!.who : null, at: hand ? last!.at : 0, end: sided ? end : null,
      closed: sided ? [...new Set(on.map((q) => sideOf(q, k.sides)).filter((n) => n >= 0 && !can.includes(n)))] : [], suggested,
      ad: [...new Set((note?.says ?? []).flatMap((d) => can.map((n) => ({ n, by: turned(k.sides[n]!.az, d) })).filter((q) => q.by <= 45).sort((x, y) => x.by - y.by).slice(0, 1).map((q) => q.n)))],
      denied: w?.denied ?? false, before: !hand && its.length > 0 && seen.some((s) => s.before && s.sides.length), left, note: note && noteNow(note, photos),
    };
  });
  out.sort((x, y) => rankOf(x.is) - rankOf(y.is) || order.get(x.id)! - order.get(y.id)!);
  for (const r of out) if (made.has(r.id)) { r.name = ''; r.name = freeName(r.is, out); }
  return { of: b.of, read: k.state, shows: k.reading?.shows ?? null, newer: k.newer, all: k.reading?.all ?? k.ads.length, rooms: out, photos, lost: [...lost], doubts: k.reading?.unsure ?? [] };
}
/** The name of a use, with the first number that is free where another room has it: "Bedroom 3", "Terrace 2". */
function freeName(is: readonly Kind[], rooms: ReadonlyArray<{ name: string }>): string {
  const name = nameOf(is), has = (q: string) => rooms.some((r) => r.name.toLowerCase() === q.toLowerCase());
  if (!has(name) && !has(`${name} 1`)) return name;
  for (let n = 2; ; n++) if (!has(`${name} ${n}`)) return `${name} ${n}`;
}

/** The five fixed rooms as they stand by a person's hand, for the code of before: the sides any room of the kind was put on, or that there is none. */
export function fiveOf(k: Known): Five {
  const w = workOf(k), its = new Map(stand(k, w).rooms.map((r) => [r.id, r.is])), out: Five = {};
  for (const room of ROOMS) {
    // Each with the use of the room it is one with. "None" only where every room of the kind is taken out, or nobody can tell of any.
    const said = w.rooms.filter((r) => (its.get(w.root(r.id)) ?? w.words.get(r.id)?.is ?? r.is).some((q) => countsAs(q) === room)).map((r) => w.words.get(r.id)), on = [...new Set(said.flatMap((q) => (!q || q.out ? [] : q.side?.on ?? [])))];
    if (on.length) out[room] = on; else if (said.length && said.every((q) => q && (q.out || q.denied || q.side?.end))) out[room] = [];
  }
  return out;
}

// ---------------------------------------------------------------- a touch

/** What a touch was not kept for: its room is not to be found any more ('gone'), or somebody else has said another thing of it since ('other'),
 *  or anybody did after it was said, while it waited on its phone ('later'; `at`: when that came). */
export interface Again { why: 'gone' | 'other' | 'later'; room: string | null; at?: number }
/** What a touch makes of what was said: the layers to keep, and what it was. `same`: it changes nothing of that room. `no`: it cannot be, and why, in words. */
export type Made = { layers: Layer[]; did: Did } | { same: string | null } | { no: string } | { again: Again };
const OWN_ID = /^h[a-z0-9]{8}$/;
const MOST_ROOMS = 40;

export function touchedRooms(k: Known, t: RoomTouch, who: string, at: number, seen: Seen | null = null): Made {
  const w = workOf(k), now = stand(k, w), b = w.base, own = k.rows.find((r) => r.id === k.home), layers: Layer[] = own ? structuredClone(layersOf(own)) : [];
  if (layers.at(-1)?.of !== b.of) layers.push({ of: b.of, were: {}, rooms: {}, photos: {} });
  const layer = layers.at(-1)!, keyOfPhoto = (p: PhotoNow) => p.print ?? p.url;
  // Joined to a home of which somebody pointed out another building, a side said now is on its walls, and this home's own row stays of its own.
  const building = buildingOf(k.rows), said = { at, who, ...((own?.building ?? null) === building ? {} : { walls: building }) };
  for (const r of b.rooms) if (isSided(r.is)) layer.were[r.id] ??= { is: r.is, name: r.name, photos: b.photos.filter((p) => p.in === r.id).map(keyOfPhoto) };
  /** What is said of a room, to be written on. One this reading does not have, or that is asked no side, is told as it stands. */
  const word = (id: string): Word => {
    const r = w.rooms.find((q) => q.id === id)!;
    layer.were[id] ??= { is: r.is, name: r.name || nameOf(r.is), photos: now.photos.filter((p) => (w.moved.get(p.n) ?? p.in) === id).map(keyOfPhoto) };
    return layer.rooms[id] ??= w.added.has(id) ? { added: true } : {};
  };
  const tell = <T extends Told>(id: string, what: T, to: Word[T]) => { const q = word(id); q[what] = to; (q.at ??= {})[what] = at; };
  /** Takes from a word of an earlier reading what it says of the room it stands on (Stood `on`); of two sides said of "bedroom", that room's alone. */
  const without = (its: Word, q: Stood, what: 'side' | 'name' | 'is') => {
    const left = what === 'side' && its.side ? its.side.on.filter((s) => !q.on!.includes(s)) : [];
    if (left.length) its.side = { ...its.side!, on: left }; else delete its[what];
  };
  const before = w.stood.filter((q) => b.read && q.row === k.home && q.layer < layers.length - 1 && b.rooms.some((r) => r.id === q.now));
  /** What was said of a room on an earlier reading is over once the same is said of it now: it must not come up again on another room when its photos fall apart. Undo has the layers whole. */
  const over = (id: string, what: 'side' | 'name' | 'is') => { for (const q of before) if (w.root(q.now) === id && (what === 'side') === (q.on !== null)) without(layers[q.layer]!.rooms[q.id]!, q, what); };
  /** What was said of the five, before anybody had read the home, is from the first touch on said of the rooms it stands on, by whom and when it was: else each reading would settle it anew, by the order it names them in. */
  const settle = () => {
    for (const q of before) {
      const its = layers[q.layer]!.of === '' && (ROOMS as string[]).includes(q.id) ? layers[q.layer]!.rooms[q.id] : undefined, now = w.words.get(q.now)!;
      if (its?.side && q.on && now.side?.at === its.side.at) { word(q.now).side = structuredClone(now.side); without(its, q, 'side'); }
      if (!its || q.on) continue;
      if (its.name && now.at.name === its.at?.name) { const mine = word(q.now); mine.name = its.name; (mine.at ??= {}).name = now.at.name; without(its, q, 'name'); }
      if (its.is && now.at.is === its.at?.is) { const mine = word(q.now); mine.is = its.is; (mine.at ??= {}).is = now.at.is; without(its, q, 'is'); }
    }
  };
  /** The room a touch means: by its id on the page of this very reading; else the one with its photos, else the only one of its kind. */
  const find = (id: string, was: Anchor | null | undefined): RoomNow | null => {
    const its = !seen || seen.of === b.of || w.added.has(id) ? now.rooms.find((r) => r.id === w.root(id)) : undefined;
    if (its || !was || (seen && seen.of === b.of)) return its ?? null;
    const here = new Set(was.photos.flatMap((q) => photoOf(q, now.photos) ?? [])), like = now.rooms.filter((r) => isOne(r.is, was.is[0] ?? 'other'));
    const has = now.rooms.map((r) => ({ r, n: [...here].filter((p) => p.in === r.id).length })).filter((q) => q.n > 0).sort((x, y) => Number(like.includes(y.r)) - Number(like.includes(x.r)) || y.n - x.n)[0];
    return has?.r ?? (like.length === 1 ? like[0]! : null);
  };
  const past = (last: number, room: string | null): { again: Again } | null => (saidSince(k.rows, seen, last) ? { again: { why: 'later', room, at: last } } : null);
  const lower = (s: string) => s.slice(0, 1).toLowerCase() + s.slice(1), done = (words: string, room: string | null): Made => { settle(); return { layers, did: { words, room, who } }; };
  const kinds = (is: readonly Kind[]) => is.length > 0 && is.length <= 6 && new Set(is).size === is.length && is.every((q) => (KINDS as readonly string[]).includes(q));
  const add = (is: Kind[], id: string): Made | string => {
    if (!kinds(is)) return { no: 'There is no such kind of room' };
    // One of the five that somebody took out of a home nobody has read is put back.
    const gone = b.read ? undefined : w.rooms.find((r) => r.from === 'before' && r.is[0] === is[0] && w.words.get(r.id)?.out);
    if (gone) { tell(gone.id, 'out', false); return gone.id; }
    if (!OWN_ID.test(id)) return { no: 'A new room needs a name of its own' };
    if (w.rooms.some((r) => r.id === id)) return id;
    if (now.rooms.length >= MOST_ROOMS) return { no: `A home has at most ${MOST_ROOMS} rooms here` };
    layer.were[id] = { is, name: '', photos: [] };
    layer.rooms[id] = { added: true };
    return id;
  };

  if (t.do === 'add') {
    if (w.rooms.some((r) => r.id === t.id && !w.words.get(r.id)?.out)) return { same: t.id };       // the same touch, sent twice
    const id = add(t.is, t.id);
    return typeof id !== 'string' ? id : done(lower(freeName(t.is, now.rooms)), id);
  }
  if (t.do === 'move') {
    const p = photoOf(t.photo, now.photos), fresh = /^new:(.+)$/.exec(t.to);
    if (!p) return { again: { why: 'gone', room: null } };
    let to: string | null;
    if (fresh) {
      const id = add([fresh[1] as Kind], t.id ?? '');
      if (typeof id !== 'string') return id;
      to = id;
    } else if ((OTHERS as readonly string[]).includes(t.to)) {
      if (t.to === 'unsorted') return { no: 'A photo cannot be put back among those nobody has sorted' };
      to = t.to;
    } else to = find(t.to, seen?.into)?.id ?? null;
    if (to === null) return { again: { why: 'gone', room: null } };
    if (p.in === to) return { same: (OTHERS as readonly string[]).includes(to) ? null : to };
    const old = past(w.when.get(p.n) ?? 0, (OTHERS as readonly string[]).includes(p.in) ? null : p.in);
    if (old) return old;
    if (!fresh && !(OTHERS as readonly string[]).includes(to)) word(to);
    layer.photos[keyOfPhoto(p)] = to; (layer.at ??= {})[keyOfPhoto(p)] = at;
    return done(`photo ${p.n}`, (OTHERS as readonly string[]).includes(to) ? null : to);
  }

  if (t.do === 'sides' && t.sides.length && !b.read && w.words.get(t.room)?.out) {
    const old = past(w.words.get(t.room)!.at.out, t.room);
    if (old) return old;
    // A side said of one of the five that somebody took out: there is one after all.
    tell(t.room, 'out', false);
    const mine: Row = { id: k.home, building: null, floor: null, five: {}, ...own, at, who, said: { at, ...(own && saysBuilding(own) ? { building: own.building } : {}), layers, five: {}, did: [] } };
    return touchedRooms({ ...k, rows: [...k.rows.filter((q) => q !== own), mine] }, t, who, at, seen);
  }
  const r = find(t.room, seen?.was);
  if (!r && t.do === 'out' && (!seen || seen.of === b.of) && w.words.get(t.room)?.out) return { same: null };       // the same touch, sent twice
  if (!r) return { again: { why: 'gone', room: null } };
  /** Somebody else has said since the page was drawn where this room is. */
  const since = !!seen && r.by === 'hand' && r.who !== who && r.at > seen.at;
  /** What was said of the very thing this touch is about, of any room that is one with it, came last at; that there is none is held to all that was said of it. */
  const parts = w.rooms.filter((q) => w.root(q.id) === r.id).flatMap((q) => w.words.get(q.id) ?? []), cameOf = { sides: 'side', end: 'side', name: 'name', is: 'is', join: 'into', out: null }[t.do] as 'side' | Told | null;
  const old = past(Math.max(0, ...parts.flatMap((q) => (cameOf === null ? [q.side?.at ?? 0, ...Object.values(q.at)] : cameOf === 'side' ? q.side?.at ?? 0 : q.at[cameOf]))), r.id);
  switch (t.do) {
    case 'sides': case 'end': {
      if (!isSided(r.is)) return { no: 'A room like this is asked no side' };
      const on = t.do === 'end' ? [] : [...new Set(t.sides.map((q) => sideOf(q, k.sides)))].sort((x, y) => x - y), end = t.do === 'end' ? t.end : null;
      if (on.some((n) => n < 0)) return { no: 'Its building has no such side' };
      if (on.some((n) => !r.can.includes(n))) return { no: 'That side is built against on the floor of this room' };
      const same = r.by === 'hand' ? r.end === end && !r.closed.length && JSON.stringify(r.sides) === JSON.stringify(on) : !on.length && !end && !r.closed.length;
      // What stands by a word on another reading, or on "bedroom" alone, is said of this very room now.
      if (same && (r.by !== 'hand' || layer.rooms[r.id]?.side)) return { same: r.id };
      if (since && !same) return { again: { why: 'other', room: r.id } };
      if (old && !same) return old;
      over(r.id, 'side');
      // Whole, of every room that is one with it: what was said of a part goes.
      for (const q of w.rooms) if (q.id !== r.id && w.root(q.id) === r.id && w.words.get(q.id)?.side) word(q.id).side = { on: [], ...said };
      word(r.id).side = { on: on.map((n) => keyOf(k.sides[n]!)), ...(end ? { end } : {}), ...said };
      return done(lower(r.name), r.id);
    }
    case 'name': {
      const name = t.name.replace(/\s+/g, ' ').trim();
      if (!name || name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(name)) return { no: 'A name has 1 to 60 letters' };
      if (name === r.name) return { same: r.id };
      if (old) return old;
      over(r.id, 'name'); tell(r.id, 'name', name);
      return done('a name', r.id);
    }
    case 'is': {
      if (!kinds(t.is)) return { no: 'There is no such kind of room' };
      if (JSON.stringify([...t.is].sort()) === JSON.stringify([...r.is].sort())) return { same: r.id };
      if (old) return old;
      over(r.id, 'is'); tell(r.id, 'is', [...t.is].sort((x, y) => rankOf([x]) - rankOf([y])));
      return done(lower(r.name), r.id);
    }
    case 'join': {
      const into = find(t.into, seen?.into);
      if (!into) return { again: { why: 'gone', room: r.id } };
      if (into.id === r.id) return { same: r.id };
      if (old) return old;
      tell(r.id, 'into', into.id);
      word(into.id);
      return done(lower(r.name), into.id);
    }
    case 'out':
      if (since) return { again: { why: 'other', room: r.id } };
      if (old) return old;
      over(r.id, 'side'); tell(r.id, 'out', true);
      if (w.words.get(r.id)?.side) word(r.id).side = { on: [], ...said };        // should there be one after all, it is asked anew
      return done(lower(r.name), null);
  }
}

/** What a touch of before says, of one of the five fixed rooms, as a touch on the rooms there are; null: nothing. */
export function touchOfBefore(k: Known, t: { room: Room; side?: string; on?: boolean; none?: boolean; seen?: true }): RoomTouch | null {
  const w = workOf(k), now = stand(k, w), keys = (its: number[]) => its.map((n) => keyOf(k.sides[n]!));
  if (t.none !== undefined) {
    if (w.base.read) return null;                             // its photos are read now: that there is none is said of a room one sees
    return t.none ? (now.rooms.some((r) => r.id === t.room) ? { do: 'out', room: t.room } : null) : { do: 'add', is: [t.room], id: 'h00000000' };
  }
  const n = t.side === undefined ? -1 : sideOf(t.side, k.sides), like = (kinds: readonly Kind[]) => now.rooms.filter((r) => r.is.some((q) => kinds.includes(q)));
  const its = GOES[t.room].map(like).find((r) => r.length) ?? [];
  const r = (t.room === 'bedroom' && its.length > 1 ? its.find((q) => q.sides.includes(n)) ?? its.find((q) => !q.sides.length || q.guess) : undefined) ?? its[0];
  if (!r) return n >= 0 && t.on && !w.base.read && w.words.get(t.room)?.out ? { do: 'sides', room: t.room, sides: keys([n]) } : null;
  if (t.seen) return r.suggested.length ? { do: 'sides', room: r.id, sides: keys(r.suggested) } : null;
  const its_ = r.guess ? [] : r.sides;                         // a side that was guessed is not one it is on: said, it is
  if (!r.can.includes(n) || its_.includes(n) === t.on) return null;
  const on = t.on ? [...its_, n] : its_.filter((q) => q !== n);
  // Off its last side: not known again, and not where the photos or the map had it.
  return on.length || (r.by === 'hand' && !r.suggested.length && !(t.room === 'garden' && k.map.garden)) ? { do: 'sides', room: r.id, sides: keys(on) } : { do: 'end', room: r.id, end: 'unseen' };
}

// ---------------------------------------------------------------- what the page of rooms knows

/** A side of its building, as the page asks about it. `looks`: what one sees out there, never empty. `walls`: [x0, y0, x1, y1, floor] in decimetres from the home's point, y to the north, and the first floor each is free on. */
export interface SideNow { key: string; az: number; way: string; street: boolean; court: boolean; looks: string; walls: number[][] }
/** A room as the page has it: RoomNow with its sides by their keys. `sun`: its year in words, and its points where it counts for some; `used`: the score is made of it.
 *  `line`: who says where it is and why, whole, as the page prints it; its photos' numbers in it are of `photos`. */
export interface RoomShown {
  id: string; is: Kind[]; name: string; floor: number | null; m2: number | null; from: RoomNow['from']; photos: number[]; seen: string | null; says: string | null; light: string | null;
  asked: boolean;                    // it is of a kind that is asked a side
  level: number;                     // the floor its hours are for: of a side it may be on, the walls that are free from there down
  denied: boolean;                   // a person said that there is none, before its photos were read
  where: string | null;              // of a place outdoors that photos show only through its door: where, whole
  plan: boolean;                     // its side was read from the floor plan
  counted: string | null;            // of a room no photo shows and no ad names, for the ad's facts count so many: that, whole
  can: string[]; sides: string[]; guess: boolean; closed: string[]; suggested: string[]; ad: string[]; by: RoomNow['by']; end: RoomNow['end']; sure: number | null; left: Left | null; line: string;
  sun: { say: string; evening: string | null; but: string | null; points: number | null; of: number | null; used: boolean } | null;   // its year; of a living room and outdoors its evening, and what no map shows; what it counts for
}
export interface RoomsData {
  id: string; name: string; back: { href: string; words: string };   // the home, its name for this person, and the page they came from
  of: string; at: number;                                    // go back with each touch
  read: Standing['read']; shows: Standing['shows']; newer: boolean; all: number;
  last: { words: string; room: string | null; who: string | null } | null;   // what Undo takes back, and whose touch it was when it is somebody else's; null: nothing
  lost: string | null;                                       // of which rooms somebody said something that counts for nothing, for no photo of them is left (Standing `lost`), whole
  doubts: string[];                                          // Standing `doubts`
  why: string | null;                                        // why it has no sides, in words; null: it has
  which: { href: string; words: string } | null;             // which building it is, or another one: asked on a page of its own
  house: boolean;
  floor: { shown: number; top: number | null; line: string } | null;   // null: a house
  sides: SideNow[]; rooms: RoomShown[];
  photos: Array<{ n: number; print: string | null; src: string; w: number | null; h: number | null; in: string; window: boolean; sees: string | null; shows: string | null; real: Shot['real']; of: Shot['of']; flag: string | null }>;
  ground: { lat: number; lon: number; reach: number; home: number[][]; houses: number[][]; streets: number[][][] } | null;   // what lies under its walls; null: its address is hidden, or it has no drawing
  score: number | null;
  ad: string | null;                                         // the address of an ad of it that is still up
}
