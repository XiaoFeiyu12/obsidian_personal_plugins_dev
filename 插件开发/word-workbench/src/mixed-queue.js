(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else globalThis.MixedQueue = factory(globalThis.DayScheduler);
})(function (Day) {
  'use strict';

  function shuffle(rows, rand) {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const value = rand();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('随机数必须在 [0, 1) 内');
      const j = Math.floor(value * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  // Random topological ordering, with backtracking rather than an unreliable
  // greedy shuffle/repair. At most 10 words / 20 cards, each with one predecessor.
  function arrange(cards, rand) {
    if (!cards.length) return [];
    const predecessors = cards.map(card => card.mode === 'spelling'
      ? cards.findIndex(other => other.id === card.id && other.mode === 'recognition') : -1);
    const bothCohorts = new Set(cards.map(card => card.cohort)).size === 2;
    const requiredSwitches = bothCohorts && cards.length >= 3 ? 2 : 0;
    const full = (1 << cards.length) - 1;
    let visits = 0;
    function solve(allowAdjacent) {
      const failed = new Set();
      function visit(mask, last, switches) {
        if (++visits > 5000) return null;
        if (mask === full) return switches >= requiredSwitches ? [] : null;
        const key = `${mask}:${last}:${switches}`;
        if (failed.has(key)) return null;
        let choices = shuffle(cards.map((_, i) => i).filter(i => !(mask & (1 << i))
          && (predecessors[i] < 0 || (mask & (1 << predecessors[i])))
          && (allowAdjacent || last < 0 || cards[i].id !== cards[last].id)), rand);
        // Prefer interleaving cohorts, while randomizing within each choice set.
        if (last >= 0) choices = choices.filter(i => cards[i].cohort !== cards[last].cohort)
          .concat(choices.filter(i => cards[i].cohort === cards[last].cohort));
        for (const i of choices) {
          const nextSwitches = Math.min(2, switches + (last >= 0 && cards[i].cohort !== cards[last].cohort ? 1 : 0));
          const tail = visit(mask | (1 << i), i, nextSwitches);
          if (tail !== null) return [cards[i], ...tail];
        }
        failed.add(key);
        return null;
      }
      return visit(0, -1, 0);
    }
    const result = solve(false);
    if (result) return result;
    // Bounded constructive fallback: first card of each word, then second cards.
    // Interleave word cohorts starting with the larger pool. This avoids a search
    // explosion even for adversarial RNG; only one distinct word must be adjacent.
    const words = [];
    for (const card of cards) {
      let word = words.find(row => row[0].id === card.id);
      if (!word) { word = []; words.push(word); }
      word.push(card);
    }
    const fresh = shuffle(words.filter(row => row[0].cohort === 'new'), rand);
    const review = shuffle(words.filter(row => row[0].cohort === 'review'), rand);
    const ordered = [];
    let next = fresh.length >= review.length ? fresh : review;
    while (fresh.length || review.length) {
      if (!next.length) next = next === fresh ? review : fresh;
      ordered.push(next.pop());
      next = next === fresh ? review : fresh;
    }
    let seconds = shuffle(ordered.filter(row => row.length === 2).map(row => row[1]), rand);
    if (seconds.length && seconds[0].id === ordered[ordered.length - 1][0].id && ordered.length > 1) {
      if (seconds.length > 1) [seconds[0], seconds[1]] = [seconds[1], seconds[0]];
      else ordered.unshift(ordered.pop());
    }
    return ordered.map(row => row[0]).concat(seconds);
  }

  /**
   * Pure snapshot queue: scope filters DIRECTIONS, not whole entries.
   * new = missing progress; due = existing, valid due learning day <= today's
   * learning day (local 04:00 boundary); mixed = both.
   * Cohort is fixed by any missing direction in the selected mode (even in due
   * scope). Future/invalid schedules are never brought forward. No state writes.
   */
  function queue(state, mode, scope = 'mixed', now = new Date(), rand = Math.random, groupSize = 5) {
    if (!['combined', 'recognition', 'spelling'].includes(mode)
      || !['mixed', 'new', 'due'].includes(scope)) throw new Error('学习队列类型无效');
    if (groupSize !== 5 && groupSize !== 10) throw new Error('每组词数只能为 5 或 10');
    const time = now instanceof Date ? now.getTime() : NaN;
    if (!Number.isFinite(time)) throw new Error('学习时间无效');
    if (typeof rand !== 'function') throw new Error('随机数生成器无效');
    const modes = mode === 'combined' ? ['recognition', 'spelling'] : [mode];
    const candidates = [];
    const seen = new Set();
    for (const entry of state.entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const progress = entry.progress || {};
      const cohort = modes.some(m => !progress[m]) ? 'new' : 'review';
      const directions = modes.filter(m => !progress[m] ? scope !== 'due'
        : scope !== 'new' && Number.isFinite(Date.parse(progress[m].dueAt)) && Day.isDue(progress[m], now));
      if (!directions.length) continue;
      const due = Math.min(...directions.filter(m => progress[m]).map(m => Date.parse(progress[m].dueAt)));
      candidates.push({ entry, directions, cohort, due });
    }
    const tie = (a, b) => String(a.entry.word || '').localeCompare(String(b.entry.word || ''))
      || String(a.entry.id).localeCompare(String(b.entry.id));
    const fresh = candidates.filter(c => c.cohort === 'new').sort((a, b) =>
      String(a.entry.firstSeen || '').localeCompare(String(b.entry.firstSeen || '')) || tie(a, b));
    const review = candidates.filter(c => c.cohort === 'review').sort((a, b) => a.due - b.due || tie(a, b));
    let selected;
    if (scope === 'mixed') {
      const newQuota = groupSize === 5 ? 3 : 5;
      const newCount = Math.min(fresh.length, newQuota);
      const reviewCount = Math.min(review.length, groupSize - newQuota);
      selected = fresh.slice(0, newCount).concat(review.slice(0, reviewCount));
      const remaining = groupSize - selected.length;
      selected = selected.concat(fresh.slice(newCount, newCount + remaining));
      selected = selected.concat(review.slice(reviewCount, reviewCount + groupSize - selected.length));
    } else {
      // Due-only prioritizes due dates irrespective of the frozen cohort label.
      selected = scope === 'due' ? candidates.sort((a, b) => a.due - b.due || tie(a, b)).slice(0, groupSize)
        : fresh.slice(0, groupSize);
    }
    const cards = selected.flatMap(c => c.directions.map(direction => ({ id: c.entry.id, mode: direction, cohort: c.cohort })));
    return arrange(cards, rand);
  }
  return { queue };
});
