'use strict';
// 前台、显式触发的在线补全。没有设置、没有缓存、不重试、不后台轮询。
const Enrich = require('./enrich.js');
const WORD_URL = 'https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4';
const TRANSLATE_URL = 'https://dict.youdao.com/jsonapi_s?doctype=json&jsonversion=4';
function form(values) {
  return Object.entries(values).map(([key, value]) => encodeURIComponent(key) + '=' + encodeURIComponent(String(value))).join('&');
}
function createClient(requestUrl, options = {}) {
  const now = options.now || Date.now;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(1, options.timeoutMs) : 15000;
  const cooldownMs = Number.isFinite(options.cooldownMs) ? Math.max(0, options.cooldownMs) : 700;
  let active = null, lastStarted = -Infinity;
  function post(url, body) {
    return requestUrl({ url, method: 'POST', contentType: 'application/x-www-form-urlencoded', body, throw: false });
  }
  async function run(body, parse) {
    if (typeof requestUrl !== 'function') throw Error('当前环境不支持在线查询，已保存词条仍可使用，也可手填');
    if (active) throw Error('上一次在线请求尚未结束，请稍后重试');
    if (now() - lastStarted < cooldownMs) throw Error('查询过快，请稍候');
    lastStarted = now();
    const job = Promise.resolve().then(() => post(WORD_URL, body)).then(response => {
      if (!response || response.status !== 200) {
        const status = Number(response && response.status);
        if (status === 403 || status === 429) throw Error('词典接口暂时限制访问，请稍后重试；已保存词条不受影响');
        throw Error('在线词典没有返回结果，请稍后重试或手填；已保存词条不受影响');
      }
      if (typeof response.text !== 'string' || response.text.length > Enrich.MAX_BYTES) throw Error('词典响应异常或过大，未展示内容');
      return parse(response.text);
    });
    active = job;
    job.then(() => { if (active === job) active = null; }, () => { if (active === job) active = null; });
    let timer;
    try {
      return await Promise.race([job, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('在线查询超时，可使用已保存词条或手填；不会自动重试')), timeoutMs);
      })]);
    } catch (error) {
      if (/请|词典|查询|响应|未收录|词条/.test(String(error && error.message))) throw error;
      throw Error('在线连接失败，可使用已保存词条、手填或稍后重试');
    } finally { clearTimeout(timer); }
  }
  // 只有用户明确点“在线补全”或“在线查词”时才调用。
  function lookup(input, consent) {
    if (!consent || consent.consent !== true) throw Error('请通过在线查词按钮明确发送本次查询');
    const query = Enrich.normalizeQuery(input);
    return run(form({ q: query, le: 'en', t: '2', client: 'web', keyfrom: 'webdict' }), text => Enrich.parseWord(text, query));
  }
  // 整句翻译：只返回译文，不写入词条释义。
  function translate(input, consent) {
    if (!consent || consent.consent !== true) throw Error('请先确认本次发送的句子');
    const text = String(input == null ? '' : input).trim();
    if (!text || text.length > 2000) throw Error('一次只能翻译 1–2000 字符的句子');
    if (/[\r\n]{3,}/.test(text)) throw Error('一次只能翻译一段');
    return run(form({ q: text, le: 'en', t: '2', client: 'web', keyfrom: 'webdict' }), raw => Enrich.parseTranslate(raw));
  }
  return { lookup, translate };
}
module.exports = { createClient, WORD_URL, TRANSLATE_URL, form };
