'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
function factories(file) {
  const box = { exports: {} };
  vm.runInNewContext((file ? fs.readFileSync(file, 'utf8') : require('../scripts/layout-baseline.cjs').read('main.js').toString('utf8')).replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('Host calls forbidden'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')).trim()]; }));
}
const before = factories(null);
const after = factories(path.join(root, 'output/layout-refresh/word-workbench/main.js'));
test('layout candidate changes only UI; every scheduler/queue/core/host/sync/session factory is identical', () => {
  assert.deepEqual(Object.keys(after), Object.keys(before));
  for (const id of Object.keys(before)) if (id !== './ui.js') assert.equal(after[id], before[id], id);
  assert.equal(after['./ui.js'], require('../scripts/layout-patches.cjs').ui(before['./ui.js']).trim());
});
test('review control logic is byte-preserved, including frozen intent and successful-save-only group accounting', () => {
  const between = (text, first, last) => text.slice(text.indexOf(first), text.indexOf(last, text.indexOf(first)));
  assert.equal(between(after['./ui.js'], '    function start(', '    function render()'), between(before['./ui.js'], '    function start(', '    function render()'));
  const first = '      if (s.questionSupplemental)', last = '    function renderCompose()';
  assert.equal(between(after['./ui.js'], first, last), between(before['./ui.js'], first, last));
});
test('material/translation/writing/practice render functions remain byte-preserved', () => {
  for (const [first, last] of [['    function selectField(', '    function renderLibrary()'], ['    function renderCompose()', '    render();']]) {
    const range = text => text.slice(text.indexOf(first), text.indexOf(last, text.indexOf(first)));
    assert.equal(range(after['./ui.js']), range(before['./ui.js']));
  }
});
test('theme append preserves original CSS and every new selector is scoped to vocabulary', () => {
  const original = require('../scripts/layout-baseline.cjs').read('styles.css').toString('utf8');
  const css = fs.readFileSync(path.join(root, 'src/layout-refresh.css'), 'utf8');
  assert.equal(fs.readFileSync(path.join(root, 'output/layout-refresh/word-workbench/styles.css'), 'utf8'), original + '\n' + css);
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const selector of stripped.split('}').map(block => block.slice(block.lastIndexOf('{', block.indexOf('{') - 1) + 1, block.indexOf('{')).trim()).filter(Boolean)) {
    if (selector.startsWith('@media')) continue;
    assert.ok(selector.startsWith('.word-workbench.ww-vocabulary'), selector);
  }
  assert.ok(!/url\s*\(|@import|@font-face/i.test(css));
});
test('summary keeps all original data-count contracts and semantic first-attempt labels', () => {
  for (const name of ['completed-words', 'new-words', 'review-words', 'spelling-correct', 'spelling-total', 'recognition-1', 'recognition-2', 'recognition-3', 'recognition-4', 'supplements', 'corrections']) assert.ok(after['./ui.js'].includes(name), name);
  for (const text of ['不覆盖首次结果', '不代表长期掌握', '判分更正', '模糊', '忘记']) assert.ok(after['./ui.js'].includes(text), text);
});
test('layout transform refuses an unknown baseline or double application', () => {
  const patch = require('../scripts/layout-patches.cjs').ui;
  assert.throws(() => patch('unrecognized'));
  assert.throws(() => patch(after['./ui.js']));
});
