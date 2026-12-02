'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const names = ['cycle-core', 'cycle-scheduler', 'cycle-sync', 'sync-core', 'sync-adversarial', 'sync-host', 'materials', 'editing', 'expression-loop', 'expression-coach', 'rewrite-core', 'recitation-core', 'expression-sync'];
const files = names.map(name => path.join(root, 'tests/' + name + '.test.cjs'));
const args = ['--require', path.join(root, 'tests/cycle-preload.cjs'), '--test', '--test-reporter=tap', ...files];
const result = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, WW_TEST_BUNDLE: path.join(root, 'output/review-cycle/word-workbench/main.js') } });
const output = result.stdout + result.stderr;
fs.writeFileSync(path.join(root, '检查记录/cycle-tests.tap'), output);
const count = key => Number((result.stdout.match(new RegExp('^# ' + key + ' (\\d+)', 'm')) || [])[1] || 0);
const report = { at: new Date().toISOString(), installed: false, syntheticOnly: true, candidateModules: true, files: names, tests: count('tests'), pass: count('pass'), fail: count('fail'), exitCode: result.status };
fs.writeFileSync(path.join(root, '检查记录/cycle-tests.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (result.status !== 0) { console.error(output); process.exitCode = 1; }
