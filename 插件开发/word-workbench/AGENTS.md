# Word Workbench 外部开发代理约定

## 当前任务
- 项目是独立 Git 仓库，目标是让 Word Workbench 插件在 Vault 外开发。开发版本见 `package.json`；已安装版本先查最新交接记录，需要时按授权核对实际安装状态。
- 首先阅读 `HANDOFF.md`，再核对 `README.md`、`package.json` 和当前 Git 状态。不要把根目录旧 `manifest.json` / `build.cjs` 当作当前发布入口。
- 开发、测试均在本项目内进行。默认不得读取或修改 Obsidian Vault 的学习数据、已安装插件、同步配置与外部服务；不得连接账号或外发资料。

## 安全与审批
- `scripts/deploy-*.cjs`、旧 `scripts/build-*.cjs` 大多是迁移前的历史脚本，部分会定位 Vault、读取安装目录或检查记录。不得直接执行。先审计依赖并改为纯本地路径。
- `releases/installed-0.7.4/` 和 `baselines/0.6.6/` 只含代码，是版本比对依据，不是学习数据。`dist/`、`reports/` 不入 Git。
- 不得将 `data.json`、词库原料、图片、PDF、学习记录、浏览器缓存、凭据与 `.env` 纳入仓库。测试用合成数据。
- 部署/重载、同步设置、文件删除或 Vault 原源码清理，要先向用户说明影响和 Git 回退方式并获明确批准。当前交接不授权这些动作。
- 每次动手前核对 Git 状态，保护已有改动。独立 Git 操作必须 `git -C D:\项目\开发\Obsidian插件开发\插件开发\word-workbench ...`；不要操作父目录 `D:\项目\开发\Obsidian插件开发` 的 Git 状态。

## 当前可复验命令
- `npm run build`：纯本地构建，输出 `dist/word-workbench/`。
- `npm run verify:baseline`：仅在未改动 0.7.4 代码时，检查构建产物与已安装版纯代码基准逐字节一致。
- `npm test`：运行当前项目的合成数据测试；以实际输出的测试数量和结果为准，不代表完整回归或实机验收。
- 以上命令不部署。实际执行前检查脚本内容；构建入口是 `scripts/build-isolated.cjs`。

## 后续开发优先级
1. 把版本链上仍依赖 Vault `output/`、`检查记录/` 或安装目录的构建/测试脚本转为本项目内的受控输入；不要直接继承旧部署逻辑。
2. 补全本地回归测试与跨端测试，确认 Windows、Android、鸿蒙卓易通的具体行为，不以浏览器模拟冒充真机验证。
3. 任何同步方案变更先形成独立方案、冲突语义与回退计划，待用户批准，不把本次迁移当作启用新同步方案。
