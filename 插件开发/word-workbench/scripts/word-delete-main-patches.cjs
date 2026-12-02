'use strict';
const { once } = require('./cards-ui-patches.cjs');
function main(text) {
  if (text.includes("const WordDelete = require('./word-delete.js');") || text.includes('      wordDeleteInfo:'))
    throw new Error('Word-delete main patch already applied');
  text = once(text, "const { SyncHost } = require('./sync-host.js');",
    "const { SyncHost } = require('./sync-host.js');\nconst WordDelete = require('./word-delete.js');", 'word-delete require');
  text = once(text,
    "      updateWord: (id, draft) => this.plugin.transact(state => Core.updateWord(state, id, draft), ['word-edit', id, draft]),",
    `      updateWord: (id, draft) => this.plugin.transact(state => Core.updateWord(state, id, draft), ['word-edit', id, draft]),
      wordDeleteInfo: intent => WordDelete.info(this.plugin.sync, intent),
      deleteWord: async (id, token) => {
        const receipt = WordDelete.receipt(token);
        if (receipt.id !== id) throw new Error('删除确认词条不匹配');
        await this.plugin.transact(state => {
          WordDelete.assertJournal(this.plugin.sync);
          return WordDelete.remove(state, id, token);
        }, ['word-delete', id, token]);
        return receipt;
      },
      restoreWord: receipt => this.plugin.transact(state => {
        WordDelete.assertJournal(this.plugin.sync);
        return WordDelete.restore(state, receipt);
      }, ['word-restore', receipt]),`, 'word-delete host');
  return text;
}
module.exports = { main };
