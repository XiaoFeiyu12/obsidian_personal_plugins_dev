'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Core = require('../src/core.js');
const dataPath = 'D:/Study/.obsidian/plugins/word-workbench/data.json';
const state = Core.validateState(JSON.parse(fs.readFileSync(dataPath, 'utf8')));
const legacy = entry => entry.sources.length > 0 || entry.encounters.length > 0 || entry.legacyProduction.length > 0;
for (const mode of ['recognition', 'spelling']) {
  const queue = Core.queueFor(state, mode);
  const due = state.entries.filter(e => e.progress[mode] && new Date(e.progress[mode].dueAt).getTime() <= Date.now()).length;
  const fresh = state.entries.filter(e => !e.progress[mode]);
  const oldFresh = fresh.filter(legacy).length, newFresh = fresh.filter(e => !legacy(e)).length;
  const quota = Core.newWordQuota(state, mode);
  console.log(mode + ': 队列 ' + queue.length + '（到期 ' + due + '，旧词未开始 ' + oldFresh + '，新录未开始 ' + newFresh + '；新录限额 ' + quota.limit + '）');
}
console.log('每日新录词上限: ' + state.settings.dailyNewLimit);
void path;
