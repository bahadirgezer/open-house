// The documents of the repository as pages of the online example (bench/markdown.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { anchor, html } from '../../bench/markdown.mjs';

test('headings, words, lists, tables and code become what they are, and nothing in them becomes a mark of its own', () => {
  assert.equal(html('# One `part`\n\nTwo **bold**\nwords & a [link](../README.md#run).', (at) => at.replace('..', 'https://code.test')),
    '<h1 id="one-part">One <code>part</code></h1>\n<p>Two <b>bold</b> words &amp; a <a href="https://code.test/README.md#run">link</a>.</p>');
  assert.equal(html('- one\n- two\n  goes on\n\n3. three\n4. four'), '<ul><li>one</li><li>two goes on</li></ul>\n<ol start="3"><li>three</li><li>four</li></ol>');
  assert.equal(html('| A | B |\n|---|---|\n| **x**<br>`y` | 1 |\n| z | 2 |\n\nafter'),
    '<div class="wide"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><b>x</b><br><code>y</code></td><td>1</td></tr><tr><td>z</td><td>2</td></tr></tbody></table></div>\n<p>after</p>');
  assert.equal(html('```python\nif a < 1:\n    print("**no**")\n```'), '<pre><code>if a &lt; 1:\n    print(&quot;**no**&quot;)</code></pre>');
  assert.equal(html('a <script>alert(1)</script> [x](javascript:1"2)'), '<p>a &lt;script&gt;alert(1)&lt;/script&gt; <a href="javascript:1&quot;2">x</a></p>');
});

test('the document on the parts comes out whole: every heading, every example, every link into it', () => {
  const text = readFileSync(new URL('../../docs/parts.md', import.meta.url), 'utf8'), page = html(text);
  const ids = new Set([...page.matchAll(/<h\d id="([^"]+)"/g)].map((m) => m[1]));
  assert.equal(ids.size, text.match(/^#{1,4} /gm)!.length - (text.match(/```[\s\S]*?```/g) ?? []).join('\n').split('\n').filter((l) => /^#{1,4} /.test(l)).length);
  for (const [, to] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(to!), `#${to}`);
  assert.equal(page.match(/<pre>/g)!.length, text.match(/^\s*```\w*\s*$/gm)!.length / 2);
  const words = page.replace(/<pre>[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>/g, '');
  assert.doesNotMatch(words, /`|\*\*|\]\(|^\||^#{1,4} /m, 'a mark that was not understood');
  assert.equal(anchor('What must be bought with the home'), 'what-must-be-bought-with-the-home');
});
