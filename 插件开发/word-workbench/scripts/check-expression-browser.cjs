'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const { chromium } = require(process.env.WORKBENCH_TEST_MODULES ? path.join(process.env.WORKBENCH_TEST_MODULES, 'playwright') : 'playwright');
const target = path.join(root, 'output/expression-loop/word-workbench');
const moduleBox = { exports: {} };
const bundle = fs.readFileSync(path.join(target, 'main.js'), 'utf8');
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: moduleBox, require() { throw new Error('No host'); } });
function source(name) { const s = moduleBox.exports['./' + name + '.js'].toString(); return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')); }
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.WORKBENCH_TEST_BROWSER ? { executablePath: process.env.WORKBENCH_TEST_BROWSER } : {}) });
  const reports = [];
  try {
    for (const width of [320, 390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => route.abort());
      await page.setContent('<!doctype html><html><head></head><body><main></main></body></html>');
      await page.addStyleTag({ content: fs.readFileSync(path.join(target, 'styles.css'), 'utf8') });
      await page.addScriptTag({ content: source('core') }); await page.addScriptTag({ content: source('ui') });
      const result = await page.evaluate(require('../tests/expression-ui.cjs'));
      const phonetics = await page.evaluate(require('../tests/phonetic-ui.cjs'));
      const recitation = await page.evaluate(require('../tests/recitation-ui.cjs'));
      const rewrite = await page.evaluate(require('../tests/rewrite-ui.cjs'));
      if (errors.length) throw new Error(errors.join('\n'));
      reports.push({ width, result, phonetics, recitation, rewrite, errors });
      await page.close();
    }
    const demo = await browser.newPage({ viewport: { width: 1280, height: 1000 } }), demoErrors = [], external = [];
    demo.on('pageerror', error => demoErrors.push(error.message));
    await demo.route('**/*', route => {
      if (route.request().url().startsWith('file:')) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    const demoURL = pathToFileURL(path.join(root, 'preview/表达打磨.html')).href;
    await demo.goto(demoURL); await demo.waitForFunction(() => !!globalThis.ExpressionLoopDemo);
    await demo.getByRole('button', { name: '带入打磨', exact: true }).first().click();
    await demo.getByLabel('语境 / 题意（可选）', { exact: true }).fill('教育在社会发展中起着重要作用。（合成示例）');
    await demo.getByLabel('我现在的表达', { exact: true }).fill('Education is very important for society.');
    await demo.getByRole('button', { name: '保存原表达', exact: true }).click();
    await demo.locator('.ww-refinement-consent input').check();
    await demo.getByRole('button', { name: '获取本版AI提示', exact: true }).click();
    await demo.getByText('【模拟反馈，非真实AI批改】演示如何围绕你所选表达给提示；不代表这句话存在错误。', { exact: true }).waitFor();
    fs.mkdirSync(path.join(root, 'output/expression-loop/screenshots'), { recursive: true });
    await demo.screenshot({ path: path.join(root, 'output/expression-loop/screenshots/desktop.png'), fullPage: true });
    await demo.setViewportSize({ width: 390, height: 844 });
    await demo.screenshot({ path: path.join(root, 'output/expression-loop/screenshots/mobile.png'), fullPage: true });
    const demoState = await demo.evaluate(() => ExpressionLoopDemo.getState());
    if (demoState.refinements.length !== 1 || demoState.refinements[0].revisions[0].feedbacks.length !== 1) throw new Error('Demo did not complete a simulated feedback loop');
    await demo.reload(); await demo.waitForFunction(() => !!globalThis.ExpressionLoopDemo);
    const reset = await demo.evaluate(() => !ExpressionLoopDemo.getState().refinements);
    if (!reset || demoErrors.length || external.length) throw new Error('Demo isolation/reset failed: ' + JSON.stringify({ reset, demoErrors, external }));
    await demo.setViewportSize({ width: 1280, height: 1000 });
    const clauseCard = demo.locator('.ww-material-card').filter({ hasText: '把状态性从句压成短语（合成示例）' });
    await clauseCard.getByRole('button', { name: '就地打磨', exact: true }).click();
    await demo.getByLabel('原文（拖选要改的片段）', { exact: true }).evaluate(node => {
      const text = 'who have limited access to educational resources', start = node.value.indexOf(text);
      node.setSelectionRange(start, start + text.length); node.dispatchEvent(new Event('select', { bubbles: true }));
    });
    await demo.getByLabel('替换成', { exact: true }).fill('with limited access to educational resources');
    const rewritePreviewOnly = await demo.evaluate(() => ExpressionLoopDemo.getState().materials.some(item => item.english.includes('Students who have limited access')));
    if (!rewritePreviewOnly) throw new Error('Inline demo saved before confirmation');
    await demo.locator('.ww-inline-rewrite').screenshot({ path: path.join(root, 'output/expression-loop/screenshots/rewrite-desktop.png') });
    await demo.setViewportSize({ width: 390, height: 844 });
    await demo.locator('.ww-inline-rewrite').screenshot({ path: path.join(root, 'output/expression-loop/screenshots/rewrite-mobile.png') });
    await demo.getByRole('button', { name: '确认替换这一处', exact: true }).click();
    const rewriteCompleted = await demo.evaluate(() => ExpressionLoopDemo.getState().materials.some(item => item.english === 'Students with limited access to educational resources need more support.' && item.rewrites?.length === 1));
    if (!rewriteCompleted) throw new Error('Inline demo did not preserve history and update original material');
    await demo.setViewportSize({ width: 1280, height: 1000 });
    await demo.getByRole('button', { name: '写作', exact: true }).click();
    await demo.locator('.ww-material-card').filter({ hasText: '行动与改变' }).getByRole('button', { name: '背 / 默这一条', exact: true }).click();
    try { await demo.locator('.ww-recitation-comparison').waitFor({ timeout: 3000 }); }
    catch (_) { throw new Error('Demo recitation entry failed: ' + JSON.stringify({ errors: demoErrors, text: await demo.locator('#workbench').innerText() })); }
    await demo.getByLabel('背默范围', { exact: true }).selectOption('parts');
    await demo.getByLabel('我的默写（可留空）', { exact: true }).fill('Small changes can shape the way we live.');
    await demo.getByRole('button', { name: '看原文', exact: true }).click();
    await demo.screenshot({ path: path.join(root, 'output/expression-loop/screenshots/recitation-desktop.png'), fullPage: true });
    await demo.setViewportSize({ width: 390, height: 844 });
    await demo.screenshot({ path: path.join(root, 'output/expression-loop/screenshots/recitation-mobile.png'), fullPage: true });
    const typed = await demo.getByLabel('我的默写（可留空）', { exact: true }).inputValue();
    await demo.getByRole('button', { name: '下一段', exact: true }).click();
    await demo.getByRole('button', { name: '上一段', exact: true }).click();
    if (await demo.getByLabel('我的默写（可留空）', { exact: true }).inputValue() !== typed) throw new Error('Demo paragraph switching lost dictation text');
    if (demoErrors.length || external.length) throw new Error('Recitation demo isolation failed');
    await demo.close();
    const report = { isolatedBrowser: true, network: 'blocked', ai: 'synthetic only', demo: { completed: true, rewriteCompleted, rewritePreviewOnly, recitationCompleted: true, reloadResets: reset, errors: demoErrors, externalRequests: external }, reports };
    fs.writeFileSync(path.join(root, '检查记录/expression-browser.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
