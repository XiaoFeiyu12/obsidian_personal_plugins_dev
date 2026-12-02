/* LOCAL 0.7.4 CANDIDATE. Explicit journal-backed word deletion; no schema or schedule migration. */
'use strict';const hostRequire=require;const factories={"./core.js":function(module,exports,require){




(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cycle-scheduler.js'), require('./day-scheduler.js'));
  else globalThis.WordWorkbenchCore = factory(globalThis.CycleScheduler, globalThis.DayScheduler);
})(function (Cycle, Day) {
  'use strict';
  const DEFAULTS = Object.freeze({
    dailyPath: '10-知识体系/英语/词汇/每日单词',
    dictionaryRoot: '90-助手区/词库/离线词典',
    supplementPath: '90-助手区/词库/音标补充.json',
    legacyLogPath: '50-作品/六级词汇统计/数据',
    practiceInbox: '90-助手区/英语批改/收件箱',
    practiceScript: '90-助手区/英语批改/grade.cjs',
    practiceNode: 'node',
    practiceModel: '',
    practiceKeepImages: false,
    ignoreCase: true,
    dailyNewLimit: 20
  });
  const clean = s => String(s == null ? '' : s).normalize('NFKC').trim().replace(/\s+/g, ' ');
  const keyOf = s => clean(s).toLowerCase();
  const clone = value => JSON.parse(JSON.stringify(value));
  const idOf = s => encodeURIComponent(keyOf(s));
  const unformat = s => String(s).trim().replace(/^\*\*(.*)\*\*$/, '$1').replace(/^\*(.*)\*$/, '$1').replace(/\\([\\*_`\[\]<>])/g, '$1');
  const plain = s => String(s).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const localDay = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  function vaultPath(value) {
    const p = String(value || '').replace(/\\/g, '/').trim();
    if (!p || p.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(p) || p.split('/').some(x => !x || x === '.' || x === '..')) throw new Error('必须填写不含 .. 的库内相对路径');
    return p;
  }
  function freshState() { return { schema: 1, revision: 0, settings: { ...DEFAULTS }, entries: [], events: [], legacyEvents: [], imports: [] }; }
  const MATERIAL_MODULES = Object.freeze(['translation', 'writing']);
  const MATERIAL_KINDS = Object.freeze({ word: '词汇', phrase: '词组 / 搭配', sentence: '句子 / 句式', paragraph: '段落', essay: '范文' });
  const MATERIAL_ORIGINS = Object.freeze(['待确认', '原文摘录', '个人整理', 'AI补充', '课堂积累']);
  const MATERIAL_LIMITS = Object.freeze({ chinese: 12000, english: 12000, topic: 80, example: 6000, note: 3000, source: 1500 });
  const REFINEMENT_LIMITS = Object.freeze({ text: 12000, prompt: 12000, source: 1500, expressions: 8, threads: 1000, revisions: 100, feedbacks: 20, feedbackItems: 12 });
  const FEEDBACK_LIMITS = Object.freeze({ summary: 3000, revisionAdvice: 3000, original: 3000, reason: 1500, hint: 1500, reference: 1500, expressionId: 105, chinese: 3000, english: 3000, usage: 1500 });
  const FEEDBACK_AI_ASSISTANCE = 'AI建议，未经用户确认';
  const DEFAULT_TOPICS = Object.freeze(['传统文化', '科技发展', '环境保护', '社会生活', '教育学习', '经济发展', '交通出行']);
  // 手写练习：照片只作为输入，批改后由桌面脚本永久删除。
  const PRACTICE_IMAGE_RE = /\.(png|jpe?g|webp)$/i;
  const PRACTICE_NOTE_DIRS = Object.freeze(['10-知识体系/英语/翻译/笔记/AI草稿', '10-知识体系/英语/写作/笔记/AI草稿']);
  // 批改模型菜单：除 @claudian 外，值直接传 claude --model；空串表示跟随 claude 本机默认。
  const CLAUDIAN_MODEL_CHOICE = '@claudian';
  const CLAUDIAN_SETTINGS_PATH = '.claudian/claudian-settings.json';
  const MODEL_CHOICES = Object.freeze([
    Object.freeze({ value: CLAUDIAN_MODEL_CHOICE, label: '跟随 Claudian 当前模型' }),
    Object.freeze({ value: '', label: '跟随 claude 默认' }),
    Object.freeze({ value: 'sonnet', label: 'sonnet · 均衡' }),
    Object.freeze({ value: 'opus', label: 'opus · 更强，较慢' }),
    Object.freeze({ value: 'haiku', label: 'haiku · 最快，较省' })
  ]);
  /** 把 cc-switch / Claude CLI 模型菜单和内置选项合并；current 保证可回显。 */
  function modelChoicesFrom(rows, current) {
    const choices = [
      { value: CLAUDIAN_MODEL_CHOICE, label: '跟随 Claudian 当前模型' },
      { value: '', label: '跟随 claude 默认' }
    ];
    const seen = new Set(choices.map(choice => choice.value));
    for (const row of Array.isArray(rows) ? rows : []) {
      const value = String(row?.value ?? row?.model ?? '').trim();
      if (!value || value === CLAUDIAN_MODEL_CHOICE || seen.has(value)) continue;
      seen.add(value);
      choices.push({ value, label: String(row?.label ?? value).trim() || value });
    }
    const saved = String(current ?? '').trim();
    if (saved && !seen.has(saved)) choices.push({ value: saved, label: '当前：' + saved });
    return choices;
  }
  /** 从 Claudian 的 vault 内设置读出当前聊天模型；去掉其 provider 前缀。 */
  function claudianModelOf(raw) {
    let data = raw;
    if (typeof raw === 'string') {
      try { data = JSON.parse(raw); } catch (_) { return ''; }
    }
    if (!data || typeof data !== 'object') return '';
    const selected = data.lastSelectedChatModel?.model
      ?? data.savedProviderModel?.[data.settingsProvider || 'claude']
      ?? data.model;
    if (typeof selected !== 'string') return '';
    return selected.trim().replace(/^claude-code\//, '');
  }
  function topicOptions(state) {
    const seen = new Set(), result = [];
    for (const name of [...(state.topics || DEFAULT_TOPICS), ...(state.materials || []).map(item => item.topic)]) {
      const value = clean(name), key = keyOf(value);
      if (value && !seen.has(key)) { seen.add(key); result.push(value); }
    }
    return result;
  }
  function topicName(value, allowReserved = false) {
    if (typeof value !== 'string' || !clean(value) || clean(value).length > MATERIAL_LIMITS.topic) throw new Error('话题名称须为1–80字符');
    if (!allowReserved && ['未分类', '全部话题'].includes(clean(value))) throw new Error('未分类和全部话题是系统选项，请换一个名称');
    return clean(value);
  }
  function addTopic(state, name) {
    validateState(state); name = topicName(name);
    const options = topicOptions(state);
    if (options.some(value => keyOf(value) === keyOf(name))) throw new Error('这个话题已存在');
    if (options.length >= 500) throw new Error('最多维护500个话题');
    const next = clone(state); next.topics = [...options, name]; next.revision++; return next;
  }
  function renameTopic(state, from, to, at = new Date().toISOString()) {
    validateState(state); from = topicName(from, true); to = topicName(to);
    const options = topicOptions(state), old = options.find(name => keyOf(name) === keyOf(from));
    if (!old) throw new Error('原话题已不存在，请重新选择');
    if (old === to) return clone(state);
    if (options.some(name => keyOf(name) === keyOf(to) && keyOf(name) !== keyOf(old))) throw new Error('新名称与已有话题重复，不会自动合并');
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('话题改名时间无效');
    const next = clone(state); next.topics = options.map(name => name === old ? to : name);
    for (const item of next.materials || []) if (keyOf(item.topic) === keyOf(old)) {
      item.topicHistory = [...(item.topicHistory || []), { from: item.topic, to, at }];
      item.topic = to; item.version++; item.updatedAt = at;
    }
    next.revision++; return validateState(next);
  }
  function checkMaterial(item) {
    if (!item || typeof item.id !== 'string' || !/^mat-[a-z0-9-]{1,100}$/.test(item.id)
      || !MATERIAL_MODULES.includes(item.module) || typeof item.kind !== 'string' || !Object.prototype.hasOwnProperty.call(MATERIAL_KINDS, item.kind)
      || !MATERIAL_ORIGINS.includes(item.origin) || !Number.isSafeInteger(item.version) || item.version < 1)
      throw new Error('翻译/写作素材格式损坏；未重置数据');
    for (const [key, limit] of Object.entries(MATERIAL_LIMITS)) {
      if (typeof item[key] !== 'string' || item[key].length > limit) throw new Error('素材字段无效或过长：' + key);
    }
    for (const key of ['basic', 'usage']) if (item[key] !== undefined && (typeof item[key] !== 'string' || item[key].length > 3000)) throw new Error('素材字段无效或过长：' + key);
    if (item.selection !== undefined && !['candidate', 'selected'].includes(item.selection)) throw new Error('素材选用状态无效');
    if (!item.chinese.trim() || !item.english.trim()) throw new Error('请填写中文提示和英文表达');
    if (!/[\u3400-\u9fff]/.test(item.chinese) || !/[A-Za-z]/.test(item.english)) throw new Error('中文提示须包含中文，英文表达须包含英文字母');
    for (const key of ['createdAt', 'updatedAt']) if (typeof item[key] !== 'string' || !Number.isFinite(new Date(item[key]).getTime())) throw new Error('素材时间字段无效');
    if (new Date(item.updatedAt) < new Date(item.createdAt)) throw new Error('素材更新时间早于创建时间');
    if (item.rewrites !== undefined) checkRewrites(item);
    return item;
  }
  function materialsFor(state, module) {
    if (!MATERIAL_MODULES.includes(module)) throw new Error('未知素材模块');
    return (state.materials || []).filter(item => item.module === module);
  }
  function filterMaterials(state, module, query = '', topic = '') {
    const key = keyOf(query), topicKey = keyOf(topic);
    return materialsFor(state, module).filter(item => (!topicKey || keyOf(item.topic) === topicKey)
      && (!key || keyOf([item.chinese, item.english, item.basic, item.usage, item.topic, item.example, item.note, item.source].join(' ')).includes(key)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }
  function saveMaterial(state, module, draft, at = new Date().toISOString()) {
    validateState(state);
    if (!MATERIAL_MODULES.includes(module) || !draft || typeof draft !== 'object') throw new Error('未知素材模块或输入');
    const old = draft.id ? (state.materials || []).find(item => item.id === draft.id) : null;
    if (draft.id && (!old || old.module !== module)) throw new Error('找不到当前模块的素材，未覆盖其他模块');
    if (old && draft.version !== old.version) throw new Error('这条素材已在另一视图更新，请返回素材库重新编辑');
    const item = { id: old?.id || 'mat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      module, kind: draft.kind || 'phrase', origin: draft.origin || '待确认',
      version: (old?.version || 0) + 1, createdAt: old?.createdAt || at, updatedAt: at };
    for (const key of Object.keys(MATERIAL_LIMITS)) {
      const value = draft[key] ?? '';
      if (typeof value !== 'string') throw new Error('素材字段须为文本：' + key);
      item[key] = value.replace(/\r\n?/g, '\n').trim();
    }
    item.topic = clean(item.topic);
    for (const key of ['basic', 'usage', 'selection']) {
      if (Object.prototype.hasOwnProperty.call(draft, key)) item[key] = draft[key];
      else if (old && Object.prototype.hasOwnProperty.call(old, key)) item[key] = old[key];
    }
    if (old?.topicHistory) item.topicHistory = clone(old.topicHistory);
    // History is authored only by rewriteMaterial; form drafts cannot inject it.
    if (old?.rewrites) item.rewrites = clone(old.rewrites);
    checkMaterial(item);
    if (!old && (state.materials || []).some(row => row.id === item.id || (row.module === module && row.kind === item.kind
      && keyOf(row.chinese) === keyOf(item.chinese) && keyOf(row.english) === keyOf(item.english))))
      throw new Error('该素材已存在，请在素材库编辑原条目');
    const next = clone(state);
    next.materials = next.materials || [];
    if (old) next.materials[next.materials.findIndex(row => row.id === old.id)] = item;
    else next.materials.push(item);
    next.revision++;
    return next;
  }
  function validateState(value) {
    if (!value || ![1, 2].includes(value.schema) || !Array.isArray(value.entries) || !Array.isArray(value.events) || !Array.isArray(value.legacyEvents) || !Array.isArray(value.imports)) throw new Error('插件数据格式不匹配；已停止，未覆盖原数据');
    if (!value.settings || typeof value.settings.ignoreCase !== 'boolean' || !Number.isSafeInteger(value.revision) || value.revision < 0) throw new Error('插件设置或版本字段损坏；未重置数据');
    if (value.settings.dailyNewLimit != null && (!Number.isSafeInteger(value.settings.dailyNewLimit) || value.settings.dailyNewLimit < 0)) throw new Error('每日新词上限应为非负整数');
    // Legacy settings are read with defaults at their use sites, never migrated on load.
    const seen = new Set();
    for (const entry of value.entries) {
      if (!entry || entry.id !== idOf(entry.word) || !entry.word || !Array.isArray(entry.senses) || !entry.senses.length || seen.has(entry.id) || !Array.isArray(entry.acceptedAnswers) || !Array.isArray(entry.sources) || !Array.isArray(entry.encounters) || !Array.isArray(entry.stuck) || !entry.progress) throw new Error('词条数据损坏或重复；未重置数据');
      seen.add(entry.id);
      if (typeof entry.phonetic !== 'string' || !Array.isArray(entry.phoneticSources) || entry.acceptedAnswers.some(answer => typeof answer !== 'string')) throw new Error('词条附加数据损坏');
      for (const sense of entry.senses) if (!sense.id || typeof sense.meaning !== 'string' || !sense.meaning) throw new Error('义项格式损坏');
      for (const mode of ['recognition', 'spelling']) {
        const progress = entry.progress[mode];
        if (progress?.scheduler != null && !['sm2-adapted-v1', Cycle.VERSION, Day.VERSION].includes(progress.scheduler)) throw new Error('未知复习算法，未覆盖数据');
        if ([Cycle.VERSION, Day.VERSION].includes(progress?.scheduler) && value.schema !== 2) throw new Error('新排期需要新版数据格式');
        if (progress?.relearning != null && (progress.relearning !== true || !Number.isSafeInteger(progress.resumeDays) || progress.resumeDays < 1 || progress.resumeDays > 7)) throw new Error('短期确认排期损坏');
        if (progress != null && (!Number.isFinite(new Date(progress.dueAt).getTime()) || ['intervalDays', 'reviews', 'correct', 'lapses'].some(key => !Number.isSafeInteger(progress[key]) || progress[key] < 0))) throw new Error('复习排期数据损坏');
        if (progress != null && ((progress.ease != null && (!Number.isFinite(progress.ease) || progress.ease < 1.3 || progress.ease > 5)) || (progress.repetitions != null && (!Number.isSafeInteger(progress.repetitions) || progress.repetitions < 0)))) throw new Error('间隔复习参数损坏');
      }
    }
    const eventIds = new Set();
    for (const event of value.events) {
      if (!event || !event.id || eventIds.has(event.id) || !['recognition', 'spelling'].includes(event.mode) || typeof event.correct !== 'boolean' || !Number.isFinite(new Date(event.at).getTime())) throw new Error('复习日志格式损坏或重复');
      if (event.scheduler != null && !['sm2-adapted-v1', Cycle.VERSION, Day.VERSION].includes(event.scheduler)) throw new Error('未知作答算法，未覆盖数据');
      if (![Cycle.VERSION, Day.VERSION].includes(event.scheduler) && (event.supplemental != null || event.explicitForget != null)) throw new Error('新版作答意图缺少对应算法');
      if ([Cycle.VERSION, Day.VERSION].includes(event.scheduler) && (value.schema !== 2 || typeof event.supplemental !== 'boolean' || typeof event.explicitForget !== 'boolean')) throw new Error('新版作答意图不完整');
      eventIds.add(event.id);
    }
    for (const field of ['dailyPath', 'dictionaryRoot', 'supplementPath', 'legacyLogPath', 'practiceInbox', 'practiceScript']) vaultPath(value.settings?.[field] || DEFAULTS[field]);
    const nodePath = value.settings?.practiceNode;
    if (nodePath != null && (typeof nodePath !== 'string' || !nodePath.trim() || nodePath.length > 260 || /[\r\n]/.test(nodePath))) throw new Error('Node 可执行文件路径无效');
    const practiceModel = value.settings?.practiceModel;
    if (practiceModel != null && (typeof practiceModel !== 'string' || practiceModel.length > 100 || /[\r\n]/.test(practiceModel))) throw new Error('模型名称无效');
    if (value.settings?.practiceKeepImages != null && typeof value.settings.practiceKeepImages !== 'boolean') throw new Error('保留照片开关无效');
    // Optional extension: loading a legacy vocabulary library must not migrate or save it.
    if (value.materials !== undefined) {
      if (!Array.isArray(value.materials)) throw new Error('翻译/写作素材格式损坏；未重置数据');
      const ids = new Set();
      for (const item of value.materials) {
        checkMaterial(item);
        if (ids.has(item.id)) throw new Error('翻译/写作素材 ID 重复；未重置数据');
        ids.add(item.id);
      }
    }
    if (value.topics !== undefined && (!Array.isArray(value.topics) || value.topics.length > 500
      || value.topics.some(name => typeof name !== 'string' || !clean(name) || clean(name).length > 80)
      || new Set(value.topics.map(keyOf)).size !== value.topics.length)) throw new Error('话题选项损坏或重复；未重置数据');
    if (value.refinements !== undefined) {
      if (!Array.isArray(value.refinements) || value.refinements.length > REFINEMENT_LIMITS.threads) throw new Error('表达打磨记录无效或超过1000条');
      const ids = new Set();
      for (const thread of value.refinements) {
        checkRefinement(thread);
        if (ids.has(thread.id)) throw new Error('表达打磨记录ID重复');
        ids.add(thread.id);
      }
    }
    return value;
  }
  function recordObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
  function rewriteRange(text, start, end, expected) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > text.length)
      throw new Error('请选择有效的非空英文片段');
    const splitPair = index => index > 0 && index < text.length && /[\uD800-\uDBFF]/.test(text[index - 1]) && /[\uDC00-\uDFFF]/.test(text[index]);
    if (splitPair(start) || splitPair(end)) throw new Error('选区不能切开 Unicode 字符');
    if (typeof expected !== 'string' || expected !== text.slice(start, end)) throw new Error('选区原文已变化，请重新选择');
  }
  function rewriteText(value, label) {
    boundedText(value, 12000, label, true);
    if (!/[A-Za-z]/.test(value)) throw new Error(label + '须包含英文字母');
  }
  function rewriteDetails(draft) {
    const result = {};
    for (const [key, limit] of [['reason', 1500], ['usage', 1500], ['goal', 500]]) {
      result[key] = draft[key] === undefined ? '' : boundedText(draft[key], limit, '改写' + key);
    }
    result.origin = draft.origin === undefined ? '个人整理' : draft.origin;
    if (!['个人整理', 'AI补充'].includes(result.origin)) throw new Error('改写来源须为个人整理或AI补充');
    return result;
  }
  function checkRewrites(item) {
    if (!Array.isArray(item.rewrites) || item.rewrites.length > 100) throw new Error('每条素材最多保留100次改写');
    let previousVersion = 0, previousAt = item.createdAt;
    for (const row of item.rewrites) {
      onlyKeys(row, ['at', 'baseVersion', 'start', 'end', 'selected', 'replacement', 'before', 'after', 'reason', 'usage', 'origin', 'goal'], '素材改写历史');
      checkTime(row.at);
      if (new Date(row.at) < new Date(previousAt) || new Date(row.at) > new Date(item.updatedAt)) throw new Error('改写历史时间顺序无效');
      if (!Number.isSafeInteger(row.baseVersion) || row.baseVersion <= previousVersion || row.baseVersion >= item.version) throw new Error('改写历史版本无效');
      rewriteText(row.before, '改写前原文'); rewriteText(row.after, '改写后原文');
      rewriteRange(row.before, row.start, row.end, row.selected);
      boundedText(row.replacement, 12000, '替换片段');
      for (const key of ['reason', 'usage', 'origin', 'goal']) if (typeof row[key] !== 'string') throw new Error('改写历史字段无效');
      rewriteDetails(row);
      if (row.before === row.after || row.after !== row.before.slice(0, row.start) + row.replacement + row.before.slice(row.end)) throw new Error('改写历史与替换片段不一致');
      previousVersion = row.baseVersion; previousAt = row.at;
    }
  }
  function rewritePreview(state, module, draft) {
    validateState(state); moduleCheck(module);
    onlyKeys(draft, ['id', 'version', 'start', 'end', 'expected', 'replacement', 'reason', 'usage', 'origin', 'goal'], '改写输入');
    const old = (state.materials || []).find(row => row.id === draft.id && row.module === module);
    if (!old) throw new Error('找不到当前模块的素材');
    if (draft.version !== old.version) throw new Error('素材已更新，请重新打开并选择');
    rewriteRange(old.english, draft.start, draft.end, draft.expected);
    const replacement = Object.prototype.hasOwnProperty.call(draft, 'replacement') ? boundedText(draft.replacement, 12000, '替换片段') : draft.expected;
    const after = old.english.slice(0, draft.start) + replacement + old.english.slice(draft.end);
    rewriteText(after, '改写后原文');
    return { id: old.id, version: old.version, start: draft.start, end: draft.end, selected: draft.expected,
      before: old.english, after, replacement, ...rewriteDetails(draft) };
  }
  function rewriteMaterial(state, module, draft, at = new Date().toISOString()) {
    const preview = rewritePreview(state, module, draft); checkTime(at);
    if (!Object.prototype.hasOwnProperty.call(draft, 'replacement') || typeof draft.replacement !== 'string') throw new Error('请显式填写替换片段');
    if (preview.before === preview.after) throw new Error('替换后原文没有变化');
    const next = clone(state), item = next.materials.find(row => row.id === preview.id);
    if (new Date(at) < new Date(item.updatedAt)) throw new Error('改写时间不能早于素材更新时间');
    if ((item.rewrites || []).length >= 100) throw new Error('每条素材最多保留100次改写');
    const { version: baseVersion, start, end, selected, replacement, before, after, reason, usage, origin, goal } = preview;
    item.rewrites = [...(item.rewrites || []), { at, baseVersion, start, end, selected, replacement, before, after, reason, usage, origin, goal }];
    item.english = after; item.version++; item.updatedAt = at; next.revision++;
    return validateState(next);
  }
  function rewriteRequest(state, module, draft, revisionId) {
    const preview = rewritePreview(state, module, draft);
    if (typeof revisionId !== 'string' || !/^rev-rewrite-[a-z0-9-]{1,92}$/.test(revisionId)) throw new Error('改写请求版本ID无效');
    const item = state.materials.find(row => row.id === preview.id), selectedKey = keyOf(preview.selected);
    const matches = materialsFor(state, module).filter(row => {
      const basic = keyOf(row.basic || '');
      return row.id !== item.id && basic.length >= 2 && selectedKey.length >= 2 && (basic.includes(selectedKey) || selectedKey.includes(basic));
    }).sort((a, b) => Number(b.selection === 'selected') - Number(a.selection === 'selected')).slice(0, 8);
    return clone({ module, prompt: (item.chinese + (item.usage ? '\n使用条件：' + item.usage : '')).slice(0, 12000),
      originalText: item.english, previousText: '', text: item.english,
      expressions: expressionContext(state, module, matches.map(row => row.id)), revisionId,
      focus: { start: preview.start, end: preview.end, text: preview.selected, goal: preview.goal || '保留原意，表达更自然' } });
  }
  function onlyKeys(value, keys, label) {
    if (!recordObject(value) || Object.keys(value).some(key => !keys.includes(key))) throw new Error(label + '格式无效或含未知字段');
  }
  function boundedText(value, max, label, required = false) {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(label + '须为文本，最多' + max + '字符');
    return value;
  }
  function checkTime(at) {
    if (typeof at !== 'string' || !Number.isFinite(new Date(at).getTime())) throw new Error('表达打磨时间无效');
  }
  function moduleCheck(module) { if (!MATERIAL_MODULES.includes(module)) throw new Error('未知素材模块'); }
  function expressionContext(state, module, ids) {
    validateState(state); moduleCheck(module);
    if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) throw new Error('表达ID列表无效或重复');
    const unique = [...new Set(ids)];
    if (unique.length > REFINEMENT_LIMITS.expressions) throw new Error('每版最多选择8条表达');
    return unique.map(id => {
      const item = (state.materials || []).find(row => row.id === id && row.module === module);
      if (!item) throw new Error('找不到当前模块的表达：' + id);
      return { id: item.id, kind: item.kind, chinese: item.chinese, english: item.english, basic: item.basic || '', usage: item.usage || '', example: item.example, selection: item.selection || 'candidate' };
    });
  }
  function checkExpressions(revision) {
    if (!Array.isArray(revision.expressionIds) || !Array.isArray(revision.expressions) || revision.expressionIds.length > 8
      || revision.expressionIds.length !== revision.expressions.length || new Set(revision.expressionIds).size !== revision.expressionIds.length) throw new Error('表达快照无效');
    revision.expressions.forEach((item, index) => {
      onlyKeys(item, ['id', 'kind', 'chinese', 'english', 'basic', 'usage', 'example', 'selection'], '表达快照');
      if (item.kind !== undefined && (typeof item.kind !== 'string' || !Object.prototype.hasOwnProperty.call(MATERIAL_KINDS, item.kind))) throw new Error('表达快照类型无效');
      if (typeof item.id !== 'string' || !/^mat-[a-z0-9-]{1,100}$/.test(item.id) || item.id !== revision.expressionIds[index]
        || !['candidate', 'selected'].includes(item.selection)) throw new Error('表达快照ID或状态无效');
      for (const key of ['chinese', 'english', 'basic', 'usage', 'example']) boundedText(item[key], MATERIAL_LIMITS[key] || 3000, '表达快照' + key);
      if (!/[\u3400-\u9fff]/.test(item.chinese) || !/[A-Za-z]/.test(item.english)) throw new Error('表达快照缺少中英文内容');
    });
  }
  function checkFeedback(feedback, ids, stored = false) {
    onlyKeys(feedback, ['summary', 'mustFix', 'useMine', 'newOptions', 'revisionAdvice', ...(stored ? ['aiAssistance', 'at'] : [])], 'AI反馈');
    for (const key of ['summary', 'revisionAdvice']) boundedText(feedback[key], FEEDBACK_LIMITS[key], 'AI反馈' + key);
    const fields = { mustFix: ['original', 'reason', 'hint', 'reference'], useMine: ['expressionId', 'reason', 'hint', 'reference'], newOptions: ['chinese', 'english', 'reason', 'usage'] };
    for (const [key, keys] of Object.entries(fields)) {
      if (!Array.isArray(feedback[key]) || feedback[key].length > 12) throw new Error('AI反馈每类最多12项');
      for (const row of feedback[key]) {
        onlyKeys(row, keys, 'AI反馈条目');
        for (const name of keys) boundedText(row[name], FEEDBACK_LIMITS[name], 'AI反馈' + name);
        if (key === 'useMine' && !ids.includes(row.expressionId)) throw new Error('AI反馈引用了未选择的表达');
      }
    }
    if (stored) { checkTime(feedback.at); if (feedback.aiAssistance !== FEEDBACK_AI_ASSISTANCE) throw new Error('AI反馈标记无效'); }
    return feedback;
  }
  function checkRefinement(thread) {
    onlyKeys(thread, ['id', 'module', 'version', 'createdAt', 'updatedAt', 'prompt', 'originalText', 'source', 'revisions'], '表达打磨记录');
    moduleCheck(thread.module);
    if (typeof thread.id !== 'string' || !/^ref-[a-z0-9-]{1,100}$/.test(thread.id) || !Number.isSafeInteger(thread.version) || thread.version < 1) throw new Error('表达打磨版本无效');
    for (const key of ['createdAt', 'updatedAt']) checkTime(thread[key]);
    boundedText(thread.prompt, 12000, '题目'); boundedText(thread.originalText, 12000, '原文', true); boundedText(thread.source, 1500, '来源');
    if (!Array.isArray(thread.revisions) || !thread.revisions.length || thread.revisions.length > 100) throw new Error('每条打磨记录须有1–100个版本');
    const ids = new Set(); let previous = thread.createdAt, changes = thread.revisions.length;
    for (const revision of thread.revisions) {
      onlyKeys(revision, ['id', 'text', 'createdAt', 'expressionIds', 'expressions', 'feedbacks'], '表达版本');
      if (typeof revision.id !== 'string' || !/^rev-[a-z0-9-]{1,100}$/.test(revision.id) || ids.has(revision.id)) throw new Error('表达版本ID无效或重复');
      ids.add(revision.id); checkTime(revision.createdAt); boundedText(revision.text, 12000, '表达正文', true); checkExpressions(revision);
      if (new Date(revision.createdAt) < new Date(previous) || new Date(revision.createdAt) > new Date(thread.updatedAt)) throw new Error('表达版本时间顺序无效');
      previous = revision.createdAt;
      if (!Array.isArray(revision.feedbacks) || revision.feedbacks.length > 20) throw new Error('每版本最多20份反馈');
      for (const feedback of revision.feedbacks) {
        checkFeedback(feedback, revision.expressionIds, true);
        if (new Date(feedback.at) < new Date(revision.createdAt) || new Date(feedback.at) > new Date(thread.updatedAt)) throw new Error('反馈时间顺序无效');
      }
      changes += revision.feedbacks.length;
    }
    if (thread.revisions[0].text !== thread.originalText || thread.revisions[0].createdAt !== thread.createdAt || thread.version !== changes) throw new Error('原始版本或版本计数无效');
  }
  function freshId(prefix) { return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2); }
  function saveRefinement(state, module, draft, at = new Date().toISOString()) {
    validateState(state); moduleCheck(module); checkTime(at);
    onlyKeys(draft, ['id', 'version', 'prompt', 'originalText', 'text', 'source', 'expressionIds'], '打磨输入');
    if (draft.id !== undefined && (typeof draft.id !== 'string' || !/^ref-[a-z0-9-]{1,100}$/.test(draft.id))) throw new Error('打磨输入ID无效');
    if (draft.version !== undefined && (!Number.isSafeInteger(draft.version) || draft.version < 1 || !draft.id)) throw new Error('打磨输入版本无效');
    const old = draft.id ? (state.refinements || []).find(row => row.id === draft.id && row.module === module) : null;
    if (draft.id && !old) throw new Error('找不到当前模块的打磨记录');
    if (old && draft.version !== old.version) throw new Error('记录已更新，请重新打开编辑');
    const expressions = expressionContext(state, module, draft.expressionIds === undefined && !old ? [] : draft.expressionIds);
    const expressionIds = expressions.map(row => row.id);
    if (old) for (const key of ['prompt', 'originalText', 'source']) if (Object.prototype.hasOwnProperty.call(draft, key) && draft[key] !== old[key]) throw new Error('不得修改原始题目、原文或来源');
    const makeRevision = text => ({ id: freshId('rev'), text, createdAt: at, expressionIds: clone(expressionIds), expressions: clone(expressions), feedbacks: [] });
    let thread;
    if (old) {
      boundedText(draft.text, 12000, '表达正文', true);
      const last = old.revisions[old.revisions.length - 1];
      if (draft.text === last.text && JSON.stringify(expressionIds) === JSON.stringify(last.expressionIds)) return clone(state);
      if (new Date(at) < new Date(old.updatedAt)) throw new Error('更新时间不能早于记录');
      if (old.revisions.length >= 100) throw new Error('每条打磨记录最多100个版本');
      thread = clone(old); thread.revisions.push(makeRevision(draft.text)); thread.version++; thread.updatedAt = at;
    } else {
      if ((state.refinements || []).length >= 1000) throw new Error('最多1000条打磨记录');
      boundedText(draft.prompt, 12000, '题目'); boundedText(draft.originalText, 12000, '原文', true);
      const source = draft.source === undefined ? '' : boundedText(draft.source, 1500, '来源');
      thread = { id: freshId('ref'), module, version: 1, createdAt: at, updatedAt: at, prompt: draft.prompt, originalText: draft.originalText, source, revisions: [makeRevision(draft.originalText)] };
      if (draft.text !== undefined && draft.text !== '') {
        boundedText(draft.text, 12000, '表达正文', true);
        if (draft.text !== draft.originalText) { thread.revisions.push(makeRevision(draft.text)); thread.version++; }
      }
    }
    const next = clone(state); next.refinements = next.refinements || [];
    if (old) next.refinements[next.refinements.findIndex(row => row.id === old.id)] = thread;
    else next.refinements.push(thread);
    next.revision++; return validateState(next);
  }
  function refinementRequest(state, id, revisionId) {
    validateState(state);
    const thread = (state.refinements || []).find(row => row.id === id);
    const index = thread ? thread.revisions.findIndex(row => row.id === revisionId) : -1;
    if (index < 0) throw new Error('打磨记录或版本不存在');
    const revision = thread.revisions[index];
    return clone({ module: thread.module, prompt: thread.prompt, originalText: thread.originalText, previousText: index ? thread.revisions[index - 1].text : '', text: revision.text, expressions: revision.expressions, revisionId });
  }
  function attachRefinementFeedback(state, id, revisionId, feedback, at = new Date().toISOString()) {
    validateState(state); checkTime(at);
    const next = clone(state), thread = (next.refinements || []).find(row => row.id === id);
    const revision = thread?.revisions.find(row => row.id === revisionId);
    if (!revision) throw new Error('打磨记录或版本不存在');
    checkFeedback(feedback, revision.expressionIds);
    if (revision.feedbacks.length >= 20) throw new Error('每版本最多20份反馈');
    if (new Date(at) < new Date(thread.updatedAt)) throw new Error('反馈时间不能早于记录');
    revision.feedbacks.push({ ...clone(feedback), aiAssistance: FEEDBACK_AI_ASSISTANCE, at });
    thread.version++; thread.updatedAt = at; next.revision++; return validateState(next);
  }
  function refinementsFor(state, module) { validateState(state); moduleCheck(module); return clone((state.refinements || []).filter(row => row.module === module)); }
  function definition(value) {
    const text = unformat(value), match = text.match(/^((?:(?:interj|adv|adj|vt|vi|prep|conj|pron|num|art|aux|int|ad|a|n|v)\.(?:\s*\/\s*)?)+)\s*(.*)$/i);
    return { pos: match ? match[1] : '', meaning: clean(match ? match[2] : text) };
  }
  const senseId = sense => idOf((sense.pos || '') + ' ' + sense.meaning);
  function newEntry(word, sense, date = localDay(new Date())) {
    if (!/^[A-Za-z][A-Za-z0-9'’ .()/,+_-]{0,159}$/.test(clean(word))) throw new Error('请输入英文单词或短语（最多160字符）');
    if (!/[\u3400-\u9fff]/.test(sense.meaning || '')) throw new Error('请提供要复习的中文义项');
    return { id: idOf(word), word: clean(word), senses: [{ id: senseId(sense), pos: sense.pos || '', meaning: clean(sense.meaning) }],
      phonetic: '', phoneticSources: [], acceptedAnswers: [], firstSeen: date, sources: [], encounters: [], stuck: [],
      legacyProduction: [], progress: { recognition: null, spelling: null } };
  }
  function uniquePush(array, item, getKey = value => JSON.stringify(value)) {
    if (!array.some(old => getKey(old) === getKey(item))) array.push(item);
  }
  function parseSRSchedule(raw) {
    const match = String(raw).match(/<!--SR:!(\d{4}-\d{2}-\d{2}),(\d+),/);
    if (!match) return null;
    const [y, m, d] = match[1].split('-').map(Number);
    const dueAt = new Date(y, m - 1, d).toISOString();
    const intervalDays = Number(match[2]);
    if (!Number.isSafeInteger(intervalDays) || intervalDays < 0 || !Number.isFinite(new Date(dueAt).getTime())) return null;
    return { dueAt, intervalDays };
  }
  function bestSchedule(lines) {
    let best = null;
    for (const line of lines) { const s = parseSRSchedule(line); if (s && (!best || s.dueAt > best.dueAt)) best = s; }
    return best;
  }
  function parseDaily(path, raw) {
    const lines = String(raw).replace(/\r\n/g, '\n').split('\n');
    const cards = [], warnings = [], counts = new Map();
    const attrs = text => Object.fromEntries([...text.matchAll(/([a-z-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    for (const match of raw.matchAll(/<small\s+data-vocab-(?:stuck-)?key="[^\"]+"[^>]*>[^<]*<\/small>/g)) {
      const a = attrs(match[0]), stuck = a['data-vocab-stuck-key'] != null;
      try {
        const wordKey = keyOf(decodeURIComponent(a[stuck ? 'data-vocab-stuck-key' : 'data-vocab-key']));
        const count = Number(a[stuck ? 'data-vocab-stuck-count' : 'data-vocab-count']);
        if (!Number.isSafeInteger(count) || count < 0) throw new Error('次数无效');
        if (!counts.has(wordKey)) counts.set(wordKey, { encounters: [], stuck: [] });
        counts.get(wordKey)[stuck ? 'stuck' : 'encounters'].push({ path, count, since: a[stuck ? 'data-vocab-stuck-since' : 'data-vocab-since'] || '', history: a[stuck ? 'data-vocab-stuck-history' : 'data-vocab-history'] || 'unknown' });
      } catch (error) { warnings.push(path + '：计数未能解析，未猜算。'); }
    }
    let collected = (path.match(/(\d{4}-\d{2}-\d{2})\.md$/) || [])[1] || '';
    for (let i = 0; i < lines.length; i++) {
      const date = lines[i].match(/class="vocab-date">收录：(\d{4}-\d{2}-\d{2})/);
      if (date) collected = date[1];
      const front = lines[i].trim().match(/^\*\*([A-Za-z][A-Za-z0-9'’ .()/,+_\\-]{0,179})\*\*$/);
      if (!front) continue;
      let delimiter = i + 1;
      while (delimiter < lines.length && !lines[delimiter].trim()) delimiter++;
      if (lines[delimiter]?.trim() !== '?') continue;
      let start = delimiter + 1;
      while (start < lines.length && !lines[start].trim()) start++;
      let end = start;
      while (end < lines.length && lines[end].trim()) end++;
      const back = lines.slice(start, end), definitionLines = back.filter(line => !/^\s*(?:<!--|<small|\*(?:同义表达|补充同义表达|来源)：)/.test(line));
      const parsed = definitionLines.map(definition).filter(s => /[\u3400-\u9fff]/.test(s.meaning));
      if (!parsed.length) { warnings.push(path + ':' + (i + 1) + '：缺少中文答案，未导入。'); continue; }
      const word = unformat(front[1]), counters = counts.get(keyOf(word)) || { encounters: [], stuck: [] };
      const phonetic = back.find(line => line.includes('class="vocab-phonetic"')) || '';
      cards.push({ word, senses: parsed, date: collected, phonetic: plain(phonetic.replace(/<!--.*?-->/g, '')),
        phoneticSources: [...phonetic.matchAll(/https:\/\/[^\s;<>]+/g)].map(m => m[0]),
        source: { path, line: i + 1, date: collected, schedules: back.filter(line => line.includes('<!--SR:')).map(line => line.trim()),
          originalLinks: [...back.join('\n').matchAll(/\[\[[^\]]+\]\]/g)].map(m => m[0]) }, ...counters });
    }
    // Preserve old reverse-card prompts/schedules as evidence, never as extra words.
    const production = [];
    for (let i = 0; i < lines.length; i++) {
      const marker = lines[i].match(/data-vocab-production="([^"]+)"/);
      if (!marker) continue;
      try {
        let separator = i + 1;
        while (separator < lines.length && !lines[separator].trim()) separator++;
        if (lines[separator]?.trim() !== '?') throw new Error('旧反向卡分隔符缺失');
        let end = separator + 1;
        while (end < lines.length && lines[end].trim()) end++;
        const back = lines.slice(separator + 1, end).join('\n');
        production.push({ word: decodeURIComponent(marker[1]), source: { path, line: i + 1,
          prompt: plain(unformat(lines[i].replace(/<span.*$/, ''))),
          schedules: back.match(/<!--SR:[\s\S]*?-->/g) || [], originalLinks: back.match(/\[\[[^\]]+\]\]/g) || [] } });
      } catch (error) { warnings.push(path + ':' + (i + 1) + '：旧反向卡证据无法解析，源文件保留。'); }
    }
    return { cards, production, warnings, ignoredProduction: (raw.match(/data-vocab-production=/g) || []).length };
  }
  function prepareImport(documents, logDocuments = []) {
    const map = new Map(), warnings = [], production = [];
    let cardCount = 0, ignoredProduction = 0;
    for (const doc of documents) {
      const parsed = parseDaily(doc.path, doc.text);
      production.push(...parsed.production);
      warnings.push(...parsed.warnings); ignoredProduction += parsed.ignoredProduction; cardCount += parsed.cards.length;
      for (const card of parsed.cards) {
        const id = idOf(card.word);
        if (!map.has(id)) map.set(id, newEntry(card.word, card.senses[0], card.date));
        const entry = map.get(id);
        for (const sense of card.senses) uniquePush(entry.senses, { id: senseId(sense), ...sense }, s => s.id);
        if (card.date && (!entry.firstSeen || card.date < entry.firstSeen)) entry.firstSeen = card.date;
        if (card.phonetic) entry.phonetic = card.phonetic;
        card.phoneticSources.forEach(source => uniquePush(entry.phoneticSources, source));
        uniquePush(entry.sources, card.source);
        card.encounters.forEach(row => uniquePush(entry.encounters, row));
        card.stuck.forEach(row => uniquePush(entry.stuck, row));
      }
    }
    for (const row of production) {
      const entry = map.get(idOf(row.word));
      if (entry) uniquePush(entry.legacyProduction, row.source);
      else warnings.push(row.source.path + ':' + row.source.line + '：旧反向卡无对应认词词条，未凭它猜造新词。');
    }
    const legacyEvents = [], eventIds = new Set();
    for (const doc of logDocuments) for (const [index, line] of doc.text.split(/\r?\n/).entries()) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        if (!event.id || typeof event.word !== 'string') throw new Error('缺少原日志 ID/word');
        if (!eventIds.has(event.id)) { eventIds.add(event.id); legacyEvents.push(event); }
      } catch (error) { warnings.push(doc.path + ':' + (index + 1) + '：原日志无法解析；源文件不改，未把它算作有效评分。'); }
    }
    const entries = [...map.values()].sort((a, b) => a.word.localeCompare(b.word));
    return { entries, legacyEvents, report: { sourceFiles: documents.length, recognitionCards: cardCount, uniqueWords: entries.length,
      senses: entries.reduce((n, e) => n + e.senses.length, 0), ignoredProduction,
      archivedProductionSchedules: entries.reduce((n, e) => n + e.legacyProduction.reduce((s, r) => s + r.schedules.length, 0), 0),
      archivedSchedules: entries.reduce((n, e) => n + [...e.sources, ...e.legacyProduction].reduce((s, r) => s + r.schedules.length, 0), 0), legacyRatings: legacyEvents.length, warnings } };
  }
  function mergeImport(state, prepared, at = new Date().toISOString()) {
    const next = clone(validateState(state)), map = new Map(next.entries.map(e => [e.id, e]));
    for (const incoming of prepared.entries) {
      if (!map.has(incoming.id)) { const entry = clone(incoming); next.entries.push(entry); map.set(entry.id, entry); continue; }
      const current = map.get(incoming.id);
      incoming.senses.forEach(s => uniquePush(current.senses, clone(s), row => row.id));
      // Refresh counters from the same source rather than summing re-imports.
      for (const field of ['encounters', 'stuck']) {
        const sourcePaths = new Set(incoming[field].map(row => row.path));
        current[field] = current[field].filter(row => !sourcePaths.has(row.path)).concat(clone(incoming[field]));
      }
      incoming.sources.forEach(source => uniquePush(current.sources, clone(source)));
      if (!current.legacyProduction) current.legacyProduction = [];
      (incoming.legacyProduction || []).forEach(source => uniquePush(current.legacyProduction, clone(source)));
      if (!current.phonetic) current.phonetic = incoming.phonetic;
      incoming.phoneticSources.forEach(source => uniquePush(current.phoneticSources, source));
      if (incoming.firstSeen && (!current.firstSeen || incoming.firstSeen < current.firstSeen)) current.firstSeen = incoming.firstSeen;
    }
    const ids = new Set(next.legacyEvents.map(e => e.id));
    prepared.legacyEvents.forEach(event => { if (!ids.has(event.id)) { ids.add(event.id); next.legacyEvents.push(clone(event)); } });
    applyLegacySchedules(next);
    next.imports.push({ at, ...clone(prepared.report) });
    next.revision++;
    return validateState(next);
  }
  function applyLegacySchedules(state) {
    const legacyCounts = new Map();
    for (const ev of state.legacyEvents) {
      const dir = ev.direction === 'production' ? 'spelling' : 'recognition';
      const key = keyOf(ev.word || '') + '|' + dir;
      if (!legacyCounts.has(key)) legacyCounts.set(key, { reviews: 0, correct: 0, lapses: 0 });
      const c = legacyCounts.get(key); c.reviews++;
      if (['easy', 'good'].includes(ev.grade)) c.correct++; else c.lapses++;
    }
    let applied = 0;
    for (const entry of state.entries) {
      for (const mode of ['recognition', 'spelling']) {
        if (entry.progress[mode] != null) continue;
        const schedLines = mode === 'recognition'
          ? entry.sources.flatMap(s => s.schedules || [])
          : (entry.legacyProduction || []).flatMap(s => s.schedules || []);
        const sched = bestSchedule(schedLines);
        if (!sched) continue;
        const counts = legacyCounts.get(keyOf(entry.word) + '|' + mode) || { reviews: 0, correct: 0, lapses: 0 };
        entry.progress[mode] = { dueAt: sched.dueAt, intervalDays: sched.intervalDays, reviews: counts.reviews, correct: counts.correct, lapses: counts.lapses };
        applied++;
      }
    }
    return applied;
  }
  function parseSource(value) {
    if (!String(value || '').trim()) return null;
    const text = String(value).trim(), wiki = text.match(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/);
    const target = wiki ? wiki[1] : text;
    const path = vaultPath(target.split('#')[0]);
    if (!/\.(?:pdf|md)$/i.test(path)) throw new Error('来源须为库内 PDF 或 Markdown 文件，不使用文件夹链接');
    if (/\.pdf$/i.test(path) && target.includes('#')) {
      const params = new URLSearchParams(target.slice(target.indexOf('#') + 1));
      const page = params.get('page');
      if (page != null && (!/^\d+$/.test(page) || Number(page) < 1)) throw new Error('PDF 页序无效；不会猜测印刷页码');
    }
    return { path, date: localDay(new Date()), schedules: [], originalLinks: [wiki ? text : '[[' + target + '|原文]]'] };
  }
  function addWord(state, word, sense, phonetic = '', accepted = [], source = '') {
    const next = clone(validateState(state)), candidate = newEntry(word, sense);
    let entry = next.entries.find(e => e.id === candidate.id);
    if (entry) uniquePush(entry.senses, candidate.senses[0], row => row.id);
    else { entry = candidate; next.entries.push(entry); }
    if (phonetic) entry.phonetic = clean(phonetic);
    const reference = parseSource(source); if (reference) uniquePush(entry.sources, reference);
    for (const answer of accepted.map(clean).filter(Boolean)) uniquePush(entry.acceptedAnswers, answer);
    next.revision++;
    return next;
  }
  function wordEditToken(entry) {
    return JSON.stringify({ word: entry.word, senses: entry.senses, phonetic: entry.phonetic, edits: entry.wordEdits?.length || 0 });
  }
  function updateWord(state, id, draft, at = new Date().toISOString()) {
    const next = clone(validateState(state)), entry = next.entries.find(row => row.id === id);
    if (!entry) throw new Error('原词条已不存在或已改名，请返回词条本重新编辑');
    if (!draft || draft.editToken !== wordEditToken(entry)) throw new Error('词条已被修改，请重新打开编辑，避免覆盖其他改动');
    if (!Array.isArray(draft.senses) || !draft.senses.length || draft.senses.length > 50) throw new Error('请保留1–50个中文义项');
    if (typeof draft.word !== 'string' || typeof draft.phonetic !== 'string' || draft.phonetic.length > 500) throw new Error('英文或音标字段无效');
    const candidate = newEntry(draft.word, draft.senses[0]), senses = [];
    for (const sense of draft.senses) {
      if (!sense || typeof sense.meaning !== 'string' || !/[\u3400-\u9fff]/.test(sense.meaning) || sense.meaning.length > 1500
        || typeof sense.pos !== 'string' || sense.pos.length > 40) throw new Error('义项须包含中文，词性最多40字符、释义最多1500字符');
      const row = { pos: clean(sense.pos), meaning: clean(sense.meaning) }; row.id = senseId(row);
      if (senses.some(value => value.id === row.id)) throw new Error('义项重复，请合并或修改');
      senses.push({ ...(entry.senses.find(value => value.id === row.id) || {}), ...row });
    }
    if (candidate.id !== id && next.entries.some(row => row.id === candidate.id)) throw new Error('这个英文已有词条，未覆盖或合并，请使用原词条');
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('词条修改时间无效');
    if (entry.word === candidate.word && entry.phonetic === clean(draft.phonetic) && JSON.stringify(entry.senses) === JSON.stringify(senses)) return next;
    // Keep editable originals for audit; sources, schedules and actual answer text are untouched.
    entry.wordEdits = [...(entry.wordEdits || []), { at, id: entry.id, word: entry.word, phonetic: entry.phonetic, senses: clone(entry.senses) }];
    entry.id = candidate.id; entry.word = candidate.word; entry.phonetic = clean(draft.phonetic); entry.senses = senses;
    if (candidate.id !== id) for (const event of next.events) if (event.entryId === id) {
      if (!event.originalEntryId) event.originalEntryId = id;
      event.entryId = candidate.id;
    }
    next.revision++; return validateState(next);
  }
  function normalizeAnswer(value, ignoreCase = true) { const result = clean(value); return ignoreCase ? result.toLowerCase() : result; }
  function setAliases(state, id, answers) {
    const next = clone(validateState(state)), entry = next.entries.find(e => e.id === id);
    if (!entry) throw new Error('词条已不存在');
    if (!Array.isArray(answers) || answers.length > 30) throw new Error('最多设置30个可接受答案');
    if (answers.some(value => !/^[A-Za-z][A-Za-z0-9'’ .()/,+_-]{0,159}$/.test(clean(value)))) throw new Error('可接受答案必须是英文单词或短语，最多160字符');
    entry.acceptedAnswers = [...new Set(answers.map(clean))]; next.revision++; return next;
  }
  function judge(entry, input, ignoreCase = true) {
    const value = normalizeAnswer(input, ignoreCase);
    const expected = [entry.word, ...entry.acceptedAnswers];
    if (!value) return { status: 'empty', correct: false, expected };
    return { status: expected.some(word => normalizeAnswer(word, ignoreCase) === value) ? 'correct' : 'incorrect',
      correct: expected.some(word => normalizeAnswer(word, ignoreCase) === value), expected };
  }
  function clue(entry) { return entry.senses.map(s => (s.pos ? s.pos + ' ' : '') + s.meaning.replace(/[A-Za-z][A-Za-z'’-]*/g, '____')).join('；'); }
  // Words recovered from the old card system carry sources/encounters/legacy production cards.
  // They are not subject to the daily new-word cap; only words typed in since the plugin took over are.
  function isLegacyWord(entry) {
    return entry.sources.length > 0 || entry.encounters.length > 0 || entry.legacyProduction.length > 0;
  }
  const byWord = (a, b) => a.word.localeCompare(b.word);
  // 本轮复习的优先级层次：到期词 → 旧系统导入但未开始 → 当日新录词配额。
  // 层次本身保留；层次内部是否打乱由调用方决定。
  function queueTiers(state, mode, now) {
    if (!['recognition', 'spelling'].includes(mode)) throw new Error('未知复习模式');
    const due = state.entries.filter(e => e.progress[mode] && new Date(e.progress[mode].dueAt).getTime() <= now.getTime())
      .sort((a, b) => a.progress[mode].dueAt.localeCompare(b.progress[mode].dueAt) || byWord(a, b));
    const fresh = state.entries.filter(e => !e.progress[mode])
      .sort((a, b) => String(a.firstSeen || '').localeCompare(String(b.firstSeen || '')) || byWord(a, b));
    const legacyFresh = fresh.filter(isLegacyWord), typedFresh = fresh.filter(entry => !isLegacyWord(entry));
    const limit = Number.isSafeInteger(state.settings?.dailyNewLimit) && state.settings.dailyNewLimit >= 0 ? state.settings.dailyNewLimit : DEFAULTS.dailyNewLimit;
    // 每轮总量上限：先排到期词，其余未开始的词（含导入词）补满；0 表示不限制。
    return { due, legacyFresh, typedFresh, limit };
  }
  function queueFor(state, mode, now = new Date(), all = false) {
    if (!['recognition', 'spelling'].includes(mode)) throw new Error('未知复习模式');
    if (all) return state.entries.slice().sort(byWord).map(e => e.id);
    // 到期词优先，其余未开始的词补满本轮上限；0 表示不限。
    const tiers = queueTiers(state, mode, now);
    const list = [...tiers.due, ...tiers.legacyFresh, ...tiers.typedFresh];
    return (tiers.limit > 0 ? list.slice(0, tiers.limit) : list).map(e => e.id);
  }
  // Fisher–Yates；随机源可注入，测试时能固定顺序。
  function shuffle(list, rand = Math.random) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const value = out[i]; out[i] = out[j]; out[j] = value;
    }
    return out;
  }
  // 复习队列：每轮打乱，但到期词仍排在未开始的新词之前；整轮再按上限截断。
  // 队列只在本轮开始时生成一次，作答过程中不会重排。
  function shuffledQueue(state, mode, now = new Date(), rand = Math.random) {
    const tiers = queueTiers(state, mode, now);
    const list = [...shuffle(tiers.due, rand), ...shuffle(tiers.legacyFresh, rand), ...shuffle(tiers.typedFresh, rand)];
    return (tiers.limit > 0 ? list.slice(0, tiers.limit) : list).map(e => e.id);
  }
  // 混合模式：两方向的到期词先混排，其后是旧导入新词、当日新录词，各层次内部打乱，最后按上限截断。
  function combinedQueue(state, now = new Date(), rand = Math.random) {
    const tiers = ['spelling', 'recognition'].map(mode => ({ mode, ...queueTiers(state, mode, now) }));
    const pick = field => shuffle(tiers.flatMap(tier => tier[field].map(e => ({ id: e.id, mode: tier.mode }))), rand);
    const list = [...pick('due'), ...pick('legacyFresh'), ...pick('typedFresh')];
    return tiers[0].limit > 0 ? list.slice(0, tiers[0].limit) : list;
  }
  // 中→英默写的提示：每个词只露首字母，其余字母用下划线占位。
  function letterHint(word) {
    const tokens = clean(word).split(' ').filter(Boolean);
    const masked = tokens.map(token => [...token].map((char, index, chars) => {
      const first = chars.findIndex(value => /[A-Za-z0-9]/.test(value));
      return index === first || !/[A-Za-z0-9]/.test(char) ? char : '_';
    }).join('')).join(' ');
    return { masked, letters: (clean(word).match(/[A-Za-z]/g) || []).length };
  }
  function newWordQuota(state, mode) {
    const limit = Number.isSafeInteger(state.settings?.dailyNewLimit) && state.settings.dailyNewLimit >= 0 ? state.settings.dailyNewLimit : DEFAULTS.dailyNewLimit;
    const remainingFresh = state.entries.filter(e => !e.progress[mode] && !isLegacyWord(e)).length;
    return { limit, today: limit === 0 ? remainingFresh : Math.min(limit, remainingFresh), remainingFresh };
  }
  // SM-2-inspired four-grade scheduler, not a fitted personal forgetting curve or FSRS.
  // Hard/easy modifiers and immediate failure retry are deliberate product adaptations.
  function schedule(old, grade, at = new Date().toISOString()) {
    if (![1, 2, 3, 4].includes(grade)) throw new Error('复习评分无效');
    const date = new Date(at);
    if (!Number.isFinite(date.getTime())) throw new Error('复习时间无效');
    const ease = old?.ease ?? 2.5;
    const repetitions = old?.repetitions ?? (old?.intervalDays ? (old.intervalDays <= 1 ? 1 : 2) : 0);
    // Extra practice before the due time must not compound long-term intervals.
    if (grade >= 3 && old && new Date(old.dueAt).getTime() > date.getTime()) return { ...old, lastGrade: grade, scheduler: 'sm2-adapted-v1' };
    const quality = { 1: 1, 2: 3, 3: 4, 4: 5 }[grade];
    const nextEase = Math.min(5, Math.max(1.3, Math.round((ease + .1 - (5 - quality) * (.08 + (5 - quality) * .02)) * 100) / 100));
    let interval = 0, reps = 0;
    if (grade === 2) { interval = Math.max(1, Math.floor((old?.intervalDays || 1) * 1.2)); reps = Math.max(1, repetitions); }
    if (grade === 3) { interval = repetitions === 0 ? 1 : repetitions === 1 ? 6 : Math.ceil(old.intervalDays * ease); reps = repetitions + 1; }
    if (grade === 4) { interval = repetitions === 0 ? 4 : Math.max(4, Math.ceil((old?.intervalDays || 1) * ease * 1.3)); reps = Math.max(2, repetitions + 1); }
    interval = Math.min(interval, 365);
    return { dueAt: new Date(date.getTime() + interval * 86400000).toISOString(), intervalDays: interval,
      ease: nextEase, repetitions: reps, lastGrade: grade, scheduler: 'sm2-adapted-v1' };
  }
  // Latest failed attempt per word/direction; ignores due times, including old ten-minute waits.
  function mistakeQueue(state, mode) {
    const latest = new Map();
    for (const event of state.events) if (!mode || event.mode === mode) latest.set(event.entryId + ':' + event.mode, event);
    return [...latest.values()].filter(event => !event.correct && state.entries.some(entry => entry.id === event.entryId))
      .map(event => ({ id: event.entryId, mode: event.mode }));
  }
  function reviewLegacy(state, { id, mode, correct, grade = correct ? 3 : 1, typed = '', eventId, at = new Date().toISOString() }) {
    if (!['recognition', 'spelling'].includes(mode) || typeof correct !== 'boolean' || !eventId) throw new Error('复习参数无效');
    if (![1, 2, 3, 4].includes(grade) || correct !== (grade !== 1)) throw new Error('复习评分与判分不一致');
    const next = clone(validateState(state));
    if (next.events.some(e => e.id === eventId)) return next;
    const entry = next.entries.find(e => e.id === id); if (!entry) throw new Error('词条已不存在');
    if (mode === 'spelling') {
      const judgment = judge(entry, typed, next.settings.ignoreCase);
      if (judgment.status === 'empty') throw new Error('空白不计作答');
      if (judgment.correct !== correct) throw new Error('输入判分与所提交评分不一致，未保存');
    }
    const old = entry.progress[mode], date = new Date(at);
    if (!Number.isFinite(date.getTime())) throw new Error('复习时间无效');
    entry.progress[mode] = { ...schedule(old, grade, at),
      reviews: (old?.reviews || 0) + 1, correct: (old?.correct || 0) + Number(correct), lapses: (old?.lapses || 0) + Number(!correct) };
    next.events.push({ id: eventId, word: entry.word, entryId: id, mode, correct, typed: String(typed).slice(0, 200),
      at: date.toISOString(), day: localDay(date), grade, ...(correct ? {} : { prevIntervalDays: old?.intervalDays || 0, prevProgress: old ? clone(old) : null, scheduler: 'sm2-adapted-v1' }) });
    next.revision++;
    return next;
  }
  // Old actions retain their original semantics; only explicitly versioned new actions use the trial.
  function review(state, action) {
    const version = action.scheduler;
    if (version == null || version === 'sm2-adapted-v1') {
      if (action.supplemental != null || action.explicitForget != null) throw new Error('旧算法不能承载新版补练意图');
      return reviewLegacy(state, action);
    }
    if (![Cycle.VERSION, Day.VERSION].includes(version)) throw new Error('未知复习算法');
    const { id, mode, correct, grade = correct ? 3 : 1, typed = '', eventId, at = new Date().toISOString(), supplemental = false, explicitForget = false } = action;
    if (!['spelling', 'recognition'].includes(mode) || typeof correct !== 'boolean' || !eventId || typeof supplemental !== 'boolean' || typeof explicitForget !== 'boolean'
      || ![1, 2, 3, 4].includes(grade) || correct !== (grade !== 1) || typeof typed !== 'string' || typed.length > 200 || (explicitForget && correct)) throw new Error('新版作答参数无效');
    const next = clone(validateState(state)), oldEvent = next.events.find(e => e.id === eventId);
    if (oldEvent) {
      if (oldEvent.entryId !== id || oldEvent.mode !== mode || oldEvent.correct !== correct || oldEvent.grade !== grade || oldEvent.typed !== typed
        || oldEvent.scheduler !== version || oldEvent.supplemental !== supplemental || oldEvent.explicitForget !== explicitForget || (action.at && oldEvent.at !== (version === Day.VERSION ? new Date(at).toISOString() : at))) throw new Error('作答编号与已有记录不一致');
      return next;
    }
    const entry = next.entries.find(e => e.id === id); if (!entry) throw new Error('词条已不存在');
    if (mode === 'spelling') {
      const judgment = judge(entry, typed, next.settings.ignoreCase);
      if (judgment.status === 'empty' ? !explicitForget : judgment.correct !== correct) throw new Error('输入判分与作答意图不一致');
    }
    const date = new Date(at); if (!Number.isFinite(date.getTime())) throw new Error('复习时间无效');
    const old = entry.progress[mode];
    // Supplemental attempts retain evidence but cannot count as a delayed confirmation.
    if (supplemental && !old) throw new Error('尚未学习的词不能作为补练');
    if (!supplemental) entry.progress[mode] = { ...(version === Day.VERSION ? Day : Cycle).schedule(old, grade, at), reviews: (old?.reviews || 0) + 1,
      correct: (old?.correct || 0) + Number(correct), lapses: (old?.lapses || 0) + Number(!correct) };
    next.schema = 2;
    next.events.push({ id: eventId, word: entry.word, entryId: id, mode, correct, grade, typed, at: date.toISOString(), day: localDay(date),
      scheduler: version, supplemental, explicitForget, ...(correct ? {} : { prevIntervalDays: old?.intervalDays || 0, prevProgress: old ? clone(old) : null }) });
    next.revision++; return next;
  }
  // The learner may disagree with the automatic spelling judgement. Accept the typed answer and
  // rewrite the latest attempt as correct, restoring the interval it had before the failed try.
  function acceptTypedAsCorrect(state, { id, mode, typed, eventId, at = new Date().toISOString() }) {
    if (mode !== 'spelling') throw new Error('只能改判默写答案');
    const next = clone(validateState(state));
    const entry = next.entries.find(e => e.id === id); if (!entry) throw new Error('词条已不存在');
    const answer = clean(typed);
    if (!answer || !/^[A-Za-z][A-Za-z0-9'’ .()/,+_-]{0,159}$/.test(answer)) throw new Error('只能把你输入的英文设为可接受答案');
    const attempts = next.events.filter(e => e.entryId === id && e.mode === mode), last = attempts[attempts.length - 1];
    if (!last || last.id !== eventId) throw new Error('只能修改该方向最近一次作答');
    if (String(last.typed) !== String(typed)) throw new Error('只能接受这次实际输入的答案');
    if (last.correct && entry.acceptedAnswers.some(value => keyOf(value) === keyOf(answer))) return next;
    let changed = false;
    if (keyOf(answer) !== keyOf(entry.word) && !entry.acceptedAnswers.some(value => keyOf(value) === keyOf(answer))) {
      if (entry.acceptedAnswers.length >= 30) throw new Error('最多设置30个可接受答案');
      entry.acceptedAnswers.push(answer); changed = true;
    }
    if (!last.correct) {
      const date = new Date(at); if (!Number.isFinite(date.getTime())) throw new Error('复习时间无效');
      const previous = Number.isSafeInteger(last.prevIntervalDays) ? last.prevIntervalDays : 0;
      const progress = entry.progress[mode];
      if ([Cycle.VERSION, Day.VERSION].includes(last.scheduler)) {
        if (!last.supplemental) {
          const plan = (last.scheduler === Day.VERSION ? Day : Cycle).schedule(last.prevProgress, 3, last.at);
          entry.progress[mode] = { ...plan, reviews: progress?.reviews || 1, correct: (progress?.correct || 0) + 1, lapses: Math.max(0, (progress?.lapses || 0) - 1) };
        }
        last.correct = true; last.grade = 3; last.explicitForget = false; last.overriddenAt = date.toISOString(); next.revision++; return next;
      }
      const rescheduled = last.scheduler === 'sm2-adapted-v1'
        ? schedule(last.prevProgress, 3, last.at)
        : { dueAt: new Date(date.getTime() + (previous ? Math.min(previous * 2, 60) : 1) * 86400000).toISOString(), intervalDays: previous ? Math.min(previous * 2, 60) : 1 };
      entry.progress[mode] = { ...rescheduled,
        reviews: progress?.reviews || 1, correct: (progress?.correct || 0) + 1, lapses: Math.max(0, (progress?.lapses || 0) - 1) };
      last.correct = true; last.grade = 3; last.overriddenAt = date.toISOString(); changed = true;
    }
    if (changed) next.revision++;
    return next;
  }
  function todayStats(state, date = new Date()) {
    const day = localDay(date), events = state.events.filter(e => e.day === day);
    return { words: state.entries.length, senses: state.entries.reduce((n, e) => n + e.senses.length, 0),
      added: state.entries.filter(e => e.firstSeen === day).length,
      reviewed: new Set(events.map(e => e.entryId)).size, attempts: events.length, correct: events.filter(e => e.correct).length,
      legacyRatings: state.legacyEvents.length,
      dueRecognition: queueFor(state, 'recognition', date).length,
      dueSpelling: queueFor(state, 'spelling', date).length };
  }
  function bucketOf(word) { let hash = 2166136261; for (const c of keyOf(word)) hash = Math.imul(hash ^ c.codePointAt(0), 16777619) >>> 0; return (hash & 255).toString(16).padStart(2, '0'); }
  class Dictionary {
    constructor(read, settings = DEFAULTS) { this.read = read; this.settings = settings; this.cache = new Map(); }
    async json(path) { return JSON.parse(await this.read(vaultPath(path))); }
    async shard(root, word) {
      const bucket = bucketOf(word), path = vaultPath(root) + '/bucket-' + bucket + '.json';
      if (!this.cache.has(path)) {
        const data = await this.json(path);
        if (data.schema !== 1 || data.bucket !== bucket || !data.entries) throw new Error('词典分片格式不匹配');
        this.cache.set(path, data.entries);
      }
      const entries = this.cache.get(path), key = keyOf(word);
      return Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : null;
    }
    async phonetic(word) {
      try {
        if (!this.supplement) this.supplement = await this.json(this.settings.supplementPath);
        const supplement = this.supplement.entries?.[keyOf(word)];
        if (supplement?.display) return supplement.display;
      } catch (_) { /* Optional supplement may be absent in another Vault. */ }
      try {
        const exact = await this.shard(this.settings.dictionaryRoot + '/音标', word);
        if (typeof exact === 'string' && exact) return '音标：/' + exact.replace(/^\/+|\/+$/g, '') + '/';
        if (/\s/.test(clean(word))) {
          const parts = [];
          for (const token of keyOf(word).split(' ')) {
            const value = /^(?:sth|sb)$/.test(token) ? null : await this.shard(this.settings.dictionaryRoot + '/音标', token);
            parts.push(token + (value ? ' /' + value + '/' : '（占位符或暂缺）'));
          }
          return '分词音标（非连读）：' + parts.join(' · ');
        }
        return '音标：词库暂缺';
      } catch (_) { return '音标：本地索引不可用'; }
    }
    async lookup(word) {
      const root = vaultPath(this.settings.dictionaryRoot), manifest = await this.json(root + '/manifest.json');
      if (manifest.schema !== 1 || manifest.bucket_hash !== 'fnv1a-codepoints-low8') throw new Error('离线词库版本不匹配');
      const found = await this.shard(root, word), rows = Array.isArray(found) ? found.filter(row => Array.isArray(row) && row.length === 2 && row.every(x => typeof x === 'string')).map(row => ({ pos: row[0], meaning: row[1] })) : [];
      return { rows, phonetic: await this.phonetic(word), source: 'ECDICT@' + (manifest.commit || '来源版本未标') };
    }
  }
  return { DEFAULTS, DEFAULT_TOPICS, PRACTICE_IMAGE_RE, PRACTICE_NOTE_DIRS, MODEL_CHOICES, CLAUDIAN_MODEL_CHOICE, CLAUDIAN_SETTINGS_PATH, modelChoicesFrom, claudianModelOf, topicOptions, addTopic, renameTopic, wordEditToken, updateWord,
    MATERIAL_MODULES, MATERIAL_KINDS, MATERIAL_ORIGINS, MATERIAL_LIMITS, materialsFor, filterMaterials, saveMaterial, rewritePreview, rewriteMaterial, rewriteRequest,
    REFINEMENT_LIMITS, FEEDBACK_LIMITS, FEEDBACK_AI_ASSISTANCE, checkFeedback,
    expressionContext, refinementsFor, saveRefinement, refinementRequest, attachRefinementFeedback,
    clean, keyOf, clone, idOf, localDay, vaultPath, freshState, validateState, definition, newEntry, parseDaily,
    prepareImport, mergeImport, parseSource, addWord, setAliases, normalizeAnswer, judge, clue, letterHint,
    queueFor, queueTiers, shuffle, shuffledQueue, combinedQueue, newWordQuota, schedule, scheduleCycle: Cycle.schedule, scheduleDay: Day.schedule, mistakeQueue, review, acceptTypedAsCorrect, todayStats, parseSRSchedule, bestSchedule, applyLegacySchedules, Dictionary };
});





},
"./ui.js":function(module,exports,require){







(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else globalThis.WordWorkbenchUI = factory(globalThis.WordWorkbenchCore);
})(function (Core) {
  'use strict';
  const SyncUI = require('./sync-ui.js');
  const ReviewAids = require('./review-aids.js');
  const MixedQueue = require('./mixed-queue.js');
  const GroupSession = require('./group-session.js');
  const DueSession = require('./due-session.js'); // ww-due-session-v1
  const WordDelete = require('./word-delete.js');
  const DayScheduler = require('./day-scheduler.js');
  const CardsUI = require('./cards-ui.js');
  const Insights = require('./insights.js');
  const Words = require('./collect.js');
  const LearningVisualsUI = require('./learning-visuals-ui.js');
  function mount(root, host) {
    const doc = root.ownerDocument;
    let learningVisualSection = null;
    let cardsBoard = null;
    const online = { seq: 0, loading: false, query: '', result: null, error: '', selected: false, node: null, button: null };
    function clearOnline() {
      online.seq++; online.loading = false; online.query = ''; online.result = null; online.error = ''; online.selected = false;
      if (online.node?.isConnected) online.node.replaceChildren();
      if (online.button?.isConnected) { online.button.disabled = false; online.button.textContent = '查询'; }
    }
    const s = { module: 'vocabulary', screen: 'library', mode: 'spelling', queue: [], index: 0, query: '', listLimit: 40, typed: '', revealed: false, hintShown: false,
      feedback: null, busy: false, error: '', importData: null, word: '', chosen: '', meaning: '', pos: '', aliases: '', source: '', phonetic: '', rows: [], lookupWord: '', editId: null, wordDraft: null,
      savedWords: [], composeNotice: '', focusEnglish: false,
      practiceLoading: false, practiceFetchedAt: 0, practiceNotice: '', practiceInbox: null, practiceNotes: null,
      practiceModels: null, claudianModel: '',
      libStatus: 'all', libPos: '', libExpanded: false,
      assistantOpen: false, assistantMessages: [], assistantDraft: '', assistantBusy: false };
    const materialStates = Object.fromEntries(Core.MATERIAL_MODULES.map(module => [module,
      { screen: 'library', query: '', topic: '', draft: null, recallId: null, typed: '', revealed: false,
        recallQueue: [], recallIndex: 0, recallDrafts: {}, recallScope: '', recallMode: 'recall', recitationDrafts: {},
        topicNew: '', topicFrom: '', topicTo: '', topicReturn: 'library', topicNotice: '',
        refinementId: '', refinementRevision: '', refinementDrafts: {}, expressionQuery: '', refinementNotice: '',
        rewriteDraft: null, rewriteFeedback: null, rewriteConsent: false, rewriteNotice: '' }]));
    const moduleName = module => ({ vocabulary: '词汇', translation: '翻译', writing: '写作', practice: '练习' })[module];
    const topicLabel = name => ['未分类', '全部话题'].includes(name) ? name + '（已有话题）' : name;
    let disposed = false, composing = false, ignoreEnterUntil = 0, dayTimer;
    const el = (tag, text, className, parent) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (className) node.className = className;
      if (parent) parent.appendChild(node);
      return node;
    };
    // Display-only fallback: never mutate entries or rerender/reset the answer form.
    function showPhonetic(entry, parent) {
      // Reading a card never queries a dictionary: use only the saved entry fields.
      const accents = [['英', entry.phoneticUk], ['美', entry.phoneticUs]]
        .filter(([, value]) => typeof value === 'string' && value.trim())
        .map(([name, value]) => name + ' /' + value.replace(/^\/+|\/+$/g, '') + '/').join(' · ');
      const value = entry.phonetic || accents;
      const node = el('p', value || '音标：暂缺', 'ww-phonetic', parent);
      if (!value) node.title = '未保存音标；可在词条本主动点击补全，不会后台查询';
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
    function start(mode, onlyId, scope = 'mixed') {
      if (s.busy) return;
      if (resumeWordDeleteRetry()) return; // ww-delete-pending-review
      if (s.pendingAttempt) { s.module = 'vocabulary'; s.screen = 'review'; s.error = '请先重试确认当前作答，再开始下一组'; render(); return; }
      s.module = 'vocabulary';
      if (scope === 'due-all') mode = 'combined';
      s.mode = mode;
      s.scope = scope; s.pendingMismatch = false; s.queuedSupplements = new Set();
      s.queue = mode === 'mistakes' ? Core.shuffle(Core.mistakeQueue(host.getState())).map(item => ({ ...item, supplemental: true }))
        : scope === 'due-all' ? DueSession.queue(host.getState(), new Date())
        : onlyId ? [{ id: onlyId, mode }] : MixedQueue.queue(host.getState(), mode, scope, new Date(), Math.random, s.groupSize || 5);
      s.group = GroupSession.create(host.getState(), s.queue);
      s.index = 0; s.screen = 'review'; s.error = ''; resetQuestion(); render();
    }
    function resetQuestion() {
      s.pendingAttempt = null; s.pendingMismatch = false; s.typed = ''; s.revealed = false; s.hintShown = false; s.feedback = null; s.busy = false;
      s.eventId = 'ww-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      const entry = activeEntry();
      s.questionSupplemental = Boolean(s.queue[s.index]?.supplemental || (entry?.progress[activeMode()] && !DayScheduler.isDue(entry.progress[activeMode()], new Date())));
      s.questionToken = entry ? Core.wordEditToken(entry) + JSON.stringify([entry.acceptedAnswers, host.getState().settings.ignoreCase]) : null;
      composing = false; ignoreEnterUntil = 0;
    }
    function activeEntry() { const item = s.queue[s.index]; return item ? host.getState().entries.find(entry => entry.id === (item.id ?? item)) : undefined; }
    function activeMode() { const item = s.queue[s.index]; return (item && item.mode) || s.mode; }
    function addSupplement() {
      const item = s.queue[s.index], key = item.id + ':' + item.mode;
      if (!item.supplemental && !s.queuedSupplements.has(key)) {
        s.queuedSupplements.add(key); s.queue.push({ ...item, supplemental: true }); render();
      }
    }
    function retryQuestion() {
      const item = s.queue[s.index]; if (!item || s.busy) return;
      item.supplemental = true; resetQuestion(); render();
    }
    function nextQuestion() {
      if (s.busy) return;
      s.index++; resetQuestion(); render();
    }
    async function saveAttempt(correct, grade = correct ? 3 : 1, explicitForget = false) {
      if (resumeWordDeleteRetry()) return; // ww-delete-pending-review
      if (s.busy || s.feedback || !activeEntry()) return;
      const autoNext = false;
      const qitem = s.queue[s.index];
      const supplemental = s.questionSupplemental;
      s.busy = true; s.error = ''; render();
      const pending = s.pendingAttempt || { id: qitem.id ?? qitem, mode: activeMode(), correct, grade, typed: s.typed, eventId: s.eventId, questionToken: s.questionToken, scheduler: DayScheduler.VERSION, supplemental, explicitForget, at: new Date().toISOString() };
      s.pendingAttempt = pending;
      await host.record(pending);
      GroupSession.record(s.group, pending);
      s.pendingAttempt = null; s.typed = pending.typed;
      s.busy = false; s.feedback = { correct: pending.correct, supplemental: pending.supplemental };
      if (autoNext) nextQuestion(); else render();
    }
    function toggleSpellingHint() {
      if (disposed || s.busy || s.feedback || s.module !== 'vocabulary' || s.screen !== 'review' || activeMode() !== 'spelling' || !activeEntry()) return;
      const input = root.querySelector('.ww-answer-form input');
      const selection = input && doc.activeElement === input ? { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection } : null;
      s.hintShown = !s.hintShown; render();
      if (selection) doc.defaultView.setTimeout(() => {
        if (disposed) return;
        const next = root.querySelector('.ww-answer-form input');
        if (next?.isConnected) { next.focus({ preventScroll: true }); next.setSelectionRange(selection.start, selection.end, selection.direction); }
      }, 0);
    }
    function daySchedulingInfo(progress) {
      if (!progress) return { text: '下次复习：本方向尚未开始', title: '' };
      const day = DayScheduler.learningDay(new Date(progress.dueAt));
      return { text: '下次复习：学习日 ' + day + (DayScheduler.isDue(progress, new Date()) ? '（已到期）' : ''), title: '按学习日排期，每日凌晨4点换日' };
    }
    // Update counts at 04:00 without rebuilding a live question or destroying drafts.
    function refreshLearningDay() {
      if (disposed || s.module !== 'vocabulary') return;
      const summary = GroupSession.todayStats(host.getState());
      const label = root.querySelector('.ww-learning-day');
      if (label) label.textContent = '学习日 ' + summary.day + ' · 每日04:00换日（本地时间）';
      const state = host.getState();
      const counts = [summary.words, summary.attempts, summary.reviewed,
        state.entries.filter(e => e.progress.recognition && DayScheduler.isDue(e.progress.recognition, new Date())).length,
        state.entries.filter(e => e.progress.spelling && DayScheduler.isDue(e.progress.spelling, new Date())).length];
      root.querySelectorAll('.ww-stats > div > strong').forEach((node, index) => { if (index < counts.length) node.textContent = String(counts[index]); });
      updateNextReview();
    }
    function armDayBoundary() {
      if (disposed) return;
      doc.defaultView.clearTimeout(dayTimer);
      const now = new Date(), next = new Date(now); next.setHours(4, 0, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      dayTimer = doc.defaultView.setTimeout(() => { refreshLearningDay(); armDayBoundary(); }, next.getTime() - now.getTime() + 1);
    }
    doc.defaultView.addEventListener('focus', refreshLearningDay);
    armDayBoundary();
    function updateNextReview() {
      const node = root.querySelector('.ww-next-review'), entry = activeEntry();
      if (!node) return;
      const info = entry ? daySchedulingInfo(entry.progress[activeMode()]) : { text: '下次复习：当前词条已更新，请核对', title: '' };
      node.textContent = info.text; node.title = info.title;
    }
    function onKey(event) {
      if (!disposed && s.module === 'vocabulary' && s.screen === 'review' && activeMode() === 'spelling' && activeEntry()
        && !s.busy && !s.feedback && !event.defaultPrevented && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && !event.repeat && !event.isComposing && !composing && event.keyCode !== 229 && Date.now() >= ignoreEnterUntil
        && (event.code === 'KeyH' || String(event.key).toLowerCase() === 'h')) {
        event.preventDefault(); event.stopPropagation(); toggleSpellingHint(); return;
      }
      if (s.module !== 'vocabulary' || event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 || Date.now() < ignoreEnterUntil || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || s.screen !== 'review') return;
      if ((event.repeat || s.busy) && ['Enter', ' ', '1', '2', '3', '4', 'r', 'R'].includes(event.key) && !event.target.closest?.('input, textarea, select, [contenteditable="true"]')) { event.preventDefault(); event.stopPropagation(); return; }
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const entry = activeEntry(), mode = activeMode();
      let action;
      const letter = String(event.key).toLowerCase();
      if (entry && !s.busy && !event.repeat && (letter === 'p' || letter === 's') && (s.feedback || mode === 'recognition')) {
        action = letter === 'p'
          ? async () => { try { await host.say('word', entry.word, 'uk'); } catch (error) { s.error = error.message || String(error); render(); } }
          : async () => { await host.toggleStar(entry.id); render(); };
      }
      if (s.feedback) {
        if (event.key === 'Enter' || event.key === ' ') action = nextQuestion;
        if (event.key.toLowerCase() === 'r' && !s.feedback.correct) action = retryQuestion;
      } else if (entry && mode === 'recognition') {
        if ((event.key === ' ' || event.key === 'Enter') && !s.revealed) action = () => { s.revealed = true; render(); };
        const grade = Number(event.key);
        if ([1, 2, 3, 4].includes(grade) && (s.revealed || grade === 1)) action = () => saveAttempt(grade !== 1, grade);
      }
      if (action) { event.preventDefault(); event.stopPropagation(); void run(action)(event); }
    }
    root.addEventListener('keydown', onKey, true);
    const cardContext = () => ({
      host: {
        say: (kind, text, accent) => host.say(kind, text, accent),
        enrichWord: word => host.enrichWord(word),
        saveExtras: (id, extras) => host.saveExtras(id, extras),
        toggleStar: id => host.toggleStar(id),
        saveExtrasMany: rows => host.saveExtrasMany(rows),
        openSource: source => host.openSource(source),
        assistantAsk: host.assistantAsk,
        canAssist: () => Boolean(host.assistantAsk)
      },
      s: { setError: message => { s.error = message || ''; s.busy = false; render(); } },
      rerender: () => render(),
      startFor: id => { if (id) start(s.direction || 'combined', id); else { s.screen = 'library'; s.error = ''; render(); } },
      batch: () => batchState,
      batchEnrich: (onProgress) => runBatchEnrich(onProgress),
      stopBatch: () => { batchState.stop = true; },
      openAssistant: (stats, leeches) => openAssistant('today', stats, leeches)
    });
    // 批量补全：显式点击才开始；逐个查询、每 20 个合并成一次写入；查不到的跳过并计数，可随时停止。
    const batchState = { running: false, stop: false, done: 0, failed: 0, total: 0, skipped: new Set(), message: '' };
    async function runBatchEnrich(onProgress) {
      if (batchState.running || !host.enrichWord || !host.saveExtrasMany) return;
      const todo = host.getState().entries.filter(entry => !entry.extrasAt && !batchState.skipped.has(entry.id)).map(entry => ({ id: entry.id, word: entry.word }));
      Object.assign(batchState, { running: true, stop: false, done: 0, failed: 0, total: todo.length, message: '' });
      const wait = ms => new Promise(resolve => doc.defaultView.setTimeout(resolve, ms));
      let pending = [];
      const flush = async () => {
        if (!pending.length) return;
        const rows = pending; pending = [];
        await host.saveExtrasMany(rows);
      };
      try {
        for (const item of todo) {
          if (batchState.stop || disposed) break;
          try { pending.push({ id: item.id, extras: await host.enrichWord(item.word) }); batchState.done++; }
          catch (error) {
            batchState.failed++; batchState.skipped.add(item.id);
            // 被限流时立刻停下，不连续撞接口。
            if (/限制访问|过快/.test(error.message || '')) { batchState.message = error.message; break; }
          }
          if (pending.length >= 20) await flush();
          onProgress?.(batchState);
          await wait(800);
        }
        await flush();
      } catch (error) { batchState.message = error.message || String(error); }
      batchState.running = false;
      if (!disposed) render();
    }
    const nativeAssistant = { loaded: false, loading: false, available: false, model: '', message: '', opened: false };
    async function refreshNativeAssistant() {
      if (nativeAssistant.loading) return;
      nativeAssistant.loading = true;
      try {
        const info = host.nativeAssistantInfo ? await host.nativeAssistantInfo() : { available: false, message: '当前视图没有连接 Claudian 入口' };
        nativeAssistant.available = info.available === true;
        nativeAssistant.model = String(info.model || '');
        nativeAssistant.message = String(info.message || '');
      } catch (_) { nativeAssistant.available = false; nativeAssistant.message = '无法核对 Claudian 入口，请确认插件已启用'; }
      nativeAssistant.loaded = true; nativeAssistant.loading = false;
      if (!disposed) render();
    }
    function openAssistant(kind, stats, leeches) {
      s.module = 'vocabulary'; s.screen = 'assistant'; s.assistantOpen = true; s.error = '';
      if (kind === 'today') {
        if (!s.assistantDraft.trim()) s.assistantDraft = '请根据以下数量帮我复盘今天的英语学习；没有具体词表时不要编造单词或掌握情况。';
        s.assistantQuote = stats ? '当前学习数量：到期认词 ' + stats.due.recognition + '；到期默写 ' + stats.due.spelling + '；今日作答 ' + stats.todayAttempts + ' 次，涉及 ' + stats.todayWords + ' 个词；词条 ' + stats.entries + '；顽固词 ' + (leeches ? leeches.total : 0) + '。' : '';
      }
      render(); void refreshNativeAssistant();
    }
    let deleteRequest = null, deletedWord = null;
    function resumeWordDeleteRetry() {
      if (deleteRequest?.attempted && host.wordDeleteInfo?.(['word-delete', deleteRequest.id, deleteRequest.token]).retry) {
        s.screen = 'word-delete'; s.error = '请先重试确认上次删除结果，再进行其他操作'; render(); return true;
      }
      if (deletedWord?.attempted && host.wordDeleteInfo?.(['word-restore', deletedWord.receipt]).retry) {
        s.screen = 'library'; s.error = '请先重试确认撤销删除结果，再进行其他操作'; render(); return true;
      }
      return false;
    }
    function requestWordDelete(entry, from) {
      if (s.busy) return;
      if (resumeWordDeleteRetry()) return;
      if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再删除词条');
      if (s.wordDraft && (s.wordDraft.id !== entry.id || from !== 'word-edit')) throw new Error('请先保存或取消当前词条编辑，再删除词条');
      const snapshot = WordDelete.preview(host.getState(), entry.id);
      deleteRequest = { ...snapshot, from }; s.screen = 'word-delete'; s.error = ''; render();
    }
    function renderWordDelete() {
      const request = deleteRequest;
      if (!request) { s.screen = 'library'; render(); return; }
      const panel = el('section', null, 'ww-compose ww-word-delete', root);
      panel.setAttribute('aria-label', '确认删除词条');
      const title = el('h2', '删除整个词条？', '', panel); title.tabIndex = -1;
      el('p', request.word, 'ww-delete-word', panel);
      el('p', '将移除该词的全部 ' + request.senses + ' 个义项、已存词典内容与认词/默写排期，不再出现在词条本和复习队列中。', 'ww-note', panel);
      el('p', '已有 ' + request.attempts + ' 次历史作答保留；不会删除原笔记、原文或外部词库，也不会修改其他词条。', 'ww-note', panel);
      if (s.wordDraft?.id === request.id) el('p', '本页未保存的编辑会在删除成功后丢弃；取消删除会保留草稿。', 'ww-note', panel);
      el('p', '删除成功后可在本窗口即时撤销；其他保存或重载后，此快捷撤销可能失效。删除前内容保留在变更记录中，但目前没有长期回收站界面。', 'ww-note', panel);
      const info = host.wordDeleteInfo ? host.wordDeleteInfo(request.attempted ? ['word-delete', request.id, request.token] : undefined) : { available: false, message: '当前版本未连接安全删除接口' };
      el('p', info.message, 'ww-delete-info ww-note', panel);
      const actions = el('div', null, 'ww-actions ww-delete-actions', panel);
      const cancel = button(actions, '取消，保留词条', () => { s.screen = request.from; deleteRequest = null; s.error = ''; render(); }, 'ww-primary');
      cancel.disabled = s.busy || Boolean(info.retry);
      const confirm = button(actions, info.retry ? '重试确认删除' : '确认删除整个词条', async () => {
        if (s.busy) return;
        if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再删除词条');
        request.attempted = true; s.busy = true; s.error = ''; render();
        const receipt = await host.deleteWord(request.id, request.token);
        deletedWord = { word: request.word, receipt }; deleteRequest = null;
        if (s.wordDraft?.id === request.id) s.wordDraft = null;
        s.busy = false; s.screen = 'library'; s.query = ''; render();
      }, 'ww-danger ww-delete-confirm');
      confirm.disabled = s.busy || !info.available;
      if (!s.busy) focus(title);
    }
    function renderWordUndo() {
      if (!deletedWord) return;
      const item = deletedWord;
      const panel = el('section', null, 'ww-delete-undo ww-banner', root);
      panel.setAttribute('role', 'status');
      el('p', '已删除词条：' + item.word + '。历史作答仍保留。', '', panel);
      const actions = el('div', null, 'ww-actions', panel);
      const info = host.wordDeleteInfo?.(item.attempted ? ['word-restore', item.receipt] : undefined);
      if (info?.retry) el('p', info.message, 'ww-note', panel);
      const undo = button(actions, info?.retry ? '重试撤销删除' : '撤销删除', async () => {
        if (s.busy) return;
        if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再撤销删除');
        item.attempted = true; s.busy = true; s.error = ''; render();
        await host.restoreWord(item.receipt);
        deletedWord = null; s.busy = false; s.screen = 'library'; s.query = item.word; render();
      }, 'ww-ghost ww-delete-undo-button');
      undo.disabled = s.busy || !info?.available;
      const dismiss = button(actions, '收起提示', () => { deletedWord = null; render(); }, 'ww-ghost');
      dismiss.disabled = s.busy || Boolean(info?.retry);
      el('p', '即时撤销只在当前窗口保留；已有后续保存时会安全拒绝，不覆盖新数据。重载后如需恢复，请先核对删除记录，勿手改日志。', 'ww-note', panel);
    }
    function render() {
      if (disposed) return;
      root.classList.toggle('ww-compose-focus', s.module === 'vocabulary' && s.screen === 'compose');
      if (s.module !== 'vocabulary' || s.screen !== 'compose') clearOnline();
      cardsBoard?.destroy?.(); cardsBoard = null;
      if (learningVisualSection) { learningVisualSection.destroy?.(); learningVisualSection = null; }
      root.replaceChildren(); root.classList.add('word-workbench');
      root.classList.toggle('ww-vocabulary', s.module === 'vocabulary');
      root.dataset.wwScreen = s.module === 'vocabulary' ? s.screen : s.module;
      root.classList.toggle('ww-secondary', s.module !== 'vocabulary');
      root.classList.toggle('ww-materials', ['translation', 'writing'].includes(s.module));
      root.classList.toggle('ww-practice', s.module === 'practice');
      root.dataset.wwModule = s.module;
      root.dataset.wwSubscreen = materialStates[s.module]?.screen || (s.module === 'practice' ? 'practice' : s.screen);
      SyncUI.mount(root, host);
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
      button(nav, '卡片复习', () => { s.assistantOpen = false; start(s.direction || 'combined', null, 'mixed'); }, s.screen === 'review' ? 'ww-chip-on' : '');
      button(nav, '今日全部到期', () => start('combined', null, 'due-all'), s.scope === 'due-all' && s.screen === 'review' ? 'ww-chip-on' : '');
      button(nav, 'AI 对话', () => openAssistant('chat'), onScreen('assistant'));
      button(nav, '智能看板', () => { s.screen = 'visuals'; s.error = ''; render(); }, onScreen('visuals'));
      button(nav, '词条本', () => { s.screen = 'library'; s.error = ''; render(); }, onScreen('library'));
      button(nav, '录词', () => { s.screen = 'compose'; s.editId = null; s.error = ''; render(); }, onScreen('compose'));
      if (deleteRequest) button(nav, '继续确认删除', () => { s.screen = 'word-delete'; s.error = ''; render(); }, onScreen('word-delete'));
      if (s.wordDraft) button(nav, '继续编辑词条', () => { s.screen = 'word-edit'; s.error = ''; render(); }, onScreen('word-edit'));
      const summary = GroupSession.todayStats(host.getState());
      if (s.screen !== 'review') el('p', '学习日 ' + summary.day + ' · 每日04:00换日（本地时间）', 'ww-learning-day ww-note', root);
      const stats = el('div', null, 'ww-stats', root);
      for (const [label, value] of [['词条', summary.words], ['今日作答', summary.attempts], ['今日复习词', summary.reviewed], ['到期认词', host.getState().entries.filter(e => e.progress.recognition && DayScheduler.isDue(e.progress.recognition, new Date())).length], ['到期默写', host.getState().entries.filter(e => e.progress.spelling && DayScheduler.isDue(e.progress.spelling, new Date())).length]]) {
        const item = el('div', null, '', stats); el('strong', value, '', item); el('span', label, '', item);
      }
      if (host.preview) el('p', '预览模式：改动不写回真实数据。', 'ww-banner', root);
      if (s.error) { const error = el('p', s.error, 'ww-error', root); error.setAttribute('role', 'alert'); }
      if (s.screen !== 'review' && s.screen !== 'word-delete') renderWordUndo();
      if (s.screen === 'word-delete') renderWordDelete();
      else if (s.screen === 'assistant') renderAssistant(root);
      else if (s.screen === 'visuals') {
        // 热图沿用原模块；原“词—来源”图由新的词汇知识图谱取代，只保留热图并挪进看板。
        learningVisualSection = LearningVisualsUI.render(root, host.getState());
        const visualSections = [...learningVisualSection.querySelectorAll(':scope > .ww-visuals-section')];
        visualSections.slice(1).forEach(node => node.remove());
        const heat = learningVisualSection;
        heat.remove();
        cardsBoard = CardsUI.renderBoard(root, host.getState(), cardContext(), { leechThreshold: 3, heat });
      }
      else if (s.screen === 'review') renderReview();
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
      const hero = el('section', null, 'ww-practice-hero', root);
      const heading = el('div', null, 'ww-practice-heading', hero);
      el('p', '从手写，到自己的表达', 'ww-eyebrow', heading);
      el('h2', '把手写练习接着改好', '', heading);
      el('p', '导入照片，批改后核对原稿，再把值得留下的表达带去打磨。', 'ww-section-subtitle', heading);
      const settings = el('div', null, 'ww-practice-settings', hero);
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
      const actions = el('div', null, 'ww-actions ww-practice-primary-actions', hero);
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
      const maintenance = el('details', null, 'ww-practice-secondary', hero);
      el('summary', '收件箱维护', '', maintenance);
      el('p', '仅清理已批改照片；执行时会再次确认。照片一旦永久删除，无法恢复。', 'ww-note', maintenance);
      const maintenanceActions = el('div', null, 'ww-actions', maintenance);
      if (host.cleanPracticeImages) {
        const clean = button(maintenanceActions, '清理已批改照片', async () => {
          if (s.busy) return;
          if (!doc.defaultView.confirm('永久删除已批改过的照片？未批改的图片会保留，删除后无法恢复。')) return;
          s.busy = true; s.error = '';
          try {
            const result = await host.cleanPracticeImages();
            s.practiceNotice = result.deleted ? '已删除 ' + result.deleted + ' 张已批改照片' : '没有可清理的已批改照片';
          } finally { await refreshPractice(); }
        });
        clean.disabled = s.busy || !canGrade || !inbox.files.length;
      }
      if (canGrade) el('p', '翻译、写作的照片混着放也行。', 'ww-muted ww-note', hero);
      if (canGrade) {
        const modelRow = el('label', null, 'ww-field', settings);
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
      const grid = el('div', null, 'ww-practice-grid', root);
      const panel = el('section', null, 'ww-compose ww-practice-inbox', grid);
      el('h3', '收件箱', '', panel);
      el('p', inbox.root, 'ww-path', panel);
      if (!inbox.files.length) el('p', '收件箱是空的', 'ww-empty', panel);
      else {
        const list = el('div', null, 'ww-list', panel);
        for (const file of inbox.files.slice(0, 40)) el('p', '· ' + file, 'ww-material-text', list);
        if (inbox.files.length > 40) el('p', '还有 ' + (inbox.files.length - 40) + ' 张', 'ww-note', list);
      }
      const recent = el('section', null, 'ww-compose ww-practice-recent', grid);
      el('h3', '最近的批改笔记', '', recent);
      if (!notes.length) el('p', '还没有批改笔记', 'ww-empty', recent);
      else {
        const list = el('div', null, 'ww-list', recent);
        for (const note of notes) {
          const row = el('div', null, 'ww-actions ww-practice-note', list);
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
      const heading = el('section', null, 'ww-section-heading', root);
      el('h2', module === 'translation' ? '翻译表达' : '写作表达', '', heading);
      el('p', module === 'translation' ? '积累译法，结合中文语境选择自己的表达。' : '从词句到段落，留下自己准备使用的表达。', 'ww-section-description', heading);
      const bar = el('div', null, 'ww-module-bar', root);
      const subhead = el('div', null, 'ww-subnav', bar);
      const nav = el('nav', null, 'ww-actions', subhead); nav.setAttribute('aria-label', name + '功能');
      button(nav, '素材库', () => { m.refinementConsent = false; m.screen = 'library'; s.error = ''; render(); }, m.screen === 'library' ? 'ww-chip-on' : '');
      button(nav, m.draft ? '继续编辑草稿' : '新增' + name + '素材', () => {
        if (!m.draft) m.draft = { kind: module === 'writing' ? 'sentence' : 'phrase', origin: '待确认', selection: 'candidate', basic: '', usage: '', chinese: '', english: '', topic: '', example: '', note: '', source: '' };
        m.refinementConsent = false; m.screen = 'compose'; s.error = ''; render();
      }, m.screen === 'compose' ? 'ww-primary' : '');
      button(nav, '表达打磨', () => { m.refinementConsent = false; m.screen = 'refinement'; s.error = ''; render(); }, m.screen === 'refinement' ? 'ww-chip-on' : '');
      button(nav, '管理话题', () => { m.refinementConsent = false; if (m.screen !== 'topics') m.topicReturn = m.screen; m.screen = 'topics'; s.error = ''; render(); }, m.screen === 'topics' ? 'ww-chip-on ww-nav-secondary' : 'ww-nav-secondary');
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
      const toolbar = el('section', null, 'ww-material-toolbar', root);
      const actions = el('div', null, 'ww-actions ww-main-actions ww-material-library-actions', toolbar);
      const start = button(actions, '开始复习表达', () => startMaterialRecall(m,
        Core.filterMaterials(host.getState(), module, m.query, m.topic).map(item => item.id)), 'ww-primary');
      start.setAttribute('aria-label', '开始复习表达');
      const recite = button(actions, '背 / 默', () => startMaterialRecall(m,
        Core.filterMaterials(host.getState(), module, m.query, m.topic).filter(item => ['sentence', 'paragraph', 'essay'].includes(item.kind)).map(item => item.id), 'recitation'));
      const filters = el('div', null, 'ww-material-filters', toolbar);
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
          const meta = el('p', null, 'ww-card-meta ww-material-meta', row);
          el('span', Core.MATERIAL_KINDS[item.kind], 'ww-badge ww-badge-accent', meta);
          el('span', item.topic || '未分类', 'ww-badge', meta);
          el('span', item.selection === 'selected' ? '我选用' : '候选', item.selection === 'selected' ? 'ww-badge ww-badge-accent' : 'ww-badge', meta);
          el('span', item.origin, 'ww-muted', meta);
          el('p', '中文提示', 'ww-material-label', row);
          el('h3', item.chinese, 'ww-material-text ww-material-chinese', row);
          el('p', '英文表达', 'ww-material-label', row);
          el('p', item.english, 'ww-material-text ww-material-english', row);
          if (m.rewriteNotice && m.rewriteNotice.id === item.id) el('p', m.rewriteNotice.text, 'ww-saved', row);
          button(row, m.rewriteDraft?.id === item.id ? '继续就地打磨' : '就地打磨', () => {
            if (m.rewriteDraft && m.rewriteDraft.id !== item.id) throw new Error('先完成或取消当前素材的替换，输入不会被覆盖');
            if (!m.rewriteDraft) m.rewriteDraft = { id: item.id, version: item.version, before: item.english, start: -1, end: -1,
              expected: '', replacement: '', reason: '', usage: '', goal: '保留原意，让表达更准确、简练', origin: '个人整理' };
            m.rewriteConsent = false; m.rewriteFeedback = null; s.error = ''; render();
          }, 'ww-ghost ww-inline-rewrite-action');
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
          const actions = el('div', null, 'ww-actions ww-material-card-actions', row);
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
      const draft = m.rewriteDraft, panel = el('section', null, 'ww-inline-rewrite ww-material-workspace', parent);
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
      const panel = el('section', null, 'ww-compose ww-refinement ww-material-workspace', root);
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
      const basics = el('section', null, 'ww-material-basics', form);
      selectField(basics, '类型', draft.kind, Object.entries(Core.MATERIAL_KINDS), value => { draft.kind = value; render(); });
      if (draft.kind === 'essay') el('p', '范文：中文提示可填标题或主题，英文表达填完整正文；按自己的段落保留换行。保存后可整篇或按换行背默，也可手动摘出词句。', 'ww-note', form);
      const editor = el('div', null, 'ww-editor-grid', basics);
      field(editor, '中文提示', draft.chinese, value => { draft.chinese = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.chinese });
      field(editor, '英文表达', draft.english, value => { draft.english = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.english, placeholder: '词、词组、长句、段落或范文正文均可；保留自己的换行' });
      selectField(basics, '我的选择（不是掌握程度）', draft.selection || 'candidate', [['candidate', '候选：先收藏'], ['selected', '我选用：准备尝试']], value => { draft.selection = value; });
      const optional = el('details', null, 'ww-material-optional', form);
      el('summary', '补充语境（可选）', '', optional);
      field(optional, '原说法（可选）', draft.basic || '', value => { draft.basic = value; }, { multiline: true, maxLength: 3000, placeholder: '课堂上被替换的简单说法' });
      field(optional, '使用限制 / 场景（可选）', draft.usage || '', value => { draft.usage = value; }, { multiline: true, maxLength: 3000, placeholder: '适合什么语境，不能怎样套用' });
      selectField(optional, '话题', Core.clean(draft.topic), [['', '未分类'], ...Core.topicOptions(host.getState()).map(name => [name, topicLabel(name)])], value => { draft.topic = value; });
      button(optional, '管理话题选项', () => { m.topicReturn = 'compose'; m.screen = 'topics'; s.error = ''; render(); });
      field(optional, '例句', draft.example, value => { draft.example = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.example });
      field(optional, '提醒', draft.note, value => { draft.note = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.note });
      const source = el('section', null, 'ww-material-sourcegroup', form);
      selectField(source, '来源类型', draft.origin, Core.MATERIAL_ORIGINS.map(value => [value, value]), value => { draft.origin = value; });
      field(source, '来源', draft.source, value => { draft.source = value; }, { multiline: true, maxLength: Core.MATERIAL_LIMITS.source, placeholder: '文件链接、页码或章节' });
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
      const panel = el('section', null, 'ww-compose ww-topics ww-material-workspace', root), options = Core.topicOptions(host.getState());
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
      const panel = el('section', null, 'ww-review ww-material-recall ww-material-workspace', root);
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
      const hero = el('section', null, 'ww-learning-hero', root);
      hero.setAttribute('aria-label', '今日背词');
      const heading = el('div', null, 'ww-hero-heading', hero);
      el('p', '每天一点，慢慢积累', 'ww-eyebrow', heading);
      el('h2', '今天，记住几个词', '', heading);
      el('p', '新词和复习穿插着来，一小组就好。', 'ww-hero-subtitle', heading);
      const date = root.querySelector('.ww-learning-day');
      const stats = root.querySelector('.ww-stats');
      if (date) { root.insertBefore(hero, date); heading.appendChild(date); }
      else if (stats) root.insertBefore(hero, stats);
      const actions = el('div', null, 'ww-session-settings', hero);
      const direction = selectField(actions, '学习方向', s.direction || 'combined', [['combined', '认词＋默写'], ['recognition', '英文认词'], ['spelling', '中文默写']], value => { s.direction = value; });
      direction.setAttribute('aria-label', '学习方向');
      const size = selectField(actions, '每组词数', String(s.groupSize || 5), [['5', '5个词'], ['10', '10个词']], value => { s.groupSize = Number(value); });
      size.setAttribute('aria-label', '每组词数');
      button(hero, '复习今日全部到期', () => start('combined', null, 'due-all'), 'ww-primary ww-hero-start ww-due-all-start');
      el('p', '连续复习启动时已到期的认词＋默写，不含新方向、不提前未来排期；可随时退出，已保存作答保留。', 'ww-note ww-due-all-note', hero);
      button(hero, '开始今日背词', () => start(s.direction || 'combined', null, 'mixed'), 'ww-hero-start');
      const secondary = el('details', null, 'ww-session-secondary', hero);
      el('summary', '其他练习', '', secondary);
      const more = el('div', null, 'ww-actions', secondary);
      button(more, '只学新词', () => start(s.direction || 'combined', null, 'new'));
      button(more, '只复习到期词', () => start(s.direction || 'combined', null, 'due'));
      const mistakes = Core.mistakeQueue(host.getState());
      const retry = button(more, '重刷错词（' + mistakes.length + '）', () => start('mistakes'));
      retry.disabled = s.busy || !mistakes.length;
      const sync = el('details', null, 'ww-sync-info', root);
      el('summary', '同步 · 版本 ' + host.getState().revision, '', sync);
      el('p', '同步状态见上方。日志启用后，新进度在学习数据记录中；旧 data.json 只保留启用前的进度。', '', sync);
      el('p', '先确认 Sync 收发完成再换设备；日志按唯一编号合并，真实修改冲突会保留双方并提示。这里不代表云端已同步。', '', sync);
      const toolbar = el('div', null, 'ww-library-toolbar', root);
      const search = field(toolbar, '搜索', s.query, value => { s.query = value; s.listLimit = 40; populate(); }, { placeholder: '词条或中文', maxLength: 500 });
      CardsUI.filterBar(root, host.getState(), s, cardContext());
      search.setAttribute('aria-label', '搜索词条或中文');
      const list = el('div', null, 'ww-list', root);
      const populate = () => {
        list.replaceChildren();
        const query = Core.keyOf(s.query), entries = Insights.filterEntries(host.getState(), { query, status: s.libStatus, pos: s.libPos });
        if (!entries.length) {
          el('p', host.getState().entries.length ? '没有匹配词条' : '还没有词条', 'ww-empty', list);
          return;
        }
        const shown = entries.slice(0, Math.max(40, s.listLimit));
        el('p', (query ? '匹配 ' : '共 ') + entries.length + ' 条 · 显示 ' + shown.length, 'ww-list-count', list);
        for (const entry of shown) {
          const row = el('article', null, 'ww-word-row', list), content = el('div', null, 'ww-word-content', row);
          const headRow = el('div', null, 'ww-word-head', content);
          CardsUI.starButton(headRow, entry, cardContext());
          el('h3', entry.word, '', headRow);
          CardsUI.speakerButton(headRow, entry, cardContext());
          showPhonetic(entry, content);
          CardsUI.tagRow(content, entry, el);
          CardsUI.rowDetails(content, entry, cardContext());
          el('p', entry.senses.map(sense => (sense.pos ? sense.pos + ' ' : '') + sense.meaning).join('；'), 'ww-senses', content);
          const counterText = rows => rows.length === 1 ? rows[0].count : rows.length ? '多记录待核对' : '未知';
          if (entry.encounters.length > 1 || entry.stuck.length > 1 || entry.sources.length !== 1)
            el('small', '原遇见 ' + counterText(entry.encounters) + ' · 原卡住 ' + counterText(entry.stuck) + ' · 原始来源 ' + entry.sources.length, '', content);
          const controls = el('div', null, 'ww-actions ww-row-actions', row);
          button(controls, '默写', () => start('spelling', entry.id), 'ww-ghost').setAttribute('aria-label', '默写 ' + entry.word);
          CardsUI.enrichButton(controls, entry, cardContext());
          button(controls, '编辑词条', () => {
            if (s.wordDraft && s.wordDraft.id !== entry.id) throw new Error('请先保存或取消当前词条编辑，再编辑其他词条');
            if (!s.wordDraft) s.wordDraft = { id: entry.id, word: entry.word, phonetic: entry.phonetic,
              senses: Core.clone(entry.senses), editToken: Core.wordEditToken(entry) };
            s.screen = 'word-edit'; s.error = ''; render();
          }, 'ww-ghost').setAttribute('aria-label', '编辑词条 ' + entry.word);
          button(controls, '删除词条', () => requestWordDelete(entry, 'library'), 'ww-ghost ww-word-delete-open').setAttribute('aria-label', '删除词条 ' + entry.word);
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
    function renderAssistant(parent) {
      const panel = el('section', null, 'ww-assistant ww-native-assistant', parent);
      panel.setAttribute('aria-label', 'AI 对话');
      const head = el('div', null, 'ww-assistant-head', panel);
      el('h2', 'AI 对话', '', head);
      button(head, '返回看板', () => { s.assistantOpen = false; s.screen = 'visuals'; render(); }, 'ww-ghost');
      el('p', '使用真正的 Claudian 会话', 'ww-native-assistant-title', panel);
      el('p', '通道、模型选择和历史对话都在 Claudian 原生面板中管理；这里不再使用独立 Claude CLI。', 'ww-note', panel);
      el('p', nativeAssistant.loading ? '正在核对本地入口…' : nativeAssistant.model ? '当前模型标识：' + nativeAssistant.model : '模型与通道：打开后在 Claudian 中选择。', 'ww-native-model ww-note', panel);
      if (nativeAssistant.message) el('p', nativeAssistant.message, 'ww-native-message ww-note', panel);
      const controls = el('div', null, 'ww-actions ww-native-actions', panel);
      const open = button(controls, '打开 Claudian 对话', async () => {
        try {
          if (!host.openNativeAssistant) throw Error('当前视图没有可用的 Claudian 入口');
          await host.openNativeAssistant(); nativeAssistant.opened = true; s.error = '';
        } catch (error) { nativeAssistant.opened = false; s.error = error.message || '未能打开 Claudian'; }
        render();
      }, 'ww-primary ww-native-open');
      open.disabled = !nativeAssistant.loaded || !nativeAssistant.available;
      button(controls, '重新检测', () => refreshNativeAssistant(), 'ww-ghost');
      if (nativeAssistant.opened) el('p', '已请求打开 Claudian。请到其对话框选择模型、查看历史并发送消息；没有自动发送本页草稿。', 'ww-native-opened ww-note', panel);
      const draft = el('label', null, 'ww-field', panel);
      el('span', '提问草稿（不会自动发送）', 'ww-label', draft);
      const area = el('textarea', null, 'ww-native-draft', draft);
      area.value = s.assistantDraft || ''; area.rows = 4; area.maxLength = 4000;
      area.setAttribute('aria-label', '提问草稿');
      area.placeholder = '可在这里准备问题，复制后自行粘贴到 Claudian；也可直接去原生对话提问。';
      area.addEventListener('input', () => { s.assistantDraft = area.value; copy.disabled = !area.value.trim() && !s.assistantQuote; });
      if (s.assistantQuote) el('p', s.assistantQuote, 'ww-assistant-quote', panel);
      const copy = button(panel, '复制提问', async () => {
        const value = [s.assistantDraft.trim(), s.assistantQuote || ''].filter(Boolean).join('\n\n');
        if (!value) return;
        const clipboard = doc.defaultView.navigator.clipboard;
        if (!clipboard || !clipboard.writeText) { s.error = '当前环境无法自动复制，请手动选择草稿复制。'; render(); return; }
        try { await clipboard.writeText(value); s.error = ''; nativeAssistant.message = '已复制；请自行粘贴并发送，没有修改 Claudian 现有草稿。'; }
        catch (_) { s.error = '复制失败，请手动选择草稿复制。'; }
        render();
      }, 'ww-ghost ww-native-copy');
      copy.disabled = !s.assistantDraft.trim() && !s.assistantQuote;
      el('p', '真正的消息、模型菜单和会话历史请在 Claudian 中查看。本页只请求打开或聚焦面板，不主动替换会话、不覆盖已有输入，也不自动发送学习记录。', 'ww-note ww-native-privacy', panel);
      el('p', '草稿只在当前插件窗口内保留，重载后不保存。', 'ww-note', panel);
      return panel;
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
        const remove = button(row, '移除此义项', () => { draft.senses.splice(index, 1); render(); }, 'ww-ghost');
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
        GroupSession.remap(s.group, draft.id, newId);
        s.busy = false; s.query = Core.clean(draft.word); s.wordDraft = null; s.screen = 'library'; render();
      }, 'ww-primary');
      button(actions, '取消', () => { s.wordDraft = null; s.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
      el('p', '移除义项只修改编辑草稿，点击保存才生效；至少保留一个义项。要移除整词，请用下面的删除词条。', 'ww-note', panel);
      const actual = host.getState().entries.find(entry => entry.id === draft.id);
      if (actual) button(panel, '删除整个词条', () => requestWordDelete(actual, 'word-edit'), 'ww-ghost ww-word-delete-open');
      about(panel, ['来源、首次收录日期与复习排期保留，改前内容另存。', '改英文不会自动接受旧拼写；与已有词条重名时拒绝覆盖，历史作答原文不变。']);
    }
    function renderGroupSummary(panel, summary, complete) {
      const box = el('section', null, 'ww-group-summary', panel);
      box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
      for (const [key, value] of Object.entries({
        'completed-words': summary.completedWords, 'new-words': summary.newWords, 'review-words': summary.reviewWords,
        'spelling-correct': summary.spellingCorrect, 'spelling-total': summary.spellingTotal,
        'recognition-1': summary.recognition[1], 'recognition-2': summary.recognition[2],
        'recognition-3': summary.recognition[3], 'recognition-4': summary.recognition[4],
        supplements: summary.supplements, corrections: summary.corrections
      })) box.setAttribute('data-' + key, String(value));
      el('p', complete ? (s.scope === 'due-all' ? '本轮启动时的到期方向，已逐题保存。' : '这一小组，认真走完了。') : '已保存的作答都留下了，准备好再继续。', 'ww-group-lead', box);
      const total = el('p', null, 'ww-completion-total', box);
      el('strong', summary.completedWords, '', total);
      el('span', '个词' + (complete ? (s.scope === 'due-all' ? '，完成本轮到期方向' : '，完成这一组') : '，已完成'), '', total);
      el('p', '新学 ' + summary.newWords + ' · 复习 ' + summary.reviewWords, 'ww-completion-split', box);
      if (!complete) el('p', '本组原有 ' + summary.plannedWords + ' 个词；只统计已确认保存的作答。', 'ww-note', box);
      const grid = el('div', null, 'ww-recap-grid', box), r = summary.recognition;
      const recognition = el('article', null, 'ww-recap-card', grid);
      el('h3', '英文认词', '', recognition);
      const count = r[1] + r[2] + r[3] + r[4];
      el('strong', count ? (r[3] + r[4]) + ' / ' + count : '—', 'ww-recap-value', recognition);
      el('span', count ? '首次认词：记得或熟练' : '本组未练认词', 'ww-recap-label', recognition);
      if (count) {
        const breakdown = el('div', null, 'ww-recognition-breakdown', recognition);
        for (const [grade, label] of [[1, '忘记'], [2, '模糊'], [3, '记得'], [4, '熟练']]) el('span', label + ' ' + r[grade], '', breakdown);
      }
      const spelling = el('article', null, 'ww-recap-card', grid);
      el('h3', '中文默写', '', spelling);
      el('strong', summary.spellingTotal ? summary.spellingCorrect + ' / ' + summary.spellingTotal : '—', 'ww-recap-value', spelling);
      el('span', summary.spellingTotal ? '首次默写答对' : '本组未练默写', 'ww-recap-label', spelling);
      const needs = el('section', null, 'ww-needs-section', box);
      el('h3', summary.needs.length ? '再留意这几个词' : '这一组，没有新增需回顾词', '', needs);
      if (summary.needs.length) {
        const words = el('p', null, 'ww-group-needs', needs);
        for (const word of summary.needs) el('span', word, 'ww-word-pill', words);
      }
      el('p', summary.needs.length ? '没想起来或有些模糊，都很正常。慢慢积累就好。' : (s.scope === 'due-all' ? '本轮到期复习结束，可以先休息一下。' : '可以继续下一组，也可以先休息一下。'), 'ww-group-encouragement ww-note', needs);
      const details = el('details', null, 'ww-recap-details', box);
      el('summary', '巩固与统计说明', '', details);
      if (summary.supplements) el('p', '额外巩固 ' + summary.supplements + ' 次（不覆盖首次结果）', '', details);
      if (summary.corrections) el('p', '判分更正 ' + summary.corrections + ' 次；上面的首次结果保留初次保存时的判分。', '', details);
      el('p', '新学含首次练习该方向；首次结果与补练分开统计，不代表长期掌握。', '', details);
    }
    function renderReview() {
      const entry = activeEntry(), panel = el('section', null, 'ww-review', root);
      const curMode = activeMode();
      panel.classList.toggle('ww-vocab-question', Boolean(entry));
      panel.dataset.mode = curMode;
      const top = el('div', null, 'ww-review-top', panel);
      el('p', curMode === 'spelling' ? '默写' : '认词', 'ww-eyebrow', top);
      if (entry) {
        const progress = el('div', null, 'ww-progress', top);
        progress.setAttribute('role', 'progressbar');
        progress.setAttribute('aria-valuemin', '0'); progress.setAttribute('aria-valuemax', String(s.queue.length));
        progress.setAttribute('aria-valuenow', String(s.index + (s.feedback ? 1 : 0)));
        const bar = el('span', null, 'ww-progress-bar', progress);
        bar.style.width = Math.max(3, Math.round(((s.index + (s.feedback ? 1 : 0)) / Math.max(1, s.queue.length)) * 100)) + '%';
        el('span', '第' + (s.index + 1) + ' / ' + s.queue.length + '题 · ' + (s.scope === 'due-all' ? '本轮到期' : '本组') + (s.group?.words.size || 0) + '词', 'ww-progress-label', top);
      }
      button(top, '退出', () => { s.screen = 'library'; s.error = ''; render(); }, 'ww-ghost');
      if (!entry) {
        const summary = GroupSession.summarize(s.group);
        const complete = summary.plannedWords > 0 && summary.completedWords === summary.plannedWords;
        panel.classList.add('ww-review-finished');
        if (complete) { const mark = el('span', '✓', 'ww-completion-mark', panel); mark.setAttribute('aria-hidden', 'true'); }
        el('h2', s.scope === 'due-all' ? (complete ? '本轮到期复习完成' : summary.plannedWords ? '本轮到期复习已结束' : '当前没有到期方向') : complete ? '本组完成' : summary.plannedWords ? '本组已结束' : '当前没有可学习词条', 'ww-group-title', panel);
        if (s.scope === 'due-all') el('p', '仅统计启动时的到期队列及本轮补练；不代表新词全部完成或已经掌握。', 'ww-note', panel);
        if (summary.plannedWords) renderGroupSummary(panel, summary, complete);
        else el('p', s.scope === 'due-all' ? '启动时没有到期方向；新词和未来学习日排期保持不变。' : '这个方向暂时没有新学或到期词，不提前打乱未来学习日的排期。', 'ww-note', panel);
        const actions = el('div', null, 'ww-summary-actions', panel);
        if (s.scope !== 'due-all') button(actions, '继续下一组', () => start(s.mode === 'mistakes' ? (s.direction || 'combined') : s.mode, null, s.mode === 'mistakes' ? 'mixed' : s.scope), 'ww-primary');
        button(actions, '返回词条本', () => { s.screen = 'library'; s.error = ''; render(); });
        return;
      }
      if (s.questionSupplemental) el('p', '巩固练习 · 不改变长期排期', 'ww-note', panel);
      const hints = s.feedback ? 'Enter 下一词' + (!s.feedback.correct ? ' · R 重试' : '')
        : curMode === 'spelling' ? 'Enter 提交 · Alt+H 首字母提示'
          : s.revealed ? '1 忘记 · 2 模糊 · 3 记得 · 4 熟练' : '空格 翻面 · 1 没想起来';
      el('h2', curMode === 'spelling' ? Core.clue(entry) : entry.word, 'ww-prompt', panel);
      if (curMode === 'recognition') {
        const side = el('div', null, 'ww-card-side', panel);
        CardsUI.speakerButton(side, entry, cardContext());
        CardsUI.starButton(side, entry, cardContext());
        const firstPos = entry.senses[0] && entry.senses[0].pos;
        if (firstPos) { el('span', '·', 'ww-card-sep', side); el('small', firstPos, 'ww-sense-pos', side); }
      }
      CardsUI.tagRow(panel, entry, el);
      el('p', hints + ((curMode === 'recognition' || s.feedback) ? ' · P 发音 · S 收藏' : ''), 'ww-key-hints', panel);
      if (curMode === 'recognition' || s.feedback) el('p', '发音：有道词典在线音频；不可用时使用系统语音。', 'ww-note ww-audio-provider', panel);
      const due = daySchedulingInfo(entry.progress[curMode]);
      const nextReview = el('p', due.text, 'ww-next-review ww-note', panel);
      nextReview.title = due.title; nextReview.setAttribute('aria-live', 'polite');
      if (curMode === 'spelling' && !s.feedback) {
        const hint = Core.letterHint(entry.word), hintRow = el('div', null, 'ww-hint-row', panel);
        if (s.hintShown) {
          el('p', hint.masked + ' · ' + hint.letters + ' 字母', 'ww-hint', hintRow);
          const toggle = button(hintRow, '收起提示 · Alt+H', toggleSpellingHint, 'ww-ghost');
          toggle.setAttribute('aria-keyshortcuts', 'Alt+H');
        } else {
          const toggle = button(hintRow, '提示首字母 · Alt+H', toggleSpellingHint, 'ww-ghost');
          toggle.setAttribute('aria-keyshortcuts', 'Alt+H');
        }
        const form = el('form', null, 'ww-answer-form', panel);
        const input = field(form, '输入英文', s.typed, value => { if (!s.pendingAttempt) { s.typed = value; s.pendingMismatch = false; } }, { maxLength: 200, placeholder: '回车提交' });
        input.disabled = s.busy || Boolean(s.pendingAttempt);
          input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('autocorrect', 'off'); input.setAttribute('autocapitalize', 'none'); input.setAttribute('enterkeyhint', 'done');
        input.addEventListener('compositionstart', () => { composing = true; });
        input.addEventListener('compositionend', () => { composing = false; ignoreEnterUntil = Date.now() + 80; s.typed = input.value; });
        input.addEventListener('keydown', event => {
          if (event.key === 'Enter' && (event.repeat || event.isComposing || composing || event.keyCode === 229 || Date.now() < ignoreEnterUntil)) { event.preventDefault(); event.stopPropagation(); }
        });
        const submit = el('button', s.busy ? '正在保存…' : s.pendingAttempt ? '重试保存' : '提交答案', 'ww-primary', form); submit.type = 'submit'; submit.disabled = s.busy;
        form.addEventListener('submit', run(async event => {
          event.preventDefault();
          if (composing || Date.now() < ignoreEnterUntil || s.busy || s.feedback) return;
          if (s.pendingAttempt) { await saveAttempt(s.pendingAttempt.correct, s.pendingAttempt.grade, s.pendingAttempt.explicitForget); return; }
            const result = Core.judge(entry, s.typed, host.getState().settings.ignoreCase);
          if (result.status === 'empty') { s.error = '请先输入英文。'; render(); return; }
          if (!result.correct) { s.pendingMismatch = true; render(); return; }
            await saveAttempt(true);
        }));
        if (s.pendingMismatch) {
            el('p', '暂未匹配，尚未计分。可修改输入，或确认这次没想起来。', 'ww-mismatch ww-note', panel);
            button(panel, '确认没想起来', async () => {
              const judgment = Core.judge(activeEntry(), s.typed, host.getState().settings.ignoreCase);
              await saveAttempt(judgment.correct, judgment.correct ? 3 : 1, !judgment.correct);
            });
          }
          button(panel, '没想起来', () => saveAttempt(false, 1, true), 'ww-ghost');
          if (!s.busy) focus(input);
      }
      if (curMode === 'recognition' && !s.feedback) {
        panel.tabIndex = -1;
        showPhonetic(entry, panel);
        if (s.pendingAttempt) {
            el('p', '本次保存待确认，请重试原作答。评分与排期意图已保留。', 'ww-note', panel);
            button(panel, '重试保存', () => saveAttempt(s.pendingAttempt.correct, s.pendingAttempt.grade, s.pendingAttempt.explicitForget), 'ww-primary');
          } else if (!s.revealed) {
          const actions = el('div', null, 'ww-actions ww-review-controls', panel);
          button(actions, '显示答案', () => { s.revealed = true; render(); }, 'ww-primary');
          button(actions, '没想起来', () => saveAttempt(false, 1));
        }
        else {
          el('p', entry.senses.map(sense => (sense.pos + ' ' + sense.meaning).trim()).join('；'), 'ww-definition', panel);
          CardsUI.revealDetails(panel, entry, cardContext());
          const grades = el('div', null, 'ww-grades ww-review-controls', panel);
          for (const [grade, label] of [[1, '忘记'], [2, '模糊'], [3, '记得'], [4, '熟练']]) {
            const planned = DayScheduler.schedule(entry.progress[curMode], grade);
            const kept = grade >= 3 && entry.progress[curMode]?.dueAt === planned.dueAt;
            const duration = s.questionSupplemental ? '不改排期' : kept ? '保留排期' : planned.intervalDays + ' 天';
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
        CardsUI.resultDetails(result, entry, cardContext(), 1);
        if (entry.acceptedAnswers.length) el('p', '也可：' + entry.acceptedAnswers.join('；'), 'ww-muted ww-note', result);
        if (s.feedback.overridden) el('p', '已加入可接受答案，本次记为正确。', 'ww-result-note', result);
        else if (!s.feedback.correct && curMode === 'spelling' && s.typed.trim()) button(result, '这也是正确答案（加入别名）', async () => {
          s.busy = true; s.error = ''; render();
          await host.acceptTyped(entry.id, curMode, s.typed, s.eventId);
          GroupSession.correct(s.group, s.eventId);
          s.busy = false; s.feedback = { correct: true, overridden: true }; render();
        }, 'ww-ghost');
        if (s.feedback.supplemental) el('p', '本次仅作巩固，长期排期未改变。', 'ww-result-note', result);
        const controls = el('div', null, 'ww-actions ww-review-controls', panel);
        if (!s.feedback.correct && !s.queue[s.index].supplemental && !s.queuedSupplements.has(s.queue[s.index].id + ':' + curMode))
          button(controls, '本轮稍后再练一次', addSupplement, 'ww-ghost');
        const next = button(controls, s.index + 1 === s.queue.length && s.feedback.correct ? '完成本轮' : '下一词', nextQuestion, 'ww-primary');
        if (!s.feedback.correct) button(controls, '重试', retryQuestion);
        focus(next);
      }
      about(panel, ['每组5或10个不同词，新学与到期复习混合；同词先认后默，中间穿插其他词（仅剩一词时除外）。',
        '错词可选在本轮追加一次巩固；重试和提前练习不改变长期排期。',
        '中文默写只对比本次拼写，只有已设置的可接受答案会自动判对；同义译法不唯一。']);
    }
    function highlightExample(parent, value, query, className = '') {
      const line = el('p', null, className, parent), text = String(value), needle = String(query).trim().toLowerCase();
      const lower = text.toLowerCase(); let cursor = 0, scan = 0;
      if (needle) while (scan < text.length) {
        const index = lower.indexOf(needle, scan); if (index < 0) break;
        const end = index + needle.length;
        if (text.slice(index, end).toLowerCase() !== needle || (index > 0 && /[a-z'-]/i.test(text[index - 1])) || (end < text.length && /[a-z'-]/i.test(text[end]))) { scan = index + 1; continue; }
        line.appendChild(doc.createTextNode(text.slice(cursor, index)));
        el('mark', text.slice(index, end), 'ww-target-word', line);
        cursor = end; scan = end;
      }
      line.appendChild(doc.createTextNode(text.slice(cursor))); return line;
    }
    function renderCompose() {
      const form = el('section', null, 'ww-compose ww-free-compose', root); el('h2', '录词', '', form);
      if (s.composeNotice) {
        const notice = el('p', s.composeNotice, 'ww-saved', form); notice.setAttribute('role', 'status');
      }
      form.classList.toggle('ww-online-chosen', online.selected);
      const querybar = el('div', null, 'ww-lookup-bar', form);
      const english = field(querybar, '英文', s.word, value => { clearOnline(); s.word = value; s.rows = []; s.lookupWord = ''; s.chosen = ''; s.meaning = ''; s.pos = ''; s.phonetic = ''; }, { maxLength: 160 });
      english.autocomplete = 'off'; english.spellcheck = false;
      english.addEventListener('compositionstart', () => { composing = true; });
      english.addEventListener('compositionend', () => { composing = false; ignoreEnterUntil = Date.now() + 80; });
      english.setAttribute('autocorrect', 'off'); english.setAttribute('autocapitalize', 'none');
      english.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || composing || Date.now() < ignoreEnterUntil) return;
        event.preventDefault();
        if (!s.busy) void run(lookup)();
      });
      async function lookup(forceOnline = false) {
        if (composing || online.loading || s.busy) return;
        const query = Core.clean(s.word);
        if (!query) { online.error = '请先填写英文'; render(); return; }
        const previous = online.query === query ? online.result : null;
        const selectedBefore = previous && online.selected;
        clearOnline(); const seq = online.seq;
        online.loading = true; online.query = query; s.error = ''; render();
        const current = () => !disposed && online.seq === seq && s.module === 'vocabulary' && s.screen === 'compose' && Core.clean(s.word) === query;
        try {
          const result = await host.lookupReference(query, { consent: true, forceOnline });
          if (!current()) return;
          online.result = result; online.loading = false; render();
        } catch (error) {
          if (!current()) return;
          online.result = previous; online.selected = Boolean(selectedBefore); online.loading = false;
          online.error = '查询失败：' + String(error.message || error).replace(/本地词典/g, '已保存词条或手填') + '。可重试或手填；已保存的词条不会改变。'; render();
        }
      }
      if (typeof host.lookupReference === 'function') {
        english.addEventListener('input', () => {
          // Update only the invalidated controls; do not remount while typing/using IME.
          for (const node of form.querySelectorAll('.ww-compose-preview, .ww-local-choices')) node.remove();
          for (const label of form.querySelectorAll('label')) {
            const name = label.querySelector('.ww-label')?.textContent;
            if (name === '词性' || name === '中文释义') { const node = label.querySelector('input, textarea'); if (node) node.value = ''; }
          }
        });
        const panel = el('section', null, 'ww-online-dictionary', form);
        el('p', '优先读取已保存词条；未收录时查询金山词霸（iciba.com）。仅发送查询词，不发送笔记或进度。', 'ww-online-privacy', panel);
        const trigger = button(querybar, online.loading ? '查询中…' : '查询', () => lookup(false));
        trigger.title = '先读取已保存词条；没有时才向金山词霸发送查询词';
        if (online.result?.saved && online.query === Core.clean(s.word)) {
          const refresh = button(querybar, '在线查询新内容', () => lookup(true), 'ww-ghost ww-online-refresh');
          refresh.title = '明确向金山词霸发送这个查询词；结果仅供选择，不覆盖已有数据';
          refresh.disabled = online.loading || s.busy;
        }
        trigger.classList.add('ww-primary', 'ww-lookup-trigger');
        online.button = trigger; trigger.disabled = s.busy || online.loading;
        const content = el('div', null, 'ww-online-results', panel); online.node = content;
        content.setAttribute('aria-live', 'polite');
        if (online.loading) el('p', '正在查询 ' + online.query + '；可继续修改英文取消此结果。', '', content);
        if (online.error) el('p', online.error, 'ww-online-error', content);
        if (online.result && online.query === Core.clean(s.word)) {
          const result = online.result;
          el('h4', result.word || online.query, '', content);
          el('p', result.saved ? '已保存词条 · 原有释义来源不变' : '金山词霸 · 本次在线查询，仅供选择', 'ww-reference-provider ww-note', content);
          const phonetics = Array.isArray(result.phonetics) ? result.phonetics : [];
          if (result.saved && result.phonetic) el('p', result.phonetic, 'ww-online-phonetic', content);
          else for (const accent of ['UK', 'US']) {
            const item = phonetics.find(item => item.accent === accent && item.text);
            el('p', (accent === 'UK' ? '英音：' : '美音：') + (item?.text || '暂缺'), 'ww-online-phonetic', content);
          }
          const rows = Array.isArray(result.rows) ? result.rows : [];
          if (!rows.length) el('p', '中文义项暂缺，可主动在线查询或手填。', '', content);
          else {
            const label = el('label', null, 'ww-field', content); el('span', '选择义项', 'ww-label', label);
            const select = el('select', null, '', label); select.setAttribute('aria-label', result.saved ? '已保存义项' : '在线义项');
            el('option', '请选择义项，不会自动保存', '', select).value = '';
            rows.forEach((row, index) => { el('option', (row.pos || '') + ' ' + (row.meaning || ''), '', select).value = String(index); });
            select.value = online.selected ? s.chosen : ''; select.disabled = s.busy;
            select.addEventListener('change', () => {
              const row = rows[Number(select.value)];
              if (select.value === '' || !row || !row.meaning) return;
              s.rows = rows; s.lookupWord = online.query; s.chosen = select.value; s.meaning = row.meaning; s.pos = row.pos || '';
              s.phonetic = result.saved && result.phonetic ? result.phonetic : phonetics.filter(item => ['UK', 'US'].includes(item.accent) && item.text).map(item => (item.accent === 'UK' ? '英 ' : '美 ') + item.text).join(' / ');
              online.selected = true; s.error = ''; render();
            });
          }
          const examples = Array.isArray(result.examples) ? result.examples : [];
          const phrases = Array.isArray(result.phrases) ? result.phrases : [];
          const reference = el('details', null, 'ww-online-reference', content);
          el('summary', '例句 ' + examples.length + ' · 短语 ' + phrases.length, '', reference);
          el('h4', '双语例句', '', reference);
          if (!examples.length) el('p', '双语例句暂缺', '', reference);
          for (const example of examples) {
            const item = el('div', null, 'ww-online-example', reference);
            highlightExample(item, example.english || '英文暂缺', online.query); el('p', example.chinese || '中文暂缺', '', item);
            if (example.source) el('small', example.source, '', item);
          }
          el('h4', '短语', '', reference);
          if (!phrases.length) el('p', '短语暂缺', '', reference);
          for (const phrase of phrases) highlightExample(reference, (phrase.english || '英文暂缺') + ' — ' + (phrase.chinese || '中文暂缺'), online.query, 'ww-online-phrase');
          for (const notice of Array.isArray(result.notices) ? result.notices : []) el('p', notice, 'ww-online-notice', content);
          try {
            const url = new URL(result.sourceUrl);
            if (url.protocol === 'https:' && (url.hostname === 'iciba.com' || url.hostname.endsWith('.iciba.com')) && !url.username && !url.password && !url.port) {
              const link = el('a', '金山词霸原页 ↗', '', content); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer';
            }
          } catch (_) { /* Missing/untrusted source URLs never become clickable. */ }
          el('p', '仅保存所选义项与音标，不收录整页内容。', 'ww-online-scope', content);
        }
      }
      const optional = el('details', null, 'ww-compose-more', form);
      el('p', '查词：金山词霸（iciba.com）；标签、例句、同根词、短语补全：有道词典（dict.youdao.com）。已保存内容优先本地读取；仅主动查询新内容或补全时联网。', 'ww-note ww-dictionary-providers', optional); el('summary', '手填与原文来源', '', optional);
      field(optional, '词性', s.pos, value => { s.pos = value; }, { maxLength: 40 });
      field(optional, '中文释义', s.meaning, value => { s.meaning = value; }, { multiline: true, maxLength: 1500 });
      field(optional, '原文来源', s.source, value => { s.source = value; }, { placeholder: '[[课程/真题.pdf#page=3|原文]]' });
      if (s.meaning) el('p', '将保存：' + s.pos + ' ' + s.meaning, 'ww-note ww-compose-preview', form);
      if (s.phonetic) el('p', s.phonetic, 'ww-phonetic ww-compose-preview', form);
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
        clearOnline(); s.word = ''; s.meaning = ''; s.pos = ''; s.rows = []; s.phonetic = ''; s.lookupWord = ''; s.chosen = '';
        render();
      }, 'ww-primary');
      button(actions, '返回词条本', () => { s.screen = 'library'; s.composeNotice = ''; s.savedWords = []; s.error = ''; render(); }, 'ww-ghost');
      if (s.savedWords.length) {
        const recent = s.savedWords.slice(-10).join(' · ') + (s.savedWords.length > 10 ? ' …' : '');
        el('p', '本次已录 ' + s.savedWords.length + ' 个：' + recent, 'ww-note', form);
      }
      about(optional, ['一次可连续录多个词：保存后停在本页，只清空英文与义项，来源会保留给下一个词。',
        '回车＝查询（已存词条优先，新词才联网）；同一英文再次录入会并入已有词条，不生成重复条目。']);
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
    return { render, start, onSyncUpdate() { SyncUI.mount(root, host); updateNextReview(); }, invalidatePractice() { s.practiceFetchedAt = 0; render(); }, destroy() { cardsBoard?.destroy?.(); cardsBoard = null; learningVisualSection?.destroy?.(); learningVisualSection = null; disposed = true; doc.defaultView.clearTimeout(dayTimer); doc.defaultView.removeEventListener('focus', refreshLearningDay); root.removeEventListener('keydown', onKey, true); root.replaceChildren(); } };
  }
  return { mount };
});








},
"./main.js":function(module,exports,require){






'use strict';
const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform, requestUrl, Modal, Menu } = require('obsidian');
const OnlineReference = require('./online-dictionary-host.js');
const SavedDictionary = require('./saved-dictionary.js');
const EnrichHost = require('./enrich-host.js');
const Pronounce = require('./pronounce.js');
const Collect = require('./collect.js');
const NativeAssistant = require('./native-assistant.js');
const Core = require('./core.js');
const UI = require('./ui.js');
const { SyncHost } = require('./sync-host.js');
const WordDelete = require('./word-delete.js');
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
      syncInfo: () => this.plugin.sync.info(),
      refreshSync: () => this.plugin.sync.refresh(),
      enableSync: () => this.plugin.sync.enable(),
      resolveSync: (id, choice, token) => this.plugin.sync.resolve(id, choice, token),
      canImport: () => this.plugin.hasLegacySource(),
      sourceExists: source => this.plugin.sourceExists(source),
      lookup: word => SavedDictionary.lookup(this.plugin.state, word),
      lookupReference: (word, options) => this.plugin.lookupReference(word, options),
      phonetic: word => SavedDictionary.phonetic(this.plugin.state, word),
      prepareImport: () => this.plugin.prepareImport(),
      applyImport: prepared => this.plugin.transact(state => Core.mergeImport(state, prepared), ['import', prepared]),
      addWord: (word, sense, phonetic, source) => this.plugin.addWord(word, sense, phonetic, source),
      saveAliases: (id, answers) => this.plugin.transact(state => Core.setAliases(state, id, answers), ['aliases', id, answers]),
      saveMaterial: (module, draft) => this.plugin.transact(state => Core.saveMaterial(state, module, draft), ['material', module, draft]),
      rewriteMaterial: (module, draft) => this.plugin.transact(state => Core.rewriteMaterial(state, module, draft), ['material-rewrite', module, draft]),
      suggestRewrite: (module, draft, options) => this.plugin.suggestRewrite(module, draft, options),
      saveRefinement: (module, draft) => this.plugin.transact(state => Core.saveRefinement(state, module, draft), ['refinement-save', module, draft]),
      reviewRefinement: (id, revisionId, options) => this.plugin.reviewRefinement(id, revisionId, options),
      readPracticeDraft: path => this.plugin.readPracticeDraft(path),
      canRefine: () => Platform.isDesktopApp,
      addTopic: name => this.plugin.transact(state => Core.addTopic(state, name), ['topic', name]),
      renameTopic: (from, to) => this.plugin.transact(state => Core.renameTopic(state, from, to), ['rename-topic', from, to]),
      updateWord: (id, draft) => this.plugin.transact(state => Core.updateWord(state, id, draft), ['word-edit', id, draft]),
      wordDeleteInfo: intent => WordDelete.info(this.plugin.sync, intent),
      deleteWord: async (id, token) => {
        const receipt = WordDelete.receipt(token);
        if (receipt.id !== id) throw new Error('删除确认词条不匹配');
        await this.plugin.transact(state => {
          WordDelete.assertJournal(this.plugin.sync);
          return WordDelete.remove(state, id, token);
        }, ['word-delete', id, token]);
        return receipt;
      },
      restoreWord: receipt => this.plugin.transact(state => {
        WordDelete.assertJournal(this.plugin.sync);
        return WordDelete.restore(state, receipt);
      }, ['word-restore', receipt]),
      record: event => this.plugin.transact(state => {
        const entry = state.entries.find(row => row.id === event.id);
        const token = entry ? Core.wordEditToken(entry) + JSON.stringify([entry.acceptedAnswers, state.settings.ignoreCase]) : null;
        if (event.questionToken && event.questionToken !== token) throw new Error('当前题面的词条或判分设置已同步更新；输入仍保留，请核对后重新开始此题');
        return Core.review(state, event);
      }, ['review', event]),
      acceptTyped: (id, mode, typed, eventId) => this.plugin.transact(state => Core.acceptTypedAsCorrect(state, { id, mode, typed, eventId }), ['accept', id, mode, typed, eventId]),
      openSource: source => this.plugin.openSource(source),
      canGrade: () => Platform.isDesktopApp,
      practiceInbox: () => this.plugin.practiceInbox(),
      practiceNotes: () => this.plugin.practiceNotes(),
      practiceConfig: () => ({
        keepImages: this.plugin.state.settings.practiceKeepImages ?? Core.DEFAULTS.practiceKeepImages,
        model: String(this.plugin.state.settings.practiceModel ?? Core.DEFAULTS.practiceModel).trim()
      }),
      setPracticeModel: model => this.plugin.setPracticeModel(model),
      practiceModelChoices: () => this.plugin.practiceModelChoices(),
      claudianModel: () => this.plugin.claudianModel(),
      gradePractice: () => this.plugin.gradePractice(),
      cleanPracticeImages: () => this.plugin.cleanPracticeImages(),
      importPractice: files => this.plugin.importPractice(files),
      openPath: path => this.app.workspace.openLinkText(path, '', false),
      say: (kind, text, accent) => this.plugin.player.say(kind, text, accent),
      enrichWord: word => this.plugin.enrichWord(word),
      saveExtras: (id, extras) => this.plugin.transact(state => Collect.setExtras(state, id, extras), ['extras', id, extras]),
      toggleStar: id => this.plugin.transact(state => Collect.toggleStar(state, id), ['star', id]),
      saveExtrasMany: rows => this.plugin.transact(state => Collect.setExtrasMany(state, rows), ['extras-batch', rows.map(row => row.id)]),
      nativeAssistantInfo: () => NativeAssistant.info(this.app, () => this.plugin.claudianModel()),
      openNativeAssistant: () => NativeAssistant.open(this.app)
    });
  }
  async onClose() { this.ui?.destroy(); this.ui = null; }
}
class WordSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const container = this.containerEl; container.replaceChildren();
    const title = container.ownerDocument.createElement('h2'); title.textContent = 'Word Workbench · 词汇设置'; container.appendChild(title);
    const settingsBase = JSON.stringify(this.plugin.state.settings);
    const draft = { ...Core.DEFAULTS, ...this.plugin.state.settings };
    const note = container.ownerDocument.createElement('p'); note.textContent = '路径均相对于当前 Vault；不支持盘符、网络地址或 ..。保存设置不搬动源文件。跨设备同时写入尚不支持，请只在一台设备上复习。'; container.appendChild(note);
    for (const [key, label] of [['practiceInbox', '手写练习收件箱'], ['practiceScript', '批改脚本']]) {
      new Setting(container).setName(label).addText(text => text.setValue(draft[key] ?? Core.DEFAULTS[key]).onChange(value => { draft[key] = value; }));
    }
    new Setting(container).setName('Node 可执行文件').setDesc('默认 node；若插件找不到 Node，可填 Node 执行文件的完整路径。')
      .addText(text => text.setValue(draft.practiceNode ?? Core.DEFAULTS.practiceNode).onChange(value => { draft.practiceNode = value; }));
    new Setting(container).setName('批改后保留照片').setDesc('默认关闭：批改成功后照片永久删除，无法恢复。开启则保留在收件箱，方便对照后手动清理。')
      .addToggle(toggle => toggle.setValue(draft.practiceKeepImages ?? Core.DEFAULTS.practiceKeepImages).onChange(value => { draft.practiceKeepImages = value; }));
    new Setting(container).setName('默写忽略大小写').setDesc('无论开关如何，首尾/重复空格会统一；标点与词序仍严格匹配。')
      .addToggle(toggle => toggle.setValue(draft.ignoreCase).onChange(value => { draft.ignoreCase = value; }));
    new Setting(container).setName('每轮卡片上限').setDesc('每轮先排到期词，其余未开始的词（含导入词）补满；填0表示不限制。')
      .addText(text => text.setValue(String(draft.dailyNewLimit ?? Core.DEFAULTS.dailyNewLimit)).onChange(value => { draft.dailyNewLimit = Number(value.trim()); }));
    new Setting(container).setName('保存设置').addButton(button => button.setButtonText('保存').onClick(async () => {
      try {
        for (const key of ['dailyPath', 'legacyLogPath', 'practiceInbox', 'practiceScript']) draft[key] = Core.vaultPath(draft[key]);
        draft.practiceModel = String(draft.practiceModel ?? '').trim();
        if (draft.practiceModel.length > 100 || /[\r\n]/.test(draft.practiceModel)) throw new Error('模型名称无效');
        if (typeof draft.practiceKeepImages !== 'boolean') draft.practiceKeepImages = Core.DEFAULTS.practiceKeepImages;
        if (!Number.isSafeInteger(draft.dailyNewLimit) || draft.dailyNewLimit < 0) throw new Error('每日新词上限应为非负整数');
        await this.plugin.transact(state => {
          if (JSON.stringify(state.settings) !== settingsBase) throw new Error('设置已在另一设备或视图更新；当前表单未覆盖，请重新打开设置核对');
          const next = Core.clone(state); next.settings = draft; next.revision++; return next;
        }, ['settings', draft, settingsBase]);
        new Notice('单词本设置已保存；未搬动任何文件');
      } catch (error) { new Notice('设置未保存：' + error.message); }
    }));
  }
}
class CollectModal extends Modal {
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
    if (this.draft.kind === 'word') {
      this.lookup = SavedDictionary.enrichmentFromSaved(this.plugin.state, this.draft.text);
      if (this.lookup?.senses.length) this.chosen = 0;
    }
    this.render();
  }
  render() {
    const root = this.contentEl;
    root.replaceChildren();
    const head = root.createDiv('ww-collect-head');
    head.createEl('h2', { text: this.draft.kind === 'word' ? '收录生词' : '收录句子' });
    const speak = head.createEl('button', { text: this.draft.kind === 'word' ? '\u{1F50A}' : '朗读', cls: 'ww-ghost' });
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
      const online = root.createEl('button', { text: '在线查询（有道）', cls: 'ww-ghost' });
      online.disabled = this.busy;
      online.addEventListener('click', () => { if (!this.busy) void this.load(); });
      root.createEl('p', { text: '仅点击在线查询才发送当前英文；打开此窗口不联网。', cls: 'ww-note' });
      const box = root.createDiv('ww-collect-word');
      box.createEl('strong', { text: this.draft.text, cls: 'ww-collect-word-text' });
      if (this.lookup) {
        const phonetic = this.lookup.saved ? this.lookup.phonetic : [this.lookup.phonetics.uk ? '/' + this.lookup.phonetics.uk + '/' : '', this.lookup.phonetics.us ? '美 /' + this.lookup.phonetics.us + '/' : ''].filter(Boolean).join(' · ');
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
        root.createEl('p', { text: this.lookup.saved ? '已保存词条；保留原有释义、音标与例句来源。' : '释义、标签、例句来自有道词典（在线）；点“添加生词”才会写入词条。', cls: 'ww-note' });
      } else if (!this.busy) {
        root.createEl('p', { text: this.notice || '尚未在线查询；可以手动填写中文释义再保存。', cls: 'ww-note' });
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
    if (this.busy) return;
    this.busy = true; this.notice = ''; this.render();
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
      if (this.lookup && !this.lookup.saved) await this.plugin.transact(state => Collect.setExtras(state, Core.idOf(this.draft.text), this.lookup), ['extras', this.draft.text]);
      new Notice(result.created ? '已收录 ' + this.draft.text : '已合并义项：' + this.draft.text);
      this.close();
    } catch (error) { this.notice = error.message; this.busy = false; this.render(); }
  }
}
module.exports = class WordWorkbench extends Plugin {
  async onload() {
    const loaded = await this.loadData();
    this.state = loaded == null ? Core.freshState() : Core.validateState(loaded);
    this.pending = Promise.resolve(); this.externalConflict = false;
    this.sync = new SyncHost(this);
    await this.sync.initialize(loaded);
    this.registerEvent(this.app.vault.on('create', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('modify', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('delete', file => this.sync.changed(file)));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => this.sync.changed(file, oldPath)));
    // Saved entries are the only offline reference; do not initialize a word-file reader.
    this.enrichment = EnrichHost.createClient(requestUrl);
    this.player = Pronounce.createPlayer();
    this.registerView(VIEW, leaf => new WordView(leaf, this));
    this.addRibbonIcon('book-open-check', 'Word Workbench · 英语工作台', () => { void this.openView().catch(error => new Notice(error.message)); });
    this.addCommand({ id: 'open-word-workbench', name: '打开英语工作台（词汇 / 翻译 / 写作）', callback: () => { void this.openView().catch(error => new Notice(error.message)); } });
    this.addCommand({ id: 'review-spelling', name: '中文默写（输入判分）', callback: () => { void this.openView('spelling').catch(error => new Notice(error.message)); } });
    this.addCommand({ id: 'review-recognition', name: '英文认词', callback: () => { void this.openView('recognition').catch(error => new Notice(error.message)); } });
    this.addSettingTab(new WordSettings(this.app, this));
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
    }));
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
  transact(change, intent) { return this.sync.transact(change, intent); }
  async addWord(word, sense, phonetic = '', source = '') {
    const reference = Core.parseSource(source);
    if (reference) {
      const file = this.app.vault.getAbstractFileByPath(reference.path);
      if (!file || typeof file.extension !== 'string') throw new Error('找不到库内原文文件：' + reference.path);
    }
    // Read again inside the transaction: queued/concurrent manual edits win.
    let candidate = phonetic || SavedDictionary.phonetic(this.state, word);
    // Missing-index/status messages aren't pronunciation data; don't persist them.
    if (typeof candidate !== 'string' || /暂缺|不可用|占位符/.test(candidate)) candidate = '';
    return this.transact(state => {
      const current = state.entries.find(entry => Core.keyOf(entry.word) === Core.keyOf(word));
      // Recheck after async lookup/in the write queue: a concurrent manual edit wins.
      return Core.addWord(state, word, sense, current?.phonetic ? '' : (phonetic ? candidate : (SavedDictionary.phonetic(state, word) || candidate)), [], source);
    }, ['add-word', word, sense, phonetic, source]);
  }
  async lookupReference(word, options = {}) {
    const saved = SavedDictionary.reference(this.state, word);
    if (saved && options.forceOnline !== true) return saved;
    if (options.consent !== true) throw new Error('请通过在线查词按钮明确发送本次查询');
    if (!this.referenceLookup) this.referenceLookup = OnlineReference.createLookup(requestUrl);
    return this.referenceLookup(word, options);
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
      return await this.transact(state => Core.attachRefinementFeedback(state, id, revisionId, result.feedback), ['refinement-feedback', id, revisionId, result.feedback]);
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
    }, ['practice-model', value]);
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
    }, ['practice-materials', materials]);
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
    const keepImages = settings.practiceKeepImages ?? Core.DEFAULTS.practiceKeepImages;
    const command = [script, '--json', '--inbox=' + inbox];
    if (keepImages) command.push('--keep-images');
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
  /** 删除 state.json 里已批改组对应的照片；未批改的图片不动。 */
  async cleanPracticeImages() {
    if (!Platform.isDesktopApp) throw new Error('清理照片需要在电脑版 Obsidian 运行');
    const { base, script, inbox, node } = this.practicePaths();
    const { spawn } = require('child_process');
    return await new Promise((resolve, reject) => {
      let child;
      try { child = spawn(node, [script, '--clean-graded', '--json', '--inbox=' + inbox], { cwd: base, windowsHide: true }); }
      catch (error) { reject(new Error('无法启动清理：' + error.message)); return; }
      let out = '';
      const timer = setTimeout(() => { try { child.kill(); } catch (_) { /* 已退出 */ } }, 60000);
      child.stdout.on('data', chunk => { out += chunk; });
      child.stderr.on('data', () => {});
      child.on('error', error => { clearTimeout(timer); reject(new Error('无法启动清理：' + error.message)); });
      child.on('close', code => {
        clearTimeout(timer);
        const line = out.trim().split('\n').filter(row => row.trim().startsWith('{')).pop();
        let payload = null;
        try { payload = line ? JSON.parse(line) : null; } catch (_) { /* 非 JSON 输出 */ }
        if (code !== 0 || !payload || payload.ok !== true) { reject(new Error(payload?.error || '清理失败')); return; }
        resolve(payload);
      });
    });
  }
  async collectSelection(editor) {
    const selection = String(editor.getSelection() || '').replace(/\s+/g, ' ').trim();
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
    const lines = text.split(/\r?\n/), line = lines[cursor.line] || '';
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
      const script = String(base).replace(/[\\/]+$/, '') + '/90-助手区/单词插件/scripts/vocabulary-assistant.cjs';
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
  async openView(mode) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) { leaf = this.app.workspace.getLeaf('tab'); await leaf.setViewState({ type: VIEW, active: true }); }
    await this.app.workspace.revealLeaf(leaf);
    if (mode) leaf.view.ui?.start(mode);
  }
  async onExternalSettingsChange() { return this.sync.refresh(); }
  onunload() { this.sync?.close(); for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) leaf.detach(); }
};







},
"./practice-draft.js":function(module,exports,require){




'use strict';
// Read-only bridge from ONE grading-note group. Never guess which answer to use.
function parsePracticeDraft(text, source, module) {
  if (!['translation', 'writing'].includes(module)) throw new Error('无法判断批改笔记所属模块');
  if (typeof text !== 'string' || text.length > 200000) throw new Error('批改笔记不是可用的文字或过长，请手动选句带入');
  let body = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
  const groups = body.match(/^##\s+/gm) || [];
  if (groups.length > 1) throw new Error('笔记有多组作答，请手动复制其中一组，避免混合原稿');
  if (groups.length === 1) {
    const index = body.search(/^##\s+/m);
    if (/^###\s+(?:原题|我的作答)（转写）/m.test(body.slice(0, index))) throw new Error('题目或作答不属于同一组，请手动选择');
    body = body.slice(index);
  }
  const section = name => {
    const parts = body.split(/^###\s+/m).slice(1).filter(part => part.split(/\r?\n/)[0].trim() === name);
    if (parts.length > 1) throw new Error('笔记有重复的作答分节，请手动选择原稿');
    return parts.length ? parts[0].replace(/^[^\r\n]*\r?\n/, '').split(/^#{1,3}\s+/m)[0].trim() : '';
  };
  let prompt = section('原题（转写）');
  const originalText = section('我的作答（转写）');
  if (!originalText || /^(?:未提供|未能辨认)[。.]?$/.test(originalText)) throw new Error('未找到可用的“我的作答（转写）”，请手动填写');
  if (/^未提供[。.]?$/.test(prompt)) prompt = '';
  if (originalText.length > 12000 || prompt.length > 12000) throw new Error('本组文字超过12000字符，请选择一部分打磨');
  return { module, prompt, originalText, source };
}
module.exports = { parsePracticeDraft };





},
"./sync-core.js":function(module,exports,require){




(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else globalThis.WordWorkbenchSyncCore = factory(globalThis.WordWorkbenchCore);
})(function (Core) {
  'use strict';
  // Pure journal format. No clock, randomness, filesystem, or network dependencies.
  const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
  const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
  const keyed = new Set(['entries', 'materials', 'events', 'legacyEvents', 'refinements']);
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  function checkJSON(v, seen = new Set()) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
    if (typeof v === 'number' && Number.isFinite(v)) return;
    if (!v || typeof v !== 'object' || seen.has(v)) throw new Error('Non-JSON or cyclic journal value');
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) throw new Error('Non-plain journal object');
    seen.add(v);
    for (const k of Object.keys(v)) {
      if (forbidden.has(k)) throw new Error('Unsafe journal key: ' + k);
      checkJSON(v[k], seen);
    }
    if (Array.isArray(v) && (Object.keys(v).length !== v.length || Object.keys(v).some((k, i) => k !== String(i)))) throw new Error('Sparse or extended journal array');
    seen.delete(v);
  }
  function canonical(v) {
    checkJSON(v);
    const encode = x => Array.isArray(x) ? '[' + x.map(encode).join(',') + ']'
      : object(x) ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + encode(x[k])).join(',') + '}' : JSON.stringify(x);
    return encode(v);
  }
  // Inputs are validated at public entry points. Native JSON copying avoids repeated
  // canonical sorting of the entire historical event array on every replay step.
  const copy = v => JSON.parse(JSON.stringify(v));
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a), bk = Object.keys(b);
    return ak.length === bk.length && ak.every(k => own(b, k) && equal(a[k], b[k]));
  }
  function id(value, label = 'id') {
    if (typeof value !== 'string' || !value || value.length > 512 || /[\x00-\x1f]/.test(value)) throw new Error('Invalid ' + label);
    return value;
  }
  function stateCheck(state) {
    checkJSON(state); Core.validateState(state);
    for (const k of keyed) if (state[k] !== undefined) {
      if (!Array.isArray(state[k])) throw new Error('Invalid keyed collection: ' + k);
      const ids = new Set();
      for (const row of state[k]) {
        if (!object(row)) throw new Error('Invalid keyed row');
        id(row.id, 'row id'); if (ids.has(row.id)) throw new Error('Duplicate row id'); ids.add(row.id);
      }
    }
    return state;
  }
  function makeSeed(state, seedId) { stateCheck(state); return { format: 1, kind: 'seed', id: id(seedId), state: copy(state) }; }
  const slot = (exists, value) => exists ? { exists: true, value: copy(value) } : { exists: false };
  const segmentEqual = (a, b) => typeof a === typeof b && (typeof a === 'string' ? a === b : a.id === b.id);
  const prefix = (a, b) => a.length <= b.length && a.every((s, i) => segmentEqual(s, b[i]));
  const overlaps = (a, b) => prefix(a, b) || prefix(b, a);
  function differences(before, after) {
    const changes = [];
    function walk(a, b, path, ae = true, be = true) {
      if (ae === be && (!ae || equal(a, b))) return;
      if (path.length === 1 && path[0] === 'revision') return;
      if (path.length === 1 && keyed.has(path[0]) && (!ae || Array.isArray(a)) && (!be || Array.isArray(b))) {
        const aa = new Map((ae ? a : []).map(row => [row.id, row])), bb = new Map((be ? b : []).map(row => [row.id, row]));
        // Explicit removal of a collection is conservative: don't erase concurrent additions.
        if (!be) { changes.push({ path, before: slot(ae, a), after: slot(be, b) }); return; }
        for (const key of [...new Set([...aa.keys(), ...bb.keys()])].sort()) walk(aa.get(key), bb.get(key), [...path, { id: key }], aa.has(key), bb.has(key));
        if (!ae && !b.length) changes.push({ path, before: slot(false), after: slot(true, []) });
        return;
      }
      if (ae && be && object(a) && object(b)) {
        for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) walk(a[key], b[key], [...path, key], own(a, key), own(b, key));
      } else changes.push({ path, before: slot(ae, a), after: slot(be, b) });
    }
    walk(before, after, []); return changes;
  }
  function meta(options) {
    checkJSON(options); id(options.id); id(options.root, 'root');
    if (!Array.isArray(options.parents) || options.parents.some(p => typeof p !== 'string')) throw new Error('Invalid parents');
    for (const p of options.parents) { id(p, 'parent'); if (p === options.id) throw new Error('Self parent'); }
    if (new Set(options.parents).size !== options.parents.length) throw new Error('Duplicate parent');
    if (typeof options.at !== 'string' || !Number.isFinite(Date.parse(options.at))) throw new Error('Invalid operation timestamp');
    return { format: 1, id: options.id, root: options.root, parents: [...options.parents].sort(), at: options.at };
  }
  function reviewAction(event) {
    return { id: event.entryId, mode: event.mode, correct: event.correct, grade: event.grade ?? (event.correct ? 3 : 1), typed: event.typed || '', eventId: event.id, at: event.at,
      ...(['cycle-v2', 'cycle-day-v3'].includes(event.scheduler) ? { scheduler: event.scheduler, supplemental: event.supplemental, explicitForget: event.explicitForget } : {}) };
  }
  function makeOperation(before, after, options) {
    stateCheck(before); stateCheck(after);
    const result = { ...meta(options), kind: 'change', changes: differences(before, after) };
    if (after.events.length === before.events.length + 1 && equal(after.events.slice(0, -1), before.events)) {
      const action = reviewAction(after.events[after.events.length - 1]);
      try {
        if (equal(Core.review(before, action), after)) { result.kind = 'review'; result.action = action; }
      } catch (_) { /* Not a simple review; preserve the exact generic change. */ }
    }
    if (after.events.length === before.events.length + 1 && ['cycle-v2', 'cycle-day-v3'].includes(after.events[after.events.length - 1].scheduler) && result.kind !== 'review') throw new Error('新版作答不能降级成快照变更');
    validateOperation(result); return result;
  }
  function makeResolution(options) {
    const result = { ...meta(options), kind: 'resolve', target: id(options.target, 'target'), choice: options.choice };
    validateOperation(result); return result;
  }
  function exactKeys(value, allowed) { if (Object.keys(value).some(k => !allowed.includes(k))) throw new Error('Unknown journal payload field'); }
  function validateOperation(op) {
    checkJSON(op); if (!object(op) || op.format !== 1) throw new Error('Invalid journal format');
    meta(op);
    const base = ['format', 'kind', 'id', 'root', 'parents', 'at'];
    if (op.kind === 'resolve') {
      exactKeys(op, [...base, 'target', 'choice']); id(op.target, 'target');
      if (!['incoming', 'current'].includes(op.choice) || op.target === op.id) throw new Error('Invalid conflict resolution');
      return;
    }
    if (!['change', 'review'].includes(op.kind) || !Array.isArray(op.changes) || !op.changes.length) throw new Error('Invalid or empty change');
    exactKeys(op, [...base, 'changes', ...(op.kind === 'review' ? ['action'] : [])]);
    for (const c of op.changes) {
      if (!object(c)) throw new Error('Invalid change'); exactKeys(c, ['path', 'before', 'after']);
      if (!Array.isArray(c.path) || !c.path.length || c.path.length > 64 || c.path.some((s, i) => {
        if (typeof s === 'string') return forbidden.has(s) || !s || (i === 0 && s === 'revision');
        return !object(s) || Object.keys(s).length !== 1 || typeof s.id !== 'string' || !s.id || i !== 1 || !keyed.has(c.path[0]);
      })) throw new Error('Invalid change path');
      for (const s of [c.before, c.after]) {
        if (!object(s) || typeof s.exists !== 'boolean' || (s.exists !== own(s, 'value'))) throw new Error('Invalid value slot');
        exactKeys(s, s.exists ? ['exists', 'value'] : ['exists']);
      }
      if (materialMeta(c.path) && c.path[2] === 'version' && c.before.exists && c.after.exists
        && (!Number.isSafeInteger(c.before.value) || !Number.isSafeInteger(c.after.value) || c.after.value <= c.before.value)) throw new Error('Material version must advance');
      if (equal(c.before, c.after)) throw new Error('Redundant change');
    }
    for (let i = 0; i < op.changes.length; i++) for (let j = 0; j < i; j++) if (overlaps(op.changes[i].path, op.changes[j].path)) throw new Error('Overlapping changes');
    if (op.kind === 'review') {
      const a = op.action;
      if (!object(a)) throw new Error('Invalid review action');
      exactKeys(a, ['id', 'mode', 'correct', 'grade', 'typed', 'eventId', 'at', 'scheduler', 'supplemental', 'explicitForget']);
      id(a.id); id(a.eventId);
      if (a.scheduler != null && !['cycle-v2', 'cycle-day-v3'].includes(a.scheduler)) throw new Error('Unsupported review scheduler');
      if (['cycle-v2', 'cycle-day-v3'].includes(a.scheduler) ? (typeof a.supplemental !== 'boolean' || typeof a.explicitForget !== 'boolean' || (a.explicitForget && a.correct))
        : (a.supplemental != null || a.explicitForget != null)) throw new Error('Incomplete supplemental intent');
      if (!['recognition', 'spelling'].includes(a.mode) || typeof a.correct !== 'boolean' || ![1, 2, 3, 4].includes(a.grade) || a.correct !== (a.grade !== 1) || typeof a.typed !== 'string' || a.typed.length > 200 || typeof a.at !== 'string' || !Number.isFinite(Date.parse(a.at))) throw new Error('Invalid review action');
    }
  }
  function read(state, path) {
    let value = state;
    for (const s of path) {
      if (typeof s === 'string') { if (!object(value) || !own(value, s)) return slot(false); value = value[s]; }
      else { if (!Array.isArray(value)) return slot(false); const row = value.find(r => r.id === s.id); if (!row) return slot(false); value = row; }
    }
    return slot(true, value);
  }
  function write(state, path, value) {
    let node = state;
    for (let i = 0; i < path.length - 1; i++) {
      const s = path[i];
      if (typeof s === 'string') {
        if (!object(node)) throw new Error('Change parent is absent');
        if (!own(node, s) && typeof path[i + 1] === 'object') node[s] = [];
        if (!own(node, s)) throw new Error('Change parent is absent'); node = node[s];
      } else {
        if (!Array.isArray(node)) throw new Error('Change collection is absent'); node = node.find(row => row.id === s.id);
        if (!node) throw new Error('Change row is absent');
      }
    }
    const last = path[path.length - 1];
    if (typeof last === 'string') { if (!object(node)) throw new Error('Change parent is absent'); if (value.exists) node[last] = copy(value.value); else delete node[last]; }
    else {
      if (!Array.isArray(node)) throw new Error('Change collection is absent'); const index = node.findIndex(row => row.id === last.id);
      if (value.exists) {
        if (!object(value.value) || value.value.id !== last.id) throw new Error('Changed row id mismatch');
        if (index < 0) node.push(copy(value.value)); else node[index] = copy(value.value);
      } else if (index >= 0) node.splice(index, 1);
    }
  }
  function materialMeta(path) { return path.length === 3 && path[0] === 'materials' && object(path[1]) && ['version', 'updatedAt'].includes(path[2]); }
  const semanticChanges = op => (op.changes || []).filter(c => !materialMeta(c.path));
  function applyChanges(state, changes, force, mergeMeta) {
    const next = copy(state);
    for (const c of changes) {
      const current = read(next, c.path);
      if (mergeMeta && materialMeta(c.path) && current.exists && c.after.exists && c.before.exists) {
        if (c.path[2] === 'version') write(next, c.path, slot(true, current.value + Math.max(0, c.after.value - c.before.value)));
        else write(next, c.path, slot(true, Date.parse(current.value) > Date.parse(c.after.value) ? current.value : c.after.value));
      } else {
        if (!force && !equal(current, c.before) && !equal(current, c.after)) throw new Error('Change precondition mismatch');
        write(next, c.path, c.after);
      }
    }
    return stateCheck(next);
  }
  function materialize(seed, operations) {
    checkJSON(seed);
    if (!object(seed) || seed.format !== 1 || seed.kind !== 'seed') throw new Error('Invalid seed');
    exactKeys(seed, ['format', 'kind', 'id', 'state']); id(seed.id); stateCheck(seed.state);
    if (!Array.isArray(operations)) throw new Error('Invalid operations');
    const records = new Map();
    for (const input of operations) {
      validateOperation(input);
      if (input.root !== seed.id || input.id === seed.id) throw new Error('Journal root mismatch');
      if (records.has(input.id) && !equal(records.get(input.id), input)) throw new Error('Immutable operation id collision: ' + input.id);
      records.set(input.id, copy(input));
    }
    const missing = new Map(), children = new Map(), degree = new Map();
    for (const op of records.values()) {
      const gaps = new Set(); let count = 0;
      for (const p of op.parents) if (p !== seed.id) {
        if (!records.has(p)) gaps.add(p);
        else { count++; if (!children.has(p)) children.set(p, []); children.get(p).push(op.id); }
      }
      missing.set(op.id, gaps); degree.set(op.id, count);
    }
    const compare = (a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const ready = [...records.values()].filter(op => !degree.get(op.id)).sort(compare), ordered = []; let visited = 0;
    while (ready.length) {
      const op = ready.shift(); visited++;
      if (!missing.get(op.id).size) ordered.push(op);
      for (const child of children.get(op.id) || []) {
        for (const gap of missing.get(op.id)) missing.get(child).add(gap);
        degree.set(child, degree.get(child) - 1);
        if (!degree.get(child)) { ready.push(records.get(child)); ready.sort(compare); }
      }
    }
    if (visited !== records.size) throw new Error('Journal causal cycle');
    const available = ordered;
    function ancestorSet(op) {
      const set = new Set(), queue = [...op.parents];
      while (queue.length) { const p = queue.pop(); if (p === seed.id || set.has(p) || !records.has(p)) continue; set.add(p); queue.push(...records.get(p).parents); }
      return set;
    }
    function replay(list, verify) {
      let state = copy(seed.state); const applied = [], conflicts = [], writes = [], scored = [], frontier = new Set([seed.id]);
      for (const op of list) {
        const linear = op.parents.length === frontier.size && op.parents.every(p => frontier.has(p));
        let past; const parents = { has: key => { if (!past) past = ancestorSet(op); return past.has(key); } };
        for (const p of op.parents) frontier.delete(p); frontier.add(op.id);
        if (op.kind === 'resolve') {
          const index = conflicts.findIndex(c => c.opId === op.target);
          if (index < 0 || !parents.has(op.target)) { conflicts.push({ opId: op.id, causes: [op.target], paths: [], reason: 'Resolution target is not an observed conflict' }); continue; }
          const conflict = conflicts[index];
          if (!conflict.causes.every(cause => parents.has(cause))) { conflicts.push({ opId: op.id, causes: conflict.causes, paths: conflict.paths, reason: 'Resolution does not observe all conflicting operations' }); continue; }
          const target = records.get(op.target);
          const unobserved = writes.filter(w => !parents.has(w.opId) && semanticChanges(target).some(c => overlaps(w.path, c.path)));
          if (unobserved.length) { conflicts.push({ opId: op.id, causes: [...new Set([op.target, ...unobserved.map(w => w.opId)])], paths: conflict.paths, reason: 'Resolution overlaps an unobserved operation' }); continue; }
          if (op.choice === 'incoming' && target.kind === 'change') {
            const targetPast = ancestorSet(target);
            const unsafe = scored.filter(score => !targetPast.has(score.causeId) && target.changes.some(c => reviewEffectOverlap(c.path, score.action)));
            if (unsafe.length) {
              conflicts.push({ opId: op.id, causes: [...new Set([op.target, ...unsafe.map(score => score.causeId)])], paths: conflict.paths,
                reason: 'Incoming edit would overwrite a concurrent review; keep current or reapply the edit after merging' });
              continue;
            }
          }
          try {
            if (op.choice === 'incoming') {
              if (target.kind === 'resolve') throw new Error('Failed resolution cannot be force-applied; resolve its original edit');
              // Rejected review actions must never overwrite progress with stale snapshots.
              state = target.kind === 'review' ? replayReview(state, target) : applyChanges(state, target.changes, true, true);
              if (target.kind === 'review') scored.push({ causeId: op.id, action: target.action });
              for (const c of semanticChanges(target)) writes.push({ opId: op.id, path: c.path });
            }
            conflicts.splice(index, 1); applied.push(op.id);
          } catch (e) { conflicts.push({ opId: op.id, causes: [op.target], paths: [], reason: e.message }); }
          continue;
        }
        if (verify) {
          const base = linear ? { state, conflicts } : replay(ordered.filter(p => parents.has(p.id)), false);
          if (base.conflicts.length) { conflicts.push({ opId: op.id, causes: base.conflicts.map(c => c.opId), paths: [], reason: 'Unresolved causal parent' }); continue; }
          // Validate the immutable patch against precisely its declared causal past.
          if (op.changes.some(c => !equal(read(base.state, c.path), c.before))) throw new Error('Invalid causal precondition: ' + op.id);
          if (op.kind === 'review') {
            // Validate against only the original word and settings, not the entire
            // accumulated history. Core.review has no dependence on other words.
            const entry = base.state.entries.find(e => e.id === op.action.id);
            if (!entry || base.state.events.some(e => e.id === op.action.eventId)) throw new Error('Invalid causal review target');
            const mini = { schema: base.state.schema, revision: 0, settings: copy(base.state.settings), entries: [copy(entry)], events: [], legacyEvents: [], imports: [] };
            const reviewed = Core.review(mini, op.action), original = eventEvidence(op);
            // day is the creator's local calendar day, not the importing device's.
            if (typeof original?.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(original.day) || !Number.isFinite(Date.parse(original.day)) || Math.abs(Date.parse(original.day) - Date.parse(op.action.at.slice(0, 10))) > 86400000) throw new Error('Invalid historical review day');
            reviewed.events[0].day = original.day;
            if (!equal(differences(mini, reviewed), op.changes)) throw new Error('Review payload does not match action: ' + op.id);
          } else {
            const expected = applyChanges(base.state, op.changes, false, false);
            if (!equal(differences(base.state, expected), op.changes)) throw new Error('Invalid causal patch: ' + op.id);
          }
        }
        const blocked = conflicts.filter(c => parents.has(c.opId));
        if (blocked.length) { conflicts.push({ opId: op.id, causes: blocked.map(c => c.opId), paths: [], reason: 'Unresolved causal parent' }); continue; }
        let bad = op.kind === 'review' ? [] : semanticChanges(op).filter(c => !equal(read(state, c.path), c.before) && !equal(read(state, c.path), c.after));
        // A manual counter correction can coincidentally equal a concurrent score's
        // after-value. Value equality alone would silently coalesce two distinct
        // effects (for example overriding one failed answer while scoring another).
        if (op.kind === 'change' && !linear) {
          for (const c of semanticChanges(op)) if (!bad.includes(c) && scored.some(score => !parents.has(score.causeId) && reviewEffectOverlap(c.path, score.action))) bad.push(c);
        }
        // Reviews commute with other reviews, but not with simultaneous manual progress/event edits.
        if (op.kind === 'review' && !linear) bad = semanticChanges(op).filter(c => writes.some(w => records.get(w.opId)?.kind !== 'review' && !parents.has(w.opId) && overlaps(w.path, c.path)));
        if (bad.length) {
          const causes = [...new Set([op.id, ...writes.filter(w => !parents.has(w.opId) && bad.some(c => overlaps(w.path, c.path))).map(w => w.opId)])].sort();
          conflicts.push({ opId: op.id, causes, paths: bad.map(c => copy(c.path)), reason: 'Concurrent field edit' }); continue;
        }
        try {
          state = op.kind === 'review' ? replayReview(state, op) : applyChanges(state, op.changes, false, true);
          if (op.kind === 'review') scored.push({ causeId: op.id, action: op.action });
          applied.push(op.id); for (const c of semanticChanges(op)) writes.push({ opId: op.id, path: c.path });
        } catch (e) { conflicts.push({ opId: op.id, causes: [op.id], paths: [], reason: e.message }); }
      }
      state.revision = seed.state.revision + applied.length;
      stateCheck(state); return { state, applied, conflicts };
    }
    function eventEvidence(op) { return op.changes.find(c => c.path.length === 2 && c.path[0] === 'events' && c.path[1].id === op.action.eventId)?.after.value; }
    function reviewEffectOverlap(path, action) {
      return overlaps(path, ['entries', { id: action.id }, 'progress', action.mode])
        || overlaps(path, ['events', { id: action.eventId }]);
    }
    function replayReview(state, op) {
      const existing = state.events.find(e => e.id === op.action.eventId);
      if (existing) {
        const evidence = event => { const result = copy(event); delete result.prevProgress; delete result.prevIntervalDays; return result; };
        if (equal(evidence(existing), evidence(eventEvidence(op)))) return state;
        throw new Error('Review event id collides with different evidence');
      }
      const next = { ...state, entries: [...state.entries], events: [...state.events] }, action = op.action;
      const index = next.entries.findIndex(e => e.id === action.id), entry = index >= 0 ? copy(next.entries[index]) : null;
      if (!entry) throw new Error('Review word was removed');
      next.entries[index] = entry;
      const old = entry.progress[action.mode];
      if (!action.supplemental) entry.progress[action.mode] = { ...(action.scheduler === 'cycle-day-v3' ? Core.scheduleDay : action.scheduler === 'cycle-v2' ? Core.scheduleCycle : Core.schedule)(old, action.grade, action.at), reviews: (old?.reviews || 0) + 1,
        correct: (old?.correct || 0) + Number(action.correct), lapses: (old?.lapses || 0) + Number(!action.correct) };
      if (['cycle-v2', 'cycle-day-v3'].includes(action.scheduler)) next.schema = 2;
      const original = eventEvidence(op);
      if (!original) throw new Error('Review event evidence absent');
      const event = copy(original);
      if (!action.correct) { event.prevIntervalDays = old?.intervalDays || 0; event.prevProgress = old ? copy(old) : null; }
      next.events.push(event); next.revision = state.revision + 1; return next;
    }
    const result = replay(ordered, true);
    const referenced = new Set(available.flatMap(op => op.parents));
    const heads = available.filter(op => !referenced.has(op.id)).map(op => op.id).sort();
    return { ...result, heads: heads.length ? heads : [seed.id], pending: [...records.values()].filter(op => missing.get(op.id).size).map(op => ({ opId: op.id, reason: 'Missing causal parent', missing: [...missing.get(op.id)].sort() })).sort((a, b) => a.opId < b.opId ? -1 : 1), rejected: [] };
  }
  return { canonical, equal: (a, b) => { checkJSON(a); checkJSON(b); return equal(a, b); }, makeSeed, makeOperation, makeResolution, materialize };
});





},
"./sync-host.js":function(module,exports,require){





'use strict';
// Public Obsidian Vault APIs + Web APIs only. No sync-service or filesystem internals.
const Core = require('./core.js');
const Journal = require('./sync-core.js');
const ROOT = '90-助手区/单词插件/学习数据';
const PREFIX = '# 英语学习同步记录\n\n<!-- word-workbench-journal-v1: immutable -->\n\n```json\n';
const SUFFIX = '\n```\n';
const names = /^(seed-[a-f0-9]{64}|op-[a-f0-9]{32}|resolve-[a-f0-9]{32})\.md$/;
const clone = value => Core.clone(value);
function encode(record) { return PREFIX + JSON.stringify(record) + SUFFIX; }
function decode(text) {
  if (typeof text !== 'string' || !text.startsWith(PREFIX) || !text.endsWith(SUFFIX)) throw new Error('同步记录不完整或被编辑，原文件未覆盖');
  const record = JSON.parse(text.slice(PREFIX.length, -SUFFIX.length));
  if (!record || typeof record !== 'object') throw new Error('同步记录格式无效');
  return record;
}
function randomId(prefix) {
  if (!globalThis.crypto?.getRandomValues) throw new Error('当前环境缺少安全随机数；未写入同步记录');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return prefix + Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}
async function seedId(state) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') throw new Error('当前环境缺少 Web Crypto；未启用日志');
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(Journal.canonical(state)));
  return 'seed-' + Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}
// In legacy mode accept only provably additive snapshots. Revision alone is NOT causality.
function safeLegacySuccessor(current, incoming) {
  try {
    const known = new Map(current.events.map(event => [event.id, event]));
    for (const event of current.events) if (!incoming.events.some(row => Journal.equal(row, event))) return false;
    let expected = clone(current);
    for (const event of incoming.events) if (!known.has(event.id)) {
      expected = Core.review(expected, { id: event.entryId, mode: event.mode, correct: event.correct,
        typed: event.typed, grade: event.grade ?? (event.correct ? 3 : 1), eventId: event.id, at: event.at,
        ...(['cycle-v2', 'cycle-day-v3'].includes(event.scheduler) ? { scheduler: event.scheduler, supplemental: event.supplemental, explicitForget: event.explicitForget } : {}) });
    }
    const contains = (old, next, key = '') => {
      if (key === 'revision') return true;
      if (Journal.equal(old, next)) return true;
      if (Array.isArray(old) && Array.isArray(next)) return old.every(row => next.some(value => Journal.equal(row, value)));
      if (old && next && typeof old === 'object' && typeof next === 'object' && !Array.isArray(old) && !Array.isArray(next))
        return Object.keys(old).every(k => Object.prototype.hasOwnProperty.call(next, k) && contains(old[k], next[k], k));
      return false;
    };
    return incoming.revision >= current.revision && contains(expected, incoming);
  } catch (_) { return false; }
}
class SyncHost {
  constructor(plugin, options = {}) {
    this.plugin = plugin; this.vault = plugin.app.vault;
    this.store = options.store ?? globalThis.localStorage;
    this.key = 'word-workbench-journal-v1:' + (this.vault.getName?.() || 'Study');
    this.mode = 'legacy'; this.issue = ''; this.seed = null; this.records = []; this.result = null;
    this.cache = new Map(); this.seen = new Map(); this.dirty = new Set(); this.pendingWrite = null;
    this.receipts = new Map(); this.queue = Promise.resolve(); this.timer = null; this.closed = false;
    this.notify = options.notify || (() => {});
  }
  enqueue(fn) {
    const job = this.queue.then(() => { if (this.closed) throw new Error('插件已关闭，未继续保存'); return fn(); });
    this.queue = job.catch(() => {}); return job;
  }
  async initialize(raw) {
    this.legacy = raw == null ? null : clone(Core.validateState(raw));
    this.plugin.state = this.legacy == null ? Core.freshState() : clone(this.legacy);
    try { await this._refresh(); } catch (error) { this.issue = error.message; }
  }
  checkpoint() {
    if (!this.store || typeof this.store.getItem !== 'function' || typeof this.store.setItem !== 'function')
      throw new Error('无法使用本机检查点存储；未启用日志');
    const text = this.store.getItem(this.key);
    if (text == null) return null;
    const value = JSON.parse(text);
    if (!value || typeof value.root !== 'string' || !Array.isArray(value.heads)) throw new Error('本机同步检查点损坏，未自动重置');
    return value;
  }
  saveCheckpoint(root, heads) { this.checkpoint(); this.store.setItem(this.key, JSON.stringify({ root, heads })); }
  files() {
    return this.vault.getFiles().filter(file => file.path.startsWith(ROOT + '/')).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }
  stamp(file) { return [file.path, file.stat?.mtime, file.stat?.size].join('|'); }
  async scan() {
    const files = this.files(), stamps = files.map(file => this.stamp(file)), records = [], texts = new Map();
    for (const file of files) {
      const name = file.path.slice(ROOT.length + 1);
      if (!names.test(name)) throw new Error('学习数据中有未知或冲突副本：' + name + '；请核对，未忽略');
      const stamp = this.stamp(file), old = this.cache.get(file.path);
      const text = old && old.stamp === stamp && !this.dirty.has(file.path) ? old.text : await this.vault.read(file);
      const record = decode(text);
      if (name !== record.id + '.md') throw new Error('同步记录编号与文件名不一致：' + name);
      if (record.kind === 'seed' && record.id !== await seedId(record.state)) throw new Error('同步基线校验不一致：' + name);
      if (this.seen.has(file.path) && this.seen.get(file.path) !== text) throw new Error('已接收的不可变记录被改写：' + name);
      texts.set(file.path, text); records.push(record); this.cache.set(file.path, { stamp, text });
    }
    if (!Journal.equal(stamps, this.files().map(file => this.stamp(file))))
      throw new Error('同步记录仍在到达，请稍后刷新；保留当前输入');
    for (const path of this.seen.keys()) if (!texts.has(path)) throw new Error('已接收的同步记录被删除或移动，未退回旧进度：' + path.slice(ROOT.length + 1));
    this.dirty.clear(); return { records, texts };
  }
  async raw() { const raw = await this.plugin.loadData(); return raw == null ? null : clone(Core.validateState(raw)); }
  async _refresh() {
    const raw = await this.raw(), scan = await this.scan();
    const seeds = scan.records.filter(record => record.kind === 'seed'), ops = scan.records.filter(record => record.kind !== 'seed');
    const checkpoint = this.store?.getItem ? this.checkpoint() : null;
    if (!seeds.length) {
      if (ops.length || checkpoint || this.mode === 'journal') throw new Error('同步基线尚未到达或已丢失；未退回旧数据');
      const next = raw == null ? Core.freshState() : clone(raw);
      if (!Journal.equal(next, this.plugin.state) && !safeLegacySuccessor(this.plugin.state, next))
        throw new Error('旧数据文件存在不能安全合并的变更，已保留当前输入和内存状态；未覆盖文件。请先核对两端记录');
      this.legacy = raw == null ? null : clone(raw); this.plugin.state = next; this.issue = ''; return;
    }
    if (seeds.length !== 1) throw new Error('出现多份不同学习基线，已保留全部记录；需要核对来源，不能自动选一份');
    const seed = seeds[0];
    if (checkpoint && checkpoint.root !== seed.id) throw new Error('同步基线与本机检查点不同，未替换进度');
    const ids = new Set(scan.records.map(record => record.id));
    if (checkpoint?.heads.some(id => !ids.has(id))) throw new Error('本机曾确认的最新记录尚未到达或丢失，未退回旧进度');
    if (raw != null && !Journal.equal(raw, seed.state)) throw new Error('旧版 data.json 与日志基线不同；可能有旧设备仍在保存。请先保留并核对旧文件，不会自动覆盖任一方');
    if (this.mode === 'legacy' && this.legacy != null && !Journal.equal(this.legacy, seed.state)) throw new Error('本机旧进度与收到的基线不同；未丢弃本机记录，请先核对');
    const result = Journal.materialize(seed, ops);
    if (result.pending?.length) throw new Error('同步记录缺少前置依赖，等待到齐后刷新；未加载半份进度');
    if (result.rejected?.length) throw new Error('同步记录不能安全应用：' + result.rejected[0].reason);
    this.saveCheckpoint(seed.id, result.heads);
    this.seed = seed; this.records = ops; this.result = result; this.mode = 'journal'; this.legacy = raw == null ? null : clone(raw);
    this.seen = scan.texts; this.plugin.state = Core.validateState(result.state);
    if (this.pendingWrite && ids.has(this.pendingWrite.record.id)) {
      if (this.pendingWrite.intent != null && result.applied.includes(this.pendingWrite.record.id))
        this.receipts.set(this.pendingWrite.intent, this.pendingWrite.record.id);
      this.pendingWrite = null;
    }
    this.issue = result.conflicts.length ? '存在真实修改冲突；双方原始变更都已保留，请在下方核对处理' : '';
  }
  updateUI() {
    // Saved-entry references need no external dictionary refresh.
    for (const leaf of this.plugin.app.workspace.getLeavesOfType('word-workbench-view')) {
      const ui = leaf.view?.ui;
      // Do not rebuild the active answer form under the learner's cursor/IME.
      if (ui?.onSyncUpdate) ui.onSyncUpdate();
    }
  }
  refresh() { return this.enqueue(async () => {
    try { await this._refresh(); } catch (error) { this.issue = error.message; }
    this.updateUI(); return this.info();
  }); }
  changed(file, oldPath) {
    for (const path of [typeof file === 'string' ? file : file?.path, oldPath]) if (path === ROOT || path?.startsWith(ROOT + '/')) this.dirty.add(path);
    if (!this.dirty.size || this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.refresh(); }, 300);
  }
  async ensureFolder() {
    let path = '';
    for (const part of ROOT.split('/')) {
      path = path ? path + '/' + part : part;
      const existing = this.vault.getAbstractFileByPath(path);
      if (existing && !Array.isArray(existing.children)) throw new Error('学习数据路径被同名文件占用：' + path);
      if (!existing) { try { await this.vault.createFolder(path); } catch (error) { if (!Array.isArray(this.vault.getAbstractFileByPath(path)?.children)) throw error; } }
    }
  }
  async writeOnce(record) {
    const path = ROOT + '/' + record.id + '.md', text = encode(record);
    let file = this.vault.getAbstractFileByPath(path);
    if (!file) {
      try { file = await this.vault.create(path, text); }
      catch (error) {
        file = this.vault.getAbstractFileByPath(path);
        if (!file) throw error;
      }
    }
    const actual = await this.vault.read(file);
    if (actual !== text) throw new Error('同步记录保存后不一致，未覆盖已有文件');
    this.dirty.add(path); return record;
  }
  enable() { return this.enqueue(async () => {
    await this._refresh();
    if (this.mode === 'journal') return this.info();
    if (this.issue) throw new Error(this.issue);
    this.checkpoint();
    // Probe actual writes (quota/private-mode can expose methods but deny setItem).
    this.store.setItem(this.key + ':probe', '1'); this.store.removeItem?.(this.key + ':probe');
    const state = clone(this.plugin.state), id = await seedId(state), seed = Journal.makeSeed(state, id);
    await this.ensureFolder(); await this.writeOnce(seed); await this._refresh(); this.updateUI(); return this.info();
  }); }
  transact(change, intent) { return this.enqueue(async () => {
    const token = intent === undefined ? null : Journal.canonical(clone(intent));
    if (this.receipts.has(token)) {
      await this._refresh();
      if (this.issue) throw new Error(this.issue);
      const id = this.receipts.get(token); this.receipts.delete(token);
      if (this.result?.applied.includes(id)) return this.plugin.state;
    }
    if (this.pendingWrite) {
      if (token == null || token !== this.pendingWrite.intent) throw new Error('上次保存结果尚未确认，请先重试同一操作；当前输入未丢弃');
      const pending = this.pendingWrite;
      await this.writeOnce(pending.record);
      await this._refresh();
      if (this.result?.conflicts.length || this.result?.rejected.length) throw new Error('上次记录已落盘但有冲突，请先处理');
      this.receipts.delete(token); this.pendingWrite = null; this.updateUI(); return this.plugin.state;
    }
    try { await this._refresh(); } catch (error) { this.issue = error.message; this.updateUI(); throw error; }
    if (this.issue) throw new Error(this.issue);
    const before = clone(this.plugin.state), after = clone(Core.validateState(change(clone(before))));
    const sameBefore = clone(before), sameAfter = clone(after); delete sameBefore.revision; delete sameAfter.revision;
    if (Journal.equal(sameBefore, sameAfter)) return this.plugin.state;
    if (this.mode === 'legacy') {
      await this.plugin.saveData(after); this.legacy = clone(after); this.plugin.state = after; this.updateUI(); return after;
    }
    const record = Journal.makeOperation(before, after, { id: randomId('op-'), root: this.seed.id,
      parents: this.result.heads, at: new Date().toISOString() });
    this.pendingWrite = { record, intent: token };
    try { await this.writeOnce(record); await this._refresh(); }
    catch (error) { this.issue = '保存结果待确认：' + error.message + '；请重试同一操作，不要重复新增'; throw error; }
    if (this.result.conflicts.length || this.result.rejected.length) throw new Error('记录已保存但发现冲突，请核对后处理；不要重复提交');
    this.receipts.delete(token); this.pendingWrite = null; this.updateUI(); return this.plugin.state;
  }); }
  resolve(target, choice, expectedToken) { return this.enqueue(async () => {
    if (this.pendingWrite) throw new Error('请先重试并确认上次保存，再处理冲突');
    await this._refresh();
    if (!this.seed || !this.result.conflicts.some(conflict => conflict.opId === target)) throw new Error('该冲突已变化，请刷新后重新核对');
    const current = this.info().conflicts.find(conflict => conflict.opId === target);
    if (!expectedToken || current.token !== expectedToken) throw new Error('冲突内容已更新，请重新展开核对，不会应用旧选择');
    const record = Journal.makeResolution({ id: randomId('resolve-'), root: this.seed.id, parents: this.result.heads,
      at: new Date().toISOString(), target, choice });
    const preview = Journal.materialize(this.seed, [...this.records, record]);
    if (preview.conflicts.some(conflict => conflict.opId === record.id))
      throw new Error('这个选择不能安全应用，可能覆盖并发作答或依赖未解决冲突；未写入选择。请先保留已合入版本，再重新核对修改');
    await this.writeOnce(record); await this._refresh(); this.updateUI(); return this.info();
  }); }
  info() {
    const conflicts = this.result?.conflicts || [];
    const atPath = path => {
      let value = this.plugin.state;
      for (const key of path) {
        if (typeof key === 'string') { if (!value || !Object.prototype.hasOwnProperty.call(value, key)) return { exists: false }; value = value[key]; }
        else { if (!Array.isArray(value)) return { exists: false }; value = value.find(row => row.id === key.id); if (value === undefined) return { exists: false }; }
      }
      return { exists: true, value: clone(value) };
    };
    return { mode: this.mode, root: ROOT, issue: this.issue, pendingWrite: Boolean(this.pendingWrite),
      records: this.records.length, conflicts: conflicts.map(conflict => {
        const record = clone(this.records.find(record => record.id === conflict.opId) || {});
        const comparison = (record.changes || []).map(change => ({ path: change.path, base: change.before, current: atPath(change.path), incoming: change.after }));
        return { ...clone(conflict), record, comparison, token: Journal.canonical({ conflict, comparison }) };
      }),
      localOnly: true, rollbackWarning: this.mode === 'journal' };
  }
  close() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
}
module.exports = { SyncHost, ROOT, encode, decode, safeLegacySuccessor, seedId };






},
"./sync-ui.js":function(module,exports,require){




'use strict';
// Status-only updates leave the learner's active DOM, IME, drafts and queue intact.
function mount(root, host) {
  if (!host.syncInfo) return;
  root.querySelector?.('.ww-sync-panel')?.remove();
  const doc = root.ownerDocument, info = host.syncInfo();
  const panel = doc.createElement('details'); panel.className = 'ww-sync-panel';
  Object.assign(panel.style, { padding: '8px 10px', marginBottom: '10px', border: '1px solid var(--background-modifier-border, #ddd)', borderRadius: '8px', fontSize: '12px' });
  panel.open = Boolean(info.issue || info.pendingWrite); panel.style.overflowWrap = 'anywhere';
  panel.setAttribute('aria-label', '学习数据同步');
  const text = (tag, value, parent = panel) => { const node = doc.createElement(tag); node.textContent = value; parent.appendChild(node); return node; };
  const status = text('summary', info.issue || (info.mode === 'journal' ? '同步 · 本机已合入 ' + info.records + ' 条变更' : '同步 · 旧数据模式（可启用记录合并）'));
  status.setAttribute('role', info.issue ? 'alert' : 'status');
  const actions = doc.createElement('div'); actions.className = 'ww-actions'; panel.appendChild(actions);
  const action = (label, fn, parent = actions) => {
    const button = text('button', label, parent); button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await fn(); mount(root, host); }
      catch (error) { status.textContent = error.message; status.setAttribute('role', 'alert'); }
      finally { button.disabled = false; }
    }); return button;
  };
  action('重新检查本机记录', () => host.refreshSync());
  if (info.mode === 'legacy' && !info.issue) {
    const confirm = text('details', ''); text('summary', '启用记录同步', confirm);
    text('p', '将现有进度原样写成一次基线，之后仅新增不可变变更文件，不再用旧 data.json 保存新进度。所有使用设备都须先更新本候选；请等当前 Sync 收发完成后启用，不要两端各自从不同旧进度启用。不会修改 Sync 设置。', confirm);
    action('确认启用（保留旧文件）', () => host.enableSync(), confirm);
  }
  if (info.pendingWrite) text('p', '上次保存结果待确认：请保持原输入，重试同一个保存按钮；不会另建第二条记录。');
  for (const conflict of info.conflicts) {
    const details = text('details', ''); text('summary', '核对冲突 · ' + conflict.opId, details);
    const reason = ({ 'Concurrent field edit': '同一字段在两端被不同修改', 'Review word was removed': '词条已被改名或移除，不能猜测对应关系',
      'Unresolved causal parent': '此变更依赖的早先冲突尚未处理',
      'Incoming edit would overwrite a concurrent review; keep current or reapply the edit after merging': '此修改会覆盖并发作答，请保留当前记录并在合并后重新核对修改',
      'Failed resolution cannot be force-applied; resolve its original edit': '不能强制采用失败的选择，请回到原始修改处理',
      'Resolution overlaps an unobserved operation': '作出选择后又收到新修改，需要重新核对'
    })[conflict.reason] || conflict.reason;
    if (reason) text('p', '拦截原因：' + reason, details);
    text('p', '双方原始变更都保留在日志中。下面的“当前”是已经合入的版本，“变更后”是本次被拦下的版本；选择对整条变更生效。', details);
    const labels = { settings: '设置', dailyNewLimit: '每轮卡片上限', ignoreCase: '忽略大小写', entries: '词条', materials: '素材',
      events: '作答', phonetic: '音标', senses: '义项', acceptedAnswers: '可接受答案', progress: '排期', recognition: '认词', spelling: '默写',
      note: '提醒', source: '来源', english: '英文', chinese: '中文', topic: '话题', version: '版本', updatedAt: '更新时间' };
    const show = slot => !slot?.exists ? '（无此项）' : typeof slot.value === 'string' ? slot.value : typeof slot.value === 'boolean' ? (slot.value ? '是' : '否') : JSON.stringify(slot.value, null, 2);
    for (const change of conflict.comparison || []) {
      text('strong', change.path.map(key => typeof key === 'string' ? labels[key] || key : key.id).join(' / '), details);
      text('p', '原值：' + show(change.base), details);
      text('p', '当前：' + show(change.current), details);
      text('p', '此变更：' + show(change.incoming), details);
    }
    const raw = text('details', '', details); text('summary', '技术明细', raw);
    const pre = text('pre', JSON.stringify(conflict.record, null, 2), raw);
    pre.style.whiteSpace = 'pre-wrap'; pre.style.overflowWrap = 'anywhere'; pre.style.maxHeight = '20rem'; pre.style.overflow = 'auto';
    action('采用此变更', () => host.resolveSync(conflict.opId, 'incoming', conflict.token), details);
    action('保留已合入版本', () => host.resolveSync(conflict.opId, 'current', conflict.token), details);
  }
  text('p', '这里只确认本机落盘与合并，不代表云端或另一设备已经收到。数据文件夹不可排除同步，也不要手改、移动或删除记录。');
  if (info.rollbackWarning) text('p', '日志启用后不能直接降级旧版：旧 data.json 不含之后的新进度，须先停止两端写入并导出核对。');
  if (root.firstChild) root.insertBefore(panel, root.firstChild); else root.appendChild(panel);
}
module.exports = { mount };





},
"./review-aids.js":function(module,exports,require){


'use strict';
// Display-only: never infer a new schedule, write a score, or alter dueAt.
function localDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}
function schedulingInfo(progress, now = new Date()) {
  const title = '显示本方向已保存的排期，日期与时间按本机时区；保存完成后才更新，不修改排期。';
  if (progress == null) return { text: '下次复习：未开始（本方向尚无排期）', title };
  if (typeof progress.dueAt !== 'string' || !localDateTime(progress.dueAt))
    return { text: '下次复习：排期无效，请核对原数据', title };
  const due = new Date(progress.dueAt), time = localDateTime(due);
  if (due.getTime() <= new Date(now).getTime()) return {
    text: '下次复习：' + (progress.intervalDays === 0 ? '可立即重刷' : '已到期') + ' · ' + time + '（本机时间）', title
  };
  return { text: '下次复习：' + time + '（本机时间）', title };
}
module.exports = { localDateTime, schedulingInfo };



},
"./cycle-scheduler.js":function(module,exports,require){


(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CycleScheduler = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 'cycle-v2';
  const LADDER = Object.freeze([1, 3, 7, 14, 30, 60, 120, 240, 365]);
  const DAY = 86400000;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const positive = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const days = n => positive(n) ? clamp(Math.floor(n), 1, 365) : 1;

  // Reject ambiguous/local dates and impossible calendar dates instead of silently rolling over.
  function timestamp(value, name) {
    if (typeof value !== 'string') throw new TypeError(name + ' must be an ISO timestamp');
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!m) throw new RangeError(name + ' must include a timezone');
    const [, y, mo, d, h, mi, s, , zone] = m;
    const year = Number(y), month = Number(mo), day = Number(d);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59 ||
        (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59))) {
      throw new RangeError(name + ' is not a valid timestamp');
    }
    const time = Date.parse(value);
    if (!Number.isFinite(time)) throw new RangeError(name + ' is not a valid timestamp');
    return time;
  }

  function schedule(old, grade, at = new Date().toISOString()) {
    if (!Number.isInteger(grade) || grade < 1 || grade > 4) throw new RangeError('grade must be 1, 2, 3 or 4');
    if (old != null && (typeof old !== 'object' || Array.isArray(old))) throw new TypeError('old must be an object or null');
    const now = timestamp(at, 'at');
    const state = old || {};
    const priorDue = state.dueAt == null ? null : timestamp(state.dueAt, 'old.dueAt');
    // Early success is metadata-only: preserve even legacy zero intervals and extension fields.
    if (grade >= 3 && priorDue !== null && priorDue > now) {
      return { ...state, lastGrade: grade, scheduler: VERSION };
    }
    const hasInterval = positive(state.intervalDays);
    const interval = days(state.intervalDays);
    const ease = positive(state.ease) ? state.ease : 2.5;
    // Legacy cards may have only intervalDays/dueAt. Invalid stored numeric fields are repaired.
    const repetitions = Number.isSafeInteger(state.repetitions) && state.repetitions >= 0
      ? state.repetitions : hasInterval ? (state.intervalDays > 1 ? 2 : 1) : 0;
    const relearning = state.relearning === true;
    const resume = clamp(days(state.resumeDays), 1, 7);
    const result = { dueAt: '', intervalDays: interval, ease, repetitions, lastGrade: grade, scheduler: VERSION };
    if (relearning) Object.assign(result, { relearning: true, resumeDays: resume });

    let next;
    if (grade === 1) {
      next = 1;
      result.relearning = true;
      result.resumeDays = clamp(Math.floor((relearning ? resume : interval) / 2), 1, 7);
    } else if (grade === 2) {
      next = relearning ? 1 : Math.max(1, Math.floor((hasInterval ? state.intervalDays : 1) / 2));
    } else if (relearning) {
      next = resume;
      delete result.relearning;
      delete result.resumeDays;
    } else {
      const first = hasInterval ? LADDER.findIndex(n => n > interval) : 0;
      const index = first < 0 ? LADDER.length - 1 : Math.min(first + (grade === 4 ? 1 : 0), LADDER.length - 1);
      next = LADDER[index];
      result.repetitions = Math.min(Number.MAX_SAFE_INTEGER, repetitions + 1);
    }
    result.intervalDays = clamp(next, 1, 365);
    let due = now + result.intervalDays * DAY;
    // A failed/uncertain early review may shorten but never postpone an existing future due time.
    if (grade <= 2 && priorDue !== null && priorDue > now) due = Math.min(due, priorDue);
    result.dueAt = new Date(due).toISOString();
    return result;
  }

  return Object.freeze({ VERSION, LADDER, schedule });
});



},
"./cycle-queue.js":function(module,exports,require){


(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.CycleQueue = factory();
})(function () {
  'use strict';
  function shuffle(rows, rand) {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
    return result;
  }
  function queue(state, mode, scope, now = new Date(), rand = Math.random) {
    if (!['combined', 'spelling', 'recognition'].includes(mode) || !['new', 'due'].includes(scope)) throw new Error('学习队列类型无效');
    const time = now.getTime(); if (!Number.isFinite(time)) throw new Error('学习时间无效');
    const modes = mode === 'combined' ? ['recognition', 'spelling'] : [mode];
    if (scope === 'new') {
      const words = state.entries.filter(entry => modes.some(m => !entry.progress[m]))
        .sort((a, b) => String(a.firstSeen || '').localeCompare(String(b.firstSeen || '')) || a.word.localeCompare(b.word)).slice(0, 5);
      // Five distinct entries, not five cards. Mixed learning can contain up to ten cards.
      return shuffle(words, rand).flatMap(entry => modes.filter(m => !entry.progress[m]).map(m => ({ id: entry.id, mode: m })));
    }
    const cards = state.entries.flatMap(entry => modes.filter(m => entry.progress[m] && Date.parse(entry.progress[m].dueAt) <= time)
      .map(m => ({ id: entry.id, mode: m, due: entry.progress[m].dueAt })))
      .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id) || a.mode.localeCompare(b.mode));
    const limit = Number.isSafeInteger(state.settings?.dailyNewLimit) && state.settings.dailyNewLimit >= 0 ? state.settings.dailyNewLimit : 20;
    return shuffle(limit ? cards.slice(0, limit) : cards, rand).map(({ id, mode }) => ({ id, mode }));
  }
  return { queue };
});



},
"./mixed-queue.js":function(module,exports,require){

(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else globalThis.MixedQueue = factory(globalThis.DayScheduler);
})(function (Day) {
  'use strict';

  function shuffle(rows, rand) {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const value = rand();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error('随机数必须在 [0, 1) 内');
      const j = Math.floor(value * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  // Random topological ordering, with backtracking rather than an unreliable
  // greedy shuffle/repair. At most 10 words / 20 cards, each with one predecessor.
  function arrange(cards, rand) {
    if (!cards.length) return [];
    const predecessors = cards.map(card => card.mode === 'spelling'
      ? cards.findIndex(other => other.id === card.id && other.mode === 'recognition') : -1);
    const bothCohorts = new Set(cards.map(card => card.cohort)).size === 2;
    const requiredSwitches = bothCohorts && cards.length >= 3 ? 2 : 0;
    const full = (1 << cards.length) - 1;
    let visits = 0;
    function solve(allowAdjacent) {
      const failed = new Set();
      function visit(mask, last, switches) {
        if (++visits > 5000) return null;
        if (mask === full) return switches >= requiredSwitches ? [] : null;
        const key = `${mask}:${last}:${switches}`;
        if (failed.has(key)) return null;
        let choices = shuffle(cards.map((_, i) => i).filter(i => !(mask & (1 << i))
          && (predecessors[i] < 0 || (mask & (1 << predecessors[i])))
          && (allowAdjacent || last < 0 || cards[i].id !== cards[last].id)), rand);
        // Prefer interleaving cohorts, while randomizing within each choice set.
        if (last >= 0) choices = choices.filter(i => cards[i].cohort !== cards[last].cohort)
          .concat(choices.filter(i => cards[i].cohort === cards[last].cohort));
        for (const i of choices) {
          const nextSwitches = Math.min(2, switches + (last >= 0 && cards[i].cohort !== cards[last].cohort ? 1 : 0));
          const tail = visit(mask | (1 << i), i, nextSwitches);
          if (tail !== null) return [cards[i], ...tail];
        }
        failed.add(key);
        return null;
      }
      return visit(0, -1, 0);
    }
    const result = solve(false);
    if (result) return result;
    // Bounded constructive fallback: first card of each word, then second cards.
    // Interleave word cohorts starting with the larger pool. This avoids a search
    // explosion even for adversarial RNG; only one distinct word must be adjacent.
    const words = [];
    for (const card of cards) {
      let word = words.find(row => row[0].id === card.id);
      if (!word) { word = []; words.push(word); }
      word.push(card);
    }
    const fresh = shuffle(words.filter(row => row[0].cohort === 'new'), rand);
    const review = shuffle(words.filter(row => row[0].cohort === 'review'), rand);
    const ordered = [];
    let next = fresh.length >= review.length ? fresh : review;
    while (fresh.length || review.length) {
      if (!next.length) next = next === fresh ? review : fresh;
      ordered.push(next.pop());
      next = next === fresh ? review : fresh;
    }
    let seconds = shuffle(ordered.filter(row => row.length === 2).map(row => row[1]), rand);
    if (seconds.length && seconds[0].id === ordered[ordered.length - 1][0].id && ordered.length > 1) {
      if (seconds.length > 1) [seconds[0], seconds[1]] = [seconds[1], seconds[0]];
      else ordered.unshift(ordered.pop());
    }
    return ordered.map(row => row[0]).concat(seconds);
  }

  /**
   * Pure snapshot queue: scope filters DIRECTIONS, not whole entries.
   * new = missing progress; due = existing, valid due learning day <= today's
   * learning day (local 04:00 boundary); mixed = both.
   * Cohort is fixed by any missing direction in the selected mode (even in due
   * scope). Future/invalid schedules are never brought forward. No state writes.
   */
  function queue(state, mode, scope = 'mixed', now = new Date(), rand = Math.random, groupSize = 5) {
    if (!['combined', 'recognition', 'spelling'].includes(mode)
      || !['mixed', 'new', 'due'].includes(scope)) throw new Error('学习队列类型无效');
    if (groupSize !== 5 && groupSize !== 10) throw new Error('每组词数只能为 5 或 10');
    const time = now instanceof Date ? now.getTime() : NaN;
    if (!Number.isFinite(time)) throw new Error('学习时间无效');
    if (typeof rand !== 'function') throw new Error('随机数生成器无效');
    const modes = mode === 'combined' ? ['recognition', 'spelling'] : [mode];
    const candidates = [];
    const seen = new Set();
    for (const entry of state.entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const progress = entry.progress || {};
      const cohort = modes.some(m => !progress[m]) ? 'new' : 'review';
      const directions = modes.filter(m => !progress[m] ? scope !== 'due'
        : scope !== 'new' && Number.isFinite(Date.parse(progress[m].dueAt)) && Day.isDue(progress[m], now));
      if (!directions.length) continue;
      const due = Math.min(...directions.filter(m => progress[m]).map(m => Date.parse(progress[m].dueAt)));
      candidates.push({ entry, directions, cohort, due });
    }
    const tie = (a, b) => String(a.entry.word || '').localeCompare(String(b.entry.word || ''))
      || String(a.entry.id).localeCompare(String(b.entry.id));
    const fresh = candidates.filter(c => c.cohort === 'new').sort((a, b) =>
      String(a.entry.firstSeen || '').localeCompare(String(b.entry.firstSeen || '')) || tie(a, b));
    const review = candidates.filter(c => c.cohort === 'review').sort((a, b) => a.due - b.due || tie(a, b));
    let selected;
    if (scope === 'mixed') {
      const newQuota = groupSize === 5 ? 3 : 5;
      const newCount = Math.min(fresh.length, newQuota);
      const reviewCount = Math.min(review.length, groupSize - newQuota);
      selected = fresh.slice(0, newCount).concat(review.slice(0, reviewCount));
      const remaining = groupSize - selected.length;
      selected = selected.concat(fresh.slice(newCount, newCount + remaining));
      selected = selected.concat(review.slice(reviewCount, reviewCount + groupSize - selected.length));
    } else {
      // Due-only prioritizes due dates irrespective of the frozen cohort label.
      selected = scope === 'due' ? candidates.sort((a, b) => a.due - b.due || tie(a, b)).slice(0, groupSize)
        : fresh.slice(0, groupSize);
    }
    const cards = selected.flatMap(c => c.directions.map(direction => ({ id: c.entry.id, mode: direction, cohort: c.cohort })));
    return arrange(cards, rand);
  }
  return { queue };
});


},
"./group-session.js":function(module,exports,require){

(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.GroupSession = factory();
})(function () {
  'use strict';
  function learningDay(value = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error('学习日期无效');
    if (date.getHours() < 4) date.setDate(date.getDate() - 1);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }
  // Display-only regrouping: old event.day/firstSeen and all stored data stay intact.
  function todayStats(state, date = new Date()) {
    const day = learningDay(date), events = state.events.filter(event => {
      const at = new Date(event.at);
      return Number.isFinite(at.getTime()) && learningDay(at) === day;
    });
    return { day, words: state.entries.length, reviewed: new Set(events.map(event => event.entryId)).size,
      attempts: events.length, correct: events.filter(event => event.correct).length };
  }
  function create(state, queue) {
    const words = new Map();
    for (const item of queue) {
      const entry = state.entries.find(entry => entry.id === item.id);
      if (!entry) continue;
      if (!words.has(item.id)) words.set(item.id, { id: item.id, word: entry.word,
        cohort: item.cohort || (!entry.progress[item.mode] ? 'new' : 'review'), modes: new Set(), answered: new Set(), first: new Map() });
      words.get(item.id).modes.add(item.mode);
    }
    return { words, events: new Map(), corrections: new Set() };
  }
  function record(group, attempt) {
    if (!group || group.events.has(attempt.eventId)) return;
    const row = group.words.get(attempt.id);
    if (!row) return;
    const saved = { id: attempt.id, mode: attempt.mode, correct: attempt.correct, grade: attempt.grade,
      supplemental: Boolean(attempt.supplemental) };
    group.events.set(attempt.eventId, saved); row.answered.add(saved.mode);
    if (!saved.supplemental && !row.first.has(saved.mode)) row.first.set(saved.mode, saved);
  }
  function correct(group, eventId) {
    if (group?.events.has(eventId)) group.corrections.add(eventId);
  }
  function remap(group, oldId, newId) {
    if (!group || oldId === newId || !group.words.has(oldId)) return;
    const row = group.words.get(oldId); group.words.delete(oldId); row.id = newId; group.words.set(newId, row);
    for (const event of group.events.values()) if (event.id === oldId) event.id = newId;
  }
  function summarize(group) {
    const result = { plannedWords: group?.words.size || 0, completedWords: 0, newWords: 0, reviewWords: 0,
      recognition: { 1: 0, 2: 0, 3: 0, 4: 0 }, spellingCorrect: 0, spellingTotal: 0,
      supplements: 0, corrections: group?.corrections.size || 0, savedAttempts: group?.events.size || 0, needs: [] };
    if (!group) return result;
    for (const row of group.words.values()) {
      if ([...row.modes].every(mode => row.answered.has(mode))) {
        result.completedWords++; result[row.cohort === 'new' ? 'newWords' : 'reviewWords']++;
      }
      let needs = false;
      for (const [mode, event] of row.first) {
        if (mode === 'recognition') { result.recognition[event.grade]++; if (event.grade <= 2) needs = true; }
        if (mode === 'spelling') { result.spellingTotal++; result.spellingCorrect += Number(event.correct); if (!event.correct) needs = true; }
      }
      if (needs) result.needs.push(row.word);
    }
    result.supplements = [...group.events.values()].filter(event => event.supplemental).length;
    return result;
  }
  return { learningDay, todayStats, create, record, correct, remap, summarize };
});


},
"./day-scheduler.js":function(module,exports,require){

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DayScheduler = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 'cycle-day-v3';
  const LADDER = Object.freeze([1, 3, 7, 14, 30, 60, 120, 240, 365]);
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const positive = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const days = n => positive(n) ? clamp(Math.floor(n), 1, 365) : 1;
  function timestamp(value, name) {
    if (typeof value !== 'string') throw new TypeError(name + ' must be an ISO timestamp');
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!m) throw new RangeError(name + ' must include a timezone');
    const [, y, mo, d, h, mi, s, , zone] = m;
    const year = Number(y), month = Number(mo), day = Number(d);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59
      || (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59))) throw new RangeError(name + ' is not a valid timestamp');
    const time = Date.parse(value);
    if (!Number.isFinite(time)) throw new RangeError(name + ' is not a valid timestamp');
    return time;
  }
  function dateOf(value, name) {
    const time = value instanceof Date ? value.getTime() : timestamp(value, name);
    if (!Number.isFinite(time)) throw new RangeError(name + ' is not a valid date');
    return new Date(time);
  }
  function startOfDay(value) {
    const date = dateOf(value, 'date');
    if (date.getHours() < 4) date.setDate(date.getDate() - 1);
    date.setHours(4, 0, 0, 0);
    return date;
  }
  function learningDay(date) {
    const value = startOfDay(date);
    return String(value.getFullYear()).padStart(4, '0') + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  }
  function isDue(progress, now = new Date()) {
    const today = learningDay(now);
    return progress != null && learningDay(dateOf(progress.dueAt, 'dueAt')) <= today;
  }
  function schedule(old, grade, at = new Date().toISOString()) {
    if (!Number.isInteger(grade) || grade < 1 || grade > 4) throw new RangeError('grade must be 1, 2, 3 or 4');
    if (old != null && (typeof old !== 'object' || Array.isArray(old))) throw new TypeError('old must be an object or null');
    const now = new Date(timestamp(at, 'at'));
    const state = old || {};
    if (state.scheduler != null && !['sm2-adapted-v1', 'cycle-v2', VERSION].includes(state.scheduler)) throw new Error('Unknown scheduler');
    const priorDue = state.dueAt == null ? null : new Date(timestamp(state.dueAt, 'old.dueAt'));
    const early = priorDue !== null && learningDay(priorDue) > learningDay(now);
    if (grade >= 3 && early) return { ...state, lastGrade: grade, scheduler: VERSION, lastReviewedAt: now.toISOString() };
    const hasInterval = positive(state.intervalDays);
    const interval = days(state.intervalDays);
    const ease = positive(state.ease) ? state.ease : 2.5;
    const repetitions = Number.isSafeInteger(state.repetitions) && state.repetitions >= 0
      ? state.repetitions : hasInterval ? (state.intervalDays > 1 ? 2 : 1) : 0;
    const relearning = state.relearning === true;
    const resume = clamp(days(state.resumeDays), 1, 7);
    const result = { dueAt: '', intervalDays: interval, ease, repetitions, lastGrade: grade, scheduler: VERSION, lastReviewedAt: now.toISOString() };
    if (relearning) Object.assign(result, { relearning: true, resumeDays: resume });
    let next;
    if (grade === 1) {
      next = 1; result.relearning = true;
      result.resumeDays = clamp(Math.floor((relearning ? resume : interval) / 2), 1, 7);
    } else if (grade === 2) next = relearning ? 1 : Math.max(1, Math.floor((hasInterval ? state.intervalDays : 1) / 2));
    else if (relearning) {
      next = resume; delete result.relearning; delete result.resumeDays;
    } else {
      const first = hasInterval ? LADDER.findIndex(n => n > interval) : 0;
      const index = first < 0 ? LADDER.length - 1 : Math.min(first + (grade === 4 ? 1 : 0), LADDER.length - 1);
      next = LADDER[index]; result.repetitions = Math.min(Number.MAX_SAFE_INTEGER, repetitions + 1);
    }
    result.intervalDays = clamp(next, 1, 365);
    let due = startOfDay(now);
    due.setDate(due.getDate() + result.intervalDays);
    due.setHours(4, 0, 0, 0);
    // An early lapse can shorten but never postpone the previous due learning day.
    if (grade <= 2 && early && learningDay(due) > learningDay(priorDue)) due = startOfDay(priorDue);
    result.dueAt = due.toISOString();
    return result;
  }
  return Object.freeze({ VERSION, learningDay, isDue, schedule });
});


},
"./online-dictionary.js":function(module,exports,require){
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

},
"./online-dictionary-host.js":function(module,exports,require){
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
    const job = Promise.resolve().then(() => requestUrl({ url: Dictionary.sourceUrl(query), method: 'GET', throw: false })).then(response => {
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

},
"./learning-visuals.js":function(module,exports,require){
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.WordWorkbenchLearningVisuals = factory();
})(function () {
  'use strict';
  // Read-only projections of the FINAL materialized state, never journal operations.
  // No storage, note reads, semantic inference, or network dependencies.
  const text = value => typeof value === 'string' ? value : '';
  const normalized = value => text(value).normalize('NFC').replace(/\r\n?/g, '\n').trim();
  const dayKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  function learningDay(value = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error('Invalid learning date');
    if (date.getHours() < 4) date.setDate(date.getDate() - 1);
    return dayKey(date);
  }
  function limit(value, fallback, max) {
    return Number.isInteger(value) ? Math.max(1, Math.min(max, value)) : fallback;
  }
  function heatmap(state, options = {}) {
    const now = new Date(options.now === undefined ? new Date() : options.now);
    if (!Number.isFinite(now.getTime())) throw new Error('Invalid current date');
    const weeks = limit(options.weeks, 12, 52), today = learningDay(now);
    // Calendar arithmetic, not fixed 24-hour offsets (device-local DST safe).
    const anchor = new Date(now); if (anchor.getHours() < 4) anchor.setDate(anchor.getDate() - 1);
    anchor.setHours(12, 0, 0, 0); anchor.setDate(anchor.getDate() - (weeks * 7 - 1));
    const days = [], lookup = new Map(), allWords = new Set();
    for (let i = 0; i < weeks * 7; i++) {
      const row = { day: dayKey(anchor), attempts: 0, words: 0, correct: 0 };
      days.push(row); lookup.set(row.day, { row, words: new Set() }); anchor.setDate(anchor.getDate() + 1);
    }
    const seen = new Set();
    const excluded = { invalid: 0, duplicate: 0, future: 0, outsideWindow: 0 };
    for (const event of Array.isArray(state?.events) ? state.events : []) {
      const at = typeof event?.at === 'string' ? Date.parse(event.at) : NaN;
      if (!event || !text(event.id) || !text(event.entryId) || !['recognition', 'spelling'].includes(event.mode)
        || typeof event.correct !== 'boolean' || !Number.isFinite(at)
        || (event.grade !== undefined && (![1, 2, 3, 4].includes(event.grade) || event.correct !== (event.grade !== 1)))
        || (event.explicitForget !== undefined && (typeof event.explicitForget !== 'boolean' || (event.explicitForget && event.correct)))
        || (event.mode === 'spelling' && !text(event.typed).trim() && event.explicitForget !== true)) { excluded.invalid++; continue; }
      // Core.review treats an already recorded event ID as a no-op, regardless of timestamp.
      if (seen.has(event.id)) { excluded.duplicate++; continue; } seen.add(event.id);
      if (at > now.getTime()) { excluded.future++; continue; }
      const bucket = lookup.get(learningDay(at));
      if (!bucket) { excluded.outsideWindow++; continue; }
      bucket.row.attempts++; bucket.row.correct += Number(event.correct);
      bucket.words.add(event.entryId); allWords.add(event.entryId);
    }
    for (const bucket of lookup.values()) bucket.row.words = bucket.words.size;
    return { days, weeks, today, startDay: days[0].day, endDay: today,
      totals: { attempts: days.reduce((n, d) => n + d.attempts, 0), words: allWords.size,
        activeDays: days.filter(d => d.attempts).length }, excluded,
      empty: !allWords.size,
      note: '按设备本地04:00划分学习日；每个有效作答ID计一次（含补练和明确点选忘记），不同词按entryId去重。仅统计当前物化events，不含旧评分、导入或判分更正次数；撤销以物化结果为准。次数不代表掌握程度。' };
  }
  function sourceEvidence(source) {
    if (typeof source === 'string') {
      const label = normalized(source);
      return label ? { key: 'text:' + label, label, kind: 'source-text', evidence: { text: source } } : null;
    }
    if (!source || typeof source !== 'object') return null;
    const path = normalized(source.path); if (!path) return null;
    const evidence = { path: source.path };
    for (const key of ['line', 'date']) if (typeof source[key] === 'string' || Number.isFinite(source[key])) evidence[key] = source[key];
    if (Array.isArray(source.originalLinks)) evidence.originalLinks = source.originalLinks.filter(value => typeof value === 'string').slice();
    return { key: 'path:' + path, label: path, kind: 'source-path', evidence };
  }
  function sourceGraph(state, options = {}) {
    const maxWords = limit(options.maxWords, 60, 60), maxSources = limit(options.maxSources, 20, 20);
    const entries = [], seen = new Set();
    for (const entry of Array.isArray(state?.entries) ? state.entries : []) {
      if (!entry || !text(entry.id) || !text(entry.word) || seen.has(entry.id)) continue;
      seen.add(entry.id); entries.push(entry);
    }
    entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const selected = entries.slice(0, maxWords), sources = new Map(), wordNodes = [], pending = [];
    selected.forEach((entry, index) => {
      const wordId = 'word:' + index;
      const senses = [], senseIds = new Set();
      for (const sense of Array.isArray(entry.senses) ? entry.senses : []) {
        if (!sense || !text(sense.id) || !text(sense.meaning) || senseIds.has(sense.id)) continue;
        senseIds.add(sense.id); senses.push({ id: sense.id, pos: text(sense.pos), meaning: sense.meaning });
      }
      wordNodes.push({ id: wordId, type: 'word', label: entry.word, entryId: entry.id, senses });
      const perWord = new Map();
      for (const source of Array.isArray(entry.sources) ? entry.sources : []) {
        const found = sourceEvidence(source); if (!found) continue;
        if (!sources.has(found.key)) sources.set(found.key, { ...found, words: new Set() });
        sources.get(found.key).words.add(wordId);
        if (!perWord.has(found.key)) perWord.set(found.key, []);
        const evidence = perWord.get(found.key), encoded = JSON.stringify(found.evidence);
        if (!evidence.some(row => JSON.stringify(row) === encoded)) evidence.push(found.evidence);
      }
      for (const [key, evidence] of perWord) pending.push({ from: wordId, key, evidence });
    });
    const chosen = [...sources.values()].sort((a, b) => b.words.size - a.words.size || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, maxSources);
    const sourceIds = new Map(chosen.map((source, index) => [source.key, 'source:' + index]));
    const nodes = [...wordNodes, ...chosen.map(source => ({ id: sourceIds.get(source.key), type: 'source',
      label: source.label, sourceKind: source.kind, ...(source.kind === 'source-path' ? { path: source.label } : {}) }))];
    const edges = pending.filter(edge => sourceIds.has(edge.key)).map(edge => ({ from: edge.from, to: sourceIds.get(edge.key), type: 'same-source', evidence: edge.evidence }));
    const omittedWords = Math.max(0, entries.length - selected.length), omittedSources = Math.max(0, sources.size - chosen.length);
    return { nodes, edges, empty: !wordNodes.length, truncated: Boolean(omittedWords || omittedSources), omittedWords, omittedSources,
      limits: { maxWords, maxSources },
      note: '词—来源二分图；连线只表示同一来源文件或相同来源文本，不表示同义、知识依赖或掌握情况。义项ID只在所属词内展示；不推断跨词语义。未读取来源正文，孤点保留。截限按词ID排序，来源优先显示关联词较多者。' };
  }
  return { learningDay, heatmap, sourceGraph };
});

},
"./word-network.js":function(module,exports,require){
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.WordWorkbenchWordNetwork = factory();
})(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  // Bounded, deterministic spring/charge simulation. Only the local position copies
  // are changed; graph nodes, edges and their evidence remain untouched.
  function layout(nodes, edges) {
    nodes.forEach((n, i) => {
      const angle = i * 2.399963229728653, r = 28 + 23 * Math.sqrt(i);
      n.x = Math.cos(angle) * r; n.y = Math.sin(angle) * r;
      n.vx = 0; n.vy = 0;
    });
    for (let step = 0; step < 320; step++) {
      const forces = nodes.map(n => ({ x: -n.x * 0.009, y: -n.y * 0.009 }));
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i].x - nodes[j].x, dy = nodes[i].y - nodes[j].y;
        const distance = Math.max(10, Math.hypot(dx, dy));
        const force = Math.min(12, 1900 / (distance * distance));
        const fx = dx / distance * force, fy = dy / distance * force;
        forces[i].x += fx; forces[i].y += fy;
        forces[j].x -= fx; forces[j].y -= fy;
      }
      edges.forEach(e => {
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y;
        const distance = Math.max(1, Math.hypot(dx, dy));
        const force = (distance - 90) * 0.022;
        const fx = dx / distance * force, fy = dy / distance * force;
        forces[e.a.index].x += fx; forces[e.a.index].y += fy;
        forces[e.b.index].x -= fx; forces[e.b.index].y -= fy;
      });
      nodes.forEach((n, i) => {
        n.vx = (n.vx + forces[i].x) * 0.7; n.vy = (n.vy + forces[i].y) * 0.7;
        n.x += clamp(n.vx, -9, 9); n.y += clamp(n.vy, -9, 9);
      });
    }
    nodes.forEach(n => { n.initialX = n.x; n.initialY = n.y; });
  }

  function mount(parent, graph, options = {}) {
    const doc = parent.ownerDocument, win = doc.defaultView;
    const root = doc.createElement('div'); root.className = 'ww-word-network';
    parent.appendChild(root);
    const listeners = [], pointers = new Map();
    let dead = false, gesture = null, selected = null, sized = false, width = 760, height = 400;
    let scale = 1, tx = width / 2, ty = height / 2;
    const listen = (el, type, fn, opts) => {
      el.addEventListener(type, fn, opts);
      listeners.push(() => el.removeEventListener(type, fn, opts));
    };
    function svgEl(tag, attrs, into, value) {
      const el = doc.createElementNS(NS, tag);
      Object.keys(attrs || {}).forEach(k => el.setAttribute(k, String(attrs[k])));
      if (value !== undefined) el.textContent = String(value);
      (into || svg).appendChild(el); return el;
    }
    const toolbar = doc.createElement('div'); toolbar.className = 'ww-word-network-toolbar';
    toolbar.setAttribute('role', 'group'); toolbar.setAttribute('aria-label', '图谱视图控制');
    root.appendChild(toolbar);
    const svg = doc.createElementNS(NS, 'svg');
    svg.classList.add('ww-word-network-canvas');
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', '词与来源自由网络。拖动节点或空白，滚轮缩放；方向键切换节点，Shift 加方向键移动节点。');
    root.appendChild(svg);
    svgEl('title', {}, svg, '词与来源：连线仅表示已有来源记录，不表示语义或掌握情况');
    const scene = svgEl('g', { class: 'ww-word-network-scene' });
    const edgeLayer = svgEl('g', { class: 'ww-word-network-edges', 'aria-hidden': 'true' }, scene);
    const nodeLayer = svgEl('g', { class: 'ww-word-network-nodes' }, scene);
    const seen = new Set();
    const nodes = (Array.isArray(graph?.nodes) ? graph.nodes : []).filter(n => {
      if (!n || seen.has(n.id)) return false;
      seen.add(n.id); return true;
    }).slice(0, 80).map((data, index) => ({ data, id: data.id, index }));
    const byId = new Map(nodes.map(n => [n.id, n]));
    const edges = (Array.isArray(graph?.edges) ? graph.edges : []).filter(e => byId.has(e.from) && byId.has(e.to))
      .map(data => ({ data, a: byId.get(data.from), b: byId.get(data.to) }));
    layout(nodes, edges);
    edges.forEach(e => { e.el = svgEl('line', { class: 'ww-word-network-edge', 'vector-effect': 'non-scaling-stroke' }, edgeLayer); });
    function paint() {
      scene.setAttribute('transform', `translate(${tx} ${ty}) scale(${scale})`);
      nodes.forEach(n => n.el?.setAttribute('transform', `translate(${n.x} ${n.y})`));
      edges.forEach(e => {
        e.el.setAttribute('x1', e.a.x); e.el.setAttribute('y1', e.a.y);
        e.el.setAttribute('x2', e.b.x); e.el.setAttribute('y2', e.b.y);
      });
    }
    function highlight(n) {
      const neighbors = new Set(n ? [n.id] : nodes.map(row => row.id));
      edges.forEach(e => { if (e.a === n) neighbors.add(e.b.id); if (e.b === n) neighbors.add(e.a.id); });
      nodes.forEach(row => {
        row.el.classList.toggle('is-selected', row === n);
        row.el.classList.toggle('is-neighbor', row !== n && neighbors.has(row.id));
        row.el.classList.toggle('is-muted', !neighbors.has(row.id));
        row.el.setAttribute('aria-pressed', String(row === selected));
      });
      edges.forEach(e => {
        const active = e.a === n || e.b === n;
        e.el.classList.toggle('is-selected', active); e.el.classList.toggle('is-muted', !active);
        if (!n) e.el.classList.remove('is-muted');
      });
    }
    function select(value, notify = true) {
      const n = byId.get(typeof value === 'object' ? value?.id : value);
      if (!n || dead) return;
      selected = n; highlight(n);
      if (notify && typeof options.onSelect === 'function') options.onSelect(n.data);
    }
    function focus(n) {
      nodes.forEach(row => row.el.setAttribute('tabindex', row === n ? '0' : '-1'));
      n.el.focus();
      // Keyboard navigation also pans an offscreen node back into view.
      const x = tx + n.x * scale, y = ty + n.y * scale;
      if (x < 30 || x > width - 90 || y < 30 || y > height - 30) {
        tx = width / 2 - n.x * scale; ty = height / 2 - n.y * scale; paint();
      }
    }
    nodes.forEach(n => {
      const label = String(n.data.label || '未命名');
      const source = n.data.type === 'source';
      n.el = svgEl('g', { class: `ww-word-network-node ${source ? 'is-source' : 'is-word'}`, 'data-node-id': n.id,
        role: 'button', tabindex: n.index === 0 ? '0' : '-1', 'aria-label': `${source ? '来源' : '词'}：${label}`,
        'aria-pressed': 'false' }, nodeLayer);
      svgEl('title', {}, n.el, label);
      svgEl('circle', { r: 18, class: 'ww-word-network-hit' }, n.el);
      svgEl('circle', { r: source ? 4.5 : 5.5, class: 'ww-word-network-dot' }, n.el);
      const short = source ? label.split(/[\\/]/).pop() || label : label;
      const chars = Array.from(short);
      svgEl('text', { x: 10, y: 4, class: 'ww-word-network-label' }, n.el, chars.slice(0, source ? 16 : 18).join('') + (chars.length > (source ? 16 : 18) ? '…' : ''));
      listen(n.el, 'keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(n.id); return; }
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction) return;
        event.preventDefault();
        if (event.shiftKey) {
          n.x += direction[0] * 12 / scale; n.y += direction[1] * 12 / scale; paint(); return;
        }
        let next = null, score = Infinity;
        nodes.forEach(row => {
          const dx = row.x - n.x, dy = row.y - n.y, projection = dx * direction[0] + dy * direction[1];
          if (row === n || projection <= 0) return;
          const cost = Math.hypot(dx, dy) + Math.abs(dx * direction[1] - dy * direction[0]) * 2;
          if (cost < score) { score = cost; next = row; }
        });
        if (next) focus(next);
      });
      // Supports assistive-technology click activation without duplicate pointer selection.
      listen(n.el, 'click', event => { if (event.detail === 0) select(n.id); });
      listen(n.el, 'pointerenter', () => highlight(n));
      listen(n.el, 'pointerleave', () => highlight(selected));
    });
    function fit() {
      if (!nodes.length) { scale = 1; tx = width / 2; ty = height / 2; paint(); return; }
      const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
      const left = Math.min(...xs) - 28, right = Math.max(...xs) + 105;
      const top = Math.min(...ys) - 28, bottom = Math.max(...ys) + 28;
      scale = clamp(Math.min((width - 32) / (right - left), (height - 40) / (bottom - top), 1.3), 0.4, 3);
      tx = width / 2 - (left + right) / 2 * scale; ty = height / 2 - (top + bottom) / 2 * scale; paint();
    }
    function reset() {
      nodes.forEach(n => { n.x = n.initialX; n.y = n.initialY; }); fit();
    }
    function zoom(factor, p = { x: width / 2, y: height / 2 }) {
      const next = clamp(scale * factor, 0.4, 3), ratio = next / scale;
      tx = p.x - (p.x - tx) * ratio; ty = p.y - (p.y - ty) * ratio; scale = next; paint();
    }
    [['+', '放大图谱', () => zoom(1.25)], ['−', '缩小图谱', () => zoom(0.8)], ['重置', '重置布局与缩放', reset]].forEach(([label, name, action]) => {
      const button = doc.createElement('button'); button.type = 'button'; button.textContent = label;
      button.setAttribute('aria-label', name); button.title = name;
      toolbar.appendChild(button); listen(button, 'click', action);
    });
    const hint = doc.createElement('p'); hint.className = 'ww-word-network-hint';
    hint.textContent = '拖动圆点 · 空白平移 · 滚轮/双指缩放 · 方向键切换节点，Shift + 方向键移动';
    root.appendChild(hint);
    function point(event) {
      const rect = svg.getBoundingClientRect();
      return { x: (event.clientX - rect.left) * width / (rect.width || width), y: (event.clientY - rect.top) * height / (rect.height || height) };
    }
    function pinchStart() {
      const [a, b] = [...pointers.values()];
      gesture = { kind: 'pinch', distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, scale, tx, ty };
    }
    listen(svg, 'pointerdown', event => {
      if (event.button !== 0 && event.pointerType !== 'touch') return;
      const p = point(event); pointers.set(event.pointerId, p);
      svg.setPointerCapture?.(event.pointerId);
      if (pointers.size >= 2) { pinchStart(); return; }
      const target = event.target.closest?.('[data-node-id]');
      const n = target ? byId.get(target.getAttribute('data-node-id')) : null;
      gesture = { kind: n ? 'node' : 'pan', node: n, start: p, tx, ty, x: n?.x, y: n?.y, moved: false };
      if (n) focus(n);
      svg.classList.add('is-dragging');
    });
    listen(svg, 'pointermove', event => {
      if (!pointers.has(event.pointerId) || !gesture) return;
      const p = point(event); pointers.set(event.pointerId, p);
      if (gesture.kind === 'pinch') {
        if (pointers.size < 2) return;
        const [a, b] = [...pointers.values()], mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        scale = clamp(gesture.scale * Math.hypot(a.x - b.x, a.y - b.y) / gesture.distance, 0.4, 3);
        const ratio = scale / gesture.scale;
        tx = mid.x - (gesture.mid.x - gesture.tx) * ratio; ty = mid.y - (gesture.mid.y - gesture.ty) * ratio;
      } else {
        const dx = p.x - gesture.start.x, dy = p.y - gesture.start.y;
        if (Math.hypot(dx, dy) > 3) gesture.moved = true;
        if (gesture.kind === 'node') { gesture.node.x = gesture.x + dx / scale; gesture.node.y = gesture.y + dy / scale; }
        else { tx = gesture.tx + dx; ty = gesture.ty + dy; }
      }
      paint();
    });
    function finish(event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.delete(event.pointerId);
      if (event.type === 'pointerup' && gesture?.kind === 'node' && !gesture.moved) select(gesture.node.id);
      gesture = null;
      if (pointers.size >= 2) pinchStart();
      else if (pointers.size === 1) {
        const p = [...pointers.values()][0]; gesture = { kind: 'pan', start: p, tx, ty, moved: true };
      }
      if (!pointers.size) svg.classList.remove('is-dragging');
    }
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => listen(svg, type, finish));
    listen(svg, 'wheel', event => {
      event.preventDefault(); zoom(Math.exp(-clamp(event.deltaY, -100, 100) * 0.004), point(event));
    }, { passive: false });
    function resize() {
      if (dead) return;
      const rect = svg.getBoundingClientRect();
      const firstVisibleSize = !sized && rect.width > 0;
      if (rect.width > 0) sized = true;
      const nextW = Math.max(180, rect.width || 760), nextH = Math.max(160, rect.height || 400);
      tx += (nextW - width) / 2; ty += (nextH - height) / 2;
      width = nextW; height = nextH; svg.setAttribute('viewBox', `0 0 ${width} ${height}`); paint();
      if (firstVisibleSize) fit();
    }
    resize(); fit();
    let observer;
    if (win.ResizeObserver) { observer = new win.ResizeObserver(resize); observer.observe(svg); }
    else listen(win, 'resize', resize);
    // No animation loop, timers, global pointer listeners or persistence.
    return { reset, select: value => select(value, false), destroy() {
      if (dead) return; dead = true;
      observer?.disconnect(); listeners.forEach(remove => remove()); pointers.clear(); gesture = null; root.remove();
    } };
  }
  return { mount };
});

},
"./learning-visuals-ui.js":function(module,exports,require){
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./learning-visuals.js'), require('./word-network.js'));
  else root.WordWorkbenchLearningVisualsUI = factory(root.WordWorkbenchLearningVisuals, root.WordWorkbenchWordNetwork);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (visuals, Network) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function render(parent, state, options = {}) {
    const doc = parent.ownerDocument;
    const el = (tag, text, into, cls) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (cls) node.className = cls;
      if (into) into.appendChild(node);
      return node;
    };
    const section = el('section', null, null, 'ww-visuals');
    section.setAttribute('aria-label', '学习足迹');
    el('h2', '学习足迹', section);
    el('p', '作答足迹与词汇关系。次数不等于掌握。', section, 'ww-visuals-intro');
    // This renderer is read-only: selection stays in this DOM and never changes state.
    if (!visuals) {
      el('p', '学习足迹模块尚未加载，无法读取记录。', section);
      parent.appendChild(section); return section;
    }
    const heat = visuals.heatmap(state, { now: options.now, weeks: 52 });
    const graph = visuals.sourceGraph(state, { maxWords: 60, maxSources: 20 });
    const heatSection = el('section', null, section, 'ww-visuals-section');
    el('h3', '近一年 · 学习足迹', heatSection);
    el('p', `${heat.totals.attempts} 次作答 · ${heat.totals.words} 个不同词 · ${heat.totals.activeDays} 个有作答的学习日`, heatSection, 'ww-visuals-stats');
    const heatFrame = el('div', null, heatSection, 'ww-visuals-heat-frame');
    const weekdays = el('div', null, heatFrame, 'ww-visuals-weekdays');
    weekdays.setAttribute('aria-hidden', 'true');
    ['一', '', '三', '', '五', '', '日'].forEach(label => el('span', label, weekdays));
    const scroll = el('div', null, heatFrame, 'ww-visuals-heat-scroll');
    const months = el('div', null, scroll, 'ww-visuals-months');
    months.setAttribute('aria-hidden', 'true');
    const grid = el('div', null, scroll, 'ww-visuals-heat');
    grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', '每日实际作答次数');
    const selectedDay = el('p', '选择一天查看记录。', heatSection, 'ww-visuals-day-detail');
    selectedDay.setAttribute('role', 'status'); selectedDay.setAttribute('aria-live', 'polite');
    const buttons = [];
    const dayControl = el('label', null, heatSection, 'ww-visuals-date-control');
    el('span', '查看日期', dayControl);
    const dayInput = el('input', null, dayControl);
    dayInput.type = 'date'; dayInput.min = heat.startDay; dayInput.max = heat.endDay;
    dayInput.setAttribute('aria-label', '选择学习日期');
    dayInput.addEventListener('change', () => { const index = heat.days.findIndex(day => day.day === dayInput.value); if (index >= 0) selectDay(index); });
    const selectDay = index => {
      const day = heat.days[index];
      dayInput.value = day.day;
      buttons.forEach((button, i) => {
        button.setAttribute('aria-pressed', String(i === index));
        button.tabIndex = i === index ? 0 : -1;
      });
      selectedDay.textContent = `${day.day}：${day.attempts} 次作答，${day.words} 个不同词。作答次数不代表掌握程度。`;
    };
    // The first partial week is padded so rows keep their real Monday–Sunday meaning.
    const firstDate = heat.days.length ? new Date(heat.days[0].day + 'T12:00:00') : null;
    const offset = firstDate ? (firstDate.getDay() + 6) % 7 : 0;
    months.style.gridTemplateColumns = `repeat(${Math.ceil((offset + heat.days.length) / 7)}, 13px)`;
    let monthKey = '';
    heat.days.forEach((day, index) => { const key = day.day.slice(0, 7); if (key !== monthKey) { const label = el('span', Number(day.day.slice(5, 7)) + '月', months); label.style.gridColumn = String(Math.floor((offset + index) / 7) + 1); monthKey = key; } });
    for (let i = 0; i < offset; i++) el('span', null, grid, 'ww-visuals-heat-pad');
    heat.days.forEach((day, index) => {
      const level = day.attempts === 0 ? 0 : day.attempts <= 2 ? 1 : day.attempts <= 5 ? 2 : day.attempts <= 10 ? 3 : 4;
      const button = el('button', null, grid, `ww-visuals-day ww-visuals-level-${level}`);
      button.type = 'button';
      button.setAttribute('aria-label', `${day.day}，${day.attempts} 次作答，${day.words} 个不同词`);
      button.setAttribute('aria-pressed', 'false');
      button.title = `${day.day} · ${day.attempts} 次作答`;
      button.addEventListener('click', () => selectDay(index));
      button.addEventListener('keydown', event => {
        const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (delta == null) return;
        event.preventDefault();
        const next = Math.max(0, Math.min(buttons.length - 1, index + delta));
        buttons[next].focus(); selectDay(next);
      });
      buttons.push(button);
    });
    const legend = el('div', null, heatSection, 'ww-visuals-legend');
    ['0 次', '1–2 次', '3–5 次', '6–10 次', '11 次及以上'].forEach((text, i) => {
      const item = el('span', null, legend);
      const swatch = el('i', null, item, `ww-visuals-level-${i}`); swatch.setAttribute('aria-hidden', 'true');
      el('span', text, item);
    });
    if (buttons.length) selectDay(heat.days.length - 1);
    if (!heat.totals.attempts) el('p', '这段时间没有实际作答记录；导入词条不会制造热图记录。', heatSection, 'ww-visuals-empty');
    const metricDetails = el('details', null, heatSection, 'ww-visuals-alternative');
    el('summary', '统计口径与未计入记录', metricDetails);
    el('p', heat.note || '仅统计当前物化 events 中的有效作答，不代表全历史学习记录；旧评分与导入不计入。', metricDetails, 'ww-visuals-note');
    if (heat.excluded) {
      const excluded = heat.excluded;
      el('p', `未计入：无效记录 ${excluded.invalid || 0} 条，重复记录 ${excluded.duplicate || 0} 条，未来记录 ${excluded.future || 0} 条，窗口外记录 ${excluded.outsideWindow || 0} 条。窗口外不表示记录被删除。`, metricDetails, 'ww-visuals-note');
    }

    const graphSection = el('section', null, section, 'ww-visuals-section');
    el('h3', '词汇图谱', graphSection);
    el('p', '蓝点是词，灰点是来源；连线只代表已有来源记录，不表示同义或掌握。', graphSection, 'ww-visuals-note');
    if (graph.truncated) el('p', `图已截限，另有 ${graph.omittedWords} 个词、${graph.omittedSources} 个来源未展示；此图不是全部词库。`, graphSection, 'ww-visuals-note');
    if (!graph.nodes.length) {
      el('p', '暂无可展示的词与来源关联；不会补入演示词或推断关系。', graphSection, 'ww-visuals-empty');
      parent.appendChild(section); scroll.scrollLeft = scroll.scrollWidth; return section;
    }
    const graphScroll = el('div', null, graphSection, 'ww-visuals-network');
    const words = graph.nodes.filter(n => n.type === 'word'), sources = graph.nodes.filter(n => n.type === 'source');
    let network = null;
    const detail = el('div', null, graphSection, 'ww-visuals-node-detail');
    detail.setAttribute('aria-live', 'polite'); detail.setAttribute('aria-atomic', 'true');
    const controls = [];
    const evidenceText = evidence => {
      if (typeof evidence === 'string') return evidence;
      if (!evidence || typeof evidence !== 'object') return '来源内容未记录';
      if (evidence.text) return evidence.text;
      return [evidence.path || '路径未记录', evidence.line != null ? `行 ${evidence.line}` : '', evidence.date || '',
        Array.isArray(evidence.originalLinks) ? evidence.originalLinks.join('、') : ''].filter(Boolean).join(' · ');
    };
    function selectNode(node) {
      while (detail.firstChild) detail.removeChild(detail.firstChild);
      el('h4', node.label, detail, node.type === 'word' ? 'ww-visuals-word' : 'ww-visuals-source');
      if (node.type === 'word') {
        const senses = Array.isArray(node.senses) ? node.senses : [];
        if (!senses.length) el('p', '未记录词义。', detail, 'ww-visuals-meaning');
        else senses.forEach(s => el('p', typeof s === 'string' ? s : [s.pos, s.meaning].filter(Boolean).join(' '), detail, 'ww-visuals-meaning'));
      }
      const edges = graph.edges.filter(edge => edge.from === node.id || edge.to === node.id);
      el('p', edges.length ? '展示范围内的来源证据：' : '展示范围内没有来源连线。', detail, 'ww-visuals-note');
      const list = el('ul', null, detail);
      edges.forEach(edge => {
        const peer = graph.nodes.find(n => n.id === (edge.from === node.id ? edge.to : edge.from));
        const item = el('li', null, list);
        el('strong', peer ? peer.label : '关联记录', item);
        const evidence = el('ul', null, item);
        (edge.evidence || []).forEach(row => el('li', evidenceText(row), evidence));
      });
      controls.forEach(({ id, control }) => control.setAttribute('aria-pressed', String(id === node.id)));
      if (network) network.select(node.id);
    }
    if (Network) network = Network.mount(graphScroll, graph, {onSelect: selectNode});
    else el('p', '图谱模块尚未加载。', graphScroll);
    el('p', '点选节点查看词义与来源证据。', detail, 'ww-visuals-note');
    const alternative = el('details', null, graphSection, 'ww-visuals-alternative');
    alternative.open = false;
    el('summary', '词与来源列表（与图等价，可触控与键盘操作）', alternative);
    el('p', '最多展示60词与20来源。仅显示已有来源标记，未读取来源正文，不自动打开路径。', alternative, 'ww-visuals-note');
    [words, sources].forEach((nodes, column) => {
      el('h4', column ? '来源' : '词', alternative);
      const list = el('ul', null, alternative, 'ww-visuals-node-list');
      nodes.forEach(node => {
        const li = el('li', null, list);
        const button = el('button', node.label, li, `ww-visuals-${node.type}`);
        button.type = 'button'; button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => selectNode(node));
        controls.push({ id: node.id, control: button });
      });
    });

    parent.appendChild(section);
    scroll.scrollLeft = scroll.scrollWidth;
    section.destroy = () => network?.destroy();
    return section;
  }
  return { render };
});

},
"./enrich.js":function(module,exports,require){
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

},
"./enrich-host.js":function(module,exports,require){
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

},
"./pronounce.js":function(module,exports,require){
'use strict';
// 发音：优先在线音频，失败降级系统 Web Speech。不在后台预加载，不缓存文件。
const Enrich = require('./enrich.js');
function safeWord(value) {
  try { return Enrich.normalizeQuery(value); } catch (_) { return ''; }
}
// 句卡：只朗读用户选中的原文，不送整篇。
function safeSentence(value) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text && text.length <= 400 && /[A-Za-z]/.test(text) ? text : '';
}
function createPlayer(env = {}) {
  const Audio = env.Audio || (typeof globalThis !== 'undefined' ? globalThis.Audio : undefined);
  const speech = env.speechSynthesis || (typeof globalThis !== 'undefined' ? globalThis.speechSynthesis : undefined);
  const Utterance = env.SpeechSynthesisUtterance || (typeof globalThis !== 'undefined' ? globalThis.SpeechSynthesisUtterance : undefined);
  const load = env.loadAudio || (url => new Audio(url));
  let current = null, token = 0;
  function stop() {
    token++;
    if (current) { try { current.pause(); current.src = ''; } catch (_) { /* 已释放 */ } current = null; }
    try { speech?.cancel?.(); } catch (_) { /* 环境不支持 */ }
  }
  function speak(text, accent) {
    return new Promise((resolve, reject) => {
      if (!speech || typeof Utterance !== 'function') { reject(Error('本设备没有可用的系统语音，且在线音频不可达')); return; }
      const utter = new Utterance(text);
      utter.lang = accent === 'us' ? 'en-US' : 'en-GB';
      utter.rate = 0.95;
      utter.onend = () => resolve({ mode: 'speech' });
      utter.onerror = () => reject(Error('系统语音朗读失败'));
      speech.speak(utter);
    });
  }
  function playAudio(url) {
    return new Promise((resolve, reject) => {
      if (typeof load !== 'function') { reject(Error('当前环境不能播放音频')); return; }
      let audio;
      try { audio = load(url); } catch (error) { reject(Error('音频无法播放：' + (error && error.message ? error.message : '未知原因'))); return; }
      audio.onended = () => resolve({ mode: 'audio' });
      audio.onerror = () => reject(Error('在线发音不可达'));
      try { const started = audio.play(); if (started && typeof started.catch === 'function') started.catch(() => reject(Error('在线发音被系统阻止'))); }
      catch (_) { reject(Error('在线发音被系统阻止')); }
    });
  }
  // kind: 'word' | 'sentence'；返回实际使用的通道，界面据此说明“在线/系统语音”。
  async function say(kind, text, accent) {
    const value = kind === 'sentence' ? safeSentence(text) : safeWord(text);
    if (!value) throw Error('这里没有可朗读的英文');
    stop();
    const mine = ++token;
    if (kind === 'word') {
      try {
        await playAudio(Enrich.audioUrl(value, accent === 'us' ? 'us' : 'uk'));
        if (mine !== token) return { mode: 'cancelled' };
        return { mode: 'audio', accent: accent === 'us' ? 'us' : 'uk' };
      } catch (_) { if (mine !== token) return { mode: 'cancelled' }; }
    }
    const result = await speak(value, accent);
    return mine === token ? result : { mode: 'cancelled' };
  }
  return { say, stop, available: () => Boolean(Audio || speech) };
}
module.exports = { createPlayer, safeWord, safeSentence };

},
"./insights.js":function(module,exports,require){
/* 只读统计：顽固词、看板数字、分布。全部从现有 state 现算，不落库、不改排期。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else root.WordWorkbenchInsights = factory(root.DayScheduler);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Day) {
  'use strict';
  const DIRECTIONS = ['recognition', 'spelling'];
  const isDue = (progress, now) => Boolean(progress) && Day.isDue(progress, now);
  // 词性：取第一义项；没有词性时，含空格的算“词组”，其余返回空串（界面不显示，也不进筛选）。
  function posOf(entry) {
    const pos = String((entry && entry.senses && entry.senses[0] && entry.senses[0].pos) || '').trim();
    if (pos) return pos;
    return /\s/.test(String((entry && entry.word) || '').trim()) ? '词组' : '';
  }
  function validEvent(event, seen) {
    if (!event || typeof event.id !== 'string' || !event.id || seen.has(event.id)) return false;
    if (!DIRECTIONS.includes(event.mode) || typeof event.correct !== 'boolean') return false;
    return Number.isFinite(Date.parse(event.at));
  }
  // 遗忘次数按“作答事件”计：同一事件 ID 只算一次；旧 SM-2 事件与新版事件都算，但分开标出。
  // 认词方向只有“忘记/模糊”（1、2 档）算遗忘；默写方向答错即遗忘。补练和提前练习同样计入。
  // 次数是历史记录，不等于掌握程度，也不预测考试表现。
  function leeches(state, options = {}) {
    const threshold = Number.isSafeInteger(options.threshold) ? Math.max(1, Math.min(50, options.threshold)) : 3;
    const merged = options.merged !== false;
    const seen = new Set(), counts = new Map(), lastMiss = new Map();
    const bump = (id, when, mode) => {
      const time = Date.parse(when);
      const row = counts.get(id) || { lapses: 0, modes: { recognition: 0, spelling: 0 }, lastMiss: 0 };
      row.lapses++; row.modes[mode] += 1;
      if (time > row.lastMiss) row.lastMiss = time;
      counts.set(id, row);
      if (!lastMiss.has(id) || time > lastMiss.get(id)) lastMiss.set(id, time);
    };
    const events = Array.isArray(state && state.events) ? state.events : [];
    for (const event of events) {
      if (!validEvent(event, seen)) continue;
      seen.add(event.id);
      const forgotten = event.mode === 'spelling' ? event.correct !== true : event.grade <= 2 || event.correct !== true;
      if (forgotten) bump(event.entryId, event.at, event.mode);
    }
    // 旧版评分记录（legacyEvents）只有条目级的“卡住”证据，没有可靠时间；只在明确标记为失败时计入。
    for (const legacy of Array.isArray(state && state.legacyEvents) ? state.legacyEvents : []) {
      if (!legacy || !['recognition', 'spelling'].includes(legacy.mode) || legacy.correct !== false) continue;
      const key = 'legacy:' + (legacy.id || '') + ':' + legacy.mode;
      if (seen.has(key)) continue;
      seen.add(key);
      if (legacy.entryId && Number.isFinite(Date.parse(legacy.at || ''))) bump(legacy.entryId, legacy.at, legacy.mode);
    }
    const byId = new Map((state && state.entries ? state.entries : []).map(entry => [entry.id, entry]));
    const rows = [];
    for (const [id, row] of counts) {
      const entry = byId.get(id);
      if (!entry) continue;
      const lapses = merged ? row.lapses : Math.max(row.modes.recognition, row.modes.spelling);
      if (lapses < threshold) continue;
      const level = lapses >= threshold + 4 ? '极高危' : lapses >= threshold + 2 ? '高危' : lapses >= threshold ? '留意' : '正常';
      rows.push({ id, word: entry.word, lapses, modes: { ...row.modes }, lastMiss: row.lastMiss ? new Date(row.lastMiss).toISOString() : '',
        level, threshold });
    }
    rows.sort((a, b) => b.lapses - a.lapses || a.word.localeCompare(b.word));
    return { threshold, merged, rows, total: rows.length,
      note: '遗忘次数来自实际作答记录（含补练），只用于提醒，不代表掌握程度。' };
  }
  // 看板压力数字：今日待复习、新词余量、未来 7 天到期、有作答的天数。
  function dashboard(state, options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    if (!Number.isFinite(now.getTime())) throw new Error('时间无效');
    const entries = Array.isArray(state && state.entries) ? state.entries : [];
    const today = Day.learningDay(now);
    const due = { recognition: 0, spelling: 0, both: 0 }, newWords = { recognition: 0, spelling: 0 },
      upcoming = Array.from({ length: 7 }, (_, i) => ({ day: '', count: 0 }));
    const days = upcoming.map((_, i) => { const date = new Date(now); date.setDate(date.getDate() + i); return Day.learningDay(date); });
    upcoming.forEach((row, i) => { row.day = days[i]; });
    let started = 0, unstarted = 0, starred = 0, withContexts = 0, withExamples = 0, withTags = 0;
    for (const entry of entries) {
      const progress = entry.progress || {};
      const dueDirections = DIRECTIONS.filter(mode => isDue(progress[mode], now));
      if (dueDirections.length) due.both++;
      for (const mode of dueDirections) due[mode]++;
      for (const mode of DIRECTIONS) if (!progress[mode]) newWords[mode]++;
      if (DIRECTIONS.some(mode => progress[mode])) started++; else unstarted++;
      if (entry.starred === true) starred++;
      if (Array.isArray(entry.contexts) && entry.contexts.length) withContexts++;
      if (Array.isArray(entry.examples) && entry.examples.length) withExamples++;
      if (Array.isArray(entry.tags) && entry.tags.length) withTags++;
      for (const mode of DIRECTIONS) {
        const plan = progress[mode];
        if (!plan || !plan.dueAt) continue;
        const index = days.indexOf(Day.learningDay(new Date(plan.dueAt)));
        if (index >= 0) upcoming[index].count++;
      }
    }
    const events = Array.isArray(state && state.events) ? state.events : [];
    const seen = new Set(), activeDays = new Set();
    let todayAttempts = 0, todayWords = new Set();
    for (const event of events) {
      if (!validEvent(event, seen)) continue;
      seen.add(event.id);
      const day = Day.learningDay(new Date(event.at));
      activeDays.add(day);
      if (day === today) { todayAttempts++; todayWords.add(event.entryId); }
    }
    const limit = Number.isSafeInteger(state && state.settings && state.settings.dailyNewLimit) && state.settings.dailyNewLimit >= 0
      ? state.settings.dailyNewLimit : 20;
    // 词性分布只按第一义项计，避免一个词被重复计入多个词性。
    const pos = new Map(), sources = new Map();
    for (const entry of entries) {
      const label = posOf(entry);
      if (label) pos.set(label, (pos.get(label) || 0) + 1);
      for (const source of entry.sources || []) {
        const key = source.path ? String(source.path).split('/')[0] + '/' + String(source.path).split('/')[1] : '未知来源';
        sources.set(key, (sources.get(key) || 0) + 1);
      }
    }
    const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([label, count]) => ({ label, count }));
    return {
      today, entries: entries.length, started, unstarted,
      due, newWords, dueTotal: due.both,
      newLimit: limit, newRemaining: limit === 0 ? Math.min(newWords.recognition, newWords.spelling) : Math.max(0, limit - Math.min(newWords.recognition, newWords.spelling)),
      upcoming, todayAttempts, todayWords: todayWords.size, activeDays: activeDays.size,
      starred, withContexts, withExamples, withTags,
      pos: top(pos, 8), sources: top(sources, 6),
      note: '到期与新词按学习日（本地 04:00 换日）计算；压力数字用于安排当天节奏，不代表掌握程度。'
    };
  }
  // 内容库筛选：按方向状态、收藏、词性、来源、有无例句筛选；只读。
  function filterEntries(state, filters = {}) {
    const now = filters.now instanceof Date ? filters.now : new Date();
    const query = String(filters.query || '').trim().toLowerCase();
    const status = filters.status || 'all', pos = filters.pos || '', source = filters.source || '';
    return (state.entries || []).filter(entry => {
      if (status === 'new' && DIRECTIONS.some(mode => entry.progress && entry.progress[mode])) return false;
      if (status === 'learning' && !DIRECTIONS.some(mode => entry.progress && entry.progress[mode])) return false;
      if (status === 'due' && !DIRECTIONS.some(mode => isDue(entry.progress && entry.progress[mode], now))) return false;
      if (status === 'starred' && entry.starred !== true) return false;
      if (status === 'context' && !(Array.isArray(entry.contexts) && entry.contexts.length)) return false;
      if (pos && posOf(entry) !== pos) return false;
      if (source && !(entry.sources || []).some(row => String(row.path || '').startsWith(source))) return false;
      if (!query) return true;
      const haystack = [entry.word, entry.phonetic, ...(entry.senses || []).map(sense => sense.meaning),
        ...(entry.tags || []), ...(entry.examples || []).map(row => row.english + ' ' + row.chinese)].join(' ').toLowerCase();
      return haystack.includes(query);
    }).sort((a, b) => a.word.localeCompare(b.word));
  }
  return { leeches, dashboard, filterEntries, posOf, DIRECTIONS };
});

},
"./lexigraph.js":function(module,exports,require){
/* 词汇知识图谱：只用本地已有数据构图（词条、考试标签、已存进词条的同根词/短语），不联网、不调 LLM。
   形态对齐参考图：蓝色枢纽（考试标签）外围一圈橙色单词，单词再带绿色短语、紫色同根词。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WordWorkbenchLexigraph = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const NODE_KINDS = Object.freeze({ tag: '考试标签（枢纽）', core: '已收录单词', derived: '同根/派生（已收录）', collected: '同根/派生（未收录）', phrase: '常用短语' });
  const LIMITS = Object.freeze({ words: 220, derivedPerWord: 4, phrasesPerWord: 3, iterations: 140 });
  // 考试标签的枢纽优先级：越基础的越先占用，避免所有词都挤到最宽泛的标签上。
  const TAG_ORDER = ['CET4', 'CET6', '考研', 'IELTS', 'TOEFL', 'GRE', 'GMAT', 'SAT', '高中', '初中', '商务英语'];
  function hash(text) {
    let value = 2166136261;
    for (const char of String(text)) value = Math.imul(value ^ char.codePointAt(0), 16777619) >>> 0;
    return value;
  }
  const unit = (id, salt) => (hash(id + '#' + salt) % 100000) / 100000;
  function primaryTag(tags) {
    const list = Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string' && tag) : [];
    if (!list.length) return '';
    return list.slice().sort((a, b) => {
      const ia = TAG_ORDER.indexOf(a), ib = TAG_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    })[0];
  }
  // 确定性力导向布局（Fruchterman–Reingold 简化版）：同一份数据每次画出来一致。
  function layout(nodes, edges, iterations) {
    const n = nodes.length;
    if (!n) return;
    const index = new Map(nodes.map((node, i) => [node.id, i]));
    const xs = new Float64Array(n), ys = new Float64Array(n), dx = new Float64Array(n), dy = new Float64Array(n);
    // 初始位置：枢纽放在大圆上，其余点先贴近自己的枢纽，收敛更快也更稳定。
    const hubs = nodes.filter(node => node.kind === 'tag');
    hubs.forEach((hub, i) => {
      const angle = (i / Math.max(1, hubs.length)) * Math.PI * 2 + 0.3;
      const k = index.get(hub.id); xs[k] = Math.cos(angle) * 0.5; ys[k] = Math.sin(angle) * 0.5;
    });
    nodes.forEach((node, k) => {
      if (node.kind === 'tag') return;
      const anchor = node.hub && index.has(node.hub) ? index.get(node.hub) : -1;
      const angle = unit(node.id, 'a') * Math.PI * 2, radius = 0.05 + unit(node.id, 'r') * 0.15;
      xs[k] = (anchor >= 0 ? xs[anchor] : 0) + Math.cos(angle) * radius;
      ys[k] = (anchor >= 0 ? ys[anchor] : 0) + Math.sin(angle) * radius;
    });
    const area = 1, ideal = Math.sqrt(area / n) * 0.75;
    const links = edges.map(edge => [index.get(edge.a), index.get(edge.b)]).filter(([a, b]) => a != null && b != null);
    let temperature = 0.1;
    for (let step = 0; step < iterations; step++) {
      dx.fill(0); dy.fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let ox = xs[i] - xs[j], oy = ys[i] - ys[j];
        let d2 = ox * ox + oy * oy;
        if (d2 < 1e-9) { ox = (unit(nodes[i].id, j) - 0.5) * 1e-3; oy = (unit(nodes[j].id, i) - 0.5) * 1e-3; d2 = ox * ox + oy * oy + 1e-9; }
        const force = (ideal * ideal) / d2;
        dx[i] += ox * force; dy[i] += oy * force; dx[j] -= ox * force; dy[j] -= oy * force;
      }
      for (const [a, b] of links) {
        const ox = xs[a] - xs[b], oy = ys[a] - ys[b], d = Math.sqrt(ox * ox + oy * oy) || 1e-6;
        const force = d / ideal;
        dx[a] -= ox * force; dy[a] -= oy * force; dx[b] += ox * force; dy[b] += oy * force;
      }
      // 向心力：孤立点不会飘出画面。
      for (let i = 0; i < n; i++) { dx[i] -= xs[i] * 0.6; dy[i] -= ys[i] * 0.6; }
      for (let i = 0; i < n; i++) {
        const length = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1e-9, move = Math.min(length, temperature);
        xs[i] += (dx[i] / length) * move; ys[i] += (dy[i] / length) * move;
      }
      temperature = Math.max(0.002, temperature * 0.965);
    }
    // 归一化到 [-0.62, 0.62]，保持纵横比。
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]); minY = Math.min(minY, ys[i]); maxY = Math.max(maxY, ys[i]); }
    const span = Math.max(maxX - minX, maxY - minY, 1e-6), cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    nodes.forEach((node, i) => {
      node.x = Math.round(((xs[i] - cx) / span) * 1.24 * 10000) / 10000;
      node.y = Math.round(((ys[i] - cy) / span) * 1.24 * 10000) / 10000;
    });
  }
  function graph(state, options = {}) {
    const limit = Number.isSafeInteger(options.limit) ? Math.max(10, Math.min(LIMITS.words, options.limit)) : LIMITS.words;
    const iterations = Number.isSafeInteger(options.iterations) ? Math.max(0, Math.min(400, options.iterations)) : LIMITS.iterations;
    const allEntries = state && state.entries ? state.entries : [];
    const entries = allEntries.slice().sort((a, b) => a.word.localeCompare(b.word)).slice(0, limit);
    const known = new Map(allEntries.map(entry => [entry.word.toLowerCase(), entry]));
    const nodes = new Map(), edges = new Map();
    const addNode = (id, label, kind, extra = {}) => {
      if (!nodes.has(id)) nodes.set(id, { id, label, kind, ...extra });
      return nodes.get(id);
    };
    // rel: tag=同属考试标签；derived=同根/派生；phrase=常用短语。pos 只在同根词上有（词性）。
    const addEdge = (a, b, rel, pos) => {
      if (a === b) return;
      const key = a < b ? a + '\u0000' + b : b + '\u0000' + a;
      if (!edges.has(key)) edges.set(key, { a, b, rel, pos: pos || '' });
    };
    for (const entry of entries) {
      const tag = primaryTag(entry.tags), coreId = 'w:' + entry.id;
      const hub = tag ? 't:' + tag : '';
      if (hub) addNode(hub, tag, 'tag');
      addNode(coreId, entry.word, 'core', { entryId: entry.id, hub, tran: (entry.senses && entry.senses[0] && entry.senses[0].meaning) || '' });
      if (hub) addEdge(hub, coreId, 'tag');
    }
    for (const entry of entries) {
      const coreId = 'w:' + entry.id;
      let used = 0;
      for (const group of entry.derivatives || []) for (const item of group.words || []) {
        if (used >= LIMITS.derivedPerWord || !item || !item.word) continue;
        const other = known.get(String(item.word).toLowerCase());
        const id = other ? 'w:' + other.id : 'd:' + String(item.word).toLowerCase();
        if (!other) addNode(id, item.word, 'collected', { hub: coreId, tran: item.tran || '' });
        else if (!nodes.has(id)) addNode(id, other.word, 'derived', { entryId: other.id, hub: coreId, tran: (other.senses && other.senses[0] && other.senses[0].meaning) || item.tran || '' });
        addEdge(coreId, id, 'derived', group.pos || ''); used++;
      }
      for (const phrase of (entry.phrases || []).slice(0, LIMITS.phrasesPerWord)) {
        if (!phrase || !phrase.english) continue;
        const id = 'p:' + phrase.english.toLowerCase();
        addNode(id, phrase.english, 'phrase', { hub: coreId, tran: phrase.chinese || '' });
        addEdge(coreId, id, 'phrase');
      }
    }
    const list = [...nodes.values()], resultEdges = [...edges.values()];
    layout(list, resultEdges, iterations);
    const degree = new Map(list.map(node => [node.id, 0]));
    for (const edge of resultEdges) { degree.set(edge.a, degree.get(edge.a) + 1); degree.set(edge.b, degree.get(edge.b) + 1); }
    const resultNodes = list.map(node => ({ ...node, degree: degree.get(node.id) || 0 }));
    const count = kind => resultNodes.filter(node => node.kind === kind).length;
    return { nodes: resultNodes, edges: resultEdges, kinds: NODE_KINDS,
      stats: { words: count('core'), derived: count('derived') + count('collected'), collected: count('collected'),
        phrases: count('phrase'), tags: count('tag'), nodes: resultNodes.length, edges: resultEdges.length },
      empty: count('core') === 0,
      note: (allEntries.length > limit ? '当前显示按字母排序的前 ' + limit + ' 个词及其关系，不是全词库。' : '') + '枢纽是词条的首个考试标签；每词最多显示 ' + LIMITS.derivedPerWord + ' 个同根词和 ' + LIMITS.phrasesPerWord + ' 个短语，来自有道词典（在线）补全后存进词条的数据。连线只表示“同标签/同根/短语”，不表示语义远近或掌握程度。' };
  }
  return { graph, hash, primaryTag, NODE_KINDS, LIMITS };
});

},
"./collect.js":function(module,exports,require){
/* 只做“新增可选字段”的状态操作：收藏、词典补全、原文上下文、划词收录。
   旧词条没有这些字段也照常读取；不迁移、不改写已有排期与作答记录。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.WordWorkbenchCollect = factory(globalThis.WordWorkbenchCore);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core) {
  'use strict';
  const LIMITS = Object.freeze({ tags: 12, examples: 12, derivatives: 8, derivativeWords: 12, phrases: 20, contexts: 20, contextText: 600, phonetic: 120 });
  const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  function entryOf(next, id) {
    const entry = next.entries.find(row => row.id === id);
    if (!entry) throw new Error('词条已不存在或已改名，请刷新后再试');
    return entry;
  }
  function cleanExtras(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('补全数据格式无效');
    const out = { tags: [], examples: [], derivatives: [], phrases: [], plural: '', etymology: '',
      phonetics: { uk: text(raw.phonetics && raw.phonetics.uk, LIMITS.phonetic), us: text(raw.phonetics && raw.phonetics.us, LIMITS.phonetic) } };
    for (const tag of Array.isArray(raw.tags) ? raw.tags : []) { const value = text(tag, 20); if (value && !out.tags.includes(value) && out.tags.length < LIMITS.tags) out.tags.push(value); }
    for (const row of Array.isArray(raw.examples) ? raw.examples : []) {
      if (out.examples.length >= LIMITS.examples) break;
      const english = text(row && row.english, 1600), chinese = text(row && row.chinese, 1600);
      if (english && chinese && /[A-Za-z]/.test(english)) out.examples.push({ english, chinese });
    }
    for (const group of Array.isArray(raw.derivatives) ? raw.derivatives : []) {
      if (out.derivatives.length >= LIMITS.derivatives) break;
      const pos = text(group && group.pos, 20);
      const words = (Array.isArray(group && group.words) ? group.words : []).slice(0, LIMITS.derivativeWords)
        .map(row => ({ word: text(row && row.word, 80), tran: text(row && row.tran, 300) }))
        .filter(row => row.word && /^[A-Za-z][A-Za-z' -]{0,79}$/.test(row.word));
      if (words.length) out.derivatives.push({ pos, words });
    }
    for (const row of Array.isArray(raw.phrases) ? raw.phrases : []) {
      if (out.phrases.length >= LIMITS.phrases) break;
      const english = text(row && row.english, 200), chinese = text(row && row.chinese, 400);
      if (english && chinese) out.phrases.push({ english, chinese });
    }
    out.plural = text(raw.plural, 160);
    out.etymology = text(raw.etymology, 600);
    return out;
  }
  /** 词典补全只追加字段；音标只在原词条没有音标时补齐，不覆盖用户已确认的音标。 */
  function setExtras(state, id, raw, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id), extras = cleanExtras(raw);
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('补全时间无效');
    entry.tags = extras.tags; entry.examples = extras.examples; entry.derivatives = extras.derivatives;
    entry.phrases = extras.phrases; entry.plural = extras.plural; entry.etymology = extras.etymology;
    entry.extrasAt = at; entry.extrasSource = 'youdao-web';
    const uk = extras.phonetics.uk, us = extras.phonetics.us;
    if (uk || us) {
      if (!entry.phoneticUk) entry.phoneticUk = uk;
      if (!entry.phoneticUs) entry.phoneticUs = us;
      // 原音标只含“音标：/…/”或缺失时才用英美音标补齐；本地词库的完整音标优先保留。
      if (!entry.phonetic || /^音标：(暂缺|本地索引不可用|词库暂缺)?$/.test(entry.phonetic)) entry.phonetic = '音标：' + (uk || us ? '/' + (uk || us) + '/' : '');
    }
    next.revision++; return Core.validateState(next);
  }
  /** 批量补全：一批词合成一次写入（同步日志只多一条），跳过已删除的词。 */
  function setExtrasMany(state, rows, at = new Date().toISOString()) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 50) throw new Error('每批补全 1–50 个词');
    let next = Core.validateState(state), applied = 0;
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !next.entries.some(entry => entry.id === row.id)) continue;
      next = setExtras(next, row.id, row.extras, at); applied++;
    }
    if (!applied) throw new Error('这一批词都已不存在，未写入');
    // setExtras 每个词各加一次 revision；合并成一次批量操作只算一次。
    next = Core.clone(next); next.revision = state.revision + 1;
    return next;
  }
  function toggleStar(state, id, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id);
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('收藏时间无效');
    entry.starred = entry.starred !== true;
    entry.starAt = entry.starred ? at : '';
    next.revision++; return Core.validateState(next);
  }
  /** 原文上下文：同一文件同一行只留一条，最多 20 条，不覆盖更早的来源。 */
  function addContext(state, id, context, at = new Date().toISOString()) {
    const next = Core.clone(Core.validateState(state)), entry = entryOf(next, id);
    if (!context || typeof context !== 'object') throw new Error('上下文数据无效');
    const path = text(context.path, 300), sentence = text(context.sentence, LIMITS.contextText);
    const line = Number.isSafeInteger(context.line) && context.line > 0 ? context.line : 0;
    if (!sentence) throw new Error('上下文句子为空');
    if (!Number.isFinite(new Date(at).getTime())) throw new Error('收录时间无效');
    entry.contexts = Array.isArray(entry.contexts) ? entry.contexts : [];
    if (entry.contexts.some(row => row.path === path && row.line === line && row.sentence === sentence)) return next;
    entry.contexts.unshift({ path, line, sentence, at });
    entry.contexts = entry.contexts.slice(0, LIMITS.contexts);
    next.revision++; return Core.validateState(next);
  }
  /** 划词收录：复用 Core.addWord 的合并规则，再补上下文；返回 { state, id, created }。 */
  function collect(state, input, at = new Date().toISOString()) {
    if (!input || typeof input !== 'object') throw new Error('收录数据无效');
    const word = text(input.word, 160), sense = input.sense || {};
    if (!word) throw new Error('没有可收录的英文');
    const before = new Set((state.entries || []).map(entry => entry.id));
    let next = Core.addWord(state, word, { pos: text(sense.pos, 40), meaning: text(sense.meaning, 1500) }, state.entries.some(entry => Core.keyOf(entry.word) === Core.keyOf(word) && entry.phonetic) ? '' : text(input.phonetic, 200), [], text(input.source, 300));
    const id = Core.idOf(word), created = !before.has(id);
    if (input.context) next = addContext(next, id, input.context, at);
    return { state: next, id, created };
  }
  return { setExtras, setExtrasMany, toggleStar, addContext, collect, cleanExtras, LIMITS };
});

},
"./cards-ui.js":function(module,exports,require){
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./insights.js'), require('./lexigraph.js'));
  else root.WordWorkbenchCardsUI = factory(root.WordWorkbenchCore, root.WordWorkbenchInsights, root.WordWorkbenchLexigraph);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core, Insights, Lexigraph) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // 用字符图标而不是 emoji：emoji 在部分桌面环境会渲染成灰块。
  const SPEAKER = '▶';
  function make(doc) {
    const el = (tag, text, cls, parent) => {
      const node = doc.createElement(tag);
      if (text != null) node.textContent = String(text);
      if (cls) node.className = cls;
      if (parent) parent.appendChild(node);
      return node;
    };
    return { el };
  }
  // ---------- 卡片上的公共块（复习卡、词条行、浮卡共用） ----------
  function tagRow(parent, entry, el, options = {}) {
    const tags = Array.isArray(entry.tags) ? entry.tags : [];
    const plural = entry.plural || '';
    if (!tags.length && !plural && !options.force) return null;
    const row = el('div', null, 'ww-card-tags', parent);
    if (tags.length) {
      const group = el('div', null, 'ww-tag-group', row);
      for (const tag of tags) el('span', tag, 'ww-tag', group);
    }
    if (plural) {
      const group = el('div', null, 'ww-tag-group', row);
      el('span', '复数：' + plural, 'ww-tag ww-tag-muted', group);
    }
    return row;
  }
  function speakerButton(parent, entry, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const button = el('button', SPEAKER, 'ww-speaker', parent);
    button.type = 'button';
    button.setAttribute('aria-label', '朗读 ' + entry.word);
    button.title = '发音：有道词典在线音频；不可用时改用系统语音（快捷键 P）';
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!ctx.host.say) return;
      button.disabled = true;
      try {
        const result = await ctx.host.say(options.kind || 'word', options.text || entry.word, options.accent || 'uk');
        if (result && result.mode === 'speech') button.title = '在线发音不可用，已用系统语音朗读';
      } catch (error) { ctx.s.showError?.(error.message || String(error)); }
      finally { button.disabled = false; }
    });
    return button;
  }
  function phoneticLine(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const row = el('div', null, 'ww-phonetic-row', parent);
    if (entry.phonetic) el('span', entry.phonetic.replace(/^音标：/, '/').replace(/\/?$/, '/'), 'ww-phonetic', row);
    else if (entry.phoneticUk || entry.phoneticUs) el('span', '/' + (entry.phoneticUk || entry.phoneticUs) + '/', 'ww-phonetic', row);
    else { el('span', '音标：暂缺', 'ww-phonetic', row); return row; }
    if (entry.phoneticUk && entry.phoneticUs) el('span', '英 /' + entry.phoneticUk + '/ · 美 /' + entry.phoneticUs + '/', 'ww-phonetic ww-phonetic-detail', row);
    const speak = speakerButton(row, entry, ctx);
    if (entry.phoneticUk) {
      const us = el('button', '美', 'ww-ghost ww-speaker-alt', row);
      us.type = 'button'; us.title = '美式发音';
      us.addEventListener('click', event => { event.preventDefault(); void ctx.host.say('word', entry.word, 'us').catch(error => ctx.s?.setError?.(error.message)); });
    }
    return { row, speak };
  }
  function numberedSenses(parent, entry, el) {
    const box = el('ol', null, 'ww-sense-list', parent);
    entry.senses.forEach((sense, index) => {
      const item = el('li', null, 'ww-sense-item', box);
      el('span', String(index + 1), 'ww-sense-number', item);
      if (sense.pos) el('span', sense.pos, 'ww-sense-pos', item);
      el('span', sense.meaning, 'ww-sense-meaning', item);
    });
    return box;
  }
  function exampleList(parent, entry, el, limit = 3) {
    const rows = (Array.isArray(entry.examples) ? entry.examples : []).slice(0, limit);
    if (!rows.length) return null;
    const box = el('ul', null, 'ww-example-list', parent);
    for (const row of rows) {
      const item = el('li', null, '', box);
      el('p', row.english, 'ww-example-en', item);
      el('p', row.chinese, 'ww-example-cn', item);
    }
    return box;
  }
  function contextBlock(parent, entry, el, host, limit = 1) {
    const rows = (Array.isArray(entry.contexts) ? entry.contexts : []).slice(0, limit);
    if (!rows.length) return null;
    const box = el('div', null, 'ww-context-list', parent);
    for (const row of rows) {
      const block = el('div', null, 'ww-context', box);
      el('p', row.sentence, 'ww-context-sentence', block);
      if (row.path) {
        const link = el('button', '原文：' + row.path.split('/').pop() + (row.line ? ' · 第' + row.line + '行' : ''), 'ww-context-link', block);
        link.type = 'button';
        link.addEventListener('click', event => { event.preventDefault(); host.openSource?.(row.path); });
        link.title = row.path;
      }
    }
    return box;
  }
  // 外部词典来源：标签、例句、同根词、短语都来自在线词典，写明是哪一家、哪天补的。
  const PROVIDERS = { 'youdao-web': '有道词典（dict.youdao.com，在线）' };
  const providerName = id => PROVIDERS[id] || '在线词典（' + (id || '来源未标') + '）';
  function sourceLine(parent, entry, el) {
    if (!entry.extrasAt) return null;
    return el('p', '标签、例句、同根词来源：' + providerName(entry.extrasSource) + ' · 补全于 ' + String(entry.extrasAt).slice(0, 10), 'ww-source-line', parent);
  }
  function extrasSummary(parent, entry, el) {
    const parts = [];
    if (entry.derivatives && entry.derivatives.length) parts.push('同根词 ' + entry.derivatives.reduce((n, group) => n + group.words.length, 0) + ' 个');
    if (entry.phrases && entry.phrases.length) parts.push('短语 ' + entry.phrases.length + ' 条');
    if (entry.etymology) parts.push('有词源说明');
    if (!parts.length) return null;
    const box = el('details', null, 'ww-extras', parent);
    el('summary', parts.join(' · '), '', box);
    if (entry.etymology) el('p', entry.etymology, 'ww-etymology', box);
    for (const group of (entry.derivatives || []).slice(0, 4)) {
      const row = el('p', null, 'ww-deriv-row', box);
      if (group.pos) el('span', group.pos, 'ww-sense-pos', row);
      el('span', group.words.map(item => item.word + (item.tran ? '（' + item.tran + '）' : '')).join('；'), 'ww-deriv-list', row);
    }
    for (const phrase of (entry.phrases || []).slice(0, 6)) {
      const row = el('p', null, 'ww-phrase-row', box);
      el('strong', phrase.english, '', row); el('span', phrase.chinese, '', row);
    }
    return box;
  }
  // ---------- 复习卡：题面装饰（不能提前泄露释义） ----------
  function answerDecor(parent, entry, mode, ctx) {
    const { el } = make(parent.ownerDocument);
    const head = el('div', null, 'ww-card-head', parent);
    if (mode === 'recognition') {
      el('h2', entry.word, 'ww-prompt', head);
      const side = el('div', null, 'ww-card-head-side', head);
      speakerButton(side, entry, ctx);
      phoneticLine(side, entry, ctx);
    }
    tagRow(head, entry, el);
    return head;
  }
  function revealDetails(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const box = el('div', null, 'ww-reveal-details', parent);
    numberedSenses(box, entry, el);
    exampleList(box, entry, el);
    extrasSummary(box, entry, el);
    sourceLine(box, entry, el);
    return box;
  }
  function resultDetails(parent, entry, ctx, limit = 2) {
    const { el } = make(parent.ownerDocument);
    numberedSenses(parent, entry, el);
    exampleList(parent, entry, el, limit);
    contextBlock(parent, entry, el, ctx.host, 1);
    sourceLine(parent, entry, el);
    return parent;
  }
  // ---------- 词典补全按钮（显式点击即同意发送单词） ----------
  function enrichButton(parent, entry, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const button = el('button', entry.extrasAt ? '更新标签与例句' : '补全标签与例句', 'ww-ghost ww-enrich', parent);
    button.type = 'button';
    button.title = '向有道词典（dict.youdao.com，在线）发送这个单词，补全考试标签、双语例句、同根词；点击才会联网';
    button.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      if (!ctx.host.enrichWord) return;
      button.disabled = true; button.textContent = '查询中…';
      try {
        const extras = await ctx.host.enrichWord(entry.word);
        await ctx.host.saveExtras(entry.id, extras);
        button.textContent = '已补全';
      } catch (error) {
        button.textContent = entry.extrasAt ? '更新标签与例句' : '补全标签与例句';
        ctx.s?.setError?.(error.message || String(error));
      } finally { button.disabled = false; }
    });
    return button;
  }
  // ---------- 内容库筛选 ----------
  function filterBar(parent, state, screen, ctx) {
    const { el } = make(parent.ownerDocument);
    const bar = el('div', null, 'ww-filter-bar', parent);
    const chip = (label, active, onClick, count, into = bar) => {
      const node = el('button', null, 'ww-filter-chip' + (active ? ' ww-filter-on' : ''), into);
      node.type = 'button';
      node.appendChild(docText(node, label));
      if (count != null) el('span', String(count), 'ww-filter-count', node);
      node.addEventListener('click', onClick);
      node.setAttribute('aria-pressed', String(active));
      return node;
    };
    const entries = state.entries;
    const status = screen.libStatus || 'all';
    const statuses = [['all', '全部', entries.length], ['due', '到期', null], ['learning', '已开始', null], ['new', '未开始', null], ['starred', '已收藏', null], ['context', '有原文', null]];
    for (const [key, label, count] of statuses) chip(label, status === key, () => { screen.libStatus = key; screen.libLimit = 40; ctx.rerender(); }, count);
    // 词性筛选：按第一义项，最多 8 类。
    const posCounts = new Map();
    for (const entry of entries) { const label = Insights.posOf(entry); if (!label) continue; posCounts.set(label, (posCounts.get(label) || 0) + 1); }
    const topPos = [...posCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (topPos.length) {
      const row = el('div', null, 'ww-filter-row', parent);
      el('span', '词性', 'ww-filter-label', row);
      for (const [label, count] of topPos) chip(label + ' ' + count, screen.libPos === label, () => {
        screen.libPos = screen.libPos === label ? '' : label; screen.libLimit = 40; ctx.rerender();
      }, null, row);
    }
    return bar;
  }
  function docText(node, value) { return node.ownerDocument.createTextNode(value); }
  // ---------- 词条行：展开显示例句与上下文 ----------
  function rowDetails(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    if (!entry.examples?.length && !entry.contexts?.length && !entry.tags?.length) return null;
    const box = el('details', null, 'ww-row-details', parent);
    el('summary', ['例句', '标签', '原文'].filter((_, i) => [entry.examples?.length, entry.tags?.length, entry.contexts?.length][i]).join(' · '), '', box);
    tagRow(box, entry, el);
    exampleList(box, entry, el, 3);
    contextBlock(box, entry, el, ctx.host, 2);
    sourceLine(box, entry, el);
    return box;
  }
  // 星标按钮
  function starButton(parent, entry, ctx) {
    const { el } = make(parent.ownerDocument);
    const node = el('button', entry.starred ? '★' : '☆', 'ww-star' + (entry.starred ? ' ww-star-on' : ''), parent);
    node.type = 'button';
    node.setAttribute('aria-label', entry.starred ? '取消收藏 ' + entry.word : '收藏 ' + entry.word);
    node.setAttribute('aria-pressed', String(entry.starred === true));
    node.addEventListener('click', async event => {
      event.preventDefault(); event.stopPropagation();
      node.disabled = true;
      try { await ctx.host.toggleStar(entry.id); ctx.rerender?.(); } catch (error) { ctx.s?.setError?.(error.message); }
      finally { node.disabled = false; }
    });
    return node;
  }
  // ---------- 智能看板 ----------
  function renderBoard(parent, state, ctx, options = {}) {
    const { el } = make(parent.ownerDocument);
    const board = el('section', null, 'ww-board', parent);
    board.setAttribute('aria-label', '智能看板');
    const stats = Insights.dashboard(state, options);
    const leeches = Insights.leeches(state, { threshold: options.leechThreshold || 3 });
    // 顶部“已学习”：累计 / 天数 / 今日，与参考图同一行排开。
    const top = el('div', null, 'ww-board-summary', board);
    el('h2', '已学习', 'ww-board-title', top);
    const figures = el('div', null, 'ww-board-figures', top);
    const tile = (label, value, cls) => { const box = el('div', null, 'ww-board-tile ' + cls, figures); el('strong', value, '', box); el('span', label, '', box); };
    tile('累计', stats.entries, 'ww-tile-total');
    tile('天数', stats.activeDays, 'ww-tile-days');
    tile('今日', stats.todayAttempts, 'ww-tile-today');
    // 原学习足迹的热图挪进看板，紧跟在“已学习”下面。
    if (options.heat) {
      const heat = el('section', null, 'ww-board-section ww-board-heat', board);
      heat.appendChild(options.heat);
    }
    const pressure = el('section', null, 'ww-board-section', board);
    el('h3', '今天的压力', '', pressure);
    const row = el('div', null, 'ww-pressure-row', pressure);
    const cell = (label, value, hint) => { const box = el('div', null, 'ww-pressure-cell', row); el('strong', value, '', box); el('span', label, '', box); if (hint) el('small', hint, '', box); };
    cell('今日待复习', stats.dueTotal, '认词 ' + stats.due.recognition + ' · 默写 ' + stats.due.spelling);
    cell('每日新词上限', stats.newLimit === 0 ? '不限' : stats.newLimit, '未开始 ' + Math.min(stats.newWords.recognition, stats.newWords.spelling) + ' 个');
    el('p', '未来 7 天到期压力', 'ww-upcoming-title', pressure);
    const upcoming = el('div', null, 'ww-upcoming', pressure);
    const max = Math.max(1, ...stats.upcoming.map(row => row.count));
    for (const day of stats.upcoming) {
      const col = el('div', null, 'ww-upcoming-col', upcoming);
      col.title = day.day + '：' + day.count + ' 张卡到期';
      el('span', day.count, 'ww-upcoming-count', col);
      const track = el('div', null, 'ww-upcoming-bar', col);
      const fill = el('span', null, '', track); fill.style.height = (day.count ? Math.max(6, Math.round((day.count / max) * 100)) : 0) + '%';
      el('small', day.day.slice(5), 'ww-upcoming-day', col);
    }
    // 顽固词
    const stubborn = el('section', null, 'ww-board-section', board);
    const head = el('div', null, 'ww-board-head', stubborn);
    el('h3', '顽固词 · 遗忘 ' + leeches.threshold + ' 次以上', '', head);
    if (ctx.openAssistant) {
      const ask = el('button', '请 AI 分析今天', 'ww-ghost', head);
      ask.type = 'button';
      ask.addEventListener('click', () => ctx.openAssistant?.(stats, leeches));
    }
    if (!leeches.rows.length) el('p', '暂时没有达到阈值的词。答错与补练都计入次数，只作提醒，不代表掌握程度。', 'ww-empty', stubborn);
    else {
      const list = el('div', null, 'ww-leech-list', stubborn);
      for (const row of leeches.rows.slice(0, 30)) {
        const item = el('button', null, 'ww-leech', list); item.type = 'button';
        item.setAttribute('aria-label', row.word + '：遗忘 ' + row.lapses + ' 次');
        el('span', row.word, 'ww-leech-word', item);
        tagRow(item, { tags: (state.entries.find(entry => entry.id === row.id) || {}).tags || [] }, el);
        el('span', '遗忘 ' + row.lapses + ' 次', 'ww-leech-count', item);
        el('span', row.level, 'ww-leech-level ww-level-' + (row.level === '极高危' ? 'hot' : row.level === '高危' ? 'high' : 'watch'), item);
        item.addEventListener('click', () => ctx.startFor?.(row.id));
      }
    }
    el('p', leeches.note + ' ' + stats.note, 'ww-note', stubborn);
    // 图谱
    const graphSection = el('section', null, 'ww-board-section', board);
    board.destroy = renderGraph(graphSection, state, ctx, el);
    about(parent, el, ['看板只读：所有数字从现有作答记录与词条现算，不写入任何数据。', '学习日按本地 04:00 换日；未来 7 天压力按已有到期日统计。']);
    return board;
  }
  function about(parent, el, lines) {
    const wrap = el('details', null, 'ww-about', parent);
    el('summary', '说明', '', wrap);
    for (const line of lines) el('p', line, '', wrap);
    return wrap;
  }
  function renderGraph(parent, state, ctx, el) {
    const doc = parent.ownerDocument;
    const head = el('div', null, 'ww-board-head', parent);
    const model = Lexigraph.graph(state, { limit: 180 });
    const title = el('div', null, 'ww-graph-title', head);
    el('h3', '词汇知识图谱', '', title);
    const status = el('p', null, 'ww-graph-stats', title);
    el('span', null, 'ww-graph-dot', status);
    status.appendChild(doc.createTextNode('图谱就绪 · ' + model.stats.nodes + ' 节点 ' + model.stats.edges + ' 关系'));
    const tools = el('div', null, 'ww-graph-tools', head);
    const full = el('button', '全屏', 'ww-ghost', tools); full.type = 'button';
    // 批量补全入口：只有还有未补全的词时才出现。
    const missing = state.entries.filter(entry => !entry.extrasAt).length;
    if (missing && ctx.batchEnrich && ctx.host.enrichWord) {
      const batch = ctx.batch();
      const box = el('div', null, 'ww-batch', parent);
      const line = el('p', null, 'ww-batch-status', box);
      const describe = row => row.running ? '正在补全 ' + (row.done + row.failed) + ' / ' + row.total + '（成功 ' + row.done + '，跳过 ' + row.failed + '）'
        : missing + ' 个词还没有考试标签与例句；补全后会按标签聚成簇。数据来自有道词典（在线），点开始才联网。' + (row.message ? ' ' + row.message : '');
      line.textContent = describe(batch);
      const go = el('button', batch.running ? '停止' : '批量补全（' + missing + ' 个）', batch.running ? 'ww-ghost' : 'ww-primary', box); go.type = 'button';
      go.title = '会逐个向有道词典（dict.youdao.com，在线）发送单词（约每秒 1 个），每 20 个合并保存一次；可随时停止';
      go.addEventListener('click', () => {
        if (ctx.batch().running) { ctx.stopBatch(); go.disabled = true; go.textContent = '正在停止…'; return; }
        go.textContent = '停止'; go.className = 'ww-ghost';
        void ctx.batchEnrich(row => { if (line.isConnected) line.textContent = describe(row); });
      });
    }
    const wrap = el('div', null, 'ww-graph-wrap', parent);
    if (!model.nodes.length) { full.disabled = true; el('p', '还没有词条可作图；收录词条后即可查看。标签、同根词与短语仅在已有相应数据时显示。', 'ww-empty', wrap); return () => {}; }
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ww-graph'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', '词汇知识图谱：' + model.stats.tags + ' 个标签枢纽，' + model.stats.words + ' 个单词');
    const view = { x: 0, y: 0, scale: 1 };
    const apply = () => {
      const size = 1.44 * view.scale;
      svg.setAttribute('viewBox', (view.x - size / 2) + ' ' + (view.y - size / 2) + ' ' + size + ' ' + size);
    };
    apply();
    const edgeLayer = doc.createElementNS(NS, 'g'), nodeLayer = doc.createElementNS(NS, 'g'), labelLayer = doc.createElementNS(NS, 'g');
    svg.append(edgeLayer, nodeLayer, labelLayer);
    const byId = new Map(model.nodes.map(node => [node.id, node]));
    const lines = [], circles = new Map(), neighbours = new Map(model.nodes.map(node => [node.id, []]));
    for (const edge of model.edges) {
      const a = byId.get(edge.a), b = byId.get(edge.b);
      if (!a || !b) continue;
      const line = doc.createElementNS(NS, 'line');
      line.setAttribute('x1', a.x); line.setAttribute('y1', a.y); line.setAttribute('x2', b.x); line.setAttribute('y2', b.y);
      line.setAttribute('class', 'ww-graph-edge'); edgeLayer.appendChild(line);
      lines.push({ line, edge });
      neighbours.get(edge.a).push({ id: edge.b, edge }); neighbours.get(edge.b).push({ id: edge.a, edge });
    }
    let drag = null, dragged = false, releaseTimer = null, destroyed = false;
    const radius = node => node.kind === 'tag' ? 0.014 : node.kind === 'core' ? 0.0085 : 0.0062;
    for (const node of model.nodes) {
      const circle = doc.createElementNS(NS, 'circle');
      circle.setAttribute('cx', node.x); circle.setAttribute('cy', node.y); circle.setAttribute('r', radius(node));
      circle.setAttribute('class', 'ww-graph-node ww-graph-' + node.kind);
      const tip = doc.createElementNS(NS, 'title');
      tip.textContent = node.label + (node.tran ? '：' + node.tran : '') + (node.kind === 'tag' ? '（' + node.degree + ' 个词）' : '');
      circle.appendChild(tip); nodeLayer.appendChild(circle);
      circles.set(node.id, circle);
      // 每种节点均提供等价的键盘关系入口。
      circle.setAttribute('tabindex', '0');
      circle.setAttribute('role', 'button');
      circle.setAttribute('aria-label', '查看关系：' + node.label);
      circle.addEventListener('click', event => { event.stopPropagation(); if (!dragged) choose(node.id); });
      circle.addEventListener('keydown', event => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); choose(node.id); } });
      // 只给枢纽标字（与参考图一致）；单词在悬停时显示。
      if (node.kind === 'tag') {
        const label = doc.createElementNS(NS, 'text');
        label.setAttribute('x', node.x); label.setAttribute('y', node.y + radius(node) + 0.022);
        label.setAttribute('class', 'ww-graph-label'); label.textContent = node.label;
        labelLayer.appendChild(label);
      }
    }
    // 拖动平移、滚轮/按钮缩放；只改视口，不改数据。
    const toUnits = pixels => pixels * (1.44 * view.scale) / Math.max(1, svg.getBoundingClientRect().width);
    svg.addEventListener('pointerdown', event => {
      if (drag || (event.button != null && event.button !== 0)) return;
      if (releaseTimer != null) doc.defaultView.clearTimeout(releaseTimer);
      releaseTimer = null;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }; dragged = false;
    });
    svg.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const mx = event.clientX - drag.x, my = event.clientY - drag.y;
      if (!dragged && Math.abs(mx) + Math.abs(my) > 4) {
        dragged = true;
        svg.setPointerCapture?.(event.pointerId);
      }
      if (!dragged) return;
      view.x = drag.vx - toUnits(mx); view.y = drag.vy - toUnits(my); apply();
    });
    const release = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const id = drag.id; drag = null;
      if (svg.hasPointerCapture?.(id)) svg.releasePointerCapture(id);
      // The synthetic click follows pointerup: keep the drag guard until it has passed.
      releaseTimer = doc.defaultView.setTimeout(() => { dragged = false; releaseTimer = null; }, 0);
    };
    svg.addEventListener('pointerup', release); svg.addEventListener('pointercancel', release); svg.addEventListener('lostpointercapture', release);
    svg.addEventListener('pointerleave', event => { if (!dragged) release(event); });
    const zoom = factor => { view.scale = Math.min(3, Math.max(0.25, view.scale * factor)); apply(); };
    svg.addEventListener('wheel', event => { event.preventDefault(); zoom(event.deltaY > 0 ? 1.12 : 0.89); }, { passive: false });
    wrap.appendChild(svg);
    // 关系面板：紧跟在图下面；没选中时给一句操作提示。
    const detail = el('div', null, 'ww-graph-detail', parent);
    detail.setAttribute('aria-live', 'polite');
    const REL = { tag: '同属考试标签', derived: '同根/派生', phrase: '常用短语' };
    let chosen = '';
    function choose(id) {
      if (destroyed) return;
      chosen = id && chosen !== id ? id : '';
      const focus = new Set(chosen ? [chosen, ...neighbours.get(chosen).map(row => row.id)] : []);
      for (const [nodeId, circle] of circles) {
        circle.classList.toggle('ww-graph-dim', Boolean(chosen) && !focus.has(nodeId));
        circle.classList.toggle('ww-graph-chosen', nodeId === chosen);
      }
      for (const { line, edge } of lines) {
        const on = chosen && (edge.a === chosen || edge.b === chosen);
        line.classList.toggle('ww-graph-dim', Boolean(chosen) && !on);
        line.classList.toggle('ww-graph-hot', Boolean(on));
      }
      paint();
    }
    function link(parentNode, id, text) {
      const button = el('button', text, 'ww-graph-link', parentNode); button.type = 'button';
      button.addEventListener('click', () => choose(id));
      return button;
    }
    function paint() {
      detail.replaceChildren();
      const node = byId.get(chosen);
      if (!node) { el('p', '点一个圆点，查看它和哪些词相连、为什么相连；再点一次或点空白处取消。', 'ww-note', detail); return; }
      const head = el('div', null, 'ww-graph-detail-head', detail);
      el('strong', node.label, 'ww-graph-detail-word', head);
      el('span', model.kinds[node.kind] || node.kind, 'ww-tag', head);
      if (node.tran) el('p', node.tran, 'ww-graph-detail-tran', detail);
      const rows = neighbours.get(node.id);
      const group = (title, items, render) => {
        if (!items.length) return;
        const box = el('div', null, 'ww-graph-detail-group', detail);
        el('p', title + ' · ' + items.length, 'ww-graph-detail-title', box);
        const list = el('div', null, 'ww-graph-detail-list', box);
        for (const row of items.slice(0, 40)) render(list, row);
        if (items.length > 40) el('p', '另有 ' + (items.length - 40) + ' 个未展示', 'ww-note', box);
      };
      const nodeOf = row => byId.get(row.id);
      if (node.kind === 'tag') {
        group('这个标签下的词', rows.filter(row => nodeOf(row).kind === 'core'), (list, row) => link(list, row.id, nodeOf(row).label));
      } else {
        group(REL.tag, rows.filter(row => row.edge.rel === 'tag'), (list, row) => link(list, row.id, nodeOf(row).label));
        group(REL.derived + '（本词条记录）', rows.filter(row => row.edge.rel === 'derived' && row.edge.a === node.id), (list, row) => {
          const other = nodeOf(row);
          link(list, row.id, (row.edge.pos ? row.edge.pos + ' ' : '') + other.label + (other.tran ? '（' + other.tran + '）' : ''));
        });
        group(REL.phrase + '（本词条记录）', rows.filter(row => row.edge.rel === 'phrase' && row.edge.a === node.id), (list, row) => {
          const other = nodeOf(row);
          link(list, row.id, other.label + (other.tran ? '（' + other.tran + '）' : ''));
        });
        for (const [rel, title] of [['derived', '以下词条将本词列为同根/派生'], ['phrase', '以下词条收录了这个短语']]) {
          group(title, rows.filter(row => row.edge.rel === rel && row.edge.b === node.id), (list, row) => {
            const other = nodeOf(row);
            // edge.pos describes the recorded derivative (edge.b), not the source headword.
            link(list, row.id, other.label + (other.tran ? '（' + other.tran + '）' : ''));
          });
        }
        if (!rows.length) el('p', node.kind === 'core'
          ? '这个词还没有标签、同根词或短语数据。点“补全标签与例句”（或批量补全）后，这里会列出它的关系。'
          : '没有关联的已收录单词。', 'ww-note', detail);
      }
      if ((node.kind === 'core' || node.kind === 'derived') && node.entryId) {
        const practise = el('button', '练习这个词', 'ww-primary', detail); practise.type = 'button';
        practise.addEventListener('click', () => ctx.startFor?.(node.entryId));
      }
    }
    svg.addEventListener('click', () => { if (!dragged && chosen) choose(''); });
    paint();
    const legend = el('div', null, 'ww-graph-legend', wrap);
    for (const kind of ['tag', 'core', 'phrase', 'derived', 'collected']) {
      const item = el('span', null, '', legend);
      el('i', null, 'ww-graph-swatch ww-graph-' + kind, item);
      item.appendChild(doc.createTextNode(model.kinds[kind]));
    }
    const zoomRow = el('div', null, 'ww-graph-zoom', wrap);
    for (const [label, factor, name] of [['＋', 0.8, '放大'], ['－', 1.25, '缩小'], ['重置', 0, '重置视图']]) {
      const node = el('button', label, 'ww-ghost', zoomRow); node.type = 'button'; node.setAttribute('aria-label', name);
      node.addEventListener('click', () => { if (!factor) { view.x = 0; view.y = 0; view.scale = 1; apply(); } else zoom(factor); });
    }
    // 全屏：覆盖层会盖住顶部按钮，所以层内放“退出全屏”，并支持 Esc；关系面板也搬进层里，选中词时仍看得到。
    const exit = el('button', '退出全屏', 'ww-graph-exit ww-primary', wrap); exit.type = 'button';
    let fullOn = false;
    const onEscape = event => {
      if (!destroyed && fullOn && event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); setFull(false);
      }
    };
    function setFull(on) {
      if (destroyed || fullOn === on) return;
      fullOn = on;
      wrap.classList.toggle('ww-graph-full', on);
      full.textContent = on ? '退出全屏' : '全屏';
      full.setAttribute('aria-expanded', String(on));
      if (on) { wrap.appendChild(detail); doc.addEventListener('keydown', onEscape, true); exit.focus({ preventScroll: true }); }
      else { parent.insertBefore(detail, wrap.nextSibling); doc.removeEventListener('keydown', onEscape, true); if (full.isConnected) full.focus?.({ preventScroll: true }); }
    }
    full.addEventListener('click', () => setFull(!wrap.classList.contains('ww-graph-full')));
    exit.addEventListener('click', () => setFull(false));
    el('p', model.note, 'ww-note', parent);
    return () => {
      if (destroyed) return;
      destroyed = true; fullOn = false;
      doc.removeEventListener('keydown', onEscape, true);
      if (releaseTimer != null) doc.defaultView.clearTimeout(releaseTimer);
      if (drag && svg.hasPointerCapture?.(drag.id)) svg.releasePointerCapture(drag.id);
      drag = null; dragged = false;
      wrap.classList.remove('ww-graph-full');
      // Disposal must neither resurrect detached detail DOM nor steal focus from the next screen.
    };
  }
  return { tagRow, speakerButton, phoneticLine, numberedSenses, exampleList, contextBlock, extrasSummary,
    answerDecor, revealDetails, resultDetails, enrichButton, filterBar, rowDetails, starButton, renderBoard };
});

},
"./saved-dictionary.js":function(module,exports,require){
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

},
"./due-session.js":function(module,exports,require){
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./day-scheduler.js'));
  else globalThis.DueSession = factory(globalThis.DayScheduler);
})(function (Day) {
  'use strict';
  // Snapshot only: no scheduler, settings or state writes. Both directions use
  // the existing local 04:00 learning-day rule, not raw timestamp comparison.
  function queue(state, now = new Date(), rand = Math.random) {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw Error('学习时间无效');
    if (typeof rand !== 'function') throw Error('随机数生成器无效');
    const words = [], seen = new Set();
    for (const entry of state.entries) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      const cards = ['recognition', 'spelling'].filter(mode => {
        const progress = entry.progress?.[mode];
        if (!progress || !Number.isFinite(Date.parse(progress.dueAt))) return false;
        try { return Day.isDue(progress, now); } catch (_) { return false; }
      }).map(mode => ({ id: entry.id, mode, cohort: 'review' }));
      if (cards.length) words.push(cards);
    }
    for (let i = words.length - 1; i > 0; i--) {
      const value = rand();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error('随机数必须在 [0, 1) 内');
      const j = Math.floor(value * (i + 1));
      [words[i], words[j]] = [words[j], words[i]];
    }
    // Linear construction, without the small-group bitmask/search limit.
    // First pass separates words; second pass completes each due spelling.
    const second = words.filter(cards => cards.length === 2).map(cards => cards[1]);
    if (words.length > 1 && second.length && second[0].id === words[words.length - 1][0].id) {
      words.unshift(words.pop());
    }
    return words.map(cards => cards[0]).concat(second);
  }
  return { queue };
});

},
"./native-assistant.js":function(module,exports,require){
'use strict';

// Only bridge the registered command. Never inspect credentials, conversations,
// composers, DOM, or the native provider's execution service.
const COMMAND_ID = 'realclaudian:open-view';
const UNAVAILABLE = 'Claudian 对话入口不可用；请先在 Obsidian 中启用 Claudian 插件。';

function available(app) {
  const commands = app && app.commands;
  return Boolean(commands && typeof commands.executeCommandById === 'function'
    && commands.commands && Object.prototype.hasOwnProperty.call(commands.commands, COMMAND_ID)
    && commands.commands[COMMAND_ID]);
}

function safeModel(value) {
  if (typeof value !== 'string') return '';
  const model = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,199}$/.test(model) ? model : '';
}

async function info(app, readModel) {
  if (!available(app)) return { available: false, model: '', message: UNAVAILABLE };
  let model = '';
  try { if (typeof readModel === 'function') model = safeModel(await readModel()); } catch (_) { /* Native UI remains authoritative. */ }
  return { available: true, model, message: '在 Claudian 原生界面选择通道和模型、查看连续对话；打开不会自动发送。' };
}

async function open(app) {
  if (!available(app)) throw new Error(UNAVAILABLE);
  let result;
  try { result = await app.commands.executeCommandById(COMMAND_ID); }
  catch (_) { throw new Error('无法打开 Claudian 对话，请从命令面板打开 Claudian。'); }
  if (result !== true) throw new Error('Claudian 未确认打开命令；请检查插件是否启用。');
  // A dispatched open command is not evidence of rendering, model availability,
  // a sent prompt, or a successful provider response.
  return true;
}

module.exports = { COMMAND_ID, available, safeModel, info, open };

},
"./word-delete.js":function(module,exports,require){
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./sync-core.js'));
  else globalThis.WordWorkbenchDelete = factory(globalThis.WordWorkbenchCore, globalThis.WordWorkbenchSyncCore);
})(function (Core, Journal) {
  'use strict';
  // A deletion is an ordinary v1 journal row removal, NOT a snapshot-only save.
  // The immutable operation retains the original entry in changes[].before.
  // Actual answer events are never removed, rewritten, or synthesized here.
  const LEGACY = '整词删除和恢复需要学习日志模式；请先在现有同步面板核对并启用日志，不会自动修改同步设置。';
  const STALE = '词条或学习数据已更新，请重新打开删除确认；未删除任何词条。';
  const UNDO_STALE = '删除后已有其他保存或词条已重新收录，不能安全即时撤销；请核对原删除日志，不会合并或覆盖。';
  const eventsOf = (state, id) => state.events.filter(event => event.entryId === id);
  function payload(token) {
    if (typeof token !== 'string' || !token) throw new Error('缺少删除确认凭据');
    let value;
    try {
      value = JSON.parse(token);
      if (!value || Object.keys(value).sort().join(',') !== 'entry,events,revision' || !value.entry) throw new Error();
      Core.validateState({ ...Core.freshState(), revision: value.revision, entries: [value.entry], events: value.events });
      if (value.events.some(event => event.entryId !== value.entry.id) || Journal.canonical(value) !== token) throw new Error();
      if (value.revision >= Number.MAX_SAFE_INTEGER) throw new Error();
    } catch (_) { throw new Error('删除确认凭据无效，请重新打开确认'); }
    return value;
  }
  function receipt(token) {
    const value = payload(token);
    return { id: value.entry.id, word: value.entry.word, token, deletedRevision: value.revision + 1 };
  }
  function preview(state, id) {
    Core.validateState(state);
    const entry = state.entries.find(row => row.id === id);
    if (!entry) throw new Error('词条已不存在或已改名，请返回词条本');
    const events = eventsOf(state, id);
    const token = Journal.canonical({ revision: state.revision, entry, events });
    return { id, word: entry.word, senses: entry.senses.length, attempts: events.length, token, receipt: receipt(token) };
  }
  function remove(state, id, token) {
    Core.validateState(state);
    const old = payload(token);
    if (old.entry.id !== id) throw new Error(STALE);
    const index = state.entries.findIndex(row => row.id === id);
    if (index < 0 || state.revision !== old.revision
      || Journal.canonical({ revision: state.revision, entry: state.entries[index], events: eventsOf(state, id) }) !== token) throw new Error(STALE);
    const next = Core.clone(state);
    next.entries.splice(index, 1); next.revision++;
    return Core.validateState(next);
  }
  function restore(state, saved) {
    Core.validateState(state);
    if (!saved || typeof saved !== 'object') throw new Error('缺少即时撤销凭据');
    const original = receipt(saved.token), value = payload(saved.token);
    if (saved.id !== original.id || saved.word !== original.word || saved.deletedRevision !== original.deletedRevision) throw new Error('即时撤销凭据不匹配');
    if (state.revision !== original.deletedRevision || state.entries.some(row => row.id === original.id)
      || !Journal.equal(eventsOf(state, original.id), value.events)) throw new Error(UNDO_STALE);
    const next = Core.clone(state);
    next.entries.push(Core.clone(value.entry)); next.revision++;
    return Core.validateState(next);
  }
  function info(sync, intent) {
    const status = sync?.info?.();
    if (status?.mode !== 'journal') return { available: false, message: LEGACY };
    let intentKey;
    try { if (intent !== undefined) intentKey = Journal.canonical(intent); } catch (_) { /* Unserializable intent cannot retry. */ }
    if (status.pendingWrite) {
      // SyncHost deliberately rejects every different intent while a write is
      // uncertain. Only an already-submitted exact intent may unlock Retry.
      const same = intentKey !== undefined && sync.pendingWrite?.intent === intentKey;
      return { available: same, pending: true, retry: same, message: same
        ? '上次保存结果尚未确认，仅可重试同一操作，不会重复新增记录。'
        : '上次保存结果尚未确认，请先重试并确认原操作。' };
    }
    // A background refresh can verify the written op before the originating UI
    // receives its result. SyncHost then moves pendingWrite into receipts. Keep
    // the original UI token locked until its exact transact retry consumes that
    // receipt; otherwise Cancel could falsely promise to retain a deleted word.
    if (intentKey !== undefined && sync.receipts?.has(intentKey)) {
      return { available: !status.issue, pending: false, retry: true,
        message: status.issue || '上次记录已保存，请重试确认原操作结果；不会重复新增记录。' };
    }
    if (status.issue) return { available: false, message: status.issue };
    return { available: true, message: '删除仅移出词条本和复习队列，保留实际作答历史与原始日志；仅提供本窗口即时撤销，其他保存后可能失效。' };
  }
  function assertJournal(sync) {
    // Invoked inside transact after its refresh. Pending-write retries may bypass
    // this callback by design; SyncHost replays the exact already-written op.
    const status = info(sync);
    if (!status.available) throw new Error(status.message);
  }
  return { preview, receipt, remove, restore, info, assertJournal };
});

}};const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw Error('Unknown module '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');
