// Tests only (package.json, "test"): Node imports a .topo.json or a .md as its text, as the Worker does
// (wrangler.jsonc, rules). Without this Node would refuse the import, or read it as an object.

import { register } from 'node:module';

register(`data:text/javascript,${encodeURIComponent(`
import { readFile } from 'node:fs/promises';
export async function load(url, context, next) {
  if (!/\\.(?:topo\\.json|md)$/.test(url)) return next(url, context);
  return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(await readFile(new URL(url), 'utf8')) + ';' };
}`)}`);
