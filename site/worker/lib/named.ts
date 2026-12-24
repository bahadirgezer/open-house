// A script a page asks for by name, beside its one inline script: named by what is in it, so that a browser may keep it for good.

/** What is in it, as a name (FNV-1a, 52 bits of it). */
export function mark(text: string): string {
  let [a, b] = [0x811c9dc5, 0x1b873593];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

export interface Named { name: string; path: string; text: string }
export const named = (name: string, text: string): Named => ({ name, path: `/${name}-${mark(text)}.js`, text });

/** The script of an address, of those there are. A page from before a deploy asks by an older name: it gets the one there is, not to be
 *  kept under that name. */
export function served(path: string, files: Named[]): Response | null {
  const m = /^\/([a-z]+(?:-[a-z]+)*)-[a-z0-9]{6,20}\.js$/.exec(path), f = files.find((q) => q.name === m?.[1]);
  return f ? new Response(f.text, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'x-content-type-options': 'nosniff',
    'cache-control': path === f.path ? 'private, max-age=31536000, immutable' : 'no-store' } }) : null;
}
