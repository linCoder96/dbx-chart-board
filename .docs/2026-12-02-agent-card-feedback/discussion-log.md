# 讨论流水：0.2.1 之后下一期功能规划（聚焦一个迫切功能）

日期：2026-12-02

## 背景

用户在 0.2.1（F1 性能 / F2 定时刷新 / F3 PNG 导出 / F4 MCP 补齐 / F5 拖拽布局）实现完成后，要求规划下期**一个**迫切功能。0.2.1 代码尚在工作区未提交。

## 现状事实（代码 / 文档证据）

- 核心卖点：README 首句「Agent 通过 MCP 对话自动添加数据卡片」；MCP 现有 7 工具，`add_card` 写入成功即返回 `ok: true`。
- **写入 ≠ 可出图**：`backend/index.js` `add_card` 只校验 SQL 前缀（SELECT/WITH）与 spec 结构（`normalizeSpec`），不验证列名是否与实际结果列匹配、SQL 是否可执行、连接是否打开。Agent 收到成功回执，但卡片在工作台可能渲染失败。
- **状态只能来自 UI**：sidecar `plugin/initialize` 只声明 `capabilities: ["connections"]`，无 `host.data:read` 查询通道；它不能直接执行 SQL 自检。UI 端 `renderCard`（ui/app.js:677）渲染成功/失败只更新 DOM 与 meta，不回写共享状态；`list_boards` 因此看不到任何渲染结果。
- 失败提示是文本指引：`describeQueryError`（ui/app.js:306）对「连接未打开」只提示用户手动去连接树打开；宿主 `host.connections:read` 仅枚举、无 open API，无法一键打开。
- 工作台 2 秒轮询共享状态（`startPolling`，ui/app.js:229），Agent 写入后卡片自动出现——典型用法是「工作台开着 + 与 Agent 对话」，具备 UI 回写状态的运行条件。
- README 剩余已知限制：macOS Intel 未出包；`host.storage` ≤1 MiB、结果不落盘；result-view 严格同源（只能加到默认数据源=结果连接的看板）。
- 昨日规划 F6（卡片筛选器 / 参数联动、图表细分）标为远景暂缓：参数注入 SQL 需防注入、复杂度高。

## 候选功能（收窄到 3 个）

| # | 候选 | 价值 | 成本 | 风险 / 备注 |
|---|---|---|---|---|
| A | **卡片渲染状态回读 + MCP 自检闭环**：UI 渲染成功/失败状态（含错误原因、行列数、耗时）写入共享状态；`list_boards` 返回每张卡的健康状态；Agent 写入后可自检、失败即 `update_card` 修复 | 高：直接加固核心卖点（Agent 一句话出看板），解决「写入成功但卡片是坏的」这一真实断点 | 中：UI 回写状态 + sidecar 读出，需设计状态字段与写入时机；不改 SQL 校验逻辑 | 状态只在 UI 打开时产生（sidecar 无查询通道）；需避免轮询/渲染循环写爆 storage |
| B | 看板配置导出 / 导入（JSON）：配置可迁移、可备份、可分享 | 中高：换机器/重装不丢看板 | 低：纯前端 JSON 下载/上传 | 配置含 SQL 与 connectionId，导入到新环境需容错；非当前痛点，价值偏「重要不紧急」 |
| C | 卡片筛选器 / 全局参数（昨日 F6）：按日期/组织等维度筛选全部卡片 | 中：看板形态完整 | 高：参数化 SQL 需防注入，所有卡片 SQL 需改造 | 昨日已标远景；与「迫切」不符 |

## 推荐与理由

**推荐 A**。理由：插件的差异化是 Agent 协作，而当前链路的最大断点是「Agent 以为成功、用户看到坏卡」。A 用最小改动把这个断点补成闭环，且复用现有 2 秒轮询与 `list_boards`，不引入新权限、不碰 SQL 注入面。B 价值真实但不迫切；C 复杂度与风险都高，昨日已缓。

## 开放问题

- Q1 [open]：是否同意 A 作为下期唯一功能？若否，选 B / C 或指定其他。
- Q2 [open]：状态回写位置——写入卡片对象本身（`card.health`）还是独立 `_runtime` 区？前者 `list_boards` 天然返回、但会与用户配置混合且每次渲染触发 `saveState`；后者需 sidecar 合并输出。
- Q3 [open]：回写时机与频率——每次 `renderCard` 完成即写（可能频繁），还是仅失败时写 / 节流（如状态变化才写）？推荐「状态变化才写」，避免轮询风暴。

## 2026-12-02 第一轮 Ask 结论（用户拍板）

- Q1 [resolved] 下期唯一功能：**A 卡片渲染状态回读 + MCP 自检闭环**（用户选 A）。
- Q2 [resolved] 状态回写位置：**写入卡片对象 `card.health`**（list_boards 天然返回，简单）。
- Q3 [resolved] 回写频率：**仅状态变化时写**（避免轮询风暴/storage 写爆）。

## 实现层待确认（生成基线前核实）

- R1：宿主 `host.storage` 单值 ≤256 KiB、整库 ≤1 MiB，health 字段需极小（state + 简短原因 + 时间戳）。
- R2：UI 写 health 与 2 秒轮询的竞态——UI 写状态后 `lastPersistedSnapshot` 必须同步，否则轮询误判为 Agent 变更、触发 renderAll 再写 health 形成循环。
- R3：Agent 写卡片后 health 不存在（新卡未渲染），list_boards 应明确区分「尚未渲染 / healthy / error」。
- R4：diff 渲染元数据快照 key 不应包含 health，否则状态回写会被视为元数据变化触发整卡重绘。
