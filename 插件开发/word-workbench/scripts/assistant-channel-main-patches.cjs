'use strict';
const { once } = require('./cards-ui-patches.cjs');

// Applied to the final 0.7.2 main factory; no change to translation/writing.
function main(text) {
  text = once(text, "const Collect = require('./collect.js');",
    "const Collect = require('./collect.js');\nconst NativeAssistant = require('./native-assistant.js');", 'native assistant import');
  text = once(text, '      assistantAsk: question => this.plugin.assistantAsk(question)',
    `      nativeAssistantInfo: () => NativeAssistant.info(this.app, () => this.plugin.claudianModel()),
      openNativeAssistant: () => NativeAssistant.open(this.app)`, 'native assistant host replaces legacy CLI host');
  return text;
}

module.exports = { main };
