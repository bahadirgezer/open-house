// The place's map as one kit of plain functions: the arithmetic of the map, which tiles a view
// needs, and the drawing over it (the home's ring, its plot, the numbered lines to its hunt's
// public places, his other homes, the names of the two marks, the scale bar). The server draws a map's
// first view with it (pages/place.ts) and the relay asks it which tiles exist (tiles.ts); the
// page's script draws every later view with the very same code, taking its source as it is
// (map/place-client.ts, String(placeKit)). So the page and the script cannot draw a home
// differently, and the script never asks for a tile the relay would refuse.
//
// Everything the kit needs is inside the one function: it reads nothing from outside it, so its
// source runs as it is in his browser. No template literal in it spans lines, and no line in it
// starts with `//` inside a string: the page's script is sent with its lines trimmed.

/** A layer of tiles as the relay serves it and the map draws it. `box` is [west, south, east,
 *  north] in degrees: a tile is served only where it touches the box, except at a zoom up to
 *  `world`, where any tile of the world is. `deeper`: a view at zoom z is drawn from tiles of
 *  zoom ⌊z + deeper⌋ (tileZoom). ½, the default, for a map: the nearest whole zoom, so its words
 *  are drawn near the size they were made at. 1 for a photo: from the next zoom, at half to whole
 *  size, so it is sharp on his phone's screen and a frame takes no more tiles than at a whole zoom. */
export interface Spec { name: string; min: number; max: number; box: [number, number, number, number]; world?: number; deeper?: number; cover?: string; credit: string }
/** Where a layer has something to show, as cells of the tile grid at zoom `z`, from column `x0` and row `y0`, `w` by `h`
 *  of them, row by row in `cells`: 2 where it shows over the whole cell, 0 where it is clear, 1 where its edge runs
 *  through (map/cover.ts). A layer with a `cover` is served only where it shows, and hides what is under it where it
 *  shows over all of it: Flanders' photos and the GRB, whose tiles are clear outside the regions they map. */
export interface Cover { z: number; x0: number; y0: number; w: number; h: number; cells: string }
/** Where the map looks: its middle, and the zoom, which need not be whole. */
export interface View { lat: number; lon: number; z: number }
export interface Box { w: number; h: number }
export type Pt = [number, number];
/** A tile of a view: its zoom and numbers (x as the relay names it), its column unwrapped round
 *  the world (ux), and where it goes, in CSS pixels from the middle of the frame. */
export interface Tile { z: number; x: number; y: number; ux: number; left: number; top: number; size: number }
/** A line from the home to one of its hunt's public places: to the nearest of the
 *  place's locations, ending in the place's number in the hunt's order. A map draws two at most, and a pinned location
 *  is never one: what is drawn, and where a view opens, says nothing of where a pinned place is. */
export interface Way { n: number; at: Pt }
/** One of his other homes, as the wider view draws it: its name and its price, already in words. A dot of several
 *  homes at one address (`n`, as a list folds them: lib/fold.ts) is named by the address, its price the lowest of
 *  them ("from € 250.000" when they differ), its id its first home's. */
export interface Other { id: string; at: Pt; name: string; price: string; n?: number }
/** A part of the frame the drawing keeps its words clear of, the + and − box: in the view's pixels round its middle. */
export interface Keep { x0: number; y0: number; x1: number; y1: number }
/** What is drawn over a map, from what was read: the same for every view of it. */
export interface Feat {
  kind: 'figure' | 'open';
  home: Pt;
  /** The location is known to the street only: a ring of 90 m, no mark. */
  street: boolean;
  /** The plot's outline, when one was read and the home is placed. */
  ring: Pt[] | null;
  /** The flood map in the figure, only where it was read: the plot, and 20 m round the front. */
  flood: { plot: boolean; near: boolean } | null;
  /** The garden point, for its name: only for a noise that was read at a garden point. */
  garden: Pt | null;
  /** The noise was read: "Front" (and "Garden") are named when Noise is on. */
  named: boolean;
  /** The lines to its hunt's public places, two at most, the first first. */
  ways: Way[];
  others: Other[];
  /** The home's own name, beside its mark on the opened wider view. */
  name: string;
  /** Makes the figure's clip path an id of its own on a page with several. */
  key: string;
}
export interface State { layer: 'aerial' | 'map' | 'area'; noise: boolean; flood: boolean; tap: string | null }
/** A spot of the map tab (pages/map.ts; store.ts MapSpot): the homes of one building as one mark. Its first home's id,
 *  where it is, its flags (1 his own, 2 his no, 4 unread, 8 under option: the first home's), each home's verdict as a
 *  letter (o opportunity, m maybe, x no, u not judged), and each home's score; of several homes, the ids of the others.
 *  In the map's order. */
export type Spot = [string, number, number, number, string, Array<number | null>, string[]?];
/** A town of the map tab whose homes hide their address (pages/map.ts; store.ts MapHomes.towns): its postcode and name,
 *  where its name stands (map/towns.ts: its badge goes there), each of its homes' verdicts as a letter in the map's order
 *  (o, m, x, u, as a spot's), and its outline, "lat,lon lat,lon …", to say whether the middle of the map lies in it. */
export type Town = [string, string, number, number, string, string];
/** What the map tab draws over its spots: the home whose card is open, the ids Best here numbers (none when it is off),
 *  in their order, and the number lit (the card in view in the phone's strip, the row under the pointer), or -1; the
 *  towns whose homes hide their address, each a badge, and the towns whose list is open ("2800" or "2800,2801"). `sun`:
 *  the map shows the sun instead, and this is what each spot is (map/sun-sheet.ts tone). */
export interface TabState { tap: string | null; best: string[]; lit: number; towns?: Town[]; town?: string | null; sun?: (s: Spot) => number }
/** What is in view on the map tab: its homes and spots, the homes of each verdict, the best score, and how many judged
 *  homes score in each step of 2 from 40 to 84 and over (the Mac's histogram), each step in the colour of the verdict
 *  most of its homes have (`tone`: o, m or x). */
export interface InView { homes: number; spots: number; n: Record<string, number>; best: number | null; bins: number[]; tone: string[] }

