/* 对话图表看板 —— DBX 纯前端插件
 * 从看板库（ChatBoard 连接）或数据库连接右键打开：把只读 SQL 结果渲染为可保存的 ECharts 图表看板。
 * 权限：host.data:read（queryData 只读查询）+ host.storage（看板持久化）。
 */
(() => {
  "use strict";

  const plugin = window.dbxPlugin;
  const STORE_KEY = "chart-board:v2";
  const DEFAULT_WORKSPACE_ID = "default"; // 与 backend 同值字面量
  const DEFAULT_WORKSPACE_NAME = "本地看板库";
  // 与 DBX 内置 AI 图表协议对齐的护栏数值（防止大结果集拖垮 WebView）
  const MAX_ROWS = 2000;
  const MAX_POINTS = 5000;
  const MAX_CATEGORIES = 300;
  const MAX_SERIES = 8;

  const els = {
    title: document.getElementById("app-title"),
    boardSelect: document.getElementById("board-select"),
    workspaceName: document.getElementById("workspace-name"),
    datasource: document.getElementById("datasource-select"),
    newBoard: document.getElementById("new-board"),
    boardDialog: document.getElementById("board-dialog"),
    boardNameInput: document.getElementById("board-name-input"),
    boardConnSelect: document.getElementById("board-conn-select"),
    boardCreate: document.getElementById("board-create"),
    boardCancel: document.getElementById("board-cancel"),
    deleteBoard: document.getElementById("delete-board"),
    exportBoard: document.getElementById("export-board"),
    banner: document.getElementById("banner"),
    cards: document.getElementById("cards"),
    empty: document.getElementById("empty"),
    emptyTitle: document.getElementById("empty-title"),
    emptyHint: document.getElementById("empty-hint"),
    addCard: document.getElementById("add-card"),
    addDemo: document.getElementById("add-demo"),
    status: document.getElementById("status"),
    dialog: document.getElementById("card-dialog"),
    dlgTitle: document.getElementById("dlg-title"),
    fTitle: document.getElementById("f-title"),
    fSql: document.getElementById("f-sql"),
    tabSql: document.getElementById("tab-sql"),
    tabChat: document.getElementById("tab-chat"),
    modeSql: document.getElementById("mode-sql"),
    modeChat: document.getElementById("mode-chat"),
    fChat: document.getElementById("f-chat"),
    btnGenerateSql: document.getElementById("btn-generate-sql"),
    aiHint: document.getElementById("ai-hint"),
    fDatabase: document.getElementById("f-database"),
    fConnection: document.getElementById("f-connection"),
    btnQuery: document.getElementById("btn-query"),
    specSection: document.getElementById("spec-section"),
    fType: document.getElementById("f-type"),
    fDim: document.getElementById("f-dim"),
    fBreakdown: document.getElementById("f-breakdown"),
    fStack: document.getElementById("f-stack"),
    fMetrics: document.getElementById("f-metrics"),
    previewWrap: document.getElementById("preview-wrap"),
    previewChart: document.getElementById("preview-chart"),
    dlgHint: document.getElementById("dlg-hint"),
    dlgCancel: document.getElementById("dlg-cancel"),
    dlgSave: document.getElementById("dlg-save"),
    resultView: document.getElementById("result-view"),
    rvSql: document.getElementById("rv-sql"),
    rvWorkspace: document.getElementById("rv-workspace"),
    rvBoard: document.getElementById("rv-board"),
    rvTitle: document.getElementById("rv-title"),
    rvPreview: document.getElementById("rv-preview"),
    rvAdd: document.getElementById("rv-add"),
    rvStatus: document.getElementById("rv-status"),
    rvOnboard: document.getElementById("rv-onboard"),
    rvNewBoard: document.getElementById("rv-new-board"),
    rvEmptyBoard: document.getElementById("rv-empty-board"),
    rvAdoptBoard: document.getElementById("rv-adopt-board"),
    renameBoard: document.getElementById("rename-board"),
    boardRenameInput: document.getElementById("board-rename-input"),
    refreshSelect: document.getElementById("refresh-select"),
    refreshCustom: document.getElementById("refresh-custom"),
  };

  // ---------- F1/F2/F5 运行时状态（不落盘） ----------
  const CACHE_TTL = 60 * 1000; // 会话内结果缓存有效时长（F1）
  const REFRESH_PRESETS = [30, 60, 300, 900, 1800]; // 秒；0=关（F2）
  const DEFAULT_CARD_W = 1;
  const DEFAULT_CARD_H = 1;
  const MIN_CARD_W = 1;
  const MIN_CARD_H = 1;
  const MAX_CARD_H = 8;
  const GRID_GAP = 14;
  const CARD_BASE_HEIGHT = 300;
  const MIN_COL_WIDTH = 360;
  const renderedSnapshots = new Map(); // cardId -> 渲染时元数据快照（title/sql/spec/…），diff 用
  const resultCache = new Map(); // cacheKey -> { data, at }
  const cardEls = new Map(); // cardId -> element（F5）
  let uiRefreshCustom = false; // F2：用户正在输入自定义间隔（不落盘，避免选择中被渲染覆盖）
  let scheduledRefreshKey = ""; // F2：当前已调度定时器对应的 (boardId|seconds)，未变化不重建
  let refreshTick = null; // F2 定时刷新调度器

  // ---------- 宿主状态 ----------
  let context = {};
  let connectionId = "";
  let defaultDatabase = "";
  let contextIsPlugin = false; // 上下文连接是 ChatBoard 看板工作区（plugin 连接），不能当查询目标
  let datasourceOptions = [];
  let workspaceId = ""; // 当前看板库：ChatBoard 连接 id 或 default
  let workspaceName = "";
  let v2State = null; // 完整 v2 状态驻留内存（含全部看板库）


  // ---------- 持久化状态 ----------
  let boards = [];
  let activeBoardId = "";
  const chartInstances = new Map(); // cardId -> echarts 实例
  const dialogState = { editingId: null, previewData: null, previewChart: null };

  // ---------- 示例数据（无连接时也能验证渲染管线） ----------
  const DEMO_RESULT = {
    dbType: "demo",
    columns: [{ name: "月份" }, { name: "短信" }, { name: "邮件" }, { name: "电话" }],
    rows: [
      ["2026-06", 120, 64, 28],
      ["2026-07", 138, 71, 31],
      ["2026-08", 126, 88, 27],
      ["2026-09", 151, 92, 36],
      ["2026-10", 163, 103, 41],
      ["2026-11", 149, 97, 38],
    ],
    truncated: false,
    elapsedMs: 0,
  };
  const DEMO_SPEC = { type: "line", dimension: ["月份"], breakdown: null, metrics: ["短信", "邮件", "电话"], stack: "none" };

  // ---------- 工具 ----------
  function uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  /** 数字或可数值字符串 → number；其余 → null（空值不参与聚合） */
  function toNum(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function columnNames(result) {
    return result.columns.map((column) => (typeof column === "string" ? column : column && column.name) || "");
  }

  function cellText(value) {
    return value === null || value === undefined ? "(空)" : String(value);
  }

  function setStatus(message) {
    els.status.textContent = message || "";
  }

  // ---------- 存储（v2 工作区契约：与 sidecar backend 同一份迁移/ensure 逻辑） ----------

  let lastPersistedSnapshot = "";
  /**
   * 读取方迁移：无 v2 时从 v1 构建，v1 原样保留；二者皆无 → 空的 default 看板库。
   * 宿主 plugin.storage.get(KEY) 只返回「该 key 的值」而不是整个 ui-storage map，
   * 因此 v1 必须用单独的 get("chart-board:v1") 读取（与 backend 读整文件不同）。
   */
  function migrateToV2(raw, v1Raw) {
    if (raw && typeof raw === "object" && !Array.isArray(raw) && raw.workspaces && typeof raw.workspaces === "object") {
      return raw;
    }
    const v1 = v1Raw && typeof v1Raw === "object" && Array.isArray(v1Raw.boards) ? v1Raw : null;
    const migratedBoards = v1 ? v1.boards.filter((board) => board && typeof board === "object") : [];
    const migratedActiveId =
      v1 && typeof v1.activeBoardId === "string" && migratedBoards.some((board) => board.id === v1.activeBoardId)
        ? v1.activeBoardId
        : migratedBoards[0]
          ? migratedBoards[0].id
          : "";
    const workspaces = {};
    workspaces[DEFAULT_WORKSPACE_ID] = { name: DEFAULT_WORKSPACE_NAME, activeBoardId: migratedActiveId, boards: migratedBoards };
    return { activeWorkspaceId: DEFAULT_WORKSPACE_ID, workspaces };
  }

  /** ensure 当前看板库：补首板「我的看板」、懒补 defaultConnectionId、校准 activeBoardId；返回该看板库引用 */
  function ensureLocalWorkspace() {
    if (!v2State || typeof v2State !== "object" || !v2State.workspaces || typeof v2State.workspaces !== "object") {
      v2State = migrateToV2(null);
    }
    const id = workspaceId || DEFAULT_WORKSPACE_ID;
    const existing = v2State.workspaces[id];
    const workspace =
      existing && typeof existing === "object"
        ? existing
        : { name: workspaceName || DEFAULT_WORKSPACE_NAME, activeBoardId: "", boards: [] };
    v2State.workspaces[id] = workspace;
    if (workspaceName) workspace.name = workspaceName; // 看板库名归连接所有
    if (!Array.isArray(workspace.boards)) workspace.boards = [];
    if (workspace.boards.length === 0) {
      workspace.boards.push({ id: uid(), name: "我的看板", defaultConnectionId: "", cards: [] });
    }
    for (const board of workspace.boards) {
      if (typeof board.defaultConnectionId !== "string") board.defaultConnectionId = "";
    }
    if (typeof workspace.activeBoardId !== "string" || !workspace.boards.some((board) => board.id === workspace.activeBoardId)) {
      workspace.activeBoardId = workspace.boards[0].id;
    }
    return workspace;
  }

  /** 从 v2State 重读当前看板库到渲染状态（boards/activeBoardId） */
  function syncBoardsFromWorkspace() {
    const workspace = ensureLocalWorkspace();
    boards = workspace.boards;
    activeBoardId = workspace.activeBoardId;
    return workspace;
  }

  async function loadState() {
    if (!plugin.capabilities || !plugin.capabilities.storage) {
      setStatus("当前宿主不提供 host.storage，看板仅在本页会话内保留");
      return;
    }
    try {
      const raw = await plugin.storage.get(STORE_KEY);
      const v1Raw = await plugin.storage.get("chart-board:v1");
      lastPersistedSnapshot = JSON.stringify(raw);
      v2State = migrateToV2(raw, v1Raw);
    } catch (error) {
      setStatus("读取看板失败：" + error.message);
    }
  }

  async function saveState() {
    if (!plugin.capabilities || !plugin.capabilities.storage) return;
    v2State.activeWorkspaceId = workspaceId || DEFAULT_WORKSPACE_ID; // Agent add_card 缺省落点 = 当前打开的看板库
    try {
      await plugin.storage.set(STORE_KEY, v2State);
      lastPersistedSnapshot = JSON.stringify(v2State);
    } catch (error) {
      setStatus("保存看板失败：" + error.message);
    }
  }

  /**
   * 仅状态变化时把渲染结果写入 card.health，供 Agent 通过 list_boards 自检。
   * 时间戳不参与比对，避免定时刷新/轮询反复写爆 host.storage（≤1 MiB）。
   */
  function writeCardHealth(card, state, reason) {
    if (!card) return;
    const next = { state, at: Date.now() };
    if (state === "error" && reason) next.reason = String(reason).slice(0, 200);
    const prev = card.health;
    if (prev && prev.state === next.state && (prev.reason || "") === (next.reason || "")) return;
    card.health = next;
    saveState(); // saveState 内部同步 lastPersistedSnapshot，轮询不会误判为 Agent 变更
  }

  /** 轮询共享状态：Sidecar/MCP 写入卡片后（约 2 秒）自动刷新工作台 */
  function startPolling() {
    if (!plugin.capabilities || !plugin.capabilities.storage) return;
    setInterval(async () => {
      if (els.dialog && els.dialog.open) return; // 编辑中不要覆盖用户正在填写的内容
      try {
        const raw = await plugin.storage.get(STORE_KEY);
        const snapshot = JSON.stringify(raw);
        if (!raw || snapshot === lastPersistedSnapshot) return;
        lastPersistedSnapshot = snapshot;
        v2State = migrateToV2(raw, null); // 轮询仅在 v2 已存在后运行，无需再次迁移
        syncBoardsFromWorkspace();
        renderAll();
        setStatus("已从 Agent/MCP 同步看板变更");
      } catch (error) {
        // 轮询失败保持现有视图，不影响手动操作
      }
    }, 2000);
  }


  // ---------- 看板库上下文（任何携带连接 id 的上下文 = 该连接的看板库；无连接上下文 = 本地兜底库） ----------
  function applyContext(nextContext) {
    context = nextContext || {};
    // 宿主 context 形状（实测）：ChatBoard 连接带 connectionType:"chart-board"、连接名在 connection.name；
    // 真实数据库右键打开带 dbType/connectionId。两种插件上下文都按看板库处理。
    connectionId = context.connectionId || "";
    defaultDatabase = context.database || "";
    contextIsPlugin =
      context.connectionType === "chart-board" || context.dbType === "plugin" || context.dbType === "chart-board";
    workspaceId = connectionId ? connectionId : DEFAULT_WORKSPACE_ID;
    const connName = (context.connection && context.connection.name) || context.name || "";
    workspaceName = connName || (connectionId ? connectionId : DEFAULT_WORKSPACE_NAME);
    els.workspaceName.textContent = workspaceName;
  }

  /** 上下文切换到另一个看板库（或宿主改名）：ensure + 落盘激活状态（Agent add_card 落点跟随当前打开的库） */
  async function syncWorkspaceOnContextChange() {
    if (!v2State) return;
    syncBoardsFromWorkspace();
    await saveState();
  }

  async function refreshDatasourceOptions() {
    if (!plugin.capabilities || !plugin.capabilities.connectionsApi) {
      setStatus("当前宿主不支持连接枚举（host.connections:read），无法选择看板默认数据源");
      return;
    }
    try {
      const connections = await plugin.getConnections();
      datasourceOptions = (connections || []).filter((conn) => (conn.dbType || conn.dialect || "") !== "plugin");
    } catch (error) {
      setStatus("读取连接列表失败：" + error.message);
      return;
    }
    els.datasource.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "选择默认数据源…";
    els.datasource.appendChild(placeholder);
    for (const conn of datasourceOptions) {
      const option = document.createElement("option");
      option.value = conn.id;
      option.textContent = conn.name + (conn.connected === false ? "（未连接）" : "");
      els.datasource.appendChild(option);
    }
    const board = activeBoard();
    els.datasource.value = (board && board.defaultConnectionId) || "";
    els.datasource.classList.remove("hidden");
  }

  /** 卡片有效数据源链：卡片覆盖 → 看板默认 → 真实数据库上下文连接 */
  function effectiveConnectionId(card) {
    const board = activeBoard();
    return (card && card.connectionId) || (board && board.defaultConnectionId) || (!contextIsPlugin ? connectionId : "");
  }
  /** 宿主查询错误 → 可执行指引：host.data:read 只允许在「已打开的连接」上查询，DBX 不会替插件自动打开连接 */
  function describeQueryError(error, connectionId) {
    const message = error && error.message ? String(error.message) : String(error);
    if (!/Connection is not open/i.test(message)) return message;
    const conn = datasourceOptions.find((item) => item.id === connectionId);
    const name = (conn && (conn.name || conn.id)) || connectionId || "该连接";
    return `连接「${name}」未打开：DBX 只允许在已打开的连接上查询，且不会自动替插件打开连接。请先点「取消」关闭本窗口，回到左侧连接树双击打开该连接，再重新「查询并智能生成」。`;
  }
  // ---------- 列分类与智能推断 ----------
  /** 按采样值把列分为数值/日期/文本，用于免配置图表选型 */
  function classify(result) {
    const names = columnNames(result);
    const sample = result.rows.slice(0, 200);
    const isDateLike = (value) =>
      typeof value === "string" && /^\d{4}[-/年]\d{1,2}/.test(value.trim());
    const numeric = [];
    const dates = [];
    const texts = [];
    names.forEach((_, index) => {
      const values = sample
        .map((row) => row[index])
        .filter((value) => value !== null && value !== undefined && String(value).trim() !== "");
      if (values.length === 0) {
        texts.push(index);
        return;
      }
      const numericRatio = values.filter((value) => toNum(value) !== null).length / values.length;
      const dateRatio = values.filter(isDateLike).length / values.length;
      if (numericRatio >= 0.6) numeric.push(index);
      else if (dateRatio >= 0.6) dates.push(index);
      else texts.push(index);
    });
    return { names, numeric, dates, texts, sample };
  }

  function distinctCount(cls, index) {
    return new Set(cls.sample.map((row) => String(row[index] ?? ""))).size;
  }

  /** 数据形状 → 图表规格（决策树与 Metabase 一致：趋势→折线、构成→柱/饼、相关→散点） */
  function inferSpec(result, cls) {
    const { numeric, dates, texts } = cls;
    if (numeric.length === 0) return null;
    if (numeric.length >= 2 && dates.length === 0 && texts.length === 0) {
      return {
        type: "scatter",
        dimension: [],
        breakdown: null,
        metrics: [cls.names[numeric[0]], cls.names[numeric[1]]],
        stack: "none",
      };
    }
    const dimension = dates[0] ?? texts.find((index) => distinctCount(cls, index) <= 50) ?? texts[0];
    if (dimension === undefined) {
      return { type: "bar", dimension: [], breakdown: null, metrics: [cls.names[numeric[0]]], stack: "none" };
    }
    const metrics = numeric.filter((index) => index !== dimension);
    if (dates.includes(dimension)) {
      return {
        type: "line",
        dimension: [cls.names[dimension]],
        breakdown: null,
        metrics: metrics.slice(0, 4).map((index) => cls.names[index]),
        stack: "none",
      };
    }
    const extraText = texts
      .filter((index) => index !== dimension)
      .find((index) => distinctCount(cls, index) <= MAX_SERIES);
    if (
      extraText !== undefined &&
      metrics.length === 1 &&
      distinctCount(cls, dimension) * distinctCount(cls, extraText) <= MAX_POINTS
    ) {
      return {
        type: "bar",
        dimension: [cls.names[dimension]],
        breakdown: cls.names[extraText],
        metrics: [cls.names[metrics[0]]],
        stack: "stacked",
      };
    }
    return {
      type: "bar",
      dimension: [cls.names[dimension]],
      breakdown: null,
      metrics: metrics.slice(0, 4).map((index) => cls.names[index]),
      stack: "none",
    };
  }

  // ---------- 列名解析（绑定用列名而不是序号，结果列变化可检测） ----------
  function resolveSpec(spec, cls) {
    if (!spec || !spec.type) return null;
    const indexOf = (name) => cls.names.indexOf(name);
    const dimension = (spec.dimension || []).map(indexOf);
    const metrics = (spec.metrics || []).map(indexOf);
    const breakdown = spec.breakdown ? indexOf(spec.breakdown) : null;
    if (dimension.some((index) => index < 0) || metrics.some((index) => index < 0)) return null;
    if (breakdown !== null && breakdown < 0) return null;
    if (metrics.length === 0) return null;
    return { type: spec.type, dimension, metrics, breakdown, stack: spec.stack || "none" };
  }

  // ---------- 聚合（SQL 可能未 GROUP BY，按类目客户端求和，防止重复类目渲染异常） ----------
  function aggregate(result, spec) {
    const warnings = [];
    const names = columnNames(result);
    const xIndex = spec.dimension[0];
    const xOrder = [];
    const xSeen = new Set();
    const seriesMap = new Map();
    let overflowed = false;

    const push = (seriesName, x, value) => {
      let bucket = seriesMap.get(seriesName);
      if (!bucket && seriesMap.size >= MAX_SERIES - 1) {
        // 超出系列的归并到「其他」
        seriesName = "其他";
        bucket = seriesMap.get(seriesName);
        overflowed = true;
      }
      if (!bucket) {
        bucket = new Map();
        seriesMap.set(seriesName, bucket);
      }
      bucket.set(x, (bucket.get(x) || 0) + value);
    };

    for (const row of result.rows) {
      const x = xIndex === undefined ? "" : cellText(row[xIndex]);
      if (xIndex !== undefined && !xSeen.has(x)) {
        if (xOrder.length >= MAX_CATEGORIES) {
          warnings.push("类目超过 " + MAX_CATEGORIES + " 个，仅展示前 " + MAX_CATEGORIES + " 个");
          break;
        }
        xSeen.add(x);
        xOrder.push(x);
      }
      if (spec.breakdown !== null) {
        const value = toNum(row[spec.metrics[0]]);
        if (value === null) continue;
        push(cellText(row[spec.breakdown]), x, value);
      } else {
        for (const metricIndex of spec.metrics) {
          const value = toNum(row[metricIndex]);
          if (value === null) continue;
          push(names[metricIndex], x, value);
        }
      }
    }

    if (overflowed) warnings.push("系列数量超过 " + MAX_SERIES + "，多余系列已归并为「其他」");

    // x 轴没有维度时（纯指标）用单类目
    const categories = xOrder.length ? xOrder : [""];
    const series = [];
    for (const [name, bucket] of seriesMap) {
      series.push({ name, data: categories.map((x) => (bucket.has(x) ? bucket.get(x) : 0)) });
    }
    if (spec.stack === "normalized" && series.length > 0) {
      categories.forEach((_, xIdx) => {
        const total = series.reduce((sum, item) => sum + Math.abs(item.data[xIdx] || 0), 0);
        if (total > 0) {
          for (const item of series) {
            item.data[xIdx] = Math.round((Math.abs(item.data[xIdx] || 0) / total) * 10000) / 100;
          }
        }
      });
    }
    return { categories, series, warnings };
  }

  // ---------- ECharts option 构建 ----------
  function themeColors() {
    const dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    return {
      dark,
      text: dark ? "#e6e6e6" : "#1f2328",
      split: dark ? "#2c3038" : "#eef0f2",
    };
  }

  function buildOption(result, spec) {
    const colors = themeColors();
    const base = {
      backgroundColor: "transparent",
      textStyle: { color: colors.text },
      animationDuration: 300,
    };

    if (spec.type === "scatter") {
      if (spec.metrics.length < 2) throw new Error("散点图需要两个指标列（X、Y）");
      const xName = columnNames(result)[spec.metrics[0]];
      const yName = columnNames(result)[spec.metrics[1]];
      const points = [];
      for (const row of result.rows) {
        if (points.length >= MAX_POINTS) break;
        const x = toNum(row[spec.metrics[0]]);
        const y = toNum(row[spec.metrics[1]]);
        if (x === null || y === null) continue;
        points.push([x, y]);
      }
      if (points.length === 0) throw new Error("结果中没有可绘制的数值点");
      return {
        ...base,
        tooltip: { trigger: "item" },
        grid: { left: 10, right: 18, top: 24, bottom: 10, containLabel: true },
        xAxis: {
          type: "value",
          name: xName,
          nameTextStyle: { color: colors.text },
          splitLine: { lineStyle: { color: colors.split } },
          axisLabel: { color: colors.text },
        },
        yAxis: {
          type: "value",
          name: yName,
          nameTextStyle: { color: colors.text },
          splitLine: { lineStyle: { color: colors.split } },
          axisLabel: { color: colors.text },
        },
        series: [{ type: "scatter", symbolSize: 7, data: points }],
      };
    }

    if (spec.type === "pie") {
      if (spec.dimension.length === 0) throw new Error("饼图需要一个维度（类目）列");
      if (spec.metrics.length !== 1) throw new Error("饼图需要且仅需要一个指标");
      const metricName = columnNames(result)[spec.metrics[0]];
      const buckets = new Map();
      for (const row of result.rows) {
        const name = cellText(row[spec.dimension[0]]);
        const value = toNum(row[spec.metrics[0]]);
        if (value === null) continue;
        buckets.set(name, (buckets.get(name) || 0) + value);
      }
      let items = [...buckets].map(([name, value]) => ({ name, value }));
      items = items.filter((item) => item.value >= 0); // 负值无占比语义，直接排除
      if (items.length === 0) throw new Error("结果中没有可绘制的占比数据");
      items.sort((a, b) => b.value - a.value);
      if (items.length > 10) {
        const rest = items.slice(10).reduce((sum, item) => sum + item.value, 0);
        items = items.slice(0, 10).concat({ name: "其他", value: rest });
      }
      return {
        ...base,
        tooltip: { trigger: "item" },
        legend: { top: 0, left: 0, type: "scroll", textStyle: { color: colors.text } },
        series: [{ type: "pie", name: metricName, radius: ["38%", "68%"], data: items, label: { color: colors.text } }],
      };
    }

    // bar / line / area
    const { categories, series, warnings } = aggregate(result, spec);
    if (series.length === 0) throw new Error("结果中没有可绘制的数值");
    const horizontal = spec.type === "bar" && spec.breakdown === null && categories.length > 15;
    const stackType = spec.stack === "stacked" || spec.stack === "normalized" ? "total" : undefined;
    const seriesOptions = series.map((item) => ({
      name: item.name,
      type: spec.type === "area" ? "line" : spec.type,
      stack: stackType,
      smooth: spec.type === "line" || spec.type === "area",
      areaStyle: spec.type === "area" ? { opacity: 0.35 } : undefined,
      emphasis: { focus: "series" },
      data: item.data,
    }));
    const categoryAxis = {
      type: "category",
      data: categories,
      axisLabel: { color: colors.text, hideOverlap: true },
      axisLine: { lineStyle: { color: colors.split } },
    };
    const valueAxis = {
      type: "value",
      splitLine: { lineStyle: { color: colors.split } },
      axisLabel: { color: colors.text },
    };
    return {
      ...base,
      tooltip: { trigger: "axis" },
      legend: series.length > 1 ? { top: 0, left: 0, type: "scroll", textStyle: { color: colors.text } } : undefined,
      grid: { left: 10, right: 18, top: series.length > 1 ? 40 : 20, bottom: 10, containLabel: true },
      xAxis: horizontal ? valueAxis : categoryAxis,
      yAxis: horizontal ? categoryAxis : valueAxis,
      series: seriesOptions,
      _warnings: warnings,
    };
  }

  // ---------- 查询并发闸（宿主 pluginHostBridge 限 4 个在飞 queryData，插件侧信号量排队避免触顶） ----------
  const QUERY_CONCURRENCY = 4;
  let activeQueryCount = 0;
  const queryWaiters = [];
  /** 进入闸门：已有 QUERY_CONCURRENCY 个在飞查询时排队等待；返回释放函数 */
  async function acquireQuerySlot() {
    if (activeQueryCount >= QUERY_CONCURRENCY) {
      await new Promise((resolve) => queryWaiters.push(resolve));
    }
    activeQueryCount += 1;
    return () => {
      activeQueryCount -= 1;
      const next = queryWaiters.shift();
      if (next) next();
    };
  }
  /** 宿主 queryData 的限并发包装：所有插件查询统一走这里，撞上宿主并发上限时排队重试 */
  async function queryDataBounded(request) {
    for (;;) {
      const release = await acquireQuerySlot();
      let released = false;
      try {
        return await plugin.queryData(request);
      } catch (error) {
        if (!/data queries may run at once/i.test(error && error.message ? String(error.message) : String(error))) throw error;
        // 宿主限流：信号量内可能混入外部占用（其他插件/窗口的查询）。先释放本槽位让排队者前进，稍后再试。
        released = true;
        release();
        await new Promise((resolve) => setTimeout(resolve, 50));
      } finally {
        if (!released) release();
      }
    }
  }

  // ---------- 卡片数据获取 ----------
  function cacheKeyForCard(card) {
    return [card.id, effectiveConnectionId(card), card.database || defaultDatabase || ""].join("|");
  }
  /** 按卡片 id 前缀清除结果缓存（键含连接/库，需遍历匹配） */
  function clearCardCache(cardId) {
    for (const key of [...resultCache.keys()]) {
      if (key === String(cardId) || key.startsWith(String(cardId) + "|")) resultCache.delete(key);
    }
  }

  /** 会话内结果缓存：命中且未过期直接返回，force 时强制重查（F1） */
  async function fetchCardData(card, force) {
    if (card.demo) return DEMO_RESULT;
    const key = cacheKeyForCard(card);
    if (!force) {
      const hit = resultCache.get(key);
      if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data;
    }
    const data = await queryCardData(card);
    resultCache.set(key, { data, at: Date.now() });
    return data;
  }

  /** 真正执行卡片的只读查询（带宿主并发闸与错误提示） */
  async function queryCardData(card) {
    if (!plugin.capabilities || !plugin.capabilities.dataApi) throw new Error("当前宿主不支持 host.data:read");
    const cardConnectionId = effectiveConnectionId(card);
    if (!cardConnectionId) throw new Error("卡片缺少数据源：请设置看板默认数据源（顶部下拉）或在卡片中指定");
    try {
      return await queryDataBounded({
        connectionId: cardConnectionId,
        database: card.database || defaultDatabase || undefined,
        sql: card.sql,
        maxRows: MAX_ROWS,
      });
    } catch (error) {
      throw new Error(describeQueryError(error, cardConnectionId));
    }
  }

  function activeBoard() {
    return boards.find((board) => board.id === activeBoardId) || null;
  }

  // ---------- 渲染 ----------
  function disposeChart(cardId) {
    const instance = chartInstances.get(cardId);
    if (instance) {
      instance.dispose();
      chartInstances.delete(cardId);
    }
  }

  /** 渲染单张卡片；force=true 强制重查（手动刷新/定时刷新），否则命中会话缓存（F1） */
  async function renderCard(card, cardEl, force) {
    const chartEl = cardEl.querySelector(".chart");
    const metaEl = cardEl.querySelector(".card-meta");
    // 复用已有 echarts 实例，避免 diff 渲染时 dispose+重建导致闪烁（F1）
    let chart = chartInstances.get(card.id);
    if (!chart) {
      chart = echarts.init(chartEl, null, { renderer: "canvas" });
      chartInstances.set(card.id, chart);
    }
    metaEl.innerHTML = "";
    metaEl.title = "";
    try {
      const data = await fetchCardData(card, force);
      const cls = classify(data);
      const resolved = resolveSpec(card.spec, cls);
      const inferred = resolved || inferSpec(data, cls); // inferSpec 返回列名形式
      const spec = resolved || (inferred ? resolveSpec(inferred, cls) : null);
      if (!spec) throw new Error("结果中没有可绘制的数值列");
      const option = buildOption(data, spec);
      const warnings = option._warnings || [];
      delete option._warnings;
      chart.setOption(option, true); // notMerge：系列/维度变化时完整替换，避免残留旧系列

      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = `已查询 ${data.rows.length} 行` + (data.elapsedMs ? ` · ${data.elapsedMs}ms` : "");
      metaEl.appendChild(badge);
      if (data.truncated) {
        const truncated = document.createElement("span");
        truncated.className = "badge warn";
        truncated.textContent = "已截断";
        metaEl.appendChild(truncated);
      }
      if (warnings.length) {
        const warn = document.createElement("span");
        warn.className = "badge warn";
        warn.textContent = warnings[0];
        metaEl.appendChild(warn);
      }
      // SQL 不在卡片面板展示：悬停元信息行查看完整语句，编辑对话框可改
      metaEl.title = card.demo ? "示例数据（不执行查询）" : card.sql;
      // badge 追加后 meta 行从隐藏变为占位，图表容器变矮；卡片外框高度固定，需主动同步尺寸
      chart.resize();
      writeCardHealth(card, "ok");
    } catch (error) {
      // 查询失败：销毁实例展示文本，下次渲染重新创建
      chartInstances.delete(card.id);
      chart.dispose();
      chartEl.innerHTML = "";
      const messageEl = document.createElement("div");
      messageEl.className = "card-body-msg";
      messageEl.textContent = error.message;
      chartEl.appendChild(messageEl);
      writeCardHealth(card, "error", error.message);
    }
  }

  function cardElement(card) {
    const article = document.createElement("article");
    article.className = "card";
    article.dataset.id = card.id;

    const head = document.createElement("div");
    head.className = "card-head";
    const grab = document.createElement("span");
    grab.className = "card-grab";
    grab.textContent = "⠿";
    grab.title = "按住拖动卡片";
    const title = document.createElement("h2");
    title.textContent = card.title || "未命名卡片";
    title.title = card.title || "";
    const actions = document.createElement("div");
    actions.className = "card-actions";
    const actionList = [
      ["refresh", "↻", "强制刷新"],
      ["export", "⤓", "导出 PNG"],
      ["delete", "✕", "danger"],
    ];
    // 示例卡片无 SQL，不提供编辑（编辑语义只对真实查询卡片成立）
    if (!card.demo) actionList.splice(1, 0, ["edit", "✎", "编辑"]);
    for (const [act, label, tip] of actionList) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.act = act;
      button.textContent = label;
      button.title = tip;
      if (tip === "danger") button.className = "danger";
      actions.appendChild(button);
    }
    head.appendChild(grab);
    head.appendChild(title);
    head.appendChild(actions);

    const chart = document.createElement("div");
    chart.className = "chart";
    const meta = document.createElement("div");
    meta.className = "card-meta";
    const resize = document.createElement("span");
    resize.className = "card-resize";
    resize.title = "拖动调整卡片高度";

    article.appendChild(head);
    article.appendChild(chart);
    article.appendChild(meta);
    article.appendChild(resize);

    // F5：拖拽句柄 + 右下角高度调整
    makeDraggable(article, grab);
    makeResizable(article, resize, card);

    article.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-act]");
      if (!button) return;
      const board = activeBoard();
      if (!board) return;
      const act = button.dataset.act;
      if (act === "refresh") {
        button.disabled = true;
        await renderCard(card, article, true); // 手动刷新强制重查
        button.disabled = false;
      } else if (act === "edit") {
        openDialog(card);
      } else if (act === "export") {
        exportCardPng(card.id);
      } else if (act === "delete") {
        board.cards = board.cards.filter((item) => item.id !== card.id);
        await saveState();
        renderAll(); // renderAll 清理循环负责 dispose 图表、删 cardEls 条目并移除 DOM，勿在此预删，否则 DOM 孤儿残留
      }
    });
    return article;
  }

  /** 看板级 diff 渲染：只新增/删除/重渲染变化的卡片；未变化的卡片保留 DOM 与 echarts 实例（F1） */
  function renderAll() {
    // 看板下拉
    els.boardSelect.innerHTML = "";
    for (const board of boards) {
      const option = document.createElement("option");
      option.value = board.id;
      option.textContent = board.name;
      option.selected = board.id === activeBoardId;
      els.boardSelect.appendChild(option);
    }

    // 数据源横幅（新建卡片将无数据可取时提示）
    const boardDefault = (activeBoard() && activeBoard().defaultConnectionId) || "";
    if (!boardDefault && (contextIsPlugin || !connectionId)) {
      els.banner.classList.remove("hidden");
      els.banner.textContent = contextIsPlugin
        ? "当前看板未设置默认数据源：请在顶部「默认数据源」下拉选择一个数据库连接后再建数据卡片；示例卡片不受影响。"
        : "当前未绑定连接：请从左侧连接树右键 →「打开对话图表看板」后再建数据卡片；示例卡片不受影响。";
    } else {
      els.banner.classList.add("hidden");
    }
    els.datasource.value = boardDefault; // 与看板默认数据源保持同步（轮询替换 boards 后）
    syncRefreshControls();

    const board = activeBoard();
    const cards = board ? board.cards : [];
    const cardIds = new Set(cards.map((card) => card.id));
    // 1) 删除已不在看板中的卡片 DOM 与实例
    for (const [cardId, el] of [...cardEls.entries()]) {
      if (cardIds.has(cardId)) continue;
      const instance = chartInstances.get(cardId);
      if (instance) instance.dispose();
      chartInstances.delete(cardId);
      renderedSnapshots.delete(cardId);
      clearCardCache(cardId);
      cardEls.delete(cardId);
      el.remove();
    }
    // 2) diff：只处理新增/元数据变化的卡片，未变化的保留
    for (const card of cards) {
      const existing = cardEls.get(card.id);
      const snapshot = renderedSnapshots.get(card.id);
      const key = JSON.stringify({ title: card.title, sql: card.sql, spec: card.spec, database: card.database, connectionId: card.connectionId });
      if (existing && snapshot === key) continue; // 元数据未变：不动 DOM、不重查
      if (existing) {
        clearCardCache(card.id); // 元数据变化：旧缓存失效，重查
        const instance = chartInstances.get(card.id);
        if (instance) {
          instance.dispose();
          chartInstances.delete(card.id);
        }
      }
      const el = cardElement(card);
      els.cards.appendChild(el);
      cardEls.set(card.id, el);
      if (existing) existing.remove(); // 元数据变化：旧 DOM 换新
      renderCard(card, el);
      renderedSnapshots.set(card.id, key);
    }
    // 3) 空态
    els.empty.classList.toggle("hidden", cards.length > 0);
    els.cards.classList.toggle("hidden", cards.length === 0);
    if (cards.length === 0) {
      els.emptyTitle.textContent = "这个看板还没有卡片";
      els.emptyHint.textContent =
        "点击下方「+ 添加卡片」写一条只读 SQL，智能推断会自动选择图表类型；也可以先「添加示例卡片」看看效果。";
    }
    updateGridLayout();
    scheduleBoardRefresh();
  }
  // ---------- F3：卡片 PNG 导出 ----------
  function exportCardPng(cardId) {
    const chart = chartInstances.get(cardId);
    if (!chart) {
      setStatus("图表尚未渲染，无法导出");
      return;
    }
    const url = chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "#fff" });
    const a = document.createElement("a");
    a.href = url;
    const card = (activeBoard() && activeBoard().cards.find((item) => item.id === cardId)) || null;
    a.download = (card && card.title ? card.title : "chart") + ".png";
    a.click();
    setStatus("已导出 PNG");
  }

  /** 导出整个看板为一张 PNG：按卡片网格并集包围盒拼接底板/标题/图表/徽章，2x 像素比 */
  async function exportBoardPng() {
    const board = activeBoard();
    if (!board) return;
    const cardEls = [...els.cards.querySelectorAll(".card")];
    if (!cardEls.length) {
      setStatus("看板没有卡片，无法导出");
      return;
    }
    const scale = 2;
    const boardRect = els.cards.getBoundingClientRect();
    const rootStyle = getComputedStyle(document.documentElement);
    const surface = rootStyle.getPropertyValue("--surface").trim();
    const fg = rootStyle.getPropertyValue("--fg").trim();
    const muted = rootStyle.getPropertyValue("--muted").trim();
    const border = rootStyle.getPropertyValue("--border").trim();
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const font = 'Inter, "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif';

    // 预取每张卡片的 2x 图表位图，并量取相对看板的矩形（图表位图独立于 DOM 缩放，保证清晰）
    const parts = [];
    for (const el of cardEls) {
      const r = el.getBoundingClientRect();
      let bitmap = null;
      let chartRect = null;
      const chart = chartInstances.get(el.dataset.id);
      const chartEl = el.querySelector(".chart");
      if (chart && chartEl) {
        bitmap = await loadImage(
          chart.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: "transparent" })
        );
        chartRect = chartEl.getBoundingClientRect();
      }
      parts.push({
        el,
        left: r.left - boardRect.left,
        top: r.top - boardRect.top,
        width: r.width,
        height: r.height,
        chartRect,
        bitmap,
      });
    }
    const minX = Math.min(...parts.map((p) => p.left));
    const minY = Math.min(...parts.map((p) => p.top));
    const maxX = Math.max(...parts.map((p) => p.left + p.width));
    const maxY = Math.max(...parts.map((p) => p.top + p.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((maxX - minX) * scale);
    canvas.height = Math.round((maxY - minY) * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = bodyBg || "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const p of parts) {
      const x = Math.round((p.left - minX) * scale);
      const y = Math.round((p.top - minY) * scale);
      const w = Math.round(p.width * scale);
      const h = Math.round(p.height * scale);
      // 卡片底板与边框
      ctx.fillStyle = surface;
      roundedRect(ctx, x, y, w, h, 12 * scale);
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = scale;
      ctx.stroke();
      // 标题
      const h2 = p.el.querySelector(".card-head h2");
      const title = h2 && h2.textContent ? h2.textContent.trim() : "未命名卡片";
      ctx.fillStyle = fg;
      ctx.font = `650 ${13.5 * scale}px ${font}`;
      ctx.textBaseline = "top";
      ctx.fillText(title, x + 12 * scale, y + 9 * scale);
      // 图表（或查询失败信息）
      if (p.bitmap && p.chartRect) {
        const cx = Math.round((p.chartRect.left - boardRect.left - minX) * scale);
        const cy = Math.round((p.chartRect.top - boardRect.top - minY) * scale);
        const cw = Math.round(p.chartRect.width * scale);
        const ch = Math.round(p.chartRect.height * scale);
        ctx.drawImage(p.bitmap, cx, cy, cw, ch);
      } else {
        const msg = p.el.querySelector(".card-body-msg");
        const text = msg ? msg.textContent : "（无图表）";
        ctx.fillStyle = muted;
        ctx.font = `13px ${font}`;
        ctx.textAlign = "center";
        ctx.fillText(text, x + w / 2, y + h / 2 - 6 * scale);
        ctx.textAlign = "left";
      }
      // 徽章行（行数/耗时/截断警告）
      const badges = p.el.querySelectorAll(".badge");
      if (badges.length) {
        ctx.fillStyle = muted;
        ctx.font = `11px ${font}`;
        ctx.fillText([...badges].map((b) => b.textContent).join(" · "), x + 12 * scale, y + h - 20 * scale);
      }
    }
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = (board.name || "看板") + ".png";
    a.click();
    setStatus(`已导出看板「${board.name}」（${cardEls.length} 张卡片）`);
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  // ---------- F5：网格布局（动态列数与卡片网格位） ----------
  function computeGridCols() {
    const width = els.cards.clientWidth || 800;
    return Math.max(1, Math.floor((width + GRID_GAP) / (MIN_COL_WIDTH + GRID_GAP)));
  }

  function applyCardPosition(card, el) {
    const { x, y, w, h } = card;
    el.style.setProperty("--x", x);
    el.style.setProperty("--y", y);
    el.style.setProperty("--w", w);
    el.style.setProperty("--h", h);
  }

  /** 只给显式坐标的卡片应用网格位；新卡片走 CSS Grid 自动排布，不动旧数据 */
  function updateGridLayout() {
    for (const card of (activeBoard() && activeBoard().cards) || []) {
      const el = cardEls.get(card.id);
      if (!el) continue;
      if (card.x !== undefined && card.y !== undefined && card.w !== undefined && card.h !== undefined) {
        applyCardPosition(card, el);
      } else {
        el.style.removeProperty("--x");
        el.style.removeProperty("--y");
        el.style.removeProperty("--w");
        el.style.removeProperty("--h");
      }
    }
  }

  // ---------- F5：指针拖拽与高度调整（原生实现，零依赖） ----------
  /** 首次交互前补齐卡片网格坐标：无坐标的旧卡/新卡按当前 DOM 位置换算落点 */
  function ensureCardLayout(card, article) {
    if (card.x !== undefined && card.y !== undefined && card.w !== undefined && card.h !== undefined) return;
    const cardsRect = els.cards.getBoundingClientRect();
    const rect = article.getBoundingClientRect();
    const cols = computeGridCols();
    const colWidth = (els.cards.clientWidth - (cols - 1) * GRID_GAP) / cols;
    card.x = Math.max(0, Math.round((rect.left - cardsRect.left) / (colWidth + GRID_GAP)));
    card.y = Math.max(0, Math.round((rect.top - cardsRect.top) / (CARD_BASE_HEIGHT + GRID_GAP)));
    card.w = Math.max(MIN_CARD_W, Math.min(typeof card.w === "number" ? card.w : DEFAULT_CARD_W, cols));
    card.h = Math.max(MIN_CARD_H, Math.min(typeof card.h === "number" ? card.h : DEFAULT_CARD_H, MAX_CARD_H));
  }

  function makeDraggable(article, grab) {
    let startX = 0;
    let startY = 0;
    let originX = 0;
    let originY = 0;
    let dragging = false;

    grab.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const card = activeBoard() && activeBoard().cards.find((item) => item.id === article.dataset.id);
      if (!card) return;
      ensureCardLayout(card, article); // 首次拖拽前初始化网格坐标
      dragging = true;
      startX = event.clientX;
      startY = event.clientY;
      originX = card.x;
      originY = card.y;
      article.classList.add("dragging");
      grab.setPointerCapture(event.pointerId);
    });

    grab.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      const card = activeBoard() && activeBoard().cards.find((item) => item.id === article.dataset.id);
      if (!card) return;
      const cols = computeGridCols();
      const colWidth = (els.cards.clientWidth - (cols - 1) * GRID_GAP) / cols;
      const cellHeight = CARD_BASE_HEIGHT + GRID_GAP;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const nx = Math.max(0, Math.min(cols - card.w, originX + Math.round(dx / (colWidth + GRID_GAP))));
      const ny = Math.max(0, originY + Math.round(dy / cellHeight));
      card.x = nx;
      card.y = ny;
      applyCardPosition(card, article);
    });

    const endDrag = async (event) => {
      if (!dragging) return;
      dragging = false;
      article.classList.remove("dragging");
      try {
        grab.releasePointerCapture(event.pointerId);
      } catch {
        // 指针未捕获时忽略
      }
      const card = activeBoard() && activeBoard().cards.find((item) => item.id === article.dataset.id);
      if (card) await saveState();
    };
    grab.addEventListener("pointerup", endDrag);
    grab.addEventListener("pointercancel", endDrag);
  }

  function makeResizable(article, handle, card) {
    let startY = 0;
    let originH = 0;
    let resizing = false;
    let chartResizeFrame = 0;
    // 高度拖拽期间按帧合并 chart.resize，避免 pointermove 高频重绘
    const resizeChart = () => {
      if (chartResizeFrame) return;
      chartResizeFrame = requestAnimationFrame(() => {
        chartResizeFrame = 0;
        const chart = chartInstances.get(card.id);
        if (chart) chart.resize();
      });
    };
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      // 首次调整前也补齐坐标：resize 落盘需要 x/y 一起持久化
      ensureCardLayout(card, article);
      resizing = true;
      startY = event.clientY;
      originH = card.h;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", (event) => {
      if (!resizing) return;
      const cellHeight = CARD_BASE_HEIGHT + GRID_GAP;
      card.h = Math.max(MIN_CARD_H, Math.min(MAX_CARD_H, originH + Math.round((event.clientY - startY) / cellHeight)));
      applyCardPosition(card, article);
      resizeChart();
    });
    const endResize = async (event) => {
      if (!resizing) return;
      resizing = false;
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // 忽略
      }
      await saveState();
    };
    handle.addEventListener("pointerup", endResize);
    handle.addEventListener("pointercancel", endResize);
  }

  // ---------- F2：定时刷新控件与调度 ----------

  function syncRefreshControls() {
    if (uiRefreshCustom) return; // 用户正在编辑自定义间隔：不覆盖输入框与下拉
    const board = activeBoard();
    if (!board) return;
    const seconds = Number(board.refreshInterval) || 0;
    const hasPreset = seconds === 0 || REFRESH_PRESETS.includes(seconds); // 0（不自动刷新）也是预设档
    els.refreshSelect.value = hasPreset ? String(seconds) : "custom";
    els.refreshCustom.classList.toggle("hidden", hasPreset);
    els.refreshCustom.value = hasPreset ? "" : String(seconds || "");
  }

  function boardRefreshSeconds() {
    const board = activeBoard();
    if (!board) return 0;
    const preset = Number(els.refreshSelect.value) || 0;
    if (preset > 0) return preset;
    if (els.refreshSelect.value === "custom") {
      const custom = Number(els.refreshCustom.value);
      return Number.isFinite(custom) && custom >= 10 ? Math.round(custom) : 0;
    }
    return 0;
  }

  /** 刷新整个活动看板（强制重查全部卡片，跳过 TTL 缓存） */
  async function refreshActiveBoard() {
    const board = activeBoard();
    if (!board) return;
    for (const card of board.cards) {
      const el = cardEls.get(card.id);
      if (el) await renderCard(card, el, true);
    }
  }

  /** 按看板 refreshInterval 重建定时器（幂等；0 关闭）。
   * 轮询每 2s 触发 renderAll → scheduleBoardRefresh，若看板或间隔未变化则跳过，
   * 避免每次 clearInterval+setInterval 导致定时刷新永远到不了点。 */
  function scheduleBoardRefresh() {
    const seconds = boardRefreshSeconds();
    const key = activeBoardId + "|" + seconds;
    if (key === scheduledRefreshKey) return;
    scheduledRefreshKey = key;
    if (refreshTick) {
      clearInterval(refreshTick);
      refreshTick = null;
    }
    if (seconds > 0) {
      refreshTick = setInterval(() => {
        refreshActiveBoard().catch(() => {});
      }, seconds * 1000);
    }
  }


  // ---------- 卡片对话框 ----------
  function fillSelect(select, names, selectedName, allowEmpty) {
    select.innerHTML = "";
    if (allowEmpty) {
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "（无）";
      select.appendChild(empty);
    }
    for (const name of names) {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      if (name === selectedName) option.selected = true;
      select.appendChild(option);
    }
  }

  function readSpecFromForm() {
    const metrics = [...els.fMetrics.querySelectorAll("input[type=checkbox]:checked")].map((input) => input.value);
    return {
      type: els.fType.value,
      dimension: els.fDim.value ? [els.fDim.value] : [],
      breakdown: els.fBreakdown.value || null,
      metrics,
      stack: els.fStack.value,
    };
  }

  function updatePreview() {
    if (!dialogState.previewData) return;
    if (!dialogState.previewChart) {
      dialogState.previewChart = echarts.init(els.previewChart, null, { renderer: "canvas" });
    }
    const result = dialogState.previewData;
    const cls = classify(result);
    const rawSpec = readSpecFromForm();
    const spec = resolveSpec(rawSpec, cls);
    els.dlgHint.textContent = "";
    if (!spec) {
      els.dlgHint.textContent = "请选择至少一个指标列（Y 轴）。";
      dialogState.previewChart.clear();
      return;
    }
    try {
      const option = buildOption(result, spec);
      const warnings = option._warnings || [];
      delete option._warnings;
      dialogState.previewChart.clear();
      dialogState.previewChart.setOption(option);
      if (warnings.length) els.dlgHint.textContent = warnings.join("；");
    } catch (error) {
      dialogState.previewChart.clear();
      els.dlgHint.textContent = error.message;
    }
  }

  function populateSpecSection(result) {
    const cls = classify(result);
    const inferred = inferSpec(result, cls);
    fillSelect(els.fDim, cls.names, inferred && inferred.dimension[0] ? inferred.dimension[0] : "", true);
    const seriesCandidates = cls.names.filter((_, index) => cls.dates.includes(index) || cls.texts.includes(index));
    fillSelect(els.fBreakdown, seriesCandidates, inferred && inferred.breakdown ? inferred.breakdown : "", true);
    els.fMetrics.innerHTML = "";
    if (cls.numeric.length === 0) {
      els.fMetrics.textContent = "结果中没有数值列，无法绘图。";
    }
    for (const index of cls.numeric) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = cls.names[index];
      if (inferred && inferred.metrics.includes(cls.names[index])) input.checked = true;
      label.appendChild(input);
      label.appendChild(document.createTextNode(cls.names[index]));
      els.fMetrics.appendChild(label);
    }
    if (inferred) {
      els.fType.value = inferred.type;
      els.fStack.value = inferred.stack;
    }
    els.specSection.classList.remove("hidden");
    els.previewWrap.classList.add("show");
    updatePreview();
  }

  // ---------- Chat 模式：宿主 AI 生成 SQL ----------
  let aiModel = null; // { configId, model } 默认模型
  let chatMode = "sql"; // "sql" | "chat"
  let aiBusy = false;

  /** 能力探测：宿主需 host.ai + capabilities.aiCompletion + listModels/generateText */
  async function refreshAiAvailability() {
    const caps = plugin.capabilities || {};
    const ai = plugin.ai;
    const available = !!(caps.ai && caps.aiCompletion && ai && typeof ai.listModels === "function" && typeof ai.generateText === "function");
    els.btnGenerateSql.disabled = !available || aiBusy;
    if (!available) {
      aiModel = null;
      els.aiHint.textContent = "当前宿主不支持 AI 生成 SQL：请升级 DBX 或在设置中配置 AI 模型。";
      return false;
    }
    try {
      const models = (await ai.listModels()) || [];
      aiModel = models.find((item) => item && item.isDefault) || models[0] || null;
      if (!aiModel) {
        els.btnGenerateSql.disabled = true;
        els.aiHint.textContent = "宿主未提供可用 AI 模型：请先在 DBX 设置中配置 API 模型。";
        return false;
      }
      els.aiHint.textContent = `模型：${aiModel.name || aiModel.model}（宿主会在发送前弹确认）`;
      return true;
    } catch (error) {
      aiModel = null;
      els.btnGenerateSql.disabled = true;
      els.aiHint.textContent = "读取 AI 模型失败：" + (error && error.message ? error.message : String(error));
      return false;
    }
  }

  function setChatMode(mode) {
    chatMode = mode;
    els.modeSql.classList.toggle("hidden", mode !== "sql");
    els.modeChat.classList.toggle("hidden", mode !== "chat");
    els.tabSql.classList.toggle("active", mode === "sql");
    els.tabChat.classList.toggle("active", mode === "chat");
    els.dlgHint.textContent = "";
  }

  /** 按方言+目标库构造 information_schema 探库 SQL；显式 database 用字面量过滤（单引号转义），否则取连接当前库 */
  function introspectionSql(dbType, database) {
    const t = String(dbType || "").toLowerCase();
    const isPg = t === "pg" || t.startsWith("pg") || t.includes("postgres");
    const isMssql = t.includes("sqlserver") || t.includes("mssql");
    const esc = String(database || "").replace(/'/g, "''");
    let schemaFilter;
    if (isPg) schemaFilter = database ? `table_schema = '${esc}'` : "table_schema = current_schema()";
    else if (isMssql) schemaFilter = database ? `table_catalog = '${esc}'` : "1=1";
    else schemaFilter = database ? `table_schema = '${esc}'` : "table_schema = DATABASE()";
    return {
      tables: `SELECT table_name FROM information_schema.tables WHERE ${schemaFilter} ORDER BY table_name LIMIT 200`,
      columns: `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE ${schemaFilter} ORDER BY table_name, ordinal_position LIMIT 2000`,
    };
  }

  /** 读取目标连接的表结构（表→列:类型），注入提示词避免模型凭空编造表/列名；失败返回 null 不阻断 */
  async function readSchemaContext(connectionId, database, dbType) {
    if (!connectionId || !plugin.capabilities || !plugin.capabilities.dataApi) return null;
    const base = { connectionId, database: database || undefined, maxRows: 2000 };
    let sqls = introspectionSql(dbType, database);
    let tables;
    try {
      tables = (await queryDataBounded({ ...base, sql: sqls.tables })).rows || [];
    } catch (error) {
      // MySQL/Doris 形式失败：回退 PostgreSQL 形式再试一次
      try {
        sqls = introspectionSql("postgresql", database);
        tables = (await queryDataBounded({ ...base, sql: sqls.tables })).rows || [];
      } catch {
        return null;
      }
    }
    let columns = [];
    try {
      columns = (await queryDataBounded({ ...base, sql: sqls.columns })).rows || [];
    } catch {
      columns = [];
    }
    const colKeys = Object.keys(columns[0] || {});
    const tableKey = colKeys.find((k) => /table/i.test(k)) || colKeys[0];
    const columnKey = colKeys.find((k) => /column/i.test(k)) || colKeys[1] || colKeys[0];
    const typeKey = colKeys.find((k) => /type/i.test(k)) || colKeys[colKeys.length - 1];
    const tableKeyForTables = Object.keys(tables[0] || {})[0];
    const byTable = new Map();
    for (const row of columns) {
      const t = String(row[tableKey] || "").trim();
      if (!t) continue;
      if (!byTable.has(t)) byTable.set(t, []);
      byTable.get(t).push(`${row[columnKey] || ""}:${row[typeKey] || ""}`);
    }
    const lines = tables
      .map((r) => String(r[tableKeyForTables] || "").trim())
      .filter(Boolean)
      .map((t) => {
        const cols = (byTable.get(t) || []).slice(0, 40);
        return cols.length ? `- ${t}(${cols.join(", ")})` : `- ${t}`;
      });
    let text = lines.join("\n");
    if (text.length > 8000) text = text.slice(0, 8000) + "\n…（表结构过长已截断，请基于已列出的表/列编写）";
    return text;
  }

  /** 按方言返回生成约束：明确目标库不支持的语法，防止 AI 生成方言不兼容 SQL */
  function dialectConstraints(dialect) {
    const t = String(dialect || "").toLowerCase();
    if (t.includes("doris") || t.includes("starrocks") || t.includes("selectdb")) {
      return [
        "目标方言是 Doris/StarRocks 系列：不支持 WITH RECURSIVE 递归 CTE，禁止任何递归查询。",
        "如需补齐缺失日期，用非递归方式（如 Doris 的 sequence()/explode 数字序列、或基于已有数据的日期范围、或固定 UNION ALL）。日期运算不要写 `CURDATE() - INTERVAL n DAY` 这类表达式算术，改用 DATE_SUB(CURDATE(), INTERVAL n DAY) / DATE_ADD(...) 等 Doris 内置函数；不要用 MySQL 专有且 Doris 不支持的语法。",
      ];
    }
    return [];
  }

  function buildSqlPrompt(description, schemaContext, dialect) {
    const lines = [
      `数据库方言：${dialect}`,
      ...dialectConstraints(dialect),
      "用户想看的数据图表：" + description.trim(),
    ];
    if (schemaContext) {
      lines.push("目标连接的库表结构（格式：表(列:类型, …)，只能引用其中真实存在的表与列，禁止编造）：");
      lines.push(schemaContext);
    } else {
      lines.push("（未能读取目标连接的表结构：请勿编造表名/列名；若无法确定，请说明需要先连接数据源再重试）");
    }
    lines.push("请只输出一条 DBX 可执行的只读 SELECT 或 WITH 查询语句，不要解释、不要 markdown 代码围栏、不要分号以外的多语句。", "输出必须是单条 SQL 文本本身。");
    return lines.join("\n");
  }

  /** 清洗 AI 文本：去 markdown 围栏、截取第一条 SELECT/WITH、校验只读与方言兼容 */
  function extractSql(text, dialect) {
    let cleaned = String(text || "").trim();
    const fence = /```(?:sql)?\s*([\s\S]*?)```/i.exec(cleaned);
    if (fence) cleaned = fence[1].trim();
    const match = /\b(select|with)\b[\s\S]*/i.exec(cleaned);
    if (!match) throw new Error("AI 未返回可识别的 SELECT/WITH 查询。");
    let sql = match[0].trim();
    const semi = sql.indexOf(";");
    if (semi >= 0) sql = sql.slice(0, semi).trim();
    if (!/^(select|with)\b/i.test(sql)) throw new Error("生成的 SQL 不是只读 SELECT/WITH，已拒绝。");
    const t = String(dialect || "").toLowerCase();
    if ((t.includes("doris") || t.includes("starrocks") || t.includes("selectdb")) && /\bwith\s+recursive\b/i.test(sql)) {
      throw new Error("生成的 SQL 使用了 WITH RECURSIVE：Doris/StarRocks 不支持递归 CTE，已拒绝，请重新生成。");
    }
    return sql;
  }

  async function generateSqlFromChat() {
    if (aiBusy) return;
    const description = els.fChat.value.trim();
    if (!description) {
      els.aiHint.textContent = "请先描述你想看的图表。";
      return;
    }
    if (!aiModel || !plugin.ai || typeof plugin.ai.generateText !== "function") {
      await refreshAiAvailability();
      if (!aiModel) return;
    }
    // 先读目标连接真实表结构：成功接地才允许生成，失败给出原因并中止（用户反对凭空臆测）
    const targetConnectionId = els.fConnection.value || effectiveConnectionId(null);
    const targetDatabase = els.fDatabase.value || defaultDatabase || "";
    const targetDbType = datasourceOptions.find((item) => item.id === targetConnectionId)?.dbType || context.dbType;
    const dialect = targetDbType || "通用 SQL";
    if (!targetConnectionId) {
      els.aiHint.textContent = "未能生成：请先选择数据源（或设置看板默认数据源），或改用 SQL 模式手写。";
      return;
    }
    els.aiHint.textContent = "正在读取目标连接表结构…";
    let schemaContext = null;
    try {
      schemaContext = await readSchemaContext(targetConnectionId, targetDatabase, targetDbType);
    } catch {
      schemaContext = null;
    }
    if (!schemaContext) {
      const connName = (datasourceOptions.find((item) => item.id === targetConnectionId) || {}).name || targetConnectionId;
      els.aiHint.textContent = `未能读取「${connName}」连接表结构：请确认该连接已打开且可查询，或改用 SQL 模式手写。`;
      return;
    }
    aiBusy = true;
    els.btnGenerateSql.disabled = true;
    const original = els.btnGenerateSql.textContent;
    els.btnGenerateSql.textContent = "生成中…";
    els.aiHint.textContent = "生成中…（宿主会弹出确认，请在宿主窗口确认）";
    try {
      const text = await plugin.ai.generateText({
        configId: aiModel.configId,
        model: aiModel.model,
        prompt: buildSqlPrompt(description, schemaContext, dialect),
      });
      const sql = extractSql(text, dialect);
      els.fSql.value = sql;
      setChatMode("sql");
      els.dlgHint.textContent = "已生成 SQL，请检查后点「查询并智能生成」。";
      els.aiHint.textContent = "";
    } catch (error) {
      els.aiHint.textContent = "生成失败：" + (error && error.message ? error.message : String(error));
    } finally {
      aiBusy = false;
      els.btnGenerateSql.textContent = original;
      if (aiModel) refreshAiAvailability().catch(() => {});
      else els.btnGenerateSql.disabled = true;
    }
  }

  function openDialog(card) {
    dialogState.editingId = card ? card.id : null;
    dialogState.previewData = null;
    if (dialogState.previewChart) {
      dialogState.previewChart.dispose();
      dialogState.previewChart = null;
    }
    els.dlgTitle.textContent = card ? "编辑卡片" : "添加卡片";
    els.fTitle.value = card ? card.title : "";
    els.fSql.value = card ? card.sql : "";
    els.fDatabase.value = card ? card.database || "" : defaultDatabase || "";
    els.fDatabase.placeholder = defaultDatabase || "默认使用连接当前库";
    els.fConnection.innerHTML = "";
    const followOption = document.createElement("option");
    followOption.value = "";
    followOption.textContent = "（跟随看板默认）";
    els.fConnection.appendChild(followOption);
    for (const conn of datasourceOptions) {
      const option = document.createElement("option");
      option.value = conn.id;
      option.textContent = conn.name + (conn.connected === false ? "（未连接）" : "");
      els.fConnection.appendChild(option);
    }
    els.fConnection.value = card ? card.connectionId || "" : "";
    els.specSection.classList.add("hidden");
    els.previewWrap.classList.remove("show");
    els.dlgHint.textContent = "";
    els.btnQuery.disabled = false;
    els.fChat.value = "";
    setChatMode("sql");
    refreshAiAvailability().catch(() => {}); // 异步探测，不阻塞对话框打开
    els.dialog.showModal();
  }

  async function queryForDialog() {
    const sql = els.fSql.value.trim();
    if (!sql) {
      els.dlgHint.textContent = "请先填写 SQL。";
      return;
    }
    if (plugin.capabilities && plugin.capabilities.dataApi === false) {
      els.dlgHint.textContent = "当前宿主不支持 host.data:read（capabilities.dataApi=false）。";
      return;
    }
    // 对话框「数据源」下拉优先：用户在对话框里选的连接应同时用于本次查询（与保存后卡片取 effectiveConnectionId 落盘一致）
    const queryConnectionId = els.fConnection.value || effectiveConnectionId(null);
    if (!queryConnectionId) {
      els.dlgHint.textContent = "请先设置看板默认数据源，或在卡片中指定数据源。";
      return;
    }
    const queryConn = datasourceOptions.find((item) => item.id === queryConnectionId);
    if (queryConn && queryConn.connected === false) {
      els.dlgHint.textContent = `连接「${queryConn.name || queryConnectionId}」当前未打开：请先点「取消」关闭本窗口，回到左侧连接树双击打开该连接，再重新「查询并智能生成」。`;
      return;
    }
    // 数据库名以用户在对话框里填的为准
    const queryDatabase = els.fDatabase.value.trim() || defaultDatabase || undefined;
    els.btnQuery.disabled = true;
    els.dlgHint.textContent = "查询中…（首次会对该连接弹出授权确认）";
    try {
      const data = await queryDataBounded({
        connectionId: queryConnectionId,
        database: queryDatabase,
        sql,
        maxRows: MAX_ROWS,
      });
      dialogState.previewData = data;
      populateSpecSection(data);
      const previousHint = els.dlgHint.textContent.trim();
      const summary = `返回 ${data.rows.length} 行` + (data.elapsedMs ? `，耗时 ${data.elapsedMs}ms` : "") + (data.truncated ? "（已截断）" : "");
      els.dlgHint.textContent = previousHint ? `${summary}；${previousHint}` : summary;
    } catch (error) {
      els.dlgHint.textContent = describeQueryError(error, queryConnectionId);
    } finally {
      els.btnQuery.disabled = false;
    }
  }

  async function saveDialogCard() {
    const board = activeBoard();
    if (!board) return;
    const sql = els.fSql.value.trim();
    const spec = readSpecFromForm();
    const cls = dialogState.previewData ? classify(dialogState.previewData) : null;
    if (!dialogState.previewData || !cls || !resolveSpec(spec, cls)) {
      els.dlgHint.textContent = "请先「查询并智能生成」，并确认至少选中一个指标列。";
      return;
    }
    if (!sql) {
      els.dlgHint.textContent = "请填写 SQL。";
      return;
    }
    if (spec.type === "pie" && (spec.dimension.length === 0 || spec.metrics.length !== 1)) {
      els.dlgHint.textContent = "饼图需要一个维度列和一个指标。";
      return;
    }
    if (spec.type === "scatter" && spec.metrics.length < 2) {
      els.dlgHint.textContent = "散点图需要两个指标列。";
      return;
    }
    const title = els.fTitle.value.trim() || "未命名卡片";
    const patch = { title, sql, database: els.fDatabase.value.trim(), connectionId: els.fConnection.value, spec };
    if (dialogState.editingId) {
      const card = board.cards.find((item) => item.id === dialogState.editingId);
      if (card) Object.assign(card, patch);
    } else {
      board.cards.push({ id: uid(), ...patch });
    }
    await saveState();
    els.dialog.close();
    renderAll();
  }

  // ---------- 看板操作 ----------
  /** 打开新建看板对话框：从已有数据库数据源中选一个作为看板唯一默认源（可留空） */
  function createBoard() {
    els.boardNameInput.value = "看板 " + (boards.length + 1);
    els.boardConnSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = datasourceOptions.length ? "（暂不选择）" : "（无可用数据源）";
    els.boardConnSelect.appendChild(placeholder);
    for (const conn of datasourceOptions) {
      const option = document.createElement("option");
      option.value = conn.id;
      option.textContent = conn.name + (conn.connected === false ? "（未连接）" : "");
      els.boardConnSelect.appendChild(option);
    }
    // 预填当前看板的默认源（保持旧「沿用当前看板」行为为默认值，用户可改）
    const current = activeBoard();
    els.boardConnSelect.value = (current && current.defaultConnectionId) || "";
    els.boardDialog.showModal();
  }

  /** 确认创建看板：名称 + 所选默认源落盘 */
  async function confirmCreateBoard() {
    const name = els.boardNameInput.value.trim() || "看板 " + (boards.length + 1);
    const board = {
      id: uid(),
      name,
      defaultConnectionId: els.boardConnSelect.value || "",
      cards: [],
    };
    boards.push(board);
    activeBoardId = board.id;
    els.boardDialog.close();
    await saveState();
    renderAll();
  }

  let deletePending = false;
  /** 复位删除按钮：清布防态、移除实心危险色、恢复文案（超时/确认/切换看板共用） */
  function resetDeleteConfirm() {
    deletePending = false;
    els.deleteBoard.classList.remove("confirming");
    els.deleteBoard.textContent = "删除看板";
  }
  async function deleteBoard() {
    const board = activeBoard();
    if (!board) return;
    if (!deletePending) {
      deletePending = true;
      // 计数取布防时刻快照：布防与确认之间若轮询/加卡导致卡片数变化，确认文案不随之漂移
      const cardCount = (board.cards || []).length;
      const hasCards = cardCount > 0;
      els.deleteBoard.textContent = hasCards
        ? "确认删除「" + board.name + "」？将一并删除 " + cardCount + " 张卡片"
        : "确认删除「" + board.name + "」？";
      // 仅非空看板用实心危险色强调（空看板保持轻量 ghost）
      if (hasCards) els.deleteBoard.classList.add("confirming");
      setTimeout(() => resetDeleteConfirm(), 4000);
      return;
    }
    resetDeleteConfirm();
    for (const card of board.cards) disposeChart(card.id);
    boards = boards.filter((item) => item.id !== board.id);
    if (boards.length === 0) boards.push({ id: uid(), name: "我的看板", defaultConnectionId: "", cards: [] });
    activeBoardId = boards[0].id;
    ensureLocalWorkspace().boards = boards; // boards 重赋新数组后 v2State.workspaces[id].boards 仍是旧引用，须同步否则删除不落盘、刷新回退
    await saveState();
    renderAll();
  }

  let renameMode = false;
  function exitRenameMode() {
    renameMode = false;
    els.boardRenameInput.classList.add("hidden");
    els.boardSelect.classList.remove("hidden");
    els.renameBoard.textContent = "重命名";
  }

  function bindEvents() {
    els.boardSelect.addEventListener("change", async () => {
      activeBoardId = els.boardSelect.value;
      resetDeleteConfirm(); // 布防针对旧看板：切看板先撤销，防止二次点击误删新看板
      await saveState();
      renderAll();
    });
    els.datasource.addEventListener("change", async () => {
      const board = activeBoard();
      if (!board) return;
      board.defaultConnectionId = els.datasource.value; // 卡片缺省跟随看板默认数据源
      await saveState();
      renderAll();
    });
    els.refreshSelect.addEventListener("change", async () => {
      const board = activeBoard();
      if (!board) return;
      if (els.refreshSelect.value === "custom") {
        // 进入自定义输入编辑态：不落盘，等待用户在输入框确认
        uiRefreshCustom = true;
        els.refreshCustom.classList.remove("hidden");
        els.refreshCustom.focus();
        return;
      }
      uiRefreshCustom = false;
      board.refreshInterval = Number(els.refreshSelect.value) || 0;
      await saveState();
      renderAll();
    });
    els.refreshCustom.addEventListener("change", async () => {
      const board = activeBoard();
      if (!board) return;
      const value = Number(els.refreshCustom.value);
      uiRefreshCustom = false;
      if (Number.isFinite(value) && value >= 10) {
        board.refreshInterval = Math.round(value);
      } else {
        board.refreshInterval = 0;
        els.refreshCustom.value = "";
      }
      await saveState();
      renderAll();
    });
    els.refreshCustom.addEventListener("blur", () => {
      // 输入框失焦但未确认（如点击别处）：退出编辑态，恢复控件显示
      if (uiRefreshCustom) {
        uiRefreshCustom = false;
        syncRefreshControls();
      }
    });
    els.newBoard.addEventListener("click", createBoard);
    els.boardCreate.addEventListener("click", confirmCreateBoard);
    els.boardCancel.addEventListener("click", () => els.boardDialog.close());
    els.deleteBoard.addEventListener("click", deleteBoard);
    els.exportBoard.addEventListener("click", exportBoardPng);
    els.renameBoard.addEventListener("click", async () => {
      if (!renameMode) {
        const board = activeBoard();
        if (!board) return;
        renameMode = true;
        els.boardSelect.classList.add("hidden");
        els.boardRenameInput.classList.remove("hidden");
        els.boardRenameInput.value = board.name;
        els.renameBoard.textContent = "保存";
        els.boardRenameInput.focus();
        els.boardRenameInput.select();
        return;
      }
      const board = activeBoard();
      const name = els.boardRenameInput.value.trim();
      exitRenameMode();
      if (board && name && name !== board.name) {
        board.name = name;
        await saveState();
      }
      renderAll();
    });
    els.boardRenameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        els.renameBoard.click();
      } else if (event.key === "Escape") {
        exitRenameMode();
        renderAll();
      }
    });
    els.addCard.addEventListener("click", () => openDialog(null));
    els.addDemo.addEventListener("click", async () => {
      const board = activeBoard();
      if (!board) return;
      board.cards.push({
        id: uid(),
        title: "示例：通知发送量趋势",
        sql: "",
        database: "",
        spec: DEMO_SPEC,
        demo: true,
      });
      await saveState();
      renderAll();
    });
    els.tabSql.addEventListener("click", () => setChatMode("sql"));
    els.tabChat.addEventListener("click", () => {
      setChatMode("chat");
      refreshAiAvailability().catch(() => {});
    });
    els.btnGenerateSql.addEventListener("click", generateSqlFromChat);
    els.btnQuery.addEventListener("click", queryForDialog);
    els.dlgCancel.addEventListener("click", () => els.dialog.close());
    els.dlgSave.addEventListener("click", saveDialogCard);
    for (const control of [els.fType, els.fDim, els.fBreakdown, els.fStack]) {
      control.addEventListener("change", updatePreview);
    }
    els.fMetrics.addEventListener("change", updatePreview);
    window.addEventListener("resize", () => {
      for (const chart of chartInstances.values()) chart.resize();
      if (dialogState.previewChart) dialogState.previewChart.resize();
    });
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => {
        for (const chart of chartInstances.values()) chart.resize();
        if (dialogState.previewChart) dialogState.previewChart.resize();
      });
      observer.observe(els.cards);
    }
  }

  // ---------- 启动 ----------
  async function init() {
    try {
      context = (await plugin.ready) || {};
    } catch {
      context = {};
    }
    if (plugin.contributionId === "com.dnl.dbx-chart-board.result-view") {
      await initResultView(); // result-view 贡献入口：不装配看板工作台
      return;
    }
    applyContext(context);
    await loadState();
    syncBoardsFromWorkspace();
    await saveState(); // 迁移结果/激活看板库/首板补齐落盘
    plugin.storage.delete("chart-board:datasource").catch(() => {}); // 0.2.x 旧「记住的数据源」键清理（fire-and-forget）
    bindEvents();
    renderAll();
    await refreshDatasourceOptions();
    startPolling();
    if (typeof plugin.onContext === "function") {
      plugin.onContext((nextContext) => {
        const next = nextContext || {};
        const nextKey = [next.connectionId || "", next.database || "", next.dbType || "", next.name || ""].join("|");
        const currentKey = [context.connectionId || "", context.database || "", context.dbType || "", context.name || ""].join("|");
        if (nextKey === currentKey) return;
        applyContext(next);
        syncWorkspaceOnContextChange();
        refreshDatasourceOptions();
        renderAll();
      });
    }
  }


  // ---------- result-view：查询结果一键添加为看板卡片（严格同源） ----------
  /** 只列「看板默认数据源 = 结果连接」的看板；不 ensure、不创建看板、不动激活状态 */
  function collectMatchingBoards(sourceConnectionId) {
    const matches = [];
    const workspaces = v2State && v2State.workspaces && typeof v2State.workspaces === "object" ? v2State.workspaces : {};
    for (const [wsId, ws] of Object.entries(workspaces)) {
      if (!ws || !Array.isArray(ws.boards)) continue;
      const matched = ws.boards.filter((board) => board && board.defaultConnectionId === sourceConnectionId);
      if (matched.length > 0) matches.push({ wsId, ws, boards: matched });
    }
    return matches;
  }

  async function initResultView() {
    for (const selector of [".topbar", "#banner", "#cards", "#empty", ".footer"]) {
      const el = document.querySelector(selector);
      if (el) el.classList.add("hidden"); // 只保留本工具界面
    }
    els.resultView.classList.remove("hidden");
    const result = context.result || {};
    const sql = result.sql || context.sql || "";
    const sourceConnectionId = result.connectionId || context.connectionId || "";
    const database = result.database || context.database || "";
    els.rvSql.textContent = String(sql).replace(/\s+/g, " ").trim() || "（无 SQL）";
    els.rvSql.title = sql;
    els.rvTitle.value = String(sql || "").replace(/\s+/g, " ").trim().slice(0, 40) || "查询图表";

    let spec = null;
    let previewSpec = null;
    try {
      const cls = classify(result);
      spec = inferSpec(result, cls); // 列名形式，写入卡片
      previewSpec = spec ? resolveSpec(spec, cls) : null; // 索引形式，buildOption 需要
    } catch (error) {
      spec = null;
    }
    if (spec && previewSpec) {
      try {
        const previewChart = echarts.init(els.rvPreview, null, { renderer: "canvas" });
        previewChart.setOption(buildOption(result, previewSpec));
        window.addEventListener("resize", () => previewChart.resize());
      } catch (error) {
        els.rvStatus.textContent = "预览失败：" + error.message;
        els.rvAdd.disabled = true;
        return;
      }
    } else {
      els.rvStatus.textContent = "当前结果没有可绘制的数值列，无法生成图表。";
      els.rvAdd.disabled = true;
      return;
    }

    if (!plugin.capabilities || !plugin.capabilities.storage) {
      els.rvStatus.textContent = "当前宿主不提供 host.storage，无法写入看板。";
      els.rvAdd.disabled = true;
      return;
    }
    try {
      const raw = await plugin.storage.get(STORE_KEY);
      const v1Raw = await plugin.storage.get("chart-board:v1");
      v2State = migrateToV2(raw, v1Raw);
    } catch (error) {
      els.rvStatus.textContent = "读取看板数据失败：" + error.message;
      els.rvAdd.disabled = true;
      return;
    }
    const matches = collectMatchingBoards(sourceConnectionId);

    /** 填充看板库/看板下拉并绑定「添加到看板」；preferredBoardId 让引导动作后自动选中刚建/刚改的看板 */
    function setupResultBoards(available, preferredBoardId) {
      const activeId = typeof v2State.activeWorkspaceId === "string" ? v2State.activeWorkspaceId : "";
      const preferredMatch = preferredBoardId
        ? available.find((match) => match.boards.some((board) => board.id === preferredBoardId))
        : null;
      const selected = preferredMatch || available.find((match) => match.wsId === activeId) || available[0];
      els.rvWorkspace.innerHTML = "";
      for (const match of available) {
        const option = document.createElement("option");
        option.value = match.wsId;
        option.textContent = match.ws.name || match.wsId;
        els.rvWorkspace.appendChild(option);
      }
      els.rvWorkspace.value = selected.wsId;
      const fillBoards = () => {
        const target = available.find((match) => match.wsId === els.rvWorkspace.value) || available[0];
        els.rvBoard.innerHTML = "";
        for (const board of target.boards) {
          const option = document.createElement("option");
          option.value = board.id;
          option.textContent = board.name;
          els.rvBoard.appendChild(option);
        }
        const preferred =
          (preferredBoardId && target.boards.find((board) => board.id === preferredBoardId)) ||
          target.boards.find((board) => board.id === target.ws.activeBoardId) ||
          target.boards[0];
        els.rvBoard.value = preferred ? preferred.id : "";
      };
      fillBoards();
      els.rvWorkspace.onchange = fillBoards;
      els.rvAdd.onclick = async () => {
        const target = available.find((match) => match.wsId === els.rvWorkspace.value) || available[0];
        const board = target.boards.find((item) => item.id === els.rvBoard.value) || target.boards[0];
        if (!board || els.rvAdd.disabled) return;
        els.rvAdd.disabled = true;
        if (!Array.isArray(board.cards)) board.cards = [];
        board.cards.push({
          id: uid(),
          title: els.rvTitle.value.trim() || "查询图表",
          sql,
          database,
          connectionId: sourceConnectionId, // 固定绑定结果连接：与看板默认数据源严格同源
          spec,
          createdBy: "result-view",
        });
        try {
          // 只写 boards；activeWorkspaceId / activeBoardId 归看板工作台所有，此处不动
          await plugin.storage.set(STORE_KEY, v2State);
        } catch (error) {
          board.cards.pop();
          els.rvAdd.disabled = false;
          els.rvStatus.textContent = "保存失败：" + error.message;
          return;
        }
        els.rvStatus.textContent = `已添加到「${target.ws.name || target.wsId} / ${board.name}」，打开对应看板约 2 秒内自动出现。`;
      };
    }

    if (matches.length === 0) {
      // 无匹配：结果视图内闭环修复，不必去工作台手动配数据源
      els.rvOnboard.classList.remove("hidden");
      els.rvAdd.disabled = true;
      els.rvStatus.textContent = "当前查询连接暂无匹配看板，请在下方选择一种方式。";
      const activeWsId =
        typeof v2State.activeWorkspaceId === "string" && v2State.workspaces[v2State.activeWorkspaceId]
          ? v2State.activeWorkspaceId
          : DEFAULT_WORKSPACE_ID;
      const workspace = v2State.workspaces[activeWsId];
      // (b) 只列空看板，避免改已有卡片的缺省连接
      const emptyBoards = (workspace && Array.isArray(workspace.boards) ? workspace.boards : []).filter(
        (board) => board && (!Array.isArray(board.cards) || board.cards.length === 0)
      );
      els.rvEmptyBoard.innerHTML = "";
      for (const board of emptyBoards) {
        const option = document.createElement("option");
        option.value = board.id;
        option.textContent = board.name;
        els.rvEmptyBoard.appendChild(option);
      }
      els.rvAdoptBoard.disabled = emptyBoards.length === 0;

      // 动作完成后：重新收集匹配、隐藏引导、复用同一填充/添加流程并自动选中目标看板
      const finish = async (boardId) => {
        const next = collectMatchingBoards(sourceConnectionId);
        if (next.length === 0) {
          els.rvStatus.textContent = "操作后仍无匹配看板，请重试或检查连接 id。";
          return;
        }
        els.rvOnboard.classList.add("hidden");
        els.rvStatus.textContent = "";
        setupResultBoards(next, boardId);
      };

      els.rvNewBoard.onclick = async () => {
        let ws = v2State.workspaces[activeWsId];
        if (!ws || typeof ws !== "object") {
          ws = { name: DEFAULT_WORKSPACE_NAME, activeBoardId: "", boards: [] };
          v2State.workspaces[activeWsId] = ws;
        }
        if (!Array.isArray(ws.boards)) ws.boards = [];
        const board = { id: uid(), name: "查询看板", defaultConnectionId: sourceConnectionId, cards: [] };
        ws.boards.push(board);
        ws.activeBoardId = board.id;
        try {
          await plugin.storage.set(STORE_KEY, v2State);
        } catch (error) {
          els.rvStatus.textContent = "创建看板失败：" + error.message;
          return;
        }
        await finish(board.id);
      };

      els.rvAdoptBoard.onclick = async () => {
        const boardId = els.rvEmptyBoard.value;
        const ws = v2State.workspaces[activeWsId];
        const board = ws && Array.isArray(ws.boards) ? ws.boards.find((item) => item.id === boardId) : null;
        if (!board) {
          els.rvStatus.textContent = "请先选择一个空看板。";
          return;
        }
        board.defaultConnectionId = sourceConnectionId;
        try {
          await plugin.storage.set(STORE_KEY, v2State);
        } catch (error) {
          els.rvStatus.textContent = "设置默认数据源失败：" + error.message;
          return;
        }
        await finish(board.id);
      };
      return;
    }

    setupResultBoards(matches);
  }
  init().catch((error) => setStatus("初始化失败：" + error.message));
})();
