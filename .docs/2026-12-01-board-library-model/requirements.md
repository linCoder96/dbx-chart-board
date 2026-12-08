# 需求基线：看板库归属模型（一个连接一个看板库）

日期：2026-12-01 · 短名：board-library-model · 分支：无（直接改主分支代码）

## 目标与业务口径

用户模型：**一个连接 = 一个看板库**，库内可新增多个看板，看板下挂多张卡片。不存在「默认看板库」这个共享工作区。

- 从**任意连接**（ChatBoard 插件连接或真实数据库连接）右键「打开对话图表看板」→ 打开/创建**该连接自己的看板库**（workspaceId = 连接 id）。
- 从**工作台直接打开** ChatBoard（无连接上下文）→ 使用兜底库，id 沿用 `"default"`，**名称由「默认看板库」改为「本地看板库」**。
- 存量 `workspaces.default` 下的看板/卡片**整体保留**，库名原样改为「本地看板库」，不按连接拆分、不丢弃。
- MCP `add_card` 落点不变：缺省写当前激活看板库的激活看板；`connectionId` 缺省跟随看板默认数据源（现状语义，无改动）。

## 决策与改动范围

| # | 议题 | 决策 | 改动 |
|---|---|---|---|
| 1 | 看板库归属 | 真实数据库连接右键打开时，workspaceId = 连接 id，不再落入 `default` | `ui/app.js` `applyContext()`：从 `workspaceId = contextIsPlugin && connectionId ? connectionId : DEFAULT_WORKSPACE_ID` 改为连接 id 优先（任何连接都有 id） |
| 2 | 兜底库名称 | `DEFAULT_WORKSPACE_NAME` 常量值「默认看板库」→「本地看板库」 | `ui/app.js:11` 与 `backend/index.js:16` 两处常量同步改 |
| 3 | 存量数据 | `workspaces.default` 不迁移、不拆分，仅显示名随常量改为「本地看板库」 | 无代码改动；仅常量变更自然生效 |
| 4 | MCP 落点 | 不变：`add_card` 缺省 = 当前激活看板库，`boardId`/`connectionId` 参数语义不变 | 无代码改动 |
| 5 | ChatBoard 插件连接 | 保留 connection-provider 与两种入口，行为不变 | 无代码改动 |

## 影响的文件与行

仅两处常量/逻辑：

1. `ui/app.js`：

   - 第 11 行：`DEFAULT_WORKSPACE_NAME = "默认看板库"` → `"本地看板库"`
   - `applyContext()`（约 231-243 行）：`workspaceId` 赋值逻辑 —— 原来 `contextIsPlugin && connectionId ? connectionId : DEFAULT_WORKSPACE_ID`；改为：**只要上下文携带了连接 id 就使用该 id**（`contextIsPlugin` 不再限制 workspaceId 归属），无连接 id 时才回落 `DEFAULT_WORKSPACE_ID`。

2. `backend/index.js`：

   - 第 16 行：`DEFAULT_WORKSPACE_NAME = "默认看板库"` → `"本地看板库"`

## 测试

- 无自动化测试框架配置（纯前端插件 + Node sidecar），验证方式：
  1. `node --check ui/app.js` 与 `node --check backend/index.js` 语法通过；
  2. 重新打包 `.dbxp` 并本地安装；
  3. 手工验证：
     - 从**真实数据库连接右键**打开 ChatBoard → 顶部显示该连接名（而非「默认看板库」）；
     - 从**工作台直开** → 显示「本地看板库」；
     - 存量「默认看板库」内容仍可见（改名为「本地看板库」）；
     - 新建看板、加卡片正常。

## 未决

无（Q1-Q4 已全部 resolved）。