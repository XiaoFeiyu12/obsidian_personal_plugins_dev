'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { webcrypto } = require('node:crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const patch = require('../scripts/word-delete-main-patches.cjs');
const root = path.resolve(__dirname, '..');
const copy = value => JSON.parse(JSON.stringify(value));
const at = '2026-11-14T04:00:00.000Z';

// Inspect the actual cards factory, not just the older src/core.js baseline.
const bundle = fs.readFileSync(path.join(root, 'dist/word-workbench/main.js'), 'utf8');
const box = { exports: {} };
assert.equal(bundle.split("module.exports=load('./main.js');").length, 2);
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), {
  module: box, require() { throw new Error('No app/network access in synthetic tests'); }
});
const sources = Object.fromEntries(Object.entries(box.exports).map(([id, fn]) => {
  const s = fn.toString(); return [id, s.slice(s.indexOf('{') + 1, s.lastIndexOf('}'))];
}));
sources['./word-delete.js'] = fs.readFileSync(path.join(root, 'src/word-delete.js'), 'utf8');
// The parent build may already have emitted a deletion candidate into cards.
// Unwrap only this feature's known host fragment, then test its latest patch;
// keep the actual core/sync factories (and scheduler extensions) unchanged.
if (sources['./main.js'].includes("const WordDelete = require('./word-delete.js');")) {
  const text = sources['./main.js'], a = text.indexOf('      wordDeleteInfo:'), b = text.indexOf('      record: event', a);
  assert(a > 0 && b > a);
  sources['./main.js'] = (text.slice(0, a) + text.slice(b)).replace("const WordDelete = require('./word-delete.js');", '');
}
const cache = new Map();
function cardsLoad(id) {
  if (cache.has(id)) return cache.get(id).exports;
  if (!Object.hasOwn(sources, id)) throw new Error('Unknown test dependency ' + id);
  const m = { exports: {} }; cache.set(id, m);
  new Function('module', 'exports', 'require', sources[id])(m, m.exports, cardsLoad);
  return m.exports;
}

