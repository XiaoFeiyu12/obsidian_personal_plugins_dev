'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../src/core.js');
const at = '2026-11-05T12:00:00.000Z', later = '2026-11-05T12:01:00.000Z';
const clone = C.clone;
function material(state = C.freshState(), module = 'translation', extra = {}) {
  return C.saveMaterial(state, module, { chinese: '保护文化', english: 'preserve culture', topic: '',
    example: 'We preserve culture.', note: 'PRIVATE NOTE', source: 'PRIVATE SOURCE', origin: '课堂积累',
    basic: 'protect culture', usage: '用于文化保护', selection: 'selected', ...extra }, at);
}
function start(state = material(), extra = {}) {
  return C.saveRefinement(state, 'translation', { prompt: '翻译题目', originalText: '  Ａ draft.\r\n Second line.  ',
    source: 'PRIVATE THREAD SOURCE', expressionIds: [state.materials[0].id], ...extra }, at);
}
const feedback = id => ({ summary: 'AI建议', mustFix: [{ original: 'draft', reason: '说明', hint: '建议', reference: '' }],
  useMine: [{ expressionId: id, reason: '适合', hint: '注意搭配', reference: '' }],
  newOptions: [{ chinese: '保护文化', english: 'safeguard culture', reason: '可选', usage: '语境说明' }], revisionAdvice: '自行判断' });
test('material search includes original wording and usage while preserving existing fields and module/topic filters', () => {
  let s = material(C.freshState(), 'translation', { english: 'essential', basic: 'important', usage: '仅用于正式论述', topic: '教育' });
  s = material(s, 'writing', { english: 'essential', basic: 'important', usage: '仅用于正式论述', topic: '教育' });
  const before = clone(s), id = s.materials[0].id;
  for (const query of ['IMPORTANT', '  ｉｍｐｏｒｔａｎｔ  ', '正式论述', 'essential', '保护文化', '教育', 'We preserve culture.', 'PRIVATE NOTE', 'PRIVATE SOURCE'])
    assert.deepEqual(C.filterMaterials(s, 'translation', query, '教育').map(row => row.id), [id]);
  assert.deepEqual(C.filterMaterials(s, 'translation', 'important', '科技'), []);
  assert.equal(C.filterMaterials(s, 'writing', 'important')[0].module, 'writing');
  const legacy = clone(s); delete legacy.materials[0].basic; delete legacy.materials[0].usage;
  assert.deepEqual(C.filterMaterials(legacy, 'translation', 'important'), []);
  assert.deepEqual(C.filterMaterials(legacy, 'translation', 'essential').map(row => row.id), [id]);
  assert.deepEqual(s, before);
});
function edit(state, extra = {}) {
  const t = state.refinements[0];
  return C.saveRefinement(state, t.module, { id: t.id, version: t.version, text: '  Ｂ revision.\r\n  ',
    expressionIds: [state.materials[0].id], ...extra }, later);
}
function frozen(value) { Object.freeze(value); for (const child of Object.values(value)) if (child && typeof child === 'object') frozen(child); return value; }

