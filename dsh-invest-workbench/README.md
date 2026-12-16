# dsh-invest-workbench

自研的 DSH 投研工作台插件，与 `dsh-skills-stock` **并存兼容**：各自的 RPC 通道、工具前缀、数据根、侧边栏面板，零 import 耦合，删任一不影响另一个。

## 与旧插件的差异

| 维度 | dsh-skills-stock（原设计） | dsh-invest-workbench（本插件） |
|---|---|---|
| 库结构 | 写死四张表 | `libraries.json` 注册表，内置四库 + 可自定义新建 |
| 三库产物 | 只有元数据 JSON | 每个对象带 `files/`，版本源码 / 命中清单 / 看板同目录 |
| 报告库 | 所有看板统一入口，无分组 | 只放不挂在对象上的纵向研究，支持自定义分组 |
| 工具名 | `strategy_*` / `factor_*` / `selection_*` / `report_*` | `wb_*` |
| RPC | `/dsh-skills-stock` | `/dsh-invest-workbench` |
| 数据根 | `<home>/dsh-skills-stock` | `<home>/dsh-invest-workbench` |
| 面板 | `kstock` 工作台 | 「投研工作台 2」 |

## 内置库

| id | 名称 | 版本化 | 可分组 | 产物 |
|---|---|---|---|---|
| `strategies` | 策略库 | ✔ | ✔ | `vNNN.py` + 运行 json |
| `factors` | 因子库 | ✔ | ✔ | `vNNN.py` + 运行 json |
| `selections` | 选股库 | ✔（create 自动 v1） | ✔ | `vNNN.md` + `runId.csv` + 运行 json |
| `reports` | 报告库 | ✘ | ✔ | `content.html` |

## 工具（24 个，`wb_` 前缀）

- 库：`wb_library_list` / `wb_library_create` / `wb_library_update` / `wb_library_delete`
- 对象：`wb_item_list` / `wb_item_create` / `wb_item_get` / `wb_item_update` / `wb_item_delete`
- 版本运行：`wb_version_save` / `wb_version_list` / `wb_run_record` / `wb_run_list`
- 产物文件：`wb_file_list` / `wb_file_read` / `wb_file_write`
- 分组：`wb_group_list` / `wb_group_create` / `wb_group_update` / `wb_group_delete` / `wb_group_assign`
- 报告：`wb_report_archive` / `wb_report_list` / `wb_report_get`

## 归档纪律

1. 策略 / 因子 / 选股的产物只进这三个库（`wb_file_write` 落对象 `files/`）；
2. 报告库只放复盘 / 情绪 / 专题 / 索引这类不挂在具体对象上的研究；
3. 要新库（组合库、事件库）就用 `wb_library_create`，不要硬塞进现有四库。

## 面板功能（2026-11-02 增补）

- **＋ 新建研究任务**：每个库顶部。点一下把任务指令投递进当前会话并自动发送（说明用哪些 `wb_*` 工具、文件写进对象 `files/`、不许进报告库）。
- **重跑本版本**：详情页顶部重跑当前最新版本；版本时间线每行另有「重跑」，重跑指定版本。投递文本带 `object_id` 与版本号，并声明「不要改动版本内容」。
- **文件区**：对象 `files/` 下的文件直接列出（`.html` 打开、其余下载），界面统一叫「文件」。
- 投递链路：`sessions.list.getSnapshot().current` → `shell.setDraft` → `shell.submit`；拿不到会话降级写剪贴板，拿不到 bridge 弹红条，不静默。

## 看板集成（2026-11-03 验收）

- 写 `.html` 时自动发布到会话工作区 `reports/<objectId>__<原名>.html`，并在对象 `files/.published.json` 里记映射。
- `listArtifacts` 对已发布文件返回 `workspace_path`；前端点「打开」走 `ctx.sidebarRight.openResource("dsh-resource://file/session/<sid>/<relPath>")`，在 DSH 右侧 Sidebar 内嵌渲染，失败才回退 Blob + 新窗口。
- 实测：7 个对象有发布映射，`wb_file_list` 返回 `workspace_path`，工作区 `reports/` 下 15 个 HTML。

## 依赖与边界（重要）

