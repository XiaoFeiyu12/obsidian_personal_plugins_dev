async page => {
  const checks = [], layouts = [];
  const check = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const state = () => page.evaluate(() => WordWorkbenchPreview.getState());
  const module = name => page.getByRole('navigation', { name: '学习模块', exact: true }).getByRole('button', { name, exact: true }).click();
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const input = () => page.getByRole('textbox', { name: '你的表达（可留空，仅临时保留）', exact: true });
  const start = () => click('开始复习表达');
  const progress = () => page.locator('.ww-recall-progress').innerText();
  await page.reload(); await page.setViewportSize({ width: 1280, height: 900 });
  await module('翻译');
  check(await page.getByRole('button', { name: '开始复习表达', exact: true }).isDisabled(), 'empty module has a visible but disabled one-click entry');
  const add = async (name, chinese, english, topic) => {
    await module(name); await click('新增' + name + '素材');
    await page.getByRole('textbox', { name: '中文提示（必填）', exact: true }).fill(chinese);
    await page.getByRole('textbox', { name: '英文表达（必填）', exact: true }).fill(english);
    await page.getByRole('combobox', { name: '话题（可选）', exact: true }).selectOption(topic);
    await click('保存素材'); await page.locator('.ww-material-list').waitFor();
  };
  await add('翻译', '保护文化遗产', 'preserve cultural heritage', '传统文化');
  await add('翻译', '传承传统技艺', 'pass on traditional skills', '传统文化');
  await add('翻译', '推动技术创新', 'promote technological innovation', '科技发展');
  await add('写作', '说明文化的重要性', 'Culture plays an important role in society.', '传统文化');
  // Keep a vocabulary session open to check that expression controls cannot record a word grade.
  const first = (await state()).entries[0];
  await page.evaluate(id => WordWorkbenchPreview.ui.start('recognition', id), first.id); await page.keyboard.press('Space');
  await module('翻译');
  await page.getByRole('combobox', { name: '按话题筛选', exact: true }).selectOption('传统文化');
  check(await page.getByRole('button', { name: '开始复习表达', exact: true }).innerText() === '开始复习表达（2）', 'one-click entry count follows current topic filter');
  const order = await page.locator('.ww-material-card h3').allTextContents();
  const unchanged = JSON.stringify(await state());
  await start();
  check((await progress()).includes('第 1 / 2 条') && await page.locator('.ww-material-recall h2').innerText() === order[0], 'batch begins with the same filtered order as the material library');
  check(await page.getByRole('button', { name: '上一条', exact: true }).isDisabled(), 'first expression cannot step before the beginning');
  check(await page.getByRole('heading', { name: '参考表达', exact: true }).count() === 0, 'batch initially hides the reference answer');
  await input().fill('My first possible expression.'); await click('展开参考表达'); await click('下一条');
  check((await progress()).includes('第 2 / 2 条') && await input().inputValue() === ''
    && await page.getByRole('heading', { name: '参考表达', exact: true }).count() === 0, 'next expression starts with a fresh temporary answer and hidden reference');
  await click('上一条');
  check(await input().inputValue() === 'My first possible expression.' && await page.getByRole('heading', { name: '参考表达', exact: true }).count() === 1, 'previous expression restores its temporary answer and reveal state');
  await click('下一条'); await input().fill('My second possible expression.');
  await module('写作'); await start();
  check((await progress()).includes('第 1 / 1 条'), 'writing has its own one-click queue, not translation items');
  await input().fill('Writing-only temporary answer.');
  await module('翻译');
  check((await progress()).includes('第 2 / 2 条') && await input().inputValue() === 'My second possible expression.', 'module switches preserve each expression session independently');
  await page.locator('.ww-material-recall h2').click(); await page.keyboard.press('3');
  await click('结束本轮'); await page.getByRole('heading', { name: '本轮已浏览完', exact: true }).waitFor();
  check(JSON.stringify(await state()) === unchanged, 'navigation, revealing, finishing and word grade keys do not write grades, schedules or mastery');
  await click('回到上一条');
  check(await input().inputValue() === 'My second possible expression.', 'completed session can go back to the last expression without losing its temporary answer');
  await click('返回素材库');
  await page.getByRole('textbox', { name: '搜索中文、英文或笔记', exact: true }).fill('heritage');
  check(await page.getByRole('button', { name: '开始复习表达', exact: true }).innerText() === '开始复习表达（1）', 'search narrows the one-click queue as well as the library');
  await start(); check((await progress()).includes('第 1 / 1 条'), 'search-filtered queue contains only matching items');
  await input().fill('Keep this partial-session answer.'); await click('返回素材库'); await click('继续本轮');
  check(await input().inputValue() === 'Keep this partial-session answer.', 'returning to the library can resume the current unfinished session');
  await click('返回素材库'); await page.getByRole('textbox', { name: '搜索中文、英文或笔记', exact: true }).fill('no-such-expression');
  check(await page.getByRole('button', { name: '开始复习表达', exact: true }).isDisabled(), 'zero matching results cannot launch an empty queue');
  await page.getByRole('textbox', { name: '搜索中文、英文或笔记', exact: true }).fill('');
  await page.getByRole('combobox', { name: '按话题筛选', exact: true }).selectOption('');
  check(await page.getByRole('button', { name: '开始复习表达', exact: true }).innerText() === '开始复习表达（3）', 'clearing filters restores the full current-module batch');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'output/playwright/expression-start-390.png', fullPage: true });
  await start(); await click('展开参考表达');
  for (const [width, height] of [[1280, 900], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: 'output/playwright/expression-session-' + width + '.png', fullPage: true });
    const measured = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    check(measured.document <= measured.viewport, 'expression session controls fit ' + width + 'px viewport'); layouts.push(measured);
  }
  check(JSON.stringify(await state()) === unchanged, 'all expression sessions leave persistent learning state unchanged');
  const report = { at: new Date().toISOString(), checks, layouts, actualDeviceTested: false,
    realDataModified: false, note: 'Fixture materials and temporary answers exist only in the isolated browser preview.' };
  await page.evaluate(report => { window.WordWorkbenchExpressionReport = report; }, report);
  return report;
}
