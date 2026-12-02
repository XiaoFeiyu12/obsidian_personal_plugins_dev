'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const Core = require('../src/core.js'), { parsePracticeDraft } = require('../src/practice-draft.js');
const bundle = process.env.WW_TEST_BUNDLE || path.resolve(__dirname, '../output/expression-loop/word-workbench/main.js');
function load(loaded) {
  const writes = [], platform = { isDesktopApp: true };
  class Plugin {
    constructor() { this.app = { workspace: { getLeavesOfType: () => [] }, vault: { on: () => ({}), adapter: {} } }; }
    async loadData() { return loaded; } async saveData(state) { writes.push(Core.clone(state)); }
    registerView() {} addRibbonIcon() {} addCommand() {} addSettingTab() {} registerEvent() {}
  }
  const host = { Plugin, ItemView: class {}, PluginSettingTab: class {}, Setting: class {}, Notice: class {}, Platform: platform };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(bundle, 'utf8'), { module, require: name => { assert.equal(name, 'obsidian'); return host; }, console, setTimeout, clearTimeout });
  return { plugin: new module.exports(), writes, platform };
}
const feedback = { summary: '模拟：保留原意', mustFix: [], useMine: [], newOptions: [], revisionAdvice: '请自己修改' };
function initial() {
  const state = Core.saveRefinement(Core.freshState(), 'writing', { prompt: '环境保护', originalText: 'It is important.', expressionIds: [] });
  state.legacyScheduleApplied = true; return state;
}
const exact = value => JSON.parse(JSON.stringify(value));

function rewriteInitial() {
  let state = Core.saveMaterial(Core.freshState(), 'writing', {
    kind: 'sentence', chinese: '资源有限的学生需要支持',
    english: 'Students who have limited access need support.',
    source: 'private/material.md', note: 'PRIVATE MATERIAL NOTE', usage: '教育语境'
  });
  const material = state.materials[0];
  state = Core.saveMaterial(state, 'writing', {
    chinese: '资源有限', english: 'with limited access', basic: 'who have limited access',
    source: 'private/expression.md', note: 'PRIVATE EXPRESSION NOTE', selection: 'selected'
  });
  state = Core.saveMaterial(state, 'translation', {
    chinese: '另一模块不得发送', english: 'not sent', basic: 'who have limited access', note: 'PRIVATE OTHER MODULE'
  });
  state.legacyScheduleApplied = true;
  const expected = 'who have limited access', start = material.english.indexOf(expected);
  return { state, draft: { id: material.id, version: material.version, start, end: start + expected.length,
    expected, goal: '更简练，保留原意' } };
}
const rewriteFeedback = () => ({ summary: '保留原意，提供局部建议。', mustFix: [], useMine: [], newOptions: [], revisionAdvice: '请自行决定是否替换。' });

