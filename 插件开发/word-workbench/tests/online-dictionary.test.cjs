'use strict';
// Entirely synthetic fixtures following the public page's observed field names.
// No copied dictionary page or stored learner data.
const assert = require('node:assert/strict');
const { normalizeQuery, sourceUrl, parseIciba } = require('../src/online-dictionary.js');
let count = 0;
function test(name, fn) { fn(); count++; console.log('ok', count, name); }
function info(word = 'run') { return {
  baesInfo: { word_name: word, translate_type: 1, symbols: [{ ph_en: 'rʌn', ph_am: 'rʌn', parts: [{ part: 'v.', means: ['合成测试义项'] }] }] },
  new_sentence: [{ sentences: [{ en: 'A synthetic example.', cn: '这是合成例句。', from: '合成测试' }] }],
  phrase: [{ cizu_name: 'run around', jx: [{ jx_cn_mean: '合成短语释义' }] }]
}; }
function page(i) { return '<html><script type="application/json" id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps: { initialReduxState: { word: { wordInfo: i } } } } }).replace(/</g, '\\u003c') + '</script></html>'; }
function error(fn, code) { assert.throws(fn, e => e.code === code); }
test('normalizes case, spaces and common apostrophe', () => {
  assert.equal(normalizeQuery('  TAKE  into Account '), 'take into account');
  assert.equal(normalizeQuery('don’t'), "don't"); assert.equal(normalizeQuery('well-known'), 'well-known');
});
test('fixed HTTPS source with encoded query', () => assert.equal(sourceUrl('take into account'), 'https://www.iciba.com/word?w=take%20into%20account'));
test('rejects URL, CJK, newline, injection, overly long sentence', () => {
  for (const q of ['', 'https://evil.test', '中文', 'run\nword', 'run\tword', '<img src=x>', 'run?x=y', 'hello.', "';alert(1)//", 'a'.repeat(161), Array(13).fill('word').join(' '), null]) error(() => normalizeQuery(q), 'INVALID_QUERY');
});
test('standard word exports only allowed text fields', () => {
  const r = parseIciba(page(info()), 'RUN'); assert.equal(r.query, 'run'); assert.equal(r.word, 'run'); assert.equal(r.provider, 'iciba-web');
  assert.deepEqual(r.rows, [{ pos: 'v.', meaning: '合成测试义项' }]); assert.equal(r.phonetics.length, 2); assert.equal(r.examples[0].source, '合成测试'); assert.equal(r.phrases.length, 1);
});
test('phrase uses only provider supplied phonetics', () => {
  const i = info('take into account'); i.baesInfo.symbols[0].ph_en = 'synthetic-provider-ipa'; delete i.baesInfo.symbols[0].ph_am; delete i.phrase;
  const r = parseIciba(page(i), 'take into account'); assert.deepEqual(r.phonetics, [{ accent: 'UK', text: 'synthetic-provider-ipa' }]); assert.deepEqual(r.phrases, []);
});
test('missing optional phonetics and examples produces explicit notices', () => {
  const i = info(); delete i.baesInfo.symbols[0].ph_en; delete i.baesInfo.symbols[0].ph_am; delete i.new_sentence; delete i.phrase;
  const r = parseIciba(page(i), 'run'); assert.deepEqual(r.examples, []); assert.deepEqual(r.phonetics, []); assert.equal(r.notices.length, 2);
});
test('remote HTML becomes inert text, no execution', () => {
  const i = info(); i.new_sentence[0].sentences[0].en = '<img src=x onerror="globalThis.pwned=1"><b>A</b> &amp; B <script>globalThis.pwned=1</script>';
  const r = parseIciba(page(i), 'run'); assert.equal(r.examples[0].english, 'A & B'); assert.equal(globalThis.pwned, undefined);
});
test('encoded angle brackets stay literal text not executable markup', () => {
  const i = info(); i.new_sentence[0].sentences[0].en = '&lt;img src=x onerror=evil()&gt;';
  assert.equal(parseIciba(page(i), 'run').examples[0].english, '<img src=x onerror=evil()>');
});
test('entry limits and text truncation are explicit', () => {
  const i = info(); i.baesInfo.symbols[0].parts[0].means = Array(60).fill('中'.repeat(1300));
  i.new_sentence[0].sentences = Array.from({ length: 25 }, (_, n) => ({ en: 'Test ' + n, cn: '测试' + n }));
  i.phrase = Array.from({ length: 35 }, (_, n) => ({ cizu_name: 'phrase ' + n, jx: [{ jx_cn_mean: '测试' }] }));
  const r = parseIciba(page(i), 'run'); assert.equal(r.rows.length, 50); assert.equal(r.rows[0].meaning.length, 1200); assert.equal(r.examples.length, 20); assert.equal(r.phrases.length, 30); assert.equal(r.notices.length, 2);
});
test('prototype pollution keys are rejected without assignment', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const html = page(info()).replace('"wordInfo":{', '"wordInfo":{"' + key + '":{"polluted":true},');
    error(() => parseIciba(html, 'run'), 'UNSAFE_DATA');
  } assert.equal({}.polluted, undefined);
});
test('unknown DOM and malformed JSON fail closed', () => {
  error(() => parseIciba('<h1>run</h1><p>跑</p>', 'run'), 'SCHEMA_CHANGED');
  error(() => parseIciba('<script id="__NEXT_DATA__">evil()</script>', 'run'), 'SCHEMA_CHANGED');
});
test('captcha is explicit and never bypassed', () => error(() => parseIciba('<html>captcha 验证码</html>', 'run'), 'ACCESS_BLOCKED'));
test('mismatched returned word is rejected', () => error(() => parseIciba(page(info('walk')), 'run'), 'WORD_MISMATCH'));
test('missing entry and machine translation are not dictionary success', () => {
  error(() => parseIciba(page({}), 'run'), 'NOT_FOUND');
  const i = info(); i.baesInfo.translate_type = 2; error(() => parseIciba(page(i), 'run'), 'SCHEMA_CHANGED');
});
test('schema drift fails closed', () => {
  for (const mutate of [i => i.baesInfo.symbols = {}, i => i.baesInfo.symbols[0].parts[0].means = [{ word_mean: '变更' }], i => i.new_sentence = {}, i => i.new_sentence[0].sentences[0].en = { text: 'x' }, i => i.phrase[0].jx = 'bad']) {
    const i = info(); mutate(i); error(() => parseIciba(page(i), 'run'), 'SCHEMA_CHANGED');
  }
});
test('no Chinese definition is not a successful lookup', () => {
  const i = info(); i.baesInfo.symbols[0].parts[0].means = ['English-only definition']; error(() => parseIciba(page(i), 'run'), 'NOT_FOUND');
});
test('response length cap and duplicate JSON scripts', () => {
  error(() => parseIciba('x'.repeat(2 * 1024 * 1024 + 1), 'run'), 'RESPONSE_SIZE');
  error(() => parseIciba(page(info()) + page(info()), 'run'), 'SCHEMA_CHANGED');
});
test('browser UMD has no Node requirement', () => {
  const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
  const context = {}; vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../src/online-dictionary.js'), 'utf8'), context);
  assert.equal(context.WordWorkbenchOnlineDictionary.normalizeQuery('RUN'), 'run');
});
console.log(count + ' tests passed');
