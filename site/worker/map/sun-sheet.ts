// What the sun map says beside its drawing (pages/map-sun.ts and map/sun-tab.ts): the words, the names of the rooms, the three moments,
// and what a dot stands for. sheetKit() is sent to the phone as its own source, as lib/sun-kit.ts is, so the sheet the site draws and
// the one that follows a finger are the same sheet. It may use nothing from outside itself but the sums it is given.

import type { sunKit } from '../lib/sun-kit.ts';

/** A room of the picked home: its skyline whole, and its walls in metres from the home's point (x to the east, y to the north): from, to,
 *  how high they begin and end, and which way they look. While nobody knows its living room, what stands first is any side of it (`sides`:
 *  which of the rooms after it those are), then each of its sides (`side`). `also`: what else an address may call it: the kind of its rooms ("living"), and the other rooms with the same sun. */
export interface SunRoom { key: string; name: string; sky: string; walls: number[][]; side?: boolean; sides?: number[]; also?: string[] }
/** A home as the map shows it once it is picked. `no`: the end of its name that is never cut, its number and box; `x`, `y`: its point in
 *  Belgium's metres; `ring`: its building's outline from there. `known`: its living room is on a side. Without rooms, `why` says why; `ask`
 *  leads to where a person says it, or says it better. */
export interface SunHome { id: string; name: string; no: string; href: string; lat: number | null; lon: number | null; x: number; y: number; ring: number[][]; known: boolean; rooms: SunRoom[]; why: string; ask: [href: string, words: string, more?: string] | null }
/** Of the homes in view: how many have sun, of how many whose sides are known, and how many are not. */
export interface Seen { lit: number; of: number; not: number }
/** What the sheet is about. `then`: of the homes in view, how many have sun at each of the three moments; `here`: how many homes stand
 *  in the picked one's building, and the one after it; `from`: he came from its page, so its name leads nowhere new; `lost`: why the homes'
 *  sun is not there, though it was asked for. */
export interface Sheet { home: SunHome | null; room: number; day: number; t: number; seen: Seen | null; then?: number[] | null; here?: [homes: number, next: string] | null; from?: boolean; lost?: string }
/** A spot of the map tab (place-kit.ts Spot): the first home at it, where it is, and the others at it. */
type At = [id: string, lat: number, lon: number, ...unknown[]];

