'use strict';
// Read-only compatibility check. Do not print user words, material text or answers.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..'), installed = path.join(vault, '.obsidian/plugins/word-workbench');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function loadCore(file) {
  const box = { exports: {} }; vm.runInNewContext(fs.readFileSync(file, 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host loads'); } });
  const m = { exports: {} }, text = box.exports['./core.js'].toString();
  new Function('module', 'exports', 'require', text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')))(m, m.exports, () => { throw Error('No dependencies'); }); return m.exports;
}
const files = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(files.map(n => [n, sha(fs.readFileSync(path.join(installed, n)))]));
const before = hashes(), bytes = fs.readFileSync(path.join(installed, 'data.json')), state = JSON.parse(bytes.toString('utf8'));
const original = JSON.stringify(state), C = loadCore(path.join(root, 'output/expression-sync/word-workbench/main.js')), old = loadCore(path.join(installed, 'main.js'));
C.validateState(state); if (original !== JSON.stringify(state)) throw Error('Candidate validation mutated loaded state');
const now = new Date(), queues = [];
for (const mode of ['spelling', 'recognition']) {
  queues.push(JSON.stringify(C.queueFor(state, mode, now)) === JSON.stringify(old.queueFor(state, mode, now)));
  queues.push(JSON.stringify(C.shuffledQueue(state, mode, now, () => 0.5)) === JSON.stringify(old.shuffledQueue(state, mode, now, () => 0.5)));
}
queues.push(JSON.stringify(C.combinedQueue(state, now, () => 0.5)) === JSON.stringify(old.combinedQueue(state, now, () => 0.5)));
queues.push(JSON.stringify(C.mistakeQueue(state)) === JSON.stringify(old.mistakeQueue(state)));
if (queues.some(ok => !ok) || original !== JSON.stringify(state)) throw Error('Read-only vocabulary behavior differs');
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Installed files changed concurrently; no writes attempted, inspect');
const report = { at: new Date().toISOString(), installed: false, realDataReadOnly: true, writes: 0, appCalls: 0, stateUnchanged: true,
  summary: { entries: state.entries.length, events: state.events.length, materials: state.materials?.length || 0, refinements: state.refinements?.length || 0 },
  vocabularyQueueChecks: queues.length, allQueuesIdentical: true, installedHashesBefore: before, installedHashesAfter: after };
fs.writeFileSync(path.join(root, '检查记录/expression-sync-protection.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
