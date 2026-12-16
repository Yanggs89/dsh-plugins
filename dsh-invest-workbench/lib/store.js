/**
 * dsh-invest-workbench · 数据层（不依赖 DSH，可独立跑单测）
 *
 * 与 dsh-skills-stock 的差异：
 *   1) 库不是写死的四张表，而是 libraries.json 里的注册表——可自定义新增；
 *   2) 每个库都带 files/ 目录，产物文件与元数据放在同一对象下；
 *   3) 支持分组（groups.json），报告库默认启用，任何库都可开；
 *   4) 数据根独立：<home>/dsh-invest-workbench/product
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";

const MAX_CODE = 512 * 1024;
const MAX_PAYLOAD = 4 * 1024 * 1024;
const MAX_CONTENT = 8 * 1024 * 1024;

export class WorkbenchError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "WorkbenchError";
  }
}

export function resolveHome() {
  const fromEnv = process.env.DSH_HOME || process.env.QILIN_HOME;
  if (typeof fromEnv === "string" && fromEnv.trim() !== "") return fromEnv.trim();
  return join(homedir(), ".dsh");
}

export function defaultDataRoot() {
  return join(resolveHome(), "dsh-invest-workbench");
}

const STATUS_SETS = {
  strategies: ["researching", "paused", "rejected"],
  factors: ["researching", "adopted", "paused", "rejected"],
  selections: ["watching", "archived", "closed"],
  reports: ["active", "archived"]
};
const GENERIC_STATUSES = ["active", "paused", "archived"];

const BUILTIN_LIBRARIES = [
  {
    id: "strategies",
    name: "策略库",
    order: 1,
    builtin: true,
    idPrefix: "stg_",
    runPrefix: "srun_",
    versioned: true,
    autoVersionOnCreate: false,
    groupable: true,
    artifactExt: "py",
    statuses: STATUS_SETS.strategies,
    description: "策略代码版本 + 回测运行 + 策略看板"
  },
  {
    id: "factors",
    name: "因子库",
    order: 2,
    builtin: true,
    idPrefix: "fac_",
    runPrefix: "frun_",
    versioned: true,
    autoVersionOnCreate: false,
    groupable: true,
    artifactExt: "py",
    statuses: STATUS_SETS.factors,
    description: "因子代码版本 + 检验运行 + 因子看板"
  },
  {
    id: "selections",
    name: "选股库",
    order: 3,
    builtin: true,
    idPrefix: "sel_",
    runPrefix: "xrun_",
    versioned: true,
    autoVersionOnCreate: true,
    groupable: true,
    artifactExt: "md",
    statuses: STATUS_SETS.selections,
    description: "选股口径 + 命中清单 + 选股看板"
  },
  {
    id: "reports",
    name: "报告库",
    order: 4,
    builtin: true,
    idPrefix: "rpt_",
    runPrefix: "rrun_",
    versioned: false,
    autoVersionOnCreate: false,
    groupable: true,
    artifactExt: "html",
    statuses: STATUS_SETS.reports,
    description: "不挂在具体对象上的纵向研究：复盘、情绪、专题、索引"
  }
];

function nowIso() {
  return new Date().toISOString();
}
function newId(prefix) {
  return prefix + randomBytes(6).toString("hex");
}
/** 自定义对象 id（recap_20261204 这类）。不传返回 undefined，交给 newId 生成。 */
function normaliseObjectId(raw) {
  const id = String(raw ?? "").trim();
  if (id === "") return undefined;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
    throw new WorkbenchError("invalid", `object_id 非法（须字母数字开头，≤64 字符，可用 . _ -）：${id}`);
  }
  return id;
}
function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sizeOf(value) {
  if (value === undefined || value === null) return 0;
  return typeof value === "string" ? Buffer.byteLength(value) : Buffer.byteLength(JSON.stringify(value));
}
function safeName(name) {
  if (typeof name !== "string") throw new WorkbenchError("invalid", "文件名必须是字符串");
  const trimmed = name.trim();
  if (trimmed === "" || trimmed.includes("..") || trimmed.includes("/") || trimmed.includes("\\")) {
    throw new WorkbenchError("invalid", `文件名非法：${name}`);
  }
  if (trimmed.length > 120) throw new WorkbenchError("invalid", "文件名过长（≤120）");
  return trimmed;
}

