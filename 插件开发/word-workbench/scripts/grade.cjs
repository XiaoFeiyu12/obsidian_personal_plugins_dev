'use strict';
/**
 * 英语手写练习 · 一键批改引擎
 *
 * 由 Word Workbench 插件的「练习」模块调用，也可单独在终端运行：
 *   node grade.cjs                 # 自动识别翻译/写作，批改收件箱里全部图片
 *   node grade.cjs --dry-run       # 只列图片，不调用 AI、不删照片
 *   node grade.cjs --json          # 输出一行结果 JSON，供插件解析
 *   node grade.cjs --model=sonnet  # 指定模型（默认跟随 claude 的配置）
 *   node grade.cjs --list-models   # 列出 cc-switch / Claude CLI 提供的模型（JSON）
 *   node grade.cjs --module=writing# 强制按某一模块批改（调试用）
 *
 * 流程：收件箱照片 → 本机 Claude 读图、分类、转写并批改 → 纯文字笔记，保留原图。
 * 平台：Windows / Linux / macOS 均可；只依赖 Node 18+ 与已登录的 claude 命令。
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const vaultArg = process.argv.slice(2).find(arg => arg.startsWith('--vault='));
if (!vaultArg && !process.argv.includes('--list-models')) { console.error('Missing --vault=<absolute path>'); process.exit(1); }
if (vaultArg && !path.isAbsolute(vaultArg.slice(8))) { console.error('--vault must be absolute'); process.exit(1); }
const VAULT = vaultArg ? path.resolve(vaultArg.slice(8)) : '';
const STATE_FILE = path.join(VAULT, '90-\u52a9\u624b\u533a/\u82f1\u8bed\u6279\u6539/state.json');
const IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const MODULES = [
  { key: 'translation', label: '翻译', root: '10-知识体系/英语/翻译' },
  { key: 'writing', label: '写作', root: '10-知识体系/英语/写作' },
];

/** 四六级官方评分标准：满分 15 分，总体印象评分，五个档位。 */
const RUBRICS = {
  writing: [
    ['14 分档（13-15 分）', '切题。表达思想清楚，文字通顺、连贯，基本上无语言错误，仅有个别小错误。'],
    ['11 分档（10-12 分）', '切题。表达思想清楚，文字连贯，但有少量语言错误。'],
    ['8 分档（7-9 分）', '基本切题。有些地方表达思想不够清楚，文字勉强连贯，语言错误相当多，其中有一些是严重错误。'],
    ['5 分档（4-6 分）', '基本切题。表达思想不清楚，连贯性差，有较多的严重语言错误。'],
    ['2 分档（1-3 分）', '条理不清，思路紊乱，语言支离破碎或大部分句子均有错误，且多数为严重错误。'],
  ],
  translation: [
    ['13-15 分', '译文准确表达了原文的意思。用词贴切，行文流畅，基本上无语言错误，仅有个别小错。'],
    ['10-12 分', '译文基本上表达了原文的意思。文字通顺连贯，无重大语言错误。'],
    ['7-9 分', '译文勉强表达了原文的意思。用词欠准确，语言错误相当多，其中有些是严重语言错误。'],
    ['4-6 分', '译文仅表达了一小部分原文的意思。用词不准确，有相当多的严重语言错误。'],
    ['1-3 分', '译文支离破碎。除个别词语或句子，绝大部分文字没有表达原文意思。'],
  ],
};
const RUBRIC_TEXT = key => RUBRICS[key].map(([band, text]) => '- ' + band + '：' + text).join('\n');

const toPosix = p => p.split(path.sep).join('/');
const rel = p => toPosix(path.relative(VAULT, p));
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

function loadState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (state && state.schema === 1 && state.graded && typeof state.graded === 'object') return state;
  } catch (_) { /* 首次运行或台账损坏：从空台账开始 */ }
  return { schema: 1, graded: {} };
}

function saveState(state) {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
}

function signature(files) {
  return files.map(file => {
    const stat = fs.statSync(file);
    return rel(file) + '|' + stat.size + '|' + Math.round(stat.mtimeMs);
  }).join(';');
}

function imagesIn(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && !entry.name.startsWith('.') && IMAGE_RE.test(entry.name))
    .map(entry => path.join(dir, entry.name))
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

/**
 * 一组 = 收件箱下的一个子文件夹；散落的图片合并成一组，交给 AI 按内容再拆。
 * 不要求用户改名或建文件夹：一次练习的照片一起放进来即可。
 */
