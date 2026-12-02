'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Native = require('../src/native-assistant.js');
const patches = require('../scripts/assistant-channel-main-patches.cjs');

function app(run = () => true) {
  return { commands: { commands: { [Native.COMMAND_ID]: { id: Native.COMMAND_ID } }, executeCommandById: run } };
}

test('availability requires the exact native command, without executing it or reading model', async () => {
  let count = 0;
  const absent = { commands: { commands: { 'claudian:open-view': {} }, executeCommandById() { count++; } } };
  const info = await Native.info(absent, () => { count++; });
  assert.equal(info.available, false);
  assert.equal(count, 0);
  assert.equal(Native.available({}), false);
});

test('info projects only a safe model identifier and never executes commands', async () => {
  let count = 0;
  const result = await Native.info(app(() => { count++; }), () => 'deepseek:deepseek-official/deepseek-flash');
  assert.equal(result.available, true);
  assert.equal(result.model, 'deepseek:deepseek-official/deepseek-flash');
  assert.deepEqual(Object.keys(result).sort(), ['available', 'message', 'model']);
  assert.equal(count, 0);
  assert.equal((await Native.info(app(), () => { throw Error('private error'); })).model, '');
  assert.equal((await Native.info(app(), () => ({ token: 'secret' }))).model, '');
  assert.equal(Native.safeModel('model\nprivate'), '');
});

test('open dispatches only open-view, never new-session, draft writes, or prompts', async () => {
  const calls = [];
  assert.equal(await Native.open(app(id => { calls.push(id); return true; })), true);
  assert.deepEqual(calls, ['realclaudian:open-view']);
});

test('open fails closed when unavailable, false, or throws without leaking errors', async () => {
  await assert.rejects(Native.open({}), /入口不可用/);
  await assert.rejects(Native.open(app(() => false)), /未确认/);
  await assert.rejects(Native.open(app(() => undefined)), /未确认/);
  await assert.rejects(Native.open(app(() => { throw Error('secret'); })), error => !error.message.includes('secret'));
});

test('main patch only replaces old assistant host and requires one exact insertion', () => {
  const source = "const Collect = require('./collect.js');\nconst host = {\n      assistantAsk: question => this.plugin.assistantAsk(question)\n};";
  const result = patches.main(source);
  assert.match(result, /nativeAssistantInfo:/);
  assert.match(result, /openNativeAssistant:/);
  assert.doesNotMatch(result, /assistantAsk:/);
  assert.throws(() => patches.main(result));
});

test('final 0.7.2 candidate main accepts native patch without changing legacy coaching methods', () => {
  const file = path.resolve(__dirname, '../output/learning-visuals/word-workbench/main.js');
  const holder = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: holder, require() { throw Error('No app execution'); } });
  const factory = holder.exports['./main.js'].toString();
  let body = factory.slice(factory.indexOf('{') + 1, factory.lastIndexOf('}'));
  body = require('../scripts/cards-main-patches.cjs').main(body);
  body = require('../scripts/online-local-main-patches.cjs').main(body);
  const result = patches.main(body);
  for (const name of ['reviewRefinement', 'suggestRewrite', 'runExpressionCoach']) {
    const start = body.indexOf('  ' + (name === 'runExpressionCoach' ? '' : 'async ') + name + '(');
    assert.ok(start > 0, name);
    const end = body.indexOf('\n  }', start) + 4;
    assert.ok(result.includes(body.slice(start, end)), name + ' unchanged');
  }
  new vm.Script('(function(module,exports,require){' + result + '\n})');
});
