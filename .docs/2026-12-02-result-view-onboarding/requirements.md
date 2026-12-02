# 需求基线：result-view 无匹配看板时的引导闭环

日期：2026-12-02 · 短名：result-view-onboarding · 分支：dev（0.2.1 之后）

## 目标与业务口径

README 头号功能「查询结果一键入库」当前要求目标看板默认数据源 = 结果连接（严格同源），否则「添加到看板」按钮禁用。用户首次对某连接查询结果想入库时必然无匹配看板，功能第一次用就不可用。本功能在无匹配时提供**结果视图内闭环修复**：

- 动作 (a)：在当前激活看板库新建一个看板，默认数据源 = 结果连接，自动选中它继续添加流程。
- 动作 (b)：列出当前库中**空看板**（cards 为空），一键把其默认数据源设为结果连接，自动选中它继续。
- 严格同源不变：卡片仍固定绑定结果连接（`connectionId: sourceConnectionId`）；动作只调整看板默认数据源，不改任何已有卡片。
- (b) 仅空看板可选，避免改已有卡片的缺省连接造成意外行为。

## 决策与改动范围

| # | 议题 | 决策 | 改动 |
|---|---|---|---|
| 1 | 无匹配引导 UI | 在 result-view 的 rv-body 内新增引导区（默认隐藏），无匹配时显示：说明文案 + 两个动作按钮/下拉 | `ui/index.html` 新增 `rv-onboard` 区块；`els` 注册新元素 |
| 2 | 当前看板库 | `v2State.activeWorkspaceId`（缺省 `default`）作为 (a) 新建看板所属库；无 v2 时用 `ensureWorkspace` 同款默认库 | `ui/app.js` `initResultView` 无匹配分支 |
| 3 | 动作 (a) 新建看板 | `{ id: uid(), name: "查询看板", defaultConnectionId: sourceConnectionId, cards: [] }` 推入目标库 boards，设该库 activeBoardId = 新板 id，`saveState` 落盘；随后重新 `collectMatchingBoards` 并复用原选中/添加流程 | `ui/app.js` `createBoardForResult(sourceConnectionId)` |
| 4 | 动作 (b) 空看板设数据源 | 只列 `cards.length === 0` 的看板供选（下拉）；选中后设 `board.defaultConnectionId = sourceConnectionId`，`saveState` 落盘；重新收集 matches 并自动选中该板 | `ui/app.js` `adoptEmptyBoardForResult(sourceConnectionId)` |
| 5 | 成功后流程 | 两动作成功后不再禁用 rv-add，自动把新/改的看板设为 rv-workspace/rv-board 选中项，用户可立即「添加到看板」 | `ui/app.js` 抽 `renderMatchingBoards(matches, preferred)` 复用现有填充逻辑（原 1568-1589 行） |
| 6 | 安全约束 | 卡片写入仍 `connectionId: sourceConnectionId`；`collectMatchingBoards` 过滤逻辑不变 | 无代码改动（复核确认） |
| 7 | 版本 | 归入 0.2.1（与当前未提交功能同批），版本号无额外改动 | 无 |

## 测试

- `node --check ui/app.js` 与 `node --check backend/index.js` 语法通过。
- 手工验证（DBX 宿主）：
  1. 首次对某连接查询结果 → 点「添加到看板」→ 显示引导区（无匹配）
  2. 点「新建查询看板」→ 引导区消失、rv-add 可用、添加到刚建看板成功
  3. 另一连接查询结果 → 引导区选「空看板设数据源」→ 选一个空板确认 → 添加成功
  4. 非空看板不在 (b) 下拉中；已有卡片的连接绑定不被改动

## 未决

无（Q1-Q3 resolved，R1-R4 核实通过）。

## 汇总

| 议题 | 决策 | 状态 |
|---|---|---|
| 无匹配引导闭环 | 新建看板 + 空看板设数据源，两种动作 | 可开始实现 |
| 严格同源 | 卡片仍绑定结果连接，不变 | 复核确认 |
## 实现完成记录（2026-12-02）

- 实现：ui/index.html 新增 `rv-onboard` 引导区（两动作按钮 + 空看板下拉）及样式；ui/app.js `els` 注册 4 元素；`initResultView` 抽 `setupResultBoards(available, preferredBoardId)` 复用下拉填充与「添加到看板」绑定；无匹配分支显示引导区，绑定「新建查询看板」（defaultConnectionId=结果连接）与「空看板设数据源」（仅空板），落盘后 `collectMatchingBoards` 重新收集并自动选中目标看板。
- 验证：`node --check ui/app.js` / `backend/index.js` 通过。
- 静态复核：卡片写入仍 `connectionId: sourceConnectionId`（严格同源不变）；空看板过滤 `cards.length === 0`；引导区显示/隐藏成对；新建库用 `DEFAULT_WORKSPACE_NAME` 兜底。
- 待宿主手工验证：DBX 中首次无匹配→两动作→添加成功的完整链路（基线测试节）。
