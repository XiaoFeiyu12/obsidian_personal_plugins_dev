'use strict';
// 用户已批准安装 0.7.0 候选。默认 dry-run；--apply 才写插件目录三个代码文件，绝不碰 data.json。
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/cards/word-workbench');
const names = ['main.js', 'manifest.json', 'styles.css'], tag = 'word-workbench-before-0.7.0';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const build = JSON.parse(fs.readFileSync(path.join(root, '检查记录/cards-build.json'), 'utf8'));
const browser = JSON.parse(fs.readFileSync(path.join(root, '检查记录/cards-browser.json'), 'utf8'));
if (build.version !== '0.7.0' || build.installed !== false || build.schedulerTouched || build.dataMigration || build.unchangedFactories.some(row => !row.unchanged)) throw Error('构建记录不符合批准范围');
if (browser.failures.length || browser.requests !== 0) throw Error('浏览器核对未全部通过');
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(target, name))]));
for (const name of names) if (sha(candidate[name]) !== build.files[name].sha256) throw Error('候选文件与构建记录不一致：' + name);
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
const manifest = JSON.parse(candidate['manifest.json']);
if (manifest.id !== 'word-workbench' || manifest.version !== '0.7.0' || manifest.isDesktopOnly !== false) throw Error('manifest 异常');
const dataPath = path.join(installed, 'data.json'), dataBefore = sha(fs.readFileSync(dataPath));
if (!process.argv.includes('--apply')) {
  console.log(JSON.stringify({ dryRun: true, from: JSON.parse(current['manifest.json']).version, to: manifest.version,
    installedNow: Object.fromEntries(names.map(n => [n, sha(current[n])])), dataSha256: dataBefore }, null, 2));
  process.exit(0);
}
// 回退点：把当前已安装的三个代码文件存成 git 标签（只含这三个文件，不是整库快照）。
if (text(['tag', '--list', tag])) {
  for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('已有回退标签与当前安装不一致，停止');
} else {
  const rows = names.slice().sort().map(name => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, name)]) + '\t' + name + '\n').join('');
  const tree = git(['mktree'], rows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存0.7.0安装前实际三个代码文件，回退只换代码不覆盖学习数据']);
  git(['tag', tag, commit]);
}
for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('回退标签字节校验失败');
for (const name of names) {
  const temp = path.join(installed, name + '.ww-new');
  fs.writeFileSync(temp, candidate[name]); fs.renameSync(temp, path.join(installed, name));
}
for (const name of names) if (sha(fs.readFileSync(path.join(installed, name))) !== build.files[name].sha256) throw Error('安装后校验失败：' + name);
const dataAfter = sha(fs.readFileSync(dataPath));
const report = { at: new Date().toISOString(), approval: '用户看过预览与说明后回复“可以我很喜欢”', from: JSON.parse(current['manifest.json']).version, to: '0.7.0',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollback: 'git show ' + tag + ':<文件> 写回插件目录三个代码文件后重载；不动 data.json',
  files: Object.fromEntries(names.map(n => [n, build.files[n].sha256])), dataSha256Before: dataBefore, dataSha256After: dataAfter, dataUnchanged: dataBefore === dataAfter };
fs.writeFileSync(path.join(root, '检查记录/cards-deploy.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
