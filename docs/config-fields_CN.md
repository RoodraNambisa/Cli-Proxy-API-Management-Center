# 管理中心按字段编辑配置

`@/services/api/configFields` 提供 `configFieldsApi`。请求通过现有 `apiClient` 发送，沿用管理路径、鉴权、服务器身份校验和连接代次。接口路径相对当前连接的管理前缀，默认是 `/v0/management`。

## 编辑全局路由策略

打开对话框时固定连接，读、写和撤销都传同一份 `connection`。关闭对话框时调用 `controller.abort()`。连接快照含管理密钥，只在内存中持有，禁止记录或持久化。

```ts
import { apiClient } from '@/services/api/client';
import { configFieldsApi } from '@/services/api/configFields';

const controller = new AbortController();
const connection = apiClient.captureConnection();
const options = { connection, signal: controller.signal };
const path = ['routing', 'strategy'];
const before = await configFieldsApi.get<string>(path, options);

// 用户确认修改后调用
async function saveStrategy(selection: string) {
  const saved = await configFieldsApi.put(path, selection, before, options);
  return {
    restartRequired: saved.restartRequired,
    // 仅在用户明确选择撤销时调用
    undo: () => configFieldsApi.restore(path, before, saved.etag, options),
  };
}
```

- `get<T>` 返回磁盘上的 `{ value: T | undefined, exists: boolean, etag: string }`。仅当服务端返回 404、`code: "not_found"` 和强 ETag 时，才返回 `exists: false`，可用该版本创建。未知路径、文件缺失和无版本的 404 保留为错误。已配置的 `false`、`0`、空字符串或 `null` 均为存在。
- 未配置时用当前路由预览的生效值展示默认策略。若磁盘值与预览冲突，先刷新并让用户核对。版本来自字段读取，`GET /config` 的已发布快照可能落后于磁盘。
- 保存、删除或撤销成功后刷新配置缓存和路由预览，再次编辑前重读字段。若 `restartRequired` 为真，向用户提示需要重启。客户端不会代替视图更新缓存。
- 优先给 `put`、`patch`、`delete` 传入 `get` 返回的快照原对象。客户端核对原字段和登录会话，复制对象或切换连接后会拒绝写入。相同内容的配置在不同实例上可能拥有相同 ETag。
- 使用来自其他接口的版本串时，请显式传入读取时捕获的 `connection`。省略连接的短操作仅接受本次登录最近 64 个已确认的字段版本。字符串本身无法区分两个返回相同版本的实例，长时间打开的编辑器请始终传原连接或原始快照。

## 兼容性与写入语义

可用 `supportsConfigFields(config)` 检查原始或已规范化配置中的 `config-fields-supported`。客户端也会自行请求 `GET /config` 确认严格布尔值 `true`，同一登录期间复用肯定结果。`await configFieldsApi.supported(options)` 可提前探测。旧版缺少能力时隐藏编辑入口或保持只读，直接操作会抛出 `config_fields_unsupported`，不会尝试无条件写入或替换 YAML。

| 调用                                         | 作用                                           |
| -------------------------------------------- | ---------------------------------------------- |
| `put(path, value, etag, options)`            | 完整替换选中字段，包括映射中未提交的旧键       |
| `patch(path, value, etag, options)`          | 逐层合并映射，整体替换数组和标量               |
| `patchRoot(object, etag, options)`           | 在一次条件写入中合并多个顶层设置               |
| `delete(path, etag, options)`                | 删除键，重新加载时由服务端应用默认值           |
| `restore(path, before, saved.etag, options)` | 用原始读取快照恢复字段。原来缺失时删除新建的键 |

路径使用原始 YAML 键组成的数组，点号属于键名。传原生 JSON 值，例如字符串 `'fill-first'`，无需自行序列化或包裹 `value`。数组按整体提交。删除请用 `delete`，`null` 仅适用于允许空值的字段。受保护配置及凭证使用专项接口。优先选择最小字段，避免整体替换包含脱敏值、隐藏键或扩展键的映射。撤销只恢复原始快照可见的字段值，需要传入 `get` 返回的原对象，无法恢复 YAML 注释和排版。

每次变更均带单个强 `If-Match`，保留双引号。成功返回 `{ etag: string, restartRequired?: boolean }`。版本覆盖整个文件，其他字段或注释的修改也可能令旧版本失效。禁止用后台轮询取得的新版本替换编辑中草稿的版本。

## 失败处理

- 使用 `@/services/api/configVersion` 的 `isConfigConflict(error)` 识别 412 和 409 `config_changed`。保留当前草稿，重读字段，让用户核对差异后决定是否重新提交。并发读取返回旧版本也可能触发此错误。
- 字段错误提供 `status`、`code`、`message`、`retryable` 和 `data`。平台鉴权、网络、取消和实例身份错误沿用 `apiClient`。连接切换后丢弃旧会话结果，实例不匹配时按平台提示重新连接。
- 写入后遇到超时、取消、响应缺少强版本或 `rollback_failed`，实际结果可能无法确认。先核对磁盘值和运行状态，客户端不会自动重试、自动撤销或用新版本重放旧草稿。