function collectGroups(inboxAbs) {
  if (!fs.existsSync(inboxAbs)) return [];
  const entries = fs.readdirSync(inboxAbs, { withFileTypes: true });
  const groups = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(inboxAbs, entry.name);
    const images = imagesIn(dir);
    if (images.length) groups.push({ id: rel(dir), dir: rel(dir), images });
  }
  const loose = entries.filter(entry => entry.isFile() && !entry.name.startsWith('.') && IMAGE_RE.test(entry.name))
    .map(entry => path.join(inboxAbs, entry.name));
  if (loose.length) groups.push({ id: rel(inboxAbs) + '/（散图）', dir: rel(inboxAbs), images: loose.sort() });
  return groups;
}

function uniqueNote(module, date) {
  const base = module.root + '/笔记/AI草稿/AI-批改-' + date;
  let candidate = base + '.md';
  let index = 2;
  while (fs.existsSync(path.join(VAULT, candidate))) candidate = base + '-' + index++ + '.md';
  return candidate;
}

function buildPrompt(groups, noteRels, forcedModule) {
  const files = groups.flatMap(group => group.images).map(file => '- ' + rel(file)).join('\n');
  const notes = MODULES.map(module => '- ' + module.label + '：' + noteRels[module.key]).join('\n');
  const classify = forcedModule
    ? `## 本次范围
用户已指定：这批图片全部按「${forcedModule.label}」批改，只写 ${noteRels[forcedModule.key]}，不要写另一个模块的笔记。`
    : `## 第一步：识别与分组
先给每张图判断三件事：属于**翻译**（中文段落 → 英文译文）还是**写作**（作文题/提纲 → 英文作文）；是题目、手写作答还是参考答案；和哪几张属于同一次练习。
翻译与写作**不能混在同一组**。散图里完全可能同时有翻译和写作，请按内容拆开。
文件名不可靠，一律以图片内容为准。同一张图里既有题目又有手写时，按主要部分归类。
缺少题目或参考时按能看到的内容工作，写明缺哪一项，不要凭空补题。
这些判断写进每组开头的「识别」一行。`;

  return `你是英语六级手写练习的批改助手。请严格按下面的规则工作，不要扩大范围。

## 先读规范
用 Read 工具读取 ${toPosix(VAULT)}/00-入口/英语手写批改.md。

## Vault 根目录
${toPosix(VAULT)}

## 收件箱里的图片（共 ${groups.reduce((n, group) => n + group.images.length, 0)} 张）
${files}

${classify}

## 评分标准（满分 15 分，总体印象评分，按识别出的类型选用）
### 写作
${RUBRIC_TEXT('writing')}

### 翻译
${RUBRIC_TEXT('translation')}

四、六级写作难度不同，本次按六级要求衡量。先定档，再在档内给一个整数估分；档位看整体印象，不逐句扣分，但证据要具体。

## 输出
每组只写进它所属模块的笔记：
${notes}

只写实际有内容的笔记；某个模块没有练习就不要创建该文件。同一个模块的多组写在同一篇笔记里。
frontmatter 必须包含：
kind: review
status: draft
created_at: ${today()}
ai_assistance: 由 Claude 批改，未经人工确认；手写转写可能有误
course: 英语六级

每组用二级标题（## 组名 · 类型），标题下先写一行「识别：翻译 · 题目+作答+参考」，然后按顺序写：

### 原题（转写）
完整转写题目图片里的文字；没有题目图就写「未提供」。

### 参考译文（转写）
完整转写参考答案图片里的文字；没有参考图就写「未提供」。

### 我的作答（转写）
逐句转写手写内容。不确定的字写 [?]，完全辨认不出的小段写「未能辨认」。不要为了通顺而猜测。

### 逐句意见
每条引用作答中的原文片段，并标注：
- \`错误\`：语法、拼写、漏译、误译；
- \`建议\`：用词、搭配、衔接、更自然的说法。
不同写法不等于错误，判错要给出理由。

### 评分
档位：X 分档（区间）；估分：N / 15。
用 2-4 条证据说明为什么落在这个档位：每条引用作答里的原文片段，分别对应切题程度、连贯与衔接、语言错误的性质与数量。
这是对照文字描述做的 AI 估分，不是官方阅卷分数；没有样卷可对照，宁可给区间，不要伪造精确度。

### 结论
是否建议重写，一句话理由。

### 可复用表达
从这一组里挑 3-6 条值得记住的表达，每条一行，**必须严格使用这个格式**：
- 中文提示 :: English expression :: 例句（没有例句就留空）
中文提示写使用场景或想表达的意思；英文写可直接套用的词块或句型。不要用编号、表格、加粗或额外说明。
这些行会被脚本自动导入素材库，格式错误会被跳过。

## 硬性限制
- **不要用 ![[...]] 或任何形式嵌入图片**；笔记只保留文字。
- 不修改、不移动、不删除任何图片。
- 不写"已掌握""已纠错"；估分只针对本次作答，不写成官方成绩或"已经达到某档"的长期结论。
- 不编造题目原文、页码、出处或参考答案。
- 只使用 Read、Glob、Grep、Write 四个工具；不要执行命令，不要联网。
- 除上面指定的笔记外，不要写入其他文件。`;
}

