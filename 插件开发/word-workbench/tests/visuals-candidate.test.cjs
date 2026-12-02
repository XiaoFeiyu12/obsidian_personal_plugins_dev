'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
function factories(file){const m={exports:{}};vm.runInNewContext(fs.readFileSync(file,'utf8').replace("module.exports=load('./main.js');",'module.exports=factories;'),{module:m,require(){throw Error('No app loads')}});return m.exports;}
const old=factories(path.join(root,'output/free-dictionary/word-workbench/main.js')),next=factories(path.join(root,'output/learning-visuals/word-workbench/main.js'));
const body=fn=>{const t=fn.toString();return t.slice(t.indexOf('{')+1,t.lastIndexOf('}'))};
test('all fourteen non-UI factories including dictionary host retained literally',()=>{for(const id of Object.keys(old).filter(id=>id!=='./ui.js'))assert.equal(next[id].toString(),old[id].toString(),id);});
test('only exact reviewed presentation transforms and three read-only modules added',()=>{
const expected=require('../scripts/visuals-ui-patches.cjs').ui(require('../scripts/secondary-layout-patches.cjs').ui(require('../scripts/material-layout-patches.cjs').ui(body(old['./ui.js']))));assert.equal(body(next['./ui.js']).trim(),expected.trim());
assert.equal(Object.keys(next).length,18);for(const n of ['learning-visuals','word-network','learning-visuals-ui'])assert.equal(body(next['./'+n+'.js']).trim(),fs.readFileSync(path.join(root,'src',n+'.js'),'utf8').trim());
});
test('candidate visual CSS is appended and does not change status palette',()=>{const css=fs.readFileSync(path.join(root,'output/learning-visuals/word-workbench/styles.css'),'utf8');assert(css.startsWith(fs.readFileSync(path.join(root,'output/free-dictionary/word-workbench/styles.css'),'utf8')));const semantic=fs.readFileSync(path.join(root,'src/semantic-colors.css'),'utf8');assert(!/--ww-(?:ok|warn)\s*:/.test(semantic));});
