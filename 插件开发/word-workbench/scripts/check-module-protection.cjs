'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const baseline = path.join(root, '检查记录', '模块基线-20261023-203447');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const protectedFiles = json(path.join(baseline, 'protected.json'));
const code = [];
for (const item of protectedFiles) {
  assert.equal(hash(item.backup), item.sha256, 'snapshot was modified: ' + item.backup);
  if (item.path.includes('\\.obsidian\\plugins\\word-workbench\\') && !item.path.endsWith('data.json')) {
    assert.equal(hash(item.path), item.sha256, 'installed code changed before approval');
    code.push({ path: item.path, sha256: item.sha256, unchanged: true });
  }
}
const savedData = protectedFiles.find(item => item.path.endsWith('\\installed\\data.json') || item.path.endsWith('\\word-workbench\\data.json'));
assert(savedData);
const before = json(savedData.backup), current = json(savedData.path);
const oldById = new Map(before.entries.map(entry => [entry.id, entry]));
const nowById = new Map(current.entries.map(entry => [entry.id, entry]));
let preserved = 0;
for (const [id, entry] of oldById) {
  if (nowById.has(id) && JSON.stringify(nowById.get(id)) === JSON.stringify(entry)) preserved++;
}
const report = { at: new Date().toISOString(), deployed: false, gitCommitted: false,
  snapshotsVerified: protectedFiles.length, installedCode: code,
  dataObservation: { baselineHash: savedData.sha256, currentHash: hash(savedData.path),
    changedDuringDevelopment: savedData.sha256 !== hash(savedData.path),
    baselineRevision: before.revision, currentRevision: current.revision,
    baselineEntries: before.entries.length, currentEntries: current.entries.length,
    baselineEvents: before.events.length, currentEvents: current.events.length,
    originalEntriesUnchanged: preserved, oldEventsUnchanged: JSON.stringify(before.events) === JSON.stringify(current.events),
    hasMaterials: Object.prototype.hasOwnProperty.call(current, 'materials'),
    attribution: '本轮未调用真实插件写入或替换数据；观察到在用数据变化，但未核实变更来源。保留最新状态，不恢复旧数据快照。' } };
fs.writeFileSync(path.join(root, '检查记录', 'modules-protection-20261023.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
