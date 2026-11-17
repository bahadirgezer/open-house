// The search's map and screens, as the page carries them: the site's towns, cities and public places, what counts a draft
// (lib/counts.ts) and what draws it (search-kit.ts) by their own sources, then the map's engine and the editor, joined in
// one function appended to the page's one script (lib/html.ts, PageOptions.script), so the page still runs a single script
// by its nonce. Comments and indentation are left out of what is sent.

import { CHEVRON_LEFT } from '../lib/html.ts';
import { countsFor } from '../lib/counts.ts';
import { CITIES, cityAround, PLACES, PUBLIC } from '../lib/places.ts';
import { EDITOR } from './editor.ts';
import { ENGINE } from './engine.ts';
import { lean } from './place-client.ts';
import { searchKit } from './search-kit.ts';
import { MAP_STYLE } from './style.ts';

/** A line that is only a comment, and every line's indentation: gone. Nothing else changes. */
const thin = (js: string) => js.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('//') && !(l.startsWith('/**') && l.endsWith('*/'))).join('\n');
/** A value as the script reads it: JSON is JavaScript, but for what could end the script element. */
const data = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** `__name` is the bundler's helper for function names, which a function's source calls once it is bundled; here, a
 *  function that changes nothing (map/place-client.ts PLACE_SCRIPT). */
export const MAP_SCRIPT = `\n;(function(){'use strict';var __name=function(f){return f};
var TOWNS=${data(PLACES.map(([pc, name]) => [pc, name, cityAround(pc).at]))};
var CITIES=${data(CITIES.map((c) => ({ name: c.name, at: c.centreAt })))};
var PUBLIC=${data(PUBLIC.map((p) => ({ name: p.name, lat: p.lat, lon: p.lon, from: p.from, key: p.key })))};
var BACK=${data(CHEVRON_LEFT)};
var COUNT=(${lean(String(countsFor))});
var KIT=(${lean(String(searchKit))});
${thin(ENGINE)}\n${thin(EDITOR)}\n})();`;
export const MAP_CSS = MAP_STYLE.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('/*')).join('\n');
