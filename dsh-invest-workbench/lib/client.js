window.__ModuleLoader__.load({ id: "@yanggs89/dsh-invest-workbench", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
"use strict";
var import_react = require("react");
var React = import_react && import_react.default ? import_react.default : import_react;

/* ═══════════════════════════════════════════════════════════════════════
 * dsh-invest-workbench · 前端面板（侧边栏「投研工作台 2」）
 *
 * 只做 UI：所有数据走 POST /dsh-invest-workbench 的 op 分派。
 * 无 JSX / 无构建；样式统一 wb- 前缀，避免与旧插件的样式串味。
 * ═══════════════════════════════════════════════════════════════════════ */

var name = "@yanggs89/dsh-invest-workbench";
var inject = ["slots", "layout", "connection", "sessions", "conversation", "sidebarRight"];

var RPC_PATH = "/dsh-invest-workbench";
var PANEL_ID = "invest-workbench";
var PANEL_LABEL = "证券投研工作台";
var PANEL_ORDER = 21;
var STYLE_ID = "wb-workbench-styles";
var REPORTS_LIB = "reports";
var UNGROUPED = "__none";

/* ── 极简 h()：React.createElement 的糖 ───────────────────────────────── */

function pushChild(out, value) {
  if (value === null || value === undefined || value === false || value === true) return;
  if (Array.isArray(value)) {
    for (var i = 0; i < value.length; i++) pushChild(out, value[i]);
    return;
  }
  out.push(value);
}

function h(type, props) {
  var children = [];
  for (var i = 2; i < arguments.length; i++) pushChild(children, arguments[i]);
  var next = {};
  if (props) {
    for (var key in props) {
      if (Object.prototype.hasOwnProperty.call(props, key)) next[key] = props[key];
    }
  }
  if (children.length === 1) next.children = children[0];
  else if (children.length > 1) next.children = children;
  return React.createElement(type, next);
}

/* ── 工具函数 ─────────────────────────────────────────────────────────── */

function errorText(error) {
  if (error && typeof error.message === "string" && error.message !== "") return error.message;
  if (typeof error === "string" && error !== "") return error;
  return String(error);
}

async function rpc(op, args) {
  var response;
  try {
    response = await fetch(RPC_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ op: op, args: args || {} })
    });
  } catch (error) {
    throw new Error("RPC 通道不可达（" + RPC_PATH + "）：" + errorText(error));
  }
  if (response.status === 401) throw new Error("RPC 未授权（401）：宿主连接尚未建立，刷新页面后重试");
  if (response.status === 403) throw new Error("RPC 被拒绝（403）：当前连接无权限");
  if (!response.ok) throw new Error("RPC 失败（HTTP " + response.status + "）");
  var payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new Error("RPC 返回的不是 JSON：" + errorText(error));
  }
  if (payload && payload.ok === true) return payload.value;
  var err = payload && payload.error ? payload.error : {};
  var message = typeof err.message === "string" && err.message !== "" ? err.message : "未知错误";
  if (typeof err.code === "string" && err.code !== "") message += "（" + err.code + "）";
  throw new Error(message);
}

function fmtTime(value) {
  if (typeof value !== "string" || value === "") return "—";
  var text = value.replace("T", " ");
  return text.length > 16 ? text.slice(0, 16) : text;
}

function fmtSize(bytes) {
  if (typeof bytes !== "number" || !isFinite(bytes)) return "—";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

function fmtMetricValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!isFinite(value)) return null;
    if (Math.abs(value) >= 1000) return value.toFixed(0);
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 10000) / 10000);
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  if (typeof value === "string") return value.length > 24 ? value.slice(0, 24) + "…" : value;
  if (typeof value === "object") {
    try {
      var text = JSON.stringify(value);
      if (typeof text !== "string") return null;
      return text.length > 24 ? text.slice(0, 24) + "…" : text;
    } catch {
      return null;
    }
  }
  return String(value);
}

function metricPairs(metrics, limit) {
  var out = [];
  if (!metrics || typeof metrics !== "object") return out;
  var keys = Object.keys(metrics);
  for (var i = 0; i < keys.length; i++) {
    if (out.length >= limit) break;
    var shown = fmtMetricValue(metrics[keys[i]]);
    if (shown === null) continue;
    out.push({ key: keys[i], value: shown });
  }
  return out;
}

function compactMetrics(metrics) {
  var pairs = metricPairs(metrics, 3);
  if (pairs.length === 0) return "—";
  var parts = [];
  for (var i = 0; i < pairs.length; i++) parts.push(pairs[i].key + "=" + pairs[i].value);
  return parts.join(" · ");
}

function groupNameOf(groups, groupId) {
  if (typeof groupId !== "string" || groupId === "") return "";
  for (var i = 0; i < groups.length; i++) {
    if (groups[i].group_id === groupId) return groups[i].name;
  }
  return groupId;
}

function itemMatches(item, filter) {
  var current = typeof item.group_id === "string" ? item.group_id : "";
  if (filter === "") return true;
  if (filter === UNGROUPED) return current === "";
  return current === filter;
}

/* ── 样式 ─────────────────────────────────────────────────────────────── */

