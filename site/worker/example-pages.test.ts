// Ask the local example's request handler directly. No port, browser or external services.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleOf, twoSites } from '../../bench/example-answer.mjs';
import { fill, HUNT, results, rows, searches } from '../../bench/example-load.mjs';
import { serverOf } from '../../bench/example-site.mjs';
import { picture, square } from '../../bench/example-streets.mjs';
import { near } from '../../bench/example-town.mjs';
import made from '../../examples/look/streets.json' with { type: 'json' };
import { groundKit } from './map/ground-kit.ts';
import { catchWords, garageWords } from './lib/draw.ts';
import { ALL, readFilters } from './lib/filters.ts';
import { listHomes } from './store.ts';
import { ANYWHERE, session } from './lib/testdb.ts';

const its = rows(), hunts = searches(), { ids } = exampleOf(its);
twoSites(its.listings);
const env = await fill(its, results(), undefined, hunts);
const server = serverOf(env, await session(env), its);
const page = (url: string) => new Promise<string>((resolve, reject) => {
  const request = { url: url.split('#')[0], method: 'GET', headers: { host: 'localhost' }, socket: { localPort: 80 } };
  server.emit('request', request, {
    writeHead(status: number) {
      if (status !== 200) reject(new Error(`${url} answered ${status}`));
      return { end: resolve };
    },
  });
});
const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&'));
const words = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&nbsp;', ' ').replace(/\s+/g, ' ');
const flat = `/p/${ids['14-bright-flat']}`, house = `/p/${ids['10-too-far']}`;

test('Today and About start with the bright flat and the house the two couples disagree on', async () => {
  for (const path of ['/', '/example']) {
    const html = await page(path);
    const [, card, comparison] = /(?:<\/header>|About this example<\/h1>)<div class="eg-start">(<aside[^]*?<\/aside>)\s*(<p class="eg-say">[^]*?<\/p>)/.exec(html)!;
    assert.match(words(card!), /flat “bright”\. The living room faces north-east and gets no sun in December/);
    assert.match(words(card!), /€ 19\.000 parking space was optional.*became compulsory.*€ 342\.000 to € 361\.000/);
    assert.deepEqual(links(card!), [`${flat}/rooms?room=r1`, `${flat}/trail`, '/example#homes']);
    assert.match(words(card!), /How it was worked out/);
    assert.match(words(comparison!), /Lena and Tom rule out the house 4,7 km from the station, but Nele and Wout put it first\./);
    assert.deepEqual(links(comparison!), [house]);
    const [room, , about] = await Promise.all(links(card! + comparison!).map(page));
    assert.match(room!, /data-jump="r1"[^>]*aria-current="true">Living room/);
    const homes = /id="homes">[^]*?<ul>([^]*?)<\/ul>/.exec(about!)![1]!;
    assert.equal(homes.match(/<li>/g)?.length, 15);
  }
});

test('the switcher, rail and home name the buyers even when another hunt is showing', async () => {
  for (const query of ['', ...hunts.map(({ hunt }: { hunt: { id: string } }) => `?c=${hunt.id}`)]) {
    const home = await page(flat + query), chooser = await page(`/switch?back=${encodeURIComponent(flat)}${query.replace('?', '&')}`);
    const rows = [...(home + chooser).matchAll(/<ul class="group hunts"[^]*?<\/ul>/g)];
    assert.equal(rows.length, 3);
    for (const [list] of rows) {
      assert.doesNotMatch(list, /yours|Just you|For you|You help|and you/i);
      const text = words(list.replaceAll('<small>', ' ')).replace(', Showing now.', '');
      assert.match(text, /Lena and Tom A couple with a baby coming\./);
      assert.match(text, /Robin One person who takes the train\./);
      assert.match(text, /Nele and Wout Two children and a car\./);
    }
    assert.doesNotMatch(home + chooser, /Yours|Just you|You help|Your house hunts/);
    assert.match(home, /<span class="nm">Lena and Tom</);
    assert.match(home, /<p class="crew">(?:A couple with a baby coming|One person who takes the train|Two children and a car)\.<\/p>/);
  }
});

test('About keeps the chosen household on the way to the room, the trail, the list and the house', async () => {
  for (const { hunt } of hunts) {
    const html = await page(`/example?c=${hunt.id}`), start = /<div class="eg-start">[^]*?<\/div>/.exec(html)![0];
    const to = links(start);
    assert.deepEqual(to, [`${flat}/rooms?room=r1&c=${hunt.id}`, `${flat}/trail?c=${hunt.id}`, `/example?c=${hunt.id}#homes`, `${house}?c=${hunt.id}`]);
    for (const path of to) await page(path);
  }
});

