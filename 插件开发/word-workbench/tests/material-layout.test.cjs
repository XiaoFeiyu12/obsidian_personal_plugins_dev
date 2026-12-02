'use strict';
// Static, host-free regression. Reads installed code only, never data.json.
const fs = require('node:fs'), path = require('node:path');
const vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const main = fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/main.js'), 'utf8');
const ending = "module.exports=load('./main.js');";
assert.equal(main.split(ending).length, 2);
const box = { exports: {} };
vm.runInNewContext(main.replace(ending, 'module.exports=factories;'), {
  module: box, require() { throw Error('Host access forbidden'); }
});
const factory = box.exports['./ui.js'].toString();
const original = factory.slice(factory.indexOf('{') + 1, factory.lastIndexOf('}'));
const patch = require('../scripts/material-layout-patches.cjs');
const candidate = patch.ui(original);
new vm.Script('(function(module,exports,require){' + candidate + '})');
assert.throws(() => patch.ui(candidate), /drift/);
assert.throws(() => patch.ui(original.replace("field(form, '来源',", "field(form, '来源变化',")), /drift/);
const sections = text => new Map(text.split(/(?=^    function )/m).map(part => [
  (part.match(/^    function (\w+)/) || ['', 'preamble'])[1], part
]));
const before = sections(original), after = sections(candidate);
const changed = [...before.keys()].filter(name => before.get(name) !== after.get(name));
assert.deepEqual(changed.sort(), [
  'renderMaterials', 'renderMaterialLibrary', 'renderInlineRewrite', 'renderRefinement',
  'renderMaterialForm', 'renderTopicManager', 'renderMaterialRecall'
].sort());
// This static check proves renderer scope, syntax and fail-closed markers.
// Interaction/consent behavior is covered separately by browser regression.
console.log(JSON.stringify({ syntax: true, reapplyRefused: true, driftRefused: true,
  changedRenderers: changed, unchangedSections: [...before.keys()].filter(name => before.get(name) === after.get(name)).length,
  realDataRead: false, hostCalls: 0 }));
