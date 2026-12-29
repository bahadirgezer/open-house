// The page on one flat for three buyers (bench/one-flat.mjs) against the files that it is made from: the ads, the wishes and the saved answers of the judges. Nothing on it is typed in by hand.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import '../../bench/public-files.mjs';

const { question, STORY, story } = await import('../../bench/example-pages.mjs');
const { flat, printed, python, TITLE, WORDS } = await import('../../bench/one-flat.mjs');
const root = new URL('../../', import.meta.url), REPO = 'https://github.com/some-one/house';
/** A file of the example. */
const read = (path: string) => readFileSync(new URL(path, root), 'utf8'), json = (path: string) => JSON.parse(read(path));
const plain = (html: string) => html.replace(/<style>[^]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const { html, policy } = story(REPO), said = plain(html), amount = (n: number) => `€${String(n).replace(/(\d{3})$/, ',$1')}`;

test('what changed in the ad stands there word for word, with the days, the prices and what has to be paid', () => {
  const { names, listings, events } = json('examples/look/hunt.json'), id = Object.keys(names).find((k) => names[k] === '14-bright-flat')!;
  const [old, now] = listings.filter((l: { property_id: string }) => l.property_id === id).sort((a: { first_seen: number }, b: { first_seen: number }) => a.first_seen - b.first_seen), changed = events.find((e: { property_id: string; kind: string }) => e.property_id === id && e.kind === 'description');
  const after = JSON.parse(old.data).description as string, before = changed.old as string, [first, second] = [...html.matchAll(/<blockquote lang="nl">([^<]*)<\/blockquote>/g)].map((m) => m[1]!);
  assert.ok(before.includes(first!) && !after.includes(first!), 'the first sentence is gone from the ad'); assert.ok(after.includes(second!) && !before.includes(second!), 'the second took its place');
  const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' });
  assert.ok(said.indexOf(day(old.first_seen)) < said.indexOf(first!) && said.indexOf(first!) < said.indexOf(day(changed.at)) && said.indexOf(day(changed.at)) < said.indexOf(second!));
  assert.equal(Math.round((changed.at - old.first_seen) / 864e5), 9); assert.match(said, /Nine days later one sentence in it changed\. The asking price stayed the same\./);
  assert.ok(!events.some((e: { property_id: string; kind: string }) => e.property_id === id && e.kind === 'price')); assert.equal(old.price, now.price);
  // What has to be paid: the price, and the space once it must be bought. Its price is in the sentence itself.
  const space = Number(/€ ([\d.]+)\)/.exec(second!)![1]!.replace('.', '')), row = (name: string) => [...html.matchAll(new RegExp(`<dt>${name}[^<]*</dt><dd>([^<]*)</dd>`, 'g'))].map((m) => m[1]);
  assert.deepEqual(row('Asking price'), [amount(old.price), amount(old.price)]); assert.deepEqual(row('What you pay'), [amount(old.price), amount(old.price + space)]);
  assert.deepEqual([flat.before.must, flat.after.must], [false, true]);
  // And the English of both is what the answer key says they mean.
  const key = read('examples/answer-key.toml'), english = [...said.matchAll(/In English: “([^”]+)\.”/g)].map((m) => m[1]!);
  assert.equal(english.length, 2); for (const [n, words] of [first!, second!].entries()) assert.ok(key.includes(`"${words.replace(/\.$/, '')}", en = "${english[n]}"`), words);
});

test('each buyer has the answer that was saved for them, whole, and wishes in their own words', () => {
  const beside = json('examples/look/searches.json').searches as Array<{ hunt: { id: string }; guidance: string }>, flowing = (t: string) => t.replaceAll('**', '').replace(/\s+/g, ' ');
  const buyers = [['Lena and Tom', 'examples/results', json('examples/look/hunt.json').guidance], ['Robin', 'examples/searches/robin/results', beside.find((s) => s.hunt.id === 'h_robin00000')!.guidance], ['Nele and Wout', 'examples/searches/nele-and-wout/results', beside.find((s) => s.hunt.id === 'h_nelewout00')!.guidance]] as const;
  const cards = [...html.matchAll(/<li><h3>([^<]+)<small>[^]*?(?=<li><h3>|<\/ul>\n<p>A second judge)/g)]; assert.deepEqual(cards.map((m) => m[1]), buyers.map(([who]) => who));
  for (const [n, [who, folder, wishes]] of buyers.entries()) {
    const card = cards[n]![0], { tier, score, why } = json(`${folder}/14-bright-flat.json`).verdicts.at(-1).verdict, its = plain(card);
    assert.match(card, new RegExp(`<p class="score ${tier}"><b>${score}</b> ${tier[0].toUpperCase()}${tier.slice(1)}</p>`), who); assert.ok(its.includes(` ${why} `), who);
    assert.ok(said.includes(`${score} ${n ? '' : 'out of 100 '}for ${who} (${tier})`), `${who} in the first lines`); assert.match(WORDS, new RegExp(`\\b${score}\\b`));
    const quotes = [...its.matchAll(/“([^”]+)”/g)].map((m) => m[1]!); assert.ok(quotes.length >= 2, who);
    for (const q of quotes) assert.ok(flowing(wishes).includes(q), `${who} never wrote “${q}”`);
  }
  // The first judge of an opportunity is named too: who it was, and what it said.
  const [once, then] = json('examples/results/14-bright-flat.json').verdicts; assert.ok(said.includes(`gave the flat ${once.verdict.score}.`) && said.includes(`gave it ${then.verdict.score}, and that counts`));
});

