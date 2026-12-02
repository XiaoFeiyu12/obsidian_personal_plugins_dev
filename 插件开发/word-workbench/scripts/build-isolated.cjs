'use strict';
// 本地候选构建：学习视觉候选（0.6.6）→ 卡片/内容库/看板/收录（0.7.0）。只写 output，不安装。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const base = path.join(root, 'baselines/0.6.6');
const out = path.join(root, 'dist/word-workbench');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const expectedBaseHash = '456a77bdb0613bb0366250379344c3762345d185ded2ef8f5dc5812c90680219';
if (hash(fs.readFileSync(path.join(base, 'main.js'))) !== expectedBaseHash) throw Error('Pure-code 0.6.6 baseline mismatch');
const box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(base, 'main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app loads'); } });
const old = box.exports;
const sources = Object.fromEntries(Object.entries(old).map(([id, fn]) => {
  const text = fn.toString();
  return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))];
}));
// 只改 ui 与 main；其余工厂逐字保留（下面会校验）。
sources['./ui.js'] = require('./cards-ui-patches.cjs').ui(sources['./ui.js']);
sources['./main.js'] = require('./cards-main-patches.cjs').main(sources['./main.js']);
sources['./ui.js'] = require('./online-local-ui-patches.cjs').ui(sources['./ui.js']);
sources['./main.js'] = require('./online-local-main-patches.cjs').main(sources['./main.js']);
sources['./sync-host.js'] = require('./online-local-main-patches.cjs').syncHost(sources['./sync-host.js']);
sources['./sync-host.js'] = require('./sync-performance-host-patches.cjs').host(sources['./sync-host.js']);
sources['./ui.js'] = require('./due-session-ui-patches.cjs').ui(sources['./ui.js']);
sources['./ui.js'] = require('./native-assistant-ui-patches.cjs').ui(sources['./ui.js']);
sources['./main.js'] = require('./assistant-channel-main-patches.cjs').main(sources['./main.js']);
sources['./ui.js'] = require('./word-delete-ui-patches.cjs').ui(sources['./ui.js']);
sources['./main.js'] = require('./word-delete-main-patches.cjs').main(sources['./main.js']);
const practiceSafety = require('./practice-retention-patches.cjs');
sources['./main.js'] = practiceSafety.main(sources['./main.js']);
sources['./ui.js'] = practiceSafety.ui(sources['./ui.js']);
// Route only the legacy default to the bundled grader; keep custom settings untouched.
const legacyPracticeLine = 'script: join(base, Core.vaultPath(settings.practiceScript || Core.DEFAULTS.practiceScript)),';
const bundledPracticeLine = `script: join(base, Core.vaultPath((!settings.practiceScript || settings.practiceScript === Core.DEFAULTS.practiceScript)
        ? (this.manifest.dir || (this.app.vault.configDir + '/plugins/word-workbench')) + '/runtime/scripts/grade.cjs'
        : settings.practiceScript)),
      bundledGrader: !settings.practiceScript || settings.practiceScript === Core.DEFAULTS.practiceScript,`;
if (sources['./main.js'].split(legacyPracticeLine).length !== 2) throw Error('Expected grader path anchor');
sources['./main.js'] = sources['./main.js'].replace(legacyPracticeLine, bundledPracticeLine);
for (const [before, after] of [
  ["const { base, script, node } = this.practicePaths();", "const { base, script, node, bundledGrader } = this.practicePaths();"],
  ["const { base, script, inbox, node } = this.practicePaths();", "const { base, script, inbox, node, bundledGrader } = this.practicePaths();"],
  ["[script, '--list-models']", "[script, '--list-models', ...(bundledGrader ? ['--vault=' + base] : [])]"],
  ["[script, '--json', '--inbox=' + inbox]", "[script, '--json', '--inbox=' + inbox, ...(bundledGrader ? ['--vault=' + base] : [])]"]
]) {
  if (!sources['./main.js'].includes(before)) throw Error('Expected grader invocation anchor: ' + before);
  sources['./main.js'] = sources['./main.js'].replaceAll(before, after);
}
// Resolve desktop helpers relative to the installed plugin, not its development tree.
for (const helper of ['expression-coach.cjs', 'vocabulary-assistant.cjs']) {
  const oldPath = "'/90-\u52a9\u624b\u533a/\u5355\u8bcd\u63d2\u4ef6/scripts/" + helper + "'";
  const newPath = "'/' + (this.manifest.dir || (this.app.vault.configDir + '/plugins/word-workbench')) + '/runtime/scripts/" + helper + "'";
  if (sources['./main.js'].split(oldPath).length !== 2) throw Error('Expected exactly one helper path: ' + helper);
  sources['./main.js'] = sources['./main.js'].replace(oldPath, newPath);
}

