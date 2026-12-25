import {fetchPostPage, findPublished, findCopyAny, normalizeCopy, readFinderIdentity} from './online-check.mjs';
import {readCopy} from './read-copy.mjs';
import {checkCovers} from './check-covers.mjs';
import {checkVideo} from './check-video.mjs';
import {createVideoUpload} from './wechat-upload.mjs';
// 校验式“发表”：账号昵称必须匹配，然后直接发表 / 勾选定时间后发表
// 用法：node publish-video.mjs <端口> <目标视频号昵称> <视频目录> <publish|sched|draft> [--landscape]
// 退出码：0 成功；4 未确认结果；10-13 账号不符；20 已发表跳过；21 本机有待核对回执；30 素材预检失败；1 其他异常
// 失败时会输出一行 “FAIL_REASON: …”，控制台据此显示失败原因。
import fs from 'node:fs';
import path from 'node:path';
import {isCreationResponse, acceptedBody} from './publish-receipt.mjs';

const PORT = Number(process.argv[2]);
const EXPECT_NICK = process.argv[3];
const DIR = process.argv[4];
const MODE = process.argv[5] || 'publish'; // publish = 直接发表, sched = 勾选定时发表
const LANDSCAPE = process.argv.includes('--landscape');
const DECLARE_ORIGINAL = !process.argv.includes('--no-original');
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = process.cwd();
const SHOTS = path.join(ROOT, '.tmp', 'sph-shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const race = (p, ms, l) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + l)), ms))]);
const T0 = Date.now();
const T = (s) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${s}`);
const fail = (msg, code = 1) => { console.error('FAIL_REASON: ' + msg); process.exit(code); };
process.on('uncaughtException', (e) => fail(e && e.message ? e.message : String(e)));
process.on('unhandledRejection', (e) => fail(e && e.message ? e.message : String(e)));
// 条件等待：表达式返回真值即结束（替代原来的固定 sleep）
const waitUntil = async (fn, timeoutMs, interval = 300) => {
  const until = Date.now() + timeoutMs;
  for (;;) {
    let v = null;
    try { v = await fn(); } catch {}
    if (v) return v;
    if (Date.now() >= until) return null;
    await sleep(interval);
  }
};
const stripInvisible = (s) => String(s || '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '');

async function finderOfPage(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try { await race(new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); }), 6000, 'open'); } catch (e) { return null; }
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  try {
    await race(send('Runtime.enable'), 8000, 'rt');
    const r = await race(send('Runtime.evaluate', { expression: `(async () => {
      try {
        const resp = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '', rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7 }) });
        const j = await resp.json();
        return JSON.stringify({ errCode: j.errCode, finderId: j.data?.finderUser?.finderUsername || j.data?.finderUser?.username, finder: j.data && j.data.finderUser ? j.data.finderUser.nickname : null, user: j.data && j.data.userAttr ? j.data.userAttr.nickname : null });
      } catch (e) { return JSON.stringify({ err: String(e) }); }
    })()`, returnByValue: true, awaitPromise: true }), 12000, 'auth');
    ws.close();
    return JSON.parse(r.result.value || '{}');
  } catch (e) { try { ws.close(); } catch {} return null; }
}

import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const mp4 = fs.readdirSync(DIR).find((f) => f.toLowerCase().endsWith('.mp4'));
if (!mp4) fail('视频目录里没有 mp4：' + DIR, 30);
const videoPath = path.join(DIR, mp4);
let receiptFile;

// ---- 素材预检（在登录态/发表页操作之前做，缺东西直接退出，不浪费一轮） ----
let cover34, cover43, verifyVideo;
try {
  const probe = process.argv.find(s => s.startsWith('--ffprobe='))?.slice(10);
  ({cover34, cover43} = checkCovers(DIR, probe));
  verifyVideo = checkVideo(videoPath, probe, T);
} catch (error) {
  fail(error.message, 30);
}
let copy;
try { copy = readCopy(DIR); } catch (e) { fail('文案预检失败：' + e.message, 30); }
for (const w of copy.warnings) T('文案提示：' + w);
const nativeTarget = process.argv.slice(6).find(arg => arg.startsWith('--native-at-ms='));
if (nativeTarget) {
  const epoch = Number(nativeTarget.slice('--native-at-ms='.length));
  const date = new Date(epoch);
  if (MODE !== 'sched' || !Number.isSafeInteger(epoch) || !Number.isFinite(date.getTime())) fail('微信预约参数无效', 30);
  if (copy.schedAt && date.getTime() !== copy.schedAt.getTime()) fail('文案定时时间在预检后发生变化', 30);
  const pad = n => String(n).padStart(2, '0');
  copy.schedAt = date;
  copy.schedText = date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());
}
const desc = copy.desc;
// 文案里写了「定时：」时，即使是每个号的第一条也按指定时间定时发表；草稿模式忽略定时
const EFFECTIVE_MODE = (MODE === 'publish' && copy.schedAt) ? 'sched' : MODE;
if (EFFECTIVE_MODE !== MODE) T('文案指定了定时时间 ' + copy.schedText + '，本条改为定时发表');
if (copy.schedAt && MODE !== 'draft' && copy.schedAt.getTime() < Date.now() + 5 * 60000) fail('文案指定的定时时间 ' + copy.schedText + ' 已过去或距现在不足 5 分钟', 30);
const list = await (await fetch(`${BASE}/json/list`)).json();
const pages = list.filter((t) => t.type === 'page' && t.url.includes('channels.weixin.qq.com'));
T('候选标签页: ' + JSON.stringify(pages.map((p) => p.url.slice(0, 50))));
let targetPage = null, targetWho = null;
for (const p of pages) {
  const who = await finderOfPage(p);
  T('标签页 ' + p.url.slice(0, 45) + ' -> ' + JSON.stringify(who));
  if (who && who.finder === EXPECT_NICK) { targetPage = p; targetWho = who; break; }
}
if (!targetPage) { console.error('ACCOUNT_MISMATCH: 没有找到登录为「' + EXPECT_NICK + '」的标签页，拒绝发表'); process.exit(10); }
T('✓ 已确认目标账号: ' + EXPECT_NICK + '（微信: ' + targetWho.user + '）');

const ws = new WebSocket(targetPage.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const c = (() => {
  let seq = 0; const pending = new Map(); const contexts = new Map(); const events = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, m.params.context.id);
    if (m.method === 'Runtime.executionContextDestroyed') { for (const [k, v] of contexts) if (v === m.params.executionContextId) contexts.delete(k); }
    if (m.method) events.push(m);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { send, contexts, events };
})();
for (const m of ['Page.enable', 'Runtime.enable', 'DOM.enable', 'Network.enable']) await race(c.send(m), 10000, m).catch(() => {});
// 浏览器级弹窗（如发表页未保存时的「是否离开网站?」）不在 DOM 里，只能通过 CDP 接受
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Page.javascriptDialogOpening') {
    T('浏览器弹窗: ' + m.params.type + ' / ' + (m.params.message || ''));
    c.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  }
});
await sleep(600);
const evalIn = async (ctx, expr, byValue = true) => { const p = { expression: expr, returnByValue: byValue, awaitPromise: true }; if (ctx) p.contextId = ctx; return (await race(c.send('Runtime.evaluate', p), 20000, 'eval')).result; };
const shot = async (name) => { try { const r = await race(c.send('Page.captureScreenshot', { format: 'png' }), 8000, 'shot'); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, 'base64')); console.log('shot:', name); } catch (e) { console.log('shot-err:', name, e?.message || String(e)); } };
const clickAt = async (x, y) => { for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) { await race(c.send('Input.dispatchMouseEvent', { type: t, x, y, button: 'left', clickCount: 1 }), 8000, 'mouse').catch(() => {}); await sleep(120); } };
const checkAccount = async () => {
  const result = await evalIn(null, '(' + readFinderIdentity.toString() + ')()');
  return result.value || {};
};

// 回首页（SPA 路由）
const goHome = async () => {
  const cur = String((await evalIn(null, 'location.href')).value || '');
  if (cur.endsWith('/platform')) { T('已在首页'); return; }
  const res = await evalIn(null, `(() => {
    const app = document.querySelector('#app'); const vm = app && app.__vue__; const router = vm && vm.$router;
    if (!router) return 'no-router';
    try { router.push('/platform'); return 'pushed'; } catch (e) { return 'push-err:' + e.message; }
  })()`);
  T('SPA 回首页: ' + (res && res.value));
  await sleep(3000);
  await evalIn(null, `(() => {
    const els = [...document.querySelectorAll('button, div, span')].filter(e => { const rr = e.getBoundingClientRect(); return rr.width > 0 && rr.height > 0 && e.children.length === 0 && (e.textContent || '').trim() === '不保存'; });
    if (els.length) { els[els.length - 1].click(); return 'discarded'; } return 'no-dialog';
  })()`).catch(() => {});
  await sleep(1500);
};
const cdpNavigatePlatform = async () => {
  c.contexts.clear();
  await race(c.send('Page.navigate', { url: 'https://channels.weixin.qq.com/platform' }), 15000, 'navigate-platform');
  await sleep(3000);
  await waitUntil(async () => {
    const r = await evalIn(null, 'document.readyState').catch(() => null);
    return r?.value === 'complete';
  }, 15000, 400);
  await sleep(1000);
};
await goHome();
const who2 = await checkAccount();
T('打开发表页前账号复核: ' + JSON.stringify(who2));
if (who2.finder !== EXPECT_NICK) { console.error('ACCOUNT_CHANGED: 当前为 ' + who2.finder + '，拒绝发表'); process.exit(11); }

const readPostPage = async (page) => {
  const expr = '(' + fetchPostPage.toString() + ')(' + JSON.stringify(who2.finderId) + ',' + page + ')';
  const result = await evalIn(null, expr);
  if (!result?.value) throw new Error('视频号助手作品列表读取失败');
  return result.value;
};
if (MODE !== 'draft') {
  if (!who2.finderId) throw new Error('无法确认作品列表所属账号');
  const id = await findPublished(readPostPage, desc);
  if (id) {
    T('已跳过 ' + mp4 + '：视频号助手中已有相同发布文案的已发表作品，作品 ID ' + id);
    console.log('RESULT:', JSON.stringify({
      account: EXPECT_NICK,
      dir: path.basename(DIR),
      mode: EFFECTIVE_MODE,
      published: true,
      alreadyPublished: true,
      postId: id,
      schedTime: '',
      method: 'existing',
    }));
    process.exit(20);
  }
  const accountKey = createHash('sha256').update(who2.finderId).digest('hex');
  const folder = fileURLToPath(new URL('./workspace/publish-history/' + accountKey + '/', import.meta.url));
  fs.mkdirSync(folder, {recursive:true});
  receiptFile = path.join(folder, 'copy-' + createHash('sha256').update(normalizeCopy(desc)).digest('hex') + '.json');
  if (fs.existsSync(receiptFile)) {
    let note = '';
    try { const r = JSON.parse(fs.readFileSync(receiptFile, 'utf8')); note = (r.confirmed ? '已确认' : '未确认') + ' · ' + (r.account || '') + ' · ' + (r.file || '') + ' · ' + (r.time || ''); } catch {}
    fail('线上作品列表里没找到这条文案，但本机有提交记录（' + note + '），请先在视频号助手核对；确认没发出去后，在控制台「待核对记录」里清除再重跑。记录文件：' + receiptFile, 21);
  }
}
async function openCreateForm() {
  let clicked = false;
  for (let i = 0; i < 10 && !clicked; i++) {
    for (const [, id] of c.contexts) {
      try {
        const r = await evalIn(id, `(() => { const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').replace(/\\s+/g, '') === '发表视频'); if (!b) return false; b.click(); return true; })()`);
        if (r.value) { clicked = true; break; }
      } catch {}
    }
    if (!clicked) await sleep(1500);
  }
  T('点发表视频: ' + clicked);
  let formCtx = null;
  for (let i = 0; i < 30; i++) {
    for (const [, id] of c.contexts) {
      try { const r = await evalIn(id, '!!document.querySelector(".position-display-wrap")'); if (r.value) { formCtx = id; break; } } catch {}
    }
    if (formCtx) break;
    await sleep(1000);
  }
  if (!formCtx) throw new Error('没进发表页');
  const formLoaded = await waitUntil(async () => (await evalIn(formCtx, `!!(document.querySelector('.input-editor') && document.querySelector('.upload input[type=file], .post-upload-wrap input[type=file]'))`)).value, 12000);
  if (!formLoaded) {
    await shot('upload-form-' + Date.now() + '.png');
    fail('微信发表页未加载视频控件或文案编辑器，未上传');
  }
  await sleep(600);
  const who3 = await checkAccount();
  T('表单页账号复核: ' + JSON.stringify(who3));
  if (who3.finder !== EXPECT_NICK) { console.error('ACCOUNT_CHANGED_IN_FORM: ' + who3.finder); process.exit(12); }

  console.log('| 描述:', JSON.stringify(desc), '| 视频:', mp4, '| 模式:', EFFECTIVE_MODE, LANDSCAPE && cover43 ? '| 横屏双封面' : '| 仅竖封面', DECLARE_ORIGINAL ? '| 声明原创' : '');

  // 清位置
  await evalIn(formCtx, `(() => { const el = document.querySelector('.position-display-wrap'); if (el) el.click(); return true; })()`);
  await waitUntil(async () => (await evalIn(formCtx, `[...document.querySelectorAll('*')].some(e => e.children.length === 0 && (e.textContent || '').trim() === '不显示位置' && e.getBoundingClientRect().width > 0)`)).value, 5000);
  const picked = await evalIn(formCtx, `(() => {
    const opt = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && (e.textContent || '').trim() === '不显示位置' && e.getBoundingClientRect().width > 0);
    if (!opt) return 'no-option'; opt.click(); return 'picked';
  })()`);
  T('清位置: ' + picked.value);
  await sleep(1000);
  return formCtx;
}

