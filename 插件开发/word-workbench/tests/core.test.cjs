'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Core = require('../src/core.js');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
const word = (text = 'automation', meaning = '自动化') => Core.addWord(Core.freshState(), text, { pos: 'n.', meaning }).entries[0];
test('typed judgement: trim/case/Unicode width/whitespace, but strict spelling and punctuation', () => {
  const entry = word('reach out');
  for (const value of ['reach out', ' Reach  OUT ', 'ＲＥＡＣＨ　ＯＵＴ']) assert.equal(Core.judge(entry, value).correct, true);
  for (const value of ['reachout', 'reach-out', 'reach out.', 'out reach', 'reach ot']) assert.equal(Core.judge(entry, value).correct, false);
  assert.equal(Core.judge(entry, '\t \n').status, 'empty');
  assert.equal(Core.judge(word(), 'Automation', false).correct, false);
});
test('aliases are explicit, same-word senses do not create duplicated entries', () => {
  let state = Core.addWord(Core.freshState(), 'crack', { pos: 'n.', meaning: '裂缝' });
  state = Core.addWord(state, ' Crack ', { pos: 'v.', meaning: '使碎裂' });
  state = Core.addWord(state, 'crack', { pos: 'v.', meaning: '使碎裂' });
  assert.equal(state.entries.length, 1); assert.equal(state.entries[0].senses.length, 2);
  state = Core.setAliases(state, 'crack', ['fissure']);
  assert(Core.judge(state.entries[0], 'fissure').correct); assert(!Core.judge(state.entries[0], 'split').correct);
  assert.throws(() => Core.setAliases(state, 'crack', ['中文']));
});
test('spelling clue masks English embedded in Chinese definitions', () => {
  const entry = word('conductive', '导电的（不是 conducive to）');
  const clue = Core.clue(entry); assert(!clue.includes('conductive')); assert(!clue.includes('conducive')); assert(clue.includes('导电'));
});
test('paths are Vault-relative across platforms; reject protocols, absolute paths and traversal', () => {
  assert.equal(Core.vaultPath('词汇\\每日单词'), '词汇/每日单词');
  for (const value of ['D:/Study', '/etc/passwd', '../data', 'data/../x', 'https://example.com', '\\server\\share', 'a//b']) assert.throws(() => Core.vaultPath(value));
});
test('optional PDF source is a relative link, not a copied original or guessed page', () => {
  const source = '[[课程/真题.pdf#page=3&selection=1,2,3,4|原文]]';
  const state = Core.addWord(Core.freshState(), 'cue', { pos: 'n.', meaning: '线索' }, '', [], source);
  assert.equal(state.entries[0].sources[0].path, '课程/真题.pdf');
  assert.deepEqual(state.entries[0].sources[0].originalLinks, [source]);
  assert.throws(() => Core.parseSource('[[D:/课程/真题.pdf]]'));
  assert.throws(() => Core.parseSource('[[课程/]]'));
  assert.throws(() => Core.parseSource('[[课程/真题.pdf#page=0]]'));
});
test('old blank-separated cards and production markers: recover recognition, ignore reverse copies', () => {
  const raw = '<small data-vocab-key="hinder" data-vocab-count="3" data-vocab-since="2026-10-17" data-vocab-history="complete">次数</small>\n\n**hinder**\n\n?\n\n*v. 阻碍*\n<!--SR:!2026-11-01,7,250-->\n\n**默写：阻碍**<span data-vocab-production="hinder"></span>\n?\n**hinder**\n*v. 阻碍*\n';
  const result = Core.prepareImport([{ path: '词汇/2026-10-17.md', text: raw }]);
  assert.equal(result.entries.length, 1); assert.equal(result.report.ignoredProduction, 1); assert.equal(result.report.archivedSchedules, 1);
  assert.equal(result.entries[0].encounters[0].count, 3);
});
test('SR schedules become progress on import; existing progress is never overwritten', () => {
  const raw = '<small class="vocab-date">收录：2026-10-17</small>\n\n**hinder**\n?\n*v. 阻碍*\n<!--SR:!2026-11-01,7,250-->\n';
  const prepared = Core.prepareImport([{ path: '词汇/2026-10-17.md', text: raw }]);
  const first = Core.mergeImport(Core.freshState(), prepared);
  const entry = first.entries[0];
  assert.equal(entry.progress.recognition.intervalDays, 7, '间隔应取旧 SR 注释');
  assert.equal(entry.progress.recognition.dueAt, new Date(2026, 10, 1).toISOString());
  assert.equal(entry.progress.spelling, null, '没有默写排期时保持 null');
  // A later real review must win over the archived schedule on re-import.
  const reviewed = Core.review(first, { id: entry.id, mode: 'recognition', correct: true, eventId: 'own-1', at: '2026-10-22T12:00:00Z' });
  const again = Core.mergeImport(reviewed, prepared);
  assert.equal(again.entries[0].progress.recognition.dueAt, reviewed.entries[0].progress.recognition.dueAt, '重新导入不得覆盖真实作答');
  assert.equal(again.entries[0].progress.recognition.reviews, 1);
});
test('applyLegacySchedules is idempotent and backfills legacy counts', () => {
  const raw = '<small class="vocab-date">收录：2026-10-17</small>\n\n**hinder**\n?\n*v. 阻碍*\n<!--SR:!2026-11-01,7,250-->\n';
  const prepared = Core.prepareImport([{ path: '词汇/2026-10-17.md', text: raw }],
    [{ path: 'logs.jsonl', text: '{"id":"e1","word":"hinder","day":"2026-10-18","grade":"good","mode":"review","direction":"recognition"}\n' }]);
  const state = Core.mergeImport(Core.freshState(), prepared);
  const progress = Core.clone(state.entries[0].progress.recognition);
  const applied = Core.applyLegacySchedules(state);
  assert.equal(applied, 0, '已迁移过的条目不应重复补');
  assert.deepEqual(state.entries[0].progress.recognition, progress);
  assert.equal(state.entries[0].progress.recognition.correct, 1, '历史正确次数应带入');
});
test('archived real-card fixtures: every sense/schedule/event retained and re-import idempotent', () => {
  const { docs, logs } = require('../scripts/legacy-fixtures.cjs')();
  assert.equal(docs.length, 4); assert.equal(logs.length, 5);
  const prepared = Core.prepareImport(docs, logs), first = Core.mergeImport(Core.freshState(), prepared), second = Core.mergeImport(first, prepared);
  assert.equal(prepared.report.uniqueWords, 164); assert.equal(prepared.report.senses, 165);
  assert.equal(prepared.report.archivedSchedules, 147); assert.equal(prepared.report.legacyRatings, 216);
  assert.equal(prepared.report.warnings.length, 0); assert.equal(first.entries.length, new Set(first.entries.map(e => e.id)).size);
  assert.deepEqual(second.entries, first.entries); assert.deepEqual(second.legacyEvents, first.legacyEvents);
  assert.equal(first.entries.find(e => e.word === 'crack').senses.length, 2);
  // SR schedules applied: entries with archived schedules get non-null progress; new words (Oct-21, no SR yet) stay null.
  const withRec = first.entries.filter(e => e.sources.flatMap(s => s.schedules || []).length > 0);
  assert(withRec.every(e => e.progress.recognition !== null), '有排期的词应迁移认词进度');
  assert(withRec.every(e => e.progress.recognition.intervalDays >= 0), '间隔天数应为非负整数');
  const withSpell = first.entries.filter(e => (e.legacyProduction || []).flatMap(s => s.schedules || []).length > 0);
  assert(withSpell.every(e => e.progress.spelling !== null), '有旧反向卡排期的词应迁移默写进度');
  // Re-import does not overwrite progress that already exists.
  assert.deepEqual(second.entries.map(e => e.progress), first.entries.map(e => e.progress));
  // Words from Oct-21 with no SR schedule remain null (brand new, never reviewed).
  const noSched = first.entries.filter(e => e.sources.flatMap(s => s.schedules || []).length === 0 && (e.legacyProduction || []).flatMap(s => s.schedules || []).length === 0);
  assert(noSched.every(e => e.progress.recognition === null && e.progress.spelling === null), '从未复习的新词进度应为 null');
  assert.equal(prepared.report.recognitionCards, prepared.report.senses);
  assert.equal(prepared.report.archivedSchedules, docs.reduce((n, doc) => n + (doc.text.match(/<!--SR:[\s\S]*?-->/g) || []).length, 0));
  assert.equal(prepared.report.archivedProductionSchedules, docs.reduce((n, doc) => {
    const section = doc.text.split('## 中文→英文（默写）')[1] || ''; return n + (section.match(/<!--SR:[\s\S]*?-->/g) || []).length;
  }, 0));
});
test('malformed legacy events surface a warning rather than manufacture history', () => {
  const prepared = Core.prepareImport([], [{ path: 'logs.jsonl', text: '{invalid}\n' }]);
  assert.equal(prepared.legacyEvents.length, 0); assert.equal(prepared.report.warnings.length, 1);
});
test('conflicting source counters remain separate and re-import does not sum or discard them', () => {
  const entry = word('cue', '线索');
  entry.encounters = [{ path: 'words/2026-10-17.md', count: 2, history: 'complete' }, { path: 'words/2026-10-17.md', count: 5, history: 'unknown' }];
  const prepared = { entries: [entry], legacyEvents: [], report: { warnings: [] } };
  const first = Core.mergeImport(Core.freshState(), prepared), second = Core.mergeImport(first, prepared);
  assert.deepEqual(second.entries[0].encounters, first.entries[0].encounters);
  assert.deepEqual(second.entries[0].encounters.map(row => row.count), [2, 5]);
});
test('review first result only, per-direction due date, same-word daily count not doubled', () => {
  let state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  const event = { id: 'automation', mode: 'spelling', correct: true, typed: 'AUTOMATION', eventId: 'test-1', at: '2026-10-22T12:00:00Z' };
  state = Core.review(state, event); const once = Core.clone(state); state = Core.review(state, event); assert.deepEqual(state, once);
  assert.equal(state.entries[0].progress.recognition, null); assert.equal(state.entries[0].progress.spelling.intervalDays, 1);
  state = Core.review(state, { ...event, mode: 'recognition', eventId: 'test-2' });
  const stats = Core.todayStats(state, new Date(event.at)); assert.equal(stats.attempts, 2); assert.equal(stats.reviewed, 1);
  assert.equal(Core.queueFor(state, 'spelling', new Date(event.at)).length, 0);
  assert.throws(() => Core.review(state, { ...event, typed: 'wrong', eventId: 'test-3' }));
  assert.throws(() => Core.review(state, { ...event, typed: '   ', eventId: 'test-4' }));
  assert.throws(() => Core.review(state, { ...event, mode: 'unknown', eventId: 'test-5' }));
});
test('learner can accept their own spelling; latest attempt is regraded and keeps the old interval', () => {
  const id = Core.idOf('adherence to sth');
  let state = Core.addWord(Core.freshState(), 'adherence to sth', { pos: '名词短语', meaning: '对某事的坚持；遵守' });
  state.entries[0].progress.spelling = { dueAt: '2026-10-20T00:00:00.000Z', intervalDays: 4, reviews: 3, correct: 3, lapses: 0 };
  state = Core.review(state, { id, mode: 'spelling', correct: false, typed: 'adherence to do', eventId: 'w1', at: '2026-10-22T12:00:00Z' });
  assert.equal(state.entries[0].progress.spelling.intervalDays, 0); assert.equal(state.entries[0].progress.spelling.lapses, 1);
  state = Core.acceptTypedAsCorrect(state, { id, mode: 'spelling', typed: 'adherence to do', eventId: 'w1', at: '2026-10-22T12:05:00Z' });
  assert(Core.judge(state.entries[0], 'adherence to do').correct);
  assert.equal(state.entries[0].progress.spelling.intervalDays, 10);
  assert.equal(state.entries[0].progress.spelling.dueAt, '2026-11-01T12:00:00.000Z');
  assert.equal(state.entries[0].progress.spelling.correct, 4); assert.equal(state.entries[0].progress.spelling.lapses, 0);
  assert.equal(state.events[0].correct, true);
  const settled = Core.clone(state);
  assert.deepEqual(Core.acceptTypedAsCorrect(state, { id, mode: 'spelling', typed: 'adherence to do', eventId: 'w1', at: '2026-10-22T12:06:00Z' }), settled);
  state = Core.review(state, { id, mode: 'spelling', correct: false, typed: 'adherence to sthh', eventId: 'w2', at: '2026-10-30T13:00:00Z' });
  assert.throws(() => Core.acceptTypedAsCorrect(state, { id, mode: 'spelling', typed: 'adherence to sthh', eventId: 'w1' }));
  assert.throws(() => Core.acceptTypedAsCorrect(state, { id, mode: 'spelling', typed: '中文答案', eventId: 'w2' }));
});
test('today stats count only words first seen that day, not the whole library', () => {
  let state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  state = Core.addWord(state, 'segment', { pos: 'n.', meaning: '片段' });
  const today = Core.localDay(new Date());
  assert(state.entries.every(entry => entry.firstSeen === today));
  state.entries[1].firstSeen = '2000-01-01';
  const stats = Core.todayStats(state, new Date());
  assert.equal(stats.words, 2); assert.equal(stats.added, 1);
  assert.equal(Core.todayStats(Core.freshState(), new Date()).added, 0);
});
test('imported old words all enter the queue; only newly typed words obey the daily cap', () => {
  let state = Core.freshState();
  for (let i = 0; i < 5; i += 1) state = Core.addWord(state, 'word' + i, { pos: 'n.', meaning: '词' + i });
  state.entries.slice(0, 3).forEach(entry => {
    entry.sources = [{ path: '每日单词/2026-10-01.md', originalLinks: ['[[每日单词/2026-10-01.md]]'] }];
    entry.encounters = [{ label: '完整', count: 2 }];
  });
  state.settings.dailyNewLimit = 2;
  assert.deepEqual(Core.queueFor(state, 'spelling', new Date()), ['word0', 'word1', 'word2', 'word3', 'word4']);
  const quota = Core.newWordQuota(state, 'spelling');
  assert.equal(quota.remainingFresh, 2); assert.equal(quota.today, 2);
  state.entries[3].progress.spelling = { dueAt: '2099-01-01T00:00:00.000Z', intervalDays: 1, reviews: 1, correct: 1, lapses: 0 };
  assert.equal(Core.queueFor(state, 'spelling', new Date()).length, 4);
  assert.equal(Core.newWordQuota(state, 'spelling').remainingFresh, 1);
});
test('spelling hint reveals only the first letter and the letter count', () => {
  assert.deepEqual(Core.letterHint('diminish'), { masked: 'd_______', letters: 8 });
  assert.deepEqual(Core.letterHint('reach out'), { masked: 'r____ o__', letters: 8 });
  assert.deepEqual(Core.letterHint("won't"), { masked: "w__'_", letters: 4 });
});
test('review queues are shuffled each session but keep due words before new words', () => {
  let state = Core.freshState();
  for (const name of ['alpha', 'bravo', 'charlie', 'delta']) state = Core.addWord(state, name, { pos: 'n.', meaning: '词' + name.length });
  state.entries.forEach(entry => {
    entry.sources = [{ path: '每日单词/2026-10-01.md', originalLinks: ['[[每日单词/2026-10-01.md]]'] }];
    entry.encounters = [{ label: '完整', count: 1 }];
  });
  const schedule = dueAt => ({ dueAt, intervalDays: 3, reviews: 1, correct: 1, lapses: 0 });
  state.entries[0].progress.recognition = schedule('2026-10-20T00:00:00.000Z');
  state.entries[1].progress.recognition = schedule('2026-10-19T00:00:00.000Z');
  const now = new Date('2026-10-22T00:00:00Z');
  const queue = Core.shuffledQueue(state, 'recognition', now, () => 0);
  assert.deepEqual([...queue].sort(), Core.queueFor(state, 'recognition', now).slice().sort(), '打乱不得增删词条');
  assert.deepEqual(queue.slice(0, 2).sort(), ['alpha', 'bravo'], '到期词仍排在未开始的新词之前');
  assert.notDeepEqual(Core.shuffledQueue(state, 'recognition', now, () => 0.999), queue, '换随机源应换顺序，而不是恒定按字母表');
  // 混合模式：两方向的到期词混排在最前，且同一轮内不重复。
  const combined = Core.combinedQueue(state, now, () => 0);
  assert.equal(combined.length, Core.queueFor(state, 'recognition', now).length + Core.queueFor(state, 'spelling', now).length);
  assert(combined.slice(0, 2).every(item => item.mode === 'recognition'));
  assert.equal(new Set(combined.map(item => item.id + ':' + item.mode)).size, combined.length);
  // 误错重刷队列同样打乱，且仍是“每题一次”的去重集合。
  const after = Core.review(state, { id: 'charlie', mode: 'spelling', typed: 'chalie', correct: false, eventId: 'bad-1', at: '2026-10-22T01:00:00Z' });
  assert.equal(Core.shuffle(Core.mistakeQueue(after)).length, 1);
});
test('wrong spelling is immediately due without inventing mastery', () => {
  const original = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  const state = Core.review(original, { id: 'automation', mode: 'spelling', typed: 'automtion', correct: false, eventId: 'wrong', at: '2026-10-22T12:00:00Z' });
  assert.equal(state.entries[0].progress.spelling.dueAt, '2026-10-22T12:00:00.000Z'); assert.equal(original.events.length, 0);
});
test('actual offline dictionary, no remote calls or guesses; missing phonetic explicit', async () => {
  const dictionary = new Core.Dictionary(async relative => fs.readFileSync(path.join(vault, relative), 'utf8'));
  const result = await dictionary.lookup('automation'); assert(result.rows.length); assert(result.phonetic.includes('音标'));
  const supplement = await dictionary.phonetic('segment'); assert(supplement.includes('动词'));
  const missing = await dictionary.lookup('zzzznonexistent'); assert.equal(missing.rows.length, 0); assert(missing.phonetic.includes('暂缺'));
});
test('invalid existing data fails closed, not a silent reset', () => {
  const state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  assert.throws(() => Core.validateState({ schema: 99 }));
  state.entries.push(Core.clone(state.entries[0])); assert.throws(() => Core.validateState(state));
});

