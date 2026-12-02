'use strict';
// Apply only to the final 0.7.2 UI factory, after all cards/online-local patches.
function once(text, before, after, label) {
  const index = text.indexOf(before);
  if (index < 0 || text.indexOf(before, index + before.length) >= 0) throw Error('due-session marker mismatch: ' + label);
  return text.slice(0, index) + after + text.slice(index + before.length);
}
function ui(text) {
  if (text.includes('ww-due-session-v1')) throw Error('due-session patch already applied');
  text = once(text, "  const GroupSession = require('./group-session.js');", "  const GroupSession = require('./group-session.js');\n  const DueSession = require('./due-session.js'); // ww-due-session-v1", 'dependency');
  text = once(text, "      s.mode = mode;\n      s.scope = scope;", "      if (scope === 'due-all') mode = 'combined';\n      s.mode = mode;\n      s.scope = scope;", 'fixed directions');
  text = once(text, ": onlyId ? [{ id: onlyId, mode }] : MixedQueue.queue(host.getState(), mode, scope, new Date(), Math.random, s.groupSize || 5);", ": scope === 'due-all' ? DueSession.queue(host.getState(), new Date())\n        : onlyId ? [{ id: onlyId, mode }] : MixedQueue.queue(host.getState(), mode, scope, new Date(), Math.random, s.groupSize || 5);", 'full snapshot');
  const start = "      button(hero, '开始今日背词', () => start(s.direction || 'combined', null, 'mixed'), 'ww-primary ww-hero-start');";
  text = once(text, start, "      button(hero, '复习今日全部到期', () => start('combined', null, 'due-all'), 'ww-primary ww-hero-start ww-due-all-start');\n      el('p', '连续复习启动时已到期的认词＋默写，不含新方向、不提前未来排期；可随时退出，已保存作答保留。', 'ww-note ww-due-all-note', hero);\n" + start.replace("'ww-primary ww-hero-start'", "'ww-hero-start'"), 'home entry');
  text = once(text, "'题 · 本组' + (s.group?.words.size || 0) + '词'", "'题 · ' + (s.scope === 'due-all' ? '本轮到期' : '本组') + (s.group?.words.size || 0) + '词'", 'progress');
  text = once(text, "el('h2', complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', 'ww-group-title', panel);", "el('h2', s.scope === 'due-all' ? (complete ? '本轮到期复习完成' : summary.plannedWords ? '本轮到期复习已结束' : '当前没有到期方向') : complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', 'ww-group-title', panel);\n        if (s.scope === 'due-all') el('p', '仅统计启动时的到期队列及本轮补练；不代表新词全部完成或已经掌握。', 'ww-note', panel);", 'finish title');
  text = once(text, "else el('p', '这个方向暂时没有新学或到期词，不提前打乱未来学习日的排期。', 'ww-note', panel);", "else el('p', s.scope === 'due-all' ? '启动时没有到期方向；新词和未来学习日排期保持不变。' : '这个方向暂时没有新学或到期词，不提前打乱未来学习日的排期。', 'ww-note', panel);", 'empty');
  text = once(text, "        button(actions, '继续下一组', () => start(s.mode === 'mistakes' ? (s.direction || 'combined') : s.mode, null, s.mode === 'mistakes' ? 'mixed' : s.scope), 'ww-primary');", "        if (s.scope !== 'due-all') button(actions, '继续下一组', () => start(s.mode === 'mistakes' ? (s.direction || 'combined') : s.mode, null, s.mode === 'mistakes' ? 'mixed' : s.scope), 'ww-primary');", 'no automatic new snapshot');
  text = once(text, "complete ? '这一小组，认真走完了。' : '已保存的作答都留下了，准备好再继续。'", "complete ? (s.scope === 'due-all' ? '本轮启动时的到期方向，已逐题保存。' : '这一小组，认真走完了。') : '已保存的作答都留下了，准备好再继续。'", 'summary lead');
  text = once(text, "'个词' + (complete ? '，完成这一组' : '，已完成')", "'个词' + (complete ? (s.scope === 'due-all' ? '，完成本轮到期方向' : '，完成这一组') : '，已完成')", 'summary count');
  text = once(text, "'可以继续下一组，也可以先休息一下。'", "(s.scope === 'due-all' ? '本轮到期复习结束，可以先休息一下。' : '可以继续下一组，也可以先休息一下。')", 'summary encouragement');
  return text;
}
module.exports = { ui };