for (const [name, Core, J, D] of [
  ['src', require('../src/core.js'), require('../src/sync-core.js'), require('../src/word-delete.js')],
  ['actual cards factory', cardsLoad('./core.js'), cardsLoad('./sync-core.js'), cardsLoad('./word-delete.js')]
]) {
  const op = (before, after, id, parents = ['root'], time = at) => J.makeOperation(before, after, { id, root: 'root', parents, at: time });
  function initial() {
    let s = Core.addWord(Core.freshState(), 'alpha', { pos: 'n.', meaning: '开始' });
    s = Core.addWord(s, 'beta', { pos: 'n.', meaning: '其次' });
    s = Core.review(s, { id: 'alpha', mode: 'recognition', correct: false, eventId: 'existing-answer', at });
    s.entries[0].extension = { nested: ['untouched'] };
    return s;
  }
  test(name + ': deletion changes one row only; all history retained, no scheduler mutation, exact undo', () => {
    const state = initial(), pristine = copy(state), p = D.preview(state, 'alpha');
    assert.equal(p.senses, 1); assert.equal(p.attempts, 1); assert.equal(p.word, 'alpha');
    const next = D.remove(state, 'alpha', p.token);
    assert.deepEqual(state, pristine);
    assert.deepEqual(next, { ...pristine, entries: [pristine.entries[1]], revision: pristine.revision + 1 });
    assert(!Core.queueFor(next, 'recognition').includes('alpha'));
    assert(!Core.queueFor(next, 'spelling').includes('alpha'));
    assert.deepEqual(Core.mistakeQueue(next), []);
    assert.equal(Core.todayStats(next, new Date(at)).attempts, 1);
    const restored = D.restore(next, p.receipt);
    assert.deepEqual(restored.entries.find(e => e.id === 'alpha'), pristine.entries[0]);
    assert.deepEqual(restored.events, pristine.events);
    assert.deepEqual(restored.entries.find(e => e.id === 'beta'), pristine.entries[1]);
    assert.equal(restored.revision, pristine.revision + 2);
    assert.deepEqual(D.receipt(p.token), p.receipt);
    p.receipt.word = 'tampered'; assert.throws(() => D.restore(next, p.receipt), /不匹配/);
  });
  test(name + ': confirmation rejects missing/stale/cross-word token, all-entry field edits and progress updates', () => {
    const state = initial(), p = D.preview(state, 'alpha');
    assert.throws(() => D.remove(state, 'alpha'), /凭据/);
    assert.throws(() => D.remove(state, 'beta', p.token), /更新/);
    assert.throws(() => D.preview(state, 'absent'), /不存在/);
    for (const edit of [
      s => { s.entries[0].acceptedAnswers.push('first'); },
      s => { s.entries[0].extension.nested.push('enriched'); },
      s => { s.entries[0].senses[0].meaning = '开端'; },
      s => { s.entries[0].progress.recognition.correct++; },
      s => { s.events[0].typed = 'actual changed evidence'; },
      s => { s.revision++; }
    ]) {
      const changed = copy(state); edit(changed);
      assert.throws(() => D.remove(changed, 'alpha', p.token), /已更新/);
    }
    const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'later-answer', at });
    assert.throws(() => D.remove(reviewed, 'alpha', p.token), /已更新/);
    assert.throws(() => D.remove(D.remove(state, 'alpha', p.token), 'alpha', p.token), /已更新/);
    assert.throws(() => D.receipt('{"entry":{}}'), /无效/);
  });
  test(name + ': undo rejects re-add, subsequent save, altered history, malformed receipts and wrong revision', () => {
    const state = initial(), p = D.preview(state, 'alpha'), next = D.remove(state, 'alpha', p.token);
    const again = Core.addWord(next, 'alpha', { meaning: '重新收录' });
    assert.throws(() => D.restore(again, p.receipt), /不能安全/);
    const other = Core.addWord(next, 'gamma', { meaning: '新增' });
    assert.throws(() => D.restore(other, p.receipt), /不能安全/);
    const history = copy(next); history.events[0].typed = 'do not overwrite';
    assert.throws(() => D.restore(history, p.receipt), /不能安全/);
    assert.throws(() => D.restore(next, { ...p.receipt, deletedRevision: 0 }), /不匹配/);
    assert.throws(() => D.restore(next, null), /凭据/);
    assert.throws(() => D.restore(D.restore(next, p.receipt), p.receipt), /不能安全/);
  });
  test(name + ': immutable v1 delete/restore operations retain before image; reorder/duplicates/offline unrelated edits converge', () => {
    const state = initial(), seed = J.makeSeed(state, 'root'), p = D.preview(state, 'alpha');
    const removed = D.remove(state, 'alpha', p.token), deletion = op(state, removed, 'delete');
    assert.equal(deletion.format, 1); assert.equal(deletion.kind, 'change');
    assert.deepEqual(deletion.changes, [{ path: ['entries', { id: 'alpha' }], before: { exists: true, value: state.entries[0] }, after: { exists: false } }]);
    const b = Core.setAliases(state, 'beta', ['second']), unrelated = op(state, b, 'other');
    const merged = J.materialize(seed, [unrelated, deletion, deletion]);
    assert.equal(merged.conflicts.length, 0); assert.equal(merged.state.entries.length, 1);
    assert.deepEqual(merged.state.events, state.events);
    assert.deepEqual(merged, J.materialize(seed, [deletion, unrelated]));
    const one = J.materialize(seed, [deletion]).state;
    const undo = op(one, D.restore(one, p.receipt), 'undo', ['delete']);
    const restored = J.materialize(seed, [undo, deletion]);
    assert.equal(restored.conflicts.length, 0);
    assert.deepEqual(restored.state.entries.find(e => e.id === 'alpha'), state.entries[0]);
    assert.deepEqual(restored.state.events, state.events);
    const missing = J.materialize(seed, [undo]); assert.equal(missing.pending.length, 1);
  });
  test(name + ': stale device same-word edit/review never silently resurrects deletion or discards a concurrent score', () => {
    const state = initial(), seed = J.makeSeed(state, 'root'), p = D.preview(state, 'alpha');
    const remove = D.remove(state, 'alpha', p.token);
    const changed = Core.setAliases(state, 'alpha', ['first']);
    const reviewed = Core.review(state, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'offline-answer', at });
    for (const concurrent of [changed, reviewed]) for (const deleteFirst of [true, false]) {
      const deletion = op(state, remove, deleteFirst ? 'a' : 'z');
      const incoming = op(state, concurrent, deleteFirst ? 'z' : 'a');
      const result = J.materialize(seed, [incoming, deletion]);
      assert.equal(result.conflicts.length, 1, 'must expose overlap, never silently merge');
      assert.deepEqual(result, J.materialize(seed, [deletion, incoming]));
      if (deleteFirst) assert(!result.state.entries.some(e => e.id === 'alpha'));
      else assert.deepEqual(result.state.entries.find(e => e.id === 'alpha'), concurrent.entries[0]);
      if (concurrent === reviewed && !deleteFirst) assert.equal(result.state.events.length, 2);
      assert.deepEqual(seed.state, state);
    }
  });
  test(name + ': mode gate refuses legacy, pending and conflict without enabling anything', () => {
    assert.equal(D.info(null).available, false);
    assert.match(D.info({ info: () => ({ mode: 'legacy' }) }).message, /不会自动/);
    assert.throws(() => D.assertJournal({ info: () => ({ mode: 'legacy' }) }), /日志/);
    assert.equal(D.info({ info: () => ({ mode: 'journal', pendingWrite: true }) }).available, false);
    assert.equal(D.info({ info: () => ({ mode: 'journal', issue: 'blocked' }) }).message, 'blocked');
    assert.equal(D.info({ info: () => ({ mode: 'journal', pendingWrite: false, issue: '' }) }).available, true);
  });
}

