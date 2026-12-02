'use strict';
// Read-only compatibility and history roundtrip; no user text in output.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..'), installed = path.join(vault, '.obsidian/plugins/word-workbench');
const load = require('../tests/cycle-fixture.cjs').candidate(), C = load('./core.js'), J = load('./sync-core.js');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const names = ['main.js', 'manifest.json', 'styles.css', 'data.json'];
const hashes = () => Object.fromEntries(names.map(n => [n, sha(fs.readFileSync(path.join(installed, n)))]));
const before = hashes(), state = JSON.parse(fs.readFileSync(path.join(installed, 'data.json'), 'utf8')), original = JSON.stringify(state);
C.validateState(state); if (JSON.stringify(state) !== original) throw new Error('Validation changed loaded state');
const seed = J.makeSeed(state, 'readonly-compatibility-seed'), replayed = J.materialize(seed, []);
if (!J.equal(replayed.state, state) || replayed.conflicts.length || replayed.pending.length) throw new Error('Existing state did not roundtrip exactly');
const after = hashes(); if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Installed files changed concurrently; no writes attempted');
const report = { at: new Date().toISOString(), installed: false, realDataReadOnly: true, dataWrites: 0, appCalls: 0, oldStateAndSeedReplayIdentical: true,
  schemaUnchanged: state.schema, summary: { entries: state.entries.length, events: state.events.length, materials: state.materials?.length || 0, refinements: state.refinements?.length || 0 },
  installedHashesBefore: before, installedHashesAfter: after };
fs.writeFileSync(path.join(root, '检查记录/cycle-protection.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
