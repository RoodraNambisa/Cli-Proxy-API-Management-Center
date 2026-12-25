# 管理面板工程维护

[开发索引](console_CN.md)按任务定位文件。下表按数据的归属说明修改入口和需要保留的行为。

| 要改的行为 | 修改入口 | 验证重点 |
|---|---|---|
| 登录、切换服务器、同址更换管理密钥 | [认证状态](../src/stores/useAuthStore.ts)、[连接标识](../src/utils/managementConnectionKey.ts)、[会话](../src/services/api/managementSession.ts)、[请求客户端](../src/services/api/client.ts) | 相同地址也可能属于两次登录。旧请求、旧连接的 401 和缓存不得影响新登录 |
| 渠道定位、重排、冲突与提交 | [编辑会话](../src/features/providers/useEditorSession.ts)、[草稿读写](../src/features/providers/editorDraft.ts)、[变更字段](../src/features/providers/editorChanges.ts) | 区分新增和失效的编辑目标，操作前后核对同一凭证及子项版本 |
| 批量凭证操作 | [列表与操作](../src/features/authFiles/hooks)、[选择状态](../src/features/authFiles/hooks/useAuthFilesSelection.ts) | 跨页选择、同名替换、部分成功、取消和失败重试 |
| 账号任务和取消 | [任务模型](../src/services/api/taskAdapter.ts)、[来源绑定](../src/services/api/taskOrigin.ts)、[请求管理](../src/services/api/taskRequests.ts) | 任务句柄绑定提交它的连接。取消轮询和取消服务器任务分开。旧状态读取不得覆盖取消后的结果 |
| 额度和网络检查 | [凭证额度](../src/features/authFiles/hooks/useCredentialQuotaRefresh.ts)、[代理检测](../src/features/config/sections/ProxySettings.tsx)、[代理池历史](../src/features/proxyPools/usePoolTaskHistory.ts) | 按当前登录调度。切换草稿、保存地址或刷新代理池时取消旧读取，允许新状态立即发起检查 |
| YAML、嵌入面板及模型覆盖 | [文档写入](../src/features/config/document/write.ts)、[独立面板](../src/features/config/useConfigPanels.ts)、[覆盖分组](../src/components/config/useStateModelOverrides.ts) | 保留未知字段、注释和多文档，按实际变更判断未保存，避免覆盖其他面板的结果 |
| 旧渠道与保存结果 | [兼容写入](../src/features/providers/legacyWrite.ts)、[列表快照](../src/services/api/providerSnapshot.ts)、[提交状态](../src/features/providerCredentials/submission.ts) | 快照仅用于当前连接的一次写入，保留其他行及未知字段。新增字段时验证清空与未提交的区别。响应丢失后保留草稿，核对列表后再提交 |
| OAuth 别名、排除规则 | [模型配置](../src/features/oauth/useOAuthMappings.ts) | 读取失败与空数据分开。提交前复读正在修改的提供商，有冲突保留草稿 |
| 模型列表及客户端能力 | [发现与预览](../src/features/providers/modelDiscovery.ts)、[后端目录维护](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/model-catalog_CN.md) | 内置目录由后端按上游版本更新。界面要尊重已连接实例的模型和能力，预设不代表账号权限 |

## 模块和依赖方向

- [业务规则](../src/domain)、[类型](../src/types)和[接口样本](../src/contracts)描述数据和约束。需要服务访问、配置读写或翻译时，由调用方传入值或在外层完成转换。例如[连接池校验](../src/domain/network/settings.ts)可同时供请求适配器和编辑器使用。
- [服务](../src/services)、[配置读写](../src/configuration)和[通用函数](../src/utils)不引用页面、组件、功能、React 钩子或全局状态。服务只负责传输与协议转换。业务操作的顺序和取消交给调用方。
- [全局状态](../src/stores)只保存跨功能共享的数据。[渠道草稿](../src/features/providers/drafts)归渠道编辑器所有。同一连接与目标可以由多个路由层共享，最后一个持有者离开后释放。异步回调绑定到发起操作的页面，重新打开同一目标时不得接收旧结果。
- [功能模块](../src/features)持有各自的操作流程，例如[运行日志](../src/features/logViewer/runtime)管理订阅、解析、筛选和缓冲。[页面](../src/pages)与[路由](../src/router)组装功能。功能不反向引用这些入口。页面和子组件共用的布局放入[视图样式](../src/styles/views)，局部样式留在所属组件旁。
- [基础组件](../src/components/ui)通过属性与事件交互，不读取服务、全局状态和业务组件。跨功能复用时先找数据的所有者。把纯规则移入业务层，把真正共用的控件和契约交给共享模块。

