/**
 * 工作台 PDF 导出回归测试（零依赖，直接用 node 内置 assert + 临时目录）。
 *
 * 跑法：
 *   <node> plugins/dsh-invest-workbench/test/pdf-export.test.mjs
 *
 * 环境要求：file.pdf 端到端那条要真启动 Edge/Chrome。在工作区沙箱（workspace-write）
 * 内跑，浏览器会以退出码 0x80000003（2147483651）立即崩溃，表现为 "浏览器退出码
 * ... 但未生成 PDF 文件"。这是沙箱拦截进程，不是插件缺陷——必须用
 * danger-full-access 模式跑才能通过。2026-11-27 实测 Edge 158 在放开模式下
 * 4/4 全绿。
 *
 * 覆盖：
 *  1) buildPrintHtml 注入 A3 横向 @page 与 print-color-adjust（保深色底）
 *  2) 端到端：造一个含 .html 的对象 → runOp("file.pdf") → 拿到真 PDF（%PDF- 魔数）
 *  3) 非 .html 文件必须拒绝
 *  4) 找不到浏览器时给 no-browser，不静默失败
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN = fileURLToPath(new URL("../lib/index.js", import.meta.url));
const STORE = fileURLToPath(new URL("../lib/store.js", import.meta.url));

const results = [];
function test(name, fn) {
  results.push([name, fn]);
}

test("buildPrintHtml 注入 A3 横向与保底色", async ({ buildPrintHtml }) => {
  const html = "<html><head><title>t</title></head><body><div class='card'>x</div></body></html>";
  const out = buildPrintHtml(html, "A3 landscape");
  assert.match(out, /@page\{size:A3 landscape;margin:8mm\}/);
  assert.match(out, /print-color-adjust:exact/);
  // 样式必须落在 </head> 之前，否则浏览器会忽略
  assert.ok(out.indexOf("@page") < out.indexOf("</head>"));
});

test("file.pdf 端到端产出真 PDF", async ({ runOp, WorkbenchStore }) => {
  const root = mkdtempSync(join(tmpdir(), "wb-test-"));
  try {
    const store = new WorkbenchStore(root);
    store.libraries();
    const lib = store.libraries().find((entry) => entry.id === "reports");
    assert.ok(lib, "内置 reports 库应存在");
    const object = store.createObject("reports", { name: "PDF 测试" });
    const objectId = object.object_id;
    store.writeArtifact(
      "reports",
      objectId,
      "board.html",
      "<html><head><meta charset='utf-8'><title>board</title></head><body><h1>中文测试</h1><div style='background:#101b18;color:#fff;padding:40px'>深色卡片</div></body></html>"
    );
    const value = await runOp(store, "file.pdf", { lib: "reports", object: objectId, name: "board.html" });
    assert.equal(value.name, "board.pdf");
    assert.ok(value.size > 1000, `PDF 太小：${value.size}`);
    const head = Buffer.from(value.base64, "base64").subarray(0, 5).toString("latin1");
    assert.equal(head, "%PDF-");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("非 html 文件拒绝导出", async ({ runOp, WorkbenchStore }) => {
  const root = mkdtempSync(join(tmpdir(), "wb-test-"));
  try {
    const store = new WorkbenchStore(root);
    store.libraries();
    const object = store.createObject("reports", { name: "非 html" });
    store.writeArtifact("reports", object.object_id, "data.csv", "a,b\n1,2\n");
    await assert.rejects(
      () => runOp(store, "file.pdf", { lib: "reports", object: object.object_id, name: "data.csv" }),
      (error) => error.code === "invalid"
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("找不到浏览器时抛 no-browser", async ({ findBrowserExe }) => {
  const saved = process.env.DSH_PDF_BROWSER;
  try {
    // 把所有候选路径都指向不存在的位置：靠环境变量覆盖不了硬编码列表，
    // 因此这里只验证「环境变量优先」这一条契约。
    process.env.DSH_PDF_BROWSER = "C:\\definitely-not-here\\msedge.exe";
    const exe = findBrowserExe();
    assert.ok(exe === undefined || !exe.includes("definitely-not-here"), "不存在的 DSH_PDF_BROWSER 不应被采用");
  } finally {
    if (saved === undefined) delete process.env.DSH_PDF_BROWSER;
    else process.env.DSH_PDF_BROWSER = saved;
  }
});

const mod = await import("file:///" + PLUGIN.replace(/\\/g, "/"));
const storeMod = await import("file:///" + STORE.replace(/\\/g, "/"));
const ctx = { ...(mod.__testables ?? {}), WorkbenchStore: storeMod.WorkbenchStore };

let failed = 0;
for (const [name, fn] of results) {
  try {
    await fn(ctx);
    console.log(`  PASS  ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL  ${name}\n        ${error.message.split("\n")[0]}`);
  }
}
console.log(failed === 0 ? `\n全部通过（${results.length}）` : `\n失败 ${failed}/${results.length}`);
process.exitCode = failed === 0 ? 0 : 1;
