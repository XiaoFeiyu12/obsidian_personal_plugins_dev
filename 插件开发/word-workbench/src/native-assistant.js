'use strict';

// Only bridge the registered command. Never inspect credentials, conversations,
// composers, DOM, or the native provider's execution service.
const COMMAND_ID = 'realclaudian:open-view';
const UNAVAILABLE = 'Claudian 对话入口不可用；请先在 Obsidian 中启用 Claudian 插件。';

function available(app) {
  const commands = app && app.commands;
  return Boolean(commands && typeof commands.executeCommandById === 'function'
    && commands.commands && Object.prototype.hasOwnProperty.call(commands.commands, COMMAND_ID)
    && commands.commands[COMMAND_ID]);
}

function safeModel(value) {
  if (typeof value !== 'string') return '';
  const model = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,199}$/.test(model) ? model : '';
}

async function info(app, readModel) {
  if (!available(app)) return { available: false, model: '', message: UNAVAILABLE };
  let model = '';
  try { if (typeof readModel === 'function') model = safeModel(await readModel()); } catch (_) { /* Native UI remains authoritative. */ }
  return { available: true, model, message: '在 Claudian 原生界面选择通道和模型、查看连续对话；打开不会自动发送。' };
}

async function open(app) {
  if (!available(app)) throw new Error(UNAVAILABLE);
  let result;
  try { result = await app.commands.executeCommandById(COMMAND_ID); }
  catch (_) { throw new Error('无法打开 Claudian 对话，请从命令面板打开 Claudian。'); }
  if (result !== true) throw new Error('Claudian 未确认打开命令；请检查插件是否启用。');
  // A dispatched open command is not evidence of rendering, model availability,
  // a sent prompt, or a successful provider response.
  return true;
}

module.exports = { COMMAND_ID, available, safeModel, info, open };
