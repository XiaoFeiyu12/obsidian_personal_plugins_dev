'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), installed = path.resolve(root, '../../.obsidian/plugins/word-workbench');
function bodies(file) {
  const box = { exports: {} }; vm.runInNewContext(fs.readFileSync(file, 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app calls'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const s = factory.toString(); return [id, s.slice(s.indexOf('{') + 1, s.lastIndexOf('}'))]; }));
}
const old = bodies(path.join(installed, 'main.js')), next = bodies(path.join(root, 'output/free-dictionary/word-workbench/main.js'));
const ui = require('../scripts/free-dictionary-ui-patches.cjs').ui, host = require('../scripts/free-dictionary-host-patches.cjs').host;
test('all eleven original non-UI/non-host factories remain byte-identical', () => {
  const ids = Object.keys(old).filter(id => !['./ui.js', './main.js'].includes(id)); assert.equal(ids.length, 11);
  for (const id of ids) assert.equal(next[id], old[id], id);
});
test('only reviewed UI and host transforms are applied and new modules match source exactly', () => {
  assert.equal(next['./ui.js'].trim(), ui(old['./ui.js']).trim());
  assert.equal(next['./main.js'].trim(), host(old['./main.js']).trim());
  for (const name of ['online-dictionary', 'online-dictionary-host']) assert.equal(next['./' + name + '.js'].trim(), fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8').trim());
  assert.equal(Object.keys(next).length, 15);
  for (const transform of [ui, host]) { const original = transform === ui ? old['./ui.js'] : old['./main.js']; assert.throws(() => transform(transform(original))); assert.throws(() => transform('Unknown source')); }
});
test('addWord, original local lookup and schema/scheduling paths are unchanged', () => {
  const before = old['./main.js'].slice(old['./main.js'].indexOf('  async addWord('), old['./main.js'].indexOf('  async prepareImport()'));
  const after = next['./main.js'].slice(next['./main.js'].indexOf('  async addWord('), next['./main.js'].indexOf('  async lookupReference('));
  assert.equal(after, before);
  assert(next['./main.js'].includes('lookup: word => this.plugin.dictionary.lookup(word),'));
  assert(next['./ui.js'].includes('await host.addWord(word, sense, phonetic, s.source);'));
});
test('new CSS is additive and scoped to online panel; candidate is not another layout install', () => {
  const original = fs.readFileSync(path.join(installed, 'styles.css'), 'utf8'), css = fs.readFileSync(path.join(root, 'output/free-dictionary/word-workbench/styles.css'), 'utf8');
  assert(css.startsWith(original)); const added = css.slice(original.length);
  for (const block of added.matchAll(/([^{}]+)\{/g)) { const selector = block[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(); if (!selector || selector.startsWith('@')) continue; for (const part of selector.replace(/:is\([^)]*\)/g, ':is').split(',')) assert(part.includes('.ww-online-dictionary') || part.includes('.ww-free-compose') || part.includes('.ww-compose-focus'), part); }
  assert(!/url\(|@import/i.test(added));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'output/free-dictionary/word-workbench/manifest.json'), 'utf8')); assert.equal(manifest.version, '0.6.4');
});
test('actual candidate WordView wires a lazy foreground query through the public HTTP adapter', async () => {
  const calls = [], cache = new Map(); let captured;
  const data = { props: { pageProps: { initialReduxState: { word: { wordInfo: { baesInfo: {
    word_name: 'test', translate_type: 1, symbols: [{ ph_en: 'test', parts: [{ part: 'n.', means: ['合成测试'] }] }]
  } } } } } } };
  const api = { Plugin: class {}, ItemView: class { constructor() { this.contentEl = {}; } }, PluginSettingTab: class {}, Setting: class {}, Notice: class {}, Platform: { isDesktopApp: false },
    requestUrl: async request => { calls.push(request); return { status: 200, headers: { 'content-type': 'text/html' }, text: '<script id="__NEXT_DATA__">' + JSON.stringify(data) + '</script>' }; } };
  function load(id) {
    if (id === 'obsidian') return api;
    if (id === './ui.js') return { mount: (root, host) => { captured = host; return { destroy() {} }; } };
    if (cache.has(id)) return cache.get(id).exports;
    if (!Object.hasOwn(next, id)) throw Error('Unexpected dependency: ' + id);
    const module = { exports: {} }; cache.set(id, module);
    new Function('module', 'exports', 'require', next[id] + (id === './main.js' ? '\nmodule.exports._WordView = WordView;' : ''))(module, module.exports, load); return module.exports;
  }
  const Plugin = load('./main.js'), plugin = new Plugin(), view = new Plugin._WordView({}, plugin);
  await view.onOpen(); assert.equal(calls.length, 0);
  await assert.rejects(captured.lookupReference('test', {}), /明确/); assert.equal(calls.length, 0);
  const result = await captured.lookupReference('test', { consent: true, note: 'never send' });
  assert.equal(result.rows[0].meaning, '合成测试'); assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { url: 'https://www.iciba.com/word?w=test', method: 'GET', throw: false });
  let saved; plugin.addWord = async (...args) => { saved = args; };
  await captured.addWord('test', { meaning: '用户选义' }, 'test', '用户原文.md');
  assert.deepEqual(saved, ['test', { meaning: '用户选义' }, 'test', '用户原文.md']); await view.onClose();
});
