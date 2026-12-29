// How a home was worked out (/p/{id}/trail): every step the system took on it, in order, with who took it, when, and what it left behind; and first
// of all, where those who speak of the home do not agree (trail.ts). It only reads: nothing on it can be tapped but links. It is one page for
// whoever wants to check a verdict, and for whoever wants to see how the whole works on one home.

import { countedOf } from '../lib/counted.ts';
import type { Env } from '../env.ts';
import { called, crewOf, type Crew } from '../crew.ts';
import { hintOf } from '../shown.ts';
import { hinted, tagOf, type Who } from '../people.ts';
import { homeHuntOf } from './strip.ts';
import { railState } from './settings.ts';
import { capital, lower, roomsHref, whyNoSides, whyWords } from './which-building.ts';
import { mergedInto, parseList, parseObject, trailRows, type TrailRows } from '../store.ts';
import { assessmentOf, clashesOf, sourceName, type Ad, type By, type Clash, type Facts, type Region, type Verdict } from '../trail.ts';
import { DIM_LABEL, readFit, type Dim } from '../lib/draw.ts';
import { likely, type PhotoNow, type RoomNow } from '../lib/rooms.ts';
import { K, skyAt, sunOf, underTrees, worthOf, yearAt, type Sun } from '../lib/sun.ts';
import { CHEVRON_LEFT, dayMonth, esc, euro, isHttps, label, notFound, outLink, page, photo, place, seeOther, stamp, streetLine, TIER_LABEL } from '../lib/html.ts';

type Json = Record<string, unknown>;
const list = (w: string[]): string => (w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w.join(''));
const many = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;
const has = (v: unknown): boolean => v !== null && v !== undefined && v !== '';
/** "claude-sonnet-5-6" as one says it: "Sonnet 5.6". */
const model = (m: unknown): string => capital(String(m ?? '').replace(/^claude-/, '').replace(/-(\d+)-(\d+).*$/, ' $1.$2').replace(/-(\d+)$/, ' $1')) || 'A model';

// ---------------------------------------------------------------- what is known, as trail.ts takes it

/** The region of a postcode (house/listing.py region_of); null outside the two whose labels and maps the site has. */
const regionOf = (postcode: unknown): Region | null => { const n = Number(postcode); return n >= 1000 && n <= 1299 ? 'brussels' : (n >= 1500 && n <= 3999) || (n >= 8000 && n <= 9999) ? 'flanders' : null; };

/** What the two readers of the photos differed on, and what the third made of it. The reader's own answer is `one`, and it is sure to stand only where the third settled the point and
 *  moved no photo of it. A photo it moved may have gone to a third place, and of bedrooms it may say that the ad is right: there its own words tell, and nothing is ticked. */
export function pointsOf(trace: Json): Facts['points'] {
  const all = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === 'object') : []), examined = all((trace.examiner as Json | undefined)?.points);
  const moved = new Set((Array.isArray(trace.moved) ? trace.moved : []).map((m) => (Array.isArray(m) ? Number(m[0]) : NaN)));
  return all(trace.points).filter((p) => p.ours === 'X' || p.ours === 'Y').map((p) => {
    const e = examined.find((q) => q.point === p.point), [one, other] = p.ours === 'X' ? [p.X, p.Y] : [p.Y, p.X], settled = e?.settled === true;
    return { alarm: String(p.alarm), one: String(one ?? ''), other: String(other ?? ''), settled, sure: typeof e?.sure === 'number' ? e.sure : null, why: typeof e?.why === 'string' ? e.why : '',
      stands: settled && p.alarm === 'checker' && !(Array.isArray(p.photos) ? p.photos : []).some((n) => moved.has(Number(n))) };
  });
}

const wayOf = (s: Sun, n: number): string => lower(K.way(s.sides[n]!.az));
const waysOf = (s: Sun, sides: number[]): string[] => [...new Set(sides.map((n) => wayOf(s, n)))];
/** A room's hours of direct sun a day, a number a month. */
const hoursOf = (s: Sun, r: RoomNow): number[] => K.hours(skyAt(r, s), yearAt(s.lat, s.lon)).map((m) => m[0]! + m[1]! + m[2]!);

