# 管理面板的接口检查

`npm run check` 包含 `npm run check:api`。静态检查读取[服务端路由清单](../scripts/contracts/management-routes.txt)，核对常用管理客户端、指定连接的请求、原始请求和已登记的封装函数。支持常量、模板路径、条件分支和有限的字面量联合类型。它不会调用服务器。路径参数中的动态值可以匹配服务端参数，不能代替一个写错的固定路径。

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
