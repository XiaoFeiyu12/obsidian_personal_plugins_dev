'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require(path.join(process.env.WORKBENCH_TEST_MODULES||'C:/Users/liu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const root=path.resolve(__dirname,'..'),out=path.join(root,'output/free-dictionary');
const report={at:new Date().toISOString(),syntheticOnly:true,memoryOnly:true,installed:false,realMobileVerified:false,networkRequests:0,pageErrors:[],checks:[],failures:[],views:[],fixtures:[],regressions:[]};
const assert=(ok,label)=>{report.checks.push({ok:!!ok,label});if(!ok)report.failures.push(label)};
async function snapshot(p,width,theme,state){
 await p.evaluate(()=>scrollTo(0,0));
 const geometry=await p.evaluate(()=>{const root=demo.root;const controls=[...root.querySelectorAll('button,input:not([type=checkbox]),select,summary')].filter(n=>n.checkVisibility()).map(n=>{const r=n.getBoundingClientRect();return{text:n.getAttribute('aria-label')||n.textContent.slice(0,70),tag:n.tagName,x:r.x,y:r.y,width:r.width,height:r.height}});const save=[...root.querySelectorAll('button')].find(n=>n.textContent==='保存');const measure=a=>{if(!a)return null;const chain=[];for(let n=a;n;n=n.parentElement){const s=getComputedStyle(n);chain.push({tag:n.tagName,class:n.className,color:s.color,bg:s.backgroundColor,opacity:s.opacity})}const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number),lum=a=>a.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const fg=lum(rgb(chain[0].color)),bg=lum(rgb(chain.find(n=>n.bg!=='rgba(0, 0, 0, 0)'&&n.bg!=='transparent').bg));return{contrast:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),chain}};const sourceLink=measure(root.querySelector('.ww-online-dictionary a')),onlineError=measure(root.querySelector('.ww-online-error'));const colored=[...root.querySelectorAll('.ww-free-compose > h2,.ww-lookup-bar input,.ww-online-phonetic,.ww-online-results .ww-label,.ww-online-results select,.ww-online-reference > summary,.ww-online-reference > h4,.ww-online-example p,.ww-online-phrase,.ww-target-word')].filter(n=>n.checkVisibility()).map(n=>({text:(n.value||n.textContent).slice(0,90),...measure(n)}));return{sourceLink,onlineError,colored,viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,rootWidth:root.clientWidth,rootScrollWidth:root.scrollWidth,controls,saveY:save?.getBoundingClientRect().y,examples:root.querySelectorAll('.ww-online-results li').length}});
 const screenshot=theme+'-'+width+'-'+state+'.png';await p.screenshot({path:path.join(out,screenshot),fullPage:true});report.views.push({width,theme,state,screenshot,geometry});
 assert(geometry.scrollWidth<=width+1&&geometry.rootScrollWidth<=geometry.rootWidth+1,`${theme}/${width}/${state}: no horizontal overflow`);
 if(geometry.sourceLink)assert(geometry.sourceLink.contrast>=4.5,theme+'/'+width+'/'+state+': source link contrast '+geometry.sourceLink.contrast);
 if(geometry.onlineError)assert(geometry.onlineError.contrast>=4.5,theme+'/'+width+'/'+state+': online error contrast '+geometry.onlineError.contrast);
 for(const c of geometry.colored)assert(c.contrast>=4.5,theme+'/'+width+'/'+state+': color text contrast '+c.contrast+' '+c.text);
 for(const c of geometry.controls)assert(c.height>=43.5,`${theme}/${width}/${state}: 44px ${c.tag} ${c.text}`);
 if(state==='long')assert(geometry.saveY<=report.views.find(v=>v.width===width&&v.theme===theme&&v.state==='rich').geometry.saveY+1,`${theme}/${width}/long: save not buried (y=${Math.round(geometry.saveY)})`);
}
(async()=>{
 const html=fs.readFileSync(path.join(out,'preview.html'),'utf8');report.sourceHashes=Object.fromEntries(['main.js','styles.css','manifest.json'].map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(out,'word-workbench',n))).digest('hex')]));report.previewSha256=crypto.createHash('sha256').update(html).digest('hex');
 const browser=await chromium.launch({headless:true,executablePath:process.env.WORKBENCH_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  for(const width of [390,320,1280])for(const theme of ['light','dark']){
   const p=await browser.newPage({viewport:{width,height:920}});p.on('pageerror',e=>report.pageErrors.push(e.message));await p.route('**/*',r=>{report.networkRequests++;return r.abort()});await p.setContent(html);await p.locator('.ww-compose').waitFor({timeout:5000}).catch(()=>p.locator('main').waitFor());if(theme==='dark')await p.evaluate(()=>document.body.classList.add('theme-dark'));
   try{const result=await p.evaluate(()=>runDictionaryChecks({keepMounted:true}));report.fixtures.push({width,theme,result});assert(result.failed===0&&result.passed===26&&result.checks.every(c=>c.ok),`${width}/${theme}: free dictionary fixture`)}catch(e){report.fixtures.push({width,theme,error:e.message});assert(false,`${width}/${theme}: fixture ${e.message}`)}
   if(width===390&&theme==='light')console.log('First fixture390: '+JSON.stringify(report.fixtures.at(-1)));
   for(const state of ['initial','rich','selected','save-failure','offline','missing','loading','malicious','long']){
    await p.evaluate(s=>showDictionary(s),state);await snapshot(p,width,theme,state);
    if(state==='initial'){
     assert(await p.locator('.ww-online-privacy').isVisible(),width+'/'+theme+': foreground query privacy stays visible');
     assert(!(await p.locator('.ww-stats').isVisible()),width+'/'+theme+': compose omits irrelevant statistics');
     assert(!(await p.getByRole('button',{name:'查词典',exact:true}).isVisible()),width+'/'+theme+': local fallback is secondary');
     await p.locator('.ww-compose-more > summary').click();
     assert(await p.getByRole('button',{name:'查词典',exact:true}).isVisible()&&await p.getByLabel('原文来源',{exact:true}).isVisible(),width+'/'+theme+': real pointer expands fallback and source');
     await snapshot(p,width,theme,'more-expanded');
    }
    if(state==='rich'){const details=p.locator('.ww-online-dictionary details');for(let i=0;i<await details.count();i++)await details.nth(i).locator('summary').click();if(await details.count()){await snapshot(p,width,theme,'rich-expanded');assert(await p.getByText('We noticed a signal near the workshop, step 1.',{exact:true}).isVisible()&&await p.getByText('我们在工作坊附近注意到一个信号，第 1 步。',{exact:true}).isVisible(),width+'/'+theme+': expanded bilingual reference visible')}}
    if(state==='selected')assert(await p.evaluate(()=>demo.saves.length===0&&demo.state().entries.length===0),`${width}/${theme}: choosing never saves`);
    if(state==='malicious')assert(await p.evaluate(()=>!demo.root.querySelector('.ww-online-dictionary img,.ww-online-dictionary script,.ww-online-dictionary a[href^="javascript:"]')&&demo.root.textContent.includes('<img src=x')),`${width}/${theme}: malicious markup and untrusted URL inert`);
   }
   await p.evaluate(()=>showDictionary('selected'));await p.evaluate(()=>demoClick('保存'));assert(await p.evaluate(()=>demo.state().entries.length===1),`${width}/${theme}: preview save memory only`);
   await p.goto('about:blank');await p.setContent(html);await p.waitForTimeout(80);assert(await p.evaluate(()=>demo.state().entries.length===0),`${width}/${theme}: reload clears memory`);await p.close();
  }
  const p=await browser.newPage({viewport:{width:1280,height:920}});await p.setContent(html);await p.waitForTimeout(80);await p.evaluate(()=>demo.destroy());
  for(const [name,min] of Object.entries({mixed:63,expression:26,recitation:51,rewrite:24})){try{const result=await p.evaluate(require('../tests/'+name+'-ui.cjs'));report.regressions.push({name,result});assert((result.passed||result.assertions||result.checks?.length)>=min,`${name}: >=${min} baseline`)}catch(e){report.regressions.push({name,error:e.message});assert(false,`${name}: ${e.message}`)}}await p.close();
  assert(report.networkRequests===0&&report.pageErrors.length===0,'No network or page errors');report.status=report.failures.length?'failed':'passed';
 }catch(e){report.status='error';report.error=e.stack}finally{await browser.close();fs.writeFileSync(path.join(out,'free-dictionary-browser-report.json'),JSON.stringify(report,null,2)+'\n');fs.mkdirSync(path.join(root,'检查记录'),{recursive:true});fs.writeFileSync(path.join(root,'检查记录/free-dictionary-browser.json'),JSON.stringify({at:report.at,status:report.status,syntheticOnly:true,memoryOnly:true,installed:false,realMobileVerified:false,browser:'Chrome via Playwright',matrix:{widths:[390,320,1280],themes:['light','dark'],states:new Set(report.views.map(v=>v.state)).size,views:report.views.length},checks:report.checks.length,failureCount:report.failures.length,failures:[...new Set(report.failures.map(s=>s.replace(/^(?:light|dark)\/\d+\//,'matrix/').replace(/^\d+\/(?:light|dark):/,'matrix:')))],sourceHashes:report.sourceHashes,previewSha256:report.previewSha256,fixtures:report.fixtures.map(f=>({width:f.width,theme:f.theme,passed:f.result?.passed,error:f.error})),regressions:report.regressions.map(r=>({name:r.name,passed:r.result?.passed||r.result?.assertions||r.result?.checks?.length,error:r.error})),networkRequests:report.networkRequests,pageErrors:report.pageErrors,error:report.error})+'\n')}
 console.log(JSON.stringify({status:report.status,checks:report.checks.length,views:report.views.length,failures:report.failures,error:report.error},null,2));if(report.status!=='passed')process.exitCode=1;
})();
