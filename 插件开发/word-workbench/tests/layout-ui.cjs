'use strict';
// Browser-side synthetic fixture only. Driver uses real locator/keyboard input.
module.exports = function layoutFixture(options = {}) {
  globalThis.layoutFixture?.cleanup();
  const Core = globalThis.WordWorkbenchCore;
  let state = Core.freshState();
  const words = ['harbor', 'adapt', 'reliable', 'resolve', 'evidence', 'clarify'];
  const partsOfSpeech = ['n.', 'v.', 'adj.', 'v.', 'n.', 'v.'];
  const meanings = ['港湾；避风港', '适应；调整', '可靠的；可信赖的', '解决；下定决心', '证据；根据', '澄清；阐明'];
  words.slice(0, options.count || 6).forEach((word, i) => {
    state = Core.addWord(state, word, { pos: partsOfSpeech[i], meaning: meanings[i] }, '');
  });
  for (const entry of state.entries.slice(0, 3)) for (const mode of ['recognition', 'spelling']) {
    entry.progress[mode] = { ...Core.schedule(null, 3, '2001-01-01T00:00:00.000Z'), reviews: 1, correct: 1, lapses: 0 };
  }
  const root = document.createElement('main'); document.body.appendChild(root);
  const control = { fail: false, syncIssue: options.syncIssue || '', pendingWrite: !!options.pendingWrite }, attempts = [];
  const ui = globalThis.WordWorkbenchUI.mount(root, {
    preview: true, getState: () => state, canImport: () => false, sourceExists: () => false,
    phonetic: async () => '', refreshSync: async () => {},
    syncInfo: () => ({ mode: 'journal', issue: control.syncIssue, records: 4, pendingWrite: control.pendingWrite, conflicts: [], rollbackWarning: false }),
    acceptTyped: async (id, mode, typed, eventId) => { state = Core.acceptTypedAsCorrect(state, { id, mode, typed, eventId }); },
    record: async event => { attempts.push({ ...event }); if (control.fail) throw Error('模拟保存失败：进度尚未保存，请重试'); state = Core.review(state, event); }
  });
  globalThis.layoutFixture = {
    root, control, attempts,
    answer() { const clue = root.querySelector('.ww-prompt')?.textContent; return state.entries.find(e => Core.clue(e) === clue)?.word; },
    eventCount() { return state.events.length; },
    cleanup() { ui.destroy(); root.remove(); delete globalThis.layoutFixture; }
  };
  return { syntheticOnly: true, count: state.entries.length };
};
