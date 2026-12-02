'use strict';
// Independent synthetic-host tests. No Obsidian instance, disk data, or Sync settings.
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.crypto ??= require('node:crypto').webcrypto;
const Core = require('../src/core.js');
const Journal = require('../src/sync-core.js');
const { SyncHost, ROOT, encode, seedId } = require('../src/sync-host.js');
const copy = x => JSON.parse(JSON.stringify(x));
const AT = '2026-01-01T12:00:00.000Z';
const opId = n => 'op-' + n.toString(16).padStart(32, '0');
function baseline() { return Core.addWord(Core.freshState(), 'sample', { pos: 'n.', meaning: '样本' }); }
function review(state, id = 'event-1') {
  return Core.review(state, { id: state.entries[0].id, mode: 'recognition', correct: true, grade: 3, eventId: id, at: AT });
}
function memoryStore() {
  const data = new Map();
  return { data, writes: 0, getItem: k => data.get(k) ?? null, setItem(k, v) { this.writes++; data.set(k, v); } };
}
function harness(raw = baseline(), store = memoryStore()) {
  const files = new Map(), folders = new Map(), writes = [], hook = {};
  let clock = 1, disk = raw == null ? null : copy(raw);
  const put = (path, text) => {
    const file = { path, extension: 'md', stat: { mtime: ++clock, size: text.length }, text };
    files.set(path, file); return file;
  };
  const vault = {
    getName: () => 'synthetic-only',
    getFiles: () => [...files.values()].map(f => ({ path: f.path, extension: f.extension, stat: { ...f.stat } })),
    getAbstractFileByPath: path => files.get(path) || folders.get(path) || null,
    async read(file) {
      if (hook.read) await hook.read(file.path);
      const current = files.get(file.path); if (!current) throw new Error('synthetic missing file'); return current.text;
    },
    async create(path, text) {
      writes.push({ type: 'create', path });
      if (hook.beforeCreate) await hook.beforeCreate(path, text);
      if (files.has(path)) throw new Error('synthetic exists');
      const file = put(path, text);
      if (hook.afterCreate) await hook.afterCreate(path, text);
      return file;
    },
    async createFolder(path) { writes.push({ type: 'mkdir', path }); folders.set(path, { path, children: [] }); }
  };
  const plugin = { app: { vault, workspace: { getLeavesOfType: () => [] } }, state: raw == null ? Core.freshState() : copy(raw),
    async loadData() { return disk == null ? null : copy(disk); },
    async saveData(value) { writes.push({ type: 'legacy-save' }); disk = copy(value); }
  };
  const host = new SyncHost(plugin, { store });
  return { host, plugin, files, store, writes, hook, put, raw: () => copy(disk), setRaw(v) { disk = v == null ? null : copy(v); },
    add(record, name = record.id + '.md') { put(ROOT + '/' + name, encode(record)); },
    async init() { await host.initialize(disk); return this; },
    async enable() { await this.init(); await host.enable(); return this; }
  };
}
async function seedFor(state) { return Journal.makeSeed(state, await seedId(state)); }
function operation(seed, before, after, n = 1, parents = [seed.id]) {
  return Journal.makeOperation(before, after, { id: opId(n), root: seed.id, parents, at: AT });
}
function assertPaused(h, pattern) { assert.match(h.host.info().issue, pattern); }

