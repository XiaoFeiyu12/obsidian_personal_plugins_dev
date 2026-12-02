'use strict';
// Read-only real-state compatibility. Never copy state content into output or Git.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const Core = require('../src/core.js'), Journal = require('../src/sync-core.js');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..'), installed = path.join(vault, '.obsidian/plugins/word-workbench');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const files = Object.fromEntries(['main.js', 'manifest.json', 'styles.css', 'data.json'].map(name => [name, hash(path.join(installed, name))]));
const data = JSON.parse(fs.readFileSync(path.join(installed, 'data.json'), 'utf8'));
Core.validateState(data); const state = Core.clone(data), seed = Journal.makeSeed(state, 'read-only-compatibility');
const replayed = Journal.materialize(seed, []);
if (!Journal.equal(data, replayed.state)) throw new Error('Actual-state seed roundtrip differs; candidate not safe to enable');
const codeKnown = files['main.js'] === '1379d232f0f509e8dab5dd4e4c737c2a0467d81644da0f5b1bc5b0cc6aafd11b';
const approved = JSON.parse(require('node:child_process').execFileSync('git', ['-C', vault, 'show', '894217b:90-助手区/单词插件/检查记录/sync-build.json'], { encoding: 'utf8' }));
const codeApproved = ['main.js', 'manifest.json', 'styles.css'].every(name => files[name] === approved.files[name]);
if (!codeKnown && !codeApproved) throw new Error('Installed code differs from reviewed baseline and approved candidate');
const reportPath = path.join(root, '检查记录/sync-protection.json');
const prior = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
const now = new Date().toISOString();
const report = { at: now, firstObservationAt: prior?.firstObservationAt || now, files,
  firstObservationHashes: prior?.firstObservationHashes || files,
  sameAsFirstObservation: prior ? Object.fromEntries(Object.entries(files).map(([name, sha]) => [name, prior.firstObservationHashes[name] === sha])) : null,
  protectionScope: 'first observation is during final checks, not task start; no claim of start-to-finish data hash identity',
  installedCodeMatchesReviewedBaseline: codeKnown, installedCodeMatchesApprovedCandidate: codeApproved, actualStateReadOnlyValidation: true, seedRoundtripExact: true,
  aggregateOnly: { words: data.entries.length, events: data.events.length, materials: data.materials?.length || 0 },
  realDataWrites: 0, syncSettingsWrites: 0, appCalls: 0, deployed: codeApproved };
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify(report, null, 2));
