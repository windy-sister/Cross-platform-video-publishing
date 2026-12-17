// 本机接收服务：扩展 POST 采集数据 → 落盘到 .data/sph/<账号>/<日期>/ → 自动重建看板
// 用法：node receiver.mjs
// 可选环境变量：RECEIVER_PORT（默认 8795）、SPH_DATA_DIR（默认 <工作区>/.data/sph）、SPH_NO_BUILD=1 关闭自动重建
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 工作区默认取本文件所在整合包的 workspace（以前写死 D:\媒体工作台\workspace，换目录就失效）
const ROOT = process.env.MEDIA_WORKSPACE || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'workspace');
const PORT = Number(process.env.RECEIVER_PORT || 8795);
const DATA_ROOT = process.env.SPH_DATA_DIR || path.join(ROOT, '.data', 'sph');
const NO_BUILD = process.env.SPH_NO_BUILD === '1';
const MAX_BODY = 10 * 1024 * 1024;
const HIDDEN_FILE = path.join(ROOT, '视频号复盘', 'hidden-accounts.json');

function readHidden() {
  try { return JSON.parse(fs.readFileSync(HIDDEN_FILE, 'utf8')); } catch { return { ids: [], names: [] }; }
}
function writeHidden(h) {
  fs.mkdirSync(path.dirname(HIDDEN_FILE), { recursive: true });
  fs.writeFileSync(HIDDEN_FILE, JSON.stringify({ ids: [...new Set(h.ids || [])], names: [...new Set(h.names || [])] }, null, 2), 'utf8');
}
function readJsonBody(req, cb) {
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY) { req.destroy(); return; }
    chunks.push(chunk);
  });
  req.on('end', () => {
    try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { cb(e); }
  });
}