test('About opens the town, the bright flat in the sun, and the Grote Markt without a home', async () => {
  const about = await page('/example'), maps = links(about).filter((a) => a.startsWith('/all/map?zoom='));
  const square = maps.find((a) => a.includes('51.0281%2C4.4803'))!;
  assert.ok(square && !square.includes('tap='));
  assert.ok(maps.some((a) => a.includes('tap=' + ids['14-bright-flat']) && a.includes('sun=')));
  const markt = await page(square);
  assert.match(markt, /class="tm insun"/);
  assert.match(markt, /"home":null/);
  assert.match(markt, /Drawn from the map © OpenStreetMap contributors · Heights © Digitaal Vlaanderen/);
  const html = await page(maps.find((a) => !a.includes('sun='))!);
  assert.match(html, /href="https:\/\/www.openstreetmap.org\/copyright"[^>]*>© OpenStreetMap contributors<\/a>/);
  assert.match(html, /About the map<\/summary>.*The homes and their streets are made up/);
  const credit = /<a href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>OpenStreetMap<\/a>/;
  assert.match(about, credit);
  for (const map of [html, markt]) assert.match(/About the map<\/summary>(.*?)<\/details>/.exec(map)![1]!, credit);
  const pins = [...html.matchAll(/<circle cx="([-.\d]+)" cy="([-.\d]+)" r="22" class="hit"/g)].map((m) => [+m[1]!, +m[2]!] as const);
  // Positions relative to the centre, allowing for the rail and list on a computer.
  for (const width of [390, 1280, 2000]) {
    const half = (width === 390 ? width : width - 216 - 400) / 2;
    const visible = pins.filter(([x, y]) => Math.abs(x) + 22 < half && Math.abs(y) < 230);
    assert.ok(visible.length >= 5, String(width));
    for (const [i, [x, y]] of visible.entries()) for (const [u, v] of visible.slice(i + 1)) assert.ok(Math.hypot(u - x, v - y) > 44);
  }
});

test('a name straddling a seam has the same position and angle in both pictures', () => {
  function name(y: number) {
    const svg = picture('osm-be', 17, 67169, y)!;
    const [, u, v, angle] = /<text transform="translate\(([-.\d]+) ([-.\d]+)\) rotate\(([-.\d]+)\)"[^>]*>Garenspoelstraat</.exec(svg)!;
    return [u, 256 * y + Number(v), angle];
  }
  assert.deepEqual(name(43864), name(43865));
});

test('each scale fits a request, even where it has the most to draw', () => {
  // Largest pictures found by walking the country, the region and the two surveys, in zoom order.
  const busiest = [
    [16, 10], [32, 21], [65, 42], [131, 85], [262, 171], [524, 343], [1050, 686], [2097, 1373],
    [4197, 2741], [8391, 5494], [16782, 10990], [33564, 21978], [67129, 43957], [134351, 87746],
    [268703, 175492], [537406, 350985],
  ] as const;
  // A picture takes a few milliseconds. This limit is for a mistake that takes seconds, whatever else the computer is doing.
  function quick(what: string, draw: () => void) {
    const t = performance.now(); draw(); const ms = performance.now() - t;
    assert.ok(ms < 1500, `${what} took ${ms} ms`);
  }
  for (const [i, [x, y]] of busiest.entries()) {
    const z = i + 5;
    for (const layer of [z <= 18 ? 'osm-be' : 'plan-grey', z < 14 ? 'cloudless' : 'aerial']) {
      quick(`${layer} at ${z}`, () => {
        const svg = picture(layer, z, x, y)!;
        assert.ok(svg.length > 500 && Buffer.byteLength(svg) < 150_000, `${layer} at ${z}`);
      });
    }
  }
  for (const [x, y] of [[587, 671], [615, 747]] as const) {
    for (const layer of ['surface', 'houses']) quick(`${layer} at ${x} ${y}`, () => square(layer, x, y));
  }
});

