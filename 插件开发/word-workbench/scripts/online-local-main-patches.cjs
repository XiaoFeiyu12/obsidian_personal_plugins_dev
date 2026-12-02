'use strict';
// Build-time transforms of the final 0.7.1 main/collect factory bodies.
const { once } = require('./cycle-patches.cjs');
function main(text) {
  text = once(text, "const OnlineReference = require('./online-dictionary-host.js');", "const OnlineReference = require('./online-dictionary-host.js');\nconst SavedDictionary = require('./saved-dictionary.js');");
  text = once(text, 'lookup: word => this.plugin.dictionary.lookup(word),', 'lookup: word => SavedDictionary.lookup(this.plugin.state, word),');
  text = once(text, 'phonetic: word => this.plugin.dictionary.phonetic(word),', 'phonetic: word => SavedDictionary.phonetic(this.plugin.state, word),');
  text = once(text, "[['dictionaryRoot', '本地词典目录'], ['supplementPath', '可选音标补充 JSON'], ['practiceInbox', '手写练习收件箱'], ['practiceScript', '批改脚本']]", "[['practiceInbox', '手写练习收件箱'], ['practiceScript', '批改脚本']]");
  text = once(text, "for (const key of ['dailyPath', 'dictionaryRoot', 'supplementPath', 'legacyLogPath', 'practiceInbox', 'practiceScript'])", "for (const key of ['dailyPath', 'legacyLogPath', 'practiceInbox', 'practiceScript'])");
  text = once(text, "this.plugin.dictionary = new Core.Dictionary(path => this.plugin.readText(path), draft); new Notice", 'new Notice');
  text = once(text, '    this.dictionary = new Core.Dictionary(path => this.readText(path), this.state.settings);', '    // Saved entries are the only offline reference; do not initialize a word-file reader.');
  text = once(text, `    let candidate = phonetic;
    if (!candidate) {
      try { candidate = await this.dictionary.phonetic(word); } catch (_) { candidate = ''; }
    }`, `    // Read again inside the transaction: queued/concurrent manual edits win.
    const candidate = phonetic || SavedDictionary.phonetic(this.state, word);`);
  // The following validation assigns candidate in the original factory.
  text = once(text, '    const candidate = phonetic || SavedDictionary.phonetic(this.state, word);', '    let candidate = phonetic || SavedDictionary.phonetic(this.state, word);');
  text = once(text, "      return Core.addWord(state, word, sense, current?.phonetic ? '' : candidate, [], source);", "      return Core.addWord(state, word, sense, current?.phonetic ? '' : (phonetic ? candidate : (SavedDictionary.phonetic(state, word) || candidate)), [], source);");
  text = once(text, `  async lookupReference(word, options) {
    if (!this.referenceLookup) this.referenceLookup = OnlineReference.createLookup(requestUrl);
    return this.referenceLookup(word, options);
  }`, `  async lookupReference(word, options = {}) {
    const saved = SavedDictionary.reference(this.state, word);
    if (saved && options.forceOnline !== true) return saved;
    if (options.consent !== true) throw new Error('请通过在线查词按钮明确发送本次查询');
    if (!this.referenceLookup) this.referenceLookup = OnlineReference.createLookup(requestUrl);
    return this.referenceLookup(word, options);
  }`);
  text = once(text, `    this.render();
    if (this.draft.kind === 'word') await this.load();`, `    if (this.draft.kind === 'word') {
      this.lookup = SavedDictionary.enrichmentFromSaved(this.plugin.state, this.draft.text);
      if (this.lookup?.senses.length) this.chosen = 0;
    }
    this.render();`);
  text = once(text, "      const box = root.createDiv('ww-collect-word');", `      const online = root.createEl('button', { text: '在线查询（有道）', cls: 'ww-ghost' });
      online.disabled = this.busy;
      online.addEventListener('click', () => { if (!this.busy) void this.load(); });
      root.createEl('p', { text: '仅点击在线查询才发送当前英文；打开此窗口不联网。', cls: 'ww-note' });
      const box = root.createDiv('ww-collect-word');`);
  text = once(text, "const phonetic = [this.lookup.phonetics.uk ?", "const phonetic = this.lookup.saved ? this.lookup.phonetic : [this.lookup.phonetics.uk ?");
  text = once(text, "text: '释义、标签、例句来自有道词典（在线）；点“添加生词”才会写入词条。'", "text: this.lookup.saved ? '已保存词条；保留原有释义、音标与例句来源。' : '释义、标签、例句来自有道词典（在线）；点“添加生词”才会写入词条。'");
  text = once(text, "this.notice || '在线查词没有结果；可以手动填写中文释义再保存。'", "this.notice || '尚未在线查询；可以手动填写中文释义再保存。'");
  text = once(text, '    this.busy = true; this.render();\n    try { this.lookup = await this.plugin.enrichWord(this.draft.text); this.chosen = 0; }', '    if (this.busy) return;\n    this.busy = true; this.notice = \'\'; this.render();\n    try { this.lookup = await this.plugin.enrichWord(this.draft.text); this.chosen = 0; }');
  text = once(text, "      if (this.lookup) await this.plugin.transact(state => Collect.setExtras(state, Core.idOf(this.draft.text), this.lookup), ['extras', this.draft.text]);", "      if (this.lookup && !this.lookup.saved) await this.plugin.transact(state => Collect.setExtras(state, Core.idOf(this.draft.text), this.lookup), ['extras', this.draft.text]);");
  if (/Core\.Dictionary|this(?:\.plugin)?\.dictionary\b/.test(text)) throw Error('Unremoved offline dictionary use in final main factory');
  return text;
}
function collect(text) {
  text = once(text, '      entry.phoneticUk = uk; entry.phoneticUs = us;', '      if (!entry.phoneticUk) entry.phoneticUk = uk;\n      if (!entry.phoneticUs) entry.phoneticUs = us;');
  return once(text, 'text(input.phonetic, 200), [], text(input.source, 300)', "state.entries.some(entry => Core.keyOf(entry.word) === Core.keyOf(word) && entry.phonetic) ? '' : text(input.phonetic, 200), [], text(input.source, 300)");
}
function syncHost(text) {
  return once(text, '    if (this.plugin.dictionary) this.plugin.dictionary = new Core.Dictionary(path => this.plugin.readText(path), this.plugin.state.settings);', '    // Saved-entry references need no external dictionary refresh.');
}
module.exports = { main, collect, syncHost };
