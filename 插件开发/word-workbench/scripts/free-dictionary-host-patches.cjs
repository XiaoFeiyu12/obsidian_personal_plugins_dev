'use strict';
const { once } = require('./cycle-patches.cjs');
function host(text) {
  text = once(text, "const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform } = require('obsidian');", "const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Platform, requestUrl } = require('obsidian');\nconst OnlineReference = require('./online-dictionary-host.js');");
  text = once(text, '      lookup: word => this.plugin.dictionary.lookup(word),', '      lookup: word => this.plugin.dictionary.lookup(word),\n      lookupReference: (word, options) => this.plugin.lookupReference(word, options),');
  text = once(text, '  async prepareImport() {', `  async lookupReference(word, options) {
    if (!this.referenceLookup) this.referenceLookup = OnlineReference.createLookup(requestUrl);
    return this.referenceLookup(word, options);
  }
  async prepareImport() {`);
  return text;
}
module.exports = { host };
