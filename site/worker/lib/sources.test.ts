import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BY_MAIL, gives, REGISTRY, SOURCE_LABEL, SOURCES, UNCOUNTED } from './sources.ts';

test('the site and the program know the same property sites', () => {
  assert.deepEqual(REGISTRY, JSON.parse(readFileSync(new URL('../../../schema/sources.json', import.meta.url), 'utf8')).sources);
});

test('what a page and a rule ask of the list is what the list says', () => {
  for (const [i, s] of REGISTRY.entries()) {
    assert.deepEqual([SOURCES[i], SOURCE_LABEL[s.name]], [s.name, s.label]);
    assert.deepEqual([BY_MAIL.includes(s.name), UNCOUNTED.includes(s.name)], [s.by_mail === true, s.uncounted === true], s.name);
    for (const [field, n] of Object.entries(s.gives ?? {})) assert.equal(gives(s.name, field), n);
    assert.equal(gives(s.name, 'no fact'), 100);
  }
  assert.equal(gives('site-a', 'lat'), 100, 'a site the list does not have is held to all');
});
