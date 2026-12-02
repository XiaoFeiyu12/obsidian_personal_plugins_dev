/* Read-only adapter for the public ICIBA word page. No network or DOM insertion. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WordWorkbenchOnlineDictionary = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_HTML = 2 * 1024 * 1024;
  function fail(code, message) { const e = new Error(message); e.code = code; throw e; }
  function normalizeQuery(input) {
    if (typeof input !== 'string' || /[\r\n\t]/.test(input)) fail('INVALID_QUERY', '请输入英文单词或短语，不接受网址、换行或句子。');
    const q = input.trim().replace(/[’‘]/g, "'").replace(/ +/g, ' ').toLowerCase();
    if (!q || q.length > 160 || q.split(' ').length > 12 || !/^[a-z]+(?:['-][a-z]+)*(?: [a-z]+(?:['-][a-z]+)*)*$/.test(q))
      fail('INVALID_QUERY', '请输入1–160字符的英文单词或短语（最多12个词）。');
    return q;
  }
  function sourceUrl(query) { return 'https://www.iciba.com/word?w=' + encodeURIComponent(normalizeQuery(query)); }
  function object(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function own(v, key) { return object(v) && Object.prototype.hasOwnProperty.call(v, key) ? v[key] : undefined; }
  function path(v, keys) { for (const key of keys) v = own(v, key); return v; }
  function extractJson(html) {
    if (typeof html !== 'string' || html.length > MAX_HTML) fail('RESPONSE_SIZE', '词典响应为空或超过2Mi字符上限。');
    // Only read the inert, uniquely identified JSON script, never evaluate script text.
    const scripts = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
    let found;
    for (const m of scripts) {
      if (!/(?:^|\s)id\s*=\s*(["'])__NEXT_DATA__\1(?:\s|$)/i.test(m[1])) continue;
      if (found !== undefined) fail('SCHEMA_CHANGED', '词典数据标识重复，无法安全识别。');
      found = m[2];
    }
    if (found === undefined) {
      if (/验证码|人机验证|captcha|verify you are human/i.test(html)) fail('ACCESS_BLOCKED', '词典要求验证，请在原网页查看；不会绕过验证。');
      fail('SCHEMA_CHANGED', '未识别词典网页结构，请在原网页查看。');
    }
    try {
      return JSON.parse(found, (key, value) => {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') fail('UNSAFE_DATA', '词典数据包含不安全字段。');
        return value;
      });
    } catch (e) {
      if (e.code === 'UNSAFE_DATA') throw e;
      fail('SCHEMA_CHANGED', '词典网页数据不是有效JSON。');
    }
  }
  function parseIciba(html, query) {
    const q = normalizeQuery(query), data = extractJson(html);
    const info = path(data, ['props', 'pageProps', 'initialReduxState', 'word', 'wordInfo']);
    if (!object(info)) fail('SCHEMA_CHANGED', '词典数据字段已变化，请在原网页查看。');
    const base = own(info, 'baesInfo');
    if (base === undefined || base === null || (object(base) && !Object.keys(base).length)) fail('NOT_FOUND', '词典未返回可识别的词条。');
    if (!object(base) || typeof base.word_name !== 'string' || base.translate_type !== 1 || !Array.isArray(base.symbols))
      fail('SCHEMA_CHANGED', '词典未返回标准词条，不能将翻译结果作为词义。');
    let name;
    try { name = normalizeQuery(base.word_name); } catch (_) { fail('WORD_MISMATCH', '词典返回的词条与查询不一致。'); }
    if (name !== q) fail('WORD_MISMATCH', '词典返回了其他词条，请在原网页确认。');
    const out = { query: q, word: name, provider: 'iciba-web', sourceUrl: sourceUrl(q), rows: [], phonetics: [], examples: [], phrases: [], notices: [] };
    const notice = s => { if (!out.notices.includes(s)) out.notices.push(s); };
    function text(v, max) {
      if (typeof v !== 'string') fail('SCHEMA_CHANGED', '词典文本字段已变化，请在原网页查看。');
      let s = v.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<[^>]*>/g, '')
        .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, e) => {
          if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''; }
          return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[e.toLowerCase()];
        }).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
      if (s.length > max) { s = s.slice(0, max - 1) + '…'; notice('部分过长文本已截短。'); }
      return s;
    }
    function list(value, label) { if (value === undefined) return []; if (!Array.isArray(value)) fail('SCHEMA_CHANGED', label + '字段已变化。'); return value; }
    function push(arr, value, limit) { if (arr.length < limit) arr.push(value); else notice('结果较多，仅展示最多50条义项、20条例句和30条短语。'); }
    // Iteration is bounded by the response size; only allowlisted fields are copied.
    for (const symbol of base.symbols) {
      if (!object(symbol)) fail('SCHEMA_CHANGED', '音标字段已变化。');
      for (const [key, accent] of [['ph_en', 'UK'], ['ph_am', 'US']]) {
        if (symbol[key] !== undefined) { const p = text(symbol[key], 160); if (p && !out.phonetics.some(x => x.accent === accent)) out.phonetics.push({ accent, text: p }); }
      }
      for (const part of list(symbol.parts, '义项')) {
        if (!object(part)) fail('SCHEMA_CHANGED', '义项字段已变化。');
        const pos = part.part === undefined ? '' : text(part.part, 80);
        for (const meaning of list(part.means, '释义')) {
          const m = text(meaning, 1200);
          if (m && /[\u3400-\u9fff]/.test(m)) push(out.rows, { pos, meaning: m }, 50);
        }
      }
    }
    if (!out.rows.length) fail('NOT_FOUND', '词典未提供可识别的中文义项。');
    for (const group of list(info.new_sentence, '例句')) {
      if (!object(group)) fail('SCHEMA_CHANGED', '例句分组已变化。');
      for (const ex of list(group.sentences, '例句')) {
        if (!object(ex)) fail('SCHEMA_CHANGED', '例句字段已变化。');
        const english = text(ex.en, 1600), chinese = text(ex.cn, 1600);
        if (english && chinese) {
          const item = { english, chinese }; if (ex.from !== undefined) { const s = text(ex.from, 160); if (s) item.source = s; }
          if (!out.examples.some(x => x.english === english && x.chinese === chinese)) push(out.examples, item, 20);
        }
      }
    }
    for (const phrase of list(info.phrase, '短语')) {
      if (!object(phrase)) fail('SCHEMA_CHANGED', '短语字段已变化。');
      const english = text(phrase.cizu_name, 200);
      for (const sense of list(phrase.jx, '短语释义')) {
        if (!object(sense)) fail('SCHEMA_CHANGED', '短语释义字段已变化。');
        const chinese = text(sense.jx_cn_mean, 1200);
        if (english && chinese) push(out.phrases, { english, chinese }, 30);
      }
    }
    if (!out.phonetics.length) notice('该网页未提供可识别的英美音标。');
    if (!out.examples.length) notice('该网页未提供可识别的双语例句。');
    return out;
  }
  return { normalizeQuery, sourceUrl, parseIciba };
});
