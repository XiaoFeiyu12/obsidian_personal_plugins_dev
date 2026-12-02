/* 只做“新增可选字段”的状态操作：收藏、词典补全、原文上下文、划词收录。
   旧词条没有这些字段也照常读取；不迁移、不改写已有排期与作答记录。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.WordWorkbenchCollect = factory(globalThis.WordWorkbenchCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core) {
  'use strict';
  const LIMITS = Object.freeze({ tags: 12, examples: 12, derivatives: 8, derivativeWords: 12, phrases: 20, contexts: 20, contextText: 600, phonetic: 120 });
  const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  function entryOf(next, id) {
    const entry = next.entries.find(row => row.id === id);
    if (!entry) throw new Error('词条已不存在或已改名，请刷新后再试');
    return entry;
  }
  function cleanExtras(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('补全数据格式无效');
    const out = { tags: [], examples: [], derivatives: [], phrases: [], plural: '', etymology: '',
      phonetics: { uk: text(raw.phonetics && raw.phonetics.uk, LIMITS.phonetic), us: text(raw.phonetics && raw.phonetics.us, LIMITS.phonetic) } };
    for (const tag of Array.isArray(raw.tags) ? raw.tags : []) { const value = text(tag, 20); if (value && !out.tags.includes(value) && out.tags.length < LIMITS.tags) out.tags.push(value); }
    for (const row of Array.isArray(raw.examples) ? raw.examples : []) {
      if (out.examples.length >= LIMITS.examples) break;
      const english = text(row && row.english, 1600), chinese = text(row && row.chinese, 1600);
      if (english && chinese && /[A-Za-z]/.test(english)) out.examples.push({ english, chinese });
    }
    for (const group of Array.isArray(raw.derivatives) ? raw.derivatives : []) {
      if (out.derivatives.length >= LIMITS.derivatives) break;
      const pos = text(group && group.pos, 20);
      const words = (Array.isArray(group && group.words) ? group.words : []).slice(0, LIMITS.derivativeWords)
        .map(row => ({ word: text(row && row.word, 80), tran: text(row && row.tran, 300) }))
        .filter(row => row.word && /^[A-Za-z][A-Za-z' -]{0,79}$/.test(row.word));
      if (words.length) out.derivatives.push({ pos, words });
    }
    for (const row of Array.isArray(raw.phrases) ? raw.phrases : []) {
      if (out.phrases.length >= LIMITS.phrases) break;
      const english = text(row && row.english, 200), chinese = text(row && row.chinese, 400);
      if (english && chinese) out.phrases.push({ english, chinese });
    }
    out.plural = text(raw.plural, 160);
    out.etymology = text(raw.etymology, 600);
    return out;
  }
  /** 词典补全只追加字段；音标只在原词条没有音标时补齐，不覆盖用户已确认的音标。 */
  function setExtras(state, id, raw, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id), extras = cleanExtras(raw);
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('补全时间无效');
    entry.tags = extras.tags; entry.examples = extras.examples; entry.derivatives = extras.derivatives;
    entry.phrases = extras.phrases; entry.plural = extras.plural; entry.etymology = extras.etymology;
    entry.extrasAt = at; entry.extrasSource = 'youdao-web';
    const uk = extras.phonetics.uk, us = extras.phonetics.us;
    if (uk || us) {
      entry.phoneticUk = uk; entry.phoneticUs = us;
      // 原音标只含“音标：/…/”或缺失时才用英美音标补齐；本地词库的完整音标优先保留。
      if (!entry.phonetic || /^音标：(暂缺|本地索引不可用|词库暂缺)?$/.test(entry.phonetic)) entry.phonetic = '音标：' + (uk || us ? '/' + (uk || us) + '/' : '');
    }
    next.revision++; return Core.validateState(next);
  }
  /** 批量补全：一批词合成一次写入（同步日志只多一条），跳过已删除的词。 */
  function setExtrasMany(state, rows, at = new Date().toISOString()) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 50) throw new Error('每批补全 1–50 个词');
    let next = Core.validateState(state), applied = 0;
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !next.entries.some(entry => entry.id === row.id)) continue;
      next = setExtras(next, row.id, row.extras, at); applied++;
    }
    if (!applied) throw new Error('这一批词都已不存在，未写入');
    // setExtras 每个词各加一次 revision；合并成一次批量操作只算一次。
    next = Core.clone(next); next.revision = state.revision + 1;
    return next;
  }
  function toggleStar(state, id, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id);
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('收藏时间无效');
    entry.starred = entry.starred !== true;
    entry.starAt = entry.starred ? at : '';
    next.revision++; return Core.validateState(next);
  }
  /** 原文上下文：同一文件同一行只留一条，最多 20 条，不覆盖更早的来源。 */
  function addContext(state, id, context, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id);
    if (!context || typeof context !== 'object') throw new Error('上下文数据无效');
    const path = text(context.path, 300), sentence = text(context.sentence, LIMITS.contextText);
    const line = Number.isSafeInteger(context.line) && context.line > 0 ? context.line : 0;
    if (!sentence) throw new Error('上下文句子为空');
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('收录时间无效');
    entry.contexts = Array.isArray(entry.contexts) ? entry.contexts : [];
    if (entry.contexts.some(row => row.path === path && row.line === line && row.sentence === sentence)) return next;
    entry.contexts.unshift({ path, line, sentence, at });
    entry.contexts = entry.contexts.slice(0, LIMITS.contexts);
    next.revision++; return Core.validateState(next);
  }
  /** 划词收录：复用 Core.addWord 的合并规则，再补上下文；返回 { state, id, created }。 */
  function collect(state, input, at = new Date().toISOString()) {
    if (!input || typeof input !== 'object') throw new Error('收录数据无效');
    const word = text(input.word, 160), sense = input.sense || {};
    if (!word) throw new Error('没有可收录的英文');
    const before = new Set((state.entries || []).map(entry => entry.id));
    let next = Core.addWord(state, word, { pos: text(sense.pos, 40), meaning: text(sense.meaning, 1500) }, text(input.phonetic, 200), [], text(input.source, 300));
    const id = Core.idOf(word), created = !before.has(id);
    if (input.context) next = addContext(next, id, input.context, at);
    return { state: next, id, created };
  }
  return { setExtras, setExtrasMany, toggleStar, addContext, collect, cleanExtras, LIMITS };
});
