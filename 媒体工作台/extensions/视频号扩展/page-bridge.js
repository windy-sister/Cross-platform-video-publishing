// MAIN world：拦截视频号助手自己发出的接口响应，转给 content 脚本
(() => {
  if (window.__sphBridgeInstalled) return;
  window.__sphBridgeInstalled = true;
  const API_RE = /mmfinderassistant-bin\/(?:auth\/|post\/post_list|post\/finderNewLifePostList|statistic\/|comment\/)/i;
  const send = (type, url, data) => {
    try { window.postMessage({ source: 'sph-bridge', type, url, data }, location.origin); } catch {}
  };

  // fetch
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      try {
        const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
        if (API_RE.test(url)) {
          p.then(res => {
            if (res && res.ok) res.clone().json().then(d => send('api', url, d)).catch(() => {});
          }).catch(() => {});
        }
      } catch {}
      return p;
    };
  }

  // XHR
  const XHR = window.XMLHttpRequest;
  if (XHR && XHR.prototype) {
    const origOpen = XHR.prototype.open;
    const origSend = XHR.prototype.send;
    XHR.prototype.open = function (method, url, ...rest) {
      this.__sphUrl = url;
      return origOpen.call(this, method, url, ...rest);
    };
    XHR.prototype.send = function (...args) {
      try {
        if (API_RE.test(this.__sphUrl || '')) {
          this.addEventListener('load', () => {
            try { send('api', this.__sphUrl, JSON.parse(this.responseText)); } catch {}
          });
        }
      } catch {}
      return origSend.apply(this, args);
    };
  }

  // content -> page 请求：取账号身份 / 触发列表刷新
  async function collectAllPages() {
    try {
      const authResp = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '', rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7 })
      });
      const auth = await authResp.json();
      const fu = auth && auth.data && auth.data.finderUser;
      if (!fu) return;
      const finderId = String(fu.finderUsername || fu.username || '');
      if (!finderId) return;
      // 等 content 收到 auth 并保存账号，避免第一页因身份未就绪被丢
      await new Promise((r) => setTimeout(r, 300));
      let total = null;
      for (let p = 1; p <= 50; p++) {
        const body = {
          pageSize: 20,
          currentPage: p,
          userpageType: 11,
          stickyOrder: true,
          timestamp: String(Date.now()),
          _log_finder_uin: '',
          _log_finder_id: finderId,
          rawKeyBuff: '',
          pluginSessionId: null,
          scene: 7,
          reqScene: 7
        };
        const resp = await fetch('/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const json = await resp.json();
        window.postMessage({ source: 'sph-bridge', type: 'api', url: '/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list', data: json }, location.origin);
        const d = (json && json.data) || {};
        const arr = d.list || d.post_list || d.object_list || d.objectList || d.feeds || d.posts || [];
        if (d.totalCount) total = d.totalCount;
        if (!arr.length) break;
        if (arr.length < 20) break;
        if (total && p * 20 >= total) break;
      }
    } catch {}
  }

  window.addEventListener('message', e => {
    if (e.source !== window || !e.data || e.data.source !== 'sph-content') return;
    const { type, id } = e.data;
    if (type === 'fetch-auth') {
      fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '', rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7 })
      }).then(r => r.json()).then(data => window.postMessage({ source: 'sph-bridge', type: 'auth', id, data }, location.origin))
        .catch(err => window.postMessage({ source: 'sph-bridge', type: 'auth', id, error: String(err) }, location.origin));
    }
    if (type === 'navigate-list') {
      let result = 'no-router';
      try {
        const app = document.querySelector('#app');
        const vm = app && app.__vue__;
        const router = vm && vm.$router;
        if (router) {
          if (location.href.includes('/post/list')) {
            router.push('/platform');
            setTimeout(() => { try { router.push('/platform/post/list'); } catch {} }, 1200);
            result = 'pushed-refresh';
          } else {
            router.push('/platform/post/list');
            result = 'pushed';
          }
        }
      } catch (err) { result = 'err:' + err.message; }
      window.postMessage({ source: 'sph-bridge', type: 'navigated', id, result }, location.origin);
      // 采集时主动翻页拉全量（不再依赖滚动，避免只采到第一页）
      setTimeout(() => { collectAllPages(); }, 4000);
      // 同时保留滚动，兼容页面虚拟列表
      setTimeout(() => {
        let ticks = 0;
        const timer = setInterval(() => {
          try {
            const scrollers = [...document.querySelectorAll('*')].filter((el) => {
              const st = getComputedStyle(el);
              return (st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 100;
            });
            scrollers.forEach((el) => { el.scrollTop = Math.min(el.scrollHeight, el.scrollTop + el.clientHeight * 0.9); });
            window.scrollBy(0, Math.round(window.innerHeight * 0.8));
          } catch {}
          if (++ticks >= 10) clearInterval(timer);
        }, 1200);
      }, 3500);
    }
  });
})();