test('adapted SM-2 good intervals, hard/easy modifiers, failure reset and bounded ease', () => {
  let p = null;
  const intervals = [];
  let at = '2026-10-22T00:00:00.000Z';
  for (let i = 0; i < 4; i++) { p = Core.schedule(p, 3, at); intervals.push(p.intervalDays); at = p.dueAt; }
  assert.deepEqual(intervals, [1, 6, 15, 38]);
  const good = Core.schedule(p, 3, at), hard = Core.schedule(p, 2, at), easy = Core.schedule(p, 4, at);
  assert(hard.intervalDays < good.intervalDays && good.intervalDays < easy.intervalDays);
  assert(hard.ease < good.ease && good.ease < easy.ease);
  assert.equal(Core.schedule(null, 2, at).intervalDays, 1);
  assert.equal(Core.schedule(null, 4, at).intervalDays, 4);
  const wrong = Core.schedule(p, 1, at);
  assert.equal(wrong.dueAt, at); assert.equal(wrong.repetitions, 0);
  assert.equal(Core.schedule(wrong, 3, at).intervalDays, 1);
  for (let i = 0; i < 30; i++) p = Core.schedule(p, 1, at);
  assert.equal(p.ease, 1.3);
  assert.equal(Core.schedule({ intervalDays: 300, ease: 5, repetitions: 10, dueAt: at }, 4, at).intervalDays, 365);
  assert.throws(() => Core.schedule(null, 0, at)); assert.throws(() => Core.schedule(null, 3, 'invalid'));
});

