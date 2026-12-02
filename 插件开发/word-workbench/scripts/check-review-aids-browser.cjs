'use strict';
// Follow this project's established isolated browser regression workflow.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), packages = process.env.WORKBENCH_TEST_MODULES;
const { chromium } = require(packages ? path.join(packages, 'playwright') : 'playwright');
const output = path.join(root, 'output/review-aids'), bundle = fs.readFileSync(path.join(output, 'word-workbench/main.js'), 'utf8');
const box = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw new Error('No host calls'); } });
const source = name => { const text = box.exports['./' + name + '.js'].toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); };
(async () => {
  const unit = spawnSync(process.execPath, ['--test', '--test-reporter=tap', path.join(root, 'tests/review-aids.test.cjs')], { encoding: 'utf8' });
  if (unit.status !== 0) throw new Error('Unit/identity checks failed: ' + unit.stdout + unit.stderr);
  const count = key => Number((unit.stdout.match(new RegExp('^# ' + key + ' (\\d+)', 'm')) || [])[1] || 0);
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER ? { executablePath: process.env.WORKBENCH_TEST_BROWSER } : {}) });
  const report = { at: new Date().toISOString(), unit: { tests: count('tests'), pass: count('pass'), fail: count('fail') }, views: [], requests: 0, pageErrors: [], installed: false, algorithmChanged: false };
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 920 }, timezoneId: 'Asia/Shanghai' });
      page.on('pageerror', error => report.pageErrors.push(error.message));
      await page.route('**/*', route => { report.requests++; return route.abort(); });
      await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:15px system-ui;color:#222;background:#fff;--background-primary:#fff;--background-secondary:#f4f4f4;--text-normal:#222;--text-muted:#666;--interactive-accent:#476ade;--background-modifier-border:#ddd}button,input,textarea,select{font:inherit}input,textarea,select{box-sizing:border-box;max-width:100%}summary{cursor:pointer}main{max-width:1100px;margin:auto}</style>');
      await page.addStyleTag({ content: fs.readFileSync(path.join(output, 'word-workbench/styles.css'), 'utf8') });
      await page.addScriptTag({ content: source('core') });
      const modules = ['sync-ui', 'review-aids'].map(name => JSON.stringify('./' + name + '.js') + ': (function(){const module={exports:{}};\n' + source(name) + '\nreturn module.exports;})()').join(',\n');
      await page.addScriptTag({ content: 'globalThis.reviewDependencies={' + modules + '};globalThis.require=id=>{if(reviewDependencies[id])return reviewDependencies[id];throw new Error("Unexpected dependency "+id)};' });
      await page.addScriptTag({ content: source('ui') });
      const result = await page.evaluate(require('../tests/review-aids-ui.cjs'));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (overflow) throw new Error('Review aid horizontal overflow: ' + width);
      await page.screenshot({ path: path.join(output, 'ui-' + width + '.png'), fullPage: true });
      report.views.push({ width, ...result, noHorizontalOverflow: true });
      await page.evaluate(() => reviewAidsScreenshot.cleanup()); await page.close();
    }
    if (report.pageErrors.length || report.requests) throw new Error('Unexpected browser errors or network activity');
    fs.writeFileSync(path.join(root, '检查记录/review-aids-browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ unit: report.unit, views: report.views.map(view => ({ width: view.width, assertions: view.assertions })), requests: report.requests, pageErrors: report.pageErrors }, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
