// Which postcodes keep finer lines than the rest of the country, as build.mjs and check.mjs are told it: none, unless
// `--finer 2300-2399,8000-8499` names some, first and last code, a comma between two runs of them.

export const [FINE, USUAL] = [40, 250];      // metres

/** The runs of codes in the command, each [first, last]. */
export function finerOf(argv) {
  const at = argv.indexOf('--finer');
  if (at < 0) return [];
  return String(argv[at + 1] ?? '').split(',').map((run) => {
    const m = /^([1-9]\d{3})-([1-9]\d{3})$/.exec(run);
    if (!m || m[1] > m[2]) throw new Error(`--finer takes runs of postcodes, as 2300-2399,8000-8499, and not "${run}"`);
    return [m[1], m[2]];
  });
}

export const isFiner = (runs, pc) => runs.some(([a, b]) => pc >= a && pc <= b);
/** What mapshaper is told. */
export const simplify = (runs) => (runs.length ? `-simplify variable interval="${runs.map(([a, b]) => `(pc >= '${a}' && pc <= '${b}')`).join(' || ')} ? ${FINE} : ${USUAL}" keep-shapes`
  : `-simplify variable interval=${USUAL} keep-shapes`);
/** The same, for people. */
export const inWords = (runs) => (runs.length ? `Visvalingam, ${FINE} m in postcodes ${runs.map((r) => r.join('-')).join(' and ')}, ${USUAL} m elsewhere` : `Visvalingam, ${USUAL} m`);
