'use strict';
// Synthetic-only integration checks against the actual combined bundle.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { webcrypto } = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const filename = process.env.WW_TEST_BUNDLE || path.resolve(__dirname, '../output/expression-sync/word-workbench/main.js');
const text = fs.readFileSync(filename, 'utf8'), box = { exports: {} };
vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('Host access blocked'); } });
const copy = value => JSON.parse(JSON.stringify(value));
function modules(deps) {
  const cache = new Map();
  function load(id) {
    if (id === 'obsidian' && deps) return deps;
    if (cache.has(id)) return cache.get(id).exports;
    if (!Object.hasOwn(box.exports, id)) throw new Error('Host dependency blocked: ' + id);
    const source = box.exports[id].toString(), body = source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'));
    const module = { exports: {} }; cache.set(id, module);
    new Function('module', 'exports', 'require', body)(module, module.exports, load);
    return module.exports;
  }
  return load;
}
const load = modules(), C = load('./core.js'), J = load('./sync-core.js'), { SyncHost } = load('./sync-host.js');
class Vault {
  constructor() { this.files = new Map(); this.folders = new Map(); this.clock = 0; this.creates = 0; }
  getName() { return 'Synthetic Expression Sync'; }
  getFiles() { return [...this.files.values()].map(row => row.file); }
  getAbstractFileByPath(name) { return this.files.get(name)?.file || this.folders.get(name) || null; }
  async createFolder(name) { const row = { path: name, children: [] }; this.folders.set(name, row); return row; }
  async create(name, text) {
    if (this.files.has(name)) throw new Error('exists');
    const file = { path: name, extension: name.split('.').pop(), stat: { mtime: ++this.clock, size: text.length } };
    this.files.set(name, { file, text }); this.creates++; return file;
  }
  async read(file) { return this.files.get(file.path).text; }
  on() { return {}; }
  copyFrom(other) { for (const [name, row] of other.files) if (!this.files.has(name)) this.files.set(name, copy(row)); }
}
function store() { const data = new Map(); return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }; }
function initial() {
  const s = C.addWord(C.freshState(), 'help', { meaning: '帮助' });
  return C.saveMaterial(s, 'writing', { kind: 'sentence', chinese: '我需要帮助', english: 'I need help.', source: 'synthetic', note: 'retain me' });
}
function rewrite(s, replacement = 'support') { const m = s.materials[0]; return { id: m.id, version: m.version, start: 7, end: 11, expected: 'help', replacement }; }
async function harness(raw = initial(), vault = new Vault()) {
  const writes = [], updates = [];
  const plugin = { state: copy(raw), loadData: async () => copy(raw), saveData: async s => writes.push(copy(s)),
    app: { vault, workspace: { getLeavesOfType: () => [{ view: { ui: { render() { throw new Error('must not reset inputs'); }, onSyncUpdate() { updates.push(true); } } } }] } } };
  const sync = new SyncHost(plugin, { store: store() }); await sync.initialize(raw);
  return { plugin, sync, vault, writes, updates };
}
async function pair(raw = initial()) { const a = await harness(raw); await a.sync.enable(); const b = await harness(raw); b.vault.copyFrom(a.vault); await b.sync.refresh(); return [a, b]; }
async function converge(a, b) { a.vault.copyFrom(b.vault); b.vault.copyFrom(a.vault); await a.sync.refresh(); await b.sync.refresh(); }

test('combined rewrite requires explicit save; immutable cross-device replay retains vocabulary and material metadata', async () => {
  const [a, b] = await pair(), before = copy(a.plugin.state), draft = rewrite(before);
  C.rewritePreview(a.plugin.state, 'writing', draft);
  assert.deepEqual(a.plugin.state, before); assert.equal(a.vault.creates, 1);
  await a.sync.transact(s => C.rewriteMaterial(s, 'writing', draft), ['material-rewrite', 'writing', draft]);
  await converge(a, b); assert(J.equal(a.plugin.state, b.plugin.state));
  assert.equal(b.plugin.state.materials[0].english, 'I need support.');
  assert.equal(b.plugin.state.materials[0].rewrites.length, 1);
  assert.equal(b.plugin.state.materials[0].note, 'retain me');
  assert.deepEqual(b.plugin.state.entries, before.entries); assert.deepEqual(b.plugin.state.events, before.events);
  assert.equal(a.writes.length + b.writes.length, 0); assert(a.updates.length);
});

test('combined refinement and locally supplied feedback replay without any AI call', async () => {
  const [a, b] = await pair(), draft = { originalText: 'I need help.', prompt: 'synthetic', expressionIds: [a.plugin.state.materials[0].id] };
  await a.sync.transact(s => C.saveRefinement(s, 'writing', draft), ['refinement-save', 'writing', draft]);
  const t = a.plugin.state.refinements[0], r = t.revisions[0];
  const feedback = { summary: 'Synthetic feedback', mustFix: [], useMine: [], newOptions: [], revisionAdvice: 'Synthetic advice' };
  await a.sync.transact(s => C.attachRefinementFeedback(s, t.id, r.id, feedback), ['refinement-feedback', t.id, r.id, feedback]);
  await converge(a, b); assert(J.equal(a.plugin.state, b.plugin.state));
  assert.equal(b.plugin.state.refinements[0].revisions[0].feedbacks.length, 1);
  assert.equal(b.plugin.state.refinements[0].revisions[0].feedbacks[0].summary, feedback.summary);
});

