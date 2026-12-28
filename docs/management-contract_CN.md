# 管理面板的接口检查

`npm run check` 包含 `npm run check:api`。静态检查读取[服务端路由清单](../scripts/contracts/management-routes.txt)，核对常用管理客户端、指定连接的请求、原始请求和已登记的封装函数。支持常量、模板路径、条件分支和有限的字面量联合类型。它不会调用服务器。路径参数中的动态值可以匹配服务端参数，不能代替一个写错的固定路径。

## 项目 Live 的可用协议

`GET /config` 中，`media-settings-supported: true` 表示可以配置 `multimedia.live-sessions`。`codex-api-live-sessions-supported: true` 表示项目密钥也可以来自明确声明模型的 Codex API 渠道。`project-live-websocket-supported: true` 表示同一开关还支持 `GET /v1/live/sessions` 主连接。未声明时，面板仅提示 `POST` 的 WebRTC 用法。能力标记只描述服务端实现，不保证上游授权。

`codex-realtime-models` 只描述 Codex OAuth。项目 WebSocket 不改变该列表、Responses WebSocket 或 WebRTC 中继设置。面板不为协议提示新增 YAML 字段。

`project-live-models`、`project-media-models` 和 `project-live-extensions` 分别声明项目 Live、Realtime 与文件音频模型和 Live 可选扩展。面板按能力显示对应设置，在提交前核对同一连接返回的能力。仅在服务端同时支持项目 Realtime 和 `multimedia.realtime-client-secrets` 布尔字段时才显示上游临时密钥开关。切换到旧服务后，不改写未知字段。

文件音频的 `media_usage.kind` 可为 `speech` 或 `audio`。时长按分钟计价，Token 依模态分开。旧版语音合成还可用 `input_characters` 和每百万输入字符价格 `character_input` 估算。字符数量不计入 Token 合计。

## WebRTC 传输策略

`GET /config` 的 `webrtc-modes-supported: true` 表示支持 `codex.live-media-relay.mode`。取值为 `direct`、`auto`、`relay`。没有声明能力时，面板保留旧版 `enabled` 开关，不写入新策略。保存原始 YAML 时也要检查目标服务的能力，未修改策略的旧文件可以继续编辑。

请求明细中 `media_usage` 的可选字段 `webrtc_mode`、`webrtc_transport` 和 `webrtc_control` 分别表示配置、协商的媒体路径和控制来源。存在重连、中继降级或计量缺口时，读取 `webrtc_reconnects`、`webrtc_fallback` 和 `webrtc_gap`。用量证据仍以 `status` 为准。旧记录未提供的字段不从当前配置推断。

## 渠道配置的写入方式

优先使用服务端声明的凭证管理能力，按 ID 与 `revision` 修改单条记录。编辑子密钥时核对父渠道身份。父渠道批量编辑时保留密钥 ID，显式发送需要清空的字段。

仅有列表接口时，提交前从当前连接重新读取，确认目标和位置仍然一致。服务器返回强 `ETag` 时通过 `If-Match` 提交，缺少版本时无法完全排除复读后发生的并发修改。按位置删除时不把密钥放进地址。遇到 409 或 412 保留编辑内容，提示重新读取。提交后未收到明确结果时，先刷新列表核对，避免重复创建。

若服务端返回 HTTP 400 和 `inactive_credential_conflict`，本次修改可能使原先被忽略的重复凭证重新生效。面板保留草稿，提示先检查 YAML 中的重复或未启用条目。核对文件后重新读取渠道，避免按旧版配置提交。

## OAuth 登录

[登录页](../src/pages/OAuthPage.tsx)按连接创建会话。每个提供商有自己的[登录尝试](../src/features/oauth/providerAttempt.ts)，包含正在读取的状态、计时和回调提交状态。把开始、提交、查询和取消都发送到发起登录的实例。取消响应中的 `cancelled` 为假时继续核对保存结果。

普通登录在 `/config` 声明 `oauth-result-tracking-supported: true` 时，给 `GET /get-auth-status` 附加 `require_known=true`。遇到 `oauth_result_unavailable` 时停止轮询，显示“结果未确认”并提供“查看凭证”。先核对列表再决定是否重试。旧服务端缺少这个标记时沿用原查询格式，可能无法区分保存成功和状态丢失。Codex 凭证重新授权保留独立的保存、运行时采用与验证证据。

### Google AI Ultra 客户端设置

