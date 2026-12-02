'use strict';
// Existing pure and memory-host suites are executed against the combined bundle.
const Module = require('node:module'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'output/expression-sync/word-workbench/main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No app loads'); } });
const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id).exports;
  if (!Object.hasOwn(box.exports, id)) throw new Error('Blocked host dependency: ' + id);
  const module = { exports: {} }, t = box.exports[id].toString(); cache.set(id, module);
  new Function('module', 'exports', 'require', t.slice(t.indexOf('{') + 1, t.lastIndexOf('}')))(module, module.exports, load); return module.exports;
}
const targets = new Map(['core', 'sync-core', 'sync-host', 'practice-draft'].map(name => [path.join(root, 'src/' + name + '.js'), './' + name + '.js']));
const original = Module._load;
Module._load = function (request, parent, isMain) {
  if (typeof request === 'string' && parent && request.startsWith('.')) {
    let file = path.resolve(path.dirname(parent.filename), request); if (!path.extname(file)) file += '.js';
    if (targets.has(file)) return load(targets.get(file));
  }
  return original.call(this, request, parent, isMain);
};
