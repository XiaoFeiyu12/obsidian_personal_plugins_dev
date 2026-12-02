'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Core = require('../src/core.js');
const BUNDLE = process.env.WW_TEST_BUNDLE || path.resolve(__dirname, '../测试包/word-workbench/main.js');
function loadPlugin(loaded = null) {
  const writes = [], notices = [], views = new Map();
  class Plugin {
    constructor() { this.app = { workspace: { getLeavesOfType: () => [] }, vault: { handlers: {}, on(name, handler) { this.handlers[name] = handler; return {}; }, adapter: { getBasePath: () => 'D:/Study', exists: async () => false, list: async () => ({ files: [], folders: [] }), writeBinary: async () => {} } } }; }
    async loadData() { return loaded; }
    async saveData(data) { writes.push(Core.clone(data)); }
    registerView(id, factory) { views.set(id, factory); }
    addRibbonIcon() {} addCommand() {} addSettingTab() {} registerEvent() {}
  }
  class ItemView {} class PluginSettingTab {}
  class Notice { constructor(text) { notices.push(text); } }
  const Platform = { isDesktopApp: true };
  const module = { exports: {} }, dependencies = { Plugin, ItemView, PluginSettingTab, Setting: class {}, Notice, Platform };
  const file = BUNDLE;
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module, require: name => { assert.equal(name, 'obsidian', 'runtime may only require public host API'); return dependencies; }, console, Map, Set, Date, Math, Object, String, Number, JSON, RegExp, Error, Promise, URLSearchParams, encodeURIComponent, decodeURIComponent, setTimeout, clearTimeout });
  return { plugin: new module.exports(), writes, notices, views, Platform };
}
test('compiled bundle: onload registers without writes, import or install', async () => {
  const context = loadPlugin(); await context.plugin.onload(); assert.equal(context.writes.length, 0); assert.equal(context.plugin.state.entries.length, 0); assert.equal(context.views.size, 1);
});
test('compiled bundle: failed storage preserves original state and queue recovers', async () => {
  const context = loadPlugin(); await context.plugin.onload();
  context.plugin.saveData = async () => { throw new Error('disk full'); };
  await assert.rejects(context.plugin.transact(state => Core.addWord(state, 'hinder', { pos: 'v.', meaning: '阻碍' })), /disk full/);
  assert.equal(context.plugin.state.entries.length, 0);
  context.plugin.saveData = async data => context.writes.push(Core.clone(data));
  await context.plugin.transact(state => Core.addWord(state, 'hinder', { pos: 'v.', meaning: '阻碍' }));
  assert.equal(context.plugin.state.entries.length, 1);
});

test('phonetics: add without a lookup fills from local dictionary but preserves all previous records', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  plugin.dictionary.phonetic = async () => '音标：/test/';
  await plugin.addWord('test', { pos: 'n.', meaning: '测试' });
  assert.equal(plugin.state.entries[0].phonetic, Core.clean('音标：/test/'));
  const before = Core.clone(plugin.state);
  await plugin.addWord('test', { pos: 'v.', meaning: '测试' }, '/different/');
  assert.equal(plugin.state.entries[0].phonetic, Core.clean('音标：/test/'));
  for (const key of ['events', 'legacyEvents', 'settings']) assert.equal(JSON.stringify(plugin.state[key]), JSON.stringify(before[key]));
  assert.equal(JSON.stringify(plugin.state.entries[0].progress), JSON.stringify(before.entries[0].progress));
  plugin.state.entries[0].phonetic = '音标： /ｔｅｓｔ/  （手填）';
  await plugin.addWord('test', { pos: 'v.', meaning: '测试' }, '/other/');
  assert.equal(plugin.state.entries[0].phonetic, '音标： /ｔｅｓｔ/  （手填）');
});

test('phonetics: missing/partial/index-error results are not persisted; lookup failure still permits adding', async () => {
  for (const result of ['音标：词库暂缺', '音标：本地索引不可用', '分词音标：foo（占位符或暂缺）', null]) {
    const { plugin } = loadPlugin(); await plugin.onload();
    plugin.dictionary.phonetic = async () => result;
    await plugin.addWord('foo', { pos: 'n.', meaning: '测试' });
    assert.equal(plugin.state.entries[0].phonetic, '');
  }
  const { plugin } = loadPlugin(); await plugin.onload();
  plugin.dictionary.phonetic = async () => { throw new Error('missing'); };
  await plugin.addWord('foo', { pos: 'n.', meaning: '测试' });
  assert.equal(plugin.state.entries[0].phonetic, '');
});