var CSS = [
  ".wb-root{display:flex;flex-direction:column;height:100%;min-height:320px;min-width:0;font-size:13px;line-height:1.5;color:inherit;}",
  ".wb-root *{box-sizing:border-box;}",
  ".wb-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;opacity:.6;}",
  ".wb-muted{opacity:.62;}",
  ".wb-busy{font-size:11px;opacity:.7;margin-left:8px;white-space:nowrap;}",

  /* 顶部错误条 */
  ".wb-error{display:flex;align-items:flex-start;gap:8px;margin:8px 10px 0;padding:8px 10px;border-radius:8px;background:rgba(214,69,69,.14);border:1px solid rgba(214,69,69,.45);color:#e05a5a;font-size:12px;}",
  ".wb-error-icon{flex:0 0 auto;width:16px;height:16px;line-height:16px;text-align:center;border-radius:50%;background:rgba(214,69,69,.25);font-weight:700;font-size:11px;}",
  ".wb-error-text{flex:1 1 auto;word-break:break-word;user-select:text;}",
  ".wb-error-close{flex:0 0 auto;border:0;background:transparent;color:inherit;cursor:pointer;font-size:14px;line-height:1;padding:0 2px;opacity:.8;}",

  /* 头部 / 库标签栏 */
  ".wb-header{flex:0 0 auto;padding:8px 10px;border-bottom:1px solid rgba(127,127,127,.22);}",
  ".wb-tabsbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}",
  ".wb-tabs{display:flex;gap:4px; flex-wrap:wrap; min-width:0;}",
  ".wb-tab{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;border:1px solid rgba(127,127,127,.28);background:transparent;color:inherit;font-size:12px;cursor:pointer;white-space:nowrap;}",
  ".wb-tab:hover{background:rgba(127,127,127,.10);}",
  ".wb-tab-on{background:rgba(76,141,255,.16);border-color:rgba(76,141,255,.55);color:#4c8dff;}",
  ".wb-tab-count{font-size:10px;opacity:.7;font-variant-numeric:tabular-nums;}",

  /* 按钮 / 表单 */
  ".wb-btn{display:inline-flex;align-items:center;gap:4px;border-radius:7px;border:1px solid rgba(127,127,127,.3);background:transparent;color:inherit;font-size:12px;padding:5px 10px;cursor:pointer;white-space:nowrap;}",
  ".wb-btn:hover{background:rgba(127,127,127,.10);}",
  ".wb-btn:disabled{opacity:.45;cursor:not-allowed;}",
  ".wb-btn-primary{border-color:rgba(76,141,255,.6);background:rgba(76,141,255,.16);color:#4c8dff;}",
  ".wb-btn-primary:hover{background:rgba(76,141,255,.26);}",
  ".wb-btn-ghost{border-color:transparent;opacity:.85;}",
  ".wb-btn-sm{padding:3px 8px;font-size:11px;}",
  ".wb-form{margin-top:8px;padding:10px;border-radius:8px;border:1px solid rgba(127,127,127,.24);background:rgba(127,127,127,.06);display:flex;flex-direction:column;gap:8px;}",
  ".wb-form-title{font-size:12px;font-weight:600;opacity:.85;}",
  ".wb-form-row{display:flex;gap:8px;flex-wrap:wrap;}",
  ".wb-field{display:flex;flex-direction:column;gap:3px;min-width:120px;flex:1 1 150px;}",
  ".wb-label{font-size:11px;opacity:.68;}",
  ".wb-input,.wb-textarea,.wb-select{border-radius:6px;border:1px solid rgba(127,127,127,.32);background:rgba(127,127,127,.08);color:inherit;font-size:12px;padding:5px 7px;font-family:inherit;min-width:0;}",
  ".wb-input:focus,.wb-textarea:focus,.wb-select:focus{outline:none;border-color:rgba(76,141,255,.6);}",
  ".wb-textarea{resize:vertical;min-height:48px;}",
  ".wb-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;opacity:.9;}",
  ".wb-form-actions{display:flex;gap:8px;justify-content:flex-end;}",

  /* 主体 / 列表 */
  ".wb-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;}",
  ".wb-listwrap{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;}",
  ".wb-groupbar{flex:0 0 auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 10px;border-bottom:1px solid rgba(127,127,127,.14);}",
  ".wb-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid rgba(127,127,127,.28);background:transparent;color:inherit;font-size:11px;cursor:pointer;white-space:nowrap;}",
  ".wb-chip:hover{background:rgba(127,127,127,.10);}",
  ".wb-chip-on{background:rgba(76,141,255,.16);border-color:rgba(76,141,255,.55);color:#4c8dff;}",
  ".wb-dot{width:7px;height:7px;border-radius:50%;background:#4c8dff;display:inline-block;flex:0 0 auto;}",
  ".wb-list{flex:1 1 auto;min-height:0;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:10px;}",
  ".wb-cards{display:flex;flex-direction:column;gap:8px;}",
  ".wb-section{display:flex;flex-direction:column;gap:6px;}",
  ".wb-section-title{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;opacity:.9;padding:2px 0;}",
  ".wb-section-count{font-size:10px;font-weight:400;opacity:.6;}",

  /* 卡片 */
  ".wb-card{display:block;width:100%;text-align:left;border-radius:9px;border:1px solid rgba(127,127,127,.24);background:rgba(127,127,127,.05);color:inherit;padding:9px 11px;cursor:pointer;font:inherit;}",
  ".wb-card:hover{background:rgba(76,141,255,.08);border-color:rgba(76,141,255,.45);}",
  ".wb-card-head{display:flex;align-items:center;gap:8px;margin-bottom:4px;}",
  ".wb-card-name{flex:1 1 auto;font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",
  ".wb-card-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:11px;opacity:.72;}",
  ".wb-metrics{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;}",
  ".wb-metric{display:inline-flex;align-items:baseline;gap:4px;padding:1px 7px;border-radius:5px;background:rgba(127,127,127,.12);font-size:10px;max-width:100%;}",
  ".wb-metric-k{opacity:.65;white-space:nowrap;}",
  ".wb-metric-v{font-variant-numeric:tabular-nums;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}",

  /* 状态徽章 */
  ".wb-badge{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;font-size:10px;line-height:1.6;white-space:nowrap;border:1px solid transparent;background:rgba(127,127,127,.16);}",
  ".wb-st-researching{border-color:rgba(76,141,255,.5);color:#4c8dff;background:rgba(76,141,255,.13);}",
  ".wb-st-adopted{border-color:rgba(23,166,115,.5);color:#17a673;background:rgba(23,166,115,.13);}",
  ".wb-st-active{border-color:rgba(23,166,115,.5);color:#17a673;background:rgba(23,166,115,.13);}",
  ".wb-st-watching{border-color:rgba(76,141,255,.5);color:#4c8dff;background:rgba(76,141,255,.13);}",
  ".wb-st-paused{border-color:rgba(217,142,0,.55);color:#d98e00;background:rgba(217,142,0,.14);}",
  ".wb-st-rejected{border-color:rgba(214,69,69,.5);color:#d64545;background:rgba(214,69,69,.12);}",
  ".wb-st-archived{opacity:.65;}",
  ".wb-st-closed{opacity:.65;}",

  /* 详情 */
  ".wb-detail{flex:1 1 auto;min-height:0;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:12px;}",
  ".wb-detail-head{display:flex;flex-direction:column;gap:6px;}",
  ".wb-detail-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
  ".wb-detail-name{font-size:14px;font-weight:700;word-break:break-word;}",
  ".wb-detail-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
  ".wb-block{border:1px solid rgba(127,127,127,.2);border-radius:9px;padding:9px 11px;display:flex;flex-direction:column;gap:7px;}",
  ".wb-block-title{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;opacity:.9;}",
  ".wb-block-count{font-size:10px;font-weight:400;opacity:.6;}",
  ".wb-timeline{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;border-left:1px solid rgba(127,127,127,.26);padding-left:12px;}",
  ".wb-tl-item{position:relative;display:flex;flex-direction:column;gap:2px;}",
  ".wb-tl-dot{position:absolute;left:-16px;top:5px;width:7px;height:7px;border-radius:50%;background:rgba(76,141,255,.9);}",
  ".wb-tl-head{display:flex;align-items:center;gap:8px;}",
  ".wb-tl-v{font-size:12px;font-weight:700;color:#4c8dff;}",
  ".wb-tl-time{font-size:10px;opacity:.6;font-variant-numeric:tabular-nums;}",
  ".wb-tl-note{font-size:11.5px;opacity:.82;word-break:break-word;}",

  /* 表格 */
  ".wb-tablewrap{overflow:auto;border-radius:7px;border:1px solid rgba(127,127,127,.18);}",
  ".wb-table{border-collapse:collapse;width:100%;font-size:11px;}",
  ".wb-table th,.wb-table td{padding:5px 8px;text-align:left;border-bottom:1px solid rgba(127,127,127,.14);vertical-align:top;}",
  ".wb-table th{font-weight:600;opacity:.7;font-size:10px;white-space:nowrap;background:rgba(127,127,127,.06);}",
  ".wb-table tr:last-child td{border-bottom:0;}",
  ".wb-table td.wb-num{font-variant-numeric:tabular-nums;white-space:nowrap;}",

  /* 文件区样式 */
  ".wb-files{display:flex;flex-direction:column;gap:6px;}",
  ".wb-preview{display:flex;flex-direction:column;gap:0;flex:1;min-height:0;margin:8px 0 0;border:1px solid #2c2f36;border-radius:12px;overflow:hidden;background:#0c1412;position:relative}",
  ".wb-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid #2c2f36;position:sticky;top:0;z-index:3;background:#101b18}",
  ".wb-preview-name{font-size:12.5px;color:#9aa0aa}", ".wb-preview-close{position:absolute;top:8px;right:12px;z-index:4;border-radius:999px;padding:2px 10px;background:rgba(16,27,24,.92);border:1px solid #2c2f36;color:#9aa0aa;font-size:12px;cursor:pointer}",
  ".wb-preview-frame{width:100%;flex:1 1 auto;min-height:420px;border:0;background:#fff;display:block}",

  ".wb-file{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;background:rgba(127,127,127,.07);}",
  ".wb-file-name{flex:1 1 auto;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;user-select:text;}",
  ".wb-file-size{flex:0 0 auto;font-size:10px;opacity:.6;font-variant-numeric:tabular-nums;}",
  ".wb-file-actions{flex:0 0 auto;display:flex;gap:4px;}",

  /* 空态 / 提示 */
  ".wb-empty{padding:28px 16px;text-align:center;font-size:12px;opacity:.6;}",
  ".wb-hint{font-size:11px;opacity:.6;}"
].join("\n");

