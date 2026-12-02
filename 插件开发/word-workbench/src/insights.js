/* 只读统计：顽固词、看板数字、分布。全部从现有 state 现算，不落库、不改排期。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else root.WordWorkbenchInsights = factory(root.DayScheduler);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Day) {
  'use strict';
  const DIRECTIONS = ['recognition', 'spelling'];
  const isDue = (progress, now) => Boolean(progress) && Day.isDue(progress, now);
  // 词性：取第一义项；没有词性时，含空格的算“词组”，其余返回空串（界面不显示，也不进筛选）。
  function posOf(entry) {
    const pos = String((entry && entry.senses && entry.senses[0] && entry.senses[0].pos) || '').trim();
    if (pos) return pos;
    return /\s/.test(String((entry && entry.word) || '').trim()) ? '词组' : '';
  }
  function validEvent(event, seen) {
    if (!event || typeof event.id !== 'string' || !event.id || seen.has(event.id)) return false;
    if (!DIRECTIONS.includes(event.mode) || typeof event.correct !== 'boolean') return false;
    return Number.isFinite(Date.parse(event.at));
  }
  // 遗忘次数按“作答事件”计：同一事件 ID 只算一次；旧 SM-2 事件与新版事件都算，但分开标出。
  // 认词方向只有“忘记/模糊”（1、2 档）算遗忘；默写方向答错即遗忘。补练和提前练习同样计入。
  // 次数是历史记录，不等于掌握程度，也不预测考试表现。
  function leeches(state, options = {}) {
    const threshold = Number.isSafeInteger(options.threshold) ? Math.max(1, Math.min(50, options.threshold)) : 3;
    const merged = options.merged !== false;
    const seen = new Set(), counts = new Map(), lastMiss = new Map();
    const bump = (id, when, mode) => {
      const time = Date.parse(when);
      const row = counts.get(id) || { lapses: 0, modes: { recognition: 0, spelling: 0 }, lastMiss: 0 };
      row.lapses++; row.modes[mode] += 1;
      if (time > row.lastMiss) row.lastMiss = time;
      counts.set(id, row);
      if (!lastMiss.has(id) || time > lastMiss.get(id)) lastMiss.set(id, time);
    };
    const events = Array.isArray(state && state.events) ? state.events : [];
    for (const event of events) {
      if (!validEvent(event, seen)) continue;
      seen.add(event.id);
      const forgotten = event.mode === 'spelling' ? event.correct !== true : event.grade <= 2 || event.correct !== true;
      if (forgotten) bump(event.entryId, event.at, event.mode);
    }
    // 旧版评分记录（legacyEvents）只有条目级的“卡住”证据，没有可靠时间；只在明确标记为失败时计入。
    for (const legacy of Array.isArray(state && state.legacyEvents) ? state.legacyEvents : []) {
      if (!legacy || !['recognition', 'spelling'].includes(legacy.mode) || legacy.correct !== false) continue;
      const key = 'legacy:' + (legacy.id || '') + ':' + legacy.mode;
      if (seen.has(key)) continue;
      seen.add(key);
      if (legacy.entryId && Number.isFinite(Date.parse(legacy.at || ''))) bump(legacy.entryId, legacy.at, legacy.mode);
    }
    const byId = new Map((state && state.entries ? state.entries : []).map(entry => [entry.id, entry]));
    const rows = [];
    for (const [id, row] of counts) {
      const entry = byId.get(id);
      if (!entry) continue;
      const lapses = merged ? row.lapses : Math.max(row.modes.recognition, row.modes.spelling);
      if (lapses < threshold) continue;
      const level = lapses >= threshold + 4 ? '极高危' : lapses >= threshold + 2 ? '高危' : lapses >= threshold ? '留意' : '正常';
      rows.push({ id, word: entry.word, lapses, modes: { ...row.modes }, lastMiss: row.lastMiss ? new Date(row.lastMiss).toISOString() : '',
        level, threshold });
    }
    rows.sort((a, b) => b.lapses - a.lapses || a.word.localeCompare(b.word));
    return { threshold, merged, rows, total: rows.length,
      note: '遗忘次数来自实际作答记录（含补练），只用于提醒，不代表掌握程度。' };
  }
  // 看板压力数字：今日待复习、新词余量、未来 7 天到期、有作答的天数。
  function dashboard(state, options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    if (!Number.isFinite(now.getTime())) throw new Error('时间无效');
    const entries = Array.isArray(state && state.entries) ? state.entries : [];
    const today = Day.learningDay(now);
    const due = { recognition: 0, spelling: 0, both: 0 }, newWords = { recognition: 0, spelling: 0 },
      upcoming = Array.from({ length: 7 }, (_, i) => ({ day: '', count: 0 }));
    const days = upcoming.map((_, i) => { const date = new Date(now); date.setDate(date.getDate() + i); return Day.learningDay(date); });
    upcoming.forEach((row, i) => { row.day = days[i]; });
    let started = 0, unstarted = 0, starred = 0, withContexts = 0, withExamples = 0, withTags = 0;
    for (const entry of entries) {
      const progress = entry.progress || {};
      const dueDirections = DIRECTIONS.filter(mode => isDue(progress[mode], now));
      if (dueDirections.length) due.both++;
      for (const mode of dueDirections) due[mode]++;
      for (const mode of DIRECTIONS) if (!progress[mode]) newWords[mode]++;
      if (DIRECTIONS.some(mode => progress[mode])) started++; else unstarted++;
      if (entry.starred === true) starred++;
      if (Array.isArray(entry.contexts) && entry.contexts.length) withContexts++;
      if (Array.isArray(entry.examples) && entry.examples.length) withExamples++;
      if (Array.isArray(entry.tags) && entry.tags.length) withTags++;
      for (const mode of DIRECTIONS) {
        const plan = progress[mode];
        if (!plan || !plan.dueAt) continue;
        const index = days.indexOf(Day.learningDay(new Date(plan.dueAt)));
        if (index >= 0) upcoming[index].count++;
      }
    }
    const events = Array.isArray(state && state.events) ? state.events : [];
    const seen = new Set(), activeDays = new Set();
    let todayAttempts = 0, todayWords = new Set();
    for (const event of events) {
      if (!validEvent(event, seen)) continue;
      seen.add(event.id);
      const day = Day.learningDay(new Date(event.at));
      activeDays.add(day);
      if (day === today) { todayAttempts++; todayWords.add(event.entryId); }
    }
    const limit = Number.isSafeInteger(state && state.settings && state.settings.dailyNewLimit) && state.settings.dailyNewLimit >= 0
      ? state.settings.dailyNewLimit : 20;
    // 词性分布只按第一义项计，避免一个词被重复计入多个词性。
    const pos = new Map(), sources = new Map();
    for (const entry of entries) {
      const label = posOf(entry);
      if (label) pos.set(label, (pos.get(label) || 0) + 1);
      for (const source of entry.sources || []) {
        const key = source.path ? String(source.path).split('/')[0] + '/' + String(source.path).split('/')[1] : '未知来源';
        sources.set(key, (sources.get(key) || 0) + 1);
      }
    }
    const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([label, count]) => ({ label, count }));
    return {
      today, entries: entries.length, started, unstarted,
      due, newWords, dueTotal: due.both,
      newLimit: limit, newRemaining: limit === 0 ? Math.min(newWords.recognition, newWords.spelling) : Math.max(0, limit - Math.min(newWords.recognition, newWords.spelling)),
      upcoming, todayAttempts, todayWords: todayWords.size, activeDays: activeDays.size,
      starred, withContexts, withExamples, withTags,
      pos: top(pos, 8), sources: top(sources, 6),
      note: '到期与新词按学习日（本地 04:00 换日）计算；压力数字用于安排当天节奏，不代表掌握程度。'
    };
  }
  // 内容库筛选：按方向状态、收藏、词性、来源、有无例句筛选；只读。
  function filterEntries(state, filters = {}) {
    const now = filters.now instanceof Date ? filters.now : new Date();
    const query = String(filters.query || '').trim().toLowerCase();
    const status = filters.status || 'all', pos = filters.pos || '', source = filters.source || '';
    return (state.entries || []).filter(entry => {
      if (status === 'new' && DIRECTIONS.some(mode => entry.progress && entry.progress[mode])) return false;
      if (status === 'learning' && !DIRECTIONS.some(mode => entry.progress && entry.progress[mode])) return false;
      if (status === 'due' && !DIRECTIONS.some(mode => isDue(entry.progress && entry.progress[mode], now))) return false;
      if (status === 'starred' && entry.starred !== true) return false;
      if (status === 'context' && !(Array.isArray(entry.contexts) && entry.contexts.length)) return false;
      if (pos && posOf(entry) !== pos) return false;
      if (source && !(entry.sources || []).some(row => String(row.path || '').startsWith(source))) return false;
      if (!query) return true;
      const haystack = [entry.word, entry.phonetic, ...(entry.senses || []).map(sense => sense.meaning),
        ...(entry.tags || []), ...(entry.examples || []).map(row => row.english + ' ' + row.chinese)].join(' ').toLowerCase();
      return haystack.includes(query);
    }).sort((a, b) => a.word.localeCompare(b.word));
  }
  return { leeches, dashboard, filterEntries, posOf, DIRECTIONS };
});
