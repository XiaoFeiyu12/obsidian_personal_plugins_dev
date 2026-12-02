'use strict';
// Synthetic fixtures only. No Obsidian, user state, or filesystem writes.
const test = require('node:test'), assert = require('node:assert/strict');
const { candidate, legacy } = require('./cycle-fixture.cjs');
const load = candidate(), Core = load('./core.js'), Journal = load('./sync-core.js');
const Host = load('./sync-host.js'), oldLoad = legacy(), OldCore = oldLoad('./core.js'), OldJournal = oldLoad('./sync-core.js');
const copy = x => JSON.parse(JSON.stringify(x));
const AT = '2026-01-01T12:00:00.000Z', LATER = '2026-01-05T12:00:00.000Z';
function initial(C = Core) { return C.addWord(C.freshState(), 'alpha', { pos: 'n.', meaning: '\u5f00\u59cb' }); }
function action(id, extra = {}) { return { id: 'alpha', mode: 'recognition', correct: true, grade: 3, typed: '', eventId: id, at: AT, ...extra }; }
function v2(id, extra = {}) { return action(id, { scheduler: 'cycle-v2', supplemental: false, explicitForget: false, ...extra }); }
function op(before, a, id, parents = ['root']) {
  const after = Core.review(before, a);
  return Journal.makeOperation(before, after, { id, root: 'root', parents, at: a.at });
}
function result(s, ops) { return Journal.materialize(Journal.makeSeed(s, 'root'), ops); }

test('cycle sync: old unversioned operation and replay remain identical to installed core', () => {
  const s = initial(), a = action('old'), oldAfter = OldCore.review(s, a);
  assert.deepEqual(Core.review(s, a), oldAfter);
  const opts = { id: 'old-op', root: 'root', parents: ['root'], at: AT };
  const oldOp = OldJournal.makeOperation(s, oldAfter, opts);
  assert.deepEqual(Journal.makeOperation(s, Core.review(s, a), opts), oldOp);
  assert.deepEqual(result(s, [oldOp]), OldJournal.materialize(OldJournal.makeSeed(s, 'root'), [oldOp]));
});

test('cycle sync: v2 is semantic review, schema2 fences old snapshots, seeds and journal actions', () => {
  const s = initial(), a = v2('v2'), o = op(s, a, 'v2-op'), next = Core.review(s, a);
  assert.equal(o.kind, 'review'); assert.equal(o.action.supplemental, false); assert.equal(o.action.explicitForget, false);
  assert.equal(next.schema, 2); assert.equal(result(s, [o]).state.schema, 2);
  assert.throws(() => OldCore.validateState(next));
  assert.throws(() => OldJournal.makeSeed(next, 'root'));
  assert.throws(() => OldJournal.materialize(OldJournal.makeSeed(s, 'root'), [o]));
});

test('cycle sync: unsupported algorithm and malformed intent fail closed', () => {
  const s = initial(), o = op(s, v2('v2'), 'v2-op');
  assert.throws(() => Core.review(s, v2('x', { scheduler: 'future-v99' })));
  const bad = copy(o); bad.action.scheduler = 'future-v99'; assert.throws(() => result(s, [bad]));
  const incomplete = copy(o); delete incomplete.action.supplemental; assert.throws(() => result(s, [incomplete]));
  const state = Core.review(s, v2('v2'));
  state.entries[0].progress.recognition.scheduler = 'future-v99'; assert.throws(() => Core.validateState(state));
  const unknownEvent = Core.review(s, v2('v2'));
  unknownEvent.events[0].scheduler = 'future-v99'; assert.throws(() => Core.validateState(unknownEvent));
});

test('cycle sync: concurrent normal and supplemental preserve attempts without compounded scheduling', () => {
  const s = Core.review(initial(), v2('base')), baseProgress = copy(s.entries[0].progress.recognition);
  const normal = op(s, v2('normal', { at: LATER }), 'normal-op');
  const supplement = op(s, v2('supplement', { supplemental: true, correct: false, grade: 1, at: LATER }), 'supplement-op');
  assert.equal(supplement.kind, 'review');
  const r = result(s, [supplement, normal, supplement]), reverse = result(s, [normal, supplement]);
  assert.deepEqual(r, reverse); assert.equal(r.conflicts.length, 0); assert.equal(r.state.events.length, 3);
  assert.deepEqual(r.state.entries[0].progress.recognition, Core.review(s, normal.action).entries[0].progress.recognition);
  assert.deepEqual(result(s, [supplement]).state.entries[0].progress.recognition, baseProgress);
});

