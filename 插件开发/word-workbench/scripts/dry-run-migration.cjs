'use strict';
const fs = require('fs'), path = require('path');
const Core = require('D:/Study/90-助手区/单词插件/src/core.js');
const vault = 'D:/Study';
const state = JSON.parse(fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/data.json'), 'utf8'));
const daily = path.join(vault, Core.DEFAULTS.dailyPath);
const log = path.join(vault, Core.DEFAULTS.legacyLogPath);
const docs = fs.readdirSync(daily).filter(n => n.endsWith('.md'))
  .map(n => ({ path: Core.DEFAULTS.dailyPath + '/' + n, text: fs.readFileSync(path.join(daily, n), 'utf8') }));
const logs = fs.readdirSync(log).filter(n => n.endsWith('.jsonl'))
  .map(n => ({ path: Core.DEFAULTS.legacyLogPath + '/' + n, text: fs.readFileSync(path.join(log, n), 'utf8') }));
const prepared = Core.prepareImport(docs, logs);
const next = Core.mergeImport(state, prepared);
const withRec = next.entries.filter(e => e.progress.recognition).length;
const withSpell = next.entries.filter(e => e.progress.spelling).length;
const now = new Date();
console.log('迁移后 - 有认词进度:', withRec, '/', next.entries.length);
console.log('迁移后 - 有默写进度:', withSpell);
console.log('词条数:', next.entries.length, '| 事件:', next.events.length, '| 历史:', next.legacyEvents.length);
console.log('今日待认词:', Core.queueFor(next, 'recognition', now).length);
console.log('今日待默写:', Core.queueFor(next, 'spelling', now).length);
const before = state.entries.filter(e => e.progress.recognition).map(e => e.id);
const changed = before.filter(id => {
  const a = state.entries.find(x => x.id === id).progress.recognition;
  const b = next.entries.find(x => x.id === id).progress.recognition;
  return JSON.stringify(a) !== JSON.stringify(b);
});
console.log('已有认词进度被改动的:', changed.length);
