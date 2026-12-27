// A row names the station whole, but for a trailing " station": two towns can each have a "Central", and a list may hold both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rideMark } from './draw.ts';

/** What the row writes beside the line, after the kilometres. */
const named = (station: string) => /<span[^>]*>[^<]*km ([^<]*)<\/span><\/span>$/.exec(rideMark({ km: 2, station }, 4))?.[1];

test('the mark of the ride names a town\'s station whole, whichever town it is', () => {
  for (const name of ['Brussels-Central', 'Antwerp-Central', 'Ghent-Dampoort', 'Sint-Niklaas']) assert.equal(named(name), name);
});

test('a trailing "station" is left out', () => {
  assert.equal(named('Mechelen station'), 'Mechelen');
});
