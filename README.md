# ChatBoard（DBX 插件）

把查询结果一键变成可保存的图表看板 —— 支持 **Agent 通过 MCP 对话自动添加数据卡片**。

## 功能

### 看板 UI
- **ChatBoard 连接 = 独立看板库**：新建连接 →「插件」分类 → ChatBoard，创建的看板工作区连接出现在连接树中，打开即进入该连接自己的看板库（看板按连接隔离，Agent `add_card` 缺省写入当前打开的库）
- **看板默认数据源**：顶部「默认数据源」下拉设置看板级数据库连接，卡片缺省跟随，可在卡片对话框单独覆盖；从真实数据库连接右键打开时卡片沿用该连接
- 入口：连接树右键 →「打开对话图表看板」（工作台 context 自动携带连接），或直接打开 ChatBoard 连接
- **查询结果一键入库**：查询结果工具栏「添加到看板」，仅允许添加到「默认数据源 = 结果连接」的看板（严格同源），卡片固定绑定结果连接
- **智能推断**：按数据形状自动选型（日期维度→折线、文本维度→柱状、双维度→堆叠、双数值→散点）
- 多看板切换与重命名；状态存插件自身 `host.storage`（只存 SQL+规格，不存数据）
- **每 2 秒轮询共享状态**：Agent/MCP 写入的卡片会自动出现在打开的工作台
- 护栏：≤2000 行查询、≤300 类目、≤8 系列、≤5000 散点

### MCP 工具（外部 Agent：Claude Code 等）
插件 Sidecar 实现 `mcp/tools` + `mcp/call`，manifest 声明 `external_tools: true`，工具直接出现在 `dbx-mcp` 的 `tools/list`：

| 工具名 | 权限 | 用途 |
|---|---|---|
| `dbx_dbx_chart_board__list_boards` | read | 查看当前激活看板库的看板与卡片（含全部看板库清单） |
| `dbx_dbx_chart_board__add_card` | write | 添加卡片（`title/sql/spec`，可选 `workspaceId/connectionId/database/boardId`；缺省写入当前激活看板库的激活看板，卡片缺省跟随看板默认数据源，`connectionId` 可覆盖） |
| `dbx_dbx_chart_board__remove_card` | write | 删除卡片（`cardId`，全部看板库内查找） |

Agent 完整链路：
```text
dbx_list_connections → dbx_execute_query（查数）
→ 按数据形状生成 spec → dbx_dbx_chart_board__add_card
→ Sidecar 写 <plugin-data>/ui-storage.json → 工作台 2 秒内自动渲染新卡片
```

## 权限

| 权限 | 用途 |
|---|---|
| `host.data:read` | 在用户授权连接上执行单条只读 SQL |
| `host.storage` | 保存看板配置（≤256 KiB/值，与 Sidecar 共享 ui-storage.json） |
| `host.connections:read` | 枚举连接摘要（脱敏、无密钥），供看板连接选择数据源 |

## 构建与本地开发

```bash
# 浏览器联调（无需 DBX；Node 22+）
npx -y @dbx-app/plugin-cli dev --path . --port 5190

# Sidecar 源码 → 单文件二进制（bun，各平台本机编译，不支持交叉编译）
bash scripts/build_sidecar.sh        # macOS / Linux：darwin-arm64 / darwin-x64 / linux-x64
pwsh -File scripts/build_sidecar.ps1 # Windows：windows-x64
# 等价命令：bun build backend/index.js --compile --outfile backend/bin/<target>/dbx-chart-board-backend[.exe]

# 打包（按当前平台自动检测 target，可显式指定；包内 manifest 自动改写 executable）
python scripts/package_prebuilt.py            # 本机平台
python scripts/package_prebuilt.py darwin-arm64

# 验证 MCP 工具是否出现在 dbx-mcp（装好后）
node scripts/verify_mcp_tools.mjs
node scripts/verify_mcp_tools.mjs call dbx_dbx_chart_board__list_boards '{}'
```

## 支持的平台与 CI

| 平台 | target | 备注 |
|---|---|---|
| Windows x64 | `windows-x64` | 首发平台 |
| macOS Apple Silicon | `darwin-arm64` | `macos-latest` |
| Linux x64 | `linux-x64` | `ubuntu-latest` |

dbx manifest schema 只允许**单一** `executable` 路径，因此每个平台产出独立
`com.dnl.dbx-chart-board-<ver>-<os>-<arch>.dbxp`（包内 manifest 由
`scripts/package_prebuilt.py` 自动改写）。打 tag（`v*`）后
[.github/workflows/plugin-build.yml](.github/workflows/plugin-build.yml)
自动在三平台编译 sidecar、打包、合并 `release-candidates.json` 并上传 GitHub
Release；手动触发（workflow_dispatch）只构建+留 artifact，不传 Release。

## 安装（未签名开发包）

1. 插件中心 → 设置 → 第三方与开发者选项 → 开启「允许安装未签名开发包」
2. **在该页面**点「安装 .dbxp」（不要从资源管理器双击），选择对应平台：
   - Windows x64：`dist/com.dnl.dbx-chart-board-0.2.0-windows-x64.dbxp`
   - macOS（Apple Silicon）：`dist/com.dnl.dbx-chart-board-0.2.0-darwin-arm64.dbxp`
   - Linux x64：`dist/com.dnl.dbx-chart-board-0.2.0-linux-x64.dbxp`
3. 首次查询会在 DBX 弹连接授权；插件工具在 设置 → MCP → Capabilities 中按插件授权

## 已知限制

- macOS Intel（darwin-x64）暂未出包：bun 不支持交叉编译，本地 macOS 为 Apple Silicon；
  需要时可在 Intel 机器上跑 `scripts/build_sidecar.sh` 或在 CI matrix 加 macos-intel runner
- UI 中文为主；无定时刷新调度 / PNG 导出 / 拖拽布局（后续迭代）
- `host.storage` 整库 ≤1 MiB，看板只存配置，不缓存结果数据
