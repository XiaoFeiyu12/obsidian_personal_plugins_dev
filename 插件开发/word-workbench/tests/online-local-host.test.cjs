'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const Patch = require('../scripts/online-local-main-patches.cjs');
const Saved = require('../src/saved-dictionary.js');
function harness() {
  const bundle = fs.readFileSync(path.join(root, 'output/cards/word-workbench/main.js'), 'utf8');
  const box = { exports: {} };
  vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), {module:box,require(){ throw Error('app must not load'); }});
  const factories = box.exports, cache = new Map();
  const body = id => { const s = factories[id].toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')); };
  let main = body('./main.js');
  if (!main.includes("require('./saved-dictionary.js')")) main = Patch.main(main);
  let collect = body('./collect.js');
  if (!collect.includes('if (!entry.phoneticUk)')) collect = Patch.collect(collect);
  let syncHost = body('./sync-host.js');
  if (syncHost.includes('if (this.plugin.dictionary)')) syncHost = Patch.syncHost(syncHost);
  let host, reads=0, requests=0, constructed=0;
  class Base { registerEvent(){} registerView(_, fn){this.viewFactory=fn;} addRibbonIcon(){} addCommand(){} addSettingTab(){} }
  const obsidian = {Plugin:Base,ItemView:class {},PluginSettingTab:class {},Setting:class {},Notice:class {},Platform:{isDesktopApp:false},Modal:class {},Menu:class {},requestUrl(){requests++;throw Error('unexpected network');}};
  const replacements = {
    './saved-dictionary.js': Saved,
    './ui.js':{mount(_,h){host=h;return {}; }},
    './sync-host.js':{SyncHost:class {async initialize(){} }},
    './enrich-host.js':{createClient(){return {lookup(){requests++;return Promise.resolve({senses:[]});}};}},
    './pronounce.js':{createPlayer(){return {};}}
  };
  function load(id) {
    if (id==='obsidian') return obsidian;
    if (id in replacements) return replacements[id];
    if(cache.has(id))return cache.get(id).exports;
    const m={exports:{}};cache.set(id,m);
    const code=id==='./main.js'?main+'\nmodule.exports.CollectModal=CollectModal;':id==='./collect.js'?collect:body(id);
    new vm.Script('(function(module,exports,require){'+code+'\n})').runInThisContext()(m,m.exports,load);
    return m.exports;
  }
  const Core=load('./core.js'), Collect=load('./collect.js');
  // Any residual constructor invocation is a hard failure, not a fake lookup.
  Core.Dictionary=class {constructor(){constructed++;throw Error('dictionary forbidden');}};
  const Plugin=load('./main.js'), plugin=new Plugin();
  plugin.state=Core.freshState();
  plugin.app={vault:{on(){},read(){reads++;throw Error('read forbidden');},getAbstractFileByPath(){reads++;throw Error('path lookup forbidden');}},workspace:{on(){},getLeavesOfType(){return [];}}};
  plugin.loadData=async()=>plugin.state;
  plugin.transact=async change=>(plugin.state=change(plugin.state));
  return {Core,Collect,Plugin,plugin,main,syncHost, get host(){return host;}, get counts(){return {reads,requests,constructed};}};
}
function add(h, word='known') { h.plugin.state=h.Core.addWord(h.plugin.state,word,{pos:'n.',meaning:'原释义'},'原手填音标');return h.plugin.state.entries[0]; }

