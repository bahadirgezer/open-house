// Which building a home is in: asked on the official map round its address, where every house is a link to itself, and the one touched is asked
// about before it is kept. A page of its own, /p/{id}/rooms?building= (pages/rooms.ts): while nobody knows its building a home has no sides, and
// its rooms no sun. It works without script, and its forms load the page anew. And here is why a home has no sides, in words, for every page that
// says it. What is worked out and kept is lib/sun.ts's.

import type { Crew } from '../crew.ts';
import { CHEVRON_LEFT, esc } from '../lib/html.ts';
import { layersOf, whenOf } from '../lib/rooms.ts';
import { K, type Sun } from '../lib/sun.ts';
import { lambertKit } from '../map/lambert.ts';

export const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);
export const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
/** Names on one line: "Living room, kitchen". */
export const together = (names: string[]): string => names.map((n, i) => (i ? lower(n) : n)).join(', ');

/** The address of a home's rooms, or of what is asked there, for the hunt the reader came from (people.ts tagOf). */
export function roomsHref(id: string, tag?: string, more: Record<string, string> = {}, hash = ''): string {
  const q = new URLSearchParams(more);
  if (tag) q.set('c', tag);
  return `/p/${encodeURIComponent(id)}/rooms${q.size ? `?${q}` : ''}${hash}`;
}

// ---------------------------------------------------------------- why it has no sides

/** Everybody who said something of a home. */
export const people = (s: Sun): string[] => [...new Set(s.known.rows.flatMap((r) => [r.who, ...(r.said?.did ?? []).map((d) => d.who), ...(r.said?.layers ?? []).flatMap((l) => Object.values(l.rooms).flatMap((w) => w.side?.who ?? []))]))];
/** Who said which building a home is, or set its floor, whoever said something else of it since: in the row that said it last (lib/rooms.ts buildingOf, floorSet) the touch itself says so while it can be taken
 *  back; else it is known only where one person alone said all there is. */
export function whoSet(s: Sun, what: 'building' | 'floor'): string | null {
  const row = s.known.rows.filter((r) => whenOf(r)[what] !== undefined).sort((a, b) => whenOf(a)[what]! - whenOf(b)[what]!).at(-1), all = people(s);
  return row?.said?.did.filter((d) => d.words === what).at(-1)?.who ?? (all.length === 1 ? all[0]! : null);
}
/** Who pointed out its building, as the reader says it: "you", a name in their hunt, else "hand". */
export function setBy(s: Sun, me: string, crew?: Crew): string {
  const who = whoSet(s, 'building');
  return who === me ? 'you' : crew?.mates.find((m) => m.id === who)?.name || 'hand';
}
/** Whether sides of its rooms were set on the walls of this building (null: the register's): they count again once the home is in it. */
const setThere = (s: Sun, building: string | null): boolean => s.known.rows.some((r) => layersOf(r).some((l) => Object.values(l.rooms).some(({ side }) => side?.on.length && (side.walls === undefined ? r.building : side.walls) === building)));
/** Whether a person can say which building it is: the houses round its address are known, and it is not one of them yet. One they pointed
 *  out themselves can always be changed again, whatever came of it. */
export const asksWhich = (s: Sun): boolean => !s.sides.length && hasOthers(s) && (!!s.set?.building || (s.why !== 'large' && s.why !== 'gone'));
/** Whether its drawing has a house that can be pointed out. */
export const hasOthers = (s: Sun): boolean => !!s.plan?.houses.some(([id]) => id);

const WHY: Record<string, string> = {
  address: 'the official register does not know this address, so its building is not known.',
  none: 'the official map does not say which building this home is in.',      // a new one, an outbuilding, a garage between two towers
  two: 'the official register has this address between two buildings.',
  large: 'its building is over 2.000 m², and which of its walls are this home’s is not known.',
  shut: 'on the official map every wall of its building stands against another.',
};
/** The rest of the reasons, by what the page would have shown: hours of sun, or the sides of its rooms. */
const HOURS: Record<string, string> = {
  soon: 'Not worked out yet. It comes by itself, within a day.',
  outside: 'No hours of sun: the official maps they are worked out from are of Flanders and Brussels only.',
  gone: 'It is off the market, and was never worked out.',
};
const SIDES: Record<string, string> = {
  soon: 'Which way its rooms face is not worked out yet. It comes by itself.',
  never: 'Its ad gives no full address, so nobody can say which way its rooms face. The agent can tell you.',
  outside: 'Nobody can say which way its rooms face: the official maps are of Flanders and Brussels only.',
  gone: 'It is off the market, and which way its rooms face was never worked out.',
};
/** `by`: who pointed out its building (setBy). '' where nobody did. */
function pointed(s: Sun, by: string): string {
  if (!s.set?.building || (s.why !== 'soon' && s.why !== 'gone')) return '';
  return `${by === 'you' ? 'You pointed out its building' : by === 'hand' ? 'Its building was pointed out by hand' : `${by} pointed out its building`}. ${
    s.why === 'soon' ? 'Its sides come by themselves' : 'The home is off the market since, so its sides are not worked out'}`;
}
/** Why a home has no hours of sun, where those are what one looks for (the sun map). */
export function whyWords(s: Sun, by: string): string {
  const own = pointed(s, by), why = s.why ?? 'soon';
  if (why === 'never') return `No hours of sun: the ad gives no ${s.home.adStreet ? 'house number' : 'street'}, so its building is not known.`;
  return own ? `${own}${why === 'soon' ? ', within a day' : ''}.` : WHY[why] ? `No hours of sun: ${WHY[why]}` : HOURS[why] ?? HOURS.soon!;
}
/** Why nobody can say on which side its rooms are, where the rooms are what one looks at. */
export function whyNoSides(s: Sun, by: string): string {
  const own = pointed(s, by), why = s.why ?? 'soon';
  return own ? `${own}.` : WHY[why] ? capital(WHY[why]) : SIDES[why] ?? SIDES.soon!;
}

