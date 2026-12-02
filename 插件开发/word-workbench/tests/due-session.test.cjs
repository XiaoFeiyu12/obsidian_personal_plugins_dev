'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Due = require('../src/due-session.js'), Group = require('../src/group-session.js');
const { ui } = require('../scripts/due-session-ui-patches.cjs');
const now = new Date(2026, 10, 14, 12), due = { dueAt: new Date(2026, 10, 14, 23).toISOString() };
const future = { dueAt: new Date(2026, 10, 15, 4).toISOString() };
const word = (id, recognition = due, spelling = due) => ({ id, word: id, progress: { recognition, spelling } });
function freeze(obj) { if (obj && typeof obj === 'object') { Object.values(obj).forEach(freeze); Object.freeze(obj); } return obj; }
function verify(cards, count) {
  assert.equal(cards.length, count * 2);
  assert.equal(new Set(cards.map(c => c.id + ':' + c.mode)).size, count * 2);
  for (const id of new Set(cards.map(c => c.id))) assert.ok(cards.findIndex(c => c.id === id && c.mode === 'recognition') < cards.findIndex(c => c.id === id && c.mode === 'spelling'));
}
test('all 43 words / 86 directions survive small-group and bitmask limits', () => {
  const state = { entries: Array.from({ length: 43 }, (_, i) => word('w' + i)), settings: { groupSize: 5, dailyNewLimit: 1 } };
  for (const rand of [() => 0, () => 0.99]) verify(Due.queue(state, now, rand), 43);
  const cards = Due.queue(state, now), group = Group.create(state, cards);
  cards.forEach((card, i) => Group.record(group, { ...card, correct: true, grade: 3, eventId: 'e' + i }));
  const summary = Group.summarize(group);
  assert.equal(summary.plannedWords, 43); assert.equal(summary.completedWords, 43);
  assert.equal(summary.reviewWords, 43); assert.equal(summary.newWords, 0);
  assert.equal(summary.spellingTotal, 43); assert.equal(summary.recognition[3], 43);
});
test('only existing due directions: no future, fresh, invalid, or duplicates', () => {
  const entries = [word('r', due, future), word('s', null, due), word('f', future, future), word('n', null, null), { id: 'absent', word: 'absent' },
    word('bad', { dueAt: 'invalid' }, { dueAt: '2026-02-30T10:00:00Z' }), word('r')];
  const cards = Due.queue({ entries }, now, () => 0);
  assert.deepEqual(cards.map(c => [c.id, c.mode]).sort(), [['r', 'recognition'], ['s', 'spelling']]);
  assert.ok(cards.every(c => c.cohort === 'review'));
  assert.deepEqual(Due.queue({ entries: [] }, now), []);
  assert.deepEqual(Due.queue({ entries: [word('r', due, null)] }, now), [{ id: 'r', mode: 'recognition', cohort: 'review' }]);
});
test('04:00 learning day applies to legacy schedule timestamps without state writes', () => {
  const state = freeze({ entries: [word('a', { ...due, scheduler: 'cycle-v2' }, null)], events: [], settings: {} });
  const before = JSON.stringify(state);
  assert.equal(Due.queue(state, new Date(2026, 10, 14, 3, 59)).length, 0);
  assert.equal(Due.queue(state, new Date(2026, 10, 14, 4)).length, 1);
  assert.equal(JSON.stringify(state), before);
  assert.throws(() => Due.queue(state, new Date('invalid')));
  assert.throws(() => Due.queue(state, now, null));
  assert.throws(() => Due.queue({ entries: [word('a'), word('b')] }, now, () => 1));
});
function baselineUI() {
  // Reconstruct the 0.7.2 UI from its stable pre-cards baseline. The cards
  // output may already contain 0.7.3 patches by the time this test is run.
  const source = fs.readFileSync(path.join(__dirname, '../output/learning-visuals/word-workbench/main.js'), 'utf8');
  const end = source.indexOf('const cache=');
  assert.ok(end > 0);
  const context = { require, module: { exports: {} } };
  vm.runInNewContext(source.slice(0, end) + ';globalThis.result = factories;', context);
  const cards = require('../scripts/cards-ui-patches.cjs').ui(context.result['./ui.js'].toString());
  return require('../scripts/online-local-ui-patches.cjs').ui(cards);
}
function section(source, start, end) { return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start))); }
test('exact final 0.7.2 UI markers, protected saving / pending / supplements and helper wiring', () => {
  const before = baselineUI(), after = ui(before);
  new vm.Script('(' + after + ')');
  assert.ok(after.includes("scope === 'due-all' ? DueSession.queue(host.getState(), new Date())"));
  assert.ok(after.includes("s.group = GroupSession.create(host.getState(), s.queue);"));
  assert.ok(after.includes("button(hero, '复习今日全部到期'"));
  assert.ok(after.includes("if (s.scope !== 'due-all') button(actions, '继续下一组'"));
  assert.ok(after.includes('本轮到期复习完成'));
  for (const [start, end] of [['    async function saveAttempt(', '    function toggleSpellingHint('], ['    function addSupplement()', '    async function saveAttempt(']]) {
    assert.equal(section(after, start, end), section(before, start, end));
  }
  assert.ok(after.includes("if (s.pendingAttempt) { s.module = 'vocabulary'; s.screen = 'review'; s.error = '请先重试确认当前作答，再开始下一组'; render(); return; }"));
  assert.throws(() => ui(after), /already applied/);
  assert.throws(() => ui(before.replace("  const GroupSession = require('./group-session.js');", '')), /marker mismatch/);
  assert.throws(() => ui(before + "\n  const GroupSession = require('./group-session.js');"), /marker mismatch/);
});
