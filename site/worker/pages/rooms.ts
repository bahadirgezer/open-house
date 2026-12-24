// The rooms of a home (/p/{id}/rooms): its photos room by room, which way each room faces, and what a person says of either. What stands of a home
// is lib/sun.ts's and lib/rooms.ts's; here it is put in words for one reader (dataOf), and the kit that draws it on the phone after a touch
// (map/rooms-kit.ts) draws the page from that. Without script every touch is a form, and the page comes back at its room. Which building
// it is, is asked on a page of its own (which-building.ts).

import type { Env } from '../env.ts';
import { crewOf, type Crew } from '../crew.ts';
import { hinted, pageHunt, tagOf, type Who } from '../people.ts';
import { hintOf } from '../shown.ts';
import { CHEVRON_LEFT, clock, dayMonth, json, notFound, page, place, seeOther, sinceDay, streetLine, text } from '../lib/html.ts';
import { isSided, saidAt, type RoomNow, type RoomsData, type Seen } from '../lib/rooms.ts';
import { NO_SCRIPT, ROOMS_CSS } from '../lib/rooms-style.ts';
import { K, keyOf, onStreet, saveTouch, sideOf, sunOf, worthOf, type Floor, type Sun, type Touched } from '../lib/sun.ts';
import { roomsKit, type PageTouch, type RoomsAnswer, type RoomsNote, type RoomsView } from '../map/rooms-kit.ts';
import { mergedInto } from '../store.ts';
import { railState } from './settings.ts';
import { homeHuntOf } from './strip.ts';
import { asksWhich, capital, hasOthers, lower, people, picking, roomsHref, setBy, whoSet, whyNoSides } from './which-building.ts';

export const R = roomsKit();

/** For whom a home's rooms are put in words. `crew`: their hunt, for the names of others; `tag`: the hunt they came from; `ad`: the address of an ad of the home that is still up. */
export interface Reader { me: string; crew?: Crew; tag?: string; ad: string | null }

// ---------------------------------------------------------------- who said what, in words

/** A person as the reader knows them: "you", a name in their hunt; null: nobody they know. */
const nameOf = (id: string | null, o: Reader): string | null => (id === null ? null : id === o.me ? 'you' : o.crew?.mates.find((m) => m.id === id)?.name || null);
const whoSaid = (id: string | null, o: Reader): string => `${nameOf(id, o) ?? 'somebody'} said`;

const inSentence = (floor: number) => lower(K.floorName(floor));
/** Who says a floor that no person set, and which: "the ad says 3rd". */
const saysFloor = (from: Floor['from'], floor: number) => `${from === 'box' ? 'its box number says' : from === 'photos' ? 'its photos suggest' : 'the ad says'} ${inSentence(floor)}`;
/** "1st floor, from the ad"; where nobody says it, which one the hours are for, and why not the one its ad states: one its building does not have mostly means another
 *  building, and one on which a side that a person chose is built against is not the home's. `noun`: '' where the word floor stands beside it. */
export function floorLine(s: Sun, o: Reader, noun = ' floor'): string {
  const name = `${K.floorName(s.shown)}${noun}`, { from, ad, not } = s.floor, told = s.said.ad ?? s.said.floor;
  if (from === 'hand') return `${name}, set by ${nameOf(whoSet(s, 'floor'), o) ?? 'hand'}${told !== null && told !== s.shown ? `. ${capital(saysFloor(s.said.from, told))}` : ''}`;
  if (from === 'ad' && ad !== undefined) return `${name}, the building’s highest. The ad says ${inSentence(ad)}`;
  if (from) return `${name}, from ${{ ad: 'the ad', box: 'its box number', photos: 'its photos' }[from]}`;
  const chose = s.standing.rooms.some((r) => r.by === 'hand' && r.who !== o.me) ? 'a side chosen by hand' : 'a side you chose';
  return `${not ? `${capital(saysFloor(not.from, not.floor))}, but ${chose} is built against there` : ad !== undefined ? `The ad says ${inSentence(ad)}, but this building has no ${inSentence(ad)} floor` : 'Not in the ad'}. Shown for the ${lower(name)}`;
}

