'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Core = require('../src/core.js'), J = require('../src/sync-core.js');
const { createMaterializer } = require('../src/sync-materializer.js');
const copy = x => JSON.parse(JSON.stringify(x));
const at = '2026-11-15T02:00:00.000Z';
function initial() { return Core.addWord(Core.freshState(), 'sample', { meaning: '合成样本' }); }
function next(state, id, parents, root = 'root', time = at) {
  const action = { id: 'sample', mode: 'recognition', correct: id.length % 2 === 0, eventId: 'event-' + id, at: time };
  return J.makeOperation(state, Core.review(state, action), { id, parents, root, at: time });
}
function tracker() {
  const calls = [];
  const run = createMaterializer({ ...J, materialize(seed, ops) { calls.push(ops.length); return J.materialize(seed, ops); } });
  return { run, calls };
}
test('same history reuses validation; one causal answer validates only the new operation', () => {
  const seed = J.makeSeed(initial(), 'root'), { run, calls } = tracker(), ops = [];
  let result = run(seed, ops);
  for (let i = 0; i < 25; i++) {
    ops.push(next(result.state, 'answer-' + i, result.heads));
    result = run(seed, [...ops].reverse());
    assert.deepEqual(result, J.materialize(seed, ops));
    assert.deepEqual(run(copy(seed), copy(ops)), result);
  }
  assert.deepEqual(calls, [0, ...Array(25).fill(1)]);
});
test('caller mutations cannot corrupt cached states or histories', () => {
  const seed = J.makeSeed(initial(), 'root'), { run } = tracker();
  const first = run(seed, []); first.state.entries[0].word = 'mutated'; first.heads.push('bad');
  assert.deepEqual(run(seed, []), J.materialize(seed, []));
  const op = next(seed.state, 'a', ['root']), result = run(seed, [op]);
  result.state.events[0].typed = 'bad'; result.applied.length = 0;
  assert.deepEqual(run(seed, [op]), J.materialize(seed, [op]));
  op.action.correct = !op.action.correct;
  assert.throws(() => run(seed, [op]));
});
test('late remote branch, duplicate delivery and clock inversion equal full replay', () => {
  const seed = J.makeSeed(initial(), 'root'), { run, calls } = tracker();
  run(seed, []);
  const a = next(seed.state, 'a', ['root']); const one = run(seed, [a]);
  const b = next(seed.state, 'b', ['root'], 'root', '2026-11-14T02:00:00.000Z');
  const merged = run(seed, [a, b]); assert.deepEqual(merged, J.materialize(seed, [a, b]));
  assert.equal(calls.at(-1), 2);
  const c = next(merged.state, 'c', merged.heads, 'root', '2026-11-13T02:00:00.000Z');
  assert.deepEqual(run(seed, [c, b, a]), J.materialize(seed, [a, b, c])); assert.equal(calls.at(-1), 1);
  assert.deepEqual(run(seed, [c, a, b, a]), J.materialize(seed, [a, b, c]));
  assert.equal(one.state.events.length, 1);
});
test('edits, pending parents and conflicting manual progress use full merge', () => {
  const seed = J.makeSeed(initial(), 'root'), { run } = tracker(), a = next(seed.state, 'a', ['root']);
  run(seed, [a]);
  const editState = copy(seed.state); editState.entries[0].progress.recognition = { ...Core.schedule(null, 4, at), reviews: 9, correct: 9, lapses: 0 }; editState.revision++;
  const edit = J.makeOperation(seed.state, editState, { id: 'edit', parents: ['root'], root: 'root', at });
  assert.deepEqual(run(seed, [edit, a]), J.materialize(seed, [edit, a]));
  const b = next(J.materialize(seed, [a]).state, 'b', ['a']);
  assert.deepEqual(run(seed, [b]), J.materialize(seed, [b]));
  assert.deepEqual(run(seed, [a, b]), J.materialize(seed, [a, b]));
});
test('invalid new answer cannot be accepted or poison the last valid cache', () => {
  const seed = J.makeSeed(initial(), 'root'), { run } = tracker(); run(seed, []);
  const a = next(seed.state, 'a', ['root']); run(seed, [a]);
  const b = next(J.materialize(seed, [a]).state, 'b', ['a']);
  const bad = copy(b); bad.changes.find(c => c.path[0] === 'events').after.value.correct = !b.action.correct;
  assert.throws(() => run(seed, [a, bad]));
  assert.deepEqual(run(seed, [a, b]), J.materialize(seed, [a, b]));
});
module.exports = { initial, next };
