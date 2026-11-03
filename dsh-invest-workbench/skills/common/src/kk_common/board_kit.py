# -*- coding: utf-8 -*-
"""看板交互层（Board Kit）。

给任意单文件 HTML 看板注入一段自包含 JS/CSS，零依赖、不改原结构，获得：

  1) 表格排序：点表头升/降序，数字列按数值排、文本列按中文拼音序
  2) 行下钻：带 data-detail 的行点击展开明细；或把紧随其后的
     <tr class="wb-detail-row"> 作为明细行折叠
  3) 卡片折叠：点 h2 收起/展开整张卡片
  4) 侧边目录：按 h2 自动生成浮动目录，点击跳转、滚动高亮
  5) 时间区间切换：占位元素 <div data-board-timeline='{"labels":[...],"series":[...]}'>
     自动渲染成折线图，带「近1月 / 近3月 / 近1年 / 全部」按钮，点图上的点弹出明细

用法（Python）：
    from kk_common.board_kit import enhance, enhance_file
    html2 = enhance(html)
    enhance_file(r"D:\\x\\board.html")          # 原地增强，自动备份 .bak

命令行：
    python -m kk_common.board_kit <file> [more...] [--no-backup] [--check]
"""
from __future__ import annotations

import json
import os
import re
import shutil
from typing import Optional

KIT_VERSION = "1.0.0"
MARKER = "data-wb-board-kit"

KIT_CSS = """
/* ── wb board kit ── */
.wb-kit-toc{position:fixed;right:18px;top:96px;width:172px;max-height:70vh;overflow:auto;
  background:rgba(16,27,24,.92);border:1px solid #1d2b27;border-radius:12px;padding:10px 12px;
  font-size:12.5px;line-height:1.7;z-index:60;backdrop-filter:blur(6px)}
.wb-kit-toc-title{font-size:11px;letter-spacing:.1em;color:#7d8f89;margin-bottom:6px}
.wb-kit-toc a{display:block;color:#9fb3ad;text-decoration:none;padding:2px 4px;border-radius:5px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wb-kit-toc a:hover{background:rgba(49,199,162,.12);color:#d7e2de}
.wb-kit-toc a.wb-kit-active{background:rgba(49,199,162,.18);color:#31c7a2}
.wb-kit-fold{cursor:pointer}
.wb-kit-fold::after{content:" \\25BE";font-size:11px;color:#7d8f89;margin-left:6px}
.wb-kit-collapsed.wb-kit-fold::after{content:" \\25B8"}
.wb-kit-collapsed + *{display:none}
.wb-kit-th{cursor:pointer;user-select:none;white-space:nowrap}
.wb-kit-th::after{content:"";font-size:10px;color:#7d8f89;margin-left:4px}
.wb-kit-th[data-dir="asc"]::after{content:" \\25B2"}
.wb-kit-th[data-dir="desc"]::after{content:" \\25BC"}
.wb-kit-row-detail>td{background:rgba(49,199,162,.06);font-size:12.5px;color:#9fb3ad}
.wb-kit-hint{font-size:11.5px;color:#7d8f89;margin:2px 0 8px}
.wb-kit-range{display:flex;gap:6px;margin:8px 0 10px;flex-wrap:wrap}
.wb-kit-range button{background:#0c1412;border:1px solid #1d2b27;color:#9fb3ad;border-radius:999px;
  padding:3px 12px;font-size:12px;cursor:pointer}
.wb-kit-range button:hover{border-color:#31c7a2;color:#d7e2de}
.wb-kit-range button.wb-kit-on{background:rgba(49,199,162,.16);border-color:#31c7a2;color:#31c7a2}
.wb-kit-chart svg{display:block;width:100%;height:auto}
.wb-kit-dot{cursor:pointer}
.wb-kit-dot:hover{r:6}
.wb-kit-tip{position:fixed;pointer-events:none;background:#101b18;border:1px solid #31c7a2;
  color:#d7e2de;border-radius:8px;padding:6px 10px;font-size:12px;z-index:80;display:none;
  font-variant-numeric:tabular-nums}
@media (max-width:1180px){.wb-kit-toc{display:none}}
"""

