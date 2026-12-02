(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else globalThis.WordWorkbenchUI = factory(globalThis.WordWorkbenchCore);
})(function (Core) {
  'use strict';
  function mount(root, host) {
    const doc = root.ownerDocument;
    const s = { module: 'vocabulary', screen: 'library', mode: 'spelling', queue: [], index: 0, query: '', listLimit: 40, typed: '', revealed: false, hintShown: false,
      feedback: null, busy: false, error: '', importData: null, word: '', chosen: '', meaning: '', pos: '', aliases: '', source: '', phonetic: '', rows: [], lookupWord: '', editId: null, wordDraft: null,
      savedWords: [], composeNotice: '', focusEnglish: false,
      practiceLoading: false, practiceFetchedAt: 0, practiceNotice: '', practiceInbox: null, practiceNotes: null,
      practiceModels: null, claudianModel: '' };
    const materialStates = Object.fromEntries(Core.MATERIAL_MODULES.map(module => [module,
      { screen: 'library', query: '', topic: '', draft: null, recallId: null, typed: '', revealed: false,
        recallQueue: [], recallIndex: 0, recallDrafts: {}, recallScope: '', recallMode: 'recall', recitationDrafts: {},
        topicNew: '', topicFrom: '', topicTo: '', topicReturn: 'library', topicNotice: '',
        refinementId: '', refinementRevision: '', refinementDrafts: {}, expressionQuery: '', refinementNotice: '',
        rewriteDraft: null, rewriteFeedback: null, rewriteConsent: false, rewriteNotice: '' }]));
    const moduleName = module => ({ vocabulary: '词汇', translation: '翻译', writing: '写作', practice: '练习' })[module];
    const topicLabel = name => ['未分类', '全部话题'].includes(name) ? name + '（已有话题）' : name;
    let disposed = false, composing = false, ignoreEnterUntil = 0;
    const el = (tag, text, className, parent) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (className) node.className = className;
      if (parent) parent.appendChild(node);
      return node;
    };
    // Display-only fallback: never mutate entries or rerender/reset the answer form.
    const phoneticRequests = new Map();
    function showPhonetic(entry, parent) {
      const node = el('p', entry.phonetic || '音标：查询中…', 'ww-phonetic', parent);
      if (entry.phonetic) return node;
      if (!host.phonetic) { node.textContent = '音标：暂缺'; return node; }
      const settings = host.getState().settings;
      const key = JSON.stringify([settings.dictionaryRoot, settings.supplementPath, Core.keyOf(entry.word)]);
      if (!phoneticRequests.has(key)) {
        phoneticRequests.set(key, Promise.resolve().then(() => host.phonetic(entry.word))
          .catch(() => '音标：本地索引不可用').then(value => {
            // Retry missing/unavailable data on the next render, not permanently.
            if (!value || /暂缺|不可用|占位符/.test(value)) phoneticRequests.delete(key);
            return value;
          }));
      }
      void phoneticRequests.get(key).then(value => {
        if (!disposed && node.isConnected) node.textContent = value || '音标：暂缺';
      });
      return node;
    }
    const run = fn => async event => {
      try { await fn(event); }
      catch (error) { s.busy = false; s.error = error.message || String(error); render(); }
    };
    function button(parent, label, fn, className = '') {
      const node = el('button', label, className, parent); node.type = 'button';
      node.addEventListener('click', run(fn)); node.disabled = s.busy; return node;
    }
    function field(parent, label, value, update, options = {}) {
      const wrap = el('label', null, 'ww-field', parent); el('span', label, 'ww-label', wrap);
      const input = el(options.multiline ? 'textarea' : 'input', null, '', wrap);
      if (!options.multiline) input.type = 'text';
      input.value = value; input.maxLength = options.maxLength || 1000;
      if (options.placeholder) input.placeholder = options.placeholder;
      input.addEventListener('input', () => update(input.value));
      input.disabled = s.busy; return input;
    }
    function focus(node) { doc.defaultView.setTimeout(() => { if (!disposed && node.isConnected) node.focus({ preventScroll: true }); }, 0); }
    // 折叠的补充说明：默认收起，避免界面被解释性文字占满。
    function about(parent, lines, label = '说明') {
      const wrap = el('details', null, 'ww-about', parent);
      el('summary', label, '', wrap);
      for (const line of lines) el('p', line, '', wrap);
      return wrap;
    }
    function start(mode, onlyId) {
      s.module = 'vocabulary';
      s.mode = mode;
      if (mode === 'mistakes') {
        s.queue = Core.shuffle(Core.mistakeQueue(host.getState()));
      } else if (mode === 'combined') {
        s.queue = Core.combinedQueue(host.getState());
      } else {
        s.queue = (onlyId ? [onlyId] : Core.shuffledQueue(host.getState(), mode)).map(id => ({ id, mode }));
      }
      s.index = 0; s.screen = 'review'; s.error = ''; resetQuestion(); render();
    }
    function resetQuestion() {
      s.typed = ''; s.revealed = false; s.hintShown = false; s.feedback = null; s.busy = false;
      s.eventId = 'ww-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      composing = false; ignoreEnterUntil = 0;
    }
    function activeEntry() { const item = s.queue[s.index]; return item ? host.getState().entries.find(entry => entry.id === (item.id ?? item)) : undefined; }
    function activeMode() { const item = s.queue[s.index]; return (item && item.mode) || s.mode; }
    function nextQuestion() {
      if (s.busy) return;
      if (s.feedback && !s.feedback.correct) {
        const item = s.queue[s.index];
        if (!s.queue.slice(s.index + 1).some(next => next.id === item.id && next.mode === item.mode)) s.queue.push({ ...item });
      }
      s.index++; resetQuestion(); render();
    }
    async function saveAttempt(correct, grade = correct ? 3 : 1) {
      if (s.busy || s.feedback || !activeEntry()) return;
      const autoNext = activeMode() === 'recognition' && s.revealed;
      s.busy = true; s.error = ''; render();
      const qitem = s.queue[s.index]; await host.record({ id: qitem.id ?? qitem, mode: activeMode(), correct, grade, typed: s.typed, eventId: s.eventId });
      s.busy = false; s.feedback = { correct };
      if (autoNext) nextQuestion(); else render();
    }
    function onKey(event) {
      if (s.module !== 'vocabulary' || event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 || Date.now() < ignoreEnterUntil || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || s.screen !== 'review') return;
      if ((event.repeat || s.busy) && ['Enter', ' ', '1', '2', '3', '4', 'r', 'R'].includes(event.key) && !event.target.closest?.('input, textarea, select, [contenteditable="true"]')) { event.preventDefault(); event.stopPropagation(); return; }
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const entry = activeEntry(), mode = activeMode();
      let action;
      if (s.feedback) {
        if (event.key === 'Enter' || event.key === ' ') action = nextQuestion;
        if (event.key.toLowerCase() === 'r' && !s.feedback.correct) action = () => { resetQuestion(); render(); };
      } else if (entry && mode === 'recognition') {
        if ((event.key === ' ' || event.key === 'Enter') && !s.revealed) action = () => { s.revealed = true; render(); };
        const grade = Number(event.key);
        if ([1, 2, 3, 4].includes(grade) && (s.revealed || grade === 1)) action = () => saveAttempt(grade !== 1, grade);
      }
      if (action) { event.preventDefault(); event.stopPropagation(); void run(action)(event); }
    }
    root.addEventListener('keydown', onKey, true);
    function render() {
      if (disposed) return;
      root.replaceChildren(); root.classList.add('word-workbench');
      const materialScreen = materialStates[s.module];
      root.classList.toggle('ww-in-review', (s.module === 'vocabulary' && s.screen === 'review') || Boolean(materialScreen && materialScreen.screen === 'recall'));
      const head = el('header', null, 'ww-header', root);
      const title = el('div', null, 'ww-brand', head); el('h1', 'Word Workbench', '', title);
      const modules = el('nav', null, 'ww-actions ww-modules', head); modules.setAttribute('aria-label', '学习模块');
      for (const module of ['vocabulary', ...Core.MATERIAL_MODULES, 'practice']) {
        const tab = button(modules, moduleName(module), () => { for (const state of Object.values(materialStates)) state.refinementConsent = false; s.module = module; s.error = ''; render(); }, s.module === module ? 'ww-primary' : '');
        tab.setAttribute('aria-pressed', String(s.module === module));
      }
      if (s.module === 'practice') { renderPractice(); return; }
      if (s.module !== 'vocabulary') { renderMaterials(); return; }
      const bar = el('div', null, 'ww-module-bar', root);
      const subhead = el('div', null, 'ww-subnav', bar);
      const nav = el('nav', null, 'ww-actions', subhead); nav.setAttribute('aria-label', '词汇功能');
      const onScreen = target => s.screen === target ? 'ww-chip-on' : '';
      button(nav, '词条本', () => { s.screen = 'library'; s.error = ''; render(); }, onScreen('library'));
      button(nav, '录词', () => { s.screen = 'compose'; s.editId = null; s.error = ''; render(); }, onScreen('compose'));
      if (s.wordDraft) button(nav, '继续编辑词条', () => { s.screen = 'word-edit'; s.error = ''; render(); }, onScreen('word-edit'));
      if (!host.canImport || host.canImport()) button(nav, '导入旧词', async () => {
        if (s.busy) return; s.screen = 'import'; s.busy = true; s.importData = null; s.error = ''; render();
        s.importData = await host.prepareImport(); s.busy = false; render();
      });
      const summary = Core.todayStats(host.getState());
      const stats = el('div', null, 'ww-stats', root);
      for (const [label, value] of [['词条', summary.words], ['今日新增', summary.added], ['今日复习词', summary.reviewed], ['待认词', summary.dueRecognition], ['待默写', summary.dueSpelling]]) {
        const item = el('div', null, '', stats); el('strong', value, '', item); el('span', label, '', item);
      }
      if (host.preview) el('p', '预览模式：改动不写回真实数据。', 'ww-banner', root);
      if (s.error) { const error = el('p', s.error, 'ww-error', root); error.setAttribute('role', 'alert'); }
      if (s.screen === 'review') renderReview();
      else if (s.screen === 'compose') renderCompose();
      else if (s.screen === 'import') renderImport();
      else if (s.screen === 'aliases') renderAliases();
      else if (s.screen === 'word-edit') renderWordEdit();
      else renderLibrary();
      if (s.screen === 'library') about(root, ['自动判分只判断本次拼写，不表示已掌握；英文认词与中文默写各自排期。', '进度保存在插件自己的 data.json，由同步工具在设备间传递。']);
    }
    function selectField(parent, label, value, choices, update) {
      const wrap = el('label', null, 'ww-field', parent); el('span', label, 'ww-label', wrap);
      const select = el('select', null, '', wrap); select.disabled = s.busy;
      select.setAttribute('aria-label', label);
      for (const [key, text] of choices) { const option = el('option', text, '', select); option.value = key; }
      select.value = value; select.addEventListener('change', () => update(select.value)); return select;
    }
    async function loadPracticeMeta() {
      if (host.practiceModelChoices) {
        try { s.practiceModels = await host.practiceModelChoices(); } catch (_) { s.practiceModels = null; }
      }
      if (host.claudianModel) {
        try { s.claudianModel = await host.claudianModel(); } catch (_) { s.claudianModel = ''; }
      }
    }
    async function loadPractice() {
      if (s.practiceLoading) return;
      s.practiceLoading = true;
      if (host.practiceInbox && host.practiceNotes) {
        try {
          s.practiceInbox = await host.practiceInbox();
          s.practiceNotes = await host.practiceNotes();
        } catch (error) { s.error = error.message || String(error); }
      }
      await loadPracticeMeta();
      s.practiceLoading = false; s.practiceFetchedAt = Date.now(); render();
    }
    async function refreshPractice() {
      s.practiceFetchedAt = 0;
      if (!host.practiceInbox || !host.practiceNotes) { s.practiceFetchedAt = Date.now(); s.busy = false; render(); return; }
      try {
        s.practiceInbox = await host.practiceInbox();
        s.practiceNotes = await host.practiceNotes();
      } catch (error) { s.error = error.message || String(error); }
      await loadPracticeMeta();
      s.practiceFetchedAt = Date.now(); s.busy = false; render();
    }
    function renderPractice() {
      const canGrade = Boolean(host.canGrade && host.canGrade());
      if (!canGrade) el('p', '批改只能在电脑端做。', 'ww-banner', root);
      if (!s.practiceLoading && Date.now() - s.practiceFetchedAt > 800) void loadPractice();
      const inbox = s.practiceInbox || { root: Core.DEFAULTS.practiceInbox, files: [] };
      const notes = s.practiceNotes || [];
      if (s.practiceNotice) { const notice = el('p', s.practiceNotice, 'ww-banner', root); notice.setAttribute('role', 'status'); }
      if (s.error) { const error = el('p', s.error, 'ww-error', root); error.setAttribute('role', 'alert'); }
      const stats = el('div', null, 'ww-stats', root);
      for (const [label, value] of [['收件箱图片', inbox.files.length], ['批改笔记', notes.length]]) {
        const cell = el('div', null, '', stats); el('strong', value, '', cell); el('span', label, '', cell);
      }
      const actions = el('div', null, 'ww-actions ww-main-actions', root);
      const pickImages = () => new Promise(resolve => {
        const input = doc.createElement('input');
        input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp'; input.multiple = true;
        input.addEventListener('change', () => resolve(Array.from(input.files || [])));
        input.addEventListener('cancel', () => resolve([]));
        input.click();
      });
      if (host.importPractice) {
        const importButton = button(actions, '导入图片', async () => {
          if (s.busy) return;
          const picked = await pickImages();
          if (!picked.length) return;
          s.busy = true; s.error = ''; render();
          try {
            const result = await host.importPractice(picked);
            s.practiceNotice = '已导入 ' + result.added + ' 张：' + result.names.join('、');
          } finally { await refreshPractice(); }
        }, inbox.files.length ? '' : 'ww-primary');
        importButton.setAttribute('aria-label', '导入手写练习图片');
      }
      const config = host.practiceConfig ? host.practiceConfig() : { keepImages: true, model: '' };
      const grade = button(actions, '开始批改', async () => {
        if (s.busy) return;
        s.busy = true; s.error = ''; s.practiceNotice = '正在识别并批改，可能需要一两分钟……'; render();
        try {
          const result = await host.gradePractice();
          const parts = ['已批改 ' + result.images + ' 张'];
          if (result.notes && result.notes.length) parts.push(result.notes.length + ' 篇笔记');
          parts.push('模型 ' + (result.model || '默认'));
          if (result.materialsAdded) parts.push('新增素材 ' + result.materialsAdded + ' 条');
          if (result.kept) parts.push('照片已保留');
          s.practiceNotice = parts.join(' · ') + (result.materialError ? '；素材未导入：' + result.materialError : '');
        } finally { await refreshPractice(); }
      }, canGrade && inbox.files.length ? 'ww-primary' : '');
      grade.disabled = s.busy || !canGrade || !inbox.files.length;
      el('p', '批改后保留原图。', 'ww-muted ww-note', root);
      if (canGrade) el('p', '翻译、写作的照片混着放也行。', 'ww-muted ww-note', root);
      if (canGrade) {
        const modelRow = el('label', null, 'ww-field', root);
        el('span', '批改模型', 'ww-label', modelRow);
        const modelSelect = el('select', null, '', modelRow);
        modelSelect.setAttribute('aria-label', '选择批改模型');
        const choices = (s.practiceModels && s.practiceModels.length ? s.practiceModels : Core.MODEL_CHOICES).slice();
        if (config.model && !choices.some(choice => choice.value === config.model)) choices.push({ value: config.model, label: '当前：' + config.model });
        for (const choice of choices) { const option = el('option', choice.label, '', modelSelect); option.value = choice.value; }
        modelSelect.value = config.model || '';
        modelSelect.disabled = s.busy || !host.setPracticeModel;
        modelSelect.addEventListener('change', run(async () => {
          if (!host.setPracticeModel) throw new Error('当前视图不能切换模型');
          await host.setPracticeModel(modelSelect.value);
          s.practiceNotice = '模型：' + (modelSelect.value || '跟随 claude 默认');
          await refreshPractice();
        }));
        el('span', config.model === Core.CLAUDIAN_MODEL_CHOICE
          ? (s.claudianModel ? '跟随 Claudian：' + s.claudianModel : '读不到 Claudian 模型，将退回默认。')
          : '只影响下一次批改。', 'ww-muted ww-note', modelRow);
      }
      const panel = el('section', null, 'ww-compose', root);
      el('h3', '收件箱', '', panel);
      el('p', inbox.root, 'ww-path', panel);
      if (!inbox.files.length) el('p', '收件箱是空的', 'ww-empty', panel);
      else {
        const list = el('div', null, 'ww-list', panel);
        for (const file of inbox.files.slice(0, 40)) el('p', '· ' + file, 'ww-material-text', list);
        if (inbox.files.length > 40) el('p', '还有 ' + (inbox.files.length - 40) + ' 张', 'ww-note', list);
      }
      const recent = el('section', null, 'ww-compose', root);
      el('h3', '最近的批改笔记', '', recent);
      if (!notes.length) el('p', '还没有批改笔记', 'ww-empty', recent);
      else {
        const list = el('div', null, 'ww-list', recent);
        for (const note of notes) {
          const row = el('div', null, 'ww-actions', list);
          const open = button(row, note.name, () => { if (!host.openPath) throw new Error('当前视图不能打开笔记'); host.openPath(note.path); });
          open.setAttribute('aria-label', '打开批改笔记 ' + note.name);
          if (host.readPracticeDraft) button(row, '带入打磨', async () => {
            const draft = await host.readPracticeDraft(note.path);
            if (!Core.MATERIAL_MODULES.includes(draft.module)) throw new Error('无法确定翻译或写作，请先核对笔记');
            const m = materialStates[draft.module];
            if (m.refinementDrafts.new) throw new Error('请先保存当前模块的新打磨草稿，再带入笔记');
            m.refinementDrafts.new = { prompt: draft.prompt || '', originalText: draft.originalText || '', source: draft.source || note.path, text: '', expressionIds: [] };
            m.refinementId = ''; m.refinementRevision = ''; m.screen = 'refinement'; s.module = draft.module;
            m.refinementNotice = '已只读带入笔记。转写可能不准确，请先核对题意和原稿；尚未保存。'; render();
          }, 'ww-ghost').setAttribute('aria-label', '带入打磨 ' + note.name);
          el('span', note.path, 'ww-muted', row);
        }
      }
      about(root, [
        '流程：平板手写拍照 → 放进收件箱 → 电脑端点「开始批改」；内容由 AI 自动分到翻译或写作，结果写成纯文字笔记。',
        '转写可能有误，是否采纳由你判断；笔记里的「可复用表达」会进入对应素材库（来源 AI补充），可随时复习。',
        '这里不记录已掌握，也不改动单词排期。'
      ]);
    }
    function renderMaterials() {
      const module = s.module, name = moduleName(module), m = materialStates[module];
      const items = Core.materialsFor(host.getState(), module);
      const bar = el('div', null, 'ww-module-bar', root);
      const subhead = el('div', null, 'ww-subnav', bar);
      const nav = el('nav', null, 'ww-actions', subhead); nav.setAttribute('aria-label', name + '功能');
      button(nav, '素材库', () => { m.refinementConsent = false; m.screen = 'library'; s.error = ''; render(); }, m.screen === 'library' ? 'ww-chip-on' : '');
      button(nav, m.draft ? '继续编辑草稿' : '新增' + name + '素材', () => {
        if (!m.draft) m.draft = { kind: module === 'writing' ? 'sentence' : 'phrase', origin: '待确认', selection: 'candidate', basic: '', usage: '', chinese: '', english: '', topic: '', example: '', note: '', source: '' };
        m.refinementConsent = false; m.screen = 'compose'; s.error = ''; render();
      }, m.screen === 'compose' ? 'ww-primary' : '');
      button(nav, '表达打磨', () => { m.refinementConsent = false; m.screen = 'refinement'; s.error = ''; render(); }, m.screen === 'refinement' ? 'ww-chip-on' : '');
      button(nav, '管理话题', () => { m.refinementConsent = false; if (m.screen !== 'topics') m.topicReturn = m.screen; m.screen = 'topics'; s.error = ''; render(); }, m.screen === 'topics' ? 'ww-chip-on' : '');
      if (m.recallQueue.length && m.recallIndex < m.recallQueue.length && m.screen !== 'recall')
        button(nav, '继续本轮', () => { m.screen = 'recall'; s.error = ''; render(); });
      const stats = el('div', null, 'ww-stats ww-material-stats', root);
      for (const [label, value] of [['素材条目', items.length], ['已填话题', new Set(items.map(item => item.topic).filter(Boolean)).size]]) {
        const cell = el('div', null, '', stats); el('strong', value, '', cell); el('span', label, '', cell);
      }
      if (host.preview) el('p', '预览模式：改动不写回真实数据。', 'ww-banner', root);
      if (s.error) { const error = el('p', s.error, 'ww-error', root); error.setAttribute('role', 'alert'); }
      if (m.screen === 'compose') renderMaterialForm(module, m);
      else if (m.screen === 'topics') renderTopicManager(module, m);
      else if (m.screen === 'recall') renderMaterialRecall(module, m);
      else if (m.screen === 'refinement') renderRefinement(module, m);
      else renderMaterialLibrary(module, m, items);
      about(root, [
        '素材与词汇分开统计；参考表达不唯一，这里不判分、不写入词汇作答、不设复习排期。',
        '轮次与临时输入只在当前视图有效，关闭或重载后不保留。',
        '来源类型由录入者标注，不代表已核验。'
      ]);
    }
    function renderMaterialLibrary(module, m, items) {
      const actions = el('div', null, 'ww-actions ww-main-actions', root);
      const start = button(actions, '开始复习表达', () => startMaterialRecall(m,
        Core.filterMaterials(host.getState(), module, m.query, m.topic).map(item => item.id)), 'ww-primary');
      start.setAttribute('aria-label', '开始复习表达');
      const recite = button(actions, '背 / 默', () => startMaterialRecall(m,
        Core.filterMaterials(host.getState(), module, m.query, m.topic).filter(item => ['sentence', 'paragraph', 'essay'].includes(item.kind)).map(item => item.id), 'recitation'));
      const filters = el('div', null, 'ww-material-filters', root);
      const search = field(filters, '搜索', m.query, value => { m.query = value; populate(); }, { placeholder: '中文 / 英文 / 笔记', maxLength: 500 });
      search.setAttribute('aria-label', '搜索中文、英文或笔记');
      const topics = Core.topicOptions(host.getState());
      if (m.topic && !topics.includes(m.topic)) m.topic = '';
      selectField(filters, '话题', m.topic, [['', '全部话题'], ...topics.map(topic => [topic, topicLabel(topic)])], value => { m.topic = value; populate(); });
      const list = el('div', null, 'ww-list ww-material-list', root);
      function populate() {
        list.replaceChildren();
        const matches = Core.filterMaterials(host.getState(), module, m.query, m.topic);
        start.textContent = '开始复习表达（' + matches.length + '）';
        start.disabled = s.busy || matches.length === 0;
        const recitable = matches.filter(item => ['sentence', 'paragraph', 'essay'].includes(item.kind));
        recite.textContent = '背 / 默（' + recitable.length + '）'; recite.disabled = s.busy || !recitable.length;
        if (!matches.length) el('p', items.length ? '没有匹配素材' : '还没有素材', 'ww-empty', list);
        for (const item of matches) {
          const row = el('article', null, 'ww-material-card', list);
          const meta = el('p', null, 'ww-card-meta', row);
          el('span', Core.MATERIAL_KINDS[item.kind], 'ww-badge ww-badge-accent', meta);
          el('span', item.topic || '未分类', 'ww-badge', meta);
          el('span', item.selection === 'selected' ? '我选用' : '候选', item.selection === 'selected' ? 'ww-badge ww-badge-accent' : 'ww-badge', meta);
          el('span', item.origin, 'ww-muted', meta);
          el('h3', item.chinese, 'ww-material-text', row);
          el('p', item.english, 'ww-material-text ww-material-english', row);
          if (m.rewriteNotice && m.rewriteNotice.id === item.id) el('p', m.rewriteNotice.text, 'ww-saved', row);
          button(row, m.rewriteDraft?.id === item.id ? '继续就地打磨' : '就地打磨', () => {
            if (m.rewriteDraft && m.rewriteDraft.id !== item.id) throw new Error('先完成或取消当前素材的替换，输入不会被覆盖');
            if (!m.rewriteDraft) m.rewriteDraft = { id: item.id, version: item.version, before: item.english, start: -1, end: -1,
              expected: '', replacement: '', reason: '', usage: '', goal: '保留原意，让表达更准确、简练', origin: '个人整理' };
            m.rewriteConsent = false; m.rewriteFeedback = null; s.error = ''; render();
          }, 'ww-primary');
          if (m.rewriteDraft?.id === item.id) renderInlineRewrite(module, m, item, row);
          if (item.rewrites?.length) {
            const history = el('details', null, 'ww-rewrite-history', row); el('summary', '修改留痕（' + item.rewrites.length + '）', '', history);
            for (const change of [...item.rewrites].reverse().slice(0, 20)) {
              const block = el('section', null, 'ww-feedback-item', history);
              el('p', change.selected + ' → ' + (change.replacement || '〔删除〕'), 'ww-material-text', block);
              if (change.reason) el('p', '修改理由：' + change.reason, 'ww-material-text', block);
              if (change.usage) el('p', '适用条件：' + change.usage, 'ww-material-text', block);
              about(block, ['修改前：' + change.before, '修改后：' + change.after, '时间：' + change.at], '看当时的整条前后对照');
              if (change.replacement.trim()) button(block, '把这次改法收进表达库', () => {
                if (m.draft) throw new Error('已有素材草稿，请先处理，避免覆盖');
                m.draft = { kind: /^[A-Za-z'-]+$/.test(change.replacement.trim()) ? 'word' : 'phrase',
                  origin: change.origin, selection: 'candidate', chinese: '', english: change.replacement,
                  basic: change.selected.slice(0, 3000), usage: change.usage, topic: item.topic, example: change.after.slice(0, 6000),
                  note: change.reason, source: item.source };
                m.collectionNotice = change.selected.length > 3000 || change.after.length > 6000
                  ? '收录草稿受字段长度限制：原说法最多保留3000字，例句最多6000字，请确认或自行精简；完整前后文仍在原素材修改留痕中。' : '';
                m.screen = 'compose'; s.error = ''; render();
              }, 'ww-ghost');
            }
            if (item.rewrites.length > 20) el('p', '此处显示最近20次；全部留痕仍保存在素材数据中。', 'ww-note', history);
          }
          const details = el('details', null, 'ww-material-details', row); el('summary', '例句与来源', '', details);
          for (const [label, value] of [['原说法', item.basic], ['使用限制 / 场景', item.usage], ['例句', item.example], ['提醒', item.note], ['来源', item.source || '未填写']]) {
            if (value) { el('strong', label, '', details); el('p', value, 'ww-material-text', details); }
          }
          const actions = el('div', null, 'ww-actions', row);
          button(actions, '带入打磨', () => {
            if (!m.refinementDrafts.new) m.refinementDrafts.new = { prompt: '', originalText: '', source: '', text: '', expressionIds: [] };
            const ids = m.refinementDrafts.new.expressionIds;
            if (!ids.includes(item.id)) { if (ids.length >= 8) throw new Error('每稿最多选择8条表达'); ids.push(item.id); }
            m.refinementConsent = false;
            m.refinementId = ''; m.refinementRevision = ''; m.screen = 'refinement'; s.error = ''; render();
          }, 'ww-ghost');
          button(actions, '回忆表达', () => startMaterialRecall(m, [item.id]), 'ww-ghost');
          if (['sentence', 'paragraph', 'essay'].includes(item.kind)) button(actions, '背 / 默这一条', () => startMaterialRecall(m, [item.id], 'recitation'), 'ww-ghost');
          button(actions, '编辑', () => {
            if (m.draft && m.draft.id !== item.id) throw new Error('请先保存或取消当前模块的草稿，再编辑其他条目');
            if (!m.draft) m.draft = Core.clone(item);
            m.screen = 'compose'; s.error = ''; render();
          }, 'ww-ghost');
        }
      }
      populate();
    }
    function rewritePayload(draft) {
      return Object.fromEntries(['id', 'version', 'start', 'end', 'expected', 'replacement', 'reason', 'usage', 'goal', 'origin'].map(key => [key, draft[key]]));
    }
    function renderInlineRewrite(module, m, item, parent) {
      const draft = m.rewriteDraft, panel = el('section', null, 'ww-inline-rewrite', parent);
      el('h3', '在这条素材上改，不另建记录', '', panel);
      el('p', '在原文框里选中想换的词、从句或句段；只替换这一处。也可以整条改。', 'ww-note', panel);
      const original = field(panel, '原文（拖选要改的片段）', draft.before, () => {}, { multiline: true, maxLength: 12000 });
      original.readOnly = true;
      const selected = el('p', '', 'ww-material-text ww-rewrite-selected', panel);
      const changed = el('p', '', 'ww-material-text ww-rewrite-after', panel);
      const status = el('p', '', 'ww-note', panel);
      const localMatches = el('section', null, 'ww-rewrite-local', panel);
      let apply, consent, suggest, feedbackContainer;
      const clearFeedback = () => { m.rewriteFeedback = null; feedbackContainer?.replaceChildren(); };
      const revoke = () => { m.rewriteConsent = false; if (consent) consent.checked = false; if (suggest) suggest.disabled = true; };
      const preview = () => {
        selected.textContent = draft.expected ? '已选：' + draft.expected : '还没有选中片段';
        localMatches.replaceChildren();
        try {
          const value = Core.rewritePreview(host.getState(), module, rewritePayload(draft));
          changed.textContent = '替换后整条：' + value.after; status.textContent = '';
          if (apply) apply.disabled = s.busy || value.after === value.before;
          const request = Core.rewriteRequest(host.getState(), module, rewritePayload(draft), 'rev-rewrite-local');
          if (request.expressions.length) {
            el('h4', '我的积累里可以考虑', '', localMatches);
            el('p', '按你记录的“原说法”匹配，不代表本句一定能换；先看条件，再预览整句。', 'ww-note', localMatches);
            for (const expression of request.expressions) {
              const bound = { start: draft.start, end: draft.end, expected: draft.expected };
              const suggestion = el('section', null, 'ww-feedback-item', localMatches);
              el('p', expression.basic + ' → ' + expression.english, 'ww-material-text', suggestion);
              if (expression.usage) el('p', '使用条件：' + expression.usage, 'ww-material-text', suggestion);
              button(suggestion, '试用这条积累', () => {
                if (m.rewriteDraft !== draft || draft.start !== bound.start || draft.end !== bound.end || draft.expected !== bound.expected)
                  throw new Error('选区已改变，请重新选择对应的积累');
                Core.rewritePreview(host.getState(), module, rewritePayload(draft));
                draft.replacement = expression.english;
                const source = (host.getState().materials || []).find(row => row.id === expression.id);
                draft.origin = source?.origin === 'AI补充' ? 'AI补充' : '个人整理';
                revoke();
                const input = panel.querySelector('.ww-rewrite-replacement'); if (input) input.value = draft.replacement;
                preview();
              }, 'ww-ghost');
            }
          }
        } catch (error) { changed.textContent = ''; status.textContent = draft.start < 0 ? '先选中一段，或点“整条替换”。' : error.message; if (apply) apply.disabled = true; }
      };
      const choose = (start, end) => {
        if (draft.start === start && draft.end === end && draft.expected === draft.before.slice(start, end)) return;
        draft.start = start; draft.end = end; draft.expected = draft.before.slice(start, end);
        draft.replacement = draft.expected; draft.origin = '个人整理'; clearFeedback(); revoke();
        const replacement = panel.querySelector('.ww-rewrite-replacement'); if (replacement) replacement.value = draft.replacement;
        preview();
      };
      const sourceOffset = offset => {
        let source = 0, displayed = 0;
        while (displayed < offset && source < draft.before.length) {
          source += draft.before[source] === '\r' && draft.before[source + 1] === '\n' ? 2 : 1; displayed++;
        }
        return source;
      };
      const capture = () => { if (original.selectionStart !== original.selectionEnd) choose(sourceOffset(original.selectionStart), sourceOffset(original.selectionEnd)); };
      for (const event of ['select', 'mouseup', 'keyup']) original.addEventListener(event, capture);
      button(panel, '整条替换', () => { choose(0, draft.before.length); original.setSelectionRange(0, draft.before.length); }, 'ww-ghost');
      const replacement = field(panel, '替换成', draft.replacement, value => { draft.replacement = value; revoke(); preview(); },
        { multiline: true, maxLength: 12000, placeholder: '可换一个词，也可把从句改成短语；先看整条是否仍表达原意' });
      replacement.classList.add('ww-rewrite-replacement');
      field(panel, '我想怎样改（可选）', draft.goal, value => { draft.goal = value; clearFeedback(); revoke(); }, { maxLength: 500 });
      const explanation = el('details', null, '', panel); el('summary', '留下修改理由与适用条件（可选）', '', explanation);
      field(explanation, '修改理由', draft.reason, value => { draft.reason = value; }, { multiline: true, maxLength: 1500 });
      field(explanation, '适用条件', draft.usage, value => { draft.usage = value; }, { multiline: true, maxLength: 1500 });
      const controls = el('div', null, 'ww-actions', panel);
      apply = button(controls, '确认替换这一处', async () => {
        if (s.busy) return;
        const payload = rewritePayload(draft); Core.rewritePreview(host.getState(), module, payload);
        s.busy = true; s.error = ''; render();
        await host.rewriteMaterial(module, payload);
        if (m.rewriteDraft === draft) { m.rewriteDraft = null; m.rewriteFeedback = null; m.rewriteConsent = false; }
        m.rewriteNotice = { id: item.id, text: '已更新这条素材，旧版和修改片段保留在“修改留痕”；没有自动收录新素材。' };
        s.busy = false; render();
      }, 'ww-primary');
      button(controls, '不改了', () => { m.rewriteDraft = null; m.rewriteFeedback = null; revoke(); s.error = ''; render(); }, 'ww-ghost');
      const ai = el('details', null, 'ww-rewrite-ai', panel); el('summary', '想不出怎么改？看AI提示', '', ai);
      ai.open = Boolean(m.rewriteFeedback);
      el('p', '只在你确认后发送当前素材作语境、选中片段、修改目标，以及匹配到的少量个人改法；不含来源路径、历史记录或整个库。' + (host.preview ? '本预览仅模拟，不会外发。' : ''), 'ww-note', ai);
      const label = el('label', null, 'ww-expression-choice', ai); consent = el('input', null, '', label); consent.type = 'checkbox';
      consent.checked = Boolean(m.rewriteConsent); el('span', '我同意发送本次选区与上下文', '', label);
      const canSuggest = Boolean(host.suggestRewrite && host.canRefine?.());
      consent.disabled = s.busy || !canSuggest;
      suggest = button(ai, '只给这个片段提示', async () => {
        if (!m.rewriteConsent || s.busy) return;
        const payload = rewritePayload(draft); Core.rewritePreview(host.getState(), module, payload);
        s.busy = true; s.error = ''; revoke(); render();
        const feedback = await host.suggestRewrite(module, payload, { consent: true });
        Core.rewritePreview(host.getState(), module, payload);
        if (m.rewriteDraft === draft) m.rewriteFeedback = feedback;
        s.busy = false; render();
      });
      suggest.disabled = s.busy || !canSuggest || !m.rewriteConsent || !draft.expected;
      consent.addEventListener('change', () => { m.rewriteConsent = consent.checked; suggest.disabled = s.busy || !canSuggest || !consent.checked || !draft.expected; });
      if (!canSuggest) el('p', '此处AI提示暂不可用，你仍可直接手动替换。', 'ww-note', ai);
      feedbackContainer = el('div', null, 'ww-rewrite-feedback', ai);
      if (m.rewriteFeedback) {
        const feedback = m.rewriteFeedback;
        const bound = { start: draft.start, end: draft.end, expected: draft.expected };
        el('p', feedback.summary, 'ww-material-text', feedbackContainer);
        for (const section of [feedback.mustFix, feedback.useMine, feedback.newOptions]) for (const suggestion of section) {
          const block = el('section', null, 'ww-feedback-item', feedbackContainer);
          if (suggestion.chinese) el('p', suggestion.chinese, 'ww-material-text', block);
          el('p', suggestion.reason, 'ww-material-text', block);
          if (suggestion.hint) el('p', '先自己试：' + suggestion.hint, 'ww-material-text', block);
          if (suggestion.usage) el('p', '使用条件：' + suggestion.usage, 'ww-material-text', block);
          const reference = suggestion.reference || suggestion.english;
          if (reference) {
            about(block, [reference], '看局部参考（不自动替换）');
            button(block, '带到替换框再修改', () => {
              if (m.rewriteFeedback !== feedback || draft.start !== bound.start || draft.end !== bound.end || draft.expected !== bound.expected) throw new Error('选区或目标已改变，请重新查看对应的提示');
              draft.replacement = reference; draft.origin = 'AI补充'; revoke(); replacement.value = reference; preview();
            }, 'ww-ghost');
          }
        }
        if (feedback.revisionAdvice) el('p', feedback.revisionAdvice, 'ww-material-text', feedbackContainer);
      }
      preview();
    }
    function renderRefinement(module, m) {
      const threads = Core.refinementsFor(host.getState(), module);
      const panel = el('section', null, 'ww-compose ww-refinement', root);
      el('h2', '表达打磨', '', panel);
      el('p', '一个词、一个搭配、一句话或一段都可以打磨，不必先有完整作文。先自己选说法，再按需请求提示；AI参考不会变成你的表达。', 'ww-note', panel);
      if (m.refinementNotice) { const notice = el('p', m.refinementNotice, 'ww-saved', panel); notice.setAttribute('role', 'status'); }
      const controls = el('div', null, 'ww-actions', panel);
      button(controls, m.refinementDrafts.new ? '继续新稿草稿' : '新建打磨', () => {
        m.refinementId = ''; m.refinementRevision = ''; m.refinementConsent = false; s.error = ''; render();
      });
      selectField(panel, '打磨记录', m.refinementId, [['', '新建 / 未保存草稿'], ...threads.map(thread => [thread.id,
        (thread.prompt || thread.originalText).slice(0, 55) + ' · ' + thread.revisions.length + '版'])], value => {
        m.refinementId = value; m.refinementRevision = ''; m.refinementConsent = false; s.error = ''; render();
      });
      const thread = threads.find(row => row.id === m.refinementId);
      if (m.refinementId && !thread) { el('p', '记录已不在当前模块，草稿仍保留。', 'ww-error', panel); return; }
      const key = thread ? thread.id : 'new';
      if (!thread && !m.refinementDrafts.new) m.refinementDrafts.new = { prompt: '', originalText: '', source: '', text: '', expressionIds: [] };
      let revision;
      if (thread) {
        about(panel, ['题意：' + (thread.prompt || '未填写'), '原稿：' + thread.originalText, '来源：' + (thread.source || '未填写')], '题意、原稿与来源（保存后只读）');
        const last = thread.revisions[thread.revisions.length - 1];
        revision = thread.revisions.find(row => row.id === m.refinementRevision) || last;
        m.refinementRevision = revision.id;
        selectField(panel, '历史版本', revision.id, thread.revisions.map((row, index) => [row.id,
          '第' + (index + 1) + '版 · ' + row.createdAt + ' · ' + row.feedbacks.length + '份反馈']), value => {
          m.refinementRevision = value; m.refinementConsent = false; render();
        });
        const saved = el('article', null, 'ww-refinement-saved', panel);
        el('h3', '用户稿 · 第' + (thread.revisions.indexOf(revision) + 1) + '版', '', saved);
        el('p', revision.text, 'ww-material-text', saved);
        about(saved, revision.expressions.map(item => item.chinese + '：' + item.english + (item.usage ? '\n使用限制：' + item.usage : '')), '本版所选表达快照（' + revision.expressions.length + '）');
        button(panel, m.refinementDrafts[key] ? '继续下一版草稿' : '写下一版', () => {
          if (!m.refinementDrafts[key]) m.refinementDrafts[key] = { id: thread.id, version: thread.version, text: revision.text,
            expressionIds: revision.expressionIds.filter(id => Core.materialsFor(host.getState(), module).some(item => item.id === id)) };
          m.refinementConsent = false; render();
        }, 'ww-ghost');
      }
      const draft = m.refinementDrafts[key];
      if (draft) {
        const editor = el('div', null, 'ww-refinement-editor', panel);
        el('h3', thread ? '下一版表达（尚未保存）' : '你想打磨什么？', '', editor);
        const revoke = () => {
          m.refinementConsent = false;
          const checkbox = panel.querySelector('.ww-refinement-consent input'); if (checkbox) checkbox.checked = false;
          const reviewButton = panel.querySelector('.ww-refinement-review'); if (reviewButton) reviewButton.disabled = true;
        };
        if (!thread) {
          field(editor, '语境 / 题意（可选）', draft.prompt, value => { draft.prompt = value; revoke(); }, { multiline: true, maxLength: 12000, placeholder: '可填想表达的意思、使用场景或中文原题；暂时没有也能保存' });
          field(editor, '我现在的表达', draft.originalText, value => { draft.originalText = value; revoke(); }, { multiline: true, maxLength: 12000, placeholder: '例如 important、play a role in…，或你写的一句话。不要求整篇原稿' });
          field(editor, '原稿来源（可选）', draft.source, value => { draft.source = value; revoke(); }, { maxLength: 1500 });
        }
        field(editor, thread ? '我的新表达' : '我的替换 / 改写（可选）', draft.text, value => { draft.text = value; revoke(); }, { multiline: true, maxLength: 12000, placeholder: '可只换一个词，也可以重组整句；留空先保存原表达' });
        el('p', '只选本次想尝试的表达，最多8条；候选不等于已采用，也不要求全部用上。', 'ww-note', editor);
        const count = el('p', '', 'ww-note ww-expression-count', editor);
        field(editor, '搜索本模块表达', m.expressionQuery, value => { m.expressionQuery = value; populateExpressions(); }, { maxLength: 500 });
        const picker = el('div', null, 'ww-expression-picker', editor);
        function populateExpressions() {
          picker.replaceChildren(); count.textContent = '本稿已选 ' + draft.expressionIds.length + ' / 8';
          const matches = Core.filterMaterials(host.getState(), module, m.expressionQuery, '');
          if (!matches.length) el('p', '没有匹配表达，可直接保存稿件。', 'ww-empty', picker);
          for (const item of matches) {
            const label = el('label', null, 'ww-expression-choice', picker);
            const check = el('input', null, '', label); check.type = 'checkbox'; check.checked = draft.expressionIds.includes(item.id);
            check.disabled = s.busy || (!check.checked && draft.expressionIds.length >= 8);
            check.setAttribute('aria-label', '选择表达 ' + item.chinese);
            const text = el('span', null, '', label);
            el('strong', item.chinese + ' · ' + Core.MATERIAL_KINDS[item.kind] + ' · ' + (item.selection === 'selected' ? '我选用' : '候选'), '', text);
            el('span', item.english, 'ww-material-text', text);
            if (item.basic) el('small', '原说法：' + item.basic, '', text);
            if (item.usage) el('small', '使用限制：' + item.usage, '', text);
            check.addEventListener('change', () => {
              if (check.checked && !draft.expressionIds.includes(item.id)) {
                if (draft.expressionIds.length >= 8) { check.checked = false; return; }
                draft.expressionIds.push(item.id);
              } else if (!check.checked) draft.expressionIds = draft.expressionIds.filter(id => id !== item.id);
              revoke(); populateExpressions();
            });
          }
        }
        populateExpressions();
        const actions = el('div', null, 'ww-actions ww-form-actions', editor);
        button(actions, thread ? '保存新版本' : '保存原表达', async () => {
          if (s.busy) return;
          const payload = Core.clone(draft); if (!thread && !payload.text.trim()) delete payload.text;
          s.busy = true; s.error = ''; m.refinementConsent = false; render();
          const next = await host.saveRefinement(module, payload);
          const records = Core.refinementsFor(next || host.getState(), module);
          const saved = thread ? records.find(row => row.id === thread.id) : [...records].reverse().find(row => !threads.some(old => old.id === row.id));
          if (!saved) throw new Error('保存结果未确认，草稿已保留，请核对记录');
          delete m.refinementDrafts[key]; m.refinementId = saved.id; m.refinementRevision = saved.revisions[saved.revisions.length - 1].id;
          m.refinementNotice = '已保存用户稿；未调用AI。'; s.busy = false; render();
        }, 'ww-primary');
        button(actions, '暂存返回素材库', () => { m.refinementConsent = false; m.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
        if (thread) button(actions, '放弃下一版草稿', () => {
          if (!doc.defaultView.confirm('放弃这份未保存的新稿？已保存的所有版本不变。')) return;
          delete m.refinementDrafts[key]; m.refinementConsent = false; s.error = ''; render();
        }, 'ww-ghost');
      }
      if (thread && revision) {
        const review = el('section', null, 'ww-refinement-send', panel);
        el('h3', '请求本版反馈', '', review);
        el('p', '仅在你明确同意后发送：题意、原稿、所选版本的上一稿、本稿和该版本所选表达快照。不发送其他素材、其他模块或笔记。', 'ww-note', review);
        const index = thread.revisions.indexOf(revision);
        about(review, ['题意：' + thread.prompt, '原稿：' + thread.originalText,
          '上一稿：' + (index ? thread.revisions[index - 1].text : '无'), '本稿：' + revision.text,
          ...revision.expressions.map(item => '所选表达：' + item.chinese + ' / ' + item.english + '\n原说法：' + item.basic + '\n使用限制：' + item.usage + '\n例句：' + item.example + '\n我的选择：' + item.selection)], '查看本次发送内容');
        const canReview = Boolean(host.reviewRefinement && ((host.canRefine && host.canRefine()) || (!host.canRefine && host.canGrade && host.canGrade())));
        if (!canReview) el('p', 'AI反馈仅电脑端可用；仍可在这里保存和查看稿件。', 'ww-note', review);
        if (draft) el('p', '有未保存的新稿：请先保存或明确放弃，再请求反馈。', 'ww-note', review);
        const label = el('label', null, 'ww-refinement-consent ww-expression-choice', review);
        const consent = el('input', null, '', label); consent.type = 'checkbox'; consent.checked = Boolean(m.refinementConsent);
        consent.disabled = s.busy || !canReview || Boolean(draft);
        el('span', '我同意发送以上本版内容，获取AI建议（不是已掌握或标准答案）', '', label);
        const send = button(review, '获取本版AI提示', async () => {
          if (s.busy || !m.refinementConsent || m.refinementDrafts[key]) return;
          s.busy = true; s.error = ''; m.refinementConsent = false; render();
          await host.reviewRefinement(thread.id, revision.id, { consent: true });
          s.busy = false; m.refinementNotice = 'AI反馈已保存，请自行判断并改写。'; render();
        }, 'ww-primary ww-refinement-review');
        send.disabled = s.busy || !canReview || !m.refinementConsent || Boolean(draft);
        consent.addEventListener('change', () => { m.refinementConsent = consent.checked; send.disabled = s.busy || !canReview || !consent.checked || Boolean(draft); });
        const feedbacks = el('section', null, 'ww-refinement-feedbacks', panel);
        el('h3', '本版反馈（' + revision.feedbacks.length + '）', '', feedbacks);
        if (!revision.feedbacks.length) el('p', '尚未请求AI反馈。', 'ww-note', feedbacks);
        for (const feedback of revision.feedbacks) {
          const box = el('article', null, 'ww-feedback-card', feedbacks);
          el('p', feedback.at + ' · ' + feedback.aiAssistance, 'ww-note', box);
          el('p', feedback.summary, 'ww-material-text', box);
          for (const [category, title] of [['mustFix', '必须改'], ['useMine', '调用我的积累'], ['newOptions', '新的候选']]) {
            el('h4', title, '', box);
            if (!feedback[category].length) el('p', '本次没有列出。', 'ww-note', box);
            for (const item of feedback[category]) {
              const row = el('div', null, 'ww-feedback-item', box);
              if (item.original) el('p', '你的原句：' + item.original, 'ww-material-text', row);
              if (item.expressionId) {
                const expression = revision.expressions.find(value => value.id === item.expressionId);
                el('p', '所选积累：' + (expression ? expression.chinese + ' / ' + expression.english : item.expressionId), 'ww-material-text', row);
              }
              if (item.reason) el('p', '原因：' + item.reason, 'ww-material-text', row);
              if (item.hint) el('p', '提示：' + item.hint, 'ww-material-text', row);
              if (item.reference) about(row, [item.reference, 'AI参考，不是你的新稿。请自行判断后改写。'], '看参考');
              if (category === 'newOptions') {
                about(row, [item.chinese, item.english, '使用限制：' + item.usage], '看参考候选');
                button(row, '收藏为候选素材', () => {
                  if (m.draft) throw new Error('请先保存或取消已有的素材编辑草稿，再收藏新候选');
                  m.draft = { kind: module === 'writing' ? 'sentence' : 'phrase', origin: 'AI补充', selection: 'candidate',
                    chinese: item.chinese, english: item.english, basic: '', usage: item.usage, example: '', note: item.reason,
                    topic: '', source: ('表达打磨 ' + thread.id + ' / ' + revision.id + ' / ' + feedback.at + (thread.source ? '\n' + thread.source : '')).slice(0, Core.MATERIAL_LIMITS.source) };
                  m.refinementConsent = false; m.screen = 'compose'; s.error = ''; render();
                }, 'ww-ghost');
              }
            }
          }
          if (feedback.revisionAdvice) el('p', '下一版建议：' + feedback.revisionAdvice, 'ww-material-text', box);
        }
      }
    }
    function renderMaterialForm(module, m) {
      const draft = m.draft;
      if (!draft) { m.screen = 'library'; render(); return; }
      const form = el('section', null, 'ww-compose ww-material-form', root);
      el('h2', (draft.id ? '编辑' : '新增') + moduleName(module) + '素材', '', form);
      if (m.collectionNotice) el('p', m.collectionNotice, 'ww-note', form);
      selectField(form, '类型', draft.kind, Object.entries(Core.MATERIAL_KINDS), value => { draft.kind = value; render(); });
      if (draft.kind === 'essay') el('p', '范文：中文提示可填标题或主题，英文表达填完整正文；按自己的段落保留换行。保存后可整篇或按换行背默，也可手动摘出词句。', 'ww-note', form);
      field(form, '中文提示', draft.chinese, value => { draft.chinese = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.chinese });
      field(form, '英文表达', draft.english, value => { draft.english = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.english, placeholder: '词、词组、长句、段落或范文正文均可；保留自己的换行' });
      selectField(form, '我的选择（不是掌握程度）', draft.selection || 'candidate', [['candidate', '候选：先收藏'], ['selected', '我选用：准备尝试']], value => { draft.selection = value; });
      field(form, '原说法（可选）', draft.basic || '', value => { draft.basic = value; }, { multiline: true, maxLength: 3000, placeholder: '课堂上被替换的简单说法' });
      field(form, '使用限制 / 场景（可选）', draft.usage || '', value => { draft.usage = value; }, { multiline: true, maxLength: 3000, placeholder: '适合什么语境，不能怎样套用' });
      selectField(form, '话题', Core.clean(draft.topic), [['', '未分类'], ...Core.topicOptions(host.getState()).map(name => [name, topicLabel(name)])], value => { draft.topic = value; });
      button(form, '管理话题选项', () => { m.topicReturn = 'compose'; m.screen = 'topics'; s.error = ''; render(); });
      field(form, '例句', draft.example, value => { draft.example = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.example });
      field(form, '提醒', draft.note, value => { draft.note = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.note });
      selectField(form, '来源类型', draft.origin, Core.MATERIAL_ORIGINS.map(value => [value, value]), value => { draft.origin = value; });
      field(form, '来源', draft.source, value => { draft.source = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.source, placeholder: '文件链接、页码或章节' });
      const actions = el('div', null, 'ww-actions ww-form-actions', form);
      button(actions, '保存素材', async () => {
        if (s.busy) return;
        s.busy = true; s.error = ''; render();
        await host.saveMaterial(module, Core.clone(draft));
        s.busy = false; m.draft = null; m.collectionNotice = ''; m.screen = 'library'; m.query = ''; m.topic = ''; render();
      }, 'ww-primary');
      button(actions, '取消编辑', () => { m.draft = null; m.collectionNotice = ''; m.screen = 'library'; s.error = ''; render(); });
    }
    function renderTopicManager(module, m) {
      const panel = el('section', null, 'ww-compose ww-topics', root), options = Core.topicOptions(host.getState());
      el('h2', '话题', '', panel);
      el('p', options.join(' · '), 'ww-path', panel);
      if (m.topicNotice) { const notice = el('p', m.topicNotice, 'ww-note', panel); notice.setAttribute('role', 'status'); }
      field(panel, '新增话题', m.topicNew, value => { m.topicNew = value; }, { maxLength: 80 });
      button(panel, '新增话题', async () => {
        if (s.busy) return; s.busy = true; s.error = ''; render();
        const name = Core.clean(m.topicNew); await host.addTopic(name);
        s.busy = false; m.topicNew = ''; m.topicNotice = '已新增话题：' + name;
        if (m.draft) m.draft.topic = name;
        render();
      }, 'ww-primary');
      if (!options.includes(m.topicFrom)) m.topicFrom = options[0] || '';
      selectField(panel, '改名：选话题', m.topicFrom, options.map(name => [name, topicLabel(name)]), value => { m.topicFrom = value; });
      field(panel, '改名：新名称', m.topicTo, value => { m.topicTo = value; }, { maxLength: 80 });
      button(panel, '保存话题改名', async () => {
        if (s.busy) return; s.busy = true; s.error = ''; render();
        const from = m.topicFrom, to = Core.clean(m.topicTo), before = Core.clone(host.getState().materials || []);
        const after = await host.renameTopic(from, to);
        for (const state of Object.values(materialStates)) {
          if (Core.keyOf(state.topic) === Core.keyOf(from)) state.topic = to;
          if (state.draft && Core.keyOf(state.draft.topic) === Core.keyOf(from)) {
            state.draft.topic = to;
            const previous = before.find(item => item.id === state.draft.id), current = after.materials?.find(item => item.id === state.draft.id);
            // Rebase our own topic-only rename, never a competing content change from another view.
            if (previous && current && state.draft.version === previous.version && current.version === previous.version + 1)
              state.draft.version = current.version;
          }
        }
        s.busy = false; m.topicFrom = to; m.topicTo = ''; m.topicNotice = '已改名'; render();
      });
      button(panel, m.topicReturn === 'compose' ? '返回素材编辑' : '返回素材库', () => { m.screen = m.topicReturn === 'compose' && m.draft ? 'compose' : 'library'; s.error = ''; render(); });
    }
    function startMaterialRecall(m, ids, mode = 'recall') {
      if (!ids.length) return;
      m.recallMode = mode;
      m.recallQueue = [...new Set(ids)]; m.recallIndex = 0; m.recallId = m.recallQueue[0];
      m.recallDrafts = {}; m.typed = ''; m.revealed = false;
      m.recallScope = (m.topic || '全部话题') + (m.query ? ' · 搜索：' + m.query : '');
      m.screen = 'recall'; s.error = ''; render();
    }
    function stepMaterialRecall(m, delta) {
      if (m.recallId) m.recallDrafts[m.recallId] = { typed: m.typed, revealed: m.revealed };
      m.recallIndex = Math.max(0, Math.min(m.recallQueue.length, m.recallIndex + delta));
      m.recallId = m.recallQueue[m.recallIndex] || null;
      const saved = m.recallId && m.recallDrafts[m.recallId];
      m.typed = saved ? saved.typed : ''; m.revealed = saved ? saved.revealed : false;
      s.error = ''; render();
    }
    function renderMaterialRecall(module, m) {
      const item = Core.materialsFor(host.getState(), module).find(row => row.id === m.recallId);
      const panel = el('section', null, 'ww-review ww-material-recall', root);
      if (m.recallIndex >= m.recallQueue.length) {
        el('h2', '本轮浏览完', '', panel);
        if (m.recallQueue.length) button(panel, '回到上一条', () => stepMaterialRecall(m, -1));
        button(panel, '返回素材库', () => { m.screen = 'library'; s.error = ''; render(); });
        return;
      }
      const top = el('div', null, 'ww-review-top', panel);
      el('p', '回忆英文', 'ww-eyebrow', top);
      const progress = el('div', null, 'ww-progress', top);
      progress.setAttribute('role', 'progressbar');
      progress.setAttribute('aria-valuemin', '0'); progress.setAttribute('aria-valuemax', String(m.recallQueue.length));
      progress.setAttribute('aria-valuenow', String(m.recallIndex + 1));
      const bar = el('span', null, 'ww-progress-bar', progress);
      bar.style.width = Math.max(3, Math.round((m.recallIndex / Math.max(1, m.recallQueue.length)) * 100)) + '%';
      el('span', (m.recallIndex + 1) + ' / ' + m.recallQueue.length, 'ww-progress-label', top);
      if (m.recallMode === 'recitation') top.querySelector('.ww-eyebrow').textContent = '背 / 默 · 不评分';
      button(top, '返回素材库', () => { m.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
      if (!item) {
        el('h2', '这条素材已不在当前库中', '', panel);
        button(panel, '跳过这一条', () => stepMaterialRecall(m, 1));
        button(panel, '返回素材库', () => { m.screen = 'library'; s.error = ''; render(); }); return;
      }
      if (m.recallMode === 'recitation') { renderMaterialRecitation(module, m, item, panel); return; }
      el('h2', item.chinese, 'ww-prompt', panel);
      field(panel, '你的写法（可留空）', m.typed, value => { m.typed = value; }, { multiline: true, maxLength: 12000 });
      if (!m.revealed) button(panel, '看参考表达', () => { m.revealed = true; render(); }, 'ww-primary');
      else {
        const answer = el('div', null, 'ww-result ww-reference', panel);
        el('p', item.english, 'ww-material-text', answer);
        for (const [label, value] of [['例句', item.example], ['提醒', item.note], ['来源', item.source]]) if (value) el('p', label + '：' + value, 'ww-material-text', answer);
        button(panel, '收起', () => { m.revealed = false; render(); }, 'ww-ghost');
      }
      const controls = el('div', null, 'ww-actions ww-review-controls', panel);
      const previous = button(controls, '上一条', () => stepMaterialRecall(m, -1)); previous.disabled = s.busy || m.recallIndex === 0;
      button(controls, m.recallIndex + 1 === m.recallQueue.length ? '结束本轮' : '下一条', () => stepMaterialRecall(m, 1), 'ww-primary');
    }
    function renderMaterialRecitation(module, m, item, panel) {
      // Only explicit author newlines are boundaries. Punctuation and abbreviations never split a sentence.
      const record = m.recitationDrafts[item.id] || (m.recitationDrafts[item.id] = {
        body: item.english, source: item.source,
        mode: 'whole', part: 0, whole: { typed: '', shown: false }, parts: {}, extract: { kind: 'phrase', text: '' }
      });
      const parts = record.body.split(/\r?\n/).filter(part => part.trim());
      el('h2', item.chinese, 'ww-prompt', panel);
      el('p', '可只背不写，也可遮住后默写、按需对照。不计时、不判分、不记录已会或学习进度。临时输入切段、切条目会保留；关闭或重载当前视图后会丢失。', 'ww-note', panel);
      if (record.body !== item.english || record.source !== item.source) {
        el('p', '这条素材在别处已修改。本次仍对照进入背默时的原文与来源，避免把你的默写误对到新原文。', 'ww-note', panel);
        button(panel, '重新载入本条原文', () => {
          if (!doc.defaultView.confirm('重新载入会清空本条尚未保存的默写与摘录输入；素材本身不变。继续吗？')) return;
          delete m.recitationDrafts[item.id]; render();
        }, 'ww-ghost');
      }
      selectField(panel, '背默范围', record.mode, [['whole', '整条 / 整篇'], ['parts', '按原文换行分段']], value => {
        record.mode = value; render();
      });
      if (record.mode === 'parts') {
        el('p', '仅按原文的换行分段，空行不单独出题；不按句号、缩写或逗号切句。', 'ww-note', panel);
        selectField(panel, '当前段落', String(record.part), parts.map((part, index) => [String(index), '第' + (index + 1) + '段']), value => {
          record.part = Number(value); render();
        });
      }
      record.part = Math.max(0, Math.min(record.part, Math.max(0, parts.length - 1)));
      const scope = record.mode === 'parts' ? (record.parts[record.part] || (record.parts[record.part] = { typed: '', shown: false })) : record.whole;
      const original = record.mode === 'parts' ? (parts[record.part] || record.body) : record.body;
      const comparison = el('div', null, 'ww-recitation-comparison', panel);
      const mine = el('section', null, 'ww-recitation-mine', comparison);
      el('h3', '我的默写', '', mine);
      field(mine, '我的默写（可留空）', scope.typed, value => { scope.typed = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.english, placeholder: record.mode === 'parts' ? '输入本段；切段后仍保留' : '输入整条或整篇；不会自动评分' });
      const reference = el('section', null, 'ww-recitation-original', comparison);
      el('h3', '原文', '', reference);
      if (!scope.shown) {
        el('p', '原文已遮住', 'ww-note', reference);
        button(reference, '看原文', () => { scope.shown = true; render(); }, 'ww-primary');
      } else {
        el('p', original, 'ww-material-text ww-recitation-text', reference);
        button(reference, '遮住原文', () => { scope.shown = false; render(); }, 'ww-ghost');
        if (record.source) el('p', '来源：' + record.source, 'ww-material-text ww-note', reference);
        const extract = el('details', null, 'ww-recitation-extract', reference); el('summary', '手动摘成表达', '', extract);
        el('p', '自己复制或填写想留下的词句，再带到新增素材核对保存；不会整篇自动导入，也不会改动范文。', 'ww-note', extract);
        selectField(extract, '摘录类型', record.extract.kind, ['word', 'phrase', 'sentence'].map(kind => [kind, Core.MATERIAL_KINDS[kind]]), value => { record.extract.kind = value; });
        field(extract, '想摘的词句', record.extract.text, value => { record.extract.text = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.english });
        button(extract, '带到新增素材草稿', () => {
          if (!record.extract.text.trim()) throw new Error('请先填写想摘的词句，不会自动摘录整篇');
          if (m.draft) throw new Error('已有素材草稿，请先保存或取消，避免覆盖');
          m.draft = { kind: record.extract.kind, origin: item.origin, selection: 'candidate', basic: '', usage: '',
            chinese: '', english: record.extract.text, topic: item.topic, example: '', note: ('手动摘自：' + item.chinese).slice(0, Core.MATERIAL_LIMITS.note), source: record.source };
          m.screen = 'compose'; s.error = ''; render();
        }, 'ww-ghost');
      }
      if (record.mode === 'parts') {
        const segments = el('div', null, 'ww-actions ww-recitation-segments', panel);
        const prev = button(segments, '上一段', () => { record.part--; render(); }); prev.disabled = s.busy || record.part <= 0;
        const next = button(segments, '下一段', () => { record.part++; render(); }); next.disabled = s.busy || record.part + 1 >= parts.length;
        el('span', (record.part + 1) + ' / ' + Math.max(1, parts.length) + '段', 'ww-note', segments);
      }
      const actions = el('div', null, 'ww-actions ww-review-controls', panel);
      const prev = button(actions, '上一条', () => stepMaterialRecall(m, -1)); prev.disabled = s.busy || m.recallIndex === 0;
      button(actions, m.recallIndex + 1 === m.recallQueue.length ? '结束本轮' : '下一条', () => stepMaterialRecall(m, 1), 'ww-primary');
    }
    function renderLibrary() {
      const actions = el('div', null, 'ww-actions ww-main-actions', root);
      button(actions, '开始复习', () => start('combined'), 'ww-primary');
      button(actions, '中文默写', () => start('spelling'));
      button(actions, '英文认词', () => start('recognition'));
      const mistakes = Core.mistakeQueue(host.getState());
      const retry = button(actions, '重刷错词（' + mistakes.length + '）', () => start('mistakes'));
      retry.disabled = s.busy || !mistakes.length;
      const sync = el('details', null, 'ww-sync-info', root);
      el('summary', '同步 · 版本 ' + host.getState().revision, '', sync);
      el('p', '进度在 .obsidian/plugins/word-workbench/data.json，由 Remotely Save 等工具同步；只同步 Markdown 不会带进度。', '', sync);
      el('p', '换设备前先停止作答并完成同步，再重新加载插件；两台同时刷词本版不能合并。这里显示本机版本，不代表云端已同步。', '', sync);
      const search = field(root, '搜索', s.query, value => { s.query = value; s.listLimit = 40; populate(); }, { placeholder: '词条或中文', maxLength: 500 });
      search.setAttribute('aria-label', '搜索词条或中文');
      const list = el('div', null, 'ww-list', root);
      const populate = () => {
        list.replaceChildren();
        const query = Core.keyOf(s.query), entries = host.getState().entries.filter(e => !query || Core.keyOf(e.word + ' ' + e.senses.map(sense => sense.meaning).join(' ')).includes(query)).sort((a, b) => a.word.localeCompare(b.word));
        if (!entries.length) {
          el('p', host.getState().entries.length ? '没有匹配词条' : '还没有词条', 'ww-empty', list);
          return;
        }
        const shown = entries.slice(0, Math.max(40, s.listLimit));
        el('p', (query ? '匹配 ' : '共 ') + entries.length + ' 条 · 显示 ' + shown.length, 'ww-list-count', list);
        for (const entry of shown) {
          const row = el('article', null, 'ww-word-row', list), content = el('div', null, 'ww-word-content', row);
          el('h3', entry.word, '', content); showPhonetic(entry, content);
          el('p', entry.senses.map(sense => (sense.pos ? sense.pos + ' ' : '') + sense.meaning).join('；'), 'ww-senses', content);
          const counterText = rows => rows.length === 1 ? rows[0].count : rows.length ? '多记录待核对' : '未知';
          if (entry.encounters.length > 1 || entry.stuck.length > 1 || entry.sources.length !== 1)
            el('small', '原遇见 ' + counterText(entry.encounters) + ' · 原卡住 ' + counterText(entry.stuck) + ' · 原始来源 ' + entry.sources.length, '', content);
          const controls = el('div', null, 'ww-actions ww-row-actions', row);
          button(controls, '默写', () => start('spelling', entry.id), 'ww-ghost').setAttribute('aria-label', '默写 ' + entry.word);
          button(controls, '编辑词条', () => {
            if (s.wordDraft && s.wordDraft.id !== entry.id) throw new Error('请先保存或取消当前词条编辑，再编辑其他词条');
            if (!s.wordDraft) s.wordDraft = { id: entry.id, word: entry.word, phonetic: entry.phonetic,
              senses: Core.clone(entry.senses), editToken: Core.wordEditToken(entry) };
            s.screen = 'word-edit'; s.error = ''; render();
          }, 'ww-ghost').setAttribute('aria-label', '编辑词条 ' + entry.word);
          button(controls, '可接受答案', () => { s.editId = entry.id; s.aliases = entry.acceptedAnswers.join('\n'); s.screen = 'aliases'; s.error = ''; render(); }, 'ww-ghost').setAttribute('aria-label', '可接受答案 ' + entry.word);
          const source = entry.sources.flatMap(row => [...(row.originalLinks || []), row.path]).filter(Boolean)
            .find(value => !host.sourceExists || host.sourceExists(value));
          if (source) button(controls, '原记录', () => host.openSource(source), 'ww-ghost').setAttribute('aria-label', '原记录 ' + entry.word);
        }
        if (entries.length > shown.length) {
          const more = el('div', null, 'ww-list-more', list);
          button(more, '显示更多（' + (entries.length - shown.length) + '）', () => { s.listLimit = shown.length + 40; populate(); });
        }
      };
      populate();
    }
    function renderWordEdit() {
      const draft = s.wordDraft;
      if (!draft) { s.screen = 'library'; render(); return; }
      const panel = el('section', null, 'ww-compose ww-word-edit', root);
      el('h2', '编辑词条', '', panel);
      field(panel, '英文', draft.word, value => { draft.word = value; }, { maxLength: 160 });
      field(panel, '音标', draft.phonetic, value => { draft.phonetic = value; }, { maxLength: 500 });
      draft.senses.forEach((sense, index) => {
        const row = el('div', null, 'ww-sense-edit', panel);
        el('p', '义项 ' + (index + 1), 'ww-sense-title', row);
        field(row, '词性', sense.pos || '', value => { sense.pos = value; }, { maxLength: 40 });
        field(row, '释义', sense.meaning, value => { sense.meaning = value; }, { multiline: true, maxLength: 1500 });
        const remove = button(row, '移除', () => { draft.senses.splice(index, 1); render(); }, 'ww-ghost');
        remove.disabled = s.busy || draft.senses.length <= 1;
      });
      const add = button(panel, '增加义项', () => { draft.senses.push({ pos: '', meaning: '' }); render(); }, 'ww-ghost');
      add.disabled = s.busy || draft.senses.length >= 50;
      const actions = el('div', null, 'ww-actions ww-form-actions', panel);
      button(actions, '保存', async () => {
        if (s.busy) return; s.busy = true; s.error = ''; render();
        await host.updateWord(draft.id, Core.clone(draft));
        const newId = Core.idOf(draft.word);
        for (const item of s.queue) if (item.id === draft.id) item.id = newId;
        s.busy = false; s.query = Core.clean(draft.word); s.wordDraft = null; s.screen = 'library'; render();
      }, 'ww-primary');
      button(actions, '取消', () => { s.wordDraft = null; s.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
      about(panel, ['来源、首次收录日期与复习排期保留，改前内容另存。', '改英文不会自动接受旧拼写；与已有词条重名时拒绝覆盖，历史作答原文不变。']);
    }
    function renderReview() {
      const entry = activeEntry(), panel = el('section', null, 'ww-review', root);
      const curMode = activeMode();
      const top = el('div', null, 'ww-review-top', panel);
      el('p', curMode === 'spelling' ? '默写' : '认词', 'ww-eyebrow', top);
      if (entry) {
        const progress = el('div', null, 'ww-progress', top);
        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-valuemin', '0'); progress.setAttribute('aria-valuemax', String(s.queue.length));
        progress.setAttribute('aria-valuenow', String(s.index + 1));
        const bar = el('span', null, 'ww-progress-bar', progress);
        bar.style.width = Math.max(3, Math.round(((s.index + (s.feedback ? 1 : 0)) / Math.max(1, s.queue.length)) * 100)) + '%';
        el('span', (s.index + 1) + ' / ' + s.queue.length, 'ww-progress-label', top);
      }
      button(top, '退出', () => { s.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
      if (!entry) {
        el('h2', s.queue.length ? '本轮完成' : '没有到期词条', '', panel);
        const mistakes = Core.mistakeQueue(host.getState());
        if (mistakes.length) button(panel, '重刷错词（' + mistakes.length + '）', () => start('mistakes'), 'ww-primary');
        button(panel, '再刷一轮', () => start(s.mode === 'mistakes' ? 'mistakes' : s.mode));
        return;
      }
      const hints = s.feedback ? 'Enter 下一词' + (!s.feedback.correct ? ' · R 重试' : '')
        : curMode === 'spelling' ? 'Enter 提交'
          : s.revealed ? '1 忘记 · 2 模糊 · 3 记得 · 4 熟练' : '空格 翻面 · 1 没想起来';
      el('h2', curMode === 'spelling' ? Core.clue(entry) : entry.word, 'ww-prompt', panel);
      el('p', hints, 'ww-key-hints', panel);
      const quota = Core.newWordQuota(host.getState(), curMode);
      if (quota.limit > 0 && quota.remainingFresh > quota.limit) el('p', '新录词还有 ' + quota.remainingFresh + ' 个，每天最多 ' + quota.limit + ' 个。', 'ww-muted ww-note', panel);
      if (curMode === 'spelling' && !s.feedback) {
        const hint = Core.letterHint(entry.word), hintRow = el('div', null, 'ww-hint-row', panel);
        if (s.hintShown) {
          el('p', hint.masked + ' · ' + hint.letters + ' 字母', 'ww-hint', hintRow);
          button(hintRow, '收起', () => { s.hintShown = false; render(); }, 'ww-ghost');
        } else button(hintRow, '提示首字母', () => { s.hintShown = true; render(); }, 'ww-ghost');
        const form = el('form', null, 'ww-answer-form', panel);
        const input = field(form, '输入英文', s.typed, value => { s.typed = value; }, { maxLength: 200, placeholder: '回车提交' });
        input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('autocorrect', 'off'); input.setAttribute('autocapitalize', 'none'); input.setAttribute('enterkeyhint', 'done');
        input.addEventListener('compositionstart', () => { composing = true; });
        input.addEventListener('compositionend', () => { composing = false; ignoreEnterUntil = Date.now() + 80; s.typed = input.value; });
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' && (event.repeat || event.isComposing || composing || event.keyCode === 229 || Date.now() < ignoreEnterUntil)) { event.preventDefault(); event.stopPropagation(); }
        });
        const submit = el('button', s.busy ? '正在保存…' : '提交答案', 'ww-primary', form); submit.type = 'submit'; submit.disabled = s.busy;
        form.addEventListener('submit', run(async event => {
          event.preventDefault();
          if (composing || Date.now() < ignoreEnterUntil || s.busy || s.feedback) return;
          const result = Core.judge(entry, s.typed, host.getState().settings.ignoreCase);
          if (result.status === 'empty') { s.error = '请先输入英文。'; render(); return; }
          await saveAttempt(result.correct);
        }));
        if (!s.busy) focus(input);
      }
      if (curMode === 'recognition' && !s.feedback) {
        panel.tabIndex = -1;
        showPhonetic(entry, panel);
        if (!s.revealed) {
          const actions = el('div', null, 'ww-actions ww-review-controls', panel);
          button(actions, '显示答案', () => { s.revealed = true; render(); }, 'ww-primary');
          button(actions, '没想起来', () => saveAttempt(false, 1));
        }
        else {
          el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-definition', panel);
          const grades = el('div', null, 'ww-grades ww-review-controls', panel);
          for (const [grade, label] of [[1, '忘记'], [2, '模糊'], [3, '记得'], [4, '熟练']]) {
            const planned = Core.schedule(entry.progress[curMode], grade);
            const kept = grade >= 3 && entry.progress[curMode]?.dueAt === planned.dueAt;
            const duration = grade === 1 ? '立即重刷' : kept ? '保留排期' : planned.intervalDays + ' 天';
            const node = button(grades, '[' + grade + '] ' + label + ' · ' + duration, () => saveAttempt(grade !== 1, grade), grade === 3 ? 'ww-primary' : '');
            node.setAttribute('aria-keyshortcuts', String(grade));
          }
        }
        if (!s.busy) focus(panel);
      }
      if (s.feedback) {
        const result = el('div', null, 'ww-result ' + (s.feedback.correct ? 'ww-correct' : 'ww-incorrect'), panel); result.setAttribute('role', 'status'); result.setAttribute('aria-live', 'polite');
        const verdict = el('p', null, 'ww-verdict', result);
        el('span', s.feedback.correct ? '✓ 正确' : '✕ 未答对', '', verdict);
        if (curMode === 'spelling') el('span', '输入：' + (s.typed || '（空）'), 'ww-verdict-typed', verdict);
        el('p', entry.word, 'ww-correct-word', result); showPhonetic(entry, result);
        el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-senses', result);
        if (entry.acceptedAnswers.length) el('p', '也可：' + entry.acceptedAnswers.join('；'), 'ww-muted ww-note', result);
        if (s.feedback.overridden) el('p', '已加入可接受答案，本次记为正确。', 'ww-result-note', result);
        else if (!s.feedback.correct && curMode === 'spelling') button(result, '这也算对', async () => {
          s.busy = true; s.error = ''; render();
          await host.acceptTyped(entry.id, curMode, s.typed, s.eventId);
          s.busy = false; s.feedback = { correct: true, overridden: true }; render();
        }, 'ww-ghost');
        const controls = el('div', null, 'ww-actions ww-review-controls', panel);
        const next = button(controls, s.index + 1 === s.queue.length && s.feedback.correct ? '完成本轮' : '下一词', nextQuestion, 'ww-primary');
        if (!s.feedback.correct) button(controls, '重试', () => { resetQuestion(); render(); });
        focus(next);
      }
      about(panel, ['每轮按“到期词 → 旧导入词 → 当日新录词”分层后各自打乱，作答中不再重排。',
        '错词会放回本轮队尾，也可随时退出重刷。',
        '中文默写只对比本次拼写，只有已设置的可接受答案会自动判对；同义译法不唯一。']);
    }
    function renderCompose() {
      const form = el('section', null, 'ww-compose', root); el('h2', '录词', '', form);
      if (s.composeNotice) {
        const notice = el('p', s.composeNotice, 'ww-saved', form); notice.setAttribute('role', 'status');
      }
      const english = field(form, '英文', s.word, value => { s.word = value; s.rows = []; s.lookupWord = ''; s.chosen = ''; s.meaning = ''; s.pos = ''; s.phonetic = ''; }, { maxLength: 160 });
      english.autocomplete = 'off'; english.spellcheck = false;
      english.setAttribute('autocorrect', 'off'); english.setAttribute('autocapitalize', 'none');
      english.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || composing) return;
        event.preventDefault();
        if (!s.busy) void run(lookup)();
      });
      async function lookup() {
        if (!Core.clean(s.word)) throw new Error('请先填写英文');
        s.lookupWord = Core.clean(s.word); s.busy = true; s.error = ''; render();
        const result = await host.lookup(s.lookupWord);
        s.rows = result.rows; s.phonetic = result.phonetic; s.chosen = ''; s.busy = false;
        if (!result.rows.length) s.error = '词典未命中，可手填义项。'; render();
      }
      button(form, '查词典', lookup);
      if (s.rows.length && Core.keyOf(s.lookupWord) === Core.keyOf(s.word)) {
        const label = el('label', null, 'ww-field', form); el('span', '选择义项', 'ww-label', label);
        const select = el('select', null, '', label);
        const placeholder = el('option', '请选择', '', select); placeholder.value = '';
        s.rows.forEach((sense, index) => { const option = el('option', sense.pos + ' ' + sense.meaning, '', select); option.value = String(index); });
        select.value = s.chosen; select.disabled = s.busy;
        select.addEventListener('change', () => { s.chosen = select.value; const row = s.rows[Number(s.chosen)]; if (s.chosen !== '' && row) { s.meaning = row.meaning; s.pos = row.pos; render(); } });
      }
      const optional = el('details', null, '', form); el('summary', '手填义项', '', optional);
      field(optional, '词性', s.pos, value => { s.pos = value; }, { maxLength: 40 });
      field(optional, '中文释义', s.meaning, value => { s.meaning = value; }, { multiline: true, maxLength: 1500 });
      field(form, '原文来源', s.source, value => { s.source = value; }, { placeholder: '[[课程/真题.pdf#page=3|原文]]' });
      if (s.meaning) el('p', '将保存：' + s.pos + ' ' + s.meaning, 'ww-note', form);
      if (s.phonetic) el('p', s.phonetic, 'ww-phonetic', form);
      const actions = el('div', null, 'ww-actions ww-form-actions', form);
      button(actions, '保存', async () => {
        s.busy = true; s.error = ''; render();
        const phonetic = Core.keyOf(s.lookupWord) === Core.keyOf(s.word) ? s.phonetic : '';
        if (s.lookupWord && Core.keyOf(s.lookupWord) !== Core.keyOf(s.word)) throw new Error('英文已更改，请重新查词或清空查词结果后手填');
        const word = Core.clean(s.word), sense = { pos: Core.clean(s.pos), meaning: Core.clean(s.meaning) };
        await host.addWord(word, sense, phonetic, s.source);
        s.savedWords.push(word);
        s.composeNotice = '已保存 ' + word + (sense.meaning ? ' · ' + (sense.pos ? sense.pos + ' ' : '') + sense.meaning : '');
        s.busy = false; s.screen = 'compose'; s.focusEnglish = true;
        s.word = ''; s.meaning = ''; s.pos = ''; s.rows = []; s.phonetic = ''; s.lookupWord = ''; s.chosen = '';
        render();
      }, 'ww-primary');
      button(actions, '返回词条本', () => { s.screen = 'library'; s.composeNotice = ''; s.savedWords = []; s.error = ''; render(); }, 'ww-ghost');
      if (s.savedWords.length) {
        const recent = s.savedWords.slice(-10).join(' · ') + (s.savedWords.length > 10 ? ' …' : '');
        el('p', '本次已录 ' + s.savedWords.length + ' 个：' + recent, 'ww-note', form);
      }
      about(form, ['一次可连续录多个词：保存后停在本页，只清空英文与义项，来源会保留给下一个词。',
        '回车＝查词典；同一英文再次录入会并入已有词条，不生成重复条目。']);
      if (s.focusEnglish) { s.focusEnglish = false; focus(english); }
    }
    function renderAliases() {
      const entry = host.getState().entries.find(e => e.id === s.editId); if (!entry) { s.screen = 'library'; render(); return; }
      const panel = el('section', null, 'ww-compose', root); el('h2', '可接受答案 · ' + entry.word, '', panel);
      field(panel, '每行一个', s.aliases, value => { s.aliases = value; }, { multiline: true, maxLength: 3000 });
      button(panel, '保存', async () => { s.busy = true; render(); await host.saveAliases(entry.id, s.aliases.split(/\r?\n/).map(Core.clean).filter(Boolean)); s.busy = false; s.screen = 'library'; render(); }, 'ww-primary');
      about(panel, ['词头本身始终有效；这里只填你确认也算对的英文，不会自动把同义词全算对。']);
    }
    function renderImport() {
      const panel = el('section', null, 'ww-import', root); el('h2', '导入旧词', '', panel);
      if (!s.importData) { el('p', s.busy ? '正在读取…' : '读取失败，请检查设置中的路径。', 'ww-note', panel); return; }
      const report = s.importData.report;
      for (const text of ['文件 ' + report.sourceFiles + ' · 认词卡 ' + report.recognitionCards,
        '合并后 ' + report.uniqueWords + ' 个英文 / ' + report.senses + ' 个义项',
        '忽略旧表达卡 ' + report.ignoredProduction + ' 张',
        '归档原排期 ' + report.archivedSchedules + ' 条 · 原评分日志 ' + report.legacyRatings + ' 条']) el('p', text, 'ww-note', panel);
      for (const warning of report.warnings) el('p', warning, 'ww-error', panel);
      button(panel, '确认合并', async () => { s.busy = true; render(); await host.applyImport(s.importData); s.busy = false; s.screen = 'library'; render(); }, 'ww-primary');
      about(panel, ['只合并到插件自己的词条数据，重复导入不会叠加次数；原笔记、SR 注释与旧日志不改。',
        '已有排期不覆盖；旧 SR 到期日只用于尚无插件进度的方向，历史不会冒充新作答。']);
    }
    render();
    return { render, start, invalidatePractice() { s.practiceFetchedAt = 0; render(); }, destroy() { disposed = true; root.removeEventListener('keydown', onKey, true); root.replaceChildren(); } };
  }
  return { mount };
});
