'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../src/core.js');
const at = '2026-11-07T04:00:00.000Z';
const draft = extra => ({ kind: 'essay', origin: '课堂积累', selection: 'candidate', chinese: '范文标题',
  english: 'First paragraph. More sentences.\n\nSecond paragraph.', topic: '', example: '', note: '',
  source: 'Local fixture\nChapter 2 / p. 7', ...extra });

test('essay keeps internal author boundaries, source and existing save normalization without touching input state', () => {
  const original = C.freshState(), before = C.clone(original);
  const state = C.saveMaterial(original, 'translation', draft({ english: '  Ａ opening.\r\n\r\nSecond paragraph.  ' }), at);
  const item = state.materials[0];
  assert.equal(item.kind, 'essay');
  assert.equal(item.english, 'Ａ opening.\n\nSecond paragraph.');
  assert.equal(item.source, 'Local fixture\nChapter 2 / p. 7');
  assert.deepEqual(original, before);
  assert.deepEqual(state.events, original.events);
  assert.equal(state.revision, original.revision + 1);
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(state))), state);
});

test('essay accepts its public text limit and rejects oversized body without truncation or mutation', () => {
  const original = C.freshState(), before = C.clone(original), limit = C.MATERIAL_LIMITS.english;
  const state = C.saveMaterial(original, 'writing', draft({ english: 'x'.repeat(limit) }), at);
  assert.equal(state.materials[0].english.length, limit);
  assert.throws(() => C.saveMaterial(original, 'writing', draft({ english: 'x'.repeat(limit + 1) }), at));
  assert.deepEqual(original, before);
});

test('essay refinement snapshots remain compatible while old material kinds retain their keys', () => {
  let state = C.freshState();
  for (const kind of ['word', 'phrase', 'sentence', 'paragraph', 'essay'])
    state = C.saveMaterial(state, 'translation', draft({ kind, chinese: '测试 ' + kind }), at);
  assert.deepEqual(state.materials.map(item => item.kind), ['word', 'phrase', 'sentence', 'paragraph', 'essay']);
  const essay = state.materials.find(item => item.kind === 'essay');
  state = C.saveRefinement(state, 'translation', { prompt: '', source: '', originalText: 'My own draft.', expressionIds: [essay.id] }, at);
  const snapshot = state.refinements[0].revisions[0].expressions[0];
  assert.equal(snapshot.kind, 'essay'); assert.equal(snapshot.english, essay.english);
  const before = C.clone(state), request = C.refinementRequest(state, state.refinements[0].id, state.refinements[0].revisions[0].id);
  assert.equal(request.expressions[0].kind, 'essay'); assert.deepEqual(state, before);
});
