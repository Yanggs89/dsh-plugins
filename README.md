# dsh-plugins — DSH 插件发布库

DeepSeek Harness（DSH）插件发布物存放地。当前收录：

## dsh-invest-workbench（证券投研工作台）

自研投研工作台插件：可自定义库（策略 / 因子 / 选股 / 报告 + 任意新建库）、报告库自定义分组、产物文件落库。与 `dsh-skills-stock` 并存且互不依赖。

- 版本：**0.2.0**
- 包体：`dsh-invest-workbench-0.2.0.tgz`（978,392 字节，解包 423 文件 / 3.58 MB）
- SHA-256：`8b05211e49da5ea26eea6112531df93cd21beba33435dc103f1dbe34211c566a`
- 签名：Ed25519 分离签名（基 64），公钥指纹 `e283e6a6de4825a4a113d2f9417f7ce9a1e53761e3c73c99304e498bd1d442d3`
- 打包源：`D:\DSH工作区\plugins\dsh-invest-workbench`

### 安装

```powershell
dsh plugin --profile desktop add "file:<下载路径>\dsh-invest-workbench-0.2.0.tgz"
```

### 校验（装之前建议做）

```powershell
# 1) 哈希
Get-FileHash .\dsh-invest-workbench-0.2.0.tgz -Algorithm SHA256
# 期望 8B05211E...34211C566A

# 2) 签名（只需本机 Node，公钥和签名文件与包放同目录）
node .\verify-package.mjs verify .\dsh-invest-workbench-0.2.0.tgz . .
# 期望 checksumMatch=true, signatureValid=true
```

### 签名意味着什么

DSH 自身**没有**插件签名校验机制：`dsh plugin` 只是把参数透传给 pnpm，插件市场索引是明文 JSON。这里的签名只证明「包自打包起未被改动」，不是官方认证；安装器不会拦截未签名或被改过的包，需要安装前自行校验。

私钥仅存本机 `D:\DSH工作区\keys\dsh-plugin-signing\`，**不在本仓库**；本库只放公钥。

## 文件说明

| 文件 | 作用 |
|---|---|
| `dsh-invest-workbench-0.2.0.tgz` | 插件包本体 |
| `dsh-invest-workbench-0.2.0.tgz.sig` | Ed25519 分离签名 |
| `dsh-plugin-signing.ed25519.pub.pem` | 验签公钥 |
| `SHA256SUMS.txt` | 哈希清单 |
| `SIGNING-INFO.json` | 签名元数据 |
| `verify-package.mjs` | 独立验签脚本（零依赖，只需 Node） |
| `INSTALL.md` | 完整安装 / 校验 / 回滚说明 |

## 未包含

`__pycache__`、`.pyc`、`.wb-telemetry`、运行日志、`secrets.env`、`~/.dsh` 下的任何用户运行时数据（库、版本、报告、产物）。