let ctx = await openCreateForm();

// 在同一表单里选中文件、核对媒体，最后再核对发表条件。
const videoSize = fs.statSync(videoPath).size;
const buildUpload = (formCtx) => createVideoUpload(
  (method, params) => race(c.send(method, params), 20000, method),
  formCtx, videoPath, videoSize, verifyVideo, T,
);
let upload = buildUpload(ctx);
async function checkUpload(action) {
  try {
    await action();
  } catch (error) {
    const name = 'upload-error-' + Date.now() + '.png';
    await shot(name);
    const file = path.join(SHOTS,name);
    if (fs.existsSync(file)) T('上传现场已保存到 ' + file);
    fail(error.message + '。未提交作品');
  }
}
await checkUpload(async () => {
  try {
    await upload.upload();
  } catch (err) {
    if (!/未显示上传信号/.test(err.message)) throw err;
    T('视频上传控件无响应，硬刷新首页并重新打开发表页重试一次…');
    await cdpNavigatePlatform();
    ctx = await openCreateForm();
    upload = buildUpload(ctx);
    await upload.upload();
  }
});

// 仅填写正文：先清空编辑器 → 按行写入（行间回车）→ 读回核对；核对不过改用单行写入，再不过就停止，不发错文案
const editorText = async () => stripInvisible((await evalIn(ctx, `(() => { const el = document.querySelector('.input-editor'); return el ? (el.innerText || el.textContent || '') : null; })()`)).value);
const clearEditor = async () => {
  await evalIn(ctx, `(() => { const el = document.querySelector('.input-editor'); if (!el) return false; el.scrollIntoView({ block: 'center' }); el.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null); return true; })()`);
  await sleep(200);
};
const pressEnter = async () => {
  for (const type of ['keyDown', 'keyUp']) {
    await c.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }).catch(() => {});
  }
  await sleep(120);
};
const writeDesc = async (multiline) => {
  await clearEditor();
  const lines = multiline ? desc.split('\n') : [desc.replace(/\n+/g, ' ')];
  for (let i = 0; i < lines.length; i++) {
    // 以话题结尾的行先补一个空格，避免回车被话题联想框“吃掉”
    const line = lines[i] + (multiline && i < lines.length - 1 && /#\S+$/.test(lines[i]) ? ' ' : '');
    await c.send('Input.insertText', { text: line });
    await sleep(150);
    if (i < lines.length - 1) await pressEnter();
  }
  await sleep(500);
  const got = await editorText();
  return { ok: normalizeCopy(got || '') === normalizeCopy(desc), got: got || '' };
};
let written = await writeDesc(desc.includes('\n'));
if (!written.ok && desc.includes('\n')) {
  T('按行写入后核对不一致（编辑器内容：' + JSON.stringify(written.got.slice(0, 80)) + '），改用单行写入重试');
  written = await writeDesc(false);
}
if (!written.ok) fail('正文写入后与文案不一致，已停止（未发表）。编辑器内容：' + JSON.stringify(written.got.slice(0, 120)));
T('文案完成（已读回核对' + (written.got.includes('\n') ? '，保留换行' : '') + '）');

// 个人主页使用 3:4 竖封面，横屏作品有 4:3 横封面时再上传分享卡片。
const rectOf = async (sel) => {
  const r = await evalIn(ctx, `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const rr = el.getBoundingClientRect(); if (rr.width <= 0 || rr.height <= 0) return null; return JSON.stringify({ x: Math.round(rr.x + rr.width/2), y: Math.round(rr.y + rr.height/2) }); })()`);
  return r.value ? JSON.parse(r.value) : null;
};
const clickReal = async (p) => { for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) { await race(c.send('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }), 8000, 'mouse').catch(() => {}); await sleep(120); } };
const closeCoverDialogs = async () => {
  for (let i = 0; i < 2; i++) {
    const closed = await evalIn(ctx, `(() => { const dlgs=[...document.querySelectorAll('.weui-desktop-dialog')].filter(d=>d.getBoundingClientRect().width>0 && /编辑.*封面|编辑个人主页卡片|编辑分享卡片|编辑封面/.test(d.innerText||'')); if (!dlgs.length) return 'none'; const d=dlgs[0]; const bs=[...d.querySelectorAll('button')].filter(b=>!b.disabled && b.getBoundingClientRect().width>0 && (b.textContent||'').trim()==='取消'); if(bs.length){bs[bs.length-1].click(); return 'cancel';} return 'no-btn'; })()`);
    if (closed.value === 'none') break;
    await sleep(1200);
  }
};
const openCoverEditor = async (entrySel, label) => {
  // 悬停卡片让“编辑”出现，再点编辑；打不开弹窗时重试，避免偶发点击丢失
  const wrapSel = entrySel.includes('horizon') ? '.horizon-img-wrap' : '.vertical-img-wrap';
  const tag = entrySel.includes('horizon') ? 'share' : 'profile';
  for (let attempt = 1; attempt <= 3; attempt++) {
    await closeCoverDialogs();
    const wrap = await rectOf(wrapSel);
    if (wrap) { await race(c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: wrap.x, y: wrap.y }), 8000, 'mouse').catch(() => {}); await sleep(300); }
    const entry = await waitUntil(() => rectOf(entrySel), 2500);
    if (!entry) { T(label + ' 第' + attempt + '次：找不到编辑按钮'); await sleep(1200); continue; }
    if (attempt === 1) await clickReal(entry);
    else await evalIn(ctx, `document.querySelector(${JSON.stringify(entrySel)})?.click()`);
    let opened = '';
    const openedUntil = Date.now() + 9000;
    while (Date.now() < openedUntil) {
      opened = (await evalIn(ctx, `(() => {
        const hasUp = [...document.querySelectorAll('.single-cover-uploader-wrap')].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        if (hasUp) return 'uploader';
        const pop = [...document.querySelectorAll('*')].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.children.length === 0 && (e.textContent || '').trim() === '直接编辑'; });
        if (pop) return 'popup';
        const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].some(d => { const r = d.getBoundingClientRect(); return r.width > 0 && r.height > 0 && /封面|卡片/.test(d.innerText || ''); });
        if (dlg) return 'dialog';
        return '';
      })()`)).value || '';
      if (opened) break;
      await sleep(300);
    }
    if (opened) { await shot('905-' + tag + '-dialog.png'); return opened; }
    T(label + ' 第' + attempt + '次未打开封面编辑弹窗，重试');
    await sleep(1200);
  }
  await shot('905-' + tag + '-failed.png');
  throw new Error(label + ' 打不开封面编辑弹窗 ' + entrySel);
};
const uploadCoverVia = async (entrySel, file, label) => {
  await openCoverEditor(entrySel, label);
  // 分享卡片可能弹出“使用此素材作为封面?”，“直接编辑”进入裁剪
  for (const [, id] of c.contexts) {
    try {
      const pop = await evalIn(id, `(() => {
        const els = [...document.querySelectorAll('*')].filter(e => { const rr = e.getBoundingClientRect(); return rr.width > 0 && rr.height > 0 && e.children.length === 0 && (e.textContent || '').trim() === '直接编辑'; });
        if (!els.length) return null;
        const el = els[els.length-1]; const rr = el.getBoundingClientRect();
        return JSON.stringify({ x: Math.round(rr.x + rr.width/2), y: Math.round(rr.y + rr.height/2) });
      })()`);
      if (pop.value) {
        const pp = JSON.parse(pop.value); T(label + ' 直接编辑'); await clickReal(pp);
        await waitUntil(async () => (await evalIn(ctx, `[...document.querySelectorAll('.single-cover-uploader-wrap')].some(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; })`)).value, 8000);
        await sleep(300);
        break;
      }
    } catch (e) {}
  }
  const up = await evalIn(ctx, `(() => {
    const els = [...document.querySelectorAll('.single-cover-uploader-wrap')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!els.length) return null;
    const el = els[els.length - 1];
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) });
  })()`);
  if (!up.value) throw new Error(label + ' 没找到上传封面按钮');
  const p = JSON.parse(up.value);
  await c.send('Page.setInterceptFileChooserDialog', { enabled: true });
  const chooserP = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('chooser timeout')), 12000);
    const h = (ev) => { const m = JSON.parse(ev.data); if (m.method === 'Page.fileChooserOpened') { clearTimeout(t); ws.removeEventListener('message', h); resolve(m.params); } };
    ws.addEventListener('message', h);
  });
  await clickReal(p);
  const ch = await chooserP;
  await c.send('DOM.setFileInputFiles', { files: [file], backendNodeId: ch.backendNodeId });
  T(label + ' 已上传');
  // 等裁剪框里的“确认/确定”变为可点（图片处理完成），最多 15 秒
  await waitUntil(async () => (await evalIn(ctx, `[...document.querySelectorAll('button')].some(x => !x.disabled && x.getBoundingClientRect().width > 0 && /^(确认|确定)$/.test((x.textContent || '').trim()))`)).value, 15000, 400);
  await sleep(800);
  for (let attempt = 1; attempt <= 4; attempt++) {
    const cbtn = await evalIn(ctx, `(() => {
      const bs = [...document.querySelectorAll('button')].filter(x => !x.disabled && x.getBoundingClientRect().width > 0 && /^(确认|确定)$/.test((x.textContent || '').trim()));
      if (!bs.length) return null;
      const b = bs[bs.length - 1];
      const r = b.getBoundingClientRect();
      return JSON.stringify({ x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2) });
    })()`);    if (!cbtn.value) { await sleep(1500); if (attempt >= 3) break; continue; }
    await clickReal(JSON.parse(cbtn.value));
    await waitUntil(async () => !(await evalIn(ctx, `!![...document.querySelectorAll('.single-cover-uploader-wrap')].some(e => { const r=e.getBoundingClientRect(); return r.width>0 && r.height>0; })`)).value, 5000);
    const still = await evalIn(ctx, `!![...document.querySelectorAll('.single-cover-uploader-wrap')].some(e => { const r=e.getBoundingClientRect(); return r.width>0 && r.height>0; })`);
    if (!still.value) { T(label + ' 确认完成'); break; }
  }
  await sleep(400);
};
if (LANDSCAPE && cover43) {
  await uploadCoverVia('.vertical-img-wrap .edit-btn', cover34, '个人主页卡片3:4');
  await uploadCoverVia('.horizon-img-wrap .edit-btn', cover43, '分享卡片4:3');
} else {
  await uploadCoverVia('.vertical-img-wrap .edit-btn', cover34, '封面3:4');
}
await sleep(500);
await shot('910-covers-done.png');

