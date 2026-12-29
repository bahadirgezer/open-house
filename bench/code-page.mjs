// The page /python of the online example: docs/parts.md of the repository, for somebody who looks for code that scores listings or reads property ads. It is made from the document itself, so that the page says what the document says,
// and what the document says is run by a test (tests/test_parts.py). A link into the repository goes to its page there.

import parts from '../docs/parts.md';
import { html } from './markdown.mjs';
import { CODE, maker, openPage, policyOf, ways } from './open-page.mjs';

export const TITLE = 'Score and rank property listings in Python with AI',
  WORDS = 'Score your own property listings with an AI model, from JSON, CSV or Python. Find compulsory extras, match ads of one home and estimate hours of sun.';

const STYLE = `
main{max-width:48rem}h2{margin-top:48px}code{font:.9em ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--wash);border-radius:4px;padding:1px 4px}
pre{white-space:pre;overflow-x:auto}pre code{font:inherit;padding:0;background:none}
.wide{overflow-x:auto;margin:0 0 16px}table{border-collapse:collapse;font-size:.9375rem;min-width:40rem}th,td{text-align:left;vertical-align:top;padding:10px 14px 10px 0;border-bottom:1px solid var(--line)}th{color:var(--soft);font-weight:600}`;

/** Where a link of the document leads from this page: into the page itself, to another site, or to a file of the repository. */
export const from = (repo) => (at) => (/^(?:#|[a-z]+:)/i.test(at) ? at : new URL(at, `${repo}/blob/main/docs/`).href);

/** The page, and the policy that goes with it. */
export const codePage = (repo) => ({ policy: policyOf(), html: openPage({ title: TITLE, style: STYLE, body: `${ways(repo, CODE)}\n${html(parts, from(repo))}\n<footer>${maker(repo)}</footer>` }) });
