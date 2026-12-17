// 关闭多余标签页，并在当前窗口退出登录
const PORT = Number(process.argv[2] || 9335);
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const race = (p, ms, l) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + l)), ms))]);

function makeClient(ws) {
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { send };
}

// 1) 只保留一个 channels 标签，其余关闭
let list = await (await fetch(`${BASE}/json/list`)).json();
const pages = list.filter((t) => t.type === 'page');
const keep = pages.find((p) => p.url.includes('/platform') && !p.url.includes('post/')) || pages.find((p) => p.url.includes('channels.weixin.qq.com')) || pages[0];
for (const p of pages) {
  if (p.id === keep.id) continue;
  await fetch(`${BASE}/json/close/${p.id}`).catch(() => {});
  console.log('closed', p.url.slice(0, 60));
}
await sleep(1500);
list = await (await fetch(`${BASE}/json/list`)).json();
const page = list.filter((t) => t.type === 'page').find((x) => x.id === keep.id) || list.filter((t) => t.type === 'page')[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const c = makeClient(ws);
await race(c.send('Page.enable'), 10000, 'Page.enable');
await race(c.send('Runtime.enable'), 10000, 'Runtime.enable');
// 发表/草稿页有未保存内容时，离开会弹浏览器级确认框（是否离开网站? 离开/取消）。
// 这个框不是网页元素，点不到；必须在 CDP 层直接接受，否则退出登录一定失败。
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Page.javascriptDialogOpening') {
    console.log('dialog:', m.params.type, m.params.message || '');
    c.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  }
});
await sleep(600);
const evalIn = async (expr) => (await race(c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }), 15000, 'eval')).result;
const clickAt = async (x, y) => {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await race(c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }), 8000, 'mouse').catch(() => {});
    await sleep(130);
  }
};

const AVATAR = `(() => { for (const s of ['.side-bar-footer img.avatar','.side-bar-footer img','img.avatar']) { const el = document.querySelector(s); if (!el) continue; const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) }); } return null; })()`;
const QUIT_MENU = `(() => {
  const all = [...document.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (e.textContent || '').trim() === '退出登录'; });
  if (!all.length) return null;
  const el = all[all.length - 1]; const r = el.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) });
})()`;
const CONFIRM_TEXT = `(() => {
  const btns = [...document.querySelectorAll('button,[role="button"]')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /^(确定|确认|退出|退出登录|确定退出|立即退出)$/.test((b.textContent || '').trim()); });
  if (!btns.length) return null;
  const b = btns[btns.length - 1]; const r = b.getBoundingClientRect();
  return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), text: b.textContent.trim() });
})()`;
const CONFIRM_PRIMARY = `(() => {
  const sel = ['.weui-desktop-dialog__wrp .weui-desktop-btn_primary','.weui-desktop-dialog .weui-desktop-btn_primary','[class*="dialog"] [class*="primary"]'];
  for (const s of sel) {
    const el = document.querySelector(s);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2), text: (el.textContent || '').trim() });
  }
  return null;
})()`;

async function gotoPlatform(tag) {
  await c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' }).catch(() => {});
  await sleep(7000);
  console.log(tag, 'URL:', (await evalIn('location.href')).value);
}

// 2) 头像 → 退出登录 → 确认（返回是否真正回到登录页）
async function doLogoutOnce(tag) {
  await gotoPlatform(tag);
  const av = await evalIn(AVATAR);
  if (!av.value) { console.log(tag, 'NO_AVATAR'); return false; }
  const a = JSON.parse(av.value);
  await clickAt(a.x, a.y);
  let lo = { value: null };
  for (let i = 0; i < 10; i++) { await sleep(700); lo = await evalIn(QUIT_MENU); if (lo.value) break; }
  console.log(tag, '退出登录:', lo.value);
  if (!lo.value) { console.log(tag, 'NO_QUIT_MENU'); return false; }
  const p = JSON.parse(lo.value);
  await clickAt(p.x, p.y);
  await sleep(2500);
  const cf = await evalIn(CONFIRM_TEXT);
  console.log(tag, '确认:', cf.value);
  if (cf.value) {
    const q = JSON.parse(cf.value);
    await clickAt(q.x, q.y);
    await sleep(3000);
  } else {
    const cf2 = await evalIn(CONFIRM_PRIMARY);
    console.log(tag, '确认(主按钮):', cf2.value);
    if (cf2.value) { const q = JSON.parse(cf2.value); await clickAt(q.x, q.y); await sleep(3000); }
  }
  await sleep(4000);
  let url = (await evalIn('location.href')).value;
  if (!String(url).includes('login')) {
    await c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' }).catch(() => {});
    await sleep(7000);
    url = (await evalIn('location.href')).value;
  }
  console.log(tag, 'RESULT URL:', url);
  return String(url).includes('login');
}

// 2) 默认直接用 CDP 清掉本站点的登录态（Cookie + Storage），再打开登录页。
//    原因：profile 每次新建、跑完删除，界面「退出登录」唯一多做的只是让平台服务端会话失效；
//    但要点「头像→退出登录→确认」，偶发菜单不弹时每次要白等 20~50 秒。
//    CDP 清理 1~2 秒完成、结果确定，且本地凭据清得更彻底（Cookie + Storage 全清）。
//    需要真实走一遍界面退出时（例如 -KeepBrowser 手工调试），设 SPH_UI_LOGOUT=1。
let ok = false;
if (process.env.SPH_UI_LOGOUT === '1') {
  console.log('界面退出模式（SPH_UI_LOGOUT=1）');
  ok = await doLogoutOnce('logout-ui');
  if (!ok) console.log('界面退出未确认，改为清空站点登录态（CDP）');
}
if (!ok) {
  console.log('清空站点登录态（CDP）');
  await race(c.send('Network.enable'), 10000, 'Network.enable').catch(() => {});
  await race(c.send('Network.clearBrowserCookies'), 10000, 'clearCookies').catch((e) => console.log('clearCookies 失败:', e.message));
  for (const origin of ['https://channels.weixin.qq.com']) {
    await race(c.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }), 20000, 'clearData')
      .catch((e) => console.log('clearData 失败:', e.message));
  }
  await c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' }).catch(() => {});
  await sleep(3000);
  let url = (await evalIn('location.href')).value;
  if (!String(url).includes('login')) {
    await c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/login.html' }).catch(() => {});
    await sleep(3000);
    url = (await evalIn('location.href')).value;
  }
  console.log('logout-cdp RESULT URL:', url);
  ok = String(url).includes('login');
}
ws.close();
process.exit(ok ? 0 : 3);
