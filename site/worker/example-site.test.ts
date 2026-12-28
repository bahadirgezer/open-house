// Look draws the map and the roofs itself from two sources. None of the site's tile services is asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeUp, serverOf } from '../../bench/example-site.mjs';
import { roomsHome } from './pages/home-fixture.ts';
import { session } from './lib/testdb.ts';
import { MAP_SUN } from './map/sun-tab.ts';
import { LAYERS } from './tiles.ts';

const CREDITED = /Paradigm|Champs-Libres|EOX|Copernicus|Departement Omgeving|Bruxelles Environnement|VMM/;

test('the example credits the map and the scan, and leaves out services it does not use', async () => {
  const m = await roomsHome(), cookie = await session(m.env), server = serverOf(m.env, cookie);
  m.raw.exec(`UPDATE properties SET lat = 51.026, lon = 4.486`);
  const get = (url: string) => new Promise<string>((done, fail) => {
    server.emit('request', { url, method: 'GET', headers: { host: 'localhost' }, socket: { localPort: 80 } }, {
      writeHead(status: number) {
        if (status !== 200) fail(new Error(`${url}: ${status}`));
        return { end: done };
      },
    });
  });
  const pages = ['/p/p_a', '/p/p_a/rooms', '/p/p_a/map', '/all', '/all/map', '/all/map?sun=now', '/all?p=p_a'], scripts = new Set<string>(), credited: string[] = [];
  const look = async (path: string) => {
    const example = await get(path);
    assert.equal(CREDITED.exec(example)?.[0], undefined, path);
    if (path === '/all/map') assert.ok(example.includes('target="_blank">© OpenStreetMap contributors</a>'));
    const own = await m.html(path);
    if (CREDITED.test(own) || own.includes('Digitaal Vlaanderen')) credited.push(path.replace(/-[a-z0-9]+\.js$/, ''));
    return own;
  };
  for (const path of pages) for (const [script] of (await look(path)).matchAll(/\/[a-z-]+-[a-z0-9]{10,}\.js/g)) scripts.add(script);
  for (const script of scripts) await look(script);
  for (const path of ['/p/p_a', '/p/p_a/map', '/all/map', '/map-sun', '/rooms']) assert.ok(credited.includes(path), `the site itself credits them on ${path}: ${credited.join(' ')}`);
});

test('the example credits the map on every layer and the scan from the air', () => {
  for (const [name, l] of Object.entries(LAYERS)) {
    const words = madeUp(l.credit);
    assert.doesNotMatch(words, CREDITED, name);
    if (l.overlay) assert.match(words, /unavailable/, name);
    else assert.match(words, /© OpenStreetMap contributors/, name);
    if (['aerial', 'cloudless'].includes(name)) assert.match(words, /Drawn from the map .*Digitaal Vlaanderen/, name);
  }
  const script = madeUp(MAP_SUN.text);
  assert.match(script, /if\(v\.tall>0&&!out\.some/);
  assert.doesNotMatch(script, /Paradigm|Grootschalig Referentie/);
  assert.equal(madeUp('flood, Bron: VMM'), 'flood unavailable');
  assert.match(madeUp('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'), /OpenStreetMap/);
});
