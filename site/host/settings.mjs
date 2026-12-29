// What the site has to be told: its address and four secrets, and a few things it can do without (worker/env.ts). Each comes from the environment,
// or from the file site.env in the site's folder. `fresh` makes that file, with secrets of its own.

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { Stopped } from './data.mjs';

const NEEDED = { SITE_URL: 'the address of the site', SITE_PASSWORD: 'your password', SESSION_SECRET: 'what signs the cookies', INGEST_TOKEN: 'the token of the run', VAPID_KEY: 'the key that signs the pushes' };
const MORE = ['MAIL_FROM', 'NTFY_TOPIC', 'NTFY_TOKEN', 'NTFY_URL', 'NTFY_WAIT_MS', 'ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_ACCOUNT_ID'];
export const FILE = 'site.env', RUN = 'run.env', PORT = 8787;

/** The address as the site is known by it. Stops when a browser could not stay signed in there: it keeps the site's cookie over https, or on the computer itself. */
export function addressOf(text) {
  const at = URL.canParse(text) ? new URL(text) : null;
  if (!at || !/^https?:$/.test(at.protocol) || at.pathname !== '/' || at.search || at.hash || at.username) throw new Stopped(`${text} is no address of a site. Give one like https://homes.example.org, or http://localhost:${PORT}`);
  if (at.protocol === 'http:' && !/^(?:localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/.test(at.hostname)) {
    throw new Stopped(`Nobody can sign in at ${at.origin}: a browser keeps the sign-in only over https, or at http://localhost on the computer itself. Put a proxy with a certificate in front, as docs/deploy.md says, and give the address that begins with https://`);
  }
  return at.origin;
}

/** The settings of the site in `folder`. Stops when one that it needs is not there, or is empty. */
export function settings(folder, environment = process.env) {
  const file = join(folder, FILE), held = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const its = Object.fromEntries([...Object.keys(NEEDED), ...MORE].map((name) => [name, environment[name]?.trim() ? environment[name] : held[name]]).filter(([, value]) => value?.trim()));
  const gone = Object.keys(NEEDED).filter((name) => !its[name]);
  if (gone.length) {
    throw new Stopped(`The site does not start without ${gone.map((name) => `${name} (${NEEDED[name]})`).join(', ')}. `
      + (existsSync(file) ? `Put ${gone.length > 1 ? 'them' : 'it'} in ${file} or in the environment.` : `Neither the environment nor ${file} has ${gone.length > 1 ? 'them' : 'it'}. To make a new site: node site/host/serve.mjs new https://YOUR-ADDRESS`));
  }
  its.SITE_URL = addressOf(its.SITE_URL);
  return its;
}

/** A new site's settings, written so that only you can read them: the four secrets for the site, and for the run no more than the address and its token. Never over a file that is there. */
export async function fresh(folder, address) {
  const origin = addressOf(address), file = join(folder, FILE);
  if (existsSync(file)) throw new Stopped(`${file} is there already, with the secrets of a site. Nothing was changed.`);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, d, x, y } = await crypto.subtle.exportKey('jwk', privateKey);
  const its = { SITE_URL: origin, SITE_PASSWORD: randomBytes(18).toString('base64url'), SESSION_SECRET: randomBytes(32).toString('hex'), INGEST_TOKEN: randomBytes(32).toString('hex'), VAPID_KEY: JSON.stringify({ kty, crv, d, x, y }) };
  const lines = (values) => Object.entries(values).map(([name, value]) => `${name}='${value}'\n`).join('');
  writeFileSync(join(folder, RUN), lines({ HOUSE_SITE: origin, HOUSE_TOKEN: its.INGEST_TOKEN }), { mode: 0o600 });
  writeFileSync(file, lines(its), { mode: 0o600, flag: 'wx' });      // last: it says that all of it is there
  return its;
}
