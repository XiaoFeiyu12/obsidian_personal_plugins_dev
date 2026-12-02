'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), cp = require('node:child_process'), crypto = require('node:crypto');
function loadSource(text) {
  const box = { exports: {} };
  vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No host loads'); } });
  const cache = new Map();
  function load(id) {
    if (cache.has(id)) return cache.get(id).exports;
    if (!Object.hasOwn(box.exports, id)) throw new Error('Host dependency blocked: ' + id);
    const t = box.exports[id].toString(), body = t.slice(t.indexOf('{') + 1, t.lastIndexOf('}'));
    const module = { exports: {} }; cache.set(id, module);
    new Function('module', 'exports', 'require', body)(module, module.exports, load); return module.exports;
  }
  return load;
}
function loadBundle(filename) { return loadSource(fs.readFileSync(filename, 'utf8')); }
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
function candidate() { return loadBundle(path.join(root, 'output/review-cycle/word-workbench/main.js')); }
function legacy() {
  let text = fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/main.js'), 'utf8');
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  const expected = '508261af030118a376210cb28ca648a8bf44a49538d9045d1275bdc6b8bee76d';
  if (sha(text) !== expected) {
    if (!['46e1f4ee0388e36dab4d0a526469c32d348731291bb455edb075e96b9c3d329d', 'fca37b4ec916ee98c89b8cdd5d4f28ea26a7c4dc983a9d1258d2f238c9c6ed2b', '12bb5f49f3a12aa5134b6cdae2d5c20b55d947417553c161ae20ad90894c9fdc'].includes(sha(text))) throw new Error('Unknown installed baseline for legacy tests');
    text = cp.execFileSync('git', ['-C', vault, 'show', 'word-workbench-installed-before-cycle-20261111:main.js'], { encoding: 'utf8', maxBuffer: 10000000 });
    if (sha(text) !== expected) throw new Error('Saved legacy code differs');
  }
  return loadSource(text);
}
module.exports = { candidate, legacy, root };
