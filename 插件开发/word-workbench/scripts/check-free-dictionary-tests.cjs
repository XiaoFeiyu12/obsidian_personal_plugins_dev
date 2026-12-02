'use strict';
const fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const names = ['cycle-core', 'cycle-scheduler', 'cycle-sync', 'sync-core', 'sync-adversarial', 'sync-host', 'materials', 'editing', 'expression-loop', 'expression-coach', 'rewrite-core', 'recitation-core', 'expression-sync', 'mixed-queue', 'group-session', 'day-scheduler', 'mixed-sync', 'online-dictionary', 'online-dictionary-host', 'free-dictionary-candidate'];
const result = spawnSync(process.execPath, ['--require', path.join(root, 'tests/free-dictionary-preload.cjs'), '--test', '--test-reporter=tap', ...names.map(name => path.join(root, 'tests/' + name + '.test.cjs'))], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, TZ: 'Asia/Shanghai' } });
fs.writeFileSync(path.join(root, '检查记录/free-dictionary-tests.tap'), result.stdout + result.stderr);
const count = key => Number((result.stdout.match(new RegExp('^# ' + key + ' (\\d+)', 'm')) || [])[1] || 0);
const report = { at: new Date().toISOString(), installed: false, syntheticOnly: true, candidateModules: true,
  candidateSHA256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'output/free-dictionary/word-workbench/main.js'))).digest('hex'),
  files: names, tests: count('tests'), pass: count('pass'), fail: count('fail'), exitCode: result.status };
fs.writeFileSync(path.join(root, '检查记录/free-dictionary-tests.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
if (result.status !== 0) { console.error(result.stdout + result.stderr); process.exitCode = 1; }
