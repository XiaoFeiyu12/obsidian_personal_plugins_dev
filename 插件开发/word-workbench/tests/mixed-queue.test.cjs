const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { queue } = require('../src/mixed-queue.js');
const Day = require('../src/day-scheduler.js');

const now = new Date('2026-11-11T12:00:00Z');
const due = { dueAt: '2026-11-10T12:00:00Z' };
const future = { dueAt: '2026-11-12T12:00:00Z' };
function word(id, recognition, spelling, firstSeen = id) {
  return { id, word: id, firstSeen, progress: { recognition, spelling } };
}
function rng(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function state(entries) { return { entries, settings: { dailyNewLimit: 1 } }; }
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function verify(cards, entries, mode, scope, size) {
  const byId = new Map(entries.map(entry => [entry.id, entry]));
  const modes = mode === 'combined' ? ['recognition', 'spelling'] : [mode];
  assert.ok(new Set(cards.map(card => card.id)).size <= size);
  assert.equal(new Set(cards.map(card => `${card.id}:${card.mode}`)).size, cards.length);
  for (const card of cards) {
    assert.deepEqual(Object.keys(card).sort(), ['cohort', 'id', 'mode']);
    const entry = byId.get(card.id);
    assert.ok(entry);
    assert.ok(modes.includes(card.mode));
    const progress = entry.progress || {};
    assert.equal(card.cohort, modes.some(m => !progress[m]) ? 'new' : 'review');
    if (!progress[card.mode]) assert.notEqual(scope, 'due');
    else {
      assert.notEqual(scope, 'new');
      assert.ok(Day.isDue(progress[card.mode], now));
    }
  }
  for (const id of new Set(cards.map(card => card.id))) {
    const entry = byId.get(id);
    const expected = modes.filter(m => !(entry.progress || {})[m] ? scope !== 'due'
      : scope !== 'new' && Number.isFinite(Date.parse(entry.progress[m].dueAt)) && Day.isDue(entry.progress[m], now));
    assert.deepEqual(cards.filter(c => c.id === id).map(c => c.mode).sort(), expected.slice().sort());
    const recognition = cards.findIndex(c => c.id === id && c.mode === 'recognition');
    const spelling = cards.findIndex(c => c.id === id && c.mode === 'spelling');
    if (recognition >= 0 && spelling >= 0) assert.ok(recognition < spelling);
  }
  if (new Set(cards.map(card => card.id)).size >= 2) {
    for (let i = 1; i < cards.length; i++) assert.notEqual(cards[i].id, cards[i - 1].id);
  }
  if (new Set(cards.map(card => card.cohort)).size === 2 && cards.length >= 3) {
    const switches = cards.slice(1).filter((card, i) => card.cohort !== cards[i].cohort).length;
    assert.ok(switches >= 2, 'must not put entire cohorts in consecutive blocks');
  }
}

test('UMD works as browser global as well as CommonJS', () => {
  const context = { DayScheduler: Day };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../src/mixed-queue.js'), 'utf8'), context);
  assert.equal(typeof context.MixedQueue.queue, 'function');
});
test('rejects unsupported inputs, rather than silently changing group size', () => {
  for (const size of [0, 1, 4, 6, 20, '5', null, NaN]) assert.throws(() => queue(state([]), 'combined', 'mixed', now, rng(1), size));
  assert.throws(() => queue(state([]), 'bad'));
  assert.throws(() => queue(state([]), 'combined', 'bad'));
  assert.throws(() => queue(state([]), 'combined', 'mixed', new Date(NaN)));
  assert.throws(() => queue(state([]), 'combined', 'mixed', now, null));
  assert.throws(() => queue(state([word('a'), word('b')]), 'combined', 'mixed', now, () => 1));
});
test('empty / one word / absent progress and default scope', () => {
  assert.deepEqual(queue(state([]), 'combined'), []);
  const entries = [{ id: 'a', word: 'a' }];
  const cards = queue(state(entries), 'combined', undefined, now, rng(1));
  assert.deepEqual(cards, [{ id: 'a', mode: 'recognition', cohort: 'new' }, { id: 'a', mode: 'spelling', cohort: 'new' }]);
  verify(cards, entries, 'combined', 'mixed', 5);
});
test('direction-level scopes never pull future directions forward; cohort frozen by selected mode', () => {
  const entries = [word('a', undefined, due), word('b', future, undefined), word('c', future, future),
    word('d', due, future), word('e', { dueAt: 'invalid' }, undefined)];
  for (const scope of ['mixed', 'new', 'due']) for (const mode of ['combined', 'recognition', 'spelling']) {
    verify(queue(state(entries), mode, scope, now, rng(2), 10), entries, mode, scope, 10);
  }
  assert.deepEqual(queue(state([entries[0]]), 'combined', 'due', now), [{ id: 'a', mode: 'spelling', cohort: 'new' }]);
  assert.deepEqual(queue(state([entries[0]]), 'spelling', 'due', now), [{ id: 'a', mode: 'spelling', cohort: 'review' }]);
});
test('5/10 quotas count distinct words, select oldest first, and refill shortages', () => {
  const fresh = Array.from({ length: 12 }, (_, i) => word(`n${i}`, undefined, undefined, String(i).padStart(2, '0')));
  const old = Array.from({ length: 12 }, (_, i) => word(`r${i}`, { dueAt: `2026-10-${String(i + 1).padStart(2, '0')}T00:00:00Z` }, due));
  for (const size of [5, 10]) {
    const cards = queue(state([...fresh].reverse().concat([...old].reverse())), 'combined', 'mixed', now, rng(3), size);
    const ids = new Set(cards.map(c => c.id));
    const nq = size === 5 ? 3 : 5;
    assert.deepEqual([...ids].sort(), fresh.slice(0, nq).concat(old.slice(0, size - nq)).map(e => e.id).sort());
    assert.equal(cards.length, size * 2);
    for (const entries of [fresh, old, fresh.slice(0, 1).concat(old), fresh.concat(old.slice(0, 1))]) {
      const group = queue(state(entries), 'combined', 'mixed', now, rng(3), size);
      assert.equal(new Set(group.map(c => c.id)).size, size);
      verify(group, entries, 'combined', 'mixed', size);
    }
  }
});
test('earliest due direction wins review ranking; new ranking uses firstSeen, due-only uses due', () => {
  const entries = [word('later', { dueAt: '2026-11-09T00:00:00Z' }, due), word('earliest', due, { dueAt: '2026-01-01T00:00:00Z' }),
    ...Array.from({ length: 5 }, (_, i) => word(`n${i}`, undefined, due, `2025-01-0${i + 1}`))];
  const cards = queue(state(entries), 'combined', 'mixed', now, rng(4));
  assert.ok(cards.some(c => c.id === 'earliest'));
  const dueCards = queue(state(entries), 'combined', 'due', now, rng(4));
  assert.ok(dueCards.some(c => c.id === 'earliest'));
  assert.equal(new Set(dueCards.map(c => c.id)).size, 5);
});
test('pure snapshots, fresh output, reproducible random seeds, and randomized ordering', () => {
  const entries = Array.from({ length: 10 }, (_, i) => word(`w${i}`, i % 2 ? due : undefined, i % 2 ? due : undefined));
  const input = freeze(state(entries));
  const before = JSON.stringify(input);
  const first = queue(input, 'combined', 'mixed', now, rng(10), 10);
  assert.deepEqual(first, queue(input, 'combined', 'mixed', now, rng(10), 10));
  assert.notDeepEqual(first, queue(input, 'combined', 'mixed', now, rng(11), 10));
  first[0].id = 'mutated';
  assert.equal(JSON.stringify(input), before);
  assert.ok(!queue(input, 'combined', 'mixed', now, rng(10), 10).some(c => c.id === 'mutated'));
});
test('1000 seeds across all modes/scopes/sizes: completeness, separation, precedence, purity', () => {
  const entries = Array.from({ length: 22 }, (_, i) => word(`w${i}`, [undefined, due, future][i % 3],
    [undefined, due, future][Math.floor(i / 3) % 3], String(22 - i).padStart(2, '0')));
  const input = freeze(state(entries));
  for (let seed = 0; seed < 1000; seed++) {
    for (const size of [5, 10]) for (const mode of ['combined', 'recognition', 'spelling']) for (const scope of ['mixed', 'new', 'due']) {
      verify(queue(input, mode, scope, now, rng(seed), size), entries, mode, scope, size);
    }
  }
});
test('2..10 wholly dual words never adjacent, including constant/adversarial RNG', () => {
  for (let count = 2; count <= 10; count++) {
    const entries = Array.from({ length: count }, (_, i) => word(`w${i}`, i % 2 ? due : undefined, i % 2 ? due : undefined));
    for (const rand of [() => 0, () => 0.999999999, rng(count)]) {
      verify(queue(state(entries), 'combined', 'mixed', now, rand, 10), entries, 'combined', 'mixed', 10);
    }
  }
});
test('exhaustive 1..5 word direction/cohort shapes with extreme RNGs', () => {
  const types = [[undefined, future], [future, undefined], [undefined, undefined],
    [due, future], [future, due], [due, due]];
  for (let count = 1; count <= 5; count++) {
    for (let pattern = 0; pattern < 6 ** count; pattern++) {
      let code = pattern;
      const entries = Array.from({ length: count }, (_, i) => {
        const [recognition, spelling] = types[code % 6];
        code = Math.floor(code / 6);
        return word(`w${i}`, recognition, spelling);
      });
      for (const value of [0, 0.999999999]) {
        verify(queue(state(entries), 'combined', 'mixed', now, () => value), entries, 'combined', 'mixed', 5);
      }
    }
  }
});
test('legacy dueAt later in this learning day is included without rewriting its timestamp', () => {
  const morning = new Date(2026, 10, 11, 4, 0, 0);
  const later = new Date(2026, 10, 11, 23, 59, 0).toISOString();
  const entries = [word('legacy', { dueAt: later, scheduler: 'cycle-v2' }, future)];
  const before = JSON.stringify(entries);
  const cards = queue(state(entries), 'recognition', 'due', morning, rng(2));
  assert.deepEqual(cards, [{ id: 'legacy', mode: 'recognition', cohort: 'review' }]);
  assert.equal(JSON.stringify(entries), before);
  assert.deepEqual(queue(state(entries), 'recognition', 'due', new Date(2026, 10, 11, 3, 59, 59), rng(2)), []);
});
