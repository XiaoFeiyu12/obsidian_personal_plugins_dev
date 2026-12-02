(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./insights.js'), require('./lexigraph.js'));
  else root.WordWorkbenchCardsUI = factory(root.WordWorkbenchCore, root.WordWorkbenchInsights, root.WordWorkbenchLexigraph);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, Insights, Lexigraph) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // 用字符图标而不是 emoji：emoji 在部分桌面环境会渲染成灰块。
  const SPEAKER = '▶';
  function make(doc) {
    const el = (tag, text, cls, parent) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (cls) node.className = cls;
      if (parent) parent.appendChild(node);
      return node;
    };
    return { el };
  }
  // ---------- 卡片上的公共块（复习卡、词条行、浮卡共用） ----------
  function tagRow(parent, entry, el, options = {}) {
    const tags = Array.isArray(entry.tags) ? entry.tags : [];
    const plural = entry.plural || '';
    if (!tags.length && !plural && !options.force) return null;
    const row = el('div', null, 'ww-card-tags', parent);
    if (tags.length) {
      const group = el('div', null, 'ww-tag-group', row);
      for (const tag of tags) el('span', tag, 'ww-tag', group);
    }
    if (plural) {
      const group = el('div', null, 'ww-tag-group', row);
      el('span', '复数：' + plural, 'ww-tag ww-tag-muted', group);
    }
    return row;
  }
  function speakerButton(parent, entry, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const button = el('button', SPEAKER, 'ww-speaker', parent);
    button.type = 'button';
    button.setAttribute('aria-label', '朗读 ' + entry.word);
    button.title = '发音：有道词典在线音频；不可用时改用系统语音（快捷键 P）';
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!ctx.host.say) return;
      button.disabled = true;
      try {
        const result = await ctx.host.say(options.kind || 'word', options.text || entry.word, options.accent || 'uk');
        if (result && result.mode === 'speech') button.title = '在线发音不可用，已用系统语音朗读';
      } catch (error) { ctx.s.showError?.(error.message || String(error)); }
      finally { button.disabled = false; }
    });
    return button;
  }
  function phoneticLine(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const row = el('div', null, 'ww-phonetic-row', parent);
    if (entry.phonetic) el('span', entry.phonetic.replace(/^音标：/, '/').replace(/\/?$/, '/'), 'ww-phonetic', row);
    else if (entry.phoneticUk || entry.phoneticUs) el('span', '/' + (entry.phoneticUk || entry.phoneticUs) + '/', 'ww-phonetic', row);
    else { el('span', '音标：暂缺', 'ww-phonetic', row); return row; }
    if (entry.phoneticUk && entry.phoneticUs) el('span', '英 /' + entry.phoneticUk + '/ · 美 /' + entry.phoneticUs + '/', 'ww-phonetic ww-phonetic-detail', row);
    const speak = speakerButton(row, entry, ctx);
    if (entry.phoneticUk) {
      const us = el('button', '美', 'ww-ghost ww-speaker-alt', row);
      us.type = 'button'; us.title = '美式发音';
      us.addEventListener('click', event => { event.preventDefault(); void ctx.host.say('word', entry.word, 'us').catch(error => ctx.s?.setError?.(error.message)); });
    }
    return { row, speak };
  }
  function numberedSenses(parent, entry, el) {
    const box = el('ol', null, 'ww-sense-list', parent);
    entry.senses.forEach((sense, index) => {
      const item = el('li', null, 'ww-sense-item', box);
      el('span', String(index + 1), 'ww-sense-number', item);
      if (sense.pos) el('span', sense.pos, 'ww-sense-pos', item);
      el('span', sense.meaning, 'ww-sense-meaning', item);
    });
    return box;
  }
  function exampleList(parent, entry, el, limit = 3) {
    const rows = (Array.isArray(entry.examples) ? entry.examples : []).slice(0, limit);
    if (!rows.length) return null;
    const box = el('ul', null, 'ww-example-list', parent);
    for (const row of rows) {
      const item = el('li', null, '', box);
      el('p', row.english, 'ww-example-en', item);
      el('p', row.chinese, 'ww-example-cn', item);
    }
    return box;
  }
  function contextBlock(parent, entry, el, host, limit = 1) {
    const rows = (Array.isArray(entry.contexts) ? entry.contexts : []).slice(0, limit);
    if (!rows.length) return null;
    const box = el('div', null, 'ww-context-list', parent);
    for (const row of rows) {
      const block = el('div', null, 'ww-context', box);
      el('p', row.sentence, 'ww-context-sentence', block);
      if (row.path) {
        const link = el('button', '原文：' + row.path.split('/').pop() + (row.line ? ' · 第' + row.line + '行' : ''), 'ww-context-link', block);
        link.type = 'button';
        link.addEventListener('click', event => { event.preventDefault(); host.openSource?.(row.path); });
        link.title = row.path;
      }
    }
    return box;
  }
  // 外部词典来源：标签、例句、同根词、短语都来自在线词典，写明是哪一家、哪天补的。
  const PROVIDERS = { 'youdao-web': '有道词典（dict.youdao.com，在线）' };
  const providerName = id => PROVIDERS[id] || '在线词典（' + (id || '来源未标') + '）';
  function sourceLine(parent, entry, el) {
    if (!entry.extrasAt) return null;
    return el('p', '标签、例句、同根词来源：' + providerName(entry.extrasSource) + ' · 补全于 ' + String(entry.extrasAt).slice(0, 10), 'ww-source-line', parent);
  }
  function extrasSummary(parent, entry, el) {
    const parts = [];
    if (entry.derivatives && entry.derivatives.length) parts.push('同根词 ' + entry.derivatives.reduce((n, group) => n + group.words.length, 0) + ' 个');
    if (entry.phrases && entry.phrases.length) parts.push('短语 ' + entry.phrases.length + ' 条');
    if (entry.etymology) parts.push('有词源说明');
    if (!parts.length) return null;
    const box = el('details', null, 'ww-extras', parent);
    el('summary', parts.join(' · '), '', box);
    if (entry.etymology) el('p', entry.etymology, 'ww-etymology', box);
    for (const group of (entry.derivatives || []).slice(0, 4)) {
      const row = el('p', null, 'ww-deriv-row', box);
      if (group.pos) el('span', group.pos, 'ww-sense-pos', row);
      el('span', group.words.map(item => item.word + (item.tran ? '（' + item.tran + '）' : '')).join('；'), 'ww-deriv-list', row);
    }
    for (const phrase of (entry.phrases || []).slice(0, 6)) {
      const row = el('p', null, 'ww-phrase-row', box);
      el('strong', phrase.english, '', row); el('span', phrase.chinese, '', row);
    }
    return box;
  }
  // ---------- 复习卡：题面装饰（不能提前泄露释义） ----------
  function answerDecor(parent, entry, mode, ctx) {
    const { el } = make(parent.ownerDocument);
    const head = el('div', null, 'ww-card-head', parent);
    if (mode === 'recognition') {
      el('h2', entry.word, 'ww-prompt', head);
      const side = el('div', null, 'ww-card-head-side', head);
      speakerButton(side, entry, ctx);
      phoneticLine(side, entry, ctx);
    }
    tagRow(head, entry, el);
    return head;
  }
  function revealDetails(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const box = el('div', null, 'ww-reveal-details', parent);
    numberedSenses(box, entry, el);
    exampleList(box, entry, el);
    extrasSummary(box, entry, el);
    sourceLine(box, entry, el);
    return box;
  }
  function resultDetails(parent, entry, ctx, limit = 2) {
    const { el } = make(parent.ownerDocument);
    numberedSenses(parent, entry, el);
    exampleList(parent, entry, el, limit);
    contextBlock(parent, entry, el, ctx.host, 1);
    sourceLine(parent, entry, el);
    return parent;
  }
  // ---------- 词典补全按钮（显式点击即同意发送单词） ----------
  function enrichButton(parent, entry, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const button = el('button', entry.extrasAt ? '更新标签与例句' : '补全标签与例句', 'ww-ghost ww-enrich', parent);
    button.type = 'button';
    button.title = '向有道词典（dict.youdao.com，在线）发送这个单词，补全考试标签、双语例句、同根词；点击才会联网';
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!ctx.host.enrichWord) return;
      button.disabled = true; button.textContent = '查询中…';
      try {
        const extras = await ctx.host.enrichWord(entry.word);
        await ctx.host.saveExtras(entry.id, extras);
        button.textContent = '已补全';
      } catch (error) {
        button.textContent = entry.extrasAt ? '更新标签与例句' : '补全标签与例句';
        ctx.s?.setError?.(error.message || String(error));
      } finally { button.disabled = false; }
    });
    return button;
  }
  // ---------- 内容库筛选 ----------
  function filterBar(parent, state, screen, ctx) {
    const { el } = make(parent.ownerDocument);
    const bar = el('div', null, 'ww-filter-bar', parent);
    const chip = (label, active, onClick, count, into = bar) => {
      const node = el('button', null, 'ww-filter-chip' + (active ? ' ww-filter-on' : ''), into);
      node.type = 'button';
      node.appendChild(docText(node, label));
      if (count != null) el('span', String(count), 'ww-filter-count', node);
      node.addEventListener('click', onClick);
      node.setAttribute('aria-pressed', String(active));
      return node;
    };
    const entries = state.entries;
    const status = screen.libStatus || 'all';
    const statuses = [['all', '全部', entries.length], ['due', '到期', null], ['learning', '已开始', null], ['new', '未开始', null], ['starred', '已收藏', null], ['context', '有原文', null]];
    for (const [key, label, count] of statuses) chip(label, status === key, () => { screen.libStatus = key; screen.libLimit = 40; ctx.rerender(); }, count);
    // 词性筛选：按第一义项，最多 8 类。
    const posCounts = new Map();
    for (const entry of entries) { const label = Insights.posOf(entry); if (!label) continue; posCounts.set(label, (posCounts.get(label) || 0) + 1); }
    const topPos = [...posCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (topPos.length) {
      const row = el('div', null, 'ww-filter-row', parent);
      el('span', '词性', 'ww-filter-label', row);
      for (const [label, count] of topPos) chip(label + ' ' + count, screen.libPos === label, () => {
        screen.libPos = screen.libPos === label ? '' : label; screen.libLimit = 40; ctx.rerender();
      }, null, row);
    }
    return bar;
  }
  function docText(node, value) { return node.ownerDocument.createTextNode(value); }
  // ---------- 词条行：展开显示例句与上下文 ----------
  function rowDetails(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    if (!entry.examples?.length && !entry.contexts?.length && !entry.tags?.length) return null;
    const box = el('details', null, 'ww-row-details', parent);
    el('summary', ['例句', '标签', '原文'].filter((_, i) => [entry.examples?.length, entry.tags?.length, entry.contexts?.length][i]).join(' · '), '', box);
    tagRow(box, entry, el);
    exampleList(box, entry, el, 3);
    contextBlock(box, entry, el, ctx.host, 2);
    sourceLine(box, entry, el);
    return box;
  }
  // 星标按钮
  function starButton(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const node = el('button', entry.starred ? '★' : '☆', 'ww-star' + (entry.starred ? ' ww-star-on' : ''), parent);
    node.type = 'button';
    node.setAttribute('aria-label', entry.starred ? '取消收藏 ' + entry.word : '收藏 ' + entry.word);
    node.setAttribute('aria-pressed', String(entry.starred === true));
    node.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      node.disabled = true;
      try { await ctx.host.toggleStar(entry.id); ctx.rerender?.(); } catch (error) { ctx.s?.setError?.(error.message); }
      finally { node.disabled = false; }
    });
    return node;
  }
  // ---------- 智能看板 ----------
  function renderBoard(parent, state, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const board = el('section', null, 'ww-board', parent);
    board.setAttribute('aria-label', '智能看板');
    const stats = Insights.dashboard(state, options);
    const leeches = Insights.leeches(state, { threshold: options.leechThreshold || 3 });
    // 顶部“已学习”：累计 / 天数 / 今日，与参考图同一行排开。
    const top = el('div', null, 'ww-board-summary', board);
    el('h2', '已学习', 'ww-board-title', top);
    const figures = el('div', null, 'ww-board-figures', top);
    const tile = (label, value, cls) => { const box = el('div', null, 'ww-board-tile ' + cls, figures); el('strong', value, '', box); el('span', label, '', box); };
    tile('累计', stats.entries, 'ww-tile-total');
    tile('天数', stats.activeDays, 'ww-tile-days');
    tile('今日', stats.todayAttempts, 'ww-tile-today');
    // 原学习足迹的热图挪进看板，紧跟在“已学习”下面。
    if (options.heat) {
      const heat = el('section', null, 'ww-board-section ww-board-heat', board);
      heat.appendChild(options.heat);
    }
    const pressure = el('section', null, 'ww-board-section', board);
    el('h3', '今天的压力', '', pressure);
    const row = el('div', null, 'ww-pressure-row', pressure);
    const cell = (label, value, hint) => { const box = el('div', null, 'ww-pressure-cell', row); el('strong', value, '', box); el('span', label, '', box); if (hint) el('small', hint, '', box); };
    cell('今日待复习', stats.dueTotal, '认词 ' + stats.due.recognition + ' · 默写 ' + stats.due.spelling);
    cell('每日新词上限', stats.newLimit === 0 ? '不限' : stats.newLimit, '未开始 ' + Math.min(stats.newWords.recognition, stats.newWords.spelling) + ' 个');
    el('p', '未来 7 天到期压力', 'ww-upcoming-title', pressure);
    const upcoming = el('div', null, 'ww-upcoming', pressure);
    const max = Math.max(1, ...stats.upcoming.map(row => row.count));
    for (const day of stats.upcoming) {
      const col = el('div', null, 'ww-upcoming-col', upcoming);
      col.title = day.day + '：' + day.count + ' 张卡到期';
      el('span', day.count, 'ww-upcoming-count', col);
      const track = el('div', null, 'ww-upcoming-bar', col);
      const fill = el('span', null, '', track); fill.style.height = (day.count ? Math.max(6, Math.round((day.count / max) * 100)) : 0) + '%';
      el('small', day.day.slice(5), 'ww-upcoming-day', col);
    }
    // 顽固词
    const stubborn = el('section', null, 'ww-board-section', board);
    const head = el('div', null, 'ww-board-head', stubborn);
    el('h3', '顽固词 · 遗忘 ' + leeches.threshold + ' 次以上', '', head);
    if (ctx.openAssistant) {
      const ask = el('button', '请 AI 分析今天', 'ww-ghost', head);
      ask.type = 'button';
      ask.addEventListener('click', () => ctx.openAssistant?.(stats, leeches));
    }
    if (!leeches.rows.length) el('p', '暂时没有达到阈值的词。答错与补练都计入次数，只作提醒，不代表掌握程度。', 'ww-empty', stubborn);
    else {
      const list = el('div', null, 'ww-leech-list', stubborn);
      for (const row of leeches.rows.slice(0, 30)) {
        const item = el('button', null, 'ww-leech', list); item.type = 'button';
        item.setAttribute('aria-label', row.word + '：遗忘 ' + row.lapses + ' 次');
        el('span', row.word, 'ww-leech-word', item);
        tagRow(item, { tags: (state.entries.find(entry => entry.id === row.id) || {}).tags || [] }, el);
        el('span', '遗忘 ' + row.lapses + ' 次', 'ww-leech-count', item);
        el('span', row.level, 'ww-leech-level ww-level-' + (row.level === '极高危' ? 'hot' : row.level === '高危' ? 'high' : 'watch'), item);
        item.addEventListener('click', () => ctx.startFor?.(row.id));
      }
    }
    el('p', leeches.note + ' ' + stats.note, 'ww-note', stubborn);
    // 图谱
    const graphSection = el('section', null, 'ww-board-section', board);
    board.destroy = renderGraph(graphSection, state, ctx, el);
    about(parent, el, ['看板只读：所有数字从现有作答记录与词条现算，不写入任何数据。', '学习日按本地 04:00 换日；未来 7 天压力按已有到期日统计。']);
    return board;
  }
  function about(parent, el, lines) {
    const wrap = el('details', null, 'ww-about', parent);
    el('summary', '说明', '', wrap);
    for (const line of lines) el('p', line, '', wrap);
    return wrap;
  }
  function renderGraph(parent, state, ctx, el) {
    const doc = parent.ownerDocument;
    const head = el('div', null, 'ww-board-head', parent);
    const model = Lexigraph.graph(state, { limit: 180 });
    const title = el('div', null, 'ww-graph-title', head);
    el('h3', '词汇知识图谱', '', title);
    const status = el('p', null, 'ww-graph-stats', title);
    el('span', null, 'ww-graph-dot', status);
    status.appendChild(doc.createTextNode('图谱就绪 · ' + model.stats.nodes + ' 节点 ' + model.stats.edges + ' 关系'));
    const tools = el('div', null, 'ww-graph-tools', head);
    const full = el('button', '全屏', 'ww-ghost', tools); full.type = 'button';
    // 批量补全入口：只有还有未补全的词时才出现。
    const missing = state.entries.filter(entry => !entry.extrasAt).length;
    if (missing && ctx.batchEnrich && ctx.host.enrichWord) {
      const batch = ctx.batch();
      const box = el('div', null, 'ww-batch', parent);
      const line = el('p', null, 'ww-batch-status', box);
      const describe = row => row.running ? '正在补全 ' + (row.done + row.failed) + ' / ' + row.total + '（成功 ' + row.done + '，跳过 ' + row.failed + '）'
        : missing + ' 个词还没有考试标签与例句；补全后会按标签聚成簇。数据来自有道词典（在线），点开始才联网。' + (row.message ? ' ' + row.message : '');
      line.textContent = describe(batch);
      const go = el('button', batch.running ? '停止' : '批量补全（' + missing + ' 个）', batch.running ? 'ww-ghost' : 'ww-primary', box); go.type = 'button';
      go.title = '会逐个向有道词典（dict.youdao.com，在线）发送单词（约每秒 1 个），每 20 个合并保存一次；可随时停止';
      go.addEventListener('click', () => {
        if (ctx.batch().running) { ctx.stopBatch(); go.disabled = true; go.textContent = '正在停止…'; return; }
        go.textContent = '停止'; go.className = 'ww-ghost';
        void ctx.batchEnrich(row => { if (line.isConnected) line.textContent = describe(row); });
      });
    }
    const wrap = el('div', null, 'ww-graph-wrap', parent);
    if (!model.nodes.length) { full.disabled = true; el('p', '还没有词条可作图；收录词条后即可查看。标签、同根词与短语仅在已有相应数据时显示。', 'ww-empty', wrap); return () => {}; }
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ww-graph'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '词汇知识图谱：' + model.stats.tags + ' 个标签枢纽，' + model.stats.words + ' 个单词');
    const view = { x: 0, y: 0, scale: 1 };
    const apply = () => {
      const size = 1.44 * view.scale;
      svg.setAttribute('viewBox', (view.x - size / 2) + ' ' + (view.y - size / 2) + ' ' + size + ' ' + size);
    };
    apply();
    const edgeLayer = doc.createElementNS(NS, 'g'), nodeLayer = doc.createElementNS(NS, 'g'), labelLayer = doc.createElementNS(NS, 'g');
    svg.append(edgeLayer, nodeLayer, labelLayer);
    const byId = new Map(model.nodes.map(node => [node.id, node]));
    const lines = [], circles = new Map(), neighbours = new Map(model.nodes.map(node => [node.id, []]));
    for (const edge of model.edges) {
      const a = byId.get(edge.a), b = byId.get(edge.b);
      if (!a || !b) continue;
      const line = doc.createElementNS(NS, 'line');
      line.setAttribute('x1', a.x); line.setAttribute('y1', a.y); line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
      line.setAttribute('class', 'ww-graph-edge'); edgeLayer.appendChild(line);
      lines.push({ line, edge });
      neighbours.get(edge.a).push({ id: edge.b, edge }); neighbours.get(edge.b).push({ id: edge.a, edge });
    }
    let drag = null, dragged = false, releaseTimer = null, destroyed = false;
    const radius = node => node.kind === 'tag' ? 0.014 : node.kind === 'core' ? 0.0085 : 0.0062;
    for (const node of model.nodes) {
      const circle = doc.createElementNS(NS, 'circle');
      circle.setAttribute('cx', node.x); circle.setAttribute('cy', node.y); circle.setAttribute('r', radius(node));
      circle.setAttribute('class', 'ww-graph-node ww-graph-' + node.kind);
      const tip = doc.createElementNS(NS, 'title');
      tip.textContent = node.label + (node.tran ? '：' + node.tran : '') + (node.kind === 'tag' ? '（' + node.degree + ' 个词）' : '');
      circle.appendChild(tip); nodeLayer.appendChild(circle);
      circles.set(node.id, circle);
      // 每种节点均提供等价的键盘关系入口。
      circle.setAttribute('tabindex', '0');
      circle.setAttribute('role', 'button');
      circle.setAttribute('aria-label', '查看关系：' + node.label);
      circle.addEventListener('click', event => { event.stopPropagation(); if (!dragged) choose(node.id); });
      circle.addEventListener('keydown', event => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); choose(node.id); } });
      // 只给枢纽标字（与参考图一致）；单词在悬停时显示。
      if (node.kind === 'tag') {
        const label = doc.createElementNS(NS, 'text');
        label.setAttribute('x', node.x); label.setAttribute('y', node.y + radius(node) + 0.022);
        label.setAttribute('class', 'ww-graph-label'); label.textContent = node.label;
        labelLayer.appendChild(label);
      }
    }
    // 拖动平移、滚轮/按钮缩放；只改视口，不改数据。
    const toUnits = pixels => pixels * (1.44 * view.scale) / Math.max(1, svg.getBoundingClientRect().width);
    svg.addEventListener('pointerdown', event => {
      if (drag || (event.button != null && event.button !== 0)) return;
      if (releaseTimer != null) doc.defaultView.clearTimeout(releaseTimer);
      releaseTimer = null;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }; dragged = false;
    });
    svg.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const mx = event.clientX - drag.x, my = event.clientY - drag.y;
      if (!dragged && Math.abs(mx) + Math.abs(my) > 4) {
        dragged = true;
        svg.setPointerCapture?.(event.pointerId);
      }
      if (!dragged) return;
      view.x = drag.vx - toUnits(mx); view.y = drag.vy - toUnits(my); apply();
    });
    const release = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const id = drag.id; drag = null;
      if (svg.hasPointerCapture?.(id)) svg.releasePointerCapture(id);
      // The synthetic click follows pointerup: keep the drag guard until it has passed.
      releaseTimer = doc.defaultView.setTimeout(() => { dragged = false; releaseTimer = null; }, 0);
    };
    svg.addEventListener('pointerup', release); svg.addEventListener('pointercancel', release); svg.addEventListener('lostpointercapture', release);
    svg.addEventListener('pointerleave', event => { if (!dragged) release(event); });
    const zoom = factor => { view.scale = Math.min(3, Math.max(0.25, view.scale * factor)); apply(); };
    svg.addEventListener('wheel', event => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.12 : 0.89); }, { passive: false });
    wrap.appendChild(svg);
    // 关系面板：紧跟在图下面；没选中时给一句操作提示。
    const detail = el('div', null, 'ww-graph-detail', parent);
    detail.setAttribute('aria-live', 'polite');
    const REL = { tag: '同属考试标签', derived: '同根/派生', phrase: '常用短语' };
    let chosen = '';
    function choose(id) {
      if (destroyed) return;
      chosen = id && chosen !== id ? id : '';
      const focus = new Set(chosen ? [chosen, ...neighbours.get(chosen).map(row => row.id)] : []);
      for (const [nodeId, circle] of circles) {
        circle.classList.toggle('ww-graph-dim', Boolean(chosen) && !focus.has(nodeId));
        circle.classList.toggle('ww-graph-chosen', nodeId === chosen);
      }
      for (const { line, edge } of lines) {
        const on = chosen && (edge.a === chosen || edge.b === chosen);
        line.classList.toggle('ww-graph-dim', Boolean(chosen) && !on);
        line.classList.toggle('ww-graph-hot', Boolean(on));
      }
      paint();
    }
    function link(parentNode, id, text) {
      const button = el('button', text, 'ww-graph-link', parentNode); button.type = 'button';
      button.addEventListener('click', () => choose(id));
      return button;
    }
    function paint() {
      detail.replaceChildren();
      const node = byId.get(chosen);
      if (!node) { el('p', '点一个圆点，查看它和哪些词相连、为什么相连；再点一次或点空白处取消。', 'ww-note', detail); return; }
      const head = el('div', null, 'ww-graph-detail-head', detail);
      el('strong', node.label, 'ww-graph-detail-word', head);
      el('span', model.kinds[node.kind] || node.kind, 'ww-tag', head);
      if (node.tran) el('p', node.tran, 'ww-graph-detail-tran', detail);
      const rows = neighbours.get(node.id);
      const group = (title, items, render) => {
        if (!items.length) return;
        const box = el('div', null, 'ww-graph-detail-group', detail);
        el('p', title + ' · ' + items.length, 'ww-graph-detail-title', box);
        const list = el('div', null, 'ww-graph-detail-list', box);
        for (const row of items.slice(0, 40)) render(list, row);
        if (items.length > 40) el('p', '另有 ' + (items.length - 40) + ' 个未展示', 'ww-note', box);
      };
      const nodeOf = row => byId.get(row.id);
      if (node.kind === 'tag') {
        group('这个标签下的词', rows.filter(row => nodeOf(row).kind === 'core'), (list, row) => link(list, row.id, nodeOf(row).label));
      } else {
        group(REL.tag, rows.filter(row => row.edge.rel === 'tag'), (list, row) => link(list, row.id, nodeOf(row).label));
        group(REL.derived + '（本词条记录）', rows.filter(row => row.edge.rel === 'derived' && row.edge.a === node.id), (list, row) => {
          const other = nodeOf(row);
          link(list, row.id, (row.edge.pos ? row.edge.pos + ' ' : '') + other.label + (other.tran ? '（' + other.tran + '）' : ''));
        });
        group(REL.phrase + '（本词条记录）', rows.filter(row => row.edge.rel === 'phrase' && row.edge.a === node.id), (list, row) => {
          const other = nodeOf(row);
          link(list, row.id, other.label + (other.tran ? '（' + other.tran + '）' : ''));
        });
        for (const [rel, title] of [['derived', '以下词条将本词列为同根/派生'], ['phrase', '以下词条收录了这个短语']]) {
          group(title, rows.filter(row => row.edge.rel === rel && row.edge.b === node.id), (list, row) => {
            const other = nodeOf(row);
            // edge.pos describes the recorded derivative (edge.b), not the source headword.
            link(list, row.id, other.label + (other.tran ? '（' + other.tran + '）' : ''));
          });
        }
        if (!rows.length) el('p', node.kind === 'core'
          ? '这个词还没有标签、同根词或短语数据。点“补全标签与例句”（或批量补全）后，这里会列出它的关系。'
          : '没有关联的已收录单词。', 'ww-note', detail);
      }
      if ((node.kind === 'core' || node.kind === 'derived') && node.entryId) {
        const practise = el('button', '练习这个词', 'ww-primary', detail); practise.type = 'button';
        practise.addEventListener('click', () => ctx.startFor?.(node.entryId));
      }
    }
    svg.addEventListener('click', () => { if (!dragged && chosen) choose(''); });
    paint();
    const legend = el('div', null, 'ww-graph-legend', wrap);
    for (const kind of ['tag', 'core', 'phrase', 'derived', 'collected']) {
      const item = el('span', null, '', legend);
      el('i', null, 'ww-graph-swatch ww-graph-' + kind, item);
      item.appendChild(doc.createTextNode(model.kinds[kind]));
    }
    const zoomRow = el('div', null, 'ww-graph-zoom', wrap);
    for (const [label, factor, name] of [['＋', 0.8, '放大'], ['－', 1.25, '缩小'], ['重置', 0, '重置视图']]) {
      const node = el('button', label, 'ww-ghost', zoomRow); node.type = 'button'; node.setAttribute('aria-label', name);
      node.addEventListener('click', () => { if (!factor) { view.x = 0; view.y = 0; view.scale = 1; apply(); } else zoom(factor); });
    }
    // 全屏：覆盖层会盖住顶部按钮，所以层内放“退出全屏”，并支持 Esc；关系面板也搬进层里，选中词时仍看得到。
    const exit = el('button', '退出全屏', 'ww-graph-exit ww-primary', wrap); exit.type = 'button';
    let fullOn = false;
    const onEscape = event => {
      if (!destroyed && fullOn && event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); setFull(false);
      }
    };
    function setFull(on) {
      if (destroyed || fullOn === on) return;
      fullOn = on;
      wrap.classList.toggle('ww-graph-full', on);
      full.textContent = on ? '退出全屏' : '全屏';
      full.setAttribute('aria-expanded', String(on));
      if (on) { wrap.appendChild(detail); doc.addEventListener('keydown', onEscape, true); exit.focus({ preventScroll: true }); }
      else { parent.insertBefore(detail, wrap.nextSibling); doc.removeEventListener('keydown', onEscape, true); if (full.isConnected) full.focus?.({ preventScroll: true }); }
    }
    full.addEventListener('click', () => setFull(!wrap.classList.contains('ww-graph-full')));
    exit.addEventListener('click', () => setFull(false));
    el('p', model.note, 'ww-note', parent);
    return () => {
      if (destroyed) return;
      destroyed = true; fullOn = false;
      doc.removeEventListener('keydown', onEscape, true);
      if (releaseTimer != null) doc.defaultView.clearTimeout(releaseTimer);
      if (drag && svg.hasPointerCapture?.(drag.id)) svg.releasePointerCapture(drag.id);
      drag = null; dragged = false;
      wrap.classList.remove('ww-graph-full');
      // Disposal must neither resurrect detached detail DOM nor steal focus from the next screen.
    };
  }
  return { tagRow, speakerButton, phoneticLine, numberedSenses, exampleList, contextBlock, extrasSummary,
    answerDecor, revealDetails, resultDetails, enrichButton, filterBar, rowDetails, starButton, renderBoard };
});
