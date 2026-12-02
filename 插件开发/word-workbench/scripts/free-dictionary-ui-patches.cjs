'use strict';
// Exact installed 0.6.2 factory only; build-time transform, never app execution.
const { once } = require('./cycle-patches.cjs');
const { createHash } = require('node:crypto');
const BASELINE = '068e7fb43165b6d6dd598cba9382abfcfdccf816868d92ee999530f9ee5c95c8';
function ui(text) {
  if (createHash('sha256').update(text).digest('hex') !== BASELINE) throw Error('Unknown/previously patched free dictionary UI baseline');
  text = once(text, '    const doc = root.ownerDocument;', `    const doc = root.ownerDocument;
    const online = { seq: 0, loading: false, query: '', result: null, error: '', selected: false, node: null, button: null };
    function clearOnline() {
      online.seq++; online.loading = false; online.query = ''; online.result = null; online.error = ''; online.selected = false;
      if (online.node?.isConnected) online.node.replaceChildren();
      if (online.button?.isConnected) { online.button.disabled = false; online.button.textContent = '在线查词'; }
    }`);
  text = once(text, '      if (disposed) return;\n      root.replaceChildren();', `      if (disposed) return;
      root.classList.toggle('ww-compose-focus', s.module === 'vocabulary' && s.screen === 'compose');
      if (s.module !== 'vocabulary' || s.screen !== 'compose') clearOnline();
      root.replaceChildren();`);
  const start = text.indexOf('    function renderCompose() {'), end = text.indexOf('    function renderAliases() {');
  if (start < 0 || end < start) throw Error('Unknown compose boundaries');
  let body = text.slice(start, end);
  body = once(body, "'ww-compose', root); el('h2', '录词'", "'ww-compose ww-free-compose', root); el('h2', '录词'");
  body = once(body, "      const english = field(form, '英文',", "      form.classList.toggle('ww-online-chosen', online.selected);\n      const querybar = el('div', null, 'ww-lookup-bar', form);\n      const english = field(querybar, '英文',");
  body = once(body, "value => { s.word = value; s.rows = [];", "value => { clearOnline(); s.word = value; s.rows = [];");
  body = once(body, "      english.autocomplete = 'off'; english.spellcheck = false;", `      english.autocomplete = 'off'; english.spellcheck = false;
      english.addEventListener('compositionstart', () => { composing = true; });
      english.addEventListener('compositionend', () => { composing = false; ignoreEnterUntil = Date.now() + 80; });`);
  body = once(body, "event.keyCode === 229 || composing) return;", "event.keyCode === 229 || composing || Date.now() < ignoreEnterUntil) return;");
  body = once(body, "        s.lookupWord = Core.clean(s.word); s.busy = true;", "        clearOnline(); s.lookupWord = Core.clean(s.word); s.busy = true;");
  body = once(body, "      button(form, '查词典', lookup);", `      const localLookup = button(form, '查词典', lookup, 'ww-ghost');
      if (typeof host.lookupReference === 'function') {
        english.addEventListener('input', () => {
          // Update only the invalidated controls; do not remount while typing/using IME.
          for (const node of form.querySelectorAll('.ww-compose-preview, .ww-local-choices')) node.remove();
          for (const label of form.querySelectorAll('label')) {
            const name = label.querySelector('.ww-label')?.textContent;
            if (name === '词性' || name === '中文释义') { const node = label.querySelector('input, textarea'); if (node) node.value = ''; }
          }
        });
        const panel = el('section', null, 'ww-online-dictionary', form);
        el('p', '金山词霸 · 仅发送查询词，不发送笔记或进度', 'ww-online-privacy', panel);
        const trigger = button(querybar, online.loading ? '在线查询中…' : '在线查词', async () => {
          if (composing || online.loading) return;
          const query = Core.clean(s.word);
          if (!query) { online.error = '请先填写英文'; render(); return; }
          clearOnline(); const seq = online.seq;
          online.loading = true; online.query = query; render();
          const current = () => !disposed && online.seq === seq && s.module === 'vocabulary' && s.screen === 'compose' && Core.clean(s.word) === query;
          try {
            const result = await host.lookupReference(query, { consent: true });
            if (!current()) return;
            online.result = result; online.loading = false; render();
          } catch (error) {
            if (!current()) return;
            online.loading = false; online.error = '在线查词失败：' + (error.message || String(error)) + '。可重试、查本地词典或手填义项。'; render();
          }
        });
        trigger.classList.add('ww-primary', 'ww-lookup-trigger');
        online.button = trigger; trigger.disabled = s.busy || online.loading;
        const content = el('div', null, 'ww-online-results', panel); online.node = content;
        content.setAttribute('aria-live', 'polite');
        if (online.loading) el('p', '正在查询 ' + online.query + '；可继续修改英文取消此结果。', '', content);
        if (online.error) el('p', online.error, 'ww-online-error', content);
        if (online.result && online.query === Core.clean(s.word)) {
          const result = online.result;
          el('h4', result.word || online.query, '', content);
          const phonetics = Array.isArray(result.phonetics) ? result.phonetics : [];
          for (const accent of ['UK', 'US']) {
            const item = phonetics.find(item => item.accent === accent && item.text);
            el('p', (accent === 'UK' ? '英音：' : '美音：') + (item?.text || '暂缺'), 'ww-online-phonetic', content);
          }
          const rows = Array.isArray(result.rows) ? result.rows : [];
          if (!rows.length) el('p', '中文义项暂缺，可查本地词典或手填。', '', content);
          else {
            const label = el('label', null, 'ww-field', content); el('span', '选择义项', 'ww-label', label);
            const select = el('select', null, '', label); select.setAttribute('aria-label', '在线义项');
            el('option', '请选择义项，不会自动保存', '', select).value = '';
            rows.forEach((row, index) => { el('option', (row.pos || '') + ' ' + (row.meaning || ''), '', select).value = String(index); });
            select.value = online.selected ? s.chosen : ''; select.disabled = s.busy;
            select.addEventListener('change', () => {
              const row = rows[Number(select.value)];
              if (select.value === '' || !row || !row.meaning) return;
              s.rows = rows; s.lookupWord = online.query; s.chosen = select.value; s.meaning = row.meaning; s.pos = row.pos || '';
              s.phonetic = phonetics.filter(item => ['UK', 'US'].includes(item.accent) && item.text).map(item => (item.accent === 'UK' ? '英 ' : '美 ') + item.text).join(' / ');
              online.selected = true; s.error = ''; render();
            });
          }
          const examples = Array.isArray(result.examples) ? result.examples : [];
          const phrases = Array.isArray(result.phrases) ? result.phrases : [];
          const reference = el('details', null, 'ww-online-reference', content);
          el('summary', '例句 ' + examples.length + ' · 短语 ' + phrases.length, '', reference);
          el('h4', '双语例句', '', reference);
          if (!examples.length) el('p', '双语例句暂缺', '', reference);
          for (const example of examples) {
            const item = el('div', null, 'ww-online-example', reference);
            highlightExample(item, example.english || '英文暂缺', online.query); el('p', example.chinese || '中文暂缺', '', item);
            if (example.source) el('small', example.source, '', item);
          }
          el('h4', '短语', '', reference);
          if (!phrases.length) el('p', '短语暂缺', '', reference);
          for (const phrase of phrases) highlightExample(reference, (phrase.english || '英文暂缺') + ' — ' + (phrase.chinese || '中文暂缺'), online.query, 'ww-online-phrase');
          for (const notice of Array.isArray(result.notices) ? result.notices : []) el('p', notice, 'ww-online-notice', content);
          try {
            const url = new URL(result.sourceUrl);
            if (url.protocol === 'https:' && (url.hostname === 'iciba.com' || url.hostname.endsWith('.iciba.com')) && !url.username && !url.password && !url.port) {
              const link = el('a', '金山词霸原页 ↗', '', content); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
            }
          } catch (_) { /* Missing/untrusted source URLs never become clickable. */ }
          el('p', '仅保存所选义项与音标，不收录整页内容。', 'ww-online-scope', content);
        }
      }`);
  body = once(body, '      if (s.rows.length && Core.keyOf(s.lookupWord)', '      if (!online.selected && s.rows.length && Core.keyOf(s.lookupWord)');
  body = once(body, "      const optional = el('details', null, '', form); el('summary', '手填义项', '', optional);", "      const optional = el('details', null, 'ww-compose-more', form); el('summary', '手填、来源与本地词典', '', optional);\n      optional.appendChild(localLookup);");
  body = once(body, "field(form, '原文来源',", "field(optional, '原文来源',");
  body = once(body, "      about(form, ['一次可连续录多个词", "      about(optional, ['一次可连续录多个词");
  body = once(body, "const label = el('label', null, 'ww-field', form); el('span', '选择义项'", "const label = el('label', null, 'ww-field ww-local-choices', form); el('span', '选择义项'");
  body = once(body, "'将保存：' + s.pos + ' ' + s.meaning, 'ww-note', form", "'将保存：' + s.pos + ' ' + s.meaning, 'ww-note ww-compose-preview', form");
  body = once(body, "s.phonetic, 'ww-phonetic', form", "s.phonetic, 'ww-phonetic ww-compose-preview', form");
  body = once(body, "        s.word = ''; s.meaning = '';", "        clearOnline(); s.word = ''; s.meaning = '';");
  const highlight = `    function highlightExample(parent, value, query, className = '') {
      const line = el('p', null, className, parent), text = String(value), needle = String(query).trim().toLowerCase();
      const lower = text.toLowerCase(); let cursor = 0, scan = 0;
      if (needle) while (scan < text.length) {
        const index = lower.indexOf(needle, scan); if (index < 0) break;
        const end = index + needle.length;
        if (text.slice(index, end).toLowerCase() !== needle || (index > 0 && /[a-z'-]/i.test(text[index - 1])) || (end < text.length && /[a-z'-]/i.test(text[end]))) { scan = index + 1; continue; }
        line.appendChild(doc.createTextNode(text.slice(cursor, index)));
        el('mark', text.slice(index, end), 'ww-target-word', line);
        cursor = end; scan = end;
      }
      line.appendChild(doc.createTextNode(text.slice(cursor))); return line;
    }
`;
  text = text.slice(0, start) + highlight + body + text.slice(end);
  return text;
}
module.exports = { ui };
