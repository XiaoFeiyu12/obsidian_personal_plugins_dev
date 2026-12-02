'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const Enrich = require('../src/enrich.js');
const Insights = require('../src/insights.js');
const Lexigraph = require('../src/lexigraph.js');
const Collect = require('../src/collect.js');
const { createPlayer, safeWord, safeSentence } = require('../src/pronounce.js');
const Assistant = require('../scripts/vocabulary-assistant.cjs');
const Core = require('../src/core.js');

test('insights: missing POS phrases are a display category, never invented grammar or state changes', () => {
  const phrase = { word: 'take off', senses: [{ pos: '', meaning: '起飞' }] };
  const before = JSON.stringify(phrase);
  assert.equal(Insights.posOf(phrase), '词组');
  assert.equal(Insights.posOf({word:'word',senses:[{pos:''}]}), '');
  assert.equal(Insights.posOf({word:'take off',senses:[{pos:'phr.v.'}]}), 'phr.v.');
  assert.equal(JSON.stringify(phrase), before);
});

test('lexigraph: collected derivative outside the core limit is not labelled uncollected', () => {
  const entries = Array.from({length:10}, (_, i) => ({id:'a' + i,word:'a' + i,senses:[{meaning:'样例'}]}));
  entries[0].derivatives = [{pos:'n.',words:[{word:'zzz',tran:'远端词'}]}];
  entries.push({id:'zzz',word:'zzz',senses:[{meaning:'已收录释义'}]});
  const before = JSON.stringify(entries);
  const model = Lexigraph.graph({entries}, {limit:10, iterations:0});
  assert.equal(model.nodes.find(n => n.label === 'zzz').kind, 'derived');
  assert.equal(model.nodes.find(n => n.label === 'zzz').entryId, 'zzz');
  assert.match(model.note, /不是全词库/);
  assert.equal(JSON.stringify(entries), before);
});

// 取自真实接口结构的裁剪样本（不含用户数据）。
const SAMPLE = {
  ec: { word: { 'return-phrase': 'analogy', usphone: 'əˈnælədʒi', ukphone: 'əˈnælədʒi',
    trs: [{ pos: 'n.', tran: '类比，比拟；用类比方法，进行比照；同功' }],
    wfs: [{ wf: { name: '复数', value: 'analogies' } }] },
    exam_type: ['CET6', '考研', 'IELTS', 'TOEFL', 'GRE', 'GMAT', 'SAT'], source: { name: 'youdao' } },
  blng_sents_part: { 'sentence-pair': [
    { sentence: 'The analogy between music and fragrance has stuck.', 'sentence-translation': '音乐与香味的类比已经深入人心了。' },
    { sentence: 'That analogy really stinks.', 'sentence-translation': '这个类比真的很烂。' }] },
  rel_word: { rels: [{ rel: { pos: 'adj.', words: [{ word: 'analogous', tran: '类似的' }, { word: 'analog', tran: '模拟的' }] } }] },
  phrs: { phrs: [{ headword: 'by analogy', translation: '用类推的方法' }] },
  etyms: { etym: { etyms: { en: [{ value: 'From Latin analogia.' }] } } }
};
const SAMPLE_FIXED = Object.assign({}, SAMPLE, { etym: { etyms: { en: [{ value: 'From Latin analogia.' }] } } });

test('enrich: parses tags, phonetics, examples, derivatives and phrases', () => {
  const parsed = Enrich.parseWord(SAMPLE, 'analogy');
  assert.deepEqual(parsed.tags, ['CET6', '考研', 'IELTS', 'TOEFL', 'GRE', 'GMAT', 'SAT']);
  assert.equal(parsed.phonetics.uk, 'əˈnælədʒi');
  assert.equal(parsed.plural, 'analogies');
  assert.equal(parsed.examples.length, 2);
  assert.equal(parsed.examples[0].chinese, '音乐与香味的类比已经深入人心了。');
  assert.equal(parsed.derivatives[0].words[0].word, 'analogous');
  assert.equal(parsed.phrases[0].english, 'by analogy');
  assert.equal(parsed.senses[0].pos, 'n.');
});

test('enrich: Mismatched headword and missing senses are refused, not guessed', () => {
  assert.throws(() => Enrich.parseWord({ ec: { word: { 'return-phrase': 'other', trs: [{ pos: 'n.', tran: '别的' }] } } }, 'analogy'), /其他词条/);
  assert.throws(() => Enrich.parseWord({ ec: { word: { 'return-phrase': 'analogy', trs: [] } } }, 'analogy'), /中文释义/);
  assert.throws(() => Enrich.parseWord('not json', 'analogy'), /有效 JSON/);
});

