'use strict';
// Display-only: never infer a new schedule, write a score, or alter dueAt.
function localDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}
function schedulingInfo(progress, now = new Date()) {
  const title = '显示本方向已保存的排期，日期与时间按本机时区；保存完成后才更新，不修改排期。';
  if (progress == null) return { text: '下次复习：未开始（本方向尚无排期）', title };
  if (typeof progress.dueAt !== 'string' || !localDateTime(progress.dueAt))
    return { text: '下次复习：排期无效，请核对原数据', title };
  const due = new Date(progress.dueAt), time = localDateTime(due);
  if (due.getTime() <= new Date(now).getTime()) return {
    text: '下次复习：' + (progress.intervalDays === 0 ? '可立即重刷' : '已到期') + ' · ' + time + '（本机时间）', title
  };
  return { text: '下次复习：' + time + '（本机时间）', title };
}
module.exports = { localDateTime, schedulingInfo };
