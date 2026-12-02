'use strict';
// Public Obsidian Vault APIs + Web APIs only. No sync-service or filesystem internals.
const Core = require('./core.js');
const Journal = require('./sync-core.js');
const { createMaterializer } = require('./sync-materializer.js');
const ROOT = '90-助手区/单词插件/学习数据';
const PREFIX = '# 英语学习同步记录\n\n<!-- word-workbench-journal-v1: immutable -->\n\n```json\n';
const SUFFIX = '\n```\n';
const names = /^(seed-[a-f0-9]{64}|op-[a-f0-9]{32}|resolve-[a-f0-9]{32})\.md$/;
const clone = value => Core.clone(value);
function encode(record) { return PREFIX + JSON.stringify(record) + SUFFIX; }
function decode(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX) || !text.endsWith(SUFFIX)) throw new Error('同步记录不完整或被编辑，原文件未覆盖');
  const record = JSON.parse(text.slice(PREFIX.length, -SUFFIX.length));
  if (!record || typeof record !== 'object') throw new Error('同步记录格式无效');
  return record;
}
function randomId(prefix) {
  if (!globalThis.crypto?.getRandomValues) throw new Error('当前环境缺少安全随机数；未写入同步记录');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return prefix + Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}
async function seedId(state) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') throw new Error('当前环境缺少 Web Crypto；未启用日志');
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(Journal.canonical(state)));
  return 'seed-' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}
