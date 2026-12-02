'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const source = require('../scripts/mixed-baseline.cjs').read(), box = { exports: {} };
vm.runInNewContext(source.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('App calls forbidden'); } });
const body = factory => { const text = factory.toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); };
test('mixed UI transform targets the vocabulary-only stats despite repeated preview messages', () => {
  const old = body(box.exports['./ui.js']), text = require('../scripts/mixed-patches.cjs').ui(old);
  new vm.Script(text);
  assert.equal((text.match(/const summary = GroupSession.todayStats/g) || []).length, 2); // render + read-only boundary refresh
  assert.equal((text.match(/预览模式：改动不写回真实数据。/g) || []).length, 2);
  assert.ok(!text.includes("button(nav, '导入旧词'"));
  for (const feature of ['就地打磨', '表达打磨', 'renderPractice', 'renderMaterials']) assert.ok(text.includes(feature), feature);
  assert.ok(text.includes('await host.record(pending);\n      GroupSession.record(s.group, pending);'));
  assert.ok(text.includes('请先重试确认当前作答'));
});
test('UI transform fails closed on an unexpected baseline instead of silently dropping features', () => {
  assert.throws(() => require('../scripts/mixed-patches.cjs').ui('unknown version'), /marker/);
});
test('main host preserves the entire event and has no scheduler filtering to patch', () => {
  const text = body(box.exports['./main.js']);
  assert.ok(text.includes('return Core.review(state, event);'));
  assert.equal((text.match(/event.scheduler === 'cycle-v2'/g) || []).length, 0);
});
