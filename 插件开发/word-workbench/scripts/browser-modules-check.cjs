async page => {
  const checks = [], layouts = [];
  const check = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const state = () => page.evaluate(() => WordWorkbenchPreview.getState());
  const module = name => page.getByRole('navigation', { name: '学习模块', exact: true }).getByRole('button', { name, exact: true }).click();
  const fill = async (name, value) => {
    if (name !== '话题（可选）') return page.getByRole('textbox', { name, exact: true }).fill(value);
    if (!await page.getByRole('combobox', { name, exact: true }).locator('option').evaluateAll((rows, text) => rows.some(row => row.value === text), value)) {
      await page.getByRole('button', { name: '新增 / 修改话题选项', exact: true }).click();
      await page.getByRole('textbox', { name: '新增话题名称', exact: true }).fill(value);
      await page.getByRole('button', { name: '新增话题', exact: true }).click();
      await page.getByRole('status').waitFor();
      await page.getByRole('button', { name: '返回素材编辑', exact: true }).click();
    }
    await page.getByRole('combobox', { name, exact: true }).selectOption(value);
  };
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const chinese = '中文提示（必填）', english = '英文表达（必填）';
  const source = '来源（可选）', topic = '话题（可选）';
  const save = async () => { await click('保存素材'); await page.locator('.ww-material-list').waitFor(); };
  await page.reload();
  const original = await state();
  const originalWords = JSON.stringify(original.entries), originalEvents = JSON.stringify(original.events);
  await module('翻译');
  check(await page.getByRole('heading', { name: '翻译模块', exact: true }).count() === 1, 'translation has a separate first-level module');
  check(await page.locator('.ww-material-card').count() === 0, 'new module does not invent initial learning materials');
  await click('新增翻译素材');
  await fill(chinese, '保护文化遗产'); await fill(english, 'preserve cultural heritage');
  await fill(topic, '传统文化');
  await fill('例句（可选）', 'AI 自拟示例：We should preserve cultural heritage.');
  await fill('易错 / 适用提醒（可选）', '保留动词搭配，不逐字拼中文。');
  await page.getByRole('combobox', { name: '来源类型', exact: true }).selectOption('AI补充');
  await fill(source, 'AI 自拟示例，非真题');
  await module('写作'); await click('新增写作素材');
  await fill(chinese, '写作草稿'); await fill(english, 'Draft for writing.');
  await module('翻译');
  check(await page.getByRole('textbox', { name: english, exact: true }).inputValue() === 'preserve cultural heritage', 'switching modules preserves translation draft without mixing writing draft');
  check((await state()).materials === undefined, 'module switches and drafts do not write data');
  await page.evaluate(() => WordWorkbenchPreview.failNextSave());
  await click('保存素材');
  await page.getByRole('alert').filter({ hasText: '模拟存储失败' }).waitFor();
  check(await page.getByRole('textbox', { name: english, exact: true }).inputValue() === 'preserve cultural heritage', 'failed storage retains all material form input');
  check((await state()).materials === undefined, 'failed storage does not partially add a material');
  await save();
  check((await state()).materials.length === 1, 'retry saves once');
  const first = (await state()).materials[0];
  check(first.module === 'translation' && first.origin === 'AI补充' && first.topic === '传统文化', 'module, topic and provenance persist');
  await click('编辑');
  await fill('易错 / 适用提醒（可选）', '修改后的搭配提醒');
  await save();
  let current = await state();
  check(current.materials.length === 1 && current.materials[0].id === first.id && current.materials[0].version === 2
    && current.materials[0].createdAt === first.createdAt, 'editing updates one material and preserves identity/creation time');

  await click('新增翻译素材');
  await fill(chinese, '减少碳排放'); await fill(english, 'reduce carbon emissions'); await fill(topic, '环境');
  await save();
  await page.getByRole('combobox', { name: '按话题筛选', exact: true }).selectOption('传统文化');
  check(await page.locator('.ww-material-card').count() === 1 && await page.locator('.ww-material-card').innerText().then(t => t.includes('保护文化遗产')), 'topic filter only shows matching translation material');
  await fill('搜索中文、英文或笔记', 'emissions');
  check(await page.locator('.ww-material-card').count() === 0, 'text query and topic filter combine');
  await page.getByRole('combobox', { name: '按话题筛选', exact: true }).selectOption('');
  check(await page.locator('.ww-material-card').count() === 1, 'clearing topic filter reveals matching search item');
  await fill('搜索中文、英文或笔记', '搭配提醒');
  check(await page.locator('.ww-material-card').count() === 1, 'search includes usage notes');
  await fill('搜索中文、英文或笔记', '');

  await module('写作');
  check(await page.getByRole('textbox', { name: chinese, exact: true }).inputValue() === '写作草稿', 'writing draft survives a translation save');
  await click('取消编辑');
  check(await page.locator('.ww-material-card').count() === 0, 'writing does not include translation materials');
  await click('新增写作素材');
  await page.getByRole('combobox', { name: '素材类型', exact: true }).selectOption('paragraph');
  await fill(chinese, '说明技术的作用\n适用边界');
  await fill(english, 'Technology enables people to communicate more easily.\nHowever, its benefits depend on how it is used.');
  await fill(topic, '科技'); await fill(source, 'AI 自拟示例；非用户作答');
  await page.getByRole('combobox', { name: '来源类型', exact: true }).selectOption('AI补充');
  await save();
  check(await page.locator('.ww-material-card .ww-material-english').textContent().then(t => t.includes('\nHowever')), 'paragraph line breaks remain intact');
  check((await state()).materials.length === 3 && (await state()).materials.filter(m => m.module === 'writing').length === 1, 'modules keep separate counts');

  await module('词汇');
  check(await page.getByRole('heading', { name: '词汇模块', exact: true }).count() === 1, 'original vocabulary is a first-level module');
  check(JSON.stringify((await state()).entries) === originalWords && JSON.stringify((await state()).events) === originalEvents,
    'adding and editing materials leave all vocabulary entries/progress/events unchanged');
  // Suspend an existing vocabulary session, then ensure its hotkeys cannot score materials.
  await page.evaluate(id => WordWorkbenchPreview.ui.start('recognition', id), original.entries[0].id);
  await page.keyboard.press('Space');
  await module('翻译');
  await fill('搜索中文、英文或笔记', '文化'); await click('回忆表达');
  check(await page.getByRole('heading', { name: '参考表达', exact: true }).count() === 0, 'recall initially hides reference expression');
  await fill('你的表达（可留空，仅临时保留）', 'protect cultural heritage');
  await page.keyboard.press('Enter');
  await click('展开参考表达');
  check(await page.getByRole('heading', { name: '参考表达', exact: true }).count() === 1, 'different but possible expression can be compared with reference');
  await page.locator('.ww-material-recall h2').click(); await page.keyboard.press('3');
  check(JSON.stringify((await state()).events) === originalEvents, 'recall, Enter and vocabulary grade shortcuts do not record or grade material answers');
  await module('写作'); await click('回忆表达'); await click('展开参考表达');
  check(await page.locator('.ww-result').innerText().then(t => t.includes('However')), 'writing module supports the same ungraded reference recall');
  await module('翻译');
  check(await page.getByRole('textbox', { name: '你的表达（可留空，仅临时保留）', exact: true }).inputValue() === 'protect cultural heritage\n', 'module switch retains temporary recall input');
  await click('返回素材库'); await fill('搜索中文、英文或笔记', '');

  await click('新增翻译素材');
  await click('保存素材');
  await page.getByRole('alert').filter({ hasText: '请填写' }).waitFor();
  check((await state()).materials.length === 3, 'empty material validation never adds a row');
  await fill(chinese, '保护文化遗产'); await fill(english, 'preserve cultural heritage');
  await click('保存素材'); await page.getByRole('alert').filter({ hasText: '已存在' }).waitFor();
  check((await state()).materials.length === 3, 'duplicate material save rejected without data loss');
  await fill(chinese, '字符安全示例');
  await fill(english, 'Text only: <img src=x onerror=alert(1)> ' + 'longword'.repeat(25));
  await fill(source, 'https://example.invalid/' + 'segment/'.repeat(35));
  await save();
  check(await page.locator('.ww-material-list img').count() === 0 && await page.locator('.ww-material-list').innerText().then(t => t.includes('<img')), 'material content is rendered as plain text, not active HTML');

  for (const [width, height] of [[1280, 900], [768, 1024], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: 'output/playwright/modules-translation-' + width + '.png', fullPage: true });
    const measured = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth,
      minModuleButton: Math.min(...[...document.querySelectorAll('.ww-modules button')].map(node => node.getBoundingClientRect().height)) }));
    check(measured.document <= measured.viewport && measured.minModuleButton >= 44, 'long material content and module touch controls fit at ' + width + 'px');
    layouts.push(measured);
  }
  await module('写作'); await click('返回素材库'); await click('编辑');
  await page.screenshot({ path: 'output/playwright/modules-writing-form-320.png', fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'writing form fits 320px viewport');
  await click('取消编辑'); await click('回忆表达'); await click('展开参考表达');
  await page.screenshot({ path: 'output/playwright/modules-writing-recall-320.png', fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'writing reference recall fits 320px viewport');
  current = await state();
  check(JSON.stringify(current.entries) === originalWords && JSON.stringify(current.events) === originalEvents,
    'all material operations preserve original vocabulary/progress/events');
  const report = { at: new Date().toISOString(), checks, layouts, realDataModified: false,
    actualDeviceTested: false, note: 'All additions are isolated browser-preview test data, not learner evidence.' };
  await page.evaluate(report => { window.WordWorkbenchModulesReport = report; }, report);
  return report;
}
