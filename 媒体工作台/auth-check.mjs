// 校验当前 Edge 调试端口里登录的视频号是不是目标昵称
// 用法：node auth-check.mjs <端口> [期望昵称]
const PORT = Number(process.argv[2] || 9337);
const EXPECT = process.argv[3] || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let list;
  try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { console.error('NO_PORT'); process.exit(2); }
  const pages = list.filter(t => t.type === 'page' && String(t.url || '').startsWith('https://channels.weixin.qq.com/'));
  const page = pages.length === 1 ? pages[0] : null;
  if (!page) { console.error('NO_PAGE'); process.exit(2); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  const expr = `(async () => {
    try {
      const resp = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', { method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ timestamp:String(Date.now()), _log_finder_uin:'', _log_finder_id:'', rawKeyBuff:'', pluginSessionId:null, scene:7, reqScene:7 }) });
      const j = await resp.json();
      return JSON.stringify({ errCode:j.errCode, finder: j.data && j.data.finderUser ? j.data.finderUser.nickname : null, user: j.data && j.data.userAttr ? j.data.userAttr.nickname : null });
    } catch (e) { return JSON.stringify({ err: String(e) }); }
  })()`;
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  ws.close();
  const who = JSON.parse((r.result && r.result.value) || '{}');
  console.log(`AUTH ${JSON.stringify(who)}`);
  if (who.errCode !== 0 || !who.finder) process.exit(3);
  if (EXPECT && who.finder !== EXPECT) { console.error(`MISMATCH expected=${EXPECT} actual=${who.finder}`); process.exit(4); }
  process.exit(0);
}
main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
