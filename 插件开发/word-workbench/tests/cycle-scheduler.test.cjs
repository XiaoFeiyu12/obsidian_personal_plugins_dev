'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { VERSION, LADDER, schedule } = require('../src/cycle-scheduler.js');
const AT = '2026-01-01T00:00:00.000Z';
const tomorrow = '2026-01-02T00:00:00.000Z';
const card = (intervalDays, extra = {}) => ({ intervalDays, repetitions: 5, ease: 2.3, ...extra });

test('new cards and normal/strong ladder progression', () => {
  assert.equal(VERSION, 'cycle-v2');
  assert.deepEqual(LADDER, [1, 3, 7, 14, 30, 60, 120, 240, 365]);
  assert.equal(schedule(null, 3, AT).intervalDays, 1);
  assert.equal(schedule(undefined, 4, AT).intervalDays, 3);
  for (let i = 0; i < LADDER.length - 1; i++) {
    assert.equal(schedule(card(LADDER[i]), 3, AT).intervalDays, LADDER[i + 1]);
    assert.equal(schedule(card(LADDER[i]), 4, AT).intervalDays, LADDER[Math.min(i + 2, LADDER.length - 1)]);
  }
  assert.equal(schedule(card(1), 4, AT).intervalDays, 7);
  assert.equal(schedule(card(5), 3, AT).intervalDays, 7);
});

test('30 day failure confirms next day then returns to 7 without resetting repetitions', () => {
  const failed = schedule(card(30), 1, AT);
  assert.equal(failed.dueAt, tomorrow);
  assert.equal(failed.intervalDays, 1);
  assert.equal(failed.resumeDays, 7);
  assert.equal(failed.relearning, true);
  assert.equal(failed.repetitions, 5);
  assert.equal(failed.ease, 2.3);
  for (const grade of [3, 4]) {
    const passed = schedule(failed, grade, tomorrow);
    assert.equal(passed.intervalDays, 7);
    assert.equal(passed.repetitions, 5);
    assert.equal(passed.relearning, undefined);
    assert.equal(passed.resumeDays, undefined);
  }
});

test('repeated forgetting halves resume 7,3,1 and uncertainty retains it', () => {
  let state = schedule(card(30), 1, AT);
  for (const expected of [3, 1, 1]) {
    state = schedule(state, 1, state.dueAt);
    assert.equal(state.resumeDays, expected);
  }
  const uncertain = schedule(state, 2, state.dueAt);
  assert.equal(uncertain.resumeDays, 1);
  assert.equal(uncertain.relearning, true);
  assert.equal(uncertain.intervalDays, 1);
});

test('early successes retain due, interval and relearning phase', () => {
  for (const grade of [3, 4]) {
    const old = card(30, { dueAt: '2026-02-01T00:00:00.000Z' });
    const next = schedule(old, grade, AT);
    assert.equal(next.dueAt, old.dueAt);
    assert.equal(next.intervalDays, 30);
    assert.equal(next.repetitions, 5);
    const learning = schedule({ ...old, intervalDays: 1, relearning: true, resumeDays: 7 }, grade, AT);
    assert.equal(learning.relearning, true);
    assert.equal(learning.resumeDays, 7);
    const legacy = Object.freeze({ intervalDays: 0, dueAt: tomorrow, customScheduleField: 'preserve', repetitions: 0, ease: 2.5 });
    assert.deepEqual(schedule(legacy, grade, AT), { ...legacy, lastGrade: grade, scheduler: VERSION });
    assert.equal(legacy.intervalDays, 0);
  }
});

test('uncertainty halves normal interval and never postpones future due', () => {
  assert.equal(schedule(null, 2, AT).intervalDays, 1);
  assert.equal(schedule(card(7), 2, AT).intervalDays, 3);
  assert.equal(schedule(card(500), 2, AT).intervalDays, 250);
  assert.equal(schedule(card(10000), 2, AT).intervalDays, 365);
  assert.equal(schedule(card(30), 2, AT).repetitions, 5);
  const dueAt = '2026-01-01T12:00:00.000Z';
  for (const grade of [1, 2]) assert.equal(schedule(card(30, { dueAt }), grade, AT).dueAt, dueAt);
});

test('inputs are immutable, arbitrary mode metadata has no effect', () => {
  const old = Object.freeze(card(30, { mode: 'recognition' }));
  const first = schedule(old, 1, AT);
  assert.deepEqual(first, schedule({ ...old, mode: 'spelling' }, 1, AT));
  assert.equal(old.intervalDays, 30);
  assert.equal(old.relearning, undefined);
  assert.equal(Object.isFrozen(LADDER), true);
});

test('invalid call inputs rejected, corrupt persisted numeric fields normalized', () => {
  for (const grade of [0, 5, 2.5, NaN, '3', null]) assert.throws(() => schedule(null, grade, AT));
  for (const at of ['no', '2026-02-30T00:00:00Z', '2026-01-01', '2026-01-01T25:00:00Z', 1]) {
    assert.throws(() => schedule(null, 3, at));
  }
  assert.throws(() => schedule({ dueAt: 'broken' }, 3, AT));
  assert.throws(() => schedule([], 3, AT));
  for (const invalid of [NaN, Infinity, -1, '30', 0]) {
    const next = schedule({ intervalDays: invalid, ease: invalid, repetitions: invalid, relearning: true, resumeDays: invalid }, 3, AT);
    assert.equal(next.intervalDays, 1);
    assert.ok(Number.isFinite(next.ease));
    assert.ok(Number.isFinite(next.repetitions));
    assert.ok(Number.isFinite(Date.parse(next.dueAt)));
  }
  assert.equal(schedule({ intervalDays: 30 }, 1, AT).repetitions, 2);
  assert.equal(schedule({ intervalDays: 1 }, 1, AT).repetitions, 1);
  assert.equal(schedule({}, 1, AT).repetitions, 0);
});

test('maximum interval, fixed milliseconds and timezone equivalence', () => {
  for (const grade of [3, 4]) {
    assert.equal(schedule(card(365), grade, AT).intervalDays, 365);
    assert.equal(schedule(card(10000), grade, AT).intervalDays, 365);
  }
  const at = '2026-03-08T01:00:00-08:00';
  assert.equal(Date.parse(schedule(null, 3, at).dueAt) - Date.parse(at), 86400000);
  assert.deepEqual(schedule(null, 3, AT), schedule(null, 3, '2026-01-01T08:00:00+08:00'));
});

test('browser UMD exposes the same dependency-free API', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/cycle-scheduler.js'), 'utf8');
  const sandbox = {};
  vm.runInNewContext(source, sandbox);
  assert.equal(sandbox.CycleScheduler.VERSION, VERSION);
  assert.equal(JSON.stringify(sandbox.CycleScheduler.schedule(null, 3, AT)), JSON.stringify(schedule(null, 3, AT)));
});