`npm run check:imports` 分别检查同步运行时导入环和[分层规则](../scripts/import-boundaries.mjs)。后者会沿中间模块寻找下一个功能，检查类型、再导出、静态可识别的动态导入和代码中引用的样式。运行时类型模块只加载同目录下的本地类型定义。非渲染钩子、表单草稿、配置文档和配额适配器通过独立类型交换数据，避免反向依赖组件实现或间接引入整组页面。诊断包含可复查的导入路径。包含类型和延迟导入的文件环另行列出供审查，局部的类型互引允许保留。函数拼接生成的模块名、Sass 内部依赖和运行期共享状态需单独审查。规则的正反例见[边界测试](../scripts/import-boundaries.test.mjs)。

### 新增一个跨页面状态

以“启动期间限制写入”为例。服务端返回状态，多个页面根据同一个快照决定是否允许操作。按下面的顺序定位修改点。

| 需要改变什么 | 由谁负责 | 出错时怎样处理 |
| --- | --- | --- |
| 字段、格式、旧版兼容 | [启动状态接口](../src/services/api/historyStorage.ts)接收取消信号并归一化返回值 | 交给调用方区分不支持的接口、网络失败与服务启动失败 |
| 哪些页面共享、何时清除 | [启动状态仓库](../src/stores/useStartupStatusStore.ts)按登录维护快照，订阅[连接变化](../src/stores/connectionLifecycle.ts) | 注销或同址重新登录时撤销旧读取。服务版本更新保持当前状态。旧接口返回 404 时保留兼容入口 |
| 什么时候读取和轮询 | [控制台会话](../src/components/layout/useConsoleSession.ts)安排启动时读取及初始化期间的轮询 | 卸载时停止定时器，只清理本连接持有的请求。后台已经接受的操作仍按任务 ID 跟踪 |
| 如何显示和限制操作 | [状态横幅](../src/components/layout/StartupStatusBanner.tsx)负责显示。[系统工作区](../src/features/system/useSystemSession.ts)在执行前再次核对目标和写入条件 | 页面跳转后遗留的确认框不能对新服务器执行写入 |

对只在一个页面生效的读取，像[存储摘要](../src/features/system/useStorageHistory.ts)一样由功能自行管理取消和版本。多个独立调用方共享一次读取时，参照[模型列表](../src/stores/useModelsStore.ts)处理单个订阅者退出。发出加载通知前先登记正在进行的请求，完成通知前先解除登记。订阅者可以同步发起下一次读取。

核对[同址重新登录和迟到结果](../src/stores/useStartupStatusStore.test.ts)、[共享读取和独立取消](../src/stores/useModelsStore.test.ts)以及[过期确认和部分成功](../src/features/system/SystemWorkspace.test.tsx)。如果只有字段格式变化，只需扩展接口适配与相应样例。

## 请求和草稿的生命周期

### 怎样选择请求范围

- **页面内的一次查询或写入**使用 [useManagementRequest](../src/hooks/useManagementRequest.ts)。查询默认使用 `begin()` 替换上一次读取，禁止重复提交时使用 `begin('exclusive')`。不同的并发操作分别创建范围。把 `signal` 传给服务，每次等待返回后再检查 `current()`。只有 `finish()` 返回真时才允许结束当前加载状态。
- **不依赖管理连接的组件**可向 [useOperationSlot](../src/hooks/useOperationSlot.ts) 传入父级的取消信号。用 `identity` 把渲染结果和当前资源对应起来。只保存这个不含登录信息的本地标记，勿写入持久存储。切换后再切回同一资源也不能复用旧结果。
- **跨页面任务**把原始连接范围交给[任务客户端](../src/services/api/managementTasks.ts)，按提交结果中的任务标识读取。相同任务的并发读取只有在连接和取消信号也一致时才能合并。页面卸载停止轮询，后台任务的取消需要单独操作。
- **数据层**通过[取消工具](../src/services/api/requestSignal.ts)组合页面和登录信号。使用 `assertNotAborted` 兼容只有基础取消能力的浏览器。会话校验、任务归一化和服务端身份规则保持独立，具体客户端负责传输。依赖方向由[本地导入检查](../scripts/import-boundaries.mjs)验证。

### 凭证和草稿的所有者

