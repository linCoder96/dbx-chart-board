# Release v0.2.0 — ChatBoard

ChatBoard turns SQL query results into a persistent, conversation-driven dashboard inside DBX: tell an agent what you want and it adds the chart card for you.

## Highlights

- **5 chart types**: bar (auto horizontal for many categories), line, area, pie, scatter.
  Stacking and 100% stacking supported on bar/line/area; a second dimension splits series.
- **Zero-config inference**: date dimension → line, text dimension → bar, two dimensions →
  stacked bar, two numeric columns → scatter. Binds by output column names.
- **MCP agent tools**: `list_boards`, `add_card`, `remove_card` exposed on the external
  `dbx-mcp` server. An agent can query with `dbx_execute_query`, pick a chart from the data
  shape, and call `add_card` — the card appears in an open workbench within ~2 seconds.
- **Safety**: read-only `host.data:read` queries with per-connection consent;
  `host.connections:read` enumerates sanitized connection summaries (no secrets) for the
  datasource pickers; SQL shown on every card; row/point/category caps; cards persist via
  `host.storage` (no result data cached).
- **Connection-provider entry**: ChatBoard shows up in the New Connection dialog (plugin
  category). A created board-workspace connection lives in the connection tree and opens
  straight into the board; the workbench binds a real database via a datasource picker
  (`host.connections:read`) when opened from a ChatBoard connection.
- **Board libraries**: every ChatBoard connection is an isolated board library — boards are
  namespaced per connection and storage migrates in place (`chart-board:v2`). Agent
  `add_card` writes to the currently active library by default; `remove_card` searches all.
- **Board default datasource**: the topbar picker sets the board's default connection; cards
  follow it unless a card overrides `connectionId` in its dialog.
- **Add to board from results**: a query result's toolbar gains「添加到看板」— add the result
  as a card with an inferred spec and preview, strictly same-source (only boards whose
  default datasource equals the result connection are listed).
- **Result-view entry**: right-click a connection → Open ChatBoard.
- **Cross-platform builds**: per-platform packages for Windows x64, macOS Apple Silicon
  (`darwin-arm64`), and Linux x64, each with the in-package manifest rewritten to its
  platform sidecar path. A tag-triggered GitHub Actions matrix compiles the bun sidecar
  on each OS, packages the `.dbxp`, and uploads the artifacts plus a merged
  `release-candidates.json` to the GitHub Release.

## Candidate artifacts (unsigned, for store review)

See `release-candidates.json`. Platform targets: `windows-x64`, `darwin-arm64`, `linux-x64`;
the sidecar is compiled with bun and cannot be cross-built from source without the target
toolchain, so each candidate is built on its own OS by CI.

The DBX Store signing workflow produces the final signed `.dbxp` and catalog entry; no
`signature.json` or `signingKeyId` is included in this release.

## Source

Apache-2.0. Source, build scripts, and local dev helpers are in this repository.
