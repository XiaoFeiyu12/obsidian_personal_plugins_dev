(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.WordWorkbenchWordNetwork = factory();
})(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // Bounded, deterministic spring/charge simulation. Only the local position copies
  // are changed; graph nodes, edges and their evidence remain untouched.
  function layout(nodes, edges) {
    nodes.forEach((n, i) => {
      const angle = i * 2.399963229728653, r = 28 + 23 * Math.sqrt(i);
      n.x = Math.cos(angle) * r; n.y = Math.sin(angle) * r;
      n.vx = 0; n.vy = 0;
    });
    for (let step = 0; step < 320; step++) {
      const forces = nodes.map(n => ({ x: -n.x * 0.009, y: -n.y * 0.009 }));
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y;
        const distance = Math.max(10, Math.hypot(dx, dy));
        const force = Math.min(12, 1900 / (distance * distance));
        const fx = dx / distance * force, fy = dy / distance * force;
        forces[i].x += fx; forces[i].y += fy;
        forces[j].x -= fx; forces[j].y -= fy;
      }
      edges.forEach(e => {
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const force = (distance - 90) * 0.022;
        const fx = dx / distance * force, fy = dy / distance * force;
        forces[e.a.index].x += fx; forces[e.a.index].y += fy;
        forces[e.b.index].x -= fx; forces[e.b.index].y -= fy;
      });
      nodes.forEach((n, i) => {
        n.vx = (n.vx + forces[i].x) * 0.7; n.vy = (n.vy + forces[i].y) * 0.7;
        n.x += clamp(n.vx, -9, 9); n.y += clamp(n.vy, -9, 9);
      });
    }
    nodes.forEach(n => { n.initialX = n.x; n.initialY = n.y; });
  }

  function mount(parent, graph, options = {}) {
    const doc = parent.ownerDocument, win = doc.defaultView;
    const root = doc.createElement('div'); root.className = 'ww-word-network';
    parent.appendChild(root);
    const listeners = [], pointers = new Map();
    let dead = false, gesture = null, selected = null, sized = false, width = 760, height = 400;
    let scale = 1, tx = width / 2, ty = height / 2;
    const listen = (el, type, fn, opts) => {
      el.addEventListener(type, fn, opts);
      listeners.push(() => el.removeEventListener(type, fn, opts));
    };
    function svgEl(tag, attrs, into, value) {
      const el = doc.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(k => el.setAttribute(k, String(attrs[k])));
      if (value !== undefined) el.textContent = String(value);
      (into || svg).appendChild(el); return el;
    }
    const toolbar = doc.createElement('div'); toolbar.className = 'ww-word-network-toolbar';
    toolbar.setAttribute('role', 'group'); toolbar.setAttribute('aria-label', '图谱视图控制');
    root.appendChild(toolbar);
    const svg = doc.createElementNS(NS, 'svg');
    svg.classList.add('ww-word-network-canvas');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', '词与来源自由网络。拖动节点或空白，滚轮缩放；方向键切换节点，Shift 加方向键移动节点。');
    root.appendChild(svg);
    svgEl('title', {}, svg, '词与来源：连线仅表示已有来源记录，不表示语义或掌握情况');
    const scene = svgEl('g', { class: 'ww-word-network-scene' });
    const edgeLayer = svgEl('g', { class: 'ww-word-network-edges', 'aria-hidden': 'true' }, scene);
    const nodeLayer = svgEl('g', { class: 'ww-word-network-nodes' }, scene);
    const seen = new Set();
    const nodes = (Array.isArray(graph?.nodes) ? graph.nodes : []).filter(n => {
      if (!n || seen.has(n.id)) return false;
      seen.add(n.id); return true;
    }).slice(0, 80).map((data, index) => ({ data, id: data.id, index }));
    const byId = new Map(nodes.map(n => [n.id, n]));
    const edges = (Array.isArray(graph?.edges) ? graph.edges : []).filter(e => byId.has(e.from) && byId.has(e.to))
      .map(data => ({ data, a: byId.get(data.from), b: byId.get(data.to) }));
    layout(nodes, edges);
    edges.forEach(e => { e.el = svgEl('line', { class: 'ww-word-network-edge', 'vector-effect': 'non-scaling-stroke' }, edgeLayer); });
    function paint() {
      scene.setAttribute('transform', `translate(${tx} ${ty}) scale(${scale})`);
      nodes.forEach(n => n.el?.setAttribute('transform', `translate(${n.x} ${n.y})`));
      edges.forEach(e => {
        e.el.setAttribute('x1', e.a.x); e.el.setAttribute('y1', e.a.y);
        e.el.setAttribute('x2', e.b.x); e.el.setAttribute('y2', e.b.y);
      });
    }
    function highlight(n) {
      const neighbors = new Set(n ? [n.id] : nodes.map(row => row.id));
      edges.forEach(e => { if (e.a === n) neighbors.add(e.b.id); if (e.b === n) neighbors.add(e.a.id); });
      nodes.forEach(row => {
        row.el.classList.toggle('is-selected', row === n);
        row.el.classList.toggle('is-neighbor', row !== n && neighbors.has(row.id));
        row.el.classList.toggle('is-muted', !neighbors.has(row.id));
        row.el.setAttribute('aria-pressed', String(row === selected));
      });
      edges.forEach(e => {
        const active = e.a === n || e.b === n;
        e.el.classList.toggle('is-selected', active); e.el.classList.toggle('is-muted', !active);
        if (!n) e.el.classList.remove('is-muted');
      });
    }
    function select(value, notify = true) {
      const n = byId.get(typeof value === 'object' ? value?.id : value);
      if (!n || dead) return;
      selected = n; highlight(n);
      if (notify && typeof options.onSelect === 'function') options.onSelect(n.data);
    }
    function focus(n) {
      nodes.forEach(row => row.el.setAttribute('tabindex', row === n ? '0' : '-1'));
      n.el.focus();
      // Keyboard navigation also pans an offscreen node back into view.
      const x = tx + n.x * scale, y = ty + n.y * scale;
      if (x < 30 || x > width - 90 || y < 30 || y > height - 30) {
        tx = width / 2 - n.x * scale; ty = height / 2 - n.y * scale; paint();
      }
    }
    nodes.forEach(n => {
      const label = String(n.data.label || '未命名');
      const source = n.data.type === 'source';
      n.el = svgEl('g', { class: `ww-word-network-node ${source ? 'is-source' : 'is-word'}`, 'data-node-id': n.id,
        role: 'button', tabindex: n.index === 0 ? '0' : '-1', 'aria-label': `${source ? '来源' : '词'}：${label}`,
        'aria-pressed': 'false' }, nodeLayer);
      svgEl('title', {}, n.el, label);
      svgEl('circle', { r: 18, class: 'ww-word-network-hit' }, n.el);
      svgEl('circle', { r: source ? 4.5 : 5.5, class: 'ww-word-network-dot' }, n.el);
      const short = source ? label.split(/[\\/]/).pop() || label : label;
      const chars = Array.from(short);
      svgEl('text', { x: 10, y: 4, class: 'ww-word-network-label' }, n.el, chars.slice(0, source ? 16 : 18).join('') + (chars.length > (source ? 16 : 18) ? '…' : ''));
      listen(n.el, 'keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(n.id); return; }
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction) return;
        event.preventDefault();
        if (event.shiftKey) {
          n.x += direction[0] * 12 / scale; n.y += direction[1] * 12 / scale; paint(); return;
        }
        let next = null, score = Infinity;
        nodes.forEach(row => {
          const dx = row.x - n.x, dy = row.y - n.y, projection = dx * direction[0] + dy * direction[1];
          if (row === n || projection <= 0) return;
          const cost = Math.hypot(dx, dy) + Math.abs(dx * direction[1] - dy * direction[0]) * 2;
          if (cost < score) { score = cost; next = row; }
        });
        if (next) focus(next);
      });
      // Supports assistive-technology click activation without duplicate pointer selection.
      listen(n.el, 'click', event => { if (event.detail === 0) select(n.id); });
      listen(n.el, 'pointerenter', () => highlight(n));
      listen(n.el, 'pointerleave', () => highlight(selected));
    });
    function fit() {
      if (!nodes.length) { scale = 1; tx = width / 2; ty = height / 2; paint(); return; }
      const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
      const left = Math.min(...xs) - 28, right = Math.max(...xs) + 105;
      const top = Math.min(...ys) - 28, bottom = Math.max(...ys) + 28;
      scale = clamp(Math.min((width - 32) / (right - left), (height - 40) / (bottom - top), 1.3), 0.4, 3);
      tx = width / 2 - (left + right) / 2 * scale; ty = height / 2 - (top + bottom) / 2 * scale; paint();
    }
    function reset() {
      nodes.forEach(n => { n.x = n.initialX; n.y = n.initialY; }); fit();
    }
    function zoom(factor, p = { x: width / 2, y: height / 2 }) {
      const next = clamp(scale * factor, 0.4, 3), ratio = next / scale;
      tx = p.x - (p.x - tx) * ratio; ty = p.y - (p.y - ty) * ratio; scale = next; paint();
    }
    [['+', '放大图谱', () => zoom(1.25)], ['−', '缩小图谱', () => zoom(0.8)], ['重置', '重置布局与缩放', reset]].forEach(([label, name, action]) => {
      const button = doc.createElement('button'); button.type = 'button'; button.textContent = label;
      button.setAttribute('aria-label', name); button.title = name;
      toolbar.appendChild(button); listen(button, 'click', action);
    });
    const hint = doc.createElement('p'); hint.className = 'ww-word-network-hint';
    hint.textContent = '拖动圆点 · 空白平移 · 滚轮/双指缩放 · 方向键切换节点，Shift + 方向键移动';
    root.appendChild(hint);
    function point(event) {
      const rect = svg.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * width / (rect.width || width), y: (event.clientY - rect.top) * height / (rect.height || height) };
    }
    function pinchStart() {
      const [a, b] = [...pointers.values()];
      gesture = { kind: 'pinch', distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, scale, tx, ty };
    }
    listen(svg, 'pointerdown', event => {
      if (event.button !== 0 && event.pointerType !== 'touch') return;
      const p = point(event); pointers.set(event.pointerId, p);
      svg.setPointerCapture?.(event.pointerId);
      if (pointers.size >= 2) { pinchStart(); return; }
      const target = event.target.closest?.('[data-node-id]');
      const n = target ? byId.get(target.getAttribute('data-node-id')) : null;
      gesture = { kind: n ? 'node' : 'pan', node: n, start: p, tx, ty, x: n?.x, y: n?.y, moved: false };
      if (n) focus(n);
      svg.classList.add('is-dragging');
    });
    listen(svg, 'pointermove', event => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      const p = point(event); pointers.set(event.pointerId, p);
      if (gesture.kind === 'pinch') {
        if (pointers.size < 2) return;
        const [a, b] = [...pointers.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        scale = clamp(gesture.scale * Math.hypot(a.x - b.x, a.y - b.y) / gesture.distance, 0.4, 3);
        const ratio = scale / gesture.scale;
        tx = mid.x - (gesture.mid.x - gesture.tx) * ratio; ty = mid.y - (gesture.mid.y - gesture.ty) * ratio;
      } else {
        const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
        if (Math.hypot(dx, dy) > 3) gesture.moved = true;
        if (gesture.kind === 'node') { gesture.node.x = gesture.x + dx / scale; gesture.node.y = gesture.y + dy / scale; }
        else { tx = gesture.tx + dx; ty = gesture.ty + dy; }
      }
      paint();
    });
    function finish(event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);
      if (event.type === 'pointerup' && gesture?.kind === 'node' && !gesture.moved) select(gesture.node.id);
      gesture = null;
      if (pointers.size >= 2) pinchStart();
      else if (pointers.size === 1) {
        const p = [...pointers.values()][0]; gesture = { kind: 'pan', start: p, tx, ty, moved: true };
      }
      if (!pointers.size) svg.classList.remove('is-dragging');
    }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => listen(svg, type, finish));
    listen(svg, 'wheel', event => {
      event.preventDefault(); zoom(Math.exp(-clamp(event.deltaY, -100, 100) * 0.004), point(event));
    }, { passive: false });
    function resize() {
      if (dead) return;
      const rect = svg.getBoundingClientRect();
      const firstVisibleSize = !sized && rect.width > 0;
      if (rect.width > 0) sized = true;
      const nextW = Math.max(180, rect.width || 760), nextH = Math.max(160, rect.height || 400);
      tx += (nextW - width) / 2; ty += (nextH - height) / 2;
      width = nextW; height = nextH; svg.setAttribute('viewBox', `0 0 ${width} ${height}`); paint();
      if (firstVisibleSize) fit();
    }
    resize(); fit();
    let observer;
    if (win.ResizeObserver) { observer = new win.ResizeObserver(resize); observer.observe(svg); }
    else listen(win, 'resize', resize);
    // No animation loop, timers, global pointer listeners or persistence.
    return { reset, select: value => select(value, false), destroy() {
      if (dead) return; dead = true;
      observer?.disconnect(); listeners.forEach(remove => remove()); pointers.clear(); gesture = null; root.remove();
    } };
  }
  return { mount };
});
