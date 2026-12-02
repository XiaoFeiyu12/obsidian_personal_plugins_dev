'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
globalThis.crypto ??= require('node:crypto').webcrypto;
const copy = x => JSON.parse(JSON.stringify(x));
function runtime(relative = '../dist/word-workbench/main.js') {
  const box = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, relative), 'utf8')
    .replace("module.exports=load('./main.js');", 'module.exports=factories;'), { module: box, require() { throw Error('No app access'); } });
  const cache = new Map();
  return function load(id) {
    if (cache.has(id)) return cache.get(id).exports;
    const fn = box.exports[id]; if (!fn) throw Error('Missing bundled module ' + id);
    const s = fn.toString(), m = { exports: {} }; cache.set(id, m);
    new Function('module', 'exports', 'require', s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')))(m, m.exports, load);
    return m.exports;
  };
}
function action(n, extra = {}) {
  return { id: 'sample', mode: n % 2 ? 'spelling' : 'recognition', correct: n % 3 !== 0, grade: n % 3 ? 3 : 1,
    typed: n % 3 ? 'sample' : 'wrong', eventId: 'synthetic-' + n, at: new Date(Date.UTC(2026, 0, 1, 12, n)).toISOString(),
    scheduler: 'cycle-day-v3', supplemental: n > 1 && n % 5 === 0, explicitForget: n % 3 === 0, ...extra };
}
function history(load, count) {
  const C = load('./core.js'), J = load('./sync-core.js');
  let state = C.addWord(C.freshState(), 'sample', { meaning: '合成样本' });
  const seed = J.makeSeed(state, 'root'), ops = []; let heads = ['root'];
  for (let n = 0; n < count; n++) {
    const a = action(n), after = C.review(state, a), id = 'op-' + n.toString(16).padStart(32, '0');
    ops.push(J.makeOperation(state, after, { id, root: 'root', parents: heads, at: a.at }));
    heads = [id]; state = after;
  }
  return { seed, ops, state, heads };
}
async function harness(load, input, full = false) {
  const C = load('./core.js'), J = load('./sync-core.js'), H = load('./sync-host.js');
  const files = new Map(), folders = new Map(), local = new Map(), hook = {}; let clock = 0, creates = 0;
  const put = (path, text) => { const f = { path, text, stat: { mtime: ++clock, size: text.length } }; files.set(path, f); return f; };
  const vault = { getName: () => 'synthetic-performance', getFiles: () => [...files.values()],
    getAbstractFileByPath: p => files.get(p) || folders.get(p),
    async read(file) { if (hook.read) await hook.read(file); return files.get(file.path).text; },
    async createFolder(p) { folders.set(p, { path: p, children: [] }); },
    async create(p, text) { if (hook.create) await hook.create(p); if (files.has(p)) throw Error('exists'); creates++; return put(p, text); } };
  const seed = copy(input.seed); seed.id = await H.seedId(seed.state);
  put(H.ROOT + '/' + seed.id + '.md', H.encode(seed));
  for (const o of input.ops) { const op = copy(o); op.root = seed.id; op.parents = op.parents.map(p => p === 'root' ? seed.id : p); put(H.ROOT + '/' + op.id + '.md', H.encode(op)); }
  const plugin = { state: copy(seed.state), loadData: async () => copy(seed.state), saveData: async () => { throw Error('No legacy writes'); },
    app: { vault, workspace: { getLeavesOfType: () => [] } } };
  const host = new H.SyncHost(plugin, { store: { getItem: k => local.get(k) ?? null, setItem: (k, v) => local.set(k, v) } });
  if (full) host.materialize = (s, o) => J.materialize(s, o);
  await host.initialize(copy(seed.state)); if (host.issue) throw Error(host.issue);
  return { host, plugin, files, hook, put, creates: () => creates, C, J, H, seed, copyFrom(other) { for (const [p, f] of other.files) if (!files.has(p)) files.set(p, copy(f)); } };
}
module.exports = { runtime, history, harness, action, copy };
