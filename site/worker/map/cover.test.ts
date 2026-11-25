// Where Flanders' photos and the GRB show something (map/cover.ts), made again from the site's
// postcode areas and compared: the grid changes only with the shapes. And what it says of places
// whose region is known.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCover, regionOf } from './cover-build.ts';
import { COVERS } from './cover.ts';
import { placeKit } from './place-kit.ts';
import { LAYERS, servable, specOf } from '../tiles.ts';

const TOPO = JSON.parse(readFileSync(new URL('../../postcodes/belgium-postcodes.topo.json', import.meta.url), 'utf8'));

test('the grid is the one the postcode areas make: Flanders and Brussels for the photos, Flanders for the GRB', () => {
  const box = LAYERS.aerial!.box;
  assert.deepEqual(LAYERS['plan-grey']!.box, box, 'one box for both, from their capabilities');
  // When the shapes change, the grid is what this makes: the message holds it, to put in map/cover.ts as it is.
  const fb = buildCover(TOPO, (r) => r !== 'w', 13, box, 400), f = buildCover(TOPO, (r) => r === 'f', 13, box, 400);
  assert.deepEqual(fb, COVERS.fb, `map/cover.ts fb is not what the postcodes make: ${JSON.stringify(fb)}`);
  assert.deepEqual(f, COVERS.f, `map/cover.ts f is not what the postcodes make: ${JSON.stringify(f)}`);
  for (const c of Object.values(COVERS)) assert.equal(c.cells.length, c.w * c.h);
  assert.deepEqual([regionOf('1000'), regionOf('1299'), regionOf('1300'), regionOf('1499'), regionOf('1500'), regionOf('3000'), regionOf('3999'), regionOf('4000'), regionOf('7999'), regionOf('8000'), regionOf('9999')],
    ['b', 'b', 'w', 'w', 'f', 'f', 'f', 'w', 'w', 'f', 'f']);
});

test('what the grid says of known places, and the relay with it', () => {
  const kit = placeKit(COVERS);
  const at = (layer: string, lat: number, lon: number, z = 17) => {
    const k = 2 ** z, s = Math.sin((lat * Math.PI) / 180);
    const x = Math.floor(((lon + 180) / 360) * k), y = Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * k);
    return { shows: kit.shows(specOf(layer)!, z, x, y), served: servable(layer, z, x, y) };
  };
  // Mechelen: the photos and the GRB over all of it.
  assert.deepEqual(at('aerial', 51.0281, 4.4803), { shows: 2, served: true });
  assert.deepEqual(at('plan-grey', 51.0281, 4.4803), { shows: 2, served: true });
  // The Grand-Place: the photos, and no GRB, whose tiles are clear in Brussels: not asked for.
  assert.deepEqual(at('aerial', 50.84675, 4.35246), { shows: 2, served: true });
  assert.deepEqual(at('plan-grey', 50.84675, 4.35246), { shows: 0, served: false });
  // Wavre, in Wallonia, inside the box their capabilities give: neither (their tiles there are clear).
  assert.deepEqual(at('aerial', 50.717, 4.608), { shows: 0, served: false });
  assert.deepEqual(at('plan-grey', 50.717, 4.608), { shows: 0, served: false });
  // Overijse, Flemish, near Wallonia: both, as near the edge as the grid tells.
  assert.ok(at('aerial', 50.774, 4.538).shows > 0);
  // The layers without a grid show everywhere they are served.
  assert.equal(kit.shows(specOf('cloudless')!, 14, 8400, 5490), 2);
});
