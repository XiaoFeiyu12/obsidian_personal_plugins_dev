'use strict';
// Candidate tests never load installed code, invoke an AI or connect to Obsidian.
const path = require('node:path'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const files = ['expression-loop', 'expression-host', 'expression-coach', 'rewrite-core', 'recitation-core', 'host', 'materials', 'editing'].map(name => path.join(root, 'tests', name + '.test.cjs'));
const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], {
  cwd: root, env: { ...process.env, WW_TEST_BUNDLE: path.join(root, 'output/expression-loop/word-workbench/main.js') }, stdio: 'inherit'
});
if (result.error) { console.error(result.error.message); process.exitCode = 1; } else process.exitCode = result.status ?? 1;
