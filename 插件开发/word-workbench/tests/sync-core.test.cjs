'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Core = require('../src/core.js'), Sync = require('../src/sync-core.js');
const clone = value => JSON.parse(JSON.stringify(value));
const at = '2026-11-08T10:00:00.000Z';
const options = (id, parents = ['root']) => ({ id, root: 'root', parents, at });
function initial() {
  let state = Core.addWord(Core.freshState(), 'alpha', { pos: 'n.', meaning: '开始' });
  return Core.addWord(state, 'beta', { pos: 'n.', meaning: '其次' });
}
function edit(state, action) { const next = clone(state); action(next); next.revision++; return next; }
function operation(state, action, id, parents) { return Sync.makeOperation(state, edit(state, action), options(id, parents)); }
const seedOf = state => Sync.makeSeed(state, 'root');

test('seed roundtrip is exact, optional legacy fields untouched, journal does not mutate input', () => {
  const state = initial(); state.oldExtension = { nested: [1, { hello: true }] };
  const seed = seedOf(state), pristine = clone(seed);
  const result = Sync.materialize(seed, []);
  assert.deepEqual(result.state, state); assert.deepEqual(result.heads, ['root']); assert.deepEqual(seed, pristine);
  result.state.entries[0].word = 'mutated'; assert.deepEqual(seed, pristine);
  assert.equal(Sync.canonical({ z: 1, a: 2 }), Sync.canonical({ a: 2, z: 1 }));
});
test('independent words, additions and per-key settings merge deterministically', () => {
  const state = initial(), seed = seedOf(state);
  const a = operation(state, s => { s.entries[0].acceptedAnswers = ['first']; s.settings.dailyNewLimit = 8; }, 'a');
  const b = operation(state, s => { s.entries[1].acceptedAnswers = ['second']; s.settings.ignoreCase = false; }, 'b');
  const c = Sync.makeOperation(state, Core.addWord(state, 'gamma', { pos: 'n.', meaning: '第三' }), options('c'));
  const x = Sync.materialize(seed, [c, a, b]), y = Sync.materialize(seed, [b, a, c]);
  assert.deepEqual(x, y); assert.equal(x.conflicts.length, 0); assert.equal(x.state.entries.length, 3);
  assert.deepEqual(x.state.entries[0].acceptedAnswers, ['first']); assert.equal(x.state.settings.dailyNewLimit, 8);
  assert.equal(x.state.settings.ignoreCase, false); assert.deepEqual(x.heads, ['a', 'b', 'c']);
});
test('concurrent optional material collections merge keyed additions', () => {
  const state = initial(), seed = seedOf(state);
  const material = text => ({ kind: 'phrase', chinese: text, english: 'hello', topic: '', example: '', note: '', source: '' });
  const aa = Core.saveMaterial(state, 'translation', material('你好'), at), bb = Core.saveMaterial(state, 'writing', material('您好'), at);
  aa.materials[0].id = 'mat-a'; bb.materials[0].id = 'mat-b';
  const a = Sync.makeOperation(state, aa, options('a')), b = Sync.makeOperation(state, bb, options('b'));
  const result = Sync.materialize(seed, [a, b]); assert.equal(result.conflicts.length, 0); assert.equal(result.state.materials.length, 2);
});
test('independent material fields merge version tokens without metadata conflict', () => {
  let state = Core.saveMaterial(initial(), 'translation', { chinese: '你好', english: 'hello' }, at);
  const seed = seedOf(state), a = operation(state, s => { s.materials[0].note = 'one'; s.materials[0].version++; s.materials[0].updatedAt = '2026-11-09T10:00:00Z'; }, 'a');
  const b = operation(state, s => { s.materials[0].source = 'two'; s.materials[0].version++; s.materials[0].updatedAt = '2026-11-10T10:00:00Z'; }, 'b');
  const result = Sync.materialize(seed, [a, b]); assert.equal(result.conflicts.length, 0);
  assert.equal(result.state.materials[0].version, 3); assert.equal(result.state.materials[0].note, 'one'); assert.equal(result.state.materials[0].source, 'two');
});
test('two offline reviews of same word preserve events, replay schedule once, stable UUID tie order', () => {
  let state = initial();
  state = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'seed-event', at });
  const seed = seedOf(state);
  const aa = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, grade: 4, eventId: 'event-a', at });
  const bb = Core.review(state, { id: 'alpha', mode: 'recognition', correct: false, grade: 1, eventId: 'event-b', at });
  const a = Sync.makeOperation(state, aa, options('a')), b = Sync.makeOperation(state, bb, options('b'));
  assert.equal(a.kind, 'review'); assert.equal(b.kind, 'review');
  const result = Sync.materialize(seed, [b, a, a]); assert.equal(result.conflicts.length, 0);
  const expected = Core.review(aa, b.action);
  assert.deepEqual(result.state, expected); assert.equal(result.state.entries[0].progress.recognition.reviews, 3);
  assert.equal(result.state.events.length, 3); assert.deepEqual(seed.state, state);
});
test('valid historical spelling review survives concurrent judgment-setting and aliases changes', () => {
  const state = initial(), seed = seedOf(state);
  const reviewed = Core.review(state, { id: 'alpha', mode: 'spelling', correct: true, typed: 'ALPHA', eventId: 'answer', at });
  const b = Sync.makeOperation(state, reviewed, options('b'));
  const a = operation(state, s => { s.settings.ignoreCase = false; s.entries[0].acceptedAnswers = ['first']; }, 'a');
  const result = Sync.materialize(seed, [a, b]); assert.equal(result.conflicts.length, 0); assert.equal(result.state.events[0].typed, 'ALPHA');
  assert.equal(result.state.entries[0].progress.spelling.correct, 1);
});
test('dedup/reorder/causal gap and causal timestamp inversion', () => {
  const state = initial(), seed = seedOf(state), a = operation(state, s => { s.settings.dailyNewLimit = 2; }, 'a');
  const one = Sync.materialize(seed, [a]).state;
  const b = operation(one, s => { s.settings.dailyNewLimit = 3; }, 'b', ['a']); b.at = '2020-01-01T00:00:00Z';
  const gap = Sync.materialize(seed, [b]); assert.equal(gap.pending.length, 1); assert.deepEqual(gap.state, state);
  assert.deepEqual(Sync.materialize(seed, [b, a, a]), Sync.materialize(seed, [a, b]));
  assert.equal(Sync.materialize(seed, [b, a]).state.settings.dailyNewLimit, 3);
});
test('same-field conflict is atomic and incoming/current resolutions target observed conflict only', () => {
  const state = initial(), seed = seedOf(state);
  const a = operation(state, s => { s.settings.dailyNewLimit = 2; }, 'a');
  const b = operation(state, s => { s.settings.dailyNewLimit = 3; s.entries[1].acceptedAnswers = ['second']; }, 'b');
  const result = Sync.materialize(seed, [b, a]); assert.equal(result.conflicts.length, 1); assert.equal(result.conflicts[0].opId, 'b');
  assert.deepEqual(result.state.entries[1].acceptedAnswers, []);
  const incoming = Sync.makeResolution({ ...options('resolve', ['a', 'b']), target: 'b', choice: 'incoming' });
  const merged = Sync.materialize(seed, [b, incoming, a]); assert.equal(merged.conflicts.length, 0); assert.equal(merged.state.settings.dailyNewLimit, 3);
  assert.deepEqual(merged.state.entries[1].acceptedAnswers, ['second']);
  const current = { ...incoming, choice: 'current' }; assert.equal(Sync.materialize(seed, [current, a, b]).state.settings.dailyNewLimit, 2);
  const wrong = { ...incoming, parents: ['b'] }; assert(Sync.materialize(seed, [wrong, a, b]).conflicts.length);
  const unknown = { ...incoming, target: 'not-present' }; assert(Sync.materialize(seed, [unknown, a, b]).conflicts.length);
});
test('concurrent unknown edits cannot be silently consumed by an old resolution', () => {
  const state = initial(), seed = seedOf(state);
  const a = operation(state, s => { s.settings.dailyNewLimit = 2; }, 'a');
  const b = operation(state, s => { s.settings.dailyNewLimit = 3; }, 'b');
  const extra = operation(state, s => { s.settings.dailyNewLimit = 4; }, 'extra');
  const resolution = Sync.makeResolution({ ...options('r', ['a', 'b']), target: 'b', choice: 'incoming' });
  const result = Sync.materialize(seed, [a, b, resolution, extra]); assert(result.conflicts.length); assert(result.conflicts.some(c => c.opId === 'extra'));
});
test('malformed, non-JSON, prototype payloads, causal cycles and immutable tamper reject entire input', () => {
  const state = initial(), seed = seedOf(state), a = operation(state, s => { s.settings.dailyNewLimit = 2; }, 'a');
  assert.throws(() => Sync.materialize(seed, [a, { ...a, at: '2025-01-01' }]));
  assert.throws(() => Sync.materialize(seed, [{ ...a, root: 'different' }]));
  assert.throws(() => Sync.materialize(seed, [{ ...a, parents: ['b'] }, { ...a, id: 'b', parents: ['a'] }]));
  assert.throws(() => Sync.materialize(seed, [{ ...a, changes: [{ ...a.changes[0], path: ['__proto__', 'polluted'] }] }]));
  assert.throws(() => Sync.canonical(JSON.parse('{"__proto__":{"polluted":true}}')));
  assert.throws(() => Sync.canonical({ a: undefined })); assert.throws(() => Sync.canonical({ a: NaN }));
  const invalid = clone(a); invalid.changes[0].before.value = 999;
  assert.throws(() => Sync.materialize(seed, [a, { ...invalid, id: 'invalid' }]));
  assert.equal({}.polluted, undefined);
});
test('forged review action and patch mismatch rejected, edits/legacy extensions preserved', () => {
  const state = initial(), seed = seedOf(state);
  const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'event', at });
  const op = Sync.makeOperation(state, reviewed, options('a')); op.action.grade = 4;
  assert.throws(() => Sync.materialize(seed, [op]));
  const a = operation(state, s => { s.entries[0].acceptedAnswers = ['first']; s.customExtension = { hello: 'world' }; }, 'a');
  const result = Sync.materialize(seed, [a]); assert.deepEqual(result.state.customExtension, { hello: 'world' });
  assert.deepEqual(result.state.entries[0].acceptedAnswers, ['first']);
});
test('two op IDs for the same actual review attempt dedup by immutable event evidence', () => {
  const state = initial(), seed = seedOf(state);
  const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: false, eventId: 'same-attempt', at });
  const a = Sync.makeOperation(state, reviewed, options('a')), b = Sync.makeOperation(state, reviewed, options('b'));
  const result = Sync.materialize(seed, [b, a]); assert.equal(result.conflicts.length, 0);
  assert.equal(result.state.events.length, 1); assert.equal(result.state.entries[0].progress.recognition.reviews, 1);
  const different = Sync.makeOperation(state, Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'same-attempt', at }), options('other'));
  assert.equal(Sync.materialize(seed, [a, different]).conflicts.length, 1);
});
test('sequential material edits after merge and resolution use current merged version', () => {
  const state = Core.saveMaterial(initial(), 'translation', { chinese: '你好', english: 'hello' }, at), seed = seedOf(state);
  const a = operation(state, s => { s.materials[0].note = 'a'; s.materials[0].version++; }, 'a');
  const b = operation(state, s => { s.materials[0].source = 'b'; s.materials[0].version++; }, 'b');
  const merged = Sync.materialize(seed, [a, b]).state;
  const c = operation(merged, s => { s.materials[0].note = 'c'; s.materials[0].version++; }, 'c', ['a', 'b']);
  const result = Sync.materialize(seed, [c, b, a]); assert.equal(result.conflicts.length, 0); assert.equal(result.state.materials[0].version, 4);
  const conflict = operation(state, s => { s.materials[0].note = 'conflict'; s.materials[0].version++; }, 'd');
  const resolution = Sync.makeResolution({ ...options('r', ['a', 'd']), target: 'd', choice: 'incoming' });
  const resolved = Sync.materialize(seed, [a, conflict, resolution]); assert.equal(resolved.conflicts.length, 0);
  const last = operation(resolved.state, s => { s.materials[0].note = 'after'; s.materials[0].version++; }, 'z', ['r']);
  const final = Sync.materialize(seed, [last, resolution, conflict, a]); assert.equal(final.conflicts.length, 0); assert.equal(final.state.materials[0].version, 4);
});
test('review creator calendar day is preserved on import from another timezone', () => {
  const state = initial(), seed = seedOf(state), previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Shanghai';
    const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'timezone', at: '2026-11-08T20:00:00Z' });
    const op = Sync.makeOperation(state, reviewed, options('a'));
    process.env.TZ = 'America/Los_Angeles';
    const result = Sync.materialize(seed, [op]); assert.equal(result.conflicts.length, 0); assert.equal(result.state.events[0].day, reviewed.events[0].day);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