function installStyles() {
  if (typeof document === "undefined") return function () {};
  var existing = document.getElementById(STYLE_ID);
  if (existing !== null) return function () {};
  var el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.append(el);
  return function () {
    el.remove();
  };
}

/* ── 小组件 ───────────────────────────────────────────────────────────── */

function ErrorBanner(props) {
  if (!props.message) return null;
  return h(
    "div",
    { className: "wb-error", role: "alert" },
    h("span", { className: "wb-error-icon" }, "!"),
    h("span", { className: "wb-error-text" }, props.message),
    h("button", { type: "button", className: "wb-error-close", title: "关闭", onClick: props.onClose }, "×")
  );
}

function StatusBadge(props) {
  var status = typeof props.status === "string" && props.status !== "" ? props.status : "unknown";
  return h("span", { className: "wb-badge wb-st-" + status, title: "状态：" + status }, status);
}

function MetricChips(props) {
  var pairs = metricPairs(props.metrics, props.limit || 4);
  if (pairs.length === 0) return null;
  var nodes = [];
  for (var i = 0; i < pairs.length; i++) {
    nodes.push(
      h(
        "span",
        { key: "m" + i, className: "wb-metric" },
        h("span", { className: "wb-metric-k" }, pairs[i].key),
        h("span", { className: "wb-metric-v" }, pairs[i].value)
      )
    );
  }
  return h("div", { className: "wb-metrics" }, nodes);
}

function ItemCard(props) {
  var item = props.item || {};
  var groups = props.groups || [];
  var groupName = groupNameOf(groups, item.group_id);
  var run = item.latest_run && typeof item.latest_run === "object" ? item.latest_run : null;
  var meta = [
    h("span", { key: "v" }, "v" + String(item.current_version == null ? 0 : item.current_version)),
    h("span", { key: "runs" }, "运行 " + String(item.run_count == null ? 0 : item.run_count) + " 次"),
    h("span", { key: "upd" }, "更新 " + fmtTime(item.updated_at))
  ];
  if (groupName !== "") meta.push(h("span", { key: "grp" }, "分组：" + groupName));
  return h(
    "button",
    {
      type: "button",
      className: "wb-card",
      title: item.object_id || "",
      onClick: function () {
        props.onOpen(item.object_id);
      }
    },
    h(
      "div",
      { className: "wb-card-head" },
      h("span", { className: "wb-card-name" }, item.name || item.object_id || "（未命名）"),
      h(StatusBadge, { status: item.status })
    ),
    h("div", { className: "wb-card-meta" }, meta),
    h(MetricChips, { metrics: run ? run.metrics : null, limit: 4 })
  );
}

function NewLibraryForm(props) {
  var idState = React.useState("");
  var nameState = React.useState("");
  var descState = React.useState("");
  var versionedState = React.useState(true);
  var groupableState = React.useState(true);
  var extState = React.useState("md");
  var busy = props.busy === true;

  function submit() {
    if (busy) return;
    if (nameState[0].trim() === "") return;
    props.onSubmit({
      id: idState[0],
      name: nameState[0],
      description: descState[0],
      versioned: versionedState[0],
      groupable: groupableState[0],
      artifact_ext: extState[0]
    });
  }

  return h(
    "div",
    { className: "wb-form" },
    h("div", { className: "wb-form-title" }, "新建库"),
    h(
      "div",
      { className: "wb-form-row" },
      h(
        "label",
        { className: "wb-field" },
        h("span", { className: "wb-label" }, "库 id（小写字母开头，2–33 位）"),
        h("input", {
          className: "wb-input",
          value: idState[0],
          placeholder: "portfolio",
          onChange: function (event) {
            idState[1](event.target.value);
          }
        })
      ),
      h(
        "label",
        { className: "wb-field" },
        h("span", { className: "wb-label" }, "名称"),
        h("input", {
          className: "wb-input",
          value: nameState[0],
          placeholder: "组合库",
          onChange: function (event) {
            nameState[1](event.target.value);
          }
        })
      )
    ),
    h(
      "label",
      { className: "wb-field" },
      h("span", { className: "wb-label" }, "说明"),
      h("textarea", {
        className: "wb-textarea",
        value: descState[0],
        placeholder: "这个库存什么、什么场景用",
        onChange: function (event) {
          descState[1](event.target.value);
        }
      })
    ),
    h(
      "div",
      { className: "wb-form-row" },
      h(
        "label",
        { className: "wb-check" },
        h("input", {
          type: "checkbox",
          checked: versionedState[0],
          onChange: function (event) {
            versionedState[1](event.target.checked);
          }
        }),
        "版本化（save_version 落代码快照）"
      ),
      h(
        "label",
        { className: "wb-check" },
        h("input", {
          type: "checkbox",
          checked: groupableState[0],
          onChange: function (event) {
            groupableState[1](event.target.checked);
          }
        }),
        "启用分组"
      ),
      h(
        "label",
        { className: "wb-check" },
        "文件扩展名 ",
        h("input", {
          className: "wb-input",
          style: { width: "56px" },
          value: extState[0],
          onChange: function (event) {
            extState[1](event.target.value);
          }
        })
      )
    ),
    h(
      "div",
      { className: "wb-form-actions" },
      h("button", { type: "button", className: "wb-btn", onClick: props.onCancel, disabled: busy }, "取消"),
      h(
        "button",
        {
          type: "button",
          className: "wb-btn wb-btn-primary",
          onClick: submit,
          disabled: busy || nameState[0].trim() === ""
        },
        busy ? "创建中…" : "创建"
      )
    )
  );
}