function readNativeTime() {
  const visible = el => el && el.getClientRects().length;
  const fields = [...document.querySelectorAll('input[placeholder*="发表时间"],.form-item input')];
  for (const input of fields) {
    if (!visible(input) || !input.value) continue;
    if (!input.placeholder?.includes('发表时间') && !input.closest('.form-item')?.innerText.includes('发表时间')) continue;
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}/.test(input.value)) return input.value;
  }
  const shown = kind => {
    const dt = [...document.querySelectorAll('dl.weui-desktop-picker__'+kind+' dt')].find(visible);
    return dt?.querySelector('input')?.value || dt?.innerText.trim() || '';
  };
  const date = shown('date'), time = shown('time');
  return date && time ? date+' '+time : '';
}

async function selectNativeTime(want) {
  const [year,month,day,hour,minute] = want.match(/\d+/g).map(Number);
  const pad2 = n => String(n).padStart(2, '0');
  const pause = (ms = 260) => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  const one = sel => [...document.querySelectorAll(sel)].find(visible);
  const triggerClick = async (el, label) => {
    if (!visible(el) || el.closest('[disabled],[aria-disabled="true"],[class*="disabled"],[class*="faded"]')) throw Error(label+'不可选');
    el.scrollIntoView({ block: 'center' });
    await pause(120);
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    if (typeof el.focus === 'function') el.focus();
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    el.click();
    await pause(280);
  };

  let calendar = one('dl.weui-desktop-picker__date');
  const dateInput = one('input[placeholder*="请选择发表时间"]') || one('input[placeholder*="发表时间"]') || calendar?.querySelector('input') ||
    [...document.querySelectorAll('.form-item')].find(el=>el.innerText.includes('发表时间') && visible(el.querySelector('input')))?.querySelector('input');
  if (dateInput && visible(dateInput)) {
    await triggerClick(dateInput, '发表时间');
  } else if (calendar) {
    await triggerClick(calendar.querySelector('dt'), '日期菜单');
  } else {
    throw Error('未找到微信预约控件');
  }
  await pause(300);

  const monthShown = () => {
    const strictLabels = [...document.querySelectorAll('.weui-desktop-picker__panel__label')].filter(visible).map(el => (el.innerText || el.textContent || '').trim()).filter(Boolean);
    const broadLabels = strictLabels.length ? strictLabels : [...document.querySelectorAll('[class*="picker"] span, [class*="picker"] button, [class*="date"] span, [class*="calendar"] span')]
      .filter(el => visible(el) && el.children.length === 0)
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(t => /^\d{4}\s*年?$/.test(t) || /^\d{1,2}\s*月$/.test(t) || /\d{4}\s*年\s*\d{1,2}\s*月/.test(t));
    const joined = broadLabels.join(' ');
    const ym = joined.match(/(\d{4})\s*年\s*(\d{1,2})\s*月/);
    if (ym) return [joined, Number(ym[1]), Number(ym[2])];
    const yMatch = joined.match(/(\d{4})\s*年?/);
    const mMatch = joined.match(/(\d{1,2})\s*月/);
    if (mMatch) return [joined, yMatch ? Number(yMatch[1]) : new Date().getFullYear(), Number(mMatch[1])];
    return null;
  };

  if (!monthShown()) {
    const iconBtn = dateInput?.parentElement?.querySelector('i, svg, .weui-desktop-icon-btn') || calendar?.querySelector('dt');
    if (iconBtn && visible(iconBtn)) await triggerClick(iconBtn, '日期图标');
  }

  for (let guard = 0; guard < 18; guard++) {
    const shown = monthShown();
    if (!shown) {
      if (dateInput && !dateInput.readOnly && !dateInput.disabled) {
        dateInput.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(dateInput, dateInput.value.includes('/') ? want.replace(/-/g,'/') : want);
        dateInput.dispatchEvent(new Event('input',{bubbles:true}));
        dateInput.dispatchEvent(new Event('change',{bubbles:true}));
        dateInput.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        dateInput.blur();
        return;
      }
      const diag = [...document.querySelectorAll('[class*="picker"], [class*="date"], [class*="popover"], [class*="dropdown"]')]
        .filter(visible).slice(0, 6).map(e => `${e.tagName}.${String(e.className).slice(0, 60)}=>${(e.innerText||'').replace(/\s+/g,' ').slice(0, 60)}`).join(' | ');
      throw Error('微信日历没有显示年月（现场DOM：' + (diag || '无可见弹窗') + '）');
    }
    const difference = 12 * (year - shown[1]) + month - shown[2];
    if (!difference) break;
    const navBtn = one('.weui-desktop-btn__icon__' + (difference > 0 ? 'right' : 'left')) ||
      one('[class*="picker"] [class*="' + (difference > 0 ? 'right' : 'left') + '"]');
    await triggerClick(navBtn, '切换月份');
    if (monthShown()?.[0] === shown[0]) throw Error('微信日历未切换到目标月份');
  }

  const dayCell = [...document.querySelectorAll('.weui-desktop-picker__panel__bd a, table.weui-desktop-picker__table a, [class*="picker"] td a, [class*="picker"] td div')]
    .find(el => visible(el) && el.children.length === 0 && Number((el.textContent || '').trim()) === day && !el.closest('[class*="faded"],[class*="disabled"]') && !/disabled|faded/.test(el.className || ''));
  await triggerClick(dayCell, '预约日期');

  const clock = one('dl.weui-desktop-picker__time');
  const timeInput = one('input[placeholder*="请选择时间"]') || clock?.querySelector('input');
  if (!one('ol.weui-desktop-picker__time__hour')) {
    if (timeInput && visible(timeInput)) await triggerClick(timeInput, '时间输入框');
    else if (clock?.querySelector('dt')) await triggerClick(clock.querySelector('dt'), '时间菜单');
  }
  await pause(200);
  const hm = pad2(hour) + ':' + pad2(minute);
  const hasWeuiCols = Boolean(one('ol.weui-desktop-picker__time__hour'));
  if (hasWeuiCols) {
    for (const [column, n] of [['hour', hour], ['minute', minute]]) {
      const target = [...document.querySelectorAll('ol.weui-desktop-picker__time__' + column + ' li')]
        .find(el => visible(el) && /^\d+$/.test(el.innerText.trim()) && Number(el.innerText.trim()) === n);
      if (target) {
        const list = target.parentElement;
        if (list && list.scrollHeight > list.clientHeight) {
          list.scrollTop = Math.max(0, target.offsetTop - Math.round(list.clientHeight / 3));
          await pause(120);
        }
      }
      await triggerClick(target, column === 'hour' ? '预约小时' : '预约分钟');
    }
    // 若点选列表后时间框仍未更新到目标时分，兜底直接写入时间输入框
    if (timeInput && visible(timeInput) && !timeInput.readOnly && !timeInput.disabled && (timeInput.value || '').trim() !== hm) {
      timeInput.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(timeInput, hm);
      timeInput.dispatchEvent(new Event('input', { bubbles: true }));
      timeInput.dispatchEvent(new Event('change', { bubbles: true }));
      timeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await pause(260);
    }
  } else if (timeInput && visible(timeInput) && !timeInput.readOnly && !timeInput.disabled) {
    timeInput.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(timeInput, hm);
    timeInput.dispatchEvent(new Event('input', { bubbles: true }));
    timeInput.dispatchEvent(new Event('change', { bubbles: true }));
    timeInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await pause(260);
  } else {
    throw Error('未找到微信时间菜单');
  }
  const active = document.activeElement;
  if (active && typeof active.blur === 'function') active.blur();
  const safeBlank = document.querySelector('.form-item .label');
  if (safeBlank) safeBlank.click();
  await pause(300);
}

