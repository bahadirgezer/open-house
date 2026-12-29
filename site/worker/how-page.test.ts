// The page that shows in one picture how Open House works (bench/how-page.mjs), against the flowchart in README.md that it is drawn after. Where its boxes lead is held by example-pages.test.ts.
// Then the two pictures that are files (bench/how-picture.mjs), against their boxes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import '../../bench/public-files.mjs';

const { ARROWS, BOXES, howPage, TITLE, WORDS } = await import('../../bench/how-page.mjs') as { ARROWS: Array<[string, string, string?]>; BOXES: Array<Array<[string, number, string, string]>>; howPage: (repo: string) => { html: string; policy: string }; TITLE: string; WORDS: string };
const { maker } = await import('../../bench/open-page.mjs'), { drawing, PICTURES, sumOf } = await import('../../bench/how-picture.mjs');
const root = new URL('../../', import.meta.url), REPO = 'https://github.com/some-one/house', { html, policy } = howPage(REPO), shown = BOXES.flat();
/** A file of the repository. */
const fileAt = (path: string) => new URL(path, root);
const wordsOf = (text: string) => text.replace(/<[^>]*>/g, ' ').replaceAll('’', "'").toLowerCase().match(/[\w']+/g) ?? [];

test('its boxes and arrows are those of the first flowchart in the README, or fewer, and say nothing that the flowchart does not say', () => {
  const chart = /```mermaid\n([^]*?)```/.exec(readFileSync(fileAt('README.md'), 'utf8'))![1]!, says = new Map([...chart.matchAll(/(\w+)\[([^\]]+)\]/g)].map((m) => [m[1]!, wordsOf(m[2]!)]));
  const arrows = new Map([...chart.matchAll(/^ *(\w+)(?:\[[^\]]+\])? -->(?:\|([^|]+)\|)? (\w+)/gm)].map((m) => [`${m[1]} ${m[3]}`, wordsOf(m[2] ?? '')]));
  assert.ok(says.size > 10 && arrows.size > 10);
  /** Some words may be left out. None is new, and none stands elsewhere. */
  const among = (few: string[], all: string[] = []) => all.reduce((n, word) => n + Number(word === few[n]), 0) === few.length;
  for (const [name, , words] of shown) { assert.ok(among(wordsOf(words), says.get(name)), `“${words}” and the README’s “${says.get(name)?.join(' ')}”`); assert.ok(wordsOf(words).length <= 5, words); }
  // Every arrow of the flowchart between two boxes that are here, and no other.
  const here = new Map(shown.map(([name, x]) => [name, { x, y: BOXES.findIndex((row) => row.some(([its]) => its === name)) }]));
  assert.deepEqual(ARROWS.map(([from, to]) => `${from} ${to}`).sort(), [...arrows.keys()].filter((key) => key.split(' ').every((name) => here.has(name))).sort());
  for (const [from, to, when = ''] of ARROWS) {
    const of = arrows.get(`${from} ${to}`)!, [a, b] = [here.get(from)!, here.get(to)!];
    assert.ok(among(wordsOf(when), of) && !when === !of.length, `“${when}” and the README’s “${of.join(' ')}”`);
    assert.ok(b.y - a.y === 1 ? Math.abs(b.x - a.x) <= 1 : b.y === a.y && b.x - a.x === 1, `${from} to ${to} would run through a box or against the others`);
  }
  // And the page draws them all, in the order in which they are read.
  assert.deepEqual([...html.matchAll(/<a style="grid-column:(\d)" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[3], m[2]]), shown.map(([, x, words, to]) => [String(2 * x + 1), words, to]));
  assert.equal(html.match(/<use /g)!.length, ARROWS.length); for (const [, , when] of ARROWS) if (when) assert.ok(html.includes(`<small>${when}</small>`), when);
});

test('it loads nothing from anywhere, runs no script, and says all it says in under 120 words', () => {
  assert.equal(policy, "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.doesNotMatch(html, /<script|<img|<iframe|<object|\ssrc=|\son\w+=|javascript:|@import|@font-face|url\(/); assert.deepEqual([...html.matchAll(/<link [^>]*href="([^"]+)"/g)].map((m) => m[1]), ['/icon.svg']);
  for (const [, to] of html.matchAll(/<use href="([^"]+)"/g)) assert.ok(html.includes(` id="${to!.slice(1)}"`), 'an arrow’s head is on the page itself');
  const outside = (part: string) => [...new Set([...part.matchAll(/<a [^>]*href="([^/"][^"]*)"/g)].map((m) => m[1]))]; assert.deepEqual(outside(html), outside(maker(REPO)), 'it leads nowhere else but to the code and who made it');
  const said = wordsOf(/<main>([^]*)<\/main>/.exec(html)![1]!); assert.ok(said.length < 120, `${said.length} words`); assert.ok(TITLE.length < 60 && WORDS.length < 160, 'they fit in a search result');
  assert.equal(html.match(/<h\d/g)!.length, 1); for (const [drawing] of html.matchAll(/<svg (?!viewBox)[^>]*>/g)) assert.match(drawing, /aria-hidden="true"/, 'a screen reader hears the words alone');
});

test('each picture that is a file is 1280 pixels wide and no older than its boxes', () => {
  const drawn = JSON.parse(readFileSync(fileAt('docs/pictures/drawn.json'), 'utf8')); assert.deepEqual(Object.keys(drawn).sort(), Object.keys(PICTURES).sort());
  for (const file of Object.keys(PICTURES)) {
    const png = readFileSync(fileAt(file)); assert.equal(png.toString('latin1', 1, 4), 'PNG'); assert.equal(png.readUInt32BE(16), 1280);
    assert.deepEqual(drawn[file], { file: sumOf(png), boxes: sumOf(drawing(file)) }, `${file} is older than its boxes: make it again with bench/how-picture.mjs`);
  }
});

test('the README of the skill begins with a flowchart that has the boxes of its picture, and a page of the documents shows the picture', () => {
  const picture = 'docs/pictures/grade-a-home.png', chart = readFileSync(fileAt('plugins/open-house/README.md'), 'utf8').split('\n\n')[2]!; assert.match(chart, /^```mermaid\nflowchart /);
  const [boxes, arrows] = PICTURES[picture] as [Array<Array<[string, number, string]>>, string[][]], flat = (its: string) => its.replaceAll('<br/>', ' ').replace(/\s+/g, ' ');
  for (const [name, , words] of boxes.flat()) assert.ok(flat(chart).includes(`${name}[${flat(words)}]`), `“${words}” is not in the flowchart`);
  for (const [from, to] of arrows) assert.match(chart, new RegExp(`^  ${from}(\\[[^\\]]+\\])? --> ${to}\\b`, 'm')); assert.equal(chart.match(/-->/g)!.length, arrows.length);
  assert.match(readFileSync(fileAt('docs/any-ai.md'), 'utf8'), /^!\[[^\]]{100,}\]\(pictures\/grade-a-home\.png\)$/m);
});
