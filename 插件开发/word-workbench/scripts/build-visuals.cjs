'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),base=path.join(root,'output/free-dictionary/word-workbench'),out=path.join(root,'output/learning-visuals/word-workbench');
const run=spawnSync(process.execPath,[path.join(__dirname,'build-free-dictionary.cjs')],{encoding:'utf8'});
if(run.status!==0)throw Error(run.stdout+run.stderr);
const hash=s=>crypto.createHash('sha256').update(s).digest('hex'),box={exports:{}};
vm.runInNewContext(fs.readFileSync(path.join(base,'main.js'),'utf8').replace("module.exports=load('./main.js');",'module.exports=factories;'),{module:box,require(){throw Error('No app loads')}});
const old=box.exports,sources=Object.fromEntries(Object.entries(old).map(([id,fn])=>{const s=fn.toString();return[id,s.slice(s.indexOf('{')+1,s.lastIndexOf('}'))]}));
sources['./ui.js']=require('./visuals-ui-patches.cjs').ui(require('./secondary-layout-patches.cjs').ui(require('./material-layout-patches.cjs').ui(sources['./ui.js'])));
for(const name of ['learning-visuals','word-network','learning-visuals-ui'])sources['./'+name+'.js']=fs.readFileSync(path.join(root,'src',name+'.js'),'utf8');
const factories=Object.entries(sources).map(([id,s])=>JSON.stringify(id)+':'+(id!=='./ui.js'&&old[id]?old[id].toString():'function(module,exports,require){\n'+s+'\n}')).join(',\n');
const bundle=`/* LOCAL LEARNING VISUALS CANDIDATE: NOT INSTALLED. No schema or persistence changes. */
'use strict';const hostRequire=require;const factories={${factories}};const cache=new Map();
function load(id){if(id==='obsidian'||id==='child_process')return hostRequire(id);if(cache.has(id))return cache.get(id).exports;if(!Object.prototype.hasOwnProperty.call(factories,id))throw Error('Unknown module '+id);const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}
module.exports=load('./main.js');\n`;
new vm.Script(bundle);
const css=fs.readFileSync(path.join(base,'styles.css'),'utf8')+'\n'+['secondary-layout.css','semantic-colors.css','learning-visuals.css','word-network.css'].map(n=>fs.readFileSync(path.join(root,'src',n),'utf8')).join('\n');
const manifest=JSON.parse(fs.readFileSync(path.join(base,'manifest.json'),'utf8'));manifest.version='0.6.6';manifest.description='English workbench: semantic color hierarchy and read-only learning activity/source graph.';
fs.mkdirSync(out,{recursive:true});for(const [n,s] of Object.entries({'main.js':bundle,'styles.css':css,'manifest.json':JSON.stringify(manifest,null,2)+'\n'}))fs.writeFileSync(path.join(out,n),s);
const report={at:new Date().toISOString(),installed:false,readOnlyVisuals:true,baseReport:JSON.parse(fs.readFileSync(path.join(root,'检查记录/free-dictionary-build.json'),'utf8')),unchangedFactories:Object.keys(old).filter(id=>id!=='./ui.js').map(id=>({id,unchanged:bundle.includes(JSON.stringify(id)+':'+old[id].toString())})),files:Object.fromEntries(['main.js','styles.css','manifest.json'].map(n=>[n,hash(fs.readFileSync(path.join(out,n)))]))};
if(report.unchangedFactories.some(r=>!r.unchanged))throw Error('Protected factory changed');
fs.writeFileSync(path.join(root,'检查记录/learning-visuals-build.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
