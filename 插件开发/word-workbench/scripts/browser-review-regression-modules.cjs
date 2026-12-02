async page => {
  const checks = [];
  const check = (value, name) => { if (!value) throw new Error(name); checks.push(name); };
  const state = () => page.evaluate(() => WordWorkbenchPreview.getState());
  const count = async () => (await state()).events.length;
  const start = async (mode, id) => {
    await page.evaluate(({ mode, id }) => WordWorkbenchPreview.ui.start(mode, id), { mode, id });
    await page.waitForTimeout(40);
  };
  await page.reload();
  const entries = (await state()).entries, first = entries[0], second = entries[1];
  await start('recognition', first.id);
  await page.keyboard.press('3'); check(await count() === 0, 'rating before reveal is ignored');
  await page.keyboard.press('Space');
  check(await page.locator('.ww-grades button').count() === 4, 'four grades shown after keyboard reveal');
  await page.keyboard.press('2');
  await page.getByRole('heading', { name: '本轮完成', exact: true }).waitFor();
  check(await count() === 1, 'recognition rating saves once and finishes without extra next click');

  await start('recognition', second.id);
  await page.keyboard.press('1');
  await page.getByRole('heading', { name: '本次未答对', exact: true }).waitFor();
  check(await page.locator('.ww-result').innerText().then(t => t.includes(second.word)), 'direct forgotten rating shows answer');
  const failedCount = await count();
  await page.keyboard.press('r');
  check(await count() === failedCount && await page.locator('.ww-result').count() === 0, 'R retries immediately without recording a new attempt');
  await page.keyboard.press('Space'); await page.keyboard.press('1');
  await page.waitForTimeout(50);
  check(await page.locator('.ww-review').innerText().then(t => t.includes('2 / 2')), 'failed revealed card automatically returns to session tail');
  await page.keyboard.press('Space'); await page.keyboard.press('3');
  await page.getByRole('heading', { name: '本轮完成', exact: true }).waitFor();
  check((await state()).events.at(-1).correct, 'successful retry clears failure');

  await start('spelling', first.id);
  const before = await count();
  await page.keyboard.press('Enter');
  check(await count() === before && await page.getByRole('alert').innerText().then(t => t.includes('空白')), 'empty Enter does not count');
  let input = page.getByRole('textbox', { name: '输入英文', exact: true });
  await input.fill('wrongspelling'); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '本次未答对', exact: true }).waitFor();
  const afterWrong = await count();
  await page.keyboard.press('r');
  check(await count() === afterWrong, 'spelling R has no cooldown and does not auto-score');
  await page.getByRole('textbox', { name: '输入英文', exact: true }).fill('  ' + first.word.toUpperCase() + '  ');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '正确', exact: true }).waitFor();
  check(await count() === afterWrong + 1, 'spelling Enter saves one correct attempt');
  const once = await count();
  await page.locator('.ww-review-controls .ww-primary').evaluate(node => node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true })));
  check(await count() === once && await page.locator('.ww-result').count() === 1, 'held Enter does not advance or submit twice');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '本轮完成', exact: true }).waitFor();

  await start('spelling', second.id);
  input = page.getByRole('textbox', { name: '输入英文', exact: true });
  await input.fill(second.word + 'x'); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '本次未答对', exact: true }).waitFor();
  await page.getByRole('button', { name: '这个答案也算对（加入可接受答案）', exact: true }).click();
  await page.getByRole('heading', { name: '正确', exact: true }).waitFor();
  check((await state()).entries.find(e => e.id === second.id).acceptedAnswers.includes(second.word + 'x'), 'manual acceptance works in shared browser UI');

  await start('spelling', first.id);
  input = page.getByRole('textbox', { name: '输入英文', exact: true });
  await input.fill(first.word);
  const beforeFailure = await count();
  await page.evaluate(() => WordWorkbenchPreview.failNextSave());
  await page.keyboard.press('Enter');
  await page.getByRole('alert').waitFor();
  check(await count() === beforeFailure && await page.getByRole('textbox', { name: '输入英文', exact: true }).inputValue() === first.word, 'save failure preserves answer and progress');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '正确', exact: true }).waitFor();
  check(await count() === beforeFailure + 1, 'save retry records only once');

  await start('spelling', first.id);
  input = page.getByRole('textbox', { name: '输入英文', exact: true });
  await input.fill(first.word);
  const beforeIME = await count();
  await input.evaluate(node => {
    node.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    node.form.requestSubmit();
    node.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: node.value }));
  });
  check(await count() === beforeIME, 'IME composing Enter cannot submit');
  await page.waitForTimeout(100); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '正确', exact: true }).waitFor();
  check(await count() === beforeIME + 1, 'Enter works after IME finishes');

  await start('spelling', entries[2].id);
  await page.getByRole('textbox', { name: '输入英文', exact: true }).fill('wrongagain'); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '本次未答对', exact: true }).waitFor();
  await page.getByRole('button', { name: '词条本', exact: true }).click();
  await page.getByRole('button', { name: '重刷错词（1）', exact: true }).click();
  check(await page.locator('.ww-prompt').innerText().then(t => t.includes(entries[2].senses[0].meaning.replace(/[A-Za-z][A-Za-z'’-]*/g, '____'))), 'mistake button starts failed cards without waiting');
  await page.getByRole('textbox', { name: '输入英文', exact: true }).fill(entries[2].word); await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: '正确', exact: true }).waitFor();

  await start('recognition', first.id);
  await page.keyboard.press('Space');
  const outsideCount = await count();
  await page.evaluate(() => { const outside = document.createElement('input'); outside.id = 'outside-test'; document.body.appendChild(outside); outside.focus(); });
  await page.keyboard.press('1');
  check(await count() === outsideCount && await page.locator('#outside-test').inputValue() === '1', 'review shortcuts do not intercept another pane input');
  await page.locator('#outside-test').evaluate(node => node.remove());

  await start('recognition', entries[3].id); await page.keyboard.press('Space');
  const layouts = [];
  for (const [width, height] of [[1280, 900], [768, 1024], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: 'output/playwright/modules-regression-review-' + width + '.png', fullPage: true });
    const measured = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth,
      minButtonHeight: Math.min(...[...document.querySelectorAll('.ww-grades button')].map(node => node.getBoundingClientRect().height)),
      answerBottom: document.querySelector('.ww-definition').getBoundingClientRect().bottom,
      controlsTop: document.querySelector('.ww-grades').getBoundingClientRect().top }));
    check(measured.document <= measured.viewport && measured.minButtonHeight >= 44 && measured.answerBottom <= measured.controlsTop, 'no overflow/answer overlap and touch targets at ' + width + 'px');
    layouts.push(measured);
  }
  await page.getByRole('button', { name: '词条本', exact: true }).click();
  check(await page.getByText('跨设备同步说明', { exact: false }).count() === 1, 'library contains explicit sync guidance');
  const report = { at: new Date().toISOString(), checks, layouts, actualDeviceTested: false, realDataModified: false };
  await page.evaluate(report => { window.WordWorkbenchBrowserReport = report; }, report);
  return report;
}
