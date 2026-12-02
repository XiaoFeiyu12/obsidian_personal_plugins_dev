'use strict';
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const EXPECTED = '46e1f4ee0388e36dab4d0a526469c32d348731291bb455edb075e96b9c3d329d';
const CANDIDATE = 'fca37b4ec916ee98c89b8cdd5d4f28ea26a7c4dc983a9d1258d2f238c9c6ed2b';
const ROLLBACK_TAG = 'word-workbench-installed-before-mixed-20261111';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
function read() {
  const bytes = fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/main.js'));
  if (sha(bytes) === EXPECTED) return bytes.toString('utf8');
  if (![CANDIDATE, '12bb5f49f3a12aa5134b6cdae2d5c20b55d947417553c161ae20ad90894c9fdc'].includes(sha(bytes))) throw Error('Unknown installed code; baseline read stopped');
  const saved = cp.execFileSync('git', ['-C', vault, 'show', ROLLBACK_TAG + ':main.js'], { maxBuffer: 10000000 });
  if (sha(saved) !== EXPECTED) throw Error('Saved 0.6.0 baseline differs');
  return saved.toString('utf8');
}
module.exports = { read, root, vault, EXPECTED, CANDIDATE, ROLLBACK_TAG, sha };
