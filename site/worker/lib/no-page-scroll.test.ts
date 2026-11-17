// On a desktop the window holds the rail, the list and the detail, each scrolling by itself,
// and the page does not scroll. The visually hidden labels inside those panes used to be
// positioned against the page, not the pane, so they lay below the window and made it scroll.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CSS } from './style.ts';

test('a visually hidden label cannot be resized by another rule, and stays inside its pane', () => {
  assert.match(CSS, /\.vh\{[^}]*width:1px!important;height:1px!important/);
  assert.match(CSS, /\.split>\.list,\.split>\.detail\{[^}]*position:relative/);
});
