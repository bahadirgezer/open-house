// The screens at large text: a root font of 23, 40 and 53 px (about iOS's XXXL, AX3 and AX5), 320 and
// 375 px wide. What broke there is held here by the rule in the stylesheet that mends it; that it
// holds in a browser is seen only by drawing the page at those sizes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CSS } from '../lib/style.ts';
import { PLACE_CSS } from '../lib/place-style.ts';
import { CHOICES } from './hunts.ts';

/** The declarations of the rule whose selector is exactly `selector` in `css`, outside any @-block, or null. */
function rule(selector: string, css = CSS): string | null {
  const flat = css.replace(/@(?:media|container|supports)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const at = new RegExp(`(?:^|[}\\n])${selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')}\\{([^}]*)\\}`).exec(flat);
  return at ? at[1]! : null;
}

test('the welcome\'s words stay inside its card at any size', () => {
  // At AX5 on a 320 px phone the card left 122 px for its words, and its grid track grew to the
  // longest word ("Welcome,"), so the words ran past the card and the screen.
  const hello = rule('.hello')!;
  assert.match(hello, /grid-template-columns:minmax\(0,1fr\)/, 'the track never grows past the card');
  assert.match(hello, /margin:\.25rem min\(1rem,4vw\) \.75rem/, 'its side margins shrink with the screen, not grow with the text');
  assert.match(hello, /padding:\.875rem min\(\.875rem,4vw\)/, 'and so does its padding');
  assert.match(rule('.hello p')!, /overflow-wrap:break-word/, 'a word longer than the line still stays inside');
});

test('the judge\'s line wraps rather than clipping its score', () => {
  // "from your judge" made the line longer: at AX3 on 320 px its score was cut at the edge.
  assert.match(rule('.v .tierline')!, /flex-wrap:wrap/);
});

test('an Undo is as tall as every new control', () => {
  // The give-back's Undo is drawn like the old one: 32 px tall at every size.
  const link = rule('.sv .link')!;
  assert.match(link, /min-height:2\.75rem/);
  assert.doesNotMatch(link, /min-height:32px/);
});

test('the trace leaves a long street the width of the screen, and breaks it with a hyphen', () => {
  const a = rule('.trace a')!;
  assert.match(a, /padding:\.375rem min\(1rem,4vw\)/, 'its side padding shrinks with the screen');
  assert.match(a, /hyphens:auto/);
  assert.match(a, /-webkit-hyphens:auto/, 'Safari before 17 knows only the prefixed name');
});

test('a row that tells of a changed answer takes the whole width at large text', () => {
  // Beside the photo, at AX5 on 320 px, the told line had 192 px: "changed" broke as "change/d", and
  // the street that says which home it is was cut to a letter. A row is a container: once it is
  // narrower than 17 times its own text size, a row with a told line puts its words under the photo,
  // and lets the street wrap. Below that size its words stay beside the photo.
  assert.match(CSS, /\.rows \.row\{container-type:inline-size\}/);
  const big = /@container \(max-width:17em\)\{((?:[^{}]*\{[^{}]*\})*)\}/.exec(CSS);
  assert.ok(big, 'one block for rows at large text');
  assert.match(big![1]!, /\.row:has\(\.uline\)>a\{grid-template-columns:minmax\(0,1fr\)\}/, 'one column');
  assert.match(big![1]!, /\.row:has\(\.uline\) \.top\{flex-wrap:wrap\}/, 'the price under the street');
  assert.match(big![1]!, /\.row:has\(\.uline\) \.top \.street\{[^}]*white-space:normal/, 'the street wraps');
  assert.match(big![1]!, /\.row:has\(\.uline\) \.top \.sn\{[^}]*overflow-wrap:anywhere[^}]*hyphens:auto/, 'a street longer than the line breaks, with a hyphen where it can');
  const line = rule('.uline')!;
  assert.match(line, /overflow-wrap:break-word/, 'the told line breaks a word only when it cannot fit a line alone');
  assert.doesNotMatch(line, /overflow-wrap:anywhere/);
});

