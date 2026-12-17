// 检查 Edge 调试页是否真的加载出视频号助手（避免空白页/挂死）
// 用法：node browser-check.mjs <端口>
const PORT = Number(process.argv[2] || 9337);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function race(p, ms, label) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + label)), ms))]);
}

async function main() {
  let list;
  try { list = await race(fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()), 6000, 'list'); } catch { console.error('NO_CDP'); process.exit(2); }
  const pages = list.filter((t) => t.type === 'page');
  const page = pages.find((t) => String(t.url || '').includes('channels.weixin.qq.com')) || pages[0];
  if (!page) { console.error('NO_PAGE'); process.exit(2); }
  if (!/^https:\/\/channels\.weixin\.qq\.com/.test(String(page.url || ''))) {
    console.error('BAD_URL ' + page.url);
    process.exit(3);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    await race(new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); }), 6000, 'ws');
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      } catch {}
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); rej(new Error('timeout ' + method)); }, 8000);
      pending.set(id, (m) => { clearTimeout(timer); m.error ? rej(new Error(m.error.message)) : res(m.result); });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({href:location.href,ready:document.readyState,title:document.title})', returnByValue: true, awaitPromise: true });
    const info = JSON.parse(r.result.value || '{}');
    console.log('PAGE ' + JSON.stringify(info));
    if (!/^https:\/\/channels\.weixin\.qq\.com/.test(String(info.href || ''))) process.exit(3);
    process.exit(0);
  } catch (e) {
    console.error('PAGE_ERR ' + e.message);
    process.exit(4);
  } finally {
    try { ws.close(); } catch {}
  }
}
main();
