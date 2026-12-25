# 配置开发与发布

## 新增一个 Codex 布尔开关

以 `observe-quota` 为例，先核对后端的类型、缺省值和旧键。对缺省为关闭、只接受布尔值的开关，在 [codexBooleanPolicies.ts](../src/types/codexBooleanPolicies.ts) 增加一行。三个位置依次为表单字段、YAML 标准键、管理 API 的驼峰名称。驼峰名称也用于兼容旧 YAML。

```ts
['codexObserveQuota', 'observe-quota', 'observeQuota']
```

表单与 API 的字段类型、默认值、读取、写回、修改状态和 Codex 页的修改标记均使用这份定义。面向用户的控件、设置搜索和各语言文案仍由所属分区维护。用 [字段往返测试](../src/features/config/document/codexBooleanPolicies.test.ts) 检查新键，并为新控件增加交互测试。

| 改动 | 入口 | 约束 |
|---|---|---|
| 类型与默认值 | [字段定义](../src/types/codexBooleanPolicies.ts) | 只将语义相同的字段放进表中。结构化选项、缺省开启或自行决定的开关走专用读取器 |
| 字段解析 | [codexPolicy.ts](../src/utils/codexPolicy.ts) | 标准键优先。显式空值按关闭处理。旧后端未提供 responseSteering 时，API 视图保留缺省 |
| YAML 写回 | [writeProviders.ts](../src/features/config/document/writeProviders.ts) | 先处理别名和锚点，按修改字段写回，避免改动无关的注释、精度和扩展字段 |
| 增加响应校验选项 | [codexResponseGuard.ts](../src/utils/codexResponseGuard.ts) | 选项、类型和校验使用同一份枚举。同步提供默认值与翻译 |
| 修改规则和覆盖 | [GuardRulesEditor](../src/components/config/responseGuard/GuardRulesEditor.tsx) | 保留规则 ID、顺序及扩展字段。省略表示继承，显式空数组表示清空 |
| 预览 | [GuardPreviewPanel](../src/components/config/responseGuard/GuardPreviewPanel.tsx) | 切换服务器或修改条件要取消旧请求，迟到响应不可覆盖当前草稿 |

配置页的保存、重载和标签按钮位于以页面标题命名的区域内。测试使用 `within` 在这个区域按角色与可访问名称定位。子面板的独立保存按钮在各自面板内定位。

## 回归检查

涉及独立面板时，验证后台刷新保留未保存的编辑，明确放弃后才重新加载。连续保存两个面板时，第二次写入应使用第一次确认的版本。再模拟首个面板保存成功但刷新失败，以及另一窗口改写配置引发的冲突。检查成功项不会重复提交，后续输入和冲突提示仍可见。实现入口见[一次保存的边界](console_CN.md#一次保存的边界)。

在仓库根目录按改动选择相关用例。调整模块边界时再加结构检查，示例中的 `main` 可替换为本次改动前的提交。

```sh
npm test -- src/features/config/document/codexBooleanPolicies.test.ts tests/writeProviderChanges.test.ts tests/configDraft.test.tsx src/components/config/CodexResponseGuardEditor.test.tsx src/hooks/useVisualConfig.responseGuard.test.ts --maxWorkers=2
npm run type-check
npm run structure -- --base main
```

## 核对发布说明

[标签发布工作流](../.github/workflows/release.yml)核对版本格式、提交和主线归属后，使用 `npm run build:panel` 构建单文件管理面板。随后调用 [release-notes.mjs](../scripts/release-notes.mjs) 生成说明。工作流分页读取 [GitHub Release 清单](https://docs.github.com/en/rest/releases/releases#list-releases)，略过草稿和预发布。脚本沿当前标签的第一父提交链寻找同系列、已经正式发布的最近标签。失败构建留下的标签不会截断更新范围。确定比较范围后，说明会保留合入的分支提交。首次发布找不到同系列前版时只列当前提交，避免列出全部上游历史。

复核正式发布范围需要完整的 Git 历史、标签和可读取此仓库的 GitHub CLI。`--published-tags` 指定每行一个已发布标签的文件。省略该参数只按本地标签预览，未发布的标签也会参与比较。工作流在读取发布列表失败时停止，避免生成错误范围。

```sh
tags="$(mktemp)"
gh api --paginate 'repos/{owner}/{repo}/releases?per_page=100' \
  --jq '.[] | select(.draft == false and .prerelease == false) | .tag_name' > "$tags" &&
  node scripts/release-notes.mjs v1.8.1-fork.225 --published-tags "$tags"
rm -f "$tags"
git log --topo-order --format='- %h %s' v1.8.1-fork.224..v1.8.1-fork.225
npm test -- scripts/release-notes.test.mjs
```
