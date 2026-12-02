# 答题保存性能优化 Implementation Plan

**Goal:** 减少移动端答题后的等待，保留可靠写入及跨设备合并语义。
**Architecture:** 每个 SyncHost 独立缓存已完整校验的物化结果；相同输入复用，单条严格线性 review 用原物化器验证后接续，分支/编辑/缺依赖/冲突均全量重算。不改变格式、调度、磁盘记录或保存确认边界。
**Tech Stack:** JavaScript、Node 合成测试、现有纯本地构建。

## 约束与设计

- 不采用延迟写入、乐观跳题、日志压缩或跨设备协议变更。
- 每次保留 raw、scan、checkpoint、不可变性/缺失检查和 writeOnce 精确回读；缓存仅为内存优化，重载可从完整日志重建。
- 旧操作逐条 canonical 比较，新增 review 的 parents 必须精确覆盖原 heads；临时种子保留已验证结果状态，原物化器验证新操作。失败、并发及编辑走完整路径。
- 输出与缓存互不共享可变对象。两端合并、时间倒置、重复事件、失败重试与重启必须对照完整算法。
- 实际构建使用带 cycle 调度扩展的基线 core/sync-core；不以旧 src 替换这些模块。通过精确 host 补丁接入新模块。
- 保留已有 AGENTS/HANDOFF/README 未提交修改。不部署；另获安装授权后再操作 Vault。

## 步骤

- [x] 合成 200/500 条历史，记录完整保存/物化基准；新增等价性与缓存隔离测试，确认缺少新模块时失败。
- [x] 实现受限缓存物化器及 host 精确补丁；在源码与实际打包调度器上对照完整重算。
- [x] 验证远端分支、编辑/删除、冲突、缺依赖、改写、失败重试与重启；运行现有同步/删除回归及构建产物检查。
- [x] 对照同机基准、独立审阅，记录性能收益和未验证实机项；仅提交本次文件。

## Review Focus

时间/id 重排、同一事件不同证据、同词并发修改、写入已成功但确认失败、用户或同步改写已接收文件。

## 实现与验证记录

- 候选 0.7.8；纯本地构建。新增 sync-materializer；原 core、sync-core、排程器保持基线逐字不变。host 用有唯一锚点保护的补丁接入缓存，并缓存字节相同记录的解析与基线哈希校验。
- 完整保留事务 raw/scan/checkpoint 检查、writeOnce 精确回读、pendingWrite/receipt；未延迟写或提前宣告成功。扫描期间收到 dirty 通知时拒绝本次快照，保留通知待重试。
- 对照物化器测试包含真实打包的 cycle-day-v3、补练/遗忘、双端分支、多头后接续、已解决冲突后的接续、无效父数组/负载、重复记录、缓存隔离与重载。
- 默认 npm test 纳入主要同步测试；也把原 sync-core/adversarial 套件运行于实际打包模块。历史依赖 Vault/output 的测试未直接执行。
- 两次独立 Terra / Medium 审阅：未发现可复现正确性阻塞；最终审阅未重复运行测试。主代理自检通过不等于用户验收。
- 基准使用一词、200/500 条合成历史和内存 Vault，比较同一基线调度及原保存链路与候选的 5 次连续作答中位耗时，包含保存前后刷新、创建/回读；缓存已预热。约减少 63%，不能推算平板绝对耗时。可复验：npm run build、npm test、npm run benchmark:review-save；最新明细在 reports/review-save-benchmark.json（忽略产物）。
- 未访问真实学习数据，未部署，未改 Sync 设置；首次冷启动及收到并发/编辑仍会全量验证。平板实机等待和实际跨设备传输仍待用户安装后验收。
- 回退以已安装的 0.7.7 对应提交 215a942 构建代码为依据；仅回退插件代码，不覆盖 data.json 或日志。部署须另获明确批准。

## 部署记录（2026-11-15）

- 用户明确批准“安装”后完成。安装前重新构建并运行 npm test：134 项通过；安装前 CLI 确认正确 Vault、0.7.7、无 pendingWrite、无 issue。
- 只更新 main.js 和 manifest.json；模块差异仅 sync-host 与新增 sync-materializer，其余五个已安装代码文件与候选一致。安装文件 SHA-256 与候选一致，安装 JavaScript 语法检查通过。
- 指定“小肥鱼的学习仓库”重载成功；运行版本 0.7.8，materialize 为函数，pendingWrite=false、issue 为空。data.json 在安装前、安装后、重载后的 SHA-256 一致；未手动写入学习日志或修改同步设置。
- 0.7.7 的实际安装字节已存开发仓库 Git 对象与 refs/rollback/word-workbench-0.7.7/main-js、refs/rollback/word-workbench-0.7.7/manifest-json。用 git show 读取对象字节可回退对应代码，不回退 data.json 或日志。详细本机校验在 reports/install-0.7.8.json（不入 Git）。
- 电脑部署与启动自检完成；平板同步到达、实机答题等待和跨设备功能验收仍待用户确认。
