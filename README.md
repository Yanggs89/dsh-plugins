# dsh-plugins — DSH 插件发布库

DeepSeek Harness（DSH）插件发布物存放地。当前收录：

## dsh-invest-workbench（证券投研工作台）

自研投研工作台插件：可自定义库（策略 / 因子 / 选股 / 报告 + 任意新建库）、报告库自定义分组、产物文件落库。与 `dsh-skills-stock` 并存且互不依赖。

### 最新版 0.2.4

- 包体：`yanggs89-dsh-invest-workbench-0.2.4.tgz`（977,148 字节，427 个文件）
- SHA-256：`bbdce63f3de40d227e9f803701321256cddd1563fa009f76c0e0346657325451`
- 签名：Ed25519 分离签名（base64），公钥指纹 `e283e6a6de4825a4a113d2f9417f7ce9a1e53761e3c73c99304e498bd1d442d3`
- 签名时间：2026-12-16（Asia/Shanghai）
- 源码：本仓库 `dsh-invest-workbench/` 目录（可直接 `file:` 挂载调试）

相对 0.2.3 的改动：

| 项 | 说明 |
|---|---|
| 修复前端面板加载失败 | `lib/client.js` 的 `__ModuleLoader__.load` id 与导出 `name` 改为 `@yanggs89/dsh-invest-workbench`（0.2.3 只修了 `cordis.patch.yml`，前端仍用旧名注册，侧边栏面板不显示） |

0.2.3 的改动（包含在本版中）：

| 项 | 说明 |
|---|---|
| 修复插件服务端加载失败 | `cordis.patch.yml` 里 insert 行的 `name` 改为 `@yanggs89/dsh-invest-workbench` |

0.2.2 的改动（包含在本版中）：

| 项 | 说明 |
|---|---|
| 自定义报告对象 id | `createObject` / `archiveReport` 支持 `object_id`（如 `recap_20261204`、`sentiment_20261204`）：不存在则按该 id 新建，已存在则覆盖更新 |
| 存档文件名 | 默认 = 对象标题 + `.html`（保留 `[]`、`·`、`（）` 等，仅替换 Windows 非法字符）；`wb_report_archive` 新增 `file_name` 参数 |
| 读取兼容 | `wb_report_get` 优先按 `content_file` 读取，旧 `content.html` 仍可读 |
| 回归测试 | 新增 `test/archive-custom-id.test.mjs`（7 例）；补入 `test/pdf-export.test.mjs` |

### 历史版本 0.2.3（存档，前端面板有加载问题）

- 包体：`yanggs89-dsh-invest-workbench-0.2.3.tgz`（977,124 字节，427 个文件）
- SHA-256：`23828d1fdb7493bb0231aaf545c36694556e2326dc709967134158982313efad`
- 说明：已修 `cordis.patch.yml` 的包名，但 `lib/client.js` 的模块注册 id 未改，前端面板无法挂载；请用 0.2.4

### 历史版本 0.2.2（存档，有加载问题）

- 包体：`yanggs89-dsh-invest-workbench-0.2.2.tgz`（977,117 字节，427 个文件）
- SHA-256：`bc8af5242755fcb5135e7eafd3f93fd0bbce8d30d3eff360ae7e6833f6d7259d`
- 说明：`cordis.patch.yml` 的 `name` 仍是旧的无作用域名，scoped 安装后插件加载不出来；请用 0.2.3

### 历史版本 0.2.1（存档）

- 包体：`yanggs89-dsh-invest-workbench-0.2.1.tgz`（983,184 字节，427 个文件）
- SHA-256：`02629f135818d4360d57d0a77d0af6277cf60167ac4943ae387242e5e1242544`
- 改动：HTML → PDF 导出、中英文本地化（`locale/zh.json`、`locale/en.json`）、插件图标 `icon.svg`、详情文档 `docs/DETAIL.md`；包名改为 `@yanggs89/dsh-invest-workbench`
- 保留原因：需要回退或对比旧行为时可直接取用

### 历史版本 0.2.0（存档）

- 包体：`dsh-invest-workbench-0.2.0.tgz`（978,392 字节，424 个文件）
- SHA-256：`8b05211e49da5ea26eea6112531df93cd21beba33435dc103f1dbe34211c566a`
- 保留原因：需要回退或对比旧行为时可直接取用

### 安装

三种方式任选其一：