function nativeMinute(value) {
  const m = String(value).match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D+(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const [,y,mo,d,h,mm]=m;
  return y+'-'+mo.padStart(2,'0')+'-'+d.padStart(2,'0')+' '+h.padStart(2,'0')+':'+mm;
}

if (DECLARE_ORIGINAL) {
  const origStatus = async () => JSON.parse((await evalIn(ctx, `JSON.stringify((() => {
    const box = document.querySelector('.declare-original-checkbox');
    if (!box || !box.getClientRects().length) return { present: false, checked: false, dialogOpen: false };
    const input = box.querySelector('input[type=checkbox]');
    const checked = Boolean(input?.checked || box.querySelector('.ant-checkbox-checked'));
    const wrp = document.querySelector('.declare-original-dialog .weui-desktop-dialog__wrp');
    const dialogOpen = Boolean(wrp && getComputedStyle(wrp).display !== 'none' && wrp.getBoundingClientRect().width > 0);
    return { present: true, checked, dialogOpen };
  })())`)).value || '{}');

  const initOrig = await origStatus();
  if (!initOrig.present) {
    T('当前账号页面未显示「声明原创」入口，已跳过');
  } else if (initOrig.checked) {
    T('✓ 「声明原创」已处于勾选状态');
  } else {
    await evalIn(ctx, `(() => {
      const box = document.querySelector('.declare-original-checkbox');
      const target = box?.querySelector('label.ant-checkbox-wrapper') || box?.querySelector('input[type=checkbox]');
      if (!target) return false;
      target.scrollIntoView({ block: 'center' });
      target.click();
      return true;
    })()`);
    const afterClick = await waitUntil(async () => {
      const st = await origStatus();
      return (st.checked || st.dialogOpen) ? st : null;
    }, 3500, 200);
    if (afterClick?.dialogOpen) {
      await evalIn(ctx, `(() => {
        const dlg = document.querySelector('.declare-original-dialog');
        const proto = dlg?.querySelector('.original-proto-wrapper');
        if (proto && !proto.querySelector('.ant-checkbox-checked')) {
          (proto.querySelector('label.ant-checkbox-wrapper') || proto.querySelector('input[type=checkbox]'))?.click();
        }
        return true;
      })()`);
      const btnReady = await waitUntil(async () => (await evalIn(ctx, `(() => {
        const dlg = document.querySelector('.declare-original-dialog');
        const btn = [...(dlg?.querySelectorAll('button') || [])].find(b => (b.textContent || '').trim() === '声明原创');
        return Boolean(btn && !btn.disabled && !btn.classList.contains('weui-desktop-btn_disabled'));
      })()`)).value, 3500, 150);
      if (btnReady) {
        await evalIn(ctx, `(() => {
          const dlg = document.querySelector('.declare-original-dialog');
          const btn = [...(dlg?.querySelectorAll('button') || [])].find(b => (b.textContent || '').trim() === '声明原创');
          if (btn && !btn.disabled && !btn.classList.contains('weui-desktop-btn_disabled')) btn.click();
          return true;
        })()`);
      }
      await waitUntil(async () => {
        const st = await origStatus();
        return (st.checked && !st.dialogOpen) ? st : null;
      }, 4000, 200);
    }
    const finalOrig = await origStatus();
    if (!finalOrig.checked) {
      await shot('912-original-fail.png');
      fail('未能勾选「声明原创」，已停止提交');
    }
    T('✓ 已勾选视频号「声明原创」');
  }
}

let schedTime = '';
if (EFFECTIVE_MODE === 'sched') {
  const mode = await evalIn(ctx, `(() => {
    const rows=[...document.querySelectorAll('.form-item')].filter(e=>e.innerText.includes('定时发表'));
    const labels=[...(rows[0]||document).querySelectorAll('label,span')];
    const radio=labels.find(el=>el.getClientRects().length && el.textContent.trim()==='定时');
    if (!radio) return false;
    radio.click(); return true;
  })()`);
  if (!mode?.value) fail('微信页面没有可用的定时发表选项，未提交');
  await waitUntil(async()=>Boolean((await evalIn(ctx,'('+readNativeTime.toString()+')()'))?.value),6000);
  if (copy.schedAt) {
    let lastErr = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      const result = await evalIn(ctx, '(' + selectNativeTime.toString() + ')(' + JSON.stringify(copy.schedText) + ').then(()=>true).catch(e=>e.message)');
      if (result?.value !== true) {
        lastErr = result?.value || '控件没有响应';
      } else {
        lastErr = '';
      }
      schedTime = (await evalIn(ctx, '(' + readNativeTime.toString() + ')()'))?.value || '';
      if (!lastErr && schedTime && nativeMinute(schedTime) === copy.schedText) break;
      if (attempt < 3) {
        T(`预约时间未生效（当前「${schedTime || '空'}」，目标「${copy.schedText}」${lastErr ? '，原因：' + lastErr : ''}），重试设置（第 ${attempt + 1} 次）…`);
        await sleep(600);
      }
    }
    if (lastErr) {
      await shot('915-sched-fail.png');
      fail('微信预约选择失败：' + lastErr + '，未提交');
    }
  } else {
    schedTime = (await evalIn(ctx, '(' + readNativeTime.toString() + ')()'))?.value || '';
  }
  if (!schedTime || (copy.schedAt && nativeMinute(schedTime) !== copy.schedText)) {
    await shot('915-sched-fail.png');
    fail('微信未显示目标预约时间，未提交：' + schedTime);
  }
  T('微信定时发表：' + schedTime);
}