KIT_JS = r"""
(function () {
  if (window.__WB_BOARD_KIT__) return;
  window.__WB_BOARD_KIT__ = "1.0.0";

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ── 1. 表格排序 ───────────────────────────────── */
  function numOf(text) {
    var cleaned = String(text).replace(/[,\s%]/g, "").replace(/[^\d.\-+]/g, "");
    if (cleaned === "" || cleaned === "-" || cleaned === "+") return NaN;
    var n = parseFloat(cleaned);
    return isNaN(n) ? NaN : n;
  }
  function sortTable(table, idx, th) {
    var body = table.tBodies[0];
    if (!body) return;
    var asc = th.getAttribute("data-dir") !== "asc";
    var rows = Array.prototype.slice.call(body.rows).filter(function (r) {
      return !r.classList.contains("wb-kit-row-detail");
    });
    var details = new Map();
    rows.forEach(function (r) {
      var next = r.nextElementSibling;
      if (next && next.classList.contains("wb-kit-row-detail")) details.set(r, next);
    });
    rows.sort(function (a, b) {
      var x = a.cells[idx] ? a.cells[idx].textContent : "";
      var y = b.cells[idx] ? b.cells[idx].textContent : "";
      var nx = numOf(x), ny = numOf(y);
      if (!isNaN(nx) && !isNaN(ny)) return asc ? nx - ny : ny - nx;
      return asc ? String(x).localeCompare(String(y), "zh") : String(y).localeCompare(String(x), "zh");
    });
    table.querySelectorAll("thead th").forEach(function (h) { h.removeAttribute("data-dir"); });
    th.setAttribute("data-dir", asc ? "asc" : "desc");
    rows.forEach(function (r) {
      body.appendChild(r);
      var d = details.get(r);
      if (d) body.appendChild(d);
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll("table"), function (table) {
    var ths = table.querySelectorAll("thead th");
    if (!ths.length) return;
    Array.prototype.forEach.call(ths, function (th, idx) {
      if (th.querySelector("input,select,button")) return;
      th.classList.add("wb-kit-th");
      th.title = "点击排序";
      th.addEventListener("click", function () { sortTable(table, idx, th); });
    });
  });

  /* ── 2. 行下钻 ─────────────────────────────────── */
  Array.prototype.forEach.call(document.querySelectorAll("tr[data-detail]"), function (row) {
    row.style.cursor = "pointer";
    row.title = "点击展开明细";
    row.addEventListener("click", function (event) {
      if (event.target.closest("button,a,input")) return;
      var next = row.nextElementSibling;
      var isOpen = next && next.classList.contains("wb-kit-row-detail");
      if (isOpen) { next.remove(); row.removeAttribute("data-open"); return; }
      var tr = document.createElement("tr");
      tr.className = "wb-kit-row-detail";
      var td = document.createElement("td");
      td.colSpan = row.cells.length || 1;
      var raw = row.getAttribute("data-detail") || "";
      var html = raw;
      if (raw.charAt(0) === "{" || raw.charAt(0) === "[") {
        try { html = "<pre style='margin:0;white-space:pre-wrap'>" + JSON.stringify(JSON.parse(raw), null, 2) + "</pre>"; }
        catch (e) { html = raw; }
      }
      td.innerHTML = html;
      tr.appendChild(td);
      row.parentNode.insertBefore(tr, row.nextSibling);
      row.setAttribute("data-open", "1");
    });
  });

  /* ── 3. 卡片折叠 ───────────────────────────────── */
  Array.prototype.forEach.call(document.querySelectorAll(".card > h2, .card > h3"), function (h) {
    h.classList.add("wb-kit-fold");
    h.title = "点击折叠/展开";
    h.addEventListener("click", function () { h.classList.toggle("wb-kit-collapsed"); });
  });

  /* ── 4. 侧边目录 ───────────────────────────────── */
  (function () {
    var heads = Array.prototype.slice.call(document.querySelectorAll("main h2, .wrap h2"));
    if (heads.length < 3) return;
    var nav = document.createElement("nav");
    nav.className = "wb-kit-toc";
    var title = document.createElement("div");
    title.className = "wb-kit-toc-title";
    title.textContent = "目录 · " + heads.length + " 节";
    nav.appendChild(title);
    var links = [];
    heads.forEach(function (h, i) {
      if (!h.id) h.id = "wb-sec-" + i;
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = (h.textContent || "").trim().slice(0, 18);
      a.addEventListener("click", function (e) {
        e.preventDefault();
        h.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      });
      nav.appendChild(a);
      links.push({ a: a, h: h });
    });
    document.body.appendChild(nav);
    var onScroll = function () {
      var best = null, bestTop = -Infinity;
      links.forEach(function (item) {
        var top = item.h.getBoundingClientRect().top;
        if (top <= 120 && top > bestTop) { bestTop = top; best = item; }
      });
      links.forEach(function (item) { item.a.classList.toggle("wb-kit-active", item === best); });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  })();

  /* ── 5. 时间区间切换 + 折线图 ──────────────────── */
  var tip = document.createElement("div");
  tip.className = "wb-kit-tip";
  document.body.appendChild(tip);

  function fmt(v) {
    if (v === null || v === undefined || isNaN(v)) return "—";
    var a = Math.abs(v);
    if (a >= 1e8) return (v / 1e8).toFixed(2) + "亿";
    if (a >= 1e4) return (v / 1e4).toFixed(2) + "万";
    return String(Math.round(v * 100) / 100);
  }

  function drawTimeline(host, spec, rangeKey) {
    var labels = spec.labels || [];
    var series = (spec.series || []).filter(function (s) { return s && s.values; });
    if (!labels.length || !series.length) return;
    var ranges = { r1m: 21, r3m: 63, r1y: 252, all: labels.length };
    var n = Math.min(ranges[rangeKey] || labels.length, labels.length);
    var start = labels.length - n;
    var view = labels.slice(start);
    var data = series.map(function (s) {
      return { name: s.name || "", color: s.color || "#31c7a2", values: s.values.slice(start) };
    });

    var W = 880, H = 260, padL = 56, padR = 16, padT = 18, padB = 30;
    var all = [];
    data.forEach(function (s) { s.values.forEach(function (v) { if (typeof v === "number" && !isNaN(v)) all.push(v); }); });
    if (!all.length) return;
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all);
    if (min === max) { min -= 1; max += 1; }
    var span = max - min;
    var x = function (i) { return padL + (view.length <= 1 ? 0 : (W - padL - padR) * i / (view.length - 1)); };
    var y = function (v) { return padT + (H - padT - padB) * (1 - (v - min) / span); };

    var g = ['<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="时间序列">'];
    for (var t = 0; t <= 4; t++) {
      var vy = min + span * t / 4, py = y(vy);
      g.push('<line x1="' + padL + '" y1="' + py + '" x2="' + (W - padR) + '" y2="' + py + '" stroke="#1d2b27" stroke-width="1"/>');
      g.push('<text x="' + (padL - 8) + '" y="' + (py + 4) + '" fill="#7d8f89" font-size="11" text-anchor="end">' + fmt(vy) + "</text>");
    }
    var step = Math.max(1, Math.floor(view.length / 6));
    for (var i = 0; i < view.length; i += step) {
      g.push('<text x="' + x(i) + '" y="' + (H - 8) + '" fill="#7d8f89" font-size="10.5" text-anchor="middle">' + String(view[i]).slice(2) + "</text>");
    }
    data.forEach(function (s) {
      var pts = [];
      s.values.forEach(function (v, i) { if (typeof v === "number" && !isNaN(v)) pts.push(x(i) + "," + y(v)); });
      if (!pts.length) return;
      g.push('<polyline fill="none" stroke="' + s.color + '" stroke-width="2" points="' + pts.join(" ") + '"/>');
      s.values.forEach(function (v, i) {
        if (typeof v !== "number" || isNaN(v)) return;
        g.push('<circle class="wb-kit-dot" cx="' + x(i) + '" cy="' + y(v) + '" r="3.2" fill="' + s.color + '" data-t="' +
          view[i] + '" data-n="' + s.name + '" data-v="' + v + '"/>');
      });
    });
    g.push("</svg>");
    host.innerHTML = "";
    var box = document.createElement("div");
    box.className = "wb-kit-chart";
    box.style.position = "relative";
    box.innerHTML = g.join("");
    host.appendChild(box);

    var foot = document.createElement("div");
    foot.className = "wb-kit-hint";
    foot.textContent = "显示 " + view.length + " 个点 · 区间 " + view[0] + " ~ " + view[view.length - 1];
    host.appendChild(foot);

    Array.prototype.forEach.call(box.querySelectorAll(".wb-kit-dot"), function (dot) {
      dot.addEventListener("mouseenter", function (e) {
        tip.style.display = "block";
        tip.innerHTML = "<b>" + dot.getAttribute("data-t") + "</b><br>" +
          (dot.getAttribute("data-n") || "值") + "：" + fmt(parseFloat(dot.getAttribute("data-v")));
      });
      dot.addEventListener("mousemove", function (e) {
        tip.style.left = (e.clientX + 14) + "px";
        tip.style.top = (e.clientY - 10) + "px";
      });
      dot.addEventListener("mouseleave", function () { tip.style.display = "none"; });
    });
  }

  function bootBoardKit() {
  Array.prototype.forEach.call(document.querySelectorAll("[data-board-timeline]"), function (host) {
    var spec;
    try { spec = JSON.parse(host.getAttribute("data-board-timeline")); } catch (e) { return; }
    // canvas 必须先于按钮创建：按钮回调重绘时只能清空 canvas，不能清空 host（否则按钮组会被一起清掉）
    var canvas = document.createElement("div");
    var bar = document.createElement("div");
    bar.className = "wb-kit-range";
    [["r1m", "近1月"], ["r3m", "近3月"], ["r1y", "近1年"], ["all", "全部"]].forEach(function (pair) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = pair[1];
      btn.setAttribute("data-range", pair[0]);
      btn.addEventListener("click", function () {
        Array.prototype.forEach.call(bar.querySelectorAll("button"), function (b) { b.classList.remove("wb-kit-on"); });
        btn.classList.add("wb-kit-on");
        drawTimeline(canvas, spec, pair[0]);
      });
      bar.appendChild(btn);
    });
    host.innerHTML = "";
    host.appendChild(bar);
    host.appendChild(canvas);
    bar.querySelector('[data-range="all"]').classList.add("wb-kit-on");
    drawTimeline(canvas, spec, "all");
  });
  }
  // 注入的区块可能排在 script 之后，立即执行会扫不到；等 DOM 就绪再跑
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootBoardKit);
  } else {
    bootBoardKit();
  }
})();
"""

