'use strict';
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..'), installed = path.join(vault, '.obsidian/plugins/word-workbench');
const tag = 'word-workbench-installed-before-layout-20261112';
const previous = {
  'main.js': 'fca37b4ec916ee98c89b8cdd5d4f28ea26a7c4dc983a9d1258d2f238c9c6ed2b',
  'manifest.json': '66eacb2f9d35363a0c3ace5f2ba9d03802221ab580512179e981b36bbea95ab7',
  'styles.css': '11c6d51916cd31dc189eb57813cc765d104973b066d258b681886e9b9fd641f6'
};
const candidate = {
  'main.js': '12bb5f49f3a12aa5134b6cdae2d5c20b55d947417553c161ae20ad90894c9fdc',
  'manifest.json': '1bbeb0d2242fc1e92bd467beaa4bb8c31755e2394f03991b0c335cf928ab965b',
  'styles.css': '2801d55bf32ab2e5c195d5d705080db4dfd40783a5fed71afc98892810894bcf'
};
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function read(name) {
  if (!Object.hasOwn(previous, name)) throw Error('Unknown code baseline file: ' + name);
  const current = fs.readFileSync(path.join(installed, 'main.js'));
  let bytes;
  if (sha(current) === previous['main.js']) bytes = fs.readFileSync(path.join(installed, name));
  else {
    if (sha(current) !== candidate['main.js']) throw Error('Unknown installed code; baseline read stopped');
    bytes = cp.execFileSync('git', ['-C', vault, 'show', tag + ':' + name], { maxBuffer: 10000000 });
  }
  if (sha(bytes) !== previous[name]) throw Error('Saved/current 0.6.1 code baseline differs: ' + name);
  return bytes;
}
module.exports = { root, vault, installed, tag, previous, candidate, sha, read };
