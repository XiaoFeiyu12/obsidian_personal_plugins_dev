'use strict';
// Reproducible standalone visual sample; synthetic words and memory-only answers.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'output/layout-refresh'), candidate = path.join(output, 'word-workbench');
const box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(candidate, 'main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app calls'); } });
const source = name => { const text = box.exports['./' + name + '.js'].toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); };
const css = fs.readFileSync(path.join(candidate, 'styles.css'), 'utf8');
const setup = ['cycle-scheduler', 'day-scheduler', 'core'].map(source).join('\n') + `
globalThis.cycleDependencies={'./core.js':WordWorkbenchCore,'./cycle-scheduler.js':CycleScheduler,'./day-scheduler.js':DayScheduler};
globalThis.require=id=>{if(cycleDependencies[id])return cycleDependencies[id];throw Error('Unexpected dependency '+id)};
` + ['sync-ui', 'review-aids', 'cycle-queue', 'mixed-queue', 'group-session'].map(name => 'cycleDependencies[' + JSON.stringify('./' + name + '.js') + ']=(function(){const module={exports:{}};\n' + source(name) + '\nreturn module.exports;})();').join('\n') + '\n' + source('ui');
const fixture = require('../tests/layout-ui.cjs').toString();
const script = setup + `
const makeFixture=${fixture};
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
function button(label){return [...layoutFixture.root.querySelectorAll('button')].find(node=>node.textContent===label)}
async function click(label){const node=button(label);if(!node)throw Error('找不到操作：'+label);node.click();await tick()}
async function preview(state){
  const controls=[...document.querySelectorAll('.preview-controls button')];controls.forEach(button=>button.disabled=true);
  try{
    makeFixture();
    document.querySelectorAll('.preview-controls [data-view]').forEach(node=>node.setAttribute('aria-pressed',String(node.dataset.view===state)));
    if(state==='home')return;
    const mode=layoutFixture.root.querySelector('[aria-label="学习方向"]');
    mode.value=state==='summary'?'combined':state;mode.dispatchEvent(new Event('change',{bubbles:true}));
    await click('开始今日背词');
    if(state!=='summary')return;
    let i=0;
    while(layoutFixture.root.querySelector('.ww-prompt')&&i++<30){
      const input=layoutFixture.root.querySelector('.ww-answer-form input');
      if(input){input.value=layoutFixture.answer();input.dispatchEvent(new Event('input',{bubbles:true}));layoutFixture.root.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await tick()}
      else{await click('显示答案');layoutFixture.root.querySelectorAll('.ww-grades button')[i%3===0?1:2].click();await tick()}
      const next=[...layoutFixture.root.querySelectorAll('button')].find(node=>/^(下一词|完成本轮|完成本组)$/.test(node.textContent));if(next){next.click();await tick()}
    }
  }catch(error){document.querySelector('.preview-status').textContent='预览错误：'+error.message}
  finally{controls.forEach(button=>button.disabled=false)}
}
document.querySelectorAll('[data-view]').forEach(node=>node.addEventListener('click',()=>preview(node.dataset.view)));
document.getElementById('theme').addEventListener('click',()=>{document.body.classList.toggle('theme-dark');document.getElementById('theme').textContent=document.body.classList.contains('theme-dark')?'浅色':'深色'});
void preview('home');
`;
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>背词排版预览 · 合成演示</title>
<style>
body{margin:0;background:var(--background-primary);color:var(--text-normal);font:15px system-ui;--background-primary:#fafbf9;--background-secondary:#fff;--background-secondary-alt:#f0f2ef;--background-modifier-border:#e1e5df;--background-modifier-border-hover:#e6eae3;--text-normal:#202b25;--text-muted:#59675d;--text-faint:#6e7d72;--interactive-accent:#2f6654;--text-on-accent:#fff;--color-green:#2f7656;--color-orange:#9e5a31}
body.theme-dark{--background-primary:#1c211e;--background-secondary:#242b26;--background-secondary-alt:#303a32;--background-modifier-border:#404d43;--background-modifier-border-hover:#46534a;--text-normal:#eef2ed;--text-muted:#bdc9bf;--text-faint:#9cae9f;--interactive-accent:#9dc8a8;--text-on-accent:#132719;--color-green:#a1cdb0;--color-orange:#e2b98b}
button,input,select,textarea{font:inherit}.preview-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 18px;border-bottom:1px solid var(--background-modifier-border);background:var(--background-secondary)}
.preview-controls button{min-height:44px;padding:8px 13px;border:1px solid var(--background-modifier-border);border-radius:8px;background:transparent;color:var(--text-normal);cursor:pointer}
.preview-controls button[aria-pressed="true"]{background:var(--background-secondary-alt)}.preview-controls span{font-size:12px;color:var(--text-muted);margin-right:auto}.preview-status{margin:0 18px;color:var(--text-muted)}
${css}
</style></head><body><nav class="preview-controls" aria-label="合成演示页面"><span>排版预览 · 合成数据，不保存进度</span><button data-view="home">首页</button><button data-view="recognition">认词</button><button data-view="spelling">默写</button><button data-view="summary">小结</button><button id="theme">深色</button></nav><p class="preview-status" role="status"></p><script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
fs.writeFileSync(path.join(output, 'preview.html'), html);
console.log(JSON.stringify({ generated: 'output/layout-refresh/preview.html', syntheticOnly: true, realDataAccess: false, network: false, installed: false }));
