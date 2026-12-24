// The sun's side of the map tab: the switch between Homes and Sun, the sheet beside the drawing, and what the
// page's second script asks for: every home's dot (lib/sun-map.ts) and one home's rooms with their walls. The drawing itself is
// map/ground.ts's, put on the page by map/sun-tab.ts. Without script the same page is the flat map with its dots yellow or grey, and
// every moment, room and hour is a link: all of it is in the address, which the script writes too.

import type { Env } from '../env.ts';
import { crewOf } from '../crew.ts';
import { hinted, pageHunt, tagOf, type Who } from '../people.ts';
import { CHEVRON_LEFT, esc, notFound, place, streetLine, streetOf, text } from '../lib/html.ts';
import { likely, type RoomNow } from '../lib/rooms.ts';
import { K, keyOf, levelOn, skyAt, sunOf, type Sun } from '../lib/sun.ts';
import { sunDots } from '../lib/sun-map.ts';
import type { Side } from '../lib/sun-kit.ts';
import { sheetKit, type Sheet, type SunHome, type SunRoom } from '../map/sun-sheet.ts';
import { asksWhich, setBy, together, whyWords } from './sun.ts';

export const SHEET = sheetKit(K);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

// ---------------------------------------------------------------- the address

/** What the address says of the sun map: the moment, and whether it is just now, no moment of his own; how the map is turned and leans;
 *  the room whose sun it is, or the side; the layers (a aerial, n noise, f floods, p places); and whether he came from the picked home's page. */
export interface SunAsk { day: number; t: number; now: boolean; look: [turn: number, tilt: number] | null; room: string; lay: string; back: boolean }

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The moment the map opens on (lib/sun-kit.ts opening). */
export function openingAt(now: number): [day: number, t: number] {
  const p = Object.fromEntries(CLOCK.formatToParts(now).map((q) => [q.type, Number(q.value)]));
  return K.opening(Math.min(365, K.dayOf(p.month! - 1, p.day!)), p.hour! + p.minute! / 60, ...SHEET.MID);
}
/** Null: the address is of the homes. A moment it does not say well is now. */
export function sunAsked(q: URLSearchParams, now: number): SunAsk | null {
  const raw = q.get('sun');
  if (raw === null) return null;
  const own = K.ofWord(raw), [day, t] = own ?? openingAt(now), look = /^(-?\d{1,3}(?:\.\d)?),(\d{1,2}(?:\.\d)?)$/.exec(q.get('look') ?? ''), room = q.get('room') ?? '';
  return { day, t, now: !own, look: look ? [K.clamp(Number(look[1]), -180, 180), K.clamp(Number(look[2]), 0, 65)] : null, room: /^[a-z0-9.-]{1,24}$/i.test(room) ? room : '',
    lay: [...'anfp'].filter((k) => (q.get('lay') ?? '').includes(k)).join(''), back: q.get('back') === '1' };
}
/** The words of it, as every link on the page keeps them. */
export const sunWords = (s: SunAsk | null): Record<string, string> => (s ? { sun: s.now ? 'now' : K.asWord(s.day, s.t), ...(s.look ? { look: s.look.join(',') } : {}), ...(s.room ? { room: s.room } : {}),
  ...(s.lay ? { lay: s.lay } : {}), ...(s.back ? { back: '1' } : {}) } : {});

// ---------------------------------------------------------------- one home

