# 服务实例 ID

管理面板用实例 ID 识别同一地址背后的 CPA 服务。切换部署、重启只读容器或调整反向代理后，如果地址相同但实例 ID 改变，面板会暂停当前连接的管理请求。**请先复制未保存的编辑内容，确认目标服务，再退出并重新登录。** 面板不会自动重放之前的保存、删除或任务提交操作。

## 在系统页查看

打开「系统」的版本信息区即可查看并复制完整 ID。若显示「临时 ID」，该 ID 仅在当前服务实例的生命周期内有效。同一进程中的独立实例使用不同的临时 ID，重建实例后 ID 会改变。实例变更时，页面会标明原服务实例 ID，便于与预期部署核对。

面板从已认证的管理响应中识别 ID。系统页还会读取实例详情。没有提供 ID 的旧服务仍可使用，单次响应缺少 ID 不会清除已经确认的关联。手动登录会建立新会话。启用记住密码后，自动恢复会话仍会核对之前的 ID。

## 管理 API

使用现有的管理密钥和访问前缀。下例省略可选的访问前缀，全部 UUID 均为示例值。

```http
GET /v0/management/server/server-id
Authorization: Bearer <management-key>
```

```http
HTTP/1.1 200 OK
X-CPA-SERVER-ID: 9feaaedf-99eb-48cd-b7a6-9b4f46c10030
Cache-Control: no-store
Content-Type: application/json

{"server-id":"9feaaedf-99eb-48cd-b7a6-9b4f46c10030","persistent":true}
```

管理密钥验证成功后，管理响应包含可由浏览器跨域读取的 `X-CPA-SERVER-ID`。认证失败、预检、OAuth 回调和模型请求不返回这个标头。ID 用于核对目标，无法替代管理密钥。

客户端取得 ID 后，可以附上 `X-CPA-Expected-Server-ID`。服务端在进入业务处理前核对目标，包括可能启动登录任务的 GET 请求。不提供该标头的旧客户端保持原有行为。空值、多个值、格式不合法或 ID 不一致均返回 HTTP 409，错误码为 `server_id_mismatch`。

```http
PATCH /v0/management/request-retry
Authorization: Bearer <management-key>
X-CPA-Expected-Server-ID: 9feaaedf-99eb-48cd-b7a6-9b4f46c10030
If-Match: "<etag-from-config>"
Content-Type: application/json

{"value":2}
```

实例校验先于配置版本校验。实例一致时，已有的 `If-Match` 和 `ETag` 机制继续生效。配置已变化时的 412 或 `config_changed` 与实例冲突分别处理。发生实例冲突后不要自动把预期 ID 改成响应中的值并重试。

## 部署与备份

身份文件位于配置文件所在目录的 `.cli-proxy-api/server-id`，内容是一行非零 UUID v4。首次需要身份时才初始化，配置 YAML 保持不变。多个进程并发创建时只发布一份完整记录。正常请求和 YAML 热更新使用缓存中的 ID。

目录不能写入且没有可读取的有效记录，或者已有记录损坏时，服务会使用临时 ID 并返回 `persistent: false`。不会覆盖损坏的文件。修复权限或从可信备份恢复记录后，重启以重新读取。保留原部署身份时应同时备份该文件。独立部署应各自初始化，避免共享或复制同一身份。

反向代理应保留两个实例标头和配置版本标头，并允许管理预检。旧服务和不参与校验的中间层无法保证在操作执行前拦截，客户端也无法撤销已被服务端接受的请求。部署在同一负载均衡地址后的不同实例应使用明确的管理入口，避免请求在实例间跳转。
