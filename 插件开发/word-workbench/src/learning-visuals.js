(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.WordWorkbenchLearningVisuals = factory();
})(function () {
  'use strict';
  // Read-only projections of the FINAL materialized state, never journal operations.
  // No storage, note reads, semantic inference, or network dependencies.
  const text = value => typeof value === 'string' ? value : '';
  const normalized = value => text(value).normalize('NFC').replace(/\r\n?/g, '\n').trim();
  const dayKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  function learningDay(value = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error('Invalid learning date');
    if (date.getHours() < 4) date.setDate(date.getDate() - 1);
    return dayKey(date);
  }
  function limit(value, fallback, max) {
    return Number.isInteger(value) ? Math.max(1, Math.min(max, value)) : fallback;
  }
  function heatmap(state, options = {}) {
    const now = new Date(options.now === undefined ? new Date() : options.now);
    if (!Number.isFinite(now.getTime())) throw new Error('Invalid current date');
    const weeks = limit(options.weeks, 12, 52), today = learningDay(now);
    // Calendar arithmetic, not fixed 24-hour offsets (device-local DST safe).
    const anchor = new Date(now); if (anchor.getHours() < 4) anchor.setDate(anchor.getDate() - 1);
    anchor.setHours(12, 0, 0, 0); anchor.setDate(anchor.getDate() - (weeks * 7 - 1));
    const days = [], lookup = new Map(), allWords = new Set();
    for (let i = 0; i < weeks * 7; i++) {
      const row = { day: dayKey(anchor), attempts: 0, words: 0, correct: 0 };
      days.push(row); lookup.set(row.day, { row, words: new Set() }); anchor.setDate(anchor.getDate() + 1);
    }
    const seen = new Set();
    const excluded = { invalid: 0, duplicate: 0, future: 0, outsideWindow: 0 };
    for (const event of Array.isArray(state?.events) ? state.events : []) {
      const at = typeof event?.at === 'string' ? Date.parse(event.at) : NaN;
      if (!event || !text(event.id) || !text(event.entryId) || !['recognition', 'spelling'].includes(event.mode)
        || typeof event.correct !== 'boolean' || !Number.isFinite(at)
        || (event.grade !== undefined && (![1, 2, 3, 4].includes(event.grade) || event.correct !== (event.grade !== 1)))
        || (event.explicitForget !== undefined && (typeof event.explicitForget !== 'boolean' || (event.explicitForget && event.correct)))
        || (event.mode === 'spelling' && !text(event.typed).trim() && event.explicitForget !== true)) { excluded.invalid++; continue; }
      // Core.review treats an already recorded event ID as a no-op, regardless of timestamp.
      if (seen.has(event.id)) { excluded.duplicate++; continue; } seen.add(event.id);
      if (at > now.getTime()) { excluded.future++; continue; }
      const bucket = lookup.get(learningDay(at));
      if (!bucket) { excluded.outsideWindow++; continue; }
      bucket.row.attempts++; bucket.row.correct += Number(event.correct);
      bucket.words.add(event.entryId); allWords.add(event.entryId);
    }
    for (const bucket of lookup.values()) bucket.row.words = bucket.words.size;
    return { days, weeks, today, startDay: days[0].day, endDay: today,
      totals: { attempts: days.reduce((n, d) => n + d.attempts, 0), words: allWords.size,
        activeDays: days.filter(d => d.attempts).length }, excluded,
      empty: !allWords.size,
      note: '按设备本地04:00划分学习日；每个有效作答ID计一次（含补练和明确点选忘记），不同词按entryId去重。仅统计当前物化events，不含旧评分、导入或判分更正次数；撤销以物化结果为准。次数不代表掌握程度。' };
  }
  function sourceEvidence(source) {
    if (typeof source === 'string') {
      const label = normalized(source);
      return label ? { key: 'text:' + label, label, kind: 'source-text', evidence: { text: source } } : null;
    }
    if (!source || typeof source !== 'object') return null;
    const path = normalized(source.path); if (!path) return null;
    const evidence = { path: source.path };
    for (const key of ['line', 'date']) if (typeof source[key] === 'string' || Number.isFinite(source[key])) evidence[key] = source[key];
    if (Array.isArray(source.originalLinks)) evidence.originalLinks = source.originalLinks.filter(value => typeof value === 'string').slice();
    return { key: 'path:' + path, label: path, kind: 'source-path', evidence };
  }
  function sourceGraph(state, options = {}) {
    const maxWords = limit(options.maxWords, 60, 60), maxSources = limit(options.maxSources, 20, 20);
    const entries = [], seen = new Set();
    for (const entry of Array.isArray(state?.entries) ? state.entries : []) {
      if (!entry || !text(entry.id) || !text(entry.word) || seen.has(entry.id)) continue;
      seen.add(entry.id); entries.push(entry);
    }
    entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const selected = entries.slice(0, maxWords), sources = new Map(), wordNodes = [], pending = [];
    selected.forEach((entry, index) => {
      const wordId = 'word:' + index;
      const senses = [], senseIds = new Set();
      for (const sense of Array.isArray(entry.senses) ? entry.senses : []) {
        if (!sense || !text(sense.id) || !text(sense.meaning) || senseIds.has(sense.id)) continue;
        senseIds.add(sense.id); senses.push({ id: sense.id, pos: text(sense.pos), meaning: sense.meaning });
      }
      wordNodes.push({ id: wordId, type: 'word', label: entry.word, entryId: entry.id, senses });
      const perWord = new Map();
      for (const source of Array.isArray(entry.sources) ? entry.sources : []) {
        const found = sourceEvidence(source); if (!found) continue;
        if (!sources.has(found.key)) sources.set(found.key, { ...found, words: new Set() });
        sources.get(found.key).words.add(wordId);
        if (!perWord.has(found.key)) perWord.set(found.key, []);
        const evidence = perWord.get(found.key), encoded = JSON.stringify(found.evidence);
        if (!evidence.some(row => JSON.stringify(row) === encoded)) evidence.push(found.evidence);
      }
      for (const [key, evidence] of perWord) pending.push({ from: wordId, key, evidence });
    });
    const chosen = [...sources.values()].sort((a, b) => b.words.size - a.words.size || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, maxSources);
    const sourceIds = new Map(chosen.map((source, index) => [source.key, 'source:' + index]));
    const nodes = [...wordNodes, ...chosen.map(source => ({ id: sourceIds.get(source.key), type: 'source',
      label: source.label, sourceKind: source.kind, ...(source.kind === 'source-path' ? { path: source.label } : {}) }))];
    const edges = pending.filter(edge => sourceIds.has(edge.key)).map(edge => ({ from: edge.from, to: sourceIds.get(edge.key), type: 'same-source', evidence: edge.evidence }));
    const omittedWords = Math.max(0, entries.length - selected.length), omittedSources = Math.max(0, sources.size - chosen.length);
    return { nodes, edges, empty: !wordNodes.length, truncated: Boolean(omittedWords || omittedSources), omittedWords, omittedSources,
      limits: { maxWords, maxSources },
      note: '词—来源二分图；连线只表示同一来源文件或相同来源文本，不表示同义、知识依赖或掌握情况。义项ID只在所属词内展示；不推断跨词语义。未读取来源正文，孤点保留。截限按词ID排序，来源优先显示关联词较多者。' };
  }
  return { learningDay, heatmap, sourceGraph };
});