function GroupBar(props) {
  var items = props.items || [];
  var groups = props.groups || [];
  var filter = props.filter;
  var counts = React.useMemo(
    function () {
      var map = {};
      var ungrouped = 0;
      for (var i = 0; i < items.length; i++) {
        var gid = typeof items[i].group_id === "string" ? items[i].group_id : "";
        if (gid === "") ungrouped += 1;
        else map[gid] = (map[gid] || 0) + 1;
      }
      return { map: map, ungrouped: ungrouped };
    },
    [items]
  );

  var chips = [
    h(
      "button",
      {
        key: "all",
        type: "button",
        className: "wb-chip" + (filter === "" ? " wb-chip-on" : ""),
        onClick: function () {
          props.onFilter("");
        }
      },
      "全部 " + items.length
    ),
    h(
      "button",
      {
        key: "none",
        type: "button",
        className: "wb-chip" + (filter === UNGROUPED ? " wb-chip-on" : ""),
        onClick: function () {
          props.onFilter(UNGROUPED);
        }
      },
      "未分组 " + counts.ungrouped
    )
  ];

  for (var i = 0; i < groups.length; i++) {
    var group = groups[i];
    var count = counts.map[group.group_id] || 0;
    chips.push(
      h(
        "button",
        {
          key: group.group_id,
          type: "button",
          className: "wb-chip" + (filter === group.group_id ? " wb-chip-on" : ""),
          onClick: function (gid) {
            return function () {
              props.onFilter(gid);
            };
          }(group.group_id)
        },
        h("span", {
          className: "wb-dot",
          style: { background: group.color && group.color !== "" ? group.color : "#4c8dff" }
        }),
        group.name + " " + count
      )
    );
  }

  chips.push(
    props.groupForm
      ? h(
          "span",
          { key: "form", style: { display: "inline-flex", gap: "4px", alignItems: "center" } },
          h("input", {
            className: "wb-input",
            autoFocus: true,
            placeholder: "新分组名",
            style: { width: "110px" },
            value: props.groupForm.name,
            onChange: function (event) {
              props.onGroupFormChange({ name: event.target.value });
            },
            onKeyDown: function (event) {
              if (event.key === "Enter") props.onGroupSubmit(props.groupForm.name);
              if (event.key === "Escape") props.onGroupFormCancel();
            }
          }),
          h(
            "button",
            {
              type: "button",
              className: "wb-btn wb-btn-primary wb-btn-sm",
              disabled: props.busy || props.groupForm.name.trim() === "",
              onClick: function () {
                props.onGroupSubmit(props.groupForm.name);
              }
            },
            "建"
          ),
          h(
            "button",
            { type: "button", className: "wb-btn wb-btn-sm", onClick: props.onGroupFormCancel, disabled: props.busy },
            "取消"
          )
        )
      : h(
          "button",
          {
            key: "newgroup",
            type: "button",
            className: "wb-btn wb-btn-sm",
            onClick: function () {
              props.onGroupFormChange({ name: "" });
            },
            disabled: props.busy
          },
          "＋ 新建分组"
        )
  );

  return h("div", { className: "wb-groupbar" }, chips);
}

/* ── 列表视图 ─────────────────────────────────────────────────────────── */

function ListView(props) {
  var lib = props.lib;
  var items = props.items || [];
  var groups = props.groups || [];
  var filter = props.filter;
  var grouped = lib.id === REPORTS_LIB;

  var visible = React.useMemo(
    function () {
      var out = [];
      for (var i = 0; i < items.length; i++) {
        if (itemMatches(items[i], filter)) out.push(items[i]);
      }
      return out;
    },
    [items, filter]
  );

  var body = null;

  if (grouped) {
    var sections = [];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (filter !== "" && filter !== group.group_id) continue;
      var groupItems = [];
      for (var j = 0; j < visible.length; j++) {
        if ((visible[j].group_id || "") === group.group_id) groupItems.push(visible[j]);
      }
      if (groupItems.length === 0) continue;
      sections.push(
        h(
          "section",
          { key: group.group_id, className: "wb-section" },
          h(
            "div",
            { className: "wb-section-title" },
            h("span", {
              className: "wb-dot",
              style: { background: group.color && group.color !== "" ? group.color : "#4c8dff" }
            }),
            group.name,
            h("span", { className: "wb-section-count" }, groupItems.length + " 个")
          ),
          h(
            "div",
            { className: "wb-cards" },
            groupItems.map(function (item) {
              return h(ItemCard, {
                key: item.object_id,
                item: item,
                groups: groups,
                onOpen: props.onOpen
              });
            })
          )
        )
      );
    }
    var loose = [];
    for (var k = 0; k < visible.length; k++) {
      if (typeof visible[k].group_id !== "string" || visible[k].group_id === "") loose.push(visible[k]);
    }
    if (loose.length > 0) {
      sections.push(
        h(
          "section",
          { key: UNGROUPED, className: "wb-section" },
          h(
            "div",
            { className: "wb-section-title" },
            h("span", { className: "wb-dot", style: { background: "#8a8f98" } }),
            "未分组",
            h("span", { className: "wb-section-count" }, loose.length + " 个")
          ),
          h(
            "div",
            { className: "wb-cards" },
            loose.map(function (item) {
              return h(ItemCard, {
                key: item.object_id,
                item: item,
                groups: groups,
                onOpen: props.onOpen
              });
            })
          )
        )
      );
    }
    body = sections.length > 0 ? sections : null;
  } else {
    body =
      visible.length > 0
        ? h(
            "div",
            { className: "wb-cards" },
            visible.map(function (item) {
              return h(ItemCard, {
                key: item.object_id,
                item: item,
                groups: groups,
                onOpen: props.onOpen
              });
            })
          )
        : null;
  }

  return h(
    "div",
    { className: "wb-listwrap" },
    lib.groupable
      ? h(GroupBar, {
          items: items,
          groups: groups,
          filter: filter,
          busy: props.busy,
          groupForm: props.groupForm,
          onGroupFormChange: props.onGroupFormChange,
          onGroupFormCancel: props.onGroupFormCancel,
          onGroupSubmit: props.onGroupSubmit,
          onFilter: props.onFilter
        })
      : null,
    h(
      "div",
      { className: "wb-list" },
      visible.length === 0
        ? h(
            "div",
            { className: "wb-empty" },
            items.length === 0
              ? "这个库还没有对象。用会话里的 wb_* 工具写入后点「刷新」。"
              : "当前筛选下没有对象。"
          )
        : body
    )
  );
}

/* ── 详情视图 ─────────────────────────────────────────────────────────── */

