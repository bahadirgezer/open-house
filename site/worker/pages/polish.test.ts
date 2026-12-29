// The small things of the pages: the home-screen app, the rows, the filters, the home's page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedVerdicts, session, testDb } from '../lib/testdb.ts';
import { APP } from '../lib/site-address.ts';

const as = async (env: Parameters<typeof browse>[0], path: string) =>
  browse(env, path, { headers: { cookie: await session(env) } });

// ---------------------------------------------------------------- the home-screen app

test('the manifest and the icons are served without a session, and are still private', async () => {
  const { env } = testDb();
  const types: Record<string, string> = {
    '/manifest.webmanifest': 'application/manifest+json',
    '/icon.svg': 'image/svg+xml',
    '/apple-touch-icon.png': 'image/png',
    '/icon-192.png': 'image/png',
    '/icon-512.png': 'image/png',
  };
  for (const [path, type] of Object.entries(types)) {
    const res = await browse(env, path);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('content-type')!.split(';')[0], type, path);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer', path);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
  }
  const png = new Uint8Array(await (await browse(env, '/apple-touch-icon.png')).arrayBuffer());
  assert.deepEqual([...png.slice(1, 4)], [0x50, 0x4e, 0x47], 'a real PNG');
  const manifest = await (await browse(env, '/manifest.webmanifest')).json() as Record<string, unknown>;
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  // Nothing else became public: a near miss still goes to the login.
  for (const path of ['/manifest.json', '/icon.png', '/icon.svg/x', '/apple-touch-icon.png/', '/icons/icon-192.png'])
    assert.equal((await browse(env, path)).status, 303, path);
});

test('every page, the login too, links the manifest and the touch icon and asks for a standalone app', async () => {
  const { env } = testDb();
  for (const html of [await (await browse(env, '/login/')).text(), await (await as(env, '/')).text()]) {
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png">/);
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
    assert.ok(html.includes(`<meta name="apple-mobile-web-app-title" content="${APP}">`));
    assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="default">/);
  }
});

// ---------------------------------------------------------------- the rows

test('a row says its tier apart from the line under it, never glued to its front', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_n', 'no', 10, 1000]]);
  raw.exec(`UPDATE verdicts SET why = 'Same home as another listing', raw = '{"standout":"Glass across the back"}'`);
  const html = await (await as(env, '/all')).text();
  const row = html.split('<ol class="rows"')[1]!.split('</ol>')[0]!;
  // The word ends the line of facts, at its right; the standout is a line of its own under it,
  // and a screen reader hears a full stop between them.
  assert.match(row, /<span class="tw no">No<\/span><\/span>/);
  assert.match(row, /<span class="vh">\. <\/span><span class="stand">Glass across the back<\/span>/);
  assert.doesNotMatch(row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), /\bNo Glass/);
  assert.ok(!row.includes('Same home as another listing'), 'the judges\' sentence is on the home\'s page, not in its row');
});

// ---------------------------------------------------------------- the filters

test('a filled pill is its own chip: it carries the removal, and no chip repeats it', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const html = await (await as(env, '/all?max_price=500000&area=100')).text();
  const chips = html.split('<div class="chips">')[1]?.split('</div>')[0] ?? '';
  assert.ok(!chips.includes('Up to'), 'the price is on its pill, not again as a chip');
  assert.match(chips, /100\+ m²/, 'a filter tucked in More filters still gets its chip');
  assert.match(html, /<a class="unset" href="\/all\?area=100" aria-label="Remove Up to € 500\.000">/);
});

test('one sort by the verdict, Best first; Highest score is gone', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  for (const path of ['/all']) {
    const html = await (await as(env, path)).text();
    assert.ok(!html.includes('Highest score'), path);
    assert.match(html, />Best first</, path);
  }
  assert.equal((await as(env, '/all?sort=score')).status, 400);
});

test('a filter URL never keeps an empty key that does nothing', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const res = await as(env, '/all?type=house&min_price=&max_price=&beds=&area=&parking=&p=p_a');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/all?type=house&p=p_a');
  // An empty key that clears a default means something, and stays.
  assert.equal((await as(env, '/?status=&mine=')).status, 200);
  assert.equal((await as(env, '/all?type=house')).status, 200);
});

test('the note on homes kept for a missing value is in plain words', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000], ['p_b', 'maybe', 60, 1000]]);
  raw.exec(`UPDATE properties SET price = NULL WHERE id = 'p_a'`);
  const html = await (await as(env, '/all?max_price=500000&beds=2')).text();
  assert.match(html, /<p class="unknown">Also shown, in case they match: 1 home without a price and 2 homes that don(&#39;|’)t say how many bedrooms\.<\/p>/);
  assert.ok(!html.includes('known to fail'));
});

// ---------------------------------------------------------------- the home's page

test('the home page puts the verdict before the facts, without Type, First seen or a literal None', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  raw.exec(`UPDATE properties SET type = 'house';
            UPDATE listings SET data = '{"epc_label":"None","epc_kwh":340,"condition":"None","build_year":"none"}';
            UPDATE verdicts SET energy = 'EPC None, 340 kWh/m²'`);
  const html = await (await as(env, '/p/p_a')).text();
  assert.ok(html.indexOf('id="decide-p_a"') > -1 && html.indexOf('id="decide-p_a"') < html.indexOf('<dl>'), 'verdict first');
  assert.ok(!html.includes('<dt>Type</dt>') && !html.includes('<dt>First seen</dt>'));
  assert.doesNotMatch(html.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, ''), /\bNone\b/);
  // Design B draws the energy on the A to G scale; with no label the kWh is shown in words, not only spoken.
  const visible = html.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/aria-label="[^"]*"/g, '');
  assert.match(visible, /340 kWh\/m², no label on file/);
});

test('the back link can return through history, and still works as a plain link', async () => {
  const { env } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  const html = await (await as(env, '/all?beds=2&p=p_a')).text();
  assert.match(html, /<a class="back" href="\/all\?beds=2#r-p_a">/, 'a plain link to the list, at the row (the trail goes back: back-keeps-place.test.ts)');
  assert.match(html, /history\.back\(\)/);
});
