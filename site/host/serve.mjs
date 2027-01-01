// The site on a machine of your own: Node, a file for the database, and no package (docs/deploy.md).
//
//   node site/host/serve.mjs local [PORT]                      set up and run a persistent site on this computer alone
//   node site/host/serve.mjs new https://homes.example.org     makes the secrets of a new site, and shows the password
//   node site/host/serve.mjs                                   the site, until Ctrl-C
//   node site/host/serve.mjs check                             asks the site that runs whether it is well
//   node site/host/serve.mjs restore FILE                      restore a backup into a fresh site with no database
//   node site/host/serve.mjs copy [FILE]                       a copy of the database, also while the site runs
//
// Everything lies in one folder: HOUSE_DATA, or data/site beside the code. It listens at 127.0.0.1:8787, or where HOUSE_LISTEN says.
// It needs Node 22.18 or a later 22, or Node 24 or later, as nodejs.org makes it. This file holds nothing that an old Node cannot read, so that an old one is told what to do.

var at = process.versions.node.split('.').map(Number);

if (!(at[0] >= 24 || (at[0] === 22 && at[1] >= 18))) {
  console.error('This needs Node 22.18 or later (22 or 24). This is Node ' + process.versions.node + '. Get a newer one at https://nodejs.org and type the same again.');
  process.exitCode = 1;
} else if (!process.features.typescript) {
  console.error('This Node ' + process.versions.node + ' was made without what reads TypeScript, as the one of some Linux systems is. Get one at https://nodejs.org and type the same again.');
  process.exitCode = 1;
} else {
  // Node says of parts of itself that they may still change. That is no news for whoever keeps a site.
  process.removeAllListeners('warning');
  process.on('warning', function (w) { if (w.name !== 'ExperimentalWarning' && w.name !== 'DeprecationWarning') console.error(w.name + ': ' + w.message); });
  process.umask(63);      // 0o077: what it writes is for you alone
  import('./commands.mjs')
    .then(function (its) { return its.typed(process.argv.slice(2)); })
    .catch(function (err) { console.error(err.name === 'Stopped' ? err.message : err); process.exit(1); });
}
