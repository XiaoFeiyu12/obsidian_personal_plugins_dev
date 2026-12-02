'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), packages = process.env.WORKBENCH_TEST_MODULES;
const { chromium } = require(packages ? path.join(packages, 'playwright') : 'playwright');
const output = path.join(root, 'output/mixed-learning'), candidate = path.join(output, 'word-workbench');
const bundle = fs.readFileSync(path.join(candidate, 'main.js'), 'utf8'), box = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No application/host calls allowed'); } });
function source(name) { const factory = box.exports['./' + name + '.js']; if (!factory) throw Error('Candidate missing ' + name); const text = factory.toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); }
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER || process.env.CHROME ? { executablePath: process.env.WORKBENCH_TEST_BROWSER || process.env.CHROME } : {}) });
  const report = { at: new Date().toISOString(), candidate: 'output/mixed-learning/word-workbench', sha256: Object.fromEntries(['main.js', 'styles.css', 'manifest.json'].map(name => [name, crypto.createHash('sha256').update(fs.readFileSync(path.join(candidate, name))).digest('hex')])), views: [], requests: 0, pageErrors: [], installed: false, syntheticOnly: true };
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 920 }, timezoneId: 'Asia/Shanghai' });
      page.on('pageerror', e => report.pageErrors.push(e.message));
      await page.route('**/*', route => { report.requests++; return route.abort(); });
      await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:15px system-ui;color:#222;background:#fff;--background-primary:#fff;--background-secondary:#f4f4f4;--text-normal:#222;--text-muted:#666;--interactive-accent:#476ade;--background-modifier-border:#ddd}button,input,textarea,select{font:inherit}input,textarea,select{box-sizing:border-box;max-width:100%}main{max-width:1100px;margin:auto}</style>');
      await page.addStyleTag({ content: fs.readFileSync(path.join(candidate, 'styles.css'), 'utf8') });
      await page.addScriptTag({ content: source('cycle-scheduler') });
      await page.addScriptTag({ content: source('day-scheduler') });
      await page.addScriptTag({ content: source('core') });
      await page.addScriptTag({ content: 'globalThis.cycleDependencies={"./core.js":WordWorkbenchCore,"./cycle-scheduler.js":CycleScheduler,"./day-scheduler.js":DayScheduler};globalThis.require=id=>{if(cycleDependencies[id])return cycleDependencies[id];throw Error("Unexpected dependency "+id)};' });
      for (const name of ['sync-ui', 'review-aids', 'cycle-queue', 'mixed-queue', 'group-session']) await page.addScriptTag({ content: 'cycleDependencies[' + JSON.stringify('./' + name + '.js') + ']=(function(){const module={exports:{}};\n' + source(name) + '\nreturn module.exports;})();' });
      await page.addScriptTag({ content: source('ui') });
      const compatibility = {};
      for (const name of ['expression', 'recitation', 'rewrite']) {
        compatibility[name] = await page.evaluate(require('../tests/' + name + '-ui.cjs'));
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error(name + ' horizontal overflow: ' + width);
      }
      const result = await page.evaluate(require('../tests/mixed-ui.cjs'));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (overflow) throw Error('Mixed horizontal overflow: ' + width);
      await page.screenshot({ path: path.join(output, 'mixed-ui-' + width + '.png'), fullPage: true });
      report.views.push({ width, ...result, compatibility, noHorizontalOverflow: true });
      await page.evaluate(() => mixedScreenshot.cleanup()); await page.close();
    }
    if (report.requests || report.pageErrors.length) throw Error('Unexpected external requests or browser errors');
    fs.writeFileSync(path.join(output, 'mixed-browser-report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ sha256: report.sha256, views: report.views.map(({ width, assertions, compatibility }) => ({ width, assertions, compatibility: Object.fromEntries(Object.entries(compatibility).map(([name, result]) => [name, result.passed])) })), requests: report.requests, pageErrors: report.pageErrors, syntheticOnly: true }, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
