// Rooms and sun, on a home's page: a row a room, with its photo, the way it faces, its hours of sun and what it adds to the score; the year of its
// rooms as a picture (lib/sun-client.ts); and the way to the sun map. Each row leads to that room on the page of its rooms (rooms.ts), where what is
// open is asked. What is worked out and kept is lib/sun.ts's.
//
// /p/{id}/sides was that page before: its address leads there (index.ts), and a touch given on it, which a phone may have kept while it had no net,
// is still taken here.

import type { Env } from '../env.ts';
import type { Crew } from '../crew.ts';
import type { Who } from '../people.ts';
import { hintOf } from '../shown.ts';
import { CHEVRON_RIGHT, esc, fragment, notFound, photo, seeOther, text } from '../lib/html.ts';
import { OUTDOORS, type RoomsData, type RoomShown } from '../lib/rooms.ts';
import { covered, K, saveTouch, skyAt, underTrees, worthOf, type Sun, type Touch } from '../lib/sun.ts';
import { ROOMS } from '../lib/sun-kit.ts';
import { itsSun } from '../lib/sun-map.ts';
import { mergedInto } from '../store.ts';
import { ABOVE, dataOf, floorLine, R, type Reader } from './rooms.ts';
import { roomsHref, together } from './which-building.ts';

export { asksWhich, setBy, together, whyWords } from './which-building.ts';

const lower = R.lower;
const ROWS = 6;      // rooms with a row of their own: of a home with more, those that make its score, those with a question and those outdoors
const OUTSIDE = 3;   // places outdoors with a row: the ones that count, then those with a question, then the sunniest

/** Names on one line, those that differ by their number alone together: "Bedroom 3, 4 and 5, bathroom". */
export function inOne(names: string[]): string {
  const by = new Map<string, string[]>();
  for (const name of names) { const m = /^(.+) (\d+)$/.exec(name), key = m ? m[1]! : name; by.set(key, [...(by.get(key) ?? []), ...(m ? [m[2]!] : [])]); }
  return together([...by].map(([name, numbers]) => (numbers.length ? `${name} ${R.list(numbers)}` : name)));
}

/** What the hours are, and what they do not know; nothing where there are none. */
function footWords(s: Sun, d: RoomsData): string {
  // A building the scan does not have has no last floor: its own is then one of them. Of that the ad's year may be all that says so.
  const others = s.guessed - (s.top === null ? 1 : 0), one = s.guessed === 1, rooms = s.standing.rooms.filter((r) => r.sides.length), trees = underTrees(rooms, s);
  if (!rooms.length) return '';
  const newer = s.top !== null ? (one ? 'A building close by is' : `${s.guessed} buildings close by are`)
    : `Its building ${others < 1 ? '' : `and ${others === 1 ? 'another' : `${others} others`} close by `}may be`;
  return [
    s.house && s.top !== 0 && new Set(rooms.map((r) => r.level)).size > 1 && (R.sorted(d) ? 'Each room’s hours are for its own floor.' : 'The bedroom’s hours are for the first floor, the others’ for the ground floor.'),
    covered(s, 'living') && ABOVE,
    trees.length && `Trees stand before the ${R.list(trees.map((r) => lower(R.brief(d, R.room(d, r.id)!))))}. They count as solid, in winter too, at their height of 2013 to 2015.`,
    s.guessed && `${newer} newer than the official heights: ${one ? 'its height is' : 'their heights are'} a guess.`,
    'Hours are for a clear day. The sky is clear about 1 hour in 5 in December, 2 in 5 in June.',
  ].filter(Boolean).join(' ');
}

/** For whom it is drawn: `tag`, the hunt they came from; `ad`, the address of an ad that is still up. */
export interface PartOptions { me: string; crew: Crew; tag?: string; ad?: string | null }