test('the Grote Markt has walls, roof slopes, trees and a changing shadow in the sun map', () => {
  const k = groundKit(), land = k.landOf(615, 744, 3, (x, y) => ({
    surface: k.unpacked(square('surface', x, y) as Uint8Array, 256),
    ground: k.unpacked(square('ground', x, y) as Uint8Array, 64),
  }));
  assert.ok(land.G.every((a) => a === 8));
  const houses = JSON.parse(String(square('houses', 616, 745)));
  const mesh = k.meshOf(houses, 616, 745, land);
  assert.ok(mesh.trees.length && mesh.points.length > 10000);
  assert.ok(mesh.ways.some((v, i) => i % 4 === 3 && v === 1));
  assert.ok(mesh.ways.some((v, i) => i % 4 === 2 && v > 0 && v < 126));
  const shade = (az: number) => k.shade(land, az, 35, new Uint16Array(land.H.length), new Float32Array(land.H.length));
  const am = shade(110), pm = shade(250);
  assert.ok(am.some((v, i) => land.H[i] === 8 && v !== pm[i]));
});

test('every home stands in its own row, clear of the buildings in the survey', () => {
  for (const { street, x, y, turn, blocks } of made.streets) {
    const buildings = near('houses', [x - 190, y - 190, x + 190, y + 190]);
    assert.ok(buildings.some((h) => h.made && h.detail === 0), street);
    const back = Math.min(...blocks.map((b) => b[1]!)), front = Math.max(...blocks.map((b) => b[3]!));
    // Clip each survey wall in the street's own coordinates. A hit includes a long wall
    // crossing both rows whose ends are well outside the street.
    for (const h of buildings) {
      if (h.made || h.pot) continue;
      const local = h.points.map(([a, b]: number[]) => [
        (b! - y) * Math.sin(turn) - (a! - x) * Math.cos(turn),
        (b! - y) * Math.cos(turn) + (a! - x) * Math.sin(turn) - made.door,
      ]);
      for (let k = 0; k < local.length; k++) {
        const [u, v] = local[k], [a, b] = local[(k + 1) % local.length];
        let first = 0, last = 1;
        for (const [low, high, start, end] of [[-144, 144, u, a], [back, front, v, b]] as const) {
          if (start === end) {
            if (start < low || start > high) last = -1;
          } else {
            const l = (low - start) / (end - start), r = (high - start) / (end - start);
            first = Math.max(first, Math.min(l, r));
            last = Math.min(last, Math.max(l, r));
          }
        }
        assert.ok(first > last, street);
      }
    }
  }
});

test('Garage on all fifteen homes, without a hunt’s distance or price limits', async () => {
  const filters = readFilters(new URLSearchParams('parking=garage'), ALL);
  assert.ok(typeof filters !== 'string');
  const { cards } = await listHomes(env, { ...filters, ...ANYWHERE, hunt: HUNT });
  const extras = new Map([
    ['01-sunny-flat', { total: 393000, split: '€ 365.000 + € 28.000 garage, optional', must: false }],
    ['12-parking-told-plainly', { total: 369000, split: '€ 347.000 + € 22.000 garage, optional', must: false }],
    ['14-bright-flat', { total: 361000, split: '€ 342.000 + € 19.000 garage', must: true }],
  ]);
  const list = await page('/all?parking=garage');
  const shown = new Map(cards.flatMap((c) => (c.fold?.ids ?? [c.id]).map((id) => [id, c] as const)));
  assert.equal(shown.size, 13);
  for (const [name, id] of Object.entries(ids)) {
    const card = shown.get(id);
    if (name === '08-talks-to-the-ai' || name === '09-house-with-garden') {
      assert.equal(card, undefined, name);
      continue;
    }
    assert.ok(card, name);
    const price = extras.get(name);
    if (!price) {
      assert.equal(garageWords(card.parked), 'Garage in the price', name);
      assert.equal(card.split, '', name);
      continue;
    }
    assert.equal(card.price, price.total, name);
    assert.equal(card.split, price.split, name);
    assert.ok(!catchWords(card.catches).some((w) => w.includes('Garage +')), name);
    const total = `€ ${price.total / 1000}.000`;
    const row = list.split(`id="r-${id}"`)[1]?.split('</li>')[0];
    assert.ok(row?.includes(`<span class="price">${total}</span>`), name);
    assert.ok(row.includes(`<span class="pays">${price.split}</span>`), name);
    const home = await page(`/p/${id}`);
    assert.ok(home.includes(`<span class="big">${total}`), name);
    assert.match(home, /Garage and parking<\/dt><dd>[^<]*, € [\d.]+ of the price/, name);
    assert.ok(home.includes(`<p class="sub1 pays">${price.split}${price.must ? ', must be bought' : ''}</p>`), name);
  }
});
