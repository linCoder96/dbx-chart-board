/* ChatBoard Sidecar —— DBX 插件后端（stdio-jsonl / JSON-RPC 2.0）
 * 对外暴露 MCP 工具，让外部 Agent（Claude Code 等）通过 dbx-mcp 一句话添加看板卡片。
 * 卡片写入 <DBX_PLUGIN_DATA_DIR>/ui-storage.json，与前端 host.storage 共享同一份状态。
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const readline = require("node:readline");

const PLUGIN_ID = "com.dnl.dbx-chart-board";
const PLUGIN_VERSION = "0.2.0";
const STORE_KEY = "chart-board:v2";
const DEFAULT_WORKSPACE_ID = "default";
const DEFAULT_WORKSPACE_NAME = "本地看板库";
const DATA_DIR = process.env.DBX_PLUGIN_DATA_DIR || path.join(os.homedir(), ".dbx-dev", "chart-board-backend");
const STORAGE_FILE = path.join(DATA_DIR, "ui-storage.json");
const CHART_TYPES = new Set(["bar", "line", "area", "pie", "scatter"]);

function send(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}
function sendError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

// ---------- ui-storage.json（与前端 host.storage 同一契约：JSON map，值 ≤256KiB） ----------
function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORAGE_FILE, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temp = `${STORAGE_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify(store), "utf8");
  fs.renameSync(temp, STORAGE_FILE);
}

/**
 * 读取/补齐 v2 工作区状态（UI 与 sidecar 各自实现同一契约）：
 * 首次发现「无 v2、有 v1」时原地构建 v2 迁移；v1 key 原样保留不删（插件回滚时旧版本仍可读）。
 * 返回该看板库对象引用（boards 为空时补首板，board 缺 defaultConnectionId 时懒补空串）。
 */
function ensureWorkspace(store, workspaceId) {
  let v2 = store[STORE_KEY];
  if (!v2 || typeof v2 !== "object" || Array.isArray(v2) || !v2.workspaces || typeof v2.workspaces !== "object") {
    const v1 = store["chart-board:v1"];
    const boards = v1 && Array.isArray(v1.boards) ? v1.boards.filter((board) => board && typeof board === "object") : [];
    const activeBoardId =
      v1 && typeof v1.activeBoardId === "string" && boards.some((board) => board.id === v1.activeBoardId)
        ? v1.activeBoardId
        : boards[0]
          ? boards[0].id
          : "";
    v2 = { activeWorkspaceId: DEFAULT_WORKSPACE_ID, workspaces: {} };
    v2.workspaces[DEFAULT_WORKSPACE_ID] = { name: DEFAULT_WORKSPACE_NAME, activeBoardId, boards };
    store[STORE_KEY] = v2;
  }
  const id = typeof workspaceId === "string" && workspaceId ? workspaceId : DEFAULT_WORKSPACE_ID;
  let workspace = v2.workspaces[id];
  if (!workspace || typeof workspace !== "object") {
    // sidecar 不知道连接名：非 default 库名先用 id 占位，UI 打开该看板库时会用连接名覆盖
    workspace = { name: id === DEFAULT_WORKSPACE_ID ? DEFAULT_WORKSPACE_NAME : id, activeBoardId: "", boards: [] };
    v2.workspaces[id] = workspace;
  }
  if (id === DEFAULT_WORKSPACE_ID && workspace.name === "默认看板库") workspace.name = DEFAULT_WORKSPACE_NAME; // 存量 default 库改名（UI 打开时同步）
  if (typeof workspace.activeBoardId !== "string") workspace.activeBoardId = "";
  if (!Array.isArray(workspace.boards)) workspace.boards = [];
  if (workspace.boards.length === 0) {
    workspace.boards.push({ id: uid(), name: "我的看板", defaultConnectionId: "", cards: [] });
  }
  for (const board of workspace.boards) {
    if (typeof board.defaultConnectionId !== "string") board.defaultConnectionId = ""; // v1 迁移数据懒补
  }
  return workspace;
}

