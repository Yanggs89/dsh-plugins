/**
 * dsh-invest-workbench · agent 工具层（wb_ 前缀，避免与 dsh-skills-stock 的
 * strategy_ / factor_ / selection_ 三套工具重名）。
 *
 * 沿用旧插件生成规则的部分：
 *   - 策略库：save_version 必须给完整 code 快照；运行用 record（rules 原样抄录）
 *   - 因子库：同上，另带 category 与 config
 *   - 选股库：create 自动落 v1，criteria_json.summary 必填；运行带 picks
 *   - 报告库：无版本链，archive 幂等覆盖
 */
import { WorkbenchError } from "./store.js";

const renderJson = (_args, value) => [
  { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }
];

function envelope(error) {
  if (error instanceof WorkbenchError) return { ok: false, error: { code: error.code, message: error.message } };
  return { ok: false, error: { code: "internal", message: error instanceof Error ? error.message : String(error) } };
}

function def(name, description, properties, execute, required = []) {
  return {
    name,
    description,
    parameters: { type: "object", properties, ...(required.length ? { required } : {}) },
    output: { schema: { type: "object" }, render: renderJson },
    timeoutMs: 20000,
    execute: async (args, exec) => {
      try {
        return { ok: true, value: await execute(args ?? {}, exec) };
      } catch (error) {
        return envelope(error);
      }
    }
  };
}

const S = {
  lib: { type: "string", description: "库 id（内置：strategies/factors/selections/reports；自定义库用 wb_library_list 查）" },
  object: { type: "string", description: "对象 id（stg_/fac_/sel_/rpt_ 前缀，或自定义库自己的前缀）" },
  name: { type: "string", description: "名称（≤120 字）" },
  changeNote: { type: "string", description: "本版改动与原因（证伪也要如实写）" },
  parentVersion: { type: "number", description: "基于的当前版本号（乐观锁，必须等于 current_version）" }
};

/** 取工具执行时所在的会话工作目录（不同宿主版本字段可能不同，逐层兜底）。 */
function workspaceCwd(exec) {
  try {
    const session = exec && exec.agent && exec.agent.session;
    if (session && session.header && typeof session.header.cwd === "string" && session.header.cwd.trim() !== "") {
      return session.header.cwd.trim();
    }
    if (exec && typeof exec.cwd === "string" && exec.cwd.trim() !== "") return exec.cwd.trim();
  } catch {
    /* ignore */
  }
  return undefined;
}

function brief(view) {
  const out = { ...view };
  for (const key of ["hypothesis", "criteria", "description"]) {
    if (typeof out[key] === "string" && out[key].length > 160) out[key] = out[key].slice(0, 160) + "\u2026";
  }
  if (out.latest_run !== undefined) {
    const run = out.latest_run;
    out.latest_run = {
      run_id: run.run_id,
      version: run.version,
      created_at: run.created_at,
      trade_date: run.trade_date,
      metrics: run.metrics
    };
  }
  return out;
}

