/** A .topo.json file comes into the Worker as its text: wrangler.jsonc's rules make it a Text
 *  module, and the tests load it the same way (lib/text-modules.mjs). */
declare module '*.topo.json' {
  const text: string;
  export default text;
}