CLOSE_BODY = "</body>"


def _payload() -> str:
    return (
        '<style %s="css">%s</style>\n<script %s="js">%s</script>\n'
        % (MARKER, KIT_CSS.strip(), MARKER, KIT_JS.strip())
    )


def has_kit(html: str) -> bool:
    return MARKER in html


def enhance(html: str, force: bool = False) -> str:
    """把交互层注入 HTML（幂等）。"""
    if not isinstance(html, str) or "<html" not in html.lower():
        raise ValueError("看起来不是完整的 HTML 文档")
    if has_kit(html) and not force:
        return html
    block = _payload()
    idx = html.lower().rfind(CLOSE_BODY)
    if idx < 0:
        return html + "\n" + block
    return html[:idx] + block + html[idx:]


def timeline_snippet(spec: dict) -> str:
    """生成一个可被交互层接管的时间序列占位块。"""
    payload = json.dumps(spec, ensure_ascii=False).replace("'", "&#39;")
    return '<div data-board-timeline=\'%s\'></div>' % payload


def enhance_file(path: str, backup: bool = True) -> dict:
    if not os.path.isfile(path):
        raise FileNotFoundError(path)
    with open(path, encoding="utf-8") as fh:
        html = fh.read()
    if has_kit(html):
        return {"path": path, "changed": False, "bytes": len(html.encode("utf-8"))}
    new = enhance(html)
    if backup:
        shutil.copyfile(path, path + ".bak")
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(new)
    return {"path": path, "changed": True, "bytes": len(new.encode("utf-8")), "backup": path + ".bak" if backup else None}


def main(argv: Optional[list] = None) -> int:
    import sys

    args = list(sys.argv[1:] if argv is None else argv)
    backup = "--no-backup" not in args
    check = "--check" in args
    files = [a for a in args if not a.startswith("--")]
    if not files:
        print(__doc__)
        return 1
    for path in files:
        with open(path, encoding="utf-8") as fh:
            html = fh.read()
        if check:
            print(("已注入" if has_kit(html) else "未注入") + "  " + path)
            continue
        print(enhance_file(path, backup=backup))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