/** 存档文件名默认取「标题.html」：只替换文件系统不允许的字符，·（）等原样保留。 */
function titleFileName(title) {
  const cleaned = String(title ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/, "")
    .slice(0, 110)
    .trim();
  if (cleaned === "" || cleaned === "-") return "content.html";
  return `${cleaned}.html`;
}

export class WorkbenchStore {
  constructor(root = defaultDataRoot()) {
    this.root = root;
    this.product = join(root, "product");
  }

  /* ── 基础读写 ─────────────────────────────────────────── */
  readJson(path, fallback) {
    try {
      return JSON.parse(readFileSync(path, "utf8"));
    } catch {
      return fallback;
    }
  }

  writeJson(path, value) {
    mkdirSync(join(path, ".."), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 384 });
    renameSync(tmp, path);
  }

  writeText(path, text) {
    mkdirSync(join(path, ".."), { recursive: true });
    const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmp, text, { mode: 384 });
    renameSync(tmp, path);
  }

  /* ── 库注册表 ─────────────────────────────────────────── */
  librariesFile() {
    return join(this.product, "libraries.json");
  }

  libraries() {
    const saved = this.readJson(this.librariesFile(), undefined);
    if (!isPlainObject(saved) || !Array.isArray(saved.libraries)) {
      const fresh = { version: 1, libraries: BUILTIN_LIBRARIES.map((l) => ({ ...l })) };
      this.writeJson(this.librariesFile(), fresh);
      return fresh.libraries;
    }
    // 补全新版本新增的内置库，保留用户自定义与用户对内置库的改名/排序
    const ids = new Set(saved.libraries.map((l) => l.id));
    for (const builtin of BUILTIN_LIBRARIES) {
      if (!ids.has(builtin.id)) saved.libraries.push({ ...builtin });
    }
    saved.libraries.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    return saved.libraries;
  }

  saveLibraries(list) {
    this.writeJson(this.librariesFile(), { version: 1, libraries: list });
  }

  library(libId) {
    const found = this.libraries().find((l) => l.id === libId);
    if (found === undefined) {
      throw new WorkbenchError("not-found", `库 ${libId} 不存在（用 wb_library_list 查看已注册的库）`);
    }
    return found;
  }

  createLibrary(input) {
    const name = String(input?.name ?? "").trim();
    if (name === "") throw new WorkbenchError("invalid", "name 必填");
    const list = this.libraries();
    let id = String(input?.id ?? "").trim();
    if (id === "") id = "lib_" + randomBytes(4).toString("hex");
    if (!/^[a-z][a-z0-9_]{1,32}$/.test(id)) {
      throw new WorkbenchError("invalid", "id 必须是小写字母开头的 2-33 位字母数字下划线");
    }
    if (list.some((l) => l.id === id)) throw new WorkbenchError("conflict", `库 ${id} 已存在`);
    const versioned = input?.versioned !== false;
    const lib = {
      id,
      name,
      order: typeof input?.order === "number" ? input.order : list.length + 1,
      builtin: false,
      idPrefix: typeof input?.id_prefix === "string" && input.id_prefix !== "" ? input.id_prefix : id.slice(0, 4) + "_",
      runPrefix: typeof input?.run_prefix === "string" && input.run_prefix !== "" ? input.run_prefix : id.slice(0, 3) + "r_",
      versioned,
      autoVersionOnCreate: false,
      groupable: input?.groupable !== false,
      artifactExt: typeof input?.artifact_ext === "string" && input.artifact_ext !== "" ? input.artifact_ext : "md",
      statuses: GENERIC_STATUSES,
      description: String(input?.description ?? ""),
      fields: Array.isArray(input?.fields) ? input.fields : []
    };
    list.push(lib);
    this.saveLibraries(list);
    return lib;
  }

  updateLibrary(libId, patch) {
    const list = this.libraries();
    const lib = list.find((l) => l.id === libId);
    if (lib === undefined) throw new WorkbenchError("not-found", `库 ${libId} 不存在`);
    if (patch?.name !== undefined) {
      const name = String(patch.name).trim();
      if (name === "") throw new WorkbenchError("invalid", "name 不能为空");
      lib.name = name;
    }
    if (patch?.order !== undefined && typeof patch.order === "number") lib.order = patch.order;
    if (patch?.description !== undefined) lib.description = String(patch.description);
    if (patch?.groupable !== undefined) lib.groupable = patch.groupable !== false;
    if (patch?.artifact_ext !== undefined && !lib.builtin) lib.artifact_ext = String(patch.artifact_ext);
    this.saveLibraries(list);
    return lib;
  }

  deleteLibrary(libId, force = false) {
    const list = this.libraries();
    const lib = list.find((l) => l.id === libId);
    if (lib === undefined) throw new WorkbenchError("not-found", `库 ${libId} 不存在`);
    if (lib.builtin) throw new WorkbenchError("invalid", `内置库 ${libId} 不能删除（只能改名/调序）`);
    const count = this.objects(libId).length;
    if (count > 0 && !force) {
      throw new WorkbenchError("invalid", `库内还有 ${count} 个对象，删除会连带删掉它们；确认后传 force=true`);
    }
    rmSync(this.libDir(libId), { recursive: true, force: true });
    this.saveLibraries(list.filter((l) => l.id !== libId));
    return { removed: libId, removed_objects: count };
  }

  /* ── 路径 ─────────────────────────────────────────────── */
  libDir(libId) {
    return join(this.product, libId);
  }
  objectDir(libId, objectId) {
    return join(this.libDir(libId), objectId);
  }
  objectPath(libId, objectId) {
    return join(this.objectDir(libId, objectId), "object.json");
  }
  versionPath(libId, objectId, version) {
    return join(this.objectDir(libId, objectId), "versions", `v${String(version).padStart(3, "0")}.json`);
  }
  runPath(libId, objectId, runId) {
    return join(this.objectDir(libId, objectId), "runs", `${runId}.json`);
  }
  filesDir(libId, objectId) {
    return join(this.objectDir(libId, objectId), "files");
  }
  groupsFile(libId) {
    return join(this.libDir(libId), "groups.json");
  }

  /* ── 对象 ─────────────────────────────────────────────── */
  objects(libId) {
    this.library(libId);
    const dir = this.libDir(libId);
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith(".") || entry === "groups.json" || entry === "libraries.json") continue;
      const object = this.readJson(this.objectPath(libId, entry), undefined);
      if (object === undefined) continue;
      const runs = this.runs(libId, entry);
      out.push({
        ...object,
        object_id: entry,
        library: libId,
        run_count: runs.length,
        ...(runs.length === 0 ? {} : { latest_run: runs[runs.length - 1] })
      });
    }
    out.sort((a, b) => String(b.updated_at ?? "").localeCompare(String(a.updated_at ?? "")));
    return out;
  }

  requireObject(libId, objectId) {
    const object = this.readJson(this.objectPath(libId, objectId), undefined);
    if (object === undefined) {
      throw new WorkbenchError("not-found", `${libId}/${objectId} 不存在（先 list 定位，或 create）`);
    }
    return object;
  }

  createObject(libId, input) {
    const lib = this.library(libId);
    const name = String(input?.name ?? "").trim();
    if (name === "") throw new WorkbenchError("invalid", "name 必填");
    const requestedId = normaliseObjectId(input?.object_id ?? input?.id);
    if (requestedId !== undefined && existsSync(this.objectPath(libId, requestedId))) {
      throw new WorkbenchError("conflict", `对象 ${requestedId} 已存在；覆盖更新请走 archive/update 接口`);
    }
    const objectId = requestedId ?? newId(lib.idPrefix);
    const status = typeof input?.status === "string" ? input.status : lib.statuses[0];
    if (!lib.statuses.includes(status)) {
      throw new WorkbenchError("invalid", `status 必须是 ${lib.statuses.join("/")}`);
    }
    const object = {
      name,
      status,
      current_version: 0,
      created_at: nowIso(),
      updated_at: nowIso()
    };
    for (const key of ["hypothesis", "criteria", "description", "symbol", "tags", "group_id"]) {
      if (input?.[key] !== undefined) object[key] = input[key];
    }
    if (typeof object.tags === "string") object.tags = object.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    this.writeJson(this.objectPath(libId, objectId), object);
    if (lib.autoVersionOnCreate && lib.versioned) {
      const criteria = isPlainObject(input?.criteria_json)
        ? input.criteria_json
        : { summary: String(object.criteria ?? name) };
      this.saveVersion(libId, objectId, {
        parent_version: 0,
        change_note: input?.change_note ?? "初始版本",
        params: input?.params ?? {},
        code: String(input?.code ?? ""),
        criteria_json: criteria
      });
    }
    return { ...this.requireObject(libId, objectId), object_id: objectId, library: libId };
  }

  updateObject(libId, objectId, patch) {
    const lib = this.library(libId);
    const object = this.requireObject(libId, objectId);
    if (patch?.name !== undefined) {
      const name = String(patch.name).trim();
      if (name === "") throw new WorkbenchError("invalid", "name 不能为空");
      object.name = name;
    }
    if (patch?.status !== undefined) {
      if (!lib.statuses.includes(patch.status)) {
        throw new WorkbenchError("invalid", `status 必须是 ${lib.statuses.join("/")}`);
      }
      object.status = patch.status;
    }
    for (const key of ["hypothesis", "criteria", "description", "symbol", "group_id"]) {
      if (patch?.[key] !== undefined) object[key] = patch[key];
    }
    if (patch?.tags !== undefined) {
      object.tags = Array.isArray(patch.tags)
        ? patch.tags
        : String(patch.tags).split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    }
    object.updated_at = nowIso();
    this.writeJson(this.objectPath(libId, objectId), object);
    return { ...object, object_id: objectId, library: libId };
  }

  deleteObject(libId, objectId) {
    this.requireObject(libId, objectId);
    rmSync(this.objectDir(libId, objectId), { recursive: true, force: true });
    return { removed: objectId, library: libId };
  }

  /* ── 版本 ─────────────────────────────────────────────── */
  versions(libId, objectId) {
    const dir = join(this.objectDir(libId, objectId), "versions");
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".json")) continue;
      const version = this.readJson(join(dir, entry), undefined);
      if (version !== undefined) out.push(version);
    }
    out.sort((a, b) => a.version - b.version);
    return out;
  }

  latestVersion(libId, objectId) {
    const list = this.versions(libId, objectId);
    return list.length === 0 ? undefined : list[list.length - 1];
  }

  saveVersion(libId, objectId, payload) {
    const lib = this.library(libId);
    if (!lib.versioned) throw new WorkbenchError("invalid", `${lib.name}不版本化，直接用 wb_report_archive 归档内容`);
    const object = this.requireObject(libId, objectId);
    const parentVersion = typeof payload?.parent_version === "number" ? payload.parent_version : undefined;
    if (parentVersion !== object.current_version) {
      throw new WorkbenchError(
        "version-conflict",
        `版本冲突：parent_version=${parentVersion}，当前是 v${object.current_version}（先 get_latest 读取最新版本再迭代）`
      );
    }
    if (sizeOf(payload?.code) > MAX_CODE) throw new WorkbenchError("too-large", "code 超过 512KB");
    if (sizeOf(payload?.params) > 64 * 1024) throw new WorkbenchError("too-large", "params 超过 64KB");
    const version = object.current_version + 1;
    const record = {
      version,
      parent_version: parentVersion,
      change_note: String(payload?.change_note ?? "").trim(),
      params: payload?.params ?? {},
      created_at: nowIso(),
      ...(payload?.code === undefined ? {} : { code: String(payload.code), code_sha256: sha256(String(payload.code)) }),
      ...(payload?.criteria_json === undefined ? {} : { criteria_json: payload.criteria_json })
    };
    if (record.change_note === "") throw new WorkbenchError("invalid", "change_note 必填（这一版改了什么、为什么）");
    this.writeJson(this.versionPath(libId, objectId, version), record);
    object.current_version = version;
    object.updated_at = nowIso();
    if (libId === "selections" && isPlainObject(payload?.criteria_json) && typeof payload.criteria_json.summary === "string") {
      object.criteria = payload.criteria_json.summary.slice(0, 2000);
    }
    this.writeJson(this.objectPath(libId, objectId), object);
    // 版本产物落盘：代码 → vNNN.py，口径 → vNNN.md
    try {
      const ext = lib.artifactExt ?? "py";
      this.writeArtifact(libId, objectId, `v${String(version).padStart(3, "0")}.${ext}`, this.renderVersionText(lib, object, record));
    } catch {
      /* 产物写失败不影响入库 */
    }
    return { ...record, object_id: objectId, library: libId };
  }

  renderVersionText(lib, object, record) {
    const head = `${lib.name} · ${object.name} · v${record.version}`;
    if (lib.artifactExt === "py") {
      return [
        "# -*- coding: utf-8 -*-",
        `# ${head}`,
        `# 创建时间：${String(record.created_at).slice(0, 19).replace("T", " ")}`,
        `# 改动说明：${record.change_note}`,
        `# 参数：${JSON.stringify(record.params ?? {})}`,
        "",
        String(record.code ?? "")
      ].join("\n");
    }
    return [
      `# ${head}`,
      "",
      `- 创建时间：${String(record.created_at).slice(0, 19).replace("T", " ")}`,
      `- 改动说明：${record.change_note}`,
      `- 口径：${record.criteria_json?.summary ?? object.criteria ?? ""}`,
      "",
      "## 参数",
      "",
      "```json",
      JSON.stringify(record.params ?? {}, null, 2),
      "```",
      ""
    ].join("\n");
  }

  /* ── 运行 ─────────────────────────────────────────────── */
  runs(libId, objectId) {
    const dir = join(this.objectDir(libId, objectId), "runs");
    if (!existsSync(dir)) return [];
    const out = [];
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".json")) continue;
      const run = this.readJson(join(dir, entry), undefined);
      if (run !== undefined) out.push(run);
    }
    out.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
    return out;
  }

  recordRun(libId, objectId, input) {
    const lib = this.library(libId);
    const object = this.requireObject(libId, objectId);
    const version = typeof input?.version === "number" ? input.version : object.current_version;
    if (lib.versioned && (version < 1 || version > object.current_version)) {
      throw new WorkbenchError("invalid", `version 必须是 1..${object.current_version}（先 save_version 落版本，再登记运行）`);
    }
    if (sizeOf(input?.metrics) > 64 * 1024) throw new WorkbenchError("too-large", "metrics 超过 64KB");
    if (sizeOf(input?.picks) > MAX_PAYLOAD) throw new WorkbenchError("too-large", "picks 超过 4MB");
    if (sizeOf(input?.report) > MAX_CONTENT) throw new WorkbenchError("too-large", "report 超过 8MB");
    const runId = newId(lib.runPrefix);
    const run = {
      run_id: runId,
      version,
      ...input,
      created_at: nowIso()
    };
    this.writeJson(this.runPath(libId, objectId, runId), run);
    object.updated_at = nowIso();
    this.writeJson(this.objectPath(libId, objectId), object);
    try {
      this.writeRunArtifacts(libId, objectId, run);
    } catch {
      /* 产物写失败不影响入库 */
    }
    return run;
  }

  writeRunArtifacts(libId, objectId, run) {
    const base = String(run.run_id);
    const picks = Array.isArray(run.picks) ? run.picks : Array.isArray(run.picks?.items) ? run.picks.items : [];
    if (picks.length > 0) this.writeArtifact(libId, objectId, `${base}.csv`, this.toCsv(picks));
    if (typeof run.report === "string" && run.report.trim() !== "") {
      this.writeArtifact(libId, objectId, `${base}.md`, run.report);
    }
    const summary = {
      run_id: base,
      version: run.version,
      trade_date: run.trade_date,
      data_start: run.data_start,
      data_end: run.data_end,
      universe: run.universe,
      rules: run.rules,
      config: run.config,
      metrics: run.metrics,
      created_at: run.created_at
    };
    this.writeArtifact(libId, objectId, `${base}.json`, JSON.stringify(summary, null, 2));
  }

  toCsv(rows) {
    const keys = [];
    for (const row of rows) {
      if (!isPlainObject(row)) continue;
      for (const key of Object.keys(row)) if (!keys.includes(key)) keys.push(key);
    }
    const esc = (value) => {
      if (value === undefined || value === null) return "";
      const text = Array.isArray(value) ? value.join("|") : isPlainObject(value) ? JSON.stringify(value) : String(value);
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [keys.join(",")];
    for (const row of rows) lines.push(keys.map((key) => esc(row[key])).join(","));
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }

  /* ── 产物文件 ─────────────────────────────────────────── */
  writeArtifact(libId, objectId, name, content) {
    const file = safeName(name);
    this.writeText(join(this.filesDir(libId, objectId), file), String(content));
    return { name: file, size: sizeOf(String(content)) };
  }

  /** 已发布到会话工作区的文件映射（name → 相对 cwd 的路径）。 */
  publishedFile(libId, objectId) {
    const saved = this.readJson(join(this.filesDir(libId, objectId), ".published.json"), undefined);
    return isPlainObject(saved) ? saved : {};
  }

  /** 把对象 files/ 下的某个文件复制到会话工作区 <cwd>/reports/，供右侧 Sidebar 预览。 */
  publishArtifact(libId, objectId, name, cwd) {
    const file = safeName(name);
    const src = join(this.filesDir(libId, objectId), file);
    if (!existsSync(src)) return undefined;
    const dir = join(cwd, "reports");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file), readFileSync(src, "utf8"), { mode: 384 });
    const map = this.publishedFile(libId, objectId);
    map[file] = "reports/" + file;
    this.writeJson(join(this.filesDir(libId, objectId), ".published.json"), map);
    return map[file];
  }

  listArtifacts(libId, objectId) {
    this.requireObject(libId, objectId);
    const dir = this.filesDir(libId, objectId);
    if (!existsSync(dir)) return [];
    const published = this.publishedFile(libId, objectId);
    return readdirSync(dir)
      .filter((entry) => !entry.startsWith("."))
      .map((entry) => {
        const full = join(dir, entry);
        const text = readFileSync(full, "utf8");
        const out = { name: entry, size: Buffer.byteLength(text), updated_at: nowIso() };
        if (typeof published[entry] === "string") out.workspace_path = published[entry];
        return out;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  readArtifact(libId, objectId, name) {
    this.requireObject(libId, objectId);
    const file = safeName(name);
    const full = join(this.filesDir(libId, objectId), file);
    if (!existsSync(full)) throw new WorkbenchError("not-found", `文件 ${file} 不存在`);
    const text = readFileSync(full, "utf8");
    if (Buffer.byteLength(text) > MAX_CONTENT) throw new WorkbenchError("too-large", "文件超过 8MB");
    return { name: file, content: text, size: Buffer.byteLength(text) };
  }

  deleteArtifact(libId, objectId, name) {
    this.requireObject(libId, objectId);
    const file = safeName(name);
    const full = join(this.filesDir(libId, objectId), file);
    if (!existsSync(full)) throw new WorkbenchError("not-found", `文件 ${file} 不存在`);
    rmSync(full, { force: true });
    return { removed: file };
  }

  /* ── 分组 ─────────────────────────────────────────────── */
  groups(libId) {
    const lib = this.library(libId);
    if (!lib.groupable) return [];
    const saved = this.readJson(this.groupsFile(libId), undefined);
    if (!isPlainObject(saved) || !Array.isArray(saved.groups)) return [];
    return [...saved.groups].sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }

  saveGroups(libId, groups) {
    this.writeJson(this.groupsFile(libId), { version: 1, groups });
  }

  createGroup(libId, input) {
    const lib = this.library(libId);
    if (!lib.groupable) throw new WorkbenchError("invalid", `${lib.name}未启用分组`);
    const name = String(input?.name ?? "").trim();
    if (name === "") throw new WorkbenchError("invalid", "name 必填");
    const groups = this.groups(libId);
    if (groups.some((g) => g.name === name)) throw new WorkbenchError("conflict", `分组「${name}」已存在`);
    const group = {
      group_id: "g_" + randomBytes(4).toString("hex"),
      name,
      order: typeof input?.order === "number" ? input.order : groups.length + 1,
      color: typeof input?.color === "string" ? input.color : "",
      created_at: nowIso()
    };
    groups.push(group);
    this.saveGroups(libId, groups);
    return group;
  }

  updateGroup(libId, groupId, patch) {
    const groups = this.groups(libId);
    const group = groups.find((g) => g.group_id === groupId);
    if (group === undefined) throw new WorkbenchError("not-found", `分组 ${groupId} 不存在`);
    if (patch?.name !== undefined) {
      const name = String(patch.name).trim();
      if (name === "") throw new WorkbenchError("invalid", "name 不能为空");
      group.name = name;
    }
    if (patch?.order !== undefined && typeof patch.order === "number") group.order = patch.order;
    if (patch?.color !== undefined) group.color = String(patch.color);
    this.saveGroups(libId, groups);
    return group;
  }

  deleteGroup(libId, groupId) {
    const groups = this.groups(libId);
    if (!groups.some((g) => g.group_id === groupId)) throw new WorkbenchError("not-found", `分组 ${groupId} 不存在`);
    this.saveGroups(libId, groups.filter((g) => g.group_id !== groupId));
    // 组内对象回落到「未分组」
    for (const object of this.objects(libId)) {
      if (object.group_id === groupId) this.updateObject(libId, object.object_id, { group_id: "" });
    }
    return { removed: groupId };
  }

  assignGroup(libId, objectId, groupId) {
    if (groupId !== "" && groupId !== undefined) {
      const groups = this.groups(libId);
      if (!groups.some((g) => g.group_id === groupId)) {
        throw new WorkbenchError("not-found", `分组 ${groupId} 不存在`);
      }
    }
    return this.updateObject(libId, objectId, { group_id: groupId ?? "" });
  }

  /* ── 报告归档（非版本化库的入口） ──────────────────────── */
  archiveReport(libId, input) {
    const lib = this.library(libId);
    const title = String(input?.title ?? "").trim();
    if (title === "") throw new WorkbenchError("invalid", "title 必填");
    const content = typeof input?.content === "string" ? input.content : undefined;
    if (sizeOf(content) > MAX_CONTENT) throw new WorkbenchError("too-large", "content 超过 8MB");
    let objectId = normaliseObjectId(input?.object_id);
    if (objectId === undefined || !existsSync(this.objectPath(libId, objectId))) {
      const created = this.createObject(libId, {
        name: title,
        symbol: input?.symbol,
        group_id: input?.group_id,
        object_id: objectId,
        description: input?.report_type
      });
      objectId = created.object_id;
    }
    const object = this.requireObject(libId, objectId);
    const meta = {
      title,
      report_type: String(input?.report_type ?? "report"),
      symbol: input?.symbol ?? null,
      risk_level: input?.risk_level ?? "",
      coverage_status: input?.coverage_status ?? "complete",
      period_start: input?.period_start ?? null,
      period_end: input?.period_end ?? null,
      generated_at: input?.generated_at ?? nowIso(),
      updated_at: nowIso(),
      group_id: input?.group_id ?? object.group_id ?? ""
    };
    if (content !== undefined) {
      const fileName = input?.file_name !== undefined ? safeName(input.file_name) : titleFileName(title);
      this.writeArtifact(libId, objectId, fileName, content);
      meta.content_file = fileName;
      meta.sha256 = sha256(content);
      meta.size_bytes = sizeOf(content);
    }
    const merged = { ...object, ...meta, name: title };
    this.writeJson(this.objectPath(libId, objectId), merged);
    return { ...merged, object_id: objectId, library: libId };
  }
}
