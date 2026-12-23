// Belgian Lambert 72 metres (EPSG:31370) and degrees (WGS 84), both ways: house/sun/lambert.py in TypeScript, held to the same
// points by lambert.test.ts. The heights and the buildings of the sun map come in these metres (ground-tiles.ts), and the map is in
// degrees. lambertKit() is sent to the phone as its own source, as map/place-kit.ts is, so it may use nothing from outside itself.

export function lambertKit() {
  const RAD = Math.PI / 180, INTL = [6378388, 1 / 297] as const, WGS = [6378137, 1 / 298.257223563] as const;   // Lambert 72 stands on Hayford's ellipsoid
  const SHIFT = [-106.8686, 52.2978, -103.7239] as const, SCALE = 1 - 1.2747e-6;                                  // metres
  const [RX, RY, RZ] = [0.3366, -0.457, 1.8422].map((s) => (s / 3600) * RAD) as [number, number, number];
  const LON0 = 4.367486666666666 * RAD, X0 = 150000.013, Y0 = 5400088.438, E2 = INTL[1] * (2 - INTL[1]), E = Math.sqrt(E2);
  const m = (lat: number) => Math.cos(lat) / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  const t = (lat: number) => { const s = E * Math.sin(lat); return Math.tan(Math.PI / 4 - lat / 2) / ((1 - s) / (1 + s)) ** (E / 2); };
  const P1 = 49.8333339 * RAD, P2 = 51.16666723333333 * RAD;
  const N = (Math.log(m(P1)) - Math.log(m(P2))) / (Math.log(t(P1)) - Math.log(t(P2))), AF = (INTL[0] * m(P1)) / (N * t(P1) ** N);
  const space = (lat: number, lon: number, [a, f]: readonly [number, number]): number[] => {
    const e2 = f * (2 - f), n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    return [n * Math.cos(lat) * Math.cos(lon), n * Math.cos(lat) * Math.sin(lon), n * (1 - e2) * Math.sin(lat)];
  };
  const down = (p: number[], [a, f]: readonly [number, number]): [number, number] => {
    const e2 = f * (2 - f), r = Math.hypot(p[0]!, p[1]!);
    let lat = Math.atan2(p[2]!, r * (1 - e2));
    for (let i = 0; i < 6; i++) lat = Math.atan2(p[2]! + (e2 * a * Math.sin(lat)) / Math.sqrt(1 - e2 * Math.sin(lat) ** 2), r);
    return [lat, Math.atan2(p[1]!, p[0]!)];
  };
  /** Metres to [latitude, longitude] in degrees. */
  function toWgs(x: number, y: number): [number, number] {
    const dx = x - X0, dy = Y0 - y, q = (Math.hypot(dx, dy) / AF) ** (1 / N);
    let lat = Math.PI / 2 - 2 * Math.atan(q);
    for (let i = 0; i < 8; i++) { const s = E * Math.sin(lat); lat = Math.PI / 2 - 2 * Math.atan(q * ((1 - s) / (1 + s)) ** (E / 2)); }
    const p = space(lat, LON0 + Math.atan2(dx, dy) / N, INTL) as [number, number, number];
    const [la, lo] = down([SHIFT[0] + SCALE * (p[0] - RZ * p[1] + RY * p[2]), SHIFT[1] + SCALE * (RZ * p[0] + p[1] - RX * p[2]), SHIFT[2] + SCALE * (-RY * p[0] + RX * p[1] + p[2])], WGS);
    return [la / RAD, lo / RAD];
  }
  /** Degrees to [x, y] in metres. */
  function toLambert(lat: number, lon: number): [number, number] {
    const p = space(lat * RAD, lon * RAD, WGS).map((v, i) => (v - SHIFT[i]!) / SCALE) as [number, number, number];
    const [la, lo] = down([p[0] + RZ * p[1] - RY * p[2], -RZ * p[0] + p[1] + RX * p[2], RY * p[0] - RX * p[1] + p[2]], INTL);
    const r = AF * t(la) ** N, turn = N * (lo - LON0);
    return [X0 + r * Math.sin(turn), Y0 - r * Math.cos(turn)];
  }
  /** How far the grid's north stands clockwise of true north at a longitude, in degrees: under 1.4 in Belgium. */
  const gridTurn = (lon: number) => N * (lon - LON0 / RAD);
  return { toWgs, toLambert, gridTurn };
}
export type Lambert = ReturnType<typeof lambertKit>;