[客户端编辑器](../src/features/googleUltra/useGoogleUltraSettings.ts)在首次修改时保留客户端 ID、版本、密钥是否已配置和 `GET /config` 返回的强 `ETag`。用原连接发出 `PATCH /google-ultra`，有版本时携带 `If-Match`。旧服务未返回版本时沿用旧协议。在已有版本的编辑过程中丢失标记，或收到 412 时，保留输入并重新读取配置，避免无条件重试。

密钥只在本次输入时提交。客户端 ID 不变且原密钥已配置时可以留空。写入成功即清除本地密钥输入。回读失败时只重读配置。切换连接会终止本地等待，已提交的内容应在原连接核对。

## Sentinel 设置

`GET /sentinel-solver` 的强 `ETag` 对应完整配置。保存时[使用原版本](../src/features/chatgptWeb/useSolverSettings.ts)提交 `PATCH` 和 `If-Match`。412 时保留输入并暂停保存，刷新状态不会清除冲突。核对差异并重新载入配置后才能继续。同一登录曾收到版本标记，后续读取缺少标记时不能切回无条件写入。始终没有版本标记的旧服务仍可使用原接口。

## 文件凭证与异步任务

[文件凭证操作](../src/services/api/authFiles/operations.ts)使用列表或跨页选择返回的 `credential_revision`。把它与用户选中的目标一起保存，不要在提交前悄悄替换成最新版本。单项修改发送原版本。批量修改和按名称删除使用 `credential_revisions`，按文件名提供完整映射。整文件修改仍需原内容。服务端的[凭证管理契约](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/credentials.openapi.yaml)列出了字段与状态码。

- [选择记录](../src/features/authFiles/selectionTargets.ts)按服务端版本比较跨页条目和列表详情。列表刷新后，同名新凭证不会继承旧选择或已经打开的表单。失败项重新进入选择时仍需匹配原目标。
- 恢复时随名称发送版本，清除冷却时在每个 `items` 项目上携带版本。重新登录使用 `X-CPA-Credential-Revision` 请求头。两种按文件名启动的转换任务用 `credential_revisions`，并逐项检查任务结果。
- 旧服务整批都没有版本字段时保留原接口。选择中只有部分文件带版本时，请刷新并重新选择。
- 409 表示本次操作发生冲突。[错误分类](../src/features/authFiles/credentialChange.ts)只在同时收到 `credential_changed` 时提示刷新并重新选择凭证，保留未提交的编辑。其他冲突仍显示具体原因。207 需要逐项检查结果，成功项不能再次提交。删除前按[确认时的目标](../src/features/authFiles/hooks/confirmedDeletion.ts)核对选择。
- 手动刷新 Web 账号时，若 `GET /chatgpt-web/account-info` 返回 `supports_credential_revisions: true`，向 `POST /chatgpt-web/account-info/refresh-tasks` 发送仅覆盖当前批次的 `credential_revisions`。初始选择缺版本、后续批次丢失能力或返回 `account_info_credential_changed` 时停止。旧服务按原格式提交。用[通用任务接口](../src/services/api/managementTasks.ts)时由调用方判断能力并传入版本映射，任务摘要不保留映射。
- [刷新任务](../src/services/api/taskRequests.ts)按登录记录最多 128 条编号绑定，完成或确认丢失时释放。新登录、编号冲突和超出保留范围后，不凭编号猜测服务器。页面应保留任务句柄或明确的原连接。不同服务使用相同任务编号时也应分别跟进。
- [套餐刷新](../src/services/api/authFiles/codexPlans.ts)返回 409 时，若有任务状态就显示服务端当前进度。只有凭证冲突信息时，提示重新选择目标。两种响应都不能当作成功启动新任务。
- 暂停、继续、仅重试失败和关闭使用原快照的 `task_id`。关闭确认框保留打开时的目标。旧服务缺少任务编号时，面板只能通过已收到的开始时间识别任务更换，无法阻止服务端在发送操作后切换目标。退出页面会停止状态查询，已经受理的批次继续执行。
- [任务状态](../src/features/authFiles/planRefreshState.ts)统一决定轮询、按钮和完成提示。失败项和标有 `credential_changed` 的跳过项可按名称逐页核对。沿用后端的 `can_retry_failed`，旧接口缺少这个字段时按可重试的失败记录推断。原凭证被替换后，刷新列表并启动新任务，以免把旧结果用于新账号。
- 代理池提交返回已有任务时，按返回的编号跟进，避免再次提交。中断本地读取不代表服务器已经取消任务。参见[冲突与轮询用例](../src/pages/ProxyPoolsPage.workspace.test.tsx)。

