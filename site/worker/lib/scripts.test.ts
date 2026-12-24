// The scripts the site sends are text to TypeScript, which reads none of them. Here it reads each as a browser gets it, for the
// names in it. Once one name stood for two things in the maps' script: a variable, and the function that hears a mouse's
// button go up. A browser says nothing of that; the map went on with the mouse after it was let go.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { MAP_SCRIPT } from '../map/client.ts';
import { WORKER } from '../map/ground-work.ts';
import { ROOMS_SCRIPT } from '../map/rooms-client.ts';
import { MAP_SUN } from '../map/sun-tab.ts';
import { STEPS } from '../pages/address.ts';
import { TOLD } from '../pages/hunt-settings.ts';
import { SCRIPT as NOTIFICATIONS } from '../pages/notifications.ts';
import { STACK_SCRIPT } from '../pages/same.ts';
import { BUILDING_SCRIPT } from './building-client.ts';
import { page } from './html.ts';
import { LOADER } from './scripts.ts';
import { SUN_SCRIPT } from './sun-client.ts';
import { SW } from './sw.ts';

const SITE = fileURLToPath(new URL('../../', import.meta.url));
/** What can be wrong with a name, by TypeScript's numbers: it stands for two things in one place (2300, 2393, 2451), for nothing
 *  (2304, 2552), is read before it is there (2448, 2454), or is set though it is a constant (2588). */
const OF_NAMES = /error TS(2300|2304|2393|2448|2451|2454|2552|2588): /;

/** What is wrong with the names in these scripts, each read by itself, where they run: a page ('dom'), or beside one ('webworker'). */
function wrong(scripts: Record<string, string>, where: 'dom,dom.iterable' | 'webworker'): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'scripts-')), files = Object.keys(scripts).map((name) => join(dir, `${name}.js`));
  try {
    Object.values(scripts).forEach((text, i) => writeFileSync(files[i]!, text));
    const said = spawnSync(join(SITE, 'node_modules/.bin/tsc'), ['--ignoreConfig', '--allowJs', '--checkJs', '--noEmit', '--moduleDetection', 'force', '--target', 'es2024',
      '--lib', `es2024,${where}`, '--types', '', '--pretty', 'false', ...files], { encoding: 'utf8' });
    assert.ifError(said.error);
    return said.stdout.split('\n').filter((l) => OF_NAMES.test(l)).map((l) => l.slice(l.lastIndexOf('/') + 1));
  } finally { rmSync(dir, { recursive: true }); }
}

test('no script the site sends has one name for two things, or a name for nothing', async () => {
  const every = /<script nonce="[^"]*">([^]*?)<\/script>/.exec(await page('Any page', '').text())![1]!;
  assert.deepEqual(wrong({ planted: 'var up = null; function up() {}\nlost();' }, 'dom,dom.iterable').map((l) => /TS\d+/.exec(l)![0]), ['TS2300', 'TS2300', 'TS2304'], 'they are read');
  assert.deepEqual(wrong({ every, search: MAP_SCRIPT, same: STACK_SCRIPT + BUILDING_SCRIPT, notifications: NOTIFICATIONS, address: STEPS, hunt: TOLD, sun: SUN_SCRIPT.text, rooms: ROOMS_SCRIPT.text, 'map-sun': MAP_SUN.text }, 'dom,dom.iterable'), []);
  assert.deepEqual(wrong({ sw: SW, ground: WORKER.text }, 'webworker'), []);
});

test('and those are the scripts its pages have of their own', () => {
  const dir = join(SITE, 'worker/pages'), pages = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  const own = pages.flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/[{,] script: ([^,}]+?) *[,}]/g)].map((m) => `${f} ${m[1]}`));
  assert.deepEqual(own.sort(), ['address.ts STEPS', 'hunt-settings.ts said ? TOLD : undefined', 'notifications.ts SCRIPT', 'same.ts STACK_SCRIPT + BUILDING_SCRIPT', 'search.ts MAP_SCRIPT']);
});

test('the script of the rooms is asked for again when it does not come, each time after longer', () => {
  const tried: Array<{ src: string; onerror(): void; remove(): void }> = [], waits: number[] = []; let next = () => {};
  const document = { currentScript: null, querySelector: (q: string) => (q === '[data-rooms]' ? {} : null), createElement: () => ({ remove() {} }), head: { append: (s: (typeof tried)[number]) => { tried.push(s); } }, addEventListener() {} };
  runInNewContext(LOADER, { document, setTimeout: (f: () => void, ms: number) => { next = f; waits.push(ms); } });
  for (let i = 0; i < 7; i++) { tried.at(-1)!.onerror(); next(); }
  assert.deepEqual([...new Set(tried.map((s) => s.src))], [ROOMS_SCRIPT.path]); assert.equal(tried.length, 8);
  assert.deepEqual(waits, [3000, 6000, 12_000, 24_000, 48_000, 60_000, 60_000]);
});
