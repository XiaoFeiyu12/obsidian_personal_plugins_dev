'use strict';
// 2026-11-14 用户明确批准的 0.7.0 -> 0.7.1 三代码文件更新；无应用重载、数据迁移或网络。
// 默认只预检；--apply 保存代码专用 Git 回退标签后更新。不得整库 checkout 此标签。
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench');
const candidateDir = path.join(root, 'output/cards/word-workbench');
const names = ['main.js', 'styles.css', 'manifest.json'];
const approved = {
  'main.js': 'c3f4d1f3e1aa1d0853fd866046330e253494a1d01a6213e0b32049614e0496ef',
  'styles.css': '2593bac17e409a708883c2c30b14e2fb79ff274ca697aac5a08f355542e1cb1d',
  'manifest.json': 'f8ef59aedbe8315c278ad0d4a4241b947b5ecec07b8ccf302f3f6d1240def7b1'
};
const tag = 'word-workbench-before-0.7.1';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], {input, maxBuffer:10000000});
const gitText = (args, input) => git(args, input).toString('utf8').trim();
const build = readJson('检查记录/cards-build.json'), browser = readJson('检查记录/cards-browser.json');
if (build.version !== '0.7.1' || build.schedulerTouched || build.dataMigration || build.unchangedFactories.some(row => !row.unchanged)) throw Error('构建记录不符，停止');
if (browser.failures.length || browser.requests !== 0 || browser.checks.length !== 421 || browser.checks.some(row => !row.ok)) throw Error('浏览器回执不符，停止');
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(candidateDir, name))]));
for (const name of names) if (sha(candidate[name]) !== approved[name] || build.files[name].sha256 !== approved[name]) throw Error('不是准确获批候选：' + name);
const manifest = JSON.parse(candidate['manifest.json'].toString('utf8'));
if (manifest.id !== 'word-workbench' || manifest.version !== '0.7.1' || manifest.isDesktopOnly !== false) throw Error('候选manifest异常');
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
const oldReport = readJson('检查记录/cards-deploy.json');
if (JSON.parse(current['manifest.json'].toString('utf8')).version !== '0.7.0') throw Error('当前安装不是0.7.0，先核查，不重复部署');
for (const name of names) if (sha(current[name]) !== oldReport.files[name]) throw Error('当前安装与0.7.0回执不同，未覆盖：' + name);
const dataPath = path.join(installed, 'data.json');
const dataBefore = sha(fs.readFileSync(dataPath)); // 只计算哈希，不解析、不写入、不落库正文。
if (!process.argv.includes('--apply')) {
  console.log(JSON.stringify({dryRun:true, from:'0.7.0', to:'0.7.1', candidate:approved, rollbackTag:tag, dataSha256:dataBefore}, null, 2));
  process.exit(0);
}
if (!gitText(['tag', '--list', tag])) {
  const rows = names.slice().sort().map(name => '100644 blob ' + gitText(['hash-object','-w','--no-filters','--',path.join(installed,name)]) + '\t' + name + '\n').join('');
  const tree = gitText(['mktree'], rows);
  const commit = gitText(['commit-tree',tree,'-p','HEAD','-m','保存0.7.1安装前的0.7.0三个代码文件，不包含学习数据']);
  git(['tag',tag,commit]);
}
for (const name of names) if (!git(['show',tag + ':' + name]).equals(current[name])) throw Error('回退标签校验失败，未安装');
// 写入前再核对，避免预检期间覆盖意外变化。
for (const name of names) if (!fs.readFileSync(path.join(installed,name)).equals(current[name])) throw Error('预检后代码有变化，未安装');
const written = [];
try {
  for (const name of names) {
    fs.writeFileSync(path.join(installed,name),candidate[name]); written.push(name);
    if (sha(fs.readFileSync(path.join(installed,name))) !== approved[name]) throw Error('写后哈希不符：' + name);
  }
} catch (error) {
  throw Error(error.message + '；已写入：' + written.join(', ') + '；回退代码标签：' + tag + '；未操作data.json，不自动重试');
}
const dataAfter = sha(fs.readFileSync(dataPath));
const report = {
  at:new Date().toISOString(), approval:'用户明确回复“允许更新在用插件”，限已审0.7.1三个代码文件',
  from:'0.7.0',to:'0.7.1',installedToDisk:true,reloaded:false,
  rollbackTag:tag,rollbackCommit:gitText(['rev-parse',tag]),
  rollback:'仅用 git show ' + tag + ':<文件> 恢复三个代码文件后重启；标签为代码专用树，不得整库checkout，不动data.json',
  files:approved,dataSha256Before:dataBefore,dataSha256After:dataAfter,dataUnchanged:dataBefore === dataAfter,
  note:'只核验磁盘文件；运行中与手机端未验收。如数据哈希变化，不覆盖或自动恢复学习数据。'
};
fs.writeFileSync(path.join(root,'检查记录/cards-interactions-deploy.json'),JSON.stringify(report,null,2) + '\n');
console.log(JSON.stringify(report,null,2));
if (!report.dataUnchanged) process.exitCode = 1;