/** 当前激活看板库 id；缺失时回落 default。 */
function activeWorkspaceIdOf(v2) {
  return v2 && typeof v2.activeWorkspaceId === "string" && v2.activeWorkspaceId ? v2.activeWorkspaceId : DEFAULT_WORKSPACE_ID;
}

function saveBoards(store) {
  writeStore(store);
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}


/**
 * 从只读 SQL 自动推断图表规格（Agent 只需给 sql + title 即可出图）。
 * 不连接数据库：用结果列名与聚合表达式做形状推断，与实际列元数据同口径。
 */
function inferSpecFromSql(sql) {
  const match = /\bselect\s+([\s\S]*?)\s+\bfrom\s/i.exec(sql);
  if (!match) throw new Error("无法从 SQL 解析 SELECT 列：请显式提供 spec");
  const expression = match[1];
  // 按顶层逗号分割（忽略聚合函数括号内的逗号）
  const columns = [];
  let depth = 0;
  let current = "";
  for (const character of expression) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      columns.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  if (current.trim()) columns.push(current.trim());

  const isAggregate = (expressionText) => /^\s*(count|sum|avg|max|min)\s*\(/i.test(expressionText);
  const nameOf = (expressionText) => {
    const alias = /\b(?:as\s+)?[`"']?([A-Za-z_][\w]*)[`"']?\s*$/i.exec(expressionText);
    if (alias && !isAggregate(expressionText)) return alias[1];
    const parts = /\bas\s+[`"']?([^`"'\s]+)[`"']?\s*$/i.exec(expressionText);
    return parts ? parts[1] : expressionText.trim();
  };
  const isDateLike = (name) => /(date|time|month|day|year|日期|时间|月份)/i.test(name);

  const dimensions = [];
  const metrics = [];
  for (const item of columns) {
    if (isAggregate(item)) metrics.push(item.trim()); // MySQL 结果列名就是表达式原文，如 count(1)
    else dimensions.push(nameOf(item));
  }
  if (metrics.length === 0) {
    // 无聚合：第一列当维度，第二列当指标（调用方可显式 spec 覆盖）
    if (dimensions.length < 2) throw new Error("SQL 中没有可识别的指标列：请显式提供 spec");
    return { type: "bar", dimension: [dimensions[0]], metrics: [dimensions[1]], breakdown: null, stack: "none" };
  }
  if (dimensions.length === 0) return { type: "bar", dimension: [], metrics: metrics.slice(0, 4), breakdown: null, stack: "none" };
  if (dimensions.length >= 2) {
    return { type: "bar", dimension: [dimensions[0]], breakdown: dimensions[1], metrics: [metrics[0]], stack: "stacked" };
  }
  return {
    type: isDateLike(dimensions[0]) ? "line" : "bar",
    dimension: [dimensions[0]],
    metrics: metrics.slice(0, 4),
    breakdown: null,
    stack: "none",
  };
}
function normalizeSpec(input) {
  if (!input || typeof input !== "object") throw new Error("spec 必须是对象");
  const type = String(input.type || "bar");
  if (!CHART_TYPES.has(type)) throw new Error(`不支持的图表类型: ${type}`);
  const strings = (value) => (Array.isArray(value) ? value.filter((x) => typeof x === "string" && x.length) : []);
  return {
    type,
    dimension: strings(input.dimension),
    metrics: strings(input.metrics),
    breakdown: typeof input.breakdown === "string" && input.breakdown ? input.breakdown : null,
    stack: ["none", "stacked", "normalized"].includes(input.stack) ? input.stack : "none",
  };
}

function toolResult(text, isError = false) {
  return { content: [{ type: "text", text }], isError };
}

// ---------- 工具清单（manifest 中必须逐项声明 access，否则外部 MCP 不暴露） ----------
const TOOLS = [
  {
    name: "list_boards",
    description: "列出当前激活看板库中的看板和卡片，以及全部看板库清单；用于确认当前看板状态。",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "add_card",
    description:
      "向 DBX 对话图表看板添加一张数据卡片。先通过 dbx_execute_query 查询数据，再按数据形状给出 spec：日期维度→line，文本维度→bar，两个数值列→scatter，占比→pie。卡片缺省跟随看板默认数据源，可用 connectionId 覆盖。",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "目标看板库（连接 id），缺省为当前激活看板库" },
        database: { type: "string", description: "可选：数据库名，留空用连接默认库" },
        boardId: { type: "string", description: "可选：目标看板 ID，默认当前激活看板" },
        connectionId: { type: "string", description: "可选：覆盖卡片数据源连接；缺省跟随看板默认数据源" },
        title: { type: "string", description: "卡片标题" },
        sql: { type: "string", description: "只读 SELECT 语句，卡片刷新时由 DBX 执行" },
        spec: {
          type: "object",
          description: "可选图表规格：type/dimension[]/metrics[]/breakdown/stack。省略时从 SQL 的 SELECT 列与聚合函数自动推断（日期维度→line，其余→bar）。",
          properties: {
            type: { type: "string", enum: ["bar", "line", "area", "pie", "scatter"] },
            dimension: { type: "array", items: { type: "string" } },
            metrics: { type: "array", items: { type: "string" } },
            breakdown: { type: "string" },
            stack: { type: "string", enum: ["none", "stacked", "normalized"] },
          },
          required: ["type", "dimension", "metrics"],
        },
      },
      required: ["title", "sql"],
    },
    annotations: { readOnlyHint: false },
  },
  {
    name: "remove_card",
    description: "从对话图表看板删除一张卡片（按 cardId）。",
    inputSchema: {
      type: "object",
      properties: { cardId: { type: "string", description: "要删除的卡片 ID，可用 list_boards 获取" } },
      required: ["cardId"],
    },
    annotations: { readOnlyHint: false },
  },
];