export function factsOf(t: TrailRows, s: Sun | null, crew: Crew, me: string): Facts {
  const ads: Ad[] = t.listings.map((l) => ({ key: String(l.key), source: String(l.source), gone: Number(l.gone) === 1, first_seen: Number(l.first_seen), data: parseObject(l.data),
    before: t.events.filter((e) => e.kind === 'description' && e.listing_key === l.key && e.old).map((e) => ({ until: e.at, text: e.old! })) }));
  const worth = s ? worthOf(s.standing.rooms, s) : null, trees = new Set(s ? underTrees(s.standing.rooms, s).map((r) => r.id) : []);
  const answer = t.answers[0];
  return {
    counted: countedOf(t.input?.json), region: regionOf(t.property.postcode), house: t.property.type === 'house', ads,
    verdicts: t.verdicts.map((v): Verdict => ({ id: String(v.id), home: String(v.property_id), stage: String(v.stage), tier: String(v.tier), score: Number(v.score), at: Number(v.at), models: String(v.models ?? ''), judge: String(v.judge_version ?? ''),
      input: String(v.input_hash ?? ''), combined: v.stage === 'final' && !!parseObject(v.raw).second, current: Number(v.current) === 1, why: String(v.why ?? ''), fit: readFit(v.fit) ?? {}, facts: (parseObject(v.raw).facts as Verdict['facts'] | undefined) ?? null })),
    answer: answer && (answer.thumb === 1 || answer.thumb === -1) ? { thumb: answer.thumb, who: called(crew, String(answer.person_id), me) } : null,
    rooms: s ? s.standing.rooms.map((r) => { const w = worth!.by.get(r.id); return { name: r.name, kind: r.is[0]!, sides: waysOf(s, r.sides), ad: waysOf(s, r.ad).length ? waysOf(s, r.ad) : [...new Set((r.note?.says ?? []).map((a) => lower(K.way(a))))],
      differs: r.note?.ad === 'differs', guess: r.guess, why: r.note?.why ?? '', year: w?.year ?? null, evening: w?.evening ?? null, hours: r.sides.length ? hoursOf(s, r) : null, trees: trees.has(r.id) }; }) : [],
    photos: s?.standing.read === 'yes' ? s.standing.photos.map((p) => ({ n: p.n, of: p.of, real: p.real, flag: p.flag, room: s.standing.rooms.find((r) => r.id === p.in)?.name ?? null })) : [],
    points: pointsOf(parseObject(t.read?.trace)),
  };
}

// ---------------------------------------------------------------- what does not agree

const BY: Record<By, string> = { form: 'Form', words: 'Words', old: 'Old ad', photos: 'Photos', map: 'Map', judge: 'Judge', person: 'You' };
const CHECK = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function clashCard(c: Clash, step: number): string {
  return `<li class="cl${c.open ? ' open' : ''}" id="c-${esc(c.id.replace(/[^a-z0-9]+/gi, '-'))}"><h3>${esc(c.what)} <a href="#s-${c.step}">Step ${step}</a></h3><dl>${c.says.map((s) =>
    `<div class="by-${s.by}${s.right ? ' right' : ''}"><dt>${esc(s.who)}</dt><dd>${esc(s.says)}${s.right ? `${CHECK}<span class="vh"> (this one stands)</span>` : ''}${s.quote ? `<q>${esc(s.quote)}</q>` : ''}</dd></div>`).join('')}</dl><p class="so"><b>${c.open ? 'Open.' : 'Settled.'}</b> ${esc(c.so ?? (c.open ? 'No rule settles it.' : ''))}</p></li>`;
}

// ---------------------------------------------------------------- the steps

type StepId = Clash['step'] | 'ads' | 'doc' | 'screen' | 'phone';
/** `who`: by whom, and when. `none`: not reached. */
interface Step { id: StepId; name: string; who: string; html: string; none?: true }
const quiet = (words: string) => `<p class="soft">${esc(words)}</p>`;

const COUNTED: Array<[string, (d: Json) => string]> = [
  ['price', (d) => (has(d.price) ? euro(Number(d.price)) : '')], ['bedrooms', (d) => (has(d.bedrooms) ? many(Number(d.bedrooms), 'bedroom') : '')], ['living_m2', (d) => (has(d.living_m2) ? `${d.living_m2} m²` : '')],
  ['epc_label', (d) => (has(d.epc_label) || has(d.epc_kwh) ? `EPC ${[d.epc_label, has(d.epc_kwh) ? `${d.epc_kwh} kWh/m²` : ''].filter(has).join(', ')}` : '')], ['build_year', (d) => (has(d.build_year) ? `built ${d.build_year}` : '')]];
function adsStep(t: TrailRows): Step {
  const rows = t.listings.map((l) => {
    const d = parseObject(l.data), gone = Number(l.gone) === 1, prices = t.events.filter((e) => e.listing_key === l.key && e.kind === 'price' && has(e.old) && has(e.new)).map((e) => `${euro(Number(e.old))} to ${euro(Number(e.new))} on ${dayMonth(e.at)}`);
    const shots = Array.isArray(d.photos) ? d.photos.length : 0, words = typeof d.description === 'string' ? d.description.trim() : '';
    return `<li${gone ? ' class="was"' : ''}><p><b>${outLink(l.url, sourceName(String(l.source)))}</b> <span class="soft">${gone ? `gone, seen ${dayMonth(Number(l.first_seen))} to ${dayMonth(Number(l.last_seen))}` : `since ${dayMonth(Number(l.first_seen))}`}</span></p><p>${
      esc([...COUNTED.map(([, say]) => say(d)).filter(Boolean), many(shots, 'photo')].join(' · '))}</p>${prices.length ? `<p class="soft">${esc(`Price ${prices.join(', ')}`)}</p>` : ''}${words ? `<details><summary>Its words</summary><p class="words">${esc(words)}</p></details>` : ''}</li>`;
  });
  const first = Math.min(...t.listings.map((l) => Number(l.first_seen)));
  return { id: 'ads', name: 'Gather the ads', who: `Code${Number.isFinite(first) ? `, since ${dayMonth(first)}` : ''}`, html: rows.length ? `<ul class="ads">${rows.join('')}</ul>` : quiet('It has no ad any more.') };
}

