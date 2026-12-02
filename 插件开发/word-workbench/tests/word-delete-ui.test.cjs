'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const patch=require('../scripts/word-delete-ui-patches.cjs');
function baseline(){
  const box={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../baselines/0.6.6/main.js'),'utf8').replace("module.exports=load('./main.js');",'module.exports=factories;'),{module:box,require(){throw Error('no app')}});
  let ui=box.exports['./ui.js'].toString();
  for(const name of ['cards-ui-patches','online-local-ui-patches','due-session-ui-patches','native-assistant-ui-patches'])ui=require('../scripts/'+name+'.cjs').ui(ui);
  return ui;
}
test('exact delete UI patch is guarded, repeat/unknown baseline rejected',()=>{
  const before=baseline(),after=patch.ui(before);new vm.Script('('+after+')');
  assert.throws(()=>patch.ui(after));
  assert.throws(()=>patch.ui(before.replace('    function render() {','    function changedRender() {')));
  assert.throws(()=>patch.ui(before+'\n    function render() {'));
});
test('delete confirmation is explicit and pending answers are guarded at entry and commit',()=>{
  const after=patch.ui(baseline());
  assert.ok(after.includes("button(controls, '删除词条'"));assert.ok(after.includes("button(panel, '删除整个词条'"));
  assert.ok(after.includes("button(actions, '取消，保留词条'"));assert.ok(after.includes("info.retry ? '重试确认删除' : '确认删除整个词条'"));
  assert.equal((after.match(/请先重试保存当前作答，再删除词条/g)||[]).length,2);
  assert.ok(after.includes("const remove = button(row, '移除此义项'"));
  assert.ok(after.includes('confirm.disabled = s.busy || !info.available'));
  assert.ok(after.includes('await host.deleteWord(request.id, request.token)'));
});
test('review and queue, grading, saving and native assistant implementations remain untouched',()=>{
  const before=baseline(),patched=patch.ui(before),after=patched.replaceAll('      if (resumeWordDeleteRetry()) return; // ww-delete-pending-review\n','');
  assert.equal((patched.match(/\/\/ ww-delete-pending-review/g)||[]).length,2);
  for(const [start,end] of [['    function start(', '    function toggleSpellingHint('],['    async function refreshNativeAssistant(', '    let deleteRequest'],['    function renderReview()', '    function renderCompose()']]){
    const from=before.indexOf(start),to=end==='    let deleteRequest'?before.indexOf('    function render() {',from):before.indexOf(end,from);
    assert.ok(from>=0&&to>from,start);assert.ok(after.includes(before.slice(from,to)),start);
  }
});