- [选择规则](../src/domain/credentials/selection.ts)只接收文件名和版本快照。批量操作先固定选择，按批提取对应版本。页面刷新后不要用同名的新记录补齐旧选择，单行操作遵循相同规则。
- [面板接口](../src/components/config/panelHandle.ts)区分保留草稿的刷新和用户确认后的重新载入。普通刷新不能清空冲突。写入确认只推进所提交草稿的基线，等待期间的新输入仍属于用户。
- [求解服务编辑器](../src/features/chatgptWeb/useSolverSettings.ts)将状态轮询和编辑分开。服务端版本属于读取配置的那次操作，后来的状态快照不能授权覆盖配置。其他独立设置参照[配置回归检查](config-iteration_CN.md#回归检查)。

### 写入前后的核对

1. 在创建请求时保存目标连接和操作对象。连接标识使用登录代次、地址与管理路径。不要把密钥放入组件键、网址、日志或测试快照。
2. 变更路由、退出或切换连接时，结束由旧页面持有的轮询和读取。对不能及时取消的请求，在每次异步返回后检查请求是否仍属于当前页面，再决定是否写入状态、显示提示或继续下一次提交。
3. 对支持独立凭证接口的服务，使用稳定 ID 和服务器版本。遇到删除、重排错位或版本冲突时保留草稿，提示重读。拒绝用当前位置替代丢失的目标。旧服务整表保存前重读，确认仍能匹配基线。复读和写入之间仍存在并发窗口，需要服务端支持条件写入才能完全消除。
4. 多个独立接口提交可能只成功一部分。成功项按响应更新，失败项保留用户输入。取消本地等待并不能撤销服务器已执行的写入。提交结果不确定时先核对服务器。
5. 新组件将展示、用户意图和远程读写分开。无副作用的字段转换可独立单测。有异步操作时增加交错顺序测试，至少覆盖先发后到、组件卸载及新旧连接返回不同结果。

例如[密钥分组编辑](../src/features/config/keyGroupSession.ts)与全局 YAML 修改共享服务端文档。只有同一次提交返回的版本可以推进编辑基线。保存成功但复读中断时，应先确认写入结果。确认框和通知也属于发起操作的登录，旧回调不能关闭新确认框。测试可参考[请求生命周期](../src/hooks/useManagementRequest.test.ts)和[任务生命周期](../src/services/api/taskLifetime.test.ts)。

## 本地检查

使用 [.node-version](../.node-version) 对应的 Node.js。首次准备环境或锁文件变化时先运行 `npm run check:lock`，再用 `npm ci --ignore-scripts` 安装。复用已验证的依赖，按下表选择检查。

| 改动 | 建议检查 |
|---|---|
| 文档和模板 | 确认操作和实际行为一致，核对链接、语言版本、示例和隐私。无需构建 |
| 功能和界面 | 运行相关 Vitest 用例与 `npm run type-check`。按需对修改的文件运行 `npx --no-install eslint 文件路径`。界面文案同步四种语言 |
| 交互和异步状态 | 用合成数据验证相关页面。根据改动覆盖键盘、窄屏、深浅主题、取消、重试和旧响应晚到。不要导入真实凭证或请求 |
| 性能 | 在相同数据量下对照改动前后的渲染、请求次数或内存。选择能代表问题的页面和操作 |
| 模块边界、大规模重构 | 按需运行 `npm run check:imports` 和 `npm run structure -- --check`。影响广时再用 `npm run check` 做完整检查，含类型、Lint、结构、导入、接口和测试 |
| 管理接口或默认值 | 按[管理契约](management-contract_CN.md)核对工作区清单与业务行为。常规面板修改只需本仓库 |
| 构建、依赖或平台 | 审查依赖来源和完整性。按需构建和预览。`npm run build` 包含类型检查，已单独检查类型时可用 `npm run build:panel` 只打包 |

[定向检查示例](console_CN.md#定向检查)和[配置回归](config-iteration_CN.md#回归检查)可按功能选用。出现不稳定测试时，检查异步条件、查询范围和定时器清理。结构检查线见[规模说明](console_CN.md#检查文件和函数规模)。处理告警时同时考虑状态归属、失败路径和依赖方向。

## 版本发布

[面板工作流](../.github/workflows/release.yml)只处理新的版本标签。发布前按改动完成本地检查。工作流直接构建单文件并生成说明，详见[发布规则](governance_CN.md#面板发布)和[说明范围](config-iteration_CN.md#核对发布说明)。恢复旧面板前核对配置读写和服务端兼容性，面板替换不会撤销已保存的数据。

## 公开文档和提交规范

参阅[仓库治理与安全发布](governance_CN.md)，包括对外文档、提交标题与正文、隐私检查、合并评审和发布物验证。
