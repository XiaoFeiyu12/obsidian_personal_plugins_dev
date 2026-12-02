(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else globalThis.DueSession = factory(globalThis.DayScheduler);
})(function (Day) {
  'use strict';
  // Snapshot only: no scheduler, settings or state writes. Both directions use
  // the existing local 04:00 learning-day rule, not raw timestamp comparison.
  function queue(state, now = new Date(), rand = Math.random) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw Error('学习时间无效');
    if (typeof rand !== 'function') throw Error('随机数生成器无效');
    const words = [], seen = new Set();
    for (const entry of state.entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const cards = ['recognition', 'spelling'].filter(mode => {
        const progress = entry.progress?.[mode];
        if (!progress || !Number.isFinite(Date.parse(progress.dueAt))) return false;
        try { return Day.isDue(progress, now); } catch (_) { return false; }
      }).map(mode => ({ id: entry.id, mode, cohort: 'review' }));
      if (cards.length) words.push(cards);
    }
    for (let i = words.length - 1; i > 0; i--) {
      const value = rand();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error('随机数必须在 [0, 1) 内');
      const j = Math.floor(value * (i + 1));
      [words[i], words[j]] = [words[j], words[i]];
    }
    // Linear construction, without the small-group bitmask/search limit.
    // First pass separates words; second pass completes each due spelling.
    const second = words.filter(cards => cards.length === 2).map(cards => cards[1]);
    if (words.length > 1 && second.length && second[0].id === words[words.length - 1][0].id) {
      words.unshift(words.pop());
    }
    return words.map(cards => cards[0]).concat(second);
  }
  return { queue };
});
