// 后台监听 Edge 权限弹窗，出现“允许”就自动点击
// 用法：node permission-watch.mjs <端口>
const PORT = Number(process.argv[2] || 9337);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROMO_PREFIXES = ['edge://sync-confirmation-dialog', 'edge://welcome', 'edge://first-run', 'edge://whats-new'];

async function closePromoTabs(list) {
  let closed = 0;
  for (const tab of list) {
    const url = String(tab.url || '');
    if (!PROMO_PREFIXES.some((p) => url.startsWith(p))) continue;
    try {
      await fetch(`http://127.0.0.1:${PORT}/json/close/${tab.id}`);
      console.log('已被关闭的 Edge 提示页: ' + url);
      closed++;
    } catch {}
  }
  return closed;
}

const GRANTED_ORIGINS = new Set();

async function grantLocalNetworkForPage(list) {
  const page = list.find((t) => t.type === 'page' && /channels\.weixin\.qq\.com|open\.weixin\.qq\.com/.test(String(t.url || '')));
  if (!page || !page.webSocketDebuggerUrl) return false;
  const origins = ['https://channels.weixin.qq.com', 'https://open.weixin.qq.com'];
  if (origins.every((o) => GRANTED_ORIGINS.has(o))) return false;
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      try { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch {}
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('timeout')); }, 4000);
      pending.set(id, (m) => { clearTimeout(timer); m.error ? reject(new Error(m.error.message)) : resolve(m.result); });
      ws.send(JSON.stringify({ id, method, params }));
    });
    let anyOk = false;
    for (const origin of origins) {
      for (const name of ['local-network-access', 'loopback-network', 'local-network']) {
        try {
          await send('Browser.setPermission', { permission: { name }, setting: 'granted', origin });
          anyOk = true;
        } catch {}
      }
      GRANTED_ORIGINS.add(origin);
    }
    return anyOk;
  } catch {
    return false;
  } finally {
    try { ws.close(); } catch {}
  }
}

async function clickAllow() {
  let list;
  try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { return false; }
  await grantLocalNetworkForPage(list);
  if (await closePromoTabs(list)) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { return true; }
  }
  const dlg = list.find((t) => String(t.url || '').startsWith('edge://permission-request-dialog'));
  if (!dlg) return false;
  const ws = new WebSocket(dlg.webSocketDebuggerUrl);
  try {
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      try { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch {}
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('timeout')); }, 5000);
      pending.set(id, (m) => { clearTimeout(timer); m.error ? reject(new Error(m.error.message)) : resolve(m.result); });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    const r = await send('Runtime.evaluate', {
      expression: String.raw`(() => {
        const prompt = document.body.innerText;
        if (!/^channels\.weixin\.qq\.com(?:\s|$)/i.test(prompt.trim()) ||
            !/访问此设备上的其他应用和服务|access other apps and services/i.test(prompt)) return null;
        for (const button of document.querySelectorAll('button, fluent-button, [role="button"]')) {
          if (!['允许', 'Allow'].includes(button.textContent.trim())) continue;
          const rect = button.getBoundingClientRect();
          if (rect.width && rect.height) return {x:rect.x + rect.width / 2, y:rect.y + rect.height / 2};
        }
        return null;
      })()`,
      returnByValue: true,
    });
    const point = r.result.value;
    if (!point) return false;
    // Only set the site permission after Edge displays this specific request.
    const origin = 'https://channels.weixin.qq.com';
    for (const name of ['loopback-network', 'local-network-access']) {
      try {
        await send('Browser.setPermission', {permission:{name}, setting:'granted', origin});
        break;
      } catch { /* Older Edge versions use the dialog below. */ }
    }
    await send('Page.bringToFront').catch(() => {});
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type, ...point, button:'left', clickCount:1});
    }
    return true;
  } catch {
    return false;
  } finally {
    try { ws.close(); } catch {}
  }
}

if (process.argv.includes('--once')) {
  await clickAllow();
  process.exit(0);
}
console.log('permission watcher started on ' + PORT);
for (;;) {
  try { await clickAllow(); } catch {}
  await sleep(600);
}