- **看板打开方式（2026-11-03 改）**：不再依赖宿主侧栏 API，改为**面板内嵌 iframe** 渲染。点「打开」→ `file.read` 取 HTML → `widenBoardHtml()` 放宽容器宽度 → iframe `srcDoc` 显示；右上角浮动「✕ 关闭」+ 预览头「关闭预览」两个出口。宿主侧栏代码保留但不再是主路径。
- **凭据自包含（2026-11-03 新增）**：`kk_common/credentials.py` 按序查找 `$DSH_INVEST_HOME/secrets.env` → `~/.dsh/dsh-invest-workbench/secrets.env`（已复制，6 密钥齐全）→ `~/.dsh/dsh-skills-stock/secrets.env`（兼容回退），由 `kk_common/__init__.py` 在导入任何客户端前自动注入环境变量。查状态：`python -m kk_common.credentials`。
- **Tushare 账号权限**：`index_daily` 限 1 次/小时、`fund_daily` 无权限。ETF 回测只能用本地缓存 `data/etf_*.json`。
- **回测只接了 3 个技能**：factor-research / strategy-research / selection-strategies。其余技能受限于数据源：可转债/期货日线在 Tushare 需更高积分、问财不认期货合约代码，没有可用价格面板就无法回测。
- **降级链（2026-11-03 完成）**：58 个接口 **active 7 / planned 0 / single 51**。可降级的 7 个是 `daily`、`index_daily`、`index_basic`、`fund_daily`、`weekly`、`monthly`、`moneyflow`；其余 51 个经实测问财无法等价替代（期货合约、财务科目、龙虎榜回溯、整表类），已明确降为单源并在 `wencai_adapter.NO_WENCAI_FALLBACK` 里写明每个接口的原因。
- **资金流的限制**：问财区间查询返回的是**累计值**（`主力资金流向[起-止]`），无法拆成逐日序列，因此 `moneyflow` 降级走逐日查询，单次最多 30 天（`MONEYFLOW_MAX_DAYS`），超出直接报错。

## 需要的 API / 凭据

本插件技能只需要 **2 个 API Key**：

| 服务 | 用途 | 变量名 | 申请 / 控制台 |
|---|---|---|---|
| 问财 OpenAPI | 行情、选股、公告、研报、宏观等大部分技能（`IWENCAI_BASE_URL` 可选，默认 `https://openapi.iwencai.com`） | `IWENCAI_API_KEY` | https://www.iwencai.com/skillhub |
| Tushare Pro | 日线、财务、因子、宏观等数据 | `TUSHARE_TOKEN` | https://tushare.pro/user/token |

免费、无需 Key 的数据源：腾讯财经、新浪财经、东方财富。红狐、快查、火山方舟、硅基流动的 Key 不由本插件使用。

凭据读取顺序：`$DSH_INVEST_HOME/secrets.env` → `~/.dsh/dsh-invest-workbench/secrets.env`（推荐）→ `~/.dsh/dsh-skills-stock/secrets.env`（旧插件兼容）→ 已有环境变量。

## 技能可用性（2026-11-03 冒烟）

`python scripts/skill_smoke.py` 扫描全部技能：**28 个有脚本的技能全部通过**（语法 + 依赖），**12 个是纯编排手册**（无脚本，靠调度其他技能）。报告落 `reports/技能冒烟报告.md`。

## 自测

```bash
node scripts/test_workbench_store.mjs        # 数据层 11 条
node scripts/test_workbench_apply.mjs        # 插件入口 + 41 技能 + 24 工具
node logs/wb-smoke.mjs                       # 面板 19 个场景（headless）
python scripts/test_datahub.py               # 限流/统计/注册表 9 条
python scripts/test_board_kit.py             # 看板交互层 9 条
python scripts/test_backtest.py              # 回测引擎 10 条
python scripts/test_backtest_adapters.py     # 三技能接入 12 条
```

全绿标准：11 + 12 + 19 + 9 + 9 + 10 + 12 = 82 项。

## 版本变更

### 0.2.0（2026-11-03）

本轮加固，10 处代码改动，全量自测 82 项仍全绿。

**看板**
- 9 个有时维度的看板注入沪深300 965 个交易日作为「市场背景」，区间切换实测可用（965 → 近1月 21 点）。区块内明确标注这不是看板主体结论数据。
- 修 board_kit 两个 bug：① 初始化改为 DOMContentLoaded 调度（原先 IIFE 立即执行，扫不到排在 script 之后的区块）；② timeline 的 spec 必须传 {labels:[], series:[{values:[]}]}，传 points:[[date,val]] 会被静默过滤。
- 面板内嵌 iframe 预览 + 吸顶头部 + 双关闭入口（✕ 浮动 + 「关闭预览」）。

### 数据源扩充：腾讯财经（2026-11-03 追加）

Tushare 账号空率偏高（58 次调用 39 次空表），新增**腾讯财经公开 K 线**作为行情类兜底，无需密钥、无需积分。

- 新模块 kk_common/tencent_adapter.py：etch_daily / etch_weekly / etch_monthly / etch_fund_daily / etch_index_daily
- 接入 5 个接口的降级链，均为 	ushare → wencai → tencent：
  daily、weekly、monthly、und_daily、index_daily（另 pro_bar 为 	ushare → tencent）