test('exact main patch injects public host methods and fails on missing/duplicate anchors', async () => {
  const text = patch.main(sources['./main.js']);
  assert(text.includes("const WordDelete = require('./word-delete.js');"));
  assert.throws(() => patch.main(text), /already applied/);
  assert.throws(() => patch.main(''), /Missing/);
  assert.throws(() => patch.main(sources['./main.js'] + sources['./main.js']), /ambiguous/);
  // Execute precisely the patched host fragment; no actual app or filesystem writes.
  const start = text.indexOf('      wordDeleteInfo:'), end = text.indexOf('      record: event', start);
  assert(start > 0 && end > start);
  const D = cardsLoad('./word-delete.js'), Core = cardsLoad('./core.js');
  const plugin = { state: Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' }), sync: { info: () => ({ mode: 'journal' }) } };
  let savedIntent, receiptRetry;
  plugin.transact = async (change, intent) => {
    savedIntent = intent;
    plugin.state = change(plugin.state); return plugin.state;
  };
  const host = new Function('WordDelete', 'return function(){ return {' + text.slice(start, end) + '}; };')(D).call({ plugin });
  const p = D.preview(plugin.state, 'alpha');
  assert(host.wordDeleteInfo().available);
  const receipt = await host.deleteWord('alpha', p.token); assert.deepEqual(receipt, p.receipt);
  assert.deepEqual(savedIntent, ['word-delete', 'alpha', p.token]);
  // SyncHost retries can return an existing receipt without re-running change.
  plugin.transact = async () => plugin.state;
  receiptRetry = await host.deleteWord('alpha', p.token); assert.deepEqual(receiptRetry, receipt);
  plugin.transact = async change => { plugin.state = change(plugin.state); return plugin.state; };
  await host.restoreWord(receipt); assert.equal(plugin.state.entries[0].id, 'alpha');
  plugin.sync.info = () => ({ mode: 'legacy' });
  const fresh = D.preview(plugin.state, 'alpha');
  await assert.rejects(host.deleteWord('alpha', fresh.token), /日志模式/);
  assert.equal(plugin.state.entries.length, 1);
  await assert.rejects(host.deleteWord('beta', fresh.token), /不匹配/);
});

// SyncHost runs against an in-memory Vault and synthetic local checkpoint store.
// No real learning-data paths or data.json are read or written by this harness.
class MemoryVault {
  constructor() { this.rows = new Map(); this.folders = new Map(); this.clock = 0; this.failAfterCreate = false; }
  getName() { return 'Synthetic Word Delete'; }
  getFiles() { return [...this.rows.values()].map(row => row.file); }
  getAbstractFileByPath(p) { return this.rows.get(p)?.file || this.folders.get(p) || null; }
  async createFolder(p) { this.folders.set(p, { path: p, children: [] }); }
  async create(p, text) {
    if (this.rows.has(p)) throw new Error('exists');
    const file = { path: p, stat: { mtime: ++this.clock, size: text.length } };
    this.rows.set(p, { file, text }); return file;
  }
  async read(file) {
    if (this.failAfterCreate && !file.path.includes('/seed-')) { this.failAfterCreate = false; throw new Error('synthetic receipt loss'); }
    return this.rows.get(file.path).text;
  }
  copyFrom(other) { for (const [p, row] of other.rows) if (!this.rows.has(p)) this.rows.set(p, copy(row)); }
}
async function harness(raw, vault = new MemoryVault()) {
  const Core = cardsLoad('./core.js'), { SyncHost } = cardsLoad('./sync-host.js');
  let disk = copy(raw); const writes = [], checkpoints = new Map();
  const plugin = { state: copy(raw), loadData: async () => copy(disk), saveData: async s => { disk = copy(s); writes.push(s); },
    app: { vault, workspace: { getLeavesOfType: () => [] } } };
  const store = { getItem: key => checkpoints.get(key) ?? null, setItem: (key, val) => checkpoints.set(key, val), removeItem: key => checkpoints.delete(key) };
  const sync = new SyncHost(plugin, { store }); plugin.sync = sync;
  await sync.initialize(raw);
  plugin.transact = (change, intent) => sync.transact(change, intent);
  const text = patch.main(sources['./main.js']), start = text.indexOf('      wordDeleteInfo:'), end = text.indexOf('      record: event', start);
  const host = new Function('WordDelete', 'return function(){ return {' + text.slice(start, end) + '}; };')(cardsLoad('./word-delete.js')).call({ plugin });
  return { plugin, sync, vault, writes, host, setDisk: value => { disk = copy(Core.validateState(value)); } };
}
test('actual SyncHost two-device delete survives stale snapshot and unrelated offline word update', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  let raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  raw = Core.addWord(raw, 'beta', { meaning: '其次' });
  raw = Core.review(raw, { id: 'alpha', mode: 'recognition', correct: true, eventId: 'actual-history', at });
  const a = await harness(raw); await a.sync.enable();
  const b = await harness(raw); b.vault.copyFrom(a.vault); await b.sync.refresh();
  const p = D.preview(a.plugin.state, 'alpha'); await a.host.deleteWord('alpha', p.token);
  await b.plugin.transact(s => Core.setAliases(s, 'beta', ['second']), ['aliases', 'beta']);
  a.vault.copyFrom(b.vault); b.vault.copyFrom(a.vault);
  await a.sync.refresh(); await b.sync.refresh();
  assert.equal(a.sync.info().issue, ''); assert.equal(b.sync.info().issue, '');
  assert.deepEqual(a.plugin.state, b.plugin.state);
  assert.equal(a.plugin.state.entries.some(e => e.id === 'alpha'), false);
  assert.deepEqual(a.plugin.state.events, raw.events);
  assert.deepEqual(a.plugin.state.entries[0].acceptedAnswers, ['second']);
  assert.equal(a.writes.length + b.writes.length, 0);
  // Old snapshot remains the original seed; repeatedly arriving unchanged cannot resurrect alpha.
  b.setDisk(raw); await b.sync.refresh(); assert.equal(b.sync.info().issue, '');
  assert.equal(b.plugin.state.entries.some(e => e.id === 'alpha'), false);
  // A genuinely changed legacy snapshot is blocked, never adopted or overwritten.
  b.setDisk(Core.setAliases(raw, 'alpha', ['first'])); await b.sync.refresh();
  assert.match(b.sync.info().issue, /旧版 data.json/);
  assert.equal(b.plugin.state.entries.some(e => e.id === 'alpha'), false);
});
test('actual SyncHost refresh between preview/commit rejects changed confirmation; legacy deletion writes nothing', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  const raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  const a = await harness(raw), p0 = D.preview(a.plugin.state, 'alpha');
  await assert.rejects(a.host.deleteWord('alpha', p0.token), /日志模式/);
  assert.equal(a.writes.length, 0); assert.equal(a.vault.rows.size, 0);
  await a.sync.enable(); const p = D.preview(a.plugin.state, 'alpha');
  const b = await harness(raw); b.vault.copyFrom(a.vault); await b.sync.refresh();
  await b.plugin.transact(s => Core.setAliases(s, 'alpha', ['first']), ['aliases', 'alpha']);
  a.vault.copyFrom(b.vault);
  const rows = a.vault.rows.size;
  await assert.rejects(a.host.deleteWord('alpha', p.token), /已更新/);
  assert.equal(a.vault.rows.size, rows);
  assert.deepEqual(a.plugin.state.entries[0].acceptedAnswers, ['first']);
});
test('actual SyncHost write-receipt loss retries one immutable deletion and still returns usable undo receipt', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  const raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  const a = await harness(raw); await a.sync.enable();
  const p = D.preview(a.plugin.state, 'alpha'); a.vault.failAfterCreate = true;
  await assert.rejects(a.host.deleteWord('alpha', p.token), /synthetic receipt loss/);
  assert.match(a.sync.info().issue, /保存结果待确认/);
  assert.equal(a.sync.info().pendingWrite, true); assert.equal(a.vault.rows.size, 2);
  assert.equal(a.host.wordDeleteInfo().available, false);
  assert.equal(a.host.wordDeleteInfo(['word-delete', 'alpha', p.token]).retry, true);
  assert.equal(a.host.wordDeleteInfo(['word-delete', 'beta', p.token]).available, false);
  assert.equal(a.host.wordDeleteInfo(['word-restore', p.receipt]).available, false);
  const receipt = await a.host.deleteWord('alpha', p.token);
  assert.deepEqual(receipt, p.receipt); assert.equal(a.vault.rows.size, 2);
  assert.equal(a.plugin.state.entries.length, 0); assert.equal(a.writes.length, 0);
  await a.host.restoreWord(receipt);
  assert.deepEqual(a.plugin.state.entries, raw.entries); assert.equal(a.vault.rows.size, 3);
});

