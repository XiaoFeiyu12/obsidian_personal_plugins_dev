'use strict';
// Redirect every reused pure/host test to the exact final candidate, not src or an older output.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), Module = require('node:module');
const root = path.resolve(__dirname, '..'), filename = path.join(root, 'output/mixed-learning/word-workbench/main.js');
const text = fs.readFileSync(filename, 'utf8'), box = { exports: {} }, cache = new Map();
vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app calls allowed'); } });
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  if (!Object.hasOwn(box.exports, id)) throw Error('Host dependency blocked: ' + id);
  const source = box.exports[id].toString(), body = source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'));
  const module = { exports: {} }; cache.set(id, module);
  new Function('module', 'exports', 'require', body)(module, module.exports, load);
  return module.exports;
}
require('./cycle-fixture.cjs').candidate = () => load;
const sourceRoot = path.join(root, 'src'), original = Module._load;
const targets = new Map(['core', 'sync-core', 'sync-host', 'practice-draft', 'mixed-queue', 'group-session', 'day-scheduler', 'cycle-scheduler', 'cycle-queue']
  .map(name => [path.join(sourceRoot, name + '.js'), './' + name + '.js']));
Module._load = function (request, parent, isMain) {
  if (typeof request === 'string' && parent && request.startsWith('.')) {
    let file = path.resolve(path.dirname(parent.filename), request); if (!path.extname(file)) file += '.js';
    if (targets.has(file)) return load(targets.get(file));
  }
  return original.call(this, request, parent, isMain);
};
