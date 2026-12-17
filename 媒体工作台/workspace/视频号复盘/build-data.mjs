// 汇总多账号、多来源的视频号数据 → 可视化看板/data.js
// 来源：① 媒体工作台历史快照（本机导入的 store 快照 + 视频号后台真数据）
//      ② 本机早期采集的 11-14 快照（历史样本数据/out-sph）
//      ③ 发布 skill 新采集的 .data/sph/<账号>/<日期>/（以后每天的增量）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE_LOCAL = path.join(ROOT, '视频号复盘', 'data', 'store-snapshot.json');
const STORE = STORE_LOCAL;
const LEGACY_DIR = path.join(ROOT, '历史样本数据', 'out-sph');
const DOUYIN_CSV = path.join(ROOT, '历史样本数据', 'out', 'douyin-public-feed.csv');
const SNAP_DIRS = [path.join(ROOT, '.data', 'sph')];
const OUT = path.join(ROOT, '可视化看板', 'data.js');
const SUMMARY = path.join(ROOT, '视频号复盘', 'data-summary.json');
const HIDDEN_FILE = path.join(ROOT, '视频号复盘', 'hidden-accounts.json');
const hiddenConfig = (() => {
  try { return JSON.parse(fs.readFileSync(HIDDEN_FILE, 'utf8')); } catch { return { ids: [], names: [] }; }
})();
const isHidden = (a) =>
  (hiddenConfig.ids || []).includes(a.id) || (hiddenConfig.names || []).includes(a.name);

