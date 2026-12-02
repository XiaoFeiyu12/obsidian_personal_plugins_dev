'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const Core = require('../src/core.js');
const draft = (extra = {}) => ({ kind: 'phrase', chinese: '保护文化遗产', english: 'preserve cultural heritage',
  topic: '传统文化', example: 'AI 自拟示例：We should preserve cultural heritage.', note: '记录动词搭配',
  source: '', origin: 'AI补充', ...extra });
const at = '2026-10-23T12:35:00.000Z';

test('legacy libraries load byte-equivalent objects without new arrays or migration', () => {
  const old = Core.addWord(Core.freshState(), 'culture', { pos: 'n.', meaning: '文化' });
  const before = Core.clone(old);
  assert.equal(Core.validateState(old), old);
  assert.deepEqual(Core.materialsFor(old, 'translation'), []);
  assert.deepEqual(old, before);
  assert(!Object.prototype.hasOwnProperty.call(old, 'materials'));
});
test('translation and writing add independently without changing vocabulary or scheduling', () => {
  let state = Core.addWord(Core.freshState(), 'culture', { pos: 'n.', meaning: '文化' });
  const words = Core.clone(state.entries), stats = Core.todayStats(state), previous = Core.clone(state);
  state = Core.saveMaterial(state, 'translation', draft(), at);
  state = Core.saveMaterial(state, 'writing', draft(), at);
  assert.deepEqual(state.entries, words); assert.deepEqual(state.events, []);
  assert.deepEqual(Core.todayStats(state), stats);
  assert.equal(Core.materialsFor(state, 'translation').length, 1);
  assert.equal(Core.materialsFor(state, 'writing').length, 1);
  assert.equal(state.revision, previous.revision + 2);
  assert(!Object.prototype.hasOwnProperty.call(previous, 'materials'));
});
test('paragraph line breaks, placeholders and punctuation survive add, edit and JSON roundtrip', () => {
  let state = Core.saveMaterial(Core.freshState(), 'writing', draft({ kind: 'paragraph',
    chinese: '  第一段\r\n第二段  ', english: '  First paragraph.\r\nSecond paragraph: … enables [sb.] to …  ' }), at);
  const item = state.materials[0];
  assert.equal(item.english, 'First paragraph.\nSecond paragraph: … enables [sb.] to …');
  state = Core.saveMaterial(state, 'writing', { ...item, topic: '教育', note: '注意使用边界' }, '2026-10-23T12:36:00.000Z');
  assert.equal(state.materials.length, 1); assert.equal(state.materials[0].id, item.id);
  assert.equal(state.materials[0].createdAt, at); assert.equal(state.materials[0].version, 2);
  assert.equal(state.materials[0].topic, '教育');
  assert.deepEqual(Core.validateState(JSON.parse(JSON.stringify(state))), state);
});
test('invalid module, kind, origin, empty, oversized or wrong-type fields cannot mutate state', () => {
  const state = Core.freshState(), before = Core.clone(state);
  for (const patch of [{ chinese: '' }, { english: ' ' }, { chinese: 'English only' }, { english: '纯中文' },
    { kind: 'novel' }, { kind: 'toString' }, { origin: '已核验' }, { topic: 'a'.repeat(81) },
    { english: 'x'.repeat(12001) }, { note: {} }]) assert.throws(() => Core.saveMaterial(state, 'translation', draft(patch), at));
  assert.throws(() => Core.saveMaterial(state, 'vocabulary', draft(), at), /模块/);
  assert.throws(() => Core.saveMaterial(state, 'translation', draft(), 'not a date'), /时间/);
  assert.deepEqual(state, before);
});
test('same-module duplicates rejected; different valid wording is not judged wrong or merged', () => {
  let state = Core.saveMaterial(Core.freshState(), 'translation', draft(), at);
  assert.throws(() => Core.saveMaterial(state, 'translation', draft({ english: ' PRESERVE  cultural heritage ' }), at), /已存在/);
  state = Core.saveMaterial(state, 'translation', draft({ english: 'protect cultural heritage' }), at);
  assert.equal(state.materials.length, 2); assert.deepEqual(state.events, []);
});
test('cross-module overwrite, missing IDs and stale editor versions are rejected', () => {
  const first = Core.saveMaterial(Core.freshState(), 'translation', draft(), at);
  const item = first.materials[0];
  assert.throws(() => Core.saveMaterial(first, 'writing', item, at), /当前模块/);
  assert.throws(() => Core.saveMaterial(first, 'translation', { ...item, id: 'mat-missing' }, at), /当前模块/);
  const second = Core.saveMaterial(first, 'translation', { ...item, note: '新的提醒' }, at);
  assert.throws(() => Core.saveMaterial(second, 'translation', { ...item, note: '旧视图修改' }, at), /另一视图/);
  assert.equal(second.materials[0].note, '新的提醒');
});
test('corrupt material extensions stop load instead of silently clearing them', () => {
  for (const materials of [null, {}, [{ id: 'bad' }]]) assert.throws(() => Core.validateState({ ...Core.freshState(), materials }), /素材/);
  const valid = Core.saveMaterial(Core.freshState(), 'translation', draft(), at);
  assert.throws(() => Core.validateState({ ...valid, materials: [...valid.materials, valid.materials[0]] }), /重复/);
  const invalid = Core.clone(valid); invalid.materials[0].updatedAt = '2020-01-01';
  assert.throws(() => Core.validateState(invalid), /早于/);
});
test('vocabulary additions, aliases and review preserve material extensions', () => {
  let state = Core.saveMaterial(Core.freshState(), 'writing', draft(), at);
  const materials = Core.clone(state.materials);
  state = Core.addWord(state, 'culture', { pos: 'n.', meaning: '文化' });
  state = Core.setAliases(state, state.entries[0].id, ['cultures']);
  state = Core.review(state, { id: state.entries[0].id, mode: 'spelling', correct: true, typed: 'culture', eventId: 'module-isolation', at });
  assert.deepEqual(state.materials, materials); assert.equal(state.events.length, 1);
});
test('real current vocabulary remains identical after material changes in an isolated clone', () => {
  const file = path.resolve(__dirname, '../../../.obsidian/plugins/word-workbench/data.json');
  const raw = fs.readFileSync(file, 'utf8'), old = JSON.parse(raw), before = Core.clone(old);
  let next = Core.saveMaterial(old, 'translation', draft(), at);
  next = Core.saveMaterial(next, 'writing', draft(), at);
  for (const key of Object.keys(before).filter(key => !['revision', 'materials'].includes(key))) assert.deepEqual(next[key], before[key]);
  assert.deepEqual(old, before); assert.equal(fs.readFileSync(file, 'utf8'), raw);
});