test('phonetics: concurrent manual phonetic edits win over an earlier async lookup', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  await plugin.transact(state => Core.addWord(state, 'test', { pos: 'n.', meaning: '测试' }));
  let finish; plugin.dictionary.phonetic = () => new Promise(resolve => { finish = resolve; });
  const adding = plugin.addWord('test', { pos: 'v.', meaning: '测试' });
  await plugin.transact(state => Core.updateWord(state, 'test', { word: 'test', phonetic: '/manual/', senses: state.entries[0].senses, editToken: Core.wordEditToken(state.entries[0]) }));
  finish('/dictionary/'); await adding;
  assert.equal(plugin.state.entries[0].phonetic, '/manual/');
});

test('phonetics: explicit phonetics avoid a new lookup; storage failure keeps state intact', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  let calls = 0;
  plugin.dictionary.phonetic = async () => { calls++; throw new Error('must not lookup'); };
  const before = Core.clone(plugin.state);
  plugin.saveData = async () => { throw new Error('disk full'); };
  await assert.rejects(plugin.addWord('test', { pos: 'n.', meaning: '测试' }, '/manual/'), /disk full/);
  assert.equal(calls, 0);
  assert.equal(JSON.stringify(plugin.state), JSON.stringify(before));
});
test('compiled bundle: concurrent operations serialize without losing words', async () => {
  const { plugin, writes } = loadPlugin(); await plugin.onload();
  await Promise.all(['one', 'two', 'three'].map(word => plugin.transact(state => Core.addWord(state, word, { pos: 'n.', meaning: '测试义' }))));
  assert.equal(plugin.state.entries.length, 3); assert.equal(writes.length, 3);
});
test('compiled bundle: detected external changes stop writes; corrupt data never reset', async () => {
  const { plugin, writes } = loadPlugin(); await plugin.onload(); await plugin.onExternalSettingsChange();
  await assert.rejects(plugin.transact(state => state), /外部状态/); assert.equal(writes.length, 0);
  const corrupt = loadPlugin({ schema: 9 }); await assert.rejects(corrupt.plugin.onload(), /数据格式/); assert.equal(corrupt.writes.length, 0);
});
test('compiled bundle uses only portable runtime APIs and manifest opts into mobile', () => {
  const bundle = fs.readFileSync(BUNDLE, 'utf8');
  assert(!/require\(['"](?:node:|fs|path|electron|os)/.test(bundle));
  const childRequires = (bundle.match(/require\(['"]child_process['"]\)/g) || []).length;
  assert(childRequires >= 1 && childRequires <= 4, 'child_process only for lazy desktop grading/coaching');
  assert(!/\b(?:fetch|XMLHttpRequest|WebSocket|eval)\s*\(/.test(bundle));
  assert(!/[A-Z]:[\\/]/.test(bundle));
  assert.equal(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../manifest.json'), 'utf8')).isDesktopOnly, false);
});

test('compiled bundle: practice inbox lists images only, grading stays desktop-only', async () => {
  const { plugin, Platform } = loadPlugin(); await plugin.onload();
  const inbox = plugin.state.settings.practiceInbox, root = inbox + '/';
  plugin.app.vault.adapter.list = async dir => dir === inbox
    ? { files: [root + '题目.png', root + '说明.txt'], folders: [root + '2026-10-29'] }
    : { files: [root + '2026-10-29/作答.JPG'], folders: [] };
  const found = await plugin.practiceInbox();
  assert.deepEqual(JSON.parse(JSON.stringify(found.files)), ['2026-10-29/作答.JPG', '题目.png'].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')));
  assert.equal(found.root, inbox);
  Platform.isDesktopApp = false;
  await assert.rejects(plugin.gradePractice(), /电脑版/);
  assert.equal(plugin.grading, undefined);
});

test('compiled bundle: visible expressions from a grading note merge into materials once', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  const payload = {
    translation: [{ chinese: '因……而闻名', english: 'be known for …', example: 'The town is known for its tea.' }],
    writing: []
  };
  assert.equal(await plugin.applyPracticeMaterials(payload), 1);
  assert.equal(plugin.state.materials.length, 1);
  assert.equal(plugin.state.materials[0].module, 'translation');
  assert.equal(plugin.state.materials[0].origin, 'AI补充');
  assert.equal(await plugin.applyPracticeMaterials(payload), 0);
  assert.equal(plugin.state.materials.length, 1);
});

test('compiled bundle: import writes picked images into inbox and renames collisions', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  const inbox = plugin.state.settings.practiceInbox, written = [], existing = new Set([inbox + '/a.png', inbox]);
  plugin.app.vault.adapter.exists = async p => existing.has(p);
  plugin.app.vault.adapter.writeBinary = async (p, data) => { written.push({ path: p, bytes: data.length }); existing.add(p); };
  const file = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer });
  const result = await plugin.importPractice([file('a.png', new Uint8Array([1, 2])), file('C:/photos/b.jpg', new Uint8Array([3]))]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.names)), ['a-2.png', 'b.jpg']);
  assert.equal(result.added, 2);
  assert.deepEqual(written.map(row => row.path), [inbox + '/a-2.png', inbox + '/b.jpg']);
  await assert.rejects(plugin.importPractice([file('note.txt', new Uint8Array([1]))]), /只支持/);
});

test('compiled bundle: practice notes list only AI 批改 drafts, newest first', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  const [translation, writing] = Core.PRACTICE_NOTE_DIRS;
  plugin.app.vault.getMarkdownFiles = () => [
    { path: translation + '/AI-批改-2026-10-28.md', basename: 'AI-批改-2026-10-28', stat: { mtime: 2 } },
    { path: writing + '/AI-批改-2026-10-29.md', basename: 'AI-批改-2026-10-29', stat: { mtime: 5 } },
    { path: translation + '/AI-草稿.md', basename: 'AI-草稿', stat: { mtime: 9 } }
  ];
  const notes = await plugin.practiceNotes();
  assert.deepEqual(JSON.parse(JSON.stringify(notes.map(note => note.name))), ['AI-批改-2026-10-29', 'AI-批改-2026-10-28']);
});

test('compiled bundle: model menu follows Claudian/cc-switch config without hardcoding', () => {
  assert.equal(Core.claudianModelOf(JSON.stringify({ lastSelectedChatModel: { providerId: 'claude', model: 'claude-code/ccs-x' } })), 'ccs-x');
  assert.equal(Core.claudianModelOf('not json'), '');
  assert.equal(Core.claudianModelOf({ savedProviderModel: { claude: 'ccs-y' }, settingsProvider: 'claude' }), 'ccs-y');
  const choices = Core.modelChoicesFrom([{ value: 'ccs-a', label: 'A' }, { value: 'ccs-a', label: 'dup' }], 'ccs-z');
  assert.deepEqual(JSON.parse(JSON.stringify(choices.map(choice => choice.value))), ['@claudian', '', 'ccs-a', 'ccs-z']);
});

test('compiled bundle: model menu saves known aliases and refuses arbitrary text', async () => {
  const { plugin, writes } = loadPlugin(); await plugin.onload();
  assert.deepEqual(JSON.parse(JSON.stringify(Core.MODEL_CHOICES.map(choice => choice.value))), ['@claudian', '', 'sonnet', 'opus', 'haiku']);
  assert.equal(await plugin.setPracticeModel('@claudian'), '@claudian');
  assert.equal(plugin.state.settings.practiceModel, '@claudian'); assert.equal(writes.length, 1);
  assert.equal(await plugin.setPracticeModel('@claudian'), '@claudian'); assert.equal(writes.length, 1);
  await assert.rejects(plugin.setPracticeModel('随便填的模型'), /菜单/);
  plugin.modelChoicesCache = { at: Date.now(), choices: [{ value: 'ccs-dynamic', label: '动态模型' }] };
  assert.equal(await plugin.setPracticeModel('ccs-dynamic'), 'ccs-dynamic');
  assert.equal(plugin.state.settings.practiceModel, 'ccs-dynamic');
});

test('compiled bundle: Claudian model reads vault settings and strips provider prefix', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  plugin.app.vault.adapter.read = async () => JSON.stringify({ lastSelectedChatModel: { providerId: 'claude', model: 'claude-code/ccs-x' } });
  assert.equal(await plugin.claudianModel(), 'ccs-x');
  plugin.app.vault.adapter.read = async () => { throw new Error('missing'); };
  assert.equal(await plugin.claudianModel(), '');
});

test('compiled bundle: practice keeps images only when explicitly enabled', async () => {
  assert.equal(Core.DEFAULTS.practiceKeepImages, false);
});

test('compiled bundle: deleting a grading note or inbox image refreshes the practice view', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  const ui = { calls: 0, invalidatePractice() { this.calls++; } };
  plugin.app.workspace.getLeavesOfType = () => [{ view: { ui } }];
  const handlers = plugin.app.vault.handlers;
  handlers.delete({ path: Core.PRACTICE_NOTE_DIRS[0] + '/AI-批改-2026-10-29.md' });
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(ui.calls, 1);
  handlers.delete({ path: '10-知识体系/英语/翻译/别的.md' });
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(ui.calls, 1);
  handlers.create({ path: plugin.state.settings.practiceInbox + '/x.png' });
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(ui.calls, 2);
});

test('compiled bundle: loading existing real state does not rewrite or reschedule data', async () => {
  const loaded = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../.obsidian/plugins/word-workbench/data.json'), 'utf8'));
  const before = Core.clone(loaded), { plugin, writes } = loadPlugin(loaded);
  await plugin.onload(); assert.equal(writes.length, 0); assert.deepEqual(Core.clone(plugin.state), before);
});

test('compiled bundle: original-source buttons only target existing files and preserve PDF selection', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  plugin.app.vault.getAbstractFileByPath = p => p === '英语/原文.pdf' ? { extension: 'pdf' } : null;
  assert.equal(plugin.sourceExists('[[英语/原文.pdf#page=3&selection=1,2,3,4|原文]]'), true);
  for (const target of ['旧词卡.md', '[[旧词卡.md]]', '[[../outside.md]]', 'https://example.com/a.md', '[[英语/]]']) assert.equal(plugin.sourceExists(target), false);
});