/** A side's walls that are free on a floor, for the drawing: in metres from the home's point, and which way each looks. `high`: metres from floor to floor. */
function wallsOf(side: Side, floor: number, high: number): number[][] {
  const turn = (side.az * Math.PI) / 180, out = [Math.sin(turn), Math.cos(turn)];
  return side.walls.filter((w) => w[4]! <= floor).map((w) => {
    const [x0, y0, x1, y1] = [w[0]! / 10, w[1]! / 10, w[2]! / 10, w[3]! / 10], l = Math.hypot(x1 - x0, y1 - y0) || 1, n = [(y1 - y0) / l, (x0 - x1) / l], s = n[0]! * out[0]! + n[1]! * out[1]! < 0 ? -1 : 1;
    return [x0, y0, x1, y1, high * floor + 0.15, high * (floor + 1) - 0.3, n[0]! * s, n[1]! * s].map((v) => Math.round(v * 100) / 100);
  });
}
const lives = (s: Sun): boolean => s.standing.rooms.some((r) => r.is.includes('living') && r.sides.length > 0);
/** Its rooms, those with the same sun together. While nobody knows where its living room is, first any side of it, so that every answer is of
 *  the home and none of a side that was picked for him; then each side, the most open one before the rest; then the rooms that are known. */
function roomsOf(s: Sun): SunRoom[] {
  const high = (s.plan?.storey ?? 300) / 100, walls = (rooms: Array<Pick<RoomNow, 'is' | 'level' | 'sides'>>) => rooms.flatMap((r) => r.sides.flatMap((n) => wallsOf(s.sides[n]!, levelOn(r, s.sides[n]!, s.house), high)));
  const groups: Array<{ rooms: RoomNow[]; sky: string }> = [];
  for (const r of s.standing.rooms) {
    if (!r.sides.length) continue;
    const sky = K.pack(skyAt(r, s), 1), g = groups.find((q) => q.sky === sky);
    if (g) g.rooms.push(r); else groups.push({ rooms: [r], sky });
  }
  const known = groups.map(({ rooms, sky }): SunRoom => ({ key: rooms[0]!.id, name: together(rooms.map((r) => `${r.name}${r.guess ? ` (${likely(r.note?.sure ?? null)})` : ''}`)), sky, walls: walls(rooms), also: [...new Set([...rooms.slice(1).map((r) => r.id), ...rooms.flatMap((r) => r.is)])].filter((k) => k !== rooms[0]!.id) }));
  if (lives(s)) return known;
  const names = sideWays(s), at = (sides: number[]) => { const r: Pick<RoomNow, 'is' | 'level' | 'sides'> = { is: ['living'], level: s.shown, sides }, sky = skyAt(r, s); return { sky: K.pack(sky, 1), walls: walls([r]), open: sky.reduce((v, h) => v + Math.max(0, 62 - h), 0) }; };
  const sides = s.on.map((n) => ({ key: keyOf(s.sides[n]!), name: names[n]!, side: true, ...at([n]) })).sort((a, b) => b.open - a.open), any = { key: 'any', name: 'Any side', sides: sides.map((_, i) => i + 1), ...at(s.on) };
  return [...(sides.length > 1 ? [any] : []), ...sides].map(({ open: _, ...r }): SunRoom => r).concat(known);
}
/** "South"; two of one way are told apart by their length. */
const sideWays = (s: Sun): string[] => s.sides.map((q, i) => {
  const way = K.way(q.az), twin = s.on.some((n) => n !== i && K.way(s.sides[n]!.az) === way);
  return `${way}${twin ? `, ${Math.max(1, Math.round(q.length / 10))} m` : ''}`;
});
/** A home as the map shows it. `by`: who set its rooms, `tag`: its hunt (people.ts tagOf). */
export function sunHome(s: Sun, by: string, tag?: string): SunHome {
  const rooms = roomsOf(s), known = lives(s), c = hinted(tag), sides = `/p/${encodeURIComponent(s.id)}/rooms${c}`, ring = s.plan?.home?.[0] ?? [];
  const some = s.lat !== 0, line = streetLine({ street: s.home.street, number: s.home.number, box: s.home.box });
  return {
    id: s.id, name: line || place(s.home.postcode) || 'The home', no: line.slice(streetOf(s.home.street).length).trim(), href: `/p/${encodeURIComponent(s.id)}${c}`,
    lat: some ? s.lat : null, lon: some ? s.lon : null, x: s.x, y: s.y, ring: Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i]! / 10, ring[2 * i + 1]! / 10]),
    known, rooms, why: rooms.length ? '' : whyWords(s, by), ask: s.sides.length ? (known ? [sides, 'Change', 'its rooms'] : [sides, 'Set its rooms']) : asksWhich(s) ? [sides, 'Show which building it is'] : null,
  };
}
/** The home of an address, or null when there is none. */
export async function sunHomeOf(env: Env, who: Who, id: string): Promise<SunHome | null> {
  const hunt = pageHunt(who), s = await sunOf(env, id, null);
  if (!s) return null;
  // Who set a room is named only where someone else did, which is seldom: then their hunt is read for the name.
  return sunHome(s, setBy(s, who.person.id, s.set && s.set.person_id !== who.person.id ? await crewOf(env, hunt) : undefined), tagOf(who, hunt));
}
/** Which of its rooms the address means: a room, its kind, one that shares its sun, or a side; else its first. */
export const roomAsked = (h: SunHome | null, room: string): number => (h ? Math.max(0, SHEET.asked(h, room)) : 0);

