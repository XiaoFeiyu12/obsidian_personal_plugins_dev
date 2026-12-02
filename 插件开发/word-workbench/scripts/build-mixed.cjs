'use strict';
// Local candidate only. Never deploy or call the application.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const patches = require('./mixed-patches.cjs'), day = require('./day-patches.cjs');
const baseline = require('./mixed-baseline.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/mixed-learning/word-workbench');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const before = hashes(), expected = '46e1f4ee0388e36dab4d0a526469c32d348731291bb455edb075e96b9c3d329d';
const original = baseline.read(), box = { exports: {} };
vm.runInNewContext(original.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No application loads'); } });
const body = factory => { const text = factory.toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); };
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => [id, body(factory)])), previous = { ...sources };
sources['./core.js'] = day.core(sources['./core.js']);
sources['./sync-core.js'] = day.sync(sources['./sync-core.js']);
sources['./sync-host.js'] = day.host(sources['./sync-host.js']);
sources['./ui.js'] = patches.ui(sources['./ui.js']);
// The existing main host passes the frozen event straight to Core.review, without version filtering.
if (!sources['./main.js'].includes('return Core.review(state, event);')) throw new Error('Unknown main host record contract');
for (const name of ['mixed-queue', 'group-session', 'day-scheduler']) sources['./' + name + '.js'] = fs.readFileSync(path.join(root, 'src/' + name + '.js'), 'utf8');
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL MIXED LEARNING CANDIDATE — NOT INSTALLED. Day-versioned review; upgrade all clients before use. */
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
manifest.version = '0.6.1'; manifest.description = 'English workbench: mixed small groups, recognition before spelling, group recap, 04:00 learning-day schedules. Upgrade all clients before new-version answers.';
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.copyFileSync(path.join(installed, 'styles.css'), path.join(output, 'styles.css'));
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Installed files changed concurrently; inspect before proceeding');
const touched = new Set(['./core.js', './sync-core.js', './sync-host.js', './ui.js']);
const report = { at: new Date().toISOString(), installed: false, baselineSHA256: expected, schema: 2,
  baselineSource: before['main.js'] === expected ? 'installed 0.6.0' : 'Git code-only tag ' + baseline.ROLLBACK_TAG,
  realLearningDataWrites: 0, appCalls: 0, installedHashesBefore: before, installedHashesAfter: after,
  installedFilesUnchanged: true, oldHistoryRewritten: false,
  unchangedFactories: Object.keys(previous).filter(id => !touched.has(id)).map(id => ({ id, unchanged: sources[id] === previous[id] })),
  expressionPolishingPreserved: ['就地打磨', '表达打磨'].every(text => sources['./ui.js'].includes(text)),
  files: Object.fromEntries(names.filter(name => name !== 'data.json').map(name => [name, sha(fs.readFileSync(path.join(output, name)))])) };
if (!report.expressionPolishingPreserved || report.unchangedFactories.some(row => !row.unchanged)) throw new Error('Unrelated feature changed');
fs.writeFileSync(path.join(root, '检查记录/mixed-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
