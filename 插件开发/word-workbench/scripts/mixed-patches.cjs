'use strict';
const { once } = require('./cycle-patches.cjs');
function ui(text) {
  text = once(text, "  const CycleQueue = require('./cycle-queue.js');", "  const MixedQueue = require('./mixed-queue.js');\n  const GroupSession = require('./group-session.js');\n  const DayScheduler = require('./day-scheduler.js');");
  text = once(text, "function start(mode, onlyId, scope = 'due') {", "function start(mode, onlyId, scope = 'mixed') {\n      if (s.busy) return;\n      if (s.pendingAttempt) { s.module = 'vocabulary'; s.screen = 'review'; s.error = '请先重试确认当前作答，再开始下一组'; render(); return; }");
  text = once(text, ": onlyId ? [{ id: onlyId, mode }] : CycleQueue.queue(host.getState(), mode, scope);", ": onlyId ? [{ id: onlyId, mode }] : MixedQueue.queue(host.getState(), mode, scope, new Date(), Math.random, s.groupSize || 5);\n      s.group = GroupSession.create(host.getState(), s.queue);");
  text = once(text, "Date.parse(entry.progress[activeMode()].dueAt) > Date.now()", "!DayScheduler.isDue(entry.progress[activeMode()], new Date())");
  text = once(text, "scheduler: 'cycle-v2', supplemental, explicitForget, at: new Date().toISOString()", "scheduler: DayScheduler.VERSION, supplemental, explicitForget, at: new Date().toISOString()");
  text = once(text, "      await host.record(pending);", "      await host.record(pending);\n      GroupSession.record(s.group, pending);");
  const importStart = text.indexOf("      if (!host.canImport || host.canImport()) button(nav, '导入旧词'");
  const importEnd = text.indexOf('      const summary = Core.todayStats(host.getState());', importStart);
  if (importStart < 0 || importEnd < 0) throw new Error('Missing legacy import navigation marker');
  text = text.slice(0, importStart) + text.slice(importEnd);
  text = once(text, 'const summary = Core.todayStats(host.getState());', "const summary = GroupSession.todayStats(host.getState());\n      if (s.screen !== 'review') el('p', '学习日 ' + summary.day + ' · 每日04:00换日（本地时间）', 'ww-learning-day ww-note', root);");
  text = once(text, "['今日新增', summary.added]", "['今日作答', summary.attempts]");
  for (const mode of ['recognition', 'spelling']) text = once(text,
    `e.progress.${mode} && Date.parse(e.progress.${mode}.dueAt) <= Date.now()`, `e.progress.${mode} && DayScheduler.isDue(e.progress.${mode}, new Date())`);
  text = once(text, "      button(actions, '学习新词（5词/组）', () => start(s.direction || 'combined', null, 'new'), 'ww-primary');\n      button(actions, '到期复习', () => start(s.direction || 'combined', null, 'due'));", `      const size = selectField(actions, '每组词数', String(s.groupSize || 5), [['5', '5个词'], ['10', '10个词']], value => { s.groupSize = Number(value); });
      size.setAttribute('aria-label', '每组词数');
      button(actions, '开始今日背词', () => start(s.direction || 'combined', null, 'mixed'), 'ww-primary');
      button(actions, '只学新词', () => start(s.direction || 'combined', null, 'new'));
      button(actions, '只复习到期词', () => start(s.direction || 'combined', null, 'due'));`);
  text = once(text, "progress.setAttribute('aria-valuenow', String(s.index + 1));", "progress.setAttribute('aria-valuenow', String(s.index + (s.feedback ? 1 : 0)));");
  text = once(text, "el('span', (s.index + 1) + ' / ' + s.queue.length, 'ww-progress-label', top);", "el('span', '第' + (s.index + 1) + ' / ' + s.queue.length + '题 · 本组' + (s.group?.words.size || 0) + '词', 'ww-progress-label', top);");
  const endStart = text.indexOf("        el('h2', s.queue.length ? '本轮完成'");
  const endStop = text.indexOf('        return;', endStart);
  if (endStart < 0 || endStop < 0) throw new Error('Missing round summary marker');
  text = text.slice(0, endStart) + `        const summary = GroupSession.summarize(s.group);
        const complete = summary.plannedWords > 0 && summary.completedWords === summary.plannedWords;
        el('h2', complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', '', panel);
        if (summary.plannedWords) renderGroupSummary(panel, summary, complete);
        else el('p', '这个方向暂时没有新学或到期词，不提前打乱未来学习日的排期。', 'ww-note', panel);
        button(panel, '继续下一组', () => start(s.mode === 'mistakes' ? (s.direction || 'combined') : s.mode, null, s.mode === 'mistakes' ? 'mixed' : s.scope), 'ww-primary');
        button(panel, '返回词条本', () => { s.screen = 'library'; s.error = ''; render(); });
` + text.slice(endStop);
  text = once(text, '    function renderReview() {', `    function renderGroupSummary(panel, summary, complete) {
      const box = el('section', null, 'ww-group-summary', panel);
      box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
      for (const [key, value] of Object.entries({
        'completed-words': summary.completedWords, 'new-words': summary.newWords, 'review-words': summary.reviewWords,
        'spelling-correct': summary.spellingCorrect, 'spelling-total': summary.spellingTotal,
        'recognition-1': summary.recognition[1], 'recognition-2': summary.recognition[2],
        'recognition-3': summary.recognition[3], 'recognition-4': summary.recognition[4],
        supplements: summary.supplements, corrections: summary.corrections
      })) box.setAttribute('data-' + key, String(value));
      el('p', '完成 ' + summary.completedWords + ' 个词：新学 ' + summary.newWords + ' 个，复习 ' + summary.reviewWords + ' 个。', 'ww-group-count', box);
      if (!complete) el('p', '本组原有 ' + summary.plannedWords + ' 个词；仅统计已确认保存的作答。', 'ww-note', box);
      const r = summary.recognition;
      if (r[1] + r[2] + r[3] + r[4]) el('p', '首次认词：忘记 ' + r[1] + ' · 模糊 ' + r[2] + ' · 记得 ' + r[3] + ' · 熟练 ' + r[4], '', box);
      if (summary.spellingTotal) el('p', '首次默写：答对 ' + summary.spellingCorrect + ' / ' + summary.spellingTotal, '', box);
      if (summary.supplements) el('p', '额外巩固 ' + summary.supplements + ' 次（不覆盖首次结果）', '', box);
      if (summary.corrections) el('p', '判分更正 ' + summary.corrections + ' 次；上面的首次结果保留初次保存时的判分。', 'ww-note', box);
      if (summary.needs.length) el('p', '本组需回顾：' + summary.needs.join('、'), 'ww-group-needs', box);
      el('p', complete ? summary.needs.length ? '这一组完成啦！没想起来的词已经找出来了，慢慢积累就好。' : '这一组完成啦，辛苦了！继续下一组，或先休息一下。' : '已保存的努力都留下了，准备好后再继续。', 'ww-group-encouragement', box);
      el('p', '新学含首次练习该方向；首次结果与补练分开统计，不代表长期掌握。', 'ww-note', box);
    }
    function renderReview() {`);
  text = once(text, 'const planned = Core.scheduleCycle(entry.progress[curMode], grade);', 'const planned = DayScheduler.schedule(entry.progress[curMode], grade);');
  // Feedback dates and date labels are read-only views of actual saved schedules.
  text = once(text, "ReviewAids.schedulingInfo(entry.progress[activeMode()])", "daySchedulingInfo(entry.progress[activeMode()])");
  text = once(text, 'ReviewAids.schedulingInfo(entry.progress[curMode])', 'daySchedulingInfo(entry.progress[curMode])');
  text = once(text, '    function updateNextReview() {', `    function daySchedulingInfo(progress) {
      if (!progress) return { text: '下次复习：本方向尚未开始', title: '' };
      const day = DayScheduler.learningDay(new Date(progress.dueAt));
      return { text: '下次复习：学习日 ' + day + (DayScheduler.isDue(progress, new Date()) ? '（已到期）' : ''), title: '按学习日排期，每日凌晨4点换日' };
    }
    function updateNextReview() {`);
  text = once(text, "          await host.acceptTyped(entry.id, curMode, s.typed, s.eventId);", "          await host.acceptTyped(entry.id, curMode, s.typed, s.eventId);\n          GroupSession.correct(s.group, s.eventId);");
  text = once(text, '        for (const item of s.queue) if (item.id === draft.id) item.id = newId;', '        for (const item of s.queue) if (item.id === draft.id) item.id = newId;\n        GroupSession.remap(s.group, draft.id, newId);');
  text = once(text, "新词每组最多5个词条；认词和默写独立排期。到期复习单独分组，不挡住新词。", "每组5或10个不同词，新学与到期复习混合；同词先认后默，中间穿插其他词（仅剩一词时除外）。");
  text = once(text, "    let disposed = false, composing = false, ignoreEnterUntil = 0;", "    let disposed = false, composing = false, ignoreEnterUntil = 0, dayTimer;");
  text = once(text, "    function updateNextReview() {", `    // Update counts at 04:00 without rebuilding a live question or destroying drafts.
    function refreshLearningDay() {
      if (disposed || s.module !== 'vocabulary') return;
      const summary = GroupSession.todayStats(host.getState());
      const label = root.querySelector('.ww-learning-day');
      if (label) label.textContent = '学习日 ' + summary.day + ' · 每日04:00换日（本地时间）';
      const state = host.getState();
      const counts = [summary.words, summary.attempts, summary.reviewed,
        state.entries.filter(e => e.progress.recognition && DayScheduler.isDue(e.progress.recognition, new Date())).length,
        state.entries.filter(e => e.progress.spelling && DayScheduler.isDue(e.progress.spelling, new Date())).length];
      root.querySelectorAll('.ww-stats > div > strong').forEach((node, index) => { if (index < counts.length) node.textContent = String(counts[index]); });
      updateNextReview();
    }
    function armDayBoundary() {
      if (disposed) return;
      doc.defaultView.clearTimeout(dayTimer);
      const now = new Date(), next = new Date(now); next.setHours(4, 0, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      dayTimer = doc.defaultView.setTimeout(() => { refreshLearningDay(); armDayBoundary(); }, next.getTime() - now.getTime() + 1);
    }
    doc.defaultView.addEventListener('focus', refreshLearningDay);
    armDayBoundary();
    function updateNextReview() {`);
  text = once(text, 'destroy() { disposed = true; root.removeEventListener', "destroy() { disposed = true; doc.defaultView.clearTimeout(dayTimer); doc.defaultView.removeEventListener('focus', refreshLearningDay); root.removeEventListener");
  return text;
}
module.exports = { ui };
