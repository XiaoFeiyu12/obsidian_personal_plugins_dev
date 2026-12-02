'use strict';
// Applies after the cards UI patch. No live application access, schema changes or network here.
const { once } = require('./cards-ui-patches.cjs');
function ui(text) {
  const phoneticStart = text.indexOf('    const phoneticRequests = new Map();');
  const phoneticEnd = text.indexOf('    const run = fn =>', phoneticStart);
  if (phoneticStart < 0 || phoneticEnd < phoneticStart) throw Error('Unknown phonetic display boundaries');
  text = text.slice(0, phoneticStart) + `    function showPhonetic(entry, parent) {
      // Reading a card never queries a dictionary: use only the saved entry fields.
      const accents = [['英', entry.phoneticUk], ['美', entry.phoneticUs]]
        .filter(([, value]) => typeof value === 'string' && value.trim())
        .map(([name, value]) => name + ' /' + value.replace(/^\\/+|\\/+$/g, '') + '/').join(' · ');
      const value = entry.phonetic || accents;
      const node = el('p', value || '音标：暂缺', 'ww-phonetic', parent);
      if (!value) node.title = '未保存音标；可在词条本主动点击补全，不会后台查询';
      return node;
    }
` + text.slice(phoneticEnd);
  text = once(text, "online.button.textContent = '在线查词';", "online.button.textContent = '查询';", 'reset lookup label');
  const composeStart = text.indexOf('    function renderCompose() {'), composeEnd = text.indexOf('    function renderAliases() {');
  if (composeStart < 0 || composeEnd < composeStart) throw Error('Unknown compose boundaries');
  let body = text.slice(composeStart, composeEnd);
  const lookupStart = body.indexOf('      async function lookup() {');
  const localEnd = body.indexOf("      if (typeof host.lookupReference === 'function') {", lookupStart);
  if (lookupStart < 0 || localEnd < lookupStart) throw Error('Unknown local lookup boundaries');
  body = body.slice(0, lookupStart) + `      async function lookup(forceOnline = false) {
        if (composing || online.loading || s.busy) return;
        const query = Core.clean(s.word);
        if (!query) { online.error = '请先填写英文'; render(); return; }
        const previous = online.query === query ? online.result : null;
        const selectedBefore = previous && online.selected;
        clearOnline(); const seq = online.seq;
        online.loading = true; online.query = query; s.error = ''; render();
        const current = () => !disposed && online.seq === seq && s.module === 'vocabulary' && s.screen === 'compose' && Core.clean(s.word) === query;
        try {
          const result = await host.lookupReference(query, { consent: true, forceOnline });
          if (!current()) return;
          online.result = result; online.loading = false; render();
        } catch (error) {
          if (!current()) return;
          online.result = previous; online.selected = Boolean(selectedBefore); online.loading = false;
          online.error = '查询失败：' + String(error.message || error).replace(/本地词典/g, '已保存词条或手填') + '。可重试或手填；已保存的词条不会改变。'; render();
        }
      }
` + body.slice(localEnd);
  const triggerStart = body.indexOf("        const trigger = button(querybar,");
  const triggerEnd = body.indexOf("        trigger.classList.add", triggerStart);
  if (triggerStart < 0 || triggerEnd < triggerStart) throw Error('Unknown online trigger boundaries');
  body = body.slice(0, triggerStart) + `        const trigger = button(querybar, online.loading ? '查询中…' : '查询', () => lookup(false));
        trigger.title = '先读取已保存词条；没有时才向金山词霸发送查询词';
        if (online.result?.saved && online.query === Core.clean(s.word)) {
          const refresh = button(querybar, '在线查询新内容', () => lookup(true), 'ww-ghost ww-online-refresh');
          refresh.title = '明确向金山词霸发送这个查询词；结果仅供选择，不覆盖已有数据';
          refresh.disabled = online.loading || s.busy;
        }
` + body.slice(triggerEnd);
  body = once(body, "金山词霸 · 仅发送查询词，不发送笔记或进度", "优先读取已保存词条；未收录时查询金山词霸（iciba.com）。仅发送查询词，不发送笔记或进度。", 'lookup privacy');
  body = once(body, "          el('h4', result.word || online.query, '', content);", `          el('h4', result.word || online.query, '', content);
          el('p', result.saved ? '已保存词条 · 原有释义来源不变' : '金山词霸 · 本次在线查询，仅供选择', 'ww-reference-provider ww-note', content);`, 'lookup source');
  body = once(body, "          for (const accent of ['UK', 'US']) {", "          if (result.saved && result.phonetic) el('p', result.phonetic, 'ww-online-phonetic', content);\n          else for (const accent of ['UK', 'US']) {", 'saved phonetic');
  body = once(body, '中文义项暂缺，可查本地词典或手填。', '中文义项暂缺，可主动在线查询或手填。', 'missing senses');
  body = once(body, "select.setAttribute('aria-label', '在线义项');", "select.setAttribute('aria-label', result.saved ? '已保存义项' : '在线义项');", 'sense label');
  body = once(body, "              s.phonetic = phonetics.filter", "              s.phonetic = result.saved && result.phonetic ? result.phonetic : phonetics.filter", 'saved phonetic selection');
  const legacyStart = body.indexOf('      if (!online.selected && s.rows.length && Core.keyOf(s.lookupWord)');
  const legacyEnd = body.indexOf("      const optional = el('details', null, 'ww-compose-more', form);", legacyStart);
  if (legacyStart < 0 || legacyEnd < legacyStart) throw Error('Unknown legacy sense dropdown boundaries');
  body = body.slice(0, legacyStart) + body.slice(legacyEnd);
  body = once(body, '本地查词：ECDICT 离线词典；在线查词：金山词霸（iciba.com）。标签、例句、同根词与短语补全：有道词典（dict.youdao.com）。仅主动查询或补全时发送查询词。',
    '查词：金山词霸（iciba.com）；标签、例句、同根词、短语补全：有道词典（dict.youdao.com）。已保存内容优先本地读取；仅主动查询新内容或补全时联网。', 'dictionary providers');
  body = once(body, "el('summary', '手填、来源与本地词典', '', optional);", "el('summary', '手填与原文来源', '', optional);", 'compose options');
  body = once(body, '      optional.appendChild(localLookup);\n', '', 'remove local dictionary button');
  body = once(body, '回车＝查词典；同一英文再次录入会并入已有词条，不生成重复条目。', '回车＝查询（已存词条优先，新词才联网）；同一英文再次录入会并入已有词条，不生成重复条目。', 'compose hint');
  text = text.slice(0, composeStart) + body + text.slice(composeEnd);
  return text;
}
module.exports = { ui };
