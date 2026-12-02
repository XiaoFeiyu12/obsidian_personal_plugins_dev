async page => {
  const checks = [], layouts = [];
  const check = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const state = () => page.evaluate(() => WordWorkbenchPreview.getState());
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const fill = (name, value) => page.getByRole('textbox', { name, exact: true }).fill(value);
  const select = (name, value) => page.getByRole('combobox', { name, exact: true }).selectOption(value);
  const module = name => page.getByRole('navigation', { name: '学习模块', exact: true }).getByRole('button', { name, exact: true }).click();
  await page.reload(); await page.setViewportSize({ width: 1280, height: 900 });
  const original = await state();
  await module('翻译'); await click('新增翻译素材');
  check(await page.getByRole('combobox', { name: '话题（可选）', exact: true }).count() === 1
    && await page.getByRole('textbox', { name: '话题（可选）', exact: true }).count() === 0, 'material topic is a dropdown rather than free text');
  await fill('中文提示（必填）', '积累搭配'); await fill('英文表达（必填）', 'build a vocabulary');
  await click('新增 / 修改话题选项'); await fill('新增话题名称', '自定义话题');
  await page.evaluate(() => WordWorkbenchPreview.failNextSave()); await click('新增话题');
  await page.getByRole('alert').filter({ hasText: '模拟存储失败' }).waitFor();
  check(!(await state()).topics && await page.getByRole('textbox', { name: '新增话题名称', exact: true }).inputValue() === '自定义话题', 'failed topic save preserves input without partially creating an option');
  await click('新增话题'); await page.getByRole('status').waitFor();
  check((await state()).topics.includes('自定义话题') && !(await state()).materials, 'unused topic is persisted independently of material rows');
  await click('返回素材编辑');
  check(await page.getByRole('textbox', { name: '英文表达（必填）', exact: true }).inputValue() === 'build a vocabulary'
    && await page.getByRole('combobox', { name: '话题（可选）', exact: true }).inputValue() === '自定义话题', 'topic management preserves material draft and selects the new option');
  await click('保存素材'); await page.locator('.ww-material-card').waitFor();
  await module('写作'); await click('新增写作素材');
  check(await page.getByRole('combobox', { name: '话题（可选）', exact: true }).locator('option').evaluateAll(rows => rows.some(row => row.value === '自定义话题')), 'custom topic is shared with writing module');
  await fill('中文提示（必填）', '说明作用'); await fill('英文表达（必填）', '… plays an important role in …');
  await select('话题（可选）', '自定义话题'); await click('保存素材'); await page.locator('.ww-material-card').waitFor();
  const wordBeforeTopics = JSON.stringify((await state()).entries), eventsBeforeTopics = JSON.stringify((await state()).events);
  await click('管理话题'); await select('选择要修改的话题', '自定义话题');
  await fill('修改后的话题名称', '语言学习'); await click('保存话题改名');
  await page.getByRole('status').waitFor();
  check((await state()).materials.every(item => item.topic === '语言学习' && item.version === 2), 'rename updates existing translation and writing references together');
  check(!(await state()).topics.includes('自定义话题') && (await state()).topics.includes('语言学习'), 'old topic option is replaced, not duplicated');
  check(JSON.stringify((await state()).entries) === wordBeforeTopics && JSON.stringify((await state()).events) === eventsBeforeTopics, 'topic management does not alter vocabulary or reviews');
  await fill('新增话题名称', '语言学习'); await click('新增话题');
  await page.getByRole('alert').filter({ hasText: '已存在' }).waitFor();
  const beforeCollision = (await state()).revision;
  await select('选择要修改的话题', '语言学习'); await fill('修改后的话题名称', '传统文化'); await click('保存话题改名');
  await page.getByRole('alert').filter({ hasText: '重复' }).waitFor();
  check((await state()).revision === beforeCollision, 'topic name collisions do not merge or overwrite options');
  await click('返回素材库'); await module('翻译');
  await select('按话题筛选', '语言学习'); check(await page.locator('.ww-material-card').count() === 1, 'renamed topic is immediately filterable');
  await click('编辑'); await fill('英文表达（必填）', 'build a useful vocabulary');
  await click('新增 / 修改话题选项'); await select('选择要修改的话题', '语言学习');
  await fill('修改后的话题名称', '语言积累'); await click('保存话题改名');
  await page.getByRole('status').waitFor(); await click('返回素材编辑');
  await click('保存素材'); await page.locator('.ww-material-card').waitFor();
  check((await state()).materials.some(item => item.module === 'translation' && item.topic === '语言积累' && item.english === 'build a useful vocabulary'),
    'renaming a topic while editing a material preserves and safely rebases the current draft');

  await module('词汇');
  const first = original.entries[0], second = original.entries[1];
  await page.evaluate(id => WordWorkbenchPreview.ui.start('spelling', id), first.id);
  await fill('输入英文', 'actual-wrong-answer'); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '本次未答对', exact: true }).waitFor();
  await click('词条本'); await fill('搜索词条或中文', first.word);
  await click('编辑词条 ' + first.word);
  check(await page.getByRole('textbox', { name: '英文单词或短语（编辑）', exact: true }).inputValue() === first.word, 'vocabulary editor opens prefilled original word');
  check(await page.getByRole('textbox', { name: '义项 1 中文释义', exact: true }).inputValue() === first.senses[0].meaning, 'existing meaning is editable, not replaced with a blank');
  const beforeWordEdit = await state(), old = beforeWordEdit.entries.find(entry => entry.id === first.id);
  const materialSnapshot = JSON.stringify(beforeWordEdit.materials);
  const newWord = 'editing-fixture-word';
  await fill('英文单词或短语（编辑）', newWord);
  await fill('音标（可选，编辑）', '/manual/');
  await fill('义项 1 中文释义', '修改后的中文释义');
  await click('增加义项');
  const number = old.senses.length + 1;
  await fill('义项 ' + number + ' 词性', 'n.'); await fill('义项 ' + number + ' 中文释义', '新增义项');
  await module('写作'); await module('词汇');
  check(await page.getByRole('textbox', { name: '英文单词或短语（编辑）', exact: true }).inputValue() === newWord, 'word draft survives switching modules');
  await page.evaluate(() => WordWorkbenchPreview.failNextSave()); await click('保存词条修改');
  await page.getByRole('alert').filter({ hasText: '模拟存储失败' }).waitFor();
  check((await state()).entries.some(entry => entry.id === first.id) && await page.getByRole('textbox', { name: '英文单词或短语（编辑）', exact: true }).inputValue() === newWord, 'failed word save keeps original word and all draft input');
  await click('保存词条修改'); await page.getByRole('button', { name: '编辑词条 ' + newWord, exact: true }).waitFor();
  const after = await state(), changed = after.entries.find(entry => entry.word === newWord);
  check(changed && after.entries.length === beforeWordEdit.entries.length && changed.senses.length === old.senses.length + 1, 'word edits update the original entry and add a sense without creating a second word');
  check(changed.phonetic === '/manual/' && changed.senses[0].meaning === '修改后的中文释义', 'phonetic and meaning edits persist');
  check(JSON.stringify(changed.progress) === JSON.stringify(old.progress) && changed.firstSeen === old.firstSeen
    && JSON.stringify(changed.sources) === JSON.stringify(old.sources), 'word edit preserves exact schedules, first-seen and original sources');
  check(changed.wordEdits[0].word === old.word && changed.wordEdits[0].senses[0].meaning === old.senses[0].meaning, 'original editable fields are retained in an audit snapshot');
  const event = after.events.at(-1);
  check(event.entryId === changed.id && event.originalEntryId === first.id && event.word === old.word
    && event.typed === 'actual-wrong-answer' && event.correct === false, 'headword correction retains real historical answer text and judgement while updating internal reference');
  check(JSON.stringify(after.materials) === materialSnapshot, 'word edits do not touch translation or writing materials');
  await click('编辑词条 ' + newWord); await fill('英文单词或短语（编辑）', second.word);
  await click('保存词条修改'); await page.getByRole('alert').filter({ hasText: '已有词条' }).waitFor();
  check((await state()).entries.length === after.entries.length && (await state()).entries.some(entry => entry.id === changed.id), 'rename collision cannot overwrite another existing word');
  await fill('英文单词或短语（编辑）', newWord);
  await fill('义项 1 中文释义', ''); await click('保存词条修改');
  await page.getByRole('alert').filter({ hasText: '中文' }).waitFor();
  check((await state()).revision === after.revision, 'invalid word edits cannot partially write');
  await fill('义项 1 中文释义', '修改后的中文释义');
  for (const [width, height] of [[1280, 900], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: 'output/playwright/editing-word-' + width + '.png', fullPage: true });
    const measured = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
    check(measured.document <= measured.viewport, 'word editor fits ' + width + 'px viewport'); layouts.push(measured);
  }
  await click('取消词条编辑'); await module('翻译'); await click('管理话题');
  await page.screenshot({ path: 'output/playwright/editing-topics-320.png', fullPage: true });
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'topic manager fits 320px viewport');
  const report = { at: new Date().toISOString(), checks, layouts, actualDeviceTested: false,
    realDataModified: false, note: 'Test data and scoring exist only inside the isolated preview.' };
  await page.evaluate(report => { window.WordWorkbenchEditingReport = report; }, report);
  return report;
}
