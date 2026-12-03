# 讨论流水：Chat 模式创建卡片（通过宿主 AI 生成 SQL）

日期：2026-12-03

## 背景

用户要求：0.2.1 已发布后新增一个功能——创建卡片时支持 **SQL 模式 / Chat 模式**，Chat 模式通过「系统 AI 能力」生成 SQL。讨论先行，共识前不写实现代码。

## 现状事实（代码 / 宿主文档证据）

- 现对话框只有 SQL 模式：标题 + SQL textarea + 数据源/库 + 「查询并智能生成」→ spec 推断/预览（ui/app.js `openDialog` / `queryForDialog` / `populateSpecSection`）。
- `saveDialogCard` 强制要求 `previewData` 存在（:1278），即必须先成功查询一次才能保存卡片。
- 宿主文档（t8y2/dbx `plugins/README.md`）：
  - `host.ai` 权限可用；`ai.listModels()` 需 `capabilities.aiCompletion`，返回 `{configId,name,model,isDefault}`（不含密钥/端点）。
  - `ai.generateText({configId,model,prompt})` 需 `host.ai` + `capabilities.aiCompletion`：prompt ≤100000 字符，返回纯文本 ≤16000；**每次发送前宿主弹确认（插件名+模型）**；无工具/文件写；同一 workbench 同时只能一个生成。老宿主可能无此方法/capability。
  - `ai.openConversation(...)` 会把快照复制进内置 AI 面板，但**不把模型输出回传插件**——不能用于本需求。
  - `context` 里可拿到 `dbType`、连接信息；`host.schema:read` 可读表结构元数据（需额外权限，非本轮必须）。
- 本插件 manifest 当前无 `host.ai`；`capabilities` 需在 init 时检查 `plugin.capabilities.aiCompletion`。
- 版本风险：v0.2.1 tag/Release/资产已发布（2026-12-02），当前**尚无 v0.2.1 的 store PR pinned**（只有 v0.1.0/v0.2.0 PR #567/#613 已 merged）。若把本功能并入已发布 0.2.1，需处理 Release 资产与 tag 的关系。

## 候选方案

| # | 方案 | 价值 | 成本 | 风险 / 备注 |
|---|---|---|---|---|
| A | **Chat 模式在卡片对话框内**：Tab 切换 SQL/Chat；Chat 输入自然语言 → `ai.listModels()` 选模型 → `ai.generateText()` 生成 SQL → 填入 SQL textarea，用户确认后走现有「查询并智能生成」流程 | 高：就地生成、复用现有预览/保存链路；不依赖 Agent 在外部 | 中：权限 + 能力探测 + 模型选择 + prompt 构造 + SQL 提取/清洗 + 无能力降级 | 宿主每次生成弹确认（UX 有摩擦）；老宿主无 AI 时 Chat Tab 需降级/隐藏 |
| B | 只做 `ai.openConversation` 跳转内置 AI 面板 | 低：把用户丢给宿主 AI，插件拿不到生成结果，无法回填 SQL | 低 | 不满足「生成 SQL 并创建卡片」闭环，否决 |
| C | 新 MCP 工具 `generate_sql` 供外部 Agent 调用 | 中：Agent 链路增强 | 高：sidecar 无 host.ai 通道（AI API 在 UI 侧），需新 RPC 桥 | 本轮不迫切，否决 |

## 推荐

**推荐 A**。理由：唯一能在本插件内闭环「自然语言 → SQL → 预览 → 卡片」的方案；`ai.generateText` 是官方为插件提供的能力，权限/能力探测清晰；B/C 都不满足或成本过高。

## 开放问题（一次列全）

- Q1 [open]：确认做 A？
- Q2 [open]：版本处理——v0.2.1 已发布，选哪种？(a) 并入 0.2.1 重打 tag/Release（当前未 pinned，可行但需重跑 CI、用户需重装）；(b) 新版本 0.2.2（推荐：不动已发布资产）；(c) 只在 dev 实现暂不发布。
- Q3 [open]：模型选择——固定用默认模型（`isDefault`，零配置）还是列出模型让用户选？推荐默认模型优先 + 可选下拉。
- Q4 [open]：生成 SQL 后是否自动执行查询预览？推荐「回填 SQL 后用户点查询」，避免误执行/额外授权弹窗。
- Q5 [open]：无 `host.ai` / `capabilities.aiCompletion=false` 时，Chat Tab 隐藏还是显示禁用说明？推荐显示禁用说明（告知用户升级宿主或装 AI 模型）。
- Q6 [open]：prompt 是否带 schema 上下文？推荐不带（需 `host.schema:read` 新权限，且 prompt 敏感信息边界复杂）；仅带 dbType + 用户自然语言 + 「只输出 SELECT」约束。

## 2026-12-03 第一轮 Ask 结论（用户拍板）

- Q1 [resolved] 方案 **A**：对话框内 Tab 切换 SQL/Chat，Chat 调宿主 AI 生成 SQL 回填，走现有查询/预览/保存流程。
- Q2 [resolved] 版本：**并入 0.2.1 重打 tag/Release**（用户明确选 0.2.1-redo；当前无 v0.2.1 store PR pinned，可行；执行时需删旧 Release→删远端 tag→新提交→重打 tag→重建 Release→CI 重跑；**一旦后续 store PR pinned 新资产 sha，绝不可再挪 tag**）。
- Q3 [resolved] 模型：默认模型（`isDefault`），零配置。
- Q4 [resolved] 生成 SQL 后：**只回填，用户自己点「查询并智能生成」**，不自动执行。
- Q5 [resolved] 无 AI 能力：Chat Tab 显示禁用说明（提示升级宿主/配置 AI 模型），不隐藏。
- Q6 [resolved] prompt 不带 schema（不申请 `host.schema:read`），仅带 dbType + 用户描述 + 「只输出 SELECT」约束。

## 实现层待确认（生成基线前核实）

- R1：`plugin.capabilities.aiCompletion` 与 `ai.listModels`/`ai.generateText` 的可用性判定，老宿主降级。
- R2：dialog 增加 Tab 状态（SQL / Chat）；SQL textarea 与 Chat 输入共存，切换保留各自内容。
- R3：AI 返回纯文本 → 需清洗：去 markdown 代码围栏 ```sql ... ```、只取第一条 SELECT/WITH 语句、校验只读前缀（复用 backend 同款规则）。
- R4：默认模型选择：`ai.listModels()` 返回中取 `isDefault`；无默认取第一个；列表空则禁用生成。
- R5：生成中 UI 状态（按钮禁用、提示「宿主将弹确认」）；宿主的确认弹窗在 UI 外，插件只管异步等待。
- R6：manifest 增加 `host.ai` 权限；capabilities 无需在 manifest 声明（宿主 init 时报告）。
