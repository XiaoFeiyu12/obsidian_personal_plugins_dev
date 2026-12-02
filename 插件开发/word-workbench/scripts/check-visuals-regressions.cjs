'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
for(const [name,dir,html]of [['check-free-dictionary-browser.cjs','output/free-dictionary','dictionary.html'],['check-secondary-browser.cjs','output/secondary-layout','secondary.html']]){
  let code=fs.readFileSync(path.join(__dirname,name),'utf8').replaceAll(dir,'output/learning-visuals').replaceAll('preview.html',html).replaceAll('检查记录/free-dictionary-browser.json','检查记录/visuals-dictionary-browser.json');
  code=code.replace("require('./secondary-browser-summary.cjs')(report,output);","fs.writeFileSync(path.join(root,'检查记录/visuals-secondary-browser.json'),JSON.stringify({at:report.at,status:report.status,syntheticOnly:true,installed:false,checks:report.checks.length,views:report.views.length,failures:report.failures,pageErrors:report.pageErrors,requests:report.requests,error:report.error})+'\\n');");
  const loader=`const Module=require('node:module');const m=new Module(${JSON.stringify(path.join(__dirname,name))},module);m.filename=${JSON.stringify(path.join(__dirname,name))};m.paths=module.paths;m._compile(${JSON.stringify(code)},m.filename);`;
  const r=spawnSync(process.execPath,['-e',loader],{encoding:'utf8',maxBuffer:8*1024*1024,env:{...process.env,WORKBENCH_TEST_MODULES:process.env.WORKBENCH_TEST_MODULES||'C:/Users/liu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',WORKBENCH_TEST_BROWSER:process.env.WORKBENCH_TEST_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe'}});
  console.log(name,r.stdout.slice(-1600));if(r.status!==0){console.error(r.stderr);process.exitCode=1;break;}
}
