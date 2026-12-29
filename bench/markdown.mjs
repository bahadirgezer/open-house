// The Markdown of this repository's own documents as HTML, for the pages of the online example that show one (bench/code-page.mjs). It knows what those documents use and nothing else:
// headings, paragraphs, lists, tables, fenced code, and inside a line `code`, **bold**, links and <br>. What it does not know it leaves standing as text, and site/worker/markdown.test.ts then says so.

import { esc } from '../site/worker/lib/html.ts';

/** A heading's anchor, as GitHub makes it, so that a link into the document works on both. */
export const anchor = (heading) => heading.toLowerCase().replace(/<[^>]+>|[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

/** One line's marks. `to`: turns a link's address into the one for this page. */
function inline(text, to) {
  const kept = [], keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const marked = text
    .replace(/`([^`]+)`/g, (_, code) => keep(`<code>${esc(code)}</code>`))
    .replace(/<br>/g, () => keep('<br>'))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, words, at) => `${keep(`<a href="${esc(to(at))}">`)}${words}${keep('</a>')}`);
  return esc(marked).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\u0000(\d+)\u0000/g, (_, n) => kept[Number(n)]);
}

/** The document as HTML. `to` gets each link's address as it is written, and gives the one that stands on the page. */
export function html(text, to = (at) => at) {
  const lines = text.replace(/\r/g, '').trim().split('\n'), out = [], say = (line) => inline(line.trim(), to);
  const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map(say);
  for (let i = 0; i < lines.length;) {
    const line = lines[i], fence = /^(\s*)```(\w*)\s*$/.exec(line), head = /^(#{1,4}) (.+)$/.exec(line), item = /^(?:([-*])|\d+\.) /.exec(line);
    if (fence) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```\s*$/.test(lines[i]); i++) code.push(lines[i].startsWith(fence[1]) ? lines[i].slice(fence[1].length) : lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); i++;
    } else if (head) {
      const level = head[1].length;
      out.push(`<h${level} id="${anchor(head[2])}">${say(head[2])}</h${level}>`); i++;
    } else if (/^\|/.test(line) && /^\|[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '')) {
      const row = (text, cell) => `<tr>${cells(text).map((c) => `<${cell}>${c}</${cell}>`).join('')}</tr>`, rows = [];
      for (i += 2; i < lines.length && /^\|/.test(lines[i]); i++) rows.push(row(lines[i], 'td'));
      out.push(`<div class="wide"><table><thead>${row(line, 'th')}</thead><tbody>${rows.join('')}</tbody></table></div>`);
    } else if (item) {
      const one = item[1] ? /^[-*] (.*)$/ : /^\d+\. (.*)$/, items = [];
      for (; i < lines.length; i++) {
        const starts = one.exec(lines[i]), goesOn = /^\s{2,}(\S.*)$/.exec(lines[i]);
        if (starts) items.push(starts[1]); else if (goesOn) items[items.length - 1] += ` ${goesOn[1]}`; else break;
      }
      const list = items.map((t) => `<li>${say(t)}</li>`).join(''), first = Number.parseInt(line, 10);
      out.push(item[1] ? `<ul>${list}</ul>` : `<ol${first === 1 ? '' : ` start="${first}"`}>${list}</ol>`);
    } else if (!line.trim()) { i++; } else {
      const words = [];
      for (; i < lines.length && lines[i].trim() && !/^(#{1,4} |\s*```|\||[-*] |\d+\. )/.test(lines[i]); i++) words.push(lines[i].trim());
      if (!words.length) words.push(lines[i++]);      // a line that only looks like the start of something
      out.push(`<p>${say(words.join(' '))}</p>`);
    }
  }
  return out.join('\n');
}
