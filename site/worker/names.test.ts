// One rule for every name: a hunt's, under 10 characters,
// and a person's, up to 30. The run reads the same fixture through its own clean_name
// (tests/test_names.py), so the two sides agree on every name.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanName, HUNT_NAME, PERSON_NAME } from './names.ts';

const FIXTURE = JSON.parse(readFileSync(new URL('../../tests/fixtures/names.json', import.meta.url), 'utf8')) as {
  most: number; good: string[]; bad: Array<{ name: string; refused: string }>;
};

test('every good name passes, as written', () => {
  for (const name of FIXTURE.good) assert.deepEqual(cleanName(name, FIXTURE.most), { name }, name);
  assert.deepEqual(cleanName('Mom  &  Dad', PERSON_NAME), { name: 'Mom & Dad' }, 'a run of spaces is one');
  assert.deepEqual(cleanName('  Lisa ', PERSON_NAME), { name: 'Lisa' }, 'spaces at either end go');
});

test('every bad name is refused with its words', () => {
  for (const { name, refused } of FIXTURE.bad) assert.deepEqual(cleanName(name, FIXTURE.most), { refused }, JSON.stringify(name));
  assert.deepEqual(cleanName('Mom & Dads', HUNT_NAME), { refused: 'At most 9 characters.' }, 'a hunt\'s name is under 10 characters');
});

test('a decomposed ë is the composed one', () => {
  assert.deepEqual(cleanName('Zoë', PERSON_NAME), { name: 'Zoë' });
});

test('length counts code points', () => {
  const name = `${'a'.repeat(29)}\u{1d400}`;   // 30 characters, the last a letter outside the BMP (2 UTF-16 units)
  assert.equal(name.length, 31);
  assert.deepEqual(cleanName(name, PERSON_NAME), { name });
  assert.deepEqual(cleanName(`${name}a`, PERSON_NAME), { refused: 'At most 30 characters.' });
});
