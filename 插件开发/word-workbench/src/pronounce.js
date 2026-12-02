'use strict';
// 发音：优先在线音频，失败降级系统 Web Speech。不在后台预加载，不缓存文件。
const Enrich = require('./enrich.js');
function safeWord(value) {
  try { return Enrich.normalizeQuery(value); } catch (_) { return ''; }
}
// 句卡：只朗读用户选中的原文，不送整篇。
function safeSentence(value) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text && text.length <= 400 && /[A-Za-z]/.test(text) ? text : '';
}
function createPlayer(env = {}) {
  const Audio = env.Audio || (typeof globalThis !== 'undefined' ? globalThis.Audio : undefined);
  const speech = env.speechSynthesis || (typeof globalThis !== 'undefined' ? globalThis.speechSynthesis : undefined);
  const Utterance = env.SpeechSynthesisUtterance || (typeof globalThis !== 'undefined' ? globalThis.SpeechSynthesisUtterance : undefined);
  const load = env.loadAudio || (url => new Audio(url));
  let current = null, token = 0;
  function stop() {
    token++;
    if (current) { try { current.pause(); current.src = ''; } catch (_) { /* 已释放 */ } current = null; }
    try { speech?.cancel?.(); } catch (_) { /* 环境不支持 */ }
  }
  function speak(text, accent) {
    return new Promise((resolve, reject) => {
      if (!speech || typeof Utterance !== 'function') { reject(Error('本设备没有可用的系统语音，且在线音频不可达')); return; }
      const utter = new Utterance(text);
      utter.lang = accent === 'us' ? 'en-US' : 'en-GB';
      utter.rate = 0.95;
      utter.onend = () => resolve({ mode: 'speech' });
      utter.onerror = () => reject(Error('系统语音朗读失败'));
      speech.speak(utter);
    });
  }
  function playAudio(url) {
    return new Promise((resolve, reject) => {
      if (typeof load !== 'function') { reject(Error('当前环境不能播放音频')); return; }
      let audio;
      try { audio = load(url); } catch (error) { reject(Error('音频无法播放：' + (error && error.message ? error.message : '未知原因'))); return; }
      audio.onended = () => resolve({ mode: 'audio' });
      audio.onerror = () => reject(Error('在线发音不可达'));
      try { const started = audio.play(); if (started && typeof started.catch === 'function') started.catch(() => reject(Error('在线发音被系统阻止'))); }
      catch (_) { reject(Error('在线发音被系统阻止')); }
    });
  }
  // kind: 'word' | 'sentence'；返回实际使用的通道，界面据此说明“在线/系统语音”。
  async function say(kind, text, accent) {
    const value = kind === 'sentence' ? safeSentence(text) : safeWord(text);
    if (!value) throw Error('这里没有可朗读的英文');
    stop();
    const mine = ++token;
    if (kind === 'word') {
      try {
        await playAudio(Enrich.audioUrl(value, accent === 'us' ? 'us' : 'uk'));
        if (mine !== token) return { mode: 'cancelled' };
        return { mode: 'audio', accent: accent === 'us' ? 'us' : 'uk' };
      } catch (_) { if (mine !== token) return { mode: 'cancelled' }; }
    }
    const result = await speak(value, accent);
    return mine === token ? result : { mode: 'cancelled' };
  }
  return { say, stop, available: () => Boolean(Audio || speech) };
}
module.exports = { createPlayer, safeWord, safeSentence };
