import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL, HOME, readFilters } from './filters.ts';

test('both lists start with the homes still for sale: not under option, not gone', () => {
  for (const screen of [HOME, ALL]) {
    const f = readFilters(new URLSearchParams(), screen);
    assert.ok(typeof f !== 'string');
    assert.deepEqual(f.status, ['for_sale'], screen.path);
    const all = readFilters(new URLSearchParams('status='), screen);   // he can still clear it and see every home
    assert.ok(typeof all !== 'string');
    assert.deepEqual(all.status, []);
  }
});

test('the filters are read, checked and written back, so a filtered list is still one URL', async () => {
  const { query } = await import('./filters.ts');
  const url = 'where=around_mechelen&station=3&kwh=250&condition=ready&sort=per_m2';
  const f = readFilters(new URLSearchParams(url), ALL);
  assert.ok(typeof f !== 'string');
  assert.deepEqual([f.where, f.near, f.kwh, f.condition, f.sort], [['around_mechelen'], [['station', 3]], 250, 3, 'per_m2'], 'the station of an older address, until forPlaces knows the hunt\'s Station');
  assert.equal(query(f, ALL), `/all?${url}`);
  const other = readFilters(new URLSearchParams('condition=not_a_renovation&sort=longest&epc=C'), ALL);
  assert.ok(typeof other !== 'string');
  assert.equal(query(other, ALL), '/all?epc=C&condition=not_a_renovation&sort=longest');
  assert.equal(query(readFilters(new URLSearchParams('sort=station'), ALL) as Exclude<ReturnType<typeof readFilters>, string>, ALL), '/all?sort=station');
  for (const bad of ['where=x', 'station=0', 'kwh=0', 'condition=2', 'sort=nearest']) assert.equal(typeof readFilters(new URLSearchParams(bad), ALL), 'string', bad);
  // A place's, by its id alone: read and written back; whether the hunt has it, forPlaces says.
  const near = readFilters(new URLSearchParams('near.pl_abcdef=2&near.pl_ghijklmn=12&sort=near.pl_abcdef'), ALL);
  assert.ok(typeof near !== 'string');
  assert.deepEqual([near.near, near.sort], [[['pl_abcdef', 2], ['pl_ghijklmn', 12]], 'near.pl_abcdef']);
  assert.equal(query(near, ALL), '/all?near.pl_abcdef=2&near.pl_ghijklmn=12&sort=near.pl_abcdef');
  for (const bad of ['near.pl_abcdef=0', 'near.pl_abcdef=51', 'near.pl_abcdef=2.5', 'near.pl_abcdef=2km', 'near.pl_ABCDEF=2', 'near.pl_ab=2', 'near.school=2', 'sort=near.school', 'sort=near.']) {
    assert.equal(typeof readFilters(new URLSearchParams(bad), ALL), 'string', bad);
  }
});

test('Where takes several places, each once, Anywhere sending none, and writes them back in his order', async () => {
  const { query } = await import('./filters.ts');
  const f = readFilters(new URLSearchParams('where=&where=mechelen&where=around_brussels&where=mechelen'), ALL);
  assert.ok(typeof f !== 'string');
  assert.deepEqual(f.where, ['mechelen', 'around_brussels']);
  assert.equal(query(f, ALL), '/all?where=mechelen&where=around_brussels');
  assert.equal(typeof readFilters(new URLSearchParams('where=mechelen&where=paris'), ALL), 'string');
});

test('a place on the sheet may send as many postcodes as a search holds', () => {
  const of = (n: number) => new URLSearchParams(Array.from({ length: n }, (_, i): [string, string] => ['postcode', String(9000 + i)]));
  assert.notEqual(typeof readFilters(of(60), ALL), 'string');
  assert.equal(readFilters(of(61), ALL), 'too many values for postcode');
});