test('cycle sync: two supplements and two directions remain independent under reorder and duplicate records', () => {
  let s = Core.review(initial(), v2('base-r'));
  s = Core.review(s, v2('base-s', { mode: 'spelling', typed: 'alpha' }));
  const a = op(s, v2('supp-a', { supplemental: true, correct: false, grade: 1 }), 'a');
  const b = op(s, v2('supp-b', { mode: 'spelling', typed: 'alpha', supplemental: true }), 'b');
  const r = result(s, [b, a, a]); assert.equal(r.conflicts.length, 0); assert.equal(r.state.events.length, 4);
  assert.deepEqual(r.state.entries[0].progress, s.entries[0].progress); assert.deepEqual(r, result(s, [a, b]));
  const normalR = op(s, v2('later-r', { at: LATER }), 'normal-r');
  const normalS = op(s, v2('later-s', { mode: 'spelling', typed: 'alpha', at: LATER }), 'normal-s');
  const both = result(s, [normalS, normalR]); assert.equal(both.conflicts.length, 0);
  assert.deepEqual(both.state.entries[0].progress.recognition, Core.review(s, normalR.action).entries[0].progress.recognition);
  assert.deepEqual(both.state.entries[0].progress.spelling, Core.review(s, normalS.action).entries[0].progress.spelling);
});

test('cycle sync: mixed legacy/v2 offline reviews replay deterministically', () => {
  const s = initial(), a = op(s, action('legacy'), 'a'), b = op(s, v2('v2'), 'b');
  const r = result(s, [b, a]); assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r, result(s, [a, b, b]));
  assert.deepEqual(r.state.entries[0].progress.recognition, Core.review(Core.review(s, a.action), b.action).entries[0].progress.recognition);
});

test('cycle sync: same event ID with different intent is rejected rather than deduplicated', () => {
  const s = Core.review(initial(), v2('base'));
  const a = op(s, v2('collision'), 'a'), b = op(s, v2('collision', { supplemental: true }), 'b');
  const r = result(s, [a, b]); assert.equal(r.state.events.length, 2); assert.equal(r.conflicts.length, 1);
  assert.match(r.conflicts[0].reason, /collid/i);
  const once = Core.review(s, v2('same', { supplemental: true }));
  assert.deepEqual(Core.review(once, v2('same', { supplemental: true })), once);
  assert.throws(() => Core.review(once, v2('same', { supplemental: false })));
});

test('cycle sync: accepted spelling alias preserves supplemental plan and uses v2 normal correction', () => {
  const s = Core.review(initial(), v2('base', { mode: 'spelling', typed: 'alpha' }));
  const fail = extra => Core.review(s, v2('fail', { mode: 'spelling', typed: 'alphaa', correct: false, grade: 1, at: LATER, ...extra }));
  const fix = state => Core.acceptTypedAsCorrect(state, { id: 'alpha', mode: 'spelling', typed: 'alphaa', eventId: 'fail', at: LATER });
  const supplemental = fail({ supplemental: true }), fixedSupplement = fix(supplemental);
  assert.deepEqual(fixedSupplement.entries[0].progress.spelling, s.entries[0].progress.spelling);
  assert.equal(fixedSupplement.events.at(-1).correct, true); assert.ok(fixedSupplement.entries[0].acceptedAnswers.includes('alphaa'));
  const normal = fix(fail({})), expected = Core.scheduleCycle(s.entries[0].progress.spelling, 3, LATER);
  for (const key of Object.keys(expected)) assert.deepEqual(normal.entries[0].progress.spelling[key], expected[key]);
});

test('cycle sync: safe legacy successor carries supplemental version and rejects unknown version', () => {
  const s = Core.review(initial(), v2('base'));
  const next = Core.review(s, v2('supp', { supplemental: true, correct: false, grade: 1 }));
  assert.equal(Host.safeLegacySuccessor(s, next), true);
  const bad = copy(next); bad.events.at(-1).scheduler = 'future-v99';
  assert.equal(Host.safeLegacySuccessor(s, bad), false);
});

