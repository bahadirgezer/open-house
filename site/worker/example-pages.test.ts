// Ask the local example's request handler directly. No port, browser or external services.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { exampleOf, twoSites } from '../../bench/example-answer.mjs';
import { fill, HUNT, results, rows, searches } from '../../bench/example-load.mjs';
import { serverOf } from '../../bench/example-site.mjs';
import { BOXES } from '../../bench/how-page.mjs';
import { picture, square } from '../../bench/example-streets.mjs';
import { near } from '../../bench/example-town.mjs';
import { ranks } from '../../bench/ranked.mjs';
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

test('the first page asks about one flat, before its list, with the answer that each buyer’s own page of it gives, and the words that changed are two taps away', async () => {
  const html = await page('/'), top = /<section class="eg-first"[^]*?<\/section>/.exec(html)![0], said = words(top.replaceAll('<', ' <'));
  assert.ok(html.indexOf(top) < html.indexOf('<section class="list"') && html.indexOf(top) > html.indexOf('<main'));
  assert.match(said, /^ ?AI that scores homes against what you want Open House is open-source software\./); assert.match(said, /Would you visit this flat at €361,000\?/);
  assert.match(said, /The asking price stayed at €342,000\. Nine days after the listing appeared, its €19,000 parking space became compulsory\./); assert.ok(links(top).includes(`${flat}/trail`));
  const cards = [...top.matchAll(/<li><a href="([^"]+)"><b>([^<]+)<\/b> (<span class="t \w+">[^<]+<\/span>) <small>([^<]+)<\/small><\/a><\/li>/g)].map(([, at, who, answer]) => ({ at: at!, who: who!, answer: answer! }));
  assert.deepEqual(cards.map((c) => c.who), ['Lena and Tom', 'Robin', 'Nele and Wout']);
  for (const { at, who, answer } of cards) {
    const its = await page(at), shown = /<li id="strip-[^>]* class="on"[^]*?<\/li>/.exec(its)![0];
    assert.ok(words(shown).startsWith(who) && shown.includes(answer), `${who} sees another answer on the page of the flat`);
    // The way to the evidence stands under the price, above everything that was judged, and stays with the same buyer.
    const way = /<p class="sub1 pays">[^<]*<\/p><p class="eg-was">Until 12 November the parking space was optional\. <a href="([^"]+)">/.exec(its)![1]!; assert.equal(way, at.includes('?') ? at.replace('?', '/trail?') : `${at}/trail`);
    assert.match(words(await page(way)), /An older ad on Site A, until 12 Novextra, € 19\.000Een staanplaats in de kelderverdieping kan in optie bijgekocht worden/);
  }
  assert.ok(!(await page(house)).includes('class="eg-was"'), 'and no other home says so');
  assert.ok(links(top).includes('/one-flat-three-buyers')); for (const to of links(top)) await page(to);
  // On a computer it takes the place of the home that the site would open by itself. Once one is open, or for the other buyers, it is not there.
  assert.doesNotMatch(html, /class="detail auto"|row picked/); assert.match(html, /<section class="detail empty pick" aria-hidden="true"><\/section><\/div><\/main>/);
  for (const path of ['/?p=' + ids['14-bright-flat'], '/?c=h_robin00000', '/all', '/all/map']) assert.doesNotMatch(await page(path), /class="eg-first"/, path);
});

