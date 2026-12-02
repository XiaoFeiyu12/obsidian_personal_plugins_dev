'use strict';
// Approved disk-only deployment. No application calls, reloads, learning-data writes,
// sync settings, account access or automatic journal activation. Dry-run by default.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench'), target = path.join(root, 'output/sync-journal/word-workbench');
const tag = 'word-workbench-installed-before-sync-20261108';
const names = ['main.js', 'manifest.json', 'styles.css'];
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const git = (args, input) => cp.execFileSync('git', ['-C', vault, ...args], { ...(input === undefined ? {} : { input }), maxBuffer: 10000000 });
const text = args => git(args).toString('utf8').trim();
const build = JSON.parse(fs.readFileSync(path.join(root, '检查记录/sync-build.json'), 'utf8'));
const approved = JSON.parse(git(['show', '894217b:90-助手区/单词插件/检查记录/sync-build.json']).toString('utf8'));
if (JSON.stringify(build.files) !== JSON.stringify(approved.files)) throw new Error('Candidate differs from user-reviewed 894217b; stop before install');
const current = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(installed, name))]));
const candidate = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(target, name))]));
for (const name of names) if (sha(candidate[name]) !== approved.files[name]) throw new Error('Candidate changed after review: ' + name);
const oldHashes = {
  'main.js': '1379d232f0f509e8dab5dd4e4c737c2a0467d81644da0f5b1bc5b0cc6aafd11b',
  'manifest.json': '7f3ce36e18035aa5c04c671542e69c691360173773bcebb4ddf9133835f84503',
  'styles.css': '1b08ac4cd1e36cdba0851e2cf8d3d1adcc9e85339a4c70a2a71f048bbceec23e'
};
for (const name of names) if (sha(current[name]) !== oldHashes[name]) throw new Error('Installed code changed from reviewed baseline: ' + name);
const manifest = JSON.parse(candidate['manifest.json'].toString('utf8'));
if (manifest.id !== 'word-workbench' || manifest.version !== '0.5.5' || manifest.isDesktopOnly !== false) throw new Error('Unexpected candidate manifest');
const apply = process.argv.includes('--apply');
if (!apply) { console.log(JSON.stringify({ dryRun: true, files: approved.files, baselineMatches: true, dataWrites: 0, appCalls: 0 }, null, 2)); process.exit(0); }
// A code-only Git tree, not a Vault snapshot. NEVER checkout this entire tag over
// the Vault; retrieve only the three named code blobs when rollback is authorized.
if (text(['tag', '--list', tag])) {
  for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw new Error('Existing rollback tag does not match current code');
} else {
  const treeRows = names.slice().sort().map(name => '100644 blob ' + text(['hash-object', '-w', '--no-filters', '--', path.join(installed, name)]) + '\t' + name + '\n').join('');
  const tree = git(['mktree'], treeRows).toString('utf8').trim();
  const commit = text(['commit-tree', tree, '-p', 'HEAD', '-m', '保存英语插件同步安装前0.5.4实际代码，仅代码无学习数据']);
  git(['tag', tag, commit]);
}
for (const name of names) if (!git(['show', tag + ':' + name]).equals(current[name])) throw new Error('Git rollback verification failed: ' + name);
const dataPath = path.join(installed, 'data.json'), before = sha(fs.readFileSync(dataPath));
const learningPath = path.join(root, '学习数据'), journalExistedBefore = fs.existsSync(learningPath);
const changedFiles = [], result = { at: new Date().toISOString(), approvedCommit: '894217b', approval: '用户在说明安装影响与边界后明确回复“可以”',
  rollbackTag: tag, rollbackCommit: text(['rev-parse', tag]), rollbackScope: 'code-only tree, retrieve named blobs only; never restore legacy data.json',
  dataSha256Before: before, journalExistedBefore, installedOnDisk: false, loadedInObsidian: 'not verified; manual restart required',
  changedFiles, appCalls: 0, syncSettingsWrites: 0, learningDataWrites: 0, journalActivatedByInstaller: false };
try {
  // Recheck immediately before each replacement; do not overwrite unrelated edits.
  for (const name of names) {
    if (!fs.readFileSync(path.join(installed, name)).equals(current[name])) throw new Error('Installed code changed during deployment: ' + name);
    if (!candidate[name].equals(current[name])) { fs.writeFileSync(path.join(installed, name), candidate[name]); changedFiles.push(name); }
  }
  result.files = Object.fromEntries(names.map(name => [name, sha(fs.readFileSync(path.join(installed, name)))]));
  result.dataSha256After = sha(fs.readFileSync(dataPath)); result.dataUnchanged = before === result.dataSha256After;
  result.journalExistsAfter = fs.existsSync(learningPath);
  for (const name of names) if (result.files[name] !== approved.files[name]) throw new Error('Post-install code mismatch: ' + name);
  result.installedOnDisk = true;
  if (!result.dataUnchanged) throw new Error('Learning data changed during installation; source unknown, not overwritten or rolled back');
  result.status = 'disk installation verified; runtime and cross-device receipt unverified';
} catch (error) { result.error = error.message; process.exitCode = 1; }
fs.writeFileSync(path.join(root, '检查记录/sync-deploy.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
