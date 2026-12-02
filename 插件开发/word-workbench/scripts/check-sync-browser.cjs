'use strict';
// This project already uses isolated Playwright checks. Never attach to the real app.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const packageRoot = process.env.WORKBENCH_TEST_MODULES;
const { chromium } = require(packageRoot ? path.join(packageRoot, 'playwright') : 'playwright');
const bundle = fs.readFileSync(path.join(root, 'output/sync-journal/word-workbench/main.js'), 'utf8');
const box = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No host while extracting candidate'); } });
const source = name => { const text = box.exports['./' + name + '.js'].toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); };
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER ? { executablePath: process.env.WORKBENCH_TEST_BROWSER } : {}) });
  const report = { environment: 'isolated synthetic browser; no app connection', views: [], requests: 0, pageErrors: [], installed: false };
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 920 } });
      page.on('pageerror', error => report.pageErrors.push(error.message));
      await page.route('**/*', route => { report.requests++; return route.abort(); });
      await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:15px system-ui;color:#222;background:#fff;--background-primary:#fff;--background-secondary:#f4f4f4;--text-normal:#222;--text-muted:#666;--interactive-accent:#476ade;--background-modifier-border:#ddd}button,input,textarea,select{font:inherit}input,textarea,select{box-sizing:border-box;max-width:100%}summary{cursor:pointer}#app{max-width:1100px;margin:auto}</style><main id="app"></main>');
      await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'output/sync-journal/word-workbench/styles.css'), 'utf8') });
      await page.addScriptTag({ content: source('core') });
      await page.addScriptTag({ content: "globalThis.SyncPanel=(function(){const module={exports:{}};\n" + source('sync-ui') + "\nreturn module.exports;})(); globalThis.require=id=>{if(id==='./sync-ui.js')return SyncPanel;throw new Error('Unexpected browser dependency: '+id)};" });
      await page.addScriptTag({ content: source('ui') });
      const result = await page.evaluate(async () => {
        const checks = [], assert = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
        const Core = WordWorkbenchCore, root = document.querySelector('#app');
        let state = Core.addWord(Core.freshState(), 'test', { meaning: '测试' }, '/test/');
        let info = { mode: 'legacy', issue: '', records: 0, pendingWrite: false, conflicts: [], rollbackWarning: false };
        const resolutions = [];
        const host = { getState: () => state, canImport: () => false, sourceExists: () => false, phonetic: async () => '/test/',
          syncInfo: () => info, refreshSync: async () => info, enableSync: async () => { info = { ...info, mode: 'journal', rollbackWarning: true }; },
          resolveSync: async (...args) => { resolutions.push(args); info = { ...info, issue: '', conflicts: [] }; } };
        const ui = WordWorkbenchUI.mount(root, host);
        assert(root.querySelector('.ww-sync-panel'), 'sync controls available in real candidate UI');
        assert(!root.querySelector('.ww-sync-panel').open, 'normal status remains collapsed');
        const click = label => { const button = [...root.querySelectorAll('button')].find(node => node.textContent === label); assert(button, 'button exists: ' + label); button.click(); };
        root.querySelector('.ww-sync-panel').open = true; click('确认启用（保留旧文件）'); await new Promise(resolve => setTimeout(resolve, 0));
        assert(info.mode === 'journal', 'explicit enable action reaches host');
        ui.start('spelling');
        const input = root.querySelector('form input'); assert(input, 'real spelling answer input exists');
        input.focus(); input.value = 'test 正在输入'; input.dispatchEvent(new Event('input', { bubbles: true })); input.setSelectionRange(2, 4);
        const before = input;
        info = { ...info, records: 2 }; ui.onSyncUpdate();
        assert(root.querySelector('form input') === before, 'background sync retains same answer DOM node');
        assert(document.activeElement === before, 'background sync retains focus');
        assert(before.value === 'test 正在输入', 'background sync retains typed draft');
        assert(before.selectionStart === 2 && before.selectionEnd === 4, 'background sync retains selection');
        info = { ...info, issue: '存在真实修改冲突', conflicts: [{ opId: 'op-' + 'a'.repeat(32), reason: 'Concurrent field edit', token: 'displayed-token', record: {}, comparison: [{ path: ['settings', 'ignoreCase'], base: { exists: true, value: true }, current: { exists: true, value: false }, incoming: { exists: true, value: true } }] }] };
        ui.onSyncUpdate(); assert(root.querySelector('.ww-sync-panel').open, 'real conflict is opened without replacing input');
        assert(root.querySelector('.ww-sync-panel').getBoundingClientRect().height > 20, 'conflict controls remain visible under real review CSS');
        assert(root.querySelector('.ww-sync-panel [role="alert"]'), 'conflict uses accessible alert');
        const conflict = [...root.querySelectorAll('.ww-sync-panel details')].find(node => node.querySelector('summary')?.textContent.startsWith('核对冲突'));
        assert(conflict, 'conflict exposes comparison'); conflict.open = true;
        assert(conflict.textContent.includes('当前：') && conflict.textContent.includes('此变更：'), 'both versions visible with learner-facing labels');
        assert(document.documentElement.scrollWidth <= innerWidth + 1, 'no horizontal overflow with long operation id');
        globalThis.syncScreenshotReady = true;
        globalThis.finishSyncCheck = async () => {
          click('采用此变更'); await new Promise(resolve => setTimeout(resolve, 0));
          assert(resolutions.length === 1 && resolutions[0][1] === 'incoming' && resolutions[0][2] === 'displayed-token', 'conflict decision binds to displayed version');
          assert(root.querySelector('form input') === before && before.value === 'test 正在输入', 'resolving conflict also preserves draft');
          ui.destroy(); assert(!root.children.length, 'view destroy removes handlers and DOM'); return checks;
        };
        return checks;
      });
      await page.screenshot({ path: path.join(root, 'output/sync-journal/ui-' + width + '.png'), fullPage: true });
      const checks = await page.evaluate(() => finishSyncCheck());
      report.views.push({ width, assertions: checks.length, checks });
      await page.close();
    }
    if (report.pageErrors.length || report.requests) throw new Error('Browser errors or external requests: ' + JSON.stringify(report));
    fs.writeFileSync(path.join(root, '检查记录/sync-browser.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
