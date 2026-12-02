'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { chromium } = require(process.env.WORKBENCH_TEST_MODULES ? path.join(process.env.WORKBENCH_TEST_MODULES, 'playwright') : 'playwright');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'output/secondary-layout');
const report = { at: new Date().toISOString(), syntheticOnly: true, memoryOnly: true, installed: false, requests: 0, pageErrors: [], checks: [], failures: [], views: [] };
const assert = (ok, label) => { report.checks.push({ label, passed: !!ok }); if (!ok) report.failures.push(label); };
const button = (p, text) => p.locator('main').getByRole('button', { name: text, exact: true });
async function click(p, text) { await button(p, text).first().click(); await p.waitForTimeout(60); }
async function show(p, view, options = {}) { await p.evaluate(({view,options}) => showSecondary(view, options), {view, options}); await p.waitForTimeout(80); }
async function snapshot(p, width, theme, state) {
  await p.evaluate(() => scrollTo(0,0));
  const geometry = await p.evaluate(() => {
    const visible = n => n.checkVisibility({checkVisibilityCSS:true,checkOpacity:true});
    const rect = n => {const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
    const controls=[...document.querySelectorAll('main button,main input:not([type=checkbox]),main select,main summary')].filter(visible).map(n=>{const r=n.getBoundingClientRect(), x=r.x+r.width/2,y=r.y+r.height/2, top=y>=0&&y<innerHeight?document.elementFromPoint(x,y):null;return {text:n.getAttribute('aria-label')||n.textContent.slice(0,100),tag:n.tagName,...rect(n),unobstructed:top?n===top||n.contains(top):null}});
    const rgb = s => s.match(/[\d.]+/g)?.slice(0,3).map(Number), lum = a => a.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const contrast=[...document.querySelectorAll('main .ww-note,main .ww-banner,main .ww-material-meta,main .ww-saved,main .ww-refinement-saved,main .ww-rewrite-after')].filter(visible).map(n=>{const s=getComputedStyle(n);let parent=n,bg;while(parent){const color=getComputedStyle(parent).backgroundColor;if(color!=='rgba(0, 0, 0, 0)'&&color!=='transparent'){bg=color;break}parent=parent.parentElement}const a=lum(rgb(s.color)),b=lum(rgb(bg||'rgb(255,255,255)'));return {text:n.textContent.slice(0,90),fg:s.color,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}});
    return {scrollWidth:document.documentElement.scrollWidth,width:innerWidth,height:innerHeight,controls,contrast,module:document.querySelector('main').dataset.wwModule,subscreen:document.querySelector('main').dataset.wwSubscreen};
  });
  const file=`${theme}-${width}-${state}.png`; await p.screenshot({path:path.join(output,file),fullPage:true});
  report.views.push({width,theme,state,screenshot:file,geometry});
  assert(geometry.scrollWidth<=width+1,`${theme}/${width}/${state}: no horizontal overflow`);
  for(const c of geometry.controls){assert(c.height>=43.5,`${theme}/${width}/${state}: 44px ${c.tag} ${c.text}`);assert(c.unobstructed!==false,`${theme}/${width}/${state}: unobstructed ${c.text}`)}
  for(const c of geometry.contrast)assert(c.ratio>=4.5,`${theme}/${width}/${state}: contrast ${c.ratio.toFixed(2)} ${c.text}`);
}
async function materials(p,width,theme,module) {
  await show(p,module); await snapshot(p,width,theme,`${module}-library`);
  assert(await p.locator('.ww-material-card').count()===3,`${theme}/${width}/${module}: synthetic cards rendered`);
  await p.locator('.ww-material-card').first().getByText('例句与来源',{exact:true}).click();
  await snapshot(p,width,theme,`${module}-source-expanded`);
  await click(p,'新增'+(module==='translation'?'翻译':'写作')+'素材');
  await p.getByLabel('中文提示',{exact:true}).fill('合成临时草稿'); await p.getByLabel('英文表达',{exact:true}).fill('Synthetic draft only.');
  await snapshot(p,width,theme,`${module}-material-form`);
  const optional=p.locator('.ww-material-form summary').filter({hasText:'补充语境'});if(await optional.count()){await optional.click();await snapshot(p,width,theme,`${module}-optional-context`)}
  await p.evaluate(()=>secondaryFixture.control.fail=true);await click(p,'保存素材');
  assert(await p.getByLabel('英文表达',{exact:true}).inputValue()==='Synthetic draft only.',`${theme}/${width}/${module}: failed save retains draft`);
  assert(await p.getByRole('alert').isVisible(),`${theme}/${width}/${module}: save error visible`);
  await snapshot(p,width,theme,`${module}-save-failure`);
  await click(p,'管理话题'); await snapshot(p,width,theme,`${module}-topics`);
  await click(p,'素材库');
  const card=p.locator('.ww-material-card').filter({has:p.locator('h3',{hasText:'合成完整句'})});
  await card.getByRole('button',{name:'回忆表达',exact:true}).click();await p.waitForTimeout(40);
  await snapshot(p,width,theme,`${module}-recall`); await click(p,'看参考表达');
  assert(await p.locator('.ww-reference').isVisible(),`${theme}/${width}/${module}: reference opens explicitly`);
  await click(p,'返回素材库');
  await card.getByRole('button',{name:'背 / 默这一条',exact:true}).click();await p.waitForTimeout(40);
  await p.getByLabel('我的默写（可留空）',{exact:true}).fill('Synthetic temporary recitation.');await click(p,'看原文');
  await snapshot(p,width,theme,`${module}-recitation`);await click(p,'返回素材库');
  await card.getByRole('button',{name:'就地打磨',exact:true}).click();await p.waitForTimeout(40);
  const original=p.getByLabel('原文（拖选要改的片段）',{exact:true});await original.evaluate(n=>{n.setSelectionRange(0,8);n.dispatchEvent(new Event('select',{bubbles:true}))});
  await p.getByLabel('替换成',{exact:true}).fill('Learners');
  await p.locator('.ww-rewrite-ai summary').click();await snapshot(p,width,theme,`${module}-inline-rewrite`);
  assert(await button(p,'只给这个片段提示').isDisabled(),`${theme}/${width}/${module}: inline AI consent required`);
  await click(p,'表达打磨');await p.getByLabel('我现在的表达',{exact:true}).fill('Synthetic new draft.');
  await snapshot(p,width,theme,`${module}-refinement-edit`);
  await p.getByLabel('打磨记录',{exact:true}).selectOption({index:1});
  await snapshot(p,width,theme,`${module}-refinement-saved`);
  assert(await button(p,'获取本版AI提示').isDisabled(),`${theme}/${width}/${module}: saved AI consent required`);
  assert(await p.getByText('预置合成反馈，非真实 AI 评语。',{exact:false}).first().isVisible(),`${theme}/${width}/${module}: synthetic saved feedback visible`);
  const safe=await p.evaluate(()=>({calls:secondaryFixture.calls,events:secondaryFixture.eventsUnchanged()}));
  assert(safe.events&&Object.entries(safe.calls).filter(([k])=>k!=='save').every(([,v])=>v===0),`${theme}/${width}/${module}: no AI/files/import/delete/model/grade or schedule writes`);
}
(async()=>{
 fs.mkdirSync(output,{recursive:true}); const html=fs.readFileSync(path.join(output,'preview.html'),'utf8');report.previewSha256=crypto.createHash('sha256').update(html).digest('hex');
 report.candidateSha256=Object.fromEntries(['main.js','styles.css','manifest.json'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(output,'word-workbench',n))).digest('hex')]));
 const browser=await chromium.launch({headless:true,executablePath:process.env.WORKBENCH_TEST_BROWSER});
 try{
  for(const width of [390,320,1280])for(const theme of ['light','dark']){
   const p=await browser.newPage({viewport:{width,height:920}});p.on('pageerror',e=>report.pageErrors.push(e.message));await p.route('**/*',r=>{report.requests++;return r.abort()});await p.setContent(html);await p.locator('.ww-material-card').first().waitFor();
   if(theme==='dark')await p.getByRole('button',{name:'切换深浅色',exact:true}).click();
   for(const module of ['translation','writing'])await materials(p,width,theme,module);
   for(const [state,options] of [['practice',{}],['practice-empty',{empty:true}],['practice-mobile',{mobile:true}],['practice-failure',{practiceFail:true}]]){await show(p,'practice',options);await snapshot(p,width,theme,state);if(options.mobile)assert(await button(p,'开始批改').isDisabled(),`${width}/${theme}: mobile grading disabled`);if(options.practiceFail)assert(await p.getByRole('alert').isVisible(),`${width}/${theme}: practice load failure visible`);assert(await p.evaluate(()=>Object.values(secondaryFixture.calls).every(v=>v===0)),`${width}/${theme}/${state}: no host mutation`)}
   for(const options of [{syncIssue:true},{pendingWrite:true}]){await show(p,'translation',options);await snapshot(p,width,theme,options.syncIssue?'sync-issue':'sync-pending');assert(await p.locator('.ww-sync-panel').evaluate(n=>n.open),`${width}/${theme}: sync issue/pending open and visible`)}
   await show(p,'translation');await click(p,'新增翻译素材');await p.getByLabel('中文提示',{exact:true}).fill('内存草稿');await click(p,'写作');await click(p,'翻译');assert(await p.getByLabel('中文提示',{exact:true}).inputValue()==='内存草稿',`${width}/${theme}: module switch preserves draft`);
   await p.goto('about:blank');await p.setContent(html);await p.locator('.ww-material-card').first().waitFor();assert(await p.locator('.ww-material-form').count()===0,`${width}/${theme}: reload resets memory-only draft`);
   if(width===390&&theme==='light')console.log('First 390 light group completed: '+report.failures.length+' layout failures');
   await p.close();
  }
  const p=await browser.newPage({viewport:{width:1280,height:920}});await p.setContent(html);await p.locator('.ww-material-card').first().waitFor();
  for(const [name,min] of Object.entries({expression:26,recitation:51,rewrite:24,mixed:63})){const result=await p.evaluate(require('../tests/'+name+'-ui.cjs'));(report.regressions||=[]).push({name,result});assert((result.passed||result.assertions||result.checks.length)>=min,`${name}: baseline synthetic regression >=${min}`)}await p.close();
  assert(report.requests===0&&!report.pageErrors.length,'No network or page errors');report.status=report.failures.length?'failed':'passed';if(report.failures.length)process.exitCode=1;
 }catch(e){report.status='error';report.error=e.stack;process.exitCode=1}finally{await browser.close();fs.writeFileSync(path.join(output,'secondary-browser-report.json'),JSON.stringify(report,null,2)+'\n');
  // Keep the reproducible full geometry local; version only compact evidence.
  require('./secondary-browser-summary.cjs')(report,output);
 }
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,views:report.views.length,failures:report.failures,error:report.error},null,2));
})();
