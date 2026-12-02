'use strict';
// Presentation-only transform of the reviewed 0.6.1 UI. Fail on marker drift.
const { once } = require('./cycle-patches.cjs');
function replaceFunction(text, name, nextName, body) {
  const start = text.indexOf('    function ' + name + '('), end = text.indexOf('    function ' + nextName + '(', start);
  if (start < 0 || end < 0 || text.indexOf('    function ' + name + '(', start + 1) >= 0) throw Error('Unknown layout function boundary: ' + name);
  return text.slice(0, start) + body + text.slice(end);
}
function ui(text) {
  text = once(text, "root.replaceChildren(); root.classList.add('word-workbench');", "root.replaceChildren(); root.classList.add('word-workbench');\n      root.classList.toggle('ww-vocabulary', s.module === 'vocabulary');\n      root.dataset.wwScreen = s.module === 'vocabulary' ? s.screen : s.module;");
  text = once(text, "    function renderLibrary() {\n      const actions = el('div', null, 'ww-actions ww-main-actions', root);", `    function renderLibrary() {
      const hero = el('section', null, 'ww-learning-hero', root);
      hero.setAttribute('aria-label', '今日背词');
      const heading = el('div', null, 'ww-hero-heading', hero);
      el('p', '每天一点，慢慢积累', 'ww-eyebrow', heading);
      el('h2', '今天，记住几个词', '', heading);
      el('p', '新词和复习穿插着来，一小组就好。', 'ww-hero-subtitle', heading);
      const date = root.querySelector('.ww-learning-day');
      const stats = root.querySelector('.ww-stats');
      if (date) { root.insertBefore(hero, date); heading.appendChild(date); }
      else if (stats) root.insertBefore(hero, stats);
      const actions = el('div', null, 'ww-session-settings', hero);`);
  text = once(text, "      button(actions, '开始今日背词', () => start(s.direction || 'combined', null, 'mixed'), 'ww-primary');", `      button(hero, '开始今日背词', () => start(s.direction || 'combined', null, 'mixed'), 'ww-primary ww-hero-start');
      const secondary = el('details', null, 'ww-session-secondary', hero);
      el('summary', '其他练习', '', secondary);
      const more = el('div', null, 'ww-actions', secondary);`);
  text = once(text, "button(actions, '只学新词'", "button(more, '只学新词'");
  text = once(text, "button(actions, '只复习到期词'", "button(more, '只复习到期词'");
  text = once(text, "button(actions, '重刷错词（'", "button(more, '重刷错词（'");
  text = replaceFunction(text, 'renderGroupSummary', 'renderReview', `    function renderGroupSummary(panel, summary, complete) {
      const box = el('section', null, 'ww-group-summary', panel);
      box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
      for (const [key, value] of Object.entries({
        'completed-words': summary.completedWords, 'new-words': summary.newWords, 'review-words': summary.reviewWords,
        'spelling-correct': summary.spellingCorrect, 'spelling-total': summary.spellingTotal,
        'recognition-1': summary.recognition[1], 'recognition-2': summary.recognition[2],
        'recognition-3': summary.recognition[3], 'recognition-4': summary.recognition[4],
        supplements: summary.supplements, corrections: summary.corrections
      })) box.setAttribute('data-' + key, String(value));
      el('p', complete ? '这一小组，认真走完了。' : '已保存的作答都留下了，准备好再继续。', 'ww-group-lead', box);
      const total = el('p', null, 'ww-completion-total', box);
      el('strong', summary.completedWords, '', total);
      el('span', '个词' + (complete ? '，完成这一组' : '，已完成'), '', total);
      el('p', '新学 ' + summary.newWords + ' · 复习 ' + summary.reviewWords, 'ww-completion-split', box);
      if (!complete) el('p', '本组原有 ' + summary.plannedWords + ' 个词；只统计已确认保存的作答。', 'ww-note', box);
      const grid = el('div', null, 'ww-recap-grid', box), r = summary.recognition;
      const recognition = el('article', null, 'ww-recap-card', grid);
      el('h3', '英文认词', '', recognition);
      const count = r[1] + r[2] + r[3] + r[4];
      el('strong', count ? (r[3] + r[4]) + ' / ' + count : '—', 'ww-recap-value', recognition);
      el('span', count ? '首次认词：记得或熟练' : '本组未练认词', 'ww-recap-label', recognition);
      if (count) {
        const breakdown = el('div', null, 'ww-recognition-breakdown', recognition);
        for (const [grade, label] of [[1, '忘记'], [2, '模糊'], [3, '记得'], [4, '熟练']]) el('span', label + ' ' + r[grade], '', breakdown);
      }
      const spelling = el('article', null, 'ww-recap-card', grid);
      el('h3', '中文默写', '', spelling);
      el('strong', summary.spellingTotal ? summary.spellingCorrect + ' / ' + summary.spellingTotal : '—', 'ww-recap-value', spelling);
      el('span', summary.spellingTotal ? '首次默写答对' : '本组未练默写', 'ww-recap-label', spelling);
      const needs = el('section', null, 'ww-needs-section', box);
      el('h3', summary.needs.length ? '再留意这几个词' : '这一组，没有新增需回顾词', '', needs);
      if (summary.needs.length) {
        const words = el('p', null, 'ww-group-needs', needs);
        for (const word of summary.needs) el('span', word, 'ww-word-pill', words);
      }
      el('p', summary.needs.length ? '没想起来或有些模糊，都很正常。慢慢积累就好。' : '可以继续下一组，也可以先休息一下。', 'ww-group-encouragement ww-note', needs);
      const details = el('details', null, 'ww-recap-details', box);
      el('summary', '巩固与统计说明', '', details);
      if (summary.supplements) el('p', '额外巩固 ' + summary.supplements + ' 次（不覆盖首次结果）', '', details);
      if (summary.corrections) el('p', '判分更正 ' + summary.corrections + ' 次；上面的首次结果保留初次保存时的判分。', '', details);
      el('p', '新学含首次练习该方向；首次结果与补练分开统计，不代表长期掌握。', '', details);
    }
`);
  text = once(text, "      const curMode = activeMode();\n      const top", "      const curMode = activeMode();\n      panel.classList.toggle('ww-vocab-question', Boolean(entry));\n      panel.dataset.mode = curMode;\n      const top");
  text = once(text, "        el('h2', complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', '', panel);", `        panel.classList.add('ww-review-finished');
        if (complete) { const mark = el('span', '✓', 'ww-completion-mark', panel); mark.setAttribute('aria-hidden', 'true'); }
        el('h2', complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', 'ww-group-title', panel);`);
  text = once(text, "        button(panel, '继续下一组'", "        const actions = el('div', null, 'ww-summary-actions', panel);\n        button(actions, '继续下一组'");
  text = once(text, "        button(panel, '返回词条本'", "        button(actions, '返回词条本'");
  return text;
}
module.exports = { ui };
