// 调用本地桥接服务的轻量客户端 CLI
// 示例：
//   node bridge-cli.mjs health
//   node bridge-cli.mjs test-browser
//   node bridge-cli.mjs open-create --account "明姐明算账" --keep-browser
//   node bridge-cli.mjs publish --batch "E:\发布视频\..." --dry-run
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MEDIA_BRIDGE_PORT || 8796);
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN_FILE = path.join(ROOT, 'workspace', 'bridge-token.txt');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = process.argv.slice(2);
const cmd = args[0] || 'health';
const getOpt = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined;
};
const hasFlag = (flag) => args.includes(flag);

if (cmd === 'health') {
  const r = await fetch(`${BASE}/health`);
  console.log(await r.text());
  process.exit(r.ok ? 0 : 1);
}

if (!fs.existsSync(TOKEN_FILE)) {
  console.error('找不到 bridge-token.txt，请先在桌面双击「启动本地桥接.cmd」');
  process.exit(2);
}
const token = fs.readFileSync(TOKEN_FILE, 'utf8').trim();

const payload = { action: cmd };
if (getOpt('--account')) payload.accounts = getOpt('--account');
if (getOpt('--accounts')) payload.accounts = getOpt('--accounts');
if (getOpt('--batch')) payload.batchRoot = getOpt('--batch');
if (getOpt('--only-accounts')) payload.onlyAccounts = getOpt('--only-accounts');
if (getOpt('--mode')) payload.mode = getOpt('--mode');
if (getOpt('--port')) payload.port = Number(getOpt('--port'));
if (hasFlag('--keep-browser')) payload.keepBrowser = true;
if (hasFlag('--dry-run')) payload.dryRun = true;
if (hasFlag('--all-publish')) payload.allPublish = true;
if (hasFlag('--skip-collect')) payload.skipCollect = true;
if (hasFlag('--switch-in-session')) payload.switchInSession = true;

const res = await fetch(`${BASE}/run`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-bridge-token': token },
  body: JSON.stringify(payload),
});
const started = await res.json();
if (!res.ok) {
  console.error('提交失败:', JSON.stringify(started));
  process.exit(1);
}
console.log('已提交本地桥接任务:', started.id, '日志:', started.logFile);

for (;;) {
  await sleep(1500);
  const poll = await fetch(`${BASE}/run/${started.id}`, { headers: { 'x-bridge-token': token } });
  const data = await poll.json();
  if (data.status !== 'running') {
    console.log(data.logTail || data.output);
    console.log('FINAL_STATUS:', data.status, 'EXIT_CODE:', data.exitCode);
    process.exit(data.exitCode ?? 1);
  }
}