test('compiled bundle: old import entry hidden after cards retire, other notes do not re-enable it', async () => {
  const { plugin } = loadPlugin(); await plugin.onload();
  plugin.app.vault.getMarkdownFiles = () => [{ path: '90-源文件/单词插件/AI-开发记录.md' }];
  assert.equal(plugin.hasLegacySource(), false);
  plugin.app.vault.getMarkdownFiles = () => [{ path: plugin.state.settings.dailyPath + '/2026-10-17.md' }];
  assert.equal(plugin.hasLegacySource(), true);
});

test('compiled bundle: material saves are atomic, serialize, persist and preserve word progress', async () => {
  const initial = Core.addWord(Core.freshState(), 'culture', { pos: 'n.', meaning: '文化' });
  initial.legacyScheduleApplied = true;
  const { plugin, writes } = loadPlugin(Core.clone(initial)); await plugin.onload();
  const draft = { kind: 'sentence', chinese: '因……而闻名', english: 'be known for …', topic: '文化', origin: '个人整理' };
  plugin.saveData = async () => { throw new Error('disk full'); };
  await assert.rejects(plugin.transact(state => Core.saveMaterial(state, 'translation', draft)), /disk full/);
  assert.deepEqual(Core.clone(plugin.state), initial);
  plugin.saveData = async data => writes.push(Core.clone(data));
  await Promise.all(['translation', 'writing'].map(module => plugin.transact(state => Core.saveMaterial(state, module, draft))));
  assert.equal(plugin.state.materials.length, 2); assert.equal(writes.length, 2);
  assert.deepEqual(Core.clone(plugin.state.entries), initial.entries);
  const reload = loadPlugin(Core.clone(writes.at(-1))); await reload.plugin.onload();
  assert.equal(reload.writes.length, 0); assert.equal(reload.plugin.state.materials.length, 2);
});
