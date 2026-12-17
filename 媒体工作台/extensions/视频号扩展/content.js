// 隔离世界：把 page-bridge 送来的接口数据解析成作品数据，发给 background 上报
(() => {
  if (window.__sphContentInstalled) return;
  window.__sphContentInstalled = true;

  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    const n = Number(String(v ?? '').replace(/[%,\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };
  const dateTimeOf = (ts) => {
    const n = Number(ts);
    if (!n) return '';
    const d = new Date(n > 1e12 ? n : n * 1000);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const back = (msg) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(msg, (resp) => { void chrome.runtime.lastError; resolve(resp); }); } catch { resolve(null); }
  });

  let account = null;
  let lastFingerprint = '';
  let pendingIngest = [];

  chrome.storage.local.get(['sph_account']).then((s) => { if (s && s.sph_account) account = s.sph_account; }).catch(() => {});

  function extractAccount(json) {
    const fu = json && json.data && json.data.finderUser;
    if (!fu) return null;
    const name = String(fu.nickname || '').trim();
    if (!name) return null;
    return {
      finder: name,
      finderId: String(fu.finderUsername || fu.username || ''),
      fans: num(fu.fansCount),
      feeds: num(fu.feedsCount)
    };
  }

  function digPosts(json) {
    const d = (json && json.data) || {};
    for (const key of ['list', 'post_list', 'object_list', 'objectList', 'feeds', 'posts']) {
      if (Array.isArray(d[key])) return d[key];
    }
    const queue = [json];
    let guard = 0;
    while (queue.length && guard++ < 5000) {
      const cur = queue.shift();
      if (!cur || typeof cur !== 'object') continue;
      for (const v of Object.values(cur)) {
        if (Array.isArray(v) && v.length && v[0] && typeof v[0] === 'object' && ('objectId' in v[0] || 'exportId' in v[0])) return v;
        if (v && typeof v === 'object') queue.push(v);
      }
    }
    return [];
  }

  function titleOf(item) {
    const d = item.desc || item.objectDesc || {};
    if (typeof d === 'string') return d;
    return String(d.description || d.plainText || d.shortTitle || '').replace(/[\r\n\t]+/g, ' ').trim();
  }

  function normalize(posts) {
    return posts.map((it) => ({
      id: String(it.exportId || it.objectId || it.id || ''),
      desc: titleOf(it),
      date: dateTimeOf(it.createTime || it.publishTime),
      plays: num(it.readCount || it.playCount || it.viewCount),
      likes: num(it.likeCount),
      comments: num(it.commentCount),
      forwards: num(it.forwardCount),
      favs: num(it.favCount),
      completion: num(it.fullPlayRate || it.finishRate) * 100,
      avgTime: num(it.avgPlayTimeSec || it.avgPlayTime),
      fastFlip: it.fastFlipRate === undefined || it.fastFlipRate === null ? null : num(it.fastFlipRate) * 100,
      yesterday: num(it.yesterdayReadCount),
      followGain: num(it.followCount),
      followLoss: num(it.cancelFollowCount),
      status: it.status === 1 || it.status === undefined ? '正常' : String(it.status),
      visibility: it.visibleType === 1 || it.visibleType === undefined ? '公开' : String(it.visibleType),
      idRaw: String(it.objectId || it.exportId || '')
    })).filter((w) => w.id);
  }

  function statsOf(works) {
    const sum = (k) => works.reduce((a, w) => a + (Number(w[k]) || 0), 0);
    const avg = (k) => (works.length ? sum(k) / works.length : 0);
    return {
      works: works.length,
      plays: sum('plays'), likes: sum('likes'), comments: sum('comments'),
      forwards: sum('forwards'), favs: sum('favs'),
      avgCompletion: Number(avg('completion').toFixed(2)),
      avgTime: Number(avg('avgTime').toFixed(1)),
      avgFastFlip: (() => {
        const v = works.filter((w) => w.fastFlip !== null);
        return v.length ? Number((v.reduce((a, w) => a + w.fastFlip, 0) / v.length).toFixed(2)) : null;
      })()
    };
  }

  function ingest(posts, url) {
    const works = normalize(posts);
    if (!works.length) return;
    // 身份还没拿到时先排队，等 auth 响应到达后补发，避免丢掉第一页
    if (!account || !account.finder) {
      pendingIngest.push({ posts, url });
      if (pendingIngest.length > 30) pendingIngest.shift();
      return;
    }
    const fp = JSON.stringify([account.finder, works.length, works[0] && works[0].id, works[0] && works[0].plays]);
    if (fp === lastFingerprint) return;
    lastFingerprint = fp;
    const payload = {
      platform: 'channels',
      account: account || { finder: '', finderId: '', fans: null, feeds: null },
      works,
      stats: statsOf(works),
      capturedAt: new Date().toISOString(),
      sourceUrl: url || location.href
    };
    back({ type: 'ingest', payload });
  }

  async function handleAccount(json) {
    const a = extractAccount(json);
    if (!a) return;
    account = a;
    try { await chrome.storage.local.set({ sph_account: a }); } catch {}
    // 补发身份到达前缓存的页面数据
    if (pendingIngest.length) {
      const queued = pendingIngest;
      pendingIngest = [];
      for (const item of queued) ingest(item.posts, item.url);
    }
    back({ type: 'account', account: a });
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'sph-bridge') return;
    const msg = e.data;
    if (msg.type === 'auth' && msg.data) { handleAccount(msg.data); return; }
    if (msg.type === 'api') {
      const url = String(msg.url || '');
      if (/mmfinderassistant-bin\/auth\//.test(url)) handleAccount(msg.data);
      if (/post\/post_list|post_list|finderNewLifePostList/.test(url)) ingest(digPosts(msg.data), url);
      if (/statistic\//.test(url)) {
        // 统计接口暂存，留给后续扩展（数据中心/粉丝趋势）
        try { chrome.storage.local.set({ sph_last_statistic: { at: Date.now(), url } }); } catch {}
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'collect-now') {
      window.postMessage({ source: 'sph-content', type: 'fetch-auth', id: 'collect-auth' }, location.origin);
      window.postMessage({ source: 'sph-content', type: 'navigate-list', id: 'collect-list' }, location.origin);
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });
})();