test('a home\'s title puts the price under the street rather than squeeze the street to a letter a line', () => {
  // On the first page a shared link opens: at AX5
  // on a 320 px phone the price neither shrank nor wrapped, and the street beside it got a letter's
  // width. The street keeps about eight characters' width beside the price, or takes a line of its
  // own; the price, alone on its line and still wider than it, wraps at its space.
  assert.match(rule('.idl')!, /flex-wrap:wrap/);
  const street = rule('.d .idl h1')!;
  assert.match(street, /flex:1 1 0/, 'it takes what the price leaves, and never pushes the price down at a size it fits beside');
  assert.match(street, /min-width:min\(100%,5\.5em\)/, 'but never less than about eight of its characters');
  assert.match(street, /hyphens:auto/);
  const price = rule('.idl .big')!;
  assert.doesNotMatch(price, /white-space:nowrap/);
  assert.match(price, /flex:0 1 auto/);
  assert.match(price, /min-width:0/);
});

test('a home\'s tier word, facts and ads\' prices stay inside the screen at the largest text', () => {
  // With the title wrapped, at AX5 on a 320 px
  // phone "Opportunity" ran 16 px past the edge and each fact 33 px, and on any phone an ad's price
  // ran 28 px past it, so the whole page scrolled sideways.
  assert.match(rule('.v .tierline .t')!, /overflow-wrap:anywhere[^}]*hyphens:auto[^}]*-webkit-hyphens:auto/);
  assert.match(rule('dl div')!, /flex-wrap:wrap/, 'a fact\'s value goes under its name when both do not fit');
  assert.match(rule('.d ul.src li')!, /flex-wrap:wrap/, 'an ad\'s price under its source');
});

test('Settings\' rows break their words at the largest text, hyphenating a row\'s name but never its state or an email; a computer shows one Settings', () => {
  // At AX5 on a 320 px phone "Notifications" pushed its chevron 24 px off
  // the screen. Hyphens on a whole row put one inside a member's email address ("mom@exam-
  // ple.com"), a character an
  // address may hold. And the tab bar's Settings, hidden on a computer by its address, came back beside the rail's own
  // Settings, both current, once the page script gave it a hunt's `?c=` (someone in two hunts).
  assert.match(rule('.group .item .txt')!, /min-width:0;overflow-wrap:anywhere;hyphens:auto;-webkit-hyphens:auto/);
  assert.match(rule('.group .item small')!, /-webkit-hyphens:manual;hyphens:manual/, 'a state line and an email are never hyphenated');
  const desktop = [...CSS.matchAll(/@media \(min-width:960px\)\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)].map((m) => m[1]).join('');
  assert.match(desktop, /\.tabs>a\[data-tab="settings"\]\{display:none\}/, 'the tab is hidden by its key, which no script changes');
  assert.doesNotMatch(CSS, /a\[href="\/settings"\]\{display:none\}/, 'not by its address, which the script changes');
  assert.match(desktop, /\.tabs \.foot \.rl\{[^}]*border-top:1px solid var\(--line\)/, 'Admin\'s label stands under a hairline');
  assert.match(desktop, /\.tabs \.foot \[role=group\]\{[^}]*border-bottom:1px solid var\(--line\)/, 'and a hairline after its rows sets Settings apart');
});

test('a home with no place says so in a box that grows with its words', () => {
  // At AX5 "Its exact place is not known: no map, no distances, no noise
  // or rain." ran out of its 150 px box, above and below, over the heading and the facts after it.
  const box = rule('.wf .none', PLACE_CSS)!;
  assert.match(box, /min-height:150px/);
  assert.doesNotMatch(box, /(?:^|;)height:/);
  assert.equal(rule('.cmp-place .none', PLACE_CSS), 'min-height:120px', 'and the compare view\'s, shorter, too');
});

test('the question opens above the tab bar', () => {
  assert.match(rule('.ask')!, /scroll-margin:\.75rem 0 calc\(var\(--tabs\) \+ \.75rem\)/);
});

// The same for a hunt's own page, Settings with the hunts, the
// switch, Today and a home with the strip, at 17, 23, 40 and 53 px, 320 and 375 px wide.

test('a title of one long word stays inside the screen at the largest text', () => {
  // At AX5 on a 320 px phone "Settings" ran 340 px in a 288 px box, and a hunt's own page named "Elisabeth" panned
  // 70 px. A title grows as iOS's own large titles do, about 30 px at the default size and 61 px at AX5 (iOS: 34 and
  // 60 pt), and a word still longer than the line breaks rather than pan the page.
  const title = rule('.head h1,.title')!;
  assert.match(title, /font-size:calc\(\.875rem \+ 15px\)/);
  assert.match(title, /overflow-wrap:break-word/);
});

