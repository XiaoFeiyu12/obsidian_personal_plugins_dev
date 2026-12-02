'use strict';
// Disk-only deployment. Never call Obsidian/eval/reload; never write data.json.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const installed = path.join(vault, '.obsidian/plugins/word-workbench');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const git = name => cp.execFileSync('git', ['-C', vault, 'show', 'word-workbench-installed-before-20261105:' + name]);
const report = JSON.parse(fs.readFileSync(path.join(root, '检查记录/phonetic-build.json'), 'utf8'));
const candidate = fs.readFileSync(path.join(root, '测试包/word-workbench/main.js'));
if (hash(candidate) !== report.files['main.js']) throw new Error('Candidate changed after testing');
for (const name of ['main.js', 'styles.css', 'manifest.json']) {
  if (!fs.readFileSync(path.join(installed, name)).equals(git(name))) throw new Error('Installed code changed; stop without overwrite: ' + name);
}
const dataFile = path.join(installed, 'data.json'), before = hash(fs.readFileSync(dataFile));
const integrated = JSON.parse(fs.readFileSync(path.join(root, '检查记录/phonetic-local.json'), 'utf8'));
if (before !== integrated.dataSha256After) throw new Error('Learning data changed since integration; recheck before deploying');
fs.writeFileSync(path.join(installed, 'main.js'), candidate);
const after = hash(fs.readFileSync(dataFile)), written = hash(fs.readFileSync(path.join(installed, 'main.js')));
if (written !== report.files['main.js'] || before !== after) throw new Error('Post-deployment check failed; inspect before any further action');
const result = { installedOnDisk: true, loadedInObsidian: 'not verified; manual restart required',
  changedFiles: ['main.js'], candidateSha256: written, dataSha256Before: before, dataSha256After: after,
  dataUnchanged: before === after, rollbackTag: 'word-workbench-installed-before-20261105', appCalls: 0 };
fs.writeFileSync(path.join(root, '检查记录/phonetic-deploy.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
