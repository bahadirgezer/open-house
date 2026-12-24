// The page of rooms as one kit of plain functions: from what
// the page knows of a home (lib/rooms.ts RoomsData) its HTML, whole and by parts, the drawing of its walls, and what a touch did, in words. The
// server draws the page with it (pages/rooms.ts) and the phone after every touch (map/rooms-client.ts), taking its source as it is
// (String(roomsKit)), so the two can never disagree. It uses nothing from outside itself, as map/place-kit.ts, and escapes every text itself.
//
// Two rules hold it together. A touch writes to the room whose question is on the screen, and to no other. And the page has two shapes: by room,
// once its photos were read; until then one list of photos and one question, which only a touch changes.

import type { Anchor, Kind, RoomShown, RoomsData, RoomTouch, Seen, SideNow } from '../lib/rooms.ts';

/** One touch as the page sends it: on a room or a photo, or on the home. */
export type PageTouch = RoomTouch | { do: 'floor'; floor: number } | { do: 'building'; building: string | null } | { do: 'undo'; undo: number };
/** The answer to a touch: the home as it stands. `room`: the id the touched room has now. `kept`: the number this touch got, by which it is taken back; null
 *  when it changed nothing. `not`: why the touch was not kept, whole (409); `gone`: for a room or photo of it is not to be found. */
export type RoomsAnswer = RoomsData & { room?: string | null; kept?: number | null; not?: string; gone?: boolean };
/** What a touch did, said where it was given. `id`: the room it stands with, or 'floor'. `side`: it was about its side, so its choices stay.
 *  `undo`: Undo takes this very touch back. `took`: all that was taken back, one after the other. `no`: it was not kept, nor were these before it. */
export interface RoomsNote { id: string; what: string; more: string; then: string; side: boolean; undo: boolean; took?: string[]; no?: string[] }
/** A touch that was not kept, for the home was read again and nobody can say which of these rooms it meant. `of`: which of the rooms it names is asked. */
export interface RoomsPick { what: string; ask: string; rooms: string[]; of: 'room' | 'into' | 'to' }
/** What the page shows just now. `here`: its own address, with its hunt. `cur`: the room whose question it is. `opened`: a room asked again.
 *  `adding`: the next side comes beside those it has. `all`: every side is a choice, not the six likeliest. `naming`: the room whose name is
 *  being written. `state`: how the touch in `note` is doing, while it is not kept; `fail`: some touch waits that did not get through. `told`: a
 *  word in the place of the hint. `id`: an id for a room that is added, where the server draws; '' with script, and then no form for a page without. */
export interface RoomsView {
  here: string; cur: string | null; opened: string | null; adding: boolean; all: boolean; naming: string | null; note: RoomsNote | null;
  state: { words: string; act: '' | 'again' | 'login' } | null; fail: boolean; told: string; pick: RoomsPick | null; id: string;
}
/** A press as the page sees it: when, with what, where, and what it landed on. `asks`: on the question or the map, where it may be an answer. */
export interface Press { at: number; by: 'mouse' | 'touch' | 'key'; x: number; y: number; on: string; asks: boolean }
/** The one before it. `left`: the mouse has been elsewhere since, or the page was scrolled under it. */
export interface PressBefore extends Press { left?: boolean }
/** The frame of the map in pixels. `lid`: how much of its top the question covers. `small`: a phone's. `air`: over the photo from the air. `size`: how wide
 *  and high a name stands. */
export interface MapFrame { w: number; h: number; lid: number; small: boolean; air: boolean; size: (text: string) => [number, number] }
/** A wall on the screen: its side, from where to where, and whether the room in question may be on it. */
export type WallLine = [string, number, number, number, number, boolean];
type Photo = RoomsData['photos'][number];
/** What a touch did. `stay`: what it was about is on the page no more, or one did not look at it, so the question and the list stay where they are. `photo`: the one it was about. */
interface Told { note: RoomsNote | null; to: string | null; said: string; stay?: boolean; photo?: number }