/** GET /all/map/sun: every home's dot as text; with `id`, one home's rooms and walls. */
export async function renderMapSun(request: Request, env: Env, who: Who, url: URL, now: number): Promise<Response> {
  const id = url.searchParams.get('id');
  if (id === null) return sunDots(request, env, now);
  if (!ID.test(id)) return text('unknown home', 400);
  const home = await sunHomeOf(env, who, id);
  return home ? new Response(JSON.stringify(home), { headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' } }) : notFound();
}

// ---------------------------------------------------------------- the switch and the sheet

/** Homes or Sun. */
export const sunSwitch = (on: boolean, homes: string, sun: string): string => `<div class="seg ms-sw" role="group" aria-label="The map shows">${
  ([['Homes', homes, !on], ['Sun', sun, on]] as const).map(([name, href, is]) => `<a href="${esc(href)}"${is ? ' class="on" aria-current="true"' : ''}>${name}</a>`).join(' ')}</div>`;

/** The way back to the home whose page he came from. */
export const sunBack = (home: SunHome | null): string => (home ? `<a class="back ms-back" href="${esc(home.href)}">${CHEVRON_LEFT}${esc(home.name)}</a>` : '');

/** The sheet: whose sun and what it does, the moment, the rooms, the calendar's place, and three moments. `cfg`: what the script needs. */
export function sunSheet(s: Sheet, link: (words: Record<string, string>) => string, cfg: Record<string, unknown>): string {
  // Without script, and where the map's own does not come, the calendar is steps to the hours and months beside this one.
  const step = (words: string, day: number, t: number) => `<a href="${esc(link({ sun: K.asWord(((day + 364) % 365) + 1, t) }))}">${words}</a>`;
  const steps = `<p class="ms-steps">${step('A month back', s.day - 30, s.t)} ${step('A month on', s.day + 30, s.t)} ${step('An hour back', s.day, s.t - 1)} ${step('An hour on', s.day, s.t + 1)}</p>`;
  return `<div class="ms" role="group" aria-label="The sun"><script type="application/json" class="ms-cfg">${JSON.stringify(cfg).replace(/</g, '\\u003c')}</script>
<div class="ms-hd"><button type="button" class="ms-grab" aria-label="The calendar" aria-expanded="true"></button><div class="ms-who">${SHEET.who(s, link)}</div> <div class="ms-at">${SHEET.when(s)}</div></div>
<div class="ms-bd"><div class="ms-rooms${SHEET.lit(s) ? ' lit' : ''}">${SHEET.rooms(s, link)}</div> <div class="ms-cal">${steps}</div> <div class="ms-mo" role="group" aria-label="Go to">${SHEET.moments(s, link)}</div></div></div>`;
}
