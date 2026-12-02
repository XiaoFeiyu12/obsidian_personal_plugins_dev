'use strict';
function once(text, before, after) {
  if (!text.includes(before) || text.indexOf(before) !== text.lastIndexOf(before)) throw new Error('Missing/ambiguous review UI marker: ' + before.slice(0, 80));
  return text.replace(before, () => after);
}
function ui(text) {
  text = once(text, "  const SyncUI = require('./sync-ui.js');", "  const SyncUI = require('./sync-ui.js');\n  const ReviewAids = require('./review-aids.js');");
  text = once(text, '    function onKey(event) {', `    function toggleSpellingHint() {
      if (disposed || s.busy || s.feedback || s.module !== 'vocabulary' || s.screen !== 'review' || activeMode() !== 'spelling' || !activeEntry()) return;
      const input = root.querySelector('.ww-answer-form input');
      const selection = input && doc.activeElement === input ? { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection } : null;
      s.hintShown = !s.hintShown; render();
      if (selection) doc.defaultView.setTimeout(() => {
        if (disposed) return;
        const next = root.querySelector('.ww-answer-form input');
        if (next?.isConnected) { next.focus({ preventScroll: true }); next.setSelectionRange(selection.start, selection.end, selection.direction); }
      }, 0);
    }
    function updateNextReview() {
      const node = root.querySelector('.ww-next-review'), entry = activeEntry();
      if (!node) return;
      const info = entry ? ReviewAids.schedulingInfo(entry.progress[activeMode()]) : { text: '下次复习：当前词条已更新，请核对', title: '' };
      node.textContent = info.text; node.title = info.title;
    }
    function onKey(event) {
      if (!disposed && s.module === 'vocabulary' && s.screen === 'review' && activeMode() === 'spelling' && activeEntry()
        && !s.busy && !s.feedback && !event.defaultPrevented && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && !event.repeat && !event.isComposing && !composing && event.keyCode !== 229 && Date.now() >= ignoreEnterUntil
        && (event.code === 'KeyH' || String(event.key).toLowerCase() === 'h')) {
        event.preventDefault(); event.stopPropagation(); toggleSpellingHint(); return;
      }`);
  text = once(text, "        : curMode === 'spelling' ? 'Enter 提交'", "        : curMode === 'spelling' ? 'Enter 提交 · Alt+H 首字母提示'");
  text = once(text, "      el('p', hints, 'ww-key-hints', panel);", `      el('p', hints, 'ww-key-hints', panel);
      const due = ReviewAids.schedulingInfo(entry.progress[curMode]);
      const nextReview = el('p', due.text, 'ww-next-review ww-note', panel);
      nextReview.title = due.title; nextReview.setAttribute('aria-live', 'polite');`);
  text = once(text, "          button(hintRow, '收起', () => { s.hintShown = false; render(); }, 'ww-ghost');", "          const toggle = button(hintRow, '收起提示 · Alt+H', toggleSpellingHint, 'ww-ghost');\n          toggle.setAttribute('aria-keyshortcuts', 'Alt+H');");
  text = once(text, "        } else button(hintRow, '提示首字母', () => { s.hintShown = true; render(); }, 'ww-ghost');", "        } else {\n          const toggle = button(hintRow, '提示首字母 · Alt+H', toggleSpellingHint, 'ww-ghost');\n          toggle.setAttribute('aria-keyshortcuts', 'Alt+H');\n        }");
  text = once(text, "onSyncUpdate() { SyncUI.mount(root, host); }", "onSyncUpdate() { SyncUI.mount(root, host); updateNextReview(); }");
  return text;
}
module.exports = { ui };
