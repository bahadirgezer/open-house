// The site's settings for Cloudflare, for the tests that hold a line of them: wrangler.jsonc, which a deploy goes by, and
// wrangler.example.jsonc, which a new site's settings are made of. Of the two, those that are here.

import { existsSync, readFileSync } from 'node:fs';

export const WRANGLER: Array<{ name: string; text: string }> = ['wrangler.jsonc', 'wrangler.example.jsonc']
  .map((name) => ({ name, file: new URL(`../../${name}`, import.meta.url) })).filter(({ file }) => existsSync(file))
  .map(({ name, file }) => ({ name, text: readFileSync(file, 'utf8') }));
if (!WRANGLER.length) throw new Error('the site has no settings for Cloudflare: neither wrangler.jsonc nor wrangler.example.jsonc');
