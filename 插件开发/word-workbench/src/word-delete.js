(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./sync-core.js'));
  else globalThis.WordWorkbenchDelete = factory(globalThis.WordWorkbenchCore, globalThis.WordWorkbenchSyncCore);
})(function (Core, Journal) {
  'use strict';
  // A deletion is an ordinary v1 journal row removal, NOT a snapshot-only save.
  // The immutable operation retains the original entry in changes[].before.
  // Actual answer events are never removed, rewritten, or synthesized here.
  const LEGACY = '整词删除和恢复需要学习日志模式；请先在现有同步面板核对并启用日志，不会自动修改同步设置。';
  const STALE = '词条或学习数据已更新，请重新打开删除确认；未删除任何词条。';
  const UNDO_STALE = '删除后已有其他保存或词条已重新收录，不能安全即时撤销；请核对原删除日志，不会合并或覆盖。';
  const eventsOf = (state, id) => state.events.filter(event => event.entryId === id);
  function payload(token) {
    if (typeof token !== 'string' || !token) throw new Error('缺少删除确认凭据');
    let value;
    try {
      value = JSON.parse(token);
      if (!value || Object.keys(value).sort().join(',') !== 'entry,events,revision' || !value.entry) throw new Error();
      Core.validateState({ ...Core.freshState(), revision: value.revision, entries: [value.entry], events: value.events });
      if (value.events.some(event => event.entryId !== value.entry.id) || Journal.canonical(value) !== token) throw new Error();
      if (value.revision >= Number.MAX_SAFE_INTEGER) throw new Error();
    } catch (_) { throw new Error('删除确认凭据无效，请重新打开确认'); }
    return value;
  }
  function receipt(token) {
    const value = payload(token);
    return { id: value.entry.id, word: value.entry.word, token, deletedRevision: value.revision + 1 };
  }
  function preview(state, id) {
    Core.validateState(state);
    const entry = state.entries.find(row => row.id === id);
    if (!entry) throw new Error('词条已不存在或已改名，请返回词条本');
    const events = eventsOf(state, id);
    const token = Journal.canonical({ revision: state.revision, entry, events });
    return { id, word: entry.word, senses: entry.senses.length, attempts: events.length, token, receipt: receipt(token) };
  }
  function remove(state, id, token) {
    Core.validateState(state);
    const old = payload(token);
    if (old.entry.id !== id) throw new Error(STALE);
    const index = state.entries.findIndex(row => row.id === id);
    if (index < 0 || state.revision !== old.revision
      || Journal.canonical({ revision: state.revision, entry: state.entries[index], events: eventsOf(state, id) }) !== token) throw new Error(STALE);
    const next = Core.clone(state);
    next.entries.splice(index, 1); next.revision++;
    return Core.validateState(next);
  }
  function restore(state, saved) {
    Core.validateState(state);
    if (!saved || typeof saved !== 'object') throw new Error('缺少即时撤销凭据');
    const original = receipt(saved.token), value = payload(saved.token);
    if (saved.id !== original.id || saved.word !== original.word || saved.deletedRevision !== original.deletedRevision) throw new Error('即时撤销凭据不匹配');
    if (state.revision !== original.deletedRevision || state.entries.some(row => row.id === original.id)
      || !Journal.equal(eventsOf(state, original.id), value.events)) throw new Error(UNDO_STALE);
    const next = Core.clone(state);
    next.entries.push(Core.clone(value.entry)); next.revision++;
    return Core.validateState(next);
  }
  function info(sync, intent) {
    const status = sync?.info?.();
    if (status?.mode !== 'journal') return { available: false, message: LEGACY };
    let intentKey;
    try { if (intent !== undefined) intentKey = Journal.canonical(intent); } catch (_) { /* Unserializable intent cannot retry. */ }
    if (status.pendingWrite) {
      // SyncHost deliberately rejects every different intent while a write is
      // uncertain. Only an already-submitted exact intent may unlock Retry.
      const same = intentKey !== undefined && sync.pendingWrite?.intent === intentKey;
      return { available: same, pending: true, retry: same, message: same
        ? '上次保存结果尚未确认，仅可重试同一操作，不会重复新增记录。'
        : '上次保存结果尚未确认，请先重试并确认原操作。' };
    }
    // A background refresh can verify the written op before the originating UI
    // receives its result. SyncHost then moves pendingWrite into receipts. Keep
    // the original UI token locked until its exact transact retry consumes that
    // receipt; otherwise Cancel could falsely promise to retain a deleted word.
    if (intentKey !== undefined && sync.receipts?.has(intentKey)) {
      return { available: !status.issue, pending: false, retry: true,
        message: status.issue || '上次记录已保存，请重试确认原操作结果；不会重复新增记录。' };
    }
    if (status.issue) return { available: false, message: status.issue };
    return { available: true, message: '删除仅移出词条本和复习队列，保留实际作答历史与原始日志；仅提供本窗口即时撤销，其他保存后可能失效。' };
  }
  function assertJournal(sync) {
    // Invoked inside transact after its refresh. Pending-write retries may bypass
    // this callback by design; SyncHost replays the exact already-written op.
    const status = info(sync);
    if (!status.available) throw new Error(status.message);
  }
  return { preview, receipt, remove, restore, info, assertJournal };
});