test('startup in legacy mode performs no Vault writes and no saveData', async () => {
  const h = await harness().init();
  assert.deepEqual(h.writes, []); assert.equal(h.host.info().mode, 'legacy');
});
test('startup adopts complete journal without creating a file or changing legacy state', async () => {
  const raw = baseline(), h = harness(raw), seed = await seedFor(raw);
  h.add(seed); h.add(operation(seed, raw, review(raw)));
  await h.init();
  assert.equal(h.host.info().mode, 'journal'); assert.equal(h.plugin.state.events.length, 1);
  assert.deepEqual(h.writes, []); assert.deepEqual(h.raw(), raw);
});
test('op-before-seed blocks writes rather than using an empty legacy fallback', async () => {
  const raw = baseline(), seed = await seedFor(raw), h = harness(null);
  h.add(operation(seed, raw, review(raw))); await h.init();
  assertPaused(h, /基线/); assert.equal(h.plugin.state.entries.length, 0);
  await assert.rejects(h.host.transact(s => Core.addTopic(s, 'must-not-save'), ['test-topic']), /基线/);
  assert.deepEqual(h.writes, []);
});
test('mismatching legacy data is preserved when a foreign seed arrives', async () => {
  const raw = baseline(), foreign = Core.addTopic(raw, 'foreign'), h = harness(raw);
  h.add(await seedFor(foreign)); await h.init();
  assertPaused(h, /data.json|旧进度/); assert.deepEqual(h.plugin.state, raw); assert.deepEqual(h.raw(), raw); assert.deepEqual(h.writes, []);
});
test('fresh null legacy adopts a seeded populated library without migration writes', async () => {
  const h = harness(null), seed = await seedFor(baseline()); h.add(seed); await h.init();
  assert.equal(h.host.info().mode, 'journal'); assert.equal(h.plugin.state.entries.length, 1); assert.deepEqual(h.writes, []);
});
test('missing dependency arrival preserves last good state until all ancestors arrive', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state), seed = h.host.seed;
  const one = operation(seed, before, review(before), 1), next = review(before), two = operation(seed, next, review(next, 'event-2'), 2, [one.id]);
  h.add(two); await h.host.refresh(); assertPaused(h, /前置依赖/); assert.deepEqual(h.plugin.state, before);
  h.add(one); await h.host.refresh(); assert.equal(h.host.info().issue, ''); assert.equal(h.plugin.state.events.length, 2);
  assert.equal(h.plugin.state.entries[0].progress.recognition.reviews, 2);
});
test('same logical review duplicated in independent op files counts only once', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state), after = review(before);
  h.add(operation(h.host.seed, before, after, 1)); h.add(operation(h.host.seed, before, after, 2));
  await h.host.refresh(); assert.equal(h.host.info().issue, ''); assert.equal(h.plugin.state.events.length, 1);
  assert.equal(h.plugin.state.entries[0].progress.recognition.reviews, 1);
  await h.host.refresh(); assert.equal(h.plugin.state.events.length, 1);
});
test('known immutable operation deletion pauses and preserves materialized work', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state), op = operation(h.host.seed, before, review(before));
  h.add(op); await h.host.refresh(); const good = copy(h.plugin.state);
  h.files.delete(ROOT + '/' + op.id + '.md'); await h.host.refresh();
  assertPaused(h, /删除|移动/); assert.deepEqual(h.plugin.state, good);
});
test('known immutable operation tampering is not accepted on changed stat', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state), op = operation(h.host.seed, before, review(before));
  h.add(op); await h.host.refresh(); const good = copy(h.plugin.state);
  const tampered = copy(op); tampered.at = '2027-01-01T00:00:00.000Z'; h.add(tampered); await h.host.refresh();
  assertPaused(h, /改写/); assert.deepEqual(h.plugin.state, good);
});
test('Sync conflict-copy filename is surfaced, not skipped', async () => {
  const h = await harness().enable(); h.add(h.host.seed, h.host.seed.id + ' (conflict).md');
  await h.host.refresh(); assertPaused(h, /未知|冲突副本/);
});
test('durable create then thrown error is confirmed by exact readback without duplicate review', async () => {
  const h = await harness().enable(); h.hook.afterCreate = path => { if (path.includes('/op-')) throw new Error('lost completion'); };
  await h.host.transact(s => review(s), ['review', 'event-1']);
  assert.equal(h.plugin.state.events.length, 1); assert.equal(h.host.info().pendingWrite, false);
  assert.equal(h.writes.filter(w => /\/op-/.test(w.path || '')).length, 1);
});
test('failed create before durable write retains identical op identity for same-intent retry', async () => {
  const h = await harness().enable(); let fail = true;
  h.hook.beforeCreate = path => { if (fail && path.includes('/op-')) throw new Error('offline disk'); };
  await assert.rejects(h.host.transact(s => review(s), ['review', 'event-1']), /offline disk/);
  assert.equal(h.plugin.state.events.length, 0); assert.equal(h.host.info().pendingWrite, true);
  fail = false; await h.host.transact(s => review(s), ['review', 'event-1']);
  const paths = h.writes.filter(w => /\/op-/.test(w.path || '')).map(w => w.path);
  assert.equal(new Set(paths).size, 1); assert.equal(h.plugin.state.events.length, 1);
});
test('durable op with failed readback keeps same id and no duplicate on retry', async () => {
  const h = await harness().enable(); let fail = true;
  h.hook.read = path => { if (fail && path.includes('/op-')) throw new Error('read unavailable'); };
  await assert.rejects(h.host.transact(s => review(s), ['review', 'event-1']), /read unavailable/);
  assert.equal(h.plugin.state.events.length, 0); fail = false;
  await h.host.transact(s => review(s), ['review', 'event-1']);
  assert.equal(h.plugin.state.events.length, 1); assert.equal(h.writes.filter(w => /\/op-/.test(w.path || '')).length, 1);
});
test('pending write prevents a different intent from creating another operation', async () => {
  const h = await harness().enable(); h.hook.beforeCreate = path => { if (path.includes('/op-')) throw new Error('write blocked'); };
  await assert.rejects(h.host.transact(s => review(s), ['review', 'event-1']));
  const count = h.writes.length;
  await assert.rejects(h.host.transact(s => Core.addTopic(s, 'other'), ['topic', 'other']), /同一操作|上次/);
  assert.equal(h.writes.length, count); assert.equal(h.plugin.state.events.length, 0);
});
test('persisted checkpoint missing its confirmed head blocks after restart', async () => {
  const h = await harness().enable(); await h.host.transact(s => review(s), ['review', 'event-1']);
  const store = h.store, h2 = harness(h.raw(), store); h2.add(h.host.seed); await h2.init();
  assertPaused(h2, /最新记录/); assert.equal(h2.plugin.state.events.length, 0); assert.deepEqual(h2.writes, []);
});
test('different incompatible seed files are never resolved by filename ordering', async () => {
  const h = harness(); h.add(await seedFor(baseline())); h.add(await seedFor(Core.addTopic(baseline(), 'other'))); await h.init();
  assertPaused(h, /多份/); assert.deepEqual(h.writes, []);
});
test('journal preflight rejects unseen old-device data.json write before writing op', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state), count = h.writes.length;
  const oldDevice = review(h.raw(), 'old-device'); h.setRaw(oldDevice);
  await assert.rejects(h.host.transact(s => Core.addTopic(s, 'new'), ['topic', 'new']), /data.json/);
  assert.equal(h.writes.length, count); assert.deepEqual(h.raw(), oldDevice); assert.deepEqual(h.plugin.state, before);
});
test('legacy preflight accepts equivalent raw callback but rejects divergent rewrite', async () => {
  const h = await harness().init(); await h.host.refresh(); assert.equal(h.host.info().issue, '');
  const external = baseline(); external.settings.ignoreCase = !external.settings.ignoreCase; external.revision++;
  h.setRaw(external); await assert.rejects(h.host.transact(s => Core.addTopic(s, 'new'), ['topic', 'new']), /安全合并/);
  assert.deepEqual(h.writes, []); assert.deepEqual(h.raw(), external);
});
test('unapplied conflicted local op must not become a successful same-intent receipt', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state);
  const setLimit = (s, n) => { const next = copy(s); next.settings.dailyNewLimit = n; next.revision++; return next; };
  let injected = false;
  h.hook.beforeCreate = path => {
    if (!injected && path.includes('/op-')) { injected = true; h.add(operation(h.host.seed, before, setLimit(before, 22), 99)); }
  };
  const change = s => setLimit(s, 11), intent = ['settings-limit', 11];
  await assert.rejects(h.host.transact(change, intent), /冲突/);
  assert.equal(h.plugin.state.settings.dailyNewLimit, 22);
  await assert.rejects(h.host.transact(change, intent), /冲突/);
  assert.equal(h.plugin.state.settings.dailyNewLimit, 22);
});
test('background confirmation of previously ambiguous write acknowledges retry without extra operation', async () => {
  const h = await harness().enable(); let fail = true;
  h.hook.read = path => { if (fail && path.includes('/op-')) throw new Error('temporarily unreadable'); };
  await assert.rejects(h.host.transact(s => review(s), ['review', 'event-1']));
  fail = false; await h.host.refresh(); const count = h.writes.length;
  await h.host.transact(s => review(s), ['review', 'event-1']);
  assert.equal(h.writes.length, count); assert.equal(h.plugin.state.events.length, 1);
});
test('quota-denied checkpoint store prevents any migration file or folder write', async () => {
  const store = memoryStore(); store.setItem = () => { throw new Error('QuotaExceededError'); };
  const h = await harness(baseline(), store).init();
  await assert.rejects(h.host.enable(), /QuotaExceeded/);
  assert.deepEqual(h.writes, []); assert.equal(h.host.info().mode, 'legacy');
});
test('journal root rename event is watched without rebuilding active learning DOM', async () => {
  const h = await harness().enable(); let renders = 0, statusUpdates = 0;
  h.plugin.app.workspace.getLeavesOfType = () => [{ view: { ui: { render() { renders++; }, onSyncUpdate() { statusUpdates++; } } } }];
  h.files.clear(); h.host.changed({ path: ROOT + '-moved', children: [] }, ROOT);
  assert.notEqual(h.host.timer, null); clearTimeout(h.host.timer); h.host.timer = null;
  await h.host.refresh(); assertPaused(h, /基线|删除/); assert.equal(renders, 0); assert.equal(statusUpdates, 1);
});
test('conflict resolution rejects stale displayed comparison before creating a resolution', async () => {
  const h = await harness().enable(), before = copy(h.plugin.state);
  const setLimit = n => { const s = copy(before); s.settings.dailyNewLimit = n; s.revision++; return s; };
  h.add(operation(h.host.seed, before, setLimit(22), 1));
  h.add(operation(h.host.seed, before, setLimit(11), 2));
  await h.host.refresh(); const conflict = h.host.info().conflicts.find(c => c.opId === opId(2));
  assert.ok(conflict); h.add(operation(h.host.seed, before, setLimit(33), 0));
  const writes = h.writes.length;
  await assert.rejects(h.host.resolve(conflict.opId, 'incoming', conflict.token), /内容已更新/);
  assert.equal(h.writes.length, writes); assert.equal(h.plugin.state.settings.dailyNewLimit, 33);
  const latest = h.host.info().conflicts.find(c => c.opId === opId(2));
  assert.notEqual(latest.token, conflict.token);
});
