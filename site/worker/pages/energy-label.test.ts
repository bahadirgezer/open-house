// The energy label on a home's page, where its ads disagree: the one that goes with the energy use beside it. The homes are made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCALES } from '../lib/energy.ts';
import { browse, session, testDb } from '../lib/testdb.ts';

type Ad = { epc_label?: string; epc_kwh?: number };

/** What the page of a home with these ads, the oldest first, says of its energy: under the price, and in The numbers. */
async function shown(postcode: string, ...ads: Ad[]) {
  const { env, raw } = testDb();
  raw.prepare(`INSERT INTO properties (id, type, postcode, street, number, price, living_m2, first_seen, last_seen) VALUES ('p_label', 'apartment', ?, 'Teststraat', '1', 300000, 80, 1000, 1000)`).run(postcode);
  ads.forEach((data, i) => raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, 'p_label', ?, ?, ?, ?, 'h', 'r', 300000, ?, 5000)`)
    .run(`ad:${i}`, i ? 'site-b' : 'site-a', String(i), `https://x.example/${i}`, JSON.stringify(data), 1000 + i));
  const html = await (await browse(env, '/p/p_label', { headers: { cookie: await session(env) } })).text();
  return { under: /80 m²(?:, EPC ([A-G]))?/.exec(html)?.[1] ?? null, numbers: /<span>Energy<\/span><b>(.*?)<\/b>/.exec(html)?.[1] };
}

test('ads that disagree: the label that goes with the energy use, under the price and in The numbers', async () => {
  assert.deepEqual(await shown('2800', { epc_label: 'A' }, { epc_label: 'C', epc_kwh: 212 }), { under: 'C', numbers: 'C, 212 kWh/m²' }, '212 is a C in Flanders');
  assert.deepEqual(await shown('1060', { epc_label: 'C' }, { epc_label: 'e-', epc_kwh: 260 }), { under: 'E', numbers: 'E, 260 kWh/m²' }, 'and 260 an E in Brussels, with its sign and in small letters');
  assert.deepEqual(await shown('2800', { epc_label: 'B' }, { epc_label: 'C', epc_kwh: 201 }), { under: 'B', numbers: 'B, 201 kWh/m²' }, 'an ad rounds: beside a limit either letter goes, so the first');
});

test('the first label, as before, where nothing chooses', async () => {
  assert.deepEqual(await shown('2800', { epc_label: 'A' }, { epc_label: 'C' }), { under: 'A', numbers: 'A' }, 'no energy use');
  assert.deepEqual(await shown('4000', { epc_label: 'A' }, { epc_label: 'C', epc_kwh: 212 }), { under: 'A', numbers: 'A, 212 kWh/m²' }, 'a region without a scale here');
  assert.deepEqual(await shown('2800', { epc_label: 'A' }, { epc_label: 'B', epc_kwh: 450 }), { under: 'A', numbers: 'A, 450 kWh/m²' }, 'no label that goes with it');
  assert.deepEqual(await shown('2800', { epc_kwh: 212 }), { under: null, numbers: '212 kWh/m², no label on file' }, 'no label: none is made up');
});

test('the scales are the judges’ own (house/judge.py ENERGY_SCALES)', () => {
  const py = readFileSync(new URL('../../../house/judge.py', import.meta.url), 'utf8');
  for (const [region, { bands, last }] of Object.entries(SCALES)) {
    const line = new RegExp(`"${region}": \\("[^"]*", \\((.*)\\), "([A-G])"\\),`).exec(py)!;
    assert.deepEqual([...line[1]!.matchAll(/\("([A-G]\+?)", (\d+)\)/g)].map((m) => [m[1], Number(m[2])]), bands, region); assert.equal(line[2], last, region);
  }
});
