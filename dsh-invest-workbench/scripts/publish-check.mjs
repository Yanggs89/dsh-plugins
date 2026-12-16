// npm 发布前自检：包名占用 / 字段完整性 / 将要发布的文件清单 / 禁入文件
// 用法：node scripts/publish-check.mjs [--dir <包目录>] [--no-network]
// 退出码：0 全部通过；1 有致命问题
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const pkgDir = path.resolve(dirIdx >= 0 ? args[dirIdx + 1] : process.cwd());
const noNetwork = args.includes('--no-network');

const fails = [];
const warns = [];
const fail = (m) => fails.push(m);
const warn = (m) => warns.push(m);

const pkgPath = path.join(pkgDir, 'package.json');
if (!fs.existsSync(pkgPath)) {
  console.error('找不到 package.json: ' + pkgPath);
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

// ---------- 1. 必填字段 ----------
const required = ['name', 'version', 'description', 'main', 'license'];
for (const k of required) {
  if (!pkg[k]) fail(`缺少必填字段 ${k}`);
}
if (!/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(pkg.name || '')) fail(`包名不合规: ${pkg.name}`);
if (!/^\d+\.\d+\.\d+/.test(pkg.version || '')) fail(`版本号不合规: ${pkg.version}`);
if (!pkg.dsh?.bundle?.patch) fail('缺少 dsh.bundle.patch —— 市场无法识别为 DSH 插件');
if (!pkg.repository?.url) warn('缺少 repository.url（npm 页面无法回链仓库）');
if (!pkg.author) warn('缺少 author');
if (!pkg.publishConfig?.access) warn('缺少 publishConfig.access（首次发布会默认 private 风险）');

// ---------- 2. 入口文件存在 ----------
const entryChecks = [pkg.main, pkg.dsh?.bundle?.patch];
const flattenExports = (v) => {
  if (typeof v === 'string') entryChecks.push(v);
  else if (v && typeof v === 'object') Object.values(v).forEach(flattenExports);
};
Object.values(pkg.exports || {}).forEach(flattenExports);
for (const rel of entryChecks.filter(Boolean)) {
  const clean = rel.replace(/^\.\//, '');
  if (clean.includes('*')) {
    // 通配符入口（如 ./locale/*.json）：至少要有一个文件匹配
    let hits = [];
    try {
      hits = fs.globSync(clean, { cwd: pkgDir });
    } catch {
      hits = [];
    }
    if (!hits.length) fail(`入口通配符无匹配文件: ${rel}`);
    continue;
  }
  const abs = path.join(pkgDir, clean);
  if (!fs.existsSync(abs)) fail(`入口文件不存在: ${rel}`);
}

// ---------- 3. 按 files 白名单收集将要发布的文件 ----------
const DENY = [
  /(^|[\\/])__pycache__([\\/]|$)/,
  /(^|[\\/])\.wb-telemetry([\\/]|$)/,
  /(^|[\\/])\.git([\\/]|$)/,
  /(^|[\\/])node_modules([\\/]|$)/,
  /(^|[\\/])\.venv([\\/]|$)/,
  /\.pyc$/i,
  /\.pyo$/i,
  /^secrets\.env$/i,
];
const isPrivateKey = (p) => /(?<!\.pub)\.(pem|key)$/i.test(p) && !/\.pub\./i.test(p);

const collected = [];
const walk = (rel) => {
  const abs = path.join(pkgDir, rel);
  const st = fs.statSync(abs);
  if (st.isFile()) {
    collected.push(rel.split(path.sep).join('/'));
    return;
  }
  for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
    walk(path.join(rel, ent.name));
  }
};
const filesField = pkg.files || [];
if (!filesField.length) warn('未声明 files，将按 npm 默认规则打包（容易带上脏文件）');
for (const rel of filesField) {
  if (fs.existsSync(path.join(pkgDir, rel))) walk(rel);
  else fail(`files 中声明的路径不存在: ${rel}`);
}
// npm 总会带上 package.json / README / LICENSE
collected.push('package.json');
for (const extra of ['README.md', 'LICENSE', 'LICENSE.md']) {
  if (fs.existsSync(path.join(pkgDir, extra))) collected.push(extra);
}

const uniq = [...new Set(collected)].sort();
let total = 0;
for (const rel of uniq) {
  const abs = path.join(pkgDir, rel);
  total += fs.statSync(abs).size;
  if (DENY.some((re) => re.test(rel))) fail(`禁入文件会被发布: ${rel}`);
  if (isPrivateKey(rel)) fail(`疑似私钥会被发布: ${rel}`);
}

// ---------- 4. skills 结构（如果声明了） ----------
const skillsDir = path.join(pkgDir, 'skills');
if (fs.existsSync(skillsDir)) {
  const manifest = path.join(skillsDir, 'manifest.json');
  if (!fs.existsSync(manifest)) warn('skills/manifest.json 不存在，技能发现可能失效');
  const top = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (top.length === 0) warn('skills/ 下没有技能目录');
}

// ---------- 5. npm 注册表占用 / 版本冲突 ----------
const repo = {};
if (!noNetwork) {
  try {
    const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}`, {
      headers: { accept: 'application/json' },
    });
    if (r.status === 404) {
      repo.state = 'name-available';
    } else if (r.status === 200) {
      const j = await r.json();
      const versions = Object.keys(j.versions || {});
      repo.state = 'name-taken';
      repo.latest = j['dist-tags']?.latest ?? null;
      repo.versions = versions.length;
      if (versions.includes(pkg.version)) fail(`版本 ${pkg.version} 已存在于 npm，需要先升 version`);
      else warn(`包名已被占用，你将以新版本 ${pkg.version} 发布到既有包（确认 owner 是你）`);
    } else {
      repo.state = `http-${r.status}`;
      warn(`npm registry 返回 ${r.status}，跳过占用检查`);
    }
  } catch (e) {
    repo.state = 'unreachable';
    warn('npm registry 不可达: ' + (e?.message || e));
  }
}

// ---------- 6. 汇总 ----------
const result = {
  package: `${pkg.name}@${pkg.version}`,
  dir: pkgDir,
  files: uniq.length,
  unpackedBytes: total,
  unpackedMB: +(total / 1048576).toFixed(2),
  largest: uniq
    .map((rel) => ({ rel, size: fs.statSync(path.join(pkgDir, rel)).size }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 5),
  registry: repo,
  fails,
  warns,
  pass: fails.length === 0,
};
console.log(JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);
