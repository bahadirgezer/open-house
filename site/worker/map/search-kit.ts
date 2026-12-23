// What The search says and draws of itself: its three screens, the search, where, and one
// place; the draft made on the device, as changes that can be laid on another version; and the bar's words. Written once,
// as map/place-kit.ts is: the Worker draws the pages with it, and the page's script holds it by its source and draws the
// same screens as the draft changes, so a page with script and one without say the same.
//
// So searchKit reads nothing outside its own body but what it is given (`o`). No template literal in it spans lines, and no
// string in it holds a comment's marks: the page sends it with its lines trimmed (map/place-client.ts lean).
//
// `plain` marks what only a page without script shows (its own Save, fields typed), `live` what only the script can work
// (map/style.ts says when each shows). Every number on the screen is the site's way ("2.140", "6,3 km") and hidden from a
// screen reader, which hears it the English way beside it (`two`).

import type { Asked, Counts } from '../lib/counts.ts';
import type { Place, Point } from '../lib/places.ts';

/** The search whole, as saved or as drafted: what it asks, and its places in their order. */
export interface Draft extends Asked { places: Place[] }
/** What a draft changes against a version, as it is kept on the device and laid on another: postcodes added and taken out,
 *  the fields set, and of the places those removed, the fields of each one set, those added, and which came first. */
export interface Change {
  add: string[]; del: string[]; fields: Partial<Asked>;
  gone: string[]; fresh: Place[]; first: string | null;
  /** By a place's id. Its points as those put in and those taken out, so that another device's stay. */
  set: Record<string, Partial<Pick<Place, 'name' | 'limitKm'>> & { put?: Point[]; out?: string[] }>;
}
/** What the screens need beside the two versions. */
export interface Known {
  /** The reader sets the places: the site's owner. Anyone else reads them, with no point of theirs on the page. */
  owner: boolean;
  /** Who sets them, for a reader who doesn't: "Ada". */
  setter: string;
  /** What every link of the page carries after its path: the hunt, "?c=h_…", or nothing. */
  tag: string;
  /** Hidden fields of every form: the hunt, and the versions the page was drawn at. */
  hidden: string;
  /** Nothing is judged yet, so a change costs nothing. */
  quiet: boolean;
  /** Homes the run can judge again in a day, once the new ones are judged; 0 when new homes take it all. */
  spare: number;
  /** The homes waiting for the judges already. */
  waiting: number;
  /** Places the judges are still reading again, by id: until when. */
  reading: Record<string, number>;
  /** Places the hunt's guidance doesn't name, by id. */
  unsaid: string[];
  /** The most postcodes a search holds, places a hunt keeps, and points a place. */
  most: number; mostPlaces: number; mostPoints: number;
}
/** What the kit is given: the towns (`town`: a postcode's name; `city`: the city it is around, its key, name and place in the site's order), a
 *  postcode's outline as [lat, lon] pairs, and where a spot of one's own is, in words. */
export interface KitIn {
  town: (pc: string) => string; city: (pc: string) => { key: string; name: string; at: number }; ring: (pc: string) => number[][]; spot: (lat: number, lon: number) => string;
  searched: (pc: string) => boolean;
}
export type Kit = ReturnType<typeof searchKit>;