```powershell
# 方式 1：GitHub Release 固定直链（链接不随版本变；若 Release 页尚未同步到 0.2.4，请先用方式 3 或仓库内 tgz）
dsh plugin --profile desktop add "https://github.com/Yanggs89/dsh-plugins/releases/latest/download/dsh-invest-workbench-latest.tgz"

# 方式 2：npm（发布后可用）
dsh plugin --profile desktop add @yanggs89/dsh-invest-workbench

# 方式 3：下载包体后本地安装
dsh plugin --profile desktop add "file:<下载路径>\yanggs89-dsh-invest-workbench-0.2.4.tgz"

# 回退到 0.2.1 / 0.2.0
dsh plugin --profile desktop add "file:<下载路径>\yanggs89-dsh-invest-workbench-0.2.1.tgz"
dsh plugin --profile desktop add "file:<下载路径>\dsh-invest-workbench-0.2.0.tgz"
```

> **包名注意**：npm 上已有一个同名的 `dsh-invest-workbench`，作者和本项目无关（`LinXueyuanStdio/dsh-invest`）。
> 本项目的 npm 包名是 **`@yanggs89/dsh-invest-workbench`**，必须带作用域，否则会装到别人的包。

### 校验（装之前建议做）

```powershell
# 1) 哈希（五个包都在 SHA256SUMS.txt 里）
Get-FileHash .\yanggs89-dsh-invest-workbench-0.2.4.tgz -Algorithm SHA256
# 期望 BBDCE63F...325451

# 2) 签名（只需本机 Node，公钥和签名文件与包放同目录）
node .\verify-package.mjs verify .\yanggs89-dsh-invest-workbench-0.2.4.tgz . .
# 期望 checksumMatch=true, signatureValid=true
```

`verify-package.mjs` 支持多包清单：按文件名匹配 `SHA256SUMS.txt` 中对应行，不会拿别的版本哈希来对比。

### 签名意味着什么

DSH 自身**没有**插件签名校验机制：`dsh plugin` 只是把参数透传给 pnpm，插件市场索引是明文 JSON。这里的签名只证明「包自打包起未被改动」，不是官方认证；安装器不会拦截未签名或被改过的包，需要安装前自行校验。

私钥仅存本机 `D:\DSH工作区\密钥\dsh-plugin-signing\`，**不在本仓库**；本库只放公钥。

## 投研工作台需要的 API（登录 / Key）

工作台插件本身只需要 **2 个 API Key**；其余内置数据源（腾讯财经、新浪财经、东方财富）免费、无需 Key。本插件不使用红狐、快查、火山方舟、硅基流动的 Key（那些属于 DSH 的其他插件/技能）。

| 服务 | 用途 | 变量名 | 申请 / 控制台 |
|---|---|---|---|
| 问财 OpenAPI | 行情、选股、公告、研报、宏观等大部分技能（`IWENCAI_BASE_URL` 可选，默认 `https://openapi.iwencai.com`） | `IWENCAI_API_KEY` | https://www.iwencai.com/skillhub |
| Tushare Pro | 日线、财务、因子、宏观等数据 | `TUSHARE_TOKEN` | https://tushare.pro/user/token |

填写位置（任选一处，靠前者优先；第二处是旧插件兼容回退）：
- `~/.dsh/dsh-invest-workbench/secrets.env`（推荐），格式 `KEY=VALUE`
- 或 `~/.dsh/dsh-skills-stock/secrets.env`
- 或系统 / 会话环境变量

## 文件说明

| 文件 | 作用 |
|---|---|
| `yanggs89-dsh-invest-workbench-0.2.4.tgz` | 最新版插件包本体 |
| `yanggs89-dsh-invest-workbench-0.2.3.tgz` | 历史版本 0.2.3（存档，前端面板有加载问题） |
| `yanggs89-dsh-invest-workbench-0.2.2.tgz` | 历史版本 0.2.2（存档，有加载问题） |
| `yanggs89-dsh-invest-workbench-0.2.1.tgz` | 历史版本 0.2.1（存档） |
| `dsh-invest-workbench-0.2.0.tgz` | 历史版本 0.2.0（存档） |
| `*.tgz.sig` | 对应版本的 Ed25519 分离签名 |
| `dsh-plugin-signing.ed25519.pub.pem` | 验签公钥（各版同一把） |
| `SHA256SUMS.txt` | 哈希清单（每版一行） |
| `SIGNING-INFO.json` | 签名元数据（最新版为主，`previous` 记录历史版本） |
| `verify-package.mjs` | 独立验签脚本（零依赖，只需 Node） |
| `INSTALL.md` | 完整安装 / 校验 / 回滚说明 |
| `PUBLISH.md` | npm 发布流程清单 |
| `dsh-invest-workbench/` | 目录形态源码（可直接 `file:` 挂载调试） |

## 未包含

`__pycache__`、`.pyc`、`.wb-telemetry`、运行日志、`secrets.env`、`~/.dsh` 下的任何用户运行时数据（库、版本、报告、产物）。
