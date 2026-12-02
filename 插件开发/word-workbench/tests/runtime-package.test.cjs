const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..', 'dist', 'word-workbench');
const script = name => path.join(root, 'runtime', 'scripts', name);

test('built plugin resolves both helpers inside plugin directory', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  for (const name of ['expression-coach.cjs', 'vocabulary-assistant.cjs']) {
    assert.ok(main.includes("'/runtime/scripts/" + name + "'"));
    assert.ok(!main.includes('/90-\u52a9\u624b\u533a/\u5355\u8bcd\u63d2\u4ef6/scripts/' + name));
    assert.ok(fs.existsSync(script(name)));
  }
  assert.ok(fs.existsSync(path.join(root, 'runtime', 'src', 'core.js')));
});

test('packaged helpers dry-run and validate synthetic requests without vault scripts', () => {
  const requests = [
    ['expression-coach.cjs', {module:'writing', prompt:'', originalText:'Hello', previousText:'Hello', text:'Hello', expressions:[], revisionId:'rev-1'}],
    ['vocabulary-assistant.cjs', {question:'Hello?', summary:{entries:1}}]
  ];
  for (const [name, request] of requests) {
    const r = spawnSync(process.execPath, [script(name), '--dry-run'], {input:JSON.stringify(request), encoding:'utf8', cwd:__dirname});
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const result = JSON.parse(r.stdout);
    assert.equal(result.ok, true); assert.equal(result.dryRun, true); assert.ok(result.prompt);
  }
});

test('packaged helpers accept mock AI response and keep request isolation', async () => {
  const coach = require(script('expression-coach.cjs'));
  const assistant = require(script('vocabulary-assistant.cjs'));
  const request = {module:'writing', prompt:'', originalText:'Hello', previousText:'Hello', text:'Hello', expressions:[], revisionId:'rev-1'};
  const feedback = {summary:'ok', mustFix:[], useMine:[], newOptions:[], revisionAdvice:'ok'};
  const result = await coach.reviewRequest(request, {run:true, runner:async () => JSON.stringify(feedback)});
  assert.equal(result.revisionId, 'rev-1'); assert.deepEqual(result.feedback, feedback);
  const answer = await assistant.assist({question:'Hello?', summary:{entries:1}}, {run:true, runner:async () => JSON.stringify({result:'ok'})});
  assert.equal(answer.answer, 'ok');
  await assert.rejects(coach.reviewRequest({...request, revisionId:'bad'}, {run:true, runner:async () => {throw Error('must not run');}}));
});

test('actual practicePaths routes legacy default but preserves custom scripts', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const body = main.match(/  practicePaths\(\) \{[\s\S]*?\n  \}\n  \/\*\* Claudian|  practicePaths\(\) \{[\s\S]*?\n  \}\n  \/\*\* 读取 cc-switch/);
  assert.ok(body, 'practicePaths anchor');
  const method = body[0].slice(0, body[0].lastIndexOf('\n  /**'));
  const Core = {DEFAULTS:{practiceScript:'90-old/grade.cjs',practiceInbox:'inbox',practiceNode:'node'}, vaultPath:s=>s};
  const Plugin = new Function('Core', 'return class {' + method + '}')(Core);
  const plugin = new Plugin();
  plugin.app = {vault:{configDir:'.config', adapter:{getBasePath:()=>'/synthetic'}}};
  plugin.manifest = {dir:'.obsidian/plugins/word-workbench'};
  for (const setting of ['', Core.DEFAULTS.practiceScript]) {
    plugin.state = {settings:{practiceScript:setting}};
    assert.equal(plugin.practicePaths().script, '/synthetic/.obsidian/plugins/word-workbench/runtime/scripts/grade.cjs');
    assert.equal(plugin.practicePaths().bundledGrader, true);
  }
  plugin.state = {settings:{practiceScript:'custom/grade.cjs'}};
  assert.equal(plugin.practicePaths().script, '/synthetic/custom/grade.cjs');
  assert.equal(plugin.practicePaths().bundledGrader, false);
  assert.equal((main.match(/bundledGrader \? \['--vault=' \+ base\] : \[\]/g) || []).length, 2);
});

