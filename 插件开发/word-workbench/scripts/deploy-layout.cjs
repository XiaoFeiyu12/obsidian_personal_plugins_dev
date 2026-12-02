'use strict';
// Explicit approved UI-only disk deployment. Dry-run by default, no app/data calls.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { root, vault, installed, tag, previous, candidate: pinned, sha } = require('./layout-baseline.cjs');
const target = path.join(root, 'output/layout-refresh/word-workbench'), approvedCommit = '2a9193d';
const names = ['main.js', 'manifest.json', 'styles.css'];
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const record = relative => JSON.parse(git(['show', approvedCommit + ':90-助手区/单词插件/' + relative]).toString('utf8'));
const approved = record('检查记录/layout-build.json'), tests = record('检查记录/layout-tests.json'), browser = record('output/layout-refresh/layout-browser-report.json');
if (tests.pass !== 202 || tests.fail !== 0 || tests.exitCode !== 0 || browser.status !== 'passed' || browser.checks.length !== 544 || browser.views.length !== 42
  || browser.requests !== 0 || browser.pageErrors.length || !browser.standalonePreview.tested || approved.unchangedFactories.some(row => !row.unchanged)) throw Error('Approved UI-only evidence differs');
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(target, name))]));
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
for (const name of names) {
  if (sha(candidate[name]) !== approved.files[name] || browser.sha256[name] !== approved.files[name] || pinned[name] !== approved.files[name]) throw Error('Approved candidate changed: ' + name);
  if (sha(current[name]) !== previous[name] || previous[name] !== approved.installedHashesBefore[name]) throw Error('Installed baseline differs: ' + name);
}
if (tests.candidateSHA256 !== approved.files['main.js']) throw Error('Candidate unit tests mismatch');
const manifest = JSON.parse(candidate['manifest.json']);
if (manifest.id !== 'word-workbench' || manifest.version !== '0.6.2' || manifest.isDesktopOnly !== false) throw Error('Unexpected manifest');
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, approvedCommit, candidateFiles: pinned, baselineMatches: true, dataWrites: 0, appCalls: 0 }, null, 2)); process.exit(0); }
// This is a three-file code tree, never an entire Vault backup or data downgrade.
if (text(['tag', '--list', tag])) {
  for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('Existing rollback tag differs');
} else {
  const rows = names.slice().sort().map(name => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, name)]) + '\t' + name + '\n').join('');
  const tree = git(['mktree'], rows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存排版安装前0.6.1实际三代码文件，回退不覆盖学习数据']);
  git(['tag', tag, commit]);
}
for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('Git baseline byte verification failed');
const dataPath = path.join(installed, 'data.json'), before = sha(fs.readFileSync(dataPath));
const result = { at: new Date().toISOString(), approvedCommit,
  approval: '用户在看过实际预览并获知确认后安装、仅改UI不动学习数据后明确回复“可以”',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollbackScope: 'code-only 0.6.1 tree; never whole-Vault checkout or replace learning data; no new schema/scheduler',
  installedOnDisk: false, loadedInObsidian: 'unverified; manual restart required', presentationOnly: true,
  dataSha256Before: before, dataWrites: 0, appCalls: 0, syncSettingsWrites: 0, pluginReloaded: false,
  oldHistoryRewritten: false, learningLogicUnchanged: true, changedFiles: [], status: 'rollback verified; installing approved UI' };
const reportPath = path.join(root, '检查记录/layout-deploy.json');
fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
try {
  for (const name of names) {
    if (!fs.readFileSync(path.join(installed, name)).equals(current[name])) throw Error('Installed code changed concurrently: ' + name);
    if (!candidate[name].equals(current[name])) { fs.writeFileSync(path.join(installed, name), candidate[name]); result.changedFiles.push(name); }
  }
  result.files = Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
  for (const name of names) if (result.files[name] !== pinned[name]) throw Error('Post-install code mismatch: ' + name);
  result.installedOnDisk = true; result.dataSha256After = sha(fs.readFileSync(dataPath)); result.dataUnchanged = before === result.dataSha256After;
  if (!result.dataUnchanged) throw Error('Data changed concurrently; not written or rolled back by this installer');
  result.status = 'UI disk install verified; app runtime/other devices unverified';
} catch (error) { result.error = error.message; process.exitCode = 1; }
fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2));
