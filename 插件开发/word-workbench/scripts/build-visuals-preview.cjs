'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),out=path.join(root,'output/learning-visuals');
function generate(name,oldDir,file){
  let code=fs.readFileSync(path.join(__dirname,name),'utf8').replaceAll(oldDir,'output/learning-visuals').replaceAll('preview.html',file);
  code=code.replace("['sync-ui','review-aids','cycle-queue','mixed-queue','group-session']","['sync-ui','review-aids','cycle-queue','mixed-queue','group-session','learning-visuals','word-network','learning-visuals-ui']");
  const mod=new Module(path.join(__dirname,name),module);mod.filename=path.join(__dirname,name);mod.paths=module.paths;mod._compile(code,mod.filename);
}
generate('build-free-dictionary-preview.cjs','output/free-dictionary','dictionary.html');
generate('build-secondary-preview.cjs','output/secondary-layout','secondary.html');
let html=fs.readFileSync(path.join(out,'secondary.html'),'utf8');
// Only this explicitly synthetic preview receives sample records; product never fabricates data.
html=html.replace('let state = C.freshState();',`let state = C.freshState();
for(const [word,meaning,source] of [['signal','信号','合成来源/实验记录.md'],['sample','样本','合成来源/实验记录.md'],['evidence','证据','合成来源/论文阅读.md'],['method','方法','合成来源/论文阅读.md'],['independent','独立的','']]) state=C.addWord(state,word,{pos:'n.',meaning},'',[],source);
const demoNow=new Date();for(let i=0;i<36;i++){const at=new Date(demoNow);at.setDate(at.getDate()-i*2);at.setHours(10,0,0,0);if(at>demoNow)at.setDate(at.getDate()-1);for(let j=0;j<1+i%4;j++)state.events.push({id:'synthetic-'+i+'-'+j,entryId:state.entries[(i+j)%5].id,at:at.toISOString(),mode:'recognition',grade:3,correct:true});}
`);
html=html.replace(" if(view==='refinement')await click('表达打磨');"," if(view==='refinement')await click('表达打磨');\n if(view==='visuals'){await click('词汇');await click('学习足迹');}");
html=html.replace('<button data-preview-view="translation">','<button data-preview-view="visuals">热力图与来源图谱</button><button data-preview-view="translation">');
html=html.replace('<p>合成内容', '<p>视觉候选0.6.6 · 热图与关系全部为明确标记的合成样例，不是真实学习足迹。<a href="dictionary.html">查词预览</a> · 合成内容');
fs.writeFileSync(path.join(out,'secondary.html'),html);fs.writeFileSync(path.join(out,'preview.html'),html);
console.log(JSON.stringify({preview:'output/learning-visuals/preview.html',syntheticOnly:true,installed:false}));
