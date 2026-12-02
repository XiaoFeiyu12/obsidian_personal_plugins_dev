# 外部 Agent 交接：Word Workbench 开发迁出

## 批改原图保留修复 0.7.9 已安装（2026-11-15）
- 用户批准安装，候选 9141f87。仅更新 main.js、manifest.json 和 runtime/scripts/grade.cjs。七个安装文件 SHA-256 与候选一致，重新构建和 136 项测试通过。
- 电脑端 Obsidian 重载后运行 0.7.9，使用打包批改器，调用总是传 --keep-images，已移除批量清理入口。data.json 哈希一致。未运行真实批改，也未核实已丢失图片的恢复情况。
- 回退代码存于本仓库 refs/rollback/word-workbench-0.7.8/，详细映射见 reports/install-0.7.9.json。回退会重新引入旧版清理行为。


## 答题保存优化 0.7.8 已安装（2026-11-15）
- 用户明确批准“安装”；候选源码提交 12962b1。只更新学习仓库插件的 main.js、manifest.json，其余五个运行代码文件保持一致。
- 重新构建及 134 项测试通过，安装哈希匹配、JavaScript 语法检查通过；指定正确 Vault 重载，运行版本 0.7.8，materialize 已加载，无 pendingWrite/issue。
- data.json 安装前后及重载后哈希一致；未手动改写学习日志或 Sync 设置。回退实际 0.7.7 代码存本开发仓库 Git refs/rollback/word-workbench-0.7.7/main-js 与 manifest-json，不能回退学习数据。
- 设计、基准和验证详见 docs/superpowers/plans/2026-11-15-review-save-performance.md；本机安装报告 reports/install-0.7.8.json（忽略产物）。电脑安装已核验，平板实机及同步传播仍待用户验收。


## 查词修复 0.7.7 已安装（2026-11-15）
- 用户明确批准“安装”。本地学习仓库只更新 main.js 与 manifest.json；Obsidian 指定“小肥鱼的学习仓库”重载成功，运行版本返回 0.7.7。
- 根因：移动 User-Agent 被重定向到仅有 query 的移动页面，缺少 wordInfo。查词请求指定桌面 User-Agent；解析校验、单请求限制和学习数据处理保持不变。
- 构建成功；Node 测试运行器 35 项通过（其中解析器脚本另含 18 项断言测试）；包含实际打包模块回归。安装文件 SHA-256 与 dist 一致，安装前后 data.json 哈希一致。未验证平板同步与实机查词。
- 回退代码已存本开发仓库 Git 对象及 refs/rollback/word-workbench-0.7.6/main-js、refs/rollback/word-workbench-0.7.6/manifest-json。需要回退时使用 Python subprocess.check_output(['git','show',ref]) 取字节，仅写回对应代码文件，再重载；不得覆盖 data.json。
- 部署校验与回退对象编号见本地 reports/tablet-dictionary-install.json（不入 Git）。


## 最新交接：0.7.6 已部署（2026-11-14，取代下方较早状态）
- 目录迁移（2026-11-15）：当前开发仓库为 `D:\项目\开发\Obsidian插件开发\插件开发\word-workbench`；学习库为 `D:\项目\学习\小肥鱼的学习仓库`。下方历史记录中的旧绝对路径仅用于追溯。
- 库外候选提交 `6b0dcc2` 已部署七个代码文件；Obsidian 已重载，插件 CLI 报告 0.7.6。重载后 `practicePaths()` 返回的打包版 `runtime/scripts/grade.cjs` 路径存在；Vault 旧版 `grade.cjs` 已通过 Obsidian 回收，相关指南更新提交 `53118f5`。
- 七个已安装代码文件的 SHA-256 均与 `dist` 匹配，JavaScript 语法检查通过。构建及 27 项合成测试通过；尚未实测真实 Claude 或手机、平板，不将部署和语法检查当成功能或跨端验收。
- 批改 `state.json` 与收件箱未动；`data.json` 哈希不变（`9E65…12797893`），批改 `state.json` 哈希为 `7497D1…A92E6B6A89`（均仅列已提供首尾）。批改原有行为仍可能在成功后依设置永久删除照片，勿为验证随意触发真实批改或清理。
- 旧默认批改脚本路径由插件导向打包脚本；用户自定义路径继续使用其设置。`releases/installed-0.7.4/` 是纯代码回退基准，回退须核对授权和兼容性，**不得恢复或覆盖 data.json、批改状态或收件箱**。

## 当前交接（2026-11-14，取代下方旧状态）
- Vault 已安装 **0.7.5**；Obsidian 已重载，插件 CLI 报告版本 0.7.5。六个候选代码文件已复制，包括插件内 `runtime/` 三文件；学习数据不属于安装包。`data.json` 部署前后 SHA-256 一致（`9E65D46…12797893`，此处仅记录已提供的首尾）。
- 库外提交 `5566b7b` 构建该候选；`npm run build` 成功，25 项合成测试通过。尚未进行真实 AI、手机或平板实测，不能以 CLI 版本或合成测试冒充功能和跨端验收。
- Vault 纯开发文件 134 个已回收，其中 121 个受 Git 跟踪，删除提交 `4e03240`；旧运行时三个文件已回收，提交 `eda8c6d`；隐藏 `.playwright-cli` 的 32 个文件已回收；使用说明已重写，提交 `db628d8`。`90-助手区/单词插件/` 现仅留 `学习数据/` 与 `AI-使用说明.md`。用户已有的两项未提交删除 `AI-升级对照.md`、`AI-开发记录.md` 未由执行者暂存或改动。
- `releases/installed-0.7.4/` 是仅含代码的回滚基准；如需回退，须核对具体授权与兼容性，**不得恢复或覆盖 data.json**。旧基准校验针对 0.7.4，不能作为 0.7.5 的通过条件。
- 未变更 Sync 设置，远端及其他设备的删除传播、同步与性能尚未实测。历史脚本仍需逐个审计，不直接执行旧部署脚本。