const readCsv = (text) => {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift().map((h) => h.replace(/^\ufeff/, '').trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
};

const num = (v) => { const n = Number(String(v ?? '').replace(/[%,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
// 统一按北京时间显示（以前数字时间戳按 UTC 格式化，会差 8 小时、0-8 点的作品落到前一天）
const BJ_FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const bj = (ms) => BJ_FMT.format(new Date(ms)).replace('T', ' ');
const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; }
  const n = Number(v); if (!n) return 0;
  return n > 1e12 ? n : n * 1000;
};
const dayOf = (v) => {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(?!T)/.test(String(v))) return String(v).slice(0, 10);
  const ms = toMs(v); return ms ? bj(ms).slice(0, 10) : '';
};
const dateTimeOf = (v) => {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(?!T)/.test(String(v))) return String(v).slice(0, 16);
  const ms = toMs(v); return ms ? bj(ms).slice(0, 16) : '';
};
// 实验口径：单条互动 = 喜欢 + 评论 + 转发 + 推荐/收藏；达到 PASS_LINE 记为“达标”
const PASS_LINE = Number(process.env.PASS_LINE || 100);
const interactionsOf = (w) => num(w.likes) + num(w.comments) + num(w.forwards) + num(w.favs);
const maskId = (id) => (id ? String(id).slice(0, 10) + '…' + String(id).slice(-7) : '');

// ---------- ① 历史快照（本机导入） ----------
// 新电脑/干净包没有历史快照时按空数据处理（以前文件不存在会直接报错，看板重建失败）
const store = (() => { try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { return { accounts: [], accountData: {} }; } })();
const cards = store.accounts || [];
const accounts = new Map();

for (const [key, d] of Object.entries(store.accountData || {})) {
  if (!key.startsWith('channels:')) continue;
  const id = key.slice('channels:'.length);
  const name = d.account?.name || '未命名视频号';
  const card = cards.find((c) => c.platform === 'channels' && c.accountId === id);
  const works = (d.contents || []).map((c) => ({
    id: c.id,
    title: c.title || '（无标题）',
    publishedAt: Number(c.publishedAt) || 0,
    date: dateTimeOf(c.publishedAt),
    plays: num(c.views),
    likes: num(c.likes),
    comments: num(c.comments),
    forwards: num(c.shares),
    favs: num(c.favorites),
    completion: num(c.completionRate),
    avgTime: num(c.avgWatchDuration),
    fastFlip: c.fastFlipRate === undefined || c.fastFlipRate === null ? null : num(c.fastFlipRate),
    status: c.status === 1 || c.status === undefined ? '正常' : String(c.status),
    visibility: c.visibility === 1 || c.visibility === undefined ? '公开' : String(c.visibility),
    series: (d.seriesByContent?.[c.id] || []).map((p) => ({
      date: dayOf(p.date), plays: num(p.views), likes: num(p.likes), comments: num(p.comments), forwards: num(p.shares), favs: num(p.favorites),
    })),
  }));
  const daily = (d.dailySeries || []).map((p) => ({
    date: dayOf(p.date), plays: num(p.views), likes: num(p.likes), comments: num(p.comments), forwards: num(p.shares), favs: num(p.favorites), followerGain: num(p.followerGain),
  }));
  const snap = (d.snapshots || []).slice(-1)[0];
  const partialCapture = (d.contents || []).length < (d.reportedTotal ?? 0);
  const days = daily.map((p) => ({ ...p, kind: 'daily' }));
  if (snap) {
    const m = snap.metrics || {};
    days.push({
      date: dayOf(snap.capturedAt), capturedAt: snap.capturedAt, kind: 'cumulative',
      plays: num(m.views), likes: num(m.likes), comments: num(m.comments), forwards: num(m.shares), favs: num(m.favorites),
      followers: num(m.followers), followerGain: num(m.followerGain), followerLoss: num(m.followerLoss),
    });
  }
  accounts.set(id, {
    id, name, maskedId: maskId(id),
    source: ['媒体工作台 · 历史快照导入'],
    works, days, daily,
    fans: snap && !partialCapture ? num(snap.metrics?.followers) : null,
    feeds: d.reportedTotal ?? works.length,
    reportedTotal: d.reportedTotal ?? works.length,
    lastVerifiedAt: card?.lastVerifiedAt || snap?.capturedAt || '',
    status: card?.status || 'logged-in',
    updatedAt: d.updatedAt || snap?.capturedAt || '',
  });
}

// ---------- ② 11-14 本机 CDP 采集（补齐 ゞ 账号的 5 条作品） ----------
if (fs.existsSync(path.join(LEGACY_DIR, 'sph-posts.csv'))) {
  const rows = readCsv(fs.readFileSync(path.join(LEGACY_DIR, 'sph-posts.csv'), 'utf8'));
  const legacyWorks = rows.map((r) => ({
    id: r['作品ID'],
    title: r['作品描述'] || `作品 ${String(r['发布时间']).slice(0, 10)}`,
    publishedAt: 0,
    date: r['发布时间'],
    plays: num(r['播放(readCount)']), likes: num(r['喜欢(likeCount)']), comments: num(r['评论(commentCount)']),
    forwards: num(r['转发(forwardCount)']), favs: num(r['推荐或收藏(favCount)']),
    completion: num(r['完播率(fullPlayRate)']), avgTime: num(r['平均播放时长秒(avgPlayTimeSec)']),
    fastFlip: num(r['快划率(fastFlipRate)']), status: r['状态'] || '正常', visibility: r['可见性'] || '公开', series: [],
  }));
  const target = [...accounts.values()].find((a) => a.works.some((w) => legacyWorks.some((lw) => lw.id === w.id)));
  if (target) {
    const byId = new Map(target.works.map((w) => [w.id, w]));
    for (const lw of legacyWorks) {
      const old = byId.get(lw.id);
      byId.set(lw.id, old ? { ...old, ...lw, series: old.series || [] } : lw);
    }
    target.works = [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    // 用完整作品列表重算 11-14 累计
    const day = target.days.find((d2) => d2.kind === 'cumulative') || { kind: 'cumulative', date: '2026-11-14' };
    day.plays = target.works.reduce((s, w) => s + w.plays, 0);
    day.likes = target.works.reduce((s, w) => s + w.likes, 0);
    day.comments = target.works.reduce((s, w) => s + w.comments, 0);
    day.forwards = target.works.reduce((s, w) => s + w.forwards, 0);
    day.favs = target.works.reduce((s, w) => s + w.favs, 0);
    day.capturedAt = day.capturedAt || '2026-11-14T02:04:11.437Z';
    day.date = day.date || '2026-11-14';
    if (!target.days.includes(day)) target.days.push(day);
    target.source.push('本机 CDP 扫码采集 · 2026-11-14');
    target.feeds = Math.max(target.reportedTotal || 0, target.works.length);
    target.reportedTotal = target.feeds;
    target.works = target.works.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  } else {
    accounts.set('legacy-unknown', {
      id: 'legacy-unknown', name: '本机扫码账号（11-14）', maskedId: '',
      source: ['本机 CDP 扫码采集 · 2026-11-14'], works: legacyWorks,
      days: [{ date: '2026-11-14', kind: 'cumulative', plays: legacyWorks.reduce((s, w) => s + w.plays, 0), likes: 0, comments: 0, forwards: 0, favs: 0 }],
      daily: [], fans: null, feeds: legacyWorks.length, reportedTotal: legacyWorks.length, lastVerifiedAt: '2026-11-14T02:04:11.437Z', status: 'logged-in', updatedAt: '',
    });
  }
}

// ---------- ③ 以后每天的增量（skill 采集的 .data/sph/<账号>/<日期>/） ----------
const loadSnapshots = (rootDir) => {
  if (!fs.existsSync(rootDir)) return;
  for (const accountDir of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!accountDir.isDirectory()) continue;
    const accPath = path.join(rootDir, accountDir.name);
    // 按日期升序处理：后面的快照覆盖前面的，同时把每天的数据串成单条作品的增长曲线
    const dayDirs = fs.readdirSync(accPath, { withFileTypes: true }).filter((d) => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));
    for (const dayDir of dayDirs) {
      if (!dayDir.isDirectory()) continue;
      const dir = path.join(accPath, dayDir.name);
      const dataFile = path.join(dir, 'data.json');
      const accFile = path.join(dir, 'account.json');
      if (!fs.existsSync(dataFile)) continue;
      let data, meta;
      try { data = JSON.parse(fs.readFileSync(dataFile, 'utf8')); meta = fs.existsSync(accFile) ? JSON.parse(fs.readFileSync(accFile, 'utf8')) : {}; } catch { continue; }
      const id = meta.finderId || data.account?.finderId || '';
      const name = meta.finder || data.account?.finder || accountDir.name;
      let target = (id && accounts.get(id)) || [...accounts.values()].find((a) => a.name === name);
      const works = (data.works || []).map((w) => ({
        id: w.id, title: w.desc || `作品 ${String(w.date).slice(0, 10)}`, publishedAt: 0, date: w.date,
        plays: num(w.plays), likes: num(w.likes), comments: num(w.comments), forwards: num(w.forwards), favs: num(w.favs),
        completion: num(w.completion), avgTime: num(w.avgTime), fastFlip: num(w.fastFlip),
        status: w.status || '正常', visibility: w.visibility || '公开', series: [],
      }));
      if (!target) {
        target = { id: id || accountDir.name, name, maskedId: maskId(id), source: ['发布 skill 顺带采集'], works: [], days: [], daily: [], fans: null, feeds: works.length, reportedTotal: works.length, lastVerifiedAt: meta.capturedAt || '', status: 'logged-in', updatedAt: '' };
        accounts.set(target.id, target);
      }
      const date = dayDir.name.replace(/_/g, '-');
      const byId = new Map(target.works.map((w) => [w.id, w]));
      for (const w of works) {
        const old = byId.get(w.id);
        const series = (old && Array.isArray(old.series) ? old.series : []).filter((p) => p.date !== date);
        series.push({ date, plays: w.plays, likes: w.likes, comments: w.comments, forwards: w.forwards, favs: w.favs });
        series.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        byId.set(w.id, { ...w, series });
      }
      target.works = [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
      target.days = target.days.filter((d) => !(d.kind === 'cumulative' && d.date === date));
      target.days.push({ date, capturedAt: meta.capturedAt || data.account?.capturedAt || '', kind: 'cumulative',
        plays: num(data.stats?.plays), likes: num(data.stats?.likes), comments: num(data.stats?.comments),
        forwards: num(data.stats?.forwards), favs: num(data.stats?.favs), followers: num(meta.fans) || undefined });
      target.fans = num(meta.fans) || target.fans;
      target.source = [...new Set([...target.source, '发布 skill 顺带采集'])];
      target.feeds = Math.max(target.feeds || 0, target.works.length);
    }
  }
};
for (const dir of SNAP_DIRS) loadSnapshots(dir);

// ---------- ④ 抖音公开样本 ----------
let douyin = [];
if (fs.existsSync(DOUYIN_CSV)) {
  douyin = readCsv(fs.readFileSync(DOUYIN_CSV, 'utf8')).map((r) => ({
    id: r['aweme_id'], author: r['author'], title: r['desc'],
    date: dateTimeOf(r['create_time']), likes: num(r['digg_count']), comments: num(r['comment_count']),
    collects: num(r['collect_count']), shares: num(r['share_count']),
    durationSec: Math.round(num(r['duration_ms']) / 1000), url: r['url'],
  })).sort((a, b) => b.likes - a.likes);
}

const accountList = [...accounts.values()].filter((a) => !isHidden(a)).map((a) => {
  const sortedWorks = [...a.works].sort((x, y) => String(y.date).localeCompare(String(x.date)));
  const days = [...a.days].sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const latestCumulative = [...days].reverse().find((d) => d.kind === 'cumulative');
  const totals = latestCumulative ? {
    plays: latestCumulative.plays, likes: latestCumulative.likes, comments: latestCumulative.comments,
    forwards: latestCumulative.forwards, favs: latestCumulative.favs, followers: latestCumulative.followers,
  } : { plays: sortedWorks.reduce((s, w) => s + w.plays, 0), likes: 0, comments: 0, forwards: 0, favs: 0 };
  const withInter = sortedWorks.map((w) => {
    const interactions = interactionsOf(w);
    return { ...w, interactions, passed: interactions >= PASS_LINE };
  });
  const passedWorks = withInter.filter((w) => w.passed);
  return {
    ...a, works: withInter, days,
    passLine: PASS_LINE,
    passCount: passedWorks.length,
    bestInteractions: withInter.reduce((m, w) => Math.max(m, w.interactions), 0), daily: [...(a.daily || [])].sort((x, y) => String(x.date).localeCompare(String(y.date))),
    totals, avgCompletion: sortedWorks.length ? Number((sortedWorks.reduce((s, w) => s + w.completion, 0) / sortedWorks.length).toFixed(2)) : 0,
    avgTime: sortedWorks.length ? Number((sortedWorks.reduce((s, w) => s + w.avgTime, 0) / sortedWorks.length).toFixed(1)) : 0,
    avgFastFlip: (() => {
      const valid = sortedWorks.filter((w) => w.fastFlip !== null && w.fastFlip !== undefined);
      return valid.length ? Number((valid.reduce((s, w) => s + w.fastFlip, 0) / valid.length).toFixed(2)) : null;
    })(),
    updatedAt: a.updatedAt || a.lastVerifiedAt || days.at(-1)?.capturedAt || '',
  };
}).sort((a, b) => b.totals.plays - a.totals.plays);

const data = {
  generatedAt: new Date().toISOString(),
  meta: {
    note: '视频号多账号复盘：数据来自媒体工作台历史快照（本机导入）+ 浏览器扩展采集 + 发布 skill 顺带采集；抖音公开样本仅作参考。',
    sources: ['媒体工作台历史快照', '浏览器扩展采集', '发布 skill 顺带采集'],
    accountCount: accountList.length,
    passLine: PASS_LINE,
    passCount: accountList.reduce((s, a) => s + a.passCount, 0),
    passAccounts: accountList.filter((a) => a.passCount > 0).length,
    workCount: accountList.reduce((s, a) => s + a.works.length, 0),
  },
  accounts: accountList,
  douyin,
};
fs.writeFileSync(OUT, `// 由 视频号复盘/build-data.mjs 生成，请勿手改\nwindow.DATA = ${JSON.stringify(data, null, 2)};\n`, 'utf8');
fs.writeFileSync(SUMMARY, JSON.stringify({ generatedAt: data.generatedAt, accounts: accountList.map((a) => ({ id: a.id, name: a.name, works: a.works.length, passCount: a.passCount, bestInteractions: a.bestInteractions, days: a.days.length, daily: a.daily.length, totals: a.totals, fans: a.fans, reportedTotal: a.reportedTotal, source: a.source })) }, null, 2), 'utf8');
console.log('accounts:', accountList.length, '| works:', data.meta.workCount, '| douyin:', douyin.length);
for (const a of accountList) console.log(`- ${a.name}: works=${a.works.length} days=${a.days.length} daily=${a.daily.length} plays=${a.totals.plays} fans=${a.fans}`);
console.log('written:', OUT);