export function searchKit(o: KitIn) {
  const DAY = 86400000;
  // The limit's steps: half a kilometre each to 10, then wider, and last none.
  const STEPS: (number | null)[] = [];
  for (let i = 1; i <= 20; i++) STEPS.push(i / 2);
  STEPS.push(12, 15, 20, 30, 50, null);

  // ---- writing
  const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v: unknown) => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]!);
  const group = (n: number, mark: string) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, mark);
  /** How numbers are put: on the screen, and to a screen reader. */
  const SHOWN = { n: (n: number) => group(n, '.'), km: (k: number) => String(k).replace('.', ',') + ' km', euro: (n: number) => '€ ' + group(n, '.') };
  const SAID = { n: (n: number) => group(n, ','), km: (k: number) => k + ' km', euro: (n: number) => '€' + group(n, ',') };
  type Put = typeof SHOWN;
  /** Words with a number in them, as shown and as said, in one stop of a screen reader. */
  const two = (words: (p: Put) => string) => {
    const a = words(SHOWN), b = words(SAID);
    return a === b ? a : '<span aria-hidden="true">' + a + '</span><span class="vh">' + b + '</span>';
  };
  const plain = (html: string) => html.replace(/<[^>]*>/g, '');
  const and = (w: string[]) => (w.length < 2 ? w.join('') : w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1]);
  const homes = (n: number, p: Put) => p.n(n) + (n === 1 ? ' home' : ' homes');
  const codes = (n: number) => n + (n === 1 ? ' postcode' : ' postcodes');
  const DAYS = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Brussels' });
  const date = (at: number) => DAYS.format(new Date(at));
  const within = (km: number | null, p: Put = SHOWN) => (km === null ? 'Any distance' : 'Within ' + p.km(km));
  const wasWords = (km: number | null, p: Put = SHOWN) => 'was ' + (km === null ? 'any distance' : p.km(km));
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

  // ---- a point, in words: "Mechelen", "Mechelen, Grote Markt", or where one's own spot is
  const pointName = (q: Point) => (q.from && q.name ? q.name : q.name || o.spot(q.lat, q.lon));
  const pointsWords = (p: Place) => (!p.points.length ? 'No point yet'
    : p.points.length === 1 ? pointName(p.points[0]!) : pointName(p.points[0]!).split(',')[0] + ' and ' + (p.points.length - 1) + ' more');

  /** Whether what is typed is an address, a street and its number, which the site looks up (lib/addresses.ts). "2800 Mechelen" is a
   *  town: nothing is left of it beside its postcode and name. "1000 avenue Exemple" is not. */
  const isAddress = (t: string) => t.length <= 120 && /\p{L}{2}/u.test(t) && /\d/.test(t) && (/[\p{L}\d]/u.test(t.replace(/(^|[\s,])[1-9]\d{3}\s+['’]?\p{L}[^,\d]*/u, ' ')) || /^\d+\s(rue|avenue|chauss[ée]e|place|boulevard|square|quai)\s|(straat|laan|steenweg|plein|dreef)(\s|$)/i.test(t));

  // ---- the draft, as changes
  const FIELDS: (keyof Asked)[] = ['types', 'price_min', 'price_max', 'bedrooms_min'];
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const spotOf = (q: Point) => q.lat + ',' + q.lon + ',' + (q.name || '');
  const byId = (d: Draft, id: string) => d.places.find((p) => p.id === id);
  const fresh = (p: Place) => p.id.indexOf('new:') === 0;
  /** Its name as no two places of a hunt share it. */
  const called = (p: Place) => p.name.normalize('NFC').trim().replace(/ {2,}/g, ' ').toLowerCase();
  /** The draft with one place as it was saved, or not there when it is new: what the place's own page counts from. */
  const without = (was: Draft, now: Draft, id: string): Draft => ({ ...now, places: now.places.map((p) => (p.id === id ? byId(was, id) : p)).filter((p): p is Place => !!p) });
  /** A new place opened and given nothing is none yet: no change, and nothing to save. */
  const given = (p: Place) => !fresh(p) || p.name.trim() !== '' || p.points.length > 0;
  const change = (was: Draft, full: Draft): Change => {
    const now = { ...full, places: full.places.filter(given) };
    const c: Change = { add: now.postcodes.filter((pc) => was.postcodes.indexOf(pc) < 0), del: was.postcodes.filter((pc) => now.postcodes.indexOf(pc) < 0),
      fields: {}, gone: was.places.filter((p) => !byId(now, p.id)).map((p) => p.id), set: {}, fresh: now.places.filter((p) => !byId(was, p.id)), first: null };
    for (const f of FIELDS) if (!alike(was[f], now[f])) (c.fields as Record<string, unknown>)[f] = now[f];
    for (const p of now.places) {
      const q = byId(was, p.id), s: Change['set'][string] = {};
      if (!q) continue;
      if (q.name !== p.name) s.name = p.name;
      if (q.limitKm !== p.limitKm) s.limitKm = p.limitKm;
      const put = p.points.filter((x) => !q.points.some((y) => spotOf(y) === spotOf(x))), out = q.points.map(spotOf).filter((x) => !p.points.some((y) => spotOf(y) === x));
      if (put.length) s.put = put;
      if (out.length) s.out = out;
      if (Object.keys(s).length) c.set[p.id] = s;
    }
    const left = was.places.filter((p) => byId(now, p.id));
    if (now.places.length && now.places[0]!.id !== (left[0] || now.places[0]!).id) c.first = now.places[0]!.id;
    return c;
  };
  const none = (c: Change) => !c.add.length && !c.del.length && !Object.keys(c.fields).length && !c.gone.length && !Object.keys(c.set).length && !c.fresh.length && c.first === null;
  /** A change laid on a version: what of it still stands there. A place gone since stays gone, and what no longer fits, a
   *  61st postcode or a 9th place, is left out and counted (`lost`). */
  const onto = (base: Draft, c: Change, most: { codes: number; places: number; points: number }): { draft: Draft; lost: number } => {
    const d = copy(base);
    let lost = 0;
    d.postcodes = d.postcodes.filter((pc) => c.del.indexOf(pc) < 0);
    for (const pc of c.add) {
      if (d.postcodes.indexOf(pc) >= 0) continue;
      if (d.postcodes.length >= most.codes) lost++; else d.postcodes.push(pc);
    }
    d.postcodes.sort();
    for (const f of FIELDS) if (Object.prototype.hasOwnProperty.call(c.fields, f)) (d as unknown as Record<string, unknown>)[f] = copy(c.fields[f]);
    d.places = d.places.filter((p) => c.gone.indexOf(p.id) < 0);
    for (const id of Object.keys(c.set)) {
      const p = byId(d, id), s = c.set[id]!;
      if (!p) { if (!byId(base, id)) lost++; continue; }
      if (s.name !== undefined) p.name = s.name;
      if (s.limitKm !== undefined) p.limitKm = s.limitKm;
      p.points = p.points.filter((q) => (s.out || []).indexOf(spotOf(q)) < 0);
      for (const q of s.put || []) if (p.points.some((x) => spotOf(x) === spotOf(q))) continue; else if (p.points.length < most.points) p.points.push(copy(q)); else lost++;
    }
    for (const p of c.fresh) {
      // A new place that is there already, from another device or by a Save whose answer was lost, is that one: by its name, and
      // a point of its own.
      const q = d.places.find((x) => called(x) === called(p) && x.points.some((y) => p.points.some((z) => y.lat === z.lat && y.lon === z.lon)));
      if (q) { q.limitKm = p.limitKm; for (const z of p.points) if (!q.points.some((y) => y.lat === z.lat && y.lon === z.lon) && q.points.length < most.points) q.points.push(copy(z)); }
      else if (d.places.length < most.places) d.places.push(copy(p)); else lost++;
    }
    const at = d.places.findIndex((p) => p.id === c.first);
    if (at > 0) d.places.unshift(d.places.splice(at, 1)[0]!);
    return { draft: d, lost };
  };
  /** After a Save (`sent`, what it held; `saved`, the search as it is now): the draft holds what he changed while it was on
   *  its way, on top of it. A place that was new has its own id now, known by its name, which no two share (`ids`). `still`: nothing changed. */
  const landed = (sent: Draft, now: Draft, saved: Draft, most: { codes: number; places: number; points: number }): { draft: Draft; ids: Record<string, string>; still: boolean } => {
    const c = change(sent, now), ids: Record<string, string> = {}, own = (id: string) => ids[id] || id;
    for (const p of sent.places) { const q = fresh(p) && saved.places.find((x) => called(x) === called(p) && !byId(sent, x.id)); if (q) ids[p.id] = q.id; }
    const set: Change['set'] = {};
    for (const id of Object.keys(c.set)) set[own(id)] = c.set[id]!;
    return { draft: onto(saved, { ...c, set, gone: c.gone.map(own), first: c.first && own(c.first) }, most).draft, ids, still: none(c) };
  };
  /** The draft a count is made of: a new place counts once it has a point. */
  const counted = (d: Draft): Place[] => d.places.filter((p) => p.points.length > 0);

  // ---- where a home can be: a postcode wholly past a limit holds none
  const beyond = (ring: number[][], p: Place): boolean => {
    if (p.limitKm === null || !p.points.length || !ring.length) return false;
    const RAD = Math.PI / 180, K = 6371 * RAD;
    return p.points.every((q) => {
      const c = Math.cos(q.lat * RAD), at = ring.map((r) => [(r[1]! - q.lon) * K * c, (r[0]! - q.lat) * K]);
      let inside = false, least = Infinity;
      for (let i = 0, j = at.length - 1; i < at.length; j = i++) {
        const [ax, ay] = at[j] as [number, number], [bx, by] = at[i] as [number, number];
        if ((ay > 0) !== (by > 0) && 0 < ((ax - bx) * (0 - by)) / (ay - by) + bx) inside = !inside;
        const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
        least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
      }
      return !inside && least > p.limitKm! + 0.05;
    });
  };
  /** The searched postcodes no home can be in for a limit, and the places they are too far from. */
  const tooFar = (d: Draft): { codes: string[]; from: string[] } => {
    const limited = d.places.filter((p) => p.limitKm !== null && p.points.length), from: string[] = [], out: string[] = [];
    if (limited.length) {
      for (const pc of d.postcodes) {
        const p = limited.find((x) => beyond(o.ring(pc), x));
        if (!p) continue;
        out.push(pc);
        if (from.indexOf(p.name) < 0) from.push(p.name);
      }
    }
    return { codes: out, from };
  };
  const farWords = (f: { codes: string[]; from: string[] }) => (!f.codes.length ? '' : f.codes.length + (f.codes.length === 1 ? ' is' : ' are') + ' too far from '
    + (f.from.length < 2 ? f.from.join('') || 'this place' : f.from.slice(0, -1).join(', ') + ' or ' + f.from[f.from.length - 1]));

  // ---- the postcodes by the city they are around, in the cities' order
  const cities = (d: Draft, was: Draft): { key: string; name: string; all: string[]; on: string[] }[] => {
    const out: { key: string; name: string; all: string[]; on: string[]; at: number }[] = [];
    for (const pc of d.postcodes.concat(was.postcodes.filter((x) => d.postcodes.indexOf(x) < 0)).sort()) {
      const c = o.city(pc), on = d.postcodes.indexOf(pc) >= 0;
      let g = out.find((x) => x.key === c.key);
      if (!g) { g = { key: c.key, name: c.name, all: [], on: [], at: c.at }; out.push(g); }
      g.all.push(pc);
      if (on) g.on.push(pc);
    }
    return out.sort((a, b) => a.at - b.at);
  };
  const aroundWords = (d: Draft) => {
    const names = cities(d, d).map((c) => c.name);
    return names.length ? 'Around ' + (names.length > 4 ? names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more' : and(names)) : '';
  };

  // ---- words
  /** Use the same total throughout the search, including homes without a location. */
  const total = (c: Counts) => two((p) => homes(c.total, p) + ' in the search' + (c.noLocation ? ', ' + p.n(c.noLocation) + ' of them without a location' : '') + '.');
  const opps = (n: number, p: Put) => (n ? ', ' + p.n(n) + ' of them ' + (n === 1 ? 'an opportunity' : 'opportunities') : '');
  /** What a draft does to the homes: who leaves, who comes in, and how many stay. */
  const effect = (c: Counts): string => (!c.leave.length && !c.comeIn.length ? total(c) : two((p) => [
    c.leave.length ? '<b class="r">' + homes(c.leave.length, p) + (c.leave.length === 1 ? ' leaves' : ' leave') + '</b>' + opps(c.leaveOpportunities, p) + '.' : '',
    c.comeIn.length ? '<b class="g">' + homes(c.comeIn.length, p) + (c.comeIn.length === 1 ? ' comes in' : ' come in') + '</b>' + opps(c.comeInOpportunities, p) + '.' : '',
    p.n(c.total - c.comeIn.length) + (c.total - c.comeIn.length === 1 ? ' stays.' : ' stay.')].filter(Boolean).join(' ')));
  /** A price as typed: "450.000", "€ 450 000", "450.000,00", "450,000.00"; empty is none. Cents are told from thousands by
   *  their mark, so a digit taken off "4.000.000" leaves 400.000. */
  const euros = (v: unknown): number | null => {
    const d = String(v === null || v === undefined ? '' : v).replace(/,\d{1,2}\s*$/, '').replace(/(,.*)\.\d{1,2}\s*$/, '$1').replace(/[^0-9]/g, '');
    return d === '' ? null : Number(d);
  };
  /** What a draft changes, a sentence each, in the order of the page. */
  const lines = (was: Draft, now: Draft, p: Put): string[] => {
    const c = change(was, now), out: string[] = [];
    const say = (list: string[], how: string) => { if (list.length) out.push((list.length < 3 ? and(list.map((pc) => (pc + ' ' + o.town(pc)).trim())) : codes(list.length)) + ' ' + how + '.'); };
    say(c.del, 'out');
    say(c.add, 'in');
    for (const id of c.gone) out.push(byId(was, id)!.name + ' is removed.');
    for (const q of now.places.filter(given)) {
      const s = c.set[q.id], old = byId(was, q.id);
      if (!old) { out.push((q.name.trim() || 'The place') + ' is new.'); continue; }
      if (!s) continue;
      if (s.name !== undefined) out.push(old.name + ' is now ' + (q.name.trim() || '…') + '.');
      if (s.limitKm !== undefined) out.push((q.name.trim() || old.name) + ': ' + lower(within(q.limitKm, p)) + '.');
      if (s.put || s.out) out.push((q.name.trim() || old.name) + (q.points.length === old.points.length ? ': points changed.' : ' has ' + q.points.length + (q.points.length === 1 ? ' point.' : ' points.')));
    }
    if (c.first !== null && was.places.length) out.push('Lists show the km to ' + (now.places[0]!.name.trim() || 'the new place') + '.');
    if (c.fields.types) out.push(now.types.length === 1 ? (now.types[0] === 'house' ? 'Houses only.' : 'Apartments only.') : 'Houses and apartments.');
    if (c.fields.price_min !== undefined || c.fields.price_max !== undefined) {
      const lo = now.price_min, hi = now.price_max;
      out.push(lo !== null && hi !== null ? p.euro(lo) + ' to ' + p.euro(hi) + '.' : hi !== null ? 'Up to ' + p.euro(hi) + '.' : lo !== null ? 'From ' + p.euro(lo) + '.' : 'Any price.');
    }
    if (c.fields.bedrooms_min !== undefined) out.push(now.bedrooms_min === null ? 'Any number of bedrooms.' : now.bedrooms_min + (now.bedrooms_min === 1 ? ' bedroom' : ' bedrooms') + ' or more.');
    return out;
  };
  /** Why a draft can't be saved as it is, or nothing. */
  const wrong = (was: Draft, d: Draft, k: Known): string => {
    if (!d.types.length) return 'Choose at least one type.';
    if (!d.postcodes.length) return was.postcodes.length ? 'Keep at least one postcode.' : 'Choose where to look first, under Where.';
    if (d.postcodes.length > k.most) return 'A search holds ' + k.most + ' postcodes at most: take out ' + (d.postcodes.length - k.most) + '.';
    if (d.price_min !== null && d.price_max !== null && d.price_min >= d.price_max) return 'From must be below Up to.';
    // Only the site administrator can see or save the points of a place.
    const all = k.owner ? d.places.filter(given) : [];
    for (let i = 0; i < all.length; i++) {
      const p = all[i]!, name = p.name.trim();
      if (!name || !p.points.length) return !name && !p.points.length ? 'Give the place a name and a point.' : !name ? 'Give the place a name.' : 'Give ' + name + ' a point.';
      if (!/^[\p{L}\p{M}\p{Nd} &'’.,-]*$/u.test(name)) return 'Only letters, digits, spaces and & \' . , - may be in a name.';
      if (all.slice(0, i).some((q) => q.name.trim().toLowerCase() === name.toLowerCase())) return 'Two places are called ' + name + '.';
    }
    return '';
  };
  /** How many homes the draft sends to the judges and when they might finish. */
  const cost = (c: Counts, k: Known, now: number, p: Put): string => {
    const again = c.judgedAgain.length, first = c.toJudge, all = again + first;
    if (!all || k.quiet) return '';
    return 'The judges will read ' + homes(all, p) + (first ? '' : ' again') + (k.spare >= 1 ? ', done by about ' + date(now + Math.ceil((k.waiting + all) / k.spare) * DAY) + '.' : ', after the new homes.');
  };
  /** The bar's words: what the draft changes, from three changes on how many, and what that does. Null while nothing is
   *  changed; `no` while it can't be saved. On a place's own page the homes are said by its slider, not here again. */
  const bar = (was: Draft, now: Draft, c: Counts | null, k: Known, at: number, screen: string): { shown: string; said: string; no: boolean } | null => {
    if (none(change(was, now))) return null;
    const bad = wrong(was, now, k);
    if (bad) return { shown: bad, said: bad, no: true };
    const words = (p: Put) => {
      const l = lines(was, now, p), out = [l.length > 2 ? l.length + ' changes.' : l.join(' ')];
      if (c && screen !== 'place') {
        if (c.leave.length) out.push(homes(c.leave.length, p) + (c.leave.length === 1 ? ' leaves.' : ' leave.'));
        if (c.comeIn.length) out.push(homes(c.comeIn.length, p) + (c.comeIn.length === 1 ? ' comes in.' : ' come in.'));
      }
      if (now.postcodes.some((pc) => was.postcodes.indexOf(pc) < 0)) out.push('The next search will find homes there.');
      if (c) out.push(cost(c, k, at, p));
      return out.filter(Boolean).join(' ');
    };
    return { shown: words(SHOWN), said: words(SAID), no: false };
  };

  // ---- the screens
  const CH = '<svg class="ch" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const DOWN = CH.replace('M9 5l7 7-7 7', 'M6 9l6 6 6-6');
  const SAVE = '<p class="plain sv"><button class="btn">Save</button></p>';
  /** The button Enter presses in a field of a page without script: Save, before any that takes something out. */
  const FIRST = '<button class="plain vh" tabindex="-1" aria-hidden="true">Save</button>';
  const form = (part: string, k: Known, inside: string) => '<form class="sform" method="post" action="/search">' + k.hidden + part.split(' ').map((x) => '<input type="hidden" name="part" value="' + x + '">').join('') + FIRST + inside + '</form>';
  const money = (n: number | null) => (n === null ? '' : group(n, '.'));

  /** The search: where, near what, and what kind of home. `c`: the draft counted, null while its homes are not known. */
  const rest = (was: Draft, now: Draft, c: Counts | null, k: Known, at: number): string => {
    const far = k.owner ? farWords(tooFar(now)) : '';
    const near = now.places.filter(given).map((p) => {
      const old = byId(was, p.id), until = k.reading[p.id], name = esc(p.name.trim() || 'New place');
      const notes = (k.owner ? '<small>' + esc(pointsWords(p)) + '</small>' : '') + (old && old.limitKm !== p.limitKm ? '<small class="was">' + two((x) => wasWords(old.limitKm, x)) + '</small>' : '')
        + (until && until > at ? '<small>Judges reading again, until ' + date(until) + '</small>' : '');
      const inside = '<span class="n">' + name + '</span><span class="vh">, </span><span class="w">' + two((x) => within(p.limitKm, x)) + (k.owner ? CH : '') + '</span>' + notes;
      return k.owner ? '<a class="rw" id="rw-' + esc(p.id) + '" data-to="place" data-id="' + esc(p.id) + '" href="/search/place/' + esc(p.id) + k.tag + '">' + inside + '</a>' : '<div class="rw">' + inside + '</div>';
    }).join('');
    const first = k.owner && now.places.length > 1 ? '<label class="rw pick"><span class="n">Distance in lists</span><span class="w"><select name="first" id="first">' + now.places.map((p, i) => '<option value="' + esc(p.id) + '"' + (i ? '' : ' selected') + '>'
      + esc(p.name.trim() || 'New place') + '</option>').join('') + '</select>' + DOWN + '</span></label>' : '';
    const chip = (type: string, name: string, value: string, words: string, on: boolean) => '<label class="opt"><input type="' + type + '" name="' + name + '" value="' + value + '"' + (on ? ' checked' : '') + '><span>' + words + '</span></label>';
    const eur = (name: string, label: string, n: number | null) => '<label>' + label + '<span class="eur"><input type="text" inputmode="numeric" autocomplete="off" name="' + name + '" value="' + money(n) + '" placeholder="Any"></span></label>';
    return '<p class="sum" id="sum">' + (c ? total(c) : '') + '</p>'
      + '<h2>Where</h2><a class="rw r1" id="rw-where" data-to="where" href="/search/where' + k.tag + '"><span class="n">' + codes(now.postcodes.length) + '</span><span class="w">' + CH + '</span><small>' + esc(aroundWords(now)) + '</small>'
      + (far ? '<small>' + esc(far) + '</small>' : '') + '</a>'
      + '<h2>Near</h2><div class="rows2">' + near + '</div>'
      + (now.places.length ? '' : '<p class="hint">' + (k.owner ? 'No places yet: a station, work, your parents. The judges read a hunt’s homes once it has one.' : 'No places yet.') + '</p>')
      + (k.owner ? (now.places.length < k.mostPlaces ? '<a class="addl" id="rw-new" data-to="new" href="/search/place/new' + k.tag + '">Add a place</a>' : '<p class="hint">' + k.mostPlaces + ' places at most.</p>')
        : '<a class="addl" href="/places' + k.tag + '">' + esc(k.setter) + ' sets these' + CH + '</a>')
      + form((k.owner ? 'first ' : '') + 'type price', k, first
        + '<h2 id="h-type">Type</h2><div class="opts" role="group" aria-labelledby="h-type">' + chip('checkbox', 'type', 'house', 'House', now.types.indexOf('house') >= 0) + chip('checkbox', 'type', 'apartment', 'Apartment', now.types.indexOf('apartment') >= 0) + '</div>'
        + '<h2 id="h-price">Price</h2><div class="range" role="group" aria-labelledby="h-price">' + eur('price_min', 'From', now.price_min) + eur('price_max', 'Up to', now.price_max) + '</div>'
        + '<h2 id="h-beds">Bedrooms, at least</h2><div class="opts" role="radiogroup" aria-labelledby="h-beds">' + chip('radio', 'beds', '', 'Any', now.bedrooms_min === null)
        + [1, 2, 3, 4].map((n) => chip('radio', 'beds', String(n), n + '+', now.bedrooms_min === n)).join('') + '</div>' + SAVE);
  };

  /** One postcode of Where: a tick, its town, its number, and why no home can be in it. */
  const codeRow = (pc: string, on: boolean, far: boolean, name: string) => '<li><label class="pc"><input type="checkbox" name="postcode" value="' + pc + '"' + (on ? ' checked' : '') + '><span class="pl">' + esc(o.town(pc) || pc) + '</span><span class="vh">, </span><span class="st">' + pc + '</span>'
    + '<span class="lv" data-pc="' + pc + '"></span>'
    + (far || !o.searched(pc) ? '<small>' + (far ? 'Too far from ' + esc(name) : 'Not searched yet') + '</small>' : '') + '</label></li>';
  const whereWords = (now: Draft, k: Known) => { const f = k.owner ? farWords(tooFar(now)) : ''; return codes(now.postcodes.length) + (now.postcodes.length > k.most - 6 ? ', ' + k.most + ' at most' : '') + '.' + (f ? ' ' + f + '.' : ''); };
  /** Where: the postcodes, a tick a city, each city's folded under it. `open`: the cities whose list is out. */
  const where = (was: Draft, now: Draft, k: Known, open: string[]): string => {
    const f = k.owner ? tooFar(now) : { codes: [], from: [] }, from = f.from.join(' or ');
    const groups = cities(now, was).map((g) => {
      const out = open.indexOf(g.key) >= 0, id = 'cg-' + g.key;
      return '<section class="cg' + (out ? ' out' : '') + '" data-city="' + g.key + '"><div class="cgh"><label class="tk"><input type="checkbox" class="live" data-all="' + g.key + '"' + (g.on.length ? ' checked' : '') + (g.on.length && g.on.length < g.all.length ? ' data-some' : '') + '><span>Around ' + esc(g.name) + '</span></label>'
        + '<button type="button" class="cgx" id="x-' + g.key + '" data-open="' + g.key + '" aria-expanded="' + out + '" aria-controls="' + id + '">' + (g.on.length === g.all.length ? codes(g.on.length) : (g.on.length || 'None') + ' of ' + g.all.length) + '<span class="vh"> around ' + esc(g.name) + '</span>' + DOWN + '</button></div><ul class="pcs" id="' + id + '">'
        + g.all.map((pc) => codeRow(pc, now.postcodes.indexOf(pc) >= 0, f.codes.indexOf(pc) >= 0, from)).join('') + '</ul></section>';
    }).join('');
    const layers = [['search', 'Your search'], ['seen', 'Homes seen'], ['price', 'Price per m²'], ['answers', 'Your answers']].map((x) => '<option value="' + x[0] + '">' + x[1] + '</option>').join('');
    return form('where', k, '<div class="whd"><p id="wsum">' + esc(whereWords(now, k)) + '</p><label class="lay live">Colour by<select id="pclayer">' + layers + '</select></label></div><div class="legend" id="lgd" aria-hidden="true"></div>' + find('Postcode or town') + '<div id="groups">' + groups + '</div>' + SAVE);
  };
  /** The one search box, for a postcode of Where and a point of a place: with script a list of what fits under it, without
   *  one a field the Save reads. */
  const find = (label: string, id = 'pf', hint = '') => '<div class="find' + (id === 'pf' ? '' : ' plain') + '"><label class="vh" for="' + id + '">' + label + '</label><input type="text" id="' + id + '" name="add" placeholder="' + label + '" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">'
    + (id === 'pf' ? '<ul class="prs" id="prs" role="listbox" aria-label="' + label + '" hidden></ul><p class="hint" id="pfs" hidden></p>' : '') + hint + '</div>';

  const stepOf = (km: number | null) => { if (km === null) return STEPS.length - 1; let at = 0; STEPS.forEach((s, i) => { if (s !== null && Math.abs(s - km) < Math.abs(STEPS[at]! - km)) at = i; }); return at; };
  const track = (at: number) => '--v:calc(.875rem + (100% - 1.75rem)*' + (at / (STEPS.length - 1)).toFixed(4) + ')';
  /** One place: its limit, its points, its name. `adding`: the box for another point is out. */
  const place = (was: Draft, now: Draft, p: Place, c: Counts | null, k: Known, adding: boolean): string => {
    const old = byId(was, p.id), name = esc(p.name.trim() || 'it'), at = stepOf(p.limitKm), several = p.points.length > 1;
    const slider = !p.points.length ? '' : '<div class="lim"><p class="dist"><span id="lw">' + two((x) => within(p.limitKm, x)) + '</span><small class="was" id="lwas">' + (old && old.limitKm !== p.limitKm ? two((x) => wasWords(old.limitKm, x)) : '') + '</small></p>'
      + '<input type="range" class="live" id="lim" min="0" max="' + (STEPS.length - 1) + '" step="1" value="' + at + '" style="' + track(at) + '" aria-label="How far from ' + name + ' a home may be" aria-valuetext="' + esc(within(p.limitKm, SAID)) + '">'
      + '<label class="plain km">Within<input type="text" inputmode="decimal" name="limit" maxlength="8" autocomplete="off" value="' + (p.limitKm === null ? '' : String(p.limitKm).replace('.', ',')) + '"> km. Empty is any distance.</label>'
      + '<p class="eff" id="fx">' + (c ? effect(c) : '') + '</p></div>';
    const points = p.points.map((q, i) => { const n = esc(pointName(q)); return '<li class="pt"><button type="button" class="pn" data-go="' + i + '"><span>' + n + '</span><span class="vh">, show it on the map</span>' + (q.from ? '' : '<small>Only you see where it is</small>') + '</button><input type="hidden" name="point" value="' + esc(q.key || q.lat + ',' + q.lon) + '">'
      + '<button class="px" name="drop" value="' + i + '" data-drop="' + i + '" aria-label="Remove ' + n + '">Remove</button></li>'; }).join('');
    const POINT = 'Station, town or address', KEPT = '<p class="hint">An address is looked up in Flanders’ or Brussels’ register. The site keeps roughly where it is, not the address.</p>';
    const more = p.points.length >= k.mostPoints ? '<p class="hint">' + k.mostPoints + ' points at most.</p>'
      : adding || !p.points.length ? find(POINT, 'pf', '<p class="hint live">Or pick it on the map, or type its coordinates: 51.03, 4.48.</p>' + KEPT) : '<button type="button" class="addl live" id="ap">Add a point</button>' + find(POINT, 'pf0', KEPT);
    const named = '<label class="nm"><span>Name</span><input type="text" id="nm" name="name" maxlength="20" autocomplete="off" spellcheck="false" enterkeyhint="done" value="' + esc(p.name) + '" placeholder="Work, Mum, School"></label>';
    const first = fresh(p) || !p.points.length;  // a new place's name comes first, and stays there
    const guide = !fresh(p) && k.unsaid.indexOf(p.id) >= 0 && !k.quiet ? '<a class="addl" href="/guidance?suggest=' + esc(p.id) + k.tag.replace('?', '&amp;') + '">Your guidance doesn’t say how much ' + name + ' matters' + CH + '</a>' : '';
    return form('place', k, '<input type="hidden" name="place" value="' + (fresh(p) ? '' : esc(p.id)) + '">' + (first ? named : '') + slider
      + '<h2>' + (p.points.length ? 'Points' : 'Where it is') + '</h2>' + (several ? '<p class="hint">The nearest one counts.</p>' : '') + (points ? '<ul class="pts">' + points + '</ul>' : '') + more
      + (first ? '' : named) + guide + SAVE + (fresh(p) ? '<button type="button" class="del live" id="rm"' + (given(p) ? '' : ' hidden') + '>Remove ' + name + '</button>' : '<button class="del" id="rm" name="remove" value="1">Remove ' + name + '</button>'));
  };

  return { STEPS, SHOWN, SAID, esc, two, plain, and, codes, date, within, wasWords, pointName, isAddress, copy, byId, fresh, given, without, change, none, onto, landed, counted, ring: o.ring, beyond, tooFar, cities, total, effect, euros, wrong, bar, rest, where, whereWords, place, stepOf, track };
}
