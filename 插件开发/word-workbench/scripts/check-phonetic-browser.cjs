'use strict';
// Independent headless Chromium, no Obsidian process or live plugin host.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const packageRoot = process.env.WORKBENCH_TEST_MODULES;
const { chromium } = require(packageRoot ? path.join(packageRoot, 'playwright') : 'playwright');
const bundle = fs.readFileSync(path.join(root, '测试包/word-workbench/main.js'), 'utf8');
const exposed = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports = load('./main.js');", 'module.exports = factories;'), { module: exposed, require() { throw new Error('No host'); } });
function source(name) {
  const text = exposed.exports['./' + name + '.js'].toString();
  return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER ? { executablePath: process.env.WORKBENCH_TEST_BROWSER } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // No requests, services, profiles, or accounts from the running user app.
    await page.route('**/*', route => route.abort());
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: source('core') });
    await page.addScriptTag({ content: source('ui') });
    const result = await page.evaluate(require('../tests/phonetic-ui.cjs'));
    if (errors.length) throw new Error(errors.join('\n'));
    const report = { environment: 'isolated headless Chromium', viewport: '390x844', ...result, pageErrors: errors };
    fs.writeFileSync(path.join(root, '检查记录/phonetic-browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
