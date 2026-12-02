'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), cp = require('node:child_process');
const Day = require('../src/day-scheduler.js'), Cycle = require('../src/cycle-scheduler.js');
const patch = require('../scripts/day-patches.cjs');
process.env.TZ = 'Asia/Shanghai';
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
function installedSources() {
  const text = require('../scripts/mixed-baseline.cjs').read();
  const box = { exports: {} };
  assert.ok(text.includes("module.exports=load('./main.js');"));
  vm.runInNewContext(text.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('App forbidden'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, fn]) => {
    const source = fn.toString(); return [id, source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'))];
  }));
}
const original = installedSources();
function loader(patched) {
  const sources = { ...original };
  if (patched) {
    sources['./core.js'] = patch.core(sources['./core.js']);
    sources['./sync-core.js'] = patch.sync(sources['./sync-core.js']);
    sources['./sync-host.js'] = patch.host(sources['./sync-host.js']);
    sources['./day-scheduler.js'] = fs.readFileSync(path.join(root, 'src/day-scheduler.js'), 'utf8');
  }
  const cache = new Map();
  return function load(id) {
    if (cache.has(id)) return cache.get(id).exports;
    if (!Object.hasOwn(sources, id)) throw new Error('Unknown dependency ' + id);
    const m = { exports: {} }; cache.set(id, m);
    new Function('module', 'exports', 'require', sources[id])(m, m.exports, load);
    return m.exports;
  };
}
const load = loader(true), oldLoad = loader(false);
const Core = load('./core.js'), OldCore = oldLoad('./core.js'), Sync = load('./sync-core.js'), OldSync = oldLoad('./sync-core.js');
const copy = value => JSON.parse(JSON.stringify(value));
const at = '2040-04-05T15:15:00.000+08:00';
function initial() { return Core.addWord(Core.freshState(), 'alpha', { meaning: '开始' }); }
function action(id, options = {}) {
  return { id: 'alpha', mode: 'recognition', correct: true, grade: 3, typed: '', eventId: id, at,
    scheduler: Day.VERSION, supplemental: false, explicitForget: false, ...options };
}
test('04:00 exact boundary, leap/year transitions and unchanged input Date', () => {
  for (const [input, expected] of [['2026-11-11T03:59:59+08:00', '2026-11-10'], ['2026-11-11T04:00:00+08:00', '2026-11-11'],
    ['2024-03-01T03:59:59+08:00', '2024-02-29'], ['2027-01-01T01:00:00+08:00', '2026-12-31']]) {
    const date = new Date(input), before = date.getTime();
    assert.equal(Day.learningDay(date), expected); assert.equal(date.getTime(), before);
  }
});
test('all hours within one learning day give same dueAt; timestamps preserve actual review instant', () => {
  const times = ['2026-11-11T04:00:00+08:00', '2026-11-11T23:59:59+08:00', '2026-11-12T03:59:59+08:00'];
  for (const time of times) {
    const result = Day.schedule(null, 3, time);
    assert.equal(result.dueAt, '2026-11-11T20:00:00.000Z');
    assert.equal(result.lastReviewedAt, new Date(time).toISOString());
    assert.equal(new Date(result.dueAt).getHours(), 4);
  }
  assert.equal(Day.schedule(null, 3, '2026-11-12T04:00:00+08:00').dueAt, '2026-11-12T20:00:00.000Z');
});
test('legacy timestamps become due by their learning day without rewriting them', () => {
  const progress = { dueAt: '2026-11-11T23:00:00+08:00', scheduler: 'cycle-v2' }, before = copy(progress);
  assert.equal(Day.isDue(progress, new Date('2026-11-11T04:00:00+08:00')), true);
  assert.equal(Day.isDue(progress, new Date('2026-11-11T03:59:59+08:00')), false);
  assert.equal(Day.isDue({ dueAt: '2026-11-12T03:00:00+08:00' }, new Date('2026-11-11T04:00:00+08:00')), true);
  assert.equal(Day.isDue(null), false); assert.deepEqual(progress, before);
});
test('invalid dates, grades and structures reject rather than normalize', () => {
  for (const invalid of ['2026-02-30T12:00:00Z', 'invalid', '2026-11-11', '2026-11-11T12:00:00', '2026-11-11T25:00:00Z']) {
    assert.throws(() => Day.learningDay(invalid)); assert.throws(() => Day.schedule(null, 3, invalid));
    assert.throws(() => Day.isDue({ dueAt: invalid }));
  }
  assert.throws(() => Day.learningDay(new Date(NaN)));
  for (const grade of [0, 5, '3', 2.5]) assert.throws(() => Day.schedule(null, grade, at));
  assert.throws(() => Day.schedule([], 3, at));
  assert.throws(() => Day.schedule({ scheduler: 'future-v99' }, 3, at));
});
test('interval ladder / gentle forgetting unchanged except calendar due and version/evidence', () => {
  for (const intervalDays of [0, 1, 3, 7, 14, 30, 60, 120, 240, 365]) for (const grade of [1, 2, 3, 4]) for (const relearning of [false, true]) {
    const old = { dueAt: '2040-04-01T00:00:00Z', intervalDays, ease: 2.5, repetitions: 4, ...(relearning ? { relearning: true, resumeDays: 7 } : {}) };
    const a = Day.schedule(old, grade, at), b = Cycle.schedule(old, grade, at);
    delete a.dueAt; delete a.scheduler; delete a.lastReviewedAt; delete b.dueAt; delete b.scheduler;
    assert.deepEqual(a, b);
  }
  const old = { dueAt: '2040-04-20T21:00:00Z', intervalDays: 30, custom: 'preserve' };
  const early = Day.schedule(old, 3, at); assert.equal(early.dueAt, old.dueAt); assert.equal(early.custom, 'preserve');
  assert.equal(Day.schedule({ ...old, intervalDays: 365 }, 2, at).dueAt, '2040-04-20T20:00:00.000Z');
});
test('DST uses calendar day at local 04, not fixed 24-hour offsets', () => {
  const script = `const assert=require('node:assert/strict'),D=require(process.argv[1]);
    for(const [at,hours] of [['2026-03-07T04:00:00-05:00',23],['2026-10-31T04:00:00-04:00',25]]){
      const result=D.schedule(null,3,at);assert.equal(new Date(result.dueAt).getHours(),4);
      assert.equal((Date.parse(result.dueAt)-Date.parse(at))/3600000,hours);
    }`;
  cp.execFileSync(process.execPath, ['-e', script, path.join(root, 'src/day-scheduler.js')], { env: { ...process.env, TZ: 'America/New_York' } });
});
test('patches exact markers fail closed, browser UMD loads independently', () => {
  for (const [fn, id] of [[patch.core, './core.js'], [patch.sync, './sync-core.js'], [patch.host, './sync-host.js']]) {
    assert.throws(() => fn('unrelated')); assert.throws(() => fn(fn(original[id])));
  }
  const box = {}; vm.runInNewContext(fs.readFileSync(path.join(root, 'src/day-scheduler.js'), 'utf8'), box);
  assert.equal(box.DayScheduler.VERSION, Day.VERSION);
  assert.equal(typeof box.DayScheduler.schedule, 'function');
});
test('every old cycle-v2 trace remains field-for-field identical, including sync replay', () => {
  for (const grade1 of [1, 2, 3, 4]) for (const grade2 of [1, 2, 3, 4]) {
    let modern = initial(), legacy = copy(modern);
    const seed = Sync.makeSeed(modern, 'root'), oldSeed = OldSync.makeSeed(legacy, 'root'), operations = [], oldOperations = [];
    for (const [i, grade] of [grade1, grade2].entries()) {
      const a = action('event-' + i, { scheduler: 'cycle-v2', correct: grade !== 1, grade, at: `2040-0${i + 4}-05T15:15:00.000Z` });
      const next = Core.review(modern, a), oldNext = OldCore.review(legacy, a);
      assert.deepEqual(next, oldNext);
      const options = { id: 'op-' + i, root: 'root', parents: [i ? 'op-0' : 'root'], at: a.at };
      operations.push(Sync.makeOperation(modern, next, options)); oldOperations.push(OldSync.makeOperation(legacy, oldNext, options));
      modern = next; legacy = oldNext;
    }
    assert.deepEqual(operations, oldOperations);
    assert.deepEqual(Sync.materialize(seed, operations), OldSync.materialize(oldSeed, oldOperations));
  }
});
test('v3 core/replay preserve actual time, day due, idempotence, supplement evidence, old-client fences', () => {
  const s = initial(), a = action('v3'), next = Core.review(s, a), progress = next.entries[0].progress.recognition;
  assert.equal(next.schema, 2); assert.equal(progress.scheduler, Day.VERSION); assert.equal(progress.lastReviewedAt, new Date(at).toISOString());
  assert.equal(new Date(progress.dueAt).getHours(), 4); assert.equal(next.events[0].at, new Date(at).toISOString());
  assert.deepEqual(Core.review(next, a), next);
  assert.deepEqual(Core.review(next, { ...a, at: next.events[0].at }), next);
  const op = Sync.makeOperation(s, next, { id: 'op', root: 'root', parents: ['root'], at });
  assert.equal(op.kind, 'review'); assert.equal(op.action.scheduler, Day.VERSION);
  const seed = Sync.makeSeed(s, 'root');
  assert.deepEqual(Sync.materialize(seed, [op, op]).state, next);
  assert.throws(() => OldCore.validateState(next)); assert.throws(() => OldCore.review(s, a));
  assert.throws(() => OldSync.materialize(oldLoad('./sync-core.js').makeSeed(s, 'root'), [op]));
  const extra = Core.review(next, action('supp', { supplemental: true, correct: false, grade: 1 }));
  assert.deepEqual(extra.entries, next.entries); assert.equal(extra.events.length, 2);
  const extraOp = Sync.makeOperation(next, extra, { id: 'extra', root: 'root', parents: ['op'], at });
  assert.deepEqual(Sync.materialize(seed, [extraOp, op, op]).state, extra);
  const H = load('./sync-host.js'); assert.equal(H.safeLegacySuccessor(next, extra), true);
  for (const target of ['progress', 'event']) {
    const bad = copy(next);
    (target === 'progress' ? bad.entries[0].progress.recognition : bad.events[0]).scheduler = 'future-v99';
    assert.throws(() => Core.validateState(bad));
  }
  assert.throws(() => Core.review(s, action('bad', { scheduler: 'future-v99' })));
});
test('alias override chooses event scheduler, including supplemental v3 plan preservation', () => {
  for (const scheduler of ['cycle-v2', Day.VERSION]) for (const supplemental of [false, true]) {
    const base = Core.review(initial(), action('base', { mode: 'spelling', typed: 'alpha', scheduler }));
    const failAction = action('fail', { mode: 'spelling', typed: 'alphaa', correct: false, grade: 1, scheduler, supplemental, at: '2040-04-20T12:00:00Z' });
    const failed = Core.review(base, failAction);
    const fixed = Core.acceptTypedAsCorrect(failed, { id: 'alpha', mode: 'spelling', typed: 'alphaa', eventId: 'fail', at: '2040-04-20T12:01:00Z' });
    const expected = supplemental ? base.entries[0].progress.spelling : (scheduler === Day.VERSION ? Day : Cycle).schedule(base.entries[0].progress.spelling, 3, failAction.at);
    for (const key of Object.keys(expected)) assert.deepEqual(fixed.entries[0].progress.spelling[key], expected[key]);
    assert.equal(fixed.events.at(-1).correct, true);
  }
});
test('cross-timezone v3 replay fails closed on a different local 04:00 schedule, retaining input evidence', () => {
  const s = initial(), a = action('timezone-v3'), next = Core.review(s, a);
  const op = Sync.makeOperation(s, next, { id: 'timezone-op', root: 'root', parents: ['root'], at });
  const payload = { seed: Sync.makeSeed(s, 'root'), operations: [op] };
  const before = JSON.stringify(payload);
  const script = `
    const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
    const root=process.argv[1],vault=path.resolve(root,'../..'),patch=require(path.join(root,'scripts/day-patches.cjs'));
    const box={exports:{}};
    vm.runInNewContext(require(path.join(root,'scripts/mixed-baseline.cjs')).read().replace("module.exports=load('./main.js');",'module.exports=factories;'),{module:box,require(){throw Error('App forbidden')}});
    const sources=Object.fromEntries(Object.entries(box.exports).map(([id,fn])=>{const t=fn.toString();return[id,t.slice(t.indexOf('{')+1,t.lastIndexOf('}'))]}));
    sources['./core.js']=patch.core(sources['./core.js']);sources['./sync-core.js']=patch.sync(sources['./sync-core.js']);
    sources['./day-scheduler.js']=fs.readFileSync(path.join(root,'src/day-scheduler.js'),'utf8');
    const cache=new Map();function load(id){if(cache.has(id))return cache.get(id).exports;const m={exports:{}};cache.set(id,m);new Function('module','exports','require',sources[id])(m,m.exports,load);return m.exports}
    const payload=JSON.parse(fs.readFileSync(0,'utf8')),before=JSON.stringify(payload);
    let result;try{result={ok:true,value:load('./sync-core.js').materialize(payload.seed,payload.operations)}}catch(error){result={ok:false,message:error.message}}
    result.inputUnchanged=before===JSON.stringify(payload);console.log(JSON.stringify(result));`;
  function replay(tz) {
    return JSON.parse(cp.execFileSync(process.execPath, ['-e', script, root], { input: before, encoding: 'utf8', env: { ...process.env, TZ: tz } }));
  }
  const same = replay('Asia/Shanghai');
  assert.equal(same.ok, true); assert.equal(same.inputUnchanged, true); assert.deepEqual(same.value.state, next);
  for (const tz of ['UTC', 'America/New_York']) {
    const foreign = replay(tz);
    assert.equal(foreign.ok, false); assert.match(foreign.message, /Review payload does not match action: timezone-op/);
    assert.equal(foreign.inputUnchanged, true);
  }
  assert.equal(JSON.stringify(payload), before);
});
