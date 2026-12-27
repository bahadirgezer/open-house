// The forms of a home's page can be pressed and read. A rule for the numbers on the map (.nt) once matched the block of notes as well: its pointer
// was off and its type 11 px. No test saw it, since each reads the page or the style as text, and posts its form itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, testDb } from '../lib/testdb.ts';

interface El { tag: string; classes: string[]; attrs: Record<string, string>; up: El | null }
const VOID = /^(?:area|br|circle|hr|img|input|link|meta|path|rect|source|use)$/;

/** The elements of a page, each with the one it stands in. */
function elements(html: string): El[] {
  const all: El[] = [];
  let open: El | null = null;
  for (const [, close, tag, said = '', self] of html.replace(/<(script|style)\b[^]*?<\/\1>|<!--[^]*?-->/g, '').matchAll(/<(\/?)([a-z][a-z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gi)) {
    if (close) {
      let e: El | null = open;
      while (e && e.tag !== tag) e = e.up;
      if (e) open = e.up;
      continue;
    }
    const attrs = Object.fromEntries([...said.matchAll(/([^\s=]+)(?:="([^"]*)")?/g)].map((m) => [m[1]!, m[2] ?? '']));
    const e: El = { tag: tag!, classes: (attrs.class ?? '').split(/\s+/), attrs, up: open };
    all.push(e);
    if (!self && !VOID.test(tag!)) open = e;
  }
  return all;
}

/** Whether an element is what one step of a selector says (`div.nt[hidden]`). A state it may come into (:hover, :has) counts as come. */
function is(e: El, step: string): boolean {
  const plain = step.replace(/::?[a-z-]+(?:\((?:[^()]|\([^()]*\))*\))?/g, ''), tag = /^[a-z][a-z0-9]*/i.exec(plain)?.[0];
  return (!tag || tag === e.tag)
    && [...plain.replace(/\[[^\]]*\]/g, '').matchAll(/([.#])([\w-]+)/g)].every(([, kind, name]) => (kind === '.' ? e.classes.includes(name!) : e.attrs.id === name))
    && [...plain.matchAll(/\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]/g)].every(([, name, value]) => name! in e.attrs && (value === undefined || e.attrs[name!] === value));
}
/** Whether a selector, as its steps and what stands between them, is for an element. What must stand beside it (+, ~) counts as there. */
function isFor(steps: string[], e: El | null): boolean {
  if (!e || !is(e, steps.at(-1)!)) return false;
  let rest = steps.slice(0, -1);
  while (rest.at(-1) === '+' || rest.at(-1) === '~') rest = rest.slice(0, -2);
  if (!rest.length) return true;
  if (rest.at(-1) === '>') return isFor(rest.slice(0, -1), e.up);
  for (let up = e.up; up; up = up.up) if (isFor(rest, up)) return true;
  return false;
}
const stepsOf = (selector: string) => selector.replace(/([>+~])(?![^([]*[)\]])/g, ' $1 ').trim().split(/\s+(?![^([]*[)\]])/);

/** The rules of a page's style, also those within @media, that switch the pointer off or make the type smaller than 12 px, without those of a ::before or ::after, which are no element. */
function harsh(html: string): Array<{ selector: string; says: string }> {
  const css = [...html.matchAll(/<style>([^]*?)<\/style>/g)].map((m) => m[1]).join('').replace(/\/\*[^]*?\*\//g, '');
  const small = (says: string) => [...says.matchAll(/(?:^|;)\s*font(?:-size)?:[^;]*?([\d.]+)(px|rem)/g)].some(([, n, unit]) => Number(n) * (unit === 'rem' ? 16 : 1) < 12);
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].filter(([, , says]) => /pointer-events:\s*none/.test(says!) || small(says!))
    .flatMap(([, of, says]) => of!.split(/,(?![^(]*\))/).map((s) => ({ selector: s.trim(), says: says! }))).filter(({ selector }) => !/::(?:before|after)/.test(selector));
}

test('no rule switches the pointer off or makes the type small in a form of a home’s page, or in what a form stands in', async () => {
  const { env, raw } = testDb();
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen, lat, lon) VALUES ('p_a', '2800', 'Teststraat', '1', 'apartment', 2, 300000, 90, 'for_sale', 1000, 1000, 51.0165, 4.4686)`).run();
  const cookie = await session(env), open = async () => (await browse(env, '/p/p_a', { headers: { cookie } })).text();
  const first = await open(), field = (name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(first)?.[1] ?? '';
  const kept = await browse(env, '/p/p_a/note', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin' }, body: new URLSearchParams({ hunt: field('hunt'), person: field('person'), body: 'A note' }) });
  assert.ok(kept.status < 400);
  const page = await open(), all = elements(page), touched = new Set<El>();
  for (const e of all) for (let up: El | null = e; up; up = up.up) if (up.tag === 'form') { for (let in_: El | null = e; in_; in_ = in_.up) touched.add(in_); break; }
  for (const action of ['/p/p_a/note', '/p/p_a/unnote']) assert.ok([...touched].some((e) => e.tag === 'form' && e.attrs.action === action), action);
  assert.ok([...touched].some((e) => e.tag === 'textarea') && [...touched].some((e) => e.classes.includes('nt')), 'the block of notes is looked at');

  const rules = harsh(page);
  assert.ok(rules.length > 10, 'the rules are found');
  const met = rules.flatMap(({ selector, says }) => { const steps = stepsOf(selector), e = [...touched].find((t) => isFor(steps, t)); return e ? [`${selector} {${says}} is for <${e.tag} class="${e.classes.join(' ')}">`] : []; });
  assert.deepEqual(met, []);
});
