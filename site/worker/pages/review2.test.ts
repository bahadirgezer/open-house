// Hostile names, the one script a page may run, a long list, and a home he passed on.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, post, seedVerdicts, session, setStep, stepNow, T0, testDb } from '../lib/testdb.ts';

type Env = Parameters<typeof browse>[0];
const NOW = Date.now();
const H = 3_600_000;
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const HOSTILE = '<img src=x onerror=alert(1)>';

function sourceRuns(raw: DatabaseSync, source: string) {
  ['ok', 'challenge', 'challenge'].forEach((outcome, i) => {
    const at = NOW - (3 - i) * 6 * H;
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(`r_${i}`, at, at + 60_000);
    raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, detail, seen, read)
                 VALUES (?, ?, 1, 5, 0, 0, ?, ?, 5, 1), (?, 'site-a', 1, 5, 0, 0, 'ok', '', 5, 1)`).run(`r_${i}`, source, outcome, HOSTILE, `r_${i}`);
  });
}

test('a source name is shown as text wherever a screen names it, and the run cannot send an odd one', async () => {
  const { env, raw } = testDb();
  sourceRuns(raw, HOSTILE);                                                 // straight into the table: the pages must not trust it
  for (const path of ['/', '/settings', '/health']) {
    const page = await html(env, path);
    assert.ok(!page.includes('<img src=x'), `${path} writes it as markup`);
    assert.ok(page.includes('&lt;img src=x'), `${path} shows it as text`);
  }
  const run = { id: 'r_9', kind: 'normal', started: T0, finished: T0 };
  for (const source of [HOSTILE, 'Site A', 'site a', '']) {
    const health = { source, requests: 1, results: 1, parse_failures: 0, blocks: 0, outcome: 'ok' };
    assert.equal((await post(env, '/api/ingest', { run, health: [health] })).status, 400, `health from ${JSON.stringify(source)}`);
  }
  const listing = { key: `${HOSTILE}:1`, property_id: 'p_1', source: HOSTILE, source_id: '1', url: 'https://x/1' };
  assert.equal((await post(env, '/api/ingest', { run, properties: [{ id: 'p_1' }], listings: [listing] })).status, 400);
});

test('every page says which script may run, and nothing else may', async () => {
  const { env } = testDb();
  for (const res of [await as(env, '/'), await as(env, '/all'), await as(env, '/settings'), await browse(env, '/login/')]) {
    const csp = res.headers.get('content-security-policy') ?? '';
    const nonce = /script-src 'nonce-([A-Za-z0-9]{16,})'/.exec(csp)?.[1];
    assert.ok(nonce, `no nonce in: ${csp}`);
    assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'inline handlers stay forbidden');
    for (const rule of ["default-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"]) assert.ok(csp.includes(rule), rule);
    const page = await res.text();
    assert.deepEqual([...page.matchAll(/<script([^>]*)>/g)].map((m) => m[1]), [` nonce="${nonce}"`], 'the one script carries it');
  }
  const again = (await as(env, '/')).headers.get('content-security-policy');
  assert.notEqual(again, (await as(env, '/')).headers.get('content-security-policy'), 'a fresh nonce each time');
});

test('a long list says how many more there are, and the last home it shows can be unread too', async () => {
  const { env, raw } = testDb();
  const rows = Array.from({ length: 120 }, (_, i): [string, string, number, number] => [`p_${String(i).padStart(3, '0')}`, 'maybe', 60, 1000 + i]);
  await seedVerdicts(env, rows);
  raw.exec(`INSERT INTO settings (key, value) VALUES ('looked_at', '${NOW - 48 * H}')`);
  const shownLast = raw.prepare(`SELECT id FROM properties ORDER BY first_seen DESC LIMIT 1 OFFSET 89`).get() as any;
  raw.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`)
    .run(shownLast.id, NOW - H, NOW - H, `/p/${shownLast.id}?via=push`);
  const page = await html(env, '/');
  const list = page.split('<section class="list"')[1]!.split('<section class="detail')[0]!;
  const listed = [...new Set([...list.matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_\w+)"/g)].map((m) => m[1]!))];
  assert.equal(listed.length, 90);
  assert.match(page, /<a [^>]*href="\/all\?[^"]*tier=[^"]*"[^>]*>30 more in All homes<\/a>/);
  assert.ok(listed.includes(shownLast.id));
  const fresh = list.split('<h2>Unread<span class="cnt">1</span></h2>')[1]!.split('</ol>')[0]!;
  assert.ok(fresh.includes(`p=${shownLast.id}"`), 'the last home on the page can be unread too');
});

test('Worth a visit on a home he had passed on puts it back on his list', async () => {
  const { env, raw } = testDb();
  await seedVerdicts(env, [['p_a', 'maybe', 60, 1000]]);
  setStep(raw, 'p_a', 'passed', 5);
  assert.equal((await as(env, '/p/p_a/react', { method: 'POST', body: new URLSearchParams({ thumb: '1' }) })).status, 303);
  assert.equal(stepNow(raw, 'p_a'), 'watching');
  assert.ok((await html(env, '/')).includes('p=p_a'));
});