export function workbenchToolDefs(store) {
  return [
    /* ── 库 ───────────────────────────────────────────── */
    def(
      "wb_library_list",
      "列出工作台已注册的全部库（id/名称/是否内置/是否版本化/是否可分组/对象数）。用户问「有哪些库」或要用自定义库前先调这个。",
      {},
      async () => {
        const libs = store.libraries().map((lib) => ({
          ...lib,
          object_count: store.objects(lib.id).length
        }));
        return { ok: true, value: { count: libs.length, libraries: libs } };
      }
    ),
    def(
      "wb_library_create",
      "新建一个自定义库（如「组合库」「事件库」）。创建后即可用 wb_item_create 往里放对象。",
      {
        id: { type: "string", description: "库 id，小写字母开头 2-33 位（如 portfolios）" },
        name: S.name,
        description: { type: "string", description: "这个库存什么" },
        versioned: { type: "boolean", description: "是否带版本链（默认 true；纯归档类库设 false）" },
        groupable: { type: "boolean", description: "是否启用分组（默认 true）" },
        artifact_ext: { type: "string", description: "版本产物扩展名（默认 md，代码类用 py）" },
        order: { type: "number", description: "排序序号" }
      },
      async (args) => ({ ok: true, value: store.createLibrary(args) }),
      ["name"]
    ),
    def(
      "wb_library_update",
      "修改库的名称/排序/描述/是否可分组（内置库也可改名，不可删除）。",
      {
        lib: S.lib,
        name: S.name,
        order: { type: "number", description: "排序序号" },
        description: { type: "string" }
      },
      async (args) => ({ ok: true, value: store.updateLibrary(args.lib, args) }),
      ["lib"]
    ),
    def(
      "wb_library_delete",
      "删除自定义库（内置四库不可删）。库内有对象时需 force=true 才会连带删除。",
      { lib: S.lib, force: { type: "boolean", description: "库内有对象时必填 true" } },
      async (args) => ({ ok: true, value: store.deleteLibrary(args.lib, args.force === true) }),
      ["lib"]
    ),

    /* ── 对象 ─────────────────────────────────────────── */
    def(
      "wb_item_list",
      "列出某个库的全部对象（id/名称/状态/当前版本/最近运行指标/分组）。用户说「继续/改进/对比之前的东西」时从这里定位起点。",
      {
        lib: S.lib,
        group_id: { type: "string", description: "只看某个分组（可选；传空字符串看未分组）" }
      },
      async (args) => {
        let items = store.objects(args.lib).map(brief);
        if (args.group_id !== undefined) {
          items = items.filter((item) => (item.group_id ?? "") === String(args.group_id));
        }
        return { ok: true, value: { library: args.lib, count: items.length, items } };
      },
      ["lib"]
    ),
    def(
      "wb_item_create",
      "在指定库创建一个对象。策略/因子填 hypothesis，选股填 criteria（会自动落 v1），报告类可只填 name。",
      {
        lib: S.lib,
        name: S.name,
        hypothesis: { type: "string", description: "投资/经济学假设（策略与因子）" },
        criteria: { type: "string", description: "一句话口径（选股库）" },
        criteria_json: { type: "object", description: "结构化口径（选股库，summary 必填）" },
        params: { type: "object", description: "初始参数" },
        code: { type: "string", description: "初始代码（版本化代码库可选）" },
        symbol: { type: "string", description: "标的代码（可选）" },
        group_id: { type: "string", description: "所属分组（可选）" },
        tags: { type: "array", items: { type: "string" }, description: "标签" },
        description: { type: "string" }
      },
      async (args) => ({ ok: true, value: store.createObject(args.lib, args) }),
      ["lib", "name"]
    ),
    def(
      "wb_item_get",
      "读取一个对象的完整快照（含全部版本、运行、产物文件清单）。迭代/复用前的取数入口。",
      {
        lib: S.lib,
        object: S.object,
        include_code: { type: "boolean", description: "是否包含版本里的完整代码（默认 false，只给当前版本）" }
      },
      async (args) => {
        const object = store.requireObject(args.lib, args.object);
        const versions = store.versions(args.lib, args.object).map((v) => {
          if (args.include_code === true) return v;
          const { code, ...rest } = v;
          return typeof code === "string" ? { ...rest, code_preview: code.slice(0, 400) } : rest;
        });
        return {
          ok: true,
          value: {
            ...object,
            object_id: args.object,
            library: args.lib,
            versions,
            runs: store.runs(args.lib, args.object),
            artifacts: store.listArtifacts(args.lib, args.object)
          }
        };
      },
      ["lib", "object"]
    ),
    def(
      "wb_item_update",
      "改对象元信息（名称/状态/分组/标签/描述）。不改版本内容。",
      {
        lib: S.lib,
        object: S.object,
        name: S.name,
        status: { type: "string", description: "状态（具体枚举随库而定）" },
        group_id: { type: "string", description: "分组 id（空字符串=未分组）" },
        tags: { type: "array", items: { type: "string" } },
        description: { type: "string" }
      },
      async (args) => ({ ok: true, value: store.updateObject(args.lib, args.object, args) }),
      ["lib", "object"]
    ),
    def(
      "wb_item_delete",
      "删除对象及其全部版本、运行与产物文件（不可撤销，先确认）。",
      { lib: S.lib, object: S.object },
      async (args) => ({ ok: true, value: store.deleteObject(args.lib, args.object) }),
      ["lib", "object"]
    ),

    /* ── 版本 / 运行 ───────────────────────────────────── */
    def(
      "wb_version_save",
      "保存新版本快照。策略/因子必须给完整可执行 code（禁止只留在会话工作区）；选股给 criteria_json（summary 必填）。parent_version 必须等于当前版本。",
      {
        lib: S.lib,
        object: S.object,
        parent_version: S.parentVersion,
        change_note: S.changeNote,
        code: { type: "string", description: "完整代码快照（策略/因子必填）" },
        params: { type: "object", description: "参数字典" },
        criteria_json: { type: "object", description: "结构化选股口径（选股库，summary 必填）" }
      },
      async (args) => ({ ok: true, value: store.saveVersion(args.lib, args.object, args) }),
      ["lib", "object", "parent_version", "change_note"]
    ),
    def(
      "wb_version_list",
      "列出一个对象的版本时间线（不含完整代码，code 给前 400 字预览）。",
      { lib: S.lib, object: S.object },
      async (args) => {
        const versions = store.versions(args.lib, args.object).map((v) => {
          const { code, ...rest } = v;
          return typeof code === "string" ? { ...rest, code_preview: code.slice(0, 400) } : rest;
        });
        return { ok: true, value: { library: args.lib, object_id: args.object, count: versions.length, versions } };
      },
      ["lib", "object"]
    ),
    def(
      "wb_run_record",
      "登记一次运行归档。策略：data_start/data_end/rules/metrics/equity?/trades?；因子：universe/data_start/data_end/config/metrics/ic_series?/layers?；选股：trade_date/universe/rules/metrics/picks?/report?。rules/config 必须原样抄录，否则跨版本对比失效。",
      {
        lib: S.lib,
        object: S.object,
        version: { type: "number", description: "基于的版本号（默认当前版本）" },
        trade_date: { type: "string", description: "基准日 YYYYMMDD（选股）" },
        data_start: { type: "string", description: "数据区间起 YYYYMMDD" },
        data_end: { type: "string", description: "数据区间止 YYYYMMDD" },
        universe: { type: "string", description: "股票池说明" },
        rules: { type: "object", description: "交易/执行规则（原样抄录）" },
        config: { type: "object", description: "检验配置（原样抄录）" },
        metrics: { type: "object", description: "核心指标字典" },
        picks: { type: "array", items: { type: "object" }, description: "命中清单 [{code,name,score,strategies,rank}]" },
        equity: { type: "object", description: "净值曲线（可选）" },
        ic_series: { type: "object", description: "IC 序列（可选）" },
        layers: { type: "object", description: "分层结果（可选）" },
        trades: { type: "object", description: "成交明细（可选）" },
        report: { type: "string", description: "完整 markdown 报告（可选；同时落 <run_id>.md）" }
      },
      async (args) => ({ ok: true, value: store.recordRun(args.lib, args.object, args) }),
      ["lib", "object", "metrics"]
    ),
    def(
      "wb_run_list",
      "列出对象的运行归档（含指标），用于跨版本/跨基准日对比。",
      { lib: S.lib, object: S.object },
      async (args) => ({
        ok: true,
        value: { library: args.lib, object_id: args.object, runs: store.runs(args.lib, args.object) }
      }),
      ["lib", "object"]
    ),

    /* ── 产物文件 ──────────────────────────────────────── */
    def(
      "wb_file_list",
      "列出对象目录 files/ 下的产物文件（代码、清单 CSV、报告 HTML、运行摘要）。",
      { lib: S.lib, object: S.object },
      async (args) => ({
        ok: true,
        value: { library: args.lib, object_id: args.object, files: store.listArtifacts(args.lib, args.object) }
      }),
      ["lib", "object"]
    ),
    def(
      "wb_file_read",
      "读取对象目录下的某个产物文件内容（超过 8MB 拒绝）。",
      { lib: S.lib, object: S.object, name: { type: "string", description: "文件名（不含路径）" } },
      async (args) => ({ ok: true, value: store.readArtifact(args.lib, args.object, args.name) }),
      ["lib", "object", "name"]
    ),
    def(
      "wb_file_write",
      "把文件写进对象目录 files/（报告 HTML、图表、导出表都走这里）。这是三库产物的落盘入口。",
      {
        lib: S.lib,
        object: S.object,
        name: { type: "string", description: "文件名（不含路径，如 report_20261102.html）" },
        content: { type: "string", description: "文件全文" }
      },
      async (args, exec) => {
        const written = store.writeArtifact(args.lib, args.object, args.name, args.content);
        const out = { ...written };
        // 看板类文件（.html）顺手发布到会话工作区，右侧 Sidebar 才能直接预览
        if (/\.html?$/i.test(String(args.name))) {
          const cwd = workspaceCwd(exec);
          if (cwd !== undefined) {
            const rel = store.publishArtifact(args.lib, args.object, args.name, cwd);
            if (rel !== undefined) out.workspace_path = rel;
          }
        }
        return out;
      },
      ["lib", "object", "name", "content"]
    ),

    /* ── 分组 ─────────────────────────────────────────── */
    def(
      "wb_group_list",
      "列出某个库的分组（报告库默认启用）。",
      { lib: S.lib },
      async (args) => ({ ok: true, value: { library: args.lib, groups: store.groups(args.lib) } }),
      ["lib"]
    ),
    def(
      "wb_group_create",
      "新建分组（报告库用来把复盘/情绪/专题分开）。",
      {
        lib: S.lib,
        name: S.name,
        color: { type: "string", description: "颜色（可选，如 #4c6ef5）" },
        order: { type: "number" }
      },
      async (args) => ({ ok: true, value: store.createGroup(args.lib, args) }),
      ["lib", "name"]
    ),
    def(
      "wb_group_update",
      "重命名分组或调整排序。",
      {
        lib: S.lib,
        group_id: { type: "string", description: "分组 id" },
        name: S.name,
        color: { type: "string" },
        order: { type: "number" }
      },
      async (args) => ({ ok: true, value: store.updateGroup(args.lib, args.group_id, args) }),
      ["lib", "group_id"]
    ),
    def(
      "wb_group_delete",
      "删除分组，组内对象回落到「未分组」（不删对象）。",
      { lib: S.lib, group_id: { type: "string" } },
      async (args) => ({ ok: true, value: store.deleteGroup(args.lib, args.group_id) }),
      ["lib", "group_id"]
    ),
    def(
      "wb_group_assign",
      "把对象移到某个分组（group_id 传空字符串=移出分组）。",
      { lib: S.lib, object: S.object, group_id: { type: "string" } },
      async (args) => ({ ok: true, value: store.assignGroup(args.lib, args.object, args.group_id) }),
      ["lib", "object"]
    ),

    /* ── 报告 ─────────────────────────────────────────── */
    def(
      "wb_report_archive",
      "把一份 HTML 看板归档进报告库（或任何 versioned=false 的库）。同 object_id 重复归档是覆盖更新。大文件优先用本地路径由 agent 读文件后传入。",
      {
        title: { type: "string", description: "报告标题" },
        content: { type: "string", description: "HTML 全文" },
        object_id: { type: "string", description: "指定对象 id（如 recap_20261204）：不存在则按此 id 新建，已存在则覆盖更新" },
        file_name: { type: "string", description: "存档文件名（默认取标题，即「标题.html」；如 [复盘] A股大盘复盘 · 2026-12-04（周五）.html）" },
        report_type: { type: "string", description: "类型（recap/sentiment/analysis/screening/backtest…）" },
        symbol: { type: "string", description: "标的代码" },
        group_id: { type: "string", description: "归到哪个分组" },
        risk_level: { type: "string", description: "风险等级（低/中/高）" },
        coverage_status: { type: "string", description: "complete | partial" },
        period_start: { type: "string" },
        period_end: { type: "string" },
        generated_at: { type: "string" },
        lib: { type: "string", description: "归档到哪个库（默认 reports）" }
      },
      async (args) => {
        const libId = typeof args.lib === "string" && args.lib !== "" ? args.lib : "reports";
        const lib = store.library(libId);
        if (lib.versioned) throw new WorkbenchError("invalid", `${lib.name}是版本化库，请用 wb_version_save 落版本`);
        return { ok: true, value: store.archiveReport(libId, args) };
      },
      ["title"]
    ),
    def(
      "wb_report_list",
      "列出报告库（或指定库）的报告，可按分组过滤。",
      {
        lib: { type: "string", description: "库 id（默认 reports）" },
        group_id: { type: "string", description: "只看某个分组（可选）" }
      },
      async (args) => {
        const libId = typeof args.lib === "string" && args.lib !== "" ? args.lib : "reports";
        let items = store.objects(libId).map(brief);
        if (args.group_id !== undefined) {
          items = items.filter((item) => (item.group_id ?? "") === String(args.group_id));
        }
        return { ok: true, value: { library: libId, count: items.length, groups: store.groups(libId), items } };
      }
    ),
    def(
      "wb_report_get",
      "读取单份报告的 meta 与产物文件清单；content=true 时连同 HTML 全文返回（全文较大，只在需要二次加工时用）。",
      {
        lib: { type: "string", description: "库 id（默认 reports）" },
        object: S.object,
        content: { type: "boolean", description: "是否返回 HTML 全文" }
      },
      async (args) => {
        const libId = typeof args.lib === "string" && args.lib !== "" ? args.lib : "reports";
        const object = store.requireObject(libId, args.object);
        const files = store.listArtifacts(libId, args.object);
        const out = { ...object, object_id: args.object, library: libId, files };
        if (args.content === true) {
          const preferred = typeof object.content_file === "string" ? object.content_file : undefined;
          const hit =
            (preferred !== undefined ? files.find((f) => f.name === preferred) : undefined) ??
            files.find((f) => f.name === "content.html") ??
            files.find((f) => f.name.endsWith(".html"));
          if (hit !== undefined) out.content = store.readArtifact(libId, args.object, hit.name).content;
        }
        return { ok: true, value: out };
      },
      ["object"]
    )
  ];
}