function DetailView(props) {
  var detail = props.detail;
  var object = detail && detail.object ? detail.object : {};
  var versions = detail && Array.isArray(detail.versions) ? detail.versions.slice().reverse() : [];
  var runs = detail && Array.isArray(detail.runs) ? detail.runs.slice().reverse() : [];
  var files =
    detail && Array.isArray(detail.files)
      ? detail.files.filter(function (file) {
          return /\.html?$/i.test(String(file && file.name));
        })
      : [];
  var groups = props.groups || [];
  var lib = props.lib || {};
  var busy = props.busy === true;

  var head = h(
    "div",
    { className: "wb-detail-head" },
    h("div", { className: "wb-detail-actions" },
      h("button", { type: "button", className: "wb-btn wb-btn-ghost wb-btn-sm", onClick: props.onBack }, "← 返回列表"),
      h("button", { type: "button", className: "wb-btn wb-btn-ghost wb-btn-sm", onClick: props.onRefresh, disabled: busy }, "刷新"),
      h(
        "button",
        {
          type: "button",
          className: "wb-btn wb-btn-primary wb-btn-sm",
          onClick: props.onRerun,
          disabled: busy || props.detail === null
        },
        "重跑本版本"
      )
    ),
    h(
      "div",
      { className: "wb-detail-title" },
      h("span", { className: "wb-detail-name" }, object.name || props.objectId),
      h(StatusBadge, { status: object.status }),
      h("span", { className: "wb-mono" }, props.objectId)
    ),
    lib.versioned === false
      ? h("div", { className: "wb-hint" }, "该库不版本化，内容以文件为准。")
      : null,
    object.hypothesis
      ? h("div", { className: "wb-tl-note" }, "假设：" + String(object.hypothesis))
      : null,
    object.description ? h("div", { className: "wb-tl-note wb-muted" }, "说明：" + String(object.description)) : null,
    lib.groupable
      ? h(
          "div",
          { className: "wb-detail-actions" },
          h("span", { className: "wb-label" }, "分组"),
          h(
            "select",
            {
              className: "wb-select",
              value: typeof object.group_id === "string" ? object.group_id : "",
              disabled: busy,
              onChange: function (event) {
                props.onAssignGroup(props.objectId, event.target.value);
              }
            },
            h("option", { value: "" }, "未分组"),
            groups.map(function (group) {
              return h("option", { key: group.group_id, value: group.group_id }, group.name);
            })
          )
        )
      : null
  );

  if (detail === null) {
    return h("div", { className: "wb-detail" }, head, h("div", { className: "wb-empty" }, "加载中…"));
  }

  var previewBlock = props.preview
    ? h(
        "div",
        { className: "wb-preview" },
        h(
          "div",
          { className: "wb-preview-head" },
          h("span", { className: "wb-preview-name" }, "预览：" + String(props.preview.name || "")),
          h(
            "span",
            { className: "wb-file-actions" },
            h(
              "button",
              {
                type: "button",
                className: "wb-btn wb-btn-sm",
                disabled: props.busy,
                title: "服务端 Edge 无头打印：A3 横向，保留深色底色",
                onClick: function () {
                  props.onFile(String(props.preview.name || ""), "pdf");
                }
              },
              "存 PDF"
            ),
            h(
              "button",
              { type: "button", className: "wb-btn wb-btn-ghost wb-btn-sm", onClick: props.onClosePreview },
              "关闭预览"
            )
          )
        ),
        h("iframe", {
          className: "wb-preview-frame",
          title: "看板预览",
          srcDoc: String(props.preview.html || ""),
          sandbox: "allow-scripts allow-popups"
        })
      )
    : null;

  var versionBlock = h(
    "div",
    { className: "wb-block" },
    h(
      "div",
      { className: "wb-block-title" },
      "版本时间线",
      h("span", { className: "wb-block-count" }, versions.length + " 个版本")
    ),
    versions.length === 0
      ? h("div", { className: "wb-hint" }, "还没有版本。")
      : h(
          "ol",
          { className: "wb-timeline" },
          versions.map(function (version) {
            return h(
              "li",
              { key: String(version.version), className: "wb-tl-item" },
              h("span", { className: "wb-tl-dot" }),
              h(
                "div",
                { className: "wb-tl-head" },
                h("span", { className: "wb-tl-v" }, "v" + String(version.version)),
                h("span", { className: "wb-tl-time" }, fmtTime(version.created_at)),
                h(
                  "button",
                  {
                    type: "button",
                    className: "wb-btn wb-btn-ghost wb-btn-sm",
                    onClick: (function (v) {
                      return function () {
                        props.onRerunVersion(v);
                      };
                    })(version.version)
                  },
                  "重跑"
                )
              ),
              h("div", { className: "wb-tl-note" }, version.change_note || "（未填写变更说明）"),
              version.params && Object.keys(version.params).length > 0
                ? h(
                    "div",
                    { className: "wb-card-meta" },
                    metricPairs(version.params, 6).map(function (pair, index) {
                      return h("span", { key: "p" + index }, pair.key + "=" + pair.value);
                    })
                  )
                : null
            );
          })
        )
  );

  var runBlock = h(
    "div",
    { className: "wb-block" },
    h(
      "div",
      { className: "wb-block-title" },
      "运行归档",
      h("span", { className: "wb-block-count" }, runs.length + " 次")
    ),
    runs.length === 0
      ? h("div", { className: "wb-hint" }, "还没有运行记录。")
      : h(
          "div",
          { className: "wb-tablewrap" },
          h(
            "table",
            { className: "wb-table" },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                h("th", null, "run_id"),
                h("th", null, "v"),
                h("th", null, "关键指标"),
                h("th", null, "时间")
              )
            ),
            h(
              "tbody",
              null,
              runs.map(function (run) {
                return h(
                  "tr",
                  { key: run.run_id },
                  h("td", { className: "wb-mono" }, String(run.run_id)),
                  h("td", { className: "wb-num" }, run.version == null ? "—" : "v" + String(run.version)),
                  h("td", null, compactMetrics(run.metrics)),
                  h("td", { className: "wb-num" }, fmtTime(run.created_at))
                );
              })
            )
          )
        )
  );

  var fileBlock = h(
    "div",
    { className: "wb-block" },
    h(
      "div",
      { className: "wb-block-title" },
      "文件",
      h("span", { className: "wb-block-count" }, files.length + " 个")
    ),
    files.length === 0
      ? h("div", { className: "wb-hint" }, "还没有看板文件。")
      : h(
          "div",
          { className: "wb-files" },
          files.map(function (file) {
            var isHtml = /\.html?$/i.test(file.name);
            return h(
              "div",
              { key: file.name, className: "wb-file" },
              h("span", { className: "wb-file-name", title: file.name }, file.name),
              h("span", { className: "wb-file-size" }, fmtSize(file.size)),
              h(
                "span",
                { className: "wb-file-actions" },
                isHtml
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "wb-btn wb-btn-primary wb-btn-sm",
                        disabled: busy,
                        onClick: (function (target) {
                          return function () {
                            props.onFile(target.name, "open", target.workspace_path);
                          };
                        })(file)
                      },
                      "打开"
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    className: "wb-btn wb-btn-sm",
                    disabled: busy,
                    onClick: function (fileName) {
                      return function () {
                        props.onFile(fileName, "download");
                      };
                    }(file.name)
                  },
                  "下载"
                ),
                isHtml
                  ? h(
                      "button",
                      {
                        type: "button",
                        className: "wb-btn wb-btn-sm",
                        disabled: busy,
                        title: "服务端 Edge 无头打印：A3 横向，保留深色底色",
                        onClick: function (fileName) {
                          return function () {
                            props.onFile(fileName, "pdf");
                          };
                        }(file.name)
                      },
                      "存 PDF"
                    )
                  : null
              )
            );
          })
        )
  );

  return h("div", { className: "wb-detail" }, head, versionBlock, runBlock, fileBlock);
}

