// The grid's metres and degrees agree with PROJ all over the country, as house/sun/lambert.py does (tests/test_sun_sums.py, the same points).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lambertKit } from './lambert.ts';

const L = lambertKit();
const PROJ: Array<[[number, number], [number, number]]> = [[[25000, 200000], [51.09659361, 2.58418113]], [[250000, 150000], [50.65204711, 5.78291309]],
  [[152000, 212000], [51.21794543, 4.39738248]], [[200000, 250000], [51.55729769, 5.08963924]], [[120000, 160000], [50.7497454, 3.94364521]], [[240000, 200000], [51.10307807, 5.65376857]]];
const metres = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * 111_200, (a[1] - b[1]) * 111_200 * Math.cos((a[0] * Math.PI) / 180));

test('degrees and metres are PROJ’s to 30 cm, and there and back is the same place', () => {
  for (const [xy, there] of PROJ) {
    assert.ok(metres(L.toWgs(...xy), there) < 0.3, `${xy}`);
    const back = L.toLambert(...there);
    assert.ok(Math.hypot(back[0] - xy[0], back[1] - xy[1]) < 0.3, `${there}`);
    const again = L.toLambert(...L.toWgs(...xy));
    assert.ok(Math.hypot(again[0] - xy[0], again[1] - xy[1]) < 0.01, `${xy} and back`);
  }
});

test('the grid’s north is true north on its own meridian, and leans east of it', () => {
  assert.ok(Math.abs(L.gridTurn(4.367487)) < 0.001);
  const [a, b] = [L.toLambert(51, 5), L.toLambert(51.02, 5)];
  assert.ok(Math.abs((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + L.gridTurn(5)) < 0.01);
});

test('the phone runs the same code: it needs nothing from outside itself', () => {
  const sent = new Function(`var __name=function(f){return f};return (${String(lambertKit)})()`)() as typeof L;
  assert.deepEqual(sent.toWgs(157696, 190720), L.toWgs(157696, 190720));
});
