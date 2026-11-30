# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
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
- Plugin version stays at 0.2.0 until release (bump only on actual publish); terminology
  unified（面板 → 看板）; sidecar `list_boards` returns the active workspace plus the
  workspace list; `scripts/grant_local.py` no longer writes `chart-board-config.json`
  (agent cards follow the board default datasource).
- Fixes from real DBX host verification: host `storage.get(KEY)` returns only that key's
  value (v1 migration now reads `chart-board:v1` separately); ChatBoard workbench context
  uses `connectionType:"chart-board"` + `connection.name` (workspace isolation now works);
  inferred specs are column-name based and must be resolved to indexes before charting
  (result-view preview and card fallback both fixed).

## [0.2.0] - 2026-11-27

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

### Changed
- Plugin version bumped to 0.2.0; manifest permissions now include `host.connections:read`.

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