test('extra correct practice before due does not compound intervals; directions remain independent', () => {
  let state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  const base = { id: 'automation', mode: 'recognition', correct: true, grade: 3, eventId: 'first', at: '2026-10-22T12:00:00Z' };
  state = Core.review(state, base); const due = state.entries[0].progress.recognition.dueAt;
  state = Core.review(state, { ...base, grade: 4, eventId: 'extra', at: '2026-10-22T12:01:00Z' });
  assert.equal(state.entries[0].progress.recognition.dueAt, due);
  assert.equal(state.entries[0].progress.recognition.repetitions, 1);
  assert.equal(state.entries[0].progress.recognition.reviews, 2);
  assert.equal(state.entries[0].progress.spelling, null);
  assert.throws(() => Core.review(state, { ...base, correct: false, grade: 3, eventId: 'bad' }));
});

test('mistake queue includes old delayed failures, deduplicates direction, clears after correction', () => {
  let state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  const base = { id: 'automation', mode: 'recognition', correct: false, eventId: 'wrong-a', at: '2026-10-22T12:00:00Z' };
  state = Core.review(state, base);
  state = Core.review(state, { ...base, eventId: 'wrong-b' });
  state.entries[0].progress.recognition.dueAt = '2099-01-01T00:00:00Z';
  assert.deepEqual(Core.mistakeQueue(state), [{ id: 'automation', mode: 'recognition' }]);
  state = Core.review(state, { ...base, mode: 'spelling', typed: 'wrong', eventId: 'wrong-sp' });
  assert.equal(Core.mistakeQueue(state).length, 2);
  state = Core.review(state, { ...base, correct: true, eventId: 'correct-rec' });
  assert.deepEqual(Core.mistakeQueue(state), [{ id: 'automation', mode: 'spelling' }]);
  assert.equal(Core.mistakeQueue(state, 'recognition').length, 0);
});

