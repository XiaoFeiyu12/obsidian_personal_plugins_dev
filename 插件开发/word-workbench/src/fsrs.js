(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else root.FsrsScheduler = factory(root.DayScheduler);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Day) {
  'use strict';
  // FSRS-5 默认参数，按“学习日”（本地 04:00 换日）计间隔；不做分钟级学习步。
  const VERSION = 'fsrs-v1';
  const W = Object.freeze([0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
    1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]);
  const DECAY = -0.5, FACTOR = 19 / 81;
  const DEFAULT_PARAMS = Object.freeze({ retention: 0.9, maxInterval: 365 });
  const KNOWN = ['sm2-adapted-v1', 'cycle-v2', 'cycle-day-v3', VERSION];
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  // 四位小数：不同设备的浮点末位差异不会让同步重放判成不一致。
  const round = n => Math.round(n * 10000) / 10000;
  function checkParams(params) {
    const p = params == null ? DEFAULT_PARAMS : params;
    if (!p || typeof p !== 'object' || typeof p.retention !== 'number' || !(p.retention >= 0.7 && p.retention <= 0.99)
      || !Number.isSafeInteger(p.maxInterval) || p.maxInterval < 1 || p.maxInterval > 36500) throw new RangeError('FSRS 参数无效：留存率 0.70–0.99，最大间隔 1–36500 天');
    return { retention: p.retention, maxInterval: p.maxInterval };
  }
  function instant(value, name) {
    const time = value instanceof Date ? value.getTime() : typeof value === 'string' && /T.*(Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
    if (!Number.isFinite(time)) throw new RangeError(name + ' 必须是带时区的时间');
    return new Date(time);
  }
  const dayNumber = date => { const [y, m, d] = Day.learningDay(date).split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
  function startOfDay(date) {
    const value = new Date(date);
    if (value.getHours() < 4) value.setDate(value.getDate() - 1);
    value.setHours(4, 0, 0, 0); return value;
  }
  const initialDifficulty = grade => clamp(W[4] - Math.exp(W[5] * (grade - 1)) + 1, 1, 10);
  function nextDifficulty(d, grade) {
    const damped = d + (-W[6] * (grade - 3)) * (10 - d) / 9;
    return clamp(W[7] * initialDifficulty(4) + (1 - W[7]) * damped, 1, 10);
  }
  const retrievability = (elapsed, stability) => Math.pow(1 + FACTOR * elapsed / stability, DECAY);
  function recallStability(d, s, r, grade) {
    return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1)
      * (grade === 2 ? W[15] : 1) * (grade === 4 ? W[16] : 1));
  }
  function forgetStability(d, s, r) {
    return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
  }
  function nextInterval(stability, params) {
    const days = stability / FACTOR * (Math.pow(params.retention, 1 / DECAY) - 1);
    return clamp(Math.round(days), 1, params.maxInterval);
  }
  // 旧阶梯/SM-2 进度第一次进入 FSRS：稳定性取原间隔，难度由历史遗忘比例估计；不改写历史作答。
  function memoryOf(state) {
    if (Number.isFinite(state.stability) && state.stability > 0 && Number.isFinite(state.difficulty))
      return { s: state.stability, d: clamp(state.difficulty, 1, 10), last: state.fsrsLastAt || state.lastReviewedAt };
    if (typeof state.intervalDays === 'number' && state.intervalDays > 0) {
      const ratio = Number.isSafeInteger(state.reviews) && state.reviews > 0 ? clamp((state.lapses || 0) / state.reviews, 0, 1) : 0;
      let last = state.lastReviewedAt;
      if (!last && state.dueAt) { const due = new Date(state.dueAt); due.setDate(due.getDate() - Math.round(state.intervalDays)); last = due.toISOString(); }
      return { s: Math.max(0.5, state.intervalDays), d: clamp(initialDifficulty(3) + ratio * 5, 1, 10), last };
    }
    return null;
  }
  function schedule(old, grade, at = new Date().toISOString(), params) {
    if (!Number.isInteger(grade) || grade < 1 || grade > 4) throw new RangeError('grade must be 1, 2, 3 or 4');
    if (old != null && (typeof old !== 'object' || Array.isArray(old))) throw new TypeError('old must be an object or null');
    const p = checkParams(params), now = instant(at, 'at'), state = old || {};
    if (state.scheduler != null && !KNOWN.includes(state.scheduler)) throw new Error('Unknown scheduler');
    const priorDue = state.dueAt == null ? null : instant(state.dueAt, 'old.dueAt');
    const early = priorDue !== null && dayNumber(priorDue) > dayNumber(now);
    // 提前复习答对不改长期排期（与阶梯算法一致）。
    if (grade >= 3 && early) return { ...state, lastGrade: grade, scheduler: VERSION, lastReviewedAt: now.toISOString() };
    const memory = memoryOf(state);
    let s, d;
    if (!memory) { s = W[grade - 1]; d = initialDifficulty(grade); }
    else {
      const lastTime = memory.last ? Date.parse(memory.last) : NaN;
      const elapsed = Number.isFinite(lastTime) ? Math.max(0, dayNumber(now) - dayNumber(new Date(lastTime))) : Math.max(1, Math.round(memory.s));
      d = nextDifficulty(memory.d, grade);
      if (elapsed === 0) s = memory.s * Math.exp(W[17] * (grade - 3 + W[18]));
      else {
        const r = retrievability(elapsed, memory.s);
        s = grade === 1 ? forgetStability(memory.d, memory.s, r) : recallStability(memory.d, memory.s, r, grade);
      }
    }
    s = round(clamp(s, 0.1, 36500)); d = round(d);
    const intervalDays = grade === 1 ? 1 : nextInterval(s, p);
    let due = startOfDay(now); due.setDate(due.getDate() + intervalDays); due.setHours(4, 0, 0, 0);
    // 提前复习答错只会提前，不会推迟原到期日。
    if (grade <= 2 && early && dayNumber(due) > dayNumber(priorDue)) due = startOfDay(priorDue);
    const repetitions = Number.isSafeInteger(state.repetitions) && state.repetitions >= 0 ? state.repetitions : 0;
    return { dueAt: due.toISOString(), intervalDays, stability: s, difficulty: d, repetitions: grade === 1 ? repetitions : repetitions + 1,
      lastGrade: grade, scheduler: VERSION, lastReviewedAt: now.toISOString(), fsrsLastAt: now.toISOString() };
  }
  function preview(old, at = new Date().toISOString(), params) {
    return Object.fromEntries([1, 2, 3, 4].map(grade => [grade, schedule(old, grade, at, params)]));
  }
  // 看板用：当前可回忆概率估计；没有 FSRS 记忆状态时返回 null，不猜。
  function recallProbability(progress, now = new Date()) {
    if (!progress || !(progress.stability > 0)) return null;
    const last = Date.parse(progress.fsrsLastAt || progress.lastReviewedAt);
    if (!Number.isFinite(last)) return null;
    return retrievability(Math.max(0, dayNumber(now) - dayNumber(new Date(last))), progress.stability);
  }
  return Object.freeze({ VERSION, DEFAULT_PARAMS, WEIGHTS: W, checkParams, schedule, preview, recallProbability, nextInterval: (s, params) => nextInterval(s, checkParams(params)) });
});