/* ── 面板根组件 ───────────────────────────────────────────────────────── */

function WorkbenchPanel(props) {
  var librariesState = React.useState([]);
  var libIdState = React.useState("");
  var itemsState = React.useState([]);
  var groupsState = React.useState([]);
  var filterState = React.useState("");
  var detailIdState = React.useState("");
  var detailLibState = React.useState("");
  var detailState = React.useState(null);
  var errorState = React.useState("");
  var busyState = React.useState(false);
  var libFormState = React.useState(null);
  var groupFormState = React.useState(null);
  var tickState = React.useState(0);
  var previewState = React.useState(null);

  var libraries = librariesState[0];
  var libId = libIdState[0];
  var items = itemsState[0];
  var groups = groupsState[0];
  var filter = filterState[0];
  var detailId = detailIdState[0];
  var detailLib = detailLibState[0];
  var detail = detailState[0];
  var error = errorState[0];
  var busy = busyState[0];
  var libForm = libFormState[0];
  var groupForm = groupFormState[0];

  var setLibraries = librariesState[1];
  var setLibId = libIdState[1];
  var setItems = itemsState[1];
  var setGroups = groupsState[1];
  var setFilter = filterState[1];
  var setDetailId = detailIdState[1];
  var setDetailLib = detailLibState[1];
  var setDetail = detailState[1];
  var setError = errorState[1];
  var setBusy = busyState[1];
  var setLibForm = libFormState[1];
  var setGroupForm = groupFormState[1];
  var setTick = tickState[1];
  var setPreview = previewState[1];

  var lib = React.useMemo(
    function () {
      for (var i = 0; i < libraries.length; i++) {
        if (libraries[i].id === libId) return libraries[i];
      }
      return null;
    },
    [libraries, libId]
  );

  function deliver(text) {
    var bridge = props && props.bridge;
    if (bridge === void 0 || typeof bridge.send !== "function") {
      setError("会话通道不可用：任务无法自动投递，请手动复制提示词。");
      return;
    }
    Promise.resolve(bridge.send(text))
      .then(function (status) {
        if (status === "copied") setError("投递降级：提示词已复制到剪贴板，请到对话里粘贴发送。");
        else if (status === "none") setError("投递失败：取不到当前会话，也无法写剪贴板。");
        else setError("");
      })
      .catch(function (err) {
        setError(errorText(err));
      });
  }

  function startResearchTask() {
    if (lib === null) return;
    deliver(
      "请用 dsh-invest-workbench 插件做一次「" + lib.name + "」研究，并把成果登记进库：" +
        "先用 wb_item_list 看现有资产（有就迭代、没有才新建）；新建对象用 wb_item_create；" +
        "落版本用 wb_version_save（策略/因子给完整 code，选股给 criteria_json.summary，parent_version 必须等于当前版本）；" +
        "跑完用 wb_run_record 归档（rules/config 原样抄录）；看板与清单用 wb_file_write 写进该对象 files/。" +
        "归档纪律：三库产出只进本库，不要进报告库。完成后告诉我 object_id、版本号与 run_id。"
    );
  }

  function rerunVersion(version) {
    if (detail === null || lib === null) return;
    var object = detail.object === void 0 ? {} : detail.object;
    var name = object.name === void 0 ? detailId : object.name;
    var v = typeof version === "number" && version > 0 ? version : object.current_version;
    deliver(
      "请重跑投研工作台「" + lib.name + "」里的「" + name + "」（object_id=" + detailId + "，基于 v" + String(v) + "）：" +
        "先用 wb_item_get 读该对象快照（必要时 include_code=true 取完整代码），按 v" + String(v) + " 的口径与参数重跑一遍，不要改动版本内容；" +
        "跑完用 wb_run_record 登记新运行（rules/config 原样抄录），文件用 wb_file_write 落该对象 files/。完成后汇报新的 run_id。"
    );
  }

  function bump() {
    setTick(function (n) {
      return n + 1;
    });
  }

  /* 库列表 */
  React.useEffect(
    function () {
      var alive = true;
      setBusy(true);
      rpc("libraries.list", {})
        .then(function (value) {
          if (!alive) return;
          var list = value && Array.isArray(value.libraries) ? value.libraries : [];
          setLibraries(list);
          setLibId(function (current) {
            for (var i = 0; i < list.length; i++) if (list[i].id === current) return current;
            return list.length > 0 ? list[0].id : "";
          });
        })
        .catch(function (err) {
          if (alive) setError(errorText(err));
        })
        .then(function () {
          if (alive) setBusy(false);
        });
      return function () {
        alive = false;
      };
    },
    [tickState[0]]
  );

  /* 切换库：清掉详情与筛选 */
  React.useEffect(
    function () {
      setDetailId("");
      setFilter("");
      setGroupForm(null);
    },
    [libId]
  );

  /* 当前库的对象与分组 */
  React.useEffect(
    function () {
      if (libId === "") {
        setItems([]);
        setGroups([]);
        return;
      }
      var alive = true;
      Promise.all([rpc("items.list", { lib: libId }), rpc("groups.list", { lib: libId })])
        .then(function (results) {
          if (!alive) return;
          var itemsValue = results[0];
          var groupsValue = results[1];
          setItems(itemsValue && Array.isArray(itemsValue.items) ? itemsValue.items : []);
          setGroups(groupsValue && Array.isArray(groupsValue.groups) ? groupsValue.groups : []);
        })
        .catch(function (err) {
          if (alive) setError(errorText(err));
        });
      return function () {
        alive = false;
      };
    },
    [libId, tickState[0]]
  );

  /* 详情 */
  React.useEffect(
    function () {
      if (libId === "" || detailId === "") {
        setDetail(null);
        return;
      }
      if (detailLib !== libId) {
        // 切换库后残留的详情 id：先清掉，避免拿旧 id 去新库取数报错
        setDetail(null);
        setDetailId("");
        return;
      }
      var alive = true;
      rpc("item.get", { lib: libId, object: detailId })
        .then(function (value) {
          if (alive) setDetail(value || null);
        })
        .catch(function (err) {
          if (alive) {
            setDetail(null);
            setError(errorText(err));
          }
        });
      return function () {
        alive = false;
      };
    },
    [libId, detailId, detailLib, tickState[0]]
  );

  /* 动作 */
  function submitLibrary(form) {
    if (busy) return;
    setBusy(true);
    setError("");
    rpc("library.create", {
      id: form.id.trim(),
      name: form.name.trim(),
      description: form.description,
      versioned: form.versioned,
      groupable: form.groupable,
      artifact_ext: form.artifact_ext
    })
      .then(function (value) {
        var created = value && value.library ? value.library : null;
        setLibForm(null);
        if (created && created.id) setLibId(created.id);
        bump();
      })
      .catch(function (err) {
        setError(errorText(err));
      })
      .then(function () {
        setBusy(false);
      });
  }

  function submitGroup(groupName) {
    var trimmed = typeof groupName === "string" ? groupName.trim() : "";
    if (libId === "" || trimmed === "" || busy) return;
    setBusy(true);
    setError("");
    rpc("group.create", { lib: libId, name: trimmed })
      .then(function () {
        setGroupForm(null);
        bump();
      })
      .catch(function (err) {
        setError(errorText(err));
      })
      .then(function () {
        setBusy(false);
      });
  }

  function assignGroup(objectId, groupId) {
    if (libId === "" || busy) return;
    setBusy(true);
    setError("");
    rpc("group.assign", { lib: libId, object: objectId, group_id: groupId })
      .then(function () {
        bump();
      })
      .catch(function (err) {
        setError(errorText(err));
      })
      .then(function () {
        setBusy(false);
      });
  }

  // 看板自身 max-width:980px 居中，在面板里两侧留白大；注入覆盖样式放宽容器。
  // 注意：只做字符串处理，不引入任何 React 内联 style。
  function widenBoardHtml(html) {
    var text = String(html || "");
    if (text.indexOf("wb-wide-override") !== -1) return text;
    var style =
      '<style id="wb-wide-override">' +
      ".wrap,.container,.page,main{max-width:min(1500px,96vw)!important;" +
      "margin-left:auto!important;margin-right:auto!important}" +
      "body{font-size:15.5px}" +
      "</style>";
    var at = text.toLowerCase().lastIndexOf("</body>");
    if (at !== -1) return text.slice(0, at) + style + text.slice(at);
    return text + style;
  }

  function handleFile(fileName, mode, workspacePath) {
    if (libId === "" || detailId === "" || busy) return;
    // 存 PDF：交给后端 file.pdf（Edge 无头打印），拿 base64 回前端落盘
    if (mode === "pdf") {
      if (!/\.html?$/i.test(fileName)) {
        setError("只有 HTML 看板可以导出 PDF");
        return;
      }
      setBusy(true);
      setError("");
      rpc("file.pdf", { lib: libId, object: detailId, name: fileName })
        .then(function (value) {
          var base64 = value && typeof value.base64 === "string" ? value.base64 : "";
          if (base64 === "") throw new Error("导出结果为空");
          var outName =
            value && typeof value.name === "string" && value.name !== ""
              ? value.name
              : fileName.replace(/\.html?$/i, "") + ".pdf";
          var binary = window.atob(base64);
          var bytes = new Uint8Array(binary.length);
          for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
          var blob = new Blob([bytes], { type: "application/pdf" });
          var url = URL.createObjectURL(blob);
          var anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = outName;
          anchor.rel = "noopener";
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          window.setTimeout(function () {
            URL.revokeObjectURL(url);
          }, 60000);
        })
        .catch(function (err) {
          setError(errorText(err));
        })
        .then(function () {
          setBusy(false);
        });
      return;
    }
    // 看板：在面板内嵌 iframe 里渲染（不依赖宿主侧栏、不弹窗、不下载）
    if (mode === "open" && /\.html?$/i.test(fileName)) {
      setBusy(true);
      setError("");
      rpc("file.read", { lib: libId, object: detailId, name: fileName })
        .then(function (value) {
          var content = value && typeof value.content === "string" ? value.content : "";
          setPreview({ name: fileName, html: widenBoardHtml(content), objectId: detailId, lib: libId });
        })
        .catch(function (err) {
          setError(errorText(err));
        })
        .then(function () {
          setBusy(false);
        });
      return;
    }
    setBusy(true);
    setError("");
    rpc("file.read", { lib: libId, object: detailId, name: fileName })
      .then(function (value) {
        var content = value && typeof value.content === "string" ? value.content : "";
        var isHtml = /\.html?$/i.test(fileName);
        var type = isHtml ? "text/html;charset=utf-8" : "text/plain;charset=utf-8";
        var blob = new Blob([content], { type: type });
        var url = URL.createObjectURL(blob);
        if (mode === "open") {
          var win = window.open(url, "_blank");
          if (!win) {
            URL.revokeObjectURL(url);
            throw new Error("浏览器拦截了新窗口，请改用「下载」");
          }
        } else {
          var anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = fileName;
          anchor.rel = "noopener";
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        }
        window.setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 60000);
      })
      .catch(function (err) {
        setError(errorText(err));
      })
      .then(function () {
        setBusy(false);
      });
  }

  /* 渲染 */
  var tabs = libraries.map(function (entry) {
    return h(
      "button",
      {
        key: entry.id,
        type: "button",
        className: "wb-tab" + (entry.id === libId ? " wb-tab-on" : ""),
        title: entry.description || entry.id,
        onClick: function () {
          setLibId(entry.id);
        }
      },
      h("span", { className: "wb-tab-name" }, entry.name),
      h("span", { className: "wb-tab-count" }, String(entry.object_count == null ? 0 : entry.object_count))
    );
  });

  var header = h(
    "div",
    { className: "wb-header" },
    h(
      "div",
      { className: "wb-tabsbar" },
      h("div", { className: "wb-tabs" }, tabs),
      h(
        "button",
        {
          type: "button",
          className: "wb-btn wb-btn-primary wb-btn-sm",
          disabled: busy || lib === null,
          onClick: startResearchTask
        },
        "＋ 新建研究任务"
      ),
      h(
        "button",
        {
          type: "button",
          className: "wb-btn wb-btn-ghost wb-btn-sm",
          disabled: busy,
          onClick: function () {
            setLibForm(libForm === null ? {} : null);
          }
        },
        "＋ 新建库"
      ),
      busy ? h("span", { className: "wb-busy" }, "处理中…") : null
    ),
    libForm !== null
      ? h(NewLibraryForm, {
          busy: busy,
          onCancel: function () {
            setLibForm(null);
          },
          onSubmit: submitLibrary
        })
      : null
  );

  var body;
  if (detailId !== "") {
    body = h(DetailView, {
      lib: lib || {},
      detail: detail,
      objectId: detailId,
      groups: groups,
      busy: busy,
      onBack: function () {
        setDetailId("");
      },
      onRefresh: bump,
      preview: previewState[0],
      onClosePreview: function () {
        setPreview(null);
      },
      onRerun: function () {
        rerunVersion(detail === null || detail.object === void 0 ? 0 : detail.object.current_version);
      },
      onRerunVersion: rerunVersion,
      onAssignGroup: assignGroup,
      onFile: handleFile
    });
  } else if (lib !== null) {
    body = h(ListView, {
      lib: lib,
      items: items,
      groups: groups,
      filter: filter,
      busy: busy,
      groupForm: groupForm,
      onFilter: setFilter,
      onOpen: function (objectId) {
        setDetailLib(libId);
        setDetailId(objectId);
      },
      onGroupFormChange: setGroupForm,
      onGroupFormCancel: function () {
        setGroupForm(null);
      },
      onGroupSubmit: submitGroup
    });
  } else {
    body = h(
      "div",
      { className: "wb-empty" },
      libraries.length === 0 ? "还没有库。点右上角「＋ 新建库」开始。" : "选择一个库。"
    );
  }

  return h(
    "div",
    { className: "wb-root" },
    h(ErrorBanner, {
      message: error,
      onClose: function () {
        setError("");
      }
    }),
    header,
    previewState[0]
      ? h(
          "div",
          { className: "wb-preview" },
          h(
            "div",
            { className: "wb-preview-head" },
            h("span", { className: "wb-preview-name" }, "预览：" + String(previewState[0].name || "")),
            h(
              "span",
              { className: "wb-file-actions" },
              h(
                "button",
                {
                  type: "button",
                  className: "wb-btn wb-btn-sm",
                  disabled: busy,
                  title: "服务端 Edge 无头打印：A3 横向，保留深色底色",
                  onClick: function () {
                    handleFile(String(previewState[0].name || ""), "pdf");
                  }
                },
                "存 PDF"
              ),
              h(
                "button",
                { type: "button", className: "wb-btn wb-btn-ghost wb-btn-sm", onClick: function () { setPreview(null); } },
                "关闭预览"
              )
            )
          ),
          h("iframe", {
            className: "wb-preview-frame",
            title: "看板预览",
            srcDoc: String(previewState[0].html || ""),
            sandbox: "allow-scripts allow-popups"
          }),
          h(
            "button",
            {
              type: "button",
              className: "wb-preview-close",
              title: "关闭预览",
              onClick: function () {
                setPreview(null);
              }
            },
            "✕ 关闭"
          )
        )
      : h("div", { className: "wb-body" }, body)
  );
}

