'use strict';
// Synthetic browser-only checks. Never connect to Obsidian, AI, CLI, or live data.
module.exports = async function checkExpressionUI() {
  const UI = globalThis.WordWorkbenchUI, Core = globalThis.WordWorkbenchCore, checks = [];
  const assert = (ok, name) => { if (!ok) throw new Error(name); checks.push(name); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 15));
  const root = document.createElement('div'); document.body.appendChild(root);
  let state = Core.freshState(), failed = false, reviewCalls = 0, saveCalls = [], materialCalls = 0;
  const base = { kind: 'phrase', origin: '课堂积累', selection: 'candidate', basic: 'old way', usage: '仅用于正式语境',
    chinese: '课堂表达', english: 'classroom expression', topic: '', example: 'An example.', note: '', source: '课堂第三页' };
  for (let i = 0; i < 9; i++) state = Core.saveMaterial(state, 'translation', { ...base, chinese: '翻译表达' + i, english: 'translation phrase ' + i });
  state = Core.saveMaterial(state, 'writing', { ...base, chinese: '写作专用', english: 'writing only' });
  const ui = UI.mount(root, { preview: true, getState: () => state, canImport: () => false, canRefine: () => true,
    saveMaterial: async (module, draft) => { materialCalls++; state = Core.saveMaterial(state, module, draft); return state; },
    saveRefinement: async (module, draft) => {
      saveCalls.push(Core.clone(draft)); if (failed) throw new Error('模拟保存失败，草稿应保留');
      state = Core.saveRefinement(state, module, draft); return state;
    },
    reviewRefinement: async (id, revisionId, options) => {
      if (!options || options.consent !== true) throw new Error('缺少明确同意');
      reviewCalls++; const request = Core.refinementRequest(state, id, revisionId);
      const feedback = { summary: 'AI模拟反馈：非真实评语',
        mustFix: [{ original: 'old', reason: '时态需要核对', hint: '先判断时间', reference: 'SECRET REFERENCE' }],
        useMine: [{ expressionId: request.expressions[0].id, reason: '语境适合', hint: '试着调用课堂积累', reference: 'MY REFERENCE' }],
        newOptions: [{ chinese: '全新候选', english: 'new option', reason: '另一种可选说法', usage: '谨慎用于正式场景' }], revisionAdvice: '请自己改写，不直接抄参考' };
      state = Core.attachRefinementFeedback(state, id, revisionId, feedback); return state;
    }
  });
  const button = text => [...root.querySelectorAll('button')].find(node => node.textContent === text);
  const click = async text => { const node = button(text); if (!node) throw new Error('Missing button: ' + text); node.click(); await tick(); };
  const input = label => {
    const node = [...root.querySelectorAll('label')].find(node => node.firstElementChild?.textContent === label)?.querySelector('input,textarea,select');
    if (!node) throw new Error('Missing field: ' + label); return node;
  };
  const fill = (label, value) => { const node = input(label); node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); };
  const select = async (label, value) => { const node = input(label); node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); await tick(); };
  try {
    await click('翻译'); await click('新增翻译素材');
    fill('中文提示', '课堂新表达'); fill('英文表达', 'classroom new expression');
    fill('原说法（可选）', 'a simple way'); fill('使用限制 / 场景（可选）', '用于课程写作');
    await select('我的选择（不是掌握程度）', 'selected'); await select('来源类型', '课堂积累');
    await click('保存素材');
    assert(state.materials.some(item => item.chinese === '课堂新表达' && item.selection === 'selected' && item.basic === 'a simple way'), 'classroom expression fields are explicitly saved');
    await click('表达打磨');
    assert(root.querySelectorAll('.ww-modules button').length === 4, 'refinement remains inside translation/writing, not a fifth module');
    assert(![...root.querySelectorAll('.ww-expression-picker input')].some(node => node.checked), 'new draft has no default expression selection');
    assert(!root.querySelector('.ww-expression-picker').textContent.includes('写作专用'), 'expression picker excludes other module');
    fill('语境 / 题意（可选）', 'Translate the paragraph'); fill('我现在的表达', '  My original draft.\nSecond line.  '); fill('原稿来源（可选）', '手写练习第2页');
    fill('搜索本模块表达', '课堂新表达');
    let choices = [...root.querySelectorAll('.ww-expression-picker input')]; assert(choices.length === 1, 'expression picker supports search');
    choices[0].click();
    fill('搜索本模块表达', '');
    for (const node of [...root.querySelectorAll('.ww-expression-picker input')]) {
      if (root.querySelectorAll('.ww-expression-picker input:checked').length >= 8) break;
      const current = [...root.querySelectorAll('.ww-expression-picker input')].find(check => !check.checked && !check.disabled);
      if (current) current.click();
    }
    assert(root.querySelectorAll('.ww-expression-picker input:checked').length === 8 && [...root.querySelectorAll('.ww-expression-picker input:not(:checked)')].every(node => node.disabled), 'explicit selection is capped at eight');
    await click('保存原表达');
    const threadId = state.refinements[0].id;
    assert(state.refinements[0].originalText === '  My original draft.\nSecond line.  ' && !Object.hasOwn(saveCalls[0], 'text'), 'blank optional rewrite is omitted and original whitespace is retained');
    assert(![...root.querySelectorAll('textarea')].length && state.refinements[0].revisions.length === 1, 'saved original fields are read-only');
    assert(reviewCalls === 0 && button('获取本版AI提示').disabled && !root.querySelector('.ww-refinement-consent input').checked, 'saving never calls AI and consent starts unchecked');
    root.querySelector('.ww-refinement-consent input').click(); await click('获取本版AI提示');
    assert(reviewCalls === 1 && !root.querySelector('.ww-refinement-consent input').checked, 'explicit per-request consent is sent and revoked after use');
    assert(root.textContent.includes('必须改') && root.textContent.includes('调用我的积累') && root.textContent.includes('新的候选'), 'feedback uses all three categories');
    const reference = [...root.querySelectorAll('details')].find(node => node.querySelector('summary')?.textContent === '看参考');
    assert(reference && !reference.open && reference.textContent.includes('SECRET REFERENCE'), 'AI reference is folded by default, not substituted as user text');
    const beforeMaterials = state.materials.length;
    await click('收藏为候选素材');
    assert(state.materials.length === beforeMaterials && input('英文表达').value === 'new option' && input('来源类型').value === 'AI补充' && input('我的选择（不是掌握程度）').value === 'candidate', 'feedback candidate opens an explicit editable save, without adopting or auto-saving');
    await click('保存素材');
    assert(state.materials.length === beforeMaterials + 1 && materialCalls === 2, 'candidate is persisted only after explicit material save');
    await click('表达打磨'); await click('写下一版');
    fill('我的新表达', 'My own revised text.');
    failed = true; await click('保存新版本');
    assert(root.textContent.includes('模拟保存失败') && input('我的新表达').value === 'My own revised text.', 'save failure retains the entire draft');
    await click('写作'); await click('表达打磨');
    assert(!root.textContent.includes('My original draft.') && !root.querySelector('.ww-expression-picker').textContent.includes('课堂新表达'), 'writing refinement and expressions are isolated');
    await click('翻译');
    assert(input('我的新表达').value === 'My own revised text.', 'module switch preserves unfinished translation draft');
    await click('暂存返回素材库'); await click('表达打磨');
    assert(input('我的新表达').value === 'My own revised text.', 'cancel/back keeps a recoverable in-view draft');
    failed = false; await click('保存新版本');
    assert(state.refinements[0].revisions.length === 2 && state.refinements[0].revisions[0].text.includes('My original draft.') && state.refinements[0].revisions[1].text === 'My own revised text.', 'new version preserves original and records only user rewrite');
    assert(Object.keys(saveCalls[saveCalls.length - 1]).sort().join(',') === 'expressionIds,id,text,version', 'existing-record save excludes immutable original fields');
    const first = state.refinements[0].revisions[0];
    await select('历史版本', first.id);
    assert(root.textContent.includes('AI模拟反馈') && root.querySelector('.ww-refinement-saved').textContent.includes('My original draft.'), 'history selects the original user text and its own feedback');
    root.querySelector('.ww-refinement-consent input').click();
    await select('历史版本', state.refinements[0].revisions[1].id);
    assert(button('获取本版AI提示').disabled && !root.querySelector('.ww-refinement-consent input').checked, 'version changes revoke consent');
    for (const width of [320, 390, 1080]) {
      root.style.width = width + 'px'; ui.render(); await tick();
      assert(root.scrollWidth <= root.clientWidth + 1, 'no horizontal overflow at ' + width + 'px');
    }
    assert(state.refinements[0].id === threadId && reviewCalls === 1, 'history/rendering never creates AI calls or changes record identity');
    return { passed: checks.length, checks };
  } finally { ui.destroy(); root.remove(); }
};
