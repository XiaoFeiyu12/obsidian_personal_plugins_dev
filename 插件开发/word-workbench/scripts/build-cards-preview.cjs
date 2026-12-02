'use strict';
// 0.7.0 合成预览：只读自构建产物，合成词条在内存里生成，不读 data.json、不联网、不写文件。
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'output/cards');
const candidate = path.join(output, 'word-workbench');
const bundle = fs.readFileSync(path.join(candidate, 'main.js'), 'utf8');
const start = bundle.indexOf('const factories={'), end = bundle.indexOf('const cache=new Map();');
if (start < 0 || end < 0) throw Error('候选包结构异常，找不到工厂表');
const factoriesText = bundle.slice(start, end);
// 先在 Node 里跑一遍工厂表，确认所有模块都能装配（不接触宿主 API）。
const box = { exports: {} };
vm.runInNewContext(bundle.replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('Host disabled'); } });
const ids = Object.keys(box.exports);
for (const id of ['./core.js', './ui.js', './cards-ui.js', './insights.js', './lexigraph.js', './collect.js', './enrich.js']) {
  if (!ids.includes(id)) throw Error('缺少模块 ' + id);
}
const fixture = `
const Core = load('./core.js');
function sample() {
  let state = Core.freshState();
  // 本预览的合成作答使用 cycle-day-v3，必须与候选包校验的 schema 2 一致。
  // 只修内存 fixture，不迁移真实 data.json。
  state.schema = 2;
  const words = [
    ['analogy', 'n.', '类比，比拟；用类比方法，进行比照；同功', ['CET6','考研','IELTS','TOEFL','GRE','GMAT','SAT'], 'analogies',
      [{english:'The analogy between music and fragrance has stuck.',chinese:'音乐与香味的类比已经深入人心了。'},
       {english:'The teacher drew an analogy between the human heart and a pump.',chinese:'老师打了个比喻，把人的心脏比作水泵。'},
       {english:'That analogy really stinks.',chinese:'这个类比真的很烂。'}],
      [{pos:'adj.',words:[{word:'analogous',tran:'类似的'},{word:'analog',tran:'模拟的'},{word:'analogue',tran:'类似物'}]},
       {pos:'adv.',words:[{word:'analogously',tran:'类似地'}]}],
      [{english:'by analogy',chinese:'用类推的方法'},{english:'draw an analogy between',chinese:'把二者加以比较'}]],
    ['stimulate', 'vt.', '刺激，激发；使兴奋', ['CET4','考研'], '', [], [], [{english:'exercise stimulates circulation',chinese:'运动促进血液循环'}]],
    ['subtle', 'adj.', '微妙的；敏锐的；不明显的', ['CET6','考研'], '', [], [{pos:'n.',words:[{word:'subtlety',tran:'微妙'}]}], []],
    ['imperative', 'adj.', '必要的，紧迫的；祈使的', ['CET6','GRE'], '', [], [], []],
    ['cumbersome', 'adj.', '笨重的；繁琐的', ['TOEFL'], '', [], [], []],
    ['fraction', 'n.', '分数；小部分', ['CET4'], 'fractions', [], [], []],
    ['take off', '', '起飞；脱掉；突然成功', ['CET4'], '', [], [], []]
  ];
  for (const [word, pos, meaning, tags, plural, examples, derivatives, phrases] of words) {
    state = Core.addWord(state, word, { pos, meaning }, '', [], '10-知识体系/英语/词汇/每日单词/2026-11-13.md');
    const id = Core.idOf(word);
    // 合成样例保证每词都有标签和至少一条双语例句，便于核对卡片布局。
    const filled = examples.length ? examples : [{ english: 'A synthetic example for ' + word + '.', chinese: '合成例句：' + word + ' 的演示用法。' }];
    state.entries.find(row => row.id === id).tags = tags.length ? tags : ['考研'];
    state.entries.find(row => row.id === id).plural = plural;
    state.entries.find(row => row.id === id).examples = filled;
    state.entries.find(row => row.id === id).derivatives = derivatives;
    state.entries.find(row => row.id === id).phrases = phrases;
    const ipa = { analogy: 'əˈnælədʒi', stimulate: 'ˈstɪmjuleɪt', subtle: 'ˈsʌtl', imperative: 'ɪmˈperətɪv', cumbersome: 'ˈkʌmbəsəm', fraction: 'ˈfrækʃn', 'take off': 'teɪk ɔːf' }[word];
    state.entries.find(row => row.id === id).phonetic = '音标：/' + ipa + '/';
    state.entries.find(row => row.id === id).phoneticUk = ipa;
    state.entries.find(row => row.id === id).phoneticUs = ipa;
    state.entries.find(row => row.id === id).extrasAt = '2026-11-13T10:00:00.000Z';
    state.entries.find(row => row.id === id).extrasSource = 'youdao-web';
  }
  const analogy = state.entries.find(row => row.id === Core.idOf('analogy'));
  analogy.contexts = [{ path:'10-知识体系/英语/词汇/每日单词/2026-11-13.md', line:412,
    sentence:'Quantitative investment aims to maximize the return by analogy with classical mechanics.', at:'2026-11-13T10:00:00.000Z' }];
  analogy.starred = true;
  state = Core.addWord(state, 'investment', { pos: 'n.', meaning: '投资；投入' }, '', [], '10-知识体系/英语/词汇/每日单词/2026-11-13.md');
  // 这个词在循环外补录，同样要有标签与例句，否则抽到它时卡片会缺块。
  const investment = state.entries.find(row => row.id === Core.idOf('investment'));
  investment.tags = ['高中', 'CET4', 'CET6', '考研', '商务英语'];
  investment.plural = 'investments';
  investment.extrasAt = '2026-11-13T10:00:00.000Z'; investment.extrasSource = 'youdao-web';
  investment.examples = [{ english: 'Training is an investment not a cost.', chinese: '培训是一种投资而不是一种花费。' }];
  investment.phonetic = '音标：/ɪnˈvestmənt/'; investment.phoneticUk = 'ɪnˈvestmənt'; investment.phoneticUs = 'ɪnˈvestmənt';
  const now = new Date();
  const make = (word, mode, grade, correct, daysAgo, suffix) => ({ id: 'demo-' + word + '-' + suffix, entryId: Core.idOf(word),
    word, mode, grade, correct, typed: mode === 'spelling' ? word : '', at: new Date(now.getTime() - daysAgo * 86400000).toISOString(),
    day: new Date(now.getTime() - daysAgo * 86400000).toISOString().slice(0, 10),
    scheduler: 'cycle-day-v3', supplemental: false, explicitForget: !correct });
  // 顽固词样例：三个词分别达到 4/3/3 次遗忘，另有两个只错 2 次用于核对阈值。
  state.events.push(make('stimulate', 'recognition', 1, false, 1, 'a'), make('stimulate', 'recognition', 2, false, 3, 'b'),
    make('stimulate', 'spelling', 1, false, 4, 'c'), make('stimulate', 'spelling', 1, false, 10, 'd'),
    make('subtle', 'recognition', 1, false, 2, 'a'), make('subtle', 'spelling', 1, false, 5, 'b'),
    make('subtle', 'spelling', 1, false, 11, 'c'), make('cumbersome', 'recognition', 2, false, 6, 'a'),
    make('cumbersome', 'recognition', 1, false, 12, 'b'), make('cumbersome', 'spelling', 1, false, 13, 'c'),
    make('imperative', 'spelling', 1, false, 7, 'a'), make('fraction', 'recognition', 2, false, 14, 'a'),
    make('analogy', 'recognition', 3, true, 2, 'a'), make('analogy', 'recognition', 4, true, 8, 'b'),
    make('fraction', 'recognition', 3, true, 9, 'b'));
  for (const entry of state.entries.slice(0, 4)) {
    entry.progress.recognition = { dueAt: new Date(now.getTime() - 86400000).toISOString(), intervalDays: 3, ease: 2.5,
      repetitions: 1, lastGrade: 3, scheduler: 'cycle-day-v3', reviews: 2, correct: 1, lapses: 1 };
  }
  state.entries[0].progress.spelling = { dueAt: new Date(now.getTime() + 2 * 86400000).toISOString(), intervalDays: 7, ease: 2.5,
    repetitions: 2, lastGrade: 3, scheduler: 'cycle-day-v3', reviews: 3, correct: 3, lapses: 0 };
  return Core.validateState(state);
}
globalThis.sampleState = sample;
`;