const keysOf = (s: Sun, sides: number[]): string[] => sides.map((n) => keyOf(s.sides[n]!));
const same = (a: number[], b: number[]) => a.length === b.length && a.every((n) => b.includes(n));
const told = (t: string) => t.trim().replace(/[.\s]+$/, '');
/** What the program says of a room its reader said nothing of (house/sun/orient.py, kept): no news of one without a photo. */
const UNSEEN = 'No photo shows which side it is on.';
/** Whether there is a photo that might show its side: one of its own, or, of a home nobody has read, any. */
const pictured = (d: RoomsData, r: { photos: number[] }) => (R.sorted(d) ? r.photos : d.photos).length > 0;
/** Who says on which side a room is and why, or what is open about it: whole, as the page prints it. `d`: the home as the page has it, for the names of its sides. */
function lineOf(s: Sun, r: RoomNow, d: RoomsData, o: Reader): string {
  const n = r.note, join = (...t: Array<string | false | null | undefined>) => t.filter(Boolean).join(' '), its = (sides: number[], and = 'and') => R.ways(d, keysOf(s, sides), and);
  const says = r.says ? `The ad says: ${told(r.says)}.` : '', ad = n?.says.length ? R.list([...new Set(n.says.map((a) => lower(K.way(a))))]) : '', adSays = ad ? `The ad says ${ad}.` : '';
  if (!isSided(r.is)) return join(r.seen && `${capital(told(r.seen))}.`, says);
  if (!s.sides.length) return says;
  const shut = (sides: number[]) => `on the ${inSentence(r.level)} floor ${sides.length > 1 ? 'those sides are' : 'that side is'} built against`, words = n?.how === 'words' && !n.photos.length, pics = R.drawings(d) ? 'drawings' : 'photos', seen = pictured(d, r);
  if (r.closed.length && !r.sides.length) return `${capital(whoSaid(r.who, o))} ${its(r.closed)}. ${capital(shut(r.closed))}.`;
  if (r.end) return `${r.end === 'none' ? `None of the walls fits${seen ? ' its photos' : ''}` : seen ? `Its ${pics} don’t show it` : 'Not known'}, ${whoSaid(r.who, o)}.`;
  if (r.by === 'hand') return join(`Set by ${nameOf(r.who, o) ?? 'hand'}.`, r.suggested.length && !words ? !same(r.suggested, r.sides) && `The ${pics} suggested ${its(r.suggested)}.` : !!r.ad.length && !same(r.ad, r.sides) && adSays);
  const all = people(s), denied = r.denied && `${all.length === 1 ? capital(whoSaid(all[0]!, o)) : 'Somebody said'} this home has none${r.photos.length ? `, but photo ${r.photos[0]} shows one` : ''}.`;
  if (r.by === 'map') return join(denied, 'From the map: the side away from the street.');
  if (r.sides.length && !r.guess) return join(denied, n?.why || `Seen in ${seen ? 'its' : 'the'} ${pics}.`, n?.ad === 'differs' ? adSays : n?.ad === 'agrees' && !/\bads?\b/i.test(n.why) && 'The ad says so too.');
  if (denied) return denied;
  // A side that is built against on the floor shown is said to be: then it is the floor that may be wrong.
  const off = [...new Set((n?.sides ?? []).map((k) => sideOf(k, s.sides)))].filter((i) => i >= 0 && !r.can.includes(i)), source = words ? 'the ad' : `${seen ? 'its' : 'the'} ${pics}`;
  if (n && r.left !== 'missing' && !r.suggested.length && off.length) return join(`${capital(source)} ${words ? 'says' : 'show'} ${its(off)}, but ${shut(off)}.`, n.why);
  if (n && r.left === 'differs' && ad) return join(`The ad says ${ad}, ${seen ? 'its' : 'the'} ${pics} show ${its(r.suggested)}.`, n.why);
  if (n && r.left === 'unsure' && r.suggested.length) return join(`${capital(source)} ${words ? 'suggests' : 'suggest'} ${its(r.suggested, 'or')}, not for certain.`, n.why);
  if (n || r.left) return join(n?.why ? (seen || n.why !== UNSEEN) && n.why : seen && `Its ${pics} do not tell.`, adSays);
  // Nobody has looked at it: it was added by hand, its photos are not read, or were read after the sides were.
  return r.from === 'hand' ? '' : s.standing.read === 'yes' ? `Nobody has looked at its side yet.${o.ad ? ' That comes by itself.' : ''}` : s.known.read && seen ? `Its ${pics} do not tell.` : '';
}

