# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- 删除看板二次确认提示卡片数：布防文案在非空看板时显示「确认删除「X」？将一并删除 N 张卡片」
  （N 取布防时刻快照，避免布防与确认间卡片数漂移），并给删除按钮加实心危险色（`confirming`）强调；
  空看板保持轻量提示、不变色。删除逻辑（至少保留一个看板、兜底建板、落盘、重渲染）不变；
  另修复布防态跨看板残留——切换看板时撤销未确认的删除布防，防止二次点击误删新看板。

## [0.2.2] - 2026-12-07

### Fixed
- 工作台初始化失败（`Cannot read properties of null (reading 'addEventListener')`）：
  0.2.1 顶栏重构时误删「+ 新建看板」按钮，`bindEvents` 对 null 元素绑定事件抛错，
  整个看板工作台无法初始化。
- `updateGridLayout` 中未声明的 `gridCols` 赋值在严格模式下抛 `ReferenceError`，
  阻断 `renderAll`（该变量无任何读取方，直接删除）。
- 卡片布局回退：0.2.1 拖拽重构误删卡片头部/操作按钮/元信息样式，标题回退为浏览器默认
  字号、操作按钮变成带边框大按钮、SQL 行溢出卡片；恢复紧凑头部并去掉面板内 SQL 行
  （悬停元信息行可查看完整语句），网格补 `grid-auto-rows`，badge 占位与高度拖拽后图表随新尺寸重绘。

## [0.2.1] - 2026-12-02

### Added
- 会话内结果缓存（默认 60s）与看板级 diff 渲染：切看板/保存/外部变更只重渲染变化的卡片，
  未变化卡片保留 DOM 与 echarts 实例，不再全量重查。
- 看板级定时刷新：顶部控件选择间隔（30s/1m/5m/15m/30m 或自定义 ≥10s），默认关闭，
  开启后按间隔强制重查本看板全部卡片。
- 卡片 PNG 导出按钮（2x 像素比，`getDataURL` 下载）。
- 拖拽布局：卡片头部「⠿」拖动到网格任意位置、右下角调整高度，坐标随看板持久化
  （旧卡片无坐标时保持自动排布）。
- MCP 工具补齐：`update_card`（改 title/sql/spec/database/connectionId、可移动看板）、
  `create_board`、`rename_board`、`remove_board`；`add_card` 对同标题同 SQL
  重复调用返回已存在卡片 id，不再产生重复卡片。
- 卡片健康状态回读：工作台渲染后写入 `card.health`（ok/error + 原因），`list_boards`
  回读供 Agent 自检；`update_card` 变更时清除旧状态。
- result-view 无匹配看板引导：结果视图内一键新建查询看板或对空看板设数据源，
  无需先去工作台配置；卡片仍严格绑定结果连接。
- Chat 模式建卡：对话框切到 Chat，用自然语言描述图表，调用宿主 AI（默认模型）
  生成只读 SQL 回填；不自动执行，宿主发送前弹确认；无 AI 能力时显示禁用说明。

### Changed
- 新建看板默认沿用当前看板的数据源，减少「建完再配」。
- 版本升至 0.2.1；manifest 与 `scripts/grant_local.py` 工具授权清单同步新增 4 个工具。


## [0.2.0] - 2026-11-30

### Added
- Connection provider contribution: ChatBoard now appears in the New Connection dialog
  (plugin category) and its board-workspace connections show up in the connection tree;
  opening one enters the board workbench. Sidecar implements the fixed
  `connection/test` / `connection/connect` / `connection/disconnect` lifecycle
  (local workspace, no network endpoint) and advertises the `connections` backend capability.
- Datasource picker in the workbench topbar: when opened from a ChatBoard connection,
  the board binds a real database connection via `host.connections:read`
  (`getConnections()`); the choice is remembered per plugin. Cards created in this mode
  carry the chosen connection id; opening from a real database connection behaves as before.
- Board-library (workspace) model: every ChatBoard connection is an isolated board library;
  boards are namespaced per connection. Storage moves to `chart-board:v2`
  (`activeWorkspaceId` + `workspaces`), migrated in place from `chart-board:v1` on first read
  (v1 key kept for rollback). Agent `add_card` gains `workspaceId` and writes to the currently
  active board library by default; `remove_card` searches all libraries.
- Board-level default datasource: the topbar picker sets the board's default connection
  (shown whenever `host.connections:read` is available); cards follow it unless they override
  `connectionId` (card dialog gains a datasource picker). The global "remembered datasource"
  is removed and the old storage key cleaned up.
- Board rename control in the workbench topbar.
- Result-view contribution「添加到看板」: add a query result as a board card from the result
  toolbar with an inferred spec and preview. Strict same-source: only boards whose default
  datasource equals the result connection are listed; the card binds the result connection
  and never touches `activeWorkspaceId` / `activeBoardId`.
- Cross-platform sidecar packaging: per-platform `.dbxp` artifacts (`windows-x64`,
  `darwin-arm64`, `linux-x64`) with the in-package manifest `executable` rewritten to the
  platform binary path. Adds `scripts/build_sidecar.sh` / `.ps1`, a target parameter on
  `scripts/package_prebuilt.py`, and a tag-triggered GitHub Actions matrix that builds each
  platform on its own runner and uploads the artifacts plus a merged
  `release-candidates.json` to the GitHub Release. Local dev helpers gain per-OS
  `DBX_HOME` defaults and install the local platform's package.

### Changed
- Manifest permissions now include `host.connections:read`.
- Terminology unified（面板 → 看板）; sidecar `list_boards` returns the active workspace plus the
  workspace list; `scripts/grant_local.py` no longer writes `chart-board-config.json`
  (agent cards follow the board default datasource).
- Fixes from real DBX host verification: host `storage.get(KEY)` returns only that key's
  value (v1 migration now reads `chart-board:v1` separately); ChatBoard workbench context
  uses `connectionType:"chart-board"` + `connection.name` (workspace isolation now works);
  inferred specs are column-name based and must be resolved to indexes before charting
  (result-view preview and card fallback both fixed).

## [0.1.0] - 2026-11-20

### Added
- Initial release: persistent chart-board workbench with bar/line/area/pie/scatter cards,
  automatic chart-type inference from data shape, multi-board management, and `host.storage`
  persistence (only SQL + spec stored, no result data cached).
- Native MCP sidecar (`mcp/tools` + `mcp/call`) with three external-agent tools:
  `list_boards`, `add_card`, `remove_card`; declared with `external_tools: true`.
- Agent-created cards persisted to the plugin's shared `ui-storage.json` and appear in an
  open workbench within ~2 seconds via polling.
- Cards may carry their own `connectionId`/`database`, so agent-added cards render on the
  intended connection.
- Connection right-click entry opens the board with the connection context.
- Guardrails: ≤2000 rows per query, ≤300 categories, ≤8 series, ≤5000 scatter points;
  SQL shown on every card for auditability.
- `window-x64` prebuilt sidecar packaged via `scripts/package_prebuilt.py`.
