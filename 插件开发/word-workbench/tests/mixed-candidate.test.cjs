'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
function sources(filename) {
  const box = { exports: {} };
  vm.runInNewContext((filename ? fs.readFileSync(filename, 'utf8') : require('../scripts/mixed-baseline.cjs').read()).replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No host loads'); } });
  return Object.fromEntries(Object.entries(box.exports).map(([id, factory]) => { const text = factory.toString(); return [id, text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))]; }));
}
const before = sources(null);
const after = sources(path.join(root, 'output/mixed-learning/word-workbench/main.js'));
test('exact candidate embeds every new source and exact reviewed transforms', () => {
  for (const name of ['mixed-queue', 'group-session', 'day-scheduler']) assert.equal(after['./' + name + '.js'].trim(), fs.readFileSync(path.join(root, 'src/' + name + '.js'), 'utf8').trim(), name);
  const day = require('../scripts/day-patches.cjs');
  for (const [name, patch] of [['core', day.core], ['sync-core', day.sync], ['sync-host', day.host], ['ui', require('../scripts/mixed-patches.cjs').ui]]) assert.equal(after['./' + name + '.js'].trim(), patch(before['./' + name + '.js']).trim(), name);
});
test('all unrelated factories and installed styles are byte-preserved', () => {
  for (const name of ['main', 'practice-draft', 'sync-ui', 'review-aids', 'cycle-scheduler', 'cycle-queue']) assert.equal(after['./' + name + '.js'].trim(), before['./' + name + '.js'].trim(), name);
  assert.deepEqual(fs.readFileSync(path.join(root, 'output/mixed-learning/word-workbench/styles.css')), fs.readFileSync(path.join(vault, '.obsidian/plugins/word-workbench/styles.css')));
});