test('material list and one-click recall share module/topic/text filters without mutation', () => {
  let state = Core.saveMaterial(Core.freshState(), 'translation', draft({ topic: '文化' }), at);
  state = Core.saveMaterial(state, 'translation', draft({ chinese: '另一种中文', english: 'A second expression.', topic: '文化', note: '搭配提醒' }), '2026-10-23T12:36:00.000Z');
  state = Core.saveMaterial(state, 'translation', draft({ chinese: '第三种中文', english: 'A third expression.', topic: '科技' }), at);
  state = Core.saveMaterial(state, 'writing', draft({ topic: '文化' }), at);
  const before = Core.clone(state), all = Core.filterMaterials(state, 'translation');
  assert.equal(all.length, 3); assert.equal(all[0].english, 'A second expression.');
  assert.equal(Core.filterMaterials(state, 'translation', '', '文化').length, 2);
  assert.equal(Core.filterMaterials(state, 'translation', ' SECOND ', '文化').length, 1);
  assert.equal(Core.filterMaterials(state, 'translation', '搭配提醒', '文化').length, 1);
  assert.deepEqual(Core.filterMaterials(state, 'translation', 'not present', '文化'), []);
  assert.equal(Core.filterMaterials(state, 'writing', '', '文化').length, 1);
  assert.deepEqual(state, before);
});