const page = (css) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src 'none'; img-src data:">
<title>0.7.0 卡片复习 · 合成预览</title><style>
body{margin:0;font:15px system-ui;background:var(--background-primary);color:var(--text-normal);
  --background-primary:#fafbf9;--background-secondary:#fff;--background-secondary-alt:#f0f2ef;
  --background-modifier-border:#d5ddd4;--text-normal:#202b25;--text-muted:#59675d;--text-faint:#6e7d72;
  --interactive-accent:#2f6654;--text-on-accent:#fff;--color-green:#2f7656;--color-orange:#9e5a31;--color-red:#b23b3b}
body.theme-dark{--background-primary:#1c211e;--background-secondary:#242b26;--background-secondary-alt:#303a32;
  --background-modifier-border:#404d43;--text-normal:#eef2ed;--text-muted:#bdc9bf;--text-faint:#9cae9f;
  --interactive-accent:#9dc8a8;--text-on-accent:#132719;--color-green:#a1cdb0;--color-orange:#e2b98b;--color-red:#e59a9a}
button,input,select,textarea{font:inherit}
.preview-controls{padding:12px;display:flex;flex-wrap:wrap;gap:8px;border-bottom:1px solid var(--background-modifier-border)}
.preview-controls button{min-height:44px;border:1px solid var(--background-modifier-border);border-radius:8px;background:var(--background-secondary);color:inherit;padding:8px 12px}
.preview-controls button[aria-pressed="true"]{border-color:var(--interactive-accent);font-weight:600}
.preview-controls p{width:100%;margin:0;font-size:12px;color:var(--text-muted)}
main{max-width:900px;margin:0 auto;padding:12px}
${css}
</style></head><body>
<nav class="preview-controls" aria-label="合成预览导航">
<p>合成内容 · 仅内存：不读真实学习数据、不联网、不朗读、不调用 AI。刷新即重置。</p>
<button data-preview-view="review" aria-pressed="true">卡片复习</button>
<button data-preview-view="library">内容库</button>
<button data-preview-view="board">智能看板</button>
<button data-preview-view="assistant">AI 对话</button>
<button data-preview-view="reveal">认词展开</button>
<button id="theme">切换深浅色</button>
</nav>
<main id="root"></main>
<script>
${factoriesText}
const cache = new Map();
function load(id){ if(cache.has(id)) return cache.get(id).exports; const m={exports:{}}; cache.set(id,m); factories[id](m,m.exports,load); return m.exports; }
${fixture}
let data = sampleState();
const log = [];
const tick = () => new Promise(r => setTimeout(r, 30));
// 预览宿主：所有写操作只改内存里的合成 state，并记下调用，便于核对“点了才发请求”。
const host = {
  preview: true,
  getState: () => data,
  syncInfo: () => ({ mode: 'legacy', pending: 0, records: 0, conflicts: [], issue: '', pendingWrite: null }),
  refreshSync: async () => {},
  enableSync: async () => {},
  canImport: () => false,
  sourceExists: () => true,
  lookup: async () => { throw Error('旧本地词典入口已停用'); },
  lookupReference: async (word, options = {}) => {
    const saved = load('./saved-dictionary.js').reference(data, word);
    if (saved && !options.forceOnline) return saved;
    if (options.consent !== true) throw Error('未主动查询');
    log.push({kind:'online-lookup',word,forceOnline:options.forceOnline === true});
    if (globalThis.onlineFixture?.fail) throw Error('合成离线场景');
    if (globalThis.onlineFixture?.delay) await new Promise(resolve => { globalThis.onlineFixture.resolve = resolve; });
    return {word,query:word,provider:'iciba-web',sourceUrl:'https://www.iciba.com/word?w=' + encodeURIComponent(word),
      rows:[{pos:'n.',meaning:'合成在线释义（仅演示）'}],phonetics:[{accent:'UK',text:'ˈsæmpl'}],
      examples:[],phrases:[],notices:['合成预览，不是真实词典结果'],saved:false};
  },
  phonetic: async word => load('./saved-dictionary.js').phonetic(data, word),
  addWord: async (word, sense, phonetic, source) => { data = Core.addWord(data, word, sense, phonetic || '', [], source || ''); log.push({kind:'save-word',word}); },
  saveAliases: async () => {},
  saveMaterial: async () => {},
  rewriteMaterial: async () => {},
  suggestRewrite: async () => { throw Error('合成预览不调用 AI'); },
  saveRefinement: async () => {},
  reviewRefinement: async () => { throw Error('合成预览不调用 AI'); },
  readPracticeDraft: async () => null,
  canRefine: () => false,
  addTopic: async () => {},
  renameTopic: async () => {},
  updateWord: async () => {},
  record: async event => {
    data = Core.review(data, { ...event, scheduler: event.scheduler || 'cycle-day-v3' });
    log.push({ kind: 'review', word: event.id, mode:event.mode, grade: event.grade });
  },
  acceptTyped: async () => {},
  openSource: () => { log.push({ kind: 'open-source' }); },
  canGrade: () => false,
  practiceInbox: async () => null,
  practiceNotes: async () => [],
  practiceConfig: () => ({ keepImages: false, model: '' }),
  setPracticeModel: async () => '',
  practiceModelChoices: async () => ({ choices: [], current: '' }),
  claudianModel: async () => '合成模型',
  gradePractice: async () => {},
  cleanPracticeImages: async () => {},
  importPractice: async () => {},
  openPath: () => {},
  say: async (kind, text, accent) => { log.push({ kind: 'say', text, accent }); return { mode: 'audio' }; },
  enrichWord: async word => { log.push({ kind: 'enrich', word }); throw Error('合成预览不联网：真实插件会在这里请求在线词典'); },
  saveExtras: async (id, extras) => { data = load('./collect.js').setExtras(data, id, extras); },
  toggleStar: async id => { data = load('./collect.js').toggleStar(data, id); log.push({ kind: 'star', id }); },
  nativeAssistantInfo: async () => ({available:!globalThis.nativeFixture?.unavailable,model:'deepseek:demo/demo-model',message:'合成入口，仅记录命令，不打开真实应用'}),
  wordDeleteInfo: intent => { const f=globalThis.deleteFixture||{},pending=f.pendingIntent?{intent:f.pendingIntent}:null;return load('./word-delete.js').info({pendingWrite:pending,receipts:new Map(f.receiptIntent?[[f.receiptIntent,'synthetic-op']]:[]),info:()=>({mode:f.legacy?'legacy':'journal',issue:pending?'合成保存结果待确认':'',pendingWrite:Boolean(pending)})},intent); },
  deleteWord: async (id,token) => { const f=globalThis.deleteFixture||{},intent=load('./sync-core.js').canonical(['word-delete',id,token]);if(f.fail)throw Error('合成删除保存失败');if(f.legacy)throw Error('请先启用记录合并');if(f.receiptIntent===intent){f.receiptIntent='';return load('./word-delete.js').receipt(token);}if(f.pendingOnce){f.pendingOnce=false;f.pendingIntent=intent;throw Error('合成删除结果待确认');}const remove=load('./word-delete.js');data=remove.remove(data,id,token);f.pendingIntent='';log.push({kind:'delete-word',id});return remove.receipt(token); },
  restoreWord: async receipt => { const f=globalThis.deleteFixture||{},intent=load('./sync-core.js').canonical(['word-restore',receipt]);if(f.restoreFail)throw Error('合成撤销保存失败');if(f.legacy)throw Error('请先启用记录合并');if(f.receiptIntent===intent){f.receiptIntent='';return data;}if(f.restorePendingOnce){f.restorePendingOnce=false;f.pendingIntent=intent;throw Error('合成撤销结果待确认');}data=load('./word-delete.js').restore(data,receipt);f.pendingIntent='';log.push({kind:'restore-word',id:receipt.id});return data; },
  openNativeAssistant: async () => { if(globalThis.nativeFixture?.fail) throw Error('合成命令失败'); log.push({kind:'native-open',command:'realclaudian:open-view'}); return true; }
};
const UI = load('./ui.js');
let ui = null;
async function mount() {
  if (ui) ui.destroy();
  document.getElementById('root').replaceChildren();
  ui = UI.mount(document.getElementById('root'), host);
}
const press = async label => {
  const node = [...document.querySelectorAll('#root button')].find(b => b.textContent === label || b.textContent.startsWith(label));
  if (!node) throw Error('Missing button: ' + label);
  node.click(); await tick();
};
globalThis.showCards = async view => {
  await mount();
  if (view === 'review') { await press('卡片复习'); }
  if (view === 'reveal') { await press('卡片复习'); }
  if (view === 'library') { await press('词条本'); }
  if (view === 'board') { await press('智能看板'); }
  if (view === 'assistant') { await press('智能看板'); await press('请 AI 分析今天'); }
  if (view === 'reveal') {
    // 认词卡：翻面后才出现释义、例句与四档按钮
    const show = [...document.querySelectorAll('#root button')].find(b => b.textContent === '显示答案');
    if (show) { show.click(); await tick(); }
  }
  document.querySelectorAll('[data-preview-view]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.previewView === view)));
};
document.querySelectorAll('[data-preview-view]').forEach(node => {
  node.onclick = () => showCards(node.dataset.previewView).catch(error => { document.title = 'ERR ' + error.message; });
});
document.getElementById('theme').onclick = () => { document.body.classList.toggle('theme-dark'); };
globalThis.previewLog = () => log;
void showCards('review');
</script></body></html>`;

const css = fs.readFileSync(path.join(candidate, 'styles.css'), 'utf8');
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'preview.html'), page(css));
const report = { at: new Date().toISOString(), preview: 'output/cards/preview.html', syntheticOnly: true,
  memoryOnly: true, network: false, installed: false, modules: ids.length };
fs.writeFileSync(path.join(root, '检查记录/cards-preview.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
