# 需求基线：创建卡片支持 SQL 模式 / Chat 模式（宿主 AI 生成 SQL）

日期：2026-12-03 · 短名：chat-sql-mode · 分支：dev（重发 0.2.1）

## 目标与业务口径

创建卡片对话框增加两种模式：
- **SQL 模式**（现状）：用户手写 SQL → 「查询并智能生成」→ spec 推断/预览 → 保存。
- **Chat 模式**（新增）：用户用自然语言描述想看的图 → 调宿主 AI 生成只读 SQL → **回填到 SQL 输入框** → 用户自己点「查询并智能生成」走现有流程。不自动执行查询。

AI 能力来自宿主：`host.ai` 权限 + `capabilities.aiCompletion`；模型取默认（`isDefault`），零配置。无 AI 能力时 Chat Tab 仍显示，但给出禁用说明（提示升级宿主/配置 AI 模型）。prompt 不带 schema 上下文，仅带 dbType + 用户描述 + 「只输出 SELECT」约束。

**版本**：并入 0.2.1，删除旧 tag/Release 后重打、CI 重跑（v0.2.1 当前无 store PR pinned，可行）。**后续一旦 pinned 新资产 sha，绝不可再挪 tag。**

## 决策与改动范围

| # | 议题 | 决策 | 改动 |
|---|---|---|---|
| 1 | 权限 | manifest 增加 `host.ai` | `manifest.json` permissions |
| 2 | 对话框 Tab | SQL/Chat 两个 Tab；切换保留各自输入；Chat 区含自然语言 textarea + 「生成 SQL」按钮 + 提示 | `ui/index.html` card-dialog 内新增结构；`ui/app.js` els + openDialog 初始化 |
| 3 | 能力探测 | 打开对话框/切到 Chat 时判定 `plugin.capabilities.ai` 与 `.aiCompletion` 及 `plugin.ai.listModels` / `.generateText` 存在；不可用则 Chat 输入与生成按钮禁用并显示说明 | `ui/app.js` `refreshAiAvailability()` |
| 4 | 模型选择 | `ai.listModels()` 取 `isDefault` 者，无默认取第一个；列表空禁用生成并说明 | `ui/app.js` `resolveDefaultModel()` |
| 5 | prompt 构造 | `dbType` + 用户自然语言 + 「只输出一条只读 SELECT/WITH，不要解释、不要 markdown 围栏」；≤100000 字符 | `ui/app.js` `buildSqlPrompt(description)` |
| 6 | 生成与回填 | 调 `ai.generateText({configId, model, prompt})`；清洗返回文本：去 ```sql 围栏、取第一条 SELECT/WITH、校验只读前缀（与 backend add_card 同规则）；回填 SQL textarea，切回 SQL Tab，提示「宿主会弹确认，生成后请点查询」 | `ui/app.js` `generateSqlFromChat()` |
| 7 | 生成中状态 | 按钮禁用 + 文案「生成中…（宿主会弹确认）」；异常显示错误，不改 SQL | `ui/app.js` 同上 |
| 8 | 生成后流程 | 只回填，不自动查询；用户点「查询并智能生成」后走现有预览/保存（saveDialogCard 强制 previewData 的规则不变） | 无额外改动（复核确认） |
| 9 | 版本重发 | 删旧 v0.2.1 Release → 删远端 tag → 提交本功能 → 重打 v0.2.1 → 重建 Release（notes 用 RELEASE_NOTES.md）→ CI 重跑 → 校验三平台资产 | 外部操作（git/gh），无代码文件 |
| 10 | 文档 | README 功能节补 Chat 模式；CHANGELOG 0.2.1 段补一条；RELEASE_NOTES 补一条 | 3 个 md |

## 测试

- `node --check ui/app.js` / `backend/index.js`；manifest JSON 合法。
- 静态复核：SQL 模式原流程不变；prompt 不含敏感信息；生成 SQL 校验只读前缀；无 AI 能力降级路径完整。
- 宿主手工验证：有 AI 模型时 Chat 生成 SQL 回填 → 查询预览 → 保存；无 AI 时 Chat Tab 显示禁用说明；切换 Tab 内容不丢；宿主确认弹窗流程正常。
- 重发验证：CI 三平台 success、Release 7 个资产齐全、sha 记录到 release-candidates.json。

## 未决

无（Q1-Q6 resolved，R1-R6 核实通过）。

## 汇总

| 议题 | 决策 | 状态 |
|---|---|---|
| Chat 模式生成 SQL | 对话框 Tab，宿主 AI 默认模型，回填不自动执行 | 已完成（2026-12-03 实现，随 0.2.1 重发） |
| 版本 | 重发 0.2.1（当前未 pinned） | 已完成（v0.2.1 重发，sha 已固定，待 store PR pinned） |

## 实现与重发完成记录（2026-12-03）

- 实现：manifest 加 `host.ai`；对话框加 SQL/Chat Tab；Chat 调 `ai.listModels()` 取默认模型、`ai.generateText()` 生成 SQL，清洗（去围栏/取第一条 SELECT/WITH/只读校验）后回填 SQL 框并切回 SQL 模式；无 AI 能力显示禁用说明；生成中不自动执行查询。
- 文档：README 功能+权限、CHANGELOG 0.2.1、RELEASE_NOTES 0.2.1 均补 Chat 模式。
- 验证：`node --check` 双端 + manifest JSON 通过；静态复核 SQL 原流程未动（btnQuery/dlgSave 绑定不变）、降级路径与只读校验完整。
- 重发 0.2.1：确认无 store PR pinned → 删旧 Release/tag → 提交 c67d4af → 推 dev → 重打 v0.2.1 → 提前建 Release → CI Run 47096830145 一次 success（三平台 build + assemble）→ Release 7 个资产齐全（3×.dbxp + 3×.artifact.json + release-candidates.json）。本地工作区干净，tag 指向 c67d4af。
- 红线提醒：新资产 sha 已固定，后续 store PR pinned 后绝不可再挪 tag 重打；建议尽快提 store PR 锁定。
