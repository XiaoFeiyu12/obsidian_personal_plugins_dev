'use strict';
// Browser-only synthetic checks: no Obsidian, live files, network or real AI.
module.exports = async function checkRecitationUI() {
  const C = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI, checks = [];
  const assert = (ok, name) => { if (!ok) throw new Error(name); checks.push(name); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 15));
  const roots = [], uis = [], calls = { save: 0, ai: 0, other: 0 };
  const texts = {
    sentence: 'Dr. Green lives in the U.S.; e.g., he reads at 8.30. Does he? Yes!',
    paragraph: 'First explicit line. Two sentences stay together.\n\nSecond explicit line; e.g., no punctuation split.',
    essay: '  Essay opening: Ａ title.\r\n\r\nSecond paragraph. Still here.\nFinal paragraph — ' + 'longword'.repeat(32) + '  '
  };
  let state = C.freshState();
  for (const kind of ['sentence', 'paragraph', 'essay']) state = C.saveMaterial(state, 'translation', {
    kind, origin: '课堂积累', selection: 'candidate', chinese: '测试 ' + kind,
    english: texts[kind], topic: '', example: '', note: '', source: 'Fixture source\nChapter 2 / p. 7'
  });
  // Test the persisted body; core's established save contract trims outer whitespace and normalizes CRLF.
  for (const item of state.materials) texts[item.kind] = item.english;
  const before = JSON.stringify(state);
  function mount() {
    const root = document.createElement('div'); document.body.appendChild(root); roots.push(root);
    const unexpected = async () => { calls.other++; throw new Error('Unexpected host mutation'); };
    const ui = UI.mount(root, { preview: true, getState: () => state, canImport: () => false, canRefine: () => false,
      saveMaterial: async (module, draft) => { calls.save++; state = C.saveMaterial(state, module, draft); return state; },
      saveRefinement: unexpected, renameTopic: unexpected, record: unexpected, addWord: unexpected,
      reviewRefinement: async () => { calls.ai++; throw new Error('AI must never run'); } });
    uis.push(ui); return { root, ui };
  }
  const first = mount(); let root = first.root;
  const findButton = (text, scope = root) => [...scope.querySelectorAll('button')].find(n => n.textContent === text);
  const click = async (text, scope = root) => { const n = findButton(text, scope); if (!n) throw new Error('Missing button: ' + text); n.click(); await tick(); };
  const field = label => {
    const n = [...root.querySelectorAll('label')].find(n => n.firstElementChild?.textContent === label)?.querySelector('input,textarea,select');
    if (!n) throw new Error('Missing field: ' + label); return n;
  };
  const fill = (label, value) => { const n = field(label); n.value = value; n.dispatchEvent(new Event('input', { bubbles: true })); };
  const select = async (label, value) => { const n = field(label); n.value = value; n.dispatchEvent(new Event('change', { bubbles: true })); await tick(); };
  const card = kind => [...root.querySelectorAll('.ww-material-card')].find(n => n.querySelector('h3')?.textContent === '测试 ' + kind);
  const original = () => root.querySelector('.ww-recitation-text')?.textContent;
  const enter = async kind => { await click('素材库'); await click('背 / 默这一条', card(kind)); };
  try {
    await click('翻译'); await enter('sentence');
    assert(!original() && !root.textContent.includes(texts.sentence), 'recitation initially masks sentence text');
    await click('看原文'); assert(original() === texts.sentence && field('我的默写（可留空）').value === '', 'oral recitation works without typing');
    await click('遮住原文'); assert(!original(), 'hide removes original from rendered DOM');
    await select('背默范围', 'parts');
    assert(field('当前段落').options.length === 1, 'abbreviations, decimal and punctuation never split a sentence');
    await click('看原文'); assert(original() === texts.sentence, 'single sentence segment retains complete text');
    for (const kind of ['paragraph', 'essay']) {
      await enter(kind); assert(!original(), kind + ' starts masked');
      fill('我的默写（可留空）', kind + ' whole temporary');
      await select('背默范围', 'parts');
      const parts = texts[kind].split(/\r?\n/).filter(line => line.trim());
      assert(field('当前段落').options.length === parts.length, kind + ' splits only at nonempty author lines');
      assert(field('我的默写（可留空）').value === '' && !original(), kind + ' part has independent blank/masked scope');
      fill('我的默写（可留空）', kind + ' first temporary');
      await click('看原文'); assert(original() === parts[0], kind + ' first part retains exact spacing');
      await click('下一段'); assert(!original() && field('我的默写（可留空）').value === '', kind + ' next part starts independent');
      fill('我的默写（可留空）', kind + ' second temporary');
      await click('看原文'); assert(original() === parts[1], kind + ' second part is explicit line');
      await click('上一段'); assert(field('我的默写（可留空）').value === kind + ' first temporary' && original() === parts[0], kind + ' part navigation preserves input and visibility');
      await select('当前段落', '1'); assert(field('我的默写（可留空）').value === kind + ' second temporary', kind + ' segment selector restores input');
      await select('背默范围', 'whole'); assert(field('我的默写（可留空）').value === kind + ' whole temporary' && !original(), kind + ' whole input remains independent');
      await click('看原文'); assert(original() === texts[kind], kind + ' whole body preserves author text');
    }
    for (const width of [320, 390, 1280]) {
      root.style.width = width + 'px'; first.ui.render(); await tick();
      assert(root.scrollWidth <= root.clientWidth + 1, 'whole essay no horizontal overflow at ' + width);
      await select('背默范围', 'parts'); if (!original()) await click('看原文');
      assert(root.scrollWidth <= root.clientWidth + 1, 'part view no horizontal overflow at ' + width);
      await select('背默范围', 'whole');
    }
    await click('返回素材库'); await click('继续本轮');
    assert(field('我的默写（可留空）').value === 'essay whole temporary', 'exit and continue preserves temporary writing');
    await click('返回素材库'); await click('背 / 默（3）');
    const firstPrompt = root.querySelector('.ww-prompt').textContent;
    fill('我的默写（可留空）', 'queue first'); await click('下一条');
    const secondPrompt = root.querySelector('.ww-prompt').textContent;
    fill('我的默写（可留空）', 'queue second'); await click('上一条');
    assert(root.querySelector('.ww-prompt').textContent === firstPrompt && field('我的默写（可留空）').value === 'queue first', 'previous item restores its own temporary input');
    await click('下一条'); assert(root.querySelector('.ww-prompt').textContent === secondPrompt && field('我的默写（可留空）').value === 'queue second', 'next item restores its own temporary input');
    assert(JSON.stringify(state) === before && !calls.save && !calls.ai && !calls.other, 'all recitation actions leave materials, source, events and revision unchanged with no host writes or AI');
    await enter('essay'); if (!original()) await click('看原文');
    assert(field('想摘的词句').value === '', 'manual extraction never prefills entire essay');
    await click('带到新增素材草稿');
    assert(root.textContent.includes('请先填写想摘的词句') && calls.save === 0, 'blank extraction is rejected without saving');
    fill('想摘的词句', 'Second paragraph.'); await select('摘录类型', 'sentence'); await click('带到新增素材草稿');
    assert(field('英文表达').value === 'Second paragraph.' && field('来源').value === 'Fixture source\nChapter 2 / p. 7' && field('我的选择（不是掌握程度）').value === 'candidate', 'manual extract becomes editable candidate with inherited source');
    assert(JSON.stringify(state) === before && calls.save === 0, 'opening extraction draft does not persist or rewrite essay');
    fill('中文提示', '已有摘录草稿'); await click('素材库'); await click('继续本轮');
    fill('想摘的词句', 'replacement must not overwrite'); await click('带到新增素材草稿');
    assert(root.textContent.includes('已有素材草稿') && calls.save === 0, 'existing material draft blocks overwrite');
    await click('继续编辑草稿');
    assert(field('英文表达').value === 'Second paragraph.' && field('中文提示').value === '已有摘录草稿', 'blocked extraction preserves existing draft verbatim');
    await click('保存素材');
    assert(calls.save === 1 && state.materials.length === 4 && state.materials[3].source === 'Fixture source\nChapter 2 / p. 7', 'only explicit material save persists one sourced candidate');
    assert(JSON.stringify(state.materials.slice(0, 3)) === JSON.stringify(JSON.parse(before).materials) && JSON.stringify(state.events) === JSON.stringify(JSON.parse(before).events), 'explicit extraction leaves originals and vocabulary events intact');
    const second = mount(); root = second.root; await click('翻译'); await enter('essay');
    assert(field('我的默写（可留空）').value === '' && !original(), 'new mount clears temporary writing and masks text');
    fill('我的默写（可留空）', 'temporary before external change'); await click('看原文');
    const essay = state.materials.find(item => item.kind === 'essay');
    state = C.saveMaterial(state, 'translation', { ...essay, english: 'External new body.\nNew second line.', source: 'New external source' });
    const externalState = JSON.stringify(state); second.ui.render(); await tick();
    assert(original() === texts.essay && field('我的默写（可留空）').value === 'temporary before external change' && root.textContent.includes('在别处已修改'), 'external edits retain original snapshot and temporary writing with warning');
    assert(root.querySelector('.ww-recitation-original').textContent.includes('Fixture source'), 'external edits do not silently replace snapshot source');
    const previousConfirm = window.confirm;
    try {
      window.confirm = () => false; await click('重新载入本条原文');
      assert(original() === texts.essay && field('我的默写（可留空）').value === 'temporary before external change', 'canceling snapshot reload preserves temporary writing');
      window.confirm = () => true; await click('重新载入本条原文');
      assert(!original() && field('我的默写（可留空）').value === '', 'confirmed snapshot reload clears only temporary writing and remasks');
      await click('看原文'); assert(original() === 'External new body.\nNew second line.', 'confirmed reload uses newly stored body');
    } finally { window.confirm = previousConfirm; }
    assert(JSON.stringify(state) === externalState && calls.save === 1, 'snapshot reload never writes material state');
    assert(calls.ai === 0 && calls.other === 0, 'entire recitation flow makes no AI or unrelated mutation calls');
    return { passed: checks.length, checks };
  } finally { for (const ui of uis) ui.destroy(); for (const node of roots) node.remove(); }
};
