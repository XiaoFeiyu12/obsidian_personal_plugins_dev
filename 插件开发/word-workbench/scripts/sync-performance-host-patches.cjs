'use strict';
function host(text) {
  for (const [before, after] of [
    ["const Journal = require('./sync-core.js');", "const Journal = require('./sync-core.js');\nconst { createMaterializer } = require('./sync-materializer.js');"],
    ['    this.plugin = plugin; this.vault = plugin.app.vault;', '    this.plugin = plugin; this.vault = plugin.app.vault;\n    this.materialize = createMaterializer(Journal);'],
    ['    const result = Journal.materialize(seed, ops);', '    const result = this.materialize(seed, ops);'],
    ['    this.cache = new Map();', '    this.changeVersion = 0;\n    this.cache = new Map();'],
    ['    const files = this.files(), stamps = files.map(file => this.stamp(file)), records = [], texts = new Map();',
      '    const scanVersion = this.changeVersion;\n    const files = this.files(), stamps = files.map(file => this.stamp(file)), records = [], texts = new Map();'],
    ['      const record = decode(text);', '      const cachedRecord = old && old.text === text && old.record;\n      const record = cachedRecord || decode(text);'],
    ["      if (record.kind === 'seed' && record.id !== await seedId(record.state))", "      if (record.kind === 'seed' && !cachedRecord && record.id !== await seedId(record.state))"],
    ['this.cache.set(file.path, { stamp, text });', 'this.cache.set(file.path, { stamp, text, record });'],
    ['    if (!Journal.equal(stamps, this.files().map(file => this.stamp(file))))',
      '    if (scanVersion !== this.changeVersion || !Journal.equal(stamps, this.files().map(file => this.stamp(file))))'],
    ['    if (!this.dirty.size || this.closed) return;',
      '    if (!this.dirty.size || this.closed) return;\n    this.changeVersion++;']
  ]) {
    if (text.split(before).length !== 2) throw Error('Missing/ambiguous sync performance anchor: ' + before);
    text = text.replace(before, after);
  }
  return text;
}
module.exports = { host };
