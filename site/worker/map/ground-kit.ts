// The sums of the sun map: where a point of the ground falls in the frame when the map is turned and tilted, and back; which of the
// map's pictures the frame wants; what a square of heights says; the roofs, walls and trees in it; and how high the shade stands over
// every metre. map/ground.ts draws by them and map/ground-work.ts builds by them. groundKit() is sent to the phone as its own source,
// as map/place-kit.ts is, so it may use nothing from outside itself. Nothing here touches a screen: ground-kit.test.ts holds it.
//
// Two kinds of places. The map's own: u to the east and v to the south, 0 to 1 over the whole world (Web Mercator), as its pictures are
// counted. And Belgium's metres (Lambert 72), x to the east and y to the north, in which the heights and the buildings come. A square is
// 256 m of those and is laid on the map by one straight rule of its own (Lay): over a square that is right to a centimetre.
//
// The ground is drawn flat. Every height is from the ground at its own spot, and the shade is worked out at the true heights and then
// said from that ground too, so the map's pictures lie under the houses as they are, streets' names and all.

/** The map's camera: the place in the middle of the clear part of the frame, its zoom, which way is up (degrees clockwise from north)
 *  and how far the map leans back (degrees; 0 looks straight down). */
export interface Cam { u: number; v: number; z: number; turn: number; tilt: number }
/** The frame in CSS pixels, and where in it the camera's place stands. */
export interface Frame { w: number; h: number; x: number; y: number }
/** A camera in a frame, its sums done: `d` pixels from its place, `s` pixels to the world's width. */
export interface Eye extends Frame { u: number; v: number; s: number; d: number; sa: number; ca: number; sb: number; cb: number }
/** How a square lies on the map: its south-west corner's u and v, then u and v a metre east, then u and v a metre north. */
export type Lay = [u: number, v: number, uEast: number, vEast: number, uNorth: number, vNorth: number];
/** Heights over some squares: `n` cells a side of `step` metres, the first the north-west one; metres over the sea. `x`, `y`: the
 *  south-west corner, in squares. `H`: with roofs and trees, `G`: the ground. */
export interface Land { n: number; step: number; x: number; y: number; H: Float32Array; G: Float32Array }
/** What is drawn of a square. A point is x, y and the height over the ground in 64ths of a metre, and one number to spare; its way is
 *  three 127ths and what it is: 0 a roof, 1 a wall. A tree is x, y, its height and its crown's reach, in metres. */
export interface Mesh { points: Int16Array; ways: Int8Array; order: Uint32Array; trees: Float32Array; tops: Uint8Array }

