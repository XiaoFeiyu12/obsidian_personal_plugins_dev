'use strict';
// Exact candidate, memory-only Vault. No real app/data/storage calls.
const test = require('node:test'), assert = require('node:assert/strict');
const load = require('./cycle-fixture.cjs').candidate(), Core = load('./core.js'), Journal = load('./sync-core.js'), Host = load('./sync-host.js');
const copy = value => JSON.parse(JSON.stringify(value));
globalThis.crypto ??= require('node:crypto').webcrypto;
const at = '2026-11-12T01:30:00+08:00';
function initial() { return Core.addWord(Core.freshState(), 'alpha', { pos: 'n.', meaning: '纯合成词' }); }
function action(id, extra = {}) { return { id: 'alpha', mode: 'recognition', correct: true, grade: 3, typed: '', eventId: id,
  at, scheduler: 'cycle-day-v3', supplemental: false, explicitForget: false, ...extra }; }
class MemoryVault {
  constructor() { this.rows = new Map(); this.folders = new Map(); this.clock = 0; this.creates = 0; }
  getName() { return 'synthetic-mixed-only'; }
  getFiles() { return [...this.rows.values()].map(row => row.file); }
  getAbstractFileByPath(path) { return this.rows.get(path)?.file || this.folders.get(path) || null; }
  async createFolder(path) { const file = { path, children: [] }; this.folders.set(path, file); return file; }
  async create(path, text) {
    if (this.rows.has(path)) throw Error('exists');
    const file = { path, extension: 'md', stat: { mtime: ++this.clock, size: text.length } };
    this.rows.set(path, { file, text }); this.creates++; return file;
  }
  async read(file) { return this.rows.get(file.path).text; }
  on() { return {}; }
}
for (const kind of ['recognition', 'spelling', 'supplement', 'explicit-forget']) test('v3 actual candidate journal retry preserves one ' + kind + ' intent and both-device evidence', async () => {
  let raw = initial();
  if (kind === 'supplement') raw = Core.review(raw, action('base'));
  const vault = new MemoryVault(), storage = new Map(), writes = [];
  const plugin = { state: copy(raw), loadData: async () => copy(raw), saveData: async value => writes.push(copy(value)), app: { vault, workspace: { getLeavesOfType: () => [] } } };
  const host = new Host.SyncHost(plugin, { store: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } });
  await host.initialize(raw); await host.enable();
  const review = action('fixed-' + kind, kind === 'spelling' ? { mode: 'spelling', typed: 'alpha' }
    : kind === 'supplement' ? { supplemental: true, correct: false, grade: 1 }
      : kind === 'explicit-forget' ? { mode: 'spelling', correct: false, grade: 1, explicitForget: true } : {});
  const before = copy(plugin.state), change = state => Core.review(state, review), intent = ['review', review], count = vault.creates;
  const read = vault.read.bind(vault); let fail = true;
  vault.read = async file => { if (fail && file.path.includes('/op-')) throw Error('synthetic v3 acknowledgement failure'); return read(file); };
  await assert.rejects(host.transact(change, intent), /acknowledgement/);
  assert.ok(host.pendingWrite); const id = host.pendingWrite.record.id;
  await assert.rejects(host.transact(change, ['other-intent']));
  fail = false; await host.refresh(); await host.transact(change, intent);
  assert.equal(host.pendingWrite, null); assert.equal(vault.creates, count + 1); assert.ok(host.result.applied.includes(id));
  assert.equal(plugin.state.events.length, before.events.length + 1); assert.equal(plugin.state.events.at(-1).scheduler, 'cycle-day-v3');
  assert.deepEqual(plugin.state, Core.review(before, review)); assert.deepEqual(writes, []);
  if (kind === 'supplement') assert.deepEqual(plugin.state.entries, before.entries);
  const peerPlugin = { state: copy(raw), loadData: async () => copy(raw), saveData: async () => { throw Error('Remote startup must stay read-only'); }, app: plugin.app };
  const peerStorage = new Map();
  const peer = new Host.SyncHost(peerPlugin, { store: { getItem: key => peerStorage.get(key) ?? null, setItem: (key, value) => peerStorage.set(key, value) } });
  await peer.initialize(raw); assert.equal(peer.info().issue, ''); assert.deepEqual(peerPlugin.state, plugin.state);
});
test('v3 concurrent recognition and spelling, and a supplemental review do not multiply schedules', () => {
  const base = Core.review(initial(), action('base')), seed = Journal.makeSeed(base, 'root');
  const actions = [action('recognition', { at: '2026-11-15T21:00:00+08:00' }), action('spelling', { mode: 'spelling', typed: 'alpha' }), action('supplement', { supplemental: true, grade: 1, correct: false })];
  const operations = actions.map((review, i) => Journal.makeOperation(base, Core.review(base, review), { id: 'op-' + i, root: 'root', parents: ['root'], at: review.at }));
  const result = Journal.materialize(seed, [operations[2], operations[1], operations[0], operations[0]]);
  assert.deepEqual(result.conflicts, []); assert.equal(result.state.events.length, base.events.length + 3);
  assert.deepEqual(result, Journal.materialize(seed, operations));
  assert.deepEqual(result.state.entries[0].progress.recognition, Core.review(base, actions[0]).entries[0].progress.recognition);
  assert.deepEqual(result.state.entries[0].progress.spelling, Core.review(base, actions[1]).entries[0].progress.spelling);
});
