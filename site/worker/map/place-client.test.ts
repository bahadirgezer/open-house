// The place's maps in his browser (map/place-client.ts): the script is sent whole, in the page's
// one script; the kit it carries is the server's own and draws exactly as the server draws; what
// it reads from the page is there; and his other homes come to the wider view in place from the
// site itself. What the script does with a mouse is in mouse.test.ts, and with a finger is checked in
// a browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, post, session, setStep, testDb } from '../lib/testdb.ts';
import { COVERS } from './cover.ts';
import { KIT_SOURCE, lean, PLACE_SCRIPT } from './place-client.ts';
import { placeKit, type Feat, type Spec, type State } from './place-kit.ts';
import { HOLD, specOf } from '../tiles.ts';

type Env = Parameters<typeof browse>[0];
const T = 1_790_000_000_000;
const RUN = { id: 'r_1', kind: 'normal', started: T, finished: null, summary: null };
const HOME = { id: 'p_voor', postcode: '2800', street: 'Voorbeeldsesteenweg', number: '12', lat: 51.04, lon: 4.47, price: 485000, status: 'for_sale', type: 'house' };
const NEAR = { ...HOME, id: 'p_model', street: 'Modelsesteenweg', number: '34', lat: 51.027, lon: 4.501, price: 430000 };
const RING = [[51.03979, 4.47009], [51.039805, 4.470135], [51.03994, 4.470061], [51.04007, 4.46999], [51.040055, 4.469945], [51.03979, 4.47009]];
const PLACE = { property_id: 'p_voor', looked_up_at: T - 60_000, read_lat: HOME.lat, read_lon: HOME.lon, region: 'be-vl', precision: 'exact', parcel_ring: RING,
  garden_lat: 51.03988, garden_lon: 4.47007, noise_front: 'Lden7074', noise_garden: 'Lden5559', noise_source: 'Departement Omgeving, 2021', flood_plot: 0, flood_near: 2, flood_source: 'VMM, pluviaal 2023' };

async function seeded(): Promise<Env> {
  const { env, raw } = testDb();
  const res = await post(env, '/api/ingest', { run: RUN, properties: [HOME, NEAR], places: [PLACE] });
  assert.equal(res.status, 200, await res.text());
  setStep(raw, 'p_model', 'watching', 1);
  return env;
}
const page = async (env: Env, path: string) => {
  const res = await browse(env, path, { headers: { cookie: await session(env) } });
  assert.equal(res.status, 200, `${path}: ${res.status}`);
  return res.text();
};
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const configs = (html: string) => [...html.matchAll(/ data-map="([^"]*)"/g)].map((m) => JSON.parse(unesc(m[1]!)));

