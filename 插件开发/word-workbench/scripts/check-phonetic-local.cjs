'use strict';
// Read-only integration against current data and dictionaries. No save/write host.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const file = path.join(vault, '.obsidian/plugins/word-workbench/data.json');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const bytes = fs.readFileSync(file), state = JSON.parse(bytes), before = hash(bytes);
const moduleBox = { exports: {} };
const bundle = fs.readFileSync(path.join(root, '测试包/word-workbench/main.js'), 'utf8');
vm.runInNewContext(bundle.replace("module.exports = load('./main.js');", "module.exports = load('./core.js');"), { module: moduleBox, require() { throw new Error('No host'); } });
const dictionary = new moduleBox.exports.Dictionary(name => Promise.resolve(fs.readFileSync(path.join(vault, name), 'utf8')), state.settings);
(async () => {
  const blank = state.entries.filter(entry => !entry.phonetic), missing = [];
  let resolved = 0;
  for (const entry of blank) {
    const value = await dictionary.phonetic(entry.word);
    if (/暂缺|不可用|占位符/.test(value)) missing.push(entry.word); else resolved++;
  }
  const after = hash(fs.readFileSync(file));
  if (after !== before) throw new Error('Live data changed during read-only integration; stop and recheck');
  const report = { total: state.entries.length, empty: blank.length, resolved, stillMissing: missing,
    dataSha256Before: before, dataSha256After: after, dataUnchanged: true };
  fs.writeFileSync(path.join(root, '检查记录/phonetic-local.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
