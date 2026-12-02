(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./learning-visuals.js'), require('./word-network.js'));
  else root.WordWorkbenchLearningVisualsUI = factory(root.WordWorkbenchLearningVisuals, root.WordWorkbenchWordNetwork);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (visuals, Network) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function render(parent, state, options = {}) {
    const doc = parent.ownerDocument;
    const el = (tag, text, into, cls) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (cls) node.className = cls;
      if (into) into.appendChild(node);
      return node;
    };
    const section = el('section', null, null, 'ww-visuals');
    section.setAttribute('aria-label', '学习足迹');
    el('h2', '学习足迹', section);
    el('p', '作答足迹与词汇关系。次数不等于掌握。', section, 'ww-visuals-intro');
    // This renderer is read-only: selection stays in this DOM and never changes state.
    if (!visuals) {
      el('p', '学习足迹模块尚未加载，无法读取记录。', section);
      parent.appendChild(section); return section;
    }
    const heat = visuals.heatmap(state, { now: options.now, weeks: 52 });
    const graph = visuals.sourceGraph(state, { maxWords: 60, maxSources: 20 });
    const heatSection = el('section', null, section, 'ww-visuals-section');
    el('h3', '近一年 · 学习足迹', heatSection);
    el('p', `${heat.totals.attempts} 次作答 · ${heat.totals.words} 个不同词 · ${heat.totals.activeDays} 个有作答的学习日`, heatSection, 'ww-visuals-stats');
    const heatFrame = el('div', null, heatSection, 'ww-visuals-heat-frame');
    const weekdays = el('div', null, heatFrame, 'ww-visuals-weekdays');
    weekdays.setAttribute('aria-hidden', 'true');
    ['一', '', '三', '', '五', '', '日'].forEach(label => el('span', label, weekdays));
    const scroll = el('div', null, heatFrame, 'ww-visuals-heat-scroll');
    const months = el('div', null, scroll, 'ww-visuals-months');
    months.setAttribute('aria-hidden', 'true');
    const grid = el('div', null, scroll, 'ww-visuals-heat');
    grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', '每日实际作答次数');
    const selectedDay = el('p', '选择一天查看记录。', heatSection, 'ww-visuals-day-detail');
    selectedDay.setAttribute('role', 'status'); selectedDay.setAttribute('aria-live', 'polite');
    const buttons = [];
    const dayControl = el('label', null, heatSection, 'ww-visuals-date-control');
    el('span', '查看日期', dayControl);
    const dayInput = el('input', null, dayControl);
    dayInput.type = 'date'; dayInput.min = heat.startDay; dayInput.max = heat.endDay;
    dayInput.setAttribute('aria-label', '选择学习日期');
    dayInput.addEventListener('change', () => { const index = heat.days.findIndex(day => day.day === dayInput.value); if (index >= 0) selectDay(index); });
    const selectDay = index => {
      const day = heat.days[index];
      dayInput.value = day.day;
      buttons.forEach((button, i) => {
        button.setAttribute('aria-pressed', String(i === index));
        button.tabIndex = i === index ? 0 : -1;
      });
      selectedDay.textContent = `${day.day}：${day.attempts} 次作答，${day.words} 个不同词。作答次数不代表掌握程度。`;
    };
    // The first partial week is padded so rows keep their real Monday–Sunday meaning.
    const firstDate = heat.days.length ? new Date(heat.days[0].day + 'T12:00:00') : null;
    const offset = firstDate ? (firstDate.getDay() + 6) % 7 : 0;
    months.style.gridTemplateColumns = `repeat(${Math.ceil((offset + heat.days.length) / 7)}, 13px)`;
    let monthKey = '';
    heat.days.forEach((day, index) => { const key = day.day.slice(0, 7); if (key !== monthKey) { const label = el('span', Number(day.day.slice(5, 7)) + '月', months); label.style.gridColumn = String(Math.floor((offset + index) / 7) + 1); monthKey = key; } });
    for (let i = 0; i < offset; i++) el('span', null, grid, 'ww-visuals-heat-pad');
    heat.days.forEach((day, index) => {
      const level = day.attempts === 0 ? 0 : day.attempts <= 2 ? 1 : day.attempts <= 5 ? 2 : day.attempts <= 10 ? 3 : 4;
      const button = el('button', null, grid, `ww-visuals-day ww-visuals-level-${level}`);
      button.type = 'button';
      button.setAttribute('aria-label', `${day.day}，${day.attempts} 次作答，${day.words} 个不同词`);
      button.setAttribute('aria-pressed', 'false');
      button.title = `${day.day} · ${day.attempts} 次作答`;
      button.addEventListener('click', () => selectDay(index));
      button.addEventListener('keydown', event => {
        const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (delta == null) return;
        event.preventDefault();
        const next = Math.max(0, Math.min(buttons.length - 1, index + delta));
        buttons[next].focus(); selectDay(next);
      });
      buttons.push(button);
    });
    const legend = el('div', null, heatSection, 'ww-visuals-legend');
    ['0 次', '1–2 次', '3–5 次', '6–10 次', '11 次及以上'].forEach((text, i) => {
      const item = el('span', null, legend);
      const swatch = el('i', null, item, `ww-visuals-level-${i}`); swatch.setAttribute('aria-hidden', 'true');
      el('span', text, item);
    });
    if (buttons.length) selectDay(heat.days.length - 1);
    if (!heat.totals.attempts) el('p', '这段时间没有实际作答记录；导入词条不会制造热图记录。', heatSection, 'ww-visuals-empty');
    const metricDetails = el('details', null, heatSection, 'ww-visuals-alternative');
    el('summary', '统计口径与未计入记录', metricDetails);
    el('p', heat.note || '仅统计当前物化 events 中的有效作答，不代表全历史学习记录；旧评分与导入不计入。', metricDetails, 'ww-visuals-note');
    if (heat.excluded) {
      const excluded = heat.excluded;
      el('p', `未计入：无效记录 ${excluded.invalid || 0} 条，重复记录 ${excluded.duplicate || 0} 条，未来记录 ${excluded.future || 0} 条，窗口外记录 ${excluded.outsideWindow || 0} 条。窗口外不表示记录被删除。`, metricDetails, 'ww-visuals-note');
    }

    const graphSection = el('section', null, section, 'ww-visuals-section');
    el('h3', '词汇图谱', graphSection);
    el('p', '蓝点是词，灰点是来源；连线只代表已有来源记录，不表示同义或掌握。', graphSection, 'ww-visuals-note');
    if (graph.truncated) el('p', `图已截限，另有 ${graph.omittedWords} 个词、${graph.omittedSources} 个来源未展示；此图不是全部词库。`, graphSection, 'ww-visuals-note');
    if (!graph.nodes.length) {
      el('p', '暂无可展示的词与来源关联；不会补入演示词或推断关系。', graphSection, 'ww-visuals-empty');
      parent.appendChild(section); scroll.scrollLeft = scroll.scrollWidth; return section;
    }
    const graphScroll = el('div', null, graphSection, 'ww-visuals-network');
    const words = graph.nodes.filter(n => n.type === 'word'), sources = graph.nodes.filter(n => n.type === 'source');
    let network = null;
    const detail = el('div', null, graphSection, 'ww-visuals-node-detail');
    detail.setAttribute('aria-live', 'polite'); detail.setAttribute('aria-atomic', 'true');
    const controls = [];
    const evidenceText = evidence => {
      if (typeof evidence === 'string') return evidence;
      if (!evidence || typeof evidence !== 'object') return '来源内容未记录';
      if (evidence.text) return evidence.text;
      return [evidence.path || '路径未记录', evidence.line != null ? `行 ${evidence.line}` : '', evidence.date || '',
        Array.isArray(evidence.originalLinks) ? evidence.originalLinks.join('、') : ''].filter(Boolean).join(' · ');
    };
    function selectNode(node) {
      while (detail.firstChild) detail.removeChild(detail.firstChild);
      el('h4', node.label, detail, node.type === 'word' ? 'ww-visuals-word' : 'ww-visuals-source');
      if (node.type === 'word') {
        const senses = Array.isArray(node.senses) ? node.senses : [];
        if (!senses.length) el('p', '未记录词义。', detail, 'ww-visuals-meaning');
        else senses.forEach(s => el('p', typeof s === 'string' ? s : [s.pos, s.meaning].filter(Boolean).join(' '), detail, 'ww-visuals-meaning'));
      }
      const edges = graph.edges.filter(edge => edge.from === node.id || edge.to === node.id);
      el('p', edges.length ? '展示范围内的来源证据：' : '展示范围内没有来源连线。', detail, 'ww-visuals-note');
      const list = el('ul', null, detail);
      edges.forEach(edge => {
        const peer = graph.nodes.find(n => n.id === (edge.from === node.id ? edge.to : edge.from));
        const item = el('li', null, list);
        el('strong', peer ? peer.label : '关联记录', item);
        const evidence = el('ul', null, item);
        (edge.evidence || []).forEach(row => el('li', evidenceText(row), evidence));
      });
      controls.forEach(({ id, control }) => control.setAttribute('aria-pressed', String(id === node.id)));
      if (network) network.select(node.id);
    }
    if (Network) network = Network.mount(graphScroll, graph, {onSelect: selectNode});
    else el('p', '图谱模块尚未加载。', graphScroll);
    el('p', '点选节点查看词义与来源证据。', detail, 'ww-visuals-note');
    const alternative = el('details', null, graphSection, 'ww-visuals-alternative');
    alternative.open = false;
    el('summary', '词与来源列表（与图等价，可触控与键盘操作）', alternative);
    el('p', '最多展示60词与20来源。仅显示已有来源标记，未读取来源正文，不自动打开路径。', alternative, 'ww-visuals-note');
    [words, sources].forEach((nodes, column) => {
      el('h4', column ? '来源' : '词', alternative);
      const list = el('ul', null, alternative, 'ww-visuals-node-list');
      nodes.forEach(node => {
        const li = el('li', null, list);
        const button = el('button', node.label, li, `ww-visuals-${node.type}`);
        button.type = 'button'; button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => selectNode(node));
        controls.push({ id: node.id, control: button });
      });
    });

    parent.appendChild(section);
    scroll.scrollLeft = scroll.scrollWidth;
    section.destroy = () => network?.destroy();
    return section;
  }
  return { render };
});
