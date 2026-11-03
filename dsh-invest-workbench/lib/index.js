/**
 * dsh-invest-workbench · 插件入口
 *
 * 与 dsh-skills-stock 并存的三条硬约束：
 *   1) 自己的 RPC 通道 /dsh-invest-workbench（不碰它的 /dsh-skills-stock）
 *   2) 自己的工具前缀 wb_（不碰它的 strategy_ / factor_ / selection_ 三个前缀）
 *   3) 自己的数据根 <home>/dsh-invest-workbench（不碰它的 dsh-skills-stock）
 * 因此删除任一插件都不影响另一个。
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkbenchStore, WorkbenchError, defaultDataRoot } from "./store.js";
import { workbenchToolDefs } from "./tools.js";

export const name = "dsh-invest-workbench";
export const inject = ["skills", "webServer", "connection", "tools", "systemPrompt"];
export const RPC_CHANNEL = "/dsh-invest-workbench";
const RPC_BODY_LIMIT = 16 * 1024 * 1024;
const packageRoot = dirname(fileURLToPath(new URL(".", import.meta.url)));

/** 去掉 SKILL.md 的 YAML frontmatter（与旧插件同规则） */
function stripFrontmatter(raw) {
  if (!raw.startsWith("---\n")) return raw;
  const end = raw.indexOf("\n---\n", 4);
  if (end === -1) return raw;
  return raw.slice(end + 5).replace(/^\n+/, "");
}

/**
 * 注册 skills/manifest.json 里的全部技能。
 * 逐条 try/catch：与其它插件同名时宿主可能拒绝，跳过并告警，
 * 绝不让单个技能把整个插件带崩。
 */
function registerSkills(skills, root) {
  const disposers = [];
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(root, "skills", "manifest.json"), "utf8"));
  } catch (error) {
    console.warn("[dsh-invest-workbench] 技能清单读取失败：", error instanceof Error ? error.message : String(error));
    return () => {};
  }
  const list = Array.isArray(manifest.skills) ? manifest.skills : [];
  let skipped = 0;
  for (const item of list) {
    try {
      const dir = join(root, "skills", item.dir);
      const content = stripFrontmatter(readFileSync(join(dir, "SKILL.md"), "utf8"));
      disposers.push(
        skills.register({
          name: item.name,
          description: item.description,
          ...(item.whenToUse === undefined ? {} : { whenToUse: item.whenToUse }),
          source: "runtime",
          content,
          resourceBase: { kind: "directory", path: dir },
          ...(Array.isArray(item.requiredSecrets) && item.requiredSecrets.length
            ? { metadata: { requiredSecrets: [...item.requiredSecrets] } }
            : {})
        })
      );
    } catch (error) {
      skipped += 1;
      console.warn(
        `[dsh-invest-workbench] 技能 ${item.name} 跳过（可能已被其它插件注册）：`,
        error instanceof Error ? error.message : String(error)
      );
    }
  }
  console.log(`dsh-invest-workbench: 技能注册 ${disposers.length}/${list.length}，跳过 ${skipped}`);
  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* ignore */
      }
    }
  };
}


const GUIDANCE = `## 自研投研工作台（dsh-invest-workbench）

已安装独立插件 dsh-invest-workbench，与 dsh-skills-stock 并存、数据不共享。它提供 wb_* 系列工具：

- 库管理：wb_library_list / wb_library_create / wb_library_update / wb_library_delete（内置 strategies/factors/selections/reports，可自定义新增库）
- 对象：wb_item_list / wb_item_create / wb_item_get / wb_item_update / wb_item_delete
- 版本与运行：wb_version_save / wb_version_list / wb_run_record / wb_run_list
- 产物文件：wb_file_list / wb_file_read / wb_file_write
- 分组：wb_group_list / wb_group_create / wb_group_update / wb_group_delete / wb_group_assign
- 报告：wb_report_archive / wb_report_list / wb_report_get

归档纪律（用户 2026-11-02 定）：
1. 策略/因子/选股的产物（代码、清单、回测看板）只进这三个库，用 wb_file_write 落到对象目录 files/，不要再塞进报告库；
2. 报告库只放不挂在具体对象上的纵向研究（复盘、情绪、专题、索引），用 wb_report_archive 归档，用 wb_group_create 分组；
3. 用户要新建库（如组合库、事件库）时用 wb_library_create，不要硬塞进现有四库；
4. 沿用旧插件的生成规则：版本化库必须 save_version 落完整代码快照、record 运行时 rules/config 原样抄录、版本劣化要如实写「证伪」；
5. 工具名与旧插件不冲突（旧插件是 strategy_*/factor_*/selection_*），用户在会话里说「工作台」时优先确认是哪一套。`;

