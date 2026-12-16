# dsh-invest-workbench 0.2.4 — 插件包交付说明

打包时间：2026-12-16（Asia/Shanghai）
打包源：本仓库 `dsh-invest-workbench/` 源码（`npm pack` 产出）
包格式：npm 兼容 tarball（`.tgz`），DSH 插件安装链路原生支持。

## 一、产物清单

| 文件 | 大小 | 作用 |
|---|---|---|
| `yanggs89-dsh-invest-workbench-0.2.4.tgz` | 977,148 B | 最新版可安装包，427 个文件 |
| `yanggs89-dsh-invest-workbench-0.2.3.tgz` | 977,124 B | 历史版本存档（前端面板有加载问题），427 个文件 |
| `yanggs89-dsh-invest-workbench-0.2.2.tgz` | 977,117 B | 历史版本存档（有加载问题），427 个文件 |
| `yanggs89-dsh-invest-workbench-0.2.1.tgz` | 983,184 B | 历史版本存档，427 个文件 |
| `dsh-invest-workbench-0.2.0.tgz` | 978,392 B | 历史版本存档，424 个文件 |
| `SHA256SUMS.txt` | 五行 | 五个包体各自的 SHA-256 |
| `*.tgz.sig` | 89 B | 对应版本的 Ed25519 分离签名（base64） |
| `dsh-plugin-signing.ed25519.pub.pem` | 113 B | 验签公钥（各版共用） |
| `SIGNING-INFO.json` | — | 签名元数据（最新版为主，`previous` 记录历史版本） |
| `verify-package.mjs` | — | 独立验签/校验脚本（只需本机 Node） |

## 二、安装

在本机（或目标机，需已装 DSH 且有 `dsh` CLI）：

```powershell
# 方式 1：GitHub Release 固定直链（链接不随版本变；若 Release 页尚未同步到 0.2.2，请先用方式 3 或仓库内 tgz）
dsh plugin --profile desktop add "https://github.com/Yanggs89/dsh-plugins/releases/latest/download/dsh-invest-workbench-latest.tgz"

# 方式 2：npm（发布后可用）
dsh plugin --profile desktop add @yanggs89/dsh-invest-workbench

# 方式 3：下载包体后本地安装
dsh plugin --profile desktop add "file:<下载路径>\yanggs89-dsh-invest-workbench-0.2.4.tgz"
```

**包名注意**：npm 上已有一个同名的 `dsh-invest-workbench`，属于 `LinXueyuanStdio/dsh-invest`，与本项目无关。本项目的 npm 包名是 `@yanggs89/dsh-invest-workbench`，不带作用域会装错包。

注意：当前 desktop profile 里 `dsh-invest-workbench` 是通过 `file:D:/DSH工作区/plugins/dsh-invest-workbench` 目录方式装着的。两种 spec 同名，pnpm 会按新 spec 覆盖成 tarball 版本。若想保留目录联动（改源码即生效），不要执行上面的命令。

也可以装到别的 profile：

```powershell
dsh plugin --profile <profile名> add "file:<tgz绝对路径>"
```

## 三、校验（推荐在安装前做）

```powershell
# 1) 哈希比对
Get-FileHash .\yanggs89-dsh-invest-workbench-0.2.4.tgz -Algorithm SHA256
# 期望：BBDCE63F3DE40D227E9F803701321256CDDD1563FA009F76C0E0346657325451

# 2) 签名验签（本机 node 即可，清单含多版时按包名匹配）
node .\verify-package.mjs verify .\yanggs89-dsh-invest-workbench-0.2.4.tgz . .
# 期望输出：checksumMatch=true, signatureValid=true, manifestEntries=5
```

## 四、签名到底意味着什么（重要）

DSH 自身**没有**插件签名校验机制：`dsh plugin` 只是把参数透传给 pnpm，插件市场索引也是明文 JSON（官方文档明确写了「索引没有签名」，装什么由已安装的 manifest 决定）。

因此 Ed25519 签名的作用是：**证明这个 .tgz 自打包起没被改动过**，不是「官方认证」。安装器不会拦一个没签名或被改过的包——需要你自己在装之前跑上面的校验。

签名私钥在本机 `D:\DSH工作区\密钥\dsh-plugin-signing\dsh-plugin-signing.ed25519.pem`，**不要外发**；只发公钥 `.pub.pem`。换了密钥，旧签名就验不过。

## 五、0.2.4 相对 0.2.3 改了什么

| 项 | 说明 |
|---|---|
| 修复前端面板加载失败 | `lib/client.js` 的 `__ModuleLoader__.load` id 与导出 `name` 改为 `@yanggs89/dsh-invest-workbench` |
| 修复服务端加载失败 | `cordis.patch.yml` 的 insert `name` 改为 `@yanggs89/dsh-invest-workbench`，与 scoped 包名一致 |
| 自定义报告对象 id | `createObject` / `archiveReport` 支持 `object_id`（如 `recap_20261204`）：不存在按该 id 新建，已存在覆盖更新 |
| 存档文件名 | 默认 = 对象标题 + `.html`（保留 `[]`、`·`、`（）`，仅替换 Windows 非法字符）；`wb_report_archive` 新增 `file_name` 参数 |
| 读取兼容 | `wb_report_get` 优先按 `content_file` 读取，旧 `content.html` 仍可读 |
| 回归测试 | 新增 `test/archive-custom-id.test.mjs`（7 例）；补入 `test/pdf-export.test.mjs` |

0.2.1 的 PDF 导出、中英文本地化、图标、详情文档保持不变。

## 六、包内不含的东西

- `__pycache__` / `.pyc` / `.wb-telemetry` / 运行日志：已排除，不进包。
- `secrets.env`：本来就在 `~/.dsh/dsh-invest-workbench/`，不在插件目录内，不会被打包。
- 任何 `~/.dsh` 下的用户数据（库、版本、报告、产物文件）：属于运行时数据，不在插件包里。

## 七、回滚

```powershell
# 回退到 0.2.1 / 0.2.0
dsh plugin --profile desktop add "file:<下载路径>\yanggs89-dsh-invest-workbench-0.2.1.tgz"
dsh plugin --profile desktop add "file:<下载路径>\dsh-invest-workbench-0.2.0.tgz"

# 或退回目录方式安装
dsh plugin --profile desktop add "file:D:/DSH工作区/plugins/dsh-invest-workbench"
```

装之前建议先备份 profile：

```powershell
Copy-Item "$env:USERPROFILE\.dsh\profiles\desktop\package.json" "$env:USERPROFILE\.dsh\profiles\desktop\package.json.bak-before-tgz"
Copy-Item "$env:USERPROFILE\.dsh\profiles\desktop\pnpm-lock.yaml" "$env:USERPROFILE\.dsh\profiles\desktop\pnpm-lock.yaml.bak-before-tgz"
```

## 八、已验证

- `npm pack` 产物：427 个文件，关键入口 `package/lib/{index,client,store,tools}.js`、`cordis.patch.yml`、`README.md`、`package.json`、`icon.svg`、`docs/DETAIL.md`、`locale/*.json` 齐全。
- 包体 SHA-256 与 `SHA256SUMS.txt` 一致；Ed25519 验签通过（`checksumMatch=true`、`signatureValid=true`）。
- 0.2.1 / 0.2.0 旧包在同一条清单下同样验签通过，回归无破坏。
- 公钥指纹 `e283e6a6...442d3` 与 0.2.0 一致，确认是同一密钥对续签，未更换密钥。