test('public core contract exports bounded limits and unconfirmed AI label', () => {
  for (const key of ['expressionContext', 'refinementsFor', 'saveRefinement', 'refinementRequest', 'attachRefinementFeedback', 'checkFeedback']) assert.equal(typeof C[key], 'function');
  assert.equal(C.REFINEMENT_LIMITS.expressions, 8); assert.equal(C.REFINEMENT_LIMITS.revisions, 100);
  assert.equal(C.REFINEMENT_LIMITS.threads, 1000); assert.equal(C.REFINEMENT_LIMITS.feedbacks, 20);
  assert.equal(C.FEEDBACK_AI_ASSISTANCE, 'AI建议，未经用户确认');
  assert(Object.isFrozen(C.FEEDBACK_LIMITS));
});
test('legacy load, context and list do not migrate even missing legacy settings default', () => {
  const state = C.freshState(); delete state.settings.dailyNewLimit; const before = clone(state); frozen(state);
  assert.equal(C.validateState(state), state); assert.deepEqual(C.expressionContext(state, 'writing', []), []);
  assert.deepEqual(C.refinementsFor(state, 'translation'), []); assert.deepEqual(state, before);
  assert(!Object.hasOwn(state, 'materials')); assert(!Object.hasOwn(state, 'refinements'));
});
test('legacy material edits retain optional extensions, absent extensions stay absent', () => {
  let s = material(); const row = s.materials[0];
  const { basic, usage, selection, ...legacyEdit } = row;
  s = C.saveMaterial(s, 'translation', { ...legacyEdit, note: '修改备注' }, later);
  for (const key of ['basic', 'usage', 'selection']) assert.equal(s.materials[0][key], row[key]);
  const legacy = clone(s); for (const key of ['basic', 'usage', 'selection']) delete legacy.materials[0][key];
  const before = clone(legacy); C.validateState(legacy); assert.deepEqual(legacy, before);
  const context = C.expressionContext(legacy, 'translation', [row.id])[0];
  assert.equal(context.basic, ''); assert.equal(context.usage, ''); assert.equal(context.selection, 'candidate');
});
test('explicit expression choices reject foreign, missing, duplicate and more than eight IDs', () => {
  let s = material(); s = material(s, 'writing');
  assert.throws(() => C.expressionContext(s, 'translation', [s.materials[1].id]));
  for (const ids of [null, [1], ['mat-missing'], [s.materials[0].id, s.materials[0].id], Array.from({length: 9}, (_, i) => 'mat-' + i)])
    assert.throws(() => C.expressionContext(s, 'translation', ids));
  assert.throws(() => C.expressionContext(s, 'unknown', []));
});
test('eight selected expression snapshots are accepted, isolated and strictly length bounded', () => {
  let s = material(); for (let i = 1; i < 8; i++) s = material(s, 'translation', { english: 'preserve culture ' + i });
  const ids = s.materials.map(row => row.id); s = start(s, { expressionIds: ids });
  assert.equal(s.refinements[0].revisions[0].expressions.length, 8);
  for (const patch of [{ basic: 'x'.repeat(3001) }, { usage: 1 }, { selection: 'mastered' }])
    assert.throws(() => C.saveMaterial(s, 'translation', { ...s.materials[0], ...patch }, later));
  const bad = clone(s); bad.refinements[0].revisions[0].expressions[0].english = 'x'.repeat(12001);
  assert.throws(() => C.validateState(bad));
});
test('original, revisions and JSON roundtrip preserve exact whitespace, line endings and NFKC', () => {
  const input = material(), before = clone(input); frozen(input);
  const s = start(input); assert.deepEqual(input, before);
  const t = s.refinements[0]; assert.equal(t.revisions[0].text, '  Ａ draft.\r\n Second line.  ');
  const edited = edit(s); assert.equal(edited.refinements[0].revisions[1].text, '  Ｂ revision.\r\n  ');
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(edited))), edited);
  assert.equal(t.revisions.length, 1); assert.equal(edited.refinements[0].version, 2);
});
test('new empty draft is unfilled, optional different draft appends original plus second version', () => {
  for (const text of [undefined, '', '  Ａ draft.\r\n Second line.  ']) assert.equal(start(material(), { text }).refinements[0].revisions.length, 1);
  assert.equal(start(material(), { text: 'My first translation.' }).refinements[0].revisions.length, 2);
  assert.throws(() => start(material(), { text: ' \n ' }));
});
test('immutable original fields, stale versions, wrong module and malformed draft rejected atomically', () => {
  const s = start(), before = clone(s); frozen(s);
  for (const patch of [{ prompt: 'changed' }, { originalText: 'changed' }, { source: 'changed' }, { version: 0 }, { text: '' }, { expressionIds: ['mat-missing'] }, { extra: true }]) assert.throws(() => edit(s, patch));
  const next = edit(s); assert.throws(() => edit(next, { version: s.refinements[0].version }));
  assert.throws(() => C.saveRefinement(s, 'writing', { id: s.refinements[0].id, version: 1, text: 'x', expressionIds: [] }, later));
  for (const patch of [{ id: '' }, { id: 1 }, { version: 1 }, { source: 1 }, { originalText: '' }, { prompt: 'x'.repeat(12001) }]) assert.throws(() => start(material(), patch));
  assert.deepEqual(s, before);
});
test('same draft and choices is a pure no-op; changing choices appends explicit new snapshot', () => {
  const s = start(), t = s.refinements[0];
  const noOp = edit(s, { text: t.originalText }); assert.deepEqual(noOp, s); assert.notEqual(noOp, s);
  const changed = edit(s, { text: t.originalText, expressionIds: [] });
  assert.equal(changed.refinements[0].revisions.length, 2); assert.deepEqual(changed.refinements[0].revisions[1].expressions, []);
});
test('material changes cannot rewrite prior expression snapshots or leak notes/sources', () => {
  let s = start(); const t = s.refinements[0], snapshot = clone(t.revisions[0].expressions);
  s = C.saveMaterial(s, 'translation', { ...s.materials[0], english: 'safeguard culture', usage: 'new usage' }, later);
  assert.deepEqual(s.refinements[0].revisions[0].expressions, snapshot);
  const context = C.expressionContext(s, 'translation', [s.materials[0].id]); context[0].english = 'mutated';
  assert.equal(s.materials[0].english, 'safeguard culture');
  const request = C.refinementRequest(s, t.id, t.revisions[0].id);
  assert.deepEqual(Object.keys(request).sort(), ['module', 'prompt', 'originalText', 'previousText', 'text', 'expressions', 'revisionId'].sort());
  assert(!JSON.stringify(request).includes('PRIVATE')); assert.equal(request.expressions[0].english, snapshot[0].english);
  request.expressions[0].english = 'mutated'; assert.deepEqual(s.refinements[0].revisions[0].expressions, snapshot);
});
test('requests use fixed target and preceding revision, never unselected expressions or vocabulary events', () => {
  let s = edit(start()); s = material(s, 'translation', { english: 'UNSELECTED SECRET' });
  s = C.addWord(s, 'culture', { meaning: '文化', pos: 'n.' }); const t = s.refinements[0];
  const r = C.refinementRequest(s, t.id, t.revisions[1].id);
  assert.equal(r.previousText, t.originalText); assert.equal(r.text, t.revisions[1].text);
  assert(!JSON.stringify(r).includes('UNSELECTED SECRET')); assert(!Object.hasOwn(r, 'entries'));
  assert.throws(() => C.refinementRequest(s, t.id, 'rev-missing'));
});
test('feedback attaches to fixed older revision, directly stores label and preserves study progress', () => {
  const s = edit(start()), before = clone(s); frozen(s); const t = s.refinements[0], r = t.revisions[0];
  const f = feedback(s.materials[0].id), saved = C.attachRefinementFeedback(s, t.id, r.id, f, later);
  assert.deepEqual(saved.refinements[0].revisions[0].feedbacks[0], { ...f, at: later, aiAssistance: C.FEEDBACK_AI_ASSISTANCE });
  assert.equal(saved.refinements[0].revisions[1].feedbacks.length, 0); assert.equal(saved.refinements[0].version, 3);
  assert.deepEqual(saved.entries, s.entries); assert.deepEqual(saved.events, s.events); assert.deepEqual(s, before);
  f.summary = 'modified'; assert.equal(saved.refinements[0].revisions[0].feedbacks[0].summary, 'AI建议');
  assert.throws(() => edit(saved, { version: t.version }));
});
test('strict feedback rejects hallucinated IDs, unknown fields, missing fields, wrong shape and limits', () => {
  const s = start(), t = s.refinements[0], r = t.revisions[0], id = s.materials[0].id;
  const invalid = [null, [], {}, { ...feedback(id), unknown: 'x' }, { ...feedback(id), summary: 3 },
    { ...feedback('mat-invented') }, { ...feedback(id), mustFix: Array(13).fill(feedback(id).mustFix[0]) },
    { ...feedback(id), useMine: [{ ...feedback(id).useMine[0], extra: true }] },
    { ...feedback(id), newOptions: [{}] }];
  for (const key of ['summary', 'revisionAdvice']) invalid.push({ ...feedback(id), [key]: 'x'.repeat(C.FEEDBACK_LIMITS[key] + 1) });
  for (const group of ['mustFix', 'useMine', 'newOptions']) for (const key of Object.keys(feedback(id)[group][0])) {
    invalid.push({ ...feedback(id), [group]: [{ ...feedback(id)[group][0], [key]: 'x'.repeat(C.FEEDBACK_LIMITS[key] + 1) }] });
  }
  const before = clone(s);
  for (const f of invalid) assert.throws(() => C.attachRefinementFeedback(s, t.id, r.id, f, later));
  assert.deepEqual(s, before);
});
test('feedback cannot use a current material ID absent from target revision choices', () => {
  let s = start(material(), { expressionIds: [] }); const t = s.refinements[0];
  assert.throws(() => C.attachRefinementFeedback(s, t.id, t.revisions[0].id, feedback(s.materials[0].id), later));
});
test('feedback limit twenty, revision limit hundred and thread limit thousand enforce boundaries', () => {
  let s = start(), t = s.refinements[0]; const f = feedback(s.materials[0].id);
  for (let i = 0; i < 20; i++) s = C.attachRefinementFeedback(s, t.id, t.revisions[0].id, f, later);
  assert.throws(() => C.attachRefinementFeedback(s, t.id, t.revisions[0].id, f, later));
  s = start(); for (let i = 1; i < 100; i++) s = edit(s, { text: 'Revision ' + i });
  assert.equal(s.refinements[0].revisions.length, 100); assert.throws(() => edit(s));
  const full = start(), template = full.refinements[0];
  full.refinements = Array.from({length: 1000}, (_, i) => ({ ...clone(template), id: 'ref-' + i }));
  C.validateState(full); assert.throws(() => start(full));
});
test('damaged persisted refinement structure is rejected, not silently repaired', () => {
  const s = start(); const corruptions = [
    x => x.refinements = {}, x => x.refinements.push(clone(x.refinements[0])),
    x => x.refinements[0].version++, x => x.refinements[0].originalText = 'rewritten',
    x => x.refinements[0].revisions[0].expressions[0].selection = 'invented',
    x => x.refinements[0].revisions[0].expressionIds = ['mat-fake'],
    x => x.refinements[0].revisions[0].expressions[0].chinese = '',
    x => x.refinements[0].revisions[0].createdAt = 'not-time',
    x => x.refinements[0].unknown = 'bad',
    x => x.refinements[0].revisions[0].feedbacks.push({ ...feedback(x.materials[0].id), at, aiAssistance: '已核验' })
  ];
  for (const mutate of corruptions) { const bad = clone(s); mutate(bad); const before = clone(bad); assert.throws(() => C.validateState(bad)); assert.deepEqual(bad, before); }
});
test('invalid timestamps and module lists fail without changing data; returned thread lists are copies', () => {
  const s = start(), before = clone(s), t = s.refinements[0];
  assert.throws(() => C.saveRefinement(s, 'translation', { id: t.id, version: 1, text: 'x', expressionIds: [] }, 'invalid'));
  assert.throws(() => C.saveRefinement(s, 'translation', { id: t.id, version: 1, text: 'x', expressionIds: [] }, '2020-01-01'));
  assert.throws(() => C.attachRefinementFeedback(s, t.id, t.revisions[0].id, feedback(s.materials[0].id), 'bad'));
  assert.throws(() => C.refinementsFor(s, 'unknown')); const list = C.refinementsFor(s, 'translation'); list[0].prompt = 'change';
  assert.deepEqual(s, before);
});

