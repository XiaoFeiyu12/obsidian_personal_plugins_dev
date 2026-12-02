'use strict';
function once(text, before, after, label) {
  if (!text.includes(before) || text.indexOf(before) !== text.lastIndexOf(before)) throw new Error('Missing/ambiguous marker: ' + (label || before.slice(0, 100)));
  return text.replace(before, () => after);
}
function ui(text) {
  // 图谱的文档级 Esc 监听必须随视图重绘/销毁清理。
  text = once(text, '    let learningVisualSection = null;', '    let learningVisualSection = null;\n    let cardsBoard = null;');
  text = once(text, '      if (learningVisualSection) { learningVisualSection.destroy?.(); learningVisualSection = null; }',
    '      cardsBoard?.destroy?.(); cardsBoard = null;\n      if (learningVisualSection) { learningVisualSection.destroy?.(); learningVisualSection = null; }');
  text = once(text, 'destroy() { learningVisualSection?.destroy?.();',
    'destroy() { cardsBoard?.destroy?.(); cardsBoard = null; learningVisualSection?.destroy?.();');
  // 1) 模块导入
  text = once(text, "  const DayScheduler = require('./day-scheduler.js');",
    "  const DayScheduler = require('./day-scheduler.js');\n  const CardsUI = require('./cards-ui.js');\n  const Insights = require('./insights.js');\n  const Words = require('./collect.js');", 'imports');
  // 2) 会话状态：内容库筛选与 AI 助手
  text = once(text, "      practiceModels: null, claudianModel: '' };",
    "      practiceModels: null, claudianModel: '',\n      libStatus: 'all', libPos: '', libExpanded: false,\n      assistantOpen: false, assistantMessages: [], assistantDraft: '', assistantBusy: false };", 'session state');
  // 3) 看板与助手共用的上下文
  text = once(text, '    function render() {',
    `    const cardContext = () => ({
      host: {
        say: (kind, text, accent) => host.say(kind, text, accent),
        enrichWord: word => host.enrichWord(word),
        saveExtras: (id, extras) => host.saveExtras(id, extras),
        toggleStar: id => host.toggleStar(id),
        saveExtrasMany: rows => host.saveExtrasMany(rows),
        openSource: source => host.openSource(source),
        assistantAsk: host.assistantAsk,
        canAssist: () => Boolean(host.assistantAsk)
      },
      s: { setError: message => { s.error = message || ''; s.busy = false; render(); } },
      rerender: () => render(),
      startFor: id => { if (id) start(s.direction || 'combined', id); else { s.screen = 'library'; s.error = ''; render(); } },
      batch: () => batchState,
      batchEnrich: (onProgress) => runBatchEnrich(onProgress),
      stopBatch: () => { batchState.stop = true; },
      openAssistant: (stats, leeches) => openAssistant('today', stats, leeches)
    });
    // 批量补全：显式点击才开始；逐个查询、每 20 个合并成一次写入；查不到的跳过并计数，可随时停止。
    const batchState = { running: false, stop: false, done: 0, failed: 0, total: 0, skipped: new Set(), message: '' };
    async function runBatchEnrich(onProgress) {
      if (batchState.running || !host.enrichWord || !host.saveExtrasMany) return;
      const todo = host.getState().entries.filter(entry => !entry.extrasAt && !batchState.skipped.has(entry.id)).map(entry => ({ id: entry.id, word: entry.word }));
      Object.assign(batchState, { running: true, stop: false, done: 0, failed: 0, total: todo.length, message: '' });
      const wait = ms => new Promise(resolve => doc.defaultView.setTimeout(resolve, ms));
      let pending = [];
      const flush = async () => {
        if (!pending.length) return;
        const rows = pending; pending = [];
        await host.saveExtrasMany(rows);
      };
      try {
        for (const item of todo) {
          if (batchState.stop || disposed) break;
          try { pending.push({ id: item.id, extras: await host.enrichWord(item.word) }); batchState.done++; }
          catch (error) {
            batchState.failed++; batchState.skipped.add(item.id);
            // 被限流时立刻停下，不连续撞接口。
            if (/限制访问|过快/.test(error.message || '')) { batchState.message = error.message; break; }
          }
          if (pending.length >= 20) await flush();
          onProgress?.(batchState);
          await wait(800);
        }
        await flush();
      } catch (error) { batchState.message = error.message || String(error); }
      batchState.running = false;
      if (!disposed) render();
    }
    async function submitAssistant(prompt, quote) {
      if (!host.assistantAsk || s.assistantBusy) return;
      const text = String(prompt || '').trim();
      if (!text) { s.error = '先写下要问的问题'; render(); return; }
      const question = quote ? text + '\\n\\n引用：' + quote : text;
      s.assistantMessages.push({ role: 'user', text: question });
      s.assistantDraft = ''; s.assistantBusy = true; s.error = ''; render();
      try {
        const answer = await host.assistantAsk(question);
        s.assistantMessages.push({ role: 'assistant', text: String(answer || '').slice(0, 20000), unverified: true });
      } catch (error) { s.error = error.message || String(error); }
      s.assistantBusy = false; render();
    }
    function openAssistant(kind, stats, leeches) {
      s.assistantOpen = true;
      const summary = stats ? '今日待复习 ' + stats.dueTotal + ' 个（认词 ' + stats.due.recognition + '、默写 ' + stats.due.spelling + '）；今日已作答 ' + stats.todayAttempts + ' 次、涉及 ' + stats.todayWords + ' 个词；累计词条 ' + stats.entries + '；顽固词 ' + (leeches ? leeches.total : 0) + ' 个。'
        : '';
      const starter = kind === 'today' ? '请以备考英语的状态，帮我复盘今天的学习：哪里值得继续保持，哪些词需要优先回顾？' : '';
      s.assistantDraft = starter; s.assistantQuote = summary;
      render();
    }
    function render() {`, 'card context');
  // 4) 导航：卡片复习 / 内容库 / 智能看板
  text = once(text, "      button(nav, '学习足迹', () => { s.screen = 'visuals'; s.error = ''; render(); }, onScreen('visuals'));",
    "      button(nav, '卡片复习', () => { s.assistantOpen = false; start(s.direction || 'combined', null, 'mixed'); }, s.screen === 'review' ? 'ww-chip-on' : '');\n      button(nav, '智能看板', () => { s.screen = 'visuals'; s.error = ''; render(); }, onScreen('visuals'));", 'nav tabs');
  // 5) 视觉页换成智能看板（保留原热图与来源图）
  text = once(text, "      if (s.screen === 'visuals') learningVisualSection = LearningVisualsUI.render(root, host.getState());",
    `      if (s.screen === 'visuals') {
        // 热图沿用原模块；原“词—来源”图由新的词汇知识图谱取代，只保留热图并挪进看板。
        learningVisualSection = LearningVisualsUI.render(root, host.getState());
        const visualSections = [...learningVisualSection.querySelectorAll(':scope > .ww-visuals-section')];
        visualSections.slice(1).forEach(node => node.remove());
        const heat = learningVisualSection;
        heat.remove();
        cardsBoard = CardsUI.renderBoard(root, host.getState(), cardContext(), { leechThreshold: 3, heat });
        if (s.assistantOpen) renderAssistant(root);
      }`, 'board route');
  // 6) 复习卡：题面装饰与展开后的例句、原文
  text = once(text, "      el('h2', curMode === 'spelling' ? Core.clue(entry) : entry.word, 'ww-prompt', panel);",
    `      el('h2', curMode === 'spelling' ? Core.clue(entry) : entry.word, 'ww-prompt', panel);
      if (curMode === 'recognition') {
        const side = el('div', null, 'ww-card-side', panel);
        CardsUI.speakerButton(side, entry, cardContext());
        CardsUI.starButton(side, entry, cardContext());
        const firstPos = entry.senses[0] && entry.senses[0].pos;
        if (firstPos) { el('span', '·', 'ww-card-sep', side); el('small', firstPos, 'ww-sense-pos', side); }
      }
      CardsUI.tagRow(panel, entry, el);`, 'review head');
  text = once(text, "          el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-definition', panel);",
    `          el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-definition', panel);
          CardsUI.revealDetails(panel, entry, cardContext());`, 'recognition reveal');
  text = once(text, "        el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-senses', result);",
    `        el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-senses', result);
        CardsUI.resultDetails(result, entry, cardContext(), 1);`, 'review result');
  // 7) 词条本：筛选 chips、星标、补全按钮、展开例句
  text = once(text, "      const search = field(root, '搜索', s.query, value => { s.query = value; s.listLimit = 40; populate(); }, { placeholder: '词条或中文', maxLength: 500 });",
    `      const toolbar = el('div', null, 'ww-library-toolbar', root);
      const search = field(toolbar, '搜索', s.query, value => { s.query = value; s.listLimit = 40; populate(); }, { placeholder: '词条或中文', maxLength: 500 });
      CardsUI.filterBar(root, host.getState(), s, cardContext());`, 'library filter');
  text = once(text, "        const query = Core.keyOf(s.query), entries = host.getState().entries.filter(e => !query || Core.keyOf(e.word + ' ' + e.senses.map(sense => sense.meaning).join(' ')).includes(query)).sort((a, b) => a.word.localeCompare(b.word));",
    "        const query = Core.keyOf(s.query), entries = Insights.filterEntries(host.getState(), { query, status: s.libStatus, pos: s.libPos });", 'library query');
  text = once(text, "          const row = el('article', null, 'ww-word-row', list), content = el('div', null, 'ww-word-content', row);\n          el('h3', entry.word, '', content); showPhonetic(entry, content);",
    `          const row = el('article', null, 'ww-word-row', list), content = el('div', null, 'ww-word-content', row);
          const headRow = el('div', null, 'ww-word-head', content);
          CardsUI.starButton(headRow, entry, cardContext());
          el('h3', entry.word, '', headRow);
          CardsUI.speakerButton(headRow, entry, cardContext());
          showPhonetic(entry, content);
          CardsUI.tagRow(content, entry, el);
          CardsUI.rowDetails(content, entry, cardContext());`, 'library row');
  text = once(text, "          button(controls, '默写', () => start('spelling', entry.id), 'ww-ghost').setAttribute('aria-label', '默写 ' + entry.word);",
    `          button(controls, '默写', () => start('spelling', entry.id), 'ww-ghost').setAttribute('aria-label', '默写 ' + entry.word);
          CardsUI.enrichButton(controls, entry, cardContext());`, 'library enrich');
  // 8) 助手面板
  text = once(text, '    function renderWordEdit() {',
    `    function renderAssistant(parent) {
      const panel = el('section', null, 'ww-assistant', parent);
      panel.setAttribute('aria-label', 'AI 助手');
      const head = el('div', null, 'ww-assistant-head', panel);
      el('h3', 'AI 助手', '', head);
      el('span', '今日汇总', 'ww-assistant-tab', head);
      const close = el('button', '关闭', 'ww-ghost', head); close.type = 'button';
      close.addEventListener('click', () => { s.assistantOpen = false; render(); });
      if (!host.assistantAsk) {
        el('p', 'AI 助手只在电脑端可用：它复用本机 Claude 命令行，不保存 API Key，也不联网到其他服务。', 'ww-note', panel);
        return panel;
      }
      const log = el('div', null, 'ww-assistant-log', panel);
      log.setAttribute('role', 'log'); log.setAttribute('aria-live', 'polite');
      if (!s.assistantMessages.length) el('p', '可以问今天的复盘、某个词的用法，或让我把顽固词排个复习顺序。回答由 AI 生成，未经核验。', 'ww-note', log);
      for (const message of s.assistantMessages) {
        const item = el('article', null, 'ww-assistant-message ww-assistant-' + message.role, log);
        el('p', message.role === 'user' ? '你' : 'AI', 'ww-assistant-role', item);
        el('p', message.text, 'ww-assistant-text', item);
        if (message.unverified) el('p', 'AI 生成，未经核验；不要当作词源或考试结论。', 'ww-note', item);
      }
      if (s.assistantBusy) el('p', '正在生成…', 'ww-note', log);
      const form = el('form', null, 'ww-assistant-form', panel);
      const area = el('textarea', null, '', form);
      area.value = s.assistantDraft || ''; area.rows = 3; area.maxLength = 4000;
      area.placeholder = '问问今天该怎么复习…（Ctrl+Enter 发送）';
      area.addEventListener('input', () => { s.assistantDraft = area.value; });
      area.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submitAssistant(area.value, s.assistantQuote); } });
      const send = el('button', s.assistantBusy ? '生成中…' : '发送', 'ww-primary', form); send.type = 'submit'; send.disabled = s.assistantBusy;
      form.addEventListener('submit', event => { event.preventDefault(); void submitAssistant(area.value, s.assistantQuote); });
      if (s.assistantQuote) {
        const quoteBox = el('div', null, 'ww-assistant-quote', panel);
        el('p', s.assistantQuote, '', quoteBox);
      }
      about(panel, ['AI 只收到你这次的问题与看板摘要，不发送整份 data.json、不作答记录或原文。', '回答仅用于参考，不自动写入词条、不改排期；确认后再自己整理。']);
      return panel;
    }
    function renderWordEdit() {`, 'assistant panel');
  // 快捷键：认词题（翻面前后）和作答反馈页可用；默写题作答中不开放发音，免得读音泄露答案。
  text = once(text, "      let action;\n      if (s.feedback) {",
    "      let action;\n      const letter = String(event.key).toLowerCase();\n      if (entry && !s.busy && !event.repeat && (letter === 'p' || letter === 's') && (s.feedback || mode === 'recognition')) {\n        action = letter === 'p'\n          ? async () => { try { await host.say('word', entry.word, 'uk'); } catch (error) { s.error = error.message || String(error); render(); } }\n          : async () => { await host.toggleStar(entry.id); render(); };\n      }\n      if (s.feedback) {", 'shortcuts');
  text = once(text, "      el('p', hints, 'ww-key-hints', panel);",
    "      el('p', hints + ((curMode === 'recognition' || s.feedback) ? ' · P 发音 · S 收藏' : ''), 'ww-key-hints', panel);", 'shortcut hints');
  // 在线查询仍是金山词霸；有道仅负责补全/发音，不能把两者混为同一个来源。
  text = once(text, "      const optional = el('details', null, 'ww-compose-more', form);",
    "      const optional = el('details', null, 'ww-compose-more', form);\n      el('p', '本地查词：ECDICT 离线词典；在线查词：金山词霸（iciba.com）。标签、例句、同根词与短语补全：有道词典（dict.youdao.com）。仅主动查询或补全时发送查询词。', 'ww-note ww-dictionary-providers', optional);", 'dictionary providers');
  text = once(text, "      el('p', hints + ((curMode === 'recognition' || s.feedback) ? ' · P 发音 · S 收藏' : ''), 'ww-key-hints', panel);",
    "      el('p', hints + ((curMode === 'recognition' || s.feedback) ? ' · P 发音 · S 收藏' : ''), 'ww-key-hints', panel);\n      if (curMode === 'recognition' || s.feedback) el('p', '发音：有道词典在线音频；不可用时使用系统语音。', 'ww-note ww-audio-provider', panel);", 'audio provider');
  return text;
}
module.exports = { ui, once };
