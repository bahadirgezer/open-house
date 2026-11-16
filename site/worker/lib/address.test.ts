// The cases the run's Python passes (tests/test_identity.py), read from the same file: the two
// can never disagree about which address is which.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addressKey, addressParts, IDENTITY, looksMisread } from './address.ts';

interface Case { why: string; postcode: string | null; street: string | null; number: string | null; box: string | null;
  parts: [string | null, string | null, string | null]; key: string | null }
const shared = JSON.parse(readFileSync(new URL('../../../schema/address-cases.json', import.meta.url), 'utf8')) as { version: number; cases: Case[] };

test('the site and the run make keys by the same version of the rules', () => {
  assert.equal(IDENTITY, shared.version);
});

test('every shared case gives the parts and the key the run gives', () => {
  assert.ok(shared.cases.length >= 20, 'the file holds the cases');
  for (const c of shared.cases) {
    const parts = addressParts(c.street, c.number, c.box);
    assert.deepEqual(parts, c.parts, `parts: ${c.why}`);
    assert.equal(addressKey(c.postcode, ...parts), c.key, `key: ${c.why}`);
  }
});

test('parts that are already parts stay as they are', () => {
  for (const c of shared.cases) assert.deepEqual(addressParts(...c.parts), c.parts, c.why);
});

test('parts made of awkward input are the same parts when made again', () => {
  // The run reads back what the site stored and parses it again: a second pass must change nothing.
  for (const written of (shared as unknown as { stable: Array<[string | null, string | null, string | null]> }).stable) {
    const once = addressParts(...written);
    assert.deepEqual(addressParts(...once), once, JSON.stringify(written));
  }
});

test('what still looks misread is what the run says does', () => {
  const cases = (shared as unknown as { misread: Array<{ street: string | null; number: string | null; is: boolean }> }).misread;
  assert.ok(cases.length > 10);
  for (const c of cases) assert.equal(looksMisread(c.street, c.number), c.is, JSON.stringify(c));
});
