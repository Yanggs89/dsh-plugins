/**
 * 自定义对象 id / 存档文件名 的回归测试。
 * 背景：createObject 原先写死 newId(lib.idPrefix)，导致复盘报告只能是 rpt_xxxxxxxxxxxx，
 * 与「report_id 固定 recap_YYYYMMDD」的口径冲突。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkbenchStore } from "../lib/store.js";

function sandbox() {
  const root = mkdtempSync(join(tmpdir(), "wb-custom-id-"));
  const store = new WorkbenchStore(root);
  return {
    root,
    store,
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
}

const HTML = "<html><body>复盘</body></html>";
const TITLE = "[复盘] A股大盘复盘 · 2026-12-04（周五）";
const TITLE_HTML = `${TITLE}.html`;

test("archiveReport 指定 object_id 时按该 id 建档（recap_20261204）", () => {
  const { store, root, cleanup } = sandbox();
  try {
    const out = store.archiveReport("reports", {
      title: "[复盘] A股大盘复盘 · 2026-12-04（周五）",
      content: HTML,
      object_id: "recap_20261204",
      report_type: "recap",
      coverage_status: "partial",
      risk_level: "高"
    });
    assert.equal(out.object_id, "recap_20261204");
    assert.equal(out.content_file, TITLE_HTML);
    assert.ok(existsSync(join(root, "product", "reports", "recap_20261204", "object.json")));
    assert.ok(existsSync(join(root, "product", "reports", "recap_20261204", "files", TITLE_HTML)));
  } finally {
    cleanup();
  }
});

test("archiveReport 指定 file_name 时用自定义存档文件名", () => {
  const { store, root, cleanup } = sandbox();
  try {
    const out = store.archiveReport("reports", {
      title: "[复盘] A股大盘复盘 · 2026-12-04（周五）",
      content: HTML,
      object_id: "recap_20261204",
      file_name: "market_recap_20261204.html"
    });
    assert.equal(out.content_file, "market_recap_20261204.html");
    assert.ok(
      existsSync(join(root, "product", "reports", "recap_20261204", "files", "market_recap_20261204.html"))
    );
  } finally {
    cleanup();
  }
});

test("默认存档文件名 = 标题.html，非法字符被替换", () => {
  const { store, root, cleanup } = sandbox();
  try {
    const out = store.archiveReport("reports", {
      title: "A股复盘 · 2026-12-04（周五）",
      content: HTML,
      object_id: "recap_20261204"
    });
    assert.equal(out.content_file, "A股复盘 · 2026-12-04（周五）.html");
    assert.ok(existsSync(join(root, "product", "reports", "recap_20261204", "files", out.content_file)));

    const risky = store.archiveReport("reports", {
      title: "涨/跌 对比: 2026? *",
      content: HTML,
      object_id: "recap_99991231"
    });
    assert.ok(!/[<>:"/\\|?*]/.test(risky.content_file));
    assert.ok(risky.content_file.endsWith(".html"));
  } finally {
    cleanup();
  }
});

test("不传 object_id 时保持旧行为：rpt_ 前缀随机 id", () => {  const { store, cleanup } = sandbox();
  try {
    const out = store.archiveReport("reports", { title: "无 id 归档", content: HTML });
    assert.match(out.object_id, /^rpt_[0-9a-f]{12}$/);
  } finally {
    cleanup();
  }
});

test("同 object_id 重复归档是覆盖更新，不报错", () => {
  const { store, cleanup } = sandbox();
  try {
    store.archiveReport("reports", { title: "第一版", content: HTML, object_id: "recap_20260101" });
    const second = store.archiveReport("reports", {
      title: "第二版",
      content: "<html>changed and longer</html>",
      object_id: "recap_20260101"
    });
    assert.equal(second.object_id, "recap_20260101");
    assert.equal(second.title, "第二版");
    assert.equal(store.objects("reports").length, 1);
  } finally {
    cleanup();
  }
});

test("非法 object_id 被拒绝（含路径分隔符）", () => {
  const { store, cleanup } = sandbox();
  try {
    assert.throws(
      () => store.archiveReport("reports", { title: "x", content: HTML, object_id: "../escape" }),
      /object_id 非法/
    );
    assert.throws(
      () => store.archiveReport("reports", { title: "x", content: HTML, object_id: "a/b" }),
      /object_id 非法/
    );
  } finally {
    cleanup();
  }
});

test("createObject 显式 id 冲突时抛 conflict，不静默覆盖", () => {
  const { store, cleanup } = sandbox();
  try {
    store.createObject("reports", { name: "甲", object_id: "recap_20260101" });
    assert.throws(
      () => store.createObject("reports", { name: "乙", object_id: "recap_20260101" }),
      /已存在/
    );
  } finally {
    cleanup();
  }
});