/** Rooms and sun, on a home's page. */
export function sunPart(s: Sun | null | undefined, o: PartOptions): string {
  if (!s || (s.why === 'gone' && !s.set?.building && s.standing.read !== 'yes')) return '';
  const reader: Reader = { me: o.me, crew: o.crew, tag: o.tag, ad: o.ad ?? null }, worth = worthOf(s.standing.rooms, s), d = dataOf(s, reader, worth), sorted = R.sorted(d), bare = R.unpictured(d), pictured = sorted && !bare;
  const to = (more: Record<string, string> = {}, hash = '') => esc(roomsHref(d.id, o.tag, more, hash)), open = `<section class="sun" id="sun" data-sun data-of="${esc(d.id)}"><h2>Rooms and sun${d.score === null ? '' : ` <span>${d.score} of 100</span>`}</h2>`;
  const button = (href: string, words: string) => `<a class="btn line" href="${href}"${/^https:/.test(href) ? ' target="_blank" rel="noreferrer"' : ''}>${esc(words)}</a> `, byRoom = sorted ? button(to(), bare ? 'Its rooms' : 'Photos by room') : '';
  if (!d.sides.length) return `${open} <p class="soft">${esc(d.why)}</p> <div class="s-do">${d.which ? button(esc(d.which.href), d.which.words) : ''}${byRoom}</div></section>`;

  const line = (href: string, name: string, value: string) => `<a class="rw fl" href="${href}"><b>${esc(name)}</b> <span class="fc">${esc(value)}${CHEVRON_RIGHT}</span></a> `;
  const floor = d.floor ? line(to({}, '#floor'), 'Floor', floorLine(s, reader, '')) : '', shut = R.shut(d, null);
  if (shut) return `${open} <p class="soft">${esc(`On the ${lower(K.floorName(s.shown))} floor every wall of its building stands against another.`)}</p><div class="rws">${floor}</div>${byRoom}</section>`;

  const row = (r: RoomShown) => {
    const now = s.standing.rooms.find((q) => q.id === r.id)!, w = worth.by.get(r.id), wait = R.waits(r), first = R.photosOf(d, r)[0], ad = r.by === 'photos' && now.note?.ad === 'differs' ? /The ad says [^.:]+/.exec(r.line)?.[0] : '';
    const says = [w ? w.good : R.start(r.line), r.by === 'hand' && r.sides.length ? lower(R.start(r.line)) : r.by === 'map' ? 'from the map' : '', ad ? lower(ad) : '', r.guess ? 'is that right?' : ''].filter(Boolean).join(' · ');
    return `<a class="rw${pictured ? '' : ' w'}" id="rw-${esc(r.id)}" href="${to({ room: r.id, ...(d.of ? { of: d.of } : {}) })}">${pictured ? `<span class="th">${first ? photo(first.src) : ''}${r.photos.length > 1 ? `<i>${r.photos.length}<span class="vh"> photos</span></i>` : ''}</span>` : ''}<b>${esc(r.name)}</b> <span class="fc${wait ? ' yet' : ''}">${
      esc(r.sides.length ? R.facing(d, r) : wait ? 'Which side?' : 'Side not known')}</span> <span class="s"><span>${esc(says)}</span>${w?.used ? ` <span class="pt">${Math.round(w.points!)} of ${w.of}<span class="vh"> points</span></span>` : ''}</span></a> `;
  };
  const asked = R.shown(d).filter((r) => r.asked), used = (r: RoomShown) => Number(!!r.sun?.used), waits = (r: RoomShown) => Number(R.waits(r)), many = asked.length > ROWS;
  const air = asked.filter((r) => r.is.some((k) => OUTDOORS.includes(k)) && !r.is.includes('living')), first = [...air].sort((a, b) => used(b) - used(a) || waits(b) - waits(a) || (b.sun?.points ?? -1) - (a.sun?.points ?? -1)).slice(0, OUTSIDE);
  const its = asked.filter((r) => (air.includes(r) ? first.includes(r) && (!many || used(r) || waits(r) || r.sides.length) : !many || used(r) || waits(r))); if (many) its.sort((a, b) => used(b) - used(a) || waits(b) - waits(a));
  const rest = [...asked, ...d.rooms.filter((r) => !r.asked)].filter((r) => !its.includes(r)), also = rest.length ? line(to(), 'Also', inOne(rest.map((r) => R.brief(d, r)))) : '';
  // Rooms with the same sun share a name over the picture of the year: "Living room, kitchen".
  const years = new Map<string, RoomShown[]>();
  for (const r of its) if (r.sides.length) { const sky = K.pack(skyAt(s.standing.rooms.find((q) => q.id === r.id)!, s), 1); years.set(sky, [...(years.get(sky) ?? []), r]); }
  const year = { lat: s.lat, lon: s.lon, rooms: [...years].map(([sky, of]) => ({ name: together(of.map((r) => `${R.brief(d, r)}${r.guess ? ` (${R.likely(r)})` : ''}`)), room: of[0]!.id, sky, say: worth.by.get(of[0]!.id)!.year })) };
  const top = d.score === null ? '<p class="soft">Say which side the living room is on, and this home gets its sun and its score.</p>' : `<div class="s-year" data-year="${esc(JSON.stringify(year))}"></div>`;
  const foot = footWords(s, d), how = !sorted ? (d.photos.length ? 'Its photos are not sorted by room yet.' : '') : bare ? 'The ad has no photos of its rooms.' : its.some((r) => r.by === 'photos') ? 'Read from the photos. Touch a room to see why.' : '';
  return `${open}${top}<a class="btn line s-map" href="${esc(itsSun(d.id, s.lat, s.lon, o.tag, { back: '1' }))}">Open the sun map</a>
${how ? `<p class="soft">${how}</p>` : ''}${asked.length ? '' : byRoom}<div class="rws">${its.map(row).join('')}${floor}${also}</div>${foot ? `<p class="cap">${esc(foot)}</p>` : ''}</section>`;
}

