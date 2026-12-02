'use strict';
// Explicit local candidate only. Never deploy, call an app, or rewrite learning files.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), cp = require('node:child_process');
const patches = require('./cycle-patches.cjs'), aids = require('./review-aids-patches.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/review-cycle/word-workbench');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(n => [n, sha(fs.readFileSync(path.join(installed, n)))]));
const before = hashes(), expected = '508261af030118a376210cb28ca648a8bf44a49538d9045d1275bdc6b8bee76d';
let original = fs.readFileSync(path.join(installed, 'main.js'), 'utf8'), baselineSource = 'installed expression/sync 0.5.7';
if (before['main.js'] !== expected) {
  if (before['main.js'] !== '46e1f4ee0388e36dab4d0a526469c32d348731291bb455edb075e96b9c3d329d') throw new Error('Installed baseline changed; candidate build stopped');
  baselineSource = 'Git code-only tag word-workbench-installed-before-cycle-20261111';
  original = cp.execFileSync('git', ['-C', vault, 'show', 'word-workbench-installed-before-cycle-20261111:main.js'], { encoding: 'utf8', maxBuffer: 10000000 });
  if (sha(original) !== expected) throw new Error('Saved expression baseline differs');
}
const box = { exports: {} };
vm.runInNewContext(original.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No app loads'); } });
const body = f => { const t = f.toString(); return t.slice(t.indexOf('{') + 1, t.lastIndexOf('}')); };
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, f]) => [id, body(f)])), previous = { ...sources };
sources['./core.js'] = patches.core(sources['./core.js']);
sources['./ui.js'] = patches.ui(aids.ui(sources['./ui.js']));
sources['./sync-core.js'] = patches.sync(sources['./sync-core.js']);
sources['./sync-host.js'] = patches.host(sources['./sync-host.js']);
for (const name of ['review-aids', 'cycle-scheduler', 'cycle-queue']) sources['./' + name + '.js'] = fs.readFileSync(path.join(root, 'src/' + name + '.js'), 'utf8');
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL REVIEW CYCLE TRIAL — NOT INSTALLED. Schema2 after first trial answer. */
'use strict';
const hostRequire=require;
const factories={
${factories}
};
const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw new Error('Unknown module: '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');
`;
new vm.Script(bundle); fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(path.join(output, 'main.js'), bundle);
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'manifest.json'), 'utf8'));
manifest.version = '0.6.0'; manifest.description = 'English workbench: expression polishing, synced review cycles, separate new/review queues and typo confirmation. Upgrade all learning clients before use.';
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.copyFileSync(path.join(installed, 'styles.css'), path.join(output, 'styles.css'));
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Installed files changed concurrently; inspect before continuing');
const report = { at: new Date().toISOString(), installed: false, baselineSource, baselineSHA256: expected, schemaAfterTrial: 2, oldHistoryRewritten: false, realLearningDataWrites: 0, appCalls: 0,
  installedHashesBefore: before, installedHashesAfter: after, installedFilesUnchanged: true,
  expressionPolishingPreserved: sources['./ui.js'].includes("'就地打磨'") && sources['./core.js'].includes('function rewriteMaterial(') && sources['./core.js'].includes('function saveRefinement('),
  unchangedFactories: ['./main.js', './sync-ui.js', './practice-draft.js'].map(id => ({ id, unchanged: sources[id] === previous[id] })),
  files: Object.fromEntries(names.filter(n => n !== 'data.json').map(n => [n, sha(fs.readFileSync(path.join(output, n)))])) };
if (!report.expressionPolishingPreserved || report.unchangedFactories.some(row => !row.unchanged)) throw new Error('Expression or unrelated host/UI changed');
fs.writeFileSync(path.join(root, '检查记录/cycle-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
