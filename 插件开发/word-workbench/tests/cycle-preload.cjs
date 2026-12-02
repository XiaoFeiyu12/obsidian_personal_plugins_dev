'use strict';
// Redirect existing pure/host-mock tests onto the exact candidate, never a live app.
const Module = require('node:module'), path = require('node:path');
const load = require('./cycle-fixture.cjs').candidate(), original = Module._load;
const root = path.resolve(__dirname, '../src');
const targets = new Map(['core', 'sync-core', 'sync-host', 'practice-draft'].map(name => [path.join(root, name + '.js'), './' + name + '.js']));
Module._load = function (request, parent, isMain) {
  if (typeof request === 'string' && parent && request.startsWith('.')) {
    let file = path.resolve(path.dirname(parent.filename), request); if (!path.extname(file)) file += '.js';
    if (targets.has(file)) return load(targets.get(file));
  }
  return original.call(this, request, parent, isMain);
};
