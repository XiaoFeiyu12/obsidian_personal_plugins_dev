'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const state = JSON.parse(fs.readFileSync(path.join(root, '检查记录', '基线位置.json'), 'utf8'));
const baseline = JSON.parse(fs.readFileSync(path.join(vault, state.snapshot, '受保护文件.json'), 'utf8'));
const differences = [];
for (const [relative, expected] of Object.entries(baseline)) {
  const file = path.join(vault, relative);
  const actual = fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'missing';
  if (actual !== expected) differences.push({ path: relative, expected, actual });
}
const installed = fs.existsSync(path.join(vault, '.obsidian', 'plugins', 'word-workbench'));
const report = { at: new Date().toISOString(), protectedFiles: Object.keys(baseline).length, differences, installed, pass: !installed && differences.length === 0 };
fs.writeFileSync(path.join(root, '检查记录', 'source-protection.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exitCode = 1;
