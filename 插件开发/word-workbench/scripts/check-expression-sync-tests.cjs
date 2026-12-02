'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const names = ['expression-loop', 'expression-coach', 'rewrite-core', 'recitation-core', 'materials', 'editing', 'sync-core', 'sync-host', 'sync-adversarial', 'expression-sync'];
const files = names.map(name => path.join(root, 'tests/' + name + '.test.cjs'));
const result = spawnSync(process.execPath, ['--require', path.join(root, 'tests/expression-sync-preload.cjs'), '--test', '--test-reporter=tap', ...files], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const output = result.stdout + result.stderr;
fs.writeFileSync(path.join(root, '检查记录/expression-sync-tests.tap'), output);
const count = key => Number((result.stdout.match(new RegExp('^# ' + key + ' (\\d+)', 'm')) || [])[1] || 0);
const report = { at: new Date().toISOString(), installed: false, syntheticOnly: true, combinedCandidateModules: true, files: names,
  tests: count('tests'), pass: count('pass'), fail: count('fail'), exitCode: result.status,
  excludedLegacySuites: ['host.test.cjs and expression-host.test.cjs use pre-sync host mocks; combined-host coverage is in expression-sync.test.cjs', 'core migration fixture references old absent input path; not included'] };
fs.writeFileSync(path.join(root, '检查记录/expression-sync-tests.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2)); if (result.status !== 0) { console.error(output); process.exitCode = 1; }
