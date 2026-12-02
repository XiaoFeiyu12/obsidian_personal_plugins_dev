'use strict';
// Read the deployed bundle ONLY as input; write a separate sync-only candidate.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), cp = require('node:child_process');
const patches = require('./sync-patches.cjs');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench');
const target = path.join(root, 'output/sync-journal/word-workbench');
let base = fs.readFileSync(path.join(installed, 'main.js'), 'utf8');
const expected = '1379d232f0f509e8dab5dd4e4c737c2a0467d81644da0f5b1bc5b0cc6aafd11b';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
let baselineSource = 'reviewed installed 0.5.4';
const rollbackTag = 'word-workbench-installed-before-sync-20261108';
const gitBaseline = name => cp.execFileSync('git', ['-C', vault, 'show', rollbackTag + ':' + name], { maxBuffer: 1000000 });
if (sha(base) !== expected) {
  // After approved deployment the installed bundle is naturally no longer 0.5.4.
  // Rebuild from the verified Git code baseline, not from an overlay of an overlay.
  base = gitBaseline('main.js').toString('utf8'); baselineSource = 'Git code-only tag ' + rollbackTag;
  if (sha(base) !== expected) throw new Error('Git baseline differs from reviewed 0.5.4; stop rebuild');
}
const box = { exports: {} };
const marker = "module.exports = load('./main.js');";
if (base.split(marker).length !== 2) throw new Error('Unknown installed bundler');
vm.runInNewContext(base.replace(marker, 'module.exports = factories;'), { module: box, require() { throw new Error('No host calls during build'); } });
const sources = {};
for (const [id, factory] of Object.entries(box.exports)) { const str = factory.toString(); sources[id] = str.slice(str.indexOf('{') + 1, str.lastIndexOf('}')).replace(/^\r?\n/, '').replace(/\r\n/g, '\n'); }
const originalCore = sources['./core.js'];
sources['./main.js'] = patches.main(sources['./main.js']);
sources['./ui.js'] = patches.ui(sources['./ui.js']);
for (const name of ['sync-core', 'sync-host', 'sync-ui']) sources['./' + name + '.js'] = fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
const factories = Object.entries(sources).map(([id, text]) => JSON.stringify(id) + ':function(module,exports,require){\n' + text + '\n}').join(',\n');
const bundle = `/* LOCAL SYNC CANDIDATE — NOT INSTALLED; deployed vocabulary core preserved */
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
fs.mkdirSync(target, { recursive: true }); fs.writeFileSync(path.join(target, 'main.js'), bundle);
const baselineFile = name => baselineSource.startsWith('Git ') ? gitBaseline(name) : fs.readFileSync(path.join(installed, name));
fs.writeFileSync(path.join(target, 'styles.css'), baselineFile('styles.css'));
const manifest = JSON.parse(baselineFile('manifest.json').toString('utf8'));
manifest.version = '0.5.5'; manifest.description = 'Local English workbench with append-only learning sync. Candidate; cross-device acceptance pending.';
fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const report = { at: new Date().toISOString(), installed: false, baselineSource, baselineSHA256: expected, corePreserved: sources['./core.js'] === originalCore,
  unrelatedExpressionCandidateIncluded: false, output: path.relative(vault, target).replace(/\\/g, '/'), files: {} };
for (const name of ['main.js', 'manifest.json', 'styles.css']) report.files[name] = sha(fs.readFileSync(path.join(target, name)));
fs.writeFileSync(path.join(root, '检查记录/sync-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
