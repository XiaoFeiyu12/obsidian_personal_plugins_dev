'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), packages = process.env.WORKBENCH_TEST_MODULES;
const { chromium } = require(packages ? path.join(packages, 'playwright') : 'playwright');
const output = path.join(root, 'output/expression-sync'), target = path.join(output, 'word-workbench'), box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(target, 'main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No host calls'); } });
function source(name) { const t = box.exports['./' + name + '.js'].toString(); return t.slice(t.indexOf('{') + 1, t.lastIndexOf('}')); }
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER ? { executablePath: process.env.WORKBENCH_TEST_BROWSER } : {}) });
  const report = { at: new Date().toISOString(), installed: false, syntheticOnly: true, requests: 0, pageErrors: [], views: [] };
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 920 } });
      page.on('pageerror', e => report.pageErrors.push(e.message));
      await page.route('**/*', route => { report.requests++; return route.abort(); });
      await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:15px system-ui;color:#222;background:#fff;--background-primary:#fff;--background-secondary:#f4f4f4;--text-normal:#222;--text-muted:#666;--interactive-accent:#476ade;--background-modifier-border:#ddd}button,input,textarea,select{font:inherit}input,textarea,select{box-sizing:border-box;max-width:100%}main{max-width:1100px;margin:auto}</style>');
      await page.addStyleTag({ content: fs.readFileSync(path.join(target, 'styles.css'), 'utf8') });
      await page.addScriptTag({ content: source('core') });
      await page.addScriptTag({ content: 'globalThis.expressionDependencies={"./sync-ui.js":(function(){const module={exports:{}};\n' + source('sync-ui') + '\nreturn module.exports;})()};globalThis.require=id=>{if(expressionDependencies[id])return expressionDependencies[id];throw Error("Unexpected dependency "+id)};' });
      await page.addScriptTag({ content: source('ui') });
      const results = {};
      for (const name of ['expression', 'phonetic', 'recitation', 'rewrite']) results[name] = await page.evaluate(require('../tests/' + name + '-ui.cjs'));
      // Leave a real rendered combined-candidate editor for visual inspection, not the separate preview.
      const visible = await page.evaluate(() => {
        const C = WordWorkbenchCore; let state = C.saveMaterial(C.freshState(), 'writing', { kind: 'sentence', chinese: '从句压缩（合成示例）', english: 'Students who have limited access need support.', source: 'synthetic.md' });
        const root = document.createElement('main'); document.body.appendChild(root);
        const ui = WordWorkbenchUI.mount(root, { preview: true, getState: () => state, canImport: () => false,
          syncInfo: () => ({ mode: 'legacy', issue: '', records: 0, conflicts: [], pendingWrite: false }),
          rewriteMaterial: async (module, draft) => { state = C.rewriteMaterial(state, module, draft); },
          saveMaterial: async (module, draft) => { state = C.saveMaterial(state, module, draft); } });
        const click = text => [...root.querySelectorAll('button')].find(b => b.textContent === text).click(); click('写作'); click('就地打磨');
        const input = [...root.querySelectorAll('label')].find(n => n.firstElementChild?.textContent === '原文（拖选要改的片段）').querySelector('textarea');
        const text = 'who have limited access', start = input.value.indexOf(text); input.setSelectionRange(start, start + text.length); input.dispatchEvent(new Event('select', { bubbles: true }));
        const replacement = [...root.querySelectorAll('label')].find(n => n.firstElementChild?.textContent === '替换成').querySelector('textarea,input');
        replacement.value = 'with limited access'; replacement.dispatchEvent(new Event('input', { bubbles: true }));
        const draft = replacement.value, node = replacement; ui.onSyncUpdate();
        if (!node.isConnected || node.value !== draft) throw Error('Sync refresh rebuilt expression draft');
        const visible = [...root.querySelectorAll('.ww-inline-rewrite,.ww-sync-panel')].every(n => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        globalThis.expressionSyncScreenshot = { cleanup: () => { ui.destroy(); root.remove(); } }; return visible;
      });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (!visible || overflow) throw Error('Combined expression/sync hidden or overflow at ' + width);
      await page.screenshot({ path: path.join(output, 'editor-' + width + '.png'), fullPage: true });
      report.views.push({ width, results, expressionAndSyncVisible: visible, draftPreservedOnSync: true, noHorizontalOverflow: true });
      await page.evaluate(() => expressionSyncScreenshot.cleanup()); await page.close();
    }
    if (report.requests || report.pageErrors.length) throw Error('Unexpected network or page errors');
    fs.writeFileSync(path.join(root, '检查记录/expression-sync-browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ views: report.views.map(v => ({ width: v.width, assertions: Object.values(v.results).reduce((sum, r) => sum + r.passed, 0) })), requests: report.requests, pageErrors: report.pageErrors }, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
