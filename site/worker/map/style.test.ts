// The map's colours, measured: the hatch on areas the watcher cannot search is a quiet tint, so his
// search stays the loudest thing on the map.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_STYLE } from './style.ts';

const lum = (hex: string) => {
  const h = hex.length === 4 ? hex.slice(1).split('').map((x) => x + x).join('') : hex.slice(1);
  const c = h.match(/../g)!.map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--(m-[\w-]+):(#(?:[0-9a-f]{6}|[0-9a-f]{3}))(?![0-9a-f])/g)].map((m) => [m[1]!, m[2]!]));

const themes = {
  light: vars(MAP_STYLE.split('@media (prefers-color-scheme:dark)')[0]!),
  dark: vars(/@media \(prefers-color-scheme:dark\)\{:root\{([^}]*)\}/.exec(MAP_STYLE)![1]!),
};

test('the hatch of areas the watcher cannot search is a quiet tint, in both themes', () => {
  for (const [name, v] of Object.entries(themes)) {
    const r = ratio(v['m-hatch']!, v['m-land']!);
    assert.ok(r >= 1.05 && r <= 1.3, `${name}: the hatch is ${r.toFixed(2)}:1 on the land`);
    assert.ok(r < ratio(v['m-country']!, v['m-land']!), `${name}: the hatch is louder than the country's edge`);
  }
});

test('where a home can be stands out from what is only searched, and that from the rest, in both themes', () => {
  for (const [name, v] of Object.entries(themes)) {
    const [pale, strong] = [ratio(v['m-pale']!, v['m-land']!), ratio(v['m-strong']!, v['m-land']!)];
    assert.ok(pale > 1.04 && strong > pale * 1.15, `${name}: searched ${pale.toFixed(2)}, where a home can be ${strong.toFixed(2)}`);
    assert.ok(ratio(v['m-home']!, v['m-strong']!) >= 3, `${name}: a home's dot is ${ratio(v['m-home']!, v['m-strong']!).toFixed(2)}:1 on it`);
  }
});

test('what a person reads or touches is sized in rem, so the phone\'s text size counts', () => {
  const rules = MAP_STYLE.split('\n').filter((l) => !l.startsWith('/*')).join('\n');
  for (const [, size] of rules.matchAll(/font-size:([^;}]+)/g)) assert.match(size!, /rem$|^min\(\.\d+rem,\d+px\)$/, `${size}: in rem, and over the map up to a size that leaves it to see`);
  for (const [, size] of rules.matchAll(/(?<![\w-])font:[^;}]*?((?:min\([^)]*\)|[\d.]+\w+)) system-ui/g)) assert.equal(size, 'min(.8125rem,20px)', 'a map\'s label grows, up to where it would cover the map');
  for (const sel of ['.rw', '.addl', '.cgh', '.cgx', '.pcs label.pc', '.srch .nm input', '.sbar .btn', '.sbar .link', '.del', '.srch .opt>span']) {
    const rule = rules.split('\n').find((l) => l.startsWith(`${sel}{`))!;
    const tall = /min-height:([\d.]+)rem/.exec(rule ?? '');
    if (sel !== '.srch .nm input') assert.ok(tall && Number(tall[1]) >= 2.75, `${sel}: a target of 44 px at the default size`);
  }
});

// The page carries the map's styles with every comment line left out (client.ts): a comment that
// runs onto a second line would leave its end behind, and the rule after it would be lost.
test('the styles the page carries hold no piece of a comment', async () => {
  const { MAP_CSS } = await import('./client.ts');
  assert.ok(!MAP_CSS.includes('*/') && !MAP_CSS.includes('/*'), MAP_CSS.split('\n').filter((l) => l.includes('*/') || l.includes('/*')).join('\n'));
});
