(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.GroupSession = factory();
})(function () {
  'use strict';
  function learningDay(value = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error('学习日期无效');
    if (date.getHours() < 4) date.setDate(date.getDate() - 1);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  // Display-only regrouping: old event.day/firstSeen and all stored data stay intact.
  function todayStats(state, date = new Date()) {
    const day = learningDay(date), events = state.events.filter(event => {
      const at = new Date(event.at);
      return Number.isFinite(at.getTime()) && learningDay(at) === day;
    });
    return { day, words: state.entries.length, reviewed: new Set(events.map(event => event.entryId)).size,
      attempts: events.length, correct: events.filter(event => event.correct).length };
  }
  function create(state, queue) {
    const words = new Map();
    for (const item of queue) {
      const entry = state.entries.find(entry => entry.id === item.id);
      if (!entry) continue;
      if (!words.has(item.id)) words.set(item.id, { id: item.id, word: entry.word,
        cohort: item.cohort || (!entry.progress[item.mode] ? 'new' : 'review'), modes: new Set(), answered: new Set(), first: new Map() });
      words.get(item.id).modes.add(item.mode);
    }
    return { words, events: new Map(), corrections: new Set() };
  }
  function record(group, attempt) {
    if (!group || group.events.has(attempt.eventId)) return;
    const row = group.words.get(attempt.id);
    if (!row) return;
    const saved = { id: attempt.id, mode: attempt.mode, correct: attempt.correct, grade: attempt.grade,
      supplemental: Boolean(attempt.supplemental) };
    group.events.set(attempt.eventId, saved); row.answered.add(saved.mode);
    if (!saved.supplemental && !row.first.has(saved.mode)) row.first.set(saved.mode, saved);
  }
  function correct(group, eventId) {
    if (group?.events.has(eventId)) group.corrections.add(eventId);
  }
  function remap(group, oldId, newId) {
    if (!group || oldId === newId || !group.words.has(oldId)) return;
    const row = group.words.get(oldId); group.words.delete(oldId); row.id = newId; group.words.set(newId, row);
    for (const event of group.events.values()) if (event.id === oldId) event.id = newId;
  }
  function summarize(group) {
    const result = { plannedWords: group?.words.size || 0, completedWords: 0, newWords: 0, reviewWords: 0,
      recognition: { 1: 0, 2: 0, 3: 0, 4: 0 }, spellingCorrect: 0, spellingTotal: 0,
      supplements: 0, corrections: group?.corrections.size || 0, savedAttempts: group?.events.size || 0, needs: [] };
    if (!group) return result;
    for (const row of group.words.values()) {
      if ([...row.modes].every(mode => row.answered.has(mode))) {
        result.completedWords++; result[row.cohort === 'new' ? 'newWords' : 'reviewWords']++;
      }
      let needs = false;
      for (const [mode, event] of row.first) {
        if (mode === 'recognition') { result.recognition[event.grade]++; if (event.grade <= 2) needs = true; }
        if (mode === 'spelling') { result.spellingTotal++; result.spellingCorrect += Number(event.correct); if (!event.correct) needs = true; }
      }
      if (needs) result.needs.push(row.word);
    }
    result.supplements = [...group.events.values()].filter(event => event.supplemental).length;
    return result;
  }
  return { learningDay, todayStats, create, record, correct, remap, summarize };
});
