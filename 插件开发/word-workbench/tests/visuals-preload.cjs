'use strict';
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const file=path.join(__dirname,'free-dictionary-preload.cjs');
const text=fs.readFileSync(file,'utf8').replace('output/free-dictionary/word-workbench/main.js','output/learning-visuals/word-workbench/main.js').replace("'online-dictionary-host'].map","'online-dictionary-host', 'learning-visuals', 'word-network', 'learning-visuals-ui'].map");
const mod=new Module(file,module);mod.filename=file;mod.paths=module.paths;mod._compile(text,file);
