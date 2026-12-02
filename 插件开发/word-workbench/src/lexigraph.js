/* 词汇知识图谱：只用本地已有数据构图（词条、考试标签、已存进词条的同根词/短语），不联网、不调 LLM。
   形态对齐参考图：蓝色枢纽（考试标签）外围一圈橙色单词，单词再带绿色短语、紫色同根词。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WordWorkbenchLexigraph = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const NODE_KINDS = Object.freeze({ tag: '考试标签（枢纽）', core: '已收录单词', derived: '同根/派生（已收录）', collected: '同根/派生（未收录）', phrase: '常用短语' });
  const LIMITS = Object.freeze({ words: 220, derivedPerWord: 4, phrasesPerWord: 3, iterations: 140 });
  // 考试标签的枢纽优先级：越基础的越先占用，避免所有词都挤到最宽泛的标签上。
  const TAG_ORDER = ['CET4', 'CET6', '考研', 'IELTS', 'TOEFL', 'GRE', 'GMAT', 'SAT', '高中', '初中', '商务英语'];
  function hash(text) {
    let value = 2166136261;
    for (const char of String(text)) value = Math.imul(value ^ char.codePointAt(0), 16777619) >>> 0;
    return value;
  }
  const unit = (id, salt) => (hash(id + '#' + salt) % 100000) / 100000;
  function primaryTag(tags) {
    const list = Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string' && tag) : [];
    if (!list.length) return '';
    return list.slice().sort((a, b) => {
      const ia = TAG_ORDER.indexOf(a), ib = TAG_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    })[0];
  }
  // 确定性力导向布局（Fruchterman–Reingold 简化版）：同一份数据每次画出来一致。
  function layout(nodes, edges, iterations) {
    const n = nodes.length;
    if (!n) return;
    const index = new Map(nodes.map((node, i) => [node.id, i]));
    const xs = new Float64Array(n), ys = new Float64Array(n), dx = new Float64Array(n), dy = new Float64Array(n);
    // 初始位置：枢纽放在大圆上，其余点先贴近自己的枢纽，收敛更快也更稳定。
    const hubs = nodes.filter(node => node.kind === 'tag');
    hubs.forEach((hub, i) => {
      const angle = (i / Math.max(1, hubs.length)) * Math.PI * 2 + 0.3;
      const k = index.get(hub.id); xs[k] = Math.cos(angle) * 0.5; ys[k] = Math.sin(angle) * 0.5;
    });
    nodes.forEach((node, k) => {
      if (node.kind === 'tag') return;
      const anchor = node.hub && index.has(node.hub) ? index.get(node.hub) : -1;
      const angle = unit(node.id, 'a') * Math.PI * 2, radius = 0.05 + unit(node.id, 'r') * 0.15;
      xs[k] = (anchor >= 0 ? xs[anchor] : 0) + Math.cos(angle) * radius;
      ys[k] = (anchor >= 0 ? ys[anchor] : 0) + Math.sin(angle) * radius;
    });
    const area = 1, ideal = Math.sqrt(area / n) * 0.75;
    const links = edges.map(edge => [index.get(edge.a), index.get(edge.b)]).filter(([a, b]) => a != null && b != null);
    let temperature = 0.1;
    for (let step = 0; step < iterations; step++) {
      dx.fill(0); dy.fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let ox = xs[i] - xs[j], oy = ys[i] - ys[j];
        let d2 = ox * ox + oy * oy;
        if (d2 < 1e-9) { ox = (unit(nodes[i].id, j) - 0.5) * 1e-3; oy = (unit(nodes[j].id, i) - 0.5) * 1e-3; d2 = ox * ox + oy * oy + 1e-9; }
        const force = (ideal * ideal) / d2;
        dx[i] += ox * force; dy[i] += oy * force; dx[j] -= ox * force; dy[j] -= oy * force;
      }
      for (const [a, b] of links) {
        const ox = xs[a] - xs[b], oy = ys[a] - ys[b], d = Math.sqrt(ox * ox + oy * oy) || 1e-6;
        const force = d / ideal;
        dx[a] -= ox * force; dy[a] -= oy * force; dx[b] += ox * force; dy[b] += oy * force;
      }
      // 向心力：孤立点不会飘出画面。
      for (let i = 0; i < n; i++) { dx[i] -= xs[i] * 0.6; dy[i] -= ys[i] * 0.6; }
      for (let i = 0; i < n; i++) {
        const length = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1e-9, move = Math.min(length, temperature);
        xs[i] += (dx[i] / length) * move; ys[i] += (dy[i] / length) * move;
      }
      temperature = Math.max(0.002, temperature * 0.965);
    }
    // 归一化到 [-0.62, 0.62]，保持纵横比。
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minY = Math.min(minY, ys[i]); maxY = Math.max(maxY, ys[i]); }
    const span = Math.max(maxX - minX, maxY - minY, 1e-6), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    nodes.forEach((node, i) => {
      node.x = Math.round(((xs[i] - cx) / span) * 1.24 * 10000) / 10000;
      node.y = Math.round(((ys[i] - cy) / span) * 1.24 * 10000) / 10000;
    });
  }
  function graph(state, options = {}) {
    const limit = Number.isSafeInteger(options.limit) ? Math.max(10, Math.min(LIMITS.words, options.limit)) : LIMITS.words;
    const iterations = Number.isSafeInteger(options.iterations) ? Math.max(0, Math.min(400, options.iterations)) : LIMITS.iterations;
    const allEntries = state && state.entries ? state.entries : [];
    const entries = allEntries.slice().sort((a, b) => a.word.localeCompare(b.word)).slice(0, limit);
    const known = new Map(allEntries.map(entry => [entry.word.toLowerCase(), entry]));
    const nodes = new Map(), edges = new Map();
    const addNode = (id, label, kind, extra = {}) => {
      if (!nodes.has(id)) nodes.set(id, { id, label, kind, ...extra });
      return nodes.get(id);
    };
    // rel: tag=同属考试标签；derived=同根/派生；phrase=常用短语。pos 只在同根词上有（词性）。
    const addEdge = (a, b, rel, pos) => {
      if (a === b) return;
      const key = a < b ? a + '\u0000' + b : b + '\u0000' + a;
      if (!edges.has(key)) edges.set(key, { a, b, rel, pos: pos || '' });
    };
    for (const entry of entries) {
      const tag = primaryTag(entry.tags), coreId = 'w:' + entry.id;
      const hub = tag ? 't:' + tag : '';
      if (hub) addNode(hub, tag, 'tag');
      addNode(coreId, entry.word, 'core', { entryId: entry.id, hub, tran: (entry.senses && entry.senses[0] && entry.senses[0].meaning) || '' });
      if (hub) addEdge(hub, coreId, 'tag');
    }
    for (const entry of entries) {
      const coreId = 'w:' + entry.id;
      let used = 0;
      for (const group of entry.derivatives || []) for (const item of group.words || []) {
        if (used >= LIMITS.derivedPerWord || !item || !item.word) continue;
        const other = known.get(String(item.word).toLowerCase());
        const id = other ? 'w:' + other.id : 'd:' + String(item.word).toLowerCase();
        if (!other) addNode(id, item.word, 'collected', { hub: coreId, tran: item.tran || '' });
        else if (!nodes.has(id)) addNode(id, other.word, 'derived', { entryId: other.id, hub: coreId, tran: (other.senses && other.senses[0] && other.senses[0].meaning) || item.tran || '' });
        addEdge(coreId, id, 'derived', group.pos || ''); used++;
      }
      for (const phrase of (entry.phrases || []).slice(0, LIMITS.phrasesPerWord)) {
        if (!phrase || !phrase.english) continue;
        const id = 'p:' + phrase.english.toLowerCase();
        addNode(id, phrase.english, 'phrase', { hub: coreId, tran: phrase.chinese || '' });
        addEdge(coreId, id, 'phrase');
      }
    }
    const list = [...nodes.values()], resultEdges = [...edges.values()];
    layout(list, resultEdges, iterations);
    const degree = new Map(list.map(node => [node.id, 0]));
    for (const edge of resultEdges) { degree.set(edge.a, degree.get(edge.a) + 1); degree.set(edge.b, degree.get(edge.b) + 1); }
    const resultNodes = list.map(node => ({ ...node, degree: degree.get(node.id) || 0 }));
    const count = kind => resultNodes.filter(node => node.kind === kind).length;
    return { nodes: resultNodes, edges: resultEdges, kinds: NODE_KINDS,
      stats: { words: count('core'), derived: count('derived') + count('collected'), collected: count('collected'),
        phrases: count('phrase'), tags: count('tag'), nodes: resultNodes.length, edges: resultEdges.length },
      empty: count('core') === 0,
      note: (allEntries.length > limit ? '当前显示按字母排序的前 ' + limit + ' 个词及其关系，不是全词库。' : '') + '枢纽是词条的首个考试标签；每词最多显示 ' + LIMITS.derivedPerWord + ' 个同根词和 ' + LIMITS.phrasesPerWord + ' 个短语，来自有道词典（在线）补全后存进词条的数据。连线只表示“同标签/同根/短语”，不表示语义远近或掌握程度。' };
  }
  return { graph, hash, primaryTag, NODE_KINDS, LIMITS };
});