test('what decided it, on the first page, is what the judge said and what the buyer wrote', () => {
  const [lena, robin, nele] = [...question(REPO).matchAll(/<small>([^<]+)<\/small><\/a>/g)].map((m) => m[1]!), why = (folder: string) => json(`${folder}/14-bright-flat.json`).verdicts.at(-1).verdict.why as string;
  const wrote = json('examples/look/hunt.json').guidance as string, hopes = json('examples/look/searches.json').searches as Array<{ hunt: { id: string }; guidance: string }>;
  assert.equal(lena, 'Two bedrooms, 1.0 km from the station, and within the €380,000 they can pay.'); assert.match(why('examples/results'), /2 beds, 1\.0 km to station, €361,000 with required parking/); assert.match(wrote, /€380,000 is the most we can pay/);
  assert.equal(robin, 'High energy use, 387 kWh/m² a year, and €31,000 more than Robin hopes to pay.'); assert.match(why('examples/searches/robin/results'), /387 kWh\/m² and €361,000 with compulsory parking, over €330,000/);
  assert.match(hopes.find((s) => s.hunt.id === 'h_robin00000')!.guidance, /Under 180 kWh\/m² a year is what I hope for/);
  assert.equal(nele, 'They want a house with a garden. A flat only counts under €300,000.'); assert.match(why('examples/searches/nele-and-wout/results'), /a flat only counts for you under €300,000/); assert.match(hopes.find((s) => s.hunt.id === 'h_nelewout00')!.guidance, /A house with a garden/);
});

test('on a wide screen the first page has the two versions of the sentence, as the page on the flat has them', () => {
  const first = question(REPO); for (const v of [flat.before, flat.after]) assert.ok(first.includes(`“${v.english}” <small lang="nl">${v.said}</small>`), v.said);
});

test('both pages say of the flat what the list of the example homes says: it is made after a real one', () => {
  assert.match(read('examples/README.md'), /\| The bright flat, made after a real one \|/); for (const shown of [question(REPO), html]) assert.ok(shown.includes('The flat is made after a real one, with its details changed. The buyers are made up.'));
});

test('no price, score or date of the flat is written in the code of the page, but for the English of one sentence', () => {
  const code = readFileSync(new URL('bench/one-flat.mjs', root), 'utf8').split('\n').filter((line) => !/^(?:const ENGLISH|\/\/|\/\*\*| \*)/.test(line)).join('\n').replaceAll('14-bright-flat', '');
  assert.deepEqual(code.match(/(?<![\d.])(?:342|361|19|380|330|31|300|387|78|81|48|14|1988|86)(?!\d|rem|px).{0,20}|November|December|staanplaats/g) ?? [], []);
});

test('the page is plain HTML: no script, nothing from elsewhere, headings in order, and it says once that the homes are made up', () => {
  assert.doesNotMatch(html, /<script|\son\w+=|javascript:/); assert.equal(policy, "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  for (const [, src] of html.matchAll(/ src="([^"]*)"/g)) assert.match(src!, /^\/photos\/\d+\/1\.jpg$/); assert.doesNotMatch(html, /@import|url\(/);
  const levels = [...html.matchAll(/<h(\d)/g)].map((m) => Number(m[1])); assert.equal(levels.filter((n) => n === 1).length, 1); assert.equal(levels[0], 1);
  for (const [n, level] of levels.entries()) assert.ok(level <= (levels[n - 1] ?? 0) + 1, `heading ${n}`);
  assert.equal(said.split('Made-up homes. Nothing here is for sale.').length, 2); assert.ok(html.includes(`<title>${TITLE}</title>`));
  assert.deepEqual([...new Set([...html.matchAll(/href="(https?:[^"]*)"/g)].map((m) => m[1]))], [REPO, 'https://bgezer.com'], 'and it leads nowhere but to the code and who made it');
  assert.ok(html.includes('href="/grade-a-home"') && html.includes('href="/python"')); assert.ok(!html.includes(`href="${STORY}"`), 'nor to itself');
  // Before the code has an address nothing of it is named. On somebody's own computer the ways are commands and files.
  const hidden = story('').html, here = story('', true).html; for (const page of [hidden, here]) assert.doesNotMatch(page, /href="(?:https?:|\/grade-a-home|\/python)/);
  assert.doesNotMatch(hidden, /<pre>/); assert.match(here, /uv run python -m house try <span>--new my-homes\/first/);
});

test('the lines of Python on the page print what stands under them', (t) => {
  const [, shown, prints] = /<pre>(from house[^]*?)<\/pre><p>They print:<\/p><pre>([^<]*)<\/pre>/.exec(html)!; assert.equal(plain(shown!).trim(), python.replace(/\s+/g, ' ')); assert.equal(prints, printed);
  const ran = spawnSync('python3', ['-c', 'import sys\nif sys.version_info < (3, 11): sys.exit(9)\n' + python], { cwd: root, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }, encoding: 'utf8' });
  if (ran.error || ran.status === 9) return t.skip('no Python 3.11 or later here');
  assert.equal(ran.stdout.trim(), printed, ran.stderr);
});