const JOINED: Record<string, string> = { photos: 'their photos are the same', address: 'they have one address' };
function oneStep(t: TrailRows, crew: Crew, me: string): Step {
  const n = t.listings.length, joined = t.joins.map((j) => { const hand = j.who === 'him', its = parseList(j.listings).length;
    return `<li>${esc(`${dayMonth(Number(j.at))}: another home became this one${its ? `, with ${many(its, 'ad')}` : ''}, ${hand ? `${called(crew, null, me) === 'You' ? 'you' : 'a person'} said so` : `because ${JOINED[String(j.rule)] ?? 'the rules found them the same'}`}.`)}</li>`; });
  const known = has(t.property.address_id) ? 'The official register has its address.' : has(t.property.address_key) ? 'Its ads give an address.' : 'No ad gives its address.';
  const html = `<p>${esc(n > 1 ? `${n} ads are one home.` : n === 1 ? 'One ad, one home.' : 'No ad is left.')} ${esc(known)}</p>${joined.length ? `<ul class="dots">${joined.join('')}</ul>` : ''}`;
  return { id: 'one', name: 'Find out which ads are one home', who: t.joins.some((j) => j.who === 'him') ? 'Code and a person' : 'Code', html };
}

/** What is said of a fact in what the judge read: once, or by each ad that says another thing. */
function told(k: string, v: unknown, ads: Map<string, string>): string {
  if (typeof v === 'number') return k === 'price' ? euro(v) : String(v);
  if (v === 'NON_FLOOD_ZONE') return 'not in one';
  if (typeof v === 'string') return /^[A-Z_]{4,}$/.test(v) ? capital(v.toLowerCase().replace(/_/g, ' ')) : v;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return Array.isArray(v) ? v.map(String).join(', ') : v === true ? 'yes' : v === false ? 'no' : String(v);
  const by = new Map<string, string[]>(), sites = new Map([...ads].map(([key, name]) => [key.split(':')[0]!, name]));      // a site whose ads all say one thing stands for them
  for (const [key, its] of Object.entries(v)) { const say = told(k, its, ads); by.set(say, [...(by.get(say) ?? []), ads.get(key) ?? sites.get(key) ?? 'an old ad']); }
  return [...by].map(([its, from]) => `${its} (${from.length > 2 ? many(from.length, 'ad') : list([...new Set(from)])})`).join(' or ');
}
const FACT: Record<string, string> = { price: 'Price', bedrooms: 'Bedrooms', living_m2: 'Living area, m²', plot_m2: 'Plot, m²', epc_label: 'Energy label', epc_kwh: 'Energy, kWh/m²', build_year: 'Built', condition: 'State', floor: 'Floor', garage_box: 'Garage box', parking_indoor: 'Parking inside', parking_outdoor: 'Parking outside', flood_zone: 'Flood zone', renovation_obligation: 'Must be renovated' };
function docStep(t: TrailRows, judged: boolean): Step {
  if (!t.input) return { id: 'doc', name: 'Make one document of it', who: 'Code', html: quiet(judged ? 'What this verdict read is no longer kept.' : 'Not yet.'), none: true };
  const doc = parseObject(t.input.json), home = (doc.home ?? {}) as Json, ads = new Map(t.listings.map((l) => [String(l.key), sourceName(String(l.source))]));
  const rows = Object.entries(FACT).filter(([k]) => has(home[k])).map(([k, name]) => { const apart = typeof home[k] === 'object' && !Array.isArray(home[k]); return `<div${apart ? ' class="apart"' : ''}><dt>${esc(name)}</dt><dd>${esc(told(k, home[k], ads))}</dd></div>`; });
  return { id: 'doc', name: 'Make one document of it', who: `Code, ${dayMonth(Number(t.input.at))}`, html: `<p>${esc(`This is what the judge reads${doc.reading ? '. It opens no photo: what they show was written down before' : ', with the photos'}. Where ads differ, the judge gets the value that counts and why. Only unresolved facts are listed by source.`)}</p><dl class="facts">${rows.join('')}</dl><details><summary>${
    esc(`The whole document, ${Math.max(1, Math.round(String(t.input.json).length / 1000))} KB`)}</summary><pre tabindex="0">${esc(JSON.stringify(doc, null, 2))}</pre></details>` };
}

function screenStep(v: Json | undefined, judged: boolean): Step {
  const raw = v ? parseObject(v.raw) : {}, head = { id: 'screen' as const, name: 'Rule out what clearly breaks a rule' };
  if (!v) return { ...head, who: 'Small model', html: quiet(judged ? 'Nothing ruled it out.' : 'Not yet.'), ...(judged ? {} : { none: true as const }) };
  return { ...head, who: `${model(v.models)}, ${dayMonth(Number(v.at))}`, html: `<p>${esc(`Ruled out: ${String(v.why)}`)}</p>${has(raw.rule) ? `<p class="soft">${esc(`The rule: “${raw.rule}”`)}</p>` : ''}${has(raw.evidence) ? `<p class="soft">${esc(`What it saw: “${raw.evidence}”`)}</p>` : ''}` };
}