// ---------------------------------------------------------------- the drawing

const { gridTurn } = lambertKit();
/** Whole numbers as a path writes them: a minus needs no space before it. */
const nums = (v: number[]) => v.map((n, i) => (i && n >= 0 ? ` ${n}` : String(n))).join('');
/** A ring of the plan (x to the east, y to the north) as a closed path from the home's point, y down. */
function ringPath(r: number[]): string {
  let out = '', x = 0, y = 0;
  for (let i = 0; i < r.length; i += 2) {
    const [a, b] = [r[i]!, -r[i + 1]!];
    out += i ? (i === 2 ? 'l' : a - x < 0 ? '' : ' ') + nums([a - x, b - y]) : `M${nums([a, b])}`;
    [x, y] = [a, b];
  }
  return `${out}z`;
}
/** The middle of a ring's corners. */
function middle(r: number[]): [number, number] {
  let [x, y] = [0, 0];
  for (let i = 0; i < r.length; i += 2) { x += r[i]! / (r.length / 2); y += r[i + 1]! / (r.length / 2); }
  return [x, y];
}
/** What a ring encloses, in square metres. */
const area = (r: number[]) => Math.round(Math.abs(r.reduce((n, v, i) => n + (i % 2 ? -v * r[(i + 1) % r.length]! : v * r[(i + 3) % r.length]!), 0)) / 200);

/** The photo from the air under the drawing, for a wide window alone (lib/sun-style.ts): the site's own tiles, `far` decimetres to each side of the home's point, in hundredths of the drawing's box.
 *  The drawing stands on Belgium's grid, whose north is up to 1.4 degrees off theirs. */