// 保存前最后校验
const who4 = await checkAccount();
T('发表前账号复核: ' + JSON.stringify(who4));
if (who4.finder !== EXPECT_NICK) { console.error('ACCOUNT_CHANGED_BEFORE_PUBLISH: ' + who4.finder); process.exit(13); }
await shot('950-final-before-publish.png');
await checkUpload(() => upload.verify(MODE));

// 点击发表
if (MODE === 'draft') {
  c.events.length = 0;
  const clicked = await evalIn(ctx, `(() => {
    const button = [...document.querySelectorAll('button')].find(b =>
      b.getBoundingClientRect().width && !b.disabled && b.textContent.trim() === '保存草稿');
    if (!button) return false;
    button.click(); return true;
  })()`);
  if (!clicked.value) throw new Error('未找到可用的保存草稿按钮');
  const processed = new Set();
  const notes = [];
  let saved = false;
  for (let i = 0; i < 40 && !saved; i++) {
    await sleep(500);
    for (const event of c.events.filter(e => e.method === 'Network.responseReceived')) {
      const {response,requestId} = event.params;
      if (processed.has(requestId)) continue;
      if (!/\/mmfinderassistant-bin\//.test(response.url)) continue;
      if (!c.events.some(e => e.method === 'Network.loadingFinished' && e.params.requestId === requestId)) continue;
      processed.add(requestId);
      let body = '';
      try { const r = await c.send('Network.getResponseBody',{requestId}); body = r.base64Encoded ? Buffer.from(r.body,'base64').toString() : r.body; } catch {}
      let errCode = null, keys = [];
      try { const j = JSON.parse(body); errCode = (j.errCode !== undefined ? j.errCode : j.err_code); keys = Object.keys(j); } catch {}
      notes.push({ url: response.url, status: response.status, errCode, keys });
      if (response.status >= 200 && response.status < 300 && /(post_draft|draft|save|create)/i.test(response.url) && errCode === 0) { saved = true; }
    }
  }
  if (!saved) {
    const ui = JSON.parse((await evalIn(ctx, `JSON.stringify((() => {
      const toastEls = [...document.querySelectorAll('.weui-desktop-toast,.toast,[class*="toast"],[class*="Toast"]')].filter(e => e.getBoundingClientRect().height > 0);
      const text = toastEls.map(e => (e.textContent || '').trim()).join('|');
      return { toast: text, href: location.href, body: (document.body.innerText || '').slice(0, 200) };
    })())`)).value || '{}');
    notes.push({ ui });
    try { fs.mkdirSync(path.join(ROOT, '.tmp'), { recursive: true }); } catch {}
    fs.writeFileSync(path.join(ROOT, '.tmp', 'draft-debug-' + Date.now() + '.json'), JSON.stringify(notes, null, 2));
    await shot('955-draft-unconfirmed.png');
    saved = /草稿/.test(ui.href || '') || /保存成功|已保存|草稿已保存/.test(ui.toast || '');
  }
  ws.close();
  console.log(saved ? '草稿保存成功' : 'FAIL_REASON: 未确认草稿保存结果，请先检查草稿箱再重试');
  process.exit(saved ? 0 : 4);
}
if (!['publish','sched'].includes(EFFECTIVE_MODE)) throw new Error('未知发表方式');
c.events.length = 0;
if (EFFECTIVE_MODE === 'sched' && copy.schedAt) {
  if (copy.schedAt.getTime() < Date.now() + 5 * 60000) fail('上传后预约时间过近，请重新选择，未提交');
  const result = await evalIn(ctx,'('+readNativeTime.toString()+')()');
  if (nativeMinute(result?.value)!==copy.schedText) fail('提交前微信页面上的预约时间已变更，未提交');
}
const receiptBase = {mode:EFFECTIVE_MODE, account:EXPECT_NICK, finderId:who2.finderId, dir:DIR, file:mp4, desc:desc.slice(0, 60), schedTime};
fs.writeFileSync(receiptFile, JSON.stringify({confirmed:false, ...receiptBase, time:new Date().toISOString()}), {flag:'wx'});
const pub = await evalIn(ctx, `(() => {
  const btns = [...document.querySelectorAll('button')].filter(b => {
    const r = b.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !b.disabled && (b.textContent || '').replace(/\\s+/g, '') === '发表';
  });
  if (!btns.length) return 'no-btn';
  const b = btns[btns.length - 1];
  const r = b.getBoundingClientRect();
  b.click();
  return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
})()`);
T('点击发表: ' + pub.value);
if (!pub.value || pub.value === 'no-btn') {
  try { fs.unlinkSync(receiptFile); } catch {}  // 还没点发表，回执作废，避免下次被误拦
  fail('没有可点击的发表按钮（可能视频/封面未就绪或页面改版）');
}
await sleep(1500);
// 可能的确认弹窗 / 原创分成提示
for (let round = 0; round < 6; round++) {
  // 1) 原创分成提示 → 点“直接发表”
  let direct = null;
  for (const [, id] of c.contexts) {
    try {
      const r = await evalIn(id, `(() => {
        const els = [...document.querySelectorAll('button')].filter(e => { const rr = e.getBoundingClientRect(); return rr.width > 0 && rr.height > 0 && !e.disabled && (e.textContent || '').trim() === '直接发表'; });
        if (!els.length) return null;
        const el = els[els.length-1]; const rr = el.getBoundingClientRect();
        return JSON.stringify({ x: Math.round(rr.x + rr.width/2), y: Math.round(rr.y + rr.height/2) });
      })()`);
      if (r.value) { direct = JSON.parse(r.value); break; }
    } catch (e) {}
  }
  if (direct) { T('原创分成提示 → 直接发表'); await clickAt(direct.x, direct.y); await sleep(3000); continue; }
  // 2) 普通确认弹窗
  const cf = await evalIn(ctx, `(() => {
    const btns = [...document.querySelectorAll('[role="dialog"] button, .weui-desktop-dialog button')].filter(b => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !b.disabled && /^(确定|确认|发表)$/.test((b.textContent || '').trim());
    });
    if (!btns.length) return null;
    const b = btns[btns.length - 1]; const r = b.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: b.textContent.trim() });
  })()`);
  if (!cf.value) break;
  const q = JSON.parse(cf.value);
  T('确认弹窗: ' + q.text);
  await clickAt(q.x, q.y);
  await sleep(2500);
}

// 等待发表完成（抓网络响应 / URL 变化 / toast）
let published = false, pubUrl = '', publishMethod = '';
const checked = new Set();
// 记录发表期间所有 POST 到 mmfinderassistant-bin 的响应，用于定位真实的发表接口
const postProbes = [];
const noteProbe = (requestId, response, request) => {
  const url = String(response?.url || '');
  if (request?.method !== 'POST' || !/\/mmfinderassistant-bin\//.test(url)) return;
  if (postProbes.some(x => x.requestId === requestId)) return;
  postProbes.push({requestId, url: url.split('?')[0], status: response.status});
};
const dumpReceiptDiagnostics = async () => {
  const rows = [];
  for (const probe of postProbes.slice(-15)) {
    let info = '';
    try {
      const body = await race(c.send('Network.getResponseBody', {requestId: probe.requestId}), 4000, 'dump');
      const text = body ? (body.base64Encoded ? Buffer.from(body.body, 'base64').toString() : String(body.body || '')) : '';
      let json = null;
      try { json = JSON.parse(text); } catch {}
      info = json
        ? JSON.stringify({errCode: json.errCode, errMsg: json.errMsg, dataKeys: json.data && typeof json.data === 'object' ? Object.keys(json.data).slice(0, 12) : null})
        : text.slice(0, 200);
    } catch (e) { info = 'BODY_ERR ' + e.message; }
    rows.push({url: probe.url, status: probe.status, body: info});
  }
  try {
    fs.mkdirSync(path.join(ROOT, '.tmp'), {recursive: true});
    const file = path.join(ROOT, '.tmp', 'receipt-debug-' + Date.now() + '.json');
    fs.writeFileSync(file, JSON.stringify(rows, null, 2));
    console.log('回执诊断已写入: ' + file);
  } catch {}
  for (const row of rows) console.log('POST ' + row.url + ' -> ' + row.body);
};
for (let i = 0; i < 20; i++) {
  await sleep(1500);
  for (const e of c.events) {
    if (e.method === 'Network.responseReceived') {
      const {requestId, response} = e.params;
      const request = c.events.find(x => x.method === 'Network.requestWillBeSent' && x.params.requestId === requestId)?.params.request;
      noteProbe(requestId, response, request);
      if (checked.has(requestId)) continue;
      if (!isCreationResponse(response,request) || !c.events.some(x=>x.method==='Network.loadingFinished' && x.params.requestId===requestId)) continue;
      checked.add(requestId);
      const body = await race(c.send('Network.getResponseBody',{requestId}),5000,'receipt').catch(()=>null);
      if (body && acceptedBody(body)) { pubUrl=response.url; published=true; publishMethod='api'; break; }
    }
  }
  if (published) break;
}
// 没有抓到发表接口回执时，改用作品列表核对：发表前已确认列表里没有这条文案，发表后出现即说明已提交成功
if (!published) {
  T('未收到发表接口回执，改用作品列表核对是否已发表');
  await dumpReceiptDiagnostics().catch(() => {});
  const pages = EFFECTIVE_MODE === 'sched' ? 3 : 1;
  for (let i = 0; i < 12 && !published; i++) {
    if (i) await sleep(5000);
    try {
      const hit = await findCopyAny(readPostPage, desc, {pages});
      if (hit) {
        published = true;
        publishMethod = 'post_list';
        pubUrl = 'post_list:status=' + hit.status + ':id=' + (hit.id || '');
        T('作品列表已出现该文案（状态 ' + hit.status + '，ID ' + (hit.id || '') + '），确认发表成功');
      } else T('作品列表核对第 ' + (i + 1) + ' 次：暂未出现');
    } catch (e) { T('作品列表核对异常：' + e.message); }
  }
}
if (published) {
  fs.writeFileSync(receiptFile + '.tmp', JSON.stringify({confirmed:true, ...receiptBase, time:new Date().toISOString(), method:publishMethod}));
  fs.renameSync(receiptFile + '.tmp', receiptFile);
}
if (!published) console.error('FAIL_REASON: 已点击发表但未确认结果，请先核对视频管理列表，再决定是否重试（本机已留“未确认”记录）');
await shot('951-final-after-publish.png');
console.log('RESULT:', JSON.stringify({ account: EXPECT_NICK, dir: path.basename(DIR), mode: EFFECTIVE_MODE, published, schedTime, apiUrl: pubUrl, method: publishMethod }));
ws.close();
process.exit(published ? 0 : 4);



