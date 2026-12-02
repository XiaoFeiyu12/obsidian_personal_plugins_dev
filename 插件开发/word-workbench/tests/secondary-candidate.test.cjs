'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
function factories(filename) {
  const box = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8').replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('App calls forbidden'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')).trim()]; }));
}
const before = factories(path.join(vault, '.obsidian/plugins/word-workbench/main.js'));
const after = factories(path.join(root, 'output/secondary-layout/word-workbench/main.js'));
const oldUI = before['./ui.js'], newUI = after['./ui.js'];
test('all twelve non-UI factories remain exact, including vocab scheduling, events, sync and host behavior', () => {
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const id of Object.keys(before)) if (id !== './ui.js') assert.equal(after[id], before[id], id);
});
test('final UI matches both reviewed transforms, not stale standalone source', () => {
  const material = require('../scripts/material-layout-patches.cjs'), secondary = require('../scripts/secondary-layout-patches.cjs');
  assert.equal(newUI, secondary.ui(material.ui(oldUI)).trim());
  for (const patch of [material.ui, secondary.ui]) assert.throws(() => patch('unknown baseline'));
  assert.throws(() => material.ui(newUI)); assert.throws(() => secondary.ui(newUI));
});
function sections(text) {
  const matches = [...text.matchAll(/^    (?:async )?function ([A-Za-z0-9_]+)\(/gm)], map = new Map();
  for (let i = 0; i < matches.length; i++) map.set(matches[i][1], text.slice(matches[i].index, matches[i + 1]?.index ?? text.length));
  return map;
}
test('only named presentation renderers change; vocabulary and draft/feedback/review controllers stay byte-identical', () => {
  const allowed = new Set(['render', 'renderPractice', 'renderMaterials', 'renderMaterialLibrary', 'renderMaterialForm', 'renderInlineRewrite', 'renderRefinement', 'renderTopicManager', 'renderMaterialRecall']);
  const old = sections(oldUI), current = sections(newUI);
  assert.deepEqual([...current.keys()], [...old.keys()]);
  for (const [name, body] of old) if (!allowed.has(name)) assert.equal(current.get(name), body, name);
});
// Extract block-bodied arrows with quote/comment awareness. These are every inline
// save/AI/confirm/edit/keyboard/async callback in these known renderer sources.
function arrowBodies(text) {
  const result = [];
  for (const match of text.matchAll(/=>\s*\{/g)) {
    const first = match.index + match[0].length - 1; let depth = 0, quote = '', escaped = false, comment = '';
    for (let i = first; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (comment === 'line') { if (ch === '\n') comment = ''; continue; }
      if (comment === 'block') { if (ch === '*' && next === '/') { comment = ''; i++; } continue; }
      if (quote) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === quote) quote = ''; continue; }
      if (ch === '/' && next === '/') { comment = 'line'; i++; continue; }
      if (ch === '/' && next === '*') { comment = 'block'; i++; continue; }
      if (['\'', '"', '`'].includes(ch)) { quote = ch; continue; }
      if (ch === '{') depth++; else if (ch === '}' && --depth === 0) { result.push(text.slice(first, i + 1)); break; }
    }
  }
  return result;
}
test('all inline callback bodies remain exact, including save, AI consent, deletion confirm and model change', () => {
  const previous = arrowBodies(oldUI), current = arrowBodies(newUI);
  assert.ok(previous.length > 60); assert.deepEqual(current, previous);
});
test('existing styles are retained; appended selectors scope only to non-vocabulary pages and load no remote assets', () => {
  const original = fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/styles.css'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/secondary-layout.css'), 'utf8');
  assert.equal(fs.readFileSync(path.join(root, 'output/secondary-layout/word-workbench/styles.css'), 'utf8'), original + '\n' + css);
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of plain.matchAll(/^\s*([^{}]+)\{/gm)) {
    const selector = match[1].trim(); if (selector.startsWith('@media')) continue;
    assert.ok(selector.startsWith('.word-workbench.ww-secondary'), selector);
  }
  assert.ok(!/url\s*\(|@import|@font-face/i.test(css));
});
test('source fields and data-risk messaging remain explicit; no schema or algorithm marker introduced', () => {
  for (const text of ['来源类型', '来源', '我同意发送', '永久删除已批改过的照片？', '不会覆盖', '批改只能在电脑端做。']) {
    if (oldUI.includes(text)) assert.ok(newUI.includes(text), text);
  }
  for (const text of ['cycle-day-v3', 'cycle-v2', 'schema']) assert.equal(newUI.split(text).length, oldUI.split(text).length, text);
  assert.ok(newUI.includes('ww-material-sourcegroup')); assert.ok(newUI.includes('ww-practice-secondary'));
});
