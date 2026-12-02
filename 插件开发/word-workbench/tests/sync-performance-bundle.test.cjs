'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { runtime, history, harness, action, copy } = require('./sync-performance-fixture.cjs');
test('actual cycle-day-v3 mixed reviews equal full replay at every prefix', () => {
  const load = runtime(), J = load('./sync-core.js'), run = load('./sync-materializer.js').createMaterializer(J);
  const h = history(load, 36);
  for (let n = 0; n <= h.ops.length; n++) {
    const ops = h.ops.slice(0, n);
    assert.deepEqual(run(h.seed, [...ops].reverse()), J.materialize(h.seed, ops));
  }
});
test('malformed parents, IDs, roots and payloads cannot bypass full validator', () => {
  const load = runtime(), J = load('./sync-core.js'), h = history(load, 2);
  const mutations = [o => o.parents.push(o.parents[0]), o => o.parents = [], o => o.parents.push('absent'),
    o => o.id = h.seed.id, o => o.root = 'other', o => o.action.scheduler = 'unknown', o => o.extra = true,
    o => o.changes[0].before.exists = false];
  for (const mutate of mutations) {
    const run = load('./sync-materializer.js').createMaterializer(J); run(h.seed, [h.ops[0]]);
    const bad = copy(h.ops[1]); mutate(bad);
    const outcome = fn => { try { return { value: fn() }; } catch (_) { return { failed: true }; } };
    assert.deepEqual(outcome(() => run(h.seed, [h.ops[0], bad])), outcome(() => J.materialize(h.seed, [h.ops[0], bad])));
  }
});
test('actual bundled hosts: offline answers, late branch merge, next answer and restart retain every event', async () => {
  const load = runtime(), h = history(load, 15), a = await harness(load, h), b = await harness(load, h);
  for (const [host, n] of [[a, 100], [b, 101]]) {
    const event = action(n); await host.host.transact(s => host.C.review(s, event), ['review', event]);
  }
  a.copyFrom(b); b.copyFrom(a); await a.host.refresh(); await b.host.refresh();
  assert.equal(a.host.issue, ''); assert.deepEqual(a.plugin.state, b.plugin.state);
  const event = action(102); await a.host.transact(s => a.C.review(s, event), ['review', event]);
  b.copyFrom(a); await b.host.refresh(); assert.deepEqual(a.plugin.state, b.plugin.state);
  assert.equal(a.plugin.state.events.length, 18);
  await a.host.initialize(copy(h.seed.state)); assert.equal(a.plugin.state.events.length, 18);
  a.host.close(); b.host.close();
});
test('actual bundled host: failed write/readback retries once, never acknowledges before durable confirmation', async () => {
  const load = runtime(), h = await harness(load, history(load, 12));
  const event = action(100), change = s => h.C.review(s, event), intent = ['review', event];
  let fail = true;
  h.hook.read = async f => { if (fail && /\/op-/.test(f.path) && !h.host.seen.has(f.path)) throw Error('synthetic readback failure'); };
  await assert.rejects(h.host.transact(change, intent));
  assert.equal(h.plugin.state.events.length, 12); assert.equal(h.host.info().pendingWrite, true);
  assert.equal(h.creates(), 1); fail = false;
  await h.host.transact(change, intent); assert.equal(h.plugin.state.events.length, 13); assert.equal(h.creates(), 1);
  assert.equal(h.host.info().pendingWrite, false); h.host.close();
});
test('actual bundled host: cached history still detects missing and rewritten files', async () => {
  for (const remove of [true, false]) {
    const load = runtime(), h = await harness(load, history(load, 8)); await h.host.refresh();
    const file = [...h.files.values()].find(f => /\/op-/.test(f.path));
    if (remove) h.files.delete(file.path); else { file.text += 'corrupt'; file.stat.mtime++; }
    const state = copy(h.plugin.state); await h.host.refresh();
    assert(h.host.issue); assert.deepEqual(h.plugin.state, state); h.host.close();
  }
});
test('same-stat dirty notification during scan is not cleared or accepted from the cache', async () => {
  const load = runtime(), h = await harness(load, history(load, 3));
  const file = [...h.files.values()].find(f => /\/op-/.test(f.path)), state = copy(h.plugin.state);
  h.host.changed(file);
  let once = true;
  h.hook.read = async f => {
    if (f.path === file.path && once) {
      once = false; h.host.changed(file);
    }
  };
  await h.host.refresh();
  assert.match(h.host.issue, /仍在到达/); assert.deepEqual(h.plugin.state, state); assert(h.host.dirty.has(file.path));
  h.hook.read = null; await h.host.refresh(); assert.equal(h.host.issue, '');
  file.text += 'corrupt'; h.host.changed(file);
  await h.host.refresh(); assert(h.host.issue); assert.deepEqual(h.plugin.state, state); h.host.close();
});
test('host overlay guards unknown/repeated baselines and preserves write and preflight code', () => {
  const fs = require('node:fs'), path = require('node:path');
  const patch = require('../scripts/sync-performance-host-patches.cjs');
  const current = fs.readFileSync(path.join(__dirname, '../src/sync-host.js'), 'utf8');
  assert.throws(() => patch.host(current)); assert.throws(() => patch.host('unknown'));
});
test('linear continuation after a resolved conflict matches full replay', () => {
  const load = runtime(), C = load('./core.js'), J = load('./sync-core.js');
  const run = load('./sync-materializer.js').createMaterializer(J), h = history(load, 0);
  const edit = (id, meaning) => {
    const state = copy(h.seed.state); state.entries[0].senses[0].meaning = meaning; state.revision++;
    return J.makeOperation(h.seed.state, state, { id, root: 'root', parents: ['root'], at: action(0).at });
  };
  const a = edit('a', '合成甲'), b = edit('b', '合成乙'), conflict = J.materialize(h.seed, [a, b]);
  assert.equal(conflict.conflicts.length, 1);
  const resolve = J.makeResolution({ id: 'resolution', root: 'root', parents: conflict.heads, at: action(1).at,
    target: conflict.conflicts[0].opId, choice: 'current' });
  const ops = [a, b, resolve], settled = run(h.seed, ops); assert.equal(settled.conflicts.length, 0);
  const event = action(2), op = J.makeOperation(settled.state, C.review(settled.state, event),
    { id: 'tail', root: 'root', parents: settled.heads, at: event.at });
  assert.deepEqual(run(h.seed, [...ops, op]), J.materialize(h.seed, [...ops, op]));
});
