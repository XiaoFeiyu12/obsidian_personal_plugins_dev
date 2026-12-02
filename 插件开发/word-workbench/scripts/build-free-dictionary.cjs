'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), output = path.join(root, 'output/free-dictionary/word-workbench');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
const expected = { 'main.js': '12bb5f49f3a12aa5134b6cdae2d5c20b55d947417553c161ae20ad90894c9fdc',
  'manifest.json': '1bbeb0d2242fc1e92bd467beaa4bb8c31755e2394f03991b0c335cf928ab965b',
  'styles.css': '2801d55bf32ab2e5c195d5d705080db4dfd40783a5fed71afc98892810894bcf' };
const before = hashes();
for (const [name, hash] of Object.entries(expected)) if (before[name] !== hash) throw Error('Unknown installed baseline: ' + name);
const source = fs.readFileSync(path.join(installed, 'main.js'), 'utf8'), box = { exports: {} };
vm.runInNewContext(source.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app loads'); } });
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const s = factory.toString(); return [id, s.slice(s.indexOf('{') + 1, s.lastIndexOf('}'))]; })), previous = { ...sources };
sources['./ui.js'] = require('./free-dictionary-ui-patches.cjs').ui(sources['./ui.js']);
sources['./main.js'] = require('./free-dictionary-host-patches.cjs').host(sources['./main.js']);
for (const name of ['online-dictionary', 'online-dictionary-host']) sources['./' + name + '.js'] = fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
// Copy unchanged factories literally, including their wrapper whitespace.
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':' + (previous[id] === text ? box.exports[id].toString() : 'function(module,exports,require){\n' + text + '\n}')).join(',\n');
const bundle = `/* LOCAL FREE DICTIONARY CANDIDATE — NOT INSTALLED. Original learning/sync behavior retained. */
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
const css = fs.readFileSync(path.join(installed, 'styles.css'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'src/free-dictionary.css'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(installed, 'manifest.json'), 'utf8'));
manifest.version = '0.6.4'; manifest.description = 'English workbench: active free web dictionary lookup with local fallback. Existing learning and sync retained.';
fs.mkdirSync(output, { recursive: true });
for (const [name, content] of Object.entries({ 'main.js': bundle, 'styles.css': css, 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' })) fs.writeFileSync(path.join(output, name), content);
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('Installed code/data changed during build; inspect before continuing');
const report = { at: new Date().toISOString(), installed: false, realLearningDataWrites: 0, appCalls: 0, installedHashesBefore: before, installedHashesAfter: after,
  unchangedFactories: Object.keys(previous).filter(id => !['./ui.js', './main.js'].includes(id)).map(id => ({ id, unchanged: sources[id] === previous[id] })),
  files: Object.fromEntries(Object.keys(expected).map(name => [name, sha(fs.readFileSync(path.join(output, name)))])) };
if (report.unchangedFactories.some(row => !row.unchanged)) throw Error('Protected core module changed');
fs.writeFileSync(path.join(root, '检查记录/free-dictionary-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
