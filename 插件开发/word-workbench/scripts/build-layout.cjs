'use strict';
// A presentation-only local candidate. Never installs or loads the real app.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const baseline = require('./layout-baseline.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/layout-refresh/word-workbench');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const before = hashes(), expected = 'fca37b4ec916ee98c89b8cdd5d4f28ea26a7c4dc983a9d1258d2f238c9c6ed2b';
const original = baseline.read('main.js').toString('utf8'), box = { exports: {} };
vm.runInNewContext(original.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host calls'); } });
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))]; })), previous = { ...sources };
sources['./ui.js'] = require('./layout-patches.cjs').ui(sources['./ui.js']);
const factories = Object.entries(sources).map(([id, source]) => JSON.stringify(id) + ':function(module,exports,require){\n' + source + '\n}').join(',\n');
const bundle = `/* LOCAL PRESENTATION CANDIDATE — NOT INSTALLED. Learning logic identical to reviewed 0.6.1. */
'use strict';
const hostRequire=require;
const factories={
${factories}
};
const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw new Error('Unknown module: '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');
`;
new vm.Script(bundle);
const css = baseline.read('styles.css').toString('utf8') + '\n' + fs.readFileSync(path.join(root, 'src/layout-refresh.css'), 'utf8');
const manifest = JSON.parse(baseline.read('manifest.json').toString('utf8'));
manifest.version = '0.6.2'; manifest.description = 'English workbench: focused vocabulary layout and structured group recap. Learning-day and sync behavior unchanged from 0.6.1.';
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'main.js'), bundle);
fs.writeFileSync(path.join(output, 'styles.css'), css);
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Installed files changed during candidate build; inspect');
const report = { at: new Date().toISOString(), installed: false, presentationOnly: true, baselineSHA256: expected,
  baselineSource: before['main.js'] === expected ? 'installed 0.6.1' : 'Git code-only tag ' + baseline.tag,
  installedHashesBefore: before, installedHashesAfter: after, realLearningDataWrites: 0, appCalls: 0,
  unchangedFactories: Object.keys(previous).filter(id => id !== './ui.js').map(id => ({ id, unchanged: sources[id] === previous[id] })),
  files: Object.fromEntries(names.filter(name => name !== 'data.json').map(name => [name, sha(fs.readFileSync(path.join(output, name)))])) };
if (report.unchangedFactories.some(row => !row.unchanged)) throw Error('Non-UI factory changed');
fs.writeFileSync(path.join(root, '检查记录/layout-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
