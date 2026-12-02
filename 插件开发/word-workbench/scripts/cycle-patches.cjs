'use strict';
function once(text, before, after) {
  if (!text.includes(before) || text.indexOf(before) !== text.lastIndexOf(before)) throw new Error('Missing/ambiguous cycle marker: ' + before.slice(0, 100));
  return text.replace(before, () => after);
}
function core(text) {
  text = once(text, 'module.exports = factory();', "module.exports = factory(require('./cycle-scheduler.js'));");
  text = once(text, 'globalThis.WordWorkbenchCore = factory();', 'globalThis.WordWorkbenchCore = factory(globalThis.CycleScheduler);');
  text = once(text, '})(function () {', '})(function (Cycle) {');
  text = once(text, 'value.schema !== 1', '![1, 2].includes(value.schema)');
  text = once(text, '        const progress = entry.progress[mode];', `        const progress = entry.progress[mode];
        if (progress?.scheduler != null && !['sm2-adapted-v1', Cycle.VERSION].includes(progress.scheduler)) throw new Error('未知复习算法，未覆盖数据');
        if (progress?.scheduler === Cycle.VERSION && value.schema !== 2) throw new Error('新排期需要新版数据格式');
        if (progress?.relearning != null && (progress.relearning !== true || !Number.isSafeInteger(progress.resumeDays) || progress.resumeDays < 1 || progress.resumeDays > 7)) throw new Error('短期确认排期损坏');`);
  text = once(text, '      eventIds.add(event.id);', `      if (event.scheduler != null && !['sm2-adapted-v1', Cycle.VERSION].includes(event.scheduler)) throw new Error('未知作答算法，未覆盖数据');
      if (event.scheduler !== Cycle.VERSION && (event.supplemental != null || event.explicitForget != null)) throw new Error('新版作答意图缺少对应算法');
      if (event.scheduler === Cycle.VERSION && (value.schema !== 2 || typeof event.supplemental !== 'boolean' || typeof event.explicitForget !== 'boolean')) throw new Error('新版作答意图不完整');
      eventIds.add(event.id);`);
  text = once(text, '  function review(state, {', '  function reviewLegacy(state, {');
  text = once(text, '  // The learner may disagree', `  // Old actions retain their original semantics; only explicitly versioned new actions use the trial.
  function review(state, action) {
    const version = action.scheduler;
    if (version == null || version === 'sm2-adapted-v1') {
      if (action.supplemental != null || action.explicitForget != null) throw new Error('旧算法不能承载新版补练意图');
      return reviewLegacy(state, action);
    }
    if (version !== Cycle.VERSION) throw new Error('未知复习算法');
    const { id, mode, correct, grade = correct ? 3 : 1, typed = '', eventId, at = new Date().toISOString(), supplemental = false, explicitForget = false } = action;
    if (!['spelling', 'recognition'].includes(mode) || typeof correct !== 'boolean' || !eventId || typeof supplemental !== 'boolean' || typeof explicitForget !== 'boolean'
      || ![1, 2, 3, 4].includes(grade) || correct !== (grade !== 1) || typeof typed !== 'string' || typed.length > 200 || (explicitForget && correct)) throw new Error('新版作答参数无效');
    const next = clone(validateState(state)), oldEvent = next.events.find(e => e.id === eventId);
    if (oldEvent) {
      if (oldEvent.entryId !== id || oldEvent.mode !== mode || oldEvent.correct !== correct || oldEvent.grade !== grade || oldEvent.typed !== typed
        || oldEvent.scheduler !== version || oldEvent.supplemental !== supplemental || oldEvent.explicitForget !== explicitForget || (action.at && oldEvent.at !== at)) throw new Error('作答编号与已有记录不一致');
      return next;
    }
    const entry = next.entries.find(e => e.id === id); if (!entry) throw new Error('词条已不存在');
    if (mode === 'spelling') {
      const judgment = judge(entry, typed, next.settings.ignoreCase);
      if (judgment.status === 'empty' ? !explicitForget : judgment.correct !== correct) throw new Error('输入判分与作答意图不一致');
    }
    const date = new Date(at); if (!Number.isFinite(date.getTime())) throw new Error('复习时间无效');
    const old = entry.progress[mode];
    // Supplemental attempts retain evidence but cannot count as a delayed confirmation.
    if (supplemental && !old) throw new Error('尚未学习的词不能作为补练');
    if (!supplemental) entry.progress[mode] = { ...Cycle.schedule(old, grade, at), reviews: (old?.reviews || 0) + 1,
      correct: (old?.correct || 0) + Number(correct), lapses: (old?.lapses || 0) + Number(!correct) };
    next.schema = 2;
    next.events.push({ id: eventId, word: entry.word, entryId: id, mode, correct, grade, typed, at: date.toISOString(), day: localDay(date),
      scheduler: version, supplemental, explicitForget, ...(correct ? {} : { prevIntervalDays: old?.intervalDays || 0, prevProgress: old ? clone(old) : null }) });
    next.revision++; return next;
  }
  // The learner may disagree`);
  text = once(text, "      const rescheduled = last.scheduler === 'sm2-adapted-v1'", `      if (last.scheduler === Cycle.VERSION) {
        if (!last.supplemental) {
          const plan = Cycle.schedule(last.prevProgress, 3, last.at);
          entry.progress[mode] = { ...plan, reviews: progress?.reviews || 1, correct: (progress?.correct || 0) + 1, lapses: Math.max(0, (progress?.lapses || 0) - 1) };
        }
        last.correct = true; last.grade = 3; last.explicitForget = false; last.overriddenAt = date.toISOString(); next.revision++; return next;
      }
      const rescheduled = last.scheduler === 'sm2-adapted-v1'`);
  text = once(text, 'newWordQuota, schedule, mistakeQueue, review,', 'newWordQuota, schedule, scheduleCycle: Cycle.schedule, mistakeQueue, review,');
  return text;
}
function sync(text) {
  text = once(text, "typed: event.typed || '', eventId: event.id, at: event.at };", `typed: event.typed || '', eventId: event.id, at: event.at,
      ...(event.scheduler === 'cycle-v2' ? { scheduler: event.scheduler, supplemental: event.supplemental, explicitForget: event.explicitForget } : {}) };`);
  text = once(text, "['id', 'mode', 'correct', 'grade', 'typed', 'eventId', 'at']", "['id', 'mode', 'correct', 'grade', 'typed', 'eventId', 'at', 'scheduler', 'supplemental', 'explicitForget']");
  text = once(text, '      id(a.id); id(a.eventId);', `      id(a.id); id(a.eventId);
      if (a.scheduler != null && a.scheduler !== 'cycle-v2') throw new Error('Unsupported review scheduler');
      if (a.scheduler === 'cycle-v2' ? (typeof a.supplemental !== 'boolean' || typeof a.explicitForget !== 'boolean' || (a.explicitForget && a.correct))
        : (a.supplemental != null || a.explicitForget != null)) throw new Error('Incomplete supplemental intent');`);
  text = once(text, 'const mini = { schema: 1,', 'const mini = { schema: base.state.schema,');
  text = once(text, `      entry.progress[action.mode] = { ...Core.schedule(old, action.grade, action.at), reviews: (old?.reviews || 0) + 1,
        correct: (old?.correct || 0) + Number(action.correct), lapses: (old?.lapses || 0) + Number(!action.correct) };`, `      if (!action.supplemental) entry.progress[action.mode] = { ...(action.scheduler === 'cycle-v2' ? Core.scheduleCycle : Core.schedule)(old, action.grade, action.at), reviews: (old?.reviews || 0) + 1,
        correct: (old?.correct || 0) + Number(action.correct), lapses: (old?.lapses || 0) + Number(!action.correct) };
      if (action.scheduler === 'cycle-v2') next.schema = 2;`);
  // A versioned attempt must never silently become a generic, non-commuting snapshot edit.
  text = once(text, '    validateOperation(result); return result;\n  }\n  function makeResolution', `    if (after.events.length === before.events.length + 1 && after.events[after.events.length - 1].scheduler === 'cycle-v2' && result.kind !== 'review') throw new Error('新版作答不能降级成快照变更');
    validateOperation(result); return result;
  }
  function makeResolution`);
  return text;
}
function host(text) {
  return once(text, 'eventId: event.id, at: event.at });', `eventId: event.id, at: event.at,
        ...(event.scheduler === 'cycle-v2' ? { scheduler: event.scheduler, supplemental: event.supplemental, explicitForget: event.explicitForget } : {}) });`);
}
function ui(text) {
  text = once(text, "  const ReviewAids = require('./review-aids.js');", "  const ReviewAids = require('./review-aids.js');\n  const CycleQueue = require('./cycle-queue.js');");
  text = once(text, "    function start(mode, onlyId) {", "    function start(mode, onlyId, scope = 'due') {");
  const a = text.indexOf("      if (mode === 'mistakes') {"), b = text.indexOf("      s.index = 0; s.screen", a);
  if (a < 0 || b < 0) throw new Error('Missing queue start');
  text = text.slice(0, a) + `      s.scope = scope; s.pendingMismatch = false; s.queuedSupplements = new Set();
      s.queue = mode === 'mistakes' ? Core.shuffle(Core.mistakeQueue(host.getState())).map(item => ({ ...item, supplemental: true }))
        : onlyId ? [{ id: onlyId, mode }] : CycleQueue.queue(host.getState(), mode, scope);
` + text.slice(b);
  text = once(text, "      s.typed = ''; s.revealed", "      s.pendingAttempt = null; s.pendingMismatch = false; s.typed = ''; s.revealed");
  text = once(text, "      s.questionToken = entry ? Core.wordEditToken(entry)", "      s.questionSupplemental = Boolean(s.queue[s.index]?.supplemental || (entry?.progress[activeMode()] && Date.parse(entry.progress[activeMode()].dueAt) > Date.now()));\n      s.questionToken = entry ? Core.wordEditToken(entry)");
  const n = text.indexOf('    function nextQuestion() {'), ne = text.indexOf('    async function saveAttempt', n);
  if (n < 0 || ne < 0) throw new Error('Missing nextQuestion');
  text = text.slice(0, n) + `    function addSupplement() {
      const item = s.queue[s.index], key = item.id + ':' + item.mode;
      if (!item.supplemental && !s.queuedSupplements.has(key)) {
        s.queuedSupplements.add(key); s.queue.push({ ...item, supplemental: true }); render();
      }
    }
    function retryQuestion() {
      const item = s.queue[s.index]; if (!item || s.busy) return;
      item.supplemental = true; resetQuestion(); render();
    }
    function nextQuestion() {
      if (s.busy) return;
      s.index++; resetQuestion(); render();
    }
` + text.slice(ne);
  text = once(text, 'async function saveAttempt(correct, grade = correct ? 3 : 1)', 'async function saveAttempt(correct, grade = correct ? 3 : 1, explicitForget = false)');
  text = once(text, "      const autoNext = activeMode() === 'recognition' && s.revealed;", `      const autoNext = false;
      const qitem = s.queue[s.index];
      const supplemental = s.questionSupplemental;`);
  text = once(text, '      const qitem = s.queue[s.index]; await host.record({', '      await host.record({');
  text = once(text, 'questionToken: s.questionToken });', "questionToken: s.questionToken, scheduler: 'cycle-v2', supplemental, explicitForget });");
  text = once(text, '      await host.record({', '      const pending = s.pendingAttempt || {');
  text = once(text, "questionToken: s.questionToken, scheduler: 'cycle-v2', supplemental, explicitForget });", "questionToken: s.questionToken, scheduler: 'cycle-v2', supplemental, explicitForget, at: new Date().toISOString() };\n      s.pendingAttempt = pending;\n      await host.record(pending);\n      s.pendingAttempt = null; s.typed = pending.typed;");
  text = once(text, 's.feedback = { correct };', 's.feedback = { correct: pending.correct, supplemental: pending.supplemental };');
  text = text.replaceAll("() => { resetQuestion(); render(); }", 'retryQuestion');
  const la = text.indexOf("      button(actions, '开始复习'"), lb = text.indexOf('      const mistakes =', la);
  if (la < 0 || lb < 0) throw new Error('Missing learning controls');
  text = text.slice(0, la) + `      const direction = selectField(actions, '学习方向', s.direction || 'combined', [['combined', '认词＋默写'], ['recognition', '英文认词'], ['spelling', '中文默写']], value => { s.direction = value; });
      direction.setAttribute('aria-label', '学习方向');
      button(actions, '学习新词（5词/组）', () => start(s.direction || 'combined', null, 'new'), 'ww-primary');
      button(actions, '到期复习', () => start(s.direction || 'combined', null, 'due'));
` + text.slice(lb);
  text = once(text, "['本轮认词', summary.dueRecognition], ['本轮默写', summary.dueSpelling]", "['到期认词', host.getState().entries.filter(e => e.progress.recognition && Date.parse(e.progress.recognition.dueAt) <= Date.now()).length], ['到期默写', host.getState().entries.filter(e => e.progress.spelling && Date.parse(e.progress.spelling.dueAt) <= Date.now()).length]");
  text = once(text, "el('h2', s.queue.length ? '本轮完成' : '没有到期词条', '', panel);", "el('h2', s.queue.length ? '本轮完成' : s.scope === 'new' ? '这个方向没有未学词条' : '没有到期词条', '', panel);\n        button(panel, '继续学习新词', () => start(s.direction || 'combined', null, 'new'), 'ww-primary');");
  text = once(text, "start(s.mode === 'mistakes' ? 'mistakes' : s.mode)", "start(s.mode === 'mistakes' ? 'mistakes' : s.mode, null, s.scope)");
  text = once(text, "      const hints = s.feedback", "      if (s.questionSupplemental) el('p', '巩固练习 · 不改变长期排期', 'ww-note', panel);\n      const hints = s.feedback");
  text = once(text, "value => { s.typed = value; }, { maxLength: 200", "value => { if (!s.pendingAttempt) { s.typed = value; s.pendingMismatch = false; } }, { maxLength: 200");
  text = once(text, "input.autocomplete = 'off';", "input.disabled = s.busy || Boolean(s.pendingAttempt);\n          input.autocomplete = 'off';");
  text = once(text, "const submit = el('button', s.busy ? '正在保存…' : '提交答案'", "const submit = el('button', s.busy ? '正在保存…' : s.pendingAttempt ? '重试保存' : '提交答案'");
  text = once(text, 'const result = Core.judge(entry, s.typed, host.getState().settings.ignoreCase);', 'if (s.pendingAttempt) { await saveAttempt(s.pendingAttempt.correct, s.pendingAttempt.grade, s.pendingAttempt.explicitForget); return; }\n            const result = Core.judge(entry, s.typed, host.getState().settings.ignoreCase);');
  text = once(text, 'await saveAttempt(result.correct);', `if (!result.correct) { s.pendingMismatch = true; render(); return; }
            await saveAttempt(true);`);
  text = once(text, 'if (!s.busy) focus(input);', `if (s.pendingMismatch) {
            el('p', '暂未匹配，尚未计分。可修改输入，或确认这次没想起来。', 'ww-mismatch ww-note', panel);
            button(panel, '确认没想起来', async () => {
              const judgment = Core.judge(activeEntry(), s.typed, host.getState().settings.ignoreCase);
              await saveAttempt(judgment.correct, judgment.correct ? 3 : 1, !judgment.correct);
            });
          }
          button(panel, '没想起来', () => saveAttempt(false, 1, true), 'ww-ghost');
          if (!s.busy) focus(input);`);
  text = once(text, 'const planned = Core.schedule(entry.progress[curMode], grade);', 'const planned = Core.scheduleCycle(entry.progress[curMode], grade);');
  const recognition = text.indexOf("if (curMode === 'recognition' && !s.feedback) {"), reveal = text.indexOf('if (!s.revealed) {', recognition);
  if (recognition < 0 || reveal < 0 || reveal > text.indexOf('if (s.feedback) {', recognition)) throw new Error('Missing recognition grade block');
  text = text.slice(0, reveal) + `if (s.pendingAttempt) {
            el('p', '本次保存待确认，请重试原作答。评分与排期意图已保留。', 'ww-note', panel);
            button(panel, '重试保存', () => saveAttempt(s.pendingAttempt.correct, s.pendingAttempt.grade, s.pendingAttempt.explicitForget), 'ww-primary');
          } else ` + text.slice(reveal);
  text = once(text, "const duration = grade === 1 ? '立即重刷' : kept ? '保留排期' : planned.intervalDays + ' 天';", "const duration = s.questionSupplemental ? '不改排期' : kept ? '保留排期' : planned.intervalDays + ' 天';");
  text = once(text, "else if (!s.feedback.correct && curMode === 'spelling') button(result, '这也算对'", "else if (!s.feedback.correct && curMode === 'spelling' && s.typed.trim()) button(result, '这也是正确答案（加入别名）'");
  text = once(text, "        const controls = el('div', null, 'ww-actions ww-review-controls', panel);\n        const next =", `        if (s.feedback.supplemental) el('p', '本次仅作巩固，长期排期未改变。', 'ww-result-note', result);
        const controls = el('div', null, 'ww-actions ww-review-controls', panel);
        if (!s.feedback.correct && !s.queue[s.index].supplemental && !s.queuedSupplements.has(s.queue[s.index].id + ':' + curMode))
          button(controls, '本轮稍后再练一次', addSupplement, 'ww-ghost');
        const next =`);
  text = once(text, "about(panel, ['每轮按“到期词 → 旧导入词 → 当日新录词”分层后各自打乱，达到每轮上限就结束，其余留到下一轮。',\n        '错词会放回本轮队尾，也可随时退出重刷。',", "about(panel, ['新词每组最多5个词条；认词和默写独立排期。到期复习单独分组，不挡住新词。',\n        '错词可选在本轮追加一次巩固；重试和提前练习不改变长期排期。',");
  return text;
}
module.exports = { once, core, sync, host, ui };