function callTool(tool, args = {}) {
  const store = readStore();

  if (tool === "list_boards") {
    const workspaceId = activeWorkspaceIdOf(store[STORE_KEY]);
    const workspace = ensureWorkspace(store, workspaceId); // 只读工具：迁移与 ensure 仅改内存，不落盘
    const workspaces = Object.entries(store[STORE_KEY].workspaces).map(([id, ws]) => ({
      id,
      name: (ws && ws.name) || id,
    }));
    return toolResult(
      JSON.stringify(
        {
          workspaceId,
          workspaceName: workspace.name,
          activeBoardId: workspace.activeBoardId,
          boards: workspace.boards,
          workspaces,
        },
        null,
        2
      )
    );
  }

  if (tool === "add_card") {
    const title = String(args.title || "").trim();
    const sql = String(args.sql || "").trim();
    if (!title || !sql) throw new Error("title 和 sql 不能为空");
    if (!/^(select|with)\b/i.test(sql)) throw new Error("sql 必须是只读 SELECT/WITH 查询");
    const spec = args.spec ? normalizeSpec(args.spec) : inferSpecFromSql(sql);
    if (spec.metrics.length === 0) throw new Error("spec.metrics 至少需要一个指标列");
    if (spec.type === "scatter" && spec.metrics.length < 2) throw new Error("散点图需要两个指标列");
    if (spec.type === "pie" && (spec.dimension.length !== 1 || spec.metrics.length !== 1)) {
      throw new Error("饼图需要一个维度列和一个指标列");
    }
    const targetWorkspaceId =
      typeof args.workspaceId === "string" && args.workspaceId
        ? args.workspaceId
        : activeWorkspaceIdOf(store[STORE_KEY]);
    const workspace = ensureWorkspace(store, targetWorkspaceId);
    const requestedBoardId = typeof args.boardId === "string" && args.boardId ? args.boardId : "";
    let board = requestedBoardId ? workspace.boards.find((item) => item.id === requestedBoardId) : null;
    if (!board) {
      if (requestedBoardId) {
        board = { id: requestedBoardId, name: "Agent 看板", cards: [] };
        workspace.boards.push(board);
      } else {
        // 未指定看板：激活看板 → 首板（ensureWorkspace 已保证 boards 非空）
        board = workspace.boards.find((item) => item.id === workspace.activeBoardId) || workspace.boards[0];
      }
    }
    if (!Array.isArray(board.cards)) board.cards = [];
    const card = {
      id: uid(),
      title,
      sql,
      database: typeof args.database === "string" ? args.database : "",
      connectionId: typeof args.connectionId === "string" ? args.connectionId : "", // 空串 = 跟随看板默认数据源
      spec,
      createdBy: "agent",
    };
    board.cards.push(card);
    workspace.activeBoardId = board.id;
    saveBoards(store);
    return toolResult(
      JSON.stringify(
        {
          ok: true,
          workspaceId: targetWorkspaceId,
          workspaceName: workspace.name,
          boardId: board.id,
          boardName: board.name,
          cardId: card.id,
          title: card.title,
          message: "卡片已写入看板「" + board.name + "」；打开对应看板约 2 秒内自动刷新。",
        },
        null,
        2
      )
    );
  }

  if (tool === "remove_card") {
    const cardId = String(args.cardId || "");
    if (!cardId) throw new Error("cardId 不能为空");
    ensureWorkspace(store, activeWorkspaceIdOf(store[STORE_KEY])); // 先触发 v1→v2 迁移，再遍历全部看板库
    let removed = false;
    for (const workspace of Object.values(store[STORE_KEY].workspaces)) {
      if (!workspace || !Array.isArray(workspace.boards)) continue;
      for (const board of workspace.boards) {
        if (!board || !Array.isArray(board.cards)) continue;
        const before = board.cards.length;
        board.cards = board.cards.filter((item) => item.id !== cardId);
        if (board.cards.length !== before) removed = true;
      }
    }
    if (!removed) throw new Error(`未找到卡片: ${cardId}`);
    saveBoards(store);
    return toolResult(JSON.stringify({ ok: true, cardId }, null, 2));
  }

  throw new Error(`未知工具: ${tool}`);
}

