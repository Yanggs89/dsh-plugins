# dsh-plugins — DSH 插件发布库

DeepSeek Harness（DSH）插件发布物存放地。当前收录：

## dsh-invest-workbench（证券投研工作台）

自研投研工作台插件：可自定义库（策略 / 因子 / 选股 / 报告 + 任意新建库）、报告库自定义分组、产物文件落库。与 `dsh-skills-stock` 并存且互不依赖。

### 最新版 0.2.1

- 包体：`yanggs89-dsh-invest-workbench-0.2.1.tgz`（983,184 字节，解包 427 文件 / 3.61 MB）
- SHA-256：`02629f135818d4360d57d0a77d0af6277cf60167ac4943ae387242e5e1242544`
- 签名：Ed25519 分离签名（base64），公钥指纹 `e283e6a6de4825a4a113d2f9417f7ce9a1e53761e3c73c99304e498bd1d442d3`
- 签名时间：2026-12-01（Asia/Shanghai）
- 打包源：`D:\DSH工作区\构建产物\release-0.2.1`

相对 0.2.0 的改动：

| 项 | 说明 |
|---|---|
| HTML → PDF 导出 | 新增导出能力，借本机 Edge/Chrome 无头打印，零外部依赖 |
| 中英文本地化 | 新增 `locale/zh.json`、`locale/en.json`，`exports` 增加 `./locale/*.json` |
| 插件图标 | 新增 `icon.svg`，`exports` 增加 `./icon` |
| 详情文档 | 新增 `docs/DETAIL.md` |


打包时已剔除 `skills/*/.wb-telemetry/` 遥测日志与 `__pycache__`，包内不含任何本机调用记录。

核心库代码变动：`lib/index.js` 10,630 → 16,195 字节，`lib/client.js` 60,446 → 63,779 字节；`lib/store.js`、`lib/tools.js` 未变。

### 历史版本 0.2.0（存档）

- 包体：`dsh-invest-workbench-0.2.0.tgz`（978,392 字节，解包 424 文件 / 3.58 MB）
- SHA-256：`8b05211e49da5ea26eea6112531df93cd21beba33435dc103f1dbe34211c566a`
- 保留原因：需要回退或对比旧行为时可直接取用

### 安装

三种方式任选其一：

```powershell
# 方式 1：GitHub Release 固定直链（推荐，链接不随版本变）
dsh plugin --profile desktop add "https://github.com/Yanggs89/dsh-plugins/releases/latest/download/dsh-invest-workbench-latest.tgz"

# 方式 2：npm（发布后可用）
dsh plugin --profile desktop add @yanggs89/dsh-invest-workbench

# 方式 3：下载包体后本地安装
dsh plugin --profile desktop add "file:<下载路径>\yanggs89-dsh-invest-workbench-0.2.1.tgz"

# 回退到 0.2.0
dsh plugin --profile desktop add "file:<下载路径>\dsh-invest-workbench-0.2.0.tgz"
```

> **包名注意**：npm 上已有一个同名的 `dsh-invest-workbench`，作者和本项目无关（`LinXueyuanStdio/dsh-invest`）。
> 本项目的 npm 包名是 **`@yanggs89/dsh-invest-workbench`**，必须带作用域，否则会装到别人的包。

### 校验（装之前建议做）

```powershell
# 1) 哈希（两个包都在 SHA256SUMS.txt 里）
Get-FileHash .\yanggs89-dsh-invest-workbench-0.2.1.tgz -Algorithm SHA256
# 期望 02629F13...1242544

# 2) 签名（只需本机 Node，公钥和签名文件与包放同目录）
node .\verify-package.mjs verify .\yanggs89-dsh-invest-workbench-0.2.1.tgz . .
# 期望 checksumMatch=true, signatureValid=true
```

`verify-package.mjs` 支持多包清单：按文件名匹配 `SHA256SUMS.txt` 中对应行，不会拿别的版本哈希来对比。

### 签名意味着什么

DSH 自身**没有**插件签名校验机制：`dsh plugin` 只是把参数透传给 pnpm，插件市场索引是明文 JSON。这里的签名只证明「包自打包起未被改动」，不是官方认证；安装器不会拦截未签名或被改过的包，需要安装前自行校验。

私钥仅存本机 `D:\DSH工作区\密钥\dsh-plugin-signing\`，**不在本仓库**；本库只放公钥。

## 文件说明

| 文件 | 作用 |
|---|---|
| `yanggs89-dsh-invest-workbench-0.2.1.tgz` | 最新版插件包本体 |
| `dsh-invest-workbench-0.2.0.tgz` | 历史版本包本体（存档） |
| `*.tgz.sig` | 对应版本的 Ed25519 分离签名 |
| `dsh-plugin-signing.ed25519.pub.pem` | 验签公钥（两版同一把） |
| `SHA256SUMS.txt` | 哈希清单（两版各一行） |
| `SIGNING-INFO.json` | 签名元数据（最新版为主，`previous` 记录历史版本） |
| `verify-package.mjs` | 独立验签脚本（零依赖，只需 Node） |
| `INSTALL.md` | 完整安装 / 校验 / 回滚说明 |
| `PUBLISH.md` | npm 发布流程清单 |
| `dsh-invest-workbench/` | 解包后的目录形态源码（可直接 `file:` 挂载调试） |

## 未包含

`__pycache__`、`.pyc`、`.wb-telemetry`、运行日志、`secrets.env`、`~/.dsh` 下的任何用户运行时数据（库、版本、报告、产物）。