/** Where a photo shows a room that has none of its own: a balcony past the kitchen's door (house/reading.py). Its numbers are the page's. */
function whereOf(s: Sun, r: RoomNow): string | null {
  const read = s.known.reading, its = r.from === 'photos' && !r.photos.length ? read?.rooms.find((q) => q.id === r.id) : undefined;
  return !its || read!.photos.some((p) => p.in === r.id) ? null : its.why ? `${capital(told(its.why))}.` : 'Seen only through a door or a window.';
}
/** Of a room that neither a photo shows nor its ad names: that the ad's facts count so many of them (house/reading.py). */
const countedOf = (s: Sun, r: RoomNow): string | null => (r.from === 'words' && !r.photos.length ? /^The ad counts .+$/.exec(s.known.reading?.rooms.find((q) => q.id === r.id)?.why ?? '')?.[0] ?? null : null);
/** What the hours do not know, for a living room and a place outdoors with a floor above it: June's are "up to" so many. */
export const ABOVE = 'If a balcony hangs right above, it takes most of June’s sun: no map shows them.';
/** What was said of rooms whose photos are all gone since: kept, and told, for nothing else on the page shows that it no longer counts. */
function lostOf(s: Sun, o: Reader): string | null {
  const { lost } = s.standing, all = people(s), who = all.length === 1 ? nameOf(all[0]!, o) : null, names = lost.map((name) => (R.TYPES.some(([, kind]) => kind === name) ? `the ${lower(name)}` : name));
  return lost.length ? `${who ? `What ${who} said` : 'What was said'} of ${R.list(names)} is kept, but none of ${lost.length > 1 ? 'their' : 'its'} photos is left, so it counts for nothing.` : null;
}

/** Which building it is, or another one; of a home that hides its address, who can tell. */
function whichOf(s: Sun, o: Reader): RoomsData['which'] {
  const href = roomsHref(s.id, o.tag, { building: '' });
  if (s.sides.length) return hasOthers(s) ? { href, words: 'Choose another building' } : null;
  if (asksWhich(s)) return { href, words: s.set?.building ? 'Choose another building' : 'Show which building it is' };
  return s.why === 'never' && o.ad ? { href: o.ad, words: 'Ask the agent' } : null;
}

/** All that the page of a home's rooms knows, in the words of one reader. Where its building is not known there is nothing of where it stands: its ad may hide that. */
export function dataOf(s: Sun, o: Reader, worth = worthOf(s.standing.rooms, s)): RoomsData {
  const { standing: now, plan } = s;
  const d: RoomsData = {
    id: s.id, name: streetLine(s.home) || place(s.home.postcode) || 'The home', back: { href: `/p/${encodeURIComponent(s.id)}${hinted(o.tag)}#sun`, words: 'Home' }, of: now.of, at: s.set?.at ?? 0,
    read: now.read, shows: now.shows, newer: now.newer, all: now.all, last: s.last && { words: s.last.words, room: s.last.room, who: s.last.who === o.me ? null : nameOf(s.last.who, o) ?? 'Somebody' }, lost: lostOf(s, o), doubts: now.doubts,
    why: s.sides.length ? null : whyNoSides(s, setBy(s, o.me, o.crew)), which: whichOf(s, o), house: s.house, floor: s.house ? null : { shown: s.shown, top: s.top, line: floorLine(s, o) },
    sides: s.sides.map((q) => ({ key: keyOf(q), az: q.az, way: K.way(q.az), street: onStreet(q), court: q.court > 0, looks: s.looks[keyOf(q)] ?? '', walls: q.walls })),
    rooms: now.rooms.map((r) => {
      // What was read in its ad's words alone is the ad's, not the photos'.
      const w = worth.by.get(r.id), sure = r.note?.sure ?? null, words = r.note?.how === 'words' && !r.note.photos.length, [suggested, ad] = words ? [[], [...new Set([...r.ad, ...r.suggested])]] : [r.suggested, r.ad];
      return { id: r.id, is: r.is, name: r.name, floor: r.floor, m2: r.m2, from: r.from, photos: r.photos, seen: r.seen, says: r.says, light: r.light, asked: isSided(r.is), level: r.level, denied: r.denied, where: whereOf(s, r), counted: countedOf(s, r), plan: r.note?.how === 'plan',
        can: keysOf(s, r.can), sides: keysOf(s, r.sides), guess: r.guess, closed: keysOf(s, r.closed), suggested: keysOf(s, suggested), ad: keysOf(s, ad), by: r.by, end: r.end, sure: r.before ? Math.min(89, sure ?? 89) : sure, left: r.left, line: '',
        sun: w ? { say: w.year, evening: w.evening, but: w.evening && /\bup to\b/.test(w.year) ? ABOVE : null, points: w.points === null ? null : Math.round(w.points), of: w.of, used: w.used } : null };
    }),
    photos: now.photos.map(({ url, ...p }) => ({ ...p, src: url })),
    ground: s.sides.length && plan ? { lat: s.lat, lon: s.lon, reach: plan.reach, home: plan.home ?? [], houses: plan.houses.map(([, ring]) => ring), streets: plan.streets } : null,
    score: worth.score, ad: o.ad,
  };
  return { ...d, rooms: d.rooms.map((r, i) => ({ ...r, line: lineOf(s, now.rooms[i]!, d, o) })) };
}

