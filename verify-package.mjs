// 给插件包做完整性清单 + Ed25519 分离签名
// 用法：
//   node sign_package.mjs sign   <tgz> <outDir> <keyDir>
//   node sign_package.mjs verify <tgz> <outDir> <keyDir>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const [mode, tgz, outDir, keyDir] = process.argv.slice(2);
if (!mode || !tgz || !outDir || !keyDir) {
  console.error('用法: node sign_package.mjs <sign|verify> <tgz> <outDir> <keyDir>');
  process.exit(2);
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const privPath = path.join(keyDir, 'dsh-plugin-signing.ed25519.pem');
const pubPath = path.join(keyDir, 'dsh-plugin-signing.ed25519.pub.pem');
const sigPath = path.join(outDir, path.basename(tgz) + '.sig');
const sumPath = path.join(outDir, 'SHA256SUMS.txt');
const manifestPath = path.join(outDir, 'SIGNING-INFO.json');

if (mode === 'sign') {
  fs.mkdirSync(keyDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  let privKey, pubKey, created = false;
  if (fs.existsSync(privPath) && fs.existsSync(pubPath)) {
    privKey = crypto.createPrivateKey(fs.readFileSync(privPath));
    pubKey = crypto.createPublicKey(fs.readFileSync(pubPath));
  } else {
    const pair = crypto.generateKeyPairSync('ed25519');
    privKey = pair.privateKey;
    pubKey = pair.publicKey;
    fs.writeFileSync(privPath, privKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
    fs.writeFileSync(pubPath, pubKey.export({ format: 'pem', type: 'spki' }));
    created = true;
  }

  const digest = sha256(tgz);
  const sig = crypto.sign(null, fs.readFileSync(tgz), privKey).toString('base64');
  fs.writeFileSync(sigPath, sig + '\n', 'utf8');
  fs.writeFileSync(sumPath, `${digest}  ${path.basename(tgz)}\n`, 'utf8');

  const info = {
    package: path.basename(tgz),
    size: fs.statSync(tgz).size,
    sha256: digest,
    signatureAlgorithm: 'Ed25519 (detached, base64, raw file bytes)',
    signatureFile: path.basename(sigPath),
    publicKeyFile: path.basename(pubPath),
    publicKeySha256: crypto.createHash('sha256').update(fs.readFileSync(pubPath)).digest('hex'),
    signedAt: new Date().toISOString(),
    note: 'DSH 插件安装链路不校验此签名；签名仅用于事后核对文件未被改动。',
  };
  fs.writeFileSync(manifestPath, JSON.stringify(info, null, 2) + '\n', 'utf8');

  console.log(JSON.stringify({ ok: true, keypairCreated: created, ...info }, null, 2));
} else if (mode === 'verify') {
  const pubKey = crypto.createPublicKey(fs.readFileSync(pubPath));
  const sig = Buffer.from(fs.readFileSync(sigPath, 'utf8').trim(), 'base64');
  const actual = sha256(tgz);
  const sigOk = crypto.verify(null, fs.readFileSync(tgz), pubKey, sig);

  // 清单可能含多个包（历史版本并存）：按包名匹配对应行，匹配不到再退回首行
  const baseName = path.basename(tgz);
  const sumLines = fs
    .readFileSync(sumPath, 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const matchedLine =
    sumLines.find((l) => l.split(/\s+/).pop().replace(/^\*/, '') === baseName) ||
    sumLines.find((l) => l.includes(baseName)) ||
    sumLines[0] ||
    '';
  const expected = matchedLine.split(/\s+/)[0].toLowerCase();

  console.log(JSON.stringify({
    package: baseName,
    sha256Actual: actual,
    sha256Expected: expected,
    checksumMatch: actual === expected,
    signatureValid: sigOk,
    manifestEntries: sumLines.length,
  }, null, 2));
  process.exit(sigOk && actual === expected ? 0 : 1);
} else {
  console.error('未知模式: ' + mode);
  process.exit(2);
}
