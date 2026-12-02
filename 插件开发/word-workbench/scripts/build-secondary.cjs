'use strict';
// Local presentation candidate, never install or load an application.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/secondary-layout/word-workbench');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const before = hashes(), expected = '12bb5f49f3a12aa5134b6cdae2d5c20b55d947417553c161ae20ad90894c9fdc';
if (before['main.js'] !== expected) throw Error('Installed 0.6.2 differs; refusing unknown baseline');
const source = fs.readFileSync(path.join(installed, 'main.js'), 'utf8'), box = { exports: {} };
vm.runInNewContext(source.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app/host calls'); } });
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))]; })), previous = { ...sources };
sources['./ui.js'] = require('./secondary-layout-patches.cjs').ui(require('./material-layout-patches.cjs').ui(sources['./ui.js']));
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL SECONDARY PAGE LAYOUT CANDIDATE — NOT INSTALLED. All learning and sync modules unchanged from 0.6.2. */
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
const css = fs.readFileSync(path.join(installed, 'styles.css'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src/secondary-layout.css'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'manifest.json'), 'utf8'));
manifest.version = '0.6.3'; manifest.description = 'English workbench: unified translation, writing and practice layouts. Learning and sync behavior unchanged from 0.6.2.';
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'main.js'), bundle); fs.writeFileSync(path.join(output, 'styles.css'), css);
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Installed code/data changed during build; inspect');
const report = { at: new Date().toISOString(), installed: false, presentationOnly: true, baselineSHA256: expected,
  installedHashesBefore: before, installedHashesAfter: after, realLearningDataWrites: 0, appCalls: 0,
  unchangedFactories: Object.keys(previous).filter(id => id !== './ui.js').map(id => ({ id, unchanged: sources[id] === previous[id] })),
  files: Object.fromEntries(names.filter(name => name !== 'data.json').map(name => [name, sha(fs.readFileSync(path.join(output, name)))])) };
if (report.unchangedFactories.some(row => !row.unchanged)) throw Error('Non-UI module changed');
fs.writeFileSync(path.join(root, '检查记录/secondary-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