test('current schema is backward compatible and regrading restores ease/repetitions, no forged input', () => {
  let state = Core.addWord(Core.freshState(), 'automation', { pos: 'n.', meaning: '自动化' });
  const base = { id: 'automation', mode: 'spelling', correct: true, typed: 'automation', eventId: 'first', at: '2026-10-22T12:00:00Z' };
  state = Core.review(state, base);
  const old = Core.clone(state.entries[0].progress.spelling);
  state = Core.review(state, { ...base, correct: false, typed: 'automtion', eventId: 'wrong', at: old.dueAt });
  assert.throws(() => Core.acceptTypedAsCorrect(state, { id: 'automation', mode: 'spelling', typed: 'another', eventId: 'wrong' }), /实际输入/);
  state = Core.acceptTypedAsCorrect(state, { id: 'automation', mode: 'spelling', typed: 'automtion', eventId: 'wrong' });
  const restored = state.entries[0].progress.spelling;
  assert.equal(restored.ease, old.ease); assert.equal(restored.repetitions, 2);
  assert.equal(restored.intervalDays, 6); assert.equal(restored.lapses, 0);
  assert.equal(Core.mistakeQueue(state).length, 0);
  const legacy = Core.clone(state); delete legacy.entries[0].progress.spelling.ease; delete legacy.entries[0].progress.spelling.repetitions;
  assert.doesNotThrow(() => Core.validateState(legacy));
  legacy.entries[0].progress.spelling.ease = NaN; assert.throws(() => Core.validateState(legacy), /间隔复习参数/);
});
