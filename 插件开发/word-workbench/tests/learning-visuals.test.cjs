'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Visuals = require('../src/learning-visuals.js');
const local = (day, hour = 12, minute = 0) => new Date(2026, 10, day, hour, minute);
const event = (id, entryId, at, extra = {}) => ({ id, entryId, at: at.toISOString(), mode: 'recognition', correct: true, grade: 3, ...extra });
const word = (id, sources = []) => ({ id, word: id, sources, senses: [{ id: 'sense-' + id, pos: 'n.', meaning: '词义' }] });

test('84 calendar days, 04:00 boundary, distinct words, and future filtering', () => {
  const state = { events: [event('a', 'one', local(13, 3, 59)), event('b', 'one', local(13, 4)),
    event('c', 'two', local(13, 5), { mode: 'spelling', typed: 'two' }), event('future', 'three', local(13, 13))] };
  const before = JSON.stringify(state), now = local(13), saved = now.getTime();
  const result = Visuals.heatmap(state, { now });
  assert.equal(result.days.length, 84); assert.equal(result.endDay, '2026-11-13');
  assert.deepEqual(result.days.at(-2), { day: '2026-11-12', attempts: 1, words: 1, correct: 1 });
  assert.deepEqual(result.days.at(-1), { day: '2026-11-13', attempts: 2, words: 2, correct: 2 });
  assert.deepEqual(result.totals, { attempts: 3, words: 2, activeDays: 2 });
  assert.equal(result.excluded.future, 1); assert.equal(now.getTime(), saved); assert.equal(JSON.stringify(state), before);
  assert.equal(Visuals.learningDay(new Date(2027, 0, 1, 3)), '2026-12-31');
  assert.equal(Visuals.learningDay(new Date(2027, 0, 1, 4)), '2027-01-01');
});

test('only materialized real reviews: duplicate IDs, corrected existing record, invalid and legacy excluded', () => {
  const fixed = event('fixed', 'one', local(12), { mode: 'spelling', typed: 'uno', overriddenAt: local(13).toISOString() });
  const state = { events: [fixed, { ...fixed }, event('valid', 'one', local(12), { correct: false, grade: 1 }),
    event('bad-mode', 'one', local(12), { mode: 'correction' }), event('blank', 'one', local(12), { mode: 'spelling', typed: ' ' }),
    event('bad-grade', 'one', local(12), { grade: 1 }), event('bad-at', 'one', local(12), { at: 'invalid' }),
    event('missing-word', '', local(12)), null, event('old', 'one', new Date(2020, 0, 1))],
    legacyEvents: [event('legacy', 'two', local(12))], operations: [event('operation', 'three', local(12))] };
  const result = Visuals.heatmap(state, { now: local(13) });
  assert.equal(result.totals.attempts, 2); assert.equal(result.totals.words, 1);
  assert.equal(result.days.at(-2).correct, 1); assert.equal(result.excluded.duplicate, 1);
  assert.equal(result.excluded.invalid, 6); assert.equal(result.excluded.outsideWindow, 1);
  // Undo is represented by absence in the materialized state, not an invented new review.
  assert.equal(Visuals.heatmap({ events: [fixed] }, { now: local(13) }).totals.attempts, 1);
});

test('empty projection and deterministic optional date/window', () => {
  const result = Visuals.heatmap({}, { now: local(13, 3), weeks: 1 });
  assert.equal(result.days.length, 7); assert.equal(result.today, '2026-11-12');
  assert.equal(result.empty, true); assert.deepEqual(result.totals, { attempts: 0, words: 0, activeDays: 0 });
  assert.throws(() => Visuals.heatmap({}, { now: 'bad' })); assert.throws(() => Visuals.learningDay('bad'));
  assert.equal(Visuals.sourceGraph({}).empty, true);
});

