// The judges' rule for what a standout may not name, as the site reads a fit note: the cases are
// schema/standout-cases.json, which the Python tests hold house/schema.py to as well.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { namesTheRow } from './standout.ts';

const SHARED = JSON.parse(readFileSync(new URL('../../../schema/standout-cases.json', import.meta.url), 'utf8')) as { cases: Array<{ text: string; names: string[] }> };

test('a phrase names the bedrooms or the living m² exactly when the judges’ rule says it does', () => {
  assert.ok(SHARED.cases.length >= 70);
  for (const c of SHARED.cases) assert.deepEqual(namesTheRow(c.text), c.names, c.text);
});