test('enrich: strips tags and markup from every copied string', () => {
  const parsed = Enrich.parseWord({ ec: { word: { 'return-phrase': 'analogy',
    trs: [{ pos: 'n.', tran: '<b>类比</b>&amp;比照<script>alert(1)</script>' }] } } }, 'analogy');
  assert.equal(parsed.senses[0].meaning, '类比&比照');
});

test('enrich: rejects queries that are not words or short phrases', () => {
  for (const bad of ['', '   ', 'a\nb', 'http://x.com', 'one two three four five six seven eight nine']) {
    assert.throws(() => Enrich.normalizeQuery(bad), /英文单词或短语/);
  }
  assert.equal(Enrich.normalizeQuery('  Take   Off '), 'take off');
});

test('enrich: audio URL targets the requested accent only', () => {
  assert.match(Enrich.audioUrl('analogy', 'uk'), /dictvoice\?audio=analogy&type=1$/);
  assert.match(Enrich.audioUrl('analogy', 'us'), /dictvoice\?audio=analogy&type=2$/);
});

test('enrich: translation parser takes text only, never a sense', () => {
  assert.deepEqual(Enrich.parseTranslate({ fanyi: { tran: '这是译文。' } }).text, '这是译文。');
  assert.throws(() => Enrich.parseTranslate({}), /没有返回结果/);
});

function fixture() {
  const state = Core.freshState();
  let next = Core.addWord(state, 'analogy', { pos: 'n.', meaning: '类比' }, '', [], '');
  next = Core.addWord(next, 'signal', { pos: 'n.', meaning: '信号' }, '', [], '');
  return next;
}

test('collect: extras are additive and never overwrite an existing phonetic', () => {
  let state = fixture(), id = Core.idOf('analogy');
  state = Collect.setExtras(state, id, Enrich.parseWord(SAMPLE, 'analogy'), '2026-11-13T10:00:00.000Z');
  const entry = state.entries.find(row => row.id === id);
  assert.deepEqual(entry.tags.slice(0, 2), ['CET6', '考研']);
  assert.equal(entry.examples.length, 2);
  assert.equal(entry.phonetic, '音标：/əˈnælədʒi/');
  assert.equal(state.revision, 3, 'each operation bumps revision exactly once');
  // 已有音标不被覆盖
  let again = Core.clone(state);
  again.entries.find(row => row.id === id).phonetic = '音标：/ˈx/';
  const after = Collect.setExtras(again, id, Enrich.parseWord(SAMPLE, 'analogy'), '2026-11-13T11:00:00.000Z');
  assert.equal(after.entries.find(row => row.id === id).phonetic, '音标：/ˈx/');
});

test('collect: star toggles without touching progress', () => {
  let state = fixture(), id = Core.idOf('signal');
  const before = JSON.stringify(state.entries.find(row => row.id === id).progress);
  state = Collect.toggleStar(state, id, '2026-11-13T10:00:00.000Z');
  assert.equal(state.entries.find(row => row.id === id).starred, true);
  assert.equal(JSON.stringify(state.entries.find(row => row.id === id).progress), before);
  state = Collect.toggleStar(state, id, '2026-11-13T10:01:00.000Z');
  assert.equal(state.entries.find(row => row.id === id).starred, false);
});

test('collect: contexts dedupe by file and line and cap at twenty', () => {
  let state = fixture(), id = Core.idOf('analogy');
  const context = { path: 'note.md', line: 4, sentence: 'The analogy holds.' };
  state = Collect.addContext(state, id, context, '2026-11-13T10:00:00.000Z');
  const once = state.entries.find(row => row.id === id).contexts.length;
  state = Collect.addContext(state, id, context, '2026-11-13T10:01:00.000Z');
  assert.equal(state.entries.find(row => row.id === id).contexts.length, once);
  for (let i = 0; i < 30; i++) state = Collect.addContext(state, id, { path: 'note.md', line: 100 + i, sentence: 'sentence ' + i });
  assert.equal(state.entries.find(row => row.id === id).contexts.length, 20);
  assert.throws(() => Collect.addContext(state, id, { path: 'note.md', line: 1, sentence: '   ' }), /上下文句子为空/);
});

