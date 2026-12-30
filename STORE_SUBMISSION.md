# 商店提交材料（给 t8y2/dbx-store 维护者参考）

> 这里**不是**最终 catalog 条目。最终条目的 `signingKeyId`、CDN URL、SHA-256 只能由
> DBX Store 签名流程生成；开发者仓库只提供源码、tag 与未签名候选包。

## 作者侧已完成

| 项 | 值 |
|---|---|
| 插件 ID | `com.dnl.dbx-chart-board` |
| 名称 | ChatBoard / 对话图表看板 |
| 版本 | `0.2.3`（git tag `v0.2.3`） |
| 许可证 | Apache-2.0 |
| 候选包 | 三平台：`dist/com.dnl.dbx-chart-board-0.2.3-{windows-x64,darwin-arm64,linux-x64}.dbxp`（未签名，CI 产出） |
| 候选清单 | `release-candidates.json`（含真实 sha256/size） |
| 发布说明 | `RELEASE_NOTES.md` |
| 权限 | `host.data:read`, `host.connections:read`, `host.storage`, `host.ai` |
| MCP 工具 | `add_card`, `update_card`, `remove_card`, `list_boards`, `create_board`, `rename_board`, `remove_board`（`external_tools: true`） |
| 历史 PR | `t8y2/dbx-store#567`（0.1.0）、`#613`（0.2.0）、`#652`（0.2.1）、`#662`（0.2.2，均已合并并 pinned）、`#800`（0.2.3 候选，awaiting sign） |

## 提交到 dbx-store 所需（需公开源码仓库与 GitHub 账号）

1. 仓库已推送至公开远端 `https://github.com/linCoder96/dbx-chart-board.git`；
   dbx-store PR 时设 `source`/`homepage` 指向该地址。
2. 创建 GitHub Release `v0.2.3`（打 tag `v0.2.3` 后由
   `.github/workflows/plugin-build.yml` 三平台 matrix 自动构建并上传）：
   - `com.dnl.dbx-chart-board-0.2.3-windows-x64.dbxp`
   - `com.dnl.dbx-chart-board-0.2.3-darwin-arm64.dbxp`
   - `com.dnl.dbx-chart-board-0.2.3-linux-x64.dbxp`
   （v0.2.2 候选中三平台资产保留在 Release `v0.2.2`）
   - `release-candidates.json`（CI 自动合并三平台 sha256/size）
   - `RELEASE_NOTES.md` 内容作为 Release Notes
3. 向 `t8y2/dbx-store` 提 PR（fork 后对 `main`），按其 `CONTRIBUTING.md` 提交
   `candidates/com.dnl.dbx-chart-board.json`（schemaVersion 1：插件元数据 +
   三平台 targets 的未签名候选 sha256/size，URL 指向上面的 Release 资产；
   `publishers/dnl.json` 已随 v0.1.0 提交，无需重复）。
4. PR 的 CI 校验候选并在签名完成前保持红灯（属预期）；维护者执行受保护的
   「Sign plugin PR candidates」工作流：校验 pinned 字节 → 签名 → 上传签名资产 →
   回写 `plugins/<id>.json` 与 `catalog/index.json` → CI 绿灯后合并（作者不接触签名密钥）。
   **红线**：PR 已 pinned `v0.2.2` 及之前各版本三平台 sha256；此后绝不可再挪 tag 重打。

## 注意

- 本地调试脚本（`scripts/grant_local.py` 等）已去除本机路径和连接 ID，可从环境变量覆盖。
