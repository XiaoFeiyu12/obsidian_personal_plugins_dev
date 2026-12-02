'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const { localDateTime, schedulingInfo } = require('../src/review-aids.js');
test('date label uses local calendar fields and never invents a date for malformed input', () => {
  assert.equal(localDateTime(new Date(2040, 3, 5, 16, 17, 0)), '2040-04-05 16:17');
  assert.equal(localDateTime('not-a-date'), '');
  assert.match(schedulingInfo(null).text, /未开始/);
  for (const dueAt of [null, '', 'not-a-date']) assert.match(schedulingInfo({ dueAt }).text, /排期无效/);
});
test('saved future, overdue and immediate due are distinguished without mutating progress', () => {
  const now = new Date('2040-04-05T00:00:00Z');
  const progress = { dueAt: '2040-04-06T00:00:00Z', intervalDays: 1, ease: 2.5, repetitions: 1 };
  const before = JSON.stringify(progress);
  assert.match(schedulingInfo(progress, now).text, /本机时间/);
  assert(!/已到期|可立即重刷/.test(schedulingInfo(progress, now).text));
  assert.equal(JSON.stringify(progress), before);
  assert.match(schedulingInfo({ ...progress, dueAt: now.toISOString() }, now).text, /已到期/);
  assert.match(schedulingInfo({ ...progress, dueAt: now.toISOString(), intervalDays: 0 }, now).text, /可立即重刷/);
});
test('compiled candidate preserves every old factory except UI, including full scheduler and sync code', () => {
  const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
  const installed = fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/main.js'), 'utf8');
  assert.equal(crypto.createHash('sha256').update(installed).digest('hex'), 'e2c1ceb6776a9ad42314a8fc25ae3d38af4a7fd925fd77611251ba831b1967a7');
  const candidate = fs.readFileSync(path.join(root, 'output/review-aids/word-workbench/main.js'), 'utf8');
  const extract = text => { const module = { exports: {} }; vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module, require() { throw new Error('No real host'); } }); return module.exports; };
  const a = extract(installed), b = extract(candidate);
  const body = factory => { const text = factory.toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')).trim(); };
  for (const id of Object.keys(a)) {
    if (id === './ui.js') assert.notEqual(body(a[id]), body(b[id]));
    else assert.equal(body(a[id]), body(b[id]), 'Unchanged: ' + id);
  }
  assert.equal(typeof b['./review-aids.js'], 'function');
});