test('saved identity: compatibility characters match Core identity without online requests',async()=>{
  const h=harness();add(h);
  const before=JSON.stringify(h.plugin.state);
  const result=await h.plugin.lookupReference('ｋｎｏｗｎ',{consent:true});
  assert.equal(result.provider,'saved-entry');
  assert.equal(result.word,'known');
  assert.deepEqual(h.counts,{reads:0,requests:0,constructed:0});
  assert.equal(JSON.stringify(h.plugin.state),before);
});
test('saved projection: exact form only; source, full phonetic and detached content retained',()=>{
  const h=harness(),e=add(h); e.examples=[{english:'known example',chinese:'原例句'}];
  const before=JSON.stringify(h.plugin.state),r=Saved.reference(h.plugin.state,' Known ');
  assert.equal(r.source,'已保存词条');assert.equal(r.phonetic,'原手填音标');assert.deepEqual(r.phonetics,[]);
  assert.equal(Saved.reference(h.plugin.state,'knowns'),null);
  r.rows[0].meaning='changed';r.examples[0].chinese='changed';
  assert.equal(JSON.stringify(h.plugin.state),before);
});
test('final host onload and phonetics never initialize/read dictionary or request network',async()=>{
  const h=harness();add(h);await h.plugin.onload();
  await h.plugin.viewFactory({}).onOpen();
  assert.equal(await h.host.phonetic('known'),'原手填音标');
  assert.equal(await h.host.phonetic('unknown'),'');
  assert.equal((await h.host.lookup('known')).rows[0].meaning,'原释义');
  assert.deepEqual(h.counts,{reads:0,requests:0,constructed:0});
  assert.doesNotMatch(h.main,/Core\.Dictionary|dictionaryRoot|supplementPath/);
  assert.doesNotMatch(h.syncHost,/Core\.Dictionary|plugin\.dictionary/);
});
test('reference: saved works offline without consent; only explicit consent can force online or query new form',async()=>{
  const h=harness();add(h);let calls=0;
  h.plugin.referenceLookup=async(w,o)=>{calls++;assert.equal(o.consent,true);return {word:w,provider:'mock-online'};};
  assert.equal((await h.plugin.lookupReference('known')).source,'已保存词条');
  await assert.rejects(h.plugin.lookupReference('known',{forceOnline:true}),/明确/);
  await assert.rejects(h.plugin.lookupReference('knowns'),/明确/);
  assert.equal(calls,0);
  assert.equal((await h.plugin.lookupReference('known',{forceOnline:true,consent:true})).provider,'mock-online');
  await h.plugin.lookupReference('knowns',{consent:true});assert.equal(calls,2);
  assert.equal(h.plugin.state.entries.length,1);
});
test('reference: real online adapter remains lazy and forceOnline actually reaches the request boundary',async()=>{
  const h=harness();add(h);const before=JSON.stringify(h.plugin.state);
  await h.plugin.lookupReference('known',{consent:true});assert.equal(h.counts.requests,0);
  // Intentionally failing mock transport: reaching it proves forceOnline did
  // not silently return local data. Never sends an actual internet request.
  await assert.rejects(h.plugin.lookupReference('known',{consent:true,forceOnline:true}));
  assert.equal(h.counts.requests,1);assert.equal(JSON.stringify(h.plugin.state),before);
});
test('addWord: missing stays missing, saved and concurrent manual phonetics win, progress is retained',async()=>{
  const h=harness(),e=add(h); e.progress.recognition={dueAt:'2026-11-15T04:00:00.000Z',intervalDays:2,reviews:3,correct:2,lapses:1};const progress=JSON.stringify(e.progress);
  await h.plugin.addWord('known',{meaning:'新增义项',pos:''});
  assert.equal(h.plugin.state.entries[0].phonetic,'原手填音标');
  assert.equal(JSON.stringify(h.plugin.state.entries[0].progress),progress);
  await h.plugin.addWord('unknown',{meaning:'新词',pos:''});assert.equal(h.plugin.state.entries[1].phonetic,'');
  await h.plugin.addWord('manual',{meaning:'手填',pos:''},'显式音标');assert.equal(h.plugin.state.entries[2].phonetic,'显式音标');
  h.plugin.transact=async change=>{h.plugin.state.entries[1].phonetic='并发手填';return h.plugin.state=change(h.plugin.state);};
  await h.plugin.addWord('unknown',{meaning:'并发义项',pos:''},'候选音标');
  assert.equal(h.plugin.state.entries[1].phonetic,'并发手填');assert.deepEqual(h.counts,{reads:0,requests:0,constructed:0});
});
test('addWord: same-entry UK/US fallback does not take another word phonetic or overwrite explicit entry',async()=>{
  const h=harness(),e=add(h);e.phonetic='';e.phoneticUk='uk';
  await h.plugin.addWord('known',{meaning:'义项',pos:''},'明确输入');assert.equal(h.plugin.state.entries[0].phonetic,'明确输入');
  await h.plugin.addWord('knowns',{meaning:'新词形',pos:''});assert.equal(h.plugin.state.entries[1].phonetic,'');
});
test('collect/setExtras preserves all existing phonetic fields and progress while filling missing accents',()=>{
  const h=harness(),e=add(h);e.phoneticUk='old-uk';e.phoneticUs='old-us';
  const result=h.Collect.setExtras(h.plugin.state,e.id,{phonetics:{uk:'new-uk',us:'new-us'}});
  assert.equal(result.entries[0].phonetic,'原手填音标');assert.equal(result.entries[0].phoneticUk,'old-uk');assert.equal(result.entries[0].phoneticUs,'old-us');
  const collected=h.Collect.collect(result,{word:'known',sense:{meaning:'新义项'},phonetic:'覆盖音标'}).state;
  assert.equal(collected.entries[0].phonetic,'原手填音标');
});
test('collection modal opens offline for saved/new words; explicit load alone requests enrichment',async()=>{
  const h=harness();add(h);await h.plugin.onload();
  const modal=new h.Plugin.CollectModal({},h.plugin,{kind:'word',text:'known'});
  modal.contentEl={addClass(){}};modal.render=()=>{};
  await modal.onOpen();assert.equal(h.counts.requests,0);
  assert.equal(modal.lookup.source,'已保存词条');
  await modal.load();assert.equal(h.counts.requests,1);
  const empty=new h.Plugin.CollectModal({},h.plugin,{kind:'word',text:'unknown'});
  empty.contentEl={addClass(){}};empty.render=()=>{};await empty.onOpen();
  assert.equal(empty.lookup,null);assert.equal(h.counts.requests,1);
});