test('the first page ranks the homes in each buyer’s search: the scores and red flags that were saved for them, in the order of the site’s own list', async () => {
  const lists = [...(await page('/')).matchAll(/<div><h3>([^<]+)<\/h3><p>([^<]+)<\/p>\s*(<ol>[^]*?<\/ol>)/g)].map(([, who, looks, html]) => ({ who, looks, html: html! }));
  const three = [{ hunt: HUNT, wrote: its.guidance as string, files: results() as string[] }, ...['h_robin00000', 'h_nelewout00'].map((hunt) => { const h = hunts.find((one) => one.hunt.id === hunt)!; return { hunt, wrote: h.guidance as string, files: h.results as string[] }; })];
  // What each looks for is in their own wishes.
  const said: Array<[string, RegExp[]]> = [['Two bedrooms near a station, up to €380,000', [/At least two bedrooms/, /Near a station/, /€380,000 is the most we can pay/]],
    ['Finished, low energy use, around €330,000', [/finished, low energy use/, /I hope to stay under €330,000\. For a home that is finished.*I will come and look above that/]], ['A house with a garden, up to €450,000', [/A house with a garden/, /€450,000 is the most we can spend/]]];
  assert.deepEqual(lists.map((l) => [l.who, l.looks]), ['Lena and Tom', 'Robin', 'Nele and Wout'].map((who, n) => [who, said[n]![0]])); for (const [n, [, all]] of said.entries()) for (const r of all) assert.match(three[n]!.wrote, r);
  type Row = { hunt: string; id: string; tier: string; score: number; flags: string; pays: number };
  const rows = await ranks(env.DB) as Row[];
  for (const [n, { hunt, files }] of three.entries()) {
    const ranked = rows.filter((r) => r.hunt === hunt), c = hunt === HUNT ? '' : `?c=${hunt}`;
    for (const r of ranked) {
      // A home that its buyers answered was judged once more, and that counts.
      const name = its.names[r.id], file = files.find((f) => basename(f) === `${name}.answered.json`) ?? files.find((f) => basename(f) === `${name}.json`)!, { tier, score, red_flags } = JSON.parse(readFileSync(file, 'utf8')).verdicts.at(-1).verdict;
      assert.deepEqual([r.tier, r.score, JSON.parse(r.flags)], [tier, score, red_flags], `${hunt} ${name}`);
    }
    // The site's own list has the same homes in the same order, but for the two flats at one address, which are one row there.
    const list = [...(await page(`/all?sort=best${c.replace('?', '&')}`)).matchAll(/ id="r-(p_\w+)"[^]*?class="price">€ ([\d.]+)</g)].map((m) => [m[1]!, Number(m[2]!.replaceAll('.', ''))] as const);
    assert.deepEqual(ranked.filter((r) => !its.names[r.id].startsWith('05-two-flats')).map((r) => [r.id, r.pays]), list, `${hunt}: other homes, another order or another price than the list`); assert.equal(ranked.length, list.length + 2);
    const shown = [...lists[n]!.html.matchAll(/<li[^>]*><a href="([^"]+)"><img [^>]*><span class="t (\w+)"><b>(\d+)<\/b> \w+<\/span> <span class="n">(\w+)<\/span> <span class="m">(?:House|Flat), \d+ m², €([\d,]+)<\/span> <small(?: class="flag"><i aria-hidden="true">!<\/i><span>|>)([^<]+)</g)].map((m) => m.slice(1));
    assert.deepEqual(shown.map((s) => [...s.slice(0, 4), Number(s[4]!.replaceAll(',', ''))]), [0, 1, ranked.length - 1].map((i, at) => [`/p/${ranked[i]!.id}${c}`, ranked[i]!.tier, String(ranked[i]!.score), ['1st', '2nd', 'Last'][at], ranked[i]!.pays]));
    for (const [i, [at, , score, , , flag]] of shown.entries()) { const r = ranked[i === 2 ? ranked.length - 1 : i]!; assert.equal(flag!.replaceAll('&#39;', "'"), JSON.parse(r.flags)[0] ?? 'No red flags'); assert.ok((await page(at!)).includes(`<span>${score} of 100 from `), `${at} says another score`); }
  }
});

test('each box of the picture of how it works leads to that step for the bright flat', async () => {
  // What stands there: on the page of an ad and of the flat from its beginning, on the way it was worked out from the step on.
  const there: Record<string, RegExp> = { a1: /^ ?An ad on Site A The site does not exist/, a3: /^ ?An ad on Site A This ad was taken down\./, home: /^Find out which ads are one home .* 2 ads are one home\./, text: /^What does not agree .* Parking/,
    photos: /^Read the photos, room by room /, maps: /Garenspoelstraat 46 Aerial Map Area/, wishes: /Guidance .* What Lena and Tom are looking for/, sides: /^Count the hours of sun /, j1: /^Judge it against what you want .* Opportunity, 81/,
    j2: /^Check it, before it may ring .* Opportunity, 78/, phone: /^Ring the phone .* Opportunity: 2 bed in Mechelen/, page: /Garenspoelstraat 46 € 361\.000/ };
  const boxes = (BOXES as Array<Array<[string, number, string, string]>>).flat(); assert.deepEqual(boxes.map(([name]) => name).sort(), Object.keys(there).sort());
  for (const [name, , says, to] of boxes) {
    const [path, step] = to.split('#') as [string, string?], html = await page(path), at = html.search(step ? new RegExp(` id="${step}"[^>]*>`) : /<main/);
    assert.ok(at > 0, `${says}: ${to} is not on that page`); assert.ok(path === '/guidance' || path.startsWith(flat) || html.includes(`href="${flat}"`), `${says}: ${to} is not of the bright flat`);
    assert.match(words(html.slice(at).replace(/^[^>]*>/, '').replace(/<(script|style|svg|i)\b[^]*?<\/\1>/g, ' ').replaceAll('<', ' <')).trim().slice(0, 700), there[name]!, `${says}: ${to}`);
  }
});

test('About starts with the bright flat and the house the two couples disagree on', async () => {
  const html = await page('/example');
  const [, card, comparison] = /About this example<\/h1><div class="eg-start">(<aside[^]*?<\/aside>)\s*(<p class="eg-say">[^]*?<\/p>)/.exec(html)!;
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