test('collect: collect merges repeated words and reports creation honestly', () => {
  let state = Core.freshState();
  const first = Collect.collect(state, { word: 'analogy', sense: { pos: 'n.', meaning: '类比' } });
  assert.equal(first.created, true);
  const second = Collect.collect(first.state, { word: 'analogy', sense: { pos: 'n.', meaning: '类似' },
    context: { path: 'a.md', line: 2, sentence: 'An analogy.' } });
  assert.equal(second.created, false);
  const entry = second.state.entries.find(row => row.id === Core.idOf('analogy'));
  assert.equal(entry.senses.length, 2, 'second sense is merged, not duplicated');
  assert.equal(entry.contexts.length, 1);
});

test('insights: leeches count only failed attempts and de-duplicate event ids', () => {
  let state = fixture(), id = Core.idOf('analogy');
  const mk = (n, grade, correct, mode = 'recognition') => ({ id: 'e' + n, entryId: id, mode, correct, grade,
    at: '2026-11-13T0' + (n % 9) + ':00:00.000Z', day: '2026-11-13', scheduler: 'cycle-day-v3', supplemental: false, explicitForget: !correct });
  state.events.push(mk(1, 1, false), mk(2, 2, false), mk(3, 3, true), mk(3, 3, true));
  let result = Insights.leeches(state, { threshold: 2 });
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].lapses, 2, 'duplicate id counted once, grade 2 counts as a lapse');
  result = Insights.leeches(state, { threshold: 5 });
  assert.equal(result.rows.length, 0, 'threshold is respected');
});

test('insights: dashboard separates due directions and never mutates state', () => {
  let state = fixture(), id = Core.idOf('analogy');
  state.entries.find(row => row.id === id).progress.recognition = { dueAt: '2026-11-01T04:00:00.000Z', intervalDays: 1,
    scheduler: 'cycle-day-v3', reviews: 1, correct: 1, lapses: 0 };
  const snapshot = JSON.stringify(state);
  const board = Insights.dashboard(state, { now: new Date('2026-11-13T10:00:00+08:00') });
  assert.equal(board.due.recognition, 1);
  assert.equal(board.due.spelling, 0);
  assert.equal(board.dueTotal, 1);
  assert.equal(board.entries, 2);
  assert.equal(JSON.stringify(state), snapshot, 'read-only');
  assert.equal(board.note.includes('学习日'), true);
});

test('insights: filterEntries covers status, pos and text without writes', () => {
  let state = fixture(), id = Core.idOf('analogy');
  state = Collect.toggleStar(state, id);
  assert.equal(Insights.filterEntries(state, { status: 'starred' }).length, 1);
  assert.equal(Insights.filterEntries(state, { status: 'new' }).length, 2);
  assert.equal(Insights.filterEntries(state, { query: '信号' }).length, 1);
  assert.equal(Insights.filterEntries(state, { pos: 'n.' }).length, 2);
  assert.equal(Insights.filterEntries(state, { pos: 'v.' }).length, 0);
});

test('lexigraph: graph is deterministic, deduplicates edges and marks kinds', () => {
  let state = fixture();
  state = Collect.setExtras(state, Core.idOf('analogy'), Enrich.parseWord(SAMPLE, 'analogy'));
  const a = Lexigraph.graph(state, { limit: 50 }), b = Lexigraph.graph(state, { limit: 50 });
  assert.deepEqual(a.nodes.map(n => n.id), b.nodes.map(n => n.id));
  assert.deepEqual(a.edges, b.edges);
  const keys = new Set(a.edges.map(edge => [edge.a, edge.b].sort().join('|')));
  assert.equal(keys.size, a.edges.length, 'no duplicate edges');
  assert.equal(a.nodes.filter(n => n.kind === 'core').length, 2);
  assert.ok(a.nodes.some(n => n.kind === 'phrase' && n.label === 'by analogy'));
  assert.ok(a.nodes.some(n => n.kind === 'tag' && n.label === 'CET6'));
  for (const node of a.nodes) { assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y)); assert.ok(Math.abs(node.x) < 2 && Math.abs(node.y) < 2); }
  assert.equal(Lexigraph.graph(Core.freshState()).empty, true);
});

test('pronounce: words use the online audio first, then system speech', async () => {
  const calls = [];
  const env = {
    Audio: class { constructor(url) { calls.push(url); this.onended = null; this.onerror = null; }
      play() { return Promise.reject(new Error('blocked')); } pause() {} },
    speechSynthesis: { speak: utter => { calls.push('speech:' + utter.lang); setTimeout(() => utter.onend(), 0); }, cancel() {} },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } }
  };
  const player = createPlayer(env);
  const result = await player.say('word', 'analogy', 'us');
  assert.equal(result.mode, 'speech');
  assert.match(calls[0], /type=2/);
  assert.ok(calls.includes('speech:en-US'));
});

