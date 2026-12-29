// What the site has to be told, and where it gets it (settings.mjs).

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { parseEnv } from 'node:util';
import { addressOf, fresh, settings } from './settings.mjs';

const root = mkdtempSync(join(tmpdir(), 'host-settings-'));
after(() => rmSync(root, { recursive: true }));

test('an address is one at which somebody can stay signed in', () => {
  for (const [given, its] of [['https://homes.example.org', 'https://homes.example.org'], ['https://Homes.example.org/', 'https://homes.example.org'], ['https://homes.example.org:8443', 'https://homes.example.org:8443'],
    ['http://localhost:8787', 'http://localhost:8787'], ['http://127.0.0.1:8787', 'http://127.0.0.1:8787'], ['http://homes.localhost', 'http://homes.localhost'], ['http://[::1]:8787', 'http://[::1]:8787']]) assert.equal(addressOf(given), its);
  for (const no of ['homes.example.org', 'localhost:8787', 'https://homes.example.org/there', 'https://me@homes.example.org', 'https://homes.example.org/?a=1', 'ftp://homes.example.org', '']) assert.throws(() => addressOf(no), { name: 'Stopped', message: /no address of a site/ }, no);
  for (const open of ['http://homes.example.org', 'http://192.168.1.4:8787', 'http://localhost.example.org']) assert.throws(() => addressOf(open), { name: 'Stopped', message: /only over https/ }, open);
});

test('a new site gets secrets of its own, which only you can read, and never in place of others', async () => {
  const at = join(root, 'new'), its = await fresh(at, 'https://homes.example.org/'), others = await fresh(join(root, 'other'), 'https://homes.example.org');
  assert.deepEqual(Object.keys(its), ['SITE_URL', 'SITE_PASSWORD', 'SESSION_SECRET', 'INGEST_TOKEN', 'VAPID_KEY']);
  for (const name of Object.keys(its).slice(1)) assert.notEqual(its[name], others[name], name);
  const key = JSON.parse(its.VAPID_KEY);
  assert.deepEqual([key.kty, key.crv, Object.keys(key).sort()], ['EC', 'P-256', ['crv', 'd', 'kty', 'x', 'y']]);
  assert.deepEqual(settings(at, {}), its, 'and they are read back as they were made');
  assert.deepEqual({ ...parseEnv(readFileSync(join(at, 'run.env'), 'utf8')) }, { HOUSE_SITE: 'https://homes.example.org', HOUSE_TOKEN: its.INGEST_TOKEN }, 'the run gets no password and no key');
  if (process.platform !== 'win32') for (const [path, mode] of [['', 0o700], ['site.env', 0o600], ['run.env', 0o600]]) assert.equal(statSync(join(at, path)).mode & 0o777, mode, path);
  await assert.rejects(fresh(at, 'https://homes.example.org'), { name: 'Stopped', message: /there already.*Nothing was changed/ });
  assert.deepEqual(settings(at, {}), its);
});

test('the environment goes before the file, and one that is empty counts for nothing', async () => {
  const at = join(root, 'both'), its = await fresh(at, 'https://homes.example.org');
  const now = settings(at, { SITE_URL: 'https://other.example.org', SITE_PASSWORD: '', MAIL_FROM: 'site@example.org', HOME: '/root' });
  assert.deepEqual(now, { ...its, SITE_URL: 'https://other.example.org', MAIL_FROM: 'site@example.org' });
});

test('what is missing is named, with what it is and where to put it', async () => {
  const at = join(root, 'half');
  assert.throws(() => settings(join(root, 'nothing'), {}), { name: 'Stopped', message: /without SITE_URL \(the address of the site\), SITE_PASSWORD \(your password\), SESSION_SECRET \(what signs the cookies\), INGEST_TOKEN \(the token of the run\), VAPID_KEY.*To make a new site:/ });
  const its = await fresh(at, 'https://homes.example.org');
  writeFileSync(join(at, 'site.env'), readFileSync(join(at, 'site.env'), 'utf8').replace(/^SESSION_SECRET=.*$/m, `SESSION_SECRET=''`));
  assert.throws(() => settings(at, {}), (err) => /^The site does not start without SESSION_SECRET \(what signs the cookies\)\. Put it in .*site\.env or in the environment\.$/.test(err.message) && !Object.values(its).some((secret) => err.message.includes(secret)));
});
