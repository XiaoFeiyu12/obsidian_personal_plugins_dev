'use strict';

function replaceOnce(text, before, after) {
  const parts = text.split(before);
  if (parts.length !== 2) throw Error('Missing or ambiguous practice retention anchor: ' + before);
  return parts.join(after);
}

function replaceSection(text, start, end, replacement) {
  const begin = text.indexOf(start);
  const finish = text.indexOf(end, begin + start.length);
  if (begin < 0 || finish < 0) throw Error('Missing practice retention section: ' + start);
  return replaceOnce(text, text.slice(begin, finish), replacement);
}

function main(text) {
  for (const line of [
    '        keepImages: this.plugin.state.settings.practiceKeepImages ?? Core.DEFAULTS.practiceKeepImages,',
    '      cleanPracticeImages: () => this.plugin.cleanPracticeImages(),',
    "        if (typeof draft.practiceKeepImages !== 'boolean') draft.practiceKeepImages = Core.DEFAULTS.practiceKeepImages;",
    '    const keepImages = settings.practiceKeepImages ?? Core.DEFAULTS.practiceKeepImages;'
  ]) text = replaceOnce(text, line + '\n', '');
  text = replaceSection(text, "    new Setting(container).setName('批改后保留照片')",
    "    new Setting(container).setName('默写忽略大小写')", '');
  text = replaceSection(text, '  /** 删除 state.json 里已批改组', '  async collectSelection(', '');
  return replaceOnce(text, "    if (keepImages) command.push('--keep-images');", "    command.push('--keep-images');");
}

function ui(text) {
  return replaceSection(text, "      const maintenance = el('details', null, 'ww-practice-secondary', hero);",
    "      if (canGrade) el('p', '翻译、写作", "      el('p', '批改后保留原图。', 'ww-muted ww-note', hero);\n");
}

module.exports = { main, ui };
