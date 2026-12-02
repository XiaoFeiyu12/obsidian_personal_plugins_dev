'use strict';
// Read-only bridge from ONE grading-note group. Never guess which answer to use.
function parsePracticeDraft(text, source, module) {
  if (!['translation', 'writing'].includes(module)) throw new Error('无法判断批改笔记所属模块');
  if (typeof text !== 'string' || text.length > 200000) throw new Error('批改笔记不是可用的文字或过长，请手动选句带入');
  let body = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
  const groups = body.match(/^##\s+/gm) || [];
  if (groups.length > 1) throw new Error('笔记有多组作答，请手动复制其中一组，避免混合原稿');
  if (groups.length === 1) {
    const index = body.search(/^##\s+/m);
    if (/^###\s+(?:原题|我的作答)（转写）/m.test(body.slice(0, index))) throw new Error('题目或作答不属于同一组，请手动选择');
    body = body.slice(index);
  }
  const section = name => {
    const parts = body.split(/^###\s+/m).slice(1).filter(part => part.split(/\r?\n/)[0].trim() === name);
    if (parts.length > 1) throw new Error('笔记有重复的作答分节，请手动选择原稿');
    return parts.length ? parts[0].replace(/^[^\r\n]*\r?\n/, '').split(/^#{1,3}\s+/m)[0].trim() : '';
  };
  let prompt = section('原题（转写）');
  const originalText = section('我的作答（转写）');
  if (!originalText || /^(?:未提供|未能辨认)[。.]?$/.test(originalText)) throw new Error('未找到可用的“我的作答（转写）”，请手动填写');
  if (/^未提供[。.]?$/.test(prompt)) prompt = '';
  if (originalText.length > 12000 || prompt.length > 12000) throw new Error('本组文字超过12000字符，请选择一部分打磨');
  return { module, prompt, originalText, source };
}
module.exports = { parsePracticeDraft };
