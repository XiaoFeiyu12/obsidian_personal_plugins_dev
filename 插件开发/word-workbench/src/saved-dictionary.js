'use strict';
// Read-only projections of saved entries. No files, network, cache or migrations.
const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
// Match Core.keyOf's compatibility normalization, without changing saved display text.
const key = value => clean(value).normalize('NFKC').toLowerCase();
const copy = value => JSON.parse(JSON.stringify(value));
function find(state, word) {
  const query = key(word);
  return query ? (state?.entries || []).find(entry => key(entry.word) === query) || null : null;
}
function usable(value) { const text = clean(value); return /暂缺|不可用|占位符/.test(text) ? '' : text; }
function phonetic(state, word) {
  const entry = find(state, word);
  if (!entry) return '';
  return usable(entry.phonetic) || [['英', entry.phoneticUk], ['美', entry.phoneticUs]]
    .filter(([, value]) => usable(value)).map(([accent, value]) => accent + ' /' + usable(value).replace(/^\/+|\/+$/g, '') + '/').join(' / ');
}
function reference(state, word) {
  const entry = find(state, word);
  if (!entry) return null;
  const phonetics = [['UK', entry.phoneticUk], ['US', entry.phoneticUs]]
    .filter(([, value]) => usable(value)).map(([accent, text]) => ({ accent, text: usable(text) }));
  // Legacy/manual display text has no trustworthy accent. Keep it separately,
  // rather than relabelling it as UK/US or attributing it to an online provider.
  const rows = (entry.senses || []).filter(row => row && typeof row.meaning === 'string')
    .map(row => ({ pos: clean(row.pos), meaning: row.meaning }));
  return { query: clean(word), word: entry.word, provider: 'saved-entry', source: '已保存词条',
    sourceUrl: '', rows, phonetics, phonetic: phonetic(state, word),
    examples: copy(entry.examples || []), phrases: copy(entry.phrases || []), notices: [], saved: true };
}
function lookup(state, word) {
  return reference(state, word) || { word: clean(word), rows: [], phonetic: '', source: '已保存词条', saved: false };
}
function enrichmentFromSaved(state, word) {
  const entry = find(state, word);
  if (!entry) return null;
  return { word: entry.word, saved: true, source: '已保存词条',
    phonetic: phonetic(state, word), phonetics: { uk: usable(entry.phoneticUk), us: usable(entry.phoneticUs) },
    senses: copy(entry.senses || []), tags: copy(entry.tags || []), examples: copy(entry.examples || []),
    derivatives: copy(entry.derivatives || []), phrases: copy(entry.phrases || []),
    plural: entry.plural || '', etymology: entry.etymology || '' };
}
module.exports = { find, phonetic, reference, lookup, enrichmentFromSaved };