export function sheetKit(K: ReturnType<typeof sunKit>) {
  const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
  const low = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const homes = (n: number) => `${num(n)} ${n === 1 ? 'home' : 'homes'}`;
  /** As lib/html.ts CHEVRON_RIGHT, which a phone does not have. */
  const CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  /** Where the sun is asked about when no home is picked: between Brussels and Ghent. */
  const MID: [number, number] = [50.95, 4.35];
  const days = new Map<string, number[]>();
  /** A skyline's sun through a day, the last few at hand: a finger on the calendar asks for the same ones over and over. */
  function field(sky: string, day: number, h: SunHome): number[] {
    const key = [Math.round(day), h.lat, h.lon, sky].join(), F = days.get(key) ?? K.through(K.unpack(sky), day, h.lat!, h.lon!);
    if (days.size > 60) days.clear();
    days.set(key, F);
    return F;
  }

  // ---------------------------------------------------------------- the dots
  /** The dots' text (lib/sun-map.ts) as a table: whether its living room is known, and its skyline in short. A later line stands. */
  function dotsOf(text: string): Dots {
    const out: Dots = new Map();
    for (const line of text.split('\n')) {
      const a = line.indexOf(' '), b = line.indexOf(' ', a + 1);
      if (a < 1 || b < 0) continue;
      if (b + 1 < line.length) out.set(line.slice(0, a), [line.charAt(a + 1) !== '-', line.slice(b + 1)]);
      else out.delete(line.slice(0, a));
    }
    return out;
  }
  type Dots = Map<string, [known: boolean, sky: string]>;
  /** What a home is while the sun stands there: 0 nothing is known; its living room without sun 1 and with it 2; any side of one whose
   *  living room nobody knows, without 3 and with 4. */
  function state(id: string, dots: Dots, az: number, alt: number): number {
    const d = dots.get(id), lit = !!d && alt > 0 && K.over(d[1], az, alt) > 0;
    return !d ? 0 : d[0] ? (lit ? 2 : 1) : lit ? 4 : 3;
  }
  /** What a dot is: of the homes at one address, the one with most to show. `into`: they are in view, and are counted. */
  function tone(ids: string[], dots: Dots, az: number, alt: number, into?: Seen | null): number {
    let best = 0;
    for (const id of ids) {
      const is = state(id, dots, az, alt);
      if (into) { if (is) into.of++; else into.not++; if (is && is % 2 === 0) into.lit++; }
      if ([0, 2, 4, 1, 3][is]! > [0, 2, 4, 1, 3][best]!) best = is;
    }
    return best;
  }

  // ---------------------------------------------------------------- the home
  /** While its words are of any of its sides, the one they name: of those the sun is on, the one that keeps it longest; else the one that
   *  gets it first; none when the day has no more for any. `F`: the day's hours over them all. */
  function names(s: Sheet, F: number[]): SunRoom | undefined {
    const h = s.home!, r = h.rooms[s.room]!, lit = K.then(F, s.t) > 0, i = Math.floor((s.t - K.FROM) * 12 + 1e-6) + 1;
    let most = -1, best: SunRoom | undefined;
    for (const n of r.sides ?? []) {
      const D = field(h.rooms[n]!.sky, s.day, h), left = D.slice(i).findIndex((v) => v > 0 !== lit), v = left < 0 ? (lit ? 999 : -1) : lit ? left : 999 - left;
      if (K.then(D, s.t) > 0 === lit && v > most) { most = v; best = h.rooms[n]; }
    }
    return best;
  }
  /** The homes of the picked one's building, itself among them: those at its very spot, and those whose spot its outline holds. `metres`: a
   *  place on the land's own grid (map/lambert.ts). */
  function mates(h: SunHome, spots: At[], metres: (lat: number, lon: number) => number[]): string[] {
    const out: string[] = [], ids = (s: At) => [s[0], ...((s[6] as string[] | undefined) ?? [])], own = spots.find((s) => ids(s).includes(h.id)), at = own ?? (h.lat === null ? null : ['', h.lat, h.lon!]);
    for (const s of spots) {
      let is = s === own;
      if (!is && at && h.ring.length > 2 && Math.abs(s[1] - (at[1] as number)) < 0.002 && Math.abs(s[2] - (at[2] as number)) < 0.003) {
        const p = metres(s[1], s[2]), x = p[0]! - h.x, y = p[1]! - h.y;
        h.ring.forEach((a, i) => { const b = h.ring[(i + 1) % h.ring.length]!; if ((a[1]! > y) !== (b[1]! > y) && x < ((b[0]! - a[0]!) * (y - a[1]!)) / (b[1]! - a[1]!) + a[0]!) is = !is; });
      }
      if (is) out.push(...ids(s));
    }
    return own ? out : [h.id, ...out];
  }
  /** Of those, how many, and the one after this; null for a home that has its building to itself. */
  const nextOf = (h: SunHome, all: string[]): [number, string] | null => (all.length > 1 ? [all.length, all[(all.indexOf(h.id) + 1) % all.length]!] : null);

  // ---------------------------------------------------------------- the words
  /** Its two lines: the home and what its sun does; with none picked, the homes in view. `F`: the day's hours, when they are at hand. */
  function says(s: Sheet, F?: number[]): [string, string] {
    const h = s.home, [lat, lon] = h && h.lat !== null ? [h.lat, h.lon!] : MID, alt = K.sunAt(s.day, s.t, lat, lon)[1];
    if (h) {
      const r = h.rooms[s.room];
      if (!r) return [h.name, h.why];
      const own = F ?? field(r.sky, s.day, h), words = (D: number[]) => K.told(D, s.t, alt), q = r.side ? r : r.sides && names(s, own);
      if (h.known || alt < -0.8) return [h.name, words(own)];
      // "South-east side: sun until 14:40"; "South side, 8 m: sun from 9:20"; "No sun on any side since 16:20".
      if (q) return [h.name, `${q.name.replace(/,|$/, (c) => ` side${c}`)}: ${low(words(q === r ? own : field(q.sky, s.day, h)))}`];
      return [h.name, r.sides ? words(own).replace(/^No sun/, 'No sun on any side') : `${r.name}: ${low(words(own))}`];
    }
    const n = s.seen;
    if (!n) return ['Loading', 'The sun over the homes'];
    const all = n.of + n.not;
    if (!all) return ['No home in view', 'Move the map, or change the filters'];
    if (alt < -0.8) return [s.t < 12 ? 'Before sunrise' : 'After sunset', `${homes(all)} in view`];
    if (!n.of) return [`${homes(all)} in view`, 'Their sun is not known yet'];
    return [`Sun in ${num(n.lit)} of ${homes(n.of)}`, n.not ? `${num(n.not)} more not known yet` : 'In view'];
  }
  /** The day over the hour. */
  const at = (s: Pick<Sheet, 'day' | 't'>): [string, string] => [K.date(s.day), K.clock(s.t)];

  // ---------------------------------------------------------------- the sheet's parts, as markup
  /** `link`: the map's own address with other words in it; a script takes the tap itself. */
  type Link = (words: Record<string, string>) => string;
  function who(s: Sheet, link: Link, F?: number[]): string {
    if (s.lost && !s.home) return `<span class="ms-ln"><span class="ms-name"><b>${esc(s.lost)}</b></span></span> <span class="ms-say"><a role="button" href="" data-again="">Try again</a></span>`;
    const [a, b] = says(s, F), h = s.home, street = h && h.no && a.endsWith(h.no) ? a.slice(0, -h.no.length).trim() : '';
    const name = street ? `<b>${esc(street)}</b> <b class="no">${esc(h!.no)}</b>` : `<b>${esc(a)}</b>`;
    // Beside its name, for the next one is another name: the homes that share its building.
    const next = h && s.here && s.here[0] > 1 ? ` <a role="button" class="ms-next" href="${esc(link({ tap: s.here[1], room: '' }))}" data-next="${esc(s.here[1])}">Next of ${num(s.here[0])}<span class="vh"> homes in this building</span></a>` : '';
    return `<span class="ms-ln">${h && !s.from ? `<a class="ms-name" href="${esc(h.href)}">${name}${CHEVRON}</a>` : `<span class="ms-name">${name}</span>`}${next}</span> <span class="ms-say${h && !h.rooms[s.room] ? ' why' : ''}">${esc(b)}</span>`;
  }
  /** Whether the room that is pressed has sun at the moment: the square beside its name is yellow then, and grey when not, as its walls are. */
  const lit = (s: Sheet, F?: number[]): boolean => { const h = s.home, r = h?.rooms[s.room]; return !!h && !!r && K.then(F ?? field(r.sky, s.day, h), s.t) > 0; };
  const when = (s: Pick<Sheet, 'day' | 't'>): string => at(s).map((t, i) => (i ? `<b>${t}</b>` : `<span>${t}</span> `)).join('');
  /** The rooms of the picked home, one of them pressed: the calendar and its walls are of that one. With none picked, what the dots say. */
  function rooms(s: Sheet, link: Link): string {
    const h = s.home;
    if (!h) return `<p class="ms-key" role="img" aria-label="A dot is yellow in the sun, grey out of it. A full dot is a living room; a ring one of its sides, while nobody knows which is the living room’s; a small dot a home whose sun is not known">${[[2, 1, 'Living room'], [4, 3, 'One of its sides'], [0, 'Not known']].map((k) => `<span>${k.slice(0, -1).map((n) => `<i class="k${n}"></i>`).join('')}${k.at(-1)}</span>`).join(' ')}</p>`;
    const one = h.rooms.map((r, i) => `<a role="button" href="${esc(link({ room: r.key }))}" data-room="${i}" aria-pressed="${i === s.room}">${esc(r.name)}</a> `).join('');
    // Beside the row, never at its end: there a narrow screen cut it.
    // It opens the room whose sun is shown, where a person or the photos gave it its side.
    const r = h.rooms[s.room], on = h.ask && h.known && r && !r.side ? `${h.ask[0].includes('?') ? '&' : '?'}room=${encodeURIComponent(r.key)}` : '';
    const ask = h.ask ? `<a class="ms-ask" href="${esc(h.ask[0] + on)}">${esc(h.ask[1])}${h.ask[2] ? `<span class="vh"> ${esc(h.ask[2])}</span>` : ''}</a>` : '';
    return `${one ? `<div role="group" aria-label="Whose sun">${one}</div>` : ''}${ask ? ` ${ask}` : ''}`;
  }
  const sunny = (s: Sheet, day: number, t: number): boolean => { const h = s.home!, r = h.rooms[s.room]!; return K.then(field(r.sky, day, h), t) > 0; };
  /** Three moments worth a look, each with its day and hour and whether there is sun then; with none picked, how many of the homes in view have it. */
  function moments(s: Sheet, link: Link): string {
    return K.MOMENTS.map(([name, day, t], i) => {
      const is = Math.round(s.day) === day && Math.abs(s.t - t) < 0.02, date = K.date(day);
      const what = s.home ? (s.home.rooms[s.room] ? `${date}, ${K.clock(t)}</span> <span>${sunny(s, day, t) ? 'Sun' : 'No sun'}` : date) : s.then ? `<span class="vh">${date}: </span>${num(s.then[i]!)} in sun` : date;
      return `<a role="button" href="${esc(link({ sun: K.asWord(day, t) }))}" data-moment="${i}" aria-pressed="${is}"><b>${name}</b> <span>${what}</span></a>`;
    }).join(' ');
  }

  /** Which of its rooms an address means, by its key, else by what else it may be called; -1: none. */
  const asked = (h: SunHome, room: string): number => { const n = h.rooms.findIndex((r) => r.key === room); return n < 0 ? h.rooms.findIndex((r) => !!r.also && r.also.includes(room)) : n; };
  return { asked, esc, low, num, MID, dotsOf, state, tone, names, mates, nextOf, says, at, who, lit, when, rooms, moments };
}
