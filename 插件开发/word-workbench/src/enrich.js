/* Read-only parser for the public Youdao word JSON. No network, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WordWorkbenchEnrich = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_BYTES = 4 * 1024 * 1024;
  const TAG_LIMIT = 12, SENSE_LIMIT = 30, EXAMPLE_LIMIT = 12, DERIV_LIMIT = 8, DERIV_WORD_LIMIT = 12, PHRASE_LIMIT = 20;
  function fail(code, message) { const error = new Error(message); error.code = code; throw error; }
  function normalizeQuery(input) {
    if (typeof input !== 'string' || /[\r\n\t]/.test(input)) fail('INVALID_QUERY', '请输入英文单词或短语。');
    const query = input.trim().replace(/[’‘]/g, "'").replace(/ +/g, ' ').toLowerCase();
    if (!query || query.length > 160 || query.split(' ').length > 8 || !/^[a-z]+(?:['-][a-z]+)*(?: [a-z]+(?:['-][a-z]+)*)*$/.test(query))
      fail('INVALID_QUERY', '请输入 1–160 字符的英文单词或短语（最多 8 个词）。');
    return query;
  }
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const own = (value, key) => object(value) && Object.prototype.hasOwnProperty.call(value, key) ? value[key] : undefined;
  // Every string copied from the response is stripped of tags and control characters, then capped.
  function text(value, max) {
    if (typeof value !== 'string') return '';
    const clean = value.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<[^>]*>/g, '')
      .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, e) => {
        if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''; }
        return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[e.toLowerCase()];
      }).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
  }
  const list = value => Array.isArray(value) ? value : [];
  function parseWord(raw, query) {
    const q = normalizeQuery(query);
    let data = raw;
    if (typeof raw === 'string') {
      if (raw.length > MAX_BYTES) fail('RESPONSE_SIZE', '词条响应过大。');
      try { data = JSON.parse(raw); } catch (_) { fail('SCHEMA_CHANGED', '词条数据不是有效 JSON。'); }
    }
    if (!object(data)) fail('SCHEMA_CHANGED', '词条数据格式已变化。');
    const ec = own(data, 'ec');
    if (!object(ec) || !object(own(ec, 'word'))) fail('NOT_FOUND', '该词条没有可供识别的释义。');
    const word = own(ec, 'word'), phrase = text(own(word, 'return-phrase'), 160);
    if (phrase && normalizeQuery(phrase) !== q) fail('WORD_MISMATCH', '词典返回了其他词条。');
    const out = { query: q, word: phrase || q, provider: 'youdao-web', sourceUrl: 'https://dict.youdao.com/result?word=' + encodeURIComponent(q) + '&lang=en',
      phonetics: {}, tags: [], senses: [], examples: [], phrases: [], derivatives: [], plural: '', etymology: '', notices: [] };
    out.phonetics.uk = text(own(word, 'ukphone'), 80);
    out.phonetics.us = text(own(word, 'usphone'), 80);
    for (const tag of list(own(ec, 'exam_type')).slice(0, TAG_LIMIT)) { const value = text(tag, 20); if (value) out.tags.push(value); }
    for (const form of list(own(word, 'wfs'))) {
      const name = text(own(own(form, 'wf'), 'name'), 20), value = text(own(own(form, 'wf'), 'value'), 120);
      if (name && value && /复|复數|plural/i.test(name)) out.plural = value;
    }
    for (const row of list(own(word, 'trs'))) {
      if (out.senses.length >= SENSE_LIMIT) break;
      const pos = text(own(row, 'pos'), 20), meaning = text(own(row, 'tran'), 1200);
      if (meaning && /[㐀-鿿]/.test(meaning)) out.senses.push({ pos, meaning });
    }
    const bilingual = own(data, 'blng_sents_part');
    for (const pair of list(own(bilingual, 'sentence-pair')).slice(0, EXAMPLE_LIMIT * 2)) {
      if (out.examples.length >= EXAMPLE_LIMIT) break;
      const english = text(own(pair, 'sentence'), 1600), chinese = text(own(pair, 'sentence-translation'), 1600);
      if (english && chinese && /[A-Za-z]/.test(english)) out.examples.push({ english, chinese });
    }
    const phrs = own(data, 'phrs');
    for (const row of list(own(phrs, 'phrs')).slice(0, PHRASE_LIMIT)) {
      const english = text(own(row, 'headword'), 200), chinese = text(own(row, 'translation'), 400);
      if (english && chinese) out.phrases.push({ english, chinese });
    }
    const rel = own(data, 'rel_word');
    for (const group of list(own(rel, 'rels')).slice(0, DERIV_LIMIT)) {
      const pos = text(own(own(group, 'rel'), 'pos'), 20);
      const words = list(own(own(group, 'rel'), 'words')).slice(0, DERIV_WORD_LIMIT)
        .map(item => ({ word: text(own(item, 'word'), 80), tran: text(own(item, 'tran'), 300) }))
        .filter(item => item.word && /^[a-z][a-z' -]*$/i.test(item.word));
      if (words.length) out.derivatives.push({ pos, words });
    }
    const etym = own(data, 'etym');
    for (const row of list(own(etym, 'etyms'))) {
      const en = list(own(row, 'en'))[0];
      const value = text(own(en, 'value'), 600);
      if (value) { out.etymology = value; break; }
    }
    if (!out.senses.length) fail('NOT_FOUND', '该词条没有中文释义。');
    if (!out.tags.length) out.notices.push('该词条没有考试标签。');
    if (!out.examples.length) out.notices.push('该词条没有双语例句。');
    if (!out.phonetics.uk && !out.phonetics.us) out.notices.push('该词条没有英美音标。');
    return out;
  }
  // 翻译只取一句话，不做词义；不把机器翻译当释义保存。
  function parseTranslate(raw) {
    let data = raw;
    if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { fail('SCHEMA_CHANGED', '翻译数据不是有效 JSON。'); } }
    const direct = list(own(data, 'translation')).map(item => text(item, 3000)).filter(Boolean);
    if (direct.length) return { text: direct.join('\n'), provider: 'youdao-web' };
    const fanyi = own(data, 'fanyi');
    const value = text(own(fanyi, 'tran'), 3000);
    if (value) return { text: value, provider: 'youdao-web' };
    fail('NOT_FOUND', '翻译接口没有返回结果。');
  }
  function audioUrl(word, accent) {
    const query = normalizeQuery(word);
    return 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(query) + '&type=' + (accent === 'us' ? 2 : 1);
  }
  return { normalizeQuery, parseWord, parseTranslate, audioUrl, MAX_BYTES };
});
