'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), output = path.join(root, 'output/layout-refresh'), candidate = path.join(output, 'word-workbench');
const { chromium } = require(process.env.WORKBENCH_TEST_MODULES ? path.join(process.env.WORKBENCH_TEST_MODULES, 'playwright') : 'playwright');
const bundle = fs.readFileSync(path.join(candidate, 'main.js'), 'utf8'), box = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host/application calls allowed'); } });
function source(name) { const factory = box.exports['./' + name + '.js']; if (!factory) throw Error('Missing factory ' + name); const text = factory.toString(); return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')); }
const report = { at: new Date().toISOString(), candidate: 'output/layout-refresh/word-workbench', sha256: Object.fromEntries(['main.js', 'styles.css', 'manifest.json'].map(n => [n, crypto.createHash('sha256').update(fs.readFileSync(path.join(candidate, n))).digest('hex')])), syntheticOnly: true, installed: false, requests: 0, pageErrors: [], checks: [], views: [] };
function assert(value, label) { if (!value) throw Error(label); report.checks.push(label); }
async function setup(browser, width, theme) {
  const page = await browser.newPage({ viewport: { width, height: 920 }, timezoneId: 'Asia/Shanghai' });
  page.on('pageerror', e => report.pageErrors.push(e.message));
  await page.route('**/*', route => { report.requests++; return route.abort(); });
  await page.setContent(`<!doctype html><meta charset="utf-8"><body class="theme-${theme}"><style>body{margin:8px;font:15px system-ui;color:var(--text-normal);background:var(--background-primary);--background-primary:${theme === 'dark' ? '#202127' : '#fff'};--background-secondary:${theme === 'dark' ? '#292b33' : '#f4f4f4'};--text-normal:${theme === 'dark' ? '#eeeef2' : '#222'};--text-muted:${theme === 'dark' ? '#b4b7c4' : '#666'};--interactive-accent:#476ade;--text-on-accent:#fff;--background-modifier-border:${theme === 'dark' ? '#4a4d59' : '#ddd'}}button,input,textarea,select{font:inherit}input,textarea,select{box-sizing:border-box;max-width:100%}main{max-width:1100px;margin:auto}</style>`);
  await page.addStyleTag({ content: fs.readFileSync(path.join(candidate, 'styles.css'), 'utf8') });
  for (const name of ['cycle-scheduler', 'day-scheduler', 'core']) await page.addScriptTag({ content: source(name) });
  await page.addScriptTag({ content: 'globalThis.cycleDependencies={"./core.js":WordWorkbenchCore,"./cycle-scheduler.js":CycleScheduler,"./day-scheduler.js":DayScheduler};globalThis.require=id=>{if(cycleDependencies[id])return cycleDependencies[id];throw Error("Unexpected dependency "+id)};' });
  for (const name of ['sync-ui', 'review-aids', 'cycle-queue', 'mixed-queue', 'group-session']) await page.addScriptTag({ content: 'cycleDependencies[' + JSON.stringify('./' + name + '.js') + ']=(function(){const module={exports:{}};\n' + source(name) + '\nreturn module.exports;})();' });
  await page.addScriptTag({ content: source('ui') });
  return page;
}
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function click(page, name) { await button(page, name).click(); await page.waitForTimeout(35); }
async function fixture(page, options = {}) { await page.evaluate(require('../tests/layout-ui.cjs'), options); }
async function start(page, direction = 'combined') { await page.getByLabel('学习方向', { exact: true }).selectOption(direction); await click(page, '开始今日背词'); }
async function snapshot(page, width, theme, state) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const geometry = await page.evaluate(() => {
    const visible = n => n.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
    const rect = n => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const buttons = [...document.querySelectorAll('main button')].filter(visible).map(n => {
      const r = n.getBoundingClientRect(), s = getComputedStyle(n), x = Math.max(0, Math.min(innerWidth - 1, r.x + r.width / 2)), y = r.y + r.height / 2;
      const top = y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
      return { text: n.textContent, ...rect(n), color: s.color, background: s.backgroundColor, primary: n.classList.contains('ww-primary'), centerUnobstructed: top ? n === top || n.contains(top) : null };
    });
    const rgb = s => s.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    const luminance = a => a.map(n => { const c = n / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
    const contrast = [...document.querySelectorAll('.ww-word-pill,.ww-key-hints')].filter(visible).map(n => {
      const s = getComputedStyle(n), fg = luminance(rgb(s.color)), bg = luminance(rgb(s.backgroundColor));
      return { text: n.textContent, color: s.color, background: s.backgroundColor, ratio: (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05) };
    });
    return { viewport: { width: innerWidth, height: innerHeight }, scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, buttons, contrast, statsVisible: [...document.querySelectorAll('.ww-stats')].some(visible), headerVisible: [...document.querySelectorAll('.ww-header')].some(visible), prompt: document.querySelector('.ww-prompt')?.textContent, summary: document.querySelector('.ww-group-summary')?.textContent };
  });
  const file = `${theme}-${width}-${state}.png`;
  await page.screenshot({ path: path.join(output, file), fullPage: true });
  if (width === 390 && theme === 'light' && state === 'home') await page.screenshot({ path: path.join(output, 'viewport-home-390.png'), fullPage: false });
  report.views.push({ width, theme, state, screenshot: file, geometry });
  assert(geometry.scrollWidth <= width + 1, `${theme}/${width}/${state}: no horizontal overflow`);
  for (const b of geometry.buttons) assert(b.height >= 43.5, `${theme}/${width}/${state}: button touch target ${b.text}`);
  assert(geometry.buttons.every(b => b.centerUnobstructed !== false), `${theme}/${width}/${state}: visible button centers unobstructed`);
  for (const c of geometry.contrast) assert(c.ratio >= 4.5, `${theme}/${width}/${state}: text contrast >= 4.5 (${c.text})`);
  if (['recognition', 'spelling', 'result'].includes(state)) assert(!geometry.headerVisible, `${theme}/${width}/${state}: global header hidden`);
  if (['recognition', 'spelling', 'result', 'summary'].includes(state)) assert(!geometry.statsVisible, `${theme}/${width}/${state}: library statistics hidden during review`);
  if (width === 390 && state === 'summary') {
    const primary = geometry.buttons.find(b => b.text === '继续下一组');
    assert(primary && primary.y >= 0 && primary.y + primary.height <= geometry.viewport.height, `${theme}/${width}/${state}: synthetic five-word primary action entirely in initial viewport`);
  }
}
async function finish(page) {
  let guard = 0;
  while (await page.locator('.ww-prompt').count()) {
    if (++guard > 30) throw Error('Synthetic group did not terminate');
    if (await page.locator('.ww-answer-form input').count()) {
      await page.locator('.ww-answer-form input').fill(await page.evaluate(() => layoutFixture.answer()));
      await page.locator('.ww-answer-form input').press('Enter');
      await page.waitForTimeout(35);
    } else { await click(page, '显示答案'); await page.locator('.ww-grades button').nth(1).click(); await page.waitForTimeout(35); }
    const next = page.getByRole('button', { name: /^(下一词|完成本轮|完成本组)$/ });
    if (await next.count()) { await next.click(); await page.waitForTimeout(35); }
  }
}
async function standalonePreview(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 920 } });
  page.on('pageerror', e => report.pageErrors.push('preview: ' + e.message));
  await page.route('**/*', route => { report.requests++; return route.abort(); });
  const htmlPath = path.join(output, 'preview.html');
  await page.setContent(fs.readFileSync(htmlPath, 'utf8'));
  const nav = page.getByRole('navigation', { name: '合成演示页面' });
  assert(await page.locator('.ww-learning-hero').isVisible(), 'standalone HTML: initial home visible');
  await page.screenshot({ path: path.join(output, 'preview-home-390.png'), fullPage: false });
  for (const [label, selector] of [['认词', '.ww-vocab-question[data-mode="recognition"]'], ['默写', '.ww-vocab-question[data-mode="spelling"]'], ['小结', '.ww-review-finished']]) {
    await nav.getByRole('button', { name: label, exact: true }).click();
    await page.locator(selector).waitFor({ state: 'visible' });
    await page.waitForFunction(() => [...document.querySelectorAll('.preview-controls button')].every(n => !n.disabled));
    assert(await page.locator(selector).isVisible(), `standalone HTML: ${label} navigation renders expected screen`);
    if (label === '认词' || label === '小结') await page.screenshot({ path: path.join(output, label === '认词' ? 'preview-recognition-390.png' : 'preview-summary-390.png'), fullPage: false });
  }
  const lightColor = await page.locator('.word-workbench').evaluate(n => getComputedStyle(n).color);
  await nav.getByRole('button', { name: '深色', exact: true }).click();
  const darkColor = await page.locator('.word-workbench').evaluate(n => getComputedStyle(n).color);
  assert(lightColor !== darkColor && await page.locator('body.theme-dark').count() === 1, 'standalone HTML: dark switch changes computed theme color');
  await page.screenshot({ path: path.join(output, 'standalone-dark-390-summary.png'), fullPage: true });
  await nav.getByRole('button', { name: '默写', exact: true }).click();
  const input = page.locator('.ww-answer-form input'); await input.waitFor();
  await input.fill(await page.evaluate(() => layoutFixture.answer())); await input.press('Enter');
  await page.locator('.ww-result').waitFor();
  assert(await page.evaluate(() => layoutFixture.eventCount()) === 1, 'standalone HTML: answer recorded only in synthetic memory host');
  assert(await page.locator('.preview-status').textContent() === '', 'standalone HTML: no preview runtime error');
  report.standalonePreview = { tested: true, sha256: crypto.createHash('sha256').update(fs.readFileSync(htmlPath)).digest('hex'), lightColor, darkColor, screenshot: 'standalone-dark-390-summary.png', syntheticOnly: true };
  await page.close();
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.WORKBENCH_TEST_BROWSER || process.env.CHROME });
  try {
    for (const width of [320, 390, 1280]) {
      const page = await setup(browser, width, 'light');
      const regression = {};
      for (const [name, expected] of Object.entries({ expression: 26, recitation: 51, rewrite: 24, mixed: 63 })) {
        regression[name] = await page.evaluate(require('../tests/' + name + '-ui.cjs'));
        assert((regression[name].passed || regression[name].assertions || regression[name].checks.length) >= expected, `${width}: ${name} regression >= ${expected} assertions`);
      }
      (report.regressions ||= []).push({ width, results: regression });
      await page.evaluate(() => mixedScreenshot?.cleanup());
      report.checks.push(`light/${width}: expression, recitation, rewrite, mixed synthetic regression`);
      await fixture(page);
      assert(await page.locator('.ww-learning-hero').isVisible(), `${width}: learning hero visible`);
      assert(await page.locator('.ww-modules').isVisible(), `${width}: library module navigation visible`);
      const other = page.locator('details').filter({ has: page.locator('summary', { hasText: '其他练习' }) });
      assert(await other.count() === 1 && !(await other.getAttribute('open')), `${width}: other practice initially collapsed`);
      await other.locator('summary').click(); assert(await other.getAttribute('open') !== null, `${width}: other practice opens with pointer`);
      await other.locator('summary').focus(); await page.keyboard.press('Enter');
      assert(await other.getAttribute('open') === null, `${width}: other practice closes with Enter`);
      await snapshot(page, width, 'light', 'home');
      await button(page, '开始今日背词').focus(); await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement !== document.body), `${width}: keyboard Tab reaches a control`);
      await button(page, '开始今日背词').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(35);
      await snapshot(page, width, 'light', 'recognition');
      await finish(page);
      for (const selector of ['.ww-review-finished', '.ww-group-summary', '.ww-completion-total', '.ww-recap-grid', '.ww-needs-section', '.ww-recap-details', '.ww-summary-actions']) assert(await page.locator(selector).count() > 0, `${width}: structured summary ${selector}`);
      await snapshot(page, width, 'light', 'summary');
      await fixture(page, { count: 1 }); await start(page, 'spelling');
      await snapshot(page, width, 'light', 'spelling');
      const input = page.locator('.ww-answer-form input'); await input.fill('synthetic-wrong-answer'); await input.press('Enter'); await page.waitForTimeout(35);
      assert(await button(page, '确认没想起来').isVisible(), `${width}: mismatch confirmation visible`);
      await snapshot(page, width, 'light', 'mismatch');
      await input.fill(await page.evaluate(() => layoutFixture.answer()));
      await page.evaluate(() => { layoutFixture.control.fail = true; }); await input.press('Enter'); await page.waitForTimeout(35);
      assert(await button(page, '重试保存').isVisible(), `${width}: save retry visible`);
      assert(await page.getByText('模拟保存失败：进度尚未保存，请重试', { exact: false }).first().isVisible(), `${width}: save failure message visible`);
      assert(await page.evaluate(() => layoutFixture.eventCount()) === 0, `${width}: failed save commits no event`);
      await snapshot(page, width, 'light', 'save-failure');
      await page.evaluate(() => { layoutFixture.control.fail = false; }); await click(page, '重试保存');
      await snapshot(page, width, 'light', 'result');
      await fixture(page, { syncIssue: '模拟同步警告：请先核对本机记录' }); await start(page, 'recognition');
      assert(await page.getByRole('alert').filter({ hasText: '模拟同步警告' }).isVisible(), `${width}: active sync issue remains visible in review`);
      await snapshot(page, width, 'light', 'sync-warning');
      await fixture(page, { pendingWrite: true }); await start(page, 'spelling');
      assert(await page.getByText('上次保存结果待确认：', { exact: false }).isVisible(), `${width}: pending save information visible in review`);
      await snapshot(page, width, 'light', 'sync-pending');
      await page.close();
      const dark = await setup(browser, width, 'dark'); await fixture(dark);
      await snapshot(dark, width, 'dark', 'home'); await start(dark);
      await snapshot(dark, width, 'dark', 'recognition'); await finish(dark);
      await snapshot(dark, width, 'dark', 'summary');
      await fixture(dark, { count: 1 }); await start(dark, 'spelling');
      await snapshot(dark, width, 'dark', 'spelling');
      const darkInput = dark.locator('.ww-answer-form input');
      await darkInput.fill(await dark.evaluate(() => layoutFixture.answer())); await darkInput.press('Enter'); await dark.waitForTimeout(35);
      await snapshot(dark, width, 'dark', 'result'); await dark.close();
    }
    await standalonePreview(browser);
    assert(report.requests === 0 && !report.pageErrors.length, 'No network requests or browser page errors');
    report.status = 'passed';
  } catch (error) { report.status = 'failed'; report.error = error.stack; process.exitCode = 1; }
  finally { await browser.close(); fs.writeFileSync(path.join(output, 'layout-browser-report.json'), JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, views: report.views.length, requests: report.requests, error: report.error }, null, 2));
})();
