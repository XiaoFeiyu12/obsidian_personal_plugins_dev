'use strict';
// Lazy, foreground-only adapter. No settings, state, files, cache or retries.
const Dictionary = require('./online-dictionary.js');
function createLookup(requestUrl, options = {}) {
  const now = options.now || Date.now;
  const delay = Number.isFinite(options.timeoutMs) ? Math.max(1, options.timeoutMs) : 15000;
  const cooldown = Number.isFinite(options.cooldownMs) ? Math.max(0, options.cooldownMs) : 800;
  let active = null, lastStarted = -Infinity;
  return async function lookupReference(input, consent) {
    if (!consent || consent.consent !== true) throw Error('请通过在线查词按钮明确发送本次查询');
    const query = Dictionary.normalizeQuery(input);
    if (typeof requestUrl !== 'function') throw Error('当前环境不支持在线查询，可使用本地词典或手填');
    if (active) throw Error('上一次在线请求仍在结束，请稍后重试或先用本地词典');
    if (now() - lastStarted < cooldown) throw Error('查询过快，请稍候再查');
    lastStarted = now();
    // Mobile user agents are redirected to a query-only shell without wordInfo.
    // Request the public desktop page whose inert JSON the parser validates.
    const job = Promise.resolve().then(() => requestUrl({ url: Dictionary.sourceUrl(query), method: 'GET', throw: false,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' }
    })).then(response => {
      if (!response || response.status !== 200) {
        const status = Number(response?.status);
        if (status === 403 || status === 429) throw Error('词典网站暂时限制访问，请稍后再试或使用本地词典');
        throw Error('在线词典未能返回结果，请使用本地词典或稍后重试');
      }
      if (typeof response.text !== 'string' || response.text.length > 4 * 1024 * 1024) throw Error('词典响应异常或过大，未展示内容');
      const headers = response.headers || {};
      const type = Object.entries(headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1];
      if (type && !/^text\/html(?:\s*;|$)/i.test(String(type))) throw Error('词典响应格式已变化，未展示内容');
      return Dictionary.parseIciba(response.text, query);
    });
    // Obsidian requestUrl has no public abort parameter. A UI timeout must not
    // release the single-flight guard until the underlying request settles.
    active = job;
    job.then(() => { if (active === job) active = null; }, () => { if (active === job) active = null; });
    let timer;
    try {
      return await Promise.race([job, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('在线查询超时，可先使用本地词典；不会自动重试')), delay);
      })]);
    } catch (error) {
      if (/请|词典|查询|响应|查询词|单词|短语|未收录|页面|英文/.test(String(error?.message))) throw error;
      throw Error('在线连接失败，请使用本地词典或稍后重试');
    } finally { clearTimeout(timer); }
  };
}
module.exports = { createLookup };
