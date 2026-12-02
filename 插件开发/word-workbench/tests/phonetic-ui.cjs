'use strict';
// Browser-only synthetic UI checks. Never execute inside the user's Obsidian.
module.exports = async function checkPhoneticUI() {
  const UI = globalThis.WordWorkbenchUI, Core = globalThis.WordWorkbenchCore, checks = [];
  const assert = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 15));
  const roots = [], uis = [];
  function mount(phonetic, saved = '') {
    const root = document.createElement('div'); root.hidden = true; document.body.appendChild(root); roots.push(root);
    const state = Core.addWord(Core.freshState(), 'abandon', { pos: 'v.', meaning: '放弃' }, saved);
    const before = JSON.stringify(state), calls = [];
    const ui = UI.mount(root, { getState: () => state, canImport: () => false,
      phonetic: word => { calls.push(word); return phonetic(word); },
      record: async () => {}, sourceExists: () => false });
    uis.push(ui); return { root, state, before, calls, ui };
  }
  const click = (root, text) => { const node = [...root.querySelectorAll('button')].find(n => n.textContent === text); if (!node) throw new Error('Missing button: ' + text); node.click(); };
  try {
    const saved = mount(() => { throw new Error('must not query'); }, '/manual/');
    await tick(); assert(saved.calls.length === 0 && saved.root.querySelector('.ww-phonetic').textContent === '/manual/', 'manual phonetics win without dictionary access');
    let finish;
    const test = mount(() => new Promise(resolve => { finish = resolve; }));
    const detached = test.root.querySelector('.ww-phonetic');
    test.ui.render(); test.ui.render(); await tick();
    assert(test.calls.length === 1, 'repeated renders deduplicate pending dictionary requests');
    finish('音标：/test/'); await tick();
    assert(test.root.querySelector('.ww-phonetic').textContent === '音标：/test/', 'blank library phonetic uses the dictionary');
    assert(detached.textContent === '音标：查询中…', 'detached nodes are not updated');
    test.ui.start('recognition', 'abandon'); await tick();
    assert(test.root.querySelector('.ww-phonetic').textContent === '音标：/test/', 'recognition front preserves existing pronunciation display behavior');
    click(test.root, '显示答案'); await tick();
    assert(test.root.querySelector('.ww-phonetic').textContent === '音标：/test/', 'recognition back shows fallback phonetic');
    test.ui.start('spelling', 'abandon'); await tick();
    assert(!test.root.querySelector('.ww-phonetic'), 'spelling front does not leak the answer or pronunciation');
    const input = test.root.querySelector('input'); input.value = 'abandon'; input.dispatchEvent(new Event('input'));
    const form = test.root.querySelector('form'); form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await tick();
    assert(test.root.querySelector('.ww-phonetic').textContent === '音标：/test/', 'spelling feedback shows fallback phonetic');
    assert(JSON.stringify(test.state) === test.before, 'all display paths leave entries/progress/events/revision untouched');
    const missing = mount(async () => '音标：词库暂缺'); await tick();
    assert(missing.root.querySelector('.ww-phonetic').textContent === '音标：词库暂缺', 'missing dictionary data is reported honestly');
    const failed = mount(async () => { throw new Error('offline index absent'); }); await tick();
    assert(failed.root.querySelector('.ww-phonetic').textContent === '音标：本地索引不可用', 'lookup rejection is caught');
    failed.ui.render(); await tick();
    assert(failed.calls.length === 2, 'index failure is retried on the next render instead of cached forever');
    const oldCalls = test.calls.length; test.state.settings.dictionaryRoot = 'another-dictionary';
    test.ui.start('recognition', 'abandon'); await tick();
    assert(test.calls.length === oldCalls + 1, 'dictionary setting changes invalidate a previously cached pronunciation');
    let late;
    const destroyed = mount(() => new Promise(resolve => { late = resolve; })); await tick();
    const oldNode = destroyed.root.querySelector('.ww-phonetic'); destroyed.ui.destroy(); late('/late/'); await tick();
    assert(!destroyed.root.childNodes.length && oldNode.textContent === '音标：查询中…', 'late lookup after destroy cannot update or resurrect UI');
    let resolveInput;
    const typing = mount(() => new Promise(resolve => { resolveInput = resolve; }));
    const search = typing.root.querySelector('input'); search.value = 'ab'; search.dispatchEvent(new Event('input')); await tick();
    resolveInput('/test/'); await tick();
    assert(search.isConnected && typing.root.querySelector('input') === search && search.value === 'ab', 'lookup completion does not rerender or reset typed input');
    return { passed: checks.length, checks };
  } finally { for (const ui of uis) ui.destroy(); for (const root of roots) root.remove(); }
};
