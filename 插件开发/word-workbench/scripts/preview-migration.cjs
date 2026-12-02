'use strict';
const fs = require('fs');
const Core = require('D:/Study/90-助手区/单词插件/src/core.js');
const state = JSON.parse(fs.readFileSync('D:/Study/.obsidian/plugins/word-workbench/data.json', 'utf8'));
const next = Core.clone(state);
const applied = Core.applyLegacySchedules(next);
const now = new Date();
const due = mode => Core.queueFor(next, mode, now).map(id => next.entries.find(e => e.id === id));
const withProgress = (list, mode) => list.filter(e => e.progress[mode]);
const fresh = (list, mode) => list.filter(e => !e.progress[mode]);

console.log('将补进度条数:', applied);
for (const mode of ['recognition', 'spelling']) {
  const list = due(mode);
  console.log(`\n[${mode}] 到期共 ${list.length}：有排期 ${withProgress(list, mode).length}，从未复习的新词 ${fresh(list, mode).length}`);
  for (const e of withProgress(list, mode).slice(0, 10)) {
    console.log(`  ${e.word}  到期 ${e.progress[mode].dueAt.slice(0, 10)}  间隔${e.progress[mode].intervalDays}天`);
  }
}
// 未来 1-3 天新增到期
console.log('\n未来新增到期：');
for (const offset of [1, 2, 3]) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 23, 59, 59);
  const rec = next.entries.filter(e => e.progress.recognition && new Date(e.progress.recognition.dueAt) <= day && new Date(e.progress.recognition.dueAt) > now).length;
  const sp = next.entries.filter(e => e.progress.spelling && new Date(e.progress.spelling.dueAt) <= day && new Date(e.progress.spelling.dueAt) > now).length;
  console.log(`  +${offset}天：认词 ${rec} · 默写 ${sp}`);
}
