// Writes site/worker/map/towns.ts: where each town the watcher can search stands, and its outline, from the postcode
// areas (../belgium-postcodes.topo.json) by map/towns-build.ts. Run with Node 22 or later:
//   node site/postcodes/build/town-outlines.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { buildTowns } from '../../worker/map/towns-build.ts';
import { TOWN_NAMES } from '../../worker/lib/town-names.ts';

const at = (p) => new URL(p, import.meta.url);
const file = at('../../worker/map/towns.ts');
const towns = buildTowns(JSON.parse(readFileSync(at('../belgium-postcodes.topo.json'), 'utf8')), Object.keys(TOWN_NAMES));
const head = readFileSync(file, 'utf8').split('export const TOWN_AT')[0];
writeFileSync(file, `${head}export const TOWN_AT: Record<string, TownAt> = {\n${Object.entries(towns)
  .map(([pc, t]) => `  '${pc}': { at: [${t.at.join(', ')}], ring: '${t.ring}' },`).join('\n')}\n};\n`);
console.log(`${Object.keys(towns).length} towns, ${Math.round(readFileSync(file).length / 1000)} kB`);
