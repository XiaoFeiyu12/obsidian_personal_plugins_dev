'use strict';
// Browser-only synthetic fixtures. No app, network, real learning data, or storage.
module.exports = async function mixedUIChecks() {
  const Core = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI;
  const checks = [], fixtures = [];
  const ok = (value, label) => { if (!value) throw Error(label); checks.push(label); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 20));
  const find = (f, text) => [...f.root.querySelectorAll('button')].find(n => n.textContent === text);
  const click = async (f, text) => { const n = find(f, text); if (!n) throw Error('Missing button '+text+'\n'+f.root.textContent); n.click(); await tick(); };
  const type = (f, text) => { const n = f.root.querySelector('.ww-answer-form input'); n.value = text; n.dispatchEvent(new Event('input', { bubbles: true })); };
  const submit = async f => { f.root.querySelector('form').dispatchEvent(new Event('submit', { bubbles:true, cancelable:true })); await tick(); };
  const next = async f => { const n = [...f.root.querySelectorAll('button')].find(n => /^(下一词|完成本轮|完成本组)$/.test(n.textContent)); if (!n) throw Error('Missing next '+f.root.textContent); n.click(); await tick(); };
  const noOverflow = label => ok(document.documentElement.scrollWidth <= innerWidth + 1, label+' no horizontal overflow');
  function mount(count = 12, old = 6) {
    let state = Core.freshState();
    for(let i=0;i<count;i++) state=Core.addWord(state, 'synthetic'+String.fromCharCode(97+i), {pos:'n.',meaning:'纯合成释义'+i}, '/test/');
    for(const e of state.entries.slice(0,old)) for(const mode of ['recognition','spelling']) e.progress[mode]={...Core.schedule(null,3,'2001-01-01T00:00:00.000Z'),reviews:1,correct:1,lapses:0};
    const oldIds=new Set(state.entries.slice(0,old).map(e=>e.id));
    const root=document.createElement('main');document.body.appendChild(root);
    const attempts=[], control={fail:false,writeThenFail:false};
    const ui=UI.mount(root,{preview:true,getState:()=>state,canImport:()=>true,sourceExists:()=>false,phonetic:async()=>'/test/',
      syncInfo:()=>({mode:'legacy',issue:'',records:0,pendingWrite:false,conflicts:[],rollbackWarning:false}),
      acceptTyped:async(id,mode,typed,eventId)=>{state=Core.acceptTypedAsCorrect(state,{id,mode,typed,eventId});},
      record:async event=>{attempts.push({...event});if(control.fail)throw Error('synthetic save failure');state=Core.review(state,event);if(control.writeThenFail)throw Error('synthetic lost acknowledgement');}
    });
    const f={root,ui,attempts,control,oldIds,get state(){return state;}}; fixtures.push(f); return f;
  }
  async function start(f,size='5',direction='combined') {
    const count=f.root.querySelector('[aria-label="每组词数"]');ok(!!count,'group size select exists');
    count.value=size;count.dispatchEvent(new Event('change',{bubbles:true}));
    const mode=f.root.querySelector('[aria-label="学习方向"]');if(mode){mode.value=direction;mode.dispatchEvent(new Event('change',{bubbles:true}));}
    await click(f,'开始今日背词');
  }
  async function answer(f,grade=3) {
    if(f.root.querySelector('.ww-answer-form')) {
      // Clue maps unambiguously to one of our synthetic words.
      const clue=f.root.querySelector('.ww-prompt').textContent;
      const e=f.state.entries.find(e=>Core.clue(e)===clue);
      if(!e)throw Error('Cannot identify synthetic spelling clue '+clue);
      type(f,e.word);await submit(f);
    } else { await click(f,'显示答案');f.root.querySelectorAll('.ww-grades button')[grade-1].click();await tick(); }
  }
  try {
    const Session=globalThis.cycleDependencies['./group-session.js'];
    ok(Session.learningDay(new Date('2026-11-11T00:00:00+08:00'))==='2026-11-10','midnight belongs to preceding learning day');
    ok(Session.learningDay(new Date('2026-11-11T03:59:59+08:00'))==='2026-11-10','03:59 belongs to preceding learning day');
    ok(Session.learningDay(new Date('2026-11-11T04:00:00+08:00'))==='2026-11-11','04:00 starts current learning day');
    ok(Session.learningDay(new Date('2026-01-01T03:59:59+08:00'))==='2025-12-31','learning day crosses year correctly');
    const history={entries:[{id:'a'},{id:'b'}],events:[
      {entryId:'a',at:'2026-11-11T03:59:59+08:00',day:'preserve-old-day',correct:true},
      {entryId:'b',at:'2026-11-11T04:00:00+08:00',day:'preserve-old-day',correct:false},
      {entryId:'b',at:'2026-11-12T03:59:59+08:00',day:'preserve-old-day',correct:true},
      {entryId:'a',at:'2026-11-12T04:00:00+08:00',day:'preserve-old-day',correct:true}]};
    const beforeHistory=JSON.stringify(history),today=Session.todayStats(history,new Date('2026-11-11T20:00:00+08:00'));
    ok(today.attempts===2&&today.reviewed===1&&today.correct===1,'todayStats groups event.at across 04 boundary and deduplicates words');
    ok(JSON.stringify(history)===beforeHistory,'todayStats preserves legacy day fields and all history');
    const Day=globalThis.DayScheduler;
    const morning=Day.schedule(null,3,'2026-11-11T04:01:00+08:00'),night=Day.schedule(null,3,'2026-11-12T03:59:00+08:00');
    ok(morning.dueAt===night.dueAt&&morning.dueAt==='2026-11-11T20:00:00.000Z','same learning day different hours schedules same next 04:00');
    ok(Day.schedule(null,3,'2026-11-12T04:00:00+08:00').dueAt==='2026-11-12T20:00:00.000Z','crossing 04 boundary schedules following calendar learning day');
    const legacyProgress={dueAt:'2026-11-11T23:00:00+08:00',intervalDays:1};const savedLegacy=JSON.stringify(legacyProgress);
    ok(Day.isDue(legacyProgress,new Date('2026-11-11T05:00:00+08:00')),'legacy future hour within current learning day is already due');
    ok(JSON.stringify(legacyProgress)===savedLegacy,'due check never rewrites legacy dueAt');
    const f=mount();
    for(const name of ['翻译','写作']) {
      await click(f,name);const before=f.root.querySelector('.ww-stats')?.textContent;
      ok(typeof before==='string'&&before.length>0,name+' has module-specific stats');
      window.dispatchEvent(new Event('focus'));await tick();
      ok(f.root.querySelector('.ww-stats')?.textContent===before,name+' focus leaves module stats byte-for-byte unchanged');
    }
    await click(f,'词汇');
    ok(/学习日 \d{4}-\d{2}-\d{2}.*04:00/.test(f.root.querySelector('.ww-learning-day')?.textContent||''),'learning day and local 04:00 boundary displayed');
    ok(f.root.textContent.includes('今日作答')&&!f.root.textContent.includes('今日新增'),'today uses answer count not unsupported firstSeen time');
    const beforeRead=JSON.stringify(f.state); Session.todayStats(f.state,new Date('2026-11-11T04:00:00+08:00'));
    ok(JSON.stringify(f.state)===beforeRead,'learning-day stats leaves historical state unchanged');
    ok(!find(f,'导入旧词'),'legacy import absent even when host.canImport returns true');
    const sizes=f.root.querySelector('[aria-label="每组词数"]');
    ok(sizes?.value==='5' && [...sizes.options].map(n=>n.value).join(',')==='5,10','default five and explicit five/ten choices');
    noOverflow('library');await start(f);
    ok(!/\b\d{2}:\d{2}\b/.test(f.root.querySelector('.ww-next-review')?.textContent||''),'review schedule presents day only, not hours and minutes');
    let guard=0;
    while(f.root.querySelector('.ww-prompt') && guard++<30){await answer(f,2);await next(f);}
    ok(guard<30,'group terminates');
    const ids=[...new Set(f.attempts.map(e=>e.id))];
    ok(ids.length===5 && f.attempts.length===10,'five distinct words and ten direction cards');
    ok(ids.some(id=>f.oldIds.has(id)) && ids.some(id=>!f.oldIds.has(id)),'group contains old and new words');
    for(const id of ids){const r=f.attempts.findIndex(e=>e.id===id&&e.mode==='recognition'),s=f.attempts.findIndex(e=>e.id===id&&e.mode==='spelling');ok(r>=0&&s>r+1,'recognition precedes spelling with intervening other word '+id);}
    const summary=f.root.querySelector('.ww-group-summary');ok(!!summary,'group summary exists');
    ok(Number(summary.dataset.completedWords)===5&&Number(summary.dataset.newWords)+Number(summary.dataset.reviewWords)===5,'summary counts five distinct words and fixed new/old classification');
    ok(Number(summary.getAttribute('data-recognition-2'))===5&&Number(summary.getAttribute('data-recognition-3'))===0,'grade two remains vague rather than remembered');
    ok(Number(summary.dataset.spellingCorrect)===5&&Number(summary.dataset.spellingTotal)===5,'summary counts independent first spelling outcomes');
    ok(f.root.textContent.includes('本组完成') && !!find(f,'继续下一组'),'completed group title and continue action');
    ok(/模糊/.test(summary.textContent)&&!/掌握率|已掌握/.test(summary.textContent),'summary separates vague recognition and makes no mastery claim');
    ok(ids.every(id=>summary.textContent.includes(f.state.entries.find(e=>e.id===id).word)),'vague first recognitions remain in needs-review words');
    noOverflow('summary');
    globalThis.mixedSummaryText=summary.textContent;
    f.ui.destroy();f.root.remove();

    const ten=mount(22,11);await start(ten,'10');
    let n=0;while(ten.root.querySelector('.ww-prompt')&&n++<30){await answer(ten);await next(ten);}
    ok(new Set(ten.attempts.map(e=>e.id)).size===10&&ten.attempts.length===20,'ten-word option uses distinct words not cards');
    ten.ui.destroy();ten.root.remove();

    const empty=mount(0,0);await start(empty);
    ok(!empty.root.textContent.includes('本组完成')&&!empty.root.querySelector('.ww-group-summary'),'zero-card queue never claims completion or achievement');
    empty.ui.destroy();empty.root.remove();

    const grades=mount(3,0);await start(grades,'5','recognition');
    for(const grade of [1,3,4]){await answer(grades,grade);await next(grades);}
    const gs=grades.root.querySelector('.ww-group-summary');
    ok([1,3,4].every(n=>Number(gs.getAttribute('data-recognition-'+n))===1)&&Number(gs.getAttribute('data-recognition-2'))===0,'forgotten remembered fluent first grades have independent counters');
    grades.ui.destroy();grades.root.remove();

    const corrected=mount(1,0);await start(corrected,'5','spelling');type(corrected,'syntheticalias');await submit(corrected);await click(corrected,'确认没想起来');
    await click(corrected,'这也是正确答案（加入别名）');await next(corrected);
    const cs=corrected.root.querySelector('.ww-group-summary');
    ok(Number(cs.dataset.corrections)===1&&Number(cs.dataset.spellingTotal)===1&&Number(cs.dataset.spellingCorrect)===0,'accepted answer correction counted separately and cannot overwrite first error');
    ok(cs.textContent.includes(corrected.state.entries[0].word),'accepted answer correction preserves needs-review word');
    corrected.ui.destroy();corrected.root.remove();

    const retry=mount(1,0);await start(retry,'5','spelling');
    type(retry,'draft-before-focus');const originalInput=retry.root.querySelector('.ww-answer-form input');originalInput.focus();originalInput.setSelectionRange(1,4);
    window.dispatchEvent(new Event('focus'));await tick();
    ok(retry.root.querySelector('.ww-answer-form input')===originalInput&&originalInput.value==='draft-before-focus'&&originalInput.selectionStart===1&&originalInput.selectionEnd===4,'learning-day focus refresh preserves input node draft and selection');
    type(retry,'wrong');await submit(retry);
    ok(!retry.attempts.length&&!retry.root.querySelector('.ww-result'),'unconfirmed mismatch does not save or show success');
    type(retry,retry.state.entries[0].word);retry.control.fail=true;await submit(retry);
    ok(!retry.state.events.length&&!retry.root.querySelector('.ww-result'),'save failure neither commits nor advances');
    const intent=JSON.stringify(retry.attempts.at(-1));
    await click(retry,'词条本');await click(retry,'开始今日背词');
    ok(!!find(retry,'重试保存')&&retry.root.querySelector('.ww-answer-form input')?.value===retry.state.entries[0].word,'new-group action returns to original pending question and frozen answer');
    ok(retry.attempts.length===1&&JSON.stringify(retry.attempts[0])===intent&&!retry.state.events.length,'returning to pending review does not regenerate or persist intent');
    retry.control.fail=false;retry.control.writeThenFail=true;
    await click(retry,'重试保存');
    ok(retry.state.events.length===1&&!retry.root.querySelector('.ww-result'),'write then failed acknowledgement stays pending');
    retry.control.writeThenFail=false;await click(retry,'重试保存');
    ok(retry.state.events.length===1&&retry.attempts.every(e=>JSON.stringify(e)===intent),'same event retry does not duplicate persistence');
    await next(retry);
    const retrySummary=retry.root.querySelector('.ww-group-summary');ok(!!retrySummary,'retried group obtains one summary');
    ok(Number(retrySummary.dataset.completedWords)===1&&Number(retrySummary.dataset.spellingCorrect)===1&&Number(retrySummary.dataset.spellingTotal)===1,'failed acknowledgement retries count exactly one first spelling');
    globalThis.mixedRetrySummaryText=retrySummary.textContent;
    noOverflow('retry summary');
    retry.ui.destroy();retry.root.remove();

    const supplement=mount(1,0);await start(supplement,'5','recognition');
    await click(supplement,'没想起来');await click(supplement,'本轮稍后再练一次');await next(supplement);
    const before=JSON.stringify(supplement.state.entries[0].progress);await answer(supplement,3);await next(supplement);
    ok(JSON.stringify(supplement.state.entries[0].progress)===before,'optional supplemental success does not reschedule');
    const ss=supplement.root.querySelector('.ww-group-summary');
    ok(Number(ss?.getAttribute('data-recognition-1'))===1&&Number(ss?.getAttribute('data-recognition-3'))===0&&Number(ss?.dataset.supplements)===1,'first forgetting and supplemental success counted separately');
    ok(ss?.textContent.includes(supplement.state.entries[0].word)&&/忘记|没想起/.test(ss.textContent),'supplemental success never erases first forgetting');
    globalThis.mixedSupplementSummaryText=ss.textContent;
    noOverflow('supplement summary');
    globalThis.mixedScreenshot={cleanup(){for(const x of fixtures){x.ui.destroy();x.root.remove();}delete globalThis.mixedScreenshot;}};
    return {checks,assertions:checks.length,summaryText:globalThis.mixedSummaryText,retrySummaryText:globalThis.mixedRetrySummaryText,supplementSummaryText:globalThis.mixedSupplementSummaryText};
  }catch(error){for(const f of fixtures){f.ui.destroy();f.root.remove();}throw error;}
};