function nowMs() {
  return Date.now();
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

/** RPC 操作分派（前端工作台用） */
function runOp(store, op, args) {
  const a = args ?? {};
  switch (op) {
    case "libraries.list":
      return {
        libraries: store.libraries().map((lib) => ({
          ...lib,
          object_count: store.objects(lib.id).length,
          groups: store.groups(lib.id)
        }))
      };
    case "library.create":
      return { library: store.createLibrary(a) };
    case "library.update":
      return { library: store.updateLibrary(a.lib, a) };
    case "library.delete":
      return store.deleteLibrary(a.lib, a.force === true);
    case "items.list": {
      let items = store.objects(a.lib);
      if (a.group_id !== undefined) items = items.filter((item) => (item.group_id ?? "") === String(a.group_id));
      return { items };
    }
    case "item.get": {
      const object = store.requireObject(a.lib, a.object);
      return {
        object,
        object_id: a.object,
        library: a.lib,
        versions: store.versions(a.lib, a.object),
        runs: store.runs(a.lib, a.object),
        files: store.listArtifacts(a.lib, a.object)
      };
    }
    case "item.delete":
      return store.deleteObject(a.lib, a.object);
    case "item.update":
      return { object: store.updateObject(a.lib, a.object, a) };
    case "file.list":
      return { files: store.listArtifacts(a.lib, a.object) };
    case "file.read":
      return store.readArtifact(a.lib, a.object, a.name);
    case "file.write":
      return store.writeArtifact(a.lib, a.object, a.name, a.content);
    case "groups.list":
      return { groups: store.groups(a.lib) };
    case "group.create":
      return { group: store.createGroup(a.lib, a) };
    case "group.update":
      return { group: store.updateGroup(a.lib, a.group_id, a) };
    case "group.delete":
      return store.deleteGroup(a.lib, a.group_id);
    case "group.assign":
      return { object: store.assignGroup(a.lib, a.object, a.group_id) };
    case "report.get": {
      const object = store.requireObject(a.lib ?? "reports", a.object);
      const files = store.listArtifacts(a.lib ?? "reports", a.object);
      const out = { object, object_id: a.object, library: a.lib ?? "reports", files };
      if (a.content === true) {
        const hit = files.find((f) => f.name === "content.html") ?? files.find((f) => f.name.endsWith(".html"));
        if (hit !== undefined) out.content = store.readArtifact(a.lib ?? "reports", a.object, hit.name).content;
      }
      return out;
    }
    case "ping":
      return { pong: nowMs(), data_root: store.root };
    default:
      throw new WorkbenchError("not-found", `未知操作：${op}`);
  }
}

async function serveRpc(store, req, res) {
  const reply = (status, payload) => {
    res.writeHead(status, { "content-type": "application/json", connection: "close" });
    res.end(JSON.stringify(payload));
  };
  if (req.method !== "POST") {
    res.writeHead(405, { "content-type": "text/plain" });
    res.end("method not allowed");
    return;
  }
  let raw = "";
  try {
    let received = 0;
    for await (const chunk of req) {
      received += chunk.byteLength;
      if (received > RPC_BODY_LIMIT) throw new Error("body too large");
      raw += String(chunk);
    }
  } catch {
    reply(413, { ok: false, error: { code: "too-large", message: "请求体过大" } });
    return;
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    reply(400, { ok: false, error: { code: "invalid", message: "请求体不是 JSON" } });
    return;
  }
  try {
    const value = runOp(store, String(body?.op ?? ""), body?.args);
    reply(200, { ok: true, value });
  } catch (error) {
    if (error instanceof WorkbenchError) {
      reply(200, { ok: false, error: { code: error.code, message: error.message } });
      return;
    }
    reply(200, { ok: false, error: { code: "internal", message: error instanceof Error ? error.message : String(error) } });
  }
}

export function apply(ctx, config = {}) {
  if (config.enabled === false) return () => {};
  const store = new WorkbenchStore(config.dataRoot ?? defaultDataRoot());
  // 首次启动写出内置四库注册表
  store.libraries();
  const disposers = [];

  if (config.registerSkills !== false && ctx.skills !== undefined) {
    disposers.push(registerSkills(ctx.skills, packageRoot));
  }

  if (config.announceToAgent !== false && ctx.systemPrompt !== undefined) {
    disposers.push(
      ctx.systemPrompt.section({
        name: `plugin:${name}`,
        order: 260,
        text: GUIDANCE
      })
    );
  }

  if (config.registerTools !== false && ctx.tools !== undefined) {
    for (const def of workbenchToolDefs(store)) {
      disposers.push(ctx.tools.register(def));
      }
  }

  if (ctx.webServer !== undefined) {
    disposers.push(
      ctx.effect(() => {
        const registered = ctx.webServer.register({
          kind: "prefix",
          path: RPC_CHANNEL,
          handler: (req, res) => {
            if (typeof ctx.connection?.requestRejection === "function") {
              const rejection = ctx.connection.requestRejection(req);
              if (rejection !== undefined) {
                res.writeHead(rejection, { connection: "close" });
                res.end(rejection === 401 ? "unauthorized" : "forbidden");
                return;
              }
            }
            void serveRpc(store, req, res);
          }
        });
        return () => {
          if (typeof registered === "function") registered();
        };
      }, "dsh-invest-workbench: rpc channel")
    );
  }

  console.log(`dsh-invest-workbench: 数据根 ${store.root}，已注册 ${workbenchToolDefs(store).length} 个 wb_* 工具`);

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* ignore */
      }
    }
  };
}

export default { name, inject, apply };
