// 只读验证：确认账号后进入微信视频号后台「发表视频」页并截图（绝不上传、绝不发表）
// 用法：node open-create-check.mjs <端口> <目标视频号昵称> [截图路径]
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.argv[2]);
const EXPECT_NICK = process.argv[3] || '';
const SHOT_OUT = process.argv[4] || '';
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const race = (p, ms, l) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + l)), ms))]);

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.filter((t) => t.type === 'page' && String(t.url || '').includes('channels.weixin.qq.com'))[0];
if (!page) { console.error('FAIL_REASON: 找不到视频号助手标签页'); process.exit(2); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await race(new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); }), 8000, 'ws-open');
let seq = 0;
const pending = new Map();
const contexts = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) {
    contexts.set(m.params.context.auxData.frameId, m.params.context.id);
  }
  if (m.method === 'Runtime.executionContextDestroyed') {
    for (const [k, v] of contexts) if (v === m.params.executionContextId) contexts.delete(k);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
const evalIn = async (ctx, expr) => {
  const p = { expression: expr, returnByValue: true, awaitPromise: true };
  if (ctx) p.contextId = ctx;
  return (await race(send('Runtime.evaluate', p), 15000, 'eval')).result;
};

for (const m of ['Page.enable', 'Runtime.enable']) await race(send(m), 8000, m).catch(() => {});
await sleep(800);

const checkAccount = async () => {
  const r = await evalIn(null, `(async () => {
    const resp = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '', rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7 }) });
    const j = await resp.json();
    return JSON.stringify({ errCode: j.errCode, finder: j.data?.finderUser?.nickname || null, user: j.data?.userAttr?.nickname || null });
  })()`);
  return JSON.parse(r.value || '{}');
};

const who = await checkAccount();
console.log('ACCOUNT_CHECK:', JSON.stringify(who));
if (!who.finder || (EXPECT_NICK && who.finder !== EXPECT_NICK)) {
  console.error(`FAIL_REASON: 账号不符 expected=${EXPECT_NICK} actual=${who.finder}`);
  ws.close();
  process.exit(11);
}

// 点击首页「发表视频」按钮进入发表页（不上传任何文件，不点击发表）
let clicked = false;
for (let i = 0; i < 10 && !clicked; i++) {
  for (const [, ctxId] of contexts) {
    try {
      const r = await evalIn(ctxId, `(() => {
        const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').replace(/\\s+/g, '') === '发表视频');
        if (!b) return false;
        b.click();
        return true;
      })()`);
      if (r.value) { clicked = true; break; }
    } catch {}
  }
  if (!clicked) await sleep(1000);
}
if (!clicked) {
  await send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform/post/create' }).catch(() => {});
}

// 等待发表页加载完成
let createState = null;
for (let i = 0; i < 15; i++) {
  await sleep(1000);
  const url = String((await evalIn(null, 'location.href')).value || '');
  let hasUpload = false;
  for (const [, ctxId] of contexts) {
    try {
      const r = await evalIn(ctxId, `Boolean(document.querySelector('input[type="file"]') || (document.body?.innerText || '').includes('发表视频') && (document.body?.innerText || '').includes('视频描述'))`);
      if (r.value) { hasUpload = true; break; }
    } catch {}
  }
  if (url.includes('/post/create') && hasUpload) {
    createState = { url, hasUpload, account: who.finder };
    break;
  }
}

if (SHOT_OUT) {
  fs.mkdirSync(path.dirname(SHOT_OUT), { recursive: true });
  const shot = await race(send('Page.captureScreenshot', { format: 'png' }), 10000, 'shot');
  fs.writeFileSync(SHOT_OUT, Buffer.from(shot.data, 'base64'));
  console.log('SCREENSHOT_SAVED:', SHOT_OUT);
}

ws.close();
if (!createState) {
  console.error('FAIL_REASON: 未能确认进入视频号发表页（/post/create）');
  process.exit(4);
}
console.log('CREATE_PAGE_READY:', JSON.stringify(createState));
process.exit(0);