function runClaude(prompt, model) {
  const args = ['-p', '--output-format', 'json', '--permission-mode', 'acceptEdits',
    '--allowed-tools', 'Read', 'Write', 'Glob', 'Grep'];
  if (model) args.push('--model', model);
  const bin = process.env.WW_CLAUDE || 'claude';
  const options = { cwd: VAULT, input: prompt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30 * 60 * 1000 };
  // Windows 下 claude 是 .cmd，需要经由 cmd.exe；其他平台直接执行。
  if (process.platform === 'win32') return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', bin, ...args], options);
  return spawnSync(bin, args, options);
}

/** 从 --output-format json 的 stdout 里取实际使用的模型。 */
function modelOf(stdout) {
  const text = String(stdout || '');
  try {
    const data = JSON.parse(text.trim());
    const usage = data && data.modelUsage;
    if (usage && typeof usage === 'object') {
      const [key] = Object.keys(usage);
      const item = (key && usage[key]) || {};
      if (item.canonicalModel) return item.canonicalModel;
      if (key) return key;
    }
  } catch (_) { /* 非纯 JSON：退回正则 */ }
  const match = text.match(/"canonicalModel"\s*:\s*"([^"]+)"/) || text.match(/"model"\s*:\s*"([^"]+)"/);
  return match ? match[1] : '';
}

/** 给笔记补上 module / ai_model，便于以后筛选；不改动正文。 */
function stampNote(noteRel, module, model) {
  const abs = path.join(VAULT, noteRel);
  if (!fs.existsSync(abs)) return '';
  let text = fs.readFileSync(abs, 'utf8');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (match) {
    let front = match[1];
    if (!/^module:/m.test(front)) front += '\nmodule: ' + module;
    if (model && !/^ai_model:/m.test(front)) front += '\nai_model: ' + model;
    text = '---\n' + front + '\n---\n' + text.slice(match[0].length);
  } else {
    text = '---\nmodule: ' + module + (model ? '\nai_model: ' + model : '') + '\n---\n\n' + text;
  }
  fs.writeFileSync(abs, text, 'utf8');
  return text;
}

