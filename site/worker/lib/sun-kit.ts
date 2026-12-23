// The sun over a home, once for all of the site: where it stands, whether it reaches a side, the hours, the points and
// the words. sunKit() is sent to the phone as its own source (String(sunKit)), as map/place-kit.ts is, so a page's words,
// the list's order and the calendar under a finger can never disagree. It may use nothing from outside itself.
//
// A skyline is what the run worked out (house/sun/sky.py): for every 2 degrees from 48 to 312, how high the sun must stand
// to reach a side on a floor, one letter each, the letters all round the lit part left out (`first`). Hours are on the
// clocks of Brussels and for a clear sky. The year is 2027: no leap day, and its clock changes on 28 March and 31 October.

export type Room = 'living' | 'terrace' | 'garden' | 'kitchen' | 'bedroom';
/** In the order a page shows them. Here, in the file that needs no other, since the site's one stylesheet is made from it too. */
export const ROOMS: Room[] = ['living', 'terrace', 'garden', 'kitchen', 'bedroom'];

/** Skylines by floor, from the ground up; an empty one on a floor where a neighbour stands against the side. */
export interface Skies { first: number; sky: string[] }
/** One side of a building as the run sends it, with the skylines of its windows. Directions are degrees clockwise from true north. */
export interface Side extends Skies {
  az: number;
  length: number;                 // decimetres
  street: number | null;          // metres straight out to a street, when one is there
  court: number;                  // which courtyard it looks into; 0: none
  walls: number[][];              // [x0, y0, x1, y1, floor]: decimetres from the home's point, y to the north; the first floor it is free on
  air: Skies;                     // of who sits outside: the garden on the ground, a terrace on a floor above it
  bare?: Skies;                   // of its windows if no tree stood there, where trees take about an hour of some month
}

/** What a room gets: its points, of how many, and the line under its name. */
export interface Judged { room: Room; points: number; of: number; say: string }