export function placeKit(covers: Record<string, Cover> = {}) {
  const TILE = 256;
  const EARTH = 6_378_137;   // WGS 84 equatorial radius, metres
  const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  /** Text for markup: every name on a map comes from somewhere else (an agent's ad). */
  const esc = (v: unknown): string => (v === null || v === undefined ? '' : String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]!));
  /** A number for markup: computed here, rounded, never NaN. */
  const n = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 10) / 10) : '0');
  const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

  // ---------------------------------------------------------------- the arithmetic of the map

  /** A point's pixel at zoom z in the world of 256 px tiles. */
  function worldPx(lat: number, lon: number, z: number): Pt {
    const size = TILE * 2 ** z;
    const s = Math.sin((lat * Math.PI) / 180);
    return [((lon + 180) / 360) * size, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size];
  }
  /** The point at a pixel of zoom z. */
  function pointAt(x: number, y: number, z: number): Pt {
    const size = TILE * 2 ** z;
    return [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI, (x / size) * 360 - 180];
  }
  /** Metres on the ground per CSS pixel of a 256 px tile at zoom z, at a latitude. */
  function metresPerPixel(lat: number, z: number): number {
    return (2 * Math.PI * EARTH * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);
  }
  const STEPS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000, 20_000, 25_000, 50_000, 100_000, 200_000, 250_000, 500_000,
    1_000_000, 2_000_000, 2_500_000, 5_000_000];
  /** "2,5 km", "1.000 km": as the site writes numbers. */
  const km = (m: number): string => {
    const k = m / 1000;
    return k >= 1000 ? `${String(k).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} km` : `${String(k).replace('.', ',')} km`;
  };
  /** The scale bar: the longest round length that fits in `maxPx`, its length in pixels and words. */
  function scaleBar(lat: number, z: number, maxPx = 110): { metres: number; px: number; label: string } {
    const mpp = metresPerPixel(lat, z);
    let best = STEPS[0]!;
    for (const s of STEPS) if (s / mpp <= maxPx) best = s;
    return { metres: best, px: best / mpp, label: best >= 1000 ? km(best) : `${best} m` };
  }
  /** Where a point falls, in CSS pixels from the middle of a view: on the copy of the world nearest the middle. */
  function project(v: View, p: Pt): Pt {
    const [x, y] = worldPx(p[0], p[1], v.z);
    const [cx, cy] = worldPx(v.lat, v.lon, v.z);
    const size = TILE * 2 ** v.z;
    const dx = x - cx;
    return [dx - size * Math.round(dx / size), y - cy];
  }

  // ---------------------------------------------------------------- tiles

  /** A tile's bounds in degrees: west, south, east, north. */
  function tileBox(z: number, x: number, y: number): [number, number, number, number] {
    const k = 2 ** z;
    const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / k))) * 180) / Math.PI;
    return [(x / k) * 360 - 180, lat(y + 1), ((x + 1) / k) * 360 - 180, lat(y)];
  }
  /** Whether a layer has this tile: a zoom it is served at, a tile of the world's grid, and
   *  anywhere at a zoom up to `world`, else touching its box. The relay serves this and no other;
   *  the map asks for this and no other. */
  function servable(spec: Spec | undefined, z: number, x: number, y: number): boolean {
    if (!spec || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < spec.min || z > spec.max) return false;
    if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return false;
    if (spec.world !== undefined && z <= spec.world) return true;
    const [w, s, e, nn] = tileBox(z, x, y);
    return e > spec.box[0] && w < spec.box[2] && nn > spec.box[1] && s < spec.box[3] && shows(spec, z, x, y) > 0;
  }
  /** What a layer shows over a tile: 2 all of it, 1 part of it, 0 nothing (Cover). A layer without a cover shows all of
   *  every tile it has; a tile larger than a cell is taken to show part of it. */
  function shows(spec: Spec, z: number, x: number, y: number): number {
    const g = spec.cover ? covers[spec.cover] : undefined;
    if (!g) return 2;
    if (z < g.z) return 1;
    const k = 2 ** (z - g.z), cx = Math.floor(x / k) - g.x0, cy = Math.floor(y / k) - g.y0;
    return cx < 0 || cy < 0 || cx >= g.w || cy >= g.h ? 0 : Number(g.cells[cy * g.w + cx]);
  }
  /** The zoom a layer's tiles are drawn at for a view at zoom z, or -1 where it is not drawn:
   *  ⌊z + deeper⌋ (Spec), no deeper than the layer goes; further out than it goes, not drawn. (A
   *  millionth is added: a zoom pinched to 17.9999999 is 18.) */
  function tileZoom(spec: Spec, z: number): number {
    const t = Math.floor(z + (spec.deeper ?? 0.5) + 1e-6);
    return t < spec.min ? -1 : Math.min(t, spec.max);
  }
  /** Every tile of a layer's grid over a frame of `cover` CSS pixels round a view, whether it has it or not. */
  function grid(spec: Spec, v: View, cover: Box): Tile[] {
    const tz = tileZoom(spec, v.z);
    if (tz < 0) return [];
    const s = 2 ** (v.z - tz);   // CSS pixels to a pixel of the tile
    const [cx, cy] = worldPx(v.lat, v.lon, tz);
    const x0 = Math.floor((cx - cover.w / 2 / s) / TILE), x1 = Math.floor((cx + cover.w / 2 / s) / TILE);
    const y0 = Math.max(0, Math.floor((cy - cover.h / 2 / s) / TILE)), y1 = Math.min(2 ** tz - 1, Math.floor((cy + cover.h / 2 / s) / TILE));
    const k = 2 ** tz;
    const out: Tile[] = [];
    if (x1 - x0 > 64 || y1 - y0 > 64) return out;   // never more than a frame can hold
    for (let y = y0; y <= y1; y++) {
      for (let ux = x0; ux <= x1; ux++) out.push({ z: tz, x: ((ux % k) + k) % k, y, ux, left: (ux * TILE - cx) * s, top: (y * TILE - cy) * s, size: TILE * s });
    }
    return out;
  }
  /** The tiles of a layer that cover a frame of `cover` CSS pixels round a view: those it has. */
  function tilesFor(spec: Spec, v: View, cover: Box): Tile[] {
    return grid(spec, v, cover).filter((t) => servable(spec, t.z, t.x, t.y));
  }
  /** The layers of a stack (bottom first) that show in a frame: each with a tile there, and not under a layer that
   *  shows over every tile of the frame. What the map credits. */
  function shown(stack: Spec[], v: View, frame: Box): Spec[] {
    const whole = (u: Spec) => { const g = grid(u, v, frame); return g.length > 0 && g.every((t) => servable(u, t.z, t.x, t.y) && shows(u, t.z, t.x, t.y) === 2); };
    return stack.filter((s, i) => tilesFor(s, v, frame).length > 0 && !stack.slice(i + 1).some(whole));
  }
  /** A layer's tiles as images, for the server's first view. */
  function tileImgs(spec: Spec, v: View, cover: Box, cls: string, lazy: boolean): string {
    return tilesFor(spec, v, cover).map((t) => `<img class="tl ${cls}" src="/tiles/${spec.name}/${t.z}/${t.x}/${t.y}" alt=""${lazy ? ' loading="lazy"' : ''} decoding="async" `
      + `style="left:calc(50% + ${n(t.left)}px);top:calc(50% + ${n(t.top)}px);width:${n(t.size)}px;height:${n(t.size)}px">`).join('');
  }
  /** The view as it may be: no further out than the world and no closer than `zmax`; from zoom
   *  `hold.z` in, its middle inside `hold.box` (the relay serves tiles round Belgium only there);
   *  round the world east and west; and, given the frame, the world's edge kept off it north and
   *  south when the world is taller than the frame. */
  function clampView(v: View, zmax: number, hold: { z: number; box: [number, number, number, number] }, frame?: Box): View {
    const z = clamp(Number.isFinite(v.z) ? v.z : 0, 0, zmax);
    let lat = clamp(Number.isFinite(v.lat) ? v.lat : 0, -85, 85), lon = Number.isFinite(v.lon) ? v.lon : 0;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    if (z >= hold.z) {
      lat = clamp(lat, hold.box[1], hold.box[3]);
      lon = clamp(lon, hold.box[0], hold.box[2]);
    }
    if (frame) {
      const size = TILE * 2 ** z;
      const [x, y] = worldPx(lat, lon, z);
      const yy = size >= frame.h ? clamp(y, frame.h / 2, size - frame.h / 2) : size / 2;
      if (yy !== y) lat = pointAt(x, yy, z)[0];
    }
    return { lat, lon, z };
  }

  // ---------------------------------------------------------------- the drawing over the map

  /** The home's mark: a ring with a dot in it, each on a halo. */
  const ring = (p: Pt, r = 9) => `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(r + 1.6)}" class="mk-halo"/><circle cx="${n(p[0])}" cy="${n(p[1])}" r="${r}" class="mk-ring"/>`
    + `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(r - 1.6)}" class="mk-halo"/><circle cx="${n(p[0])}" cy="${n(p[1])}" r="2.6" class="mk-dot"/>`;
  const pathOf = (v: View, pts: Pt[]) => `M${pts.map((ll) => project(v, ll).map(n).join(',')).join('L')}Z`;

  /** Where the line from `a` to `b` runs inside a rectangle (Liang-Barsky): its first and last t, 0 at `a` and 1 at `b`,
   *  or null where it misses it. Between `lo` and `hi`: the segment by default, the whole line with ±1e9. (No word for an
   *  endless number here: the kit is sent in the page, and a page says none, pages/truth.test.ts.) */
  function within(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number, lo = 0, hi = 1): [number, number] | null {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]] as Array<[number, number]>) {
      if (p === 0) { if (q < 0) return null; continue; }
      const r = q / p;
      if (p < 0) lo = Math.max(lo, r); else hi = Math.min(hi, r);
      if (lo > hi) return null;
    }
    return [lo, hi];
  }

  /** A line from the home towards a place, cut to the frame, with the home in it or not: else the lines would go as
   *  soon as the map is moved off the home. Its number stands at the farthest point of it, towards the place, that
   *  lies in the part of the frame words keep to (`box`, `pad` px in), under none of the parts kept clear (`keep`, the
   *  + and −, grown by `clear`) but one the home lies under itself, which its words pass over as they always did, and
   *  24 px or more from the home, on whose mark it would lie, unless it is the place. Where the line has no such point
   *  there, the farthest in the frame (`cover`, as far in); where it has none there either, the farthest of them nearer
   *  the home, as it always was. At the place the line is solid, to a dot; else dashed, drawn on to the edge of what the
   *  tiles cover, or, where a kept part lies over its far end, ending before it. A line with no such point is not drawn
   *  (null). With the home off the frame the line is drawn from where it comes in, its dashes counted from the home, so
   *  that they stay where they are on the ground as the map moves. `near`: how far from the home the run of the line its
   *  number stands on starts, which a number moved back keeps to. */
  function edgeLine(from: Pt, to: Pt, box: Box, cover: Box, pad = 14, keep: Keep[] = [], clear = 11) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const rect = (b: Box, p: number) => within(from, to, -b.w / 2 + p, -b.h / 2 + p, b.w / 2 - p, b.h / 2 - p);
    const kept = keep.map((k) => within(from, to, k.x0 - clear, k.y0 - clear, k.x1 + clear, k.y1 + clear, -1e9, 1e9))
      .filter((k): k is [number, number] => k !== null && !(k[0] < 0 && k[1] > 0));
    // The farthest point of a run of the line (r) under no kept part, `far` px or more from the home unless it is the
    // place; and where the run of the line it is on starts.
    const best = (r: [number, number] | null, far: number) => {
      if (!r) return null;
      let t = r[1];
      for (let moved = true; moved;) {
        moved = false;
        for (const [a, b] of kept) if (a < t && t < b) { t = a; moved = true; }
      }
      if (t < r[0] || (t < 1 && t * len < far)) return null;
      return { t, end: r[1], start: Math.max(r[0], ...kept.map(([, b]) => b).filter((b) => b <= t)) };
    };
    const inBox = rect(box, pad), inFrame = rect(cover, pad), seen = rect(cover, 0);
    const part = best(inBox, 24) ?? best(inFrame, 24) ?? best(inBox, 0) ?? best(inFrame, 0);
    if (!part || !seen) return null;
    const { t } = part;
    const inside = t >= 1;
    const td = inside ? 1 : t < part.end ? t : Math.min(1, seen[1]);
    const at = (k: number): Pt => [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    const [ex, ey] = at(t);
    const [dx, dy] = at(td);
    const [sx, sy] = seen[0] > 0 ? at(seen[0]) : from;
    const dash = !inside && seen[0] > 0 ? ` stroke-dashoffset="${n(Math.hypot(sx - from[0], sy - from[1]))}"` : '';
    const svg = `<line x1="${n(sx)}" y1="${n(sy)}" x2="${n(dx)}" y2="${n(dy)}" class="ln-h"/>`
      + `<line x1="${n(sx)}" y1="${n(sy)}" x2="${n(dx)}" y2="${n(dy)}" class="ln${inside ? '' : ' far'}"${dash}/>`
      + (inside ? `<circle cx="${n(ex)}" cy="${n(ey)}" r="4.5" class="ln-dot"/>` : '');
    return { ex, ey, inside, svg, near: part.start * len };
  }

  /** The numbered lines from the home to its places: each ends in the place's number, at the
   *  place when it is in the frame, else at the frame's edge, where its line turns dashed; the home need not be in the
   *  frame (edgeLine). The km are in How far. The wider view draws them whole, as every view does. A number that would
   *  print over one drawn before it moves back along its own line, towards the home, until the two are clear, never
   *  nearer the home than 24 px, nor off the run of its line it stands on (edgeLine's `near`): two places out of the
   *  frame in about the same direction end their lines side by side. */
  function lines(v: View, home: Pt, ways: Way[], box: Box, cover: Box, keep: Keep[] = []): string {
    const drawn: Pt[] = [];
    return ways.map((w) => {
      const e = edgeLine(home, project(v, w.at), box, cover, 14, keep);
      if (!e) return '';
      const len = Math.hypot(e.ex - home[0], e.ey - home[1]);
      let [x, y] = [e.ex, e.ey], back = 0;
      while (drawn.some(([px, py]) => Math.hypot(x - px, y - py) < 20) && len - back > Math.max(24, e.near)) {
        back = Math.min(back + 1, len - e.near);
        const k = (len - back) / len;
        [x, y] = [home[0] + (e.ex - home[0]) * k, home[1] + (e.ey - home[1]) * k];
      }
      drawn.push([x, y]);
      return e.svg + `<circle cx="${n(x)}" cy="${n(y)}" r="9" class="nb"/><text x="${n(x)}" y="${n(y + 4.5)}" text-anchor="middle" class="nt">${w.n}</text>`;
    }).join('');
  }

  /** A mark's name on the opened map: a word to the right of its mark, above it or below, always this far from it,
   *  and drawn with the marks, so it goes where its mark goes: off the screen too. It is never moved. */
  const NAME = { dx: 9, up: 15, down: 24 };
  const named = (mark: Pt, word: string, above: boolean) =>
    `<text x="${n(mark[0] + NAME.dx)}" y="${n(mark[1] + (above ? -NAME.up : NAME.down))}" class="nlab">${word}</text>`;

  /** How far a mark with its name reaches from the mark's middle: to the right (the longer word, "Garden", is under
   *  56 px wide), and up or down (its letters stand 12 px above their baseline and 3 px below it). */
  const REACH = { x: NAME.dx + 56, y: Math.max(NAME.up + 12, NAME.down + 3) };
  /** The smallest frame the opened map is drawn in: a phone 360 px wide and 640 tall with both layers on, and the flood
   *  words of a plot on two lines, leaves the map 266.6 px (measured in Chrome). A mark and its name
   *  are whole in it when they stay this far inside: 60 px from the sides, where the + and − buttons take 56 px on the
   *  right, and 72 px from the top and the bottom, where the credit takes up to four lines (54 px, at zoom 19 beside a
   *  wide scale bar) and the sheet's edge the rest. In a bigger frame the map is centred between the two marks less
   *  often than it could be, never wrongly. A phone narrower than 360 px is below this floor: there the credit goes
   *  under the scale bar (`place-style.ts`). */
  const LEAST: Box = { w: 360, h: 265 };
  const MARGIN = { x: 60, y: 72 };
  /** Where the map of a home opens: on its front point, which is then in the middle of whatever frame there is; or
   *  between the front and the garden point, when both marks with their names then fit in the smallest frame. */
  function centreOf(front: Pt, garden: Pt | null, z: number): Pt {
    if (!garden) return front;
    const [fx, fy] = worldPx(front[0], front[1], z), [gx, gy] = worldPx(garden[0], garden[1], z);
    // Centred between the two, each mark is half their distance from the middle.
    const fits = Math.abs(gx - fx) / 2 + REACH.x <= LEAST.w / 2 - MARGIN.x && Math.abs(gy - fy) / 2 + REACH.y <= LEAST.h / 2 - MARGIN.y;
    return fits ? [(front[0] + garden[0]) / 2, (front[1] + garden[1]) / 2] : front;
  }
  /** The address's words for a view: its zoom, where it is not the zoom the layer opens at, and its middle, where it is
   *  not the middle the layer opens on at that zoom. None for the view a layer opens on. */
  function viewWords(v: View, opensZ: number, mid: Pt): Array<[string, string]> {
    const out: Array<[string, string]> = [];
    if (Math.abs(v.z - opensZ) >= 0.005) out.push(['zoom', String(Math.round(v.z * 100) / 100)]);
    if (Math.abs(v.lat - mid[0]) >= 5e-7 || Math.abs(v.lon - mid[1]) >= 5e-7) out.push(['at', `${Number(v.lat.toFixed(6))},${Number(v.lon.toFixed(6))}`]);
    return out;
  }

  /** Where the opened map's wider view opens, round the home in its middle: the closest whole zoom from 11 to 15 at which
   *  the nearest 15 of his other homes (one dot an address, nearest first, as `Feat.others` comes) lie in the frame, 48 px
   *  in from its sides (or `padX`, clear of what lies over them) and 60 from its top and its foot, where the prices and
   *  the controls go. 15 of the 40 drawn: over some hundreds of homes that opens a phone at 14 for most homes with all 40 in
   *  view, a Mac at 15, and a home far from the rest at 11 to 13, where 13 for all of them showed a Mac a speck of dots
   *  and a lone home its next one only. 13 with none. */
  const FIT = { n: 15, lo: 11, hi: 15, x: 48, y: 60, none: 13 };
  function fitZoom(home: Pt, others: Pt[], frame: Box, padX: number = FIT.x): number {
    const near = others.slice(0, FIT.n);
    if (!near.length) return FIT.none;
    const hx = Math.max(24, frame.w / 2 - padX), hy = Math.max(24, frame.h / 2 - FIT.y);
    const [x0, y0] = worldPx(home[0], home[1], 0);
    let z: number = FIT.hi;
    for (const p of near) {
      const [x, y] = worldPx(p[0], p[1], 0);
      const dx = Math.abs(x - x0) % TILE, ex = Math.min(dx, TILE - dx), dy = Math.abs(y - y0);
      if (ex > 0) z = Math.min(z, Math.log2(hx / ex));
      if (dy > 0) z = Math.min(z, Math.log2(hy / dy));
    }
    return Math.max(FIT.lo, Math.min(FIT.hi, Math.floor(z + 1e-9)));
  }

  /** The flood map's clip in the figure, in a view's pixels: the plot if it was read, 20 m round the front if the street was. */
  function floodClip(f: Feat, v: View): string {
    if (!f.flood) return '';
    const home = project(v, f.home);
    const half = 20 / metresPerPixel(v.lat, v.z);
    return (f.flood.plot && f.ring ? `<path d="${pathOf(v, f.ring)}"/>` : '')
      + (f.flood.near ? `<rect x="${n(home[0] - half)}" y="${n(home[1] - half)}" width="${n(2 * half)}" height="${n(2 * half)}"/>` : '');
  }

  // ---------------------------------------------------------------- words beside marks

  type Rect = [number, number, number, number];
  const meets = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  // A word's box: its letters (a price's 12.5 px stand 9.5 px over the line and 2.5 under it; a name's 13.5 px,
  // 10.3 and 2.7), 7.2 px a character (7.6) and a capital a quarter more, and the 2 px of white edge round them.
  // The widths are the widest drawn in WebKit and Chromium, a name
  // in capitals among them; Safari's are narrower.
  const across = (words: string): number => {
    let k = 0;
    for (const c of words) k += c === c.toLowerCase() ? 1 : 1.25;
    return k;
  };
  const boxOf = (x: number, y: number, anchor: string, words: string, big: boolean): Rect => {
    const w = across(words) * (big ? 7.6 : 7.2), x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    return [x0 - 2, y - (big ? 10.3 : 9.5) - 2, x0 + w + 2, y + (big ? 2.7 : 2.5) + 2];
  };
  /** Words placed beside marks over a frame of `cover` round its middle, each at the first of its spots that lies on no
   *  other word, no mark (`marks`, but its own: `own`, an index of them) and nothing over the map (`keep`), inside the
   *  frame. Gives a function that places one word and keeps its box, so the next word keeps clear of it: the wider
   *  view's prices (draw) and the map tab's scores (drawTab) alike. */
  function placer(cover: Box, keep: Keep[], marks: Rect[]) {
    const frame: Rect = [-cover.w / 2 + 2, -cover.h / 2 + 2, cover.w / 2 - 2, cover.h / 2 - 2];
    const over: Rect[] = keep.map((k) => [k.x0, k.y0, k.x1, k.y1]);
    const taken: Rect[] = [];
    // How much a word at a spot covers: what lies over the map or the frame's edge outweighs any word, and a word
    // any dot (a word is drawn over the dots, and stays readable there; over another word, neither is).
    const cost = (b: Rect, own: number) => (b[0] < frame[0] || b[1] < frame[1] || b[2] > frame[2] || b[3] > frame[3] ? 100 : 0)
      + (over.some((k) => meets(b, k)) ? 100 : 0) + taken.filter((t) => meets(b, t)).length * 10 + marks.filter((m, i) => i !== own && meets(b, m)).length;
    /** The first of the spots that covers nothing; or, for words always drawn, the one that covers the least. */
    return (spots: Array<[number, number, string]>, words: string, big: boolean, own: number, always: boolean) => {
      let best: { x: number; y: number; a: string; b: Rect; c: number } | null = null;
      for (const [x, y, a] of spots) {
        const b = boxOf(x, y, a, words, big), c = cost(b, own);
        if (!best || c < best.c) best = { x, y, a, b, c };
        if (c === 0) break;
      }
      if (!best || (best.c > 0 && !always)) return null;
      taken.push(best.b);
      return best;
    };
  }

  /** Everything drawn over a map at a view, as SVG in the view's pixels round its middle. `box`: the frame lines and
   *  labels stay in, the smallest the map is shown at; `cover`: the frame the tiles cover. `flood`: the flood map's
   *  layer, for the figure's mark, when it is drawn here (the server's way); the page's script draws that mark as a
   *  layer of its own and passes none. `hrefOf`: the address that taps another home on the wider view (or none). `keep`:
   *  the parts of the frame its words keep clear of, the + and − box (the opened map's). */
  function draw(f: Feat, st: State, v: View, box: Box, cover: Box, flood: Spec | null, hrefOf: (tap: string | null) => string, keep: Keep[] = []): string {
    const area = st.layer === 'area';
    const home = project(v, f.home);
    // The lines to the places are drawn wherever they run through the frame, the home in it or not (else they
    // would go as soon as the map is moved off the home), and only where they are a way: from far enough out, the home and
    // its places are one point, and the numbers would hang beside it.
    const way = (ws: Way[]) => ws.length > 0 && Math.max(...ws.map((w) => { const q = project(v, w.at); return Math.hypot(q[0] - home[0], q[1] - home[1]); })) >= 24;
    let out = '';
    if (f.kind === 'figure') {
      // The flood map, only where it was read: the plot if it was, and 20 m round the front if that was.
      if (flood && f.flood && !area) {
        const imgs = tilesFor(flood, v, cover).map((t) => `<image href="/tiles/${flood.name}/${t.z}/${t.x}/${t.y}" x="${n(t.left)}" y="${n(t.top)}" width="${n(t.size)}" height="${n(t.size)}"/>`).join('');
        if (imgs) out += `<clipPath id="ck-${esc(f.key)}">${floodClip(f, v)}</clipPath><g clip-path="url(#ck-${esc(f.key)})" opacity=".85">${imgs}</g>`;
      }
      if (!area && !f.street && f.ring) {
        const d = pathOf(v, f.ring);
        out += `<path d="${d}" class="plot-h"/><path d="${d}" class="plot"/>`;
      }
      if (area) {
        for (const o of f.others) {
          const p = project(v, o.at), many = (o.n ?? 1) > 1;
          if (Math.abs(p[0]) <= cover.w / 2 && Math.abs(p[1]) <= cover.h / 2) out += `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${many ? 7 : 5.5}" class="other${many ? ' many' : ''}"/>`;
        }
        if (way(f.ways)) out += lines(v, home, f.ways, box, cover, keep);
      } else if (way(f.ways)) {
        out += lines(v, home, f.ways, box, cover, keep);
      }
    } else {
      const noise = !area && st.noise, floodOn = !area && st.flood;
      if (f.ring && !f.street && (noise || floodOn)) out += `<path d="${pathOf(v, f.ring)}" class="plot-k"/>`;
      if (!area && !noise && !floodOn && way(f.ways) && !f.street) out += lines(v, home, f.ways, box, cover, keep);
      if (area) {
        // His other homes, a dot each, and beside each dot its price where there is room for it: above the dot, else
        // to its right, its left or under it, the first of these that lies on no other word, no dot and not the home's
        // mark, under none of what lies over the map (`keep`: the + and −, and on the page the scale bar, the credit and
        // the sheet) and inside the frame. A price with no room is left off: its dot stays, a tap names it, and a step
        // closer makes room. The home's own name and the home tapped are always drawn, where they cover the least.
        // Words are placed in the order the homes come, the nearest first, so the prices round the home are the ones
        // kept. A dot of several homes at one address is one dot, with how many in it; a tap on it shows them all.
        const sorted = [...f.others].sort((a, b) => (a.id === st.tap ? -1 : b.id === st.tap ? 1 : 0));
        const dots = sorted.map((o) => {
          const p = project(v, o.at), on = o.id === st.tap, k = o.n ?? 1, many = k > 1;
          return { o, p, on, k, many, r: on ? (many ? 11 : 8) : many ? 9 : 5.5 };
        }).filter((d) => Math.abs(d.p[0]) <= cover.w / 2 && Math.abs(d.p[1]) <= cover.h / 2);
        // What no word lies on: each dot with its white edge, and the home's mark (its ring and halo, 10.6 px).
        const marks: Rect[] = dots.map((d) => [d.p[0] - d.r - 2, d.p[1] - d.r - 2, d.p[0] + d.r + 2, d.p[1] + d.r + 2]);
        marks.push([home[0] - 12, home[1] - 12, home[0] + 12, home[1] + 12]);
        const place = placer(cover, keep, marks);
        const wordOf = (i: number) => {
          const d = dots[i]!, said = d.on ? d.o.name : d.o.price, x = d.p[0], y = d.p[1], r = d.r;
          // A dot drawn on the middle of one placed before it is one spot with it: no word could say which of the two
          // it names, so its price is left off (two homes at one point: one price, the nearer one's).
          const hid = !d.on && dots.some((e, j) => j < i && Math.hypot(e.p[0] - x, e.p[1] - y) < Math.max(e.r, r));
          return said && !hid ? place([[x, y - r - (d.on ? 6 : 5.5), 'middle'], [x + r + 5, y + 4.5, 'start'], [x - r - 5, y + 4.5, 'end'], [x, y + r + 15, 'middle']], said, d.on, i, d.on) : null;
        };
        // The home tapped is named first, over its dot where it can be. Then the home's own name, which has more spots
        // to go to: to the right of its mark and under it, as it always was, else over it; else in the middle under the
        // mark or over it, where a long name fits on a phone; else to its left. Then the prices.
        const words = dots.map((d, i) => (d.on ? wordOf(i) : null));
        const mine = place([[home[0] + 14, home[1] + 22, 'start'], [home[0] + 14, home[1] - 15, 'start'], [home[0], home[1] + 27, 'middle'],
          [home[0], home[1] - 17, 'middle'], [home[0] - 14, home[1] + 22, 'end'], [home[0] - 14, home[1] - 15, 'end']], f.name, true, marks.length - 1, true);
        dots.forEach((d, i) => { if (!d.on) words[i] = wordOf(i); });
        // The dots first and the words over them, each word a link to its own home, so that no dot is drawn over a word
        // and a tap on a word is never taken by the dot of the home beside it. The dot's link is the one a reader is
        // told of; the word's is the same link again, out of the order of keys.
        for (const d of dots) {
          out += `<a href="${esc(hrefOf(d.on ? null : d.o.id))}" aria-label="${esc(`${d.o.name}${d.many ? `, ${d.k} homes` : ''}${d.o.price ? `, ${d.o.price}` : ''}`)}">`
            + `<circle cx="${n(d.p[0])}" cy="${n(d.p[1])}" r="22" class="hit"/><circle cx="${n(d.p[0])}" cy="${n(d.p[1])}" r="${d.r}" class="other${d.on ? ' sel' : ''}${d.many ? ' many' : ''}"/>`
            + (d.many ? `<text x="${n(d.p[0])}" y="${n(d.p[1] + 3.8)}" text-anchor="middle" class="cnt">${d.k}</text>` : '') + '</a>';
        }
        dots.forEach((d, i) => {
          const w = words[i];
          if (w) out += `<a href="${esc(hrefOf(d.on ? null : d.o.id))}" tabindex="-1"><text x="${n(w.x)}" y="${n(w.y)}" text-anchor="${w.a}" class="pin${d.on ? ' sel' : ''}">${esc(d.on ? d.o.name : d.o.price)}</text></a>`;
        });
        if (mine) out += `<text x="${n(mine.x)}" y="${n(mine.y)}"${mine.a === 'start' ? '' : ` text-anchor="${mine.a}"`} class="pin sel">${esc(f.name)}</text>`;
      }
    }
    if (f.street) {
      const rr = 90 / metresPerPixel(v.lat, v.z);
      out += `<circle cx="${n(home[0])}" cy="${n(home[1])}" r="${n(rr)}" class="approx"/><circle cx="${n(home[0])}" cy="${n(home[1])}" r="${n(rr)}" class="approx-h"/>`;
    } else {
      out += ring(home);
    }
    // The map names its two marks and says nothing else: "Front" at the ring, "Garden" at the dot, and only for a noise
    // that was read. The upper mark has its word above it and the lower one below, so no word can lie on the other
    // word or on the other mark, however near the two are. What was read at each is in the sheet, beside its symbol.
    if (f.kind === 'open' && !area && st.noise && f.named) {
      const g = f.garden ? project(v, f.garden) : null;
      const below = !g || g[1] >= home[1];
      if (g) out += `<circle cx="${n(g[0])}" cy="${n(g[1])}" r="6" class="gdn"/>`;
      out += named(home, 'Front', below) + (g ? named(g, 'Garden', !below) : '');
    }
    return out;
  }

  // ---------------------------------------------------------------- the map tab (pages/map.ts)

  /** Where points fall at a view, as `project` says, with the view's own middle worked out once: for the map tab's
   *  hundreds of spots, every frame. */
  function projector(v: View): (p: Pt) => Pt {
    const [cx, cy] = worldPx(v.lat, v.lon, v.z), size = TILE * 2 ** v.z;
    return (p: Pt): Pt => {
      const [x, y] = worldPx(p[0], p[1], v.z), dx = x - cx;
      return [dx - size * Math.round(dx / size), y - cy];
    };
  }
  /** A spot's colour: its first home's verdict (o, m, x, u), grey (x) where he said no to it. */
  const toneOf = (s: Spot): string => (s[3] & 2 ? 'x' : s[4][0] ?? 'u');
  const inside = (p: Pt, r: Keep) => p[0] >= r.x0 && p[0] <= r.x1 && p[1] >= r.y0 && p[1] <= r.y1;
  /** In the part of the map nothing lies over: inside `free` and under none of `hide`. */
  const seen = (p: Pt, free: Keep, hide: Keep[]) => inside(p, free) && !hide.some((k) => inside(p, k));

  /** What is in view: the spots whose point lies in `free` (the part of the map's frame the panel and the strip leave,
   *  in the view's pixels round its middle) and under none of `hide` (what lies over the map elsewhere), with each of
   *  their homes counted by its verdict and its score. */
  function inView(spots: Spot[], v: View, free: Keep, hide: Keep[] = []): InView {
    const at = projector(v), n: Record<string, number> = { o: 0, m: 0, x: 0, u: 0 }, bins: number[] = [], by: Array<Record<string, number>> = [];
    for (let i = 0; i < 23; i++) { bins.push(0); by.push({ o: 0, m: 0, x: 0 }); }
    let homes = 0, count = 0, best: number | null = null;
    for (const s of spots) {
      if (!seen(at([s[1], s[2]]), free, hide)) continue;
      count++;
      for (let i = 0; i < s[4].length; i++) {
        const t = s[4][i]!, sc = s[5][i];
        homes++;
        n[t] = (n[t] ?? 0) + 1;
        if (t === 'u' || typeof sc !== 'number') continue;
        if (best === null || sc > best) best = sc;
        if (sc < 40) continue;
        const b = Math.min(22, Math.floor((sc - 40) / 2));
        bins[b]! += 1;
        by[b]![t] = (by[b]![t] ?? 0) + 1;
      }
    }
    const tone = by.map((c) => (c.o! >= c.m! && c.o! >= c.x! && c.o! > 0 ? 'o' : c.m! >= c.x! && c.m! > 0 ? 'm' : 'x'));
    return { homes, spots: count, n, best, bins, tone };
  }
  /** The spots in the free part of the frame. */
  function spotsIn(spots: Spot[], v: View, free: Keep, hide: Keep[] = []): Spot[] {
    const at = projector(v);
    return spots.filter((s) => seen(at([s[1], s[2]]), free, hide));
  }
  /** Best here: the first `k` spots in view in the map's order (his shortlist first, then the verdict and the score,
   *  as Today), of his own and of those the judges called an opportunity or a maybe; never one he said no to. */
  function bestOf(spots: Spot[], v: View, free: Keep, hide: Keep[] = [], k = 10): string[] {
    const at = projector(v), out: string[] = [];
    for (const s of spots) {
      if (out.length >= k) break;
      const t = s[4][0];
      if (s[3] & 2 || (!(s[3] & 1) && t !== 'o' && t !== 'm')) continue;
      if (seen(at([s[1], s[2]]), free, hide)) out.push(s[0]);
    }
    return out;
  }
  /** The view that shows every point in `free` (the part of a frame nothing lies over, round the frame's middle), as close
   *  as they fit from `lo` to `hi`: between two whole zooms where the tiles drawn there are of the closer one (tileZoom), so
   *  drawn no larger than they were made, and else at the whole one below. Past 20 points the farthest 3 in 100 from their
   *  middle are left out, so a home a portal placed in the wrong town does not shrink the rest to a speck. Without points,
   *  a view that holds Brussels. */
  function fitAll(pts: Pt[], free: Keep, lo: number, hi: number): View {
    if (!pts.length) return { lat: 51.04, lon: 4.24, z: lo };
    let w = pts.map((p) => worldPx(p[0], p[1], 0));
    if (w.length > 20) {
      const mid = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
      const mx = mid(w.map((a) => a[0])), my = mid(w.map((a) => a[1]));
      const d = w.map((a) => Math.hypot(a[0] - mx, a[1] - my)), cut = d.slice().sort((a, b) => a - b)[Math.ceil(d.length * 0.97) - 1]!;
      w = w.filter((_, i) => d[i]! <= cut);
    }
    const xs = w.map((a) => a[0]), ys = w.map((a) => a[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let z = hi;
    if (x1 > x0) z = Math.min(z, Math.log2((free.x1 - free.x0) / (x1 - x0)));
    if (y1 > y0) z = Math.min(z, Math.log2((free.y1 - free.y0) / (y1 - y0)));
    const whole = Math.floor(z + 1e-9), near = Math.floor(z * 100 + 1e-6) / 100;   // to the hundredth its address says it in
    z = Math.max(lo, Math.min(hi, near - whole >= 0.5 ? near : whole));
    const s = 2 ** z, [lat, lon] = pointAt(((x0 + x1) / 2) * s - (free.x0 + free.x1) / 2, ((y0 + y1) / 2) * s - (free.y0 + free.y1) / 2, z);
    return { lat, lon, z };
  }

  /** The zoom a press on + (1) or − (-1) goes to: the next whole one that is half a step away at least, so a press is seen. */
  function pressed(z: number, by: 1 | -1): number {
    return by > 0 ? Math.floor(z + 0.5 + 1e-6) + 1 : Math.ceil(z - 0.5 - 1e-6) - 1;
  }

  const TIER_WORD: Record<string, string> = { o: 'Opportunity', m: 'Maybe', x: 'No', u: 'Not judged' };
  /** A spot as a reader is told of it: how many homes, its verdict and its score. */
  const said = (s: Spot): string => `${s[4].length > 1 ? `${s[4].length} homes, ` : ''}${TIER_WORD[s[4][0] ?? 'u']}${typeof s[5][0] === 'number' && s[4][0] !== 'u' ? ` ${s[5][0]}` : ''}`;

  /** The map tab's drawing at a view, over a frame of `cover` round its middle (with
   *  numbers for Best here). Every other home is a dot, a maybe a step larger, his no and the judges' no faintest, all of
   *  a colour in one path each, so hundreds cost a few elements. Over them, larger, each opportunity he has not said no
   *  to, sized by its score past 75, each home of his own in a blue ring, and the home whose card is open in an ink
   *  ring; a home under option is hollow, one with news has a blue dot. The scores of the opportunities beside their
   *  marks, the best first, where there is room (placer): words keep clear of what lies over the map (`keep`). Best here
   *  (`st.best`): the spots it numbers drawn as their numbers instead, the lit one larger. `hrefOf`: each large mark and
   *  number a link to its card, for the page without script (the server's drawing); none from the page's script, which
   *  takes a tap on any spot itself. */
  // ---- the towns whose homes hide their address (pages/map.ts): their ads give the postcode and nothing finer
  const opps = (t: Town): number => t[4].split('o').length - 1;
  /** Each town's badge where its name stands, none over another (a town left out is still in the line under the count):
   *  the towns whose list is open (`open`, as the address's town) first, then the most homes; the count alone when the
   *  map is far. In the view's pixels round its middle. */
  function townMarks(towns: Town[], v: View, frame: Box, open: string | null = null): Array<{ t: Town; p: Pt; r: Rect; small: boolean; o: number }> {
    const at = projector(v), small = v.z < 11.5, out: Array<{ t: Town; p: Pt; r: Rect; small: boolean; o: number }> = [];
    // The towns whose list is open first (their badges are lit, and never give way), then the most homes.
    const lit = (open ?? '').split(','), first = (t: Town) => (lit.includes(t[0]) ? 0 : 1);
    const order = towns.slice().sort((a, b) => first(a) - first(b) || b[4].length - a[4].length || (a[0] < b[0] ? -1 : 1));
    for (const t of order) {
      const p = at([t[2], t[3]]), o = opps(t), w = 16 + String(t[4].length).length * 8 + (small ? 0 : 47) + (o ? 11 : 0);
      const r: Rect = [p[0] - w / 2, p[1] - 12, p[0] + w / 2, p[1] + 12];
      if (r[2] < -frame.w / 2 || r[0] > frame.w / 2 || r[3] < -frame.h / 2 || r[1] > frame.h / 2) continue;
      if (out.some((m) => m.r[0] < r[2] + 4 && r[0] < m.r[2] + 4 && m.r[1] < r[3] + 4 && r[1] < m.r[3] + 4)) continue;
      out.push({ t, p, r, small, o });
    }
    return out;
  }
  /** The town whose badge is under a point of the frame (6 px round it), or null; `open` as townMarks. */
  function townAt(towns: Town[], v: View, frame: Box, x: number, y: number, open: string | null = null): string | null {
    const m = townMarks(towns, v, frame, open).find((k) => x >= k.r[0] - 6 && x <= k.r[2] + 6 && y >= k.r[1] - 6 && y <= k.r[3] + 6);
    return m ? m.t[0] : null;
  }
  const ringOf = (t: Town): Pt[] => t[5].split(' ').map((s) => s.split(',').map(Number) as unknown as Pt);
  function holds(ring: Pt[], p: Pt): boolean {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if ((a[0] > p[0]) !== (b[0] > p[0]) && p[1] < ((b[1] - a[1]) * (p[0] - a[0])) / (b[0] - a[0]) + a[1]) c = !c;
    }
    return c;
  }
  /** The towns here: those whose name stands in the free part of the frame, and the one whose outline holds its middle.
   *  The town with the most homes first. */
  function townsHere(towns: Town[], v: View, free: Keep, hide: Keep[] = []): Town[] {
    const at = projector(v), c = worldPx(v.lat, v.lon, v.z);
    const mid = pointAt(c[0] + (free.x0 + free.x1) / 2, c[1] + (free.y0 + free.y1) / 2, v.z);
    return towns.filter((t) => seen(at([t[2], t[3]]), free, hide) || holds(ringOf(t), [mid[0], ((mid[1] + 540) % 360) - 180]))
      .sort((a, b) => b[4].length - a[4].length || (a[0] < b[0] ? -1 : 1));
  }
  /** The line under the count: "67 more in Uccle hide their address, 2 of them opportunities". Empty without towns. */
  function hiddenWords(here: Town[]): string {
    const k = here.reduce((s, t) => s + t[4].length, 0), o = here.reduce((s, t) => s + opps(t), 0);
    if (!k) return '';
    const num = (x: number) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const where = here.length === 1 ? here[0]![1] : here.length === 2 ? `${here[0]![1]} and ${here[1]![1]}` : `${here.length} towns here`;
    const tail = !o ? '' : k === 1 ? ', an opportunity' : o === 1 ? ', one an opportunity' : `, ${num(o)} of them opportunities`;
    return `${num(k)} more in ${where} ${k === 1 ? 'hides its address' : 'hide their address'}${tail}`;
  }

  /** The sun's dots, flat: what the 3D drawing shows from above (map/sun-tab.ts), where there is none. Each is of one size and says one
   *  thing by its colour; nothing else of the homes' map is on it. Each is a link while they are few; of a whole region they are five
   *  lines of points, one a colour, as the homes' own dust is: a link for each would be most of the page. */
  function drawSun(spots: Spot[], st: TabState, v: View, cover: Box, hrefOf: ((id: string) => string) | null): string {
    const at = projector(v), hw = cover.w / 2 + 8, hh = cover.h / 2 + 8, r = v.z < 11.5 ? 3.2 : 5, lines = ['', '', '', '', ''], ORDER = [0, 3, 1, 4, 2], marks: Array<[tone: number, id: string, d: string]> = [];
    // A dot of a tone, or as many as `d` has points: its edge, for the yellow ones a thin dark line round them, its colour, and the hole of a ring.
    const line = (d: string, k: string | number, w: number) => `<path d="${d}" class="sp p${k}" stroke-width="${n(2 * w)}"/>`;
    const dot = (t: number, d: string) => { const q = t ? r : r * 0.6; return line(d, 'e', q + 1.4) + (t && t % 2 === 0 ? line(d, 'r', q + 0.7) : '') + line(d, t, q) + (t > 2 ? line(d, 'h', q / 2) : ''); };
    let own = '';
    for (const s of spots) {
      const p = at([s[1], s[2]]);
      if (Math.abs(p[0]) > hw || Math.abs(p[1]) > hh) continue;
      const t = st.sun!(s), x = n(p[0]), y = n(p[1]), d = `M${x} ${y}h0`;
      if (s[0] === st.tap || s[6]?.includes(st.tap ?? '')) own = `${dot(t, d)}<circle cx="${x}" cy="${y}" r="${n(r + 5)}" class="tsel"/>`;
      else { lines[t] += d; marks.push([t, s[0], d]); }
    }
    if (!hrefOf || marks.length > 300) return ORDER.map((t) => (lines[t] ? dot(t, lines[t]!) : '')).join('') + own;
    return marks.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([t, id, d]) => `<a href="${esc(hrefOf(id))}" tabindex="-1">${dot(t, d)}</a>`).join('') + own;
  }

  function drawTab(spots: Spot[], st: TabState, v: View, cover: Box, keep: Keep[], hrefOf: ((id: string) => string) | null,
    townHref: ((pcs: string) => string) | null = null): string {
    if (st.sun) return drawSun(spots, st, v, cover, hrefOf);
    const at = projector(v), hw = cover.w / 2 + 16, hh = cover.h / 2 + 16;
    const numbered = new Map(st.best.map((id, i) => [id, i]));
    const dot = clamp(1.6 + (v.z - 10) * 0.6, 1.4, 4.6), big = clamp(7 + (v.z - 11) * 1.5, 7, 13);
    const dust: Record<string, string> = { x: '', u: '', m: '' };
    const tops: Array<{ s: Spot; p: Pt; r: number; t: string }> = [], nums: Array<{ s: Spot; p: Pt; i: number; t: string }> = [];
    for (const s of spots) {
      const p = at([s[1], s[2]]);
      if (Math.abs(p[0]) > hw || Math.abs(p[1]) > hh) continue;
      const t = toneOf(s), i = numbered.get(s[0]);
      if (i !== undefined) nums.push({ s, p, i, t });
      else if (t === 'o' || s[3] & 1 || s[0] === st.tap) {
        const sc = s[5][0];
        tops.push({ s, p, t, r: (t === 'o' ? big + Math.max(0, (typeof sc === 'number' ? sc : 75) - 75) * 0.45 : big) / 2 });
      } else {
        const r = t === 'm' ? dot : dot * 0.8, k = t === 'm' || t === 'x' ? t : 'u';
        dust[k] += `M${n(p[0] - r)} ${n(p[1])}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
      }
    }
    let out = '';
    for (const k of ['x', 'u', 'm']) if (dust[k]) out += `<path d="${dust[k]}" class="td ${k}"/>`;
    // The best on top: by score, the home whose card is open over all of them.
    const rank = (m: { s: Spot }) => (m.s[0] === st.tap ? 1000 : typeof m.s[5][0] === 'number' ? m.s[5][0] : 0);
    tops.sort((a, b) => rank(a) - rank(b));
    nums.sort((a, b) => (a.i === st.lit || a.s[0] === st.tap ? 1 : 0) - (b.i === st.lit || b.s[0] === st.tap ? 1 : 0) || b.i - a.i);
    const marks: Rect[] = tops.map((m) => [m.p[0] - m.r - 2, m.p[1] - m.r - 2, m.p[0] + m.r + 2, m.p[1] + m.r + 2]);
    for (const m of nums) marks.push([m.p[0] - 13, m.p[1] - 13, m.p[0] + 13, m.p[1] + 13]);
    const badges = townMarks(st.towns ?? [], v, cover, st.town ?? null), open = (st.town ?? '').split(',');
    for (const b of badges) marks.push(b.r);
    const place = placer(cover, keep, marks);
    // As many scores as a frame of this size can hold: 10 on a phone, 40 on a Mac.
    let left = clamp(Math.round((cover.w * cover.h) / 26000), 8, 40);
    const words: Array<{ x: number; y: number; a: string } | null> = tops.map(() => null);
    const byScore = tops.map((_, i) => i).filter((i) => tops[i]!.t === 'o' && typeof tops[i]!.s[5][0] === 'number')
      .sort((a, b) => (tops[b]!.s[5][0] as number) - (tops[a]!.s[5][0] as number));
    for (const i of byScore) {
      if (left <= 0) break;
      const m = tops[i]!, [x, y] = m.p, r = m.r;
      words[i] = place([[x + r + 3, y + 4, 'start'], [x, y - r - 4, 'middle'], [x - r - 3, y + 4, 'end'], [x, y + r + 12, 'middle']], String(m.s[5][0]), false, i, false);
      if (words[i]) left--;
    }
    const c = (p: Pt, r: number, cls: string) => `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(r)}" class="${cls}"/>`;
    const link = (s: Spot, aria: string, body: string) => (hrefOf ? `<a href="${esc(hrefOf(s[0]))}" aria-label="${esc(aria)}">${body}</a>` : body);
    const news = (p: Pt, r: number, s: Spot) => (s[3] & 4 ? c([p[0] + r * 0.75, p[1] - r * 0.75], 3, 'tnew') : '');
    for (const m of tops) {
      const sel = m.s[0] === st.tap;
      out += link(m.s, said(m.s), (hrefOf ? c(m.p, 22, 'hit') : '') + (m.s[3] & 1 ? c(m.p, m.r + 2.6, 'tmine') : '')
        + c(m.p, m.r, `tk ${m.t}${m.s[3] & 8 ? ' opt' : ''}`) + news(m.p, m.r, m.s) + (sel ? c(m.p, m.r + 4.5, 'tsel') : ''));
    }
    tops.forEach((m, i) => {
      const w = words[i];
      if (w) out += `<text x="${n(w.x)}" y="${n(w.y)}" text-anchor="${w.a}" class="tsc">${esc(m.s[5][0])}</text>`;
    });
    for (const b of badges) {
      const k = b.t[4].length, on = open.indexOf(b.t[0]) >= 0, [x0, y0, x1, y1] = b.r, x = x0 + 9 + (b.o ? 11 : 0);
      const body = `<rect x="${n(x0)}" y="${n(y0)}" width="${n(x1 - x0)}" height="24" rx="12" class="tbr${on ? ' on' : ''}"/>`
        + (b.o ? `<circle cx="${n(x0 + 12.5)}" cy="${n((y0 + y1) / 2)}" r="3.5" class="tbo"/>` : '')
        + `<text x="${n(x)}" y="${n(y0 + 16.5)}" class="tbt${on ? ' on' : ''}">${k}${b.small ? '' : '<tspan dx="4" class="tbw">hidden</tspan>'}</text>`;
      const aria = `${k} ${k === 1 ? 'home' : 'homes'} in ${b.t[1]} whose ads hide the address`;
      out += townHref ? `<a href="${esc(townHref(b.t[0]))}" aria-label="${esc(aria)}">${body}</a>` : body;
    }
    for (const m of nums) {
      const on = m.i === st.lit || m.s[0] === st.tap, r = on ? 13.5 : 11;
      out += link(m.s, `${m.i + 1}: ${said(m.s)}`, (hrefOf ? c(m.p, 22, 'hit') : '') + (m.s[3] & 1 ? c(m.p, r + 2.6, 'tmine') : '')
        + c(m.p, r, `tn ${m.t}${on ? ' on' : ''}`) + `<text x="${n(m.p[0])}" y="${n(m.p[1] + 4.3)}" text-anchor="middle" class="tnt ${m.t}${on ? ' on' : ''}">${m.i + 1}</text>`
        + news(m.p, r, m.s));
    }
    return out;
  }

  /** The drawing's own element, sized to what the tiles cover and centred on the map. */
  const svgOpen = (cover: Box) => `<svg class="draw" width="${cover.w}" height="${cover.h}" viewBox="${-cover.w / 2} ${-cover.h / 2} ${cover.w} ${cover.h}" `
    + `style="left:calc(50% - ${cover.w / 2}px);top:calc(50% - ${cover.h / 2}px)" aria-hidden="true">`;

  function creditText(text: string, f: Feat | null, st: State) { const grb = 'Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen'; if (f?.ring && !f.street && st.layer !== 'area' && (f.kind === 'figure' || st.noise || st.flood) && !text.includes(grb)) text += ', ' + grb; return text; }
  function scaleSvg(lat: number, z: number): string {
    const s = scaleBar(lat, z, 110);
    return `<svg class="scl" width="${n(s.px + 50)}" height="16" viewBox="0 0 ${n(s.px + 50)} 16" aria-hidden="true"><line class="h" x1="2" x2="${n(s.px + 2)}" y1="10" y2="10"/>`
      + `<line x1="2" x2="${n(s.px + 2)}" y1="10" y2="10"/><line x1="2" x2="2" y1="6" y2="11"/><line x1="${n(s.px + 2)}" x2="${n(s.px + 2)}" y1="6" y2="11"/>`
      + `<text x="${n(s.px + 8)}" y="13.5">${s.label}</text></svg>`;
  }

  return { esc, n, creditText, worldPx, pointAt, metresPerPixel, scaleBar, project, tileBox, servable, shows, tileZoom, tilesFor, shown, tileImgs, clampView, centreOf, viewWords, fitZoom, floodClip, draw,
    projector, inView, spotsIn, bestOf, fitAll, pressed, drawTab, svgOpen, scaleSvg, townMarks, townAt, townsHere, hiddenWords };
}

export type Kit = ReturnType<typeof placeKit>;
