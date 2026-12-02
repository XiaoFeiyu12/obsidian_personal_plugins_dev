'use strict';
// Re-run the existing safety suites against the actual built modules, without
// their historical candidate paths or any real Vault/data access.
const fs = require('node:fs'), path = require('node:path'), { createRequire } = require('node:module');
const test = require('node:test'), { runtime } = require('./sync-performance-fixture.cjs');
const load = runtime();
for (const filename of ['sync-core.test.cjs', 'sync-adversarial.test.cjs']) {
  const absolute = path.join(__dirname, filename), native = createRequire(absolute);
  const req = name => {
    if (name === 'node:test') return (label, fn) => test('bundled safety: ' + label, fn);
    if (/^\.\.\/src\/(core|sync-core|sync-host)\.js$/.test(name)) return load('./' + name.split('/').at(-1));
    return native(name);
  };
  new Function('require', '__filename', '__dirname', fs.readFileSync(absolute, 'utf8'))(req, absolute, __dirname);
}
