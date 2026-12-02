'use strict';
// Candidate factories only. Every word, write, sync notification and failure is synthetic.
module.exports = async function cycleUIChecks() {
  const Core = globalThis.WordWorkbenchCore, UI = globalThis.WordWorkbenchUI;
  const checks = [], fixtures = [];
  const ok = (condition, label) => { if (!condition) throw Error(label); checks.push(label); };
  const tick = () => new Promise(resolve => setTimeout(resolve, 30));
  const find = (f, label) => [...f.root.querySelectorAll('button')].find(n => n.textContent === label);
  const click = async (f, label) => { const n = find(f, label); if (!n) throw Error('Missing button: ' + label + '\n' + f.root.textContent); n.click(); await tick(); };
  const input = f => f.root.querySelector('.ww-answer-form input');
  const type = (f, text) => { input(f).value = text; input(f).dispatchEvent(new Event('input', { bubbles: true })); };
  const submit = async f => { f.root.querySelector('.ww-answer-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await tick(); };
  const key = (target, options = {}) => { const e = new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', altKey: true, bubbles: true, cancelable: true, ...options }); target.dispatchEvent(e); return e; };
  const localTime = value => { const d = new Date(value), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
  function mount(count = 1) {
    let state = Core.freshState();
    for (let i = 0; i < count; i++) state = Core.addWord(state, 'synthetic' + String.fromCharCode(97 + Math.floor(i / 26)) + String.fromCharCode(97 + i % 26), { pos: 'n.', meaning: '纯合成释义' + i }, '/test/');
    const root = document.createElement('main'); document.body.appendChild(root);
    const attempts = [], control = { fail: false, wait: null, writeThenFail: false };
    const host = { preview: true, getState: () => state, canImport: () => false, sourceExists: () => false,
      syncInfo: () => ({ mode: 'legacy', issue: '', records: 0, pendingWrite: false, conflicts: [], rollbackWarning: false }), phonetic: async () => '/test/',
      record: async event => {
        attempts.push({ ...event }); if (control.wait) await control.wait; if (control.fail) throw Error('synthetic delayed save failure');
        // Equivalent to candidate main host.record's guard; no real application is loaded.
        const entry = state.entries.find(row => row.id === event.id);
        const token = entry ? Core.wordEditToken(entry) + JSON.stringify([entry.acceptedAnswers, state.settings.ignoreCase]) : null;
        if (event.questionToken && event.questionToken !== token) throw Error('synthetic stale question guard');
        state = Core.review(state, event);
        if (control.writeThenFail) throw Error('synthetic save acknowledgement lost after write');
      } };
    const ui = UI.mount(root, host), f = { root, ui, attempts, control, get state() { return state; } };
    fixtures.push(f); return f;
  }
  const start = async (f, mode = 'spelling') => { const select = f.root.querySelector('select[aria-label="学习方向"]'); ok(!!select, 'library has learning direction selector'); select.value = mode; select.dispatchEvent(new Event('change', { bubbles: true })); await tick(); await click(f, '学习新词（5词/组）'); };
  const only = async (f, mode = 'spelling') => { f.ui.start(mode, f.state.entries[0].id); await tick(); };
  const next = async f => { const n = find(f, '下一词') || find(f, '完成本轮'); if (!n) throw Error('Missing next action'); n.click(); await tick(); };
  const originalWrong = async f => { type(f, 'incorrect'); await submit(f); await click(f, '确认没想起来'); };
  const noOverflow = label => ok(document.documentElement.scrollWidth <= innerWidth + 1, label + ': no horizontal overflow');
  try {
    const q = mount(30);
    for (const entry of q.state.entries.slice(0, 20)) for (const mode of ['spelling', 'recognition']) entry.progress[mode] = { ...Core.schedule(null, 3, '2001-01-01T00:00:00.000Z'), reviews: 1, correct: 1, lapses: 0 };
    const dueIds = new Set(q.state.entries.slice(0, 20).map(e => e.id));
    noOverflow('library'); await start(q); noOverflow('new review');
    ok(q.root.querySelector('[role="progressbar"]').getAttribute('aria-valuemax') === '5', '20 due plus 10 fresh still yields five new spelling cards');
    for (let i = 0; i < 5; i++) { await click(q, '没想起来'); ok(!dueIds.has(q.attempts.at(-1).id), 'new round excludes due/previously started direction ' + i); await next(q); }
    ok(q.root.textContent.includes('本轮完成'), 'five new failures can end without automatic retry');
    await click(q, '词条本'); await click(q, '到期复习');
    ok(q.root.querySelector('[role="progressbar"]').getAttribute('aria-valuemax') === '20', 'due round excludes remaining fresh and future failed cards');
    await click(q, '没想起来'); ok(dueIds.has(q.attempts.at(-1).id), 'due entry point reviews a truly due old card');
    q.ui.destroy(); q.root.remove();

    const modes = mount(1); await start(modes, 'combined');
    const seenModes = new Set();
    for (let i = 0; i < 2; i++) { await click(modes, '没想起来'); seenModes.add(modes.attempts.at(-1).mode); await next(modes); }
    ok(seenModes.size === 2 && modes.root.textContent.includes('本轮完成'), 'combined group includes independent spelling and recognition directions');
    modes.ui.destroy(); modes.root.remove();

    const direction = mount(1);
    direction.state.entries[0].progress.spelling = { ...Core.schedule(null, 3), reviews: 1, correct: 1, lapses: 0 };
    await start(direction, 'recognition'); await click(direction, '没想起来');
    ok(direction.attempts.at(-1).mode === 'recognition', 'recognition-only new entry ignores existing spelling progress');
    await click(direction, '本轮稍后再练一次'); await next(direction); await click(direction, '显示答案');
    ok([...direction.root.querySelectorAll('.ww-grades button')].every(n => n.textContent.includes('不改排期')), 'all supplemental recognition grade previews say no schedule change');
    const supplementalBefore = JSON.stringify(direction.state.entries[0].progress);
    direction.root.querySelector('.ww-grades button').click(); await tick();
    ok(JSON.stringify(direction.state.entries[0].progress) === supplementalBefore && direction.attempts.at(-1).supplemental === true, 'supplemental recognition failure records an event without another schedule penalty');
    direction.ui.destroy(); direction.root.remove();

    const f = mount(), id = f.state.entries[0].id, word = f.state.entries[0].word;
    await only(f); const initial = JSON.stringify(f.state);
    type(f, 'notmatching'); await submit(f);
    ok(f.attempts.length === 0 && JSON.stringify(f.state) === initial && !f.root.querySelector('.ww-result'), 'first mismatch is unscored and unrevealed');
    ok(f.root.textContent.includes('暂未匹配，尚未计分。可修改输入，或确认这次没想起来。') && !f.root.querySelector('.ww-correct-word'), 'mismatch gives editable typo notice without answer');
    type(f, 'anotherwrong'); await submit(f); ok(f.attempts.length === 0, 'repeated mismatches remain unscored');
    type(f, word); await submit(f); ok(f.attempts.length === 1 && f.state.events.length === 1 && f.state.schema === 2, 'corrected typing saves exactly one real schema-2 review');
    ok(!f.state.entries[0].acceptedAnswers.length, 'mismatched drafts never become aliases');
    await only(f); await click(f, '没想起来');
    ok(f.attempts.at(-1).typed === '' && f.attempts.at(-1).explicitForget === true && f.root.querySelector('.ww-incorrect'), 'empty explicit forgetting saves a genuine empty incorrect answer');
    ok(!f.state.entries[0].acceptedAnswers.length && !find(f, '这也算对'), 'empty forgetting cannot pollute accepted aliases');
    await next(f); ok(f.root.textContent.includes('本轮完成'), 'wrong last card can end without a retry');
    await only(f); await originalWrong(f);
    const scheduled = JSON.stringify(f.state.entries[0].progress), events = f.state.events.length;
    await click(f, '本轮稍后再练一次');
    if (find(f, '本轮稍后再练一次')) await click(f, '本轮稍后再练一次');
    ok(f.root.querySelector('[role="progressbar"]').getAttribute('aria-valuemax') === '2', 'repeated opt-in cannot append a second supplemental copy');
    await next(f); ok(!!input(f), 'explicit later retry appears once after original card');
    type(f, word); await submit(f);
    ok(f.attempts.at(-1).supplemental === true && f.state.events.length === events + 1, 'supplemental attempt appends a tagged event');
    ok(JSON.stringify(f.state.entries[0].progress) === scheduled, 'supplemental answer leaves both direction schedules byte-for-byte unchanged');
    ok(!find(f, '本轮稍后再练一次'), 'supplemental card cannot enqueue another supplemental card');
    await next(f); ok(f.root.textContent.includes('本轮完成'), 'one supplemental card terminates');
    await only(f); await originalWrong(f); const beforeR = JSON.stringify(f.state.entries[0].progress);
    key(f.root.querySelector('.ww-review'), { key: 'r', code: 'KeyR', altKey: false }); await tick();
    type(f, 'incorrect'); await submit(f); if (find(f, '确认没想起来')) await click(f, '确认没想起来');
    ok(f.attempts.at(-1).supplemental === true && JSON.stringify(f.state.entries[0].progress) === beforeR, 'R retry is supplemental and cannot lower scheduling again');

    await only(f); const beforeHint = JSON.stringify(f.state);
    type(f, 'draft-text'); input(f).focus(); input(f).setSelectionRange(1, 5, 'backward');
    ok(key(input(f)).defaultPrevented, 'Alt+H activates spelling hint'); await tick();
    ok(f.root.querySelector('.ww-hint') && document.activeElement === input(f) && input(f).value === 'draft-text' && input(f).selectionStart === 1 && input(f).selectionEnd === 5 && input(f).selectionDirection === 'backward', 'hint preserves draft, focus and full selection');
    key(input(f)); await tick();
    for (const options of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: false }]) { ok(!key(input(f), options).defaultPrevented && !f.root.querySelector('.ww-hint'), 'non-hint/IME chord is not intercepted ' + JSON.stringify(options)); }
    input(f).dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    ok(!key(input(f)).defaultPrevented, 'tracked IME composition suppresses hint');
    await submit(f); ok(JSON.stringify(f.state) === beforeHint, 'IME and hints make no review writes');
    input(f).dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); await new Promise(r => setTimeout(r, 100));
    const spellingDue = '2091-03-04T05:06:00.000Z', recognitionDue = '2092-07-08T09:10:00.000Z';
    for (const [mode, due] of [['spelling', spellingDue], ['recognition', recognitionDue]]) f.state.entries[0].progress[mode] = { ...Core.schedule(null, 3), reviews: 1, correct: 1, lapses: 0, dueAt: due };
    await only(f); type(f, 'sync draft'); input(f).focus(); input(f).setSelectionRange(2, 6, 'backward'); const oldInput = input(f);
    const syncedDue = '2093-09-10T11:12:00.000Z'; f.state.entries[0].progress.spelling.dueAt = syncedDue; f.ui.onSyncUpdate(); await tick();
    ok(input(f) === oldInput && input(f).value === 'sync draft' && document.activeElement === input(f) && input(f).selectionStart === 2 && input(f).selectionEnd === 6 && input(f).selectionDirection === 'backward', 'sync update preserves original input node, focus, draft and selection');
    ok(f.root.querySelector('.ww-next-review').textContent.includes(localTime(syncedDue)) && !f.root.querySelector('.ww-next-review').textContent.includes(localTime(recognitionDue)), 'spelling date refresh uses active direction and absolute local date');
    await only(f, 'recognition');
    ok(f.root.querySelector('.ww-next-review').textContent.includes(localTime(recognitionDue)) && !f.root.querySelector('[aria-keyshortcuts="Alt+H"]'), 'recognition shows own date and no spelling hint');
    await click(f, '显示答案');
    const grades = [...f.root.querySelectorAll('.ww-grades button')];
    ok(grades.length === 4 && grades.every(n => n.getAttribute('aria-keyshortcuts')), 'recognition exposes all four accessible grade previews');
    // Overdue recognition makes tomorrow preview unambiguous, rather than early-review retention.
    f.state.entries[0].progress.recognition.dueAt = '2001-01-01T00:00:00.000Z'; await only(f, 'recognition'); await click(f, '显示答案');
    ok(/1\s*天|明天|次日/.test(f.root.querySelector('.ww-grades button').textContent), 'recognition failure preview is tomorrow, not immediate');
    f.root.querySelector('.ww-grades button').click(); await tick();
    ok(f.state.entries[0].progress.recognition.intervalDays === 1, 'recognition failure saves the actual next-day schedule');

    // Compare the actual event reduction with the UI grade on both sides of dueAt.
    for (const dueAt of ['2001-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z']) {
      for (const grade of [1, 3]) {
        f.state.entries[0].progress.recognition = { ...Core.schedule(null, 3), reviews: 1, correct: 1, lapses: 0, dueAt };
        await only(f, 'recognition'); await click(f, '显示答案');
        const beforeGrade = JSON.parse(JSON.stringify(f.state));
        f.root.querySelectorAll('.ww-grades button')[grade - 1].click(); await tick();
        const event = f.attempts.at(-1), expected = Core.review(beforeGrade, event);
        ok(event.grade === grade && JSON.stringify(f.state.entries[0].progress) === JSON.stringify(expected.entries[0].progress), 'recognition grade and saved schedule agree: due=' + dueAt + ', grade=' + grade);
      }
    }

    await only(f); type(f, word); f.control.fail = true; let release; f.control.wait = new Promise(r => { release = r; }); const beforeFailure = JSON.stringify(f.state);
    await submit(f); ok(!f.root.querySelector('.ww-result'), 'pending save never claims success');
    ok(input(f).disabled, 'in-flight persistence locks answer input before acknowledgement');
    release(); await tick();
    ok(f.root.querySelector('[role="alert"]')?.textContent.includes('synthetic delayed save failure') && input(f).value === word, 'delayed save failure shows error and preserves draft');
    ok(JSON.stringify(f.state) === beforeFailure && !f.root.querySelector('.ww-result'), 'failed save never changes schedule or events');
    const failedEvent = JSON.stringify(f.attempts.at(-1)), failureAttempts = f.attempts.length;
    ok(input(f).disabled && !!find(f, '重试保存'), 'failed save locks answer and offers explicit save retry');
    type(f, 'changed after failure'); await submit(f);
    ok(f.attempts.slice(failureAttempts).every(event => JSON.stringify(event) === failedEvent) && JSON.stringify(f.attempts.at(-1)) === failedEvent, 'edited input and resubmit cannot replace pending failed intent');
    f.control.fail = false; f.control.wait = null;
    await click(f, '重试保存');
    ok(JSON.stringify(f.attempts.at(-1)) === failedEvent && f.state.events.length === JSON.parse(beforeFailure).events.length + 1, 'retry persists the original event/grade/supplemental/typed once');

    // A rejected acknowledgement does not prove that persistence did not happen.
    await only(f); type(f, word); f.control.writeThenFail = true; await submit(f);
    const committedEvent = JSON.stringify(f.attempts.at(-1)), committedCount = f.state.events.length;
    ok(!f.root.querySelector('.ww-result') && input(f).disabled && !!find(f, '重试保存'), 'write-then-error remains frozen and never claims success');
    type(f, 'changed after possible write'); await submit(f);
    key(f.root.querySelector('.ww-review'), { key: 'r', code: 'KeyR', altKey: false }); await tick();
    ok(JSON.stringify(f.attempts.at(-1)) === committedEvent, 'possible-write pending event remains immutable after input/submit/retry hotkey');
    f.control.writeThenFail = false; await click(f, '重试保存');
    ok(JSON.stringify(f.attempts.at(-1)) === committedEvent && f.state.events.length === committedCount && !!f.root.querySelector('.ww-result'), 'same-intent acknowledgement retry never duplicates an already written event');

    // Recognition must freeze the originally chosen grade, including supplemental status.
    f.state.entries[0].progress.recognition.dueAt = '2099-01-01T00:00:00.000Z';
    await only(f, 'recognition'); await click(f, '显示答案'); f.control.fail = true;
    f.root.querySelectorAll('.ww-grades button')[0].click(); await tick();
    const failedRecognition = JSON.stringify(f.attempts.at(-1)), recognitionAttempts = f.attempts.length;
    ok(f.attempts.at(-1).grade === 1 && f.attempts.at(-1).supplemental === true && f.attempts.at(-1).typed === '', 'failed early recognition captures chosen grade, supplemental status and empty typed answer');
    const alternateGrade = f.root.querySelectorAll('.ww-grades button')[3];
    if (alternateGrade) alternateGrade.click();
    key(f.root.querySelector('.ww-review'), { key: '4', code: 'Digit4', altKey: false }); await tick();
    ok(f.attempts.slice(recognitionAttempts).every(event => JSON.stringify(event) === failedRecognition), 'different grade button/hotkey cannot replace pending recognition grade');
    f.control.fail = false; await click(f, '重试保存');
    ok(JSON.stringify(f.attempts.at(-1)) === failedRecognition, 'recognition retry uses exact original pending event');
    // Candidate must pass its captured wordToken through to real Core: mutate the source after rendering.
    await only(f); type(f, word); const renderedToken = Core.wordEditToken(f.state.entries[0]) + JSON.stringify([f.state.entries[0].acceptedAnswers, f.state.settings.ignoreCase]);
    f.state.entries[0].senses[0].meaning += ' changed externally'; const beforeStale = JSON.stringify(f.state); await submit(f);
    ok(f.attempts.at(-1).questionToken === renderedToken && JSON.stringify(f.state) === beforeStale && !!f.root.querySelector('[role="alert"]'), 'UI sends original questionToken and equivalent host guard rejects changed source without saving');
    noOverflow('failure/draft');
    await only(f); key(input(f)); await tick(); noOverflow('hint review');
    globalThis.cycleScreenshot = { cleanup() { for (const item of fixtures) { item.ui.destroy(); item.root.remove(); } delete globalThis.cycleScreenshot; } };
    return { checks, assertions: checks.length };
  } catch (error) { for (const f of fixtures) { f.ui.destroy(); f.root.remove(); } throw error; }
};
