'use strict';
// User-approved disk-only deployment. Dry-run unless --apply is explicit.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/review-cycle/word-workbench');
const names = ['main.js', 'manifest.json', 'styles.css'], tag = 'word-workbench-installed-before-cycle-20261111', approvedCommit = 'd6bb1f6';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const record = name => JSON.parse(git(['show', approvedCommit + ':90-助手区/单词插件/检查记录/' + name + '.json']).toString('utf8'));
const approved = record('cycle-build'), tests = record('cycle-tests'), browser = record('cycle-browser');
if (tests.pass !== 160 || tests.fail !== 0 || tests.exitCode !== 0 || browser.requests !== 0 || browser.pageErrors.length || browser.views.length !== 3) throw new Error('Reviewed test evidence differs');
const candidate = Object.fromEntries(names.map(n => [n, fs.readFileSync(path.join(target, n))]));
const current = Object.fromEntries(names.map(n => [n, fs.readFileSync(path.join(installed, n))]));
for (const n of names) {
  if (sha(candidate[n]) !== approved.files[n] || browser.sha256[n] !== approved.files[n]) throw new Error('Candidate changed after review: ' + n);
  if (sha(current[n]) !== approved.installedHashesBefore[n]) throw new Error('Installed baseline changed; stop: ' + n);
}
const manifest = JSON.parse(candidate['manifest.json'].toString('utf8'));
if (manifest.id !== 'word-workbench' || manifest.version !== '0.6.0' || manifest.isDesktopOnly !== false || !approved.expressionPolishingPreserved) throw new Error('Unexpected candidate or expression regression');
if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dryRun: true, approvedCommit, files: approved.files, baselineMatches: true, dataWrites: 0, appCalls: 0 }, null, 2)); process.exit(0); }
// A code-only Git tree: never checkout this tag across the entire Vault.
if (text(['tag', '--list', tag])) {
  for (const n of names) if (!git(['show', tag + ':' + n]).equals(current[n])) throw new Error('Existing rollback tag differs');
} else {
  const rows = names.slice().sort().map(n => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, n)]) + '\t' + n + '\n').join('');
  const tree = git(['mktree'], rows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存复习周期安装前0.5.7实际代码，表达同步完整，仅三代码文件']);
  git(['tag', tag, commit]);
}
for (const n of names) if (!git(['show', tag + ':' + n]).equals(current[n])) throw new Error('Git code backup byte verification failed');
const dataPath = path.join(installed, 'data.json'), before = sha(fs.readFileSync(dataPath));
const result = { at: new Date().toISOString(), approvedCommit, approval: '用户明确要求“顺便把之前那个背单词的改动也安装了”',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollbackScope: 'code-only tree; never whole-Vault checkout or replace learning data; after schema2 answers do not downgrade without migration review',
  installedOnDisk: false, loadedInObsidian: 'not verified; manual restart required', dataSha256Before: before,
  dataWrites: 0, appCalls: 0, syncSettingsWrites: 0, pluginReloaded: false, oldHistoryRewritten: false, expressionPolishingPreserved: true, changedFiles: [] };
try {
  for (const n of names) {
    if (!fs.readFileSync(path.join(installed, n)).equals(current[n])) throw new Error('Installed code changed during deployment: ' + n);
    if (!candidate[n].equals(current[n])) { fs.writeFileSync(path.join(installed, n), candidate[n]); result.changedFiles.push(n); }
  }
  result.files = Object.fromEntries(names.map(n => [n, sha(fs.readFileSync(path.join(installed, n)))]));
  for (const n of names) if (result.files[n] !== approved.files[n]) throw new Error('Post-install code mismatch: ' + n);
  result.installedOnDisk = true;
  result.dataSha256After = sha(fs.readFileSync(dataPath)); result.dataUnchanged = before === result.dataSha256After;
  if (!result.dataUnchanged) throw new Error('Data changed concurrently; no data write attempted, not rolled back');
  result.status = 'disk installation verified; runtime and other devices unverified';
} catch (error) { result.error = error.message; process.exitCode = 1; }
fs.writeFileSync(path.join(root, '检查记录/cycle-deploy.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2));
