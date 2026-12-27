import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAIL_FROM, SITE, siteName, useAddress } from './site-address.ts';
import { SITE as inPushes } from '../push.ts';

test('the Worker’s variables say where the site is, for every link and sentence from then on', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const [site, from] = [SITE, MAIL_FROM];
  useAddress({});
  assert.deepEqual([SITE, MAIL_FROM], [site, from], 'not set: what the file says stands');
  useAddress({ SITE_URL: 'https://homes.example/', MAIL_FROM: 'homes@homes.example' });
  assert.deepEqual([SITE, inPushes, siteName(), MAIL_FROM], ['https://homes.example', 'https://homes.example', 'homes.example', 'homes@homes.example']);
  useAddress({ SITE_URL: 'http://localhost:8787' });
  assert.equal(SITE, 'http://localhost:8787', 'a Worker run on this computer');
  assert.equal(said.mock.callCount(), 0);
  for (const wrong of ['homes.example', 'javascript:alert(1)']) useAddress({ SITE_URL: wrong });
  assert.equal(SITE, 'http://localhost:8787');
  assert.equal(said.mock.callCount(), 2, 'said, and the site goes on');
  useAddress({ SITE_URL: site, MAIL_FROM: from });
  assert.deepEqual([SITE, MAIL_FROM], [site, from]);
});