test('cycle sync: synthetic host adopts complete v2 journal, old host pauses without Vault writes', async () => {
  globalThis.crypto ??= require('node:crypto').webcrypto;
  const s = initial(), seed = Journal.makeSeed(s, await Host.seedId(s));
  const a = v2('host-v2'), after = Core.review(s, a);
  const operation = Journal.makeOperation(s, after, { id: 'op-' + '1'.repeat(32), root: seed.id, parents: [seed.id], at: AT });
  function harness(H) {
    const writes = [], storage = new Map();
    const rows = [seed, operation].map((record, i) => ({ path: H.ROOT + '/' + record.id + '.md', stat: { mtime: i + 1, size: H.encode(record).length }, text: H.encode(record) }));
    const vault = { getName: () => 'synthetic-cycle-only', getFiles: () => rows,
      async read(file) { return file.text; }, async create() { writes.push('create'); throw new Error('No writes expected'); },
      async createFolder() { writes.push('mkdir'); throw new Error('No writes expected'); } };
    const plugin = { app: { vault, workspace: { getLeavesOfType: () => [] } }, state: copy(s),
      async loadData() { return copy(s); }, async saveData() { writes.push('saveData'); throw new Error('No writes expected'); } };
    const store = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
    return { plugin, writes, host: new H.SyncHost(plugin, { store }) };
  }
  const current = harness(Host); await current.host.initialize(s);
  assert.equal(current.host.info().mode, 'journal'); assert.equal(current.host.info().issue, '');
  assert.deepEqual(current.plugin.state, after); assert.deepEqual(current.writes, []);
  const old = harness(oldLoad('./sync-host.js')); await old.host.initialize(s);
  assert.match(old.host.info().issue, /Unknown journal payload field/);
  assert.deepEqual(old.plugin.state, s); assert.deepEqual(old.writes, []);
});

test('cycle sync: schema2 expression histories replay after normal and supplemental reviews without changing old evidence', () => {
  let s = Core.review(initial(), action('historical'));
  s = Core.saveMaterial(s, 'writing', { kind: 'sentence', chinese: '\u6211\u9700\u8981\u5e2e\u52a9', english: 'I need help.', source: 'synthetic', note: 'retain' });
  const oldEvents = copy(s.events), seed = Journal.makeSeed(s, 'root'), operations = [];
  let parent = 'root';
  function commit(change) {
    const next = change(s), id = 'step-' + operations.length;
    operations.push(Journal.makeOperation(s, next, { id, root: 'root', parents: [parent], at: LATER }));
    s = next; parent = id;
  }
  commit(x => Core.review(x, v2('normal', { at: LATER })));
  commit(x => Core.review(x, v2('supplemental', { supplemental: true, at: LATER })));
  const reviewedEntries = copy(s.entries), reviewedEvents = copy(s.events);
  commit(x => Core.rewriteMaterial(x, 'writing', { id: x.materials[0].id, version: x.materials[0].version, start: 7, end: 11, expected: 'help', replacement: 'support' }));
  commit(x => Core.saveRefinement(x, 'writing', { prompt: 'synthetic', originalText: 'I need support.', expressionIds: [x.materials[0].id] }));
  commit(x => Core.attachRefinementFeedback(x, x.refinements[0].id, x.refinements[0].revisions[0].id,
    { summary: 'Synthetic', mustFix: [], useMine: [], newOptions: [], revisionAdvice: 'Retain' }));
  const r = Journal.materialize(seed, [...operations].reverse().concat(operations[0]));
  assert.deepEqual(r.conflicts, []); assert.deepEqual(r.state, s);
  assert.deepEqual(r.state.events.slice(0, oldEvents.length), oldEvents);
  assert.deepEqual(r.state.events, reviewedEvents); assert.deepEqual(r.state.entries, reviewedEntries);
  assert.equal(r.state.schema, 2); assert.equal(r.state.materials[0].rewrites.length, 1);
  assert.equal(r.state.materials[0].note, 'retain'); assert.equal(r.state.refinements[0].revisions[0].feedbacks.length, 1);
  assert.throws(() => OldCore.validateState(r.state));
  assert.throws(() => OldJournal.materialize(Journal.makeSeed(r.state, 'schema2-root'), []));
});