for (const kind of ['rewrite', 'refinement', 'feedback']) test('pending ' + kind + ' retries same intent without duplicate history', async () => {
  const a = await harness(); await a.sync.enable();
  if (kind === 'feedback') await a.sync.transact(s => C.saveRefinement(s, 'writing', { prompt: '', originalText: 'Synthetic.', expressionIds: [] }), ['setup']);
  const draft = kind === 'rewrite' ? rewrite(a.plugin.state) : { prompt: '', originalText: 'Synthetic.', expressionIds: [] };
  const t = a.plugin.state.refinements?.[0], r = t?.revisions[0];
  const feedback = { summary: 'Synthetic', mustFix: [], useMine: [], newOptions: [], revisionAdvice: '' };
  const change = kind === 'rewrite' ? s => C.rewriteMaterial(s, 'writing', draft) : kind === 'refinement' ? s => C.saveRefinement(s, 'writing', draft) : s => C.attachRefinementFeedback(s, t.id, r.id, feedback);
  const intent = [kind, draft], read = a.vault.read.bind(a.vault); let fail = true;
  a.vault.read = async file => { if (fail && file.path.includes('/op-')) throw new Error('synthetic read failure'); return read(file); };
  const beforeCount = a.vault.creates;
  await assert.rejects(a.sync.transact(change, intent), /synthetic read failure/);
  assert(a.sync.pendingWrite); const id = a.sync.pendingWrite.record.id;
  await assert.rejects(a.sync.transact(change, ['different']), /重试同一操作/);
  fail = false; await a.sync.refresh(); await a.sync.transact(change, intent);
  assert.equal(a.vault.creates, beforeCount + 1); assert.equal(a.sync.pendingWrite, null);
  assert(a.sync.result.applied.includes(id));
  assert.equal(kind === 'rewrite' ? a.plugin.state.materials[0].rewrites.length : kind === 'refinement' ? a.plugin.state.refinements.length : a.plugin.state.refinements[0].revisions[0].feedbacks.length, 1);
});

test('concurrent rewriting of the same material retains both immutable versions and exposes conflict', async () => {
  const [a, b] = await pair();
  for (const [device, word] of [[a, 'support'], [b, 'assistance']]) {
    const draft = rewrite(device.plugin.state, word);
    await device.sync.transact(s => C.rewriteMaterial(s, 'writing', draft), ['material-rewrite', 'writing', draft]);
  }
  await converge(a, b);
  assert(a.sync.info().conflicts.length); assert(b.sync.info().conflicts.length);
  const all = [...a.vault.files.values()].map(row => row.text).join('\n');
  assert(all.includes('I need support.')); assert(all.includes('I need assistance.'));
  assert(a.sync.info().conflicts[0].comparison.length);
});

test('combined plugin startup leaves legacy schedules unchanged, exposes sync callbacks and rejects unknown schema without saving', async () => {
  let raw = initial(); delete raw.legacyScheduleApplied; const before = copy(raw), writes = [], vault = new Vault();
  class Plugin {
    constructor() { this.app = { vault, workspace: { getLeavesOfType: () => [] } }; }
    async loadData() { return copy(raw); } async saveData(s) { writes.push(copy(s)); }
    registerView() {} addRibbonIcon() {} addCommand() {} addSettingTab() {} registerEvent() {}
  }
  const deps = { Plugin, ItemView: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class {}, Platform: { isDesktopApp: false } };
  const Main = modules(deps)('./main.js'), plugin = new Main(); await plugin.onload();
  assert.deepEqual(plugin.state, before); assert.equal(writes.length, 0); assert.equal(vault.creates, 0);
  await plugin.onExternalSettingsChange(); assert.equal(plugin.sync.info().issue, ''); plugin.onunload();
  const main = box.exports['./main.js'].toString(), ui = box.exports['./ui.js'].toString();
  for (const name of ['syncInfo:', 'refreshSync:', 'enableSync:', 'resolveSync:', 'rewriteMaterial:', 'saveRefinement:']) assert(main.includes(name));
  assert(main.includes("['refinement-feedback', id, revisionId, result.feedback]"));
  assert(ui.includes('onSyncUpdate()')); assert(ui.includes('questionToken: s.questionToken'));
  assert(ui.includes("'表达打磨'")); assert(ui.includes("'就地打磨'"));
  raw = { ...before, schema: 999 }; const bad = new Main();
  await assert.rejects(bad.onload()); assert.equal(writes.length, 0); assert.equal(vault.creates, 0);
});
