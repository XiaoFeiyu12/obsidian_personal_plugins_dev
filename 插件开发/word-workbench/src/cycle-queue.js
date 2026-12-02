(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.CycleQueue = factory();
})(function () {
  'use strict';
  function shuffle(rows, rand) {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
    return result;
  }
  function queue(state, mode, scope, now = new Date(), rand = Math.random) {
    if (!['combined', 'spelling', 'recognition'].includes(mode) || !['new', 'due'].includes(scope)) throw new Error('学习队列类型无效');
    const time = now.getTime(); if (!Number.isFinite(time)) throw new Error('学习时间无效');
    const modes = mode === 'combined' ? ['recognition', 'spelling'] : [mode];
    if (scope === 'new') {
      const words = state.entries.filter(entry => modes.some(m => !entry.progress[m]))
        .sort((a, b) => String(a.firstSeen || '').localeCompare(String(b.firstSeen || '')) || a.word.localeCompare(b.word)).slice(0, 5);
      // Five distinct entries, not five cards. Mixed learning can contain up to ten cards.
      return shuffle(words, rand).flatMap(entry => modes.filter(m => !entry.progress[m]).map(m => ({ id: entry.id, mode: m })));
    }
    const cards = state.entries.flatMap(entry => modes.filter(m => entry.progress[m] && Date.parse(entry.progress[m].dueAt) <= time)
      .map(m => ({ id: entry.id, mode: m, due: entry.progress[m].dueAt })))
      .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id) || a.mode.localeCompare(b.mode));
    const limit = Number.isSafeInteger(state.settings?.dailyNewLimit) && state.settings.dailyNewLimit >= 0 ? state.settings.dailyNewLimit : 20;
    return shuffle(limit ? cards.slice(0, limit) : cards, rand).map(({ id, mode }) => ({ id, mode }));
  }
  return { queue };
});
