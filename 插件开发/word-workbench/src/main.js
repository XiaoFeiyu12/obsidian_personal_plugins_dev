'use strict';
const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform } = require('obsidian');
const Core = require('./core.js');
const UI = require('./ui.js');
const { parsePracticeDraft } = require('./practice-draft.js');
const VIEW = 'word-workbench-view';

class WordView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; }
  getViewType() { return VIEW; }
  getDisplayText() { return 'Word Workbench'; }
  getIcon() { return 'book-open-check'; }
  async onOpen() {
    this.ui = UI.mount(this.contentEl, {
      getState: () => this.plugin.state,
      canImport: () => this.plugin.hasLegacySource(),
      sourceExists: source => this.plugin.sourceExists(source),
      lookup: word => this.plugin.dictionary.lookup(word),
      phonetic: word => this.plugin.dictionary.phonetic(word),
      prepareImport: () => this.plugin.prepareImport(),
      applyImport: prepared => this.plugin.transact(state => Core.mergeImport(state, prepared)),
      addWord: (word, sense, phonetic, source) => this.plugin.addWord(word, sense, phonetic, source),
      saveAliases: (id, answers) => this.plugin.transact(state => Core.setAliases(state, id, answers)),
      saveMaterial: (module, draft) => this.plugin.transact(state => Core.saveMaterial(state, module, draft)),
      rewriteMaterial: (module, draft) => this.plugin.transact(state => Core.rewriteMaterial(state, module, draft)),
      suggestRewrite: (module, draft, options) => this.plugin.suggestRewrite(module, draft, options),
      saveRefinement: (module, draft) => this.plugin.transact(state => Core.saveRefinement(state, module, draft)),
      reviewRefinement: (id, revisionId, options) => this.plugin.reviewRefinement(id, revisionId, options),
      readPracticeDraft: path => this.plugin.readPracticeDraft(path),
      canRefine: () => Platform.isDesktopApp,
      addTopic: name => this.plugin.transact(state => Core.addTopic(state, name)),
      renameTopic: (from, to) => this.plugin.transact(state => Core.renameTopic(state, from, to)),
      updateWord: (id, draft) => this.plugin.transact(state => Core.updateWord(state, id, draft)),
      record: event => this.plugin.transact(state => Core.review(state, event)),
      acceptTyped: (id, mode, typed, eventId) => this.plugin.transact(state => Core.acceptTypedAsCorrect(state, { id, mode, typed, eventId })),
      openSource: source => this.plugin.openSource(source),
      canGrade: () => Platform.isDesktopApp,
      practiceInbox: () => this.plugin.practiceInbox(),
      practiceNotes: () => this.plugin.practiceNotes(),
      practiceConfig: () => ({
        model: String(this.plugin.state.settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim()
      }),
      setPracticeModel: model => this.plugin.setPracticeModel(model),
      practiceModelChoices: () => this.plugin.practiceModelChoices(),
      claudianModel: () => this.plugin.claudianModel(),
      gradePractice: () => this.plugin.gradePractice(),
      importPractice: files => this.plugin.importPractice(files),
      openPath: path => this.app.workspace.openLinkText(path, '', false)
    });
  }
  async onClose() { this.ui?.destroy(); this.ui = null; }
}
class WordSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const container = this.containerEl; container.replaceChildren();
    const title = container.ownerDocument.createElement('h2'); title.textContent = 'Word Workbench · 词汇设置'; container.appendChild(title);
    const draft = { ...this.plugin.state.settings };
    const note = container.ownerDocument.createElement('p'); note.textContent = '路径均相对于当前 Vault；不支持盘符、网络地址或 ..。保存设置不搬动源文件。跨设备同时写入尚不支持，请只在一台设备上复习。'; container.appendChild(note);
    for (const [key, label] of [['dictionaryRoot', '本地词典目录'], ['supplementPath', '可选音标补充 JSON'], ['practiceInbox', '手写练习收件箱'], ['practiceScript', '批改脚本']]) {
      new Setting(container).setName(label).addText(text => text.setValue(draft[key] ?? Core.DEFAULTS[key]).onChange(value => { draft[key] = value; }));
    }
    new Setting(container).setName('Node 可执行文件').setDesc('默认 node；若插件找不到 Node，可填 Node 执行文件的完整路径。')
      .addText(text => text.setValue(draft.practiceNode ?? Core.DEFAULTS.practiceNode).onChange(value => { draft.practiceNode = value; }));
    new Setting(container).setName('默写忽略大小写').setDesc('无论开关如何，首尾/重复空格会统一；标点与词序仍严格匹配。')
      .addToggle(toggle => toggle.setValue(draft.ignoreCase).onChange(value => { draft.ignoreCase = value; }));
    new Setting(container).setName('每日新录词上限').setDesc('每个方向每天最多引入多少个新录入的词；旧系统导入的词不受此限。填 0 表示不限制。到期复习也不受此限。')
      .addText(text => text.setValue(String(draft.dailyNewLimit ?? Core.DEFAULTS.dailyNewLimit)).onChange(value => { draft.dailyNewLimit = Number(value.trim()); }));
    new Setting(container).setName('保存设置').addButton(button => button.setButtonText('保存').onClick(async () => {
      try {
        for (const key of ['dailyPath', 'dictionaryRoot', 'supplementPath', 'legacyLogPath', 'practiceInbox', 'practiceScript']) draft[key] = Core.vaultPath(draft[key]);
        draft.practiceModel = String(draft.practiceModel ?? '').trim();
        if (draft.practiceModel.length > 100 || /[\r\n]/.test(draft.practiceModel)) throw new Error('模型名称无效');
        if (!Number.isSafeInteger(draft.dailyNewLimit) || draft.dailyNewLimit < 0) throw new Error('每日新词上限应为非负整数');
        await this.plugin.transact(state => { const next = Core.clone(state); next.settings = draft; next.revision++; return next; });
        this.plugin.dictionary = new Core.Dictionary(path => this.plugin.readText(path), draft); new Notice('单词本设置已保存；未搬动任何文件');
      } catch (error) { new Notice('设置未保存：' + error.message); }
    }));
  }
}
module.exports = class WordWorkbench extends Plugin {
  async onload() {
    const loaded = await this.loadData();
    this.state = loaded == null ? Core.freshState() : Core.validateState(loaded);
    // One-time backfill: apply archived SR schedules to entries imported by an older build.
    if (!this.state.legacyScheduleApplied && this.state.entries.length) {
      const next = Core.clone(this.state), applied = Core.applyLegacySchedules(next);
      next.legacyScheduleApplied = true;
      if (applied) next.revision++;
      await this.saveData(next);
      this.state = Core.validateState(next);
    }
    this.pending = Promise.resolve(); this.externalConflict = false;
    this.dictionary = new Core.Dictionary(path => this.readText(path), this.state.settings);
    this.registerView(VIEW, leaf => new WordView(leaf, this));
    this.addRibbonIcon('book-open-check', 'Word Workbench · 英语工作台', () => { void this.openView().catch(error => new Notice(error.message)); });
    this.addCommand({ id: 'open-word-workbench', name: '打开英语工作台（词汇 / 翻译 / 写作）', callback: () => { void this.openView().catch(error => new Notice(error.message)); } });
    this.addCommand({ id: 'review-spelling', name: '中文默写（输入判分）', callback: () => { void this.openView('spelling').catch(error => new Notice(error.message)); } });
    this.addCommand({ id: 'review-recognition', name: '英文认词', callback: () => { void this.openView('recognition').catch(error => new Notice(error.message)); } });
    this.addSettingTab(new WordSettings(this.app, this));
    // 收件箱或批改笔记被增删改名时，练习页立即重读，不显示过期列表。
    let practiceTimer = null;
    const schedulePracticeRefresh = () => {
      if (practiceTimer) return;
      practiceTimer = setTimeout(() => {
        practiceTimer = null;
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
          const ui = leaf.view?.ui;
          if (!ui) continue;
          if (ui.invalidatePractice) ui.invalidatePractice(); else ui.render();
        }
      }, 250);
    };
    const refreshPractice = file => {
      const filePath = typeof file === 'string' ? file : (file && file.path) || '';
      const inbox = Core.vaultPath(this.state.settings.practiceInbox || Core.DEFAULTS.practiceInbox);
      if (filePath === inbox || filePath.startsWith(inbox + '/')
        || Core.PRACTICE_NOTE_DIRS.some(dir => filePath.startsWith(dir + '/'))) schedulePracticeRefresh();
    };
    this.registerEvent(this.app.vault.on('delete', refreshPractice));
    this.registerEvent(this.app.vault.on('create', refreshPractice));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => { refreshPractice(file); refreshPractice(oldPath); }));
    // No automatic imports, global keyboard overrides or SR hooks.
  }
  async readText(relativePath) {
    const path = Core.vaultPath(relativePath), file = this.app.vault.getAbstractFileByPath(path);
    if (!file || typeof file.extension !== 'string') throw new Error('找不到本地文件：' + path);
    return this.app.vault.read(file);
  }
  transact(change) {
    const job = this.pending.then(async () => {
      if (this.externalConflict) throw new Error('检测到外部状态更改，已暂停写入。请关闭另一设备后重新加载插件，勿覆盖同步数据。');
      const next = Core.validateState(change(this.state));
      await this.saveData(next);
      this.state = next;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view?.ui?.render();
      return next;
    });
    this.pending = job.catch(() => {}); return job;
  }
  async addWord(word, sense, phonetic = '', source = '') {
    const reference = Core.parseSource(source);
    if (reference) {
      const file = this.app.vault.getAbstractFileByPath(reference.path);
      if (!file || typeof file.extension !== 'string') throw new Error('找不到库内原文文件：' + reference.path);
    }
    let candidate = phonetic;
    if (!candidate) {
      try { candidate = await this.dictionary.phonetic(word); } catch (_) { candidate = ''; }
    }
    // Missing-index/status messages aren't pronunciation data; don't persist them.
    if (typeof candidate !== 'string' || /暂缺|不可用|占位符/.test(candidate)) candidate = '';
    return this.transact(state => {
      const current = state.entries.find(entry => Core.keyOf(entry.word) === Core.keyOf(word));
      // Recheck after async lookup/in the write queue: a concurrent manual edit wins.
      return Core.addWord(state, word, sense, current?.phonetic ? '' : candidate, [], source);
    });
  }
  async prepareImport() {
    const settings = this.state.settings;
    const root = Core.vaultPath(settings.dailyPath) + '/', logs = Core.vaultPath(settings.legacyLogPath) + '/';
    const files = this.app.vault.getMarkdownFiles().filter(f => f.path.startsWith(root) && /^\d{4}-\d{2}-\d{2}\.md$/.test(f.path.slice(root.length))).sort((a, b) => a.path.localeCompare(b.path));
    if (!files.length) throw new Error('指定目录下没有每日单词笔记；请在插件设置核对相对路径。');
    const logFiles = this.app.vault.getFiles().filter(f => f.path.startsWith(logs) && /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f.path.slice(logs.length)));
    const docs = await Promise.all(files.map(async file => ({ path: file.path, text: await this.app.vault.read(file) })));
    const logDocs = await Promise.all(logFiles.map(async file => ({ path: file.path, text: await this.app.vault.read(file) })));
    return Core.prepareImport(docs, logDocs);
  }
  hasLegacySource() {
    const prefix = Core.vaultPath(this.state.settings.dailyPath) + '/';
    return this.app.vault.getMarkdownFiles().some(file => file.path.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}\.md$/.test(file.path.slice(prefix.length)));
  }
  sourceExists(value) {
    try {
      const source = Core.parseSource(value), file = source && this.app.vault.getAbstractFileByPath(source.path);
      return Boolean(file && typeof file.extension === 'string');
    } catch { return false; }
  }
  async openSource(value) {
    const wiki = String(value).match(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/);
    const target = wiki ? wiki[1] : String(value), [path] = target.split('#');
    Core.vaultPath(path);
    if (!this.app.vault.getAbstractFileByPath(path)) throw new Error('原记录已不在该路径：' + path);
    await this.app.workspace.openLinkText(target, '', false);
  }
  async practiceInbox() {
    const inbox = Core.vaultPath(this.state.settings.practiceInbox || Core.DEFAULTS.practiceInbox), root = inbox + '/';
    const files = [];
    const walk = async dir => {
      let listing;
      try { listing = await this.app.vault.adapter.list(dir); } catch (_) { return; }
      for (const file of listing.files || []) if (Core.PRACTICE_IMAGE_RE.test(file)) files.push(file.startsWith(root) ? file.slice(root.length) : file);
      for (const folder of listing.folders || []) await walk(folder);
    };
    await walk(inbox);
    return { root: inbox, files: files.sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')) };
  }
  /** 把选中的图片写入收件箱；桌面与平板都可用，仍是临时文件，批完即删。 */
  async importPractice(files) {
    const inbox = Core.vaultPath(this.state.settings.practiceInbox || Core.DEFAULTS.practiceInbox);
    const adapter = this.app.vault.adapter;
    const exists = path => adapter.exists(path);
    if (!(await exists(inbox))) {
      try { await this.app.vault.createFolder(inbox); }
      catch (error) { if (!(await exists(inbox))) throw new Error('无法创建收件箱：' + inbox); }
    }
    const names = [];
    for (const file of Array.from(files || [])) {
      if (!file || typeof file.name !== 'string') continue;
      const raw = file.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, '').trim();
      if (!Core.PRACTICE_IMAGE_RE.test(raw)) throw new Error('只支持 PNG / JPG / WebP：' + file.name);
      if (file.size > 25 * 1024 * 1024) throw new Error('单张图片超过 25MB，未导入：' + raw);
      const extension = (raw.match(/\.[^.]+$/) || [''])[0], base = raw.slice(0, raw.length - extension.length);
      let candidate = raw;
      for (let suffix = 2; await exists(inbox + '/' + candidate); suffix++) candidate = base + '-' + suffix + extension;
      await adapter.writeBinary(inbox + '/' + candidate, new Uint8Array(await file.arrayBuffer()));
      names.push(candidate);
    }
    if (!names.length) throw new Error('没有选中可用的图片');
    return { added: names.length, names };
  }
  async practiceNotes() {
    const notes = [];
    for (const dir of Core.PRACTICE_NOTE_DIRS) {
      const prefix = dir + '/';
      for (const file of this.app.vault.getMarkdownFiles()) {
        if (!file.path.startsWith(prefix) || !/^AI-批改-/.test(file.path.slice(prefix.length))) continue;
        notes.push({ path: file.path, name: file.basename, module: dir.includes('/翻译/') ? 'translation' : 'writing', mtime: file.stat?.mtime || 0 });
      }
    }
    return notes.sort((a, b) => b.mtime - a.mtime).slice(0, 12);
  }
  async readPracticeDraft(path) {
    const source = Core.vaultPath(path);
    const dir = Core.PRACTICE_NOTE_DIRS.find(dir => source.startsWith(dir + '/') && /^AI-批改-[^/]+\.md$/.test(source.slice(dir.length + 1)));
    if (!dir) throw new Error('只能从当前翻译/写作的批改笔记带入原稿');
    return parsePracticeDraft(await this.readText(source), source, dir.includes('/翻译/') ? 'translation' : 'writing');
  }
  async reviewRefinement(id, revisionId, options = {}) {
    if (options.consent !== true) throw new Error('请先确认本次发送的原稿、修改稿与所选表达');
    if (!Platform.isDesktopApp) throw new Error('AI复批仅在电脑端运行；其他设备可以整理表达和保存修改稿');
    if (this.coaching) throw new Error('本次AI复批尚未结束，请勿重复发送');
    this.coaching = true;
    try {
      await this.pending;
      const request = Core.refinementRequest(this.state, id, revisionId);
      let model = String(this.state.settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim();
      if (model === Core.CLAUDIAN_MODEL_CHOICE) model = await this.claudianModel();
      const result = await this.runExpressionCoach(request, model);
      if (!result || result.ok !== true || result.dryRun !== false || result.revisionId !== revisionId) throw new Error('AI未返回对应版本的有效批改；原稿和修改稿未改变');
      return await this.transact(state => Core.attachRefinementFeedback(state, id, revisionId, result.feedback));
    } finally { this.coaching = false; }
  }
  async suggestRewrite(module, draft, options = {}) {
    if (options.consent !== true) throw new Error('请先确认本次发送的素材、选中片段与相关改法');
    if (!Platform.isDesktopApp) throw new Error('AI提示仅在电脑端运行；手动替换不受影响');
    if (this.coaching) throw new Error('上一次AI请求尚未结束，请勿重复发送');
    this.coaching = true;
    try {
      await this.pending;
      const revisionId = 'rev-rewrite-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      const request = Core.rewriteRequest(this.state, module, draft, revisionId);
      let model = String(this.state.settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim();
      if (model === Core.CLAUDIAN_MODEL_CHOICE) model = await this.claudianModel();
      const result = await this.runExpressionCoach(request, model);
      if (!result || result.ok !== true || result.dryRun !== false || result.revisionId !== revisionId) throw new Error('AI未返回本次选区的有效提示；素材未改变');
      Core.checkFeedback(result.feedback, request.expressions.map(item => item.id));
      Core.rewritePreview(this.state, module, draft); // Reject results against an edited material.
      return Core.clone(result.feedback); // Display-only; no learning-data write or automatic replacement.
    } finally { this.coaching = false; }
  }
  runExpressionCoach(request, model) {
    const base = this.app.vault.adapter.getBasePath?.();
    if (!base) return Promise.reject(new Error('AI复批需要电脑本地文件系统'));
    const script = String(base).replace(/[\\/]+$/, '') + '/90-助手区/单词插件/scripts/expression-coach.cjs';
    const command = [script, '--run'];
    if (model) command.push('--model=' + model);
    const node = String(this.state.settings.practiceNode || Core.DEFAULTS.practiceNode).trim();
    const { spawn } = require('child_process');
    return new Promise((resolve, reject) => {
      let child, output = '', errors = '', settled = false, timer;
      const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(result); };
      try { child = spawn(node, command, { cwd: base, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch (error) { finish(new Error('无法启动复批：' + error.message)); return; }
      timer = setTimeout(() => { try { child.kill(); } catch (_) {} finish(new Error('AI复批超时；已保存的稿件保留')); }, 5 * 60 * 1000);
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        output += chunk;
        if (output.length > 1000000) { try { child.kill(); } catch (_) {} finish(new Error('AI返回内容过长，未保存反馈')); }
      });
      child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-3000); });
      child.stdin.on('error', () => finish(new Error('无法传入复批内容；已保存的稿件保留')));
      child.on('error', error => finish(new Error('无法启动复批：' + error.message)));
      child.on('close', code => {
        if (settled) return;
        let result;
        try { result = JSON.parse(output.trim()); } catch (_) { finish(new Error('AI复批未返回有效JSON，未保存反馈')); return; }
        if (!result || typeof result !== 'object' || Array.isArray(result)) { finish(new Error('AI复批返回格式错误，未保存反馈')); return; }
        if (code !== 0 || result.ok !== true) finish(new Error(result.error || 'AI复批失败；原稿和修改稿保留'));
        else finish(null, result);
      });
      child.stdin.end(JSON.stringify(request));
    });
  }
  /** 主界面切换批改模型；只认菜单里出现过的值。 */
  async setPracticeModel(model) {
    const value = String(model == null ? '' : model).trim();
    if (value.length > 100 || /[\r\n]/.test(value)) throw new Error('模型名称无效');
    const known = new Set(Core.MODEL_CHOICES.map(choice => choice.value));
    for (const choice of (this.modelChoicesCache && this.modelChoicesCache.choices) || []) known.add(choice.value);
    if (value && !known.has(value)) throw new Error('请从模型菜单中选择');
    if ((this.state.settings.practiceModel ?? '') === value) return value;
    await this.transact(state => {
      const next = Core.clone(state);
      next.settings = { ...next.settings, practiceModel: value };
      next.revision++;
      return next;
    });
    return value;
  }
  /** Claudian 当前聊天模型（读库内 .claudian 设置），读不到返回空串。 */
  async claudianModel() {
    try {
      const raw = await this.app.vault.adapter.read(Core.CLAUDIAN_SETTINGS_PATH);
      return Core.claudianModelOf(raw);
    } catch (_) { return ''; }
  }
  practicePaths() {
    const base = this.app.vault.adapter.getBasePath ? this.app.vault.adapter.getBasePath() : '';
    if (!base) throw new Error('无法取得 Vault 本地路径，批改需要桌面版文件系统');
    const settings = this.state.settings;
    const join = (a, b) => String(a).replace(/[\\/]+$/, '') + '/' + String(b).replace(/^[\\/]+/, '');
    return {
      base,
      script: join(base, Core.vaultPath(settings.practiceScript || Core.DEFAULTS.practiceScript)),
      inbox: join(base, Core.vaultPath(settings.practiceInbox || Core.DEFAULTS.practiceInbox)),
      node: String(settings.practiceNode || Core.DEFAULTS.practiceNode).trim() || 'node'
    };
  }
  /** 读取 cc-switch / Claude CLI 的模型菜单；读不到就退回内置选项。 */
  async practiceModelChoices() {
    if (!Platform.isDesktopApp) return Core.MODEL_CHOICES.slice();
    const cached = this.modelChoicesCache;
    if (cached && Date.now() - cached.at < 60000) return cached.choices;
    let choices;
    try {
      const payload = await this.readModelMenu();
      choices = Core.modelChoicesFrom(payload.models, this.state.settings.practiceModel);
    } catch (_) {
      choices = Core.modelChoicesFrom([], this.state.settings.practiceModel);
    }
    this.modelChoicesCache = { at: Date.now(), choices };
    return choices;
  }
  readModelMenu() {
    const { base, script, node } = this.practicePaths();
    const { spawn } = require('child_process');
    return new Promise((resolve, reject) => {
      let child;
      try { child = spawn(node, [script, '--list-models'], { cwd: base, windowsHide: true }); }
      catch (error) { reject(new Error('无法读取模型列表：' + error.message)); return; }
      let out = '';
      const timer = setTimeout(() => { try { child.kill(); } catch (_) { /* 已退出 */ } }, 15000);
      child.stdout.on('data', chunk => { out += chunk; });
      child.stderr.on('data', () => {});
      child.on('error', error => { clearTimeout(timer); reject(new Error('无法读取模型列表：' + error.message)); });
      child.on('close', () => {
        clearTimeout(timer);
        const line = out.trim().split('\n').filter(row => row.trim().startsWith('{')).pop();
        let payload = null;
        try { payload = line ? JSON.parse(line) : null; } catch (_) { /* 非 JSON 输出 */ }
        if (!payload || payload.ok !== true) { reject(new Error(payload?.error || '模型列表读取失败')); return; }
        resolve(payload);
      });
    });
  }
  /** 把批改笔记里的「可复用表达」并入素材库；重复条目跳过。 */
  async applyPracticeMaterials(materials) {
    const additions = [], seen = new Set();
    for (const module of Core.MATERIAL_MODULES) {
      const kind = module === 'writing' ? 'sentence' : 'phrase';
      for (const item of ((materials && materials[module]) || []).slice(0, 40)) {
        const chinese = Core.clean(item?.chinese), english = Core.clean(item?.english);
        if (!chinese || !english || chinese.length > 200 || english.length > 400) continue;
        const key = module + '|' + kind + '|' + Core.keyOf(chinese) + '|' + Core.keyOf(english);
        if (seen.has(key)) continue;
        seen.add(key);
        if ((this.state.materials || []).some(row => row.module === module && row.kind === kind
          && Core.keyOf(row.chinese) === Core.keyOf(chinese) && Core.keyOf(row.english) === Core.keyOf(english))) continue;
        additions.push({ module, kind, chinese, english, example: Core.clean(item.example || '').slice(0, 600) });
      }
    }
    if (!additions.length) return 0;
    await this.transact(state => {
      let next = state;
      for (const item of additions) next = Core.saveMaterial(next, item.module, {
        kind: item.kind, chinese: item.chinese, english: item.english, topic: '', example: item.example,
        note: '', source: 'AI 批改笔记（自动整理，未人工确认）', origin: 'AI补充'
      });
      return next;
    });
    return additions.length;
  }
  /** 调用本机批改脚本：模块由内容自动识别，照片按设置保留或删除。仅桌面端。 */
  async gradePractice() {
    if (!Platform.isDesktopApp) throw new Error('批改要在电脑版 Obsidian 运行；平板端只能查看批改笔记');
    if (this.grading) throw new Error('上一次批改还没结束，请等它完成再试');
    const { base, script, inbox, node } = this.practicePaths();
    const settings = this.state.settings;
    let model = String(settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim();
    if (model === Core.CLAUDIAN_MODEL_CHOICE) model = await this.claudianModel();
    const command = [script, '--json', '--inbox=' + inbox];
    command.push('--keep-images');
    if (model) command.push('--model=' + model);
    const { spawn } = require('child_process');
    this.grading = 'practice';
    return await new Promise((resolve, reject) => {
      let out = '', err = '';
      let child;
      try {
        child = spawn(node, command, { cwd: base, windowsHide: true });
      } catch (error) {
        this.grading = null; reject(new Error('无法启动批改脚本：' + error.message)); return;
      }
      const finish = error => {
        clearTimeout(timer); this.grading = null;
        if (error) { reject(error); return true; }
        return false;
      };
      const timer = setTimeout(() => { try { child.kill(); } catch (_) { /* 已退出 */ } }, 30 * 60 * 1000);
      child.stdout.on('data', chunk => { out += chunk; if (out.length > 4e6) out = out.slice(-4e6); });
      child.stderr.on('data', chunk => { err += chunk; if (err.length > 2e5) err = err.slice(-2e5); });
      child.on('error', error => { finish(new Error('无法启动批改脚本：' + error.message + '（可在设置里指定 node 路径）')); });
      child.on('close', async code => {
        const tail = (out + '\n' + err).trim().split('\n').filter(row => row.trim()).slice(-2).join(' ');
        if (finish(code !== 0 ? new Error('批改失败：' + (tail || '脚本退出码 ' + code)) : null)) return;
        const line = out.trim().split('\n').filter(row => row.trim().startsWith('{')).pop();
        let payload = null;
        try { payload = line ? JSON.parse(line) : null; } catch (_) { /* 输出不是 JSON */ }
        if (!payload || payload.ok !== true) { reject(new Error(payload?.error || tail || '批改脚本没有返回结果')); return; }
        try { payload.materialsAdded = await this.applyPracticeMaterials(payload.materials); }
        catch (error) { payload.materialsAdded = 0; payload.materialError = error.message; }
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.view?.ui?.render();
        for (const row of payload.notes || []) void this.app.workspace.openLinkText(row.note, '', false);
        resolve(payload);
      });
    });
  }
  async openView(mode) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    await this.app.workspace.revealLeaf(leaf);
    if (mode) leaf.view.ui?.start(mode);
  }
  async onExternalSettingsChange() {
    this.externalConflict = true;
    new Notice('单词本状态文件被其他来源更改：为避免覆盖，已暂停写入。关闭另一设备后请重新加载插件。', 12000);
  }
  onunload() { for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.detach(); }
};
