# Word Workbench 库外开发

独立 Git 仓库，当前开发基线为已安装的 0.7.4。先读 [HANDOFF.md](HANDOFF.md) 和 [AGENTS.md](AGENTS.md)。

```powershell
$project = 'D:\项目\开发\Obsidian插件开发\插件开发\word-workbench'
& 'D:\nodejs\npm.cmd' --prefix $project run build
& 'D:\nodejs\npm.cmd' --prefix $project run verify:baseline
& 'D:\nodejs\npm.cmd' --prefix $project test
```

`src/`、`scripts/`、`tests/` 和四份开发说明来自 Vault，原件尚保留。只有 `scripts/build-isolated.cjs` 是已核验的库外构建入口；历史 `deploy-*` 不得直接运行。项目不含学习数据，不部署，不修改同步。后续清理 Vault 原目录需另行批准。