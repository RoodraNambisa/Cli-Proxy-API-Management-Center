# 管理面板的接口检查

`npm run check` 包含 `npm run check:api`。静态检查读取[服务端路由清单](../scripts/contracts/management-routes.txt)，核对常用管理客户端、指定连接的请求、原始请求和已登记的封装函数。支持常量、模板路径、条件分支和有限的字面量联合类型。它不会调用服务器。路径参数中的动态值可以匹配服务端参数，不能代替一个写错的固定路径。

## 按提交验证

[联合检查](../.github/workflows/quality.yml)在 PR、主线和面板发布前运行。面板任务检查实际调用和本地清单。另一个只读任务从指定的公开服务端仓库检出[配对提交](../scripts/contracts/server-revision.txt)，核对提交、路由清单与公共默认值，然后执行服务端完整检查及关键包竞态测试。服务端测试会构建 Gin 路由并读取实际默认值，所以只改清单无法通过。标签构建需要两个任务都成功。

- 面板单独改动时可保留已验证的服务端版本。服务端单独更新时，核对其独立检查的运行结果。联合检查只使用固定提交，不跟踪移动的分支，也不访问运行中的实例。
- 同时修改两仓时，先在开发分支使用下方的 `check:api` 检查工作区。服务端合并并推送后，确认可从公开仓库检出已验证的提交，再将完整提交号写入配对文件。复核变更后提交面板。不要把分支、标签或临时本地提交用作版本。复现发布时用干净检出的两个版本。
- 从面板仓库运行 `npm run check:pair -- /path/to/CLIProxyAPI` 可核对服务端 HEAD、路由和默认值。该命令只读，不执行服务端源码。另在对应的服务端仓库运行 `bash tools/verify.sh --ci`，在面板运行 `npm run check`。

## 联合交付

后端仓库先执行操作清单与默认值测试。下面的命令在前端仓库运行，路径替换成对应的 CPA 仓库。

```sh
server=/path/to/CLIProxyAPI
npm run check:api -- "$server"
```

如有差异，先核实后端的接口变动与兼容策略，再同步两个文件。它们只来自后端测试样本，不读取部署实例或用户配置。

```sh
cp "$server/internal/api/testdata/management-routes.txt" scripts/contracts/
cp "$server/internal/api/testdata/server-defaults.json" src/contracts/
git diff -- scripts/contracts/ src/contracts/
npm run check:api -- "$server"
npm run check
```

- 配置页面使用后端生成的[公共默认值](../src/contracts/server-defaults.json)。保留旧服务缺少能力声明时的兼容处理。内置图片模式只用于缺省回退和查找设置，实际权限取决于当前服务端目录、凭证和渠道。
- 新增请求封装要核对方法、调用处与转发参数，在 [management-contract.mjs](../scripts/management-contract.mjs) 增加解析和负例。直接使用 fetch、流式读取、动态拼接和其他客户端的调用仍需单独的运行时测试。检查结果按不同方法和路径去重，不能用作功能覆盖率。
- 清单只验证注册关系。返回体结构、私有搜索词的请求头、过期快照、取消、登录切换、错误回退和部分成功仍由业务测试验证。
