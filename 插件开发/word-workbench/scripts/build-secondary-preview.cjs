'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'output/secondary-layout'), candidate = path.join(output, 'word-workbench');
const box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(candidate, 'main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('Host disabled'); } });
const source = name => { const s = box.exports['./' + name + '.js'].toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')); };
const setup = ['cycle-scheduler', 'day-scheduler', 'core'].map(source).join('\n') + '\nglobalThis.cycleDependencies={"./core.js":WordWorkbenchCore,"./cycle-scheduler.js":CycleScheduler,"./day-scheduler.js":DayScheduler};globalThis.require=id=>{if(cycleDependencies[id])return cycleDependencies[id];throw Error("Disabled dependency "+id)};\n' + ['sync-ui','review-aids','cycle-queue','mixed-queue','group-session'].map(n => 'cycleDependencies[' + JSON.stringify('./' + n + '.js') + ']=(function(){const module={exports:{}};\n' + source(n) + '\nreturn module.exports;})();').join('\n') + '\n' + source('ui');
const script = setup + '\nconst makeSecondaryFixture=' + require('../tests/secondary-ui.cjs').toString() + `;
const tick=()=>new Promise(r=>setTimeout(r,40));
async function showSecondary(view,options={}){
 makeSecondaryFixture(options); const click=async label=>{const b=[...secondaryFixture.root.querySelectorAll('button')].find(n=>n.textContent===label);if(!b)throw Error('Missing '+label);b.click();await tick()};
 await click(view==='practice'?'练习':view==='translation'?'翻译':'写作');
 if(view==='refinement')await click('表达打磨');
 document.querySelectorAll('[data-preview-view]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.previewView===view)));
}
globalThis.showSecondary=showSecondary;
document.querySelectorAll('[data-preview-view]').forEach(n=>n.onclick=()=>showSecondary(n.dataset.previewView).catch(e=>document.querySelector('.preview-status').textContent=e.message));
document.querySelector('#theme').onclick=()=>document.body.classList.toggle('theme-dark');
void showSecondary('translation');
`;
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'"><title>其他页面 · 合成排版预览</title><style>
body{margin:0;font:15px system-ui;background:var(--background-primary);color:var(--text-normal);--background-primary:#fafbf9;--background-secondary:#fff;--background-secondary-alt:#f0f2ef;--background-modifier-border:#d5ddd4;--text-normal:#202b25;--text-muted:#59675d;--text-faint:#6e7d72;--interactive-accent:#2f6654;--text-on-accent:#fff;--color-green:#2f7656;--color-orange:#9e5a31}
body.theme-dark{--background-primary:#1c211e;--background-secondary:#242b26;--background-secondary-alt:#303a32;--background-modifier-border:#404d43;--text-normal:#eef2ed;--text-muted:#bdc9bf;--text-faint:#9cae9f;--interactive-accent:#9dc8a8;--text-on-accent:#132719;--color-green:#a1cdb0;--color-orange:#e2b98b}
button,input,select,textarea{font:inherit}.preview-controls{padding:12px;display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--background-modifier-border)}.preview-controls button{min-height:44px;border:1px solid var(--background-modifier-border);border-radius:8px;background:var(--background-secondary);color:inherit;padding:8px 12px}.preview-controls p{width:100%;margin:0;font-size:12px;color:var(--text-muted)}.preview-status{margin:0 12px}
${fs.readFileSync(path.join(candidate, 'styles.css'), 'utf8')}
</style></head><body><nav class="preview-controls" aria-label="合成预览导航"><p>合成内容 · 仅内存，不读真实数据、不连接 AI、不操作文件。刷新清空。顶部切页重置演示；模块内切换保留临时草稿。</p><button data-preview-view="translation">翻译预览</button><button data-preview-view="writing">写作预览</button><button data-preview-view="refinement">打磨预览</button><button data-preview-view="practice">练习预览</button><button id="theme">切换深浅色</button></nav><p class="preview-status" role="status"></p><script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
fs.mkdirSync(output, {recursive:true}); fs.writeFileSync(path.join(output, 'preview.html'), html);
console.log(JSON.stringify({ output: 'output/secondary-layout/preview.html', syntheticOnly: true, memoryOnly: true, network: false, installed: false }));
