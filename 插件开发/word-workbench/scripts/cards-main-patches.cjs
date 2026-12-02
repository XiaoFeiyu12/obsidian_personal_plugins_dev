'use strict';
const { once } = require('./cards-ui-patches.cjs');
function main(text) {
  text = once(text, "const OnlineReference = require('./online-dictionary-host.js');",
    "const OnlineReference = require('./online-dictionary-host.js');\nconst EnrichHost = require('./enrich-host.js');\nconst Pronounce = require('./pronounce.js');\nconst Collect = require('./collect.js');", 'requires');
  text = once(text, "const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform, requestUrl } = require('obsidian');",
    "const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform, requestUrl, Modal, Menu } = require('obsidian');", 'obsidian imports');
  // 视图新增的能力：发音、补全、收藏、助手；都只在用户操作时触发。
  text = once(text, "      openPath: path => this.app.workspace.openLinkText(path, '', false)\n    });",
    `      openPath: path => this.app.workspace.openLinkText(path, '', false),
      say: (kind, text, accent) => this.plugin.player.say(kind, text, accent),
      enrichWord: word => this.plugin.enrichWord(word),
      saveExtras: (id, extras) => this.plugin.transact(state => Collect.setExtras(state, id, extras), ['extras', id, extras]),
      toggleStar: id => this.plugin.transact(state => Collect.toggleStar(state, id), ['star', id]),
      saveExtrasMany: rows => this.plugin.transact(state => Collect.setExtrasMany(state, rows), ['extras-batch', rows.map(row => row.id)]),
      assistantAsk: question => this.plugin.assistantAsk(question)
    });`, 'view host');
  text = once(text, "    this.dictionary = new Core.Dictionary(path => this.readText(path), this.state.settings);",
    `    this.dictionary = new Core.Dictionary(path => this.readText(path), this.state.settings);
    this.enrichment = EnrichHost.createClient(requestUrl);
    this.player = Pronounce.createPlayer();`, 'plugin clients');
  text = once(text, "    this.addSettingTab(new WordSettings(this.app, this));",
    `    this.addSettingTab(new WordSettings(this.app, this));
    // 桌面与移动端都可用：命令面板与编辑器右键菜单走同一条收录流程。
    this.addCommand({
      id: 'collect-selection',
      name: '把选中的英文收录为词条',
      editorCallback: editor => { void this.collectSelection(editor).catch(error => new Notice(error.message)); }
    });
    this.addCommand({
      id: 'open-study-board',
      name: '打开智能看板',
      callback: () => { void this.openView('visuals').catch(error => new Notice(error.message)); }
    });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu, editor) => {
      const selected = editor.getSelection();
      if (!selected || !/[A-Za-z]/.test(selected) || selected.length > 400) return;
      menu.addItem(item => item.setTitle('收录为词条').setIcon('book-plus').onClick(() => {
        void this.collectSelection(editor).catch(error => new Notice(error.message));
      }));
    }));`, 'commands and menu');
  // 收录：选区 → 浮窗（词/句）→ 确认 → 写入
  text = once(text, '  async openView(mode) {',
    `  async collectSelection(editor) {
    const selection = String(editor.getSelection() || '').replace(/\\s+/g, ' ').trim();
    if (!selection || !/[A-Za-z]/.test(selection)) throw new Error('请先选中英文单词或句子');
    if (selection.length > 400) throw new Error('一次最多收录 400 字符；整段请先拆开');
    const from = editor.getCursor('from'), file = this.app.workspace.getActiveFile();
    const context = {
      path: file ? file.path : '',
      line: from ? from.line + 1 : 0,
      sentence: this.sentenceAround(editor.getValue(), from)
    };
    const word = selection.match(/^[A-Za-z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*){0,3}$/);
    new CollectModal(this.app, this, { text: selection, kind: word ? 'word' : 'sentence', context }).open();
  }
  // 取选区所在的整句，只用于原文对比；不做语法分析。
  sentenceAround(value, cursor) {
    const text = String(value || '');
    if (!cursor) return '';
    const lines = text.split(/\\r?\\n/), line = lines[cursor.line] || '';
    const offset = Math.max(0, Math.min(line.length, cursor.ch));
    const before = line.slice(0, offset), after = line.slice(offset);
    const start = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '), before.lastIndexOf('。')) + 1;
    const endMatch = after.match(/[.!?。]/);
    const end = endMatch ? offset + endMatch.index + 1 : line.length;
    return line.slice(start, end).trim().slice(0, 600);
  }
  async enrichWord(word) {
    return this.enrichment.lookup(word, { consent: true });
  }
  async translateSentence(sentence) {
    const result = await this.enrichment.translate(sentence, { consent: true });
    return result.text;
  }
  async assistantAsk(question) {
    if (!Platform.isDesktopApp) throw new Error('AI 助手只在电脑端可用；手机与平板可以正常背词');
    const text = String(question || '').trim();
    if (!text || text.length > 4000) throw new Error('问题须为 1–4000 字符');
    if (this.assistantBusy) throw new Error('上一次提问还没结束');
    this.assistantBusy = true;
    try {
      const summary = Core.todayStats(this.state);
      const payload = { question: text, summary: { day: summary.day, entries: summary.words, dueRecognition: summary.dueRecognition,
        dueSpelling: summary.dueSpelling, reviewed: summary.reviewed, attempts: summary.attempts, correct: summary.correct } };
      let model = String(this.state.settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim();
      if (model === Core.CLAUDIAN_MODEL_CHOICE) model = await this.claudianModel();
      const base = this.app.vault.adapter.getBasePath?.();
      if (!base) throw new Error('AI 助手需要电脑本地文件系统');
      const script = String(base).replace(/[\\\\/]+$/, '') + '/90-助手区/单词插件/scripts/vocabulary-assistant.cjs';
      const node = String(this.state.settings.practiceNode || Core.DEFAULTS.practiceNode).trim() || 'node';
      const { spawn } = require('child_process');
      const args = [script, '--run'];
      if (model) args.push('--model=' + model);
      return await new Promise((resolve, reject) => {
        let child, output = '', settled = false, timer;
        const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
        try { child = spawn(node, args, { cwd: base, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); }
        catch (error) { finish(new Error('无法启动 AI 助手：' + error.message)); return; }
        timer = setTimeout(() => { try { child.kill(); } catch (_) {} finish(new Error('AI 助手超时；已保存的学习数据不受影响')); }, 3 * 60 * 1000);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', chunk => { output += chunk; if (output.length > 200000) { try { child.kill(); } catch (_) {} finish(new Error('AI 返回内容过长')); } });
        child.stderr.on('data', () => {});
        child.stdin.on('error', () => finish(new Error('无法传入提问')));
        child.on('error', error => finish(new Error('无法启动 AI 助手：' + error.message)));
        child.on('close', code => {
          if (settled) return;
          let parsed;
          try { parsed = JSON.parse(output.trim()); } catch (_) { finish(new Error('AI 助手没有返回有效结果')); return; }
          if (code !== 0 || !parsed || parsed.ok !== true) finish(new Error((parsed && parsed.error) || 'AI 助手失败'));
          else finish(null, String(parsed.answer || ''));
        });
        child.stdin.end(JSON.stringify(payload));
      });
    } finally { this.assistantBusy = false; }
  }
  async openView(mode) {`, 'commands and menu');
  // 收录浮窗
  text = once(text, "module.exports = class WordWorkbench extends Plugin {",
    `class CollectModal extends Modal {
  constructor(app, plugin, draft) {
    super(app);
    this.plugin = plugin;
    this.draft = draft;
    this.value = draft.kind === 'word' ? draft.text : '';
    this.chosen = null;
    this.lookup = null;
    this.busy = false;
    this.notice = '';
  }
  async onOpen() {
    this.contentEl.addClass('ww-collect-modal');
    this.render();
    if (this.draft.kind === 'word') await this.load();
  }
  render() {
    const root = this.contentEl;
    root.replaceChildren();
    const head = root.createDiv('ww-collect-head');
    head.createEl('h2', { text: this.draft.kind === 'word' ? '收录生词' : '收录句子' });
    const speak = head.createEl('button', { text: this.draft.kind === 'word' ? '\\u{1F50A}' : '朗读', cls: 'ww-ghost' });
    speak.addEventListener('click', () => { void this.plugin.player.say(this.draft.kind, this.draft.text).catch(error => { this.notice = error.message; this.render(); }); });
    const close = head.createEl('button', { text: '关闭', cls: 'ww-ghost' });
    close.addEventListener('click', () => this.close());
    if (this.draft.context && this.draft.context.path) {
      root.createEl('p', { text: '原文：' + this.draft.context.path + (this.draft.context.line ? ' · 第 ' + this.draft.context.line + ' 行' : ''), cls: 'ww-note' });
    }
    if (this.draft.kind === 'sentence') {
      root.createEl('blockquote', { text: this.draft.text, cls: 'ww-collect-sentence' });
      const translate = root.createEl('button', { text: this.translation || '在线翻译这句', cls: 'ww-primary' });
      translate.disabled = this.busy;
      translate.addEventListener('click', () => { void this.doTranslate(); });
      if (this.translation) {
        root.createEl('p', { text: this.translation, cls: 'ww-collect-translation' });
        root.createEl('p', { text: '译文来自有道词典（在线），仅供参考，不会存成释义。', cls: 'ww-note' });
      }
    } else {
      const box = root.createDiv('ww-collect-word');
      box.createEl('strong', { text: this.draft.text, cls: 'ww-collect-word-text' });
      if (this.lookup) {
        const phonetic = [this.lookup.phonetics.uk ? '/' + this.lookup.phonetics.uk + '/' : '', this.lookup.phonetics.us ? '美 /' + this.lookup.phonetics.us + '/' : ''].filter(Boolean).join(' · ');
        if (phonetic) box.createEl('span', { text: phonetic, cls: 'ww-phonetic' });
        const tags = box.createDiv('ww-card-tags');
        for (const tag of this.lookup.tags) tags.createSpan({ text: tag, cls: 'ww-tag' });
        if (this.lookup.plural) tags.createSpan({ text: '复数：' + this.lookup.plural, cls: 'ww-tag ww-tag-muted' });
        const list = root.createEl('ol', { cls: 'ww-sense-list' });
        this.lookup.senses.forEach((sense, index) => {
          const item = list.createEl('li', { cls: 'ww-sense-item' });
          const button = item.createEl('button', { cls: 'ww-sense-choice' + (this.chosen === index ? ' ww-sense-chosen' : '') });
          button.createSpan({ text: String(index + 1), cls: 'ww-sense-number' });
          button.createSpan({ text: sense.pos || '', cls: 'ww-sense-pos' });
          button.createSpan({ text: sense.meaning, cls: 'ww-sense-meaning' });
          button.addEventListener('click', () => { this.chosen = index; this.render(); });
        });
        for (const example of this.lookup.examples.slice(0, 3)) {
          root.createEl('p', { text: example.english, cls: 'ww-example-en' });
          root.createEl('p', { text: example.chinese, cls: 'ww-example-cn' });
        }
        root.createEl('p', { text: '释义、标签、例句来自有道词典（在线）；点“添加生词”才会写入词条。', cls: 'ww-note' });
      } else if (!this.busy) {
        root.createEl('p', { text: this.notice || '在线查词没有结果；可以手动填写中文释义再保存。', cls: 'ww-note' });
      }
      const meaning = root.createEl('input', { cls: 'ww-collect-input' });
      meaning.placeholder = '中文释义（可从上面选，也可手填）';
      meaning.value = this.manual || '';
      meaning.addEventListener('input', () => { this.manual = meaning.value; });
      this.manualField = meaning;
      const save = root.createEl('button', { text: this.busy ? '保存中…' : '添加生词', cls: 'ww-primary' });
      save.disabled = this.busy;
      save.addEventListener('click', () => { void this.doSaveWord(); });
    }
    if (this.notice) root.createEl('p', { text: this.notice, cls: 'ww-error' });
  }
  async load() {
    this.busy = true; this.render();
    try { this.lookup = await this.plugin.enrichWord(this.draft.text); this.chosen = 0; }
    catch (error) { this.notice = error.message; }
    this.busy = false; this.render();
  }
  async doTranslate() {
    this.busy = true; this.notice = ''; this.render();
    try { this.translation = await this.plugin.translateSentence(this.draft.text); }
    catch (error) { this.notice = error.message; }
    this.busy = false; this.render();
  }
  async doSaveWord() {
    const chosen = this.lookup && this.chosen != null ? this.lookup.senses[this.chosen] : null;
    const meaning = (chosen && chosen.meaning) || String(this.manual || '').trim();
    if (!meaning) { this.notice = '请选择或填写中文释义'; this.render(); return; }
    this.busy = true; this.render();
    try {
      const phonetic = this.lookup ? (this.lookup.phonetics.uk ? '/' + this.lookup.phonetics.uk + '/' : '') : '';
      const result = await this.plugin.transact(state => Collect.collect(state, {
        word: this.draft.text, sense: { pos: (chosen && chosen.pos) || '', meaning },
        phonetic, source: this.draft.context && this.draft.context.path ? '[[' + this.draft.context.path + ']]' : '',
        context: this.draft.context
      }), ['collect', this.draft.text, meaning]);
      if (this.lookup) await this.plugin.transact(state => Collect.setExtras(state, Core.idOf(this.draft.text), this.lookup), ['extras', this.draft.text]);
      new Notice(result.created ? '已收录 ' + this.draft.text : '已合并义项：' + this.draft.text);
      this.close();
    } catch (error) { this.notice = error.message; this.busy = false; this.render(); }
  }
}
module.exports = class WordWorkbench extends Plugin {`, 'collect modal');
  return text;
}
module.exports = { main };