test('word material stores selection, original wording and usage without rewriting legacy kind keys', () => {
  let s = material(C.freshState(), 'translation', { kind: 'word', chinese: '不可或缺的', english: 'essential',
    basic: 'important', usage: '不可缺少时适用，不等于所有important都能替换', selection: 'selected' });
  assert.equal(C.MATERIAL_KINDS.word, '词汇');
  const word = s.materials[0];
  assert.equal(word.kind, 'word'); assert.equal(word.basic, 'important');
  assert.equal(word.selection, 'selected'); assert(word.usage.includes('不可缺少'));
  for (const kind of ['phrase', 'sentence', 'paragraph']) s = material(s, 'translation', { kind });
  const before = clone(s); C.validateState(s); assert.deepEqual(s, before);
  assert.deepEqual(s.materials.map(row => row.kind), ['word', 'phrase', 'sentence', 'paragraph']);
  assert.deepEqual(C.validateState(JSON.parse(JSON.stringify(s))), s);
  for (const kind of [['word'], ['phrase'], 1]) assert.throws(() => C.saveMaterial(s, 'translation', { ...s.materials[0], kind }, later));
});

test('standalone word refines without a prompt or essay and never records vocabulary mastery', () => {
  const original = material(C.freshState(), 'translation', { kind: 'word', chinese: '不可或缺的', english: 'essential', basic: 'important', usage: '' });
  let s = C.saveRefinement(original, 'translation', { prompt: '', originalText: 'important', expressionIds: [original.materials[0].id] }, at);
  const first = s.refinements[0];
  s = C.saveRefinement(s, 'translation', { id: first.id, version: first.version, text: 'essential', expressionIds: [original.materials[0].id] }, later);
  const thread = s.refinements[0], request = C.refinementRequest(s, thread.id, thread.revisions[1].id);
  assert.equal(request.prompt, ''); assert.equal(request.originalText, 'important');
  assert.equal(request.previousText, 'important'); assert.equal(request.text, 'essential');
  assert.deepEqual(thread.revisions.map(row => row.text), ['important', 'essential']);
  assert.equal(request.expressions[0].kind, 'word'); assert(!Object.hasOwn(thread, 'unit'));
  assert.deepEqual(s.entries, original.entries); assert.deepEqual(s.events, original.events);
  assert.deepEqual(s.legacyEvents, original.legacyEvents); assert.deepEqual(s.materials, original.materials);
  assert.deepEqual(C.todayStats(s), C.todayStats(original));
});

