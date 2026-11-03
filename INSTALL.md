# dsh-invest-workbench 0.2.0 — 插件包交付说明

打包时间：2026-11-04（Asia/Shanghai）
打包源：`D:\DSH工作区\plugins\dsh-invest-workbench`
包格式：npm 兼容 tarball（`.tgz`），DSH 插件安装链路原生支持。

## 一、产物清单

| 文件 | 大小 | 作用 |
|---|---|---|
| `dsh-invest-workbench-0.2.0.tgz` | 978,392 B | 可安装的插件包本体，423 个文件 / 3.58 MB 解包后 |
| `SHA256SUMS.txt` | 97 B | 包体 SHA-256 校验和 |
| `dsh-invest-workbench-0.2.0.tgz.sig` | 89 B | Ed25519 分离签名（base64） |
| `dsh-plugin-signing.ed25519.pub.pem` | 113 B | 验签公钥 |
| `SIGNING-INFO.json` | 568 B | 签名元数据（算法、时间、公钥指纹） |
| `verify-package.mjs` | — | 独立验签/校验脚本（只需本机 Node） |

## 二、安装

在本机（或目标机，需已装 DSH 且有 `dsh` CLI）：

```powershell
dsh plugin --profile desktop add "file:D:\DSH工作区\dist\dsh-invest-workbench-0.2.0.tgz"
```

注意：当前 desktop profile 里 `dsh-invest-workbench` 是通过 `file:D:/DSH工作区/plugins/dsh-invest-workbench` 目录方式装着的。两种 spec 同名，pnpm 会按新 spec 覆盖成 tarball 版本。若想保留目录联动（改源码即生效），不要执行上面的命令。

也可以装到别的 profile：

```powershell
dsh plugin --profile <profile名> add "file:<tgz绝对路径>"
```

## 三、校验（推荐在安装前做）

```powershell
# 1) 哈希比对
Get-FileHash .\dsh-invest-workbench-0.2.0.tgz -Algorithm SHA256
# 期望：8B05211E49DA5EA26EEA6112531DF93CD21BEBA33435DC103F1DBE34211C566A

# 2) 签名验签（本机 node 即可）
node .\verify-package.mjs verify .\dsh-invest-workbench-0.2.0.tgz . .
# 期望输出：checksumMatch=true, signatureValid=true
```

## 四、签名到底意味着什么（重要）

DSH 自身**没有**插件签名校验机制：`dsh plugin` 只是把参数透传给 pnpm，插件市场索引也是明文 JSON（官方文档明确写了「索引没有签名」，装什么由已安装的 manifest 决定）。

因此这次的 Ed25519 签名作用是：**证明这个 .tgz 自打包起没被改动过**，不是「官方认证」。安装器不会拦一个没签名或被改过的包——需要你自己在装之前跑上面的校验。

签名私钥在本机 `D:\DSH工作区\keys\dsh-plugin-signing\dsh-plugin-signing.ed25519.pem`，**不要外发**；只发公钥 `.pub.pem`。换了密钥，旧签名就验不过。

## 五、包内不含的东西

- `__pycache__` / `.pyc` / `.wb-telemetry` / 运行日志：已排除（源目录里 72 个缓存文件、1.43 MB，不进包）。
- `secrets.env`：本来就在 `~/.dsh/dsh-invest-workbench/`，不在插件目录内，不会被打包。
- 任何 `~/.dsh` 下的用户数据（库、版本、报告、产物文件）：属于运行时数据，不在插件包里。

## 六、回滚

```powershell
# 退回目录方式安装
dsh plugin --profile desktop add "file:D:/DSH工作区/plugins/dsh-invest-workbench"
```

装之前建议先备份 profile：

```powershell
Copy-Item "$env:USERPROFILE\.dsh\profiles\desktop\package.json" "$env:USERPROFILE\.dsh\profiles\desktop\package.json.bak-before-tgz"
Copy-Item "$env:USERPROFILE\.dsh\profiles\desktop\pnpm-lock.yaml" "$env:USERPROFILE\.dsh\profiles\desktop\pnpm-lock.yaml.bak-before-tgz"
```

## 七、已验证

- `pnpm pack` 产物：423 条目，全部为文件；关键入口 `package/lib/{index,client,store,tools}.js`、`cordis.patch.yml`、`README.md`、`package.json` 齐全。
- 隔离目录 `pnpm add file:./pkg.tgz` 实装成功（exit 0，664ms），落地 423 文件 / 3.58 MB，与打包源一致。
- 四个入口模块 `node --check` 全部通过（exit 0）。
- SHA-256 与 Ed25519 验签均通过。