for (const name of ['sync-materializer', 'online-dictionary-host', 'enrich', 'enrich-host', 'pronounce', 'insights', 'lexigraph', 'collect', 'cards-ui', 'saved-dictionary', 'due-session', 'native-assistant', 'word-delete']) {
  sources['./' + name + '.js'] = fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
}
sources['./collect.js'] = require('./online-local-main-patches.cjs').collect(sources['./collect.js']);
const factories = Object.entries(sources).map(([id, text]) =>
  JSON.stringify(id) + ':' + (old[id] && !['./ui.js', './main.js', './sync-host.js', './online-dictionary-host.js'].includes(id) ? old[id].toString() : 'function(module,exports,require){\n' + text + '\n}')).join(',\n');
const bundle = `/* LOCAL 0.7.4 CANDIDATE. Explicit journal-backed word deletion; no schema or schedule migration. */
'use strict';const hostRequire=require;const factories={${factories}};const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw Error('Unknown module '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');\n`;
new vm.Script(bundle);
const css = [fs.readFileSync(path.join(base, 'styles.css'), 'utf8'), fs.readFileSync(path.join(root, 'src/cards.css'), 'utf8')].join('\n');
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
manifest.version = '0.7.9';
manifest.description = 'English workbench: due recognition and spelling; saved-entry-first online lookup; native Claudian conversations; confirmed word deletion with journal conflict protection and immediate undo.';
fs.mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries({ 'main.js': bundle, 'styles.css': css, 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' })) {
  fs.writeFileSync(path.join(out, name), text);
}
// 受保护工厂必须逐字不变：只允许 ui.js 与 main.js 被补丁改写。
for (const relative of ['scripts/expression-coach.cjs', 'scripts/vocabulary-assistant.cjs', 'scripts/grade.cjs', 'src/core.js']) {
  const target = path.join(out, 'runtime', relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, relative), target);
}
const protectedIds = Object.keys(old).filter(id => !['./ui.js', './main.js', './sync-host.js', './online-dictionary-host.js'].includes(id));
const report = {
  at: new Date().toISOString(), installed: false, version: manifest.version,
  base: 'baselines/0.6.6', baseHash: hash(fs.readFileSync(path.join(base, 'main.js'))),
  addedModules: ['sync-materializer', 'enrich', 'enrich-host', 'pronounce', 'insights', 'lexigraph', 'collect', 'cards-ui', 'saved-dictionary', 'due-session', 'native-assistant', 'word-delete'],
  unchangedFactories: protectedIds.map(id => ({ id, unchanged: bundle.includes(JSON.stringify(id) + ':' + old[id].toString()) })),
  newFieldsOnly: ['tags', 'examples', 'derivatives', 'phrases', 'plural', 'etymology', 'extrasAt', 'extrasSource',
    'phoneticUk', 'phoneticUs', 'starred', 'starAt', 'contexts'],
  schedulerTouched: false, dataMigration: false, lookupPolicy: 'saved-entry-first; explicit-online-only', offlineDictionaryReads: false,
  dueSelection: 'Full snapshot of existing due recognition/spelling, no 5/10-word cap', assistantMode: 'Native Claudian registered open-view command only; no programmatic prompt sending',
  wordDeletion: 'Explicit confirmation; existing journal mode only; retain attempt history; strict immediate undo; no automatic sync enablement',
  syncHostChange: 'Cache validated history and strictly causal single-review replay; reuse parsed immutable records; retain write readback, preflight and original full merge fallback; sync protocol and scheduling unchanged',
  files: Object.fromEntries(['main.js', 'styles.css', 'manifest.json', 'runtime/scripts/expression-coach.cjs', 'runtime/scripts/vocabulary-assistant.cjs', 'runtime/scripts/grade.cjs', 'runtime/src/core.js'].map(name => [name, { bytes: fs.statSync(path.join(out, name)).size, sha256: hash(fs.readFileSync(path.join(out, name))) }]))
};
if (report.unchangedFactories.some(row => !row.unchanged)) throw Error('Protected factory changed: ' + report.unchangedFactories.filter(row => !row.unchanged).map(row => row.id).join(','));
// FSRS 只留档：候选包里不能出现对它的加载或排程调用。
if (/require\((['"])\.\/fsrs\.js\1\)|FsrsScheduler|scheduleFsrs/.test(bundle)) throw Error('fsrs must stay unwired');
fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
fs.writeFileSync(path.join(root, 'reports/cards-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ output: out, version: report.version, modules: Object.keys(sources).length, files: report.files, protectedOk: report.unchangedFactories.every(r => r.unchanged) }, null, 2));