test('new snapshots preserve word kind while historical snapshots without kind remain valid and unmigrated', () => {
  const s = start(material(C.freshState(), 'translation', { kind: 'word' }));
  assert.equal(s.refinements[0].revisions[0].expressions[0].kind, 'word');
  const legacy = clone(s); delete legacy.refinements[0].revisions[0].expressions[0].kind;
  const before = clone(legacy); frozen(legacy); assert.equal(C.validateState(legacy), legacy);
  const r = legacy.refinements[0], request = C.refinementRequest(legacy, r.id, r.revisions[0].id);
  assert(!Object.hasOwn(request.expressions[0], 'kind')); assert.deepEqual(legacy, before);
  for (const kind of ['invented', null, 1, ['word']]) {
    const bad = clone(s); bad.refinements[0].revisions[0].expressions[0].kind = kind;
    assert.throws(() => C.validateState(bad));
  }
});

test('word requests include only explicitly chosen same-module snapshots, never source or unselected material', () => {
  let s = material(C.freshState(), 'translation', { kind: 'word', english: 'essential', basic: 'important' });
  const chosenId = s.materials[0].id;
  s = material(s, 'translation', { kind: 'word', english: 'UNSELECTED_PRIVATE_WORD', basic: 'UNSELECTED_PRIVATE_BASIC' });
  s = material(s, 'writing', { kind: 'word', english: 'FOREIGN_MODULE_PRIVATE_WORD' });
  const foreignId = s.materials[2].id;
  assert.throws(() => C.expressionContext(s, 'translation', [foreignId]));
  s = C.saveRefinement(s, 'translation', { prompt: '', originalText: 'important', source: 'THREAD_PRIVATE_SOURCE', expressionIds: [chosenId] }, at);
  const t = s.refinements[0], request = C.refinementRequest(s, t.id, t.revisions[0].id), serialized = JSON.stringify(request);
  assert.deepEqual(request.expressions.map(row => row.id), [chosenId]);
  assert.equal(request.expressions[0].kind, 'word'); assert.equal(request.expressions[0].basic, 'important');
  for (const secret of ['UNSELECTED_PRIVATE', 'FOREIGN_MODULE_PRIVATE', 'THREAD_PRIVATE_SOURCE', 'PRIVATE NOTE', 'PRIVATE SOURCE']) assert(!serialized.includes(secret));
});