- 实测（2026-10-01 ~ 11-03）：个股 600519 19 行 / ETF 512800 19 行 / 指数 000300 19 行 / 周线 5 行，收盘价与日期均正常
- **局限**：只有前复权（qfq），与 Tushare 原始价不同，跨源比较前须确认复权口径；腾讯不提供成交额（amount），该列留空而不编造

同时修掉一个隐性 bug：CHAINS 字典里 daily/weekly/monthly/und_daily/index_daily 各被定义了两次，后定义静默覆盖前面，导致新增的 	encent 一直不生效。重复键已清除。

**数据**
- 新增 eastmoney_adapter（无需密钥）：moneyflow 降级链变 	ushare → wencai → eastmoney 三级。
- moneyflow 单位统一为**万元**（问财原返回元）；三家「主力」口径不同，实测同日问财 13.29 亿 vs 东财 4.29 亿，代码注释已写明不可直接比较。

**凭据**
- 新增 credentials.py：按 $DSH_INVEST_HOME → <home>/dsh-invest-workbench/ → <home>/dsh-skills-stock/ 查找，空值也覆盖。
- 15 个自带 HTTP 实现的技能脚本注入统一凭据加载。
- 修 4 个「先读凭据、后加载凭据」的顺序 bug：etf_analyzer / cb_data / analyze_weekly_cb / run_multi_factor。

**可观测**
- skill_health_report.py 扫 4 类遥测位置汇总；真实技能样本从 4 条增加到 30 条。
- 每日 09:10 由计划任务 DSH-SkillHealth 自动跑，日志写 logs/skill-health.log。
- 限流并发验证：max_concurrent=4，8 并发实测 1.8x（预期 2.0x），按设计生效。

**已知边界**
- Tushare 账号空率 67%（58 次调用 39 次空表），moneyflow 67%、fund_basic/fund_daily、财务三表 100% 无权限。
- 可转债/期货/期权回测仍缺价格面板（Tushare 无权限、问财不认期货合约码）。
- 面板交互仅在 headless 场景 + 静态样式渲染验证，未做真机点击验收。

### 0.1.0

初始版本：四库 + 报告分组 + 24 个 wb_* 工具 + 41 技能 + 面板。

### 数据源扩充第二轮（2026-11-03 深夜）

降级链覆盖从 **active 9 / single 49** 提升到 **active 18 / single 40**。

新增 9 个免费兜底（全部东财 datacenter / push2）：
- 财务：income、alancesheet、cashflow、ina_indicator、dividend（Tushare 账号 100% 无权限）
- 榜单：	op_list（龙虎榜）
- 资金：hsgt（沪深港通）—— **口径注意：东财给的是成交额，Tushare 是净买入额，不可直接替代**
- 基金：und_basic（场内 ETF/LOF 1375 只）、und_nav（历史单位净值/累计净值）

实测样本：茅台 2026Q3 营收 1332.8 亿 / 归母净利 644.7 亿 / ROE 24.47%；500ETF 净值 0.895、累计 3.468。

仍未覆盖的 40 个 single 中，**约 30 个是免费源客观不提供**：期权（opt_basic/opt_daily）、分钟线（stk_mins）、筹码（cyq_chips）、卖方预期（report_rc）、机构调研（stk_surv）、Shibor 系列、期货会员持仓（fut_holding/fut_wm）等。

## 防静默失败（护栏，2026-11-03 深夜）

今晚修的 9 个 bug 里，3 个属于「跑完、不报错、结果是错的」。这类比崩溃危险，因此加了四道护栏：

| 护栏 | 位置 | 作用 |
|---|---|---|
| AllSourcesFailed + 严格模式 | allback.fetch(raise_on_all_failed=True) | 所有源都失败时**抛错**，而不是返回空表。网关已默认启用。这样限流/无权限不会再伪装成「该接口没数据」 |
| ssert_backtest_sane | acktest_adapters | 回测出口断言：净值无波动、平均仓位为 0、样本过短 → 抛错。专防「静默空仓」 |
| preflight(endpoints) | allback | 跑技能前先查依赖接口有无可用源，提前拦住「跑完返回空清单」 |
| caliber_note(...) | allback | 生成标准口径标注（数据源/复权/样本域），强制每份产物能自证来源 |

配套测试 scripts/test_guardrails.py（8 条）：CHAINS 重复键、严格/宽松模式、回测三种异常、preflight 正反例。

**注意**：allback.fetch 默认仍是宽松模式（向后兼容），只有 gateway 传了严格标志。如果你自己写脚本直调 allback.fetch，想要严格行为需显式传参。
