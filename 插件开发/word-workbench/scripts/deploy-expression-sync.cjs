'use strict';
// Explicitly approved disk-only installation, dry-run by default.
// Never load Obsidian, reload a plugin, write data.json, or alter sync settings.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/expression-sync/word-workbench');
const names = ['main.js', 'manifest.json', 'styles.css'], tag = 'word-workbench-installed-before-expression-sync-20261111';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const approvedCommit = '488fd80', approved = JSON.parse(git(['show', approvedCommit + ':90-助手区/单词插件/检查记录/expression-sync-build.json']).toString('utf8'));
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(target, name))]));
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
for (const name of names) {
  if (sha(candidate[name]) !== approved.files[name]) throw new Error('Candidate changed from approved 488fd80: ' + name);
  if (sha(current[name]) !== approved.installedHashesBefore[name]) throw new Error('Installed baseline changed; stop before overwrite: ' + name);
}
const manifest = JSON.parse(candidate['manifest.json'].toString('utf8'));
if (manifest.id !== 'word-workbench' || manifest.version !== '0.5.7' || manifest.isDesktopOnly !== false) throw new Error('Unexpected candidate manifest');
const tests = JSON.parse(git(['show', approvedCommit + ':90-助手区/单词插件/检查记录/expression-sync-tests.json']).toString('utf8'));
if (tests.tests !== 128 || tests.pass !== 128 || tests.fail !== 0 || tests.exitCode !== 0) throw new Error('Approved test evidence differs');
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, baselineMatches: true, approvedCommit, candidateFiles: approved.files, dataWrites: 0, appCalls: 0 }, null, 2)); process.exit(0); }
// This tag is a code-only tree, never a whole-Vault rollback point.
if (text(['tag', '--list', tag])) {
  for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw new Error('Existing code backup differs');
} else {
  const rows = names.slice().sort().map(name => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, name)]) + '\t' + name + '\n').join('');
  const tree = git(['mktree'], rows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存表达整合安装前0.5.5实际三文件，仅代码无学习数据']);
  git(['tag', tag, commit]);
}
for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw new Error('Code backup byte verification failed');
const dataPath = path.join(installed, 'data.json'), dataBefore = sha(fs.readFileSync(dataPath));
const result = { at: new Date().toISOString(), approvedCommit, approval: '用户明确选择“安装 0.5.7，恢复表达入口”',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollbackScope: 'code-only; retrieve named blobs, never whole-Vault checkout; verify saved expression compatibility first',
  dataSha256Before: dataBefore, dataWrites: 0, syncSettingsWrites: 0, appCalls: 0, pluginReloaded: false, trialSchedulerIncluded: false,
  installedOnDisk: false, loadedInObsidian: 'unverified; manual restart required', changedFiles: [] };
try {
  for (const name of names) {
    if (!fs.readFileSync(path.join(installed, name)).equals(current[name])) throw new Error('Installed code changed during deployment: ' + name);
    if (!candidate[name].equals(current[name])) { fs.writeFileSync(path.join(installed, name), candidate[name]); result.changedFiles.push(name); }
  }
  result.files = Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
  for (const name of names) if (result.files[name] !== approved.files[name]) throw new Error('Installed file mismatch: ' + name);
  result.installedOnDisk = true;
  result.dataSha256After = sha(fs.readFileSync(dataPath)); result.dataUnchanged = dataBefore === result.dataSha256After;
  if (!result.dataUnchanged) throw new Error('Learning data changed concurrently; source unknown, not overwritten or rolled back');
  result.status = 'disk installation verified; runtime and other devices unverified';
} catch (error) { result.error = error.message; process.exitCode = 1; }
fs.writeFileSync(path.join(root, '检查记录/expression-sync-deploy.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
