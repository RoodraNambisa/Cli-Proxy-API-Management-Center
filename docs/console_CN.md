# 控制台开发索引

先从用户要完成的操作定位页面，再沿着表单、接口、测试查找实现。[操作指南](../README_CN.md)列出了可直接搜索的关键词。[服务端索引](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-console_CN.md)列出了接口、默认值和后端实现。

[工程维护](engineering_CN.md)说明连接切换、草稿归属、接口核对和发布回退。[管理接口契约](management-contract_CN.md)记录跨仓验证方法。

## 按任务找代码

| 目标 | 起点 | 继续查找 |
| --- | --- | --- |
| 项目语音和文件音频 | [项目协议与开关](../src/features/config/sections/ProjectMediaSettings.tsx) · [项目能力](../src/domain/config/projectMedia.ts) | [字段对应表](../src/types/projectMedia.ts) · [配置校验](../src/services/api/configYaml/settings.ts) · [配置测试](../tests/codexLiveMediaConfig.test.tsx) |
| 改请求明细 | [列表与详情](../src/features/usageDetails/RequestHistory.tsx) · [筛选栏](../src/features/usageDetails/RequestFilters.tsx) · [搜索候选](../src/features/usageDetails/useFilterOptions.ts) | [组装查询](../src/features/usageDetails/requestDetailsQuery.ts) · [翻页和能力判断](../src/features/usageDetails/useDetailPage.ts) · [搜索联动测试](../src/features/usageDetails/RequestSearch.test.tsx) |
| 改 Web 资料库清理 | [确认与进度](../src/components/config/ChatGptWebLibraryCleanup.tsx) · [跨页选择](../src/components/config/useLibraryCleanupSelection.ts) | [版本核对](management-contract_CN.md#web-资料库清理) · [管理请求](../src/services/api/chatgptWebLibrary.ts) |
| 改凭证操作或渠道编辑 | [列表数据](../src/features/authFiles/hooks/useAuthFilesData.ts) · [渠道编辑](../src/features/providerEditors) | [选择状态](../src/features/authFiles/hooks/useAuthFilesSelection.ts) · [启停](../src/features/authFiles/hooks/useAuthFilesStatus.ts) · [表单读写](../src/features/config/document) |
| 改侧栏分组、页面名称和旧名称检索 | [导航定义](../src/components/layout/navigation.ts) · [路由](../src/router/MainRoutes.tsx) | [顶栏](../src/components/layout/ConsoleHeader.tsx) · [侧栏](../src/components/layout/ConsoleNavigation.tsx) |
| 增加一个可搜索的配置 | [分区和字段目录](../src/components/config/configCatalog.ts) | [匹配与排序](../src/features/config/findSettings.ts) · [链接](../src/features/config/searchNavigation.ts) · [能力判断](../src/features/config/useSettingsCapabilities.ts) |
| 改路由编排与预览 | [路由页](../src/features/routing/RoutingPage.tsx) · [查询与分页](../src/features/routing/useBoardQuery.ts) · [层级显示](../src/features/routing/labels.ts) | [接口](../src/services/api/routing.ts) · [草稿](../src/features/routing/draft.ts) · [变更复核](../src/features/routing/ReviewDialog.tsx) · [交互测试](../tests/routingFlow.test.tsx) |
| 改 Codex 续期和重新授权 | [续期状态](../src/features/authFiles/components/CodexRenewal.tsx) · [授权弹窗](../src/features/authFiles/components/CodexReauthorizationDialog.tsx) | [结果判定](../src/features/authFiles/codexAuthorization.ts) · [服务接口](../src/services/api/authFiles.ts) · [组件测试](../src/features/authFiles/components/CodexRenewal.test.tsx) |
| 改实例保护与配置写入 | [实例识别](server-id_CN.md) · [字段写入](config-fields_CN.md) · [多文档](yaml-documents_CN.md) | [请求连接](../src/services/api/client.ts) · [字段接口](../src/services/api/configFields.ts) · [文档边界](../src/configuration/yaml/stream.ts) · [往返测试](../tests/configDocuments.test.tsx) |
| 改档位和限额 | [服务档位](../src/features/config/sections/TierSettings.tsx) · [优先级覆盖](../src/features/config/sections/PrioritySettings.tsx) | [子规则](../src/features/config/sections/PrioritySubscriptionOverrides.tsx) · [档位预览](../src/components/providers/ServiceTierPreview.tsx) · [接口](../src/services/api/serviceTier.ts) |
| 改客户端密钥 | [密钥编辑](../src/components/config/ApiKeysCardEditor.tsx) · [查找与分页](../src/components/config/useApiKeyPage.ts) | [准入限制](../src/features/traffic/KeyAdmissionEditor.tsx) · [列表与组写入](../src/features/config/document/apiKeys.ts) |
| 改凭证管理 | [页面](../src/pages/AuthFilesPage.tsx) · [来源与筛选](../src/features/authFiles/hooks/useCredentialDesk.ts) | [列表](../src/features/authFiles/components/CredentialList.tsx) · [服务端分页](../src/features/authFiles/hooks/useAuthFilesServerPageSync.ts) |
| 改提供商、渠道或模型别名 | [提供商列表](../src/pages/AiProvidersPage.tsx) · [渠道编辑器](../src/features/providerCredentials/ProviderCredentialEditor.tsx) | [草稿与版本](../src/features/providers/editorDraft.ts) · [提交差异](../src/features/providers/editorChanges.ts) · [模型例外](../src/hooks/useTierModelRows.ts) |
| 改用量与图表 | [统计页](../src/pages/UsagePage.tsx) · [实时流量](../src/features/traffic/TrafficCards.tsx) | [轮询与取消](../src/features/traffic/useTraffic.ts) · [历史趋势](../src/components/usage/UsageTrends.tsx) · [凭证与模型用量](../src/components/usage/CredentialUsageTable.tsx) · [用量接口](../src/services/api/usage.ts) |
| 改异步管理任务 | [任务客户端](../src/services/api/managementTasks.ts) · [新旧响应转换](../src/services/api/taskAdapter.ts) | [系统维护](../src/features/system) · [代理池](../src/components/proxyPools) · [账号刷新](../src/features/authFiles/hooks/useChatGptWebAccountInfoRefresh.ts) |

## 检查文件和函数规模

在项目根目录执行 `npm run structure` 查看较大的文件、函数和分支密集的代码。在开发分支执行 `npm run structure -- --base main` 只报告相对本地基线新增或变大的条目。文件达到 1,000 行、函数达到 300 行或分支分数达到 80 时进入报告。函数达到 200 行时，分支分数的检查线降至 40。测试、类型声明和生成文件不计入。优先把展示、请求生命周期和数据转换分开，同一操作的状态与取消逻辑留在一起。

## 例子　给优先级覆盖增加一个字段

1. 在[表单类型](../src/types/visualConfig.ts)声明字段，在[表单默认值](../src/configuration/visualDefaults.ts)组装初始值，用[配置读取](../src/features/config/document/read.ts)和[路由规则](../src/features/config/document/routing.ts)解析已存值。需要区分继承和显式关闭的选项，保留缺省、`false` 与 `0` 的差别。
2. 在[优先级表单](../src/features/config/sections/PrioritySettings.tsx)使用现有控件。新增后端依赖时，把能力判断放在[分区能力](../src/features/config/useSettingsCapabilities.ts)中。控件、摘要和搜索结果使用相同条件。
3. 在[目录](../src/components/config/configCatalog.ts)登记字段路径、别名和定位目标。中文选项、完整 YAML 路径和具体优先级应跳到同一个编辑器。示例链接是 `#/config?section=config-routing-priority-overrides&priority=5&field=tier`。
4. 在[校验](../src/features/config/document/validation.ts)、[变更判断](../src/features/config/document/dirty.ts)和[按字段写回](../src/features/config/document/writeRouting.ts)中覆盖修改与恢复继承。子规则用[节点保留逻辑](../src/utils/routingYaml.ts)关联原始 YAML。仅修改一个字段时，检查相邻规则、注释、别名和扩展值仍然存在。
5. 在[语言包](../src/i18n/locales)同步维护四种语言和插值参数。页面突出作用范围、当前值和风险，较长的解释用[按需帮助](../src/components/ui/ConfigHelp.tsx)。
6. 用[搜索测试](../tests/settingsSearch.test.tsx)和[写入测试](../tests/writeRoutingChanges.test.ts)覆盖缺省、显式配置、清空、负优先级和旧服务场景。检查后端预览与实际出站值时，用本地模拟上游并比较同一已保存版本的结果。

## 一次保存的边界

[配置页](../src/pages/ConfigPage.tsx)维护服务端原文、可视化基线、预览和源码编辑。源文件全文查找在[源文件工作区](../src/features/config/ConfigSourceWorkspace.tsx)完成。可视化侧由[表单状态](../src/hooks/useVisualConfig.ts)和[文档写入入口](../src/features/config/document/write.ts)管理。源文件与表单切换时，未知字段、注释和精确整数应保留。

- [保存前差异](../src/components/config/DiffModal.tsx)使用[展示脱敏](../src/components/config/configDiffPrivacy.ts)。真正提交的是用户确认的配置正文。版本冲突时复用只读模式展示服务器原文与本地草稿，不提供提交操作。
- [密钥权限和限额](../src/components/config/ApiKeyAccessFields.tsx)通过[密钥配置会话](../src/features/config/keyGroupSession.ts)提交。`PATCH /api-key-groups` 与整份 YAML 共用版本。只用当前写入确认的版本更新编辑基线。旧服务在操作前复核原文，操作后检查与表单草稿重叠的字段。切换分区时仅保留有待保存限额的密钥编辑器，并暂停轮询。
- [配置文件接口](../src/services/api/configFile.ts)复核能力和连接。使用[版本对象](../src/services/api/configVersion.ts)传递服务端强 `ETag`。旧服务可用原文复核降低并发覆盖风险。
- [独立设置区](../src/features/config/useConfigPanels.ts)按登记顺序保存有变更的面板。[面板组件](../src/features/config/ConfigEmbeddedPanels.tsx)统一传递实例、焦点和保存状态。各接口独立提交。部分成功时保留失败项，版本冲突或切换连接时停止后续写入。
- [请求体审计与释放](../src/components/config/useRequestBodySettings.ts)共用读取、写入与取消逻辑。切换设置区后，已编辑的卡片仍可参与统一保存。已保存但刷新失败时，先核实服务器配置，避免重复提交。
- [路由保护](../src/features/config/ConfigDraftGuard.tsx)覆盖离开页面、手动修改地址和退出。仅切换设置分区时保留同一份草稿。
- [渠道草稿](../src/features/providers/editorDraft.ts)处理稳定标识、版本和旧列表复读。[OAuth 模型配置](../src/features/oauth/useOAuthMappings.ts)在读取失败时允许重试，保存前核对相应提供商的状态。

## 管理任务与监控

[Sentinel 运行状态](../src/features/chatgptWeb/components/SolverRuntimeStatus.tsx)只显示已定义的指标。零值表示已有统计且数量为零，缺失字段显示横线。服务端未返回能力列表时省略该项，刷新状态不会覆盖设置草稿。

调用方可单独使用[只读接口](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-inspection.openapi.yaml)检查服务档位与实时流量。[任务接口](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-tasks.openapi.yaml)还包含写入和清理操作。

按 `task_summary.id` 与原管理连接查进度。`terminal` 决定是否停止轮询，`cancelable` 决定是否显示取消。总数为 `null` 时只展示已处理数量。用 `code` 区分任务冲突和配置冲突，已有任务运行时跟进原任务。遇到未确认的提交结果，先查询状态。

手动刷新 ChatGPT Web 账号信息时，[刷新流程](../src/features/authFiles/hooks/useChatGptWebRefreshTasks.ts)按可用容量分批。凭证被替换、任务记录丢失或目标服务发生变化时停止剩余批次。先检查已经完成的项目，再重新选择需要刷新的账号。

凭证列表链接可组合 `provider`、`source` 和 `priority`。例如 `#/auth-files?provider=codex&source=api&priority=5`。批量统计只发送当前页的非敏感查询标识。后台标签页、收起的密钥面板和不可见页面应暂停实时轮询。

## 定向检查

按受影响的功能选择一组测试，文件名可以替换为具体用例。代码变更另做类型检查，按需检查改动文件的 Lint。

```sh
npm test -- --maxWorkers=2 settingsSearch consoleNavigation configDraft configPageSave
npm test -- --maxWorkers=2 apiKeyPage apiKeyDocument yamlEditorSafety writeRoutingChanges
npm test -- --maxWorkers=2 serviceTierPreview managementTasks CredentialDesk
```

界面改动可沿受影响的操作路径检查。例如调整路由后，在凭证页和预览页核对同一模型。根据需要覆盖旧后端、暗色主题和窄屏。其他验证范围见[工程指南](engineering_CN.md#本地检查)。
