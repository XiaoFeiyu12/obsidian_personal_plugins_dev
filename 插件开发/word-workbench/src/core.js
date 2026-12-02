(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else globalThis.WordWorkbenchCore = factory();
})(function () {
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
    if (!value || value.schema !== 1 || !Array.isArray(value.entries) || !Array.isArray(value.events) || !Array.isArray(value.legacyEvents) || !Array.isArray(value.imports)) throw new Error('插件数据格式不匹配；已停止，未覆盖原数据');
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
        if (progress != null && (!Number.isFinite(new Date(progress.dueAt).getTime()) || ['intervalDays', 'reviews', 'correct', 'lapses'].some(key => !Number.isSafeInteger(progress[key]) || progress[key] < 0))) throw new Error('复习排期数据损坏');
        if (progress != null && ((progress.ease != null && (!Number.isFinite(progress.ease) || progress.ease < 1.3 || progress.ease > 5)) || (progress.repetitions != null && (!Number.isSafeInteger(progress.repetitions) || progress.repetitions < 0)))) throw new Error('间隔复习参数损坏');
      }
    }
    const eventIds = new Set();
    for (const event of value.events) {
      if (!event || !event.id || eventIds.has(event.id) || !['recognition', 'spelling'].includes(event.mode) || typeof event.correct !== 'boolean' || !Number.isFinite(new Date(event.at).getTime())) throw new Error('复习日志格式损坏或重复');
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
    return { due, legacyFresh, typedFresh: limit === 0 ? typedFresh : typedFresh.slice(0, limit) };
  }
  function queueFor(state, mode, now = new Date(), all = false) {
    if (!['recognition', 'spelling'].includes(mode)) throw new Error('未知复习模式');
    if (all) return state.entries.slice().sort(byWord).map(e => e.id);
    // Due reviews first, then every imported word, then a daily-capped batch of newly typed words.
    const tiers = queueTiers(state, mode, now);
    return [...tiers.due, ...tiers.legacyFresh, ...tiers.typedFresh].map(e => e.id);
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
  // 复习队列：每轮打乱，但到期词仍排在未开始的新词之前。
  // 队列只在本轮开始时生成一次，作答过程中不会重排。
  function shuffledQueue(state, mode, now = new Date(), rand = Math.random) {
    const tiers = queueTiers(state, mode, now);
    return [...shuffle(tiers.due, rand), ...shuffle(tiers.legacyFresh, rand), ...shuffle(tiers.typedFresh, rand)].map(e => e.id);
  }
  // 混合模式：两方向的到期词先混排，其后是旧导入新词、当日新录词，各层次内部打乱。
  function combinedQueue(state, now = new Date(), rand = Math.random) {
    const tiers = ['spelling', 'recognition'].map(mode => ({ mode, ...queueTiers(state, mode, now) }));
    const pick = field => shuffle(tiers.flatMap(tier => tier[field].map(e => ({ id: e.id, mode: tier.mode }))), rand);
    return [...pick('due'), ...pick('legacyFresh'), ...pick('typedFresh')];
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
  function review(state, { id, mode, correct, grade = correct ? 3 : 1, typed = '', eventId, at = new Date().toISOString() }) {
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
    queueFor, queueTiers, shuffle, shuffledQueue, combinedQueue, newWordQuota, schedule, mistakeQueue, review, acceptTypedAsCorrect, todayStats, parseSRSchedule, bestSchedule, applyLegacySchedules, Dictionary };
});
