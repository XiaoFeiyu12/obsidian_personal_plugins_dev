(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CycleScheduler = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 'cycle-v2';
  const LADDER = Object.freeze([1, 3, 7, 14, 30, 60, 120, 240, 365]);
  const DAY = 86400000;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const positive = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const days = n => positive(n) ? clamp(Math.floor(n), 1, 365) : 1;

  // Reject ambiguous/local dates and impossible calendar dates instead of silently rolling over.
  function timestamp(value, name) {
    if (typeof value !== 'string') throw new TypeError(name + ' must be an ISO timestamp');
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!m) throw new RangeError(name + ' must include a timezone');
    const [, y, mo, d, h, mi, s, , zone] = m;
    const year = Number(y), month = Number(mo), day = Number(d);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59 ||
        (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59))) {
      throw new RangeError(name + ' is not a valid timestamp');
    }
    const time = Date.parse(value);
    if (!Number.isFinite(time)) throw new RangeError(name + ' is not a valid timestamp');
    return time;
  }

  function schedule(old, grade, at = new Date().toISOString()) {
    if (!Number.isInteger(grade) || grade < 1 || grade > 4) throw new RangeError('grade must be 1, 2, 3 or 4');
    if (old != null && (typeof old !== 'object' || Array.isArray(old))) throw new TypeError('old must be an object or null');
    const now = timestamp(at, 'at');
    const state = old || {};
    const priorDue = state.dueAt == null ? null : timestamp(state.dueAt, 'old.dueAt');
    // Early success is metadata-only: preserve even legacy zero intervals and extension fields.
    if (grade >= 3 && priorDue !== null && priorDue > now) {
      return { ...state, lastGrade: grade, scheduler: VERSION };
    }
    const hasInterval = positive(state.intervalDays);
    const interval = days(state.intervalDays);
    const ease = positive(state.ease) ? state.ease : 2.5;
    // Legacy cards may have only intervalDays/dueAt. Invalid stored numeric fields are repaired.
    const repetitions = Number.isSafeInteger(state.repetitions) && state.repetitions >= 0
      ? state.repetitions : hasInterval ? (state.intervalDays > 1 ? 2 : 1) : 0;
    const relearning = state.relearning === true;
    const resume = clamp(days(state.resumeDays), 1, 7);
    const result = { dueAt: '', intervalDays: interval, ease, repetitions, lastGrade: grade, scheduler: VERSION };
    if (relearning) Object.assign(result, { relearning: true, resumeDays: resume });

    let next;
    if (grade === 1) {
      next = 1;
      result.relearning = true;
      result.resumeDays = clamp(Math.floor((relearning ? resume : interval) / 2), 1, 7);
    } else if (grade === 2) {
      next = relearning ? 1 : Math.max(1, Math.floor((hasInterval ? state.intervalDays : 1) / 2));
    } else if (relearning) {
      next = resume;
      delete result.relearning;
      delete result.resumeDays;
    } else {
      const first = hasInterval ? LADDER.findIndex(n => n > interval) : 0;
      const index = first < 0 ? LADDER.length - 1 : Math.min(first + (grade === 4 ? 1 : 0), LADDER.length - 1);
      next = LADDER[index];
      result.repetitions = Math.min(Number.MAX_SAFE_INTEGER, repetitions + 1);
    }
    result.intervalDays = clamp(next, 1, 365);
    let due = now + result.intervalDays * DAY;
    // A failed/uncertain early review may shorten but never postpone an existing future due time.
    if (grade <= 2 && priorDue !== null && priorDue > now) due = Math.min(due, priorDue);
    result.dueAt = new Date(due).toISOString();
    return result;
  }

  return Object.freeze({ VERSION, LADDER, schedule });
});
