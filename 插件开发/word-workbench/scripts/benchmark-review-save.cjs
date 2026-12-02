'use strict';
// Synthetic CPU/in-memory-Vault comparison, not device or cloud latency.
const { performance } = require('node:perf_hooks');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { runtime, history, harness, action } = require('../tests/sync-performance-fixture.cjs');
(async () => {
  const load = runtime(), baseline = runtime('../baselines/0.6.6/main.js'), results = [];
  for (const count of [200, 500]) {
    const input = history(load, count), times = {}; let fullState;
    for (const full of [true, false]) {
      const h = await harness(full ? baseline : load, input, full), samples = [];
      for (let n = 0; n < 5; n++) {
        const event = action(count + n), start = performance.now();
        await h.host.transact(s => h.C.review(s, event), ['review', event]);
        samples.push(performance.now() - start);
      }
      assert.equal(h.plugin.state.events.length, count + 5); assert.equal(h.creates(), 5);
      if (full) fullState = h.plugin.state; else assert.deepEqual(h.plugin.state, fullState);
      times[full ? 'full' : 'cached'] = { medianMs: samples.sort((a, b) => a - b)[2], samplesMs: samples };
      h.host.close();
    }
    const row = { history: count, ...times, speedup: times.full.medianMs / times.cached.medianMs };
    results.push(row); console.log(JSON.stringify(row));
  }
  fs.writeFileSync(path.join(__dirname, '../reports/review-save-benchmark.json'), JSON.stringify({ synthetic: true, results }, null, 2));
})().catch(e => { console.error(e); process.exitCode = 1; });
