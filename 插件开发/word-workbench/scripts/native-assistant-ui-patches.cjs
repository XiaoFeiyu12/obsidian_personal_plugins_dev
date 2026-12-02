'use strict';
const { once } = require('./cards-ui-patches.cjs');
function ui(text) {
  const start = text.indexOf('    async function submitAssistant('), end = text.indexOf('    function render() {', start);
  if (start < 0 || end < start) throw Error('Unknown legacy assistant boundaries');
  text = text.slice(0,start) + `    const nativeAssistant = { loaded: false, loading: false, available: false, model: '', message: '', opened: false };
    async function refreshNativeAssistant() {
      if (nativeAssistant.loading) return;
      nativeAssistant.loading = true;
      try {
        const info = host.nativeAssistantInfo ? await host.nativeAssistantInfo() : { available: false, message: '当前视图没有连接 Claudian 入口' };
        nativeAssistant.available = info.available === true;
        nativeAssistant.model = String(info.model || '');
        nativeAssistant.message = String(info.message || '');
      } catch (_) { nativeAssistant.available = false; nativeAssistant.message = '无法核对 Claudian 入口，请确认插件已启用'; }
      nativeAssistant.loaded = true; nativeAssistant.loading = false;
      if (!disposed) render();
    }
    function openAssistant(kind, stats, leeches) {
      s.module = 'vocabulary'; s.screen = 'assistant'; s.assistantOpen = true; s.error = '';
      if (kind === 'today') {
        if (!s.assistantDraft.trim()) s.assistantDraft = '请根据以下数量帮我复盘今天的英语学习；没有具体词表时不要编造单词或掌握情况。';
        s.assistantQuote = stats ? '当前学习数量：到期认词 ' + stats.due.recognition + '；到期默写 ' + stats.due.spelling + '；今日作答 ' + stats.todayAttempts + ' 次，涉及 ' + stats.todayWords + ' 个词；词条 ' + stats.entries + '；顽固词 ' + (leeches ? leeches.total : 0) + '。' : '';
      }
      render(); void refreshNativeAssistant();
    }
` + text.slice(end);
  text = once(text, "      button(nav, '智能看板',", "      button(nav, '今日全部到期', () => start('combined', null, 'due-all'), s.scope === 'due-all' && s.screen === 'review' ? 'ww-chip-on' : '');\n      button(nav, 'AI 对话', () => openAssistant('chat'), onScreen('assistant'));\n      button(nav, '智能看板',", 'native navigation');
  text = once(text, "      if (s.screen === 'visuals') {", "      if (s.screen === 'assistant') renderAssistant(root);\n      else if (s.screen === 'visuals') {", 'native route');
  text = once(text, '        if (s.assistantOpen) renderAssistant(root);\n', '', 'remove hidden chat panel');
  const panelStart = text.indexOf('    function renderAssistant('), panelEnd = text.indexOf('    function renderWordEdit()', panelStart);
  if (panelStart < 0 || panelEnd < panelStart) throw Error('Unknown assistant panel boundaries');
  text = text.slice(0,panelStart) + `    function renderAssistant(parent) {
      const panel = el('section', null, 'ww-assistant ww-native-assistant', parent);
      panel.setAttribute('aria-label', 'AI 对话');
      const head = el('div', null, 'ww-assistant-head', panel);
      el('h2', 'AI 对话', '', head);
      button(head, '返回看板', () => { s.assistantOpen = false; s.screen = 'visuals'; render(); }, 'ww-ghost');
      el('p', '使用真正的 Claudian 会话', 'ww-native-assistant-title', panel);
      el('p', '通道、模型选择和历史对话都在 Claudian 原生面板中管理；这里不再使用独立 Claude CLI。', 'ww-note', panel);
      el('p', nativeAssistant.loading ? '正在核对本地入口…' : nativeAssistant.model ? '当前模型标识：' + nativeAssistant.model : '模型与通道：打开后在 Claudian 中选择。', 'ww-native-model ww-note', panel);
      if (nativeAssistant.message) el('p', nativeAssistant.message, 'ww-native-message ww-note', panel);
      const controls = el('div', null, 'ww-actions ww-native-actions', panel);
      const open = button(controls, '打开 Claudian 对话', async () => {
        try {
          if (!host.openNativeAssistant) throw Error('当前视图没有可用的 Claudian 入口');
          await host.openNativeAssistant(); nativeAssistant.opened = true; s.error = '';
        } catch (error) { nativeAssistant.opened = false; s.error = error.message || '未能打开 Claudian'; }
        render();
      }, 'ww-primary ww-native-open');
      open.disabled = !nativeAssistant.loaded || !nativeAssistant.available;
      button(controls, '重新检测', () => refreshNativeAssistant(), 'ww-ghost');
      if (nativeAssistant.opened) el('p', '已请求打开 Claudian。请到其对话框选择模型、查看历史并发送消息；没有自动发送本页草稿。', 'ww-native-opened ww-note', panel);
      const draft = el('label', null, 'ww-field', panel);
      el('span', '提问草稿（不会自动发送）', 'ww-label', draft);
      const area = el('textarea', null, 'ww-native-draft', draft);
      area.value = s.assistantDraft || ''; area.rows = 4; area.maxLength = 4000;
      area.setAttribute('aria-label', '提问草稿');
      area.placeholder = '可在这里准备问题，复制后自行粘贴到 Claudian；也可直接去原生对话提问。';
      area.addEventListener('input', () => { s.assistantDraft = area.value; copy.disabled = !area.value.trim() && !s.assistantQuote; });
      if (s.assistantQuote) el('p', s.assistantQuote, 'ww-assistant-quote', panel);
      const copy = button(panel, '复制提问', async () => {
        const value = [s.assistantDraft.trim(), s.assistantQuote || ''].filter(Boolean).join('\\n\\n');
        if (!value) return;
        const clipboard = doc.defaultView.navigator.clipboard;
        if (!clipboard || !clipboard.writeText) { s.error = '当前环境无法自动复制，请手动选择草稿复制。'; render(); return; }
        try { await clipboard.writeText(value); s.error = ''; nativeAssistant.message = '已复制；请自行粘贴并发送，没有修改 Claudian 现有草稿。'; }
        catch (_) { s.error = '复制失败，请手动选择草稿复制。'; }
        render();
      }, 'ww-ghost ww-native-copy');
      copy.disabled = !s.assistantDraft.trim() && !s.assistantQuote;
      el('p', '真正的消息、模型菜单和会话历史请在 Claudian 中查看。本页只请求打开或聚焦面板，不主动替换会话、不覆盖已有输入，也不自动发送学习记录。', 'ww-note ww-native-privacy', panel);
      el('p', '草稿只在当前插件窗口内保留，重载后不保存。', 'ww-note', panel);
      return panel;
    }
` + text.slice(panelEnd);
  return text;
}
module.exports = { ui };