test('cycle-day explicit forget is a real answer even with blank spelling; supplements also count', () => {
  const result = Visuals.heatmap({ events: [
    event('forget', 'one', local(12), { mode: 'spelling', typed: '', correct: false, grade: 1,
      scheduler: 'cycle-day-v3', explicitForget: true, supplemental: false }),
    event('supplement', 'one', local(12), { scheduler: 'cycle-day-v3', supplemental: true, explicitForget: false }),
    event('invalid-forget', 'one', local(12), { explicitForget: true })
  ] }, { now: local(13) });
  assert.equal(result.totals.attempts, 2); assert.equal(result.excluded.invalid, 1);
});

test('source graph uses exact source evidence only, retains isolates and own sense IDs', () => {
  const state = { entries: [word('alpha', [{ path: ' notes/A.md ', line: 2, originalLinks: ['[[notes/A.md#part]]'] }, { path: 'notes/A.md', line: 4 }]),
    word('alphabet', [{ path: 'notes/A.md', line: 9 }]), word('other', [{ path: 'notes/a.md' }]), word('isolate')] };
  const before = JSON.stringify(state), graph = Visuals.sourceGraph(state);
  assert.equal(graph.nodes.length, 6); assert.equal(graph.edges.length, 3);
  const source = graph.nodes.find(n => n.label === 'notes/A.md');
  assert.equal(graph.edges.filter(e => e.to === source.id).length, 2);
  const alpha = graph.nodes.find(n => n.entryId === 'alpha');
  assert.deepEqual(alpha.senses, state.entries[0].senses);
  assert.equal(graph.edges.find(e => e.from === alpha.id).evidence.length, 2);
  assert.equal(graph.edges.find(e => e.from === alpha.id).evidence[0].path, ' notes/A.md ');
  assert.equal(graph.nodes.filter(n => n.type === 'word').length, 4);
  assert.equal(graph.edges.some(e => e.from === graph.nodes.find(n => n.entryId === 'isolate').id), false);
  assert.equal(JSON.stringify(state), before);
});

test('free source text is not guessed as a path or semantic relation; safe raw labels and prototypes', () => {
  const payload = '<img src=x onerror=alert(1)>', graph = Visuals.sourceGraph({ entries: [word('__proto__', [payload, ' A\r\nB ']),
    word('constructor', [payload, 'A\nB', 'a\nB']), word('prototype', [{ path: payload }])] });
  const sources = graph.nodes.filter(n => n.type === 'source');
  assert.equal(sources.length, 4); assert.equal(graph.edges.length, 6);
  assert.equal(sources.filter(n => n.label === payload).length, 2);
  assert.equal(sources.find(n => n.label === 'A\nB').sourceKind, 'source-text');
  assert.equal(graph.edges.every(e => e.type === 'same-source'), true);
  assert.match(graph.note, /不表示同义/);
});

test('word/source caps and truncation are explicit and deterministic', () => {
  const state = { entries: Array.from({ length: 70 }, (_, i) => word('w' + String(i).padStart(2, '0'), [{ path: 'source/' + i + '.md' }])) };
  const graph = Visuals.sourceGraph(state, { maxWords: 500, maxSources: 500 });
  assert.equal(graph.nodes.filter(n => n.type === 'word').length, 60);
  assert.equal(graph.nodes.filter(n => n.type === 'source').length, 20);
  assert.equal(graph.truncated, true); assert.equal(graph.omittedWords, 10); assert.equal(graph.omittedSources, 40);
  assert.deepEqual(graph, Visuals.sourceGraph(state, { maxWords: 60, maxSources: 20 }));
  assert.equal(Visuals.sourceGraph(state, { maxWords: 2, maxSources: 1 }).nodes.length, 3);
});

test('browser UMD has no Node runtime requirement', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/learning-visuals.js'), 'utf8'), context);
  assert.equal(typeof context.WordWorkbenchLearningVisuals.heatmap, 'function');
  assert.equal(context.WordWorkbenchLearningVisuals.sourceGraph({ entries: [] }).empty, true);
});
