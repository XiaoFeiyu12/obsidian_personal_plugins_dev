'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { createLookup } = require('../src/online-dictionary-host.js');
function html(word = 'test') {
  const data = { props: { pageProps: { initialReduxState: { word: { wordInfo: {
    baesInfo: { word_name: word, translate_type: 1, symbols: [{ ph_en: 'test', ph_am: 'test', parts: [{ part: 'n.', means: ['合成测试释义'] }] }] }
  } } } } } };
  return '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(data) + '</script>';
}
const response = () => ({ status: 200, text: html(), headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const consent = { consent: true };
test('network is lazy and requires explicit consent plus valid query', async () => {
  const calls = [], lookup = createLookup(async request => { calls.push(request); return response(); });
  assert.equal(calls.length, 0);
  for (const opts of [undefined, {}, { consent: false }]) await assert.rejects(lookup('test', opts), /明确/);
  for (const word of ['https://example.com/private', 'test\nsecret', '中文']) await assert.rejects(lookup(word, consent));
  assert.equal(calls.length, 0);
  const result = await lookup('TEST', { consent: true, privateNote: 'NEVER SEND', source: 'secret.md', events: ['secret'] });
  assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://www.iciba.com/word?w=test');
  assert.equal(calls[0].method, 'GET'); assert.equal(calls[0].throw, false);
  assert.match(calls[0].headers?.['User-Agent'] || '', /Windows NT/);
  assert.equal(result.word, 'test'); assert.equal(result.rows[0].meaning, '合成测试释义');
  assert(!JSON.stringify(calls).includes('secret')); assert(!JSON.stringify(calls).includes('NEVER SEND'));
});
test('only successful HTML responses can reach parsing; no retries or leaked provider errors', async () => {
  for (const value of [{ status: 403 }, { status: 429 }, { status: 500 }, { ...response(), headers: { 'content-type': 'application/json' } }, { ...response(), text: 'x'.repeat(4 * 1024 * 1024 + 1) }]) {
    let calls = 0; const lookup = createLookup(async () => { calls++; return value; });
    await assert.rejects(lookup('test', consent)); assert.equal(calls, 1);
  }
  await assert.rejects(createLookup(async () => { throw Error('Bearer PRIVATE provider internals'); })('test', consent), error => !error.message.includes('PRIVATE'));
  await assert.rejects(createLookup(null)('test', consent), /不支持/);
});
test('one active request and cooldown prevent automatic burst requests', async () => {
  let resolve, clock = 1000, count = 0;
  const lookup = createLookup(() => { count++; return new Promise(r => { resolve = r; }); }, { now: () => clock });
  const pending = lookup('test', consent); await Promise.resolve();
  await assert.rejects(lookup('test', consent), /上一次/); assert.equal(count, 1);
  resolve(response()); await pending;
  await assert.rejects(lookup('test', consent), /过快/); assert.equal(count, 1);
  clock += 801; const next = lookup('test', consent); await Promise.resolve(); resolve(response()); await next; assert.equal(count, 2);
});
test('UI timeout does not release the guard or write late results', async () => {
  let resolve, count = 0;
  const lookup = createLookup(() => { count++; return new Promise(r => { resolve = r; }); }, { timeoutMs: 5, cooldownMs: 0 });
  await assert.rejects(lookup('test', consent), /超时/);
  await assert.rejects(lookup('test', consent), /上一次/); assert.equal(count, 1);
  resolve(response()); await new Promise(r => setTimeout(r, 2));
  const next = lookup('test', consent); await Promise.resolve(); resolve(response()); await next; assert.equal(count, 2);
});
test('malformed pages and unexpected headwords fail closed, never become card data', async () => {
  for (const body of ['<html>captcha</html>', html('other'), '<script>window.PWNED=true</script>']) {
    const lookup = createLookup(async () => ({ ...response(), text: body }));
    await assert.rejects(lookup('test', consent)); assert.equal(globalThis.PWNED, undefined);
  }
});
module.exports = { html };
test('tablet request obtains desktop dictionary instead of mobile query-only shell', async () => {
  const mobile = '<script id="__NEXT_DATA__">{"props":{"pageProps":{"query":{"w":"test"}}}}</script>';
  const lookup = createLookup(async request => ({ ...response(), text:
    /Windows NT/.test(request.headers?.['User-Agent'] || '') ? html() : mobile }));
  const result = await lookup('test', consent);
  assert.equal(result.rows[0].meaning, '合成测试释义');
});
test('built plugin includes the tablet fix and parses the returned dictionary', async () => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const bundle = fs.readFileSync(path.join(__dirname, '../dist/word-workbench/main.js'), 'utf8');
  const box = { exports: {} };
  vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", "module.exports=load('./online-dictionary-host.js');"),
    { module: box, require() { throw Error('No host access'); }, setTimeout, clearTimeout });
  const lookup = box.exports.createLookup(async request => {
    assert.match(request.headers['User-Agent'], /Windows NT/);
    return response();
  });
  assert.equal((await lookup('test', consent)).rows[0].meaning, '合成测试释义');
});