test('actual SyncHost restore uncertain write permits only the exact restore intent retry', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  const raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  const a = await harness(raw); await a.sync.enable();
  const p = D.preview(a.plugin.state, 'alpha'), receipt = await a.host.deleteWord('alpha', p.token);
  a.vault.failAfterCreate = true;
  await assert.rejects(a.host.restoreWord(receipt), /synthetic receipt loss/);
  assert.equal(a.vault.rows.size, 3);
  assert.equal(a.host.wordDeleteInfo(['word-restore', receipt]).retry, true);
  assert.equal(a.host.wordDeleteInfo(['word-delete', 'alpha', p.token]).available, false);
  await a.host.restoreWord(receipt);
  assert.equal(a.vault.rows.size, 3);
  assert.deepEqual(a.plugin.state.entries, raw.entries);
});

test('background refresh preserves exact deletion retry lock after pendingWrite moves into receipts', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  const raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  const a = await harness(raw); await a.sync.enable();
  const p = D.preview(a.plugin.state, 'alpha'), intent = ['word-delete', 'alpha', p.token];
  a.vault.failAfterCreate = true;
  await assert.rejects(a.host.deleteWord('alpha', p.token), /synthetic receipt loss/);
  await a.sync.refresh();
  assert.equal(a.sync.info().pendingWrite, false);
  assert.equal(a.plugin.state.entries.length, 0);
  assert.equal(a.sync.receipts.size, 1);
  const info = a.host.wordDeleteInfo(intent);
  assert.equal(info.retry, true); assert.equal(info.available, true); assert.equal(info.pending, false);
  assert.notEqual(a.host.wordDeleteInfo().retry, true);
  assert.notEqual(a.host.wordDeleteInfo(['word-delete', 'beta', p.token]).retry, true);
  const count = a.vault.rows.size;
  const receipt = await a.host.deleteWord('alpha', p.token);
  assert.deepEqual(receipt, p.receipt); assert.equal(a.vault.rows.size, count);
  assert.equal(a.sync.receipts.size, 0);
  assert.notEqual(a.host.wordDeleteInfo(intent).retry, true);
  await a.host.restoreWord(receipt);
  assert.deepEqual(a.plugin.state.entries, raw.entries);
});

