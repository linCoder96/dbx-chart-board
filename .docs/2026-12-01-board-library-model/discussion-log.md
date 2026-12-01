# 讨论流水：看板库模型与「默认看板库」概念澄清

日期：2026-12-01

## 背景

用户在手动新增卡片验证通过后，质疑现有数据模型：UI 顶部显示「默认看板库 / 核心看板」，而用户的业务模型是「一个连接 = 一个看板库，库内可建多个看板，看板下挂多张卡片」。认为「默认看板库」这个概念不该存在。

## 现状代码事实（ui/app.js + backend/index.js）

数据模型（chart-board:v2）：

```
v2State
├── activeWorkspaceId
└── workspaces: { <workspaceId> → 工作区（看板库） }
      ├── name                    // 看板库名：ChatBoard 连接名 或「默认看板库」
      ├── activeBoardId
      └── boards: [ 看板 ]
            ├── name
            ├── defaultConnectionId   // 看板级默认数据源（查询目标连接）
            └── cards: [ 卡片 { title, sql, database, connectionId?, spec } ]
```

- `workspaceId` 的取值（ui/app.js:239）：打开的上下文是 ChatBoard 连接（`connectionType === "chart-board"`）→ workspaceId = 该连接 id，即「一个 ChatBoard 连接 = 一个独立看板库」；从真实数据库连接右键打开、或从工作台入口打开 → workspaceId = `"default"`，全部落在同一个「默认看板库」工作区。
- 「默认看板库」是 workspaceId="default" 的兜底工作区名（DEFAULT_WORKSPACE_NAME，app.js:11 / index.js:16），不是每个连接自带的。用户看到的「核心看板」是库内某个看板（board）的名称，与看板库概念无关。
- MCP 工具 `add_card` 落点：当前激活看板库的激活看板（backend/index.js:279 一带），缺省跟随看板默认数据源。

## 2026-12-01 讨论结论（用户确认「按推荐来」）

推荐 = Q1 方案 A/C 合并、Q3 跟随、Q4 整体保留改名过渡，即：

- **每个连接（含真实数据库连接）= 一个看板库**，workspaceId = 连接 id；首次从任意连接打开 ChatBoard 时创建该连接的库。消灭「默认看板库」共享工作区。
- **工作台直开无连接上下文时**：保留一个兜底库（沿用 id="default"，改名「本地看板库」），仅此一种情况使用。
- **存量数据**：现有 workspaces.default 下已建的看板/卡片整体保留，库名从「默认看板库」改为「本地看板库」；不按连接拆分（避免拆错），后续用户可在看板「默认数据源」上指定连接。
- **MCP add_card 落点**：缺省 = 当前激活看板库；`connectionId` 语义扩展为任意连接 id，缺省跟随看板默认数据源，与 UI 一致。
- **ChatBoard 插件连接保留**：连接树里两种入口共存，但数据库连接右键打开时归入该连接的库。

### Q1 [resolved] 「默认看板库」定位
方案 A + C 合并：真实连接一律建自己的库；仅无连接上下文（工作台直开）用兜底库（改名「本地看板库」）。

### Q2 [resolved] 数据库右键打开时看板库归属
归该连接自己的库（workspaceId = 数据库连接 id）；首次打开自动创建（ensure 逻辑已支持懒建）。

### Q3 [resolved] MCP add_card 落点
缺省写当前激活看板库（不变）；connectionId 扩展为任意连接 id，缺省跟随看板默认数据源（现状已是该语义，无代码改动）。

### Q4 [resolved] 存量数据
workspaces.default 整体保留改名为「本地看板库」，不拆分、不丢弃。