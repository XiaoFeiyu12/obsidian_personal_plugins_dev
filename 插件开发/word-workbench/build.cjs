'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = __dirname, target = path.join(root, '测试包', 'word-workbench');
fs.mkdirSync(target, { recursive: true });
const ids = ['core', 'ui', 'practice-draft', 'main'];
const factories = ids.map(name => JSON.stringify('./' + name + '.js') + ': function(module, exports, require) {\n' + fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8') + '\n}').join(',\n');
const bundle = "/* Local test build. Host dependency: obsidian; child_process only for lazy desktop grading. */\n'use strict';\nconst hostRequire = require;\nconst factories = {\n" + factories + "\n};\nconst cache = new Map();\nfunction load(id) { if (id === 'obsidian' || id === 'child_process') return hostRequire(id); if (cache.has(id)) return cache.get(id).exports; if (!Object.prototype.hasOwnProperty.call(factories,id)) throw new Error('Unknown module: '+id); const m={exports:{}}; cache.set(id,m); factories[id](m,m.exports,load); return m.exports; }\nmodule.exports = load('./main.js');\n";
fs.writeFileSync(path.join(target, 'main.js'), bundle);
for (const filename of ['manifest.json', 'styles.css']) fs.copyFileSync(path.join(root, filename), path.join(target, filename));
const report = Object.fromEntries(['main.js', 'manifest.json', 'styles.css'].map(filename => {
  const bytes = fs.readFileSync(path.join(target, filename));
  return [filename, { bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') }];
}));
fs.writeFileSync(path.join(root, '检查记录', 'build-report.json'), JSON.stringify({ at: new Date().toISOString(), files: report, installed: false }, null, 2));
console.log(JSON.stringify({ output: target, files: report, installed: false }, null, 2));
