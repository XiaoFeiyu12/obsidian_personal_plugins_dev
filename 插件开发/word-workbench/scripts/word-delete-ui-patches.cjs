'use strict';
const { once } = require('./cards-ui-patches.cjs');
function ui(text) {
  text = once(text, "  const DueSession = require('./due-session.js'); // ww-due-session-v1", "  const DueSession = require('./due-session.js'); // ww-due-session-v1\n  const WordDelete = require('./word-delete.js');", 'delete dependency');
  text = once(text, '    function render() {', `    let deleteRequest = null, deletedWord = null;
    function resumeWordDeleteRetry() {
      if (deleteRequest?.attempted && host.wordDeleteInfo?.(['word-delete', deleteRequest.id, deleteRequest.token]).retry) {
        s.screen = 'word-delete'; s.error = '请先重试确认上次删除结果，再进行其他操作'; render(); return true;
      }
      if (deletedWord?.attempted && host.wordDeleteInfo?.(['word-restore', deletedWord.receipt]).retry) {
        s.screen = 'library'; s.error = '请先重试确认撤销删除结果，再进行其他操作'; render(); return true;
      }
      return false;
    }
    function requestWordDelete(entry, from) {
      if (s.busy) return;
      if (resumeWordDeleteRetry()) return;
      if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再删除词条');
      if (s.wordDraft && (s.wordDraft.id !== entry.id || from !== 'word-edit')) throw new Error('请先保存或取消当前词条编辑，再删除词条');
      const snapshot = WordDelete.preview(host.getState(), entry.id);
      deleteRequest = { ...snapshot, from }; s.screen = 'word-delete'; s.error = ''; render();
    }
    function renderWordDelete() {
      const request = deleteRequest;
      if (!request) { s.screen = 'library'; render(); return; }
      const panel = el('section', null, 'ww-compose ww-word-delete', root);
      panel.setAttribute('aria-label', '确认删除词条');
      const title = el('h2', '删除整个词条？', '', panel); title.tabIndex = -1;
      el('p', request.word, 'ww-delete-word', panel);
      el('p', '将移除该词的全部 ' + request.senses + ' 个义项、已存词典内容与认词/默写排期，不再出现在词条本和复习队列中。', 'ww-note', panel);
      el('p', '已有 ' + request.attempts + ' 次历史作答保留；不会删除原笔记、原文或外部词库，也不会修改其他词条。', 'ww-note', panel);
      if (s.wordDraft?.id === request.id) el('p', '本页未保存的编辑会在删除成功后丢弃；取消删除会保留草稿。', 'ww-note', panel);
      el('p', '删除成功后可在本窗口即时撤销；其他保存或重载后，此快捷撤销可能失效。删除前内容保留在变更记录中，但目前没有长期回收站界面。', 'ww-note', panel);
      const info = host.wordDeleteInfo ? host.wordDeleteInfo(request.attempted ? ['word-delete', request.id, request.token] : undefined) : { available: false, message: '当前版本未连接安全删除接口' };
      el('p', info.message, 'ww-delete-info ww-note', panel);
      const actions = el('div', null, 'ww-actions ww-delete-actions', panel);
      const cancel = button(actions, '取消，保留词条', () => { s.screen = request.from; deleteRequest = null; s.error = ''; render(); }, 'ww-primary');
      cancel.disabled = s.busy || Boolean(info.retry);
      const confirm = button(actions, info.retry ? '重试确认删除' : '确认删除整个词条', async () => {
        if (s.busy) return;
        if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再删除词条');
        request.attempted = true; s.busy = true; s.error = ''; render();
        const receipt = await host.deleteWord(request.id, request.token);
        deletedWord = { word: request.word, receipt }; deleteRequest = null;
        if (s.wordDraft?.id === request.id) s.wordDraft = null;
        s.busy = false; s.screen = 'library'; s.query = ''; render();
      }, 'ww-danger ww-delete-confirm');
      confirm.disabled = s.busy || !info.available;
      if (!s.busy) focus(title);
    }
    function renderWordUndo() {
      if (!deletedWord) return;
      const item = deletedWord;
      const panel = el('section', null, 'ww-delete-undo ww-banner', root);
      panel.setAttribute('role', 'status');
      el('p', '已删除词条：' + item.word + '。历史作答仍保留。', '', panel);
      const actions = el('div', null, 'ww-actions', panel);
      const info = host.wordDeleteInfo?.(item.attempted ? ['word-restore', item.receipt] : undefined);
      if (info?.retry) el('p', info.message, 'ww-note', panel);
      const undo = button(actions, info?.retry ? '重试撤销删除' : '撤销删除', async () => {
        if (s.busy) return;
        if (s.pendingAttempt) throw new Error('请先重试保存当前作答，再撤销删除');
        item.attempted = true; s.busy = true; s.error = ''; render();
        await host.restoreWord(item.receipt);
        deletedWord = null; s.busy = false; s.screen = 'library'; s.query = item.word; render();
      }, 'ww-ghost ww-delete-undo-button');
      undo.disabled = s.busy || !info?.available;
      const dismiss = button(actions, '收起提示', () => { deletedWord = null; render(); }, 'ww-ghost');
      dismiss.disabled = s.busy || Boolean(info?.retry);
      el('p', '即时撤销只在当前窗口保留；已有后续保存时会安全拒绝，不覆盖新数据。重载后如需恢复，请先核对删除记录，勿手改日志。', 'ww-note', panel);
    }
    function render() {`, 'delete state and routes');
  text = once(text, "      if (s.screen === 'assistant') renderAssistant(root);", "      if (s.screen !== 'review' && s.screen !== 'word-delete') renderWordUndo();\n      if (s.screen === 'word-delete') renderWordDelete();\n      else if (s.screen === 'assistant') renderAssistant(root);", 'delete route');
  text = once(text, "      if (s.wordDraft) button(nav, '继续编辑词条',", "      if (deleteRequest) button(nav, '继续确认删除', () => { s.screen = 'word-delete'; s.error = ''; render(); }, onScreen('word-delete'));\n      if (s.wordDraft) button(nav, '继续编辑词条',", 'delete resume');
  text = once(text, "    function start(mode, onlyId, scope = 'mixed') {\n      if (s.busy) return;", "    function start(mode, onlyId, scope = 'mixed') {\n      if (s.busy) return;\n      if (resumeWordDeleteRetry()) return; // ww-delete-pending-review", 'protect review start');
  text = once(text, '      if (s.busy || s.feedback || !activeEntry()) return;\n      const autoNext = false;', '      if (resumeWordDeleteRetry()) return; // ww-delete-pending-review\n      if (s.busy || s.feedback || !activeEntry()) return;\n      const autoNext = false;', 'protect review submit');
  text = once(text, "          button(controls, '可接受答案',", "          button(controls, '删除词条', () => requestWordDelete(entry, 'library'), 'ww-ghost ww-word-delete-open').setAttribute('aria-label', '删除词条 ' + entry.word);\n          button(controls, '可接受答案',", 'row delete');
  text = once(text, "        const remove = button(row, '移除',", "        const remove = button(row, '移除此义项',", 'sense distinction');
  text = once(text, "      about(panel, ['来源、首次收录日期与复习排期保留，改前内容另存。',", "      el('p', '移除义项只修改编辑草稿，点击保存才生效；至少保留一个义项。要移除整词，请用下面的删除词条。', 'ww-note', panel);\n      const actual = host.getState().entries.find(entry => entry.id === draft.id);\n      if (actual) button(panel, '删除整个词条', () => requestWordDelete(actual, 'word-edit'), 'ww-ghost ww-word-delete-open');\n      about(panel, ['来源、首次收录日期与复习排期保留，改前内容另存。',", 'edit delete');
  return text;
}
module.exports = { ui };