test('the script is sent whole, once, in the page\'s one script by its nonce, without a comment', async () => {
  assert.doesNotThrow(() => new Function(PLACE_SCRIPT), 'it parses');
  assert.doesNotMatch(PLACE_SCRIPT, /\/\*|\s\/\/\s/, 'no comment is sent, and none is left half');
  assert.ok(!PLACE_SCRIPT.split('\n').some((l) => l.trimStart().startsWith('//')), 'no line that is a comment');
  // The kit holds to what lets it be sent this way: no `/*` and no ` // ` inside a string or a pattern, so removing them removes comments only.
  const own = String(placeKit).replace(/\/\*[^]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const [, body] of own.matchAll(/(`[^`]*`|'[^'\n]*'|"[^"\n]*")/g)) assert.ok(!/\/\*|\s\/\/\s/.test(body!), `a string with a comment's mark: ${body}`);
  const env = await seeded();
  for (const path of ['/p/p_voor', '/p/p_voor/map', '/', '/compare?a=p_voor&b=p_model']) {
    const html = await page(env, path);
    assert.equal([...html.matchAll(/<script\b/g)].length, 1, `${path}: one script`);
    const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;
    assert.ok(js.includes(PLACE_SCRIPT), `${path}: the maps' script in it`);
  }
});

test('the kit as the page runs it draws as the server draws, to the character', () => {
  const sent = new Function(`var __name = function (f) { return f; }; return (${KIT_SOURCE})(${JSON.stringify(COVERS)});`)() as ReturnType<typeof placeKit>;
  const kit = placeKit(COVERS);
  assert.deepEqual(Object.keys(sent), Object.keys(kit));
  const specs = ['cloudless', 'aerial', 'osm-be', 'plan-grey', 'noise', 'noise-bxl', 'flood'].map((k) => specOf(k)!) as Spec[];
  const views = [{ lat: 51.04, lon: 4.47, z: 17 }, { lat: 51.04, lon: 4.47, z: 18.37 }, { lat: 51.03, lon: 4.49, z: 13 },
    { lat: 50.8, lon: 4.4, z: 8.5 }, { lat: 0, lon: 179.9, z: 2 }, { lat: 51.03, lon: 364.47, z: 0.3 }, { lat: 51.03, lon: 4.47, z: 20 }];
  const box = { w: 342, h: 240 }, cover = { w: 393, h: 520 };
  for (const v of views) {
    for (const s of specs) {
      assert.deepEqual(sent.tilesFor(s, v, cover), kit.tilesFor(s, v, cover), `${s.name} at ${JSON.stringify(v)}`);
      assert.equal(sent.tileZoom(s, v.z), kit.tileZoom(s, v.z));
    }
    for (const stack of [['cloudless', 'aerial'], ['osm-be', 'plan-grey']]) {
      const specs2 = stack.map((k) => specOf(k)!);
      assert.deepEqual(sent.shown(specs2, v, cover).map((s) => s.name), kit.shown(specs2, v, cover).map((s) => s.name));
    }
    assert.equal(sent.scaleSvg(v.lat, v.z), kit.scaleSvg(v.lat, v.z));
    assert.deepEqual(sent.clampView(v, 20, HOLD, cover), kit.clampView(v, 20, HOLD, cover));
    assert.deepEqual(sent.viewWords(v, 18, [51.04, 4.47]), kit.viewWords(v, 18, [51.04, 4.47]));
    const feat: Feat = {
      kind: 'open', home: [51.04, 4.47], street: false, ring: RING as Feat['ring'], flood: { plot: true, near: true }, garden: [51.03988, 4.47007], named: true,
      ways: [{ n: 1, at: [51.0172, 4.4837] }, { n: 2, at: [51.0280, 4.4806] }],
      others: [{ id: 'p_model', at: [51.027, 4.501], name: 'Modelsesteenweg 34', price: '€ 430.000' }, { id: 'p_x', at: [51.03, 4.48], name: 'A <b>home</b> & "more"', price: '' }],
      name: 'Voorbeeldsesteenweg 12', key: 'p_voor',
    };
    for (const layer of ['aerial', 'map', 'area'] as const) {
      for (const [noise, flood] of [[false, false], [true, false], [true, true]]) {
        const st: State = { layer, noise, flood, tap: layer === 'area' ? 'p_x' : null };
        for (const kind of ['open', 'figure'] as const) {
          const f = { ...feat, kind };
          assert.equal(sent.draw(f, st, v, box, cover, specOf('flood')!, (t) => `?tap=${t}`), kit.draw(f, st, v, box, cover, specOf('flood')!, (t) => `?tap=${t}`), `${kind} ${layer} ${noise} ${flood}`);
        }
      }
    }
  }
  assert.equal(sent.centreOf([51.04, 4.47], [51.03988, 4.47007], 18).join(), kit.centreOf([51.04, 4.47], [51.03988, 4.47007], 18).join());
  assert.equal(lean('a; // b\n// c\n  d /* e */ f'), 'a;\nd  f');
});

test('every map carries what its script reads, and a map drawn without his other homes says where they are', async () => {
  const env = await seeded();
  const keys = ['kind', 'url', 'path', 'view', 'near', 'area', 'zmax', 'hold', 'box', 'cover', 'state', 'stacks', 'noise', 'flood', 'feat', 'aria', 'mid', 'others'];
  const [fig] = configs(await page(env, '/p/p_voor'));
  assert.deepEqual(Object.keys(fig).sort(), [...keys].sort());
  assert.equal(fig.kind, 'figure');
  assert.equal(fig.url, true, 'the figure keeps its view in the page\'s address');
  assert.deepEqual(fig.stacks.aerial.map((s: Spec) => s.name), ['cloudless', 'aerial']);
  assert.deepEqual(fig.stacks.map.map((s: Spec) => s.name), ['osm-be', 'plan-grey']);
  assert.equal(fig.others, '/p/p_voor/others', 'his other homes are fetched when the wider view is shown');
  assert.deepEqual(fig.feat.others, []);
  const [wide] = configs(await page(env, '/p/p_voor?place=area'));
  assert.equal(wide.others, null, 'drawn on the wider view, they are in the page already');
  assert.deepEqual(wide.feat.others.map((o: { id: string }) => o.id), ['p_model']);
  const [opened] = configs(await page(env, '/p/p_voor/map?noise=1'));
  assert.equal(opened.kind, 'open');
  assert.equal(opened.path, '/p/p_voor/map');
  assert.deepEqual(opened.state, { layer: 'aerial', noise: true, flood: false, tap: null });
  assert.equal(opened.noise.name, 'noise');
  assert.equal(opened.flood.name, 'flood');
  assert.equal(opened.others, '/p/p_voor/others');
  const both = configs(await page(env, '/compare?a=p_voor&b=p_model'));
  assert.equal(both.length, 2);
  assert.ok(both.every((c) => c.url === false && c.others === null), 'side by side: each map moves on its own, and opens again at the one scale');
});

test('his other homes for the wider view, from the site itself: as the drawing names them, with the count and each card', async () => {
  const env = await seeded();
  const res = await browse(env, '/p/p_voor/others', { headers: { cookie: await session(env) } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  assert.match(res.headers.get('cache-control') ?? '', /no-store/, 'never kept');
  const body = await res.json() as { others: Array<{ id: string; at: [number, number]; name: string; price: string }>; nearest: string; cards: Record<string, string> };
  assert.deepEqual(body.others, [{ id: 'p_model', at: [NEAR.lat, NEAR.lon], name: 'Modelsesteenweg 34', price: '€ 430.000' }]);
  assert.equal(body.nearest, '');
  assert.match(body.cards.p_model!, /^<a class="card2" href="\/p\/p_model">/);
  // The same as the page draws on the wider view.
  const [wide] = configs(await page(env, '/p/p_voor/map?place=area'));
  assert.deepEqual(wide.feat.others, body.others);
  // Behind the session, like every page; and only by GET.
  assert.equal((await browse(env, '/p/p_voor/others')).status, 303);
  assert.equal((await browse(env, '/p/p_voor/others', { method: 'POST', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } })).status, 405);
});

test('the opened map\'s wider view opens on the home, with its neighbours round it; the figure\'s between the home, the centre and the station', async () => {
  // Between the three, a phone's frame had the home at its foot, under the credit and the sheet, and the prices with it.
  // At the zoom that fits his other homes in the smallest frame (342 by 420): Modelsesteenweg 34, 2,6 km off, fits at 12.
  const env = await seeded();
  const [opened] = configs(await page(env, '/p/p_voor/map?place=area'));
  assert.deepEqual([opened.area.lat, opened.area.lon, opened.area.z], [HOME.lat, HOME.lon, 12]);
  assert.equal(placeKit().fitZoom([HOME.lat, HOME.lon], [[NEAR.lat, NEAR.lon]], opened.box), 12, 'as the kit fits it in the frame the page sends');
  assert.ok(Math.hypot(opened.view.lat - HOME.lat, opened.view.lon - HOME.lon) < 1e-9 && opened.view.z === 12, 'and the page is drawn there');
  const [asked] = configs(await page(env, '/p/p_voor/map?place=area&zoom=14'));
  assert.equal(asked.view.z, 14, 'a zoom in the address is kept');
  const [map] = configs(await page(env, '/p/p_voor/map?place=map'));
  assert.equal(map.area.z, 13, 'on another view his other homes are not read, and the script fits them when it shows the wider one');
  const [fig] = configs(await page(env, '/p/p_voor?place=area'));
  assert.ok(Math.hypot(fig.area.lat - HOME.lat, fig.area.lon - HOME.lon) > 0.003, 'the figure draws the way to the centre and the station, and stands between them');
  assert.equal(fig.area.z, 13, 'at 13');
});

test('the page\'s script fits the wider view in its own frame where the address has no view, and the address then holds its zoom', () => {
  // Opened without a view in the address: fitted at once, the server's tiles let go if the view moved, and the zoom written.
  assert.match(PLACE_SCRIPT, /var asked = open && \/\[\?&\]\(zoom\|at\)=\/\.test\(location\.search\);/);
  assert.match(PLACE_SCRIPT, /var fit = open && st\.layer === 'area' && !asked && feat\.others\.length;\nif \(fit\) \{\ncfg\.area = fitted\(\);\nif \(!same\(v, cfg\.area\)\) \{ v = clampV\(cfg\.area\); unserve\(\); \}\n\}/);
  assert.match(PLACE_SCRIPT, /drawn\(\);\nif \(tab\) tabSettle\(\);\nif \(fit\) write\(\);/);
  // Shown in place: fitted before it glides there, or, when his other homes come after, on to the fit from where it went.
  assert.match(PLACE_SCRIPT, /if \(open && l === 'area' && feat\.others\.length\) cfg\.area = fitted\(\);\nvar to = viewFor\(l\);/);
  assert.match(PLACE_SCRIPT, /if \(going && !same\(cfg\.area, was\)\) glide\(cfg\.area, 320\);/);
  // The opened map's wider view always says its zoom, so a reload in a frame a card has made smaller keeps the view he had.
  assert.match(PLACE_SCRIPT, /var oz = open && l === 'area' \? -1 : opening\(l\)\.z;/);
  // Clear of the panel over the map's left on a Mac.
  assert.match(PLACE_SCRIPT, /padX = Math\.max\(48, cr\.right - mr\.left \+ 16\)/);
});