test('rewrite host: explicit consent, desktop and shared single-flight guards precede runner', async () => {
  const { state, draft } = rewriteInitial(), { plugin, writes, platform } = load(state); await plugin.onload();
  let calls = 0, finish;
  plugin.runExpressionCoach = async request => {
    calls++; return new Promise(resolve => { finish = () => resolve({ ok: true, dryRun: false, revisionId: request.revisionId, feedback: rewriteFeedback() }); });
  };
  for (const options of [undefined, {}, { consent: false }, { consent: 'true' }]) {
    await assert.rejects(plugin.suggestRewrite('writing', draft, options), /确认/);
  }
  assert.equal(calls, 0);
  platform.isDesktopApp = false;
  await assert.rejects(plugin.suggestRewrite('writing', draft, { consent: true }), /电脑/); assert.equal(calls, 0);
  platform.isDesktopApp = true;
  const pending = plugin.suggestRewrite('writing', draft, { consent: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(plugin.coaching, true);
  await assert.rejects(plugin.suggestRewrite('writing', draft, { consent: true }), /重复发送/);
  await assert.rejects(plugin.reviewRefinement('ref-not-present', 'rev-not-present', { consent: true }), /重复发送/);
  assert.equal(calls, 1); finish(); await pending;
  assert.equal(plugin.coaching, false); assert.equal(writes.length, 0);
});

test('rewrite host: focused request contains only permitted snapshots; success is display-only and detached', async () => {
  const { state, draft } = rewriteInitial(), { plugin, writes } = load(state); await plugin.onload();
  const before = JSON.stringify(plugin.state), resultFeedback = rewriteFeedback();
  let sent, model;
  plugin.runExpressionCoach = async (request, selectedModel) => {
    sent = exact(request); model = selectedModel;
    require('../scripts/expression-coach.cjs').validateRequest(request);
    return { ok: true, dryRun: false, revisionId: request.revisionId, feedback: resultFeedback };
  };
  const result = await plugin.suggestRewrite('writing', draft, { consent: true });
  assert.deepEqual(Object.keys(sent).sort(), ['module', 'prompt', 'originalText', 'previousText', 'text', 'expressions', 'revisionId', 'focus'].sort());
  assert.deepEqual(sent.focus, { start: draft.start, end: draft.end, text: draft.expected, goal: draft.goal });
  assert.equal(sent.originalText, state.materials[0].english); assert.equal(sent.text, sent.originalText); assert.equal(sent.previousText, '');
  assert.match(sent.revisionId, /^rev-rewrite-/); assert.equal(typeof model, 'string');
  assert.equal(sent.expressions.length, 1); assert.equal(sent.expressions[0].id, state.materials[1].id);
  assert.deepEqual(Object.keys(sent.expressions[0]).sort(), ['id', 'kind', 'chinese', 'english', 'basic', 'usage', 'example', 'selection'].sort());
  assert.equal(JSON.stringify(sent).includes('private/'), false); assert.equal(JSON.stringify(sent).includes('PRIVATE'), false);
  assert.deepEqual(exact(result), resultFeedback); assert.notEqual(result, resultFeedback);
  result.summary = 'changed by UI'; assert.notEqual(resultFeedback.summary, result.summary);
  assert.equal(JSON.stringify(plugin.state), before); assert.equal(writes.length, 0); assert.equal(plugin.coaching, false);
});

test('rewrite host: a material version changed during AI rejects the stale result without an extra write', async () => {
  const { state, draft } = rewriteInitial(), { plugin, writes } = load(state); await plugin.onload();
  let finish;
  plugin.runExpressionCoach = request => new Promise(resolve => { finish = () => resolve({ ok: true, dryRun: false, revisionId: request.revisionId, feedback: rewriteFeedback() }); });
  const pending = plugin.suggestRewrite('writing', draft, { consent: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  await plugin.transact(current => Core.saveMaterial(current, 'writing', { ...current.materials[0], english: 'Students need practical support.' }));
  const updated = JSON.stringify(plugin.state); assert.equal(writes.length, 1);
  finish(); await assert.rejects(pending, /素材已更新/);
  assert.equal(JSON.stringify(plugin.state), updated); assert.equal(writes.length, 1); assert.equal(plugin.coaching, false);
});

test('rewrite host: runner and response failures preserve state, release the lock and allow retries', async () => {
  const { state, draft } = rewriteInitial(), { plugin, writes } = load(state); await plugin.onload();
  const before = JSON.stringify(plugin.state);
  const cases = [
    { run: async () => { throw Error('mock offline'); }, error: /mock offline/ },
    { run: async request => ({ ok: true, dryRun: false, revisionId: request.revisionId + '-wrong', feedback: rewriteFeedback() }), error: /本次选区/ },
    { run: async request => ({ ok: true, dryRun: true, revisionId: request.revisionId, feedback: rewriteFeedback() }), error: /本次选区/ },
    { run: async request => ({ ok: true, dryRun: false, revisionId: request.revisionId, feedback: { ...rewriteFeedback(), useMine: [{ expressionId: 'mat-unknown', reason: '', hint: '', reference: '' }] } }), error: /未选择的表达/ }
  ];
  for (const item of cases) {
    plugin.runExpressionCoach = item.run;
    await assert.rejects(plugin.suggestRewrite('writing', draft, { consent: true }), item.error);
    assert.equal(plugin.coaching, false); assert.equal(writes.length, 0); assert.equal(JSON.stringify(plugin.state), before);
  }
  plugin.runExpressionCoach = async request => ({ ok: true, dryRun: false, revisionId: request.revisionId, feedback: rewriteFeedback() });
  await plugin.suggestRewrite('writing', draft, { consent: true });
  assert.equal(plugin.coaching, false); assert.equal(writes.length, 0); assert.equal(JSON.stringify(plugin.state), before);
});
test('host: candidate onload does not migrate or write old libraries', async () => {
  const state = Core.freshState(); delete state.settings.dailyNewLimit;
  const before = JSON.stringify(state), { plugin, writes } = load(state); await plugin.onload();
  assert.equal(writes.length, 0); assert.equal(JSON.stringify(state), before);
});
test('host: consent, platform and duplicate-send guards precede runner', async () => {
  const state = initial(), { plugin, writes, platform } = load(state); await plugin.onload();
  const thread = state.refinements[0], revision = thread.revisions[0]; let calls = 0, finish;
  plugin.runExpressionCoach = async () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  await assert.rejects(plugin.reviewRefinement(thread.id, revision.id), /确认/); assert.equal(calls, 0);
  platform.isDesktopApp = false;
  await assert.rejects(plugin.reviewRefinement(thread.id, revision.id, { consent: true }), /电脑/); assert.equal(calls, 0);
  platform.isDesktopApp = true;
  const reviewing = plugin.reviewRefinement(thread.id, revision.id, { consent: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  await assert.rejects(plugin.reviewRefinement(thread.id, revision.id, { consent: true }), /重复发送/);
  finish({ ok: true, dryRun: false, revisionId: revision.id, feedback }); await reviewing;
  assert.equal(calls, 1); assert.equal(writes.length, 1); assert.equal(plugin.coaching, false);
});
test('host: late AI feedback attaches to the requested old version, not a newer user draft', async () => {
  const state = initial(), { plugin } = load(state); await plugin.onload();
  const thread = state.refinements[0], original = thread.revisions[0]; let finish, sent;
  plugin.runExpressionCoach = async request => { sent = exact(request); return new Promise(resolve => { finish = resolve; }); };
  const reviewing = plugin.reviewRefinement(thread.id, original.id, { consent: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  await plugin.transact(s => Core.saveRefinement(s, 'writing', { id: thread.id, version: 1, text: 'It is essential.', expressionIds: [] }));
  finish({ ok: true, dryRun: false, revisionId: original.id, feedback }); await reviewing;
  const result = plugin.state.refinements[0];
  assert.equal(result.revisions[0].feedbacks.length, 1); assert.equal(result.revisions[1].feedbacks.length, 0);
  assert.equal(result.revisions[1].text, 'It is essential.'); assert.equal(sent.text, 'It is important.');
  assert(!('source' in sent)); assert(!('events' in sent));
});
test('host: runner failures and wrong-version responses preserve data and unlock retries', async () => {
  const state = initial(), { plugin, writes } = load(state); await plugin.onload();
  const thread = state.refinements[0], revision = thread.revisions[0], before = JSON.stringify(plugin.state);
  plugin.runExpressionCoach = async () => { throw new Error('模拟断线'); };
  await assert.rejects(plugin.reviewRefinement(thread.id, revision.id, { consent: true }), /断线/);
  plugin.runExpressionCoach = async () => ({ ok: true, dryRun: false, revisionId: 'wrong', feedback });
  await assert.rejects(plugin.reviewRefinement(thread.id, revision.id, { consent: true }), /对应版本/);
  assert.equal(plugin.coaching, false); assert.equal(writes.length, 0); assert.equal(JSON.stringify(plugin.state), before);
});
test('host: storage failure cannot partially save an AI result', async () => {
  const state = initial(), { plugin } = load(state); await plugin.onload(); const t = state.refinements[0], r = t.revisions[0];
  plugin.runExpressionCoach = async () => ({ ok: true, dryRun: false, revisionId: r.id, feedback });
  plugin.saveData = async () => { throw new Error('disk full'); }; const before = JSON.stringify(plugin.state);
  await assert.rejects(plugin.reviewRefinement(t.id, r.id, { consent: true }), /disk full/);
  assert.equal(JSON.stringify(plugin.state), before); assert.equal(plugin.coaching, false);
});
test('practice bridge: same-group transcription only; no reference answer or AI rewrite substituted', () => {
  const text = '---\nmodule: writing\n---\n# 批改\n## 第一组\n### 原题（转写）\n保护环境\n### 参考译文（转写）\nReference\n### 我的作答（转写）\nMy  own [?] words.\n### 逐句意见\nAI correction';
  assert.deepEqual(parsePracticeDraft(text, 'source.md', 'writing'), { module: 'writing', prompt: '保护环境', originalText: 'My  own [?] words.', source: 'source.md' });
  assert.throws(() => parsePracticeDraft(text + '\n## 第二组\n### 我的作答（转写）\nOther', '', 'writing'), /多组/);
  assert.throws(() => parsePracticeDraft('### 原题（转写）\nA\n## B组\n### 我的作答（转写）\nB', '', 'writing'), /同一组/);
  assert.throws(() => parsePracticeDraft('### 我的作答（转写）\n未能辨认', '', 'translation'), /可用/);
});
test('practice bridge: path traversal and arbitrary notes are rejected before reads', async () => {
  const { plugin } = load(null); await plugin.onload(); let reads = 0; plugin.readText = async () => { reads++; return ''; };
  for (const file of ['../secret.md', '90-助手区/辅导记忆.md', '10-知识体系/英语/写作/笔记/AI草稿/other.md']) await assert.rejects(plugin.readPracticeDraft(file));
  assert.equal(reads, 0);
});
