// The page on the code of the online example (bench/code-page.mjs): the document of the repository, with its links leading there.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import '../../bench/public-files.mjs';

const { codePage, from, TITLE, WORDS } = await import('../../bench/code-page.mjs');
const REPO = 'https://github.com/bahadirgezer/open-house';

test('the page is the document, with every link into the repository leading to a file that is there', () => {
  const { html, policy } = codePage(REPO);
  assert.match(html, /<h1 id="score-and-rank-property-listings-in-python">/);
  assert.match(html, /from house\.grade import rank/);
  assert.match(html, /from house\.ads import cost/);
  assert.match(policy, /default-src 'none'/);
  assert.doesNotMatch(html, /<script/, 'the page needs none');
  const files = [...html.matchAll(/href="https:\/\/github\.com\/bahadirgezer\/open-house\/blob\/main\/([^"#]+)/g)].map((m) => m[1]!);
  assert.ok(files.length > 3);
  for (const file of files) assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
  assert.deepEqual(['#a', 'https://x.test/', '../README.md#run', 'hunt.md'].map(from(REPO)), ['#a', 'https://x.test/', `${REPO}/blob/main/README.md#run`, `${REPO}/blob/main/docs/hunt.md`]);
});

test('its title and its words fit in a search result', () => {
  assert.ok(TITLE.length <= 60, `${TITLE.length}`);
  assert.ok(WORDS.length <= 160, `${WORDS.length}`);
});
