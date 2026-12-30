# Release v0.2.3 — ChatBoard

ChatBoard turns SQL query results into a persistent, conversation-driven dashboard inside DBX: tell an agent what you want and it adds the chart card for you.

## What's new in 0.2.3

- **Export the whole board**: the topbar「导出看板」renders every card of the current board
  into one 2x PNG laid out on the card grid (surface, titles, charts, badges); empty boards
  show a hint and download nothing.
- **New board dialog**:「+ 新建看板」now opens a dialog to pick the board's single default
  datasource from existing database connections (optional) and name the board, instead of
  silently inheriting the current board's datasource. The current board's source is
  prefilled as the default; it can still be changed from the topbar picker later.
- **Grounded Chat SQL generation**: before generating SQL, Chat mode inspects the target
  connection via `host.data:read` (`information_schema`, dialect-aware for PostgreSQL /
  SQL Server / MySQL·Doris and others), injects the real table(column:type) schema into the
  prompt and only fills back SQL when grounding succeeded; missing datasource or failed
  inspection aborts with a status reason instead of fabricating queries.
- **Dialect guard for Chat SQL**: the prompt adds target-dialect boundaries (Doris/StarRocks
  reject `WITH RECURSIVE`; use `sequence()/explode` or UNION ALL, `DATE_ADD/DATE_SUB/CURDATE`);
  AI replies containing `WITH RECURSIVE` under Doris/StarRocks are rejected before fill-back.
- **Delete fixes**: deleting a card now removes its DOM element too (no orphan card left on
  screen), and deleting a board persists correctly (it no longer reappears after refresh).
- **Delete board confirmation**: the confirm prompt shows the card count captured when
  arming deletion, the danger button gets a solid confirming style, and switching boards
  cancels an armed deletion so a second click cannot delete the wrong board.

## What's new in 0.2.2

- **Workbench opens again**: 0.2.1 could abort at startup with
  `Cannot read properties of null (reading 'addEventListener')` — the topbar rebuild had
  dropped the「+ New board」button the UI still bound events to, and a stray assignment to
  an undeclared variable aborted the first render. Both fixed.
- **Version consistency guard**: packaging now fails when `backend/index.js` and
  `manifest.json` disagree, or when the bundled sidecar reports a different
  `plugin/initialize` version, so a mismatched backend identity cannot ship again.
- **Card layout restored**: the 0.2.1 drag-layout refactor had dropped the card head,
  action and meta styles — titles fell back to the browser's default heading size, action
  buttons grew borders, and the SQL line overflowed. The header is compact again with
  quiet icon actions, SQL is no longer shown on the card face (hover the meta row for the
  full statement, the edit dialog still edits it), and height resizing now re-fits the chart.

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
  datasource pickers; SQL available on card hover and in the edit dialog; row/point/category
  caps; cards persist via `host.storage` (no result data cached).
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

## What's new in 0.2.1

- **Faster workbench**: session-level result cache (60s TTL) plus diff rendering — switching
  boards or adding a card no longer re-queries and rebuilds every chart.
- **Auto refresh**: optional per-board interval (30s/1m/5m/15m/30m or custom), off by default.
- **PNG export** per card (2x pixel ratio) for reports and sharing.
- **Drag layout**: move cards on the grid and resize height with the native pointer handles;
  positions persist with the board.
- **Richer MCP tools**: 7 tools now — `add_card` is idempotent (duplicate title+SQL returns
  the existing cardId), and `update_card`, `create_board`, `rename_board`, `remove_board`
  let agents maintain boards end to end.
- **Card health feedback**: the workbench writes `card.health` (ok/error + reason) after
  rendering; `list_boards` surfaces it so agents can self-check and repair via `update_card`.
- **Smoother onboarding**: the result-view「添加到看板」now offers in-place fixes when no
  board matches the query connection (create a query board or adopt an empty board),
  while keeping cards strictly bound to the result connection. New boards inherit the
  current board's datasource.
- **Chat mode for card creation**: describe the chart in plain language; the host AI
  (default model, `host.ai`) generates a read-only SQL statement that is filled back into
  the SQL box for review. No automatic execution; the host asks for confirmation before
  each generation. Graceful disabled hint when the host lacks AI support.

## Candidate artifacts (unsigned, for store review)

See `release-candidates.json`. Platform targets: `windows-x64`, `darwin-arm64`, `linux-x64`;
the sidecar is compiled with bun and cannot be cross-built from source without the target
toolchain, so each candidate is built on its own OS by CI.

The DBX Store signing workflow produces the final signed `.dbxp` and catalog entry; no
`signature.json` or `signingKeyId` is included in this release.

## Source

Apache-2.0. Source, build scripts, and local dev helpers are in this repository.