export function sunKit() {
  const RAD = Math.PI / 180, YEAR = 2027, FIRST = 48, STEP = 2, MANY = 133, NEVER = 86;
  // 87 letters, none of which a page or JSON has to escape: house/sun/sky.py LETTERS.
  const LETTERS = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter((c) => '"&\'<>\\`'.indexOf(c) < 0).join('');
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const NAMES: Record<string, string> = { living: 'Living room', terrace: 'Terrace', garden: 'Garden', kitchen: 'Kitchen', bedroom: 'Bedroom' };
  const WAYS = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
  const ZERO = Date.UTC(YEAR, 0, 0);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const sin = (x: number) => Math.sin(x * RAD), cos = (x: number) => Math.cos(x * RAD);

  // ---------------------------------------------------------------- the calendar
  const dayOf = (month: number, date: number) => (Date.UTC(YEAR, month, date) - ZERO) / 864e5;   // 1 January is 1; months from 0
  const monthOf = (day: number) => new Date(ZERO + clamp(Math.round(day), 1, 365) * 864e5).getUTCMonth();
  const lastSunday = (month: number) => dayOf(month + 1, 0) - new Date(Date.UTC(YEAR, month + 1, 0)).getUTCDay();
  /** The first day of summer time, and the first day after it. */
  const SUMMER = [lastSunday(2), lastSunday(9)];
  const offset = (day: number) => (day >= SUMMER[0]! && day < SUMMER[1]! ? 2 : 1);

  // ---------------------------------------------------------------- where the sun is
  /** What a day's sun has all day: the angle it stands over the equator, and how far the sundial is off the clock, in minutes. */
  function course(day: number, t: number): [number, number] {
    const T = (ZERO / 864e5 + day + (t - offset(Math.round(day))) / 24 + 2440587.5 - 2451545) / 36525;
    const L = 280.46646 + 36000.76983 * T, M = 357.52911 + 35999.05029 * T, e = 0.016708634, w = 125.04 - 1934.136 * T;
    const lam = L + sin(M) * (1.914602 - 0.004817 * T) + sin(2 * M) * 0.019993 + sin(3 * M) * 0.000289 - 0.00569 - 0.00478 * sin(w);
    const tilt = 23.439291 - 0.013 * T + 0.00256 * cos(w), y = Math.tan((tilt / 2) * RAD) ** 2;
    const eot = (4 / RAD) * (y * sin(2 * L) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L) - 0.5 * y * y * sin(4 * L) - 1.25 * e * e * sin(2 * M));
    return [Math.asin(sin(tilt) * sin(lam)), eot];
  }
  function stands(dec: number, eot: number, day: number, t: number, lat: number, lon: number): [number, number] {
    const ha = (((t - offset(Math.round(day))) * 60 + eot + 4 * lon) / 4 - 180) * RAD, la = lat * RAD;
    const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
    return [(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) / RAD + 540) % 360, alt / RAD];
  }
  /** The sun on a day (1 to 365) at an hour of Brussels' clocks: degrees clockwise from north, and degrees up. */
  function sunAt(day: number, t: number, lat: number, lon: number): [number, number] {
    const [dec, eot] = course(day, t);
    return stands(dec, eot, day, t, lat, lon);
  }

  // ---------------------------------------------------------------- skylines
  const high = (letter: number) => (letter >= NEVER ? 90 : letter <= 60 ? letter / 2 : 30 + (letter - 60) * 1.3);
  /** A side's skyline on a floor, whole: MANY angles, 90 where the sun never comes over or the side looks away. A floor above
   *  those worked out has the highest one's. */
  function skyOf(side: Skies, floor: number): number[] {
    const out = new Array<number>(MANY).fill(90), row = side.sky[clamp(floor, 0, side.sky.length - 1)] ?? '';
    for (let i = 0; i < row.length; i++) out[side.first + i] = high(Math.max(0, LETTERS.indexOf(row[i]!)));
    return out;
  }
  /** The skyline of a room with windows on several sides: lit when any of them is. */
  function lowest(skies: number[][]): number[] {
    const out = new Array<number>(MANY).fill(90);
    for (const s of skies) for (let i = 0; i < MANY; i++) if (s[i]! < out[i]!) out[i] = s[i]!;
    return out;
  }
  /** A skyline as letters `every` steps apart: what the map's dots carry. */
  function pack(sky: number[], every: number): string {
    let out = '';
    for (let i = 0; i < MANY; i += every) out += LETTERS[sky[i]! > 62.5 ? NEVER : sky[i]! <= 30 ? Math.round(sky[i]! * 2) : 60 + Math.round((sky[i]! - 30) / 1.3)];
    return out;
  }
  const unpack = (text: string) => Array.from(text, (c) => high(Math.max(0, LETTERS.indexOf(c))));
  /** How far above a skyline the sun stands, in degrees: more than 0 is sun. `step`: the degrees between two of its angles. */
  function clear(sky: number[], az: number, alt: number, step = STEP): number {
    const at = (az - FIRST) / step, i = Math.floor(at);
    if (alt <= 0 || i < 0 || at > sky.length - 1) return -20;
    const a = sky[i]!, b = sky[Math.min(i + 1, sky.length - 1)]!;
    return alt - (a >= 90 || b >= 90 ? (at - i < 0.5 ? a : b) : lerp(a, b, at - i));
  }

  /** The same over a packed skyline, by the two letters the sun stands between: what a map of thousands of dots asks at every step of a finger. */
  function over(text: string, az: number, alt: number): number {
    const step = (STEP * (MANY - 1)) / (text.length - 1), i = Math.floor((az - FIRST) / step), at = (k: number) => high(Math.max(0, LETTERS.indexOf(text[Math.min(k, text.length - 1)]!)));
    return i < 0 || i >= text.length ? -20 : clear([at(i), at(i + 1)], az - i * step, alt, step);
  }

  // ---------------------------------------------------------------- a day, and a moment of it
  /** The hours a calendar shows, and how many steps of five minutes that is. */
  const FROM = 5, TO = 22.5, SPOTS = 211;
  /** How far the sun stands above a skyline through one day, at every one of those steps: each the mean of four days and ten minutes either side,
   *  as a room's year is drawn, so that a chimney's shade of some minutes is no gap. Never over a change of the clocks. */
  function through(sky: number[], day: number, lat: number, lon: number): number[] {
    const on = clamp(Math.round(day), 1, 365), [a, b] = on < SUMMER[0]! ? [1, SUMMER[0]! - 1] : on < SUMMER[1]! ? [SUMMER[0]!, SUMMER[1]! - 1] : [SUMMER[1]!, 365];
    const sum = new Array<number>(SPOTS).fill(0);
    let n = 0;
    for (let d = Math.max(a, on - 4); d <= Math.min(b, on + 4); d++, n++) {
      const [dec, eot] = course(d, 13);
      for (let i = 0; i < SPOTS; i++) { const [az, alt] = stands(dec, eot, d, FROM + i / 12, lat, lon); sum[i]! += clamp(clear(sky, az, alt), -6, 6); }
    }
    return sum.map((_, i) => {
      let v = 0, k = 0;
      for (let q = Math.max(0, i - 2); q <= Math.min(SPOTS - 1, i + 2); q++, k++) v += sum[q]!;
      return v / k / n;
    });
  }
  /** That at an hour. */
  const then = (F: number[], t: number) => { const i = clamp((t - FROM) * 12, 0, SPOTS - 1), k = Math.min(Math.floor(i), SPOTS - 2); return lerp(F[k]!, F[k + 1]!, i - k); };
  /** What the sun does at an hour of that day, in words. `alt`: how high it stands then. */
  function told(F: number[], t: number, alt: number): string {
    if (alt < -0.8) return t < 12 ? 'Before sunrise' : 'After sunset';
    const i = Math.floor((t - FROM) * 12 + 1e-6), hour = (k: number) => clock(FROM + k / 12);
    if (then(F, t) > 0) { for (let k = i + 1; k < SPOTS; k++) if (F[k]! <= 0) return `Sun until ${hour(k)}`; return `Sun until ${hour(SPOTS - 1)}`; }
    for (let k = i + 1; k < SPOTS; k++) if (F[k]! > 0) return `Sun from ${hour(k)}`;
    for (let k = i; k >= 0; k--) if (F[k]! > 0) return `No sun since ${hour(k + 1)}`;
    return 'No sun this day';
  }
  /** The moment the sun map opens on: now, or while the sun is down or nearly, when it stands highest that day. */
  function opening(day: number, t: number, lat: number, lon: number): [number, number] {
    const now = clamp(Math.round(t * 6) / 6, FROM, TO);
    if (sunAt(day, now, lat, lon)[1] >= 3) return [day, now];
    let noon = 12, top = -90;
    for (let six = 60; six < 96; six++) { const alt = sunAt(day, six / 6, lat, lon)[1]; if (alt > top) { top = alt; noon = six / 6; } }
    return [day, noon];
  }
  /** Three moments worth a look. */
  const MOMENTS: Array<[string, number, number]> = [['Winter lunch', 355, 12.5], ['Home from work', 274, 18], ['Summer evening', 172, 20]];
  /** A moment as an address says it, and back: "355-1230". */
  const asWord = (day: number, t: number) => { const m = Math.round(clamp(t, FROM, TO) * 60); return `${clamp(Math.round(day), 1, 365)}-${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`; };
  function ofWord(text: string): [number, number] | null {
    const m = /^(\d{1,3})-(\d\d)([0-5]\d)$/.exec(text);
    return m && Number(m[1]) >= 1 && Number(m[1]) <= 365 ? [Number(m[1]), clamp(Number(m[2]) + Number(m[3]) / 60, FROM, TO)] : null;
  }

  // ---------------------------------------------------------------- hours
  /** The sun over a place through the year, for hours: three days a month, every ten minutes: [month, hour, az, alt]. */
  function year(lat: number, lon: number): number[][] {
    const out: number[][] = [];
    for (let m = 0; m < 12; m++) {
      for (const date of [5, 15, 25]) {
        const day = dayOf(m, date), [dec, eot] = course(day, 13);
        for (let six = 26; six < 137; six++) {
          const t = (six + 0.5) / 6, [az, alt] = stands(dec, eot, day, t, lat, lon);
          if (alt > 0.5) out.push([m, t, az, alt]);
        }
      }
    }
    return out;
  }
  /** Hours of sun a day on a skyline, by month: before 11:00, from 11:00 to 17:00, and after 17:00. */
  function hours(sky: number[], over: number[][]): number[][] {
    const out = MONTHS.map(() => [0, 0, 0]);
    for (const [m, t, az, alt] of over) if (clear(sky, az!, alt!) > 0) out[m!]![t! < 11 ? 0 : t! < 17 ? 1 : 2]! += 1 / 18;
    return out;
  }
  /** The mean of some months, of the whole day or of some of its three parts. */
  const mean = (by: number[][], months: number[], parts: number[] = [0, 1, 2]) =>
    months.reduce((n, m) => n + parts.reduce((k, p) => k + by[m]![p]!, 0), 0) / months.length;

  // ---------------------------------------------------------------- points and words
  const WINTER = [10, 11, 0, 1], SUMMERS = [4, 5, 6, 7], OUTDOORS = [3, 4, 5, 6, 7, 8], ALL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const said = (v: number) => (v < 0.15 ? 'no sun' : v < 0.75 ? 'under an hour' : Math.round(v) === 1 ? '1 hour' : `${Math.round(v)} hours`);
  const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);
  /** June's hours. `under`: a balcony may hang right above, which no map shows and which takes most of a high sun: they are at most so many. */
  const june = (by: number[][], under: boolean) => { const v = mean(by, [5]); return (under && v >= 0.75 ? 'up to ' : '') + said(v); };
  /** The two ends of the year: "4 hours a day in December, 9 in June". */
  function ends(by: number[][], under = false): string {
    const dec = said(mean(by, [11])), jun = june(by, under);
    if (dec === 'no sun' && jun === 'no sun') return 'No sun in December or June';
    return /hour/.test(dec) ? `${cap(dec)} a day in December, ${/\d hours?$/.test(jun) ? jun.replace(/ hours?$/, '') : jun} in June`
      : `${cap(dec)} in December, ${jun} a day in June`;
  }
  const list = (t: string[]) => (t.length > 1 ? `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}` : t.join(''));
  /** In which months something is so, in words: "Evening sun from April to August"; null in none. */
  function when(so: (m: number) => boolean, all: string, what: string): string | null {
    const is = ALL.map(so), runs: number[][] = [];
    if (is.every(Boolean)) return all;
    for (let i = 0; i < 12; i++) {
      if (!is[i] || is[(i + 11) % 12]) continue;
      let e = i;
      while (is[(e + 1) % 12]) e = (e + 1) % 12;
      runs.push([i, e]);
    }
    if (!runs.length) return null;
    const alone = (r: number[]) => r[0] === r[1], name = (r: number[]) => (alone(r) ? MONTHS[r[0]!]! : `from ${MONTHS[r[0]!]} to ${MONTHS[r[1]!]}`);
    return `${what} ${runs.every(alone) ? `in ${list(runs.map(name))}` : list(runs.map((r) => (alone(r) ? 'in ' : '') + name(r)))}`;
  }
  /** In which months a place has the sun of after 17:00; null in none. And its evening alone, always in words: of a living room, which has its points for the whole day. */
  const late = (by: number[][]) => when((m) => by[m]![2]! >= 0.75, 'Evening sun all year', 'Evening sun');
  const evening = (by: number[][]): string => late(by) ?? `${by.some((m) => m[2]! >= 0.25) ? 'Little' : 'No'} evening sun`;
  /** A room's points and its line. The points are the owner's to change, here and nowhere else. */
  function judge(room: Room, by: number[][], under = false): Judged {
    // What it lacks: `part` of the day never has enough of it, but may have a little.
    const lacks = (part: number, little: number, name: string) => (mean(by, [5]) >= 1.5
      ? `${by.some((m) => m[part]! >= little) ? 'Little' : 'No'} ${name} sun, ${june(by, under)} a day in June` : 'Hardly any sun');
    if (room === 'living') return { room, of: 45, points: 30 * Math.min(1, mean(by, WINTER) / 4) + 15 * Math.min(1, mean(by, SUMMERS) / 7), say: ends(by, under) };
    if (room === 'terrace' || room === 'garden') {
      return { room, of: 35, points: 20 * Math.min(1, mean(by, OUTDOORS, [2]) / 3) + 15 * Math.min(1, mean(by, OUTDOORS) / 6),
        say: late(by) ?? lacks(2, 0.25, 'evening') };
    }
    // Morning sun in winter alone is a room to the south-west: its long afternoons are said too, or it would read as dark from March on.
    const morning = when((m) => by[m]![0]! >= 0.4, 'Sun every morning', 'Morning sun'), later = by[5]![0]! < 0.4 && mean(by, [5]) >= 1.5;
    return { room, of: 20, points: 20 * Math.min(1, mean(by, ALL, [0]) / 1.5),
      say: morning ? `${morning}${later ? `; in June ${june(by, under)} of sun a day` : ''}` : lacks(0, 0.15, 'morning') };
  }
  /** The home's score, of 100: its living room, the better of its terrace and garden, the better of its bedroom and kitchen.
   *  What it does not have or nobody knows is left out, and the rest counts for the whole. None without a living room. */
  function score(judged: Judged[]): { score: number | null; used: Room[] } {
    const best = (of: number) => judged.filter((j) => j.of === of).sort((a, b) => b.points - a.points)[0];
    const used = [best(45), best(35), best(20)].filter((j) => j !== undefined);
    if (!best(45)) return { score: null, used: [] };
    return { score: Math.round((used.reduce((n, j) => n + j.points, 0) / used.reduce((n, j) => n + j.of, 0)) * 100), used: used.map((j) => j.room) };
  }
  /** What a room counts for, and with that which others it stands beside: the better of a terrace and a garden, of a bedroom and a kitchen. */
  const OF: Record<Room, number> = { living: 45, terrace: 35, garden: 35, kitchen: 20, bedroom: 20 };
  const way = (az: number) => WAYS[Math.floor((((az % 360) + 360 + 22.5) % 360) / 45)]!;
  /** A clock time to ten minutes: "14:20". */
  const clock = (t: number, to = 10) => { const m = Math.round((t * 60) / to) * to; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  /** A day: "21 Dec". */
  const date = (day: number) => { const d = new Date(ZERO + Math.round(day) * 864e5); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!.slice(0, 3)}`; };
  const floorName = (n: number) => (n === 0 ? 'Ground' : `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);

  return { YEAR, FIRST, STEP, MANY, LETTERS, MONTHS, NAMES, SUMMER, clamp, lerp, dayOf, monthOf, offset, course, stands, sunAt, skyOf, lowest, pack, unpack, clear, over,
    FROM, TO, through, then, told, opening, MOMENTS, asWord, ofWord, year, hours, mean, ends, evening, judge, score, OF, way, clock, date, floorName, said };
}
export type SunKit = ReturnType<typeof sunKit>;
