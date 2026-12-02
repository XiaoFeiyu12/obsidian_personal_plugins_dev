'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Core = require('../src/core.js');
const at = '2026-11-07T01:00:00.000Z', later = '2026-11-07T02:00:00.000Z';
const copy = value => JSON.parse(JSON.stringify(value));
function fixture(english = 'People who have limited access need support.', extra = {}) {
  let state = Core.addWord(Core.freshState(), 'support', { pos: 'n.', meaning: '支持' });
  return Core.saveMaterial(state, 'writing', { kind: 'sentence', chinese: '资源获取受限的人需要支持', english,
    topic: '社会生活', example: 'Example text.', source: 'PRIVATE_SOURCE', note: 'PRIVATE_NOTE', origin: '原文摘录',
    basic: 'need support', usage: '条件说明', selection: 'selected', ...extra }, at);
}
function draft(state, text = 'who have limited access', replacement = 'with limited access', start) {
  const item = state.materials[0];
  start ??= item.english.indexOf(text);
  return { id: item.id, version: item.version, start, end: start + text.length, expected: text, replacement };
}
test('clause replacement preserves originals, metadata, vocabulary and progress, and is immutable', () => {
  const state = fixture(); state.materials[0].topicHistory = [{ from: '旧话题', to: '社会生活', at }];
  const before = copy(state), input = draft(state);
  const preview = Core.rewritePreview(state, 'writing', input);
  assert.equal(preview.after, 'People with limited access need support.');
  const next = Core.rewriteMaterial(state, 'writing', { ...input, reason: '从句改为介词短语', usage: '修饰名词', origin: '个人整理', goal: '简洁' }, later);
  assert.deepEqual(state, before); assert.deepEqual(next.entries, state.entries); assert.deepEqual(next.events, state.events);
  assert.equal(next.revision, state.revision + 1); assert.equal(next.materials[0].version, 2);
  const item = next.materials[0];
  for (const key of Object.keys(state.materials[0]).filter(key => !['version', 'english', 'updatedAt'].includes(key))) assert.deepEqual(item[key], state.materials[0][key]);
  assert.equal(item.updatedAt, later); assert.equal(item.rewrites.length, 1);
  assert.deepEqual(item.rewrites[0], { at: later, baseVersion: 1, start: input.start, end: input.end,
    selected: input.expected, replacement: input.replacement, before: state.materials[0].english, after: preview.after,
    reason: '从句改为介词短语', usage: '修饰名词', origin: '个人整理', goal: '简洁' });
  Core.validateState(next);
});
test('word, second repeated occurrence, multiline sentence range and deletion replace only exact offsets', () => {
  for (const [english, selected, replacement, start, after] of [
    ['I need help.', 'help', 'support', 7, 'I need support.'],
    ['help and help', 'help', 'support', 9, 'help and support'],
    ['One.\nTwo.\nThree.', 'One.\nTwo.', 'First.\nSecond.', 0, 'First.\nSecond.\nThree.'],
    ['I really need help.', 'really ', '', 2, 'I need help.']
  ]) {
    const state = fixture(english), next = Core.rewriteMaterial(state, 'writing', draft(state, selected, replacement, start), later);
    assert.equal(next.materials[0].english, after);
  }
});
test('preview without replacement preserves text while save requires an explicit changed string', () => {
  const state = fixture(), input = draft(state); delete input.replacement;
  const result = Core.rewritePreview(state, 'writing', input);
  assert.equal(result.after, result.before); assert.equal(result.replacement, result.selected);
  assert.throws(() => Core.rewriteMaterial(state, 'writing', input, later));
  assert.throws(() => Core.rewriteMaterial(state, 'writing', { ...input, replacement: input.expected }, later));
  assert.throws(() => Core.rewritePreview(state, 'writing', { ...input, replacement: undefined }));
});
test('version, expected, module and UTF16 boundaries protect against stale or invalid selections', () => {
  const state = fixture('A😀 help.'), before = copy(state), input = draft(state, 'help', 'support');
  for (const change of [{ version: 0 }, { expected: 'wrong' }, { start: -1 }, { start: 1.5 }, { end: 999 },
    { start: input.end }, { start: 1, end: 2, expected: '\ud83d' }, { start: 2, end: 3, expected: '\ude00' }, { rewrites: [] }]) {
    assert.throws(() => Core.rewriteMaterial(state, 'writing', { ...input, ...change }, later));
  }
  assert.throws(() => Core.rewritePreview(state, 'translation', input));
  const next = Core.rewriteMaterial(state, 'writing', input, later);
  assert.throws(() => Core.rewriteMaterial(next, 'writing', input, later));
  assert.deepEqual(state, before);
  assert.equal(Core.rewriteMaterial(state, 'writing', draft(state, '😀', 'happy', 1), later).materials[0].english, 'Ahappy help.');
});
test('strict limits, text types and timestamps reject without mutation', () => {
  const state = fixture('Hello'), input = draft(state, 'Hello', 'Hi'), before = copy(state);
  for (const change of [{ replacement: '' }, { replacement: '123' }, { replacement: 'x'.repeat(12001) },
    { replacement: null }, { reason: 'x'.repeat(1501) }, { reason: false }, { usage: 'x'.repeat(1501) },
    { goal: 'x'.repeat(501) }, { origin: '原文摘录' }]) assert.throws(() => Core.rewriteMaterial(state, 'writing', { ...input, ...change }, later));
  assert.throws(() => Core.rewriteMaterial(state, 'writing', input, 'bad'));
  assert.throws(() => Core.rewriteMaterial(state, 'writing', input, '2026-11-06T00:00:00Z'));
  assert.deepEqual(state, before);
  const large = fixture('a'.repeat(12000));
  assert.throws(() => Core.rewritePreview(large, 'writing', draft(large, 'a', 'aa', 0)));
});
test('ordinary editing keeps trusted history and cannot forge history on new or existing items', () => {
  let state = fixture(); state = Core.rewriteMaterial(state, 'writing', draft(state), later);
  const old = copy(state.materials[0]), input = { ...old, english: 'A later manual edit.' }; delete input.rewrites;
  let next = Core.saveMaterial(state, 'writing', input, later);
  assert.deepEqual(next.materials[0].rewrites, old.rewrites);
  next = Core.saveMaterial(state, 'writing', { ...input, rewrites: [{ fake: true }] }, later);
  assert.deepEqual(next.materials[0].rewrites, old.rewrites);
  assert(!Object.hasOwn(fixture('Test.', { rewrites: [{ fake: true }] }).materials[0], 'rewrites'));
});
test('history validation rejects bad type, inconsistent ranges/equation, order, timestamps and oversized fields', () => {
  const state = fixture(), next = Core.rewriteMaterial(state, 'writing', draft(state), later);
  for (const change of [{ start: -1 }, { end: 0 }, { selected: 'wrong' }, { before: 9 }, { after: 'Wrong.' },
    { replacement: null }, { at: 'bad' }, { at: '2027-01-01' }, { baseVersion: 2 }, { baseVersion: 0 },
    { reason: undefined }, { reason: 'x'.repeat(1501) }, { usage: false }, { goal: 'x'.repeat(501) }, { origin: '待确认' }, { extra: 1 }]) {
    const broken = copy(next); Object.assign(broken.materials[0].rewrites[0], change);
    assert.throws(() => Core.validateState(broken));
  }
  for (const value of [null, {}, 'bad', Array(101).fill(next.materials[0].rewrites[0]), Array(2).fill(next.materials[0].rewrites[0])]) {
    const broken = copy(next); broken.materials[0].rewrites = value; assert.throws(() => Core.validateState(broken));
  }
  const full = copy(next), row = full.materials[0].rewrites[0];
  full.materials[0].version = 101; full.materials[0].rewrites = Array.from({ length: 100 }, (_, i) => ({ ...row, baseVersion: i + 1 }));
  Core.validateState(full);
  assert.throws(() => Core.rewriteMaterial(full, 'writing', draft(full, 'with limited access', 'having limited access'), later));
});
test('requests use focus and at most eight matching same-module snapshots, prefer selected, omit private fields', () => {
  let state = fixture();
  for (let i = 0; i < 12; i++) state = Core.saveMaterial(state, 'writing', { kind: 'phrase', chinese: '替换素材' + i,
    english: 'alternative ' + i, basic: 'limited access', usage: '条件', selection: i > 7 ? 'selected' : 'candidate',
    source: 'PRIVATE_SOURCE', note: 'PRIVATE_NOTE', origin: '个人整理' }, at);
  state = Core.saveMaterial(state, 'writing', { kind: 'word', chinese: '不相干', english: 'unrelated', basic: 'unrelated', origin: '个人整理' }, at);
  state = Core.saveMaterial(state, 'translation', { kind: 'phrase', chinese: '跨模块', english: 'other module', basic: 'limited access', origin: '个人整理' }, at);
  const input = draft(state); delete input.replacement; const before = copy(state);
  const request = Core.rewriteRequest(state, 'writing', input, 'rev-rewrite-test');
  assert.equal(request.text, state.materials[0].english); assert.equal(request.originalText, request.text); assert.equal(request.previousText, '');
  assert.deepEqual(request.focus, { start: input.start, end: input.end, text: input.expected, goal: '保留原意，表达更自然' });
  assert.equal(request.expressions.length, 8); assert(request.expressions.slice(0, 4).every(row => row.selection === 'selected'));
  for (const row of request.expressions) { assert.equal(row.basic, 'limited access'); assert(!Object.hasOwn(row, 'source')); assert(!Object.hasOwn(row, 'rewrites')); }
  assert(!JSON.stringify(request).includes('PRIVATE')); assert(!Object.hasOwn(request, 'note'));
  request.expressions[0].english = 'mutated snapshot'; assert.deepEqual(state, before);
  assert.throws(() => Core.rewriteRequest(state, 'writing', input, 'rev-bad'));
  assert.deepEqual(Core.rewriteRequest(state, 'writing', draft(state, 'People', 'Persons'), 'rev-rewrite-none').expressions, []);
});
test('legacy state remains exactly unchanged after validation and unrelated operations', () => {
  const state = Core.freshState(), before = copy(state); assert.equal(Core.validateState(state), state);
  assert.throws(() => Core.rewritePreview(state, 'writing', { id: 'mat-missing' })); assert.deepEqual(state, before);
  const old = fixture(); assert(!Object.hasOwn(old.materials[0], 'rewrites')); Core.validateState(old);
});
test('request prompt cap, minimum match key and post-rewrite history privacy', () => {
  let state = fixture('People need help.', { chinese: '中'.repeat(12000), usage: '条件'.repeat(1500) });
  state = Core.saveMaterial(state, 'writing', { kind: 'word', chinese: '单字不匹配', english: 'single letter', basic: 'p', origin: '个人整理' }, at);
  state = Core.rewriteMaterial(state, 'writing', { ...draft(state, 'help', 'support'), reason: 'PRIVATE_HISTORY' }, later);
  const request = Core.rewriteRequest(state, 'writing', draft(state, 'People', 'Persons'), 'rev-rewrite-cap');
  assert.equal(request.prompt.length, 12000); assert.deepEqual(request.expressions, []);
  assert(!JSON.stringify(request).includes('PRIVATE_HISTORY'));
  assert.equal(request.originalText, 'People need support.');
  for (const revisionId of [null, 'rev-rewrite-UPPER', 'rev-rewrite-' + 'x'.repeat(93)])
    assert.throws(() => Core.rewriteRequest(state, 'writing', draft(state, 'People', 'Persons'), revisionId));
});
