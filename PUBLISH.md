# npm 发布清单 · dsh-invest-workbench

包名 `dsh-invest-workbench`（npm 上未被占用，已查询 2026-11-03）。版本 `0.2.0`。
发布目标：让 realoiyo（9,511）、DSH.SO（10,946）、Awesome（4,389）三家靠 npm 自动抓取的市场收录本插件。

---

## 0. 前提

| 项 | 要求 | 检查命令 |
|---|---|---|
| Node.js | ≥ 20 | `node -v` |
| npm | 随 Node 安装，建议 ≥ 9 | `npm -v` |
| npm 账号 | 需要能登录 | `npm whoami` |
| 网络 | 能访问 registry.npmjs.org | `npm ping` |

> 本机当前 **没有** node/npm：内置 node 在 `D:\应用安装\DSH\resources\runtime\primary-runtime\dependencies\node\bin\node.exe`，不在 PATH；也没有 npm。发布必须在装了 Node.js 的环境执行，或先装 Node.js LTS。

## 1. 登录

```bash
npm login
npm whoami        # 应输出你的 npm 用户名
```

首次发布公开包，建议确认账号已开 2FA（npmjs.com → Account → Two-Factor Authentication）。

## 2. 进入包目录

```bash
cd D:\DSH工作区\build\staging\dsh-invest-workbench
```

这是干净发布源（423 个文件 / 3.58 MB），已剔除 `__pycache__`、`.wb-telemetry`、`.pyc`、`node_modules`、私钥。

## 3. 跑发布前自检

```bash
node scripts/publish-check.mjs
```

预期输出要点：`"pass": true`、`"files": 423`、`"registry": {"state": "name-available"}`、`fails` 与 `warns` 为空。
退出码非 0 就停下，按报错修，不要强行 publish。

## 4. 预览将要发布的文件

```bash
npm pack --dry-run
```

核对两件事：
- 文件数应为 **423**（`package.json` 本身会被计入，实际会显示 424 行左右，以 `npm pack` 汇总的 `total files` 为准）；
- 列表里**不应**出现 `__pycache__`、`.pyc`、`secrets.env`、`*.pem`、`node_modules`、`.git`。

## 5. 发布

```bash
npm publish
```

- `prepublishOnly` 会自动再跑一次 `scripts/publish-check.mjs`，不通过则中止；
- `publishConfig.access = public` 已写入，公开包不需要额外加 `--access public`。

## 6. 发布后验证

```bash
npm view dsh-invest-workbench version dist.tarball
```

再打开 https://www.npmjs.com/package/dsh-invest-workbench 确认页面能打开、README 正常渲染。

## 7. 等市场自动收录

- realoiyo：每 6 小时由 GitHub Actions 重建索引，条件 = npm 上可发现 + `package.json` 含 `dsh.bundle`（本包已满足）；
- DSH.SO / Awesome：同上，抓 npm 索引；
- dshopen：已走人工 issue（`polang233/dsh-plugin-index#219`），与 npm 无关，审核通过即收录。

## 回滚

| 场景 | 操作 |
|---|---|
| 刚发布就想撤（72 小时内） | `npm unpublish dsh-invest-workbench@0.2.0` |
| 已超过 72 小时 | `npm deprecate dsh-invest-workbench@0.2.0 "版本有问题，请用 0.2.1"` |
| 发错版本号 | 改 `package.json` 的 `version` 后重新发布，**不要**复用已发布的版本号 |

## 常见坑

1. **版本号不可复用**：npm 上同一 `name@version` 只能发布一次，改代码必须升版本。
2. **`prepublishOnly` 需要 node 在 PATH**：如果你的 npm 来自某个 node 安装，正常；若用其它方式装的 npm，要确认 `node` 命令可用。
3. **不要在包目录执行 `npm install`**：会生成 `node_modules` 和 `package-lock.json`，虽然不在 `files` 白名单内不会进包，但会污染目录。
4. **中文文件名**：包内 `skills/` 下有中文 md 文件，npm 支持，但发布后建议抽查 1-2 个能否在 unpkg 打开（`https://unpkg.com/dsh-invest-workbench@0.2.0/skills/manifest.json`）。
5. **`files` 白名单**：`lib`、`skills`、`cordis.patch.yml`、`README.md` 四项，改动目录结构后要同步更新，否则新文件不会进包。

---

## 本包当前状态（2026-11-03 自检结果）

```json
{
  "package": "dsh-invest-workbench@0.2.0",
  "files": 423,
  "unpackedBytes": 3758731,
  "unpackedMB": 3.58,
  "registry": { "state": "name-available" },
  "fails": [],
  "warns": [],
  "pass": true
}
```
