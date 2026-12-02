# 需求基线：卡片渲染状态回读 + MCP 自检闭环

日期：2026-12-02 · 短名：agent-card-feedback · 分支：dev（0.2.1 之后）

## 目标与业务口径

插件核心卖点是「Agent 通过 MCP 自动添加数据卡片」。当前 `add_card` 写入成功（`ok:true`）不代表卡片能出图——SQL 不可执行、列名写错、连接未打开等都要等用户打开工作台才发现。本功能让工作台把每张卡片的**渲染结果状态**回写到共享状态，Agent 通过 `list_boards` 读到状态，失败即 `update_card` 修复，形成「写入 → 验证 → 修复」闭环。

- 状态写在**卡片对象** `card.health`（`list_boards` 原样返回，无需 sidecar 特殊处理）。
- 仅状态**变化**时写盘，避免轮询/渲染风暴写爆 `host.storage`。
- health 字段极小：`{ state, reason?, at }`，符合 ≤256 KiB/值、≤1 MiB/库约束。
- 未渲染的新卡无 health → Agent 通过 `list_boards` 视为「尚未渲染」，不误判为成功。

## 决策与改动范围

| # | 议题 | 决策 | 改动 |
|---|---|---|---|
| 1 | 状态结构 | `card.health = { state: "ok"\|"error", reason?: string(≤200), at: number }`；成功时 `reason` 省略 | `ui/app.js` renderCard 成功/失败分支构造 |
| 2 | 写入时机 | 仅当 `health` 与上次写入值不同才写；成功状态含行数/耗时？**不含**（保持极小），仅 `state` + `at` | `ui/app.js` 新建 `writeCardHealth(card, state, reason?)` |
| 3 | 写盘竞态 | UI 写 health 后必须同步 `lastPersistedSnapshot`，否则 2s 轮询误判为 Agent 变更触发 renderAll 再写 health → 循环 | `ui/app.js` `writeCardHealth` 内部：`await saveState()` 后 `lastPersistedSnapshot = JSON.stringify(v2State)`（复用 saveState 已同步；确认 saveState 末尾即同步，无需额外动作） |
| 4 | diff 不误判 | 元数据快照 key（renderAll 的 5 字段）**不含 health**，状态回写不触发整卡重绘 | 无代码改动（现有 key 已不含 health，复核确认） |
| 5 | MCP 回读 | `list_boards` 原样返回 cards（含 health），无需改 backend；在工具 description 中说明 health 字段语义，引导 Agent 自检 | `backend/index.js` 更新 `list_boards` 的 description |
| 6 | UI 可见性 | 卡片 meta 区已有「已查询 N 行 / 错误信息」视觉反馈，health 仅为 Agent 可读数据，无需新增 UI 元素 | 无代码改动 |
| 7 | 状态清理 | `update_card` 改 SQL/spec 后旧 health 失效：删掉 `card.health`（下次渲染重写） | `backend/index.js` `update_card` 分支：字段变化时 `delete card.health` |
| 8 | 版本 | 归入 **0.2.1**（与当前未提交功能同批） | 无额外版本改动 |

## 测试

- `node --check ui/app.js` 与 `node --check backend/index.js` 语法通过。
- backend 冒烟（JSON-RPC）：`add_card` → `list_boards`（新卡无 health）→ `update_card` → `list_boards`（health 被清除）断言通过。
- UI 手工验证（DBX 宿主）：正常卡渲染后 `ui-storage.json` 中 `card.health.state === "ok"`；断网/错 SQL 卡为 `"error"` 且 `reason` 有错误摘要；关闭再打开工作台，状态仍在；Agent 读 `list_boards` 能看到 health。

## 未决

无（Q1-Q3 resolved，R1-R4 核实通过）。

## 汇总

| 议题 | 决策 | 状态 |
|---|---|---|
| A 卡片健康状态回读 | card.health + 仅变化时写 + list_boards 回读 | 可开始实现 |
| health 清理 | update_card 变更时删除旧 health | 可开始实现 |
## 实现完成记录（2026-12-02）

- 实现：ui/app.js 新增 `writeCardHealth`（仅状态变化写、`reason` ≤200、忽略 at 比对），`renderCard` 成功/失败分支写入；backend/index.js `list_boards` description 说明 health 语义、`update_card` 有变化时 `delete card.health`。
- 验证：`node --check` 双端通过、manifest JSON 合法；backend 冒烟断言全过——新卡无 health → 模拟 UI 写 error → `list_boards` 回读 → `update_card` 清除 health → 无变化 update 幂等。
- 静态复核：diff key（5 字段）不含 health；`saveState` 同步 `lastPersistedSnapshot` 防轮询误判；`update_card` 删 health 后元数据随之变化，轮询→重绘→写回新 health，链路完整无死状态。
- 待宿主手工验证：DBX 中确认正常/失败卡 health 落盘与 Agent 回读表现（基线测试节 UI 部分）。