test('bundled grader dry-run uses synthetic Vault and leaves images and state intact', () => {
  const dir = fs.mkdtempSync(path.join(path.dirname(root), 'synthetic-grader-'));
  try {
    const inbox = path.join(dir, 'inbox'); fs.mkdirSync(inbox);
    const image = path.join(inbox, 'sample.png'); fs.writeFileSync(image, 'synthetic');
    const dataDir = path.join(dir, '90-\u52a9\u624b\u533a', '\u82f1\u8bed\u6279\u6539'); fs.mkdirSync(dataDir, {recursive:true});
    const state = path.join(dataDir, 'state.json'); const data = JSON.stringify({schema:1,graded:{}}); fs.writeFileSync(state,data);
    const grade = script('grade.cjs');
    const noVault = spawnSync(process.execPath, [grade,'--dry-run'], {encoding:'utf8', cwd:dir});
    assert.notEqual(noVault.status, 0);
    const result = spawnSync(process.execPath, [grade, '--vault='+dir, '--inbox='+inbox, '--dry-run', '--json'], {encoding:'utf8', cwd:__dirname});
    assert.equal(result.status,0,result.stderr); assert.deepEqual(JSON.parse(result.stdout),{ok:true,dryRun:true,groups:1,images:1});
    assert.equal(fs.readFileSync(state,'utf8'),data); assert.equal(fs.readFileSync(image,'utf8'),'synthetic');
  } finally { fs.rmSync(dir, {recursive:true,force:true}); }
});

test('successful bundled grading preserves loose and grouped photos even without the legacy flag', () => {
  const vm = require('node:vm');
  const dir = fs.mkdtempSync(path.join(path.dirname(root), 'synthetic-retention-'));
  try {
    const inbox = path.join(dir, 'inbox'), group = path.join(inbox, 'group');
    fs.mkdirSync(group, { recursive: true });
    const images = [path.join(inbox, 'loose.png'), path.join(group, 'grouped.jpg')];
    images.forEach((image, i) => fs.writeFileSync(image, 'synthetic-' + i));
    const dataDir = path.join(dir, '90-助手区', '英语批改');
    fs.mkdirSync(dataDir, { recursive: true });
    const run = (...args) => {
      const logs = [];
      const fakeClaude = (_bin, _args, { input }) => {
        // Produce only one note, simulating a successful but partial batch.
        const [, note] = input.match(/^- 翻译：(.+\.md)$/m);
        const target = path.join(dir, note);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, '## 合成批改\n### 原题（转写）\nSynthetic\n');
        return { status: 0, stdout: '{}' };
      };
      vm.runInNewContext(fs.readFileSync(script('grade.cjs'), 'utf8'), {
        require(name) { return name === 'node:child_process' ? { spawnSync: fakeClaude } : require(name); },
        process: { argv: ['node', 'grade', '--vault=' + dir, '--inbox=' + inbox, '--json', ...args], env: {}, platform: process.platform },
        console: { log: line => logs.push(line) }
      });
      return JSON.parse(logs.at(-1));
    };
    const result = run();
    assert.equal(result.ok, true); assert.equal(result.notes.length, 1);
    assert.equal(result.kept, true); assert.equal(result.deleted, 0);
    images.forEach((image, i) => assert.equal(fs.readFileSync(image, 'utf8'), 'synthetic-' + i));
    assert(fs.existsSync(path.join(dir, result.notes[0].note)));
    // Legacy ledger entries may describe an entire partially covered batch.
    // A destructive bulk command must not treat those entries as proof.
    const cleanup = run('--clean-graded');
    assert.equal(cleanup.ok, false);
    images.forEach((image, i) => assert.equal(fs.readFileSync(image, 'utf8'), 'synthetic-' + i));
    assert(fs.statSync(group).isDirectory());
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('built grade entry point always asks legacy and custom scripts to keep photos', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  const method = main.slice(main.indexOf('  async gradePractice()'), main.indexOf('  async collectSelection('));
  assert(method.includes("    command.push('--keep-images');"));
  assert(!method.includes('practiceKeepImages'));
  assert(!main.includes('cleanPracticeImages'));
});
