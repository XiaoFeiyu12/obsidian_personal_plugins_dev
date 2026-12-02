'use strict';
// Candidate only. Preserve deployed vocabulary queue behavior without overwriting it.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const target = path.join(root, 'output/expression-loop/word-workbench');
const baseline = cp.execFileSync('git', ['-C', vault, 'show', 'b45a701:90-助手区/单词插件/测试包/word-workbench/main.js'], { encoding: 'utf8', maxBuffer: 1000000 });
const box = { exports: {} };
vm.runInNewContext(baseline.replace("module.exports = load('./main.js');", 'module.exports = factories;'), { module: box, require() { throw new Error('No host loading in builder'); } });
const factory = box.exports['./core.js'].toString();
const deployedCore = factory.slice(factory.indexOf('{') + 1, factory.lastIndexOf('}'));
const between = (text, start, end) => { const a = text.indexOf(start), b = text.indexOf(end, a); if (a < 0 || b < 0) throw new Error('Missing build marker: ' + start); return text.slice(a, b); };
const queue = between(deployedCore, '  function queueTiers(', '  function letterHint(');
const names = ['core', 'ui', 'main', 'practice-draft'];
const sources = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8')]));
sources.core = sources.core.replace(between(sources.core, '  function queueTiers(', '  function letterHint('), () => queue);
// Retain the running interface's per-round wording/default-merge protections.
sources.main = sources.main.replace('const draft = { ...this.plugin.state.settings };', 'const draft = { ...Core.DEFAULTS, ...this.plugin.state.settings };')
  .replace("setName('每日新录词上限').setDesc('每个方向每天最多引入多少个新录入的词；旧系统导入的词不受此限。填 0 表示不限制。到期复习也不受此限。')", "setName('每轮卡片上限').setDesc('每轮先排到期词，其余未开始的词（含导入词）补满；填0表示不限制。')");
sources.ui = sources.ui.replace("['待认词', summary.dueRecognition]", "['本轮认词', summary.dueRecognition]").replace("['待默写', summary.dueSpelling]", "['本轮默写', summary.dueSpelling]");
sources.ui = sources.ui.replace(/      const quota = Core\.newWordQuota\([^\n]+\n      if \(quota\.[^\n]+\n/, '');
if (/const quota = Core\.newWordQuota/.test(sources.ui)) throw new Error('Outdated quota UI remains; inspect before building');
const factories = names.map(name => JSON.stringify('./' + name + '.js') + ':function(module,exports,require){\n' + sources[name] + '\n}').join(',\n');
const bundle = "/* LOCAL EXPRESSION CANDIDATE — NOT INSTALLED */\n'use strict';\nconst hostRequire=require;\nconst factories={\n" + factories + "\n};\nconst cache=new Map();\nfunction load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw new Error('Unknown module: '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}\nmodule.exports=load('./main.js');\n";
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(target, 'main.js'), bundle);
// Browser entrypoints contain no host adapter or child_process access.
for (const name of ['core', 'ui']) fs.writeFileSync(path.join(root, 'output/expression-loop', name + '.js'), sources[name]);
for (const name of ['manifest.json', 'styles.css']) fs.copyFileSync(path.join(root, name), path.join(target, name));
const report = { installed: false, baseline: 'b45a701', queuePreserved: between(sources.core, '  function queueTiers(', '  function letterHint(') === queue, output: path.relative(vault, target).replace(/\\/g, '/'), files: {} };
for (const name of ['main.js', 'manifest.json', 'styles.css']) report.files[name] = crypto.createHash('sha256').update(fs.readFileSync(path.join(target, name))).digest('hex');
fs.writeFileSync(path.join(root, '检查记录/expression-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
