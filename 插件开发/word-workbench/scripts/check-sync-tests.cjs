'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const groups = ['sync-core', 'sync-host', 'sync-adversarial', 'materials', 'editing'];
const args = ['--test', '--test-reporter=tap', ...groups.map(name => path.join(root, 'tests', name + '.test.cjs'))];
const result = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 10000000, cwd: root });
const text = (result.stdout || '') + (result.stderr || '');
fs.writeFileSync(path.join(root, '检查记录/sync-tests.tap'), text);
const count = key => Number((text.match(new RegExp('^# ' + key + ' (\\d+)', 'm')) || [])[1] || 0);
const report = { at: new Date().toISOString(), groups, tests: count('tests'), pass: count('pass'), fail: count('fail'), skipped: count('skipped'), exitCode: result.status,
  scope: 'synthetic sync/host + existing pure editing/material compatibility; no app injection or network',
  notRun: ['live Obsidian Sync roundtrip', 'physical mobile/tablet', 'legacy host suite (old external-lock contract)', 'unchanged historical migration fixture suite'] };
fs.writeFileSync(path.join(root, '检查记录/sync-tests.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2)); if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