fs.mkdirSync(DATA_ROOT, { recursive: true });
let last = { at: '', account: '', works: 0, dir: '', build: '' };

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const safe = (s) => String(s || 'unknown').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
const today = () => { const d = new Date(); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// 只接受扩展和本机看板的请求；以前允许任意网站跨域调用（含删除数据接口）
const ALLOWED_ORIGIN = /^(chrome-extension:\/\/[a-z]{32}|extension:\/\/[a-z0-9-]+|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/;

function statsOf(works) {
  const sum = (k) => works.reduce((a, w) => a + num(w[k]), 0);
  const avg = (k) => (works.length ? sum(k) / works.length : 0);
  const flips = works.map((w) => w.fastFlip).filter((v) => v !== null && v !== undefined);
  return {
    works: works.length,
    plays: sum('plays'), likes: sum('likes'), comments: sum('comments'), forwards: sum('forwards'), favs: sum('favs'),
    avgCompletion: Number(avg('completion').toFixed(2)),
    avgTime: Number(avg('avgTime').toFixed(1)),
    avgFastFlip: flips.length ? Number((flips.reduce((a, b) => a + num(b), 0) / flips.length).toFixed(2)) : null
  };
}
function mergeWithExisting(dir, incoming) {
  let existing = [];
  try {
    const old = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
    existing = Array.isArray(old.works) ? old.works : [];
  } catch {}
  const map = new Map(existing.map((w) => [w.id, w]));
  for (const w of incoming) map.set(w.id, w);
  return [...map.values()];
}

function writeCsv(file, works) {
  const header = ['作品描述', '发布时间', '播放(readCount)', '喜欢(likeCount)', '评论(commentCount)', '转发(forwardCount)', '推荐或收藏(favCount)', '完播率(fullPlayRate)', '平均播放时长秒(avgPlayTimeSec)', '昨日播放', '涨粉(followCount)', '取关(cancelFollowCount)', '快划率(fastFlipRate)', '状态', '可见性', '作品ID'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = works.map((w) => [
    w.desc || '', w.date || '', num(w.plays), num(w.likes), num(w.comments), num(w.forwards), num(w.favs),
    w.completion === null || w.completion === undefined ? '' : Number(w.completion).toFixed(2) + '%',
    w.avgTime === null || w.avgTime === undefined ? '' : Number(w.avgTime).toFixed(1),
    num(w.yesterday), num(w.followGain), num(w.followLoss),
    w.fastFlip === null || w.fastFlip === undefined ? '' : Number(w.fastFlip).toFixed(2) + '%',
    w.status || '', w.visibility || '', w.id || ''
  ].map(esc).join(','));
  fs.writeFileSync(file, '\ufeff' + [header.join(',')].concat(rows).join('\n'), 'utf8');
}

function runNode(script, cwd, cb) {
  // 用当前进程的可执行文件 + ELECTRON_RUN_AS_NODE 跑子脚本（DSH 环境里 process.execPath 是 DSH Desktop.exe）
  const abs = path.isAbsolute(script) ? script : path.join(cwd, script);
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  const child = spawn(process.execPath, [abs], { cwd, env, windowsHide: true });
  let err = '';
  child.stderr.on('data', (d) => { err += d.toString(); });
  child.on('error', cb);
  child.on('close', (code) => cb(code === 0 ? null : new Error(`exit ${code}: ${err.slice(-300)}`)));
}

function rebuild() {
  if (NO_BUILD) { last.build = 'skipped(SPH_NO_BUILD)'; return; }
  last.build = 'running';
  runNode(path.join(ROOT, '视频号复盘', 'build-data.mjs'), ROOT, (e1) => {
    if (e1) { last.build = 'build-data FAILED: ' + e1.message; console.error('[receiver]', last.build); return; }
    runNode(path.join(ROOT, '可视化看板', 'build-single.mjs'), path.join(ROOT, '可视化看板'), (e2) => {
      if (e2) { last.build = 'build-single FAILED: ' + e2.message; console.error('[receiver]', last.build); return; }
      last.build = 'ok';
      console.log('[receiver] 看板已重建', new Date().toISOString());
    });
  });
}

function handleIngest(payload) {
  if (!payload || payload.platform !== 'channels') throw new Error('unsupported platform');
  const account = payload.account || {};
  if (!account.finder) throw new Error('no account identity (先打开视频号助手，让扩展识别账号)');
  const works = Array.isArray(payload.works) ? payload.works : [];
  if (!works.length) throw new Error('empty works');

  const date = today();
  const dir = path.join(DATA_ROOT, safe(account.finder), date);
  fs.mkdirSync(dir, { recursive: true });
  const capturedAt = payload.capturedAt || new Date().toISOString();
  const mergedWorks = mergeWithExisting(dir, works);
  const mergedStats = statsOf(mergedWorks);
  const accountMeta = {
    finder: account.finder, finderId: account.finderId || '',
    fans: account.fans === null || account.fans === undefined ? null : num(account.fans),
    feeds: account.feeds === null || account.feeds === undefined ? null : num(account.feeds),
    capturedAt, source: '浏览器扩展'
  };
  fs.writeFileSync(path.join(dir, 'account.json'), JSON.stringify(accountMeta, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({
    account: accountMeta,
    stats: mergedStats,
    works: mergedWorks
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(dir, 'source.json'), JSON.stringify({ sourceUrl: payload.sourceUrl || '', receivedAt: capturedAt }, null, 2), 'utf8');
  writeCsv(path.join(dir, 'posts.csv'), mergedWorks);

  last = { at: capturedAt, account: account.finder, works: mergedWorks.length, dir, build: 'running' };
  rebuild();
  return { ok: true, dir, works: mergedWorks.length };
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGIN.test(origin)) {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'origin not allowed' }));
    return;
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  if (req.method === 'GET' && req.url === '/api/ping') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, service: 'sph-receiver', time: new Date().toISOString() })); return; }
  if (req.method === 'GET' && req.url === '/api/status') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, last, dataRoot: DATA_ROOT })); return; }
  if (req.method === 'GET' && req.url === '/api/rebuild') { rebuild(); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, queued: true, build: last.build })); return; }
  if (req.method === 'GET' && req.url === '/api/accounts/hidden') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, hidden: readHidden() })); return; }

  if (req.method === 'POST' && req.url === '/api/accounts/hide') {
    readJsonBody(req, (err, body) => {
      if (err) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'bad json' })); return; }
      const id = String(body.id || '').trim();
      const name = String(body.name || '').trim();
      if (!id && !name) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'id or name required' })); return; }
      const hidden = readHidden();
      if (id && !hidden.ids.includes(id)) hidden.ids.push(id);
      if (name && !hidden.names.includes(name)) hidden.names.push(name);
      writeHidden(hidden);
      let purged = false;
      if (body.purge && name) {
        const dir = path.join(DATA_ROOT, safe(name));
        try { fs.rmSync(dir, { recursive: true, force: true }); purged = fs.existsSync(dir) ? false : true; } catch {}
      }
      last = { ...last, build: 'running' };
      rebuild();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, hidden, purged }));
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/api/accounts/restore') {
    readJsonBody(req, (err, body) => {
      if (err) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'bad json' })); return; }
      const id = String(body.id || '').trim();
      const name = String(body.name || '').trim();
      let hidden = readHidden();
      if (!id && !name) hidden = { ids: [], names: [] };
      else {
        hidden.ids = (hidden.ids || []).filter((x) => x !== id);
        hidden.names = (hidden.names || []).filter((x) => x !== name);
      }
      writeHidden(hidden);
      last = { ...last, build: 'running' };
      rebuild();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, hidden }));
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/api/ingest') {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const body = Buffer.concat(chunks).toString('utf8');
        const payload = JSON.parse(body);
        const result = handleIngest(payload);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: String(e && e.message || e) }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[receiver] listening http://127.0.0.1:${PORT}`);
  console.log(`[receiver] data dir: ${DATA_ROOT}`);
  console.log(`[receiver] auto build: ${NO_BUILD ? 'off' : 'on'}`);
});