// All persistence below is a memory-only Vault; never reads or writes real data.
class MemoryVault {
  constructor() { this.rows = new Map(); this.folders = new Map(); this.clock = 0; this.creates = 0; }
  getName() { return 'synthetic-final-cycle'; }
  getFiles() { return [...this.rows.values()].map(r => r.file); }
  getAbstractFileByPath(path) { return this.rows.get(path)?.file || this.folders.get(path) || null; }
  async createFolder(path) { const f = { path, children: [] }; this.folders.set(path, f); return f; }
  async create(path, text) {
    if (this.rows.has(path)) throw new Error('exists');
    const file = { path, extension: 'md', stat: { mtime: ++this.clock, size: text.length } };
    this.rows.set(path, { file, text }); this.creates++; return file;
  }
  async read(file) { return this.rows.get(file.path).text; }
  on() { return {}; }
}
for (const kind of ['review', 'rewrite', 'refinement', 'feedback']) test('cycle sync: schema2 pending ' + kind + ' preserves one immutable intent after save verification failure', async () => {
  globalThis.crypto ??= require('node:crypto').webcrypto;
  let raw = Core.review(initial(), v2('base'));
  raw = Core.saveMaterial(raw, 'writing', { kind: 'sentence', chinese: '\u6211\u9700\u8981\u5e2e\u52a9', english: 'I need help.', source: 'synthetic' });
  if (kind === 'feedback') raw = Core.saveRefinement(raw, 'writing', { prompt: '', originalText: 'Synthetic.', expressionIds: [] });
  const vault = new MemoryVault(), storage = new Map(), writes = [];
  const plugin = { state: copy(raw), loadData: async () => copy(raw), saveData: async x => writes.push(copy(x)),
    app: { vault, workspace: { getLeavesOfType: () => [] } } };
  const host = new Host.SyncHost(plugin, { store: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) } });
  await host.initialize(raw); await host.enable();
  const m = raw.materials[0], t = raw.refinements?.[0], r = t?.revisions[0];
  const draft = { id: m.id, version: m.version, start: 7, end: 11, expected: 'help', replacement: 'support' };
  const change = kind === 'review' ? x => Core.review(x, v2('retry', { supplemental: true, at: LATER }))
    : kind === 'rewrite' ? x => Core.rewriteMaterial(x, 'writing', draft)
    : kind === 'refinement' ? x => Core.saveRefinement(x, 'writing', { prompt: '', originalText: 'Synthetic.', expressionIds: [] })
    : x => Core.attachRefinementFeedback(x, t.id, r.id, { summary: 'Synthetic', mustFix: [], useMine: [], newOptions: [], revisionAdvice: '' });
  const intent = [kind, 'fixed-intent'], before = copy(plugin.state), count = vault.creates, read = vault.read.bind(vault);
  let fail = true;
  vault.read = async f => { if (fail && f.path.includes('/op-')) throw new Error('synthetic verification failure'); return read(f); };
  await assert.rejects(host.transact(change, intent), /synthetic verification failure/);
  assert(host.pendingWrite); const pendingId = host.pendingWrite.record.id;
  await assert.rejects(host.transact(change, ['different-intent']));
  fail = false; await host.refresh(); await host.transact(change, intent);
  assert.equal(host.pendingWrite, null); assert.equal(vault.creates, count + 1); assert(host.result.applied.includes(pendingId));
  assert.deepEqual(writes, []); assert.equal(host.info().issue, ''); assert.equal(plugin.state.schema, 2);
  if (kind === 'review') { assert.equal(plugin.state.events.length, before.events.length + 1); assert.deepEqual(plugin.state.entries, before.entries); }
  else { assert.deepEqual(plugin.state.events, before.events); assert.deepEqual(plugin.state.entries, before.entries);
    assert.equal(kind === 'rewrite' ? plugin.state.materials[0].rewrites.length : kind === 'refinement' ? plugin.state.refinements.length : plugin.state.refinements[0].revisions[0].feedbacks.length, 1); }
});
