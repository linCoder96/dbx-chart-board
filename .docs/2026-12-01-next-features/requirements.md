# 需求基线：ChatBoard 下期功能（0.2.1）

日期：2026-12-01 · 短名：next-features · 分支：dev（版本 0.2.1）

## 目标与业务口径

在 0.2.0 基础上补齐看板形态闭环：**性能（增量渲染/缓存）、监控（定时刷新）、汇报（PNG 导出）、Agent 协作（MCP 工具补齐）、展示（拖拽布局）**。不新增数据缓存落盘（`host.storage` 只存配置），不改既有卡片/看板数据契约。

## 决策与改动范围

| # | 议题 | 决策 | 改动 |
|---|---|---|---|
| 1 | 版本 | 归入 **0.2.1**（用户明确，不升 0.3.0） | `manifest.json:6` version、`backend/index.js:13` PLUGIN_VERSION、README/CHANGELOG |
| 2 | 性能（F1） | 卡片增量渲染 + 会话内结果缓存（TTL 默认 60s，看板级可关）；轮询/切看板/保存只重查变化卡片，复用未过期缓存 | `ui/app.js` renderAll/renderCard/fetchCardData |
| 3 | 定时刷新（F2） | 看板级开关（默认关）+ 间隔预设档位（30s/1m/5m/15m/30m）+ 自定义输入（≥10s） | `ui/app.js` topbar 控件 + `board.refreshInterval` 字段 |
| 4 | PNG 导出（F3） | 卡片头部按钮，echarts `getDataURL` 下载 PNG | `ui/app.js` cardElement 操作区 |
| 5 | MCP 增强（F4） | `add_card` 幂等（同 title+sql 返回已存在 cardId，不覆盖）；新增 `update_card`（改 title/sql/spec/connectionId）、`create_board`、`rename_board`、`remove_board`；存量工具不回退 | `backend/index.js` TOOLS + `manifest.json` tools 声明 |
| 6 | 拖拽布局（F5） | 原生 HTML5 DnD + 网格吸附，卡片左上角坐标/宽高落盘（`card.x/y/w/h`，自动列数由 CSS grid 计算）；零新依赖 | `ui/index.html` + `ui/app.js` + `card` 存储结构扩展 |

## 影响的文件

- `ui/app.js`：F1 缓存/增量渲染、F2 刷新调度、F3 导出按钮、F5（坐标 + DnD 事件 + 存储）
- `ui/index.html`：F2 控件、F3 按钮、F5 拖拽样式（grid 布局不变，卡片 `position` + 拖拽句柄）
- `backend/index.js`：F4 工具实现 + 版本号
- `manifest.json`：F4 工具 access 声明 + 版本号
- `README.md` / `CHANGELOG.md`：功能说明与已知限制更新

## 测试

- `node --check ui/app.js` 与 `node --check backend/index.js` 语法通过
- 手工验证：
  1. 打开大看板（>10 卡）切看板/加卡：只重查新增/变化的卡片，其余卡不闪（增量渲染）
  2. 卡片数据缓存：同一卡 2 次渲染（切走再切回）60s 内不再发查询请求
  3. 定时刷新：开启后按间隔自动重查，关闭后停止
  4. PNG 导出：下载文件可用
  5. MCP：同 (title+sql) `add_card` 返回已存在提示与 cardId；`update_card` 改 SQL 后生效；`create_board`/`rename_board`/`remove_board` 正常
  6. 拖拽：卡片可在网格内拖动、释放后位置持久化（刷新后保持）

## 未决

无（Q1-Q8 全部 resolved）。

## 汇总

| 议题 | 决策 | 状态 |
|---|---|---|
| 版本 | 0.2.1 | 可开始实现 |
| F1 性能 | 增量渲染 + 会话缓存 TTL 60s | 可开始实现 |
| F2 定时刷新 | 默认关，预设档 + 自定义输入 | 可开始实现 |
| F3 PNG 导出 | 卡片按钮 getDataURL | 可开始实现 |
| F4 MCP 增强 | add 幂等 + update/board 工具 | 可开始实现 |
| F5 拖拽布局 | 原生 DnD + 网格吸附，坐标落盘 | 可开始实现 |