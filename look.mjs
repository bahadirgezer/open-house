// Look: Open House with fifteen made-up homes, on your own computer.
//
//   node look.mjs [port]
//   node look.mjs out/try [port] [--maps]      what `house try` made of a home of your own, in the same pages. With --maps they ask the official map services for its surroundings
//   node look.mjs --check      looks at a page, a photo and a map by itself, and stops: for whoever tests this copy
//
// Nothing to install, no account, and nothing leaves this computer but what --maps asks. It needs Node 22.18 or a later 22, or Node 24 or later.
// This file holds nothing that an old Node cannot read, so that an old one is told what to do.

var need = 'Open House needs Node 22.18 or later (22 or 24). This is Node ' + process.versions.node + '. Get a newer one at https://nodejs.org and type the same again.';
var at = process.versions.node.split('.').map(Number);
var ask = globalThis.fetch;      // before the site's code is read, which shuts it (site/worker/lib/testdb.ts)
var words = process.argv.slice(2), maps = words.indexOf('--maps') >= 0;
if (maps) words.splice(words.indexOf('--maps'), 1);
var mine = /[\\/.]/.test(words[0] || '') ? words.shift() : undefined;      // a folder or a file: no port has a slash or a point in it
var asked = words[0], check = asked === '--check' && !mine;

if (!(at[0] >= 24 || (at[0] === 22 && at[1] >= 18))) {
  console.error(need);
  process.exitCode = 1;
} else if (words.length > 1 || (maps && !mine) || (asked !== undefined && !check && !(/^\d+$/.test(asked) && +asked > 0 && +asked < 65500))) {
  console.error('Type: node look.mjs, or with a port of your choice: node look.mjs 8790. For a home of your own, after `house try`: node look.mjs out/try [--maps]');
  process.exitCode = 1;
} else {
  // Node says of parts of itself that they may still change or will go. That is no news for whoever only looks.
  process.removeAllListeners('warning');
  process.on('warning', function (w) { if (w.name !== 'ExperimentalWarning' && w.name !== 'DeprecationWarning') console.error(w.name + ': ' + w.message); });
  import('./site/worker/lib/text-modules.mjs')
    .then(function () { return import('./bench/public-files.mjs'); })
    .then(function () { return mine ? import('./bench/own-site.mjs').then(function (own) { return own.start(mine, { port: asked ? +asked : undefined, maps: maps, ask: ask }); }) : import('./bench/example-site.mjs').then(example); })
    .catch(function (err) { console.error(check ? 'Look does not work: ' + err.message : err.said ? err.message : err); process.exit(1); });
}

function example(site) {
  return site.start(asked && !check ? +asked : undefined).then(function (up) {
    if (check) return site.check(up.url).then(function (seen) { console.log('Look works: ' + seen + '.'); process.exit(0); });
    console.log('Open House, with fifteen made-up homes. Open this in your browser:\n\n  ' + up.url + '\n\nTo stop: Ctrl-C.');
  });
}
