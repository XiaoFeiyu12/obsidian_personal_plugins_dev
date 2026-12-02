'use strict';
// Presentation-only transform of the installed 0.6.2 UI factory.
// Each marker must occur exactly once inside its named renderer; drift is fatal.
function once(text, before, after) {
  const at = text.indexOf(before);
  if (at < 0 || text.indexOf(before, at + before.length) !== -1)
    throw new Error('Material layout marker drift: ' + before.slice(0, 110));
  return text.slice(0, at) + after + text.slice(at + before.length);
}
function renderer(text, name, edit) {
  const marker = '    function ' + name + '(';
  const start = text.indexOf(marker);
  if (start < 0 || text.indexOf(marker, start + marker.length) !== -1)
    throw new Error('Material layout renderer drift: ' + name);
  const end = text.indexOf('\n    function ', start + marker.length);
  if (end < 0) throw new Error('Material layout end boundary drift: ' + name);
  return text.slice(0, start) + edit(text.slice(start, end)) + text.slice(end);
}
function ui(text) {
  text = renderer(text, 'renderMaterials', body => {
    body = once(body,
      "      const bar = el('div', null, 'ww-module-bar', root);",
      "      const heading = el('section', null, 'ww-section-heading', root);\n" +
      "      el('h2', module === 'translation' ? '翻译表达' : '写作表达', '', heading);\n" +
      "      el('p', module === 'translation' ? '积累译法，结合中文语境选择自己的表达。' : '从词句到段落，留下自己准备使用的表达。', 'ww-section-description', heading);\n" +
      "      const bar = el('div', null, 'ww-module-bar', root);");
    body = once(body,
      "m.screen === 'topics' ? 'ww-chip-on' : '');",
      "m.screen === 'topics' ? 'ww-chip-on ww-nav-secondary' : 'ww-nav-secondary');");
    return body;
  });
  text = renderer(text, 'renderMaterialLibrary', body => {
    body = once(body,
      "      const actions = el('div', null, 'ww-actions ww-main-actions', root);",
      "      const toolbar = el('section', null, 'ww-material-toolbar', root);\n" +
      "      const actions = el('div', null, 'ww-actions ww-main-actions ww-material-library-actions', toolbar);");
    body = once(body, "'ww-material-filters', root)", "'ww-material-filters', toolbar)");
    body = once(body, "'ww-card-meta', row)", "'ww-card-meta ww-material-meta', row)");
    body = once(body, "el('h3', item.chinese, 'ww-material-text', row);",
      "el('p', '中文提示', 'ww-material-label', row);\n          el('h3', item.chinese, 'ww-material-text ww-material-chinese', row);");
    body = once(body, "el('p', item.english, 'ww-material-text ww-material-english', row);",
      "el('p', '英文表达', 'ww-material-label', row);\n          el('p', item.english, 'ww-material-text ww-material-english', row);");
    body = once(body,
      "            m.rewriteConsent = false; m.rewriteFeedback = null; s.error = ''; render();\n          }, 'ww-primary');",
      "            m.rewriteConsent = false; m.rewriteFeedback = null; s.error = ''; render();\n          }, 'ww-ghost ww-inline-rewrite-action');");
    body = once(body, "const actions = el('div', null, 'ww-actions', row);", "const actions = el('div', null, 'ww-actions ww-material-card-actions', row);");
    return body;
  });
  text = renderer(text, 'renderMaterialForm', body => {
    body = once(body,
      "      selectField(form, '类型',",
      "      const basics = el('section', null, 'ww-material-basics', form);\n      selectField(basics, '类型',");
    body = once(body,
      "      field(form, '中文提示',",
      "      const editor = el('div', null, 'ww-editor-grid', basics);\n      field(editor, '中文提示',");
    body = once(body, "field(form, '英文表达',", "field(editor, '英文表达',");
    body = once(body, "selectField(form, '我的选择（不是掌握程度）',", "selectField(basics, '我的选择（不是掌握程度）',");
    body = once(body,
      "      field(form, '原说法（可选）',",
      "      const optional = el('details', null, 'ww-material-optional', form);\n" +
      "      el('summary', '补充语境（可选）', '', optional);\n      field(optional, '原说法（可选）',");
    for (const label of ['使用限制 / 场景（可选）', '例句', '提醒'])
      body = once(body, "field(form, '" + label + "',", "field(optional, '" + label + "',");
    body = once(body, "selectField(form, '话题',", "selectField(optional, '话题',");
    body = once(body, "button(form, '管理话题选项',", "button(optional, '管理话题选项',");
    body = once(body,
      "      selectField(form, '来源类型',",
      "      const source = el('section', null, 'ww-material-sourcegroup', form);\n      selectField(source, '来源类型',");
    body = once(body, "field(form, '来源',", "field(source, '来源',");
    return body;
  });
  for (const [name, before, after] of [
    ['renderInlineRewrite', "'ww-inline-rewrite', parent)", "'ww-inline-rewrite ww-material-workspace', parent)"],
    ['renderRefinement', "'ww-compose ww-refinement', root)", "'ww-compose ww-refinement ww-material-workspace', root)"],
    ['renderTopicManager', "'ww-compose ww-topics', root)", "'ww-compose ww-topics ww-material-workspace', root)"],
    ['renderMaterialRecall', "'ww-review ww-material-recall', root)", "'ww-review ww-material-recall ww-material-workspace', root)"]
  ]) text = renderer(text, name, body => once(body, before, after));
  return text;
}
module.exports = { ui };