const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const MANY: Record<string, string> = { living: 'living rooms', kitchen: 'kitchens', out: 'places outside', dining: 'dining rooms', bedroom: 'bedrooms', office: 'studies' };
/** What was said after a touch that waited on its phone, by what the touch is about. */
const SINCE: Partial<Record<PageTouch['do'], string>> = { name: 'this room got another name', is: 'this room got another use', join: 'this room was joined to another', move: 'this photo was put elsewhere', floor: 'another floor was chosen', building: 'another building was chosen' };
/** Why a touch was not kept, whole: somebody said something else of that very room since, or after it was said, or its room is not to be found any more. '' where it was. `now`: when it came. */
function notKept(t: PageTouch, seen: Seen, { sun: s, again, kept }: Touched, d: RoomsData, o: Reader, now: number): string {
  // Undo takes back the last touch there was on the page, and only while it is still the last. One that is sent twice, its first answer lost on the
  // way and its name not known here, finds its own work done: what is said here is true of that too.
  if (t.do === 'undo') return kept === null && s.set && s.set.at >= t.undo ? `${s.set.person_id === o.me ? '' : `${capital(nameOf(s.set.person_id, o) ?? 'somebody')} changed something since. `}This is how it stands now.` : '';
  if (!again) return '';
  const r = s.standing.rooms.find((q) => q.id === again.room), at = saidAt(s.known.rows, again.at ?? r?.at ?? 0), late = again.why === 'later', when = `${late ? 'later, ' : ''}${sinceDay(at, now) === 'today' ? `at ${clock(at)}` : `on ${dayMonth(at)}`}`;
  if (r?.by === 'hand' && (again.why === 'other' || (late && again.at === r.at && (t.do === 'sides' || t.do === 'end')))) {
    const who = nameOf(r.who, o) ?? 'somebody';
    return `Not saved: ${who} ${r.end ? `said ${when}${late ? ',' : ''} that ${r.end === 'none' ? `none of the walls fits${pictured(d, r) ? ' its photos' : ''}` : pictured(d, r) ? 'its photos don’t show it' : 'its side is not known'}` : `set this room${r.sides.length ? ` to ${R.ways(d, keysOf(s, r.sides))}` : ''} ${when}`}.`;
  }
  if (late) return `Not saved: ${SINCE[t.do] ?? 'something else was said of this room'} ${when}.`;
  if (t.do === 'move' && !d.photos.some((p) => R.key(p) === t.photo)) return 'Not kept: that photo is not here any more.';
  const was = t.do === 'move' || (t.do === 'join' && again.room) ? seen.into : seen.was, kind = was ? R.main(was) : '', like = d.rooms.filter((q) => R.main(q) === kind).length;
  return like > 1 ? `Not kept: there are ${COUNTS[like] ?? like} ${MANY[kind] ?? 'rooms like it'} now.` : 'Not kept: that room is not here any more.';
}

// ---------------------------------------------------------------- the page, and a touch

/** The address of an ad of the home that is still up. */
async function adOf(env: Env, id: string): Promise<string | null> {
  const r = await env.DB.prepare(`SELECT url FROM listings WHERE property_id = ? AND gone = 0 ORDER BY first_seen, key LIMIT 1`).bind(id).first<{ url: unknown }>();
  return typeof r?.url === 'string' && /^https:\/\//.test(r.url) ? r.url : null;
}
/** The names of the reader's hunt, read only where somebody else said something of this home, which is seldom. */
const crewFor = async (env: Env, hunt: string, s: Sun, me: string): Promise<Crew | undefined> => (people(s).some((id) => id !== me) ? crewOf(env, hunt) : undefined);
/** The home as its page's script reads it: the same address without `x-live` is the page itself. */
function asData(d: RoomsAnswer, status = 200): Response {
  const res = json(d, status);
  res.headers.set('vary', 'x-live');
  return res;
}