export function groundKit() {
  const RAD = Math.PI / 180, SQUARE = 256, PIC = 256;
  /** Half the picture's height as the eye sees it: 16 degrees, as Apple's and Google's maps. */
  const HALF = Math.tan(16 * RAD);
  const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  // ---------------------------------------------------------------- places on the map
  const worldOf = (lat: number, lon: number): [number, number] => {
    const s = Math.sin(clamp(lat, -85, 85) * RAD);
    return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
  };
  const placeOf = (u: number, v: number): [number, number] => [Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) / RAD, (u - 0.5) * 360];
  /** Metres on the ground to a pixel, at a zoom. */
  const metresAt = (v: number, z: number) => (40_075_016.686 / Math.cosh(Math.PI * (1 - 2 * v))) / (PIC * 2 ** z);

  // ---------------------------------------------------------------- the camera
  function eye(cam: Cam, f: Frame): Eye {
    const a = cam.turn * RAD, b = cam.tilt * RAD;
    return { w: f.w, h: f.h, x: f.x, y: f.y, u: cam.u, v: cam.v, s: PIC * 2 ** cam.z, d: f.h / 2 / HALF, sa: Math.sin(a), ca: Math.cos(a), sb: Math.sin(b), cb: Math.cos(b) };
  }
  /** Where a place falls in the frame, `up` pixels over the ground, and how far from the eye that is: behind it at 0 and less. */
  function onScreen(e: Eye, u: number, v: number, up = 0): [number, number, number] {
    const E = (u - e.u) * e.s, S = (v - e.v) * e.s, right = E * e.ca + S * e.sa, ahead = E * e.sa - S * e.ca;
    const far = e.d + ahead * e.sb - up * e.cb, k = e.d / far;
    return [e.x + right * k, e.y - (ahead * e.cb + up * e.sb) * k, far];
  }
  /** The place on the ground under a point of the frame. The leaning is held so that no point of a frame looks over the horizon. */
  function onGround(e: Eye, x: number, y: number): [number, number] {
    const p = (x - e.x) / e.d, w = (e.y - y) / e.d, t = (e.d * e.cb) / Math.max(0.04, e.cb - w * e.sb);
    const right = p * t, ahead = t * (e.sb + w * e.cb) - e.d * e.sb;
    return [e.u + (right * e.ca + ahead * e.sa) / e.s, e.v + (right * e.sa - ahead * e.ca) / e.s];
  }
  /** The camera moved so that a place lies under a point of the frame: what a finger holds stays under it. */
  function held(cam: Cam, f: Frame, x: number, y: number, at: readonly [number, number]): Cam {
    const g = onGround(eye({ u: 0, v: 0, z: cam.z, turn: cam.turn, tilt: cam.tilt }, f), x, y);
    return { u: at[0] - g[0], v: at[1] - g[1], z: cam.z, turn: cam.turn, tilt: cam.tilt };
  }
  /** How far the map may lean: 65 degrees close by, and flat from where a pixel is 3,5 m, as every map. */
  const lean = (metres: number) => 65 * (1 - clamp((metres - 1.1) / 2.4, 0, 1));
  /** The most metres to a pixel at which the squares that are built (squaresFor) still fill the frame. */
  const whole = (f: Pick<Frame, 'w' | 'h'>) => Math.min(1.7, 1000 / Math.max(f.w, f.h));
  /** How high the houses stand, 0 to 1: whole while the squares fill the frame, and gone soon after. */
  const grown = (metres: number, f: Pick<Frame, 'w' | 'h'>) => 1 - clamp((metres / whole(f) - 1) / 0.5, 0, 1);
  /** The drawing's own rule for a square, column first: its metres east and north and its metres up, to the frame. `tall`: how high the
   *  houses stand. */
  function matrix(e: Eye, lay: Lay, tall: number): Float32Array {
    const m = Math.hypot(lay[2], lay[3]) * e.s, K = (2 * e.d) / e.w, L = (2 * e.d) / e.h, M = (2 * e.x) / e.w - 1, N = 1 - (2 * e.y) / e.h;
    const near = e.d / 24, far = Math.max(e.d * 3, (e.d * e.cb * 1.3) / Math.max(0.04, e.cb - (e.y / e.d) * e.sb)), A = (far + near) / (far - near), B = (-2 * far * near) / (far - near);
    // What a step east, north, up, and the corner itself give: to the right, ahead, and up, in pixels.
    const step = (E: number, S: number, up: number, one: number): number[] => {
      const right = E * e.ca + S * e.sa, ahead = E * e.sa - S * e.ca, w = e.d * one + ahead * e.sb - up * e.cb;
      return [K * right + M * w, L * (ahead * e.cb + up * e.sb) + N * w, A * w + B * one, w];
    };
    return new Float32Array([...step(lay[2] * e.s, lay[3] * e.s, 0, 0), ...step(lay[4] * e.s, lay[5] * e.s, 0, 0), ...step(0, 0, m * tall, 0),
      ...step((lay[0] - e.u) * e.s, (lay[1] - e.v) * e.s, 0, 1)]);
  }

  /** The pictures of a layer that the frame wants, [zoom, x, y], the furthest out first: each at the zoom that suits how far from the eye
   *  it lies. `zoomFor`: the zoom a layer is drawn at for the map's zoom, or -1 (map/place-kit.ts tileZoom); `has`: whether it has one. */
  function pictures(e: Eye, z: number, zoomFor: (z: number) => number, has: (z: number, x: number, y: number) => boolean): number[][] {
    const top = zoomFor(z), out: number[][] = [];
    if (top < 0) return out;
    const corners = [[0, 0], [e.w, 0], [e.w, e.h], [0, e.h]].map(([x, y]) => onGround(e, x!, y!)), us = corners.map((c) => c[0]), vs = corners.map((c) => c[1]);
    const box = [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] as const, first = Math.max(0, top - 5), k = 2 ** first;
    const closest = (e.d * e.cb) / Math.max(0.04, e.cb + ((e.h - e.y) / e.d) * e.sb);       // how far off the frame's foot is
    const look = (tz: number, x: number, y: number) => {
      const n = 2 ** tz;
      if ((x + 1) / n < box[0] || x / n > box[2] || (y + 1) / n < box[1] || y / n > box[3]) return;
      let left = 0, right = 0, over = 0, under = 0, near = Infinity;
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        const E = ((x + i) / n - e.u) * e.s, S = ((y + j) / n - e.v) * e.s, r = E * e.ca + S * e.sa, a = E * e.sa - S * e.ca, far = e.d + a * e.sb;
        const X = e.d * r, Y = e.d * a * e.cb;
        if (X < -e.x * far) left++;
        if (X > (e.w - e.x) * far) right++;
        if (Y > e.y * far) over++;
        if (Y < (e.y - e.h) * far) under++;
        near = Math.min(near, far);
      }
      if (left === 4 || right === 4 || over === 4 || under === 4) return;
      const want = zoomFor(z + Math.log2(e.d / Math.max(near, closest)));
      if (tz < want && tz < top + 1) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) look(tz + 1, 2 * x + i, 2 * y + j);
      else if (want >= 0 && out.length < 160 && has(tz, x, y)) out.push([tz, x, y]);
    };
    for (let y = Math.max(0, Math.floor(box[1] * k)); y <= Math.min(k - 1, Math.floor(box[3] * k)); y++) {
      for (let x = Math.max(0, Math.floor(box[0] * k)); x <= Math.min(k - 1, Math.floor(box[2] * k)); x++) look(first, x, y);
    }
    return out.sort((a, b) => a[0]! - b[0]!);
  }

  // ---------------------------------------------------------------- squares
  /** How a square lies on the map. `toWgs`: Belgium's metres to degrees (map/lambert.ts). */
  function layOf(x: number, y: number, toWgs: (x: number, y: number) => [number, number], size = SQUARE): Lay {
    const w = x * SQUARE, s = y * SQUARE, at = (dx: number, dy: number) => { const p = toWgs(w + dx, s + dy); return worldOf(p[0], p[1]); };
    const [a, b, c, d] = [at(0, 0), at(size, 0), at(0, size), at(size, size)], half = 2 * size;
    const east = [(b[0] - a[0] + d[0] - c[0]) / half, (b[1] - a[1] + d[1] - c[1]) / half], north = [(c[0] - a[0] + d[0] - b[0]) / half, (c[1] - a[1] + d[1] - b[1]) / half];
    return [(a[0] + b[0] + c[0] + d[0]) / 4 - (east[0]! + north[0]!) * size / 2, (a[1] + b[1] + c[1] + d[1]) / 4 - (east[1]! + north[1]!) * size / 2, east[0]!, east[1]!, north[0]!, north[1]!];
  }
  /** The squares round a spot (in metres) that reach this far to each side: the first one's x and y, and how many a side, 5 at most. */
  function squaresFor(west: number, south: number, east: number, north: number): [number, number, number] {
    const n = Math.min(5, Math.max(Math.floor(east / SQUARE) - Math.floor(west / SQUARE), Math.floor(north / SQUARE) - Math.floor(south / SQUARE)) + 1);
    const first = (a: number, b: number) => Math.floor((a + b) / 2 / SQUARE - n / 2 + 0.5);
    return [first(west, east), first(south, north), n];
  }
  /** Heights as they come from the site (ground-tiles.ts packed), in whole decimetres from 100 m under the sea; 0: the scan has nothing. */
  function unpacked(b: Uint8Array, n: number): Uint16Array | null {
    const k = n * n, out = new Uint16Array(k);
    if (b.length !== 2 * k) return null;
    for (let i = 0, v = 0; i < k; i++) {
      const z = b[i]! | (b[k + i]! << 8);
      v = (v + ((z >>> 1) ^ -(z & 1))) & 0xffff;
      out[i] = v;
    }
    return out;
  }
  /** The land over `side` by `side` squares from the one at x, y, a cell a metre: every square's heights where they have come, and a flat
   *  one where they have not. */
  function landOf(x: number, y: number, side: number, square: (x: number, y: number) => { surface: Uint16Array | null; ground: Uint16Array | null } | null): Land {
    const n = side * SQUARE, H = new Float32Array(n * n), G = new Float32Array(n * n), low = new Float32Array((side * 64) ** 2).fill(NaN), m = side * 64;
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const g = square(x + i, y + side - 1 - j)?.ground;
        if (g) for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) { const v = g[r * 64 + c]!; if (v) low[(j * 64 + r) * m + i * 64 + c] = v / 10 - 100; }
      }
    }
    // A hole in the ground (water, or a square that has not come) takes the height beside it, so nothing stands on a cliff.
    let some = 0, sum = 0;
    for (let k = 0; k < low.length; k++) if (low[k]! === low[k]!) { some++; sum += low[k]!; }
    const mean = some ? sum / some : 0;
    if (some < low.length) {
      for (let r = 0; r < m; r++) {
        let was = NaN;
        for (let c = 0; c < m; c++) { const k = r * m + c; if (low[k]! === low[k]!) was = low[k]!; else low[k] = was; }
        for (let c = m - 1; c >= 0; c--) { const k = r * m + c; if (low[k]! === low[k]!) was = low[k]!; else low[k] = was; }
      }
      for (let c = 0; c < m; c++) {
        let was = mean;
        for (let r = 0; r < m; r++) { const k = r * m + c; if (low[k]! === low[k]!) { was = low[k]!; break; } }
        for (let r = 0; r < m; r++) { const k = r * m + c; if (low[k]! === low[k]!) was = low[k]!; else low[k] = was; }
      }
    }
    for (let r = 0; r < n; r++) {
      const q = clamp((r + 0.5) / 4 - 0.5, 0, m - 1.001), a = q | 0, f = q - a;
      for (let c = 0; c < n; c++) {
        const p = clamp((c + 0.5) / 4 - 0.5, 0, m - 1.001), b = p | 0, g = p - b, k = a * m + b;
        G[r * n + c] = lerp(lerp(low[k]!, low[k + 1]!, g), lerp(low[k + m]!, low[k + m + 1]!, g), f);
      }
    }
    H.set(G);
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const s = square(x + i, y + side - 1 - j)?.surface;
        if (s) for (let r = 0; r < SQUARE; r++) for (let c = 0; c < SQUARE; c++) { const v = s[r * SQUARE + c]!, k = (j * SQUARE + r) * n + i * SQUARE + c; if (v) H[k] = Math.max(G[k]!, v / 10 - 100); }
      }
    }
    return { n, step: 1, x, y, H, G };
  }
  /** A height of the land at a spot, in metres from its south-west corner. */
  function heightAt(A: Float32Array, n: number, x: number, y: number): number {
    const c = clamp(x - 0.5, 0, n - 1.001), r = clamp(n - y - 0.5, 0, n - 1.001), a = c | 0, b = r | 0, f = c - a, g = r - b, k = b * n + a;
    return lerp(lerp(A[k]!, A[k + 1]!, f), lerp(A[k + n]!, A[k + n + 1]!, f), g);
  }

  // ---------------------------------------------------------------- roofs, walls and trees
  /** A building's rings as points in metres from its square's south-west corner (ground-tiles.ts housesIn). */
  const ringsOf = (house: number[][]): number[][][] => house.map((flat) => {
    const out: number[][] = [];
    for (let i = 0, x = 0, y = 0; i + 1 < flat.length; i += 2) out.push([(x += flat[i]!) / 10, (y += flat[i + 1]!) / 10]);
    return out;
  });
  /** Which cells of a metre have their middle inside, over `w` by `h` of them from x, y: each edge turns the rest of the row over. */
  function filled(rings: number[][][], x: number, y: number, w: number, h: number): Uint8Array {
    const on = new Uint8Array(w * h);
    for (const R of rings) for (let i = 0, k = R.length - 1; i < R.length; k = i++) {
      const p = R[i]!, q = R[k]!, low = Math.min(p[1]!, q[1]!), high = Math.max(p[1]!, q[1]!), slope = (q[0]! - p[0]!) / (q[1]! - p[1]!);
      for (let j = Math.max(0, Math.ceil(low - y - 0.5)); j < h && y + j + 0.5 < high; j++) {
        const c = Math.max(0, Math.ceil(p[0]! + slope * (y + j + 0.5 - p[1]!) - x - 0.5));
        if (c < w) on[j * w + c]! ^= 1;
      }
    }
    for (let j = 0; j < h; j++) for (let i = 1; i < w; i++) on[j * w + i]! ^= on[j * w + i - 1]!;
    return on;
  }
  /** What of a shape lies beyond a line through a spot, on the side that nx, ny points to. */
  function cut(shape: number[][], spot: number[], nx: number, ny: number): number[][] {
    const out: number[][] = [], far = (p: number[]) => (p[0]! - spot[0]!) * nx + (p[1]! - spot[1]!) * ny;
    for (let i = 0; i < shape.length; i++) {
      const p = shape[i]!, q = shape[(i + 1) % shape.length]!, a = far(p), b = far(q);
      if (a >= 0) out.push(p);
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([lerp(p[0]!, q[0]!, t), lerp(p[1]!, q[1]!, t)]); }
    }
    return out;
  }
  const areaOf = (R: number[][]): number => { let a = 0; for (let i = 0; i < R.length; i++) { const p = R[i]!, q = R[(i + 1) % R.length]!; a += p[0]! * q[1]! - q[0]! * p[1]!; } return a / 2; };
  /** A side of a building's outline: where it runs, which way is into the building, and which rows it passes. */
  interface Side { p: number[]; d: number[]; nx: number; ny: number; low: number; high: number }
  const sidesOf = (rings: number[][][]): Side[] => rings.flatMap((R, yard) => {
    const turn = areaOf(R) > 0 === (yard === 0) ? 1 : -1;
    return R.flatMap((p, k) => {
      const q = R[(k + 1) % R.length]!, d = [q[0]! - p[0]!, q[1]! - p[1]!], len = Math.hypot(d[0]!, d[1]!);
      return len < 0.02 ? [] : [{ p, d, nx: (-d[1]! / len) * turn, ny: (d[0]! / len) * turn, low: Math.min(p[1]!, q[1]!), high: Math.max(p[1]!, q[1]!) }];
    });
  });
  /** What of the square of `step` metres at x, y a building covers, in parts without a dent: drawn in triangles from one corner, a part
   *  with a dent would cover the dent too. `sides`: those that pass its row. */
  function covered(sides: Side[], x: number, y: number, step: number): number[][][] {
    const square = [[x, y], [x + step, y], [x + step, y + step], [x, y + step]], here: { s: Side; mid: number[]; long: number }[] = [];
    for (const s of sides) {
      let a = 0, b = 1;
      for (const i of [0, 1]) {
        const low = i ? y : x, p = s.p[i]!, d = s.d[i]!;
        if (Math.abs(d) < 1e-6) { if (p <= low || p >= low + step) b = -1; continue; }
        const e = (low - p) / d, f = (low + step - p) / d;
        a = Math.max(a, Math.min(e, f));
        b = Math.min(b, Math.max(e, f));
      }
      const long = (b - a) * Math.hypot(s.d[0]!, s.d[1]!);
      if (long > 0.005) here.push({ s, mid: [s.p[0]! + (s.d[0]! * (a + b)) / 2, s.p[1]! + (s.d[1]! * (a + b)) / 2], long });
    }
    const half = step / 2;
    if (!here.length) return sides.reduce((is, s) => ((s.p[1]! > y + half) !== (s.p[1]! + s.d[1]! > y + half) && x + half < s.p[0]! + (s.d[0]! * (y + half - s.p[1]!)) / s.d[1]! ? !is : is), false) ? [square] : [];
    if (here.length > 2 && step > 0.6) return [0, 1, 2, 3].flatMap((k) => covered(sides, x + (k & 1) * half, y + (k >> 1) * half, half));
    const [A, B] = here.sort((a, b) => b.long - a.long), of = (shape: number[][], s: Side, way = 1) => cut(shape, s.p, s.nx * way, s.ny * way), one = of(square, A!.s);
    if (!B) return [one];
    // Two sides: at a corner of the building it is what lies within both, at a dent what lies within either.
    return (A!.mid[0]! - B.s.p[0]!) * B.s.nx + (A!.mid[1]! - B.s.p[1]!) * B.s.ny > 0 ? [of(one, B.s)] : [one, of(of(square, A!.s, -1), B.s)];
  }

  /** A building's roof over the ground, a cell a metre: measured, without its chimneys and the trees that hang over it, and filled out to
   *  its walls. Null where the scan saw no building: it is newer. */
  function roofOf(rings: number[][][], ox: number, oy: number, land: Land): { x: number; y: number; w: number; h: number; z: Float32Array } | null {
    const xs = rings[0]!.map((p) => p[0]!), ys = rings[0]!.map((p) => p[1]!), x = Math.floor(Math.min(...xs)) - 1, y = Math.floor(Math.min(...ys)) - 1;
    const w = Math.ceil(Math.max(...xs)) - x + 2, h = Math.ceil(Math.max(...ys)) - y + 2, n = land.n, z = new Float32Array(w * h), on = new Uint8Array(w * h), its = filled(rings, x, y, w, h);
    let of = 0, up = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!its[j * w + i]) continue;
      const c = ox + x + i, r = n - 1 - (oy + y + j);
      of++;
      if (c < 0 || r < 0 || c >= n || r >= n) continue;
      const over = land.H[r * n + c]! - land.G[r * n + c]!;
      if (over > 1.8) { z[j * w + i] = over; on[j * w + i] = 1; up++; }
    }
    if (up < 3 || up < of * 0.3) return null;
    // The cells along its walls may hold the street or the neighbour: they are filled in from those further in, where there are enough.
    const inner = on.slice();
    let left = 0;
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const k = j * w + i;
      if (on[k] && !(on[k - 1] && on[k + 1] && on[k - w] && on[k + w])) inner[k] = 0;
      else if (on[k]) left++;
    }
    if (left > 5) on.set(inner);
    const was = z.slice(), near = new Float32Array(25);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      if (!on[j * w + i]) continue;
      let m = 0;
      for (let b = Math.max(0, j - 2), b1 = Math.min(h - 1, j + 2); b <= b1; b++) for (let a = Math.max(0, i - 2), a1 = Math.min(w - 1, i + 2); a <= a1; a++) {
        if (!on[b * w + a]) continue;
        const v = was[b * w + a]!;
        let k = m++;
        while (k > 0 && near[k - 1]! > v) { near[k] = near[k - 1]!; k--; }
        near[k] = v;
      }
      z[j * w + i] = near[m >> 1]!;                                   // the middle one of the 5 by 5 round it
    }
    for (let round = 0; round < 5; round++) {
      const next = on.slice();
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (on[k]) continue;
        let s = 0, m = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) if (on[b * w + a]) { s += z[b * w + a]!; m++; }
        if (m) { z[k] = s / m; next[k] = 1; }
      }
      on.set(next);
    }
    const smooth = new Float32Array(w * h);
    let all = 0, many = 0;
    for (let k = 0; k < z.length; k++) if (on[k]) { all += z[k]!; many++; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0, m = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(h - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(w - 1, i + 1); a++) {
        if (!on[b * w + a]) continue;
        const q = a === i && b === j ? 3 : 1;
        s += z[b * w + a]! * q;
        m += q;
      }
      smooth[j * w + i] = m ? s / m : all / many;
    }
    return { x, y, w, h, z: smooth };
  }

  /** A roof's height at a spot: between its cells. */
  function overRoof(roof: NonNullable<ReturnType<typeof roofOf>>, px: number, py: number): number {
    const a = clamp(px - roof.x - 0.5, 0, roof.w - 1.001), b = clamp(py - roof.y - 0.5, 0, roof.h - 1.001), c = a | 0, r = b | 0, f = a - c, k = r * roof.w + c;
    return lerp(lerp(roof.z[k]!, roof.z[k + 1]!, f), lerp(roof.z[k + roof.w]!, roof.z[k + roof.w + 1]!, f), b - r);
  }
  /** The edge of a building's roof, all round: points along its outline (metres from the land's south-west corner) and how high the roof
   *  stands there, as the walls under it end (meshOf). Nothing where the scan saw no building. */
  function rimOf(outline: number[][], land: Land): number[][] | null {
    const roof = roofOf([outline], 0, 0, land);
    return roof && outline.flatMap((p, k) => {
      const q = outline[(k + 1) % outline.length]!, m = Math.max(1, Math.ceil(Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!) / 1.5));
      return Array.from({ length: m }, (_, s) => { const x = lerp(p[0]!, q[0]!, s / m), y = lerp(p[1]!, q[1]!, s / m); return [x, y, overRoof(roof, x, y)]; });
    });
  }

  /** The buildings and the trees of the square at x, y. The land must hold it; a building that reaches into the next square is whole where
   *  that one is there too. `coarse`: with roofs and walls as they need be from further off, a third of the points. */
  function meshOf(houses: number[][][], x: number, y: number, land: Land, coarse = false): Mesh {
    const ox = (x - land.x) * SQUARE, oy = (y - land.y) * SQUARE, n = land.n, P: number[] = [], W: number[] = [], O: number[] = [], tops = new Uint8Array(64 * 64), built = new Uint8Array(SQUARE * SQUARE);
    const point = (px: number, py: number, pz: number, a: number, b: number, c: number, kind: number): number => {
      P.push(Math.round(px * 64), Math.round(py * 64), Math.round(clamp(pz, -4, 500) * 64), 0);
      W.push(Math.round(a * 127), Math.round(b * 127), Math.round(c * 127), kind);
      return P.length / 4 - 1;
    };
    const shapes = houses.map(ringsOf).filter((r) => r[0] && r[0].length > 2 && Math.abs(areaOf(r[0])) > 3), roofs = shapes.map((r) => roofOf(r, ox, oy, land));
    // A building the scan has not seen stands as high as the middle one here.
    const known = roofs.flatMap((r) => (r ? [r.z[(r.h >> 1) * r.w + (r.w >> 1)]!] : [])).sort((a, b) => a - b), guess = clamp(known[known.length >> 1] ?? 7, 4, 14);
    shapes.forEach((rings, i) => {
      const roof = roofs[i]!, outer = rings[0]!;
      const at = (px: number, py: number): number => (roof ? overRoof(roof, px, py) : guess);
      const [x0, x1] = [Math.min(...outer.map((p) => p[0]!)), Math.max(...outer.map((p) => p[0]!))], [y0, y1] = [Math.min(...outer.map((p) => p[1]!)), Math.max(...outer.map((p) => p[1]!))];
      // The roof: its outline cut into squares of a metre, or two on a large one and from further off, each corner at the height measured
      // there. A corner is one point, however many squares meet in it.
      const step = !roof ? 8 : coarse || (x1 - x0) * (y1 - y0) > 500 ? 2 : 1, made = new Map<number, number>();
      const over = (px: number, py: number): number => {
        const key = (Math.round(py * 64) + 131072) * 4194304 + Math.round(px * 64) + 131072, was = made.get(key);
        if (was !== undefined) return was;
        const a = -(at(px + 1.5, py) - at(px - 1.5, py)) / 3, b = -(at(px, py + 1.5) - at(px, py - 1.5)) / 3, len = Math.hypot(a, b, 1), k = point(px, py, at(px, py), a / len, b / len, 1 / len, 0);
        made.set(key, k);
        return k;
      };
      const sides = sidesOf(rings);
      for (let j = Math.floor(y0 / step) * step; j < y1; j += step) {
        const row = sides.filter((s) => s.low < j + step && s.high > j);
        for (let c = Math.floor(x0 / step) * step; c < x1; c += step) for (const part of covered(row, c, j, step)) {
          if (part.length < 3 || Math.abs(areaOf(part)) < 0.01) continue;
          const V = part.map((p) => over(p[0]!, p[1]!));
          for (let k = 1; k < V.length - 1; k++) if (V[k] !== V[k + 1] && V[0] !== V[k] && V[0] !== V[k + 1]) O.push(V[0]!, V[k]!, V[k + 1]!);
        }
      }
      // The walls: from the ground up to the roof's edge, with a new corner only where the edge leaves the straight line.
      rings.forEach((R, hole) => {
        const out = areaOf(R) > 0 === (hole === 0) ? 1 : -1;
        R.forEach((p, k) => {
          const q = R[(k + 1) % R.length]!, dx = q[0]! - p[0]!, dy = q[1]! - p[1]!, len = Math.hypot(dx, dy);
          if (len < 0.05) return;
          const a = (dy / len) * out, b = (-dx / len) * out, m = roof ? Math.max(1, Math.ceil(len / 1.5)) : 1, high = Array.from({ length: m + 1 }, (_, s) => at(p[0]! + (dx * s) / m, p[1]! + (dy * s) / m));
          const straight = (from: number, to: number) => { for (let s = from + 1; s < to; s++) if (Math.abs(high[s]! - lerp(high[from]!, high[to]!, (s - from) / (to - from))) > (coarse ? 0.6 : 0.25)) return false; return true; };
          const pair = (s: number): [number, number] => {
            const px = p[0]! + (dx * s) / m, py = p[1]! + (dy * s) / m;
            return [point(px, py, 0, a, b, 0, 1), point(px, py, high[s]!, a, b, 0, 1)];
          };
          for (let from = 0, was = pair(0); from < m;) {
            let to = from + 1;
            while (to < m && straight(from, to + 1)) to++;
            const now = pair(to);
            O.push(was[0], now[0], now[1], was[0], now[1], was[1]);
            from = to;
            was = now;
          }
        });
      });
      const [c0, r0] = [Math.floor(x0), Math.floor(y0)], w = Math.ceil(x1) - c0, h = Math.ceil(y1) - r0, its = filled(rings, c0, r0, w, h);
      for (let r = Math.max(0, r0); r < Math.min(SQUARE, r0 + h); r++) for (let c = Math.max(0, c0); c < Math.min(SQUARE, c0 + w); c++) {
        if (!its[(r - r0) * w + c - c0]) continue;
        built[r * SQUARE + c] = 1;
        const k = (r >> 2) * 64 + (c >> 2);
        tops[k] = Math.max(tops[k]!, Math.min(255, at(c + 0.5, r + 0.5) * 2));
      }
    });
    return { points: new Int16Array(P), ways: new Int8Array(W), order: new Uint32Array(O), trees: treesOf(built, ox, oy, land), tops };
  }

  /** The trees of a square: every top of what stands over 3 m and is no building, the tallest first, none in another's crown. */
  function treesOf(built: Uint8Array, ox: number, oy: number, land: Land): Float32Array {
    const m = SQUARE / 2, A = new Float32Array(m * m), n = land.n, found: number[][] = [], out: number[] = [];
    for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) {
      let high = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const X = 2 * c + i, Y = 2 * r + j;
        // A wall's own cells, and those beside it, are no tree.
        if (built[Y * SQUARE + X] || built[Y * SQUARE + Math.min(SQUARE - 1, X + 1)] || built[Y * SQUARE + Math.max(0, X - 1)] || built[Math.min(SQUARE - 1, Y + 1) * SQUARE + X] || built[Math.max(0, Y - 1) * SQUARE + X]) continue;
        const k = (n - 1 - oy - Y) * n + ox + X;
        high = Math.max(high, land.H[k]! - land.G[k]!);
      }
      A[r * m + c] = high > 3 && high < 45 ? high : 0;
    }
    for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) {
      const v = A[r * m + c]!;
      if (!v) continue;
      let top = true, near = 0;
      for (let j = -1; j <= 1 && top; j++) for (let i = -1; i <= 1; i++) {
        const q = r + j < 0 || c + i < 0 || r + j >= m || c + i >= m ? 0 : A[(r + j) * m + c + i]!;
        if (q > 0) near++;
        if (q > v || (q === v && (j < 0 || (j === 0 && i < 0)))) { top = false; break; }
      }
      if (top && near > 2) found.push([v, 2 * c + 1, 2 * r + 1]);       // one cell alone is a mast, a lamp or a passing lorry
    }
    found.sort((a, b) => b[0]! - a[0]!);
    const busy = new Uint8Array(64 * 64);                                 // cells of 4 m that a crown covers
    for (const [v, px, py] of found) {
      const reach = clamp(0.24 * v! + 0.7, 1.6, 4.8), c = px! >> 2, r = py! >> 2;
      if (busy[r * 64 + c] || out.length >= 4 * 600) continue;
      out.push(px!, py!, v!, reach);
      if (reach > 2.4) busy[r * 64 + c] = 1;
      if (reach > 3.6) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (c + i >= 0 && r + j >= 0 && c + i < 64 && r + j < 64 && (Math.abs(px! - (c + i) * 4 - 2) < 3.6 && Math.abs(py! - (r + j) * 4 - 2) < 3.6)) busy[(r + j) * 64 + c + i] = 1;
    }
    return new Float32Array(out);
  }

  // ---------------------------------------------------------------- the shade
  /** The land in cells of `step` metres, each as high as the highest of its own: fewer to go over when many squares are in the frame. */
  function coarser(land: Land, step: number): Land {
    if (step === 1) return land;
    const n = land.n / step, H = new Float32Array(n * n), G = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      let high = -1e9;
      for (let j = 0; j < step; j++) for (let i = 0; i < step; i++) high = Math.max(high, land.H[(r * step + j) * land.n + c * step + i]!);
      H[r * n + c] = high;
      G[r * n + c] = land.G[(r * step + (step >> 1)) * land.n + c * step + (step >> 1)]!;
    }
    return { n, step, x: land.x, y: land.y, H, G };
  }
  /** Numbers of 16 bits as a drawing reads them (half floats), for every sixteenth from -64 to 448. */
  const halves = (() => {
    const out = new Uint16Array(8192), f = new Float32Array(1), b = new Uint32Array(f.buffer);
    for (let i = 0; i < out.length; i++) {
      f[0] = i / 16 - 64;
      const v = b[0]!, e = ((v >>> 23) & 255) - 112;
      out[i] = f[0] === 0 || e <= 0 ? 0 : ((v >>> 16) & 0x8000) | (e << 10) | ((v >>> 13) & 1023);
    }
    return out;
  })();
  /** For every cell, how high over its ground one must stand to be in the sun, in `out` as half floats; less than nothing where the ground
   *  itself is lit. One pass away from the sun: a cell lies in the shade of the one before it, as high as that one or its own shade
   *  stands, less what the sun's height takes off on the way. `az`: degrees clockwise from the land's own north. */
  function shade(land: Land, az: number, alt: number, out: Uint16Array, S: Float32Array): Uint16Array {
    const { n, step, H, G } = land, dx = Math.sin(az * RAD), dy = -Math.cos(az * RAD), rows = Math.abs(dy) >= Math.abs(dx);
    const k = 1 / Math.max(Math.abs(dx), Math.abs(dy)), drop = k * step * Math.tan(Math.max(alt, 0.3) * RAD), off = (rows ? dx : dy) * k, ahead = (rows ? dy : dx) > 0;
    const q = Math.floor(off), f = off - q, one = rows ? 1 : n, line = rows ? n : 1, NONE = -500;
    for (let i = 0; i < n; i++) {
      const a = ahead ? n - 1 - i : i, b = ahead ? a + 1 : a - 1, edge = b < 0 || b >= n;
      for (let j = 0; j < n; j++) {
        const p = a * line + j * one;
        let s = NONE;
        if (!edge) {
          const j0 = j + q, p0 = b * line + j0 * one, p1 = p0 + one;
          const v0 = j0 < 0 || j0 >= n ? NONE : H[p0]! > S[p0]! ? H[p0]! : S[p0]!, v1 = j0 + 1 < 0 || j0 + 1 >= n ? NONE : H[p1]! > S[p1]! ? H[p1]! : S[p1]!;
          s = v0 + (v1 - v0) * f - drop;
        }
        S[p] = s;
        const v = ((s - G[p]!) * 16 + 1024.5) | 0;
        out[p] = halves[v < 0 ? 0 : v > 8191 ? 8191 : v]!;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- how loud a colour is
  /** The two regions draw one noise in two sets of colours, and yellow or orange is another loudness in the one than in the other. Each as
   *  its legend has it (the Flemish map of 2021, Brussels' of 2016), with how loud: 1 for 55 to 60 dB, up to 5 for 75 and more, 0 for
   *  what is quieter. */
  const LOUD = [[255, 241, 115, 1], [255, 191, 0, 2], [255, 120, 0, 3], [229, 0, 0, 4], [168, 0, 0, 5],
    [146, 204, 102, 0], [229, 255, 81, 0], [242, 222, 0, 0], [237, 161, 55, 1], [221, 62, 54, 2], [78, 124, 181, 3], [173, 101, 155, 4], [125, 125, 125, 5]];
  /** How loud a colour of those maps says it is; where a line of the map mixes two of them, the nearest. */
  function loudness(r: number, g: number, b: number): number {
    let by = 1e9, out = 0;
    for (const [x, y, z, l] of LOUD as Array<[number, number, number, number]>) {
      const d = (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2;
      if (d < by) { by = d; out = l; }
    }
    return out;
  }

  return { SQUARE, clamp, lerp, worldOf, placeOf, metresAt, eye, onScreen, onGround, held, lean, whole, grown, matrix, pictures, layOf, squaresFor, unpacked, landOf, heightAt, ringsOf, rimOf, meshOf, coarser, shade, loudness };
}
export type GroundKit = ReturnType<typeof groundKit>;