function fromAbove(lat: number, lon: number, far: number): string {
  const z = far > 720 ? 19 : 20, n = 2 ** z, phi = (lat * Math.PI) / 180, size = (400750166.86 * Math.cos(phi)) / n, more = (far * 1.03) / size;
  const x = ((lon + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * n, at = (tiles: number) => (50 + (tiles * size * 50) / far).toFixed(3), out: string[] = [];
  for (let j = Math.floor(y - more); j <= y + more; j++) for (let i = Math.floor(x - more); i <= x + more; i++) out.push(`<img src="/tiles/aerial/${z}/${i}/${j}" alt="" loading="lazy" decoding="async" style="left:${at(i - x)}%;top:${at(j - y)}%">`);
  return `<div class="s-air" style="--tile:${((size * 50) / far).toFixed(3)}%;transform:translate(-50%,-50%) rotate(${(-gridTurn(lon)).toFixed(3)}deg)">${out.join('')}</div>`;
}
/** The houses and streets round its address, north up, far enough out for the four houses nearest to it to be whole. Each house is a link for a
 *  finger or a mouse alone: the same are links by name under the question. The scale is CSS's (lib/sun-style.ts). */
function drawing(s: Sun, chosen: string | null, href: (id: string) => string): string {
  const plan = s.plan!, around = plan.houses.map(([, r]) => ({ to: Math.hypot(...middle(r)), whole: Math.max(...r.map(Math.abs)) + 15 })).sort((a, b) => a.to - b.to).slice(0, 4);
  const near = Math.min(plan.reach, Math.max(200, ...around.map((q) => q.whole))), far = plan.reach;
  const link = (id: string, d: string) => `<a href="${esc(href(id))}" tabindex="-1">${d}</a>`, mark = (id: string | null) => (id !== null && id === chosen ? ' s-ot' : '');
  const houses = plan.houses.map(([id, r]) => { const d = `<path class="s-bd${mark(id)}" d="${ringPath(r)}"/>`; return id ? link(id, d) : d; }).join('');
  const own = plan.home?.length ? `<path class="s-me${mark(s.building)}" d="${plan.home.map(ringPath).join('')}"/>` : '';
  return `<div class="s-plan"><div class="s-in s-ask" style="--n:${far * 2};--c:${Math.max(100, far) * 2};--w:${Math.max(60, near * 2)};--h:${Math.max(60, near * 2)}" aria-hidden="true">`
    + `${fromAbove(s.lat, s.lon, far)}<svg viewBox="${-far} ${-far} ${far * 2} ${far * 2}" focusable="false">${plan.streets.map((r) => `<path class="s-st" d="${r.map(ringPath).join('')}"/>`).join('')}${houses}${own && s.building ? link(s.building, own) : own}</svg>`
    + '<i class="s-here"></i></div><span class="s-north" aria-hidden="true">N</span><span class="s-source"><span class="s-by">Bron: Luchtopnamen Digitaal Vlaanderen, </span>Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen</span></div>';
}

/** What the dot on the drawing is, which every distance is from (Sun.dot). */
const dotOf = (s: Sun): string => (s.dot === 'address' ? 'its address' : s.dot === 'ad' ? 'where its ad puts it' : `the one chosen ${s.set?.building === s.building ? 'now' : 'before'}`);
/** The buildings on the drawing that can be the home's, the nearest first, by where they stand from the dot: "14 m north-west"; with their
 *  size where two stand alike. First of all the one the dot is in: at its address, or the one a person chose. */
function buildings(s: Sun): Array<[string, string]> {
  const all = s.plan!.houses.filter(([id]) => id).map(([id, r]) => {
    const [x, y] = middle(r), away = Math.hypot(x, y);
    return { id, r, away, at: `${Math.max(1, Math.round(away / 10))} m ${lower(K.way((Math.atan2(x, y) * 180) / Math.PI))}` };
  }).sort((a, b) => a.away - b.away);
  return [...(s.building && s.plan!.home?.[0] ? [[s.building, s.dot === 'building' ? capital(dotOf(s)) : 'At its address'] as [string, string]] : []), ...all.map((q): [string, string] => [q.id, all.some((o) => o !== q && o.at === q.at) ? `${q.at}, ${area(q.r)} m²` : q.at])];
}

const LISTED = 8;   // buildings with a button of their own under the question: the nearest; the drawing has them all
/** The page that asks it. `asked`: the house just touched, by its id. The one a person pointed out before stays marked while its sides are not
 *  there. `by`: who pointed it out (setBy). */
export function picking(s: Sun, asked: string | null, tag: string | undefined, by: string, name: string): string {
  const kept = s.set?.building ?? null, all = buildings(s), there = (id: string | null) => id !== null && all.some(([h]) => h === id);
  const chosen = there(asked) ? asked : !s.sides.length && there(kept) ? kept : null, href = (id: string) => roomsHref(s.id, tag, { building: id });
  const at = all.find(([id]) => id === chosen)?.[1] ?? '', why = s.why === null || (s.why === 'soon' && !kept) ? '' : `${esc(whyNoSides(s, by))} `;
  const form = (building: string, button: string) => `<form method="post" action="${esc(roomsHref(s.id, tag))}"><input type="hidden" name="do" value="building"><input type="hidden" name="building" value="${esc(building)}">${button}</form>`;
  const which = chosen !== s.building ? `The one ${at} of ${dotOf(s)}.` : s.dot === 'building' ? `${at}.` : 'The one at its address.';
  const ask = chosen !== null && chosen !== kept
    ? `<h2>Is this its building?</h2><p class="soft">${esc(which)}${setThere(s, chosen === s.register ? null : chosen) ? ' The sides set there count again.' : s.standing.rooms.some((r) => r.by === 'hand') ? ' Which side its rooms are on is asked again.' : ''}</p>${form(chosen, '<button class="btn">Use this building</button>')}`
    : chosen !== null ? `<h2>This is its building</h2><p class="soft">${why}Touch another to change it.</p>`
      : `<h2>Which building is it?</h2><p class="soft">${why}Touch it on the map, or choose here, the nearest first. The dot is ${esc(dotOf(s))}.${s.plan!.home?.length ? '' : ' Not on the map yet? Leave it open.'}</p>`;
  const near = `<nav class="s-chips" aria-label="Buildings, the nearest first">${all.slice(0, LISTED).map(([id, words]) => `<a href="${esc(href(id))}"${id === chosen ? ' class="on" aria-current="true"' : ''}>${esc(words)}</a> `).join('')}</nav>`;
  const reset = kept ? `<div class="s-other">${form('', '<button class="link">Go by the official register again</button>')}</div>` : '';
  return `<div class="rs" data-sun data-of="${esc(s.id)}"><header class="rs-bar"><a class="s-up" href="${esc(roomsHref(s.id, tag, {}, s.sides.length ? '#floor' : ''))}">${CHEVRON_LEFT}Rooms</a><h1>Its building<small>${esc(name)}</small></h1><span></span></header>${drawing(s, chosen, href)}
<div class="rs-l"><div class="rs-in">${ask}${near}${reset}</div></div></div>`;
}
