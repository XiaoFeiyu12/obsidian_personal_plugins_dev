'use strict';
// Exact 0.6.0 factory-body transforms. Unknown/duplicate markers fail closed.
function once(text, before, after) {
  if (text.indexOf(before) < 0 || text.indexOf(before) !== text.lastIndexOf(before)) throw new Error('Missing/ambiguous day marker: ' + before);
  return text.replace(before, () => after);
}
function core(text) {
  text = once(text, "factory(require('./cycle-scheduler.js'))", "factory(require('./cycle-scheduler.js'), require('./day-scheduler.js'))");
  text = once(text, 'factory(globalThis.CycleScheduler)', 'factory(globalThis.CycleScheduler, globalThis.DayScheduler)');
  text = once(text, '})(function (Cycle) {', '})(function (Cycle, Day) {');
  text = once(text, "['sm2-adapted-v1', Cycle.VERSION].includes(progress.scheduler)", "['sm2-adapted-v1', Cycle.VERSION, Day.VERSION].includes(progress.scheduler)");
  text = once(text, 'progress?.scheduler === Cycle.VERSION && value.schema !== 2', '[Cycle.VERSION, Day.VERSION].includes(progress?.scheduler) && value.schema !== 2');
  text = once(text, "['sm2-adapted-v1', Cycle.VERSION].includes(event.scheduler)", "['sm2-adapted-v1', Cycle.VERSION, Day.VERSION].includes(event.scheduler)");
  text = once(text, 'event.scheduler !== Cycle.VERSION &&', '![Cycle.VERSION, Day.VERSION].includes(event.scheduler) &&');
  text = once(text, 'event.scheduler === Cycle.VERSION &&', '[Cycle.VERSION, Day.VERSION].includes(event.scheduler) &&');
  text = once(text, "if (version !== Cycle.VERSION) throw new Error('未知复习算法');", "if (![Cycle.VERSION, Day.VERSION].includes(version)) throw new Error('未知复习算法');");
  text = once(text, '(action.at && oldEvent.at !== at)', '(action.at && oldEvent.at !== (version === Day.VERSION ? new Date(at).toISOString() : at))');
  text = once(text, '...Cycle.schedule(old, grade, at)', '...(version === Day.VERSION ? Day : Cycle).schedule(old, grade, at)');
  text = once(text, 'if (last.scheduler === Cycle.VERSION) {', 'if ([Cycle.VERSION, Day.VERSION].includes(last.scheduler)) {');
  text = once(text, 'const plan = Cycle.schedule(last.prevProgress, 3, last.at);', 'const plan = (last.scheduler === Day.VERSION ? Day : Cycle).schedule(last.prevProgress, 3, last.at);');
  text = once(text, 'scheduleCycle: Cycle.schedule,', 'scheduleCycle: Cycle.schedule, scheduleDay: Day.schedule,');
  return text;
}
function sync(text) {
  text = once(text, "event.scheduler === 'cycle-v2' ?", "['cycle-v2', 'cycle-day-v3'].includes(event.scheduler) ?");
  text = once(text, "after.events[after.events.length - 1].scheduler === 'cycle-v2'", "['cycle-v2', 'cycle-day-v3'].includes(after.events[after.events.length - 1].scheduler)");
  text = once(text, "a.scheduler != null && a.scheduler !== 'cycle-v2'", "a.scheduler != null && !['cycle-v2', 'cycle-day-v3'].includes(a.scheduler)");
  text = once(text, "a.scheduler === 'cycle-v2' ?", "['cycle-v2', 'cycle-day-v3'].includes(a.scheduler) ?");
  text = once(text, "action.scheduler === 'cycle-v2' ? Core.scheduleCycle : Core.schedule", "action.scheduler === 'cycle-day-v3' ? Core.scheduleDay : action.scheduler === 'cycle-v2' ? Core.scheduleCycle : Core.schedule");
  text = once(text, "if (action.scheduler === 'cycle-v2') next.schema = 2;", "if (['cycle-v2', 'cycle-day-v3'].includes(action.scheduler)) next.schema = 2;");
  return text;
}
function host(text) {
  return once(text, "event.scheduler === 'cycle-v2' ?", "['cycle-v2', 'cycle-day-v3'].includes(event.scheduler) ?");
}
module.exports = { core, sync, host };
