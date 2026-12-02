'use strict';
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function coreOf(bundle) {
  const module = { exports: {} };
  vm.runInNewContext(bundle.replace(/module\.exports\s*=\s*load\('\.\/main\.js'\);/, "module.exports=load('./core.js');"), { module, require() { throw new Error('Only pure core may be loaded'); } });
  return module.exports;
}
const candidate = fs.readFileSync(path.join(root, 'output/expression-loop/word-workbench/main.js'), 'utf8');
const baseline = cp.execFileSync('git', ['-C', vault, 'show', 'b45a701:90-助手区/单词插件/测试包/word-workbench/main.js'], { encoding: 'utf8', maxBuffer: 1000000 });
const dataPath = path.join(vault, '.obsidian/plugins/word-workbench/data.json'), bytes = fs.readFileSync(dataPath), state = JSON.parse(bytes);
const before = JSON.stringify(state), core = coreOf(candidate), old = coreOf(baseline);
core.validateState(state);
if (JSON.stringify(state) !== before) throw new Error('Candidate mutates loaded learning data');
const queueChecks = [];
for (const limit of [0, 1, 20, 60]) {
  const next = JSON.parse(before); next.settings.dailyNewLimit = limit;
  for (const mode of ['recognition', 'spelling']) {
    const same = JSON.stringify(core.queueFor(next, mode)) === JSON.stringify(old.queueFor(next, mode));
    if (!same) throw new Error('Candidate changed deployed queue: ' + mode + '/' + limit);
    queueChecks.push({ mode, limit, unchanged: same });
  }
}
const installed = path.join(vault, '.obsidian/plugins/word-workbench');
const report = { candidateOnly: true, dataSha256: hash(bytes), dataUnchanged: hash(fs.readFileSync(dataPath)) === hash(bytes),
  installedMainSha256: hash(fs.readFileSync(path.join(installed, 'main.js'))),
  installedMainUnchangedFromPhoneticPatch: fs.readFileSync(path.join(installed, 'main.js'), 'utf8') === baseline,
  sourceGradingEngineUnchanged: fs.readFileSync(path.join(vault, '90-助手区/英语批改/grade.cjs')).equals(cp.execFileSync('git', ['-C', vault, 'show', 'b45a701:90-助手区/英语批改/grade.cjs'])),
  queueChecks, oldDataReadWithoutMigration: true, actualAIRequests: 0, appCalls: 0 };
if (!report.dataUnchanged || !report.installedMainUnchangedFromPhoneticPatch || !report.sourceGradingEngineUnchanged) throw new Error('Protected file changed; inspect before delivery');
fs.writeFileSync(path.join(root, '检查记录/expression-protection.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
