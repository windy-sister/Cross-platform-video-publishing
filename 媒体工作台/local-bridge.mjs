// 媒体工作台轻量本地桥接服务（仅监听 127.0.0.1:8796，仅允许调用本目录 auto-publish.ps1 白名单模式）
// 用法：在你的 Windows 桌面上双击「启动本地桥接.cmd」即可常驻在交互式桌面会话中。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.join(ROOT, 'auto-publish.ps1');
const WIN_PS = fs.existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe';
const WORKSPACE = path.join(ROOT, 'workspace');
const LOG_DIR = path.join(ROOT, 'logs');
const TOKEN_FILE = path.join(WORKSPACE, 'bridge-token.txt');
const PORT = Number(process.env.MEDIA_BRIDGE_PORT || 8796);
const HOST = '127.0.0.1';

fs.mkdirSync(WORKSPACE, { recursive: true });
fs.mkdirSync(LOG_DIR, { recursive: true });

let TOKEN = '';
if (fs.existsSync(TOKEN_FILE)) {
  TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
}
if (!TOKEN || TOKEN.length < 24) {
  TOKEN = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_FILE, TOKEN, 'utf8');
}

const runs = new Map();
let activeRunId = null;

function buildArgs(body) {
  const action = String(body.action || '');
  const base = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ENGINE, '-NoPause'];
  const addBool = (key, flag) => { if (body[key] === true) base.push(flag); };
  const safeStr = (val, label) => {
    const s = String(val || '').trim();
    if (!s || /[\r\n\0]/.test(s)) throw new Error(`参数无效：${label}`);
    return s;
  };
  if (Number.isInteger(body.port) && body.port >= 0 && body.port <= 65535) {
    base.push('-Port', String(body.port));
  }
  switch (action) {
    case 'test-browser':
      base.push('-TestBrowser');
      return base;
    case 'read-accounts':
      base.push('-ReadAccounts');
      return base;
    case 'open-create':
      base.push('-OpenCreateOnly', '-Accounts', safeStr(body.accounts || body.account, 'accounts'));
      addBool('keepBrowser', '-KeepBrowser');
      return base;
    case 'collect':
      base.push('-CollectOnly', '-Yes');
      if (body.accounts) base.push('-Accounts', safeStr(body.accounts, 'accounts'));
      else if (body.batchRoot) base.push('-BatchRoot', safeStr(body.batchRoot, 'batchRoot'));
      else throw new Error('collect 模式需要 accounts 或 batchRoot');
      addBool('keepBrowser', '-KeepBrowser');
      addBool('switchInSession', '-SwitchInSession');
      return base;
    case 'publish':
      base.push('-BatchRoot', safeStr(body.batchRoot, 'batchRoot'));
      if (body.onlyAccounts) base.push('-OnlyAccounts', safeStr(body.onlyAccounts, 'onlyAccounts'));
      if (body.mode === 'draft') base.push('-Mode', 'draft');
      if (body.dryRun === true) base.push('-DryRun');
      else base.push('-Yes');
      addBool('allPublish', '-AllPublish');
      addBool('skipCollect', '-SkipCollect');
      addBool('keepBrowser', '-KeepBrowser');
      addBool('switchInSession', '-SwitchInSession');
      if (body.declareOriginal === false) base.push('-NoOriginal');
      return base;
    default:
      throw new Error(`不支持的 action：${action}`);
  }
}

function startRun(body) {
  if (activeRunId) {
    const cur = runs.get(activeRunId);
    if (cur && cur.status === 'running') {
      throw Object.assign(new Error(`已有任务正在运行：${activeRunId}`), { statusCode: 409 });
    }
  }
  const args = buildArgs(body);
  const id = 'run-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex');
  const logFile = path.join(LOG_DIR, `bridge-${id}.log`);
  args.push('-LogFile', logFile);

  const rec = {
    id,
    action: body.action,
    status: 'running',
    startedAt: new Date().toISOString(),
    endedAt: null,
    exitCode: null,
    logFile,
    output: [],
  };
  runs.set(id, rec);
  activeRunId = id;

  const child = spawn(WIN_PS, args, { cwd: ROOT, windowsHide: true });
  const push = (chunk) => {
    const text = chunk.toString('utf8');
    rec.output.push(text);
    if (rec.output.length > 400) rec.output.shift();
  };
  child.stdout.on('data', push);
  child.stderr.on('data', push);
  child.on('error', (err) => {
    rec.output.push('SPAWN_ERROR: ' + err.message + '\n');
    rec.status = 'failed';
    rec.exitCode = 1;
    rec.endedAt = new Date().toISOString();
    if (activeRunId === id) activeRunId = null;
  });
  child.on('close', (code) => {
    rec.exitCode = code ?? 1;
    rec.status = code === 0 ? 'completed' : 'failed';
    rec.endedAt = new Date().toISOString();
    if (activeRunId === id) activeRunId = null;
  });
  return rec;
}

function sendJson(res, code, obj) {
  const buf = Buffer.from(JSON.stringify(obj, null, 2), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': buf.length });
  res.end(buf);
}

const server = http.createServer(async (req, res) => {
  if (req.headers.host !== `${HOST}:${PORT}`) return sendJson(res, 403, { error: 'invalid host' });
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      pid: process.pid,
      root: ROOT,
      engine: ENGINE,
      activeRunId,
      runCount: runs.size,
    });
  }

  if (req.headers['x-bridge-token'] !== TOKEN) {
    return sendJson(res, 401, { error: 'unauthorized' });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/run/')) {
    const id = url.pathname.slice('/run/'.length);
    const rec = runs.get(id);
    if (!rec) return sendJson(res, 404, { error: 'run not found' });
    let logTail = '';
    try {
      if (fs.existsSync(rec.logFile)) {
        logTail = fs.readFileSync(rec.logFile, 'utf8').slice(-8000);
      }
    } catch {}
    return sendJson(res, 200, {
      id: rec.id,
      action: rec.action,
      status: rec.status,
      startedAt: rec.startedAt,
      endedAt: rec.endedAt,
      exitCode: rec.exitCode,
      logFile: rec.logFile,
      output: rec.output.join('').slice(-8000),
      logTail,
    });
  }

  if (req.method === 'POST' && url.pathname === '/run') {
    const chunks = [];
    let bytes = 0;
    for await (const c of req) {
      bytes += c.length;
      if (bytes > 32768) return sendJson(res, 413, { error: 'payload too large' });
      chunks.push(c);
    }
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const rec = startRun(body);
      return sendJson(res, 202, { id: rec.id, status: rec.status, logFile: rec.logFile });
    } catch (err) {
      return sendJson(res, err.statusCode || 400, { error: err.message });
    }
  }

  return sendJson(res, 404, { error: 'not found' });
});

server.listen(PORT, HOST, () => {
  console.log(`[媒体工作台本地桥接] 已启动：http://${HOST}:${PORT}`);
  console.log(`[媒体工作台本地桥接] 根目录：${ROOT}`);
  console.log(`[媒体工作台本地桥接] 保持此窗口运行（可最小化），即可从 Antigravity / CLI 触发桌面可见的 Edge 与微信自动登录。`);
});
