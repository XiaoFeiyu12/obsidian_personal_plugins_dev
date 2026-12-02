'use strict';
// Approved 0.7.1 -> 0.7.2 only. Default dry-run; no reload, network or learning-data writes.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),vault=path.resolve(root,'../..');
const installed=path.join(vault,'.obsidian/plugins/word-workbench'),candidateDir=path.join(root,'output/cards/word-workbench');
const names=['main.js','styles.css','manifest.json'],tag='word-workbench-before-0.7.2';
const approved={
  'main.js':'139407efde63a0210b4ead98687198a08607c5dcbf8c2c5a0ec0b198678c0d93',
  'styles.css':'2593bac17e409a708883c2c30b14e2fb79ff274ca697aac5a08f355542e1cb1d',
  'manifest.json':'70e9f4d2b4ce26def5908b1236bf3e556ed3ff7381194707544d5ecfbd22dc26'
};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const json=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const git=(args,input)=>cp.execFileSync('git',['-C',vault,...args],{input,maxBuffer:10000000});
const text=(args,input)=>git(args,input).toString('utf8').trim();
const build=json('检查记录/cards-build.json'),browser=json('检查记录/cards-browser.json'),old=json('检查记录/cards-interactions-deploy.json');
if(build.version!=='0.7.2'||build.schedulerTouched||build.dataMigration||build.offlineDictionaryReads!==false||build.unchangedFactories.some(r=>!r.unchanged))throw Error('构建记录不符');
if(browser.candidateSha256!==approved['main.js']||browser.failures.length||browser.requests!==0||browser.checks.length!==517||browser.checks.some(r=>!r.ok))throw Error('准确候选的浏览器检查未通过');
const candidate=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(candidateDir,n))]));
const current=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(installed,n))]));
for(const n of names){
  if(sha(candidate[n])!==approved[n]||build.files[n].sha256!==approved[n])throw Error('非准确获批候选：'+n);
  if(sha(current[n])!==old.files[n])throw Error('当前代码不同于0.7.1回执，未覆盖：'+n);
}
const cm=JSON.parse(candidate['manifest.json']),im=JSON.parse(current['manifest.json']);
if(cm.id!=='word-workbench'||cm.version!=='0.7.2'||cm.isDesktopOnly!==false||im.version!=='0.7.1')throw Error('manifest不符，不重复安装');
const dataPath=path.join(installed,'data.json'),before=sha(fs.readFileSync(dataPath)); // hash only; never parse or write.
if(!process.argv.includes('--apply')){console.log(JSON.stringify({dryRun:true,from:im.version,to:cm.version,files:approved,rollbackTag:tag,dataSha256:before},null,2));process.exit(0);}
if(!text(['tag','--list',tag])){
  const rows=names.slice().sort().map(n=>'100644 blob '+text(['hash-object','-w','--no-filters','--',path.join(installed,n)])+'\t'+n+'\n').join('');
  const tree=text(['mktree'],rows),commit=text(['commit-tree',tree,'-p','HEAD','-m','保存0.7.2安装前的0.7.1三个代码文件，不包含学习数据']);
  git(['tag',tag,commit]);
}
for(const n of names)if(!git(['show',tag+':'+n]).equals(current[n]))throw Error('回退标签不符，未安装');
for(const n of names)if(!fs.readFileSync(path.join(installed,n)).equals(current[n]))throw Error('预检后代码变化，未安装');
const written=[];
try{
  for(const n of names){fs.writeFileSync(path.join(installed,n),candidate[n]);written.push(n);if(sha(fs.readFileSync(path.join(installed,n)))!==approved[n])throw Error('写后校验失败：'+n);}
}catch(e){throw Error(e.message+'；已写入'+written.join(',')+'；回退代码标签'+tag+'；未写data.json，不自动重试');}
const after=sha(fs.readFileSync(dataPath));
const report={at:new Date().toISOString(),approval:'用户明确回复“允许更新到0.7.2”，限准确三个代码文件',from:'0.7.1',to:'0.7.2',installedToDisk:true,reloaded:false,
  rollbackTag:tag,rollbackCommit:text(['rev-parse',tag]),rollback:'仅用 git show '+tag+':<文件> 恢复三个代码文件后重启；代码专用树，禁止整库checkout，不动data.json',
  files:approved,dataSha256Before:before,dataSha256After:after,dataUnchanged:before===after,wordFilesDeleted:false,syncSettingsChanged:false};
fs.writeFileSync(path.join(root,'检查记录/online-local-deploy.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));if(!report.dataUnchanged)process.exitCode=1;
