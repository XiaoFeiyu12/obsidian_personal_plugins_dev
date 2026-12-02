'use strict';
// Exact, fail-closed overlays. Keep the deployed core/UI rather than unrelated candidates.
function once(text, before, after) {
  if (!text.includes(before) || text.indexOf(before) !== text.lastIndexOf(before)) throw new Error('Missing/ambiguous sync overlay: ' + before.slice(0, 90));
  return text.replace(before, () => after);
}
function main(text) {
  text = once(text, "const UI = require('./ui.js');", "const UI = require('./ui.js');\nconst { SyncHost } = require('./sync-host.js');");
  text = once(text, '      getState: () => this.plugin.state,', `      getState: () => this.plugin.state,
      syncInfo: () => this.plugin.sync.info(),
      refreshSync: () => this.plugin.sync.refresh(),
      enableSync: () => this.plugin.sync.enable(),
      resolveSync: (id, choice, token) => this.plugin.sync.resolve(id, choice, token),`);
  const start = text.indexOf('    // One-time backfill:'), end = text.indexOf('    this.dictionary =', start);
  if (start < 0 || end < 0) throw new Error('Unknown onload migration shape');
  text = text.slice(0, start) + `    this.pending = Promise.resolve(); this.externalConflict = false;
    this.sync = new SyncHost(this);
    await this.sync.initialize(loaded);
    this.registerEvent(this.app.vault.on('create', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('modify', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('delete', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.sync.changed(file, oldPath)));
` + text.slice(end);
  const ta = text.indexOf('  transact(change) {'), tb = text.indexOf('  async addWord(', ta);
  if (ta < 0 || tb < 0) throw new Error('Unknown transact shape');
  text = text.slice(0, ta) + '  transact(change, intent) { return this.sync.transact(change, intent); }\n' + text.slice(tb);
  const ea = text.indexOf('  async onExternalSettingsChange() {'), eb = text.indexOf('  onunload()', ea);
  if (ea < 0 || eb < 0) throw new Error('Unknown external-settings shape');
  text = text.slice(0, ea) + '  async onExternalSettingsChange() { return this.sync.refresh(); }\n' + text.slice(eb);
  text = once(text, '  onunload() {', '  onunload() { this.sync?.close();');
  const calls = [
    ['Core.mergeImport(state, prepared)', "['import', prepared]"],
    ['Core.setAliases(state, id, answers)', "['aliases', id, answers]"],
    ['Core.saveMaterial(state, module, draft)', "['material', module, draft]"],
    ['Core.addTopic(state, name)', "['topic', name]"],
    ['Core.renameTopic(state, from, to)', "['rename-topic', from, to]"],
    ['Core.updateWord(state, id, draft)', "['word-edit', id, draft]"],
    ['Core.acceptTypedAsCorrect(state, { id, mode, typed, eventId })', "['accept', id, mode, typed, eventId]"]
  ];
  for (const [call, intent] of calls) text = once(text, 'this.plugin.transact(state => ' + call + ')', 'this.plugin.transact(state => ' + call + ', ' + intent + ')');
  text = once(text, 'this.plugin.transact(state => Core.review(state, event))', `this.plugin.transact(state => {
        const entry = state.entries.find(row => row.id === event.id);
        const token = entry ? Core.wordEditToken(entry) + JSON.stringify([entry.acceptedAnswers, state.settings.ignoreCase]) : null;
        if (event.questionToken && event.questionToken !== token) throw new Error('当前题面的词条或判分设置已同步更新；输入仍保留，请核对后重新开始此题');
        return Core.review(state, event);
      }, ['review', event])`);
  text = once(text, "const draft = { ...Core.DEFAULTS, ...this.plugin.state.settings };", "const settingsBase = JSON.stringify(this.plugin.state.settings);\n    const draft = { ...Core.DEFAULTS, ...this.plugin.state.settings };");
  text = once(text, 'await this.plugin.transact(state => { const next = Core.clone(state); next.settings = draft; next.revision++; return next; });', `await this.plugin.transact(state => {
          if (JSON.stringify(state.settings) !== settingsBase) throw new Error('设置已在另一设备或视图更新；当前表单未覆盖，请重新打开设置核对');
          const next = Core.clone(state); next.settings = draft; next.revision++; return next;
        }, ['settings', draft, settingsBase]);`);
  text = once(text, "return Core.addWord(state, word, sense, current?.phonetic ? '' : candidate, [], source);\n    });", "return Core.addWord(state, word, sense, current?.phonetic ? '' : candidate, [], source);\n    }, ['add-word', word, sense, phonetic, source]);");
  text = once(text, '      next.settings = { ...next.settings, practiceModel: value };\n      next.revision++;\n      return next;\n    });', "      next.settings = { ...next.settings, practiceModel: value };\n      next.revision++;\n      return next;\n    }, ['practice-model', value]);");
  text = once(text, '      return next;\n    });\n    return additions.length;', "      return next;\n    }, ['practice-materials', materials]);\n    return additions.length;");
  return text;
}
function ui(text) {
  text = once(text, "  'use strict';", "  'use strict';\n  const SyncUI = require('./sync-ui.js');");
  text = once(text, "      root.replaceChildren(); root.classList.add('word-workbench');", "      root.replaceChildren(); root.classList.add('word-workbench');\n      SyncUI.mount(root, host);");
  text = once(text, "      s.eventId = 'ww-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);", "      s.eventId = 'ww-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);\n      const entry = activeEntry();\n      s.questionToken = entry ? Core.wordEditToken(entry) + JSON.stringify([entry.acceptedAnswers, host.getState().settings.ignoreCase]) : null;");
  text = once(text, 'typed: s.typed, eventId: s.eventId });', 'typed: s.typed, eventId: s.eventId, questionToken: s.questionToken });');
  text = once(text, 'return { render, start, invalidatePractice()', 'return { render, start, onSyncUpdate() { SyncUI.mount(root, host); }, invalidatePractice()');
  text = once(text, "      el('p', '进度在 .obsidian/plugins/word-workbench/data.json，由 Remotely Save 等工具同步；只同步 Markdown 不会带进度。', '', sync);", "      el('p', '同步状态见上方。日志启用后，新进度在学习数据记录中；旧 data.json 只保留启用前的进度。', '', sync);");
  text = once(text, "      el('p', '换设备前先停止作答并完成同步，再重新加载插件；两台同时刷词本版不能合并。这里显示本机版本，不代表云端已同步。', '', sync);", "      el('p', '先确认 Sync 收发完成再换设备；日志按唯一编号合并，真实修改冲突会保留双方并提示。这里不代表云端已同步。', '', sync);");
  return text;
}
module.exports = { main, ui };