// ---------- JSON-RPC 循环 ----------
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    sendError(null, -32700, "invalid JSON");
    return;
  }
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    sendError(message && message.id !== undefined ? message.id : null, -32600, "invalid JSON-RPC request");
    return;
  }
  const { id, method, params } = message;
  try {
    if (method === "plugin/initialize") {
      const plugin = (params && params.plugin) || {};
      if (plugin.id && plugin.id !== PLUGIN_ID) throw new Error(`backend identity mismatch: ${plugin.id}`);
      send(id, {
        protocolVersion: 1,
        capabilities: ["connections"],
        plugin: { id: PLUGIN_ID, version: PLUGIN_VERSION },
      });
      return;
    }
    // 连接提供者生命周期：ChatBoard 连接是本地看板工作区，无网络端点，
    // test/connect/disconnect 均直接成功（幂等，不做真实拨号）。
    if (method === "connection/test") {
      send(id, { success: true, message: "ChatBoard 看板工作区就绪。" });
      return;
    }
    if (method === "connection/connect") {
      const connectionId = params && params.connection && params.connection.id;
      if (!connectionId) throw new Error("缺少 connection.id");
      send(id, { success: true });
      return;
    }
    if (method === "connection/disconnect") {
      const connectionId = params && params.connection && params.connection.id;
      if (!connectionId) throw new Error("缺少 connection.id");
      send(id, { success: true });
      return;
    }
    if (method === "mcp/tools") {
      send(id, { tools: TOOLS });
      return;
    }
    if (method === "mcp/call") {
      const tool = params && params.tool;
      const args = params && params.arguments && typeof params.arguments === "object" ? params.arguments : {};
      send(id, callTool(tool, args));
      return;
    }
    sendError(id, -32601, `method not found: ${method}`);
  } catch (error) {
    sendError(id, -32000, error && error.message ? error.message : String(error));
  }
});
