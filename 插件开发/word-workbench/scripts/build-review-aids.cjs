'use strict';
// Overlay the currently installed 0.5.5 UI only. No app calls or installed writes.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const patches = require('./review-aids-patches.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/review-aids/word-workbench');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const protectedNames = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const before = Object.fromEntries(protectedNames.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const expected = 'e2c1ceb6776a9ad42314a8fc25ae3d38af4a7fd925fd77611251ba831b1967a7';
if (before['main.js'] !== expected) throw new Error('Installed code changed from reviewed 0.5.5; do not overwrite it');
const original = fs.readFileSync(path.join(installed, 'main.js'), 'utf8');
const marker = "module.exports=load('./main.js');";
if (original.split(marker).length !== 2) throw new Error('Unknown deployed bundler');
const box = { exports: {} };
vm.runInNewContext(original.replace(marker, 'module.exports=factories;'), { module: box, require() { throw new Error('No host loading in build'); } });
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))]; }));
const previous = { ...sources }; sources['./ui.js'] = patches.ui(sources['./ui.js']);
sources['./review-aids.js'] = fs.readFileSync(path.join(root, 'src/review-aids.js'), 'utf8');
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL REVIEW UI CANDIDATE — NOT INSTALLED; scheduler and sync preserved */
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
fs.copyFileSync(path.join(installed, 'styles.css'), path.join(output, 'styles.css'));
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'manifest.json'), 'utf8'));
manifest.version = '0.5.6'; manifest.description = 'Local English workbench: review time display and scoped Alt+H hint. UI candidate; scheduler unchanged.';
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const after = Object.fromEntries(protectedNames.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const report = { at: new Date().toISOString(), installed: false, baselineSHA256: expected, installedHashesBefore: before, installedHashesAfter: after,
  installedFilesUnchanged: protectedNames.every(name => before[name] === after[name]),
  unchangedFactories: Object.keys(previous).filter(id => id !== './ui.js').map(id => ({ id, unchanged: sources[id] === previous[id] })),
  algorithmChanged: false, realLearningDataWrites: 0, appCalls: 0, files: {} };
for (const name of ['main.js', 'manifest.json', 'styles.css']) report.files[name] = sha(fs.readFileSync(path.join(output, name)));
if (!report.installedFilesUnchanged || report.unchangedFactories.some(item => !item.unchanged)) throw new Error('Baseline changed during UI build; inspect');
fs.writeFileSync(path.join(root, '检查记录/review-aids-build.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