## 以下为迁出初期历史记录（状态与建议若冲突，以上节为准）
## 目标与范围
用户希望把插件开发从 Obsidian Vault 移到 `D:\agent学习流\插件开发\word-workbench`，减少手机、平板同步无关开发文件。**本阶段完成库外独立开发副本与可核验基线；Vault 原目录仍保留**。是否删除/移走 Vault 原件、怎样调整官方 Sync 的排除范围，均未实施，须后续单独确认。

## 当前状态（2026-11-14）
- 独立 Git 仓库，初始迁出提交见 `git log`；复制 `src/`、`scripts/`、`tests/` 及四份开发说明、根目录构建文件。复制时 187 个源码/脚本/测试文件 SHA-256 全部与 Vault 原文件一致。之后仅调整两项测试的依赖路径以适配库外路径。
- 版本以当前安装目录 `D:\小肥鱼的学习仓库\.obsidian\plugins\word-workbench\manifest.json` 为准：**0.7.4**。旧 0.6.2 审计已过时。
- `releases/installed-0.7.4/`：安装版 `main.js`、`styles.css`、`manifest.json` 的纯代码副本，不含 `data.json`。
- `baselines/0.6.6/`：只含 0.7.4 构建所需的三份纯代码前置文件，原来自 Vault `90-助手区/单词插件/output/learning-visuals/word-workbench/`；其 `main.js` SHA-256 是 `456a77bdb0613bb0366250379344c3762345d185ded2ef8f5dc5812c90680219`。
- `scripts/build-isolated.cjs` 基于原 `build-cards.cjs`，改为读取上述本地基线，并只写本仓库 `dist/` 与 `reports/`；不定位 Vault、不读取学习数据。其他旧脚本未整体改造。
- 在本机执行 `npm run build` 成功；`npm run verify:baseline` 三文件逐字节相等；`npm test` 22/22 通过（合成数据）。未执行完整历史测试、Obsidian 应用内验收、手机或平板实机验收。

## 0.7.4 代码 SHA-256
| 文件 | SHA-256 |
|---|---|
| main.js | `bcbf604cebf63571a7574e42c806ab432b60cbda647c7474dff4f04c33518e37` |
| styles.css | `6070850b5a0987b262673d548884451db3de271523061fed61bfca6d273e4fcf` |
| manifest.json | `e33aaf94f83e90821dcf8bcb221e0598c2fb968925185d31849fbbfc756a5528` |

## 立刻可执行
```powershell
$project = 'D:\项目\开发\Obsidian插件开发\插件开发\word-workbench'
git -C $project status --short
& 'D:\nodejs\npm.cmd' --prefix $project run build
# 仅用于核对旧 0.7.4 基准；当前 0.7.5 预期不一致，不作为验收命令。
& 'D:\nodejs\npm.cmd' --prefix $project test
```
Node.js 本机已验证为 v24.16.0；`package.json` 要求 >=18。无安装依赖或联网步骤。未来改代码后，`verify:baseline` 因与旧发布版不同而失败是**预期**，应改用针对新候选的测试/审查，不要改写发布基准来消除失败。

## 后续交接事项
1. 继续梳理历史构建链和测试链，消除对 Vault 路径、旧 `output/` 与 `检查记录/` 的隐式依赖；对旧脚本逐个审计，不运行 `deploy-*`。
2. 建立当前发布版到下一版的常规源码构建与完整回归。当前原始根 `manifest.json` / `package.json` 是 0.5.4 遗留；本项目已把 `package.json` 调到 0.7.4 并把 `npm run build` 指向隔离入口，但原始 `manifest.json` 仍只是历史源码，不是当前发布文件。
3. 同步优化与插件开发迁出是两个决策。用户目标是减少平板上课前等待和跨设备冲突；目前仍用 Obsidian 官方 Sync。不要擅自更换同步服务、改排除规则或迁移数据。
4. Vault 原源码和插件安装目录暂未清理，故**本次迁出本身尚未减少官方 Sync 要处理的 Vault 文件数**。待用户审阅、确认库外项目接管后，再制定 Vault 内原开发目录的链接感知迁移/清理和 Sync 排除方案。

## 禁止误操作
不执行旧部署脚本；不覆盖 `.obsidian/plugins/word-workbench/`；不触碰 `data.json`、`90-助手区/词库`、`90-助手区/英语批改`、`icap/docs`；不把真实学习数据放入测试样例或 Git。跨端同步尚未验证，不能把构建一致当作同步可用。
同步减负的依赖与分阶段方案见 [SYNC-CLEANUP.md](SYNC-CLEANUP.md)；未实施 Sync 配置或 Vault 清理。
