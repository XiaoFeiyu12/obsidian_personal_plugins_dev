'use strict';
// Integrate the expression candidate with installed sync, never with the trial scheduler.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), cp = require('node:child_process'), crypto = require('node:crypto');
const patches = require('./sync-patches.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/expression-sync/word-workbench');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const before = hashes(), baselineHash = 'e2c1ceb6776a9ad42314a8fc25ae3d38af4a7fd925fd77611251ba831b1967a7';
let baseline = fs.readFileSync(path.join(installed, 'main.js'), 'utf8'), baselineSource = 'installed 0.5.5';
if (before['main.js'] !== baselineHash) {
  const reviewed = JSON.parse(cp.execFileSync('git', ['-C', vault, 'show', '488fd80:90-助手区/单词插件/检查记录/expression-sync-build.json'], { encoding: 'utf8' }));
  if (before['main.js'] !== reviewed.files['main.js']) throw new Error('Installed baseline changed; stop integration');
  baselineSource = 'Git code-only tag word-workbench-installed-before-expression-sync-20261111';
  baseline = cp.execFileSync('git', ['-C', vault, 'show', 'word-workbench-installed-before-expression-sync-20261111:main.js'], { encoding: 'utf8', maxBuffer: 10000000 });
  if (sha(baseline) !== baselineHash) throw new Error('Saved code baseline differs');
}
function extractText(text) {
  const box = { exports: {} };
  vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No host calls'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, f]) => { const s = f.toString(); return [id, s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')).replace(/\r\n/g, '\n')]; }));
}
function extract(file) { return extractText(fs.readFileSync(file, 'utf8')); }
function segment(text, a, b) { const start = text.indexOf(a), end = text.indexOf(b, start); if (start < 0 || end < 0) throw new Error('Missing segment ' + a); return text.slice(start, end); }
function once(text, a, b) { if (!text.includes(a) || text.indexOf(a) !== text.lastIndexOf(a)) throw new Error('Missing/ambiguous expression integration: ' + a.slice(0, 90)); return text.replace(a, () => b); }
cp.execFileSync(process.execPath, [path.join(root, 'scripts/build-expression.cjs')], { encoding: 'utf8' });
const sources = extract(path.join(root, 'output/expression-loop/word-workbench/main.js')), current = extractText(baseline);
const vocabulary = segment(current['./core.js'], '  function isLegacyWord(', '  function bucketOf(');
sources['./core.js'] = sources['./core.js'].replace(segment(sources['./core.js'], '  function isLegacyWord(', '  function bucketOf('), () => vocabulary);
sources['./main.js'] = patches.main(sources['./main.js']);
sources['./ui.js'] = patches.ui(sources['./ui.js']);
const review = segment(current['./ui.js'], '    function renderReview() {', '    function renderCompose() {');
sources['./ui.js'] = sources['./ui.js'].replace(segment(sources['./ui.js'], '    function renderReview() {', '    function renderCompose() {'), () => review);
for (const [call, intent] of [
  ['Core.rewriteMaterial(state, module, draft)', "['material-rewrite', module, draft]"],
  ['Core.saveRefinement(state, module, draft)', "['refinement-save', module, draft]"]
]) sources['./main.js'] = once(sources['./main.js'], 'this.plugin.transact(state => ' + call + ')', 'this.plugin.transact(state => ' + call + ', ' + intent + ')');
sources['./main.js'] = once(sources['./main.js'], 'this.transact(state => Core.attachRefinementFeedback(state, id, revisionId, result.feedback))', "this.transact(state => Core.attachRefinementFeedback(state, id, revisionId, result.feedback), ['refinement-feedback', id, revisionId, result.feedback])");
for (const id of ['./sync-core.js', './sync-host.js', './sync-ui.js']) sources[id] = current[id];
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL EXPRESSION + SYNC CANDIDATE — NOT INSTALLED. Old vocabulary schedule preserved. */
'use strict';
const hostRequire=require;
const factories={
${factories}
};
const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw new Error('Unknown module: '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');
`;
new vm.Script(bundle); fs.mkdirSync(target, { recursive: true }); fs.writeFileSync(path.join(target, 'main.js'), bundle);
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'manifest.json'), 'utf8'));
manifest.version = '0.5.7'; manifest.description = 'Local candidate: expression polishing with append-only sync; existing vocabulary algorithm retained.';
fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.copyFileSync(path.join(root, 'output/expression-loop/word-workbench/styles.css'), path.join(target, 'styles.css'));
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Installed files changed concurrently; inspect');
const report = { at: new Date().toISOString(), installed: false, baselineSource, baselineSHA256: baselineHash, realLearningDataWrites: 0, appCalls: 0, trialSchedulerIncluded: false,
  installedHashesBefore: before, installedHashesAfter: after, installedFilesUnchanged: true,
  vocabularyScheduleAndQueueIdentical: segment(sources['./core.js'], '  function isLegacyWord(', '  function bucketOf(') === vocabulary,
  vocabularyReviewUIIdentical: segment(sources['./ui.js'], '    function renderReview() {', '    function renderCompose() {') === review,
  syncFactoriesIdentical: ['./sync-core.js', './sync-host.js', './sync-ui.js'].every(id => sources[id] === current[id]),
  expressionEntryIncluded: sources['./ui.js'].includes("'就地打磨'"),
  files: Object.fromEntries(names.filter(name => name !== 'data.json').map(name => [name, sha(fs.readFileSync(path.join(target, name)))])) };
fs.writeFileSync(path.join(root, '检查记录/expression-sync-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
