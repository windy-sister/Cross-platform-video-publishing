// 在指定端口窗口的登录页，点击 iframe 内的“微信快捷登录”按钮
// 用法：node tools/sph/trigger-quick-port.mjs <端口>
const PORT = Number(process.argv[2]);
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const race = (p, ms, l) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + l)), ms))]);
const T0 = Date.now();
const T = (s) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${s}`);

function makeClient(ws) {
  let seq = 0; const pending = new Map(); const contexts = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, m.params.context.id);
    if (m.method === 'Runtime.executionContextDestroyed') { for (const [k, v] of contexts) if (v === m.params.executionContextId) contexts.delete(k); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { send, contexts };
}

const list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.filter((t) => t.type === 'page').find((t) => t.url.includes('channels.weixin.qq.com')) || list.filter((t) => t.type === 'page')[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const c = makeClient(ws);
for (const m of ['Page.enable', 'Runtime.enable']) await race(c.send(m), 10000, m).catch(() => {});
await sleep(800);
const evalIn = async (ctx, expr) => { const p = { expression: expr, returnByValue: true, awaitPromise: true }; if (ctx) p.contextId = ctx; return (await race(c.send('Runtime.evaluate', p), 15000, 'eval')).result; };

let url = (await evalIn(null, 'location.href')).value;
T('当前: ' + url);
if (process.argv.includes('--refresh') && new URL(url).pathname === '/login.html') await c.send('Page.reload');
if (!String(url).includes('login')) {
  await c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' }).catch(() => {});
  await sleep(8000);
}
let found = null;
for (let round = 0; round < 7; round++) {
  for (const [frameId, ctxId] of c.contexts) {
    try {
      const r = await evalIn(ctxId, `(() => {
        const els = [...document.querySelectorAll('*')].filter(e => (e.textContent || '').replace(/\\s+/g, '') === '微信快捷登录' && e.getBoundingClientRect().width > 0);
        if (!els.length) return null;
        const el = els[els.length - 1]; const b = el.getBoundingClientRect();
        return JSON.stringify({ n: els.length, href: location.href, x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
      })()`);
      if (r.value) { found = { ctxId, frameId, info: JSON.parse(r.value) }; break; }
    } catch (e) {}
  }
  if (found) break;
  await sleep(1000);
}
T('按钮: ' + JSON.stringify(found && { frame: found.frameId.slice(0, 8), href: found.info.href.slice(0, 120) }));
if (!found) { console.log('RESULT: NO_QUICK_BUTTON'); process.exit(5); }
const clicked = await evalIn(found.ctxId, `(() => {
  const els = [...document.querySelectorAll('*')].filter(e => (e.textContent || '').replace(/\\s+/g, '') === '微信快捷登录' && e.getBoundingClientRect().width > 0);
  if (!els.length) return 'none';
  els[els.length - 1].click();
  return 'clicked';
})()`);
T('点击: ' + clicked.value);
if (clicked.value !== 'clicked') process.exit(5);
await sleep(1500);
console.log('RESULT: CLICKED');
ws.close();
process.exit(0);