export function roomsKit() {
  const OUT = ['terrace', 'balcony', 'garden', 'court'], ASKED = ['living', 'dining', 'kitchen', 'bedroom', 'office', ...OUT], FIVE = ['living', 'terrace', 'garden', 'kitchen', 'bedroom'];
  const OTHER: Record<string, string> = { front: 'The front', back: 'The back', common: 'Shared parts', plan: 'Floor plan', view: 'The view', area: 'The neighbourhood', drawing: 'Drawing', card: 'Card or label',
    elsewhere: 'Another flat in this ad', unclear: 'Of no room', unsorted: 'Not by room yet' };
  const ORDER = Object.keys(OTHER);
  /** What a person can say a room is: the kinds a touch sends, and their name. */
  const TYPES: Array<[string, string]> = [['living', 'Living room'], ['living,kitchen', 'Living room and kitchen'], ['kitchen', 'Kitchen'], ['dining', 'Dining room'], ['bedroom', 'Bedroom'], ['office', 'Study'],
    ['bathroom', 'Bathroom'], ['terrace', 'Terrace'], ['balcony', 'Balcony'], ['garden', 'Garden'], ['court', 'Courtyard'], ['other', 'Another room']];
  const MANY = 6;   // sides that are choices at once: more stand behind a link
  const LATE = 'Not saved yet.';

  const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1), cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1), stop = (t: string) => t.replace(/\.$/, '');
  /** The first sentence of a line, without its full stop. */
  const start = (t: string) => stop(t.split(/\.\s/)[0]!);
  const list = (w: string[], and = 'and') => (w.length > 1 ? `${w.slice(0, -1).join(', ')} ${and} ${w[w.length - 1]}` : w.join(''));
  const floorName = (n: number) => (n === 0 ? 'Ground' : `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);

  // ---------------------------------------------------------------- the rooms
  const room = (d: RoomsData, id: string | null | undefined) => d.rooms.find((r) => r.id === id) ?? null, photo = (d: RoomsData, n: number) => d.photos.find((p) => p.n === n) ?? null;
  /** Whether its photos stand by room. */
  const sorted = (d: RoomsData) => d.read === 'yes';
  const has = (r: RoomShown, k: Kind) => r.is.includes(k), outside = (r: RoomShown) => r.is.some((k) => OUT.includes(k)) && !has(r, 'living');
  /** Read, and no photo is of a room of it: a new building that is sold by drawings of its flats, or an ad with the front of it alone. */
  const unpictured = (d: RoomsData) => sorted(d) && !d.rooms.some((r) => r.photos.length);
  /** In the order of the page: the site's; of a home nobody has read, what counts most for the sun first. */
  const ranked = (d: RoomsData) => { const at = (r: RoomShown) => { const i = FIVE.indexOf(r.id); return i < 0 ? 9 : i; }; return sorted(d) ? d.rooms : [...d.rooms].sort((a, b) => at(a) - at(b)); };
  /** The rooms with a name in the bar: those with a photo, those that are asked a side, and those a person made. */
  const shown = (d: RoomsData) => ranked(d).filter((r) => r.photos.length || r.asked || r.from === 'hand');
  /** The sides it is on: one that is guessed is not, until somebody says so. */
  const firm = (r: RoomShown) => (r.guess ? [] : r.sides);
  /** A guess in a word, by how sure its reader is of it (lib/rooms.ts `likely`). */
  const likely = (r: RoomShown) => (r.sure !== null && r.sure < 60 ? 'perhaps' : 'probably');
  /** No side yet but a guess, and nobody said that it cannot be known. */
  const waits = (r: RoomShown) => r.asked && r.can.length > 0 && !firm(r).length && !r.end;
  /** It has a question. */
  const asks = (v: RoomsView, r: RoomShown) => r.asked && r.can.length > 0 && (v.opened === r.id || waits(r));
  /** Why nobody could tell its side, whole: said in its question, and in the list only where something can be done about it there. */
  const reason = (r: RoomShown) => (waits(r) && r.left ? r.line : '');
  /** Its choices are on the screen: before the answer, and after it until one goes on. Where the photos are one list nothing else says how a room
   *  stands, so there they always are. */
  const open = (d: RoomsData, v: RoomsView, r: RoomShown | null) => !!r && r.asked && r.can.length > 0 && (!sorted(d) || asks(v, r) || (v.note?.id === r.id && v.note.side));
  /** Every side of its building is built against, on the floor it is on: then the floor is what may be wrong. */
  const shut = (d: RoomsData, r: RoomShown | null) => d.sides.length > 0 && (r ? r.asked && !r.can.length : d.rooms.some((q) => q.asked) && d.rooms.every((q) => !q.asked || !q.can.length));
  const first = (r: RoomShown) => r.name.split(/\s*[,(]/)[0]! || r.name;
  /** A name without what a reader added to it, where that is enough to know the room by. */
  const brief = (d: RoomsData, r: RoomShown) => (d.rooms.some((q) => q.id !== r.id && first(q) === first(r)) ? r.name : first(r));
  const main = (r: { is: string[] }) => (r.is.includes('living') ? 'living' : r.is.includes('kitchen') ? 'kitchen' : r.is.some((k) => OUT.includes(k)) ? 'out' : r.is[0] ?? 'other');
  /** The name in a question: whole where the home has two of its kind. */
  const titled = (d: RoomsData, r: RoomShown) => (d.rooms.some((q) => q.id !== r.id && main(q) === main(r)) ? r.name : brief(d, r));
  /** The room an address names: by its id, which holds for the reading it is of alone, or by its kind. */
  const named = (d: RoomsData, asked: string | null, of?: string | null) => (asked ? (of === undefined || of === null || of === d.of ? room(d, asked) : null) ?? ranked(d).find((r) => r.is.some((k) => k === asked) || (asked === 'terrace' && outside(r))) ?? null : null);
  /** The room the page opens on where none is asked for: by room the one at its top; with one list the first without a side, else the living room. */
  const opens = (d: RoomsData) => (sorted(d) ? ranked(d).find((r) => r.photos.length) : null) ?? shown(d).find(waits) ?? d.rooms.find((r) => has(r, 'living')) ?? shown(d)[0] ?? null;

  // ---------------------------------------------------------------- the photos
  const others = (d: RoomsData) => { const at = (p: Photo) => { const i = ORDER.indexOf(p.in); return i < 0 ? 99 : i; }; return d.photos.filter((p) => !room(d, p.in)).sort((a, b) => at(a) - at(b) || a.n - b.n); };
  const views = (p: Photo) => !!p.sees && p.real !== 'drawn', key = (p: Photo) => p.print ?? p.src;
  /** A room's photos: those with something to see outside first, an empty room before the same one furnished by computer. */
  const photosOf = (d: RoomsData, r: RoomShown) => { const at = (p: Photo) => (views(p) ? 0 : 2) + (p.real === 'photo' ? 0 : 1); return r.photos.map((n) => photo(d, n)).filter((p): p is Photo => !!p).sort((a, b) => at(a) - at(b)); };
  const byNumber = (d: RoomsData) => [...d.photos].sort((a, b) => a.n - b.n);
  /** Every photo in the order one goes through them: that of the page. */
  const inOrder = (d: RoomsData): number[] => (sorted(d) ? [...ranked(d).flatMap((r) => photosOf(d, r)), ...others(d)] : byNumber(d)).map((p) => p.n).filter((n, i, a) => a.indexOf(n) === i);
  const drawings = (d: RoomsData) => d.photos.length > 0 && (d.shows === 'drawings only' || d.photos.every((p) => p.real === 'drawn' || p.in === 'plan' || p.in === 'drawing'));

  // ---------------------------------------------------------------- sides, in words
  const metres = (s: SideNow) => Math.max(1, Math.round(s.walls.reduce((n, w) => n + Math.hypot(w[2]! - w[0]!, w[3]! - w[1]!), 0) / 10)), turned = (n: number) => ((n % 360) + 360) % 360;
  /** The sides in the one order they have in every room of the home: round the compass, the street first. */
  function round(d: RoomsData): SideNow[] {
    const from = d.sides.filter((s) => s.street).sort((a, b) => metres(b) - metres(a))[0]?.az ?? 0;
    return [...d.sides].sort((a, b) => turned(a.az - from) - turned(b.az - from) || Number(a.court) - Number(b.court));
  }
  const side = (d: RoomsData, k: string) => d.sides.find((s) => s.key === k) ?? null;
  const compass = (az: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(turned(az) / 45) % 8]!;
  /** Which side that is: "West"; where two look one way, how long its wall is too; and where that is the same, which of them. */
  function called(d: RoomsData, s: SideNow): string {
    const twins = d.sides.filter((q) => q === s || (q.way === s.way && d.rooms.some((r) => r.can.includes(q.key)))), long = `${s.way}, ${metres(s)} m wall`, alike = twins.filter((q) => metres(q) === metres(s));
    if (twins.length < 2) return s.way;
    if (alike.length < 2) return long;
    const tag = (q: SideNow) => (q.street ? 'the street' : q.court ? 'the courtyard' : '');
    if (tag(s) && alike.every((q) => q === s || tag(q) !== tag(s))) return `${long}, ${tag(s)}`;
    const a = ((s.az + 90) * Math.PI) / 180, along = (q: SideNow) => q.walls.reduce((n, w) => n + ((w[0]! + w[2]!) * Math.sin(a) + (w[1]! + w[3]!) * Math.cos(a)) / 2, 0) / (q.walls.length || 1), row = [...alike].sort((p, q) => along(q) - along(p)), i = row.indexOf(s);
    return `${long}, ${i === 0 ? compass(s.az + 90) : i === row.length - 1 ? compass(s.az - 90) : `number ${i + 1}`}`;
  }
  const inWords = (d: RoomsData, s: SideNow) => lower(called(d, s)).replace(/, (.+)$/, ' ($1)');
  const ways = (d: RoomsData, keys: string[], and = 'and') => list([...new Set(round(d).filter((s) => keys.includes(s.key)).map((s) => inWords(d, s)))], and);
  /** What one sees there, as it stands in a sentence. */
  const sees = (s: SideNow) => (s.street && !/^The /.test(s.looks) ? s.looks : lower(s.looks));
  /** Its sun in words: the year, and of a living room or a place outdoors the evening. */
  const sunny = (r: RoomShown) => (r.sun?.say && r.sides.length ? `${r.sun.say}.${r.sun.evening ? ` ${r.sun.evening}.` : ''}` : '');
  /** Where a room is: "South: gardens, then houses". */
  function facing(d: RoomsData, r: RoomShown): string {
    const s = r.sides.map((k) => side(d, k)).filter((q): q is SideNow => !!q), t = s.length === 1 ? `${s[0]!.way}${s[0]!.looks ? `: ${sees(s[0]!)}` : ''}` : ways(d, r.sides);
    return r.guess ? `${cap(likely(r))} ${lower(t)}` : r.by !== 'hand' && r.sure !== null && r.sure < 90 ? `Probably ${lower(t)}` : cap(t);
  }
  /** The choices of a room, in the home's one order. `more`: how many stand behind a link. */
  /** On how many short lines a side is said, where three choices stand beside each other on a phone: eleven letters each, a distance never parted from its metres. */
  const parted = (t: string) => t.replace(/(\d) (m²?)(?!\w)/g, '$1\u00a0$2').replace(/(\d(?:st|nd|rd|th)|Ground) floor\b/g, '$1\u00a0floor'), wraps = (t: string) => { let n = 1, at = 0; for (const w of parted(t).split(' ')) { if (w.length > 11) return 9; if (at && at + 1 + w.length > 11) { n++; at = w.length; } else at += (at ? 1 : 0) + w.length; } return n; };
  /** Whether two sides of the home look on the same. Then it is the way that tells them apart, and it stands as strong as what one sees, in every question of the home. */
  const alike = (d: RoomsData) => { const on = d.sides.filter((s) => d.rooms.some((r) => r.can.includes(s.key))).map((s) => s.looks); return new Set(on).size < on.length; };
  /** Three in a row where the words allow it, but four as two and two: by what the sides are and not by what is marked on them, so that they stand alike in every room. */
  const three = (d: RoomsData, now: SideNow[]) => now.length > 2 && now.length !== 4 && now.every((s) => wraps(s.looks) < 3 && called(d, s).length < 12);
  function offered(d: RoomsData, v: RoomsView, r: RoomShown): { now: SideNow[]; more: number } {
    const all = round(d).filter((s) => r.can.includes(s.key));
    if (all.length <= MANY || v.all) return { now: all, more: 0 };
    const likely = (s: SideNow) => Number([...r.sides, ...r.suggested, ...r.ad].includes(s.key)), best = [...all].sort((a, b) => likely(b) - likely(a) || metres(b) - metres(a)).slice(0, MANY);
    return { now: all.filter((s) => best.includes(s)), more: all.length - MANY };
  }

  // ---------------------------------------------------------------- a touch: as its form, and out of one
  /** A room as this page shows it: by that the site finds it again when the home was read anew meanwhile. */
  const anchor = (d: RoomsData, id: string): Anchor | null => { const r = room(d, id); return r && { is: r.is, name: r.name, photos: r.photos.map((n) => photo(d, n)?.print ?? '').filter(Boolean).slice(0, 3) }; };
  /** The fields of a touch, as its form sends them. */
  function fields(d: RoomsData, t: PageTouch): Array<[string, string]> {
    const was = anchor(d, t.do === 'move' ? d.photos.find((p) => key(p) === t.photo)?.in ?? '' : 'room' in t ? t.room : ''), into = anchor(d, t.do === 'move' ? t.to : t.do === 'join' ? t.into : '');
    return [...Object.entries(t).filter(([, q]) => q !== undefined).map(([k, q]): [string, string] => [k, Array.isArray(q) ? q.join(',') : String(q ?? '')]), ['of', d.of], ['at', String(d.at)],
      ...(was ? [['was', JSON.stringify(was)] as [string, string]] : []), ...(into ? [['into_was', JSON.stringify(into)] as [string, string]] : [])];
  }
  /** A touch out of the fields of a form, and the page it was made on; or what is wrong with them, in words. */
  function read(get: (name: string) => string | null): { touch: PageTouch; seen: Seen } | string {
    const is = (n: string) => (get(n) ?? '').trim(), ID = /^(?:[a-z]{1,8}|r\d{1,3}|h[a-z0-9]{8})$/, id = is('room'), split = (n: string) => is(n).split(',').filter(Boolean), kinds = split('is') as Kind[], what = is('do');
    const was = (n: string): Anchor | null => {
      try {
        const a = JSON.parse(get(n) ?? 'null') as Anchor | null, all = (q: unknown): q is string[] => Array.isArray(q) && q.every((x) => typeof x === 'string');
        return a && all(a.is) && typeof a.name === 'string' && all(a.photos) ? { is: a.is.slice(0, 6), name: a.name.slice(0, 60), photos: a.photos.slice(0, 3) } : null;
      } catch { return null; }
    };
    const whole = (q: string) => /^\d{1,15}$/.test(q), mine = split('mine').filter(whole).slice(-99).map(Number);
    const seen: Seen = { of: is('of').slice(0, 80), at: whole(is('at')) ? Number(is('at')) : 0, was: was('was'), into: was('into_was'),
      ...(/^[\w-]{8,64}$/.test(is('tap')) ? { tap: is('tap') } : {}), ...(whole(is('age')) ? { age: Number(is('age')) } : {}), ...(mine.length ? { mine } : {}) }, ok = (touch: PageTouch) => ({ touch, seen });
    if (['sides', 'end', 'name', 'is', 'join', 'out'].includes(what) && !ID.test(id)) return 'Which room was meant is not known';
    if (what === 'sides') { const sides = split('sides'); return sides.length <= 12 && sides.every((k) => /^\d{1,3}s?(?:c\d{1,2})?$/.test(k)) ? ok({ do: 'sides', room: id, sides }) : 'Which side was meant is not known'; }
    if (what === 'end') { const end = is('end'); return end === 'none' || end === 'unseen' ? ok({ do: 'end', room: id, end }) : 'What was said of its side is not known'; }
    if (what === 'name') return is('name') ? ok({ do: 'name', room: id, name: is('name').slice(0, 60) }) : 'A room needs a name';
    if (what === 'is') return kinds.length ? ok({ do: 'is', room: id, is: kinds }) : 'What it is was not said';
    if (what === 'join') return ID.test(is('into')) ? ok({ do: 'join', room: id, into: is('into') }) : 'Which room it is one with is not known';
    if (what === 'out') return ok({ do: 'out', room: id });
    if (what === 'add') return kinds.length && ID.test(is('id')) ? ok({ do: 'add', is: kinds, id: is('id') }) : 'Which room to add was not said';
    if (what === 'move') return is('photo') && is('to') ? ok({ do: 'move', photo: is('photo').slice(0, 600), to: is('to').slice(0, 40), ...(ID.test(is('id')) ? { id: is('id') } : {}) }) : 'Where the photo goes was not said';
    if (what === 'floor') return /^\d{1,3}$/.test(is('floor')) ? ok({ do: 'floor', floor: Number(is('floor')) }) : 'A floor is a whole number';
    if (what === 'building') return /^[A-Za-z0-9_.:/-]{0,40}$/.test(is('building')) ? ok({ do: 'building', building: is('building') || null }) : 'That is no building on the drawing';
    if (what === 'undo') return /^\d{1,15}$/.test(is('undo')) ? ok({ do: 'undo', undo: Number(is('undo')) }) : 'What to take back is not known';
    return 'That is nothing this page does';
  }

  // ---------------------------------------------------------------- photos, drawn
  const wide = (p: Photo) => (p.w && p.h ? Math.min(4, Math.max(0.4, p.w / p.h)) : null);
  const img = (p: Photo, alt: string) => (/^(?:https:\/\/|\/photos\/)/.test(p.src) ? `<img src="${esc(p.src)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '');
  const placeOf = (d: RoomsData, p: Photo) => room(d, p.in)?.name ?? OTHER[p.in] ?? 'Of no room';
  /** A room that is drawn, and nobody can say of which flat. */
  const nobodys = (p: Photo) => p.real === 'drawn' && p.in === 'unclear';
  /** What stands under a photo: where it is, for one of no room; that it is no photo; what is outside; what else is seen in it. `told`: over the list it is said already that such rooms are drawn, and may be another flat's. `large`: it stands alone, its place over it, and under it
   *  what its reader wrote of it. */
  function under(d: RoomsData, p: Photo, told = false, large = false): string {
    const of = room(d, p.in), its = nobodys(p), place = large ? (p.shows && p.shows !== p.in ? cap(p.shows) : '') : of ? (sorted(d) ? '' : of.name) : p.in === 'unsorted' || its ? '' : OTHER[p.in] ?? 'Of no room';
    const made = p.real === 'furnished' ? 'Furnished by computer' : p.real === 'drawn' && !(p.in === 'plan' || p.in === 'drawing') && !(told && its) ? 'Drawn' : '';
    return [place, made, views(p) ? `Outside: ${p.sees}` : '', p.flag ? cap(p.flag) : '', p.of === 'unknown' && d.shows === 'several homes' && !(told && its) ? 'Perhaps another flat' : ''].filter(Boolean).map(stop).join('. ');
  }
  /** One photo, whole: its own shape, never cut; one of a size nobody knows in a box of 3 by 2. `again`: it stands on the page elsewhere too. */
  function shot(d: RoomsData, p: Photo, words: string, large = false, again = false): string {
    const r = wide(p);
    return `<figure class="shot${large ? ' lg' : ''}${r ? '' : ' any'}"${again ? '' : ` id="ph${p.n}"`} style="--r:${(r ?? 1.5).toFixed(3)}"><a class="im" data-big="${p.n}" href="${esc(p.src)}" target="_blank" rel="noreferrer" aria-label="${esc(`Photo ${p.n}, ${lower(placeOf(d, p))}, larger`)}">${img(p, placeOf(d, p))}<i>${p.n}</i></a>${words ? `<figcaption>${esc(words)}</figcaption>` : ''}</figure>`;
  }
  /** A sentence with the photos it names, each a way to it. */
  const said = (d: RoomsData, t: string) => esc(parted(t)).replace(/\bphotos? \d+(?:(?:, and |, | and | or | to |-)\d+)*/gi, (m) => m.replace(/\d+/g, (n) => (photo(d, Number(n)) ? `<a class="link" data-big="${n}" href="#ph${n}">${n}</a>` : n)));

  // ---------------------------------------------------------------- the ways of the page: links, lists of the phone's own, forms where there is no script
  const jump = (id: string, words: string, more = '') => `<a data-jump="${esc(id)}" href="#${esc(id)}"${more}>${words}</a>`;
  const button = (data: string, words: string) => `<button type="button" class="link" data-${data}>${words}</button>`;
  const RETRY = button('retry', 'Try again');
  const link = (q: { href: string; words: string }) => `<a class="link" href="${esc(q.href)}"${/^https:/.test(q.href) ? ' target="_blank" rel="noreferrer"' : ''}>${esc(q.words)}</a>`;
  const options = (all: Array<[string, string]>) => all.map(([value, words]) => `<option value="${esc(value)}">${esc(words)}</option>`).join('');
  /** `of`: what it is about, where several say the same. */
  const pick = (label: string, inner: string, name: string, value: string, words: string, of = '') => `<label class="mend">${esc(label)}<select data-${name}="${esc(value)}" aria-label="${esc(label + of)}"><option value="" selected disabled>${esc(words)}</option>${inner}</select></label>`;
  const typeOf = (r: RoomShown) => (has(r, 'living') && has(r, 'kitchen') ? 'living,kitchen' : TYPES.find(([k]) => r.is.some((q) => q === k))?.[0] ?? 'other');
  const types = (not = '', to = ''): Array<[string, string]> => TYPES.filter(([k]) => k !== not && !(to === 'new:' && k.includes(','))).map(([k, name]) => [`${to}${k}`, name]);
  /** A form of a page without script: a touch, of which what is left out is one of its own fields. */
  const form = (d: RoomsData, v: RoomsView, t: object, inner: string) => `<form method="post" action="${esc(v.here)}">${fields(d, t as PageTouch).map(([n, q]) => `<input type="hidden" name="${n}" value="${esc(q)}">`).join('')}${inner}</form>`;
  const joins = (d: RoomsData, r: RoomShown) => ranked(d).filter((q) => q.id !== r.id && (sorted(d) && !unpictured(d) ? q.photos.length : q.asked)).map((q): [string, string] => [q.id, q.name]);
  /** What may be put right about a room. `ask`: its side is one of the things. */
  function change(d: RoomsData, r: RoomShown, label: string, ask: boolean): string {
    const all = joins(d, r);
    return pick(label, `${ask && r.asked && r.can.length ? options([['side', 'Its side']]) : ''}${options([['name', 'Its name']])}<optgroup label="It is a">${options(types(typeOf(r), 'is:'))}</optgroup>${
      all.length ? `<optgroup label="It is one room with">${options(all.map(([id, name]) => [`join:${id}`, name]))}</optgroup>` : ''}${options([['out', 'This home has no such room']])}`, 'menu', r.id, 'What is not right?', ` ${lower(brief(d, r))}`);
  }
  const answers = (d: RoomsData, r: RoomShown): Array<['none' | 'unseen', string]> => [['none', 'None of these'], ['unseen', !(sorted(d) ? r.photos : d.photos).length ? 'I don’t know' : drawings(d) ? 'The drawings don’t show it' : 'The photos don’t show it']];
  /** The same as forms, for a page without script: a room's question, and what may be put right. */
  function plainly(d: RoomsData, v: RoomsView, r: RoomShown, name = ''): string {
    if (!v.id) return '';
    const all = joins(d, r), act = (t: object, inner: string) => form(d, v, { room: r.id, ...t }, inner), choose = (field: string, words: string, of: Array<[string, string]>) => `<select name="${field}" aria-label="${esc(words)}">${options(of)}</select>`;
    const sides = round(d).filter((s) => r.can.includes(s.key)).map((s) => `<button name="sides" value="${esc(s.key)}"${firm(r).includes(s.key) ? ' aria-pressed="true"' : ''}>${esc(s.looks)} <small>${esc(called(d, s))}</small></button>`).join('');
    return `<noscript><div class="nos"${name ? ` id="${esc(r.id)}"` : ''}>${name ? `<b>${esc(name)}</b>` : ''}${r.asked && r.can.length ? `<p>${esc(question(d, r, false))}${reason(r) ? ` <small>${said(d, reason(r))}</small>` : ''}</p>${act({ do: 'sides' }, sides)}${act({ do: 'end' }, answers(d, r).map(([end, words]) => `<button name="end" value="${end}">${esc(words)}</button>`).join(''))}` : ''}<details><summary>Change</summary>${
      act({ do: 'name' }, `<input type="text" name="name" value="${esc(r.name)}" maxlength="60" aria-label="Its name"><button>Save its name</button>`)}${act({ do: 'is' }, `${choose('is', 'It is a', types(typeOf(r)))}<button>It is this</button>`)}${
      all.length ? act({ do: 'join' }, `${choose('into', 'It is one room with', all)}<button>It is one room with this</button>`) : ''}${act({ do: 'out' }, '<button>This home has no such room</button>')}</details></div></noscript>`;
  }

  // ---------------------------------------------------------------- the list
  const plans = (d: RoomsData) => d.photos.filter((p) => p.in === 'plan');
  /** Where a room is, in one line, and who says so, in a small one, with what can be done about it. */
  function lines(d: RoomsData, v: RoomsView, r: RoomShown): string {
    const wait = waits(r), again = (words: string) => button(`ask="${esc(r.id)}"`, words), ways_ = [r.closed.length && d.floor ? '<a class="link" data-jump="floor" href="#floor">Change the floor</a>' : '', r.denied && r.by !== 'hand' ? button(`out="${esc(r.id)}"`, esc(`It has no ${lower(brief(d, r))}`)) : '',
      r.asked && r.can.length && (!wait || r.guess) ? again(r.guess ? 'Which side?' : r.sides.length ? 'Another side' : 'Say which side') : '', r.end === 'none' && d.which ? link(d.which) : '', v.fail && r.line === LATE ? RETRY : ''].filter(Boolean).join(' · ');
    const ln = !r.asked || !d.sides.length ? '' : `<p class="ln">${r.sides.length ? `<b>${esc(parted(facing(d, r)))}</b>${sunny(r) ? ` <span>· ${esc(lower(r.sun!.evening ? sunny(r) : r.sun!.say))}</span>` : ''}` : wait ? again('Which side?') : 'Side not known'}</p>`;
    const line = reason(r) && (!ways_ || r.guess) ? '' : r.line;
    return `${ln}${line || ways_ ? `<p class="wy">${[line ? said(d, line) : '', r.sides.length && r.sun?.but ? esc(r.sun.but) : '', ways_].filter(Boolean).join(' ')}</p>` : ''}`;
  }
  /** On which floor it is, where the home has rooms on more than one. */
  const level = (d: RoomsData, r: RoomShown) => (r.floor !== null && d.rooms.some((q) => q.floor !== null && q.floor !== r.floor) ? `${floorName(Math.max(0, r.floor))} floor` : '');
  const naming = (r: RoomShown, tag: string) => `<div class="sec-h"><${tag}><input class="nm" id="nm" value="${esc(r.name)}" aria-label="The room’s name" maxlength="60" autocomplete="off" enterkeyhint="done"></${tag}><button type="button" class="link" data-named>Save</button></div>`;
  function heading(d: RoomsData, v: RoomsView, r: RoomShown, tag: string): string {
    const small = parted([level(d, r), r.m2 ? `${Math.round(r.m2)} m²` : ''].filter(Boolean).join(', '));
    return v.naming === r.id ? naming(r, tag)
      : `<div class="sec-h"><${tag}>${esc(r.name)}${small ? ` <small>${esc(small)}</small>` : ''}</${tag}>${change(d, r, 'Change', d.sides.length > 0)}</div>`;
  }
  /** A room with photos. */
  function section(d: RoomsData, v: RoomsView, r: RoomShown): string {
    return `<section class="sec" id="${esc(r.id)}">${heading(d, v, r, 'h2')}${lines(d, v, r)}${plainly(d, v, r)}<div class="shots">${photosOf(d, r).map((p) => shot(d, p, under(d, p), views(p))).join('')}${
      waits(r) ? plans(d).map((p) => shot(d, p, 'Floor plan', false, true)).join('') : ''}</div></section>`;
  }
  /** A room no photo shows: who says that there is one, and its side, where it is asked one. The floor plan stands in its question. */
  function unseen(d: RoomsData, v: RoomsView, r: RoomShown): string {
    const from = { plan: 'On the floor plan', words: unpictured(d) || /^The ad says/.test(r.line) ? '' : r.counted ? stop(r.counted) : 'The ad names it', hand: 'Added by hand', before: 'Set before its photos were read', photos: '' }[r.from];
    return `<div class="np" id="${esc(r.id)}">${heading(d, v, r, 'h3')}${r.where || from ? `<p class="wy">${r.where ? said(d, r.where) : `${from}.`}</p>` : ''}${lines(d, v, r)}${plainly(d, v, r)}</div>`;
  }
  /** What is said once, over the whole list. */
  function top(d: RoomsData): string {
    const n = Math.max(d.all, d.photos.length), have = `${n} ${n === 1 ? 'photo' : 'photos'}, not sorted by room`, now = d.sides.length ? ' You can say it now.' : '', p = (b: string, t = '') => `<p class="wy over"><b>${esc(b)}</b>${t ? ` ${esc(t)}` : ''}</p>`;
    if (unpictured(d)) return p('The ad has no photos of its rooms.', d.photos.some(nobodys) ? `The rooms it shows are drawn, and may be another ${d.house ? 'house' : 'flat'}’s.` : !d.rooms.length && d.sides.length ? 'Add a room to say which side it is on.' : '');
    const read = sorted(d) ? '' : !n || d.read === 'none' ? p('This ad has no photos.') : d.read === 'failed' ? p(`${have}: the last try failed.`, `It is tried again by itself.${now}`) : d.read === 'never' ? p(`${have}.`, 'The home is off the market, so nobody sorts them any more.') : p(`${have} yet.`, `That comes by itself.${now}`);
    return `${read}${drawings(d) ? p('These are drawings, not photos.', 'What they show outside may be made up.') : ''}${d.shows === 'several homes' ? p('This ad shows several flats.', 'Photos that may be of another one say so.') : ''}`;
  }
  /** One floor down, one up. */
  function steps(d: RoomsData, v: RoomsView): string {
    const f = d.floor!;
    return ([[-1, '−', 'A floor lower'], [1, '+', 'A floor higher']] as const).map(([by, sign, words]) => {
      const to = f.shown + by, off = to < 0 || (f.top !== null && to > f.top);
      return `<button type="button" class="step" data-floor="${to}" aria-label="${words}"${off ? ' disabled' : ''}>${sign}</button>${v.id && !off ? `<noscript>${form(d, v, { do: 'floor', floor: to }, `<button class="step" aria-label="${words}">${sign}</button>`)}</noscript>` : ''}`;
    }).join('');
  }
  function building(d: RoomsData, v: RoomsView): string {
    if (!d.sides.length || (!d.floor && !d.which)) return '';
    const n = v.note?.id === 'floor' ? [v.note.what, v.note.then].filter(Boolean).join(' ') : '';
    return `<section class="sec" id="floor"><div class="sec-h"><h2>${d.floor ? 'Floor and building' : 'Building'}</h2></div>${d.floor ? `<div class="st"><p>${esc(d.floor.line)}</p>${steps(d, v)}</div>${n ? `<p class="wy">${esc(n)}</p>` : ''}` : ''}${d.which ? `<p class="wy">${link(d.which)}</p>` : ''}</section>`;
  }
  /** What its reader could not settle, after what it made of it: that a study is counted as a bedroom, that one door hides more. */
  const doubts = (d: RoomsData) => (d.doubts.length ? `<section class="sec none" id="doubts"><div class="sec-h"><h2>Not certain</h2></div>${d.doubts.map((t) => `<p class="wy">${said(d, t)}</p>`).join('')}</section>` : '');
  const add = (d: RoomsData, v: RoomsView) => `<div class="add">${pick('Add a room', options(types()), 'add', '', 'Which room?')}${v.id ? `<noscript><div class="nos">${form(d, v, { do: 'add', id: v.id }, `<select name="is" aria-label="Which room?">${options(types())}</select><button>Add this room</button>`)}</div></noscript>` : ''}</div>`;
  /** What is not here: more photos than are kept, and those of an ad that came since. */
  const rest = (d: RoomsData) => [d.all > d.photos.length && d.photos.length ? `The ad has ${d.all} photos, ${d.photos.length} are here.` : '', d.newer && sorted(d) ? 'An ad came since, or has other photos now. They are sorted by room by themselves.' : ''].filter(Boolean)
    .map((t) => `<p class="rest">${t}${d.ad ? ` ${link({ href: d.ad, words: 'Open the ad' })}` : ''}</p>`).join('');
  function sections(d: RoomsData, v: RoomsView): string {
    if (!sorted(d)) return `${top(d)}${v.id ? ranked(d).map((r) => plainly(d, v, r, r.name)).join('') : ''}${d.photos.length ? `<div class="shots" id="photos">${byNumber(d).map((p) => shot(d, p, under(d, p))).join('')}</div>` : ''}${rest(d)}${add(d, v)}${building(d, v)}`;
    const R = ranked(d), none = R.filter((r) => !r.photos.length), O = others(d), bare = unpictured(d);
    const group = (id: string, name: string, photos: Photo[], words = '') => (photos.length ? `<section class="sec others" id="${id}"><div class="sec-h"><h2>${name}</h2></div>${words ? `<p class="wy">${words}</p>` : ''}<div class="shots">${photos.map((p) => shot(d, p, under(d, p, bare))).join('')}</div></section>` : '');
    return `${top(d)}${R.filter((r) => r.photos.length).map((r) => section(d, v, r)).join('')}${none.length ? `<section class="sec none" id="unseen"><div class="sec-h"><h2>${bare ? 'Its rooms' : !none.some((r) => r.where) ? 'No photo shows these' : none.length > 1 ? 'No photos of their own' : 'No photo of its own'}</h2></div>${bare && none.some((r) => r.from === 'words') ? '<p class="wy">From the ad’s words and facts.</p>' : ''}${none.map((r) => unseen(d, v, r)).join('')}</section>` : ''}${
      d.lost ? `<p class="rest">${esc(d.lost)}</p>` : ''}${doubts(d)}${add(d, v)}${group('others', bare ? 'The ad’s pictures' : 'Other photos', O.filter((p) => p.in !== 'unsorted'))}${group('newer', 'New photos', O.filter((p) => p.in === 'unsorted'), 'Not sorted by room yet.')}${rest(d)}${building(d, v)}`;
  }

  // ---------------------------------------------------------------- the one place that asks, beside the map
  /** What is asked of a room. With one side there is one thing to say yes to. */
  function question(d: RoomsData, r: RoomShown, adding: boolean): string {
    const name = titled(d, r), one = r.can.length === 1 ? side(d, r.can[0]!) : null, s = one ? sees(one) : '';
    return adding ? `${name}: and which other side?` : one ? `${name}: does it look out on ${/^(the|a|an) /i.test(s) ? s : `this: ${s}`}?` : outside(r) ? `${name}: what does it look out on?` : `${name}: what is outside its window?`;
  }
  /** Who suggests a side: a third line on its choice. It is marked and never moved, so that one place under a thumb is one side in every room. */
  const suggests = (d: RoomsData, r: RoomShown, k: string) => { const ad = r.ad.includes(k), what = r.plan ? 'on the floor plan' : `in the ${drawings(d) ? 'drawings' : 'photos'}`; return !r.suggested.includes(k) ? (ad ? 'As in the ad' : '') : ad ? `As in the ad and ${what.replace('in ', '')}` : `As ${what}`; };
  /** The floor plan, small, in the question of a room that is known from it or that no photo shows: one touch from large, where the question stands under it. */
  function sketch(d: RoomsData, r: RoomShown): string {
    const all = r.plan || !r.photos.length ? plans(d) : [], p = all.find((q) => new RegExp(`\\b${q.n}\\b`).test(r.line)) ?? all[0];
    return p ? `<a class="skt" data-big="${p.n}" href="${esc(p.src)}" target="_blank" rel="noreferrer" aria-label="The floor plan, larger">${img(p, '')}</a>` : '';
  }
  /** The room to go on with after an answer: the next one without a side, in the bar's order, round to its start; never one of which somebody said that nobody can tell. */
  const nextOf = (d: RoomsData, r: RoomShown) => { const all = shown(d), i = all.findIndex((q) => q.id === r.id); return [...all.slice(i + 1), ...all.slice(0, Math.max(0, i))].find(waits) ?? null; };
  function dock(d: RoomsData, v: RoomsView): string {
    const r = room(d, v.cur), n = v.note && v.note.id === v.cur ? v.note : null, p = (cls: string, inner: string) => `<p class="${cls}">${inner}</p>`, put = (head: string, inner: string, ends: string) => `<div class="dq"><div class="dq-t">${head}</div>${inner}<div class="ends">${ends}</div></div>`;
    // Undo stands in the first line, at its end: in sight however long the rest gets, and where a question has only words, so that no choice comes under it.
    const back = n?.undo ? button('undo', 'Undo') : '';
    if (v.pick) {
      const face = (id: string) => { const q = room(d, id), f = q && photosOf(d, q)[0]; return `${f ? img(f, '') : ''}<b>${esc(q?.name ?? id)}</b>`; };
      // What else was not kept is said with it: the answer to this takes its place.
      return put(p('q', `<b>${esc(v.pick.what)} ${esc(v.pick.ask)}</b>`) + (v.note?.no?.length ? p('h', esc(v.note.what)) : ''), `<div class="pick who">${v.pick.rooms.map((id) => `<button type="button" data-meant="${esc(id)}">${face(id)}</button>`).join('')}</div>`, button('meant=""', 'None of them'));
    }
    if (shut(d, null) || (r && shut(d, r))) {
      const on = r && shut(d, r) ? r.level : d.floor?.shown ?? 0;
      return put(`${back}${p('q', `<b>${esc(`On the ${lower(floorName(on))} floor every wall of its building stands against another.`)}</b>`)}${d.floor ? p('h', 'Is the floor right?') : ''}`, d.floor ? `<div class="st"><p>${esc(d.floor.line)}</p>${steps(d, { ...v, id: '' })}</div>` : '', d.which ? link(d.which) : '');
    }
    // Over photos of no room there is nothing to ask, only what was just done to say; without a building there is that alone too.
    if (!r) return n && n.id !== 'floor' ? put(`${back}${p('q', `<b>${esc(n.what)}</b>`)}${p('h', v.state ? `${esc(v.state.words)}${v.state.act === 'again' ? ` ${RETRY}` : ''}` : esc(words([n.more, n.then])))}`, '', '') : '';
    if (!d.sides.length && !n && v.naming !== r.id) return '';
    const flat = !sorted(d), fix = change(d, r, 'Change', false);
    if (flat && v.naming === r.id) return put((n ? p('h', esc(n.what)) : '') + p('q', `<b>What is ${esc(lower(brief(d, r)))} called?</b>`), naming(r, 'p'), '');
    const ask = asks(v, r), next = nextOf(d, r), on = next ? `<a class="link" data-next="${esc(next.id)}" href="#${esc(next.id)}">Next: ${esc(lower(brief(d, next)))}</a>` : '';
    const state = v.state ? `${esc(v.state.words)}${v.state.act === 'again' ? ` ${RETRY}` : v.state.act === 'login' ? ` <a class="link" data-login href="/login/?next=${esc(encodeURIComponent(v.here))}">Log in again</a>` : ''}` : '';
    // The answer stands where the question stood, on as many lines, so that nothing under it moves; sun and score come with the site's word.
    const how = n ?? (flat ? { what: r.asked && d.sides.length ? stands(d, r) : r.name, more: sunny(r), then: r.line } : null);
    const receipt = how ? `${back}${p('q', `<b>${esc(how.what)}</b>`)}${p('h', state || esc(v.told || how.more))}${state ? '' : p('h', `${esc(how.then)}${v.fail && how.then === LATE ? ` ${RETRY}` : ''}`)}` : '';
    if (!open(d, v, r)) return how ? put(receipt, '', `${on}${flat ? fix : ''}`) : '';
    const { now, more } = offered(d, v, r), have = firm(r), likely = r.suggested.filter((k) => r.can.includes(k));
    const fresh = flat && d.photos.length > 0 && !d.rooms.some((q) => q.by === 'hand');
    const hint = v.told || (have.length ? `Now: ${ways(d, have)}.` : reason(r) ? reason(r) : likely.length && likely.length < r.can.length ? `Most likely ${ways(d, likely, 'or')}.` : fresh ? `Find its ${outside(r) ? 'view' : 'window'} in the photos.` : sorted(d) && !r.photos.length ? r.where ?? 'No photo shows it.' : '');
    const head = ask ? `${back}${sketch(d, r)}${n ? p('h', `${esc([n.what, n.more, n.then].filter(Boolean).join(' '))}${state ? ` ${state}` : ''}`) : ''}${p('q', `<b>${esc(question(d, r, v.adding))}</b>`)}${hint ? p('h', said(d, hint)) : ''}` : receipt;
    const choices = now.map((s) => { const by = suggests(d, r, s.key), is = have.includes(s.key); return `<button type="button" data-side="${esc(s.key)}" aria-pressed="${is}"${is && v.state && n ? ' class="going"' : ''}${is && v.adding ? ' disabled' : ''}><b>${esc(parted(s.looks))}</b><span><i style="transform:rotate(${s.az}deg)" aria-hidden="true"></i>${esc(called(d, s).replace('-', '\u2011'))}</span>${by ? `<em>${by}</em>` : ''}</button>`; }).join('');
    const kitchen = flat && has(r, 'kitchen') && !has(r, 'living') ? d.rooms.find((q) => has(q, 'living')) : null, denies = (flat && !has(r, 'living')) || r.denied, all = more ? button('all', `${more} more ${more === 1 ? 'side' : 'sides'}`) : '';
    const ends = !ask ? [all, have.length === 1 && r.can.length > 1 ? button('more', 'Also on another side') : '', on, flat && !n ? fix : '']
      : [waits(r) ? '' : button('keep', 'Keep it'), all, ...(v.adding ? [] : [...answers(d, r).map(([end, words]) => button(`end="${end}"`, esc(words))), flat ? fix : '', kitchen ? button(`join="${esc(kitchen.id)}"`, esc(`It is one room with the ${lower(brief(d, kitchen))}`)) : '',
        denies ? button(`out="${esc(r.id)}"`, esc(`It has no ${lower(brief(d, r))}`)) : ''])];
    return put(head, `<div class="pick${three(d, now) ? ' three' : ''}${alike(d) ? ' alike' : ''}" role="group" aria-label="${esc(question(d, r, v.adding))}">${choices}</div>`, ends.join(''));
  }

  // ---------------------------------------------------------------- the page
  /** What Undo takes back stands beside the word itself, unless the receipt of that very touch has it: whoever shows this without the note says that one does not see it there. */
  function undo(d: RoomsData, v: RoomsView): string {
    if (!d.last || (v.note?.undo && v.note.id === v.cur)) return '';
    const words = `${d.last.who ? `${d.last.who}: ` : ''}${d.last.words}`, face = `<span>Undo</span><small>${esc(words)}</small>`;
    return `<button type="button" class="un" data-undo aria-label="${esc(`Undo: ${words}`)}">${face}</button>${v.id ? `<noscript>${form(d, v, { do: 'undo', undo: d.at }, `<button class="un">${face}</button>`)}</noscript>` : ''}`;
  }
  function pills(d: RoomsData, v: RoomsView): string {
    const on = (id: string) => (id === v.cur ? ' aria-current="true"' : ''), more = (id: string, name: string, there: boolean) => (there ? jump(id, name, on(id)) : ''), O = sorted(d) ? others(d) : [];
    return `${shown(d).map((r) => jump(r.id, esc(brief(d, r)), `${waits(r) ? ` class="q" aria-label="${esc(`${brief(d, r)}, which side?`)}"` : ''}${on(r.id)}`)).join('')}${more('others', unpictured(d) ? 'Pictures' : 'Other photos', O.some((p) => p.in !== 'unsorted'))}${more('newer', 'New photos', O.some((p) => p.in === 'unsorted'))}${more('floor', 'Floor', d.sides.length > 0 && !!d.floor)}`;
  }
  /** What stays under the bar: why there are no sides, and what a person can do about it. */
  const stays = (d: RoomsData) => (d.why ? `<p>${esc(d.why)}</p>${d.which ? link(d.which) : ''}` : '');
  /** Which of its shapes the page has: by room or one list (`loose`), and whether there is a building to ask about (`bare`: none). */
  const shape = (d: RoomsData) => `rms${sorted(d) ? '' : ' loose'}${d.sides.length ? '' : ' bare'}`;
  /** About how high the home's tallest question gets on a phone, before anything can be measured: its words, its choices in their rows, and one row of links. */
  function tall(d: RoomsData): number {
    const of = (r: RoomShown) => {
      const { now } = offered(d, { all: false } as RoomsView, r), rows = Math.ceil(now.length / (three(d, now) ? 3 : 2)), high = three(d, now) && now.some((s) => wraps(s.looks) > 1) ? 64 : 50;
      return 57 + Math.max(60, 21 * Math.ceil(question(d, r, false).length / 46) + 19 * Math.ceil(reason(r).length / 54)) + rows * (high + 6) - 6 + (now.some((s) => suggests(d, r, s.key)) ? 14 : 0);
    };
    return d.sides.length ? Math.max(0, ...d.rooms.filter((r) => r.asked && r.can.length).map(of)) + (sorted(d) || !d.rooms.some((r) => r.asked) ? 0 : 38) : 0;
  }
  /** How much lower the list begins where its first room is asked its side: the question lies over the names and that much more, and hides nothing at the top. */
  const lid = (d: RoomsData, v: RoomsView) => { const r = room(d, v.cur); return sorted(d) && open(d, v, r) ? Math.max(0, tall(d) - 51) : 0; };
  /** The home as if nobody had answered yet: what is kept free for its question does not change with an answer. */
  const unasked = (d: RoomsData): RoomsData => ({ ...d, last: null, rooms: d.rooms.map((r) => ({ ...r, sides: [], guess: false, end: null, by: null, line: r.by === 'hand' ? '' : r.line })) });
  /** All of it, as the server sends it and the script finds it. The names of the rooms come before the question, as they are read. */
  function page(d: RoomsData, v: RoomsView, chevron: string): string {
    return `<div class="${shape(d)}" id="rooms-${esc(d.id)}" data-part="rooms" data-home="${esc(d.id)}" data-rooms style="--dk:${tall(d)}px;--pad:${lid(d, v)}px"><div class="rm-top"><header class="rm-bar"><a class="back" href="${esc(d.back.href)}">${chevron}${esc(d.back.words)}</a><h1>Rooms<small>${esc(d.name)}</small></h1><div class="rm-u">${undo(d, v)}</div></header>`
      + `<div class="rm-say">${stays(d)}${v.id && v.note ? `<p>${esc(words([v.note.what, v.note.more, v.note.then]))}</p>` : ''}</div><nav class="jump" aria-label="Rooms">${pills(d, v)}</nav><div class="side"><div class="mp" id="mp"></div><div class="dock" id="dock" tabindex="-1">${dock(d, v)}</div></div></div><div class="ls">${sections(d, v)}</div></div>`;
  }

  // ---------------------------------------------------------------- the map: its walls over the photo from the air, or over the official map
  const gap = (x: number, y: number, [, x1, y1, x2, y2]: WallLine) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - x1 - t * dx, y - y1 - t * dy); };
  interface Box { x: number; y: number; w: number; h: number }
  interface Spot extends Box { mx: number; my: number; cost: number }
  function cuts(b: Box, [, x1, y1, x2, y2]: WallLine): boolean {
    let a = 0, z = 1;
    for (const [p, q] of [[x1 - x2, x1 - (b.x - b.w / 2)], [x2 - x1, b.x + b.w / 2 - x1], [y1 - y2, y1 - (b.y - b.h / 2)], [y2 - y1, b.y + b.h / 2 - y1]] as Array<[number, number]>) {
      if (p === 0) { if (q < 0) return false; } else if (p < 0) a = Math.max(a, q / p); else z = Math.min(z, q / p);
    }
    return a <= z;
  }
  const near = (b: Box, l: WallLine) => Math.min(...([[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]] as Array<[number, number]>).map(([i, j]) => gap(b.x + (i * b.w) / 2, b.y + (j * b.h) / 2, l)));
  /** Where each side's name goes: nearest to its own wall of all walls, over none and over no other name; outside the building, or on it where a courtyard
   *  leaves no room. A name with no such place is left out: the choices name every side, and its wall still takes a touch. */
  function names(d: RoomsData, free: SideNow[], walls: WallLine[], f: MapFrame): Map<string, Spot> {
    const W = f.w, H = f.h, taken: Box[] = [...(d.ground ? [f.lid ? { x: 78, y: H - 28, w: 166, h: 50 } : f.small ? { x: W - 58, y: 26, w: 126, h: 44 } : { x: W - 78, y: 28, w: 166, h: 50 }] : []), { x: W - 19, y: H - 23, w: 26, h: 34 }, ...(d.ground ? [{ x: W / 2, y: H - 24, w: W, h: 48 }] : [])];
    const at = new Map<string, Spot>(), run = (l: WallLine) => Math.hypot(l[3] - l[1], l[4] - l[2]), long = (s: SideNow) => Math.max(0, ...walls.filter((l) => l[0] === s.key && l[5]).map(run));
    for (const s of [...free].sort((a, b) => Number(b.court) - Number(a.court) || long(a) - long(b))) {
      const [w, h] = f.size(called(d, s)), own = walls.filter((l) => l[0] === s.key && l[5]), them = walls.filter((l) => l[0] !== s.key), longest = [...own].sort((a, b) => run(b) - run(a)).slice(0, 3);
      let best: Spot | null = null;
      for (const strict of [true, false]) {
        longest.forEach((l, i) => {
          for (const part of [0.5, 0.25, 0.75]) for (const inside of [0, 180]) for (const turn of [0, 25, -25, 50, -50, 75, -75]) for (let off = f.small ? 8 : 12; off <= 170; off += 8) {
            const cost = off + Math.abs(turn) * 0.3 + (inside ? 12 : 0) + (part === 0.5 ? 0 : 7) + i * 14;
            if (best && cost >= best.cost) break;
            const a = ((s.az + inside + turn) * Math.PI) / 180, ux = Math.sin(a), uy = -Math.cos(a), mx = l[1] + (l[3] - l[1]) * part, my = l[2] + (l[4] - l[2]) * part, away = (Math.abs(ux) * w) / 2 + (Math.abs(uy) * h) / 2 + off;
            const b: Spot = { x: mx + ux * away, y: my + uy * away, w, h, mx, my, cost };
            if (b.x - w / 2 < 4 || b.x + w / 2 > W - 4 || b.y - h / 2 < f.lid + 4 || b.y + h / 2 > H - 4 || taken.some((o) => Math.abs(o.x - b.x) < (o.w + w) / 2 + 4 && Math.abs(o.y - b.y) < (o.h + h) / 2 + 4)) continue;
            if (walls.some((q) => cuts({ ...b, w: w + 6, h: h + 6 }, q))) continue;
            if (them.length && Math.min(...them.map((q) => near(b, q))) < Math.min(...own.map((q) => near(b, q))) + (strict ? 3 : -4)) continue;
            best = b;
            break;
          }
        });
        if (best) break;
      }
      if (best) { taken.push(best); at.set(s.key, best); }
    }
    return at;
  }
  /** The photo from the air behind the walls: the site's own tiles, one zoom finer than the drawing (tiles.ts `deeper`). `px`: the pixels of a decimetre, `hx` and
   *  `hy` where the home's point stands. The walls are drawn on Belgium's grid, whose north is up to 1.4 degrees off the tiles' (map/lambert.ts gridTurn). */
  function tiles(g: { lat: number; lon: number }, px: number, hx: number, hy: number, W: number, H: number): string {
    const lat = (g.lat * Math.PI) / 180, around = 40075016.686 * Math.cos(lat), z = Math.max(14, Math.min(20, Math.floor(Math.log2((around / 256) * px * 10) + 1))), n = 2 ** z, size = (around / n) * 10 * px;
    const u = ((g.lon + 180) / 360) * n, w = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n, out: string[] = [], turn = 0.7716 * (g.lon - 4.36749), spare = Math.max(W, H) * 0.03;
    for (let y = Math.floor(w - (hy + spare) / size); y <= w + (H - hy + spare) / size; y++) for (let x = Math.floor(u - (hx + spare) / size); x <= u + (W - hx + spare) / size; x++) {
      out.push(`<image href="/tiles/aerial/${z}/${x}/${y}" x="${(hx + (x - u) * size).toFixed(2)}" y="${(hy + (y - w) * size).toFixed(2)}" width="${(size + 0.4).toFixed(2)}" height="${(size + 0.4).toFixed(2)}" preserveAspectRatio="none"/>`);
    }
    return `<g transform="rotate(${(-turn).toFixed(3)} ${hx.toFixed(1)} ${hy.toFixed(1)})">${out.join('')}</g>`;
  }
  /** The map as it stands, for the room in question. `under`: what lies under its walls, which only its frame changes; `over`: the walls and their names;
   *  `walls`: for a finger. A wall that is built against on that room's floor is a thin line without a name. */
  function chart(d: RoomsData, v: RoomsView, f: MapFrame): { under: string; over: string; walls: WallLine[]; cls: string } {
    const now = room(d, v.cur), r = now?.asked ? now : null, can = r ? r.can : [...new Set(d.rooms.flatMap((q) => q.can))], up = r ? r.level : Math.max(0, ...d.rooms.filter((q) => q.asked).map((q) => q.level)), g = d.ground, W = f.w, H = f.h, left = H - f.lid;
    const free = d.sides.filter((s) => can.includes(s.key)), all = d.sides.flatMap((s) => s.walls), ws = all.length ? all : [[-60, -60, 60, 60]];
    const xs = ws.flatMap((w) => [w[0]!, w[2]!]), ys = ws.flatMap((w) => [w[1]!, w[3]!]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, padX = f.small ? 84 : 112, padY = f.small ? 40 : 90;
    // Pixels a decimetre: some 70 m across, so what each side looks on is in it, and never farther out than what is drawn reaches.
    const px = Math.max(Math.max(W, H) / (2 * Math.max(300, g?.reach ?? 900)), Math.min((W - 2 * padX) / Math.max(80, x1 - x0), (left - 2 * padY) / Math.max(80, y1 - y0), W / 700), 0.02);
    const X = (x: number) => W / 2 + (x - cx) * px, Y = (y: number) => f.lid + left / 2 - (y - cy) * px + (f.small ? 6 : 0), ring = (q: number[]) => `${q.reduce((o, n, i) => o + (i % 2 ? `${Y(n).toFixed(1)} ` : `${i ? 'L' : 'M'}${X(n).toFixed(1)} `), '')}z`;
    // Bits under 4 m stand on other faces of the building: they are left out where the side has a longer wall. Pieces that touch are one wall.
    const open_ = (w: number[]) => d.house || (w[4] ?? 0) <= up, meet = (a: number[], b: number[]) => [0, 2].some((i) => [0, 2].some((j) => Math.hypot(a[i]! - b[j]!, a[i + 1]! - b[j + 1]!) < 2)), long = (w: number[]) => Math.hypot(w[2]! - w[0]!, w[3]! - w[1]!);
    const whole = (s: SideNow): number[][] => { const its = s.walls.filter(open_), run = (w: number[]) => its.reduce((n, q) => n + (q === w || meet(q, w) ? long(q) : 0), 0), most = its.some((w) => run(w) >= 40); return s.walls.filter((w) => !most || !open_(w) || run(w) >= 40); };
    const walls = d.sides.flatMap((s) => whole(s).map((w): WallLine => [s.key, X(w[0]!), Y(w[1]!), X(w[2]!), Y(w[3]!), can.includes(s.key) && open_(w)])), ask = open(d, v, r), air = f.air && !!g, fat = f.small ? 6 : 8;
    const on = (k: string) => !!r && firm(r).includes(k), hinted = r ? r.suggested.filter((k) => can.includes(k)) : [], dim = (k: string) => ask && hinted.length > 0 && !firm(r!).length && !hinted.includes(k), path = (k: string, is: boolean) => walls.filter((l) => l[0] === k && l[5] === is).map((l) => `M${l[1].toFixed(1)} ${l[2].toFixed(1)}L${l[3].toFixed(1)} ${l[4].toFixed(1)}`).join('');
    const map = !g ? '' : `${g.streets.map((q) => `<path class="st" fill-rule="evenodd" d="${q.map(ring).join('')}"/>`).join('')}${g.houses.map((q) => `<path class="bd" d="${ring(q)}"/>`).join('')}${g.home.map((q) => `<path class="me" d="${ring(q)}"/>`).join('')}`;
    const at = names(d, free, walls, f), svg = (cls: string, inner: string) => `<svg class="${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false">${inner}</svg>`;
    const lead = free.map((s) => { const b = at.get(s.key); return b ? `<path class="ld" d="M${b.mx.toFixed(1)} ${b.my.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}"/>` : ''; }).join('');
    const line = (cls: string, k: string, thick: number, to: string) => (to ? `<path class="${cls}" data-k="${esc(k)}" stroke-width="${thick}" d="${to}"/>` : '');
    const drawn = `${free.length ? d.sides.map((s) => line('no', s.key, 3, path(s.key, false))).join('') : ''}${free.map((s) => `${air ? line('wb', s.key, fat + 4, path(s.key, true)) : ''}${line(`w${on(s.key) ? ' on' : ''}${dim(s.key) ? ' dim' : ''}`, s.key, on(s.key) ? fat + 2 : fat, path(s.key, true))}`).join('')}`;
    // A name is a second way to what the choices beside it do, by finger or mouse: the keyboard and a reader have the choices.
    const label = free.map((s) => { const b = at.get(s.key); return !b ? '' : `<span class="lb${on(s.key) ? ' on' : ''}${r ? ' can' : ''}" data-wall="${esc(s.key)}" style="left:${b.x.toFixed(0)}px;top:${b.y.toFixed(0)}px" aria-hidden="true">${esc(called(d, s))}</span>`; }).join('');
    const by = g ? '<span class="by">' + (air ? 'Bron: Luchtopnamen Digitaal Vlaanderen, ' : '') + 'Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen</span>' : '';
    return { under: svg('gr', `${map}${air ? tiles(g!, px, X(0), Y(0), W, H) : ''}`), over: `${svg('wl', lead + drawn)}${label}<span class="north" aria-hidden="true">N</span>${by}`, walls, cls: `mp${air ? ' air' : ''}${ask ? ' asks' : ''}${f.lid ? ' full' : ''}` };
  }
  const bases = (air: boolean, small: boolean) => `<div class="mp-t" role="group" aria-label="What lies under it">${([['air', small ? 'Air' : 'From the air', air], ['map', 'Map', !air]] as const).map(([k, t, is]) => `<button type="button" data-base="${k}" aria-pressed="${is}">${t}</button>`).join('')}</div>`;

  // ---------------------------------------------------------------- a photo, large
  function large(d: RoomsData): string {
    const all = inOrder(d);
    return `<header><button type="button" class="link" data-x>‹ Rooms</button><h2><span></span><small></small></h2><em></em></header><div class="film" tabindex="0" role="group" aria-label="Photos">${all.map((n) => { const r = wide(photo(d, n)!); return `<div class="pg${r ? '' : ' any'}" data-n="${n}" style="--r:${(r ?? 1.5).toFixed(3)}"></div>`; }).join('')}</div>${
      all.length > 1 ? '<button type="button" class="nx l" data-by="-1" aria-label="The photo before">‹</button><button type="button" class="nx r" data-by="1" aria-label="The next photo">›</button>' : ''}<div class="vw-f"><p></p><span></span></div><div class="vw-d"></div>`;
  }
  /** What is said of a photo in view: its number, where it is, what is outside, and the way to put it elsewhere. */
  function look(d: RoomsData, n: number): { name: string; place: string; words: string; move: string; img: string } {
    const p = photo(d, n)!, now = room(d, p.in), to = ranked(d).filter((q) => q !== now && (q.photos.length || q.asked || q.from === 'hand')).map((q): [string, string] => [q.id, q.name]);
    const none: Array<[string, string]> = [...(d.shows === 'several homes' && p.in !== 'elsewhere' ? [['elsewhere', OTHER.elsewhere!] as [string, string]] : []), ...(now ? [['unclear', 'No room of this home'] as [string, string]] : [])];
    return { name: `Photo ${n}`, place: p.in === 'unsorted' || nobodys(p) ? '' : placeOf(d, p), words: under(d, p, false, true), img: img(p, `Photo ${n}, ${nobodys(p) ? 'a drawing' : lower(placeOf(d, p))}`),
      move: pick(p.in === 'unsorted' || p.in === 'unclear' ? 'Which room is this?' : 'Wrong room?', `${options(to)}<optgroup label="A new room">${options(types('', 'new:'))}</optgroup>${options(none)}`, 'move', String(n), `Photo ${n} is of`) };
  }

  // ---------------------------------------------------------------- a touch: marked before the site has it, and what it did
  /** The name a room gets by its use, with the first number that is free: "Bedroom 3", "Terrace 2". */
  function fresh(d: RoomsData, is: string[], not?: RoomShown | null): string {
    const name = TYPES.find(([k]) => k === is.join(','))?.[1] ?? TYPES.find(([k]) => is.includes(k))?.[1] ?? 'Another room', there = (t: string) => d.rooms.some((r) => r.id !== not?.id && first(r).toLowerCase() === t.toLowerCase());
    if (!there(name) && !there(`${name} 1`)) return name;
    let n = 2;
    while (there(`${name} ${n}`)) n++;
    return `${name} ${n}`;
  }
  /** "Living room and kitchen", said of one of the two while the home has just one of the other: they are one room, which is a join, and one Undo makes two of it again. */
  function asOne(d: RoomsData, t: PageTouch): PageTouch {
    const r = t.do === 'is' && t.is.includes('living') && t.is.includes('kitchen') ? room(d, t.room) : null, lives = !!r && has(r, 'living');
    const rest = !r || lives === has(r, 'kitchen') ? [] : d.rooms.filter((q) => q !== r && has(q, lives ? 'kitchen' : 'living') && !(lives && has(q, 'living')));
    return rest.length !== 1 ? t : lives ? { do: 'join', room: rest[0]!.id, into: r!.id } : { do: 'join', room: r!.id, into: rest[0]!.id };
  }
  const blank = (d: RoomsData, id: string, is: Kind[], photos: number[]): RoomShown => ({ id, is, name: fresh(d, is), floor: null, m2: null, from: 'hand', photos, where: null, seen: null, says: null, light: null, asked: is.some((k) => ASKED.includes(k)), level: d.floor?.shown ?? 0, denied: false,
    can: d.rooms.find((r) => r.asked)?.can ?? [], sides: [], guess: false, closed: [], suggested: [], ad: [], by: null, end: null, sure: null, left: null, line: '', sun: null, counted: null, plan: false });
  /** The home as it will stand once a touch is kept, as far as the page can say it by itself: the sun and the score come with the answer. */
  function marked(d: RoomsData, t: PageTouch): RoomsData {
    const now = laid(d, t), id = t.do === 'move' ? t.to : t.do === 'add' ? t.id : 'room' in t ? t.room : null, r = room(d, id) ?? room(now, id);
    const words = t.do === 'floor' ? 'floor' : t.do === 'name' ? 'a name' : t.do === 'move' ? `photo ${d.photos.find((p) => key(p) === t.photo)?.n ?? ''}` : r ? lower(r.name) : '';
    return now === d ? d : { ...now, last: { words, room: id, who: null } };
  }
  function laid(d: RoomsData, t: PageTouch): RoomsData {
    const line = LATE, one = (id: string, to: Partial<RoomShown>) => ({ ...d, rooms: d.rooms.map((r) => (r.id === id ? { ...r, ...to } : r)) }), anew = { closed: [], guess: false, left: null, denied: false, sure: null, sun: null, line };
    if (t.do === 'sides') return one(t.room, { ...anew, sides: t.sides, by: t.sides.length ? 'hand' : null, end: null });
    if (t.do === 'end') return one(t.room, { ...anew, sides: [], by: 'hand', end: t.end });
    if (t.do === 'name') return one(t.room, { name: t.name });
    if (t.do === 'is') return one(t.room, { is: t.is, name: fresh(d, t.is, room(d, t.room)), asked: t.is.some((k) => ASKED.includes(k)), sun: null });
    if (t.do === 'join') {
      const a = room(d, t.into), b = room(d, t.room);
      if (!a || !b) return d;
      const is = [...new Set([...a.is, ...b.is])], own = a.by === 'hand' || !b.sides.length || (b.guess && firm(a).length) ? a : b;
      return { ...d, photos: d.photos.map((p) => (p.in === b.id ? { ...p, in: a.id } : p)), rooms: d.rooms.filter((r) => r !== b).map((r) => (r === a ? { ...a, is, name: is.includes('living') && is.includes('kitchen') ? 'Living room and kitchen' : a.name, photos: [...a.photos, ...b.photos], sides: own.sides, guess: own.guess, by: own.by, end: own.end, sun: null, line } : r)) };
    }
    if (t.do === 'out') return { ...d, rooms: d.rooms.filter((r) => r.id !== t.room), photos: d.photos.map((p) => (p.in === t.room ? { ...p, in: 'unclear' } : p)) };
    if (t.do === 'add') return room(d, t.id) ? d : { ...d, rooms: [...d.rooms, blank(d, t.id, t.is, [])] };
    if (t.do === 'move') {
      const p = d.photos.find((q) => key(q) === t.photo), make = t.to.startsWith('new:'), to = make ? t.id ?? '' : t.to;
      if (!p) return d;
      const rooms = d.rooms.map((r) => ({ ...r, photos: r.id === to ? [...r.photos.filter((n) => n !== p.n), p.n] : r.photos.filter((n) => n !== p.n) }));
      return { ...d, photos: d.photos.map((q) => (q === p ? { ...q, in: to } : q)), rooms: make && !room(d, to) ? [...rooms, blank(d, to, [t.to.slice(4) as Kind], [p.n])] : rooms };
    }
    return t.do === 'floor' && d.floor ? { ...d, floor: { ...d.floor, shown: t.floor, line: `${floorName(t.floor)}. Not saved yet` } } : d;
  }
  /** What a change did to the home's score, in words. */
  function moved(was: number | null, now: number | null): string {
    // The sun's score, said so: the home's own page has the judge's, which is of 100 too.
    if (now === null) return 'It has no sun score until its living room has a side.';
    return was === null ? `This home now has a sun score: ${now} of 100.` : now === was ? `The sun score stays at ${now} of 100.` : `The sun score is ${now} of 100, was ${was}.`;
  }
  /** Where a photo of no room stands on the page. */
  const apart = (p: Photo) => (p.in === 'unsorted' ? 'newer' : 'others');
  const counts = (r: RoomShown) => has(r, 'living') || has(r, 'kitchen') || has(r, 'bedroom') || outside(r);
  /** How a room stands, as its receipt begins. */
  const stands = (d: RoomsData, r: RoomShown) => `${brief(d, r)}: ${r.sides.length ? `${r.guess ? `${likely(r)} ` : ''}${ways(d, r.sides)}.` : r.end ? 'side not known.' : 'which side?'}`;
  const words = (w: string[]) => w.filter(Boolean).join(' ');
  /** What a touch did, in words, and the room to go to: the page before it and after. `id`: the room it was of, as it is called now. `note` null: there
   *  is nothing to say beside what the page shows. */
  function did(t: PageTouch, was: RoomsData, now: RoomsData, id: string | null): Told {
    const again = was.of !== now.of, scored = was.score === now.score || again ? '' : moved(was.score, now.score), r = room(now, id), old = 'room' in t ? room(was, t.room) : null, own = now.at !== was.at && !!now.last && !now.last.who;
    const note = (at: string, what: string, more = '', then = '', side = false): Told => { const last = again ? 'Its photos were sorted by room meanwhile.' : then; return { note: { id: at, what, more, then: last, side, undo: own }, to: at, said: words([what, more, last]) }; };
    const nothing = (said = 'Saved', to: string | null = null): Told => ({ note: null, to, said });
    if (t.do === 'sides') return r ? note(r.id, stands(now, r), sunny(r), counts(r) ? moved(was.score, now.score) : '', true) : nothing();
    if (t.do === 'end') return r ? note(r.id, stands(now, r), counts(r) ? 'It is left out of the score.' : '', scored, true) : nothing();
    if (t.do === 'name') return r && old && r.name !== old.name ? note(r.id, `${brief(was, old)} is now called ${r.name}.`) : nothing('', r?.id ?? null);
    if (t.do === 'is') return r && old ? note(r.id, `${brief(was, old)} is now ${lower(r.name)}.`, sunny(r), scored) : nothing();
    if (t.do === 'join') {
      const both = [room(was, t.into), old].filter((q): q is RoomShown => !!q);
      return r ? note(r.id, words([`${cap(list(both.map((q) => lower(brief(was, q)))))} are now one room.`, r.sides.length ? `${cap(ways(now, r.sides))}.` : '']), '', scored) : nothing();
    }
    if (t.do === 'out') {
      // On to the next room with photos, where its own stood; one that had none leaves the list as it is.
      const S = shown(was), i = S.findIndex((q) => q.id === t.room), near = [...S.slice(i + 1), ...S.slice(0, Math.max(0, i)).reverse()].map((q) => room(now, q.id)).filter((q): q is RoomShown => !!q), next = near.find((q) => q.photos.length) ?? near[0] ?? opens(now);
      return old && next ? { ...note(next.id, `${brief(was, old)} is taken out.`, old.photos.length && sorted(now) ? 'Its photos are under Other photos.' : '', scored), stay: !old.photos.length || !next.photos.length } : nothing('Saved', next?.id ?? null);
    }
    if (t.do === 'add') return r ? note(r.id, `${brief(now, r)} is added.`) : nothing();
    if (t.do === 'move') {
      const p = now.photos.find((q) => key(q) === t.photo), into = p ? room(now, p.in) : null;
      if (!p) return nothing();
      const what = `Photo ${p.n} is now ${into ? `in ${lower(brief(now, into))}` : p.in === 'elsewhere' ? 'of another flat' : 'of no room'}.`;
      return sorted(now) ? { ...note(into?.id ?? apart(p), what, '', scored), photo: p.n } : nothing(what);
    }
    if (t.do === 'floor') return now.floor ? { note: { id: 'floor', what: '', more: '', then: scored, side: false, undo: false }, to: null, said: words([`${floorName(now.floor.shown)} floor.`, scored]) } : nothing();
    return t.do === 'undo' ? taken(was, now, scored) : nothing();
  }
  /** What Undo took back: by what is another now than it was. */
  function taken(was: RoomsData, now: RoomsData, scored: string): Told {
    if (now.at === was.at && now.last?.words === was.last?.words) return { note: null, to: null, said: 'Nothing was taken back: it had changed since.' };
    const what = was.last?.words ?? '', say = (at: string | null, t: string, more = '', side = false): Told => ({ note: { id: at ?? '', what: t, more, then: scored, side, undo: false }, to: at, said: words([t, more, scored]), stay: !at });
    if (was.of !== now.of) return say(room(now, now.last?.room)?.id ?? null, `Taken back: ${what}.`);
    if (what === 'building') return say(null, 'Taken back: its building. Its rooms have their sides again.');
    if (now.floor && was.floor && now.floor.shown !== was.floor.shown) return say('floor', `Taken back. ${floorName(now.floor.shown)} floor again.`);
    // Of several that changed at once the one it was of: the others are somebody else's.
    const other = (q: RoomShown) => { const o = room(was, q.id); return !!o && (o.name !== q.name || o.is.join() !== q.is.join() || o.sides.join() !== q.sides.join() || o.end !== q.end); }, last = room(now, was.last?.room), own = last && other(last) ? last : null;
    const mine = (all: RoomShown[]) => (own ? undefined : all.find((q) => q.id === was.last?.room) ?? all[0]), back = mine(now.rooms.filter((r) => !room(was, r.id))), gone = mine(was.rooms.filter((r) => !room(now, r.id)));
    const p = own ? undefined : now.photos.find((q) => was.photos.some((o) => o.n === q.n && o.in !== q.in)), into = p ? room(now, p.in) : null;
    if (back) return say(back.id, `Taken back. ${brief(now, back)} is there again.`);
    const at = p && sorted(now) ? into?.id ?? apart(p) : null, its = p ? { photo: p.n } : {};
    if (gone) return { ...say(at, `Taken back. ${brief(was, gone)} is not there any more.`), ...its };
    if (p) return { ...say(at, `Taken back. Photo ${p.n} is ${into ? `in ${lower(brief(now, into))}` : lower(OTHER[p.in] ?? 'of no room')} again.`), ...its };
    const r = own ?? now.rooms.find(other), o = r && room(was, r.id);
    if (!r || !o) return say(room(now, was.last?.room)?.id ?? null, `Taken back: ${what}.`);
    if (o.is.join() !== r.is.join()) return say(r.id, `Taken back: ${what}. It is ${lower(r.name)} again.`);
    if (o.name !== r.name) return say(r.id, `Taken back: ${what}. It is called ${r.name} again.`);
    if (waits(r)) return { ...say(r.id, `Taken back: ${lower(brief(now, r))}.`), said: `Taken back. ${stands(now, r)}` };
    return say(r.id, `Taken back. ${r.sides.length ? `${brief(now, r)} is ${ways(now, r.sides)} again.` : stands(now, r)}`, sunny(r), true);
  }
  /** Of what was taken back one after the other each is named (`all`): only the last one's words stand there else. */
  function inARow(q: Told, all: string[]): Told {
    const names = [...new Set(all)], say = (t: string) => (names.length < 2 ? t : t.replace(/^(Taken back|Undo)(?:: [^.]*)?\./, `$1: ${names.join(', then ')}.`));
    return q.note ? { ...q, note: { ...q.note, what: say(q.note.what) }, said: say(q.said) } : q;
  }
  /** The room of now that a room of an earlier reading is: the one with most of its photos, else the first of its kind. */
  function heir(was: RoomsData, now: RoomsData, id: string | null): RoomShown | null {
    const old = room(was, id), its = old ? old.photos.map((n) => photo(was, n)).map((p) => p && key(p)) : [], shared = (r: RoomShown) => r.photos.filter((n) => its.includes(key(photo(now, n)!))).length;
    const best = old && ranked(now).map((r) => ({ r, n: shared(r) })).sort((a, b) => b.n - a.n)[0];
    return best?.n ? best.r : (old && ranked(now).find((r) => main(r) === main(old))) ?? null;
  }
  /** Which rooms of now a touch may have meant, when the site could not tell: those of the kind it was about, which the touch says itself (`seen`), for the
   *  page may know the new rooms only. Null: there are none, and only the words are left. */
  function meant(t: PageTouch, was: RoomsData, now: RoomsAnswer, not: string, seen?: Seen): RoomsPick | null {
    const of = t.do === 'move' ? 'to' : t.do === 'join' && now.room ? 'into' : 'room', id = (t as Partial<Record<typeof of, string>>)[of], old = (of === 'room' ? seen?.was : seen?.into) ?? room(was, id);
    const all = old && !(t.do === 'move' && !now.photos.some((p) => key(p) === t.photo)) ? ranked(now).filter((r) => main(r) === main(old) && !(of === 'into' && r.id === now.room)) : [];
    return all.length ? { what: not, ask: t.do === 'sides' && t.sides.length ? `Which one looks ${ways(now, t.sides)}?` : of === 'into' ? 'Which one is it one with?' : 'Which one do you mean?', rooms: all.map((r) => r.id), of } : null;
  }

  // ---------------------------------------------------------------- a press, and whether it means what stands there
  const SEEN = 700, THUMB = 1200, PLACE = 24;   // ms until one has seen what came; ms until a thumb that stays means that and not what it pressed there before; px that are one place to a hand
  /** Whether a press counts: a press may bring something else under the finger, and the next one then means what stood there before. So two on one place
   *  within 700 ms are one; nothing on the question or the map counts for 700 ms after it became another (`turned`); and what has come there under a
   *  hand that stayed takes no press of it, of a thumb for 1.2 s and of a mouse until it was elsewhere. − and + are made to be pressed again and again. */
  function meantIt(p: Press, last: PressBefore | null, turned: number): boolean {
    const since = last ? p.at - last.at : Infinity, same = last?.on === p.on, stayed = !!last && (p.by === 'key' || last.by === 'key' ? p.by === last.by && same : Math.hypot(p.x - last.x, p.y - last.y) <= PLACE);
    if (/^step/.test(p.on) && last && /^step/.test(last.on)) return true;
    if ((stayed && since < SEEN) || (p.asks && p.at - turned < SEEN)) return false;
    return !p.asks || !stayed || same || (p.by === 'mouse' ? !!last!.left : since >= THUMB) || (p.on.startsWith(last!.on + ' of ') && p.at - turned >= THUMB);   // a wall asks, and pressed again it answers
  }

  return { TYPES, OTHER, FIVE, esc, lower, cap, start, list, floorName, room, photo, key, sorted, unpictured, ranked, shown, likely, waits, asks, open, shut, brief, titled, main, named, opens, others, photosOf, inOrder, drawings, round, called, ways, facing, offered, fields, read, wide, img, page, shape, stays,
    undo, pills, dock, question, nextOf, sections, tall, unasked, chart, bases, gap, large, look, asOne, marked, moved, did, inARow, heir, meant, meantIt };
}
export type RoomsKit = ReturnType<typeof roomsKit>;
