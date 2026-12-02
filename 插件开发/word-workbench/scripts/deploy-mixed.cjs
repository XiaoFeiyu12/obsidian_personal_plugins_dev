'use strict';
// Explicitly approved disk-only install; dry-run unless --apply. Never touches learning data.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const baseline = require('./mixed-baseline.cjs'), { root, vault, sha, ROLLBACK_TAG: tag } = baseline;
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/mixed-learning/word-workbench');
const names = ['main.js', 'manifest.json', 'styles.css'], approvedCommit = 'a7b5070';
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const record = relative => JSON.parse(git(['show', approvedCommit + ':90-助手区/单词插件/' + relative]).toString('utf8'));
const approved = record('检查记录/mixed-build.json'), tests = record('检查记录/mixed-tests.json'), browser = record('output/mixed-learning/mixed-browser-report.json');
if (tests.pass !== 201 || tests.fail !== 0 || tests.exitCode !== 0 || browser.requests !== 0 || browser.pageErrors.length || browser.views.length !== 3
  || browser.views.some(v => v.assertions !== 63 || !v.noHorizontalOverflow || Object.values(v.compatibility).reduce((n, item) => n + item.passed, 0) !== 101)) throw Error('Approved evidence changed');
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(target, name))]));
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
for (const name of names) {
  if (sha(candidate[name]) !== approved.files[name] || browser.sha256[name] !== approved.files[name]) throw Error('Candidate changed after approval: ' + name);
  if (sha(current[name]) !== approved.installedHashesBefore[name]) throw Error('Installed baseline changed; inspect before applying: ' + name);
}
if (tests.candidateSHA256 !== approved.files['main.js'] || approved.files['main.js'] !== baseline.CANDIDATE) throw Error('Candidate/test identity mismatch');
const manifest = JSON.parse(candidate['manifest.json'].toString('utf8'));
if (manifest.id !== 'word-workbench' || manifest.version !== '0.6.1' || manifest.isDesktopOnly !== false || !approved.expressionPolishingPreserved) throw Error('Unexpected candidate');
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, approvedCommit, baselineMatches: true, candidateFiles: approved.files, dataWrites: 0, appCalls: 0 }, null, 2)); process.exit(0); }
// A code-only tree, not a Vault snapshot: never checkout this tag across the whole Vault.
if (text(['tag', '--list', tag])) {
  for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('Existing rollback tag differs');
} else {
  const rows = names.slice().sort().map(name => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, name)]) + '\t' + name + '\n').join('');
  const tree = git(['mktree'], rows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存混合背词安装前0.6.0实际代码，三文件逐字保留，不含学习数据']);
  git(['tag', tag, commit]);
}
for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw Error('Git code rollback verification failed');
const dataPath = path.join(installed, 'data.json'), before = sha(fs.readFileSync(dataPath));
const result = { at: new Date().toISOString(), approvedCommit, approval: '用户在已说明代码范围、Git回退、同版同区及新排期降级限制后明确回复“安装”',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollbackScope: 'code-only; never whole-Vault checkout or replace learning data; v3 answers prevent direct downgrade',
  installedOnDisk: false, loadedInObsidian: 'unverified; manual restart required',
  dataSha256Before: before, dataWrites: 0, appCalls: 0, syncSettingsWrites: 0, pluginReloaded: false,
  oldHistoryRewritten: false, expressionPolishingPreserved: true, changedFiles: [], status: 'rollback verified; installing approved code' };
const reportPath = path.join(root, '检查记录/mixed-deploy.json');
fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
try {
  for (const name of names) {
    if (!fs.readFileSync(path.join(installed, name)).equals(current[name])) throw Error('Installed code changed concurrently: ' + name);
    if (!candidate[name].equals(current[name])) { fs.writeFileSync(path.join(installed, name), candidate[name]); result.changedFiles.push(name); }
  }
  result.files = Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
  for (const name of names) if (result.files[name] !== approved.files[name]) throw Error('Post-install mismatch: ' + name);
  result.installedOnDisk = true;
  result.dataSha256After = sha(fs.readFileSync(dataPath)); result.dataUnchanged = before === result.dataSha256After;
  if (!result.dataUnchanged) throw Error('Data changed concurrently; not written or rolled back by this installer');
  result.status = 'disk installation verified; runtime/other devices/timezones unverified';
} catch (error) { result.error = error.message; process.exitCode = 1; }
fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2));