test('background refresh preserves exact undo retry lock and consumes receipt without a second restore op', async () => {
  const Core = cardsLoad('./core.js'), D = cardsLoad('./word-delete.js');
  const raw = Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' });
  const a = await harness(raw); await a.sync.enable();
  const p = D.preview(a.plugin.state, 'alpha'), receipt = await a.host.deleteWord('alpha', p.token);
  const intent = ['word-restore', receipt]; a.vault.failAfterCreate = true;
  await assert.rejects(a.host.restoreWord(receipt), /synthetic receipt loss/);
  await a.sync.refresh();
  assert.equal(a.sync.info().pendingWrite, false); assert.equal(a.sync.receipts.size, 1);
  assert.deepEqual(a.plugin.state.entries, raw.entries);
  assert.equal(a.host.wordDeleteInfo(intent).retry, true);
  assert.equal(a.host.wordDeleteInfo(intent).available, true);
  assert.notEqual(a.host.wordDeleteInfo(['word-delete', 'alpha', p.token]).retry, true);
  const count = a.vault.rows.size;
  await a.host.restoreWord(receipt);
  assert.equal(a.vault.rows.size, count); assert.equal(a.sync.receipts.size, 0);
  assert.notEqual(a.host.wordDeleteInfo(intent).retry, true);
});
