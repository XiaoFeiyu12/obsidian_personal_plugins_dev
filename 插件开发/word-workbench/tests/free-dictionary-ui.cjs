'use strict';
// Browser-only synthetic integration checks. No actual app, files, network or user data.
module.exports = async function checks(options = {}) {
  globalThis.freeDictionaryFixture?.destroy();
  const C = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI;
  const checks = [], assert = (ok, name) => { checks.push({ name, ok: !!ok }); if (!ok) throw Error(name); };
  const tick = async () => { await new Promise(resolve => setTimeout(resolve, 0)); };
  const root = document.createElement('main'); document.body.append(root);
  let state = C.freshState(), pending = [], calls = [], saves = [], local = 0;
  const control = { failSave: false, failOnline: false, deferred: false };
  const sample = query => ({ query, word: query, provider: 'iciba-web', sourceUrl: 'https://www.iciba.com/word?w=synthetic',
    rows: [{ pos: 'v.', meaning: '合成释义；不是用户词条' }, { pos: 'n.', meaning: '<img src=x onerror="alert(1)">' }],
    phonetics: [{ accent: 'UK', text: '/sɪn/' }, { accent: 'US', text: '/θetɪk/' }],
    examples: [{ english: 'A synthetic example. A synthetical extension.', chinese: '合成双语例句。', source: '合成来源' }],
    phrases: [{ english: 'synthetic phrase', chinese: '合成短语' }], notices: ['此为合成参考，不代表真实词典结果。'] });
  const host = { preview: true, getState: () => state, canImport: () => false, sourceExists: () => false,
    phonetic: async () => '', lookup: async query => { local++; return { rows: [{ pos: 'n.', meaning: '本地合成义项' }], phonetic: '/local/' }; },
    addWord: async (...args) => { saves.push(args); if (control.failSave) throw Error('合成保存失败'); state = C.addWord(state, args[0], args[1], args[2], [], args[3]); },
    lookupReference: async (...args) => {
      calls.push(args);
      if (control.deferred) return new Promise((resolve, reject) => pending.push({ resolve, reject, query: args[0] }));
      if (control.failOnline) throw Error('合成离线');
      return sample(args[0]);
    }
  };
  const ui = UI.mount(root, host);
  const buttons = () => [...root.querySelectorAll('button')];
  const button = label => buttons().find(node => node.textContent === label);
  const click = async label => { const node = button(label); if (!node) throw Error('Missing button: ' + label); node.click(); await tick(); };
  const input = label => [...root.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,textarea');
  const type = (label, value) => { const node = input(label); if (!node) throw Error('Missing field: ' + label); node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); };
  const choose = async value => { const node = root.querySelector('[aria-label="在线义项"]'); node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); await tick(); };
  const destroy = () => { ui.destroy(); root.remove(); delete globalThis.freeDictionaryFixture; };
  globalThis.freeDictionaryFixture = { root, ui, host, control, calls, saves, state: () => state, sample, destroy };
  try {
    assert(calls.length === 0, 'mount never sends an online query');
    await click('录词'); type('英文', 'synthetic'); type('原文来源', '[[合成原文.md]]'); await tick();
    assert(calls.length === 0, 'typing never sends an online query');
    const english = input('英文'); english.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); await tick();
    assert(calls.length === 0 && local === 0, 'IME Enter does not query');
    await click('在线查词');
    assert(calls.length === 1 && calls[0].length === 2 && calls[0][0] === 'synthetic' && JSON.stringify(calls[0][1]) === '{"consent":true}', 'explicit query only sends q and consent; no source or records');
    assert(['英音：/sɪn/', '美音：/θetɪk/', 'A synthetic example.', '合成双语例句。', 'synthetic phrase'].every(text => root.textContent.includes(text)), 'rich dictionary reference is visible');
    assert([...root.querySelectorAll('.ww-target-word')].length === 2 && [...root.querySelectorAll('.ww-target-word')].every(node => node.textContent === 'synthetic'), 'only exact target word is emphasized in examples and phrases');
    assert(root.querySelector('.ww-online-example p').textContent === 'A synthetic example. A synthetical extension.', 'highlighting preserves source text and does not match a longer word');
    const phonetics = [...root.querySelectorAll('.ww-online-phonetic')];
    assert(phonetics.length === 2 && getComputedStyle(phonetics[0]).color === getComputedStyle(phonetics[1]).color, 'British and American phonetics have the same visual priority');
    assert(!root.querySelector('.ww-online-dictionary img, .ww-online-dictionary script'), 'malicious markup stays plain text');
    assert(root.textContent.includes('<img src=x'), 'malicious meaning preserved as literal text');
    const link = root.querySelector('.ww-online-dictionary a'); assert(link?.rel.includes('noopener') && link.href.startsWith('https://www.iciba.com/'), 'source link is trusted https and noopener');
    await choose('0'); assert(saves.length === 0 && state.entries.length === 0, 'choosing a sense never saves');
    assert(root.textContent.includes('将保存：v. 合成释义'), 'selected meaning shows pending save');
    control.failSave = true; await click('保存');
    assert(input('英文').value === 'synthetic' && input('原文来源').value === '[[合成原文.md]]' && root.textContent.includes('将保存：v. 合成释义'), 'save failure preserves word, meaning and source');
    control.failSave = false; await click('保存');
    assert(saves.length === 2 && state.entries.length === 1 && saves[1][3] === '[[合成原文.md]]', 'one confirmed successful add, original Vault source retained');
    assert(input('英文').value === '' && input('原文来源').value === '[[合成原文.md]]' && !root.querySelector('[aria-label="在线义项"]'), 'success stays compose, clears result, retains source');
    type('英文', 'old'); control.deferred = true; await click('在线查词');
    assert(!input('英文').disabled, 'online lookup does not lock word edits');
    type('英文', 'new'); assert(!button('在线查词').disabled, 'word edit restores online retry');
    await click('在线查词'); pending[1].resolve(sample('new')); await tick(); pending[0].resolve(sample('old')); await tick();
    assert(root.querySelector('.ww-online-results h4')?.textContent === 'new' && input('英文').value === 'new', 'late old result cannot overwrite new query');
    type('英文', 'module-old'); await click('在线查词'); await click('翻译'); pending[2].resolve(sample('module-old')); await tick(); await click('词汇');
    assert(!root.textContent.includes('A synthetic example.'), 'module switch invalidates late online result');
    control.deferred = false; control.failOnline = true;
    if (!input('英文')) await click('录词');
    type('英文', 'offline'); await click('在线查词'); assert(root.textContent.includes('可重试、查本地词典或手填义项'), 'online failure offers fallback');
    await click('查词典'); assert(local === 1 && root.textContent.includes('本地合成义项'), 'local dictionary remains available after online failure');
    type('词性', 'n.'); type('中文释义', '手填合成兜底'); await click('保存'); assert(state.entries.length === 2, 'manual fallback still saves through original host');
    control.failOnline = false; type('英文', 'synthetic'); await click('在线查词');
    const count = calls.length; ui.render(); await tick(); assert(calls.length === count, 'rerender does not refetch');
    assert(root.scrollWidth <= root.clientWidth + 1, 'panel fits current viewport (' + innerWidth + 'px)');
    assert([...root.querySelectorAll('.ww-online-dictionary button')].every(node => node.getBoundingClientRect().height >= 44), 'online button meets 44px target');
    if (!options.keepMounted) destroy();
    return { syntheticOnly: true, memoryOnly: true, width: innerWidth, checks, passed: checks.length, failed: 0 };
  } catch (error) { if (!options.keepMounted) destroy(); throw error; }
};
