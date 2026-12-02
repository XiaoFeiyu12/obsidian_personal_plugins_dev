'use strict';
// Status-only updates leave the learner's active DOM, IME, drafts and queue intact.
function mount(root, host) {
  if (!host.syncInfo) return;
  root.querySelector?.('.ww-sync-panel')?.remove();
  const doc = root.ownerDocument, info = host.syncInfo();
  const panel = doc.createElement('details'); panel.className = 'ww-sync-panel';
  Object.assign(panel.style, { padding: '8px 10px', marginBottom: '10px', border: '1px solid var(--background-modifier-border, #ddd)', borderRadius: '8px', fontSize: '12px' });
  panel.open = Boolean(info.issue || info.pendingWrite); panel.style.overflowWrap = 'anywhere';
  panel.setAttribute('aria-label', '学习数据同步');
  const text = (tag, value, parent = panel) => { const node = doc.createElement(tag); node.textContent = value; parent.appendChild(node); return node; };
  const status = text('summary', info.issue || (info.mode === 'journal' ? '同步 · 本机已合入 ' + info.records + ' 条变更' : '同步 · 旧数据模式（可启用记录合并）'));
  status.setAttribute('role', info.issue ? 'alert' : 'status');
  const actions = doc.createElement('div'); actions.className = 'ww-actions'; panel.appendChild(actions);
  const action = (label, fn, parent = actions) => {
    const button = text('button', label, parent); button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await fn(); mount(root, host); }
      catch (error) { status.textContent = error.message; status.setAttribute('role', 'alert'); }
      finally { button.disabled = false; }
    }); return button;
  };
  action('重新检查本机记录', () => host.refreshSync());
  if (info.mode === 'legacy' && !info.issue) {
    const confirm = text('details', ''); text('summary', '启用记录同步', confirm);
    text('p', '将现有进度原样写成一次基线，之后仅新增不可变变更文件，不再用旧 data.json 保存新进度。所有使用设备都须先更新本候选；请等当前 Sync 收发完成后启用，不要两端各自从不同旧进度启用。不会修改 Sync 设置。', confirm);
    action('确认启用（保留旧文件）', () => host.enableSync(), confirm);
  }
  if (info.pendingWrite) text('p', '上次保存结果待确认：请保持原输入，重试同一个保存按钮；不会另建第二条记录。');
  for (const conflict of info.conflicts) {
    const details = text('details', ''); text('summary', '核对冲突 · ' + conflict.opId, details);
    const reason = ({ 'Concurrent field edit': '同一字段在两端被不同修改', 'Review word was removed': '词条已被改名或移除，不能猜测对应关系',
      'Unresolved causal parent': '此变更依赖的早先冲突尚未处理',
      'Incoming edit would overwrite a concurrent review; keep current or reapply the edit after merging': '此修改会覆盖并发作答，请保留当前记录并在合并后重新核对修改',
      'Failed resolution cannot be force-applied; resolve its original edit': '不能强制采用失败的选择，请回到原始修改处理',
      'Resolution overlaps an unobserved operation': '作出选择后又收到新修改，需要重新核对'
    })[conflict.reason] || conflict.reason;
    if (reason) text('p', '拦截原因：' + reason, details);
    text('p', '双方原始变更都保留在日志中。下面的“当前”是已经合入的版本，“变更后”是本次被拦下的版本；选择对整条变更生效。', details);
    const labels = { settings: '设置', dailyNewLimit: '每轮卡片上限', ignoreCase: '忽略大小写', entries: '词条', materials: '素材',
      events: '作答', phonetic: '音标', senses: '义项', acceptedAnswers: '可接受答案', progress: '排期', recognition: '认词', spelling: '默写',
      note: '提醒', source: '来源', english: '英文', chinese: '中文', topic: '话题', version: '版本', updatedAt: '更新时间' };
    const show = slot => !slot?.exists ? '（无此项）' : typeof slot.value === 'string' ? slot.value : typeof slot.value === 'boolean' ? (slot.value ? '是' : '否') : JSON.stringify(slot.value, null, 2);
    for (const change of conflict.comparison || []) {
      text('strong', change.path.map(key => typeof key === 'string' ? labels[key] || key : key.id).join(' / '), details);
      text('p', '原值：' + show(change.base), details);
      text('p', '当前：' + show(change.current), details);
      text('p', '此变更：' + show(change.incoming), details);
    }
    const raw = text('details', '', details); text('summary', '技术明细', raw);
    const pre = text('pre', JSON.stringify(conflict.record, null, 2), raw);
    pre.style.whiteSpace = 'pre-wrap'; pre.style.overflowWrap = 'anywhere'; pre.style.maxHeight = '20rem'; pre.style.overflow = 'auto';
    action('采用此变更', () => host.resolveSync(conflict.opId, 'incoming', conflict.token), details);
    action('保留已合入版本', () => host.resolveSync(conflict.opId, 'current', conflict.token), details);
  }
  text('p', '这里只确认本机落盘与合并，不代表云端或另一设备已经收到。数据文件夹不可排除同步，也不要手改、移动或删除记录。');
  if (info.rollbackWarning) text('p', '日志启用后不能直接降级旧版：旧 data.json 不含之后的新进度，须先停止两端写入并导出核对。');
  if (root.firstChild) root.insertBefore(panel, root.firstChild); else root.appendChild(panel);
}
module.exports = { mount };