const MARK: Partial<Record<PhotoNow['real'], string>> = { drawn: 'Drawn', furnished: 'Staged' };
const shot = (p: PhotoNow): string => { const what = p.of === 'another' ? 'Another home' : MARK[p.real] ?? ''; return isHttps(p.url) ? `<figure>${photo(p.url)}<figcaption>${p.n}${what ? ` ${esc(what)}` : ''}</figcaption></figure>` : ''; };
const NOT_READ: Record<string, string> = { soon: 'Not yet.', failed: 'Its photos could not be read.', never: 'It was off the market before its photos were read.', none: 'It has no photos.' };
function roomsStep(s: Sun | null, t: TrailRows, f: Facts, tag: string | undefined): Step {
  const head = { id: 'rooms' as const, name: 'Read the photos, room by room' };
  if (!s || s.standing.read !== 'yes') return { ...head, who: 'Readers of photos', html: quiet(NOT_READ[s?.standing.read ?? 'soon'] ?? 'Not yet.'), none: true };
  const st = s.standing, at = new Map(st.photos.map((p) => [p.n, p])), rows = st.rooms.map((r) => ({ name: r.name, more: [r.m2 ? `${r.m2} m²` : '', r.from === 'words' ? 'from the ad’s words' : r.from === 'plan' ? 'from the plan' : ''].filter(Boolean).join(', '), photos: r.photos.flatMap((n) => at.get(n) ?? []) }));
  const placed = new Set(rows.flatMap((r) => r.photos.map((p) => p.n))), rest = st.photos.filter((p) => !placed.has(p.n)), foreign = rest.filter((p) => p.of === 'another'), others = rest.filter((p) => p.of !== 'another');
  const strip = (name: string, more: string, photos: PhotoNow[]) => `<li><h3>${esc(name)}${more ? ` <span>${esc(more)}</span>` : ''}</h3>${photos.length ? `<div class="shots" tabindex="0" role="group" aria-label="${esc(`Photos: ${name}`)}">${photos.map(shot).join('')}</div>` : quiet('No photo.')}</li>`;
  const flags = [...new Map(st.photos.filter((p) => p.flag).map((p) => [p.flag, p.n]))].map(([what, n]) => `${what} (photo ${n})`), trace = parseObject(t.read?.trace), odd = Array.isArray(trace.points) ? trace.points.length : 0, third = !!trace.examiner, second = third || !!trace.checker;
  // What the readers said is kept only as far as it fits, so nothing is claimed of one that left no word.
  const how = odd ? (third ? `Two readers looked apart from each other, and a third looked at ${odd === 1 ? 'the one point' : `the ${odd} points`} that stayed in doubt.` : `Two readers looked apart from each other, and ${many(odd, 'point')} stayed in doubt.`) : second ? 'Two readers looked apart from each other, and agreed.' : '';
  return { ...head, who: `${third ? 'Three readers' : second ? 'Two readers' : 'Readers of photos'}${t.read ? `, ${dayMonth(Number(t.read.read_at))}` : ''}`, html: `<p>${esc(`${many(st.photos.length, 'photo')} in ${many(st.rooms.length, 'room')}. ${how}`.trim())}</p><ul class="rooms">${
    rows.map((r) => strip(r.name, r.more, r.photos)).join('')}${foreign.length ? strip('Of another home', 'they count for nothing', foreign) : ''}${others.length ? strip('In no room', 'the street, the building, a plan', others) : ''}</ul>${
    flags.length ? `<h3>What it noticed</h3><ul class="dots">${flags.map((w) => `<li>${esc(capital(w))}</li>`).join('')}</ul>` : ''}${st.doubts.length ? `<h3>What it was not sure of</h3><ul class="dots">${st.doubts.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}<p><a href="${esc(roomsHref(s.id, tag))}">The rooms, and the map with their walls</a></p>` };
}

const sideOfRoom = (s: Sun, r: RoomNow): string => (r.sides.length ? `${r.guess ? `${likely(r.note?.sure ?? null)} ` : ''}${list(waysOf(s, r.sides))}` : 'not known');
const HOW: Record<string, string> = { hand: 'a person said so', photos: 'by its photos', map: 'by the map' };
/** The building from above, north up, with the walls its rooms are on in the colour of the sun and the rooms' numbers beside them. */
function wallsMap(s: Sun, rooms: RoomNow[]): string {
  const ring = (r: number[]) => `M${Array.from({ length: r.length / 2 }, (_, i) => `${r[i * 2]} ${-r[i * 2 + 1]!}`).join('L')}Z`, own = s.plan?.home ?? [], pts = [...own.flat(), ...s.sides.flatMap((q) => q.walls.flatMap((w) => w.slice(0, 4)))];
  if (!s.plan || !own.length || !pts.length) return '';
  const far = Math.max(...pts.map(Math.abs)) + 70, used = new Map<number, number[]>();
  rooms.forEach((r, i) => r.sides.forEach((n) => used.set(n, [...(used.get(n) ?? []), i + 1])));
  const walls = [...used].map(([n, nums]) => {
    const q = s.sides[n]!, long = [...q.walls].sort((a, b) => Math.hypot(b[2]! - b[0]!, b[3]! - b[1]!) - Math.hypot(a[2]! - a[0]!, a[3]! - a[1]!))[0]!, a = (q.az * Math.PI) / 180, size = far / 11;
    const [x, y] = [(long[0]! + long[2]!) / 2 + Math.sin(a) * size * 1.7, -((long[1]! + long[3]!) / 2 + Math.cos(a) * size * 1.7)];
    return `${q.walls.map((w) => `<path class="t-w" d="M${w[0]} ${-w[1]!}L${w[2]} ${-w[3]!}"/>`).join('')}<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${(size * 1.25).toFixed(1)}">${nums.join(', ')}</text>`;
  }).join('');
  return `<div class="t-map"><svg viewBox="${-far} ${-far} ${far * 2} ${far * 2}" role="img" aria-label="${esc(`The building from above. ${rooms.map((r, i) => `${i + 1}: ${r.name}, ${sideOfRoom(s, r)}`).join('. ')}.`)}">${s.plan.streets.map((r) => `<path class="t-s" d="${r.map(ring).join('')}"/>`).join('')}${
    s.plan.houses.map(([, r]) => `<path class="t-b" d="${ring(r)}"/>`).join('')}<path class="t-m" d="${own.map(ring).join('')}"/>${walls}</svg><span class="t-north" aria-hidden="true">N</span></div>`;
}
const faces = (r: RoomNow): boolean => r.sides.length > 0 || r.left !== null || r.note !== null;
function sidesStep(s: Sun | null): Step {
  const head = { id: 'sides' as const, name: 'Find the wall each room is on' }, rooms = s?.standing.rooms.filter(faces) ?? [];
  if (!s || !s.sides.length || !rooms.length) return { ...head, who: 'Map and photos', html: quiet(s && !s.sides.length ? whyNoSides(s, '') : 'Not yet.'), none: true };
  const items = rooms.map((r) => `<li><p><b>${esc(r.name)}</b>, ${esc(sideOfRoom(s, r))}${r.sides.length && r.by ? ` <span class="soft">${esc(`${HOW[r.by]}${r.by === 'photos' && r.note?.sure ? `, ${r.note.sure}% sure` : ''}`)}</span>` : ''}</p>${r.note?.why ? `<p class="soft">${esc(r.note.why)}</p>` : ''}</li>`);
  return { ...head, who: `Map and photos${s.read_at ? `, ${dayMonth(s.read_at)}` : ''}`, html: `<div class="t-two">${wallsMap(s, rooms)}<ol class="t-n">${items.join('')}</ol></div>` };
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
function bars(hours: number[], words: string): string {
  return `<svg class="t-bars" viewBox="0 0 144 67" role="img" aria-label="${esc(words)}">${[4, 8, 12].map((h) => `<path class="g" d="M0 ${54 - h * 4}H144"/>`).join('')}${hours.map((h, m) => `<rect x="${m * 12 + 1.5}" y="${(54 - Math.max(0.6, h * 4)).toFixed(1)}" width="9" height="${Math.max(0.6, h * 4).toFixed(1)}"${h < 0.15 ? ' class="no"' : ''}/><text x="${m * 12 + 6}" y="64">${MONTHS[m]}</text>`).join('')}</svg>`;
}
function sunStep(s: Sun | null, f: Facts): Step {
  const head = { id: 'sun' as const, name: 'Count the hours of sun' }, worth = s ? worthOf(s.standing.rooms, s) : null, rooms = f.rooms.filter((r) => r.hours);
  if (!s || !rooms.length) return { ...head, who: 'Code', html: quiet(s && !s.sides.length ? whyWords(s, '') : 'Not yet.'), none: true };
  return { ...head, who: `Code${s.looked ? `, maps of ${dayMonth(s.looked)}` : ''}`, html: `<p>${esc(`From the sun’s path and the height of every building, hill and tree around it${s.house ? '' : `, on floor ${s.shown}`}.${worth!.score !== null ? ` Its sun score: ${worth!.score} of 100.` : ''}`)}</p><ul class="hours">${
    rooms.map((r) => { const say = [r.year, r.evening].filter(Boolean).join('. '); return `<li>${bars(r.hours!, `${r.name}: ${say}`)}<div><p><b>${esc(r.name)}</b>, ${esc(`${r.guess ? 'perhaps ' : ''}${list(r.sides)}`)}</p><p class="soft">${esc(say)}</p></div></li>`; }).join('')}</ul><p class="cap">Hours of direct sun a day, by month. The lines are 4, 8 and 12 hours.</p>` };
}

const dim = (k: string, d: Dim): string => `<div><dt>${esc(DIM_LABEL[k] ?? k)}</dt><dd><span class="pips" role="img" aria-label="${d.score === null ? 'not known' : `${d.score} of 4`}">${[1, 2, 3, 4].map((n) => `<i${d.score !== null && n <= d.score ? ' class="on"' : ''}></i>`).join('')}</span>${esc(d.note ?? (d.score === null ? 'Not in the ad' : ''))}</dd></div>`;
const called_ = (v: Json): string => `<b class="t ${esc(v.tier)}">${label(TIER_LABEL, v.tier)}, ${esc(v.score)}</b>`;
const lines = (title: string, raw: unknown): string => { const all = parseList(raw); return all.length ? `<h3>${title}</h3><ul class="dots">${all.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''; };
/** Why a home was judged again: other things to read, other rules or judges to read them by, or, with neither, another ear for the same. */
function again(v: Json, before: Json | undefined): string {
  if (!before) return 'the first time';
  if (v.property_id !== before.property_id) return 'as another home, before they were one';
  const [input, judge] = [v.input_hash !== before.input_hash, v.judge_version !== before.judge_version];
  return input && judge ? 'new facts, new instructions' : input ? 'new facts' : judge ? 'the same facts, new instructions' : 'the same facts, the same instructions';
}
function judgeSteps(t: TrailRows, verdicts: Verdict[]): [Step, Step] {
  const seen = t.verdicts.filter((v) => v.stage !== 'screen'), now = seen.find((v) => Number(v.current) === 1 && v.property_id === t.property.id) ?? null;
  const pairs = new Map(verdicts.filter((v) => v.stage === 'final').map((v) => [v.id, assessmentOf(verdicts, v)?.id]));
  const first = now?.stage === 'final' ? seen.find((v) => v.id === pairs.get(String(now.id))) : now;
  const judge = { id: 'judge' as const, name: 'Judge it against what you want' }, second = { id: 'second' as const, name: 'Check it, before it may ring' };
  const by = first ?? now, firsts = seen.filter((v) => v.stage === 'assess'), old = firsts.filter((v) => v !== by);
  const past = old.map((v) => { const pair = seen.find((q) => pairs.get(String(q.id)) === v.id), before = firsts.slice(0, firsts.indexOf(v)).filter((q) => q.property_id === v.property_id).at(-1);
    return `<li><time datetime="${new Date(Number(v.at)).toISOString()}">${dayMonth(Number(v.at))}</time> ${called_(v)}${pair ? ` then ${called_(pair)}` : ''} <span class="soft">${esc(v.property_id !== t.property.id && !before ? 'as another home, before they were one' : again(v, before))}</span></li>`; });
  const history = past.length ? `<details><summary>${esc(`Judged ${many(past.length, 'time')} before`)}</summary><ul class="past">${past.join('')}</ul></details>` : '';
  if (!now || !by) {
    const out = t.verdicts.some((v) => v.stage === 'screen' && Number(v.current) === 1);
    return [{ ...judge, who: 'A judge', html: quiet(!t.verdicts.length ? 'Not yet.' : !seen.length ? 'It was ruled out before a judge saw it.' : out ? 'It was ruled out after it was last judged.' : 'No verdict on it counts now.') + history, none: true }, { ...second, who: 'A second judge', html: quiet('Not yet.'), none: true }];
  }
  const fit = readFit(by.fit);
  return [
    { ...judge, who: `${model(by.models)}, ${dayMonth(Number(by.at))}`, html: `<p>${called_(by)} ${esc(by.why)}</p>${fit ? `<dl class="fit">${Object.entries(fit).map(([k, d]) => dim(k, d)).join('')}</dl>` : ''}${lines('What may be wrong', by.red_flags)}${lines('What it could not find out', by.unknowns)}${history}` },
    now.stage === 'final' ? { ...second, who: `${model(now.models)}, ${dayMonth(Number(now.at))}`, html: `<p>${called_(now)} ${esc(now.why)}</p>${lines('What may be wrong', now.red_flags)}` }
      : { ...second, who: 'A second judge', html: quiet(now.tier === 'opportunity' ? 'Not yet.' : 'Only an opportunity is checked again.'), none: true },
  ];
}

function phoneStep(t: TrailRows): Step {
  const p = t.push, head = { id: 'phone' as const, name: 'Ring the phone' };
  if (!p) return { ...head, who: 'Code', html: quiet('It did not ring for this home.'), none: true };
  if (has(p.sent_at)) return { ...head, who: `Code, ${stamp(Number(p.sent_at))}`, html: `<div class="ring"><b>${esc(p.title)}</b><p>${esc(p.message)}</p></div>` };
  return { ...head, who: 'Code', html: quiet(has(p.held_below) ? `Held back: its score was under ${p.held_below}, the line that day.` : 'Waiting to go out.') };
}
function youStep(t: TrailRows, crew: Crew, me: string): Step {
  const head = { id: 'you' as const, name: 'Hear what you think' };
  if (!t.answers.length) return { ...head, who: 'You', html: quiet('No answer yet.'), none: true };
  const a = t.answers[0]!;
  return { ...head, who: `${called(crew, String(a.person_id), me)}, ${dayMonth(Number(a.at))}`, html: `<p><b>${a.thumb === 1 ? 'Worth a visit' : a.thumb === -1 ? 'Not for me' : 'Not sure'}</b></p>${has(a.because) ? `<p>“${esc(a.because)}”</p>` : ''}${quiet('The judge reads this the next time it looks at a home.')}` };
}

// ---------------------------------------------------------------- the page

export function trailBody(t: TrailRows, s: Sun | null, o: { crew: Crew; me: string; tag: string | undefined }): string {
  const f = factsOf(t, s, o.crew, o.me), clashes = clashesOf(f), open = clashes.filter((c) => c.open).length, judged = t.verdicts.some((v) => v.stage !== 'screen');
  const steps: Step[] = [adsStep(t), oneStep(t, o.crew, o.me), docStep(t, judged), screenStep(t.verdicts.filter((v) => v.stage === 'screen' && Number(v.current) === 1).at(-1), judged), roomsStep(s, t, f, o.tag),
    sidesStep(s), sunStep(s, f), ...judgeSteps(t, f.verdicts), phoneStep(t), youStep(t, o.crew, o.me)];
  const at = (id: string) => steps.findIndex((q) => q.id === id) + 1, name = streetLine(t.property) || place(t.property.postcode) || 'The home';
  const top = clashes.length ? `<ul class="clashes">${[...clashes].sort((a, b) => Number(b.open) - Number(a.open)).map((c) => clashCard(c, at(c.step))).join('')}</ul>` : quiet('Everybody who speaks of this home says the same.');
  return `<div class="page trail"><a class="back" href="/p/${encodeURIComponent(String(t.property.id))}${hinted(o.tag)}">${CHEVRON_LEFT}Home</a><h1 class="title">How it was worked out</h1><p class="lead">${esc([name, streetLine(t.property) ? place(t.property.postcode) : ''].filter(Boolean).join(', '))}</p>
<div class="t-cols"><section class="t-not" aria-labelledby="t-not"><h2 id="t-not">What does not agree${clashes.length ? ` <span>${esc(open === clashes.length ? `${open} open` : open ? `${clashes.length}, ${open} open` : `${clashes.length}, all settled`)}</span>` : ''}</h2>${top}</section>
<section class="t-steps" aria-labelledby="t-steps"><h2 id="t-steps">Step by step</h2><ol class="steps">${steps.map((q, i) => { const its = clashes.filter((c) => c.step === q.id);
    return `<li id="s-${q.id}"${q.none ? ' class="none"' : ''}><div class="h"><i aria-hidden="true">${i + 1}</i><h3>${esc(q.name)}</h3><span>${esc(q.who)}</span></div><div class="b">${its.length ? `<p class="its">${esc(`${its.length === 1 ? 'Does' : 'Do'} not agree:`)} ${its.map((c) => `<a href="#c-${esc(c.id.replace(/[^a-z0-9]+/gi, '-'))}">${esc(c.what.toLowerCase())}</a>`).join(', ')}</p>` : ''}${q.html}</div></li>`; }).join('')}</ol></section></div></div>`;
}

/** GET /p/{id}/trail. */
export async function renderTrail(env: Env, who: Who, id: string, url: URL, now: number): Promise<Response> {
  const became = await mergedInto(env, id);
  if (became) return seeOther(`/p/${encodeURIComponent(became)}/trail${url.search}`);
  const hunt = hintOf(who, url) ?? await homeHuntOf(env, who, id);
  const [t, s, crew, rail] = await Promise.all([trailRows(env, hunt, id), sunOf(env, id, null), crewOf(env, hunt), railState(env, { ...who, page: hunt }, now)]);
  if (!t) return notFound();
  return page('How it was worked out', trailBody(t, s, { crew, me: who.person.id, tag: tagOf(who, hunt) }), 200, true, { active: 'home', bodyClass: 'solo', css: TRAIL_CSS, rail });
}

const TRAIL_CSS = `
.trail{max-width:1240px}.trail .title{margin-top:2px}.trail h2{font-size:1.125rem;font-weight:650;margin:26px 0 12px}.trail h2 span{color:var(--soft);font-weight:400}
.trail .soft{color:var(--soft)}.trail p{margin:0;line-height:1.5}.trail ul,.trail ol{list-style:none;margin:0;padding:0}.trail a{color:var(--blue)}
.cl{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:0 0 10px;scroll-margin-top:16px}.cl.open{border-color:var(--amber)}.cl:target,.steps>li:target .h{outline:2px solid var(--blue);outline-offset:3px;border-radius:12px}
.cl h3{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:0 0 6px;font-size:1rem;font-weight:600}.cl h3 a{flex:none;white-space:nowrap;font-size:.8125rem;font-weight:400;padding:12px 0 12px 12px;margin:-12px 0}
.trail dl{display:block;margin:0;border:0}.trail dl>div{border:0;padding:0}.trail dd{text-align:left;font-weight:400}
.trail .cl dl>div{display:block}.trail .cl dl>div+div{margin-top:7px}.cl dt{font-size:.8125rem;color:var(--soft);line-height:1.35}.trail .cl dd{margin:0;font-weight:600;line-height:1.4;overflow-wrap:anywhere}.cl dd svg{vertical-align:-3px;margin-left:5px;color:var(--green)}
.cl q{display:block;font-weight:400;font-size:.875rem;color:var(--soft);line-height:1.45;margin-top:1px}.cl .so{margin-top:9px;padding-top:9px;border-top:1px solid var(--line);font-size:.9375rem}.cl .so b{font-weight:600;color:var(--green)}.cl.open .so b{color:var(--amber)}
.steps>li{position:relative;padding:0 0 26px 42px;scroll-margin-top:16px}.steps>li::before{content:"";position:absolute;left:13px;top:30px;bottom:2px;width:2px;background:var(--line)}.steps>li:last-child::before{display:none}
.steps .h{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 10px}.steps .h i{position:absolute;left:0;top:-1px;width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:var(--ink);color:var(--bg);font-style:normal;font-size:.875rem;font-weight:600}
.steps .h h3{margin:0;font-size:1.0625rem;font-weight:650;line-height:1.5}.steps .h span{color:var(--soft);font-size:.875rem}.steps .none .h i{background:var(--wash);color:var(--soft)}.steps .none .h h3{color:var(--soft)}
.steps .b{margin-top:4px;font-size:.9375rem}.steps .b h3{font-size:.875rem;font-weight:600;margin:14px 0 2px}.steps .b>*+*{margin-top:8px}.steps .its{color:var(--amber)}.steps .its a{color:inherit;text-decoration:underline;text-underline-offset:3px}
.steps details summary{cursor:pointer;color:var(--blue);min-height:44px;display:flex;align-items:center}.steps .words{white-space:pre-line;color:var(--soft);padding-bottom:8px}.steps pre{max-height:26rem;overflow:auto;margin:0;padding:12px;border-radius:10px;background:var(--wash);font-size:.75rem;line-height:1.45}
.ads>li{padding:10px 0;border-top:1px solid var(--line)}.ads>li:last-child{border-bottom:1px solid var(--line)}.dots>li{position:relative;padding-left:14px;line-height:1.5}.dots>li::before{content:"";position:absolute;left:2px;top:.62em;width:4px;height:4px;border-radius:50%;background:var(--faint)}
.trail .facts>div,.trail .fit>div{display:grid;justify-content:initial;grid-template-columns:8.5rem minmax(0,1fr);gap:10px;padding:5px 0;border-top:1px solid var(--line);line-height:1.45;font-size:inherit}.facts dt,.fit dt{color:var(--soft)}.facts dd,.fit dd{margin:0;overflow-wrap:anywhere}.facts .apart dd{color:var(--amber)}
.trail .fit>div{grid-template-columns:4.5rem minmax(0,1fr)}.fit dd{display:flex;gap:12px}.pips{flex:none;display:inline-flex;gap:3px;padding-top:.42em}.pips i{width:9px;height:9px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--faint)}.pips i.on{background:var(--ink);box-shadow:none}
.rooms>li{padding:8px 0}.rooms h3{margin:0 0 5px!important}.rooms h3 span{font-weight:400;color:var(--soft)}.shots{display:flex;gap:6px;overflow-x:auto;scrollbar-width:thin;margin-right:-16px;padding-right:16px}
.shots figure{flex:none;position:relative;width:120px;height:84px;margin:0;border-radius:8px;overflow:hidden;background:var(--wash)}.shots img{width:100%;height:100%;object-fit:cover;display:block}.shots figcaption{position:absolute;left:4px;bottom:4px;padding:3px 6px;border-radius:5px;background:rgba(14,18,24,.74);color:#fff;font-size:.75rem;line-height:1;font-weight:600}
.t-map{position:relative;border-radius:10px;overflow:hidden;background:var(--land);aspect-ratio:1;max-width:340px}.t-map svg{display:block;width:100%;height:100%}.t-s{fill:var(--road);fill-rule:evenodd}.t-b{fill:var(--roof);stroke:var(--land);stroke-width:1}.t-m{fill:var(--home);fill-rule:evenodd;stroke:var(--wall);stroke-width:2}
.t-north{position:absolute;right:10px;top:10px;display:grid;justify-items:center;font-size:.75rem;line-height:1;font-weight:650}.t-north::before{content:"";border:5px solid transparent;border-top:0;border-bottom:9px solid currentColor;margin-bottom:3px}
.t-w{fill:none;stroke:var(--sun);stroke-width:9;stroke-linecap:round}.t-map text{fill:var(--ink);font-weight:700;text-anchor:middle;dominant-baseline:central;paint-order:stroke;stroke:var(--land);stroke-width:5px;stroke-linejoin:round}
.trail .t-n{counter-reset:n;margin-top:10px}.t-n>li{counter-increment:n;position:relative;padding:6px 0 6px 24px}.t-n>li::before{content:counter(n);position:absolute;left:0;font-weight:700}
.hours>li{display:grid;grid-template-columns:128px minmax(0,1fr);gap:14px;align-items:center;padding:8px 0}.t-bars{width:100%;display:block}.t-bars rect{fill:var(--sun)}.t-bars .no{fill:var(--shade)}.t-bars text{font-size:10px;fill:var(--soft);text-anchor:middle}.t-bars .g{stroke:var(--line);stroke-width:.7}
.past>li{padding:5px 0;border-top:1px solid var(--line);line-height:1.5}.past time{display:inline-block;min-width:3.6rem;color:var(--soft)}.trail .t{font-weight:650}.trail .t.opportunity{color:var(--green)}.trail .t.maybe{color:var(--amber)}.ring{border-radius:14px;background:var(--wash);padding:12px 14px}
@media (min-width:640px){.hours>li{grid-template-columns:220px minmax(0,1fr)}.t-two{display:grid;grid-template-columns:230px minmax(0,1fr);gap:20px;align-items:start}.trail .t-n{margin-top:-6px}.shots{margin-right:0;padding-right:0}.shots figure{width:150px;height:104px}}
@media (min-width:1180px){.t-cols{display:grid;grid-template-columns:380px minmax(0,1fr);gap:44px;align-items:start}.t-not{position:sticky;top:0;max-height:100dvh;overflow-y:auto;scrollbar-width:thin;padding:0 6px 24px 3px;margin-left:-3px}}
@media (min-width:1700px){.trail{max-width:1600px}.t-cols{grid-template-columns:460px minmax(0,1fr);gap:60px}.steps .b p,.steps .b ul.dots,.t-n{max-width:52rem}.steps .fit,.steps .facts{max-width:60rem}.t-two{grid-template-columns:380px minmax(0,1fr)}.t-map{max-width:380px}}
`;
