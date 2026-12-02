'use strict';
// Explicit opt-in public checks: fixed generic examples only, no Vault data.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), Dictionary = require('../src/online-dictionary.js');
(async () => {
  const report = { at: new Date().toISOString(), installed: false, publicSamplesOnly: true, realLearningDataReads: 0, appCalls: 0,
    runtime: 'Node fetch, not Obsidian requestUrl or mobile devices',
    parserSHA256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'src/online-dictionary.js'))).digest('hex'), samples: [] };
  for (const query of ['run', 'take into account']) {
    const row = { query, url: Dictionary.sourceUrl(query) };
    try {
      const response = await fetch(row.url, { redirect: 'error', signal: AbortSignal.timeout(20000) }); row.status = response.status;
      if (response.status !== 200) throw Error('Public page returned status ' + response.status);
      const text = await response.text(); const result = Dictionary.parseIciba(text, query);
      Object.assign(row, { responseCharacters: text.length, word: result.word, senses: result.rows.length, accents: result.phonetics.map(p => p.accent), examples: result.examples.length, phrases: result.phrases.length, notices: result.notices, passed: true });
    } catch (error) { row.passed = false; row.error = error.message; process.exitCode = 1; }
    report.samples.push(row);
  }
  // Only aggregate counts and fixed public words; never save remote HTML/examples.
  fs.writeFileSync(path.join(root, '检查记录/free-dictionary-public-samples.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