/* ── 右侧 Sidebar 预览：dsh-resource://file/session/<sid>/<相对路径> ── */
var HOST = { ctx: null };

function hostSessionId() {
  try {
    var sessions = HOST.ctx && HOST.ctx.sessions;
    if (sessions && sessions.list && typeof sessions.list.getSnapshot === "function") {
      return sessions.list.getSnapshot().current;
    }
  } catch (e) {}
  return undefined;
}

function sessionFileAddress(sessionId, relPath) {
  var encodedPath = String(relPath)
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "")
    .split("/")
    .map(function (seg) {
      return encodeURIComponent(seg).replace(/%3A/gi, ":");
    })
    .join("/");
  return "dsh-resource://file/session/" + encodeURIComponent(sessionId) + "/" + encodedPath;
}

/** 在右侧 Sidebar 打开会话工作区里的文件；返回是否成功。 */
function openInSidebar(relPath) {
  var ctx = HOST.ctx;
  if (!ctx || !ctx.sidebarRight || typeof ctx.sidebarRight.openResource !== "function") return false;
  var sessionId = hostSessionId();
  if (sessionId === undefined || sessionId === null || sessionId === "") return false;
  try {
    ctx.sidebarRight.openResource(sessionFileAddress(sessionId, relPath));
    return true;
  } catch (e) {
    return false;
  }
}

