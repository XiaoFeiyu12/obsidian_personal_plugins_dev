'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=function(report,output){
 const summary={at:report.at,status:report.status,syntheticOnly:report.syntheticOnly,memoryOnly:report.memoryOnly,installed:report.installed,
  candidateSha256:report.candidateSha256,previewSha256:report.previewSha256,
  checks:report.checks.length,failures:report.failures,requests:report.requests,pageErrors:report.pageErrors,error:report.error,
  views:report.views.length,matrix:[...new Set(report.views.map(v=>`${v.width}/${v.theme}`))],states:[...new Set(report.views.map(v=>v.state))],
  regressions:(report.regressions||[]).map(({name,result})=>({name,passed:result.passed||result.assertions||result.checks.length})),
  fullReport:'output/secondary-layout/secondary-browser-report.json',
  fullReportSHA256:crypto.createHash('sha256').update(fs.readFileSync(path.join(output,'secondary-browser-report.json'))).digest('hex'),
  limits:'Synthetic memory host in Chrome, not real Obsidian, mobile devices, live AI or cloud synchronization.'};
 fs.writeFileSync(path.join(__dirname,'../检查记录/secondary-browser.json'),JSON.stringify(summary,null,2)+'\n');return summary;
};
