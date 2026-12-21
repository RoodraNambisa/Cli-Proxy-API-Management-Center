# 管理面板工程维护

[开发索引](console_CN.md)按任务定位文件。下表按数据的归属说明修改入口和需要保留的行为。

| 要改的行为 | 修改入口 | 验证重点 |
|---|---|---|
| 登录、切换服务器、同址更换管理密钥 | [认证状态](../src/stores/useAuthStore.ts)、[连接标识](../src/utils/managementConnectionKey.ts)、[请求客户端](../src/services/api/client.ts) | 相同地址也可能属于两次登录。旧请求、旧连接的 401 和缓存不得影响新登录 |
| 渠道定位、重排、冲突与提交 | [编辑会话](../src/features/providers/useEditorSession.ts)、[草稿读写](../src/features/providers/editorDraft.ts)、[变更字段](../src/features/providers/editorChanges.ts) | 区分新增和失效的编辑目标，操作前后核对同一凭证及子项版本 |
| 批量凭证操作 | [列表与操作](../src/features/authFiles/hooks)、[选择状态](../src/features/authFiles/hooks/useAuthFilesSelection.ts) | 跨页选择、同名替换、部分成功、取消和失败重试 |
| YAML、嵌入面板及模型覆盖 | [文档写入](../src/features/config/document/write.ts)、[独立面板](../src/features/config/useConfigPanels.ts)、[覆盖分组](../src/components/config/useStateModelOverrides.ts) | 保留未知字段、注释和多文档，按实际变更判断未保存，避免覆盖其他面板的结果 |
| OAuth 别名、排除规则 | [模型配置](../src/features/oauth/useOAuthMappings.ts) | 读取失败与空数据分开。提交前复读正在修改的提供商，有冲突保留草稿 |
| 模型列表及客户端能力 | [发现与预览](../src/features/providers/modelDiscovery.ts)、[后端目录维护](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/model-catalog_CN.md) | 内置目录由后端按上游版本更新。界面要尊重已连接实例的模型和能力，预设不代表账号权限 |

## 请求和草稿的生命周期

1. 在创建请求时保存目标连接和操作对象。连接标识使用登录代次、地址与管理路径。不要把密钥放入组件键、网址、日志或测试快照。
2. 变更路由、退出或切换连接时，结束由旧页面持有的轮询和读取。对不能及时取消的请求，在每次异步返回后检查请求是否仍属于当前页面，再决定是否写入状态、显示提示或继续下一次提交。
3. 对支持独立凭证接口的服务，使用稳定 ID 和服务器版本。遇到删除、重排错位或版本冲突时保留草稿，提示重读。拒绝用当前位置替代丢失的目标。旧服务整表保存前重读，确认仍能匹配基线。复读和写入之间仍存在并发窗口，需要服务端支持条件写入才能完全消除。
4. 多个独立接口提交可能只成功一部分。成功项按响应更新，失败项保留用户输入。取消本地等待并不能撤销服务器已执行的写入。提交结果不确定时先核对服务器。
5. 新组件将展示、用户意图和远程读写分开。无副作用的字段转换可独立单测。有异步操作时增加交错顺序测试，至少覆盖先发后到、组件卸载及新旧连接返回不同结果。

## 本地和持续检查

在仓库根目录用 [.node-version](../.node-version) 对应的 Node.js 运行以下命令。

```sh
npm run check:lock
npm ci --ignore-scripts
npm run check
npm run build
```

- [锁文件检查](../scripts/check-lock.mjs)独立于已安装的依赖。更新包时审查版本、来源和完整性差异，确认新增安装脚本是否必要。可联网时另跑 `npm audit`、`npm audit signatures`。记录日期、工具和扫描范围，逐项处理实际受影响的路径。
- [检查工作流](../.github/workflows/quality.yml)覆盖 PR、主分支和标签发布前检查。`npm run check` 包含类型、Lint、[源代码结构](../scripts/structure.mjs)、[运行时导入环](../scripts/imports.mjs)、[管理接口](management-contract_CN.md)及 Vitest。对高负载下不稳定的用例先核查异步条件、重复渲染、定时器清理和查询范围。
- 当前检查线是 1,000 行文件、300 行函数、分支分数 80，或函数同时达到 200 行和 40 分。分数来自语法树中的控制流和逻辑运算。遇到告警先识别状态所有者、失败路径和独立策略，再确定拆分位置。减少行数无法证明职责清晰。导入环检查也无法发现通过全局状态产生的隐式耦合。
- 同时修改服务端时，先在服务端仓库验证实际路由。按[契约说明](management-contract_CN.md)同步清单并额外执行 `npm run check:api -- /path/to/CLIProxyAPI`。路径匹配后还要核对字段、缺省行为、失败码和旧版响应。
- 新增界面文案同步四种语言。需要真实浏览器验证时使用独立配置和合成数据，覆盖键盘、窄屏和深浅主题。不得将真实凭证、聊天记录或含密钥的请求导出附进测试资料。

## 发布和回退

[发布工作流](../.github/workflows/release.yml)对所打的标签执行验证和单文件打包。[说明生成器](../scripts/release-notes.mjs)沿第一父提交链查找同系列已正式发布的标签，跳过未完成的发布。[发布指南](config-iteration_CN.md)给出了本地复核命令。发布前核对两个仓库的兼容关系，发布后比对标签目标、说明范围和下载的 `management.html` 内容。

需要回退时，先核对旧面板是否能读取当前服务配置和保留字段。优先恢复上一已验证资产。代码整改通过新提交和新标签发布，保留已发布版本记录。面板回退不会撤销已写入的配置，也不会回滚服务器和用量数据。

## 公开文档和提交规范

参阅[仓库治理与安全发布](governance_CN.md)，包括对外文档、提交标题与正文、隐私检查、合并评审和发布物验证。
