'use strict';
// Browser fixture only: synthetic content, memory state; no host, storage or network.
module.exports = function secondaryFixture(options = {}) {
  globalThis.secondaryFixture?.destroy();
  const C = WordWorkbenchCore, root = document.createElement('main'); document.body.append(root);
  let state = C.freshState(); const control = { fail: false, practiceFail: !!options.practiceFail };
  const calls = { save: 0, ai: 0, open: 0, import: 0, clean: 0, model: 0, record: 0, grade: 0 };
  const long = '合成示例：讨论公共学习空间与公平机会，非真实课程材料。';
  const source = '合成路径/仅作展示/很长的目录名称/'.repeat(5) + 'synthetic-source.md';
  for (const module of ['translation', 'writing']) {
    for (const [kind, title, text] of [['phrase', '合成表达', 'equitable access to learning spaces'], ['sentence', '合成完整句', 'Students who have limited access to educational resources need more support.'], ['essay', '合成范文', 'Synthetic opening: public spaces can support learning.\n\nA second paragraph discusses equal access. ' + 'longword'.repeat(22)]]) {
      state = C.saveMaterial(state, module, { kind, chinese: title + ' · ' + long, english: text, origin: '个人整理', selection: 'candidate', topic: '合成话题', basic: 'simple original expression', usage: long, source, note: long, example: 'Synthetic example, not user work.' });
    }
    state = C.saveRefinement(state, module, { prompt: long, originalText: 'Synthetic original draft. This is not user work.', source, expressionIds: [] });
    const thread = C.refinementsFor(state, module)[0];
    state = C.attachRefinementFeedback(state, thread.id, thread.revisions[0].id, { summary: '预置合成反馈，非真实 AI 评语。', mustFix: [{ original: 'draft', reason: '合成示例原因', hint: '自己核对语境', reference: 'synthetic reference' }], useMine: [], newOptions: [{ chinese: '合成候选', english: 'a synthetic option', reason: '仅供排版展示', usage: '并非真实建议' }], revisionAdvice: '此处不评估掌握程度。' });
  }
  const beforeEvents = JSON.stringify(state.events);
  const save = fn => async (...args) => { calls.save++; if (control.fail) throw Error('合成保存失败：草稿保留，尚未保存。'); state = fn(state, ...args); return state; };
  const blocked = name => async () => { calls[name]++; throw Error('合成预览阻止操作：' + name + '；没有外发或文件操作。'); };
  const ui = WordWorkbenchUI.mount(root, {
    preview: true, getState: () => state, canImport: () => false, canRefine: () => true,
    saveMaterial: save(C.saveMaterial), rewriteMaterial: save(C.rewriteMaterial), saveRefinement: save(C.saveRefinement),
    addTopic: save(C.addTopic), renameTopic: save(C.renameTopic),
    suggestRewrite: blocked('ai'), reviewRefinement: blocked('ai'), record: blocked('record'),
    canGrade: () => !options.mobile,
    practiceInbox: async () => { if (control.practiceFail) throw Error('合成加载失败：没有访问真实文件。'); return { root: source, files: options.empty ? [] : ['合成手写材料-不是实际照片.jpg', 'Synthetic-' + 'long-path-'.repeat(12) + '.png'] }; },
    practiceNotes: async () => options.empty ? [] : [{ name: '合成批改笔记 · 非用户作答', path: source }],
    practiceModelChoices: async () => [{ value: '', label: '合成默认（不执行批改）' }],
    practiceConfig: () => ({ keepImages: true, model: '' }),
    gradePractice: blocked('grade'), importPractice: blocked('import'), cleanPracticeImages: blocked('clean'), setPracticeModel: blocked('model'), openPath: blocked('open'), readPracticeDraft: blocked('open'),
    ...(options.syncIssue || options.pendingWrite ? { syncInfo: () => ({ mode: 'journal', records: 0, issue: options.syncIssue ? '合成同步警告：请核对本机记录' : '', pendingWrite: !!options.pendingWrite, conflicts: [] }), refreshSync: async () => {} } : {})
  });
  globalThis.secondaryFixture = { root, ui, control, calls, state: () => state, eventsUnchanged: () => beforeEvents === JSON.stringify(state.events), destroy() { ui.destroy(); root.remove(); } };
  return { syntheticOnly: true, memoryOnly: true };
};