/** 提取「可复用表达」小节里的 `中文 :: 英文 :: 例句` 行。 */
function parseMaterials(text) {
  const items = [];
  let inside = false;
  for (const line of String(text).split(/\r?\n/)) {
    if (/^###?\s*可复用表达/.test(line.trim())) { inside = true; continue; }
    if (inside && /^#{1,3}\s/.test(line.trim())) { inside = false; continue; }
    if (!inside) continue;
    const match = line.match(/^\s*[-*]\s*(.+?)\s*::\s*(.+?)(?:\s*::\s*(.*))?$/);
    if (!match) continue;
    const chinese = match[1].trim(), english = match[2].trim(), example = (match[3] || '').trim();
    if (!chinese || !english || chinese.length > 200 || english.length > 400) continue;
    items.push({ chinese, english, example });
  }
  return items.slice(0, 40);
}

/**
 * 读取 cc-switch / Claude Code 落盘的模型菜单（~/.claude/settings.json 的 modelPicker）。
 * 插件用它生成和 Claudian 同源的模型下拉菜单；读不到时返回空列表，由插件退回内置选项。
 */
function listModels() {
  const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
  let file;
  try { file = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); }
  catch (error) { return { ok: false, error: '读不到模型配置：' + error.message, models: [] }; }
  const rows = Array.isArray(file?.modelPicker?.options) ? file.modelPicker.options : [];
  const models = [];
  for (const row of rows) {
    const value = String(row?.model ?? '').trim();
    if (!value || models.some(model => model.value === value)) continue;
    models.push({ value, label: String(row?.label ?? value).trim() || value });
  }
  return { ok: true, source: settingsPath, defaultModel: String(file?.model ?? ''), models };
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list-models')) { console.log(JSON.stringify(listModels())); return; }
  const json = args.includes('--json');
  const dryRun = args.includes('--dry-run');
  const moduleArg = ((args.find(arg => arg.startsWith('--module=')) || '').split('=')[1] || '').trim();
  const modelArg = ((args.find(arg => arg.startsWith('--model=')) || '').split('=')[1] || '').trim();
  const inboxArg = (args.find(arg => arg.startsWith('--inbox=')) || '').split('=')[1];
  const forcedModule = moduleArg ? MODULES.find(row => row.key === moduleArg) : null;
  const log = text => { if (!json) console.log(text); };
  const fail = message => {
    if (json) console.log(JSON.stringify({ ok: false, error: message }));
    else console.error(message);
    process.exitCode = 1;
  };

  if (moduleArg && !forcedModule) { fail('未知模块：' + moduleArg + '（只支持 translation / writing）'); return; }
  if (args.includes('--clean-graded')) {
    fail('已停用批量清理。请在 Obsidian 核对原图后逐张处理。');
    return;
  }
  const inboxAbs = inboxArg ? path.resolve(inboxArg) : path.join(VAULT, '90-助手区/英语批改/收件箱');
  const state = loadState();
  const groups = collectGroups(inboxAbs);
  if (!groups.length) { log('收件箱里没有图片。'); return; }
  const images = groups.flatMap(group => group.images);
  if (dryRun) {
    log('收件箱待批改 ' + groups.length + ' 组、' + images.length + ' 张图片（模块由内容自动识别）：');
    for (const group of groups) log('  · ' + group.id + '（' + group.images.length + ' 张）');
    if (json) console.log(JSON.stringify({ ok: true, dryRun: true, groups: groups.length, images: images.length }));
    return;
  }

  const date = today();
  const noteRels = Object.fromEntries(MODULES.map(module => [module.key, uniqueNote(module, date)]));
  log('正在批改，可能需要一两分钟……');
  const result = runClaude(buildPrompt(groups, noteRels, forcedModule), modelArg);
  const model = modelOf(result.stdout);
  const written = [];
  for (const module of MODULES) {
    const noteRel = noteRels[module.key];
    if (!fs.existsSync(path.join(VAULT, noteRel))) continue;
    const text = stampNote(noteRel, module.key, model);
    if (!text.trim()) continue;
    written.push({ module: module.key, note: noteRel, text });
  }
  if (result.error || result.status !== 0) {
    const tail = String(result.stderr || '').trim().split('\n').slice(-4).join(' ');
    fail('批改失败：' + (result.error?.message || '退出码 ' + result.status) + (tail ? ' · ' + tail : '') + (written.length ? '（已生成部分笔记，未删除照片）' : ''));
    return;
  }
  if (!written.length) {
    const tail = String(result.stdout || '').trim().slice(-300);
    fail('批改没有生成任何笔记' + (tail ? '：' + tail : '') + '。照片未删除。');
    return;
  }
  if (!written.some(row => row.text.includes('转写'))) {
    fail('批改笔记里没有转写内容。请检查笔记后重试。');
    return;
  }

  const signatures = new Map(groups.map(group => [group.id, signature(group.images)]));
  const at = new Date().toISOString();
  for (const group of groups) {
    state.graded[group.id] = { at, note: written[0].note, notes: written.map(row => row.note), signature: signatures.get(group.id) };
  }
  saveState(state);

  const notes = written.map(row => ({
    module: row.module,
    note: row.note,
    groups: (row.text.match(/^##\s+/gm) || []).length,
    materials: parseMaterials(row.text).length,
  }));
  const materials = Object.fromEntries(written.map(row => [row.module, parseMaterials(row.text)]));

  if (json) {
    console.log(JSON.stringify({ ok: true, model, notes, images: images.length, deleted: 0, kept: true, materials }));
  } else {
    for (const row of notes) console.log('已写入：' + row.note + '（' + row.groups + ' 组，素材 ' + row.materials + ' 条）');
    console.log('模型：' + (model || '未知（跟随 claude 默认配置）'));
    console.log('原始照片已保留。');
  }
}

main();
