'use strict';
// Exact candidate factories only; all application calls stay inside test stubs.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), Module = require('node:module');
const root = path.resolve(__dirname, '..'), box = { exports: {} }, cache = new Map();
vm.runInNewContext(fs.readFileSync(path.join(root, 'output/free-dictionary/word-workbench/main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app loads'); } });
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  if (!Object.hasOwn(box.exports, id)) throw Error('Host dependency blocked: ' + id);
  const text = box.exports[id].toString(), module = { exports: {} }; cache.set(id, module);
  new Function('module', 'exports', 'require', text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')))(module, module.exports, load); return module.exports;
}
require('./cycle-fixture.cjs').candidate = () => load;
const original = Module._load, sourceRoot = path.join(root, 'src');
const targets = new Map(['core', 'sync-core', 'sync-host', 'practice-draft', 'mixed-queue', 'group-session', 'day-scheduler', 'cycle-scheduler', 'cycle-queue', 'online-dictionary', 'online-dictionary-host'].map(name => [path.join(sourceRoot, name + '.js'), './' + name + '.js']));
Module._load = function(request, parent, isMain) {
  if (typeof request === 'string' && parent && request.startsWith('.')) {
    let file = path.resolve(path.dirname(parent.filename), request); if (!path.extname(file)) file += '.js';
    if (targets.has(file)) return load(targets.get(file));
  }
  return original.call(this, request, parent, isMain);
};
