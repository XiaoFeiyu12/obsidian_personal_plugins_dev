'use strict';
const {once}=require('./cycle-patches.cjs');
function ui(text){
  text=once(text,"  const DayScheduler = require('./day-scheduler.js');","  const DayScheduler = require('./day-scheduler.js');\n  const LearningVisualsUI = require('./learning-visuals-ui.js');");
  text=once(text,'    const doc = root.ownerDocument;','    const doc = root.ownerDocument;\n    let learningVisualSection = null;');
  text=once(text,"      root.replaceChildren(); root.classList.add('word-workbench');","      if (learningVisualSection) { learningVisualSection.destroy?.(); learningVisualSection = null; }\n      root.replaceChildren(); root.classList.add('word-workbench');");
  text=once(text,'destroy() { disposed = true;','destroy() { learningVisualSection?.destroy?.(); learningVisualSection = null; disposed = true;');
  text=once(text,"      if (s.screen === 'review') renderReview();","      if (s.screen === 'visuals') learningVisualSection = LearningVisualsUI.render(root, host.getState());\n      else if (s.screen === 'review') renderReview();");
  text=once(text,"      button(nav, '词条本',","      button(nav, '学习足迹', () => { s.screen = 'visuals'; s.error = ''; render(); }, onScreen('visuals'));\n      button(nav, '词条本',");
  return text;
}
module.exports={ui};