/** The page, drawn. `not`: why a touch without script was not kept. */
async function drawn(d: RoomsData, o: Reader, asked: { room: string | null; of: string | null }, rail: Awaited<ReturnType<typeof railState>>, not = ''): Promise<Response> {
  const at = R.named(d, asked.room, asked.of), here = roomsHref(d.id, o.tag), cur = (at ?? R.opens(d))?.id ?? null, note: RoomsNote | null = not ? { id: cur ?? '', what: not, more: '', then: '', side: false, undo: false } : null;
  const v: RoomsView = { here, cur, opened: null, adding: false, all: false, naming: null, note, state: null, fail: false, told: '', pick: null, id: `h${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}` };
  const data = JSON.stringify({ data: d, here, cur, asked: at !== null }).replace(/</g, '\\u003c');
  return page(`${d.name}: rooms`, `${R.page(d, v, CHEVRON_LEFT)}<script type="application/json" id="rooms-is">${data}</script>`, not ? 409 : 200, true, { active: 'home', bodyClass: 'solo mapped rooming', css: ROOMS_CSS, head: NO_SCRIPT, rail });
}

/** GET /p/{id}/rooms: the page; `?building=`: which building it is. `live`: the page's own script asks how the home stands. */
export async function renderRooms(env: Env, who: Who, id: string, url: URL, now: number, live: boolean): Promise<Response> {
  const became = await mergedInto(env, id), home = became ?? id, q = url.searchParams, me = who.person.id;
  if (became && !live) return seeOther(`/p/${encodeURIComponent(became)}/rooms${url.search}`);
  const hunt = hintOf(who, url) ?? await homeHuntOf(env, who, home);
  const [s, ad, rail] = await Promise.all([sunOf(env, home, null), adOf(env, home), live ? null : railState(env, { ...who, page: hunt }, now)]);
  if (!s) return live ? text('this home is gone', 404) : notFound();
  const o: Reader = { me, crew: await crewFor(env, hunt, s, me), tag: tagOf(who, hunt), ad }, d = dataOf(s, o);
  if (!rail) return asData(d);
  if (q.has('building') && hasOthers(s)) return page(`${d.name}: its building`, picking(s, q.get('building') || null, o.tag, setBy(s, me, o.crew), d.name), 200, true, { active: 'home', bodyClass: 'solo mapped sided', rail });
  return drawn(d, o, { room: q.get('room'), of: q.get('of') }, rail);
}

/** POST /p/{id}/rooms: one touch, kept at once. With script the answer is the home as it stands; without, the page again, at that room. */
export async function postRooms(request: Request, env: Env, who: Who, id: string, url: URL, now: number): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  // A touch queued on a device two people share, by the one who was signed in before: theirs, and never kept as this one's (people.ts, hereOf).
  const by = form.get('person'), me = who.person.id, live = request.headers.get('x-live') === '1';
  if (typeof by === 'string' && by !== '' && by !== me) return text('Someone tapped this before you signed in. Nothing was saved.', 409);
  const read = R.read((name) => { const v = form.get(name); return typeof v === 'string' ? v : null; });
  if (typeof read === 'string') return text(read, 400);
  const { touch: t, seen } = read, home = (await mergedInto(env, id)) ?? id, hunt = hintOf(who, url) ?? pageHunt(who), tag = tagOf(who, hunt);
  const [done, ad] = await Promise.all([saveTouch(env, home, me, t.do === 'floor' ? { floor: t.floor } : t.do === 'building' ? { building: t.building } : t.do === 'undo' ? { undo: t.undo } : t, now, seen), adOf(env, home)]);
  if (!done) return live ? text('this home is gone', 404) : notFound();
  const o: Reader = { me, crew: await crewFor(env, hunt, done.sun, me), tag, ad }, d = dataOf(done.sun, o), not = notKept(t, seen, done, d, o, now);
  if (live) return asData({ ...d, room: done.room, kept: done.kept, ...(not ? { not, gone: done.again?.why === 'gone' } : {}) }, not ? 409 : 200);
  if (not) return drawn(d, o, { room: done.room, of: null }, await railState(env, { ...who, page: hunt }, now), not);
  return seeOther(roomsHref(home, tag, done.room ? { room: done.room, ...(d.of ? { of: d.of } : {}) } : {}, t.do === 'floor' ? '#floor' : done.room ? `#${done.room}` : ''));
}