// In legacy mode accept only provably additive snapshots. Revision alone is NOT causality.
function safeLegacySuccessor(current, incoming) {
  try {
    const known = new Map(current.events.map(event => [event.id, event]));
    for (const event of current.events) if (!incoming.events.some(row => Journal.equal(row, event))) return false;
    let expected = clone(current);
    for (const event of incoming.events) if (!known.has(event.id)) {
      expected = Core.review(expected, { id: event.entryId, mode: event.mode, correct: event.correct,
        typed: event.typed, grade: event.grade ?? (event.correct ? 3 : 1), eventId: event.id, at: event.at });
    }
    const contains = (old, next, key = '') => {
      if (key === 'revision') return true;
      if (Journal.equal(old, next)) return true;
      if (Array.isArray(old) && Array.isArray(next)) return old.every(row => next.some(value => Journal.equal(row, value)));
      if (old && next && typeof old === 'object' && typeof next === 'object' && !Array.isArray(old) && !Array.isArray(next))
        return Object.keys(old).every(k => Object.prototype.hasOwnProperty.call(next, k) && contains(old[k], next[k], k));
      return false;
    };
    return incoming.revision >= current.revision && contains(expected, incoming);
  } catch (_) { return false; }
}
class SyncHost {
  constructor(plugin, options = {}) {
    this.plugin = plugin; this.vault = plugin.app.vault;
    this.materialize = createMaterializer(Journal);
    this.store = options.store ?? globalThis.localStorage;
    this.key = 'word-workbench-journal-v1:' + (this.vault.getName?.() || 'Study');
    this.mode = 'legacy'; this.issue = ''; this.seed = null; this.records = []; this.result = null;
    this.changeVersion = 0;
    this.cache = new Map(); this.seen = new Map(); this.dirty = new Set(); this.pendingWrite = null;
    this.receipts = new Map(); this.queue = Promise.resolve(); this.timer = null; this.closed = false;
    this.notify = options.notify || (() => {});
  }
  enqueue(fn) {
    const job = this.queue.then(() => { if (this.closed) throw new Error('插件已关闭，未继续保存'); return fn(); });
    this.queue = job.catch(() => {}); return job;
  }
  async initialize(raw) {
    this.legacy = raw == null ? null : clone(Core.validateState(raw));
    this.plugin.state = this.legacy == null ? Core.freshState() : clone(this.legacy);
    try { await this._refresh(); } catch (error) { this.issue = error.message; }
  }
  checkpoint() {
    if (!this.store || typeof this.store.getItem !== 'function' || typeof this.store.setItem !== 'function')
      throw new Error('无法使用本机检查点存储；未启用日志');
    const text = this.store.getItem(this.key);
    if (text == null) return null;
    const value = JSON.parse(text);
    if (!value || typeof value.root !== 'string' || !Array.isArray(value.heads)) throw new Error('本机同步检查点损坏，未自动重置');
    return value;
  }
  saveCheckpoint(root, heads) { this.checkpoint(); this.store.setItem(this.key, JSON.stringify({ root, heads })); }
  files() {
    return this.vault.getFiles().filter(file => file.path.startsWith(ROOT + '/')).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }
  stamp(file) { return [file.path, file.stat?.mtime, file.stat?.size].join('|'); }
  async scan() {
    const scanVersion = this.changeVersion;
    const files = this.files(), stamps = files.map(file => this.stamp(file)), records = [], texts = new Map();
    for (const file of files) {
      const name = file.path.slice(ROOT.length + 1);
      if (!names.test(name)) throw new Error('学习数据中有未知或冲突副本：' + name + '；请核对，未忽略');
      const stamp = this.stamp(file), old = this.cache.get(file.path);
      const text = old && old.stamp === stamp && !this.dirty.has(file.path) ? old.text : await this.vault.read(file);
      const cachedRecord = old && old.text === text && old.record;
      const record = cachedRecord || decode(text);
      if (name !== record.id + '.md') throw new Error('同步记录编号与文件名不一致：' + name);
      if (record.kind === 'seed' && !cachedRecord && record.id !== await seedId(record.state)) throw new Error('同步基线校验不一致：' + name);
      if (this.seen.has(file.path) && this.seen.get(file.path) !== text) throw new Error('已接收的不可变记录被改写：' + name);
      texts.set(file.path, text); records.push(record); this.cache.set(file.path, { stamp, text, record });
    }
    if (scanVersion !== this.changeVersion || !Journal.equal(stamps, this.files().map(file => this.stamp(file))))
      throw new Error('同步记录仍在到达，请稍后刷新；保留当前输入');
    for (const path of this.seen.keys()) if (!texts.has(path)) throw new Error('已接收的同步记录被删除或移动，未退回旧进度：' + path.slice(ROOT.length + 1));
    this.dirty.clear(); return { records, texts };
  }
  async raw() { const raw = await this.plugin.loadData(); return raw == null ? null : clone(Core.validateState(raw)); }
  async _refresh() {
    const raw = await this.raw(), scan = await this.scan();
    const seeds = scan.records.filter(record => record.kind === 'seed'), ops = scan.records.filter(record => record.kind !== 'seed');
    const checkpoint = this.store?.getItem ? this.checkpoint() : null;
    if (!seeds.length) {
      if (ops.length || checkpoint || this.mode === 'journal') throw new Error('同步基线尚未到达或已丢失；未退回旧数据');
      const next = raw == null ? Core.freshState() : clone(raw);
      if (!Journal.equal(next, this.plugin.state) && !safeLegacySuccessor(this.plugin.state, next))
        throw new Error('旧数据文件存在不能安全合并的变更，已保留当前输入和内存状态；未覆盖文件。请先核对两端记录');
      this.legacy = raw == null ? null : clone(raw); this.plugin.state = next; this.issue = ''; return;
    }
    if (seeds.length !== 1) throw new Error('出现多份不同学习基线，已保留全部记录；需要核对来源，不能自动选一份');
    const seed = seeds[0];
    if (checkpoint && checkpoint.root !== seed.id) throw new Error('同步基线与本机检查点不同，未替换进度');
    const ids = new Set(scan.records.map(record => record.id));
    if (checkpoint?.heads.some(id => !ids.has(id))) throw new Error('本机曾确认的最新记录尚未到达或丢失，未退回旧进度');
    if (raw != null && !Journal.equal(raw, seed.state)) throw new Error('旧版 data.json 与日志基线不同；可能有旧设备仍在保存。请先保留并核对旧文件，不会自动覆盖任一方');
    if (this.mode === 'legacy' && this.legacy != null && !Journal.equal(this.legacy, seed.state)) throw new Error('本机旧进度与收到的基线不同；未丢弃本机记录，请先核对');
    const result = this.materialize(seed, ops);
    if (result.pending?.length) throw new Error('同步记录缺少前置依赖，等待到齐后刷新；未加载半份进度');
    if (result.rejected?.length) throw new Error('同步记录不能安全应用：' + result.rejected[0].reason);
    this.saveCheckpoint(seed.id, result.heads);
    this.seed = seed; this.records = ops; this.result = result; this.mode = 'journal'; this.legacy = raw == null ? null : clone(raw);
    this.seen = scan.texts; this.plugin.state = Core.validateState(result.state);
    if (this.pendingWrite && ids.has(this.pendingWrite.record.id)) {
      if (this.pendingWrite.intent != null && result.applied.includes(this.pendingWrite.record.id))
        this.receipts.set(this.pendingWrite.intent, this.pendingWrite.record.id);
      this.pendingWrite = null;
    }
    this.issue = result.conflicts.length ? '存在真实修改冲突；双方原始变更都已保留，请在下方核对处理' : '';
  }
  updateUI() {
    if (this.plugin.dictionary) this.plugin.dictionary = new Core.Dictionary(path => this.plugin.readText(path), this.plugin.state.settings);
    for (const leaf of this.plugin.app.workspace.getLeavesOfType('word-workbench-view')) {
      const ui = leaf.view?.ui;
      // Do not rebuild the active answer form under the learner's cursor/IME.
      if (ui?.onSyncUpdate) ui.onSyncUpdate();
    }
  }
  refresh() { return this.enqueue(async () => {
    try { await this._refresh(); } catch (error) { this.issue = error.message; }
    this.updateUI(); return this.info();
  }); }
  changed(file, oldPath) {
    for (const path of [typeof file === 'string' ? file : file?.path, oldPath]) if (path === ROOT || path?.startsWith(ROOT + '/')) this.dirty.add(path);
    if (!this.dirty.size || this.closed) return;
    this.changeVersion++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.refresh(); }, 300);
  }
  async ensureFolder() {
    let path = '';
    for (const part of ROOT.split('/')) {
      path = path ? path + '/' + part : part;
      const existing = this.vault.getAbstractFileByPath(path);
      if (existing && !Array.isArray(existing.children)) throw new Error('学习数据路径被同名文件占用：' + path);
      if (!existing) { try { await this.vault.createFolder(path); } catch (error) { if (!Array.isArray(this.vault.getAbstractFileByPath(path)?.children)) throw error; } }
    }
  }
  async writeOnce(record) {
    const path = ROOT + '/' + record.id + '.md', text = encode(record);
    let file = this.vault.getAbstractFileByPath(path);
    if (!file) {
      try { file = await this.vault.create(path, text); }
      catch (error) {
        file = this.vault.getAbstractFileByPath(path);
        if (!file) throw error;
      }
    }
    const actual = await this.vault.read(file);
    if (actual !== text) throw new Error('同步记录保存后不一致，未覆盖已有文件');
    this.dirty.add(path); return record;
  }
  enable() { return this.enqueue(async () => {
    await this._refresh();
    if (this.mode === 'journal') return this.info();
    if (this.issue) throw new Error(this.issue);
    this.checkpoint();
    // Probe actual writes (quota/private-mode can expose methods but deny setItem).
    this.store.setItem(this.key + ':probe', '1'); this.store.removeItem?.(this.key + ':probe');
    const state = clone(this.plugin.state), id = await seedId(state), seed = Journal.makeSeed(state, id);
    await this.ensureFolder(); await this.writeOnce(seed); await this._refresh(); this.updateUI(); return this.info();
  }); }
  transact(change, intent) { return this.enqueue(async () => {
    const token = intent === undefined ? null : Journal.canonical(clone(intent));
    if (this.receipts.has(token)) {
      await this._refresh();
      if (this.issue) throw new Error(this.issue);
      const id = this.receipts.get(token); this.receipts.delete(token);
      if (this.result?.applied.includes(id)) return this.plugin.state;
    }
    if (this.pendingWrite) {
      if (token == null || token !== this.pendingWrite.intent) throw new Error('上次保存结果尚未确认，请先重试同一操作；当前输入未丢弃');
      const pending = this.pendingWrite;
      await this.writeOnce(pending.record);
      await this._refresh();
      if (this.result?.conflicts.length || this.result?.rejected.length) throw new Error('上次记录已落盘但有冲突，请先处理');
      this.receipts.delete(token); this.pendingWrite = null; this.updateUI(); return this.plugin.state;
    }
    try { await this._refresh(); } catch (error) { this.issue = error.message; this.updateUI(); throw error; }
    if (this.issue) throw new Error(this.issue);
    const before = clone(this.plugin.state), after = clone(Core.validateState(change(clone(before))));
    const sameBefore = clone(before), sameAfter = clone(after); delete sameBefore.revision; delete sameAfter.revision;
    if (Journal.equal(sameBefore, sameAfter)) return this.plugin.state;
    if (this.mode === 'legacy') {
      await this.plugin.saveData(after); this.legacy = clone(after); this.plugin.state = after; this.updateUI(); return after;
    }
    const record = Journal.makeOperation(before, after, { id: randomId('op-'), root: this.seed.id,
      parents: this.result.heads, at: new Date().toISOString() });
    this.pendingWrite = { record, intent: token };
    try { await this.writeOnce(record); await this._refresh(); }
    catch (error) { this.issue = '保存结果待确认：' + error.message + '；请重试同一操作，不要重复新增'; throw error; }
    if (this.result.conflicts.length || this.result.rejected.length) throw new Error('记录已保存但发现冲突，请核对后处理；不要重复提交');
    this.receipts.delete(token); this.pendingWrite = null; this.updateUI(); return this.plugin.state;
  }); }
  resolve(target, choice, expectedToken) { return this.enqueue(async () => {
    if (this.pendingWrite) throw new Error('请先重试并确认上次保存，再处理冲突');
    await this._refresh();
    if (!this.seed || !this.result.conflicts.some(conflict => conflict.opId === target)) throw new Error('该冲突已变化，请刷新后重新核对');
    const current = this.info().conflicts.find(conflict => conflict.opId === target);
    if (!expectedToken || current.token !== expectedToken) throw new Error('冲突内容已更新，请重新展开核对，不会应用旧选择');
    const record = Journal.makeResolution({ id: randomId('resolve-'), root: this.seed.id, parents: this.result.heads,
      at: new Date().toISOString(), target, choice });
    const preview = Journal.materialize(this.seed, [...this.records, record]);
    if (preview.conflicts.some(conflict => conflict.opId === record.id))
      throw new Error('这个选择不能安全应用，可能覆盖并发作答或依赖未解决冲突；未写入选择。请先保留已合入版本，再重新核对修改');
    await this.writeOnce(record); await this._refresh(); this.updateUI(); return this.info();
  }); }
  info() {
    const conflicts = this.result?.conflicts || [];
    const atPath = path => {
      let value = this.plugin.state;
      for (const key of path) {
        if (typeof key === 'string') { if (!value || !Object.prototype.hasOwnProperty.call(value, key)) return { exists: false }; value = value[key]; }
        else { if (!Array.isArray(value)) return { exists: false }; value = value.find(row => row.id === key.id); if (value === undefined) return { exists: false }; }
      }
      return { exists: true, value: clone(value) };
    };
    return { mode: this.mode, root: ROOT, issue: this.issue, pendingWrite: Boolean(this.pendingWrite),
      records: this.records.length, conflicts: conflicts.map(conflict => {
        const record = clone(this.records.find(record => record.id === conflict.opId) || {});
        const comparison = (record.changes || []).map(change => ({ path: change.path, base: change.before, current: atPath(change.path), incoming: change.after }));
        return { ...clone(conflict), record, comparison, token: Journal.canonical({ conflict, comparison }) };
      }),
      localOnly: true, rollbackWarning: this.mode === 'journal' };
  }
  close() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
}
module.exports = { SyncHost, ROOT, encode, decode, safeLegacySuccessor, seedId };
