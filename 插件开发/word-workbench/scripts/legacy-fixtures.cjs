'use strict';
// Development-only migration fixtures. Originals are retired; never recreate live old cards.
const fs = require('node:fs'), path = require('node:path');
module.exports = function loadLegacyFixtures() {
  const root = path.resolve(__dirname, '..'), vault = path.resolve(root, '../..');
  const manifest = path.join(root, '检查记录', '清理基线-20261023-195610', '清理保护清单.json');
  const rows = JSON.parse(fs.readFileSync(manifest, 'utf8')).files;
  const load = expression => rows.filter(row => row.deleteApproved && expression.test(row.path)).map(row => {
    const relative = row.backup.split(String.fromCharCode(92)).join('/');
    const target = path.resolve(vault, relative);
    if (!target.startsWith(vault + path.sep)) throw new Error('Fixture path outside Vault');
    return { path: row.path, text: fs.readFileSync(target, 'utf8') };
  });
  return { docs: load(/^10-知识体系\/英语\/词汇\/每日单词\/\d{4}-\d{2}-\d{2}\.md$/),
    logs: load(/^50-项目产出\/六级词汇统计\/数据\/\d{4}-\d{2}-\d{2}\.jsonl$/) };
};
