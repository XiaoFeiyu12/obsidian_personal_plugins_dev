'use strict';
// Execute only in an isolated browser with the candidate's real UI/Core factories.
// All review writes below are to synthetic memory; no Obsidian, disk, sync or network.
module.exports = async function runReviewAidsChecks() {
  const Core = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI;
  const checks = [], mounts = [];
  const assert = (condition, label) => { if (!condition) throw new Error(label); checks.push(label); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 20));
  const localTime = value => {
    const date = new Date(value), pad = n => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  };
  const button = (root, label) => {
    const node = [...root.querySelectorAll('button')].find(n => n.textContent === label);
    if (!node) throw new Error('Missing button: ' + label);
    return node;
  };
  const press = (target, options = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', altKey: true, bubbles: true, cancelable: true, ...options });
    target.dispatchEvent(event); return event;
  };
  function mount() {
    const root = document.createElement('main'); document.body.appendChild(root);
    let state = Core.addWord(Core.freshState(), 'abandon', { pos: 'v.', meaning: '放弃' }, '/əˈbændən/');
    const attempts = [], control = { reject: false, wait: null };
    const host = {
      preview: true, getState: () => state, canImport: () => false, sourceExists: () => false,
      syncInfo: () => ({ mode: 'legacy', issue: '', records: 0, pendingWrite: false, conflicts: [], rollbackWarning: false }),
      phonetic: async () => '/əˈbændən/',
      record: async attempt => {
        attempts.push({ ...attempt });
        if (control.wait) await control.wait;
        if (control.reject) throw new Error('synthetic storage failure');
        state = Core.review(state, attempt);
      }
    };
    const ui = UI.mount(root, host);
    const fixture = { root, ui, host, attempts, control, get state() { return state; } };
    mounts.push(fixture); return fixture;
  }
  const nextText = f => {
    const node = f.root.querySelector('.ww-next-review');
    assert(node && node.getBoundingClientRect().height > 0, 'next-review information is visible');
    return node.textContent;
  };
  const inputOf = f => f.root.querySelector('.ww-answer-form input');
  const hintOf = f => f.root.querySelector('.ww-hint');
  const type = (input, value) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
  const submit = f => f.root.querySelector('.ww-answer-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  try {
    const f = mount(), id = f.state.entries[0].id;
    const initial = JSON.stringify(f.state);
    f.ui.start('spelling', id); await tick();
    assert(nextText(f).includes('未开始'), 'fresh spelling progress is not presented as a saved schedule');
    assert(button(f.root, '提示首字母 · Alt+H').getAttribute('aria-keyshortcuts') === 'Alt+H', 'hint button advertises Alt+H accessibly');
    let input = inputOf(f); type(input, 'abandoned'); input.focus(); input.setSelectionRange(2, 6, 'backward');
    const first = press(input); await tick();
    input = inputOf(f);
    assert(first.defaultPrevented && hintOf(f), 'Alt+H in answer input shows first-letter hint');
    assert(document.activeElement === input && input.value === 'abandoned', 'shortcut rerender restores answer input focus and draft');
    assert(input.selectionStart === 2 && input.selectionEnd === 6 && input.selectionDirection === 'backward', 'shortcut rerender restores selection including direction');
    assert(button(f.root, '收起提示 · Alt+H').getAttribute('aria-keyshortcuts') === 'Alt+H', 'expanded hint advertises the same shortcut');
    press(input); await tick(); assert(!hintOf(f), 'second Alt+H hides hint');
    input = inputOf(f);
    assert(input.selectionStart === 2 && input.selectionEnd === 6, 'hide shortcut also retains caret range');
    for (const [label, options] of [
      ['ordinary H', { altKey: false }], ['repeat', { repeat: true }],
      ['IME composing flag', { isComposing: true }], ['IME keyCode 229', { keyCode: 229 }],
      ['Control modifier', { ctrlKey: true }], ['Meta modifier', { metaKey: true }],
      ['Shift modifier', { shiftKey: true }]
    ]) {
      const event = press(input, options); await tick();
      assert(!event.defaultPrevented && !hintOf(f), label + ' is not intercepted as a hint shortcut');
    }
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const composing = press(input); await tick();
    assert(!composing.defaultPrevented && !hintOf(f), 'tracked composition suppresses shortcut even without keydown isComposing');
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 100));
    button(f.root, '提示首字母 · Alt+H').click(); await tick();
    assert(hintOf(f), 'pointer click still shows hint');
    button(f.root, '收起提示 · Alt+H').click(); await tick();
    assert(!hintOf(f), 'pointer click still hides hint');
    f.ui.render(); f.ui.render(); f.ui.render(); await tick();
    press(inputOf(f)); await tick();
    assert(hintOf(f), 'repeated renders do not register duplicate toggling handlers');
    assert(JSON.stringify(f.state) === initial && f.attempts.length === 0, 'hints and rendering never alter progress, events or revision');

    // Distinct synthetic due dates make an accidental cross-direction lookup visible.
    const spellingDue = '2091-03-04T05:06:00.000Z', recognitionDue = '2092-07-08T09:10:00.000Z';
    f.state.entries[0].progress.spelling = { ...Core.schedule(null, 3), reviews: 0, correct: 0, lapses: 0, dueAt: spellingDue };
    f.state.entries[0].progress.recognition = { ...Core.schedule(null, 3), reviews: 0, correct: 0, lapses: 0, dueAt: recognitionDue };
    f.ui.start('spelling', id); await tick();
    let text = nextText(f);
    assert(text.includes(localTime(spellingDue)) && !text.includes(localTime(recognitionDue)), 'spelling shows its own absolute local due date, not recognition due date');
    // Simulate the host receiving a new saved schedule; UI refresh must not own writes.
    input = inputOf(f); type(input, 'abandon draft'); input.focus(); input.setSelectionRange(1, 5, 'backward');
    const syncInput = input, syncedDue = '2093-09-10T11:12:00.000Z';
    f.state.entries[0].progress.spelling.dueAt = syncedDue;
    const syncStateBefore = JSON.stringify(f.state);
    f.ui.onSyncUpdate(); await tick(); text = nextText(f);
    assert(inputOf(f) === syncInput && document.activeElement === syncInput, 'sync update retains the same answer input node and focus');
    assert(syncInput.value === 'abandon draft' && syncInput.selectionStart === 1 && syncInput.selectionEnd === 5 && syncInput.selectionDirection === 'backward', 'sync update preserves typed draft and complete selection');
    assert(text.includes(localTime(syncedDue)) && !text.includes(localTime(spellingDue)) && !text.includes(localTime(recognitionDue)), 'sync update refreshes only the active direction saved due date');
    assert(JSON.stringify(f.state) === syncStateBefore && f.attempts.length === 0, 'sync display refresh never mutates state or records a review');
    f.ui.start('recognition', id); await tick(); text = nextText(f);
    assert(text.includes(localTime(recognitionDue)) && !text.includes(localTime(syncedDue)), 'recognition shows its own absolute local due date');
    assert(!f.root.querySelector('[aria-keyshortcuts="Alt+H"]') && !hintOf(f), 'recognition has no spelling hint button');
    const recognitionKey = press(f.root.querySelector('.ww-review'));
    assert(!recognitionKey.defaultPrevented && !hintOf(f), 'recognition does not intercept Alt+H');
    button(f.root, '显示答案').click(); await tick();
    assert(nextText(f).includes(localTime(recognitionDue)), 'recognition answer reveal preserves due display');
    assert(JSON.stringify(f.state) === syncStateBefore, 'reading schedule and revealing recognition answer are display-only');
    button(f.root, '录词').click(); await tick();
    const composeInput = f.root.querySelector('.ww-compose input');
    assert(!press(composeInput).defaultPrevented && !hintOf(f), 'compose input never activates review hint');
    button(f.root, '词条本').click(); await tick();
    assert(!press(f.root.querySelector('input')).defaultPrevented && !hintOf(f), 'library search never activates review hint');
    const outside = document.createElement('input'); document.body.appendChild(outside);
    assert(!press(outside).defaultPrevented, 'shortcut listener is not global'); outside.remove();

    const oldDue = '2001-02-03T04:05:00.000Z';
    f.state.entries[0].progress.spelling = { ...Core.schedule(null, 3), reviews: 0, correct: 0, lapses: 0, dueAt: oldDue };
    f.ui.start('spelling', id); await tick();
    assert(nextText(f).includes('已到期') && nextText(f).includes(localTime(oldDue)), 'overdue progress includes status and actual absolute due date');
    const recognitionBefore = JSON.stringify(f.state.entries[0].progress.recognition);
    let release; f.control.wait = new Promise(resolve => { release = resolve; });
    type(inputOf(f), 'abandon'); submit(f); await tick();
    assert(nextText(f).includes(localTime(oldDue)) && !f.root.querySelector('.ww-result'), 'pending storage does not claim a newly saved due date');
    const busyKey = press(inputOf(f)); await tick();
    assert(!hintOf(f), 'busy saving cannot toggle hint');
    release(); f.control.wait = null; await tick();
    let saved = f.state.entries[0].progress.spelling;
    assert(f.root.querySelector('.ww-correct') && nextText(f).includes(localTime(saved.dueAt)), 'successful spelling feedback displays actual host-saved due date');
    assert(JSON.stringify(f.state.entries[0].progress.recognition) === recognitionBefore, 'spelling review leaves recognition progress unchanged');
    assert(f.attempts.length === 1 && saved.reviews === 1, 'successful submission records exactly one synthetic review');
    assert(!f.root.querySelector('[aria-keyshortcuts="Alt+H"]'), 'feedback has no active spelling hint control');

    f.ui.start('spelling', id); await tick(); type(inputOf(f), 'incorrect'); submit(f); await tick();
    saved = f.state.entries[0].progress.spelling; text = nextText(f);
    assert(f.root.querySelector('.ww-incorrect') && new Date(saved.dueAt).getTime() <= Date.now(), 'incorrect spelling saves real immediate retry schedule');
    assert(text.includes('可立即重刷') && text.includes(localTime(saved.dueAt)), 'incorrect feedback exposes immediate retry and actual saved timestamp');

    f.ui.start('spelling', id); await tick();
    f.control.reject = true;
    const failedBefore = JSON.stringify(f.state), dueBefore = f.state.entries[0].progress.spelling.dueAt;
    type(inputOf(f), 'abandon'); submit(f); await tick();
    assert(f.root.querySelector('[role="alert"]')?.textContent.includes('synthetic storage failure'), 'storage failure remains visible');
    assert(JSON.stringify(f.state) === failedBefore && !f.root.querySelector('.ww-result'), 'failed storage cannot claim successful feedback or mutate progress');
    assert(nextText(f).includes(localTime(dueBefore)), 'failed storage displays only the existing saved due date');

    f.ui.destroy();
    assert(!f.root.childNodes.length && !press(f.root).defaultPrevented, 'destroy removes DOM and review shortcut handler');
    // Remount the same root to detect a stale handler left by destroy.
    f.ui = UI.mount(f.root, f.host); f.control.reject = false;
    f.ui.start('spelling', id); await tick(); press(inputOf(f)); await tick();
    assert(hintOf(f), 'remount after destroy has exactly one effective hint handler');
    // Leave a useful, synthetic screenshot view. Caller can clean up after capture.
    globalThis.reviewAidsScreenshot = { root: f.root, ui: f.ui, cleanup() {
      for (const fixture of mounts) { fixture.ui.destroy(); fixture.root.remove(); }
      delete globalThis.reviewAidsScreenshot;
    } };
    return { checks, assertions: checks.length };
  } catch (error) {
    for (const fixture of mounts) { fixture.ui.destroy(); fixture.root.remove(); }
    throw error;
  }
};
