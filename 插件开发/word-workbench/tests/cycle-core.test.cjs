'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { candidate, legacy } = require('./cycle-fixture.cjs');
const load = candidate(), C = load('./core.js'), L = legacy()('./core.js'), Q = load('./cycle-queue.js');
const at = '2040-04-05T00:00:00.000Z', tomorrow = '2040-04-06T00:00:00.000Z';
const clone = v => JSON.parse(JSON.stringify(v));
function state() { const s = C.freshState(); s.entries.push(C.newEntry('alpha', { pos: 'n.', meaning: '开始' }, '2040-01-01')); return s; }
const action = (options = {}) => ({ id: 'alpha', mode: 'recognition', correct: true, grade: 3, typed: '', eventId: 'event', at, scheduler: 'cycle-v2', supplemental: false, explicitForget: false, ...options });
function mature() { const s = state(); s.entries[0].progress.recognition = { dueAt: at, intervalDays: 30, repetitions: 5, ease: 2.5, reviews: 10, correct: 9, lapses: 1 }; return s; }
test('all legacy grade traces stay byte-equivalent to installed algorithm and events', () => {
  for (const a of [1, 2, 3, 4]) for (const b of [1, 2, 3, 4]) for (const c of [1, 2, 3, 4]) {
    let x = state(), y = clone(x);
    for (const [i, grade] of [a, b, c].entries()) {
      const e = { id: 'alpha', mode: 'recognition', correct: grade !== 1, grade, eventId: 'e-' + i, at: new Date(Date.parse(at) + i * 50 * 86400000).toISOString() };
      x = C.review(x, e); y = L.review(y, e); assert.deepEqual(x, y);
    }
  }
});
test('trial only transitions answered direction, keeps prior events and mature stage after lapse', () => {
  const old = mature(), before = clone(old), result = C.review(old, action({ correct: false, grade: 1 }));
  assert.deepEqual(old, before); assert.equal(result.schema, 2);
  const p = result.entries[0].progress.recognition;
  assert.equal(p.repetitions, 5); assert.equal(p.intervalDays, 1); assert.equal(p.resumeDays, 7); assert.equal(p.dueAt, tomorrow);
  assert.equal(p.reviews, 11); assert.equal(p.lapses, 2); assert.equal(result.entries[0].progress.spelling, null);
  const confirmed = C.review(result, action({ eventId: 'confirm', at: tomorrow }));
  assert.equal(confirmed.entries[0].progress.recognition.intervalDays, 7);
  assert.equal(confirmed.entries[0].progress.recognition.repetitions, 5); assert.equal(confirmed.events.length, 2);
});
test('supplemental four grades append evidence but preserve the complete progress object', () => {
  const failed = C.review(mature(), action({ correct: false, grade: 1 }));
  for (const grade of [1, 2, 3, 4]) {
    const extra = C.review(failed, action({ eventId: 'extra-' + grade, correct: grade !== 1, grade, supplemental: true }));
    assert.deepEqual(extra.entries, failed.entries); assert.equal(extra.events.length, failed.events.length + 1);
    assert.equal(extra.events.at(-1).supplemental, true); assert.equal(extra.entries[0].progress.recognition.relearning, true);
  }
});
test('blank forgotten spelling is explicit, empty correct or undeclared wrong stays forbidden', () => {
  assert.throws(() => C.review(state(), action({ mode: 'spelling', correct: false, grade: 1 })), /意图/);
  assert.throws(() => C.review(state(), action({ mode: 'spelling' })), /意图/);
  const r = C.review(state(), action({ mode: 'spelling', correct: false, grade: 1, explicitForget: true }));
  assert.equal(r.events[0].typed, ''); assert.equal(r.entries[0].progress.spelling.intervalDays, 1); assert.deepEqual(r.entries[0].acceptedAnswers, []);
  assert.throws(() => C.review(state(), action({ mode: 'spelling', typed: 'alpha', correct: false, grade: 1, explicitForget: true })), /意图/);
});
test('trial duplicate event id is idempotent only with identical intent and evidence', () => {
  const e = action(), s = C.review(state(), e); assert.deepEqual(C.review(s, e), s);
  for (const patch of [{ supplemental: true }, { typed: 'changed' }, { correct: false, grade: 1 }]) assert.throws(() => C.review(s, { ...e, ...patch }), /编号/);
});
test('unsupported versions fail closed, schema2 refuses old clients, plain loading never migrates', () => {
  const old = mature(), before = clone(old); C.validateState(old); assert.deepEqual(old, before);
  const r = C.review(old, action()); assert.throws(() => L.validateState(r), /格式/);
  assert.throws(() => C.review(old, action({ scheduler: 'future-v99' })), /未知/);
  for (const target of ['progress', 'event']) {
    const bad = clone(r); if (target === 'event') bad.events[0].scheduler = 'future'; else bad.entries[0].progress.recognition.scheduler = 'future';
    assert.throws(() => C.validateState(bad), /未知/);
  }
  const orphan = clone(r); delete orphan.events[0].scheduler; assert.throws(() => C.validateState(orphan), /意图/);
});
test('20 overdue cards never consume the five-new-word group; due queue excludes all fresh', () => {
  const s = state(); s.entries = Array.from({ length: 30 }, (_, i) => C.newEntry('word' + i, { meaning: '词义' }, '2040-01-01'));
  s.entries.slice(0, 20).forEach(e => { e.progress.recognition = { dueAt: at, intervalDays: 1, reviews: 1, correct: 1, lapses: 0 }; });
  const fresh = Q.queue(s, 'recognition', 'new', new Date(at), () => 0.5), due = Q.queue(s, 'recognition', 'due', new Date(at), () => 0.5);
  assert.equal(fresh.length, 5); assert.equal(due.length, 20);
  assert(fresh.every(i => !s.entries.find(e => e.id === i.id).progress[i.mode])); assert(due.every(i => s.entries.find(e => e.id === i.id).progress[i.mode]));
  const mixed = Q.queue(s, 'combined', 'new', new Date(at)); assert.equal(new Set(mixed.map(i => i.id)).size, 5); assert(mixed.length <= 10);
});
test('queue direction, future exclusion, input preservation and existing zero limit semantics', () => {
  const s = mature(); s.entries[0].progress.recognition.dueAt = tomorrow; const before = clone(s);
  assert.equal(Q.queue(s, 'recognition', 'due', new Date(at)).length, 0);
  assert.equal(Q.queue(s, 'recognition', 'new', new Date(at)).length, 0);
  assert.equal(Q.queue(s, 'spelling', 'new', new Date(at)).length, 1); assert.deepEqual(s, before);
  assert.throws(() => Q.queue(s, 'wrong', 'new'), /无效/); assert.throws(() => Q.queue(s, 'combined', 'new', new Date('invalid')), /无效/);
});
