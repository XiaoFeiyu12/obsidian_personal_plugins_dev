'use strict';
// 只读：把真实 data.json 读进内存，用候选包的模块跑校验、看板、顽固词、图谱；不写任何文件到插件目录。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), dataPath = path.resolve(root, '../../.obsidian/plugins/word-workbench/data.json');
const before = crypto.createHash('sha256').update(fs.readFileSync(dataPath)).digest('hex');
const state = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const box = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'output/cards/word-workbench/main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host'); } });
const cache = new Map();
function load(id) { if (cache.has(id)) return cache.get(id).exports; const m = { exports: {} }; cache.set(id, m); box.exports[id](m, m.exports, load); return m.exports; }
const Core = load('./core.js'), Insights = load('./insights.js'), Lexigraph = load('./lexigraph.js'), Collect = load('./collect.js');
const result = {};
Core.validateState(state); result.validate = 'ok';
let t = Date.now(); const board = Insights.dashboard(state); result.dashboardMs = Date.now() - t;
result.board = { entries: board.entries, due: board.due, dueTotal: board.dueTotal, newLimit: board.newLimit, activeDays: board.activeDays, todayAttempts: board.todayAttempts, upcoming: board.upcoming.map(r => r.count) };
t = Date.now(); const leech = Insights.leeches(state, { threshold: 3 }); result.leechMs = Date.now() - t;
result.leeches = { total: leech.total, top: leech.rows.slice(0, 8).map(r => r.word + ':' + r.lapses) };
t = Date.now(); const graph = Lexigraph.graph(state, { limit: 180 }); result.graphMs = Date.now() - t;
result.graph = graph.stats;
// 补全一个词的额外字段后，结果仍须通过校验（只在内存里）。
const id = state.entries[0].id;
const next = Collect.setExtras(state, id, { tags: ['CET6'], examples: [{ english: 'An example.', chinese: '例句。' }], phonetics: {} });
Core.validateState(next); result.extrasStillValid = true;
result.dataUnchanged = before === crypto.createHash('sha256').update(fs.readFileSync(dataPath)).digest('hex');
console.log(JSON.stringify(result, null, 2));
