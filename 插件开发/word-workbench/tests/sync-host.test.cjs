'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { webcrypto } = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const Core = require('../src/core.js'), J = require('../src/sync-core.js');
const { SyncHost, ROOT, encode } = require('../src/sync-host.js');
const copy = value => JSON.parse(JSON.stringify(value));
function store() { const map = new Map(); return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), map }; }
class Vault {
  constructor() { this.files = new Map(); this.folders = new Map(); this.clock = 0; this.handlers = new Map(); this.creates = 0; }
  getName() { return 'Synthetic Sync Test'; }
  getFiles() { return [...this.files.values()].map(row => row.file); }
  getAbstractFileByPath(path) { return this.files.get(path)?.file || this.folders.get(path) || null; }
  async createFolder(path) { const folder = { path, children: [] }; this.folders.set(path, folder); return folder; }
  async create(path, text) {
    if (this.files.has(path)) throw new Error('exists');
    const file = { path, extension: path.split('.').pop(), stat: { mtime: ++this.clock, size: text.length } };
    this.files.set(path, { file, text }); this.creates++; return file;
  }
  async read(file) { if (!this.files.has(file.path)) throw new Error('missing'); return this.files.get(file.path).text; }
  on(name, callback) { if (!this.handlers.has(name)) this.handlers.set(name, []); this.handlers.get(name).push(callback); return {}; }
  copyFrom(other) {
    for (const [name, row] of other.files) if (!this.files.has(name)) {
      this.files.set(name, copy(row)); this.clock = Math.max(this.clock, row.file.stat.mtime);
    }
  }
}
function seedState() { return Core.addWord(Core.freshState(), 'test', { pos: 'n.', meaning: '测试' }); }
async function harness(raw = seedState(), vault = new Vault(), local = store()) {
  let disk = raw == null ? null : copy(raw); const writes = [], updates = [];
  const plugin = { state: raw == null ? Core.freshState() : copy(raw),
    loadData: async () => copy(disk), saveData: async data => { disk = copy(data); writes.push(copy(data)); },
    app: { vault, workspace: { getLeavesOfType: () => [{ view: { ui: { render() { throw new Error('full UI reset'); }, onSyncUpdate() { updates.push(true); } } } }] } } };
  const sync = new SyncHost(plugin, { store: local }); await sync.initialize(raw);
  return { plugin, sync, vault, writes, local, updates, disk: value => { disk = copy(value); } };
}
test('legacy identical external notification is a no-op, safe additive update auto-loads, divergent edit stops and can recover', async () => {
  const a = await harness(); const original = copy(a.plugin.state);
  await a.sync.refresh(); assert.equal(a.sync.info().issue, ''); assert.equal(a.writes.length, 0);
  const next = Core.addWord(original, 'other', { meaning: '其他' }); a.disk(next); await a.sync.refresh();
  assert.equal(a.plugin.state.entries.length, 2); assert.equal(a.sync.info().issue, '');
  const conflict = copy(next); conflict.entries[0].phonetic = '/different/'; conflict.revision++;
  a.disk(conflict); await a.sync.refresh(); assert.match(a.sync.info().issue, /不能安全合并/); assert.deepEqual(a.plugin.state, next);
  a.disk(next); await a.sync.refresh(); assert.equal(a.sync.info().issue, ''); assert.equal(a.writes.length, 0);
});
test('enable is explicit; legacy file unchanged, per-action logs are unique and seed contents exact', async () => {
  const a = await harness(); assert.equal(a.vault.creates, 0); assert.equal(a.writes.length, 0);
  await a.sync.enable(); assert.equal(a.sync.mode, 'journal'); assert.equal(a.vault.creates, 1);
  const seed = copy(a.sync.seed); assert.deepEqual(seed.state, seedState());
  await a.sync.transact(s => Core.addWord(s, 'one', { meaning: '一' }), ['word', 'one']);
  assert.equal(a.vault.creates, 2); assert.equal(a.writes.length, 0); assert.deepEqual(a.sync.seed, seed);
  await a.sync.transact(s => { const n = copy(s); n.revision++; return n; }, ['no-op']);
  assert.equal(a.vault.creates, 2, 'revision-only no-op must not create an invalid empty patch');
});
test('two offline devices: same-word reviews and different-word additions converge without overwriting data.json', async () => {
  const raw = seedState(), a = await harness(raw); await a.sync.enable();
  const b = await harness(raw); b.vault.copyFrom(a.vault); await b.sync.refresh();
  await a.sync.transact(s => Core.review(s, { id: 'test', mode: 'recognition', correct: true, eventId: 'attempt-a', at: '2026-11-08T10:00:00Z' }), ['review', 'a']);
  await b.sync.transact(s => Core.review(s, { id: 'test', mode: 'recognition', correct: false, eventId: 'attempt-b', at: '2026-11-08T10:01:00Z' }), ['review', 'b']);
  await a.sync.transact(s => Core.addWord(s, 'alpha', { meaning: '甲' }), ['word', 'alpha']);
  await b.sync.transact(s => Core.addWord(s, 'beta', { meaning: '乙' }), ['word', 'beta']);
  a.vault.copyFrom(b.vault); b.vault.copyFrom(a.vault); await a.sync.refresh(); await b.sync.refresh();
  assert.equal(a.sync.info().issue, ''); assert.equal(b.sync.info().issue, '');
  assert(J.equal(a.plugin.state, b.plugin.state)); assert.equal(a.plugin.state.events.length, 2);
  assert.equal(a.plugin.state.entries.find(e => e.id === 'test').progress.recognition.reviews, 2);
  assert.equal(a.plugin.state.entries.length, 3); assert.equal(a.writes.length + b.writes.length, 0);
  const state = copy(a.plugin.state); await a.sync.refresh(); assert.deepEqual(a.plugin.state, state);
});
test('true field conflicts expose both versions, require current confirmation token and explicit resolution', async () => {
  const raw = seedState(), a = await harness(raw); await a.sync.enable();
  const b = await harness(raw); b.vault.copyFrom(a.vault); await b.sync.refresh();
  const edit = value => s => { const n = copy(s); n.entries[0].phonetic = value; n.revision++; return n; };
  await a.sync.transact(edit('/a/'), ['edit', 'a']); await b.sync.transact(edit('/b/'), ['edit', 'b']);
  a.vault.copyFrom(b.vault); await a.sync.refresh();
  const conflict = a.sync.info().conflicts[0]; assert(conflict); assert(conflict.comparison.length);
  await assert.rejects(a.sync.resolve(conflict.opId, 'incoming', 'stale'), /重新展开/);
  await a.sync.resolve(conflict.opId, 'incoming', conflict.token);
  assert.equal(a.sync.info().conflicts.length, 0); assert.equal(a.sync.info().issue, '');
  b.vault.copyFrom(a.vault); await b.sync.refresh(); assert(J.equal(a.plugin.state, b.plugin.state));
});
test('create failure before write leaves state unchanged; same-intent retry uses same immutable id', async () => {
  const a = await harness(); await a.sync.enable();
  const create = a.vault.create.bind(a.vault); let fail = true;
  a.vault.create = async (...args) => { if (fail) throw new Error('disk full'); return create(...args); };
  const change = s => Core.addWord(s, 'new', { meaning: '新' });
  await assert.rejects(a.sync.transact(change, ['new']), /disk full/); assert.equal(a.plugin.state.entries.length, 1);
  const pendingId = a.sync.pendingWrite.record.id;
  await assert.rejects(a.sync.transact(change, ['other']), /重试同一操作/);
  fail = false; await a.sync.transact(change, ['new']);
  assert.equal(a.plugin.state.entries.length, 2); assert(a.vault.getAbstractFileByPath(ROOT + '/' + pendingId + '.md'));
  assert.equal(a.vault.creates, 2); assert.equal(a.sync.pendingWrite, null);
});
test('ambiguous create succeeds but throws: readback confirms it and does not repeat score', async () => {
  const a = await harness(); await a.sync.enable(); const create = a.vault.create.bind(a.vault);
  a.vault.create = async (...args) => { await create(...args); throw new Error('completion lost'); };
  const review = s => Core.review(s, { id: 'test', mode: 'recognition', correct: true, eventId: 'same-attempt' });
  await a.sync.transact(review, ['review', 'same-attempt']); await a.sync.transact(review, ['review', 'same-attempt']);
  assert.equal(a.vault.creates, 2); assert.equal(a.plugin.state.events.length, 1);
});
test('readback failure keeps pending payload; recovery then same input consumes receipt not a second new material', async () => {
  const a = await harness(); await a.sync.enable(); const read = a.vault.read.bind(a.vault);
  let fail = true; a.vault.read = async file => { if (fail && file.path.includes('/op-')) throw new Error('temporarily unreadable'); return read(file); };
  const draft = { kind: 'phrase', chinese: '测试表达', english: 'test phrase' };
  const save = s => Core.saveMaterial(s, 'translation', draft);
  await assert.rejects(a.sync.transact(save, ['material', draft]), /temporarily unreadable/);
  assert.equal(a.plugin.state.materials, undefined); assert.equal(a.vault.creates, 2);
  fail = false; await a.sync.refresh(); await a.sync.transact(save, ['material', draft]);
  assert.equal(a.plugin.state.materials.length, 1); assert.equal(a.vault.creates, 2);
});
test('startup from a journal is read-only, fresh devices adopt and mismatching legacy state does not', async () => {
  const raw = seedState(), a = await harness(raw); await a.sync.enable();
  await a.sync.transact(s => Core.addWord(s, 'new', { meaning: '新' }), ['new']);
  const b = await harness(null, a.vault); assert.equal(b.sync.mode, 'journal'); assert.equal(b.plugin.state.entries.length, 2); assert.equal(b.writes.length, 0);
  const c = await harness(Core.addWord(raw, 'local', { meaning: '本地' }), a.vault);
  assert.match(c.sync.info().issue, /不同/); assert.equal(c.plugin.state.entries.some(e => e.id === 'local'), true); assert.equal(c.writes.length, 0);
});
test('compiled sync-only candidate onload performs no legacy backfill and exposes live sync API', async () => {
  const raw = seedState(), vault = new Vault(), local = store(), notices = [], writes = [];
  class Plugin {
    constructor() { this.app = { vault, workspace: { getLeavesOfType: () => [] } }; }
    async loadData() { return copy(raw); } async saveData(data) { writes.push(copy(data)); }
    registerView() {} addRibbonIcon() {} addCommand() {} addSettingTab() {} registerEvent() {}
  }
  const deps = { Plugin, ItemView: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class { constructor(text) { notices.push(text); } }, Platform: { isDesktopApp: false } };
  const box = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../output/sync-journal/word-workbench/main.js'), 'utf8'),
    { module: box, require: name => { assert.equal(name, 'obsidian'); return deps; }, crypto: webcrypto, TextEncoder, Uint8Array, localStorage: local, setTimeout, clearTimeout, console });
  const plugin = new box.exports(); await plugin.onload(); assert.equal(writes.length, 0); assert(plugin.sync);
  await plugin.onExternalSettingsChange(); assert.equal(plugin.sync.info().issue, '');
  await plugin.sync.enable();
  await plugin.transact(s => Core.addWord(copy(s), 'compiled', { meaning: '构建' }), ['compiled']);
  assert.equal(plugin.state.entries.length, 2); assert.equal(writes.length, 0);
  plugin.onunload(); assert.equal(plugin.sync.closed, true);
});
