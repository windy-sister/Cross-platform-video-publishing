// 顺带采集当前登录视频号的作品数据（只读，不发布、不改数据）
// 用法：node tools/sph/collect-data.mjs <调试端口> [目标视频号昵称] [--out 输出根目录]
// 说明：连到已登录 channels.weixin.qq.com 的标签页，用 SPA 路由进入视频管理，
//       拦截它自己发出的 mmfinderassistant-bin/post/post_list 响应，落 JSON + CSV。
import fs from 'node:fs';
import path from 'node:path';
import {wechatMetrics,numeric} from './video-insights.mjs';

const PORT = Number(process.argv[2]);
const args = process.argv.slice(3);
const EXPECT_NICK = args[0] && !args[0].startsWith('--') ? args[0] : '';
const outIdx = args.indexOf('--out');
const OUT_ROOT = outIdx >= 0 && args[outIdx + 1]
  ? path.resolve(args[outIdx + 1])
  : path.join(process.cwd(), '.data', 'sph');
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const race = (p, ms, l) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout ' + l)), ms))]);
const T0 = Date.now();
const T = (s) => console.log(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ${s}`);

function makeClient(ws) {
  let seq = 0; const pending = new Map(); const events = []; const contexts = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method) events.push(m);
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) contexts.set(m.params.context.auxData.frameId, m.params.context.id);
    if (m.method === 'Runtime.executionContextDestroyed') { for (const [k, v] of contexts) if (v === m.params.executionContextId) contexts.delete(k); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { send, events, contexts };
}

const list = await (await fetch(`${BASE}/json/list`)).json();
const pages = list.filter((t) => t.type === 'page' && String(t.url || '').includes('channels.weixin.qq.com'));
if (!pages.length) { console.error('NO_PAGE: 没有找到 channels.weixin.qq.com 标签页，请先登录视频号助手'); process.exit(2); }
T('候选标签页: ' + JSON.stringify(pages.map((p) => p.url.slice(0, 60))));

const AUTH_EXPR = `(async () => {
  try {
    const resp = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '', rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7 })
    });
    const j = await resp.json();
    return JSON.stringify({
      errCode: j.errCode,
      finder: j.data && j.data.finderUser ? j.data.finderUser.nickname : null,
      finderId: j.data && j.data.finderUser ? (j.data.finderUser.finderUsername || j.data.finderUser.username || '') : '',
      feeds: j.data && j.data.finderUser ? j.data.finderUser.feedsCount : null,
      fans: j.data && j.data.finderUser ? j.data.finderUser.fansCount : null,
      user: j.data && j.data.userAttr ? j.data.userAttr.nickname : null
    });
  } catch (e) { return JSON.stringify({ err: String(e) }); }
})()`;

async function pageAuth(page) {
  const w = new WebSocket(page.webSocketDebuggerUrl);
  try {
    await race(new Promise((res, rej) => { w.addEventListener('open', res); w.addEventListener('error', rej); }), 8000, 'open');
    const cc = makeClient(w);
    await race(cc.send('Runtime.enable'), 8000, 'rt').catch(() => {});
    const r = await race(cc.send('Runtime.evaluate', { expression: AUTH_EXPR, returnByValue: true, awaitPromise: true }), 12000, 'auth');
    return JSON.parse((r && r.result && r.result.value) || '{}');
  } catch { return null; } finally { try { w.close(); } catch {} }
}

// 多标签页时优先挑登录成目标昵称的那个（新标签页会回落默认号，见坑 1）
let chosenPage = null, chosenWho = null;
for (const p of pages) {
  const w = await pageAuth(p);
  T('标签页 ' + String(p.url || '').slice(0, 45) + ' -> ' + JSON.stringify(w));
  if (w && w.finder && (!EXPECT_NICK || w.finder === EXPECT_NICK)) { chosenPage = p; chosenWho = w; break; }
}
if (!chosenPage) {
  if (EXPECT_NICK) { console.error(`ACCOUNT_MISMATCH: 没有登录为「${EXPECT_NICK}」的标签页，拒绝采集`); process.exit(10); }
  console.error('NOT_LOGGED_IN: 取不到当前视频号身份，请先登录并选中视频号'); process.exit(3);
}

const ws = new WebSocket(chosenPage.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
const c = makeClient(ws);
for (const m of ['Page.enable', 'Runtime.enable', 'Network.enable']) await race(c.send(m), 10000, m).catch(() => {});
await sleep(600);

const evalIn = async (ctx, expr, byValue = true) => {
  const p = { expression: expr, returnByValue: byValue, awaitPromise: true };
  if (ctx) p.contextId = ctx;
  return (await race(c.send('Runtime.evaluate', p), 20000, 'eval')).result;
};

const who = chosenWho;
T('使用标签页: ' + String(chosenPage.url || '').slice(0, 60));
T('当前登录: ' + JSON.stringify(who));

// 用 SPA 路由强制重新加载作品列表（不改 URL、不刷新整页，避免丢登录态）
const pushRoute = async (route) => {
  const r = await evalIn(null, `(() => {
    const app = document.querySelector('#app'); const vm = app && app.__vue__; const router = vm && vm.$router;
    if (!router) return 'no-router';
    try { router.push('${route}'); return 'pushed'; } catch (e) { return 'err:' + e.message; }
  })()`).catch(() => null);
  return r && r.value;
};
let href = String((await evalIn(null, 'location.href')).value || '');
T('起始 URL: ' + href);
if (href.includes('/post/list')) {
  T('已在视频管理，先切走再切回以触发接口刷新');
  await pushRoute('/platform');
  await sleep(1800);
}
T('进入视频管理: ' + (await pushRoute('/platform/post/list')));
await sleep(4000);
// 等 post_list 响应回来（最多 20 秒）
const API_RE = /mmfinderassistant-bin\/(?:post\/(?:post_list|finderNewLifePostList)|statistic\/post_list)/i;
let captured = [];
for (let i = 0; i < 20 && !captured.length; i++) {
  captured = [...new Set(c.events
    .filter((e) => e.method === 'Network.responseReceived' && API_RE.test(e.params.response.url))
    .map((e) => e.params.requestId))];
  if (!captured.length) await sleep(1000);
}
if (!captured.length) { console.error('NO_DATA: 没有捕获到 post_list 接口响应'); process.exit(11); }
T('捕获到接口响应数: ' + captured.length);

const bodies = [];
for (const requestId of captured) {
  try {
    const r = await race(c.send('Network.getResponseBody', { requestId }), 12000, 'body');
    const text = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body;
    if (!text || text.length > 8_000_000) continue;
    let json; try { json = JSON.parse(text); } catch { continue; }
    bodies.push({ json, text, size: text.length });
  } catch {}
}
if (!bodies.length) { console.error('NO_DATA: 响应体为空'); process.exit(11); }

function digPosts(json) {
  const d = (json && json.data) || {};
  for (const key of ['list', 'post_list', 'object_list', 'objectList', 'feeds', 'posts']) {
    if (Array.isArray(d[key])) return d[key];
  }
  const queue = [json]; let guard = 0;
  while (queue.length && guard++ < 5000) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object') continue;
    for (const [k, v] of Object.entries(cur)) {
      if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && ('objectId' in v[0] || 'exportId' in v[0])) return v;
      if (v && typeof v === 'object') queue.push(v);
    }
  }
  return [];
}
const best = bodies.map((b) => ({ ...b, posts: digPosts(b.json) })).sort((a, b) => b.posts.length - a.posts.length)[0];
const pickId = (it) => String(it.exportId || it.objectId || it.object_id || it.id || '');
const seen = new Set();
const posts = [];
function appendPage(items) {
  for (const it of items) {
    const id=pickId(it);
    if (!id) throw Error('作品缺少 ID，保留上次采集');
    if (!seen.has(id)) {seen.add(id); posts.push(it);}
  }
}
appendPage(best.posts);
let pageData=best.json.data;
let total=Number(pageData?.totalCount??NaN);
if (!posts.length && !(Array.isArray(pageData?.list) && total===0)) throw Error('没有识别到作品列表');
for (let p=2; ;p++) {
  if (Number.isFinite(total) && seen.size>=total) break;
  if (!Number.isFinite(total) && (pageData.continueFlag===false || (!pageData.continueFlag && digPosts({data:pageData}).length<20))) break;
  if (!who.finderId) throw Error('未识别账号，无法读取完整作品列表');
  const body={pageSize:20,currentPage:p,userpageType:11,stickyOrder:true,timestamp:String(Date.now()),
    _log_finder_uin:'',_log_finder_id:who.finderId,rawKeyBuff:'',pluginSessionId:null,scene:7,reqScene:7};
  const rr=await evalIn(null,`(async()=>{
    const resp=await fetch('/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list',{
      method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(${JSON.stringify(body)})});
    if (!resp.ok) throw Error('读取失败');
    return await resp.text();
  })()`);
  const json=JSON.parse(rr?.value||'null');
  pageData=json?.data;
  if (!pageData || Number(json.errCode||0)!==0) throw Error('视频号分页失败，保留上次采集');
  const items=digPosts(json), before=seen.size;
  if (pageData.totalCount!=null) total=Number(pageData.totalCount);
  if (!items.length && !Number.isFinite(total) && Array.isArray(pageData.list) && !pageData.continueFlag) break;
  appendPage(items);
  if (seen.size===before) throw Error('视频号分页未返回新作品，保留上次采集');
  T('已读取 '+seen.size+' 条作品');
}
const verified=await pageAuth(chosenPage);
if (!verified || verified.finder!==who.finder || verified.finderId!==who.finderId) throw Error('采集中账号发生变化，未写入数据');
T('作品数（去重后）: '+posts.length);

const rf = (obj, ...keys) => {
  for (const k of keys) {
    const v = obj && obj[k];
    if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) return v;
  }
  return '';
};
const int = (v) => { const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) ? Math.round(n) : 0; };
const fmtTime = (v) => {
  const n = Number(v); if (!n) return '';
  const d = new Date(n > 1e12 ? n : n * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const descOf = (it) => {
  const d = it.desc || it.objectDesc || {};
  if (typeof d === 'string') return d;
  return String(rf(d, 'description', 'plainText', 'title', 'shortTitle') || '');
};
const works = posts.map((it) => ({
  id: String(rf(it, 'exportId', 'objectId', 'object_id', 'id') || ''),
  desc: descOf(it).replace(/[\r\n\t]+/g, ' ').trim(),
  date: fmtTime(it.effectiveTime || it.publishTime || it.createTime || it.create_time),
  scheduled: Boolean(it.effectiveTime && it.handleStatus===2),
  plays: numeric(rf(it, 'readCount', 'playCount', 'viewCount')),
  likes: numeric(rf(it, 'likeCount', 'like_count')),
  comments: numeric(rf(it, 'commentCount', 'comment_count')),
  forwards: numeric(rf(it, 'forwardCount', 'forward_count')),
  favs: numeric(rf(it, 'favCount', 'fav_count')),
  ...wechatMetrics(it),
  yesterday: int(rf(it, 'yesterdayReadCount', 'yesterday_read_count')),
  followGain: int(rf(it, 'followCount', 'follow_count')),
  followLoss: int(rf(it, 'cancelFollowCount', 'cancel_follow_count')),
  status: it.status === 1 || it.status === undefined ? '正常' : String(it.status),
  visibility: it.visibleType === 1 || it.visibleType === undefined ? '公开' : String(it.visibleType),
}));

if (args.includes('--insights')) {
  const {collectWechatInsights}=await import('./wechat-insights.mjs');
  try {await collectWechatInsights(evalIn,posts,works,who,T);}
  catch {T('未读取全部评论，请检查视频号助手评论管理页面');}
  const after=await pageAuth(chosenPage);
  if (!after || after.finder!==who.finder || after.finderId!==who.finderId) throw Error('评论采集后账号未确认，未写入数据');
}
const safe = (s) => String(s || 'unknown').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
// 用本机本地日期（北京时间）分目录；以前用 UTC，北京时间 0-8 点采集会落进前一天
const day = (() => { const d = new Date(); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
const dir = path.join(OUT_ROOT, safe(who.finder), day);
fs.mkdirSync(dir, { recursive: true });

// 合并同一天已有快照：单次采集可能只抓到第一页，不能把之前扩展/分页采到的作品覆盖掉
let existingWorks = [];
try {
  const old = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  existingWorks = Array.isArray(old.works) ? old.works : [];
} catch {}
const byId = new Map();
for (const w of existingWorks) { if (w && w.id) byId.set(String(w.id), w); }
for (const w of works) {
  if (!w?.id) continue;
  const old=byId.get(String(w.id));
  if (old?.threads?.length && !w.threads && w.comments>0) {
    w.threads=old.threads;
    w.commentsComplete=false;
  }
  byId.set(String(w.id),w);
}
const merged = [...byId.values()].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
if (existingWorks.length) T(`合并已有 ${existingWorks.length} 条 + 本次 ${works.length} 条 → ${merged.length} 条`);

const sum = (k) => merged.reduce((a, w) => a + Number(w[k] || 0), 0);
const avg = (k) => (merged.length ? sum(k) / merged.length : 0);
const stats = {
  works: merged.length,
  plays: sum('plays'), likes: sum('likes'), comments: sum('comments'),
  forwards: sum('forwards'), favs: sum('favs'),
  avgCompletion: Number(avg('completion').toFixed(2)),
  avgTime: Number(avg('avgTime').toFixed(1)),
  avgFastFlip: Number(avg('fastFlip').toFixed(2)),
};

const rawText = bodies.slice().sort((a, b) => b.size - a.size)[0].text;
fs.writeFileSync(path.join(dir, 'account.json'), JSON.stringify({ ...who, capturedAt: new Date().toISOString(), outputDir: dir }, null, 2), 'utf8');
fs.writeFileSync(path.join(dir, 'post_list.raw.json'), rawText, 'utf8');
const temp=path.join(dir,'data.json.tmp');
fs.writeFileSync(temp, JSON.stringify({ account: who, stats, works: merged, capturedIds:[...seen], insightsVersion:1 }, null, 2), 'utf8');
fs.renameSync(temp,path.join(dir,'data.json'));

const header = ['作品描述', '发布时间', '播放(readCount)', '喜欢(likeCount)', '评论(commentCount)', '转发(forwardCount)', '推荐或收藏(favCount)', '完播率(fullPlayRate)', '平均播放时长秒(avgPlayTimeSec)', '昨日播放', '涨粉(followCount)', '取关(cancelFollowCount)', '快划率(fastFlipRate)', '状态', '可见性', '作品ID'];
const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const csv = [header.join(',')].concat(merged.map((w) => [
  w.desc, w.date, w.plays, w.likes, w.comments, w.forwards, w.favs,
  w.completion==null?'':w.completion.toFixed(2) + '%', w.avgTime?.toFixed(1), w.yesterday, w.followGain, w.followLoss,
  w.fastFlip==null?'':w.fastFlip.toFixed(2) + '%', w.status, w.visibility, w.id,
].map(esc).join(','))).join('\n');
fs.writeFileSync(path.join(dir, 'posts.csv'), '\ufeff' + csv, 'utf8');

console.log('RESULT:', JSON.stringify({ account: who.finder, wechat: who.user, works: stats.works, plays: stats.plays, favs: stats.favs, forwards: stats.forwards, dir }));
T('已保存: ' + dir);
T('文件: account.json / post_list.raw.json / data.json / posts.csv');
ws.close();
process.exit(0);