// ---------------------------------------------------------------- a touch of the page of before

/** One touch, from its form; the words of what is wrong with it otherwise. */
export function touchOf(f: { get(name: string): unknown }): Touch | string {
  const has = (n: string) => { const v = f.get(n); return typeof v === 'string' ? v.trim() : null; };
  const [undo, floor, building, room] = [has('undo'), has('floor'), has('building'), has('room')];
  if (undo !== null) return /^\d{1,15}$/.test(undo) ? { undo: Number(undo) } : '"undo" must be when it was set';
  if (floor !== null) return /^\d{1,3}$/.test(floor) ? { floor: Number(floor) } : '"floor" must be a floor';
  if (building !== null) return building === '' ? { building: null } : /^[A-Za-z0-9_.:/-]{1,40}$/.test(building) ? { building } : '"building" must be one on the drawing';
  const r = ROOMS.find((q) => q === room);
  if (!r) return '"room" must be a room';
  const [side, on, none] = [has('side'), has('on'), has('none')], yes = (v: string | null) => v === '1' || v === '0';
  if (side !== null && yes(on)) return /^\d{1,3}s?(c\d{1,2})?$/.test(side) ? { room: r, side, on: on === '1' } : '"side" must be a side';
  if (yes(none)) return { room: r, none: none === '1' };
  if (has('seen') === '1') return { room: r, seen: true };
  return 'a room needs a side, or none';
}

/** POST /p/{id}/sides: one touch of the page of before, by the five kinds of room, kept at once. A page of before that is still open gets an answer
 *  without its parts, which makes it load anew: as the page of rooms. */
export async function postSides(request: Request, env: Env, who: Who, id: string, url: URL, now: number): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return text('not a form', 400);
  }
  // A touch queued on a device two people share, by the one who was signed in before: theirs, and never kept as this one's (people.ts, hereOf).
  const by = form.get('person');
  if (typeof by === 'string' && by !== '' && by !== who.person.id) return text('Someone tapped this before you signed in. Nothing was saved.', 409);
  const t = touchOf(form);
  if (typeof t === 'string') return text(t, 400);
  const home = (await mergedInto(env, id)) ?? id, live = request.headers.get('x-live') === '1', done = await saveTouch(env, home, who.person.id, t, now);
  if (!done) return live ? text('this home is gone', 404) : notFound();
  return live ? fragment('') : seeOther(roomsHref(home, hintOf(who, url) ?? undefined, 'room' in t ? { room: t.room } : {}, 'floor' in t ? '#floor' : ''));
}
