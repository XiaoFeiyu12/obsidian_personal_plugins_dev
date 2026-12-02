'use strict';
module.exports = async function checkInlineRewrite() {
  const C = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI, checks = [];
  const assert = (ok, name) => { if (!ok) throw new Error(name); checks.push(name); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 15));
  let state = C.freshState(), fail = false, calls = 0;
  const body = 'An important idea is important.';
  state = C.saveMaterial(state, 'translation', { kind: 'sentence', origin: '个人整理', chinese: '原句', english: body, source: 'source.md', topic: '', example: '', note: '' });
  state = C.saveMaterial(state, 'translation', { kind: 'sentence', origin: '个人整理', chinese: '从句压缩', english: 'Students who have limited access to educational resources need more support.', source: 'lesson.md', topic: '', example: '', note: '' });
  const clauseId = state.materials[1].id, firstId = state.materials[0].id;
  const root = document.createElement('div'); document.body.appendChild(root);
  const ui = UI.mount(root, { preview: true, getState: () => state, canImport: () => false, canRefine: () => true,
    rewriteMaterial: async (module, draft) => { if (fail) throw new Error('模拟存储失败'); state = C.rewriteMaterial(state, module, draft); return state; },
    saveMaterial: async (module, draft) => { state = C.saveMaterial(state, module, draft); return state; },
    suggestRewrite: async (module, draft, options) => {
      assert(options.consent === true, 'AI request requires explicit consent'); calls++;
      const request = C.rewriteRequest(state, module, draft, 'rev-rewrite-ui-test');
      return { summary: '模拟局部提示', mustFix: [{ original: request.focus.text, reason: '模拟条件', hint: '自己先改', reference: 'with limited access to educational resources' }],
        useMine: [], newOptions: [{ chinese: '候选中文', english: 'candidate', reason: '另一种说法', usage: '仅在对应语境下使用' }], revisionAdvice: '核对原意' };
    }
  });
  const card = title => [...root.querySelectorAll('.ww-material-card')].find(n => n.querySelector('h3')?.textContent === title);
  const button = (text, scope = root) => [...scope.querySelectorAll('button')].find(n => n.textContent === text);
  const click = async (text, scope = root) => { const n = button(text, scope); if (!n) throw new Error('Missing button: ' + text); n.click(); await tick(); };
  const input = label => [...root.querySelectorAll('label')].find(n => n.firstElementChild?.textContent === label)?.querySelector('textarea,input,select');
  const fill = (label, value) => { const n = input(label); if (!n) throw new Error('Missing field: ' + label); n.value = value; n.dispatchEvent(new Event('input', { bubbles: true })); };
  const select = (start, end) => { const n = input('原文（拖选要改的片段）'); n.setSelectionRange(start, end); n.dispatchEvent(new Event('select', { bubbles: true })); };
  try {
    await click('翻译'); await click('就地打磨', card('原句'));
    assert(button('确认替换这一处').disabled, 'inline editing starts without selecting or changing anything');
    select(body.lastIndexOf('important'), body.lastIndexOf('important') + 9); fill('替换成', 'essential');
    assert(root.querySelector('.ww-rewrite-after').textContent.includes('An important idea is essential.'), 'preview changes only selected second occurrence');
    assert(state.materials.find(x => x.id === firstId).english === body, 'preview never saves');
    select(body.lastIndexOf('important'), body.lastIndexOf('important') + 9);
    assert(input('替换成').value === 'essential', 'copying or reselecting the same region does not wipe the rewrite');
    fail = true; await click('确认替换这一处');
    assert(root.textContent.includes('模拟存储失败') && input('替换成').value === 'essential' && state.materials[0].english === body, 'storage failure keeps original and rewrite input');
    fail = false; await click('确认替换这一处');
    const rewritten = state.materials.find(x => x.id === firstId);
    assert(rewritten.english === 'An important idea is essential.' && rewritten.rewrites[0].before === body && rewritten.source === 'source.md', 'confirm updates same material with original and source preserved');
    assert(state.materials.length === 2 && !state.refinements, 'direct rewrite does not require a separate essay record or automatically collect another item');
    await click('就地打磨', card('从句压缩'));
    const clause = 'who have limited access to educational resources', full = state.materials.find(x => x.id === clauseId).english;
    select(full.indexOf(clause), full.indexOf(clause) + clause.length);
    const ai = root.querySelector('.ww-rewrite-ai'); ai.open = true;
    assert(button('只给这个片段提示').disabled && calls === 0, 'AI suggestions do not start automatically');
    ai.querySelector('input[type=checkbox]').click(); await click('只给这个片段提示');
    assert(calls === 1 && root.textContent.includes('仅在对应语境下使用'), 'suggestions show usage conditions as well as a reference');
    assert(input('替换成').value === clause, 'AI result never automatically replaces selected text');
    const oldReferenceButton = button('带到替换框再修改');
    select(0, 8);
    assert(!root.querySelector('.ww-rewrite-feedback').textContent.trim(), 'changing selection removes stale displayed advice');
    oldReferenceButton.click(); await tick();
    assert(input('替换成').value === 'Students', 'detached stale suggestion cannot enter a different selection');
    select(full.indexOf(clause), full.indexOf(clause) + clause.length);
    fill('替换成', 'with limited access to educational resources'); fill('修改理由', '把状态性定语从句压成with短语');
    await click('确认替换这一处');
    assert(state.materials.find(x => x.id === clauseId).english === 'Students with limited access to educational resources need more support.', 'relative-clause span can become a prepositional noun phrase in the original sentence');
    const history = card('从句压缩').querySelector('.ww-rewrite-history'); history.open = true;
    const count = state.materials.length; await click('把这次改法收进表达库', history);
    assert(state.materials.length === count && input('英文表达').value === 'with limited access to educational resources', 'reusable pattern requires explicit editable collection');
    assert(input('原说法（可选）').value === clause && input('来源').value === 'lesson.md', 'collection connects old/new span and original source');
    fill('中文提示', '状态性从句压缩为介词短语'); await click('保存素材');
    assert(state.materials.length === count + 1 && state.materials.at(-1).selection === 'candidate', 'explicit collection saves a candidate, not mastery');
    // Collected or classroom mappings must be usable back on an older sentence without AI.
    state = C.saveMaterial(state, 'translation', { kind: 'word', origin: '课堂积累', chinese: '关键的', english: 'crucial',
      basic: 'important', usage: '强调关键作用时考虑，不是所有重要都适用', selection: 'selected', source: 'classroom', topic: '', example: '', note: '' });
    await click('就地打磨', card('原句'));
    select(3, 12);
    assert(root.querySelector('.ww-rewrite-local').textContent.includes('important → crucial') && calls === 1, 'selecting an old word finds a personal replacement locally without an AI call');
    await click('试用这条积累');
    assert(input('替换成').value === 'crucial' && state.materials.find(x => x.id === firstId).english === 'An important idea is essential.', 'trying a newly learned word only previews and never auto-saves');
    const oldLocalButton = button('试用这条积累');
    select(0, 2); oldLocalButton.click(); await tick();
    assert(input('替换成').value === 'An', 'detached local candidate cannot replace a different selection');
    await click('不改了');
    // Legacy imported CRLF body: DOM offsets must map back to original source offsets.
    const item = state.materials.find(x => x.id === firstId); item.english = 'First line.\r\nSecond target.';
    await click('就地打磨', card('原句'));
    const shown = input('原文（拖选要改的片段）').value;
    select(shown.indexOf('target'), shown.indexOf('target') + 6); fill('替换成', 'choice'); await click('确认替换这一处');
    assert(state.materials.find(x => x.id === firstId).english === 'First line.\r\nSecond choice.', 'legacy CRLF display offsets preserve original line endings and target exact source characters');
    const longItem = state.materials.find(x => x.id === firstId); longItem.english = 'A '.repeat(1600) + 'statement.';
    await click('就地打磨', card('原句')); await click('整条替换'); fill('替换成', 'A concise statement.'); await click('确认替换这一处');
    const longHistory = card('原句').querySelector('.ww-rewrite-history'); longHistory.open = true;
    await click('把这次改法收进表达库', longHistory);
    assert(root.textContent.includes('原说法最多保留3000字') && input('原说法（可选）').value.length === 3000, 'long-span collection explicitly warns about truncated mapping while full history survives');
    assert(state.materials.find(x => x.id === firstId).rewrites.at(-1).selected === longItem.english, 'full long source span remains in rewrite history');
    await click('取消编辑');
    assert(state.events.length === 0 && calls === 1, 'manual rewrite and collection never write vocabulary events or trigger extra AI');
    return { passed: checks.length, checks };
  } finally { ui.destroy(); root.remove(); }
};