### Web 资料库清理

[进度接口](../src/services/api/chatgptWebLibrary.ts)返回 `supports_credential_revisions: true` 和 `selection_revision` 时，[清理范围](../src/components/config/useLibraryCleanupSelection.ts)按以下规则确认。

- 指定账号使用勾选当时的 `credential_revision`，合并到 `credential_revisions`。单个目标缺少版本时重新选择。切换分页不能用同名文件的新版本代替旧选择。
- 全部账号提交确认时的 `selection_revision`。轮询发现名单改变时撤销确认。
- 遇到 409 和 `credential_changed`，清空旧选择并重新读取列表。请求结果未知时先读进度，避免重复提交。
- 旧服务未声明支持时沿用原请求并提示限制。当前连接已声明支持后，能力字段缺失或无效时暂停提交。通过[组件测试](../tests/chatGptWebLibraryCleanup.test.tsx)核对新旧服务和跨页冲突。

## 请求明细与共享列

- `upstream_filters_supported: true` 开放按逐次尝试筛选的 `execution_filter` 值。`upstream_http`、`upstream_sse`、`upstream_ws` 区分实际协议，`ws_fallback`、`ws_reconnect`、`target_switch` 分别对应回退、重连和目标变更。旧服务缺少标识时隐藏这些选项。响应能力与已提交筛选不符时不显示未过滤结果。

- `GET /usage/details` 中可选的 `upstream_target` 和 `attempt_details[].upstream_target` 表示最终派发与各次尝试的上游目标，和客户端请求路径分开。显示协议、主机、端口和已知路径模板。忽略原始 URL、未知模板和未记录的值。综合搜索由服务端匹配。导出当前页时单独征求是否包含目标，每次导出后复位。

- `GET /usage/details` 返回的 `client_ip` 是服务端记录的客户端地址，缺失时留空。精确筛选优先使用 `X-CPA-Usage-Client-IP`，值为规范化地址的无填充 Base64URL 编码。声明支持后，每页核对 `client_ip_header_supported`、`client_ip_header_applied` 和每条地址，缺少确认时不改用 URL 重试。旧服务仅支持 `client_ip` 查询参数时同样逐条核对。综合搜索继续使用原搜索头。
- 共享列标识的数量以 `GET /config` 的 `usage-detail-columns-limit` 为准，缺省为 64，面板最多保留 128 个。保存时计入其他版本的未知列，超限时保留草稿。导出客户端 IP 的选择仅对当次明细下载有效，不写入列设置。

## 本地比对

只改页面或交互时，运行相关测试即可。新增或调整管理调用时，执行 `npm run check:api` 对照本仓库的路由清单。该检查不需要运行服务，也不要求服务端检出目录。

接口或默认值发生变化时，先按[服务端契约](https://github.com/RoodraNambisa/CLIProxyAPI/blob/main/docs/management-contract_CN.md)验证实际路由与默认值，再从面板仓库比对两个工作区。路径替换为服务端目录。

```sh
server=/path/to/CLIProxyAPI
npm run check:api -- "$server"
```

核对差异后，仅同步确实改变的文件，再执行相同的比对和相关功能测试。

```sh
cp "$server/internal/api/testdata/management-routes.txt" scripts/contracts/
cp "$server/internal/api/testdata/server-defaults.json" src/contracts/
git diff -- scripts/contracts/ src/contracts/
```

## 复现指定版本

需要复现固定版本时，检出[已记录的服务端提交](../scripts/contracts/server-revision.txt)，运行 `npm run check:pair -- "$server"`。此命令额外要求服务端 HEAD 与记录完全相同。只有明确更新兼容性基线时才需要同步完整提交号。工作区比对和标签发布均不依赖固定版本。

## 兼容性

- 配置页面使用后端生成的[公共默认值](../src/contracts/server-defaults.json)。保留旧服务缺少能力声明时的兼容处理。内置图片模式只用于缺省回退和查找设置，实际权限取决于当前服务端目录、凭证和渠道。
- 新增请求封装要核对方法、调用处与转发参数，在 [management-contract.mjs](../scripts/management-contract.mjs) 增加解析和负例。直接使用 fetch、流式读取、动态拼接和其他客户端的调用仍需单独的运行时测试。检查结果按不同方法和路径去重，不能用作功能覆盖率。
- 清单只验证注册关系。返回体结构、私有搜索词的请求头、过期快照、取消、登录切换、错误回退和部分成功仍由业务测试验证。