test('resolution cannot overwrite an unobserved successful descendant of the current branch', () => {
  const state = initial(), seed = seedOf(state);
  const a = operation(state, s => { s.settings.dailyNewLimit = 2; }, 'a');
  const b = operation(state, s => { s.settings.dailyNewLimit = 3; }, 'b');
  const first = Sync.materialize(seed, [a]).state;
  const c = operation(first, s => { s.settings.dailyNewLimit = 4; }, 'c', ['a']);
  const resolution = Sync.makeResolution({ ...options('r', ['a', 'b']), target: 'b', choice: 'incoming' });
  const result = Sync.materialize(seed, [resolution, c, b, a]);
  assert.equal(result.state.settings.dailyNewLimit, 4); assert(result.conflicts.some(item => item.opId === 'r'));
});

function actualConcurrentCase(kind, firstKind) {
  let state = initial();
  state = Core.review(state, { id: 'alpha', mode: 'spelling', correct: false, typed: 'alfa', eventId: 'original-failure', at });
  const seed = seedOf(state);
  const changed = kind === 'override'
    ? Core.acceptTypedAsCorrect(state, { id: 'alpha', mode: 'spelling', typed: 'alfa', eventId: 'original-failure', at })
    : Core.updateWord(state, 'alpha', { word: 'omega', phonetic: state.entries[0].phonetic,
      senses: state.entries[0].senses, editToken: Core.wordEditToken(state.entries[0]) }, at);
  const reviewed = Core.review(state, { id: 'alpha', mode: 'spelling', correct: true, typed: 'alpha', eventId: 'concurrent-answer', at });
  const editId = firstKind === 'edit' ? 'a' : 'b', reviewId = firstKind === 'review' ? 'a' : 'b';
  const editOp = Sync.makeOperation(state, changed, options(editId)), reviewOp = Sync.makeOperation(state, reviewed, options(reviewId));
  return { state, seed, changed, reviewed, editOp, reviewOp, editId, reviewId };
}
for (const kind of ['override', 'rename']) for (const firstKind of ['edit', 'review']) {
  test(`actual ${kind} vs new same-direction review: ${firstKind} canonical first, both resolution choices`, () => {
    const c = actualConcurrentCase(kind, firstKind), ops = [c.editOp, c.reviewOp];
    const initial = Sync.materialize(c.seed, ops), reverse = Sync.materialize(c.seed, [...ops].reverse());
    assert.deepEqual(initial, reverse); assert.equal(initial.conflicts.length, 1);
    const target = firstKind === 'edit' ? c.reviewId : c.editId;
    const current = Sync.makeResolution({ ...options('current', [c.editId, c.reviewId]), target, choice: 'current' });
    const kept = Sync.materialize(c.seed, [...ops, current]); assert.equal(kept.conflicts.length, 0);
    if (firstKind === 'review') {
      assert.equal(kept.state.entries[0].progress.spelling.reviews, 2);
      assert(kept.state.events.some(e => e.id === 'concurrent-answer')); assert.equal(kept.state.entries[0].id, 'alpha');
      assert.equal(kept.state.events.find(e => e.id === 'original-failure').correct, false);
    } else if (kind === 'rename') {
      assert(kept.state.entries.some(e => e.id === 'omega')); assert.equal(kept.state.events.length, 1);
    } else {
      assert.equal(kept.state.entries[0].progress.spelling.reviews, 1); assert.equal(kept.state.events[0].correct, true);
    }
    const incoming = Sync.makeResolution({ ...options('incoming', [c.editId, c.reviewId]), target, choice: 'incoming' });
    const taken = Sync.materialize(c.seed, [...ops, incoming]);
    assert.deepEqual(taken, Sync.materialize(c.seed, [incoming, ...ops].reverse()));
    if (firstKind === 'edit' && kind === 'override') {
      assert.equal(taken.conflicts.length, 0); assert.equal(taken.state.events.length, 2);
      assert.equal(taken.state.entries[0].progress.spelling.reviews, 2); assert.equal(taken.state.entries[0].progress.spelling.correct, 2);
    } else {
      assert(taken.conflicts.length); assert(taken.conflicts.some(item => item.opId === 'incoming'));
      const a = clone(taken.state), b = clone(initial.state); delete a.revision; delete b.revision; assert.deepEqual(a, b);
      if (firstKind === 'review') assert(taken.conflicts.some(item => /overwrite a concurrent review/.test(item.reason)));
      // A rejected resolution is itself dismissible without losing the original conflict.
      const dismiss = Sync.makeResolution({ ...options('dismiss', ['incoming']), target: 'incoming', choice: 'current' });
      const dismissed = Sync.materialize(c.seed, [...ops, incoming, dismiss]); assert.equal(dismissed.conflicts.length, 1);
      assert.equal(dismissed.conflicts[0].opId, target);
      const forceFailed = Sync.makeResolution({ ...options('force-failed', ['incoming']), target: 'incoming', choice: 'incoming' });
      const stillSafe = Sync.materialize(c.seed, [...ops, incoming, forceFailed]);
      assert(stillSafe.conflicts.some(item => item.opId === 'force-failed' && /cannot be force-applied/.test(item.reason)));
      assert.equal(stillSafe.state.events.length, initial.state.events.length);
    }
  });
}
test('incoming event deletion cannot erase an applied concurrent review', () => {
  const state = initial(), seed = seedOf(state);
  const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'actual', at });
  const review = Sync.makeOperation(state, reviewed, options('a'));
  const removed = edit(state, s => { delete s.entries[0].progress.recognition; s.entries.splice(0, 1); });
  const deletion = Sync.makeOperation(state, removed, options('b'));
  const resolution = Sync.makeResolution({ ...options('r', ['a', 'b']), target: 'b', choice: 'incoming' });
  const result = Sync.materialize(seed, [review, deletion, resolution]);
  assert(result.conflicts.length); assert(result.state.entries.some(e => e.id === 'alpha'));
  assert.equal(result.state.entries.find(e => e.id === 'alpha').progress.recognition.reviews, 1); assert.equal(result.state.events.length, 1);
});
