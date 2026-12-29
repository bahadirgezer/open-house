// Two pictures as files, for places that draw no flowchart from text, 1280 pixels wide and on white: docs/pictures/how-it-works.png, the one of /how-it-works (how-page.mjs), and what the skill does, in the plugin's own folder: Claude's directory shows a README with the pictures that lie in the plugin.
//
//   node bench/how-picture.mjs plugins/open-house/pictures/grade-a-home.png
//
// It needs a Chrome or Chromium on this computer (CHROME names one). In docs/pictures/drawn.json it writes the checksums of the file and of its boxes:
// site/worker/how-page.test.ts tells by them when a picture is older than its boxes.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

await import('../site/worker/lib/text-modules.mjs');
await import('./public-files.mjs');
const { ARROWS, BOXES, draw, DRAWN } = await import('./how-page.mjs'), { openPage } = await import('./open-page.mjs');

/** The files, each with its rows of boxes and its arrows, in the form of how-page.mjs. The words of the second also stand under the first paragraph of plugins/open-house/README.md, for those who don't see it. */
export const PICTURES = {
  'docs/pictures/how-it-works.png': [BOXES, ARROWS],
  'plugins/open-house/pictures/grade-a-home.png': [[
    [['ad', 0, 'An ad for a home'], ['photos', 1, 'Its photos'], ['wishes', 2, 'What you want']],
    [['ai', 1, 'Your AI,\nwith this skill']],
    [['score', 0, 'How well it fits you,\nout of 100, and why'], ['doubts', 1, 'What doesn’t add up'], ['ask', 2, 'What to ask before you visit']],
  ], [['ad', 'ai'], ['photos', 'ai'], ['wishes', 'ai'], ['ai', 'score'], ['ai', 'doubts'], ['ai', 'ask']]],
};
/** What is drawn in a file, where a box may say itself where its line ends. Nothing in it can be pressed, so a box has no address, and its words are not in the blue of a link. */
export const drawing = (file) => `<style>${DRAWN}main{max-width:none;padding:24px}.way a{color:var(--ink);white-space:pre-line}</style>${draw(PICTURES[file][0].map((row) => row.map((box) => box.slice(0, 3))), PICTURES[file][1])}`;
export const sumOf = (what) => createHash('sha256').update(what).digest('hex');

/** Its width on the page, and how many pixels of the file each of those has. */
const WIDE = 640, SHARP = 2;

/** Chrome needs no updates for this, and no copy of itself, which a Mac's Chrome makes at every start and leaves behind when it is killed. */
const WITHOUT = ['--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-features=MacAppCodeSignClone'];

/** Where a file of the repository lies. */
const at = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));

async function make(file, program) {
  const folder = mkdtempSync(join(tmpdir(), 'how-picture-')), due = new Map();
  const chrome = spawn(program, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${folder}`, ...WITHOUT, ...(process.env.CI ? ['--no-sandbox'] : [])], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const over = new Promise((done) => chrome.once('exit', () => { for (const [, fail] of due.values()) fail(new Error('Chrome stopped before the picture was made')); done(); })), [, , , hears, says] = chrome.stdio;
  hears.on('error', () => {});      // it stopped, which `over` says
  let n = 0, rest = '';
  says.setEncoding('utf8').on('data', (text) => {
    const all = (rest + text).split('\0');
    rest = all.pop();
    for (const { id, result, error } of all.map((one) => JSON.parse(one))) if (due.has(id)) { const [done, fail] = due.get(id); if (error) fail(new Error(error.message)); else done(result); }
  });
  const ask = (method, params = {}, sessionId = undefined) => new Promise((done, fail) => { due.set(++n, [done, fail]); hears.write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`); });

  try {
    const { targetId } = await ask('Target.createTarget', { url: 'about:blank' }), { sessionId } = await ask('Target.attachToTarget', { targetId, flatten: true }), page = (method, params) => ask(method, params, sessionId);
    await page('Emulation.setDeviceMetricsOverride', { width: WIDE, height: WIDE, deviceScaleFactor: SHARP, mobile: false });
    await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await page('Page.setDocumentContent', { frameId: (await page('Page.getFrameTree')).frameTree.frame.id, html: openPage({ title: basename(file), style: '', body: drawing(file) }) });
    const { result } = await page('Runtime.evaluate', { expression: `document.querySelector('main').getBoundingClientRect().height` });
    const { data } = await page('Page.captureScreenshot', { captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDE, height: Math.ceil(result.value), scale: 1 } }), png = Buffer.from(data, 'base64');
    const list = at('docs/pictures/drawn.json'), all = JSON.parse(readFileSync(list, 'utf8'));
    all[file] = { file: sumOf(png), boxes: sumOf(drawing(file)) };
    writeFileSync(at(file), png); writeFileSync(list, `${JSON.stringify(all, null, 2)}\n`);
    console.log(`${file}: ${png.readUInt32BE(16)} by ${png.readUInt32BE(20)} pixels`);
  } finally {
    // Asked to close, it takes its own folder in the system's temp folder away. Killed, it leaves that there.
    ask('Browser.close').catch(() => {});
    const late = setTimeout(() => chrome.kill(), 30_000);
    await over; clearTimeout(late);
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file] = process.argv.slice(2), CHROME = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((f) => f && existsSync(f));
  if (file && Object.hasOwn(PICTURES, file) && CHROME) await make(file, CHROME);
  else { console.error(CHROME ? `usage: node bench/how-picture.mjs FILE, where FILE is ${Object.keys(PICTURES).join(' or ')}` : 'No Chrome here: name one in CHROME.'); process.exitCode = 1; }
}
