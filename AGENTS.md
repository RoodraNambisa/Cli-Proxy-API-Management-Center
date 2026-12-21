# CPA 管理面板开发指南

通过[功能索引](docs/console_CN.md)定位页面，在[工程指南](docs/engineering_CN.md)中确认数据归属。同步分支、提交 PR 或发布版本时，遵循[仓库治理与安全发布规范](docs/governance_CN.md)。

## 修改边界

- 服务层保持独立，不依赖页面、编辑器或 React 状态管理。功能模块之间避免循环依赖，共享规则与界面展示分开维护。
- 异步操作要保留发起时的凭证身份和连接版本。写回结果前核对目标，测试部分失败、操作取消和旧连接迟到的响应。
- 修改配置时遵循[配置变更流程](docs/config-iteration_CN.md)和 [YAML 读写约定](docs/yaml-documents_CN.md)，保留未知字段和未保存的编辑。界面文案同步更新简体中文、繁体中文、英文和俄文。
- 服务端路由、能力或默认值有变更时，按[管理接口契约](docs/management-contract_CN.md)核对配对版本和测试数据。

## 验证

使用 [.node-version](.node-version) 指定的 Node.js。先运行 `npm run check:lock`，再执行 `npm ci --ignore-scripts`。先测试受影响的功能，再运行 `npm run check` 和 `npm run build`。涉及交互时检查键盘和移动端操作。联合发布前运行 `npm run check:pair -- <服务端目录>`。

## 维护说明

根目录和子目录的 `AGENTS.md` 随代码提交。子目录只写本目录特有的约束，详细说明放在 `docs`。规则变更时同步更新文档、测试和检查脚本。

修改代码时核对文档影响，在同一批变更中更新受影响的说明。已有多种语言版本的文档要[同步更新并验证](docs/governance_CN.md#代码与多语言文档同步)。

示例使用合成数据，推送前检查文件、提交说明和发布物中是否含有敏感信息。
