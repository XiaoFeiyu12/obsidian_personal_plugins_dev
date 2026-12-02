'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Core = require('../src/core.js');
const at = '2026-10-23T13:00:00.000Z';
const material = topic => ({ chinese: '测试中文', english: 'A test expression.', topic, kind: 'sentence', origin: 'AI补充' });
const edit = entry => ({ word: entry.word, phonetic: entry.phonetic, senses: Core.clone(entry.senses), editToken: Core.wordEditToken(entry) });

test('topic defaults and legacy material topics appear without a load-time migration', () => {
  const old = Core.saveMaterial(Core.freshState(), 'translation', material('已有自定义话题'), at), before = Core.clone(old);
  assert(Core.topicOptions(old).includes('传统文化')); assert(Core.topicOptions(old).includes('已有自定义话题'));
  assert.deepEqual(old, before); assert(!Object.prototype.hasOwnProperty.call(old, 'topics'));
});
test('add topic persists even when unused and is shared by both modules', () => {
  const old = Core.freshState(), state = Core.addTopic(old, '  自定义主题  ');
  assert(Core.topicOptions(state).includes('自定义主题')); assert.equal(state.revision, old.revision + 1);
  assert.equal(state.materials, undefined); assert.equal(old.topics, undefined);
  assert.deepEqual(Core.validateState(JSON.parse(JSON.stringify(state))), state);
  assert.throws(() => Core.addTopic(state, '自定义主题'), /已存在/);
});
test('legacy topics named like system options can still be renamed without losing materials', () => {
  const old = Core.saveMaterial(Core.freshState(), 'translation', material('未分类'), at);
  assert(Core.topicOptions(old).includes('未分类'));
  const next = Core.renameTopic(old, '未分类', '我的话题', at);
  assert.equal(next.materials[0].topic, '我的话题'); assert(!Core.topicOptions(next).includes('未分类'));
});
test('renaming topics atomically updates both modules but never vocabulary or answer history', () => {
  let state = Core.addWord(Core.freshState(), 'topic', { pos: 'n.', meaning: '主题' });
  state = Core.saveMaterial(state, 'translation', material('传统文化'), at);
  state = Core.saveMaterial(state, 'writing', material('传统文化'), at);
  const before = Core.clone(state), stale = Core.clone(state.materials[0]);
  state = Core.renameTopic(state, '传统文化', '文化遗产', at);
  assert(state.materials.every(item => item.topic === '文化遗产' && item.version === 2));
  assert(!Core.topicOptions(state).includes('传统文化')); assert(Core.topicOptions(state).includes('文化遗产'));
  for (const key of ['entries', 'events', 'legacyEvents', 'settings']) assert.deepEqual(state[key], before[key]);
  for (let i = 0; i < state.materials.length; i++) {
    for (const key of ['id', 'createdAt', 'chinese', 'english', 'source', 'origin']) assert.equal(state.materials[i][key], before.materials[i][key]);
    assert.equal(state.materials[i].topicHistory[0].from, '传统文化');
  }
  assert.throws(() => Core.saveMaterial(state, 'translation', stale, at), /另一视图/);
  const edited = Core.saveMaterial(state, 'translation', { ...state.materials[0], note: '修改提醒' }, at);
  assert.deepEqual(edited.materials[0].topicHistory, state.materials[0].topicHistory);
});
test('topic errors, collisions and damaged options never reset or partially rewrite a library', () => {
  const state = Core.freshState(), before = Core.clone(state);
  for (const name of ['', ' ', {}, 'x'.repeat(81), '未分类', '全部话题']) assert.throws(() => Core.addTopic(state, name));
  assert.throws(() => Core.renameTopic(state, '传统文化', '科技发展', at), /重复/);
  assert.throws(() => Core.renameTopic(state, '不存在', '新名', at), /不存在/);
  for (const topics of [null, {}, ['重复', '重复'], [''], Array.from({ length: 501 }, (_, i) => '话题' + i)])
    assert.throws(() => Core.validateState({ ...Core.freshState(), topics }), /话题/);
  assert.deepEqual(state, before);
});
test('word editing preserves schedules, sources, first-seen, aliases and original field audit', () => {
  let state = Core.addWord(Core.freshState(), 'culture', { pos: 'n.', meaning: '文化' }, '/old/');
  state = Core.addWord(state, 'culture', { pos: 'n.', meaning: '培养' });
  state = Core.review(state, { id: 'culture', mode: 'recognition', correct: true, eventId: 'edit-1', at });
  state = Core.setAliases(state, 'culture', ['cultures']);
  const original = Core.clone(state), entry = state.entries[0], draft = edit(entry);
  draft.phonetic = '/new/'; draft.senses[0].meaning = '文化；文明';
  const next = Core.updateWord(state, entry.id, draft, at), changed = next.entries[0];
  for (const key of ['sources', 'encounters', 'stuck', 'progress', 'legacyProduction', 'phoneticSources', 'acceptedAnswers', 'firstSeen']) assert.deepEqual(changed[key], entry[key]);
  assert.equal(next.entries.length, 1); assert.equal(changed.phonetic, '/new/'); assert.equal(changed.senses.length, 2);
  assert.deepEqual(changed.wordEdits[0].senses, entry.senses); assert.equal(changed.wordEdits[0].phonetic, '/old/');
  assert.deepEqual(next.events, state.events); assert.deepEqual(state, original); assert.equal(next.revision, state.revision + 1);
});
test('headword correction rekeys only internal event links and preserves actual past answers', () => {
  let state = Core.addWord(Core.freshState(), 'cultuer', { pos: 'n.', meaning: '文化' });
  state = Core.review(state, { id: 'cultuer', mode: 'spelling', typed: 'culture', correct: false, eventId: 'spelling-edit', at });
  const old = Core.clone(state), draft = edit(state.entries[0]); draft.word = 'culture';
  const next = Core.updateWord(state, 'cultuer', draft, at);
  assert.equal(next.entries[0].id, 'culture'); assert.equal(next.events[0].entryId, 'culture');
  assert.equal(next.events[0].originalEntryId, 'cultuer'); assert.equal(next.events[0].word, 'cultuer');
  assert.equal(next.events[0].typed, 'culture'); assert.equal(next.events[0].correct, false);
  assert.deepEqual(next.entries[0].progress, old.entries[0].progress); assert.deepEqual(next.legacyEvents, old.legacyEvents);
  assert(Core.mistakeQueue(next).some(item => item.id === 'culture'));
  assert.equal(Core.judge(next.entries[0], 'cultuer').correct, false);
  assert.equal(Core.judge(next.entries[0], 'culture').correct, true);
  assert.equal(Core.todayStats(next).reviewed, Core.todayStats(old).reviewed);
});
test('word duplicate targets, invalid edits and stale drafts never overwrite existing data', () => {
  let state = Core.addWord(Core.freshState(), 'one', { pos: 'n.', meaning: '第一' });
  state = Core.addWord(state, 'two', { pos: 'n.', meaning: '第二' });
  const before = Core.clone(state), first = state.entries[0], draft = edit(first);
  assert.throws(() => Core.updateWord(state, 'one', { ...draft, word: 'two' }, at), /已有词条/);
  for (const patch of [{ word: '' }, { word: '错误' }, { senses: [] }, { senses: [{ pos: '', meaning: '' }] },
    { senses: [draft.senses[0], draft.senses[0]] }, { phonetic: 'x'.repeat(501) }])
    assert.throws(() => Core.updateWord(state, 'one', { ...draft, ...patch }, at));
  const next = Core.updateWord(state, 'one', { ...draft, phonetic: '/one/' }, at);
  assert.throws(() => Core.updateWord(next, 'one', { ...draft, phonetic: '/stale/' }, at), /被修改/);
  assert.deepEqual(state, before);
});
test('a concurrent review does not make a draft erase newer progress or material data', () => {
  let state = Core.addWord(Core.freshState(), 'culture', { pos: 'n.', meaning: '文化' });
  state = Core.saveMaterial(state, 'writing', material('教育学习'), at);
  const draft = edit(state.entries[0]); draft.phonetic = '/manual/';
  state = Core.review(state, { id: 'culture', mode: 'spelling', correct: true, typed: 'culture', eventId: 'concurrent', at });
  const next = Core.updateWord(state, 'culture', draft, at);
  assert.deepEqual(next.entries[0].progress, state.entries[0].progress); assert.deepEqual(next.events, state.events);
  assert.deepEqual(next.materials, state.materials);
});
