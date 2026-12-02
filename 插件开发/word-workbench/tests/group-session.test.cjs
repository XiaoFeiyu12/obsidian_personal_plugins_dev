'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Session = require('../src/group-session.js');
const word = (id, progress = {}) => ({ id, word: id, progress });
const event = (eventId, id, mode, grade = 3, supplemental = false) => ({ eventId, id, mode, grade, correct: grade !== 1, supplemental });
test('study day changes at local 04:00 and crosses month/year without mutating input date', () => {
  const before = new Date(2027, 0, 1, 3, 59, 59, 999), saved = before.getTime();
  assert.equal(Session.learningDay(before), '2026-12-31'); assert.equal(before.getTime(), saved);
  assert.equal(Session.learningDay(new Date(2027, 0, 1, 4)), '2027-01-01');
  assert.equal(Session.learningDay(new Date(2026, 2, 1, 0)), '2026-02-28');
  assert.throws(() => Session.learningDay('bad'));
});
test('today stats regroups event timestamps, ignores old day labels, never rewrites history', () => {
  const state = { entries: [word('one'), word('two')], events: [
    { entryId: 'one', at: new Date(2026, 10, 12, 1).toISOString(), day: '2026-11-12', correct: true },
    { entryId: 'one', at: new Date(2026, 10, 11, 21).toISOString(), day: 'wrong', correct: false },
    { entryId: 'two', at: new Date(2026, 10, 12, 4).toISOString(), day: '2026-11-12', correct: true }
  ] }, before = JSON.stringify(state);
  assert.deepEqual(Session.todayStats(state, new Date(2026, 10, 12, 3, 59)), { day: '2026-11-11', words: 2, reviewed: 1, attempts: 2, correct: 1 });
  assert.equal(Session.todayStats(state, new Date(2026, 10, 12, 4)).attempts, 1);
  assert.equal(JSON.stringify(state), before);
});
test('completed words require all original directions, count words not cards and keep frozen cohort', () => {
  const state = { entries: [word('one'), word('two', { recognition: {} })] };
  const group = Session.create(state, [{ id: 'one', mode: 'recognition', cohort: 'new' }, { id: 'one', mode: 'spelling', cohort: 'new' }, { id: 'two', mode: 'recognition', cohort: 'review' }]);
  Session.record(group, event('1', 'one', 'recognition'));
  assert.equal(Session.summarize(group).completedWords, 0);
  state.entries[0].progress.recognition = {}; // no change to snapshotted cohort
  Session.record(group, event('2', 'one', 'spelling'));
  Session.record(group, event('3', 'two', 'recognition', 2));
  const result = Session.summarize(group);
  assert.equal(result.completedWords, 2); assert.equal(result.newWords, 1); assert.equal(result.reviewWords, 1);
  assert.deepEqual(result.recognition, { 1: 0, 2: 1, 3: 1, 4: 0 }); assert.deepEqual(result.needs, ['two']);
});
test('same confirmed event cannot count twice and failures outside record cannot count', () => {
  const group = Session.create({ entries: [word('one')] }, [{ id: 'one', mode: 'spelling' }]);
  assert.equal(Session.summarize(group).savedAttempts, 0);
  const attempt = event('one-event', 'one', 'spelling'); Session.record(group, attempt); Session.record(group, attempt);
  assert.equal(Session.summarize(group).spellingTotal, 1); assert.equal(Session.summarize(group).savedAttempts, 1);
});
test('supplemental correct answer cannot erase first failure or fuzzy recognition', () => {
  const group = Session.create({ entries: [word('one')] }, [{ id: 'one', mode: 'recognition' }, { id: 'one', mode: 'spelling' }]);
  Session.record(group, event('1', 'one', 'recognition', 2)); Session.record(group, event('2', 'one', 'spelling', 1));
  Session.record(group, event('3', 'one', 'spelling', 3, true)); Session.record(group, event('4', 'one', 'recognition', 4, true));
  const result = Session.summarize(group);
  assert.equal(result.supplements, 2); assert.equal(result.spellingCorrect, 0); assert.equal(result.spellingTotal, 1);
  assert.equal(result.recognition[2], 1); assert.equal(result.recognition[4], 0); assert.deepEqual(result.needs, ['one']);
});
test('explicit correction is separate and idempotent, unseen events cannot be corrected', () => {
  const group = Session.create({ entries: [word('one')] }, [{ id: 'one', mode: 'spelling' }]);
  Session.record(group, event('1', 'one', 'spelling', 1)); Session.correct(group, '1'); Session.correct(group, '1'); Session.correct(group, 'absent');
  const result = Session.summarize(group);
  assert.equal(result.corrections, 1); assert.equal(result.spellingCorrect, 0); assert.deepEqual(result.needs, ['one']);
});
test('optional global mistake-only group counts confirmed words but not a fresh first attempt', () => {
  const group = Session.create({ entries: [word('one', { spelling: {} })] }, [{ id: 'one', mode: 'spelling', supplemental: true }]);
  Session.record(group, event('1', 'one', 'spelling', 3, true));
  const result = Session.summarize(group); assert.equal(result.completedWords, 1); assert.equal(result.spellingTotal, 0); assert.equal(result.supplements, 1);
});
test('remapping edited ID keeps snapshot counts and word evidence, without mutating state', () => {
  const state = { entries: [word('one')] }, before = JSON.stringify(state);
  const group = Session.create(state, [{ id: 'one', mode: 'recognition' }, { id: 'one', mode: 'spelling' }]);
  Session.record(group, event('1', 'one', 'recognition')); Session.remap(group, 'one', 'edited');
  Session.record(group, event('2', 'edited', 'spelling'));
  assert.equal(Session.summarize(group).completedWords, 1); assert.equal(JSON.stringify(state), before);
});
test('empty group never invents completion, attempts or needs', () => {
  const result = Session.summarize(Session.create({ entries: [] }, []));
  assert.equal(result.plannedWords, 0); assert.equal(result.completedWords, 0); assert.equal(result.savedAttempts, 0); assert.deepEqual(result.needs, []);
});
