# npm 发布清单 · @yanggs89/dsh-invest-workbench

**包名带作用域**：`@yanggs89/dsh-invest-workbench`。目标版本 `0.2.1`（尚未发布）。

> ⚠️ 为什么不叫 `dsh-invest-workbench`：npm 上这个名字已被 `LinXueyuanStdio`（兮尘）占用，仓库是 `LinXueyuanStdio/dsh-invest`，与本项目无关。**不带作用域会装到别人的包上。**

发布目标：让 realoiyo（9,511）、DSH.SO（10,946）、Awesome（4,389）三家靠 npm 自动抓取的市场收录本插件。

---

## 0. 前提

| 项 | 要求 | 检查命令 |
|---|---|---|
| Node.js | ≥ 20 | `node -v` |
| pnpm | ≥ 9 | `pnpm -v` |
| npm 账号 | **需新注册**，用户名必须是 `yanggs89` 才能占用 `@yanggs89` 作用域 | `pnpm whoami` |
| 网络 | 能访问 registry.npmjs.org（本机实测直连可用） | `curl -s -o NUL -w "%{http_code}" https://registry.npmjs.org/` |

> 本机 **没有** node/npm 在 PATH。内置 node 在
> `D:\应用安装\DSH\DSH安装包\resources\runtime\primary-runtime\dependencies\node\bin\node.exe`，
> pnpm 在同级 `pnpm\bin\pnpm.cjs`。调用方式：`& <node.exe> <pnpm.cjs> <子命令>`。

## 1. 注册账号（只能你本人操作）

1. 打开 https://www.npmjs.com/signup
2. **用户名填 `yanggs89`**（小写）。如果被占用，作用域 `@yanggs89` 就用不了，得换名并同步改 `package.json`。
3. 邮箱验证完成后，建议在 Account → Two-Factor Authentication 开启 2FA。

## 2. 登录

```powershell
& "$node" "$pnpm" login
```

交互式输入用户名 / 密码 / 邮箱（或一次性验证码）。**密码不要发给我，也不要写进任何文件。**

登录成功后 `~/.npmrc` 会写入认证 token，核验：

```powershell
& "$node" "$pnpm" whoami     # 应输出 yanggs89
```

## 3. 进入包目录

```powershell
cd "D:\DSH证券\.dsh-publish\repo-20261201\dsh-invest-workbench"
```

目录形态源码与发布的 tgz 内容一致（427 个文件 / 3.61 MB），已剔除 `__pycache__`、`.wb-telemetry`、`.pyc`、`node_modules`、私钥。

## 4. 跑发布前自检

```powershell
& "$node" scripts/publish-check.mjs
```

预期：`"pass": true`、`"files": 427`、`"fails": []`。

> 「包名已被占用」这条 warn 已不适用：改名后是 scoped 包，不再和 `dsh-invest-workbench` 冲突。若仍出现同名冲突提示，说明 `package.json` 的 `name` 又被改回无作用域了。

## 5. 预览将要发布的文件

```powershell
& "$node" "$pnpm" pack --dry-run
```

核对：
- 文件数 **427**；
- 不出现 `__pycache__`、`.pyc`、`.wb-telemetry`、`secrets.env`、`*.pem`、`node_modules`、`.git`。

## 6. 发布

```powershell
& "$node" "$pnpm" publish --access public --no-git-checks
```

- `publishConfig.access = public` 已写入，理论上不带 `--access public` 也行，显式加上更保险；
- `--no-git-checks` 避免因工作区有未提交改动而中止；
- 若 `prepublishOnly` 触发，会再跑一次 `publish-check.mjs`，不通过则中止；
- 首次发布 scoped 包会自动创建 `@yanggs89` 作用域并归属当前账号。

## 7. 发布后验证

```powershell
# 版本与 tarball 地址
curl.exe -s https://registry.npmjs.org/@yanggs89%2Fdsh-invest-workbench

# 能否被 DSH 装
& <dsh.cmd> plugin --profile <新起的临时profile> add @yanggs89/dsh-invest-workbench
```

再打开 https://www.npmjs.com/package/@yanggs89/dsh-invest-workbench 确认页面能开、README 正常渲染。

## 8. 等市场自动收录

- realoiyo：每 6 小时由 GitHub Actions 重建索引，条件 = npm 上可发现 + `package.json` 含 `dsh.bundle`（本包已满足）；
- DSH.SO / Awesome：同上，抓 npm 索引；
- dshopen：已走人工 issue（`polang233/dsh-plugin-index#219`），与 npm 无关，审核通过即收录。

## 回滚

| 场景 | 操作 |
|---|---|
| 刚发布就想撤（72 小时内） | `npm unpublish @yanggs89/dsh-invest-workbench@0.2.1` |
| 已超过 72 小时 | `npm deprecate @yanggs89/dsh-invest-workbench@0.2.1 "版本有问题，请用 0.2.2"` |
| 发错版本号 | 改 `package.json` 的 `version` 后重新发布，**不要**复用已发布的版本号 |

## 常见坑

1. **版本号不可复用**：同一 `name@version` 只能发布一次，改代码必须升版本。
2. **作用域名必须与账号名一致**：账号不是 `yanggs89` 就占不到 `@yanggs89`。
3. **`prepublishOnly` 需要 node 在 PATH**：本机用 `& <node.exe> <pnpm.cjs>` 调用时，`node` 不在 PATH 会导致该脚本起不来；必要时先把 node 目录临时加进 `PATH`。
4. **不要在包目录执行 `pnpm install`**：会生成 `node_modules`，虽有 `files` 白名单兜底，但会拖慢打包。
5. **别把私钥打进包**：`D:\DSH工作区\密钥\dsh-plugin-signing\*.pem` 不在包目录内，但重打包前建议扫一眼。