test('pronounce: sentences never leave the accepted shape', () => {
  assert.equal(safeSentence('<b>x</b>  ' + 'a'.repeat(500)), '');
  assert.equal(safeSentence('  Two   spaces  '), 'Two spaces');
  assert.equal(safeWord('Take Off'), 'take off');
  assert.equal(safeWord('http://x'), '');
});

test('assistant: prompt carries only the question and numeric summary', () => {
  const prompt = Assistant.buildPrompt({ question: '今天怎么复习？', summary: { dueRecognition: 3, attempts: 12 } });
  assert.match(prompt, /今天怎么复习？/);
  assert.match(prompt, /"dueRecognition":3/);
  assert.throws(() => Assistant.buildPrompt({ question: 'x', summary: {}, extra: 1 }), /未知字段/);
  assert.throws(() => Assistant.buildPrompt({ question: '', summary: {} }), /4000/);
  assert.throws(() => Assistant.buildPrompt({ question: 'x', summary: { a: {} } }), /摘要字段无效/);
});

test('assistant: dry run never starts a process', async () => {
  const result = await Assistant.assist({ question: 'x', summary: {} }, { run: false });
  assert.equal(result.dryRun, true);
  assert.equal(typeof result.prompt, 'string');
});

test('assistant: parses wrapped CLI output and refuses errors', async () => {
  assert.equal(Assistant.parseAnswer(JSON.stringify({ result: '先复习到期词。' })), '先复习到期词。');
  assert.throws(() => Assistant.parseAnswer(JSON.stringify({ is_error: true, result: 'x' })), /错误/);
  assert.throws(() => Assistant.parseAnswer('plain text'), /有效 JSON/);
  assert.throws(() => Assistant.parseAnswer(JSON.stringify({ result: '   ' })), /为空/);
});

test('collect: batch extras write once, skip removed words, and cap batch size', () => {
  let state = fixture();
  const rows = [{ id: Core.idOf('analogy'), extras: Enrich.parseWord(SAMPLE, 'analogy') },
    { id: 'gone', extras: { tags: ['CET4'] } }, { id: Core.idOf('signal'), extras: { tags: ['CET4'], phonetics: {} } }];
  const next = Collect.setExtrasMany(state, rows, '2026-11-14T10:00:00.000Z');
  assert.equal(next.revision, state.revision + 1, 'one batch = one revision');
  assert.deepEqual(next.entries.find(row => row.id === Core.idOf('signal')).tags, ['CET4']);
  assert.throws(() => Collect.setExtrasMany(state, [{ id: 'gone', extras: {} }]), /都已不存在/);
  assert.throws(() => Collect.setExtrasMany(state, Array.from({ length: 51 }, () => rows[0])), /1–50/);
});

test('sync: additive fields round-trip through the journal as plain changes', () => {
  // src/core.js 只认 schema 1；在用版本的 schema 2 校验来自构建链，所以用候选包里的模块跑同步。
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const box = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../output/cards/word-workbench/main.js'), 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host'); } });
  // 在测试自己的 realm 里重建工厂：vm 里的对象原型不同，会被日志的“纯对象”检查拒绝。
  const local = Object.fromEntries(Object.entries(box.exports).map(([id, fn]) => [id, new Function('return ' + fn.toString())()]));
  const cache = new Map();
  const load = id => { if (cache.has(id)) return cache.get(id).exports; const m = { exports: {} }; cache.set(id, m); local[id](m, m.exports, load); return m.exports; };
  const Journal = load('./sync-core.js'), C = load('./core.js'), K = load('./collect.js');
  let base = C.addWord(C.addWord(C.freshState(), 'analogy', { pos: 'n.', meaning: '类比' }), 'signal', { pos: 'n.', meaning: '信号' }); base.schema = 2;
  const seed = Journal.makeSeed(base, 'seed-test');
  const after = K.toggleStar(K.setExtras(base, C.idOf('analogy'), Enrich.parseWord(SAMPLE, 'analogy')), C.idOf('signal'));
  const op = Journal.makeOperation(base, after, { id: 'op-1', root: 'seed-test', parents: ['seed-test'], at: '2026-11-14T10:00:00.000Z' });
  assert.equal(op.kind, 'change');
  const result = Journal.materialize(seed, [op]);
  assert.deepEqual(result.conflicts, []);
  const entry = result.state.entries.find(row => row.id === Core.idOf('analogy'));
  assert.equal(entry.tags[0], 'CET6');
  assert.equal(result.state.entries.find(row => row.id === Core.idOf('signal')).starred, true);
});
