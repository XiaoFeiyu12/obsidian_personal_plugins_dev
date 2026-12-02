'use strict';
// Compatibility patch: normal build.cjs predates deployed queue/UI edits.
// Preserve that running baseline exactly except for the phonetic-only changes.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const tag = 'word-workbench-installed-before-20261105';
const fromGit = name => cp.execFileSync('git', ['-C', vault, 'show', tag + ':' + name]);
const baseline = fromGit('main.js').toString('utf8');
let bundle = baseline;
function replaceOnce(before, after) {
  if (!before || bundle.split(before).length !== 2) throw new Error('Baseline patch is not unique: ' + before.slice(0, 90));
  bundle = bundle.replace(before, () => after);
}
const ui = fs.readFileSync(path.join(root, 'src/ui.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const between = (text, start, end) => {
  const a = text.indexOf(start), b = text.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error('Missing source marker: ' + start);
  return text.slice(a, b);
};
replaceOnce('    const run = fn => async event => {', between(ui, '    // Display-only fallback:', '    const run = fn => async event => {') + '    const run = fn => async event => {');
for (const [before, after] of [
  ["el('h3', entry.word, '', content); el('p', entry.phonetic || '音标：暂缺', 'ww-phonetic', content);", "el('h3', entry.word, '', content); showPhonetic(entry, content);"],
  ["el('p', entry.phonetic || '音标：暂缺', 'ww-phonetic', panel);", 'showPhonetic(entry, panel);'],
  ["el('p', entry.word, 'ww-correct-word', result); el('p', entry.phonetic || '音标：暂缺', 'ww-phonetic', result);", "el('p', entry.word, 'ww-correct-word', result); showPhonetic(entry, result);"]
]) replaceOnce(before, after);
replaceOnce('      lookup: word => this.plugin.dictionary.lookup(word),', '      lookup: word => this.plugin.dictionary.lookup(word),\n      phonetic: word => this.plugin.dictionary.phonetic(word),');
replaceOnce(between(bundle, '      addWord: (word, sense, phonetic, source) => this.plugin.transact(state => {', '      saveAliases:'),
  '      addWord: (word, sense, phonetic, source) => this.plugin.addWord(word, sense, phonetic, source),\n');
replaceOnce('  async prepareImport() {', between(main, "  async addWord(word, sense, phonetic = '', source = '') {", '  async prepareImport() {') + '  async prepareImport() {');
const core = text => between(text, '"./core.js": function(module, exports, require) {', '"./ui.js": function(module, exports, require) {');
if (core(bundle) !== core(baseline)) throw new Error('Deployed core must remain byte-identical');
const target = path.join(root, '测试包/word-workbench');
fs.writeFileSync(path.join(target, 'main.js'), bundle);
for (const name of ['styles.css', 'manifest.json']) fs.writeFileSync(path.join(target, name), fromGit(name));
const report = { baseline: tag, coreUnchanged: true, installed: false, files: {} };
for (const name of ['main.js', 'styles.css', 'manifest.json']) report.files[name] = crypto.createHash('sha256').update(fs.readFileSync(path.join(target, name))).digest('hex');
fs.writeFileSync(path.join(root, '检查记录/phonetic-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