test('a choice\'s radio grows with its words', () => {
  // "For me" and "I’m helping" kept 13 px radios at every size: at AX5 the dot was a quarter of the letters' height.
  assert.match(rule('.choices input[type=radio]', CHOICES)!, /width:1\.1em;height:1\.1em/);
});

test('the fold\'s summary keeps its own display, so VoiceOver says it opens', () => {
  // WebKit has stopped telling a summary as a button, collapsed or expanded, once its display was changed.
  assert.match(rule('.hstrip li>a,.hstrip li.on>span')!, /display:block/, 'the strip\'s lines keep their block');
  assert.equal(rule('.hstrip li>a,.hstrip li.on>span,.hstrip summary'), null);
  assert.doesNotMatch(rule('.hstrip summary')!, /display:/);
  assert.match(rule('.hstrip summary')!, /min-height:2\.75rem/, 'still as tall as every control');
});

test('the layer switch wraps, a How far row grows with its words, and a street hyphenates', () => {
  // At AX5 on a 320 px phone the switch's three words ran past the figure; a How far row's
  // name and km share a line until the row is narrower than 14em, then the km goes under the name.
  assert.match(rule('.sw', PLACE_CSS)!, /flex-wrap:wrap/);
  assert.match(rule('.hf li')!, /grid-template-columns:auto minmax\(0,1fr\) auto/, 'the name\'s track never grows past the row');
  assert.match(CSS, /@container \(max-width:14em\)\{\.hf li\{grid-template-columns:auto minmax\(0,1fr\);grid-template-areas:"no nm" "\. k" "\. lw"\}/);
  assert.match(rule('.hf')!, /container-type:inline-size/);
  const nl = rule('[lang=nl]')!;
  assert.match(nl, /hyphens:auto/);
  assert.match(nl, /-webkit-hyphens:auto/);
});

test('a row\'s km line wraps whole, narrower than 17em its words go under the photo, and the filter\'s options are 44 px', () => {
  // "3,4 km to School, farther than its 3 km limit: not in your search"
  // moves to a line of its own rather than break beside a mark; a narrow row gives its words the row's width; each
  // "How far" option is a 44 px target, and the options wrap.
  const kml = rule('.kml')!;
  assert.match(kml, /display:inline-block/);
  assert.match(kml, /max-width:100%/);
  assert.match(CSS, /@container \(max-width:17em\)\{\.row:has\(\.kml\)>a\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(rule('.opt>span')!, /min-height:44px/, 'the option, not the words inside it only a screen reader hears');
  assert.match(rule('.opts')!, /flex-wrap:wrap/);
  assert.match(rule('.howfar')!, /min-width:0/, 'a fieldset never grows past its sheet');
});

test('at large text a row with a km line keeps its street, and the count, the sort and Compare\'s caption wrap', () => {
  // At AX5 on 320 px: a member's row (it says a km, and has no told line) cut its street to a letter;
  // "Sorted by Nearest to Station" ran off the screen; Compare's "Teststraat a: 1,8 km." could not break.
  const big = /@container \(max-width:17em\)\{((?:[^{}]*\{[^{}]*\})*)\}/.exec(CSS)![1]!;
  assert.match(big, /\.row:has\(\.kml\) \.top\{flex-wrap:wrap\}/, 'the price under the street');
  assert.match(big, /\.row:has\(\.kml\) \.top \.street\{[^}]*white-space:normal/, 'the street wraps');
  assert.match(big, /\.row:has\(\.kml\) \.top \.sn\{[^}]*overflow-wrap:anywhere[^}]*hyphens:auto/);
  assert.match(rule('.count')!, /flex-wrap:wrap/, 'the sort under the count');
  assert.match(rule('.dd.sort>summary')!, /white-space:normal/, 'and its words wrap');
  assert.match(rule('.cap.said')!, /overflow-wrap:anywhere/);
  assert.match(rule('.howfar legend h4')!, /margin:16px 0 8px/, 'a heading inside the legend, spaced as the sheet\'s others');
});