function createConversationBridge(ctx) {
  var backToChat = function () {
    try {
      if (ctx && ctx.layout && typeof ctx.layout.selectPanel === "function") ctx.layout.selectPanel(null);
    } catch (e) {}
  };
  var clipboard = function (text) {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text);
        return "copied";
      }
    } catch (e) {}
    return "none";
  };
  var currentSession = function () {
    try {
      var sessions = ctx && ctx.sessions;
      if (sessions && sessions.list && typeof sessions.list.getSnapshot === "function") {
        return sessions.list.getSnapshot().current;
      }
    } catch (e) {}
    return undefined;
  };
  var resolveInputShell = function (sessionId) {
    var sessions = ctx && ctx.sessions;
    if (sessions === void 0) return null;
    var conversation = null;
    try {
      conversation = typeof ctx.get === "function" ? ctx.get("conversation") : ctx.conversation;
    } catch (e) {}
    var input = conversation && conversation.input;

    // ① 最直接：已 retained 的 binding → shellFor(binding)
    //    宿主源码：SessionInputResolver.shellFor(binding) 为已保留绑定解析 shell
    if (input && typeof input.shellFor === "function" && typeof sessions.binding === "function") {
      try {
        var binding = sessions.binding(sessionId);
        if (binding !== void 0 && binding !== null) {
          var viaBinding = input.shellFor(binding);
          if (viaBinding) return viaBinding;
        }
      } catch (e) {}
    }
    // ② 按会话 id 直接取 shell
    if (input && typeof input.shell === "function") {
      try {
        var viaShell = input.shell(sessionId);
        if (viaShell) return viaShell;
      } catch (e) {}
    }
    // ③ 兜底：Session scope + for(actx)（要求 retained scope，最容易失败）
    if (input && typeof input.for === "function" && typeof sessions.scope === "function") {
      try {
        var actx = sessions.scope(sessionId);
        if (actx !== void 0 && actx !== null) {
          var viaScope = input.for(actx);
          if (viaScope) return viaScope;
        }
      } catch (e) {}
    }
    // ④ 旧结构：scope 上下文自带 conversation.input
    try {
      var scopeCtx = typeof sessions.scope === "function" ? sessions.scope(sessionId) : undefined;
      var legacy = scopeCtx && scopeCtx.conversation && scopeCtx.conversation.input;
      if (legacy !== void 0 && typeof legacy.for === "function") return legacy.for(scopeCtx);
    } catch (e) {}
    return null;
  };
  var send = function (text) {
    var sessionId = currentSession();
    if (sessionId === undefined || sessionId === null) return Promise.resolve(clipboard(text));
    try {
      backToChat();
      var shell = resolveInputShell(sessionId);
      if (shell !== null && typeof shell.setDraft === "function") {
        shell.setDraft(text);
        if (typeof shell.submit === "function") {
          shell.submit();
          return Promise.resolve("submitted");
        }
      }
    } catch (e) {}
    return Promise.resolve(clipboard(text));
  };
  return { send: send, backToChat: backToChat };
}

function PanelIcon(props) {
  var size = props && props.size ? props.size : 18;
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.9,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true"
    },
    h("path", { d: "M3 21h18" }),
    h("path", { d: "M4 21V5" }),
    h("path", { d: "M9 21v-7" }),
    h("path", { d: "M14 21V9" }),
    h("path", { d: "M19 21v-4" })
  );
}

/* ── 应用挂载 ─────────────────────────────────────────────────────────── */

function apply(ctx) {
  HOST.ctx = ctx;
  var disposeStyles = installStyles();

  if (ctx && ctx.slots && typeof ctx.slots.inject === "function") {
    try {
      ctx.slots.inject("sidebar.panellist", function () {
        var disposeIcon = ctx.slots.register(
          {
            name: "sidebar.panellist",
            id: PANEL_ID,
            order: PANEL_ORDER,
            label: function () {
              return PANEL_LABEL;
            },
            icon: PanelIcon
          },
          PanelIcon
        );
        var bridge = createConversationBridge(ctx);
        var disposePanel = ctx.slots.register({ name: "main", key: PANEL_ID }, function WorkbenchMount() {
          return h(WorkbenchPanel, { bridge: bridge });
        });
        return function () {
          disposePanel();
          disposeIcon();
        };
      });
    } catch (error) {
      console.warn("[dsh-invest-workbench] 侧边栏面板注册失败：", error);
    }
  }

  if (ctx && typeof ctx.effect === "function") {
    try {
      ctx.effect(function () {
        return disposeStyles;
      }, "dsh-invest-workbench: styles");
    } catch (error) {
      console.warn("[dsh-invest-workbench] 样式回收注册失败：", error);
    }
  }
}

module.exports = { apply, inject, name };
return module.exports; } });
