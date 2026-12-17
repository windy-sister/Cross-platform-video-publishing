(() => {
  'use strict';

  const DATA = window.DATA || { accounts: [], douyin: [], meta: {}, generatedAt: '' };
  const accounts = [...(DATA.accounts || [])].sort((a, b) => (b.totals?.plays || 0) - (a.totals?.plays || 0));
  const douyin = [...(DATA.douyin || [])].sort((a, b) => b.likes - a.likes);

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const fmt = n => new Intl.NumberFormat('zh-CN').format(Math.round(Number(n) || 0));
  const pct = n => (Number(n) || 0).toFixed(2) + '%';
  const shortDate = s => String(s || '').slice(5, 10);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hasDesc = v => Boolean(((v.title || v.desc) || '').trim());
  const titleOf = v => ((v.title || v.desc) || '').trim() || `未命名视频 (${String(v.date).slice(0, 10)})`;

  const sum = (arr, k) => arr.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const avg = (arr, k) => (arr.length ? sum(arr, k) / arr.length : 0);
  const maxBy = (arr, k) => arr.reduce((a, x) => (!a || Number(x[k]) > Number(a[k]) ? x : a), null);

  function computeStats(videos, douyin) {
    return {
      sph: {
        count: videos.length,
        plays: sum(videos, 'plays'),
        likes: sum(videos, 'likes'),
        comments: sum(videos, 'comments'),
        forwards: sum(videos, 'forwards'),
        favs: sum(videos, 'favs'),
        avgCompletion: avg(videos, 'completion'),
        avgTime: avg(videos, 'avgTime'),
        avgFastFlip: avg(videos, 'fastFlip'),
        bestPlay: maxBy(videos, 'plays'),
        bestCompletion: maxBy(videos, 'completion'),
        worstFlip: maxBy(videos, 'fastFlip'),
        latest: videos[videos.length - 1],
      },
      douyin: {
        count: douyin.length,
        likes: sum(douyin, 'likes'),
        comments: sum(douyin, 'comments'),
        collects: sum(douyin, 'collects'),
        shares: sum(douyin, 'shares'),
        bestLikes: maxBy(douyin, 'likes'),
      },
    };
  }

  function accountWorks(id) {
    const list = id === 'all'
      ? accounts.flatMap(a => a.works.map(w => ({ ...w, account: a.name })))
      : (accounts.find(a => a.id === id)?.works || []).map(w => ({ ...w, account: accounts.find(a => a.id === id)?.name || '' }));
    return list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  let activeAccount = 'all';
  let videos = accountWorks(activeAccount);
  let stats = computeStats(videos, douyin);

  const VIEW_META = {
    overview: { eyebrow: 'CONTENT COMMAND CENTER', title: '数据总览' },
    sph: { eyebrow: 'WECHAT CHANNELS ANALYTICS', title: '视频号作品' },
    accounts: { eyebrow: 'ACCOUNT OVERVIEW', title: '账号中心' },
    experiment: { eyebrow: 'ACCOUNT EXPERIMENT', title: '实验达标' },
    douyin: { eyebrow: 'DOUYIN PUBLIC BENCHMARK', title: '抖音公开作品' },
    about: { eyebrow: 'LOCAL DATA PIPELINE', title: '采集说明' },
  };

  const state = {
    view: 'overview',
    search: '',
    sphFilter: 'all',
    douyinFilter: 'all',
    sort: {
      sph: { key: 'date', dir: -1 },
      douyin: { key: 'likes', dir: -1 },
      overview: { key: 'date', dir: -1 },
    },
    drawer: { type: null, index: -1, copyText: '' },
  };

  function activeAccountLabel() {
    if (activeAccount === 'all') return `全部账号（${accounts.length} 个 · ${videos.length} 条作品）`;
    const a = accounts.find(x => x.id === activeAccount);
    return a ? `${a.name} · ${a.works.length} 条作品` : '全部账号';
  }
  function renderAccountSwitcher() {
    const sel = $('#account-select');
    if (!sel) return;
    sel.innerHTML = `<option value="all">全部账号（${accounts.length} 个）</option>` +
      accounts.map(a => `<option value="${esc(a.id)}">${esc(a.name)}（${a.works.length} 条）</option>`).join('');
    sel.value = activeAccount;
  }
  function switchAccount(id) {
    activeAccount = id;
    videos = accountWorks(activeAccount);
    stats = computeStats(videos, douyin);
    state.search = '';
    const si = $('#global-search');
    if (si) si.value = '';
    const sr = $('#search-result');
    if (sr) { sr.hidden = true; sr.textContent = ''; }
    renderAll();
    showToast('已切换：' + activeAccountLabel());
  }

  /* ---------------- 主题管理 ---------------- */
  const getTheme = () => {
    try { return localStorage.getItem('dash-theme') || 'aurora'; } catch { return 'aurora'; }
  };
  function applyTheme(name) {
    document.documentElement.dataset.theme = name;
    $$('.theme-dot').forEach(btn => btn.classList.toggle('active', btn.dataset.themeBtn === name));
    try { localStorage.setItem('dash-theme', name); } catch {}
    renderDonutLegend();
    drawActiveCharts();
  }
  function themeColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = k => cs.getPropertyValue(k).trim();
    return {
      accent: v('--accent'), accent2: v('--accent-2'), pos: v('--pos'), neg: v('--neg'),
      gold: v('--gold'), muted: v('--muted'), text: v('--text'), border: v('--border'),
    };
  }

  /* ---------------- 交互式 Canvas 2D 图表引擎 ---------------- */
  const chartHitboxes = new Map();

  function initCanvas(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(rect.width, 20);
    const h = Math.max(rect.height, 20);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawHBarChart(canvasId, items, opts = {}) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const { ctx, w, h } = initCanvas(canvas);
    const c = themeColors();
    const left = opts.left ?? 94;
    const right = opts.right ?? 66;
    const top = 10, bottom = 10;
    const rows = Math.max(items.length, 1);
    const rowH = (h - top - bottom) / rows;
    const barH = Math.min(18, rowH * 0.56);
    const maxVal = Math.max(1, ...items.map(i => i.value));
    const trackW = Math.max(20, w - left - right);
    const boxes = [];

    ctx.font = '11.5px "Inter", "Microsoft YaHei", sans-serif';
    items.forEach((item, idx) => {
      const y = top + idx * rowH + (rowH - barH) / 2;
      const isHover = opts.hoverIndex === idx;

      // 左侧标签
      ctx.fillStyle = isHover ? c.text : c.muted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const label = item.label.length > 10 ? item.label.slice(0, 10) + '…' : item.label;
      ctx.fillText(label, left - 12, y + barH / 2);

      // 背景轨道槽
      ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
      roundRect(ctx, left, y, trackW, barH, barH / 2);
      ctx.fill();

      // 数据柱条
      const bw = Math.max(6, trackW * (item.value / maxVal));
      const grad = ctx.createLinearGradient(left, 0, left + bw, 0);
      if (opts.warm) {
        grad.addColorStop(0, c.neg);
        grad.addColorStop(1, c.gold);
      } else {
        grad.addColorStop(0, c.accent);
        grad.addColorStop(1, c.accent2);
      }
      ctx.save();
      if (isHover) {
        ctx.shadowColor = opts.warm ? c.gold : c.accent2;
        ctx.shadowBlur = 14;
      }
      ctx.fillStyle = grad;
      roundRect(ctx, left, y, bw, barH, barH / 2);
      ctx.fill();
      ctx.restore();

      // 尾端高光点
      ctx.beginPath();
      ctx.arc(left + bw - barH / 2, y + barH / 2, Math.max(2, barH * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.fill();

      // 数值
      ctx.fillStyle = isHover ? '#fff' : c.text;
      ctx.font = isHover ? '600 12px "Inter", sans-serif' : '11.5px "Inter", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(fmt(item.value), left + bw + 10, y + barH / 2);

      boxes.push({
        x: 0, y: top + idx * rowH, w, h: rowH,
        index: idx,
        title: item.fullTitle || item.label,
        rows: item.tooltipRows || [['数值', fmt(item.value)]],
        onClick: item.onClick,
      });
    });

    chartHitboxes.set(canvasId, {
      type: 'hbar',
      boxes,
      redraw: hoverIdx => drawHBarChart(canvasId, items, { ...opts, hoverIndex: hoverIdx }),
    });
  }

  function niceMax(v) {
    const raw = Math.max(1, v * 1.15);
    const step = raw > 50 ? 20 : raw > 20 ? 10 : 5;
    return Math.ceil(raw / step) * step;
  }

  function drawLineChart(canvasId, labels, series, itemsMeta, opts = {}) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const { ctx, w, h } = initCanvas(canvas);
    const c = themeColors();
    const left = 42, right = 44, top = 16, bottom = 28;
    const innerW = w - left - right;
    const innerH = h - top - bottom;
    const leftMax = niceMax(Math.max(...series[0].values, 1));
    const rightMax = niceMax(Math.max(...series[1].values, 1));

    const xAt = i => left + (labels.length <= 1 ? innerW / 2 : (innerW * i) / (labels.length - 1));
    const yAt = (v, axis) => top + innerH - (innerH * (Number(v) || 0)) / (axis === 'right' ? rightMax : leftMax);

    // 水平参考线
    ctx.font = '10.5px "Inter", sans-serif';
    for (let i = 0; i <= 4; i++) {
      const y = top + (innerH * i) / 4;
      ctx.strokeStyle = c.border;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w - right, y); ctx.stroke();

      ctx.fillStyle = c.muted;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(leftMax - (leftMax * i) / 4) + '%', left - 8, y);

      ctx.textAlign = 'left';
      ctx.fillStyle = series[1].color;
      ctx.fillText(Math.round(rightMax - (rightMax * i) / 4) + '%', w - right + 8, y);
    }

    // X 轴日期
    ctx.fillStyle = c.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    labels.forEach((lbl, i) => ctx.fillText(lbl, xAt(i), top + innerH + 8));

    // 绘制曲线与渐变面积
    series.forEach(s => {
      const pts = s.values.map((v, i) => ({ x: xAt(i), y: yAt(v, s.axis) }));
      if (!pts.length) return;

      // 面积填充（仅主指标）
      if (s.fill) {
        const areaGrad = ctx.createLinearGradient(0, top, 0, top + innerH);
        areaGrad.addColorStop(0, 'rgba(46, 230, 214, 0.24)');
        areaGrad.addColorStop(1, 'rgba(46, 230, 214, 0.0)');
        ctx.beginPath();
        ctx.moveTo(pts[0].x, top + innerH);
        pts.forEach((p, i) => {
          if (i === 0) ctx.lineTo(p.x, p.y);
          else {
            const prev = pts[i - 1];
            const cx = (prev.x + p.x) / 2;
            ctx.bezierCurveTo(cx, prev.y, cx, p.y, p.x, p.y);
          }
        });
        ctx.lineTo(pts[pts.length - 1].x, top + innerH);
        ctx.closePath();
        ctx.fillStyle = areaGrad;
        ctx.fill();
      }

      // 平滑曲线
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else {
          const prev = pts[i - 1];
          const cx = (prev.x + p.x) / 2;
          ctx.bezierCurveTo(cx, prev.y, cx, p.y, p.x, p.y);
        }
      });
      ctx.stroke();
    });

    // 悬停激光准星
    if (typeof opts.hoverIndex === 'number' && opts.hoverIndex >= 0 && opts.hoverIndex < labels.length) {
      const hx = xAt(opts.hoverIndex);
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, top);
      ctx.lineTo(hx, top + innerH);
      ctx.stroke();
      ctx.restore();
    }

    // 节点圆点
    series.forEach(s => {
      s.values.forEach((v, i) => {
        const x = xAt(i), y = yAt(v, s.axis);
        const isHover = opts.hoverIndex === i;
        ctx.beginPath();
        ctx.arc(x, y, isHover ? 5.5 : 3.8, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.strokeStyle = '#070b16';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      });
    });

    const colW = innerW / Math.max(labels.length, 1);
    const boxes = labels.map((_, idx) => ({
      x: xAt(idx) - colW / 2,
      y: 0,
      w: colW,
      h,
      index: idx,
      title: itemsMeta[idx].title,
      rows: itemsMeta[idx].rows,
      onClick: itemsMeta[idx].onClick,
    }));

    chartHitboxes.set(canvasId, {
      type: 'line',
      boxes,
      redraw: hoverIdx => drawLineChart(canvasId, labels, series, itemsMeta, { hoverIndex: hoverIdx }),
    });
  }

  function drawDonutChart(canvasId, slices, opts = {}) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const { ctx, w, h } = initCanvas(canvas);
    const c = themeColors();
    const total = slices.reduce((a, s) => a + s.value, 0) || 1;
    const cx = w / 2, cy = h / 2;
    const r = Math.min(w, h) * 0.36;
    const thick = Math.max(15, r * 0.34);

    // 外圈微光轨道
    ctx.beginPath();
    ctx.arc(cx, cy, r + thick * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.stroke();

    let start = -Math.PI / 2;
    const arcs = [];
    slices.forEach((s, idx) => {
      const angle = (Math.PI * 2 * s.value) / total;
      const isHover = opts.hoverIndex === idx;
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = isHover ? thick + 4 : thick;
      ctx.lineCap = 'round';
      if (angle > 0.05) {
        ctx.arc(cx, cy, r, start + 0.04, start + angle - 0.04);
        ctx.stroke();
      }
      arcs.push({ start, end: start + angle, slice: s, index: idx });
      start += angle;
    });

    const activeSlice = typeof opts.hoverIndex === 'number' ? slices[opts.hoverIndex] : null;
    ctx.fillStyle = c.text;
    ctx.font = '700 23px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(activeSlice ? fmt(activeSlice.value) : fmt(total), cx, cy - 8);

    ctx.fillStyle = c.muted;
    ctx.font = '11.5px "Inter", "Microsoft YaHei", sans-serif';
    ctx.fillText(activeSlice ? activeSlice.label : '累计互动总数', cx, cy + 15);

    chartHitboxes.set(canvasId, {
      type: 'donut',
      cx, cy, r, thick, arcs, total,
      redraw: hoverIdx => drawDonutChart(canvasId, slices, { hoverIndex: hoverIdx }),
    });
  }

  function donutSlices() {
    const c = themeColors();
    return [
      { label: '推荐 / 收藏', value: stats.sph.favs, color: c.accent },
      { label: '转发扩散', value: stats.sph.forwards, color: c.accent2 },
      { label: '评论互动', value: stats.sph.comments, color: c.gold },
      { label: '点赞喜欢', value: stats.sph.likes, color: c.neg },
    ];
  }

  function qualityWorks() {
    return [...videos]
      .filter(v => typeof v.fastFlip === 'number' && v.fastFlip > 0 && v.completion > 0)
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 10);
  }

  function drawActiveCharts() {
    const c = themeColors();
    if (state.view === 'overview') {
      if (activeAccount === 'all') {
        drawHBarChart('chart-sph-play', accounts.map(a => ({
          label: a.name,
          fullTitle: a.name,
          value: a.totals?.plays || 0,
          tooltipRows: [
            ['作品数', a.works.length + ' 条'],
            ['粉丝', a.fans === null || a.fans === undefined ? '—' : fmt(a.fans)],
            ['平均完播', pct(a.avgCompletion || 0)],
          ],
          onClick: () => switchAccount(a.id),
        })), { left: 118 });
      } else {
        const top = [...videos].sort((a, b) => b.plays - a.plays).slice(0, 10);
        drawHBarChart('chart-sph-play', top.map(v => {
          const i = videos.findIndex(x => x.id === v.id);
          return {
            label: shortDate(v.date), fullTitle: titleOf(v), value: v.plays,
            tooltipRows: [['发布时间', v.date], ['累计播放', fmt(v.plays)], ['完播率', pct(v.completion)]],
            onClick: () => openDrawer('sph', i),
          };
        }));
      }

      const qw = qualityWorks();
      drawLineChart('chart-sph-quality', qw.map((v, i) => '#' + (i + 1)), [
        { values: qw.map(v => v.completion), color: c.accent2, axis: 'left', fill: true },
        { values: qw.map(v => v.fastFlip), color: c.neg, axis: 'right', fill: false },
      ], qw.map(v => {
        const i = videos.findIndex(x => x.id === v.id);
        return {
          title: titleOf(v),
          rows: [['发布时间', v.date], ['完播率', pct(v.completion)], ['快划率', pct(v.fastFlip)]],
          onClick: () => openDrawer('sph', i),
        };
      }));

      drawDonutChart('chart-sph-donut', donutSlices());
    }

    if (state.view === 'sph') {
      const ranked = [...videos].sort((a, b) => b.plays - a.plays).slice(0, 10);
      drawHBarChart('chart-sph-rank', ranked.map(v => {
        const origIdx = videos.findIndex(x => x.id === v.id);
        return {
          label: titleOf(v),
          fullTitle: titleOf(v),
          value: v.plays,
          tooltipRows: [
            ['累计播放', fmt(v.plays)],
            ['推荐/收藏', fmt(v.favs)],
            ['完播率', pct(v.completion)],
          ],
          onClick: () => openDrawer('sph', origIdx),
        };
      }), { left: 120 });

      const qw = qualityWorks();
      drawLineChart('chart-sph-quality-2', qw.map((v, i) => '#' + (i + 1)), [
        { values: qw.map(v => v.completion), color: c.accent2, axis: 'left', fill: true },
        { values: qw.map(v => v.fastFlip), color: c.neg, axis: 'right', fill: false },
      ], qw.map(v => {
        const i = videos.findIndex(x => x.id === v.id);
        return {
          title: titleOf(v),
          rows: [['发布时间', v.date], ['完播率', pct(v.completion)], ['快划率', pct(v.fastFlip)]],
          onClick: () => openDrawer('sph', i),
        };
      }));
    }

    if (state.view === 'douyin') {
      drawHBarChart('chart-douyin', douyin.slice(0, 5).map((v, i) => ({
        label: v.author || '作者',
        fullTitle: v.desc,
        value: v.likes,
        tooltipRows: [
          ['点赞数', fmt(v.likes)],
          ['转发数', fmt(v.shares)],
          ['收藏数', fmt(v.collects)],
        ],
        onClick: () => openDrawer('douyin', i),
      })), { warm: true, left: 105 });
    }
  }

  /* ---------------- Canvas 鼠标交互与 Tooltip ---------------- */
  function bindCanvasInteractions() {
    const tooltip = $('#chart-tooltip');
    $$('canvas').forEach(canvas => {
      canvas.addEventListener('mousemove', e => {
        const meta = chartHitboxes.get(canvas.id);
        if (!meta) return;
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (meta.type === 'donut') {
          const dx = mx - meta.cx, dy = my - meta.cy;
          const dist = Math.hypot(dx, dy);
          if (dist >= meta.r - meta.thick && dist <= meta.r + meta.thick) {
            let ang = Math.atan2(dy, dx);
            if (ang < -Math.PI / 2) ang += Math.PI * 2;
            const hit = meta.arcs.find(a => ang >= a.start && ang <= a.end);
            if (hit) {
              meta.redraw(hit.index);
              const ratio = ((hit.slice.value / meta.total) * 100).toFixed(1) + '%';
              showTooltip(e.clientX, e.clientY, hit.slice.label, [['互动次数', fmt(hit.slice.value)], ['占比', ratio]], '');
              return;
            }
          }
          meta.redraw(-1);
          hideTooltip();
          return;
        }

        const hit = meta.boxes.find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
        if (hit) {
          canvas.style.cursor = 'pointer';
          meta.redraw(hit.index);
          showTooltip(e.clientX, e.clientY, hit.title, hit.rows, '点击打开右侧深度诊断 →');
        } else {
          canvas.style.cursor = 'crosshair';
          meta.redraw(-1);
          hideTooltip();
        }
      });

      canvas.addEventListener('mouseleave', () => {
        const meta = chartHitboxes.get(canvas.id);
        if (meta) meta.redraw(-1);
        hideTooltip();
      });

      canvas.addEventListener('click', e => {
        const meta = chartHitboxes.get(canvas.id);
        if (!meta || meta.type === 'donut') return;
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const hit = meta.boxes.find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
        if (hit && hit.onClick) {
          hideTooltip();
          hit.onClick();
        }
      });
    });
  }

  function showTooltip(x, y, title, rows, tip) {
    const el = $('#chart-tooltip');
    el.innerHTML = `
      <div class="tt-title">${esc(title)}</div>
      ${rows.map(([k, v]) => `<div class="tt-row"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}
      ${tip ? `<div class="tt-tip">${esc(tip)}</div>` : ''}
    `;
    el.classList.add('visible');
    const pad = 14;
    const rect = el.getBoundingClientRect();
    const left = Math.min(window.innerWidth - rect.width - pad, x + 14);
    const top = Math.min(window.innerHeight - rect.height - pad, y + 14);
    el.style.left = Math.max(pad, left) + 'px';
    el.style.top = Math.max(pad, top) + 'px';
  }
  function hideTooltip() { $('#chart-tooltip').classList.remove('visible'); }

  /* ---------------- 视图渲染 ---------------- */
  function renderPlatformHeroes() {
    const s = stats.sph, d = stats.douyin;
    $('#platform-heroes').innerHTML = `
      <article class="bento-card platform-hero">
        <div class="ph-top">
          <div class="ph-title">
            <span class="ph-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Zm-1.5 13.2v-8.4L17 12l-6.5 4.2Z"/></svg>
            </span>
            视频号助手 · ${activeAccount === 'all' ? `${accounts.length} 个账号` : '本人账号'}
          </div>
          <span class="badge pos">完整后台指标</span>
        </div>
        <div class="ph-metric">
          <span class="big-num">${fmt(s.plays)}</span>
          <span class="unit">当前范围累计播放量</span>
        </div>
        <div class="ph-stats">
          <div class="ph-stat-cell"><span>作品总数</span><b>${fmt(s.count)} 条</b></div>
          <div class="ph-stat-cell"><span>推荐/收藏</span><b>${fmt(s.favs)}</b></div>
          <div class="ph-stat-cell"><span>转发扩散</span><b>${fmt(s.forwards)}</b></div>
          <div class="ph-stat-cell"><span>平均完播</span><b>${pct(s.avgCompletion)}</b></div>
        </div>
      </article>

      <article class="bento-card platform-hero douyin">
        <div class="ph-top">
          <div class="ph-title">
            <span class="ph-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M14 3h3a5 5 0 0 0 4 4v3a8 8 0 0 1-4-1v6a6 6 0 1 1-6-6c.34 0 .67.03 1 .08V12a3 3 0 1 0 2 2.83V3Z"/></svg>
            </span>
            抖音公开推荐流 · 对照样本
          </div>
          <span class="badge gold">公开互动口径</span>
        </div>
        <div class="ph-metric">
          <span class="big-num">${fmt(d.likes)}</span>
          <span class="unit">${d.count} 条样本累计点赞</span>
        </div>
        <div class="ph-stats">
          <div class="ph-stat-cell"><span>样本数量</span><b>${fmt(d.count)} 条</b></div>
          <div class="ph-stat-cell"><span>公开评论</span><b>${fmt(d.comments)}</b></div>
          <div class="ph-stat-cell"><span>公开收藏</span><b>${fmt(d.collects)}</b></div>
          <div class="ph-stat-cell"><span>公开分享</span><b>${fmt(d.shares)}</b></div>
        </div>
      </article>
    `;
  }

  function kpiHtml(label, val, foot, badgeHtml = '') {
    return `
      <div class="bento-card kpi-card">
        <div class="kpi-head"><span>${label}</span>${badgeHtml}</div>
        <div class="kpi-val">${val}</div>
        <div class="kpi-foot">${foot}</div>
      </div>
    `;
  }

  function renderAllKpis() {
    const s = stats.sph, d = stats.douyin;
    const maxTime = videos.length ? Math.max(...videos.map(v => Number(v.avgTime) || 0)) : 0;
    $('#overview-kpis').innerHTML = [
      kpiHtml('视频号总播放', fmt(s.plays), `单条最高 ${fmt(s.bestPlay?.plays || 0)} 次`, `<span class="badge pos">TOP ${fmt(s.bestPlay?.plays || 0)}</span>`),
      kpiHtml('平均完播率', pct(s.avgCompletion), `峰值作品达 ${pct(s.bestCompletion?.completion || 0)}`, `<span class="badge">${s.count}条均值</span>`),
      kpiHtml('平均播放时长', s.avgTime.toFixed(1) + 's', `最长单条 ${maxTime.toFixed(1)}s`, `<span class="badge gold">停留深度</span>`),
      kpiHtml('平均快划率', pct(s.avgFastFlip), '前3秒流失率评估', `<span class="badge ${s.avgFastFlip > 55 ? 'neg' : 'pos'}">${s.avgFastFlip > 55 ? '需优化开头' : '表现稳健'}</span>`),
    ].join('');

    $('#sph-kpis').innerHTML = [
      kpiHtml('作品总数', fmt(s.count), activeAccount === 'all' ? `${accounts.length} 个账号` : '当前账号'),
      kpiHtml('累计播放', fmt(s.plays), '当前范围播放总和'),
      kpiHtml('推荐 / 收藏', fmt(s.favs), `转发 ${fmt(s.forwards)} 次`),
      kpiHtml('平均完播率', pct(s.avgCompletion), `最高 ${pct(s.bestCompletion?.completion || 0)}`),
      kpiHtml('平均播放时长', s.avgTime.toFixed(1) + 's', `最长单条 ${maxTime.toFixed(1)}s`),
    ].join('');

    $('#douyin-kpis').innerHTML = [
      kpiHtml('公开样本数', fmt(d.count), '未登录推荐流'),
      kpiHtml('点赞合计', fmt(d.likes), `单条最高 ${fmt(d.bestLikes?.likes || 0)}`),
      kpiHtml('评论合计', fmt(d.comments), '公开评论量'),
      kpiHtml('收藏合计', fmt(d.collects), '公开收藏量'),
      kpiHtml('分享合计', fmt(d.shares), '裂变转发量'),
    ].join('');
  }

  function renderInsightCards() {
    const s = stats.sph;
    if (!videos.length) { $('#insight-cards').innerHTML = '<div class="diag-item"><div class="diag-body">当前账号没有可分析的作品。</div></div>'; return; }
    const bestIdx = videos.findIndex(v => v.id === s.bestPlay.id);
    const worstIdx = videos.findIndex(v => v.id === s.worstFlip.id);
    const storyIdx = videos.findIndex(v => hasDesc(v));
    const dates = videos.map(v => String(v.date).slice(0, 10)).filter(Boolean).sort();
    const dateRange = dates.length ? `${dates[0]} ~ ${dates[dates.length - 1]}` : '—';
    const descWorks = videos.filter(v => hasDesc(v));
    const descAvgTime = descWorks.length ? descWorks.reduce((a, v) => a + (Number(v.avgTime) || 0), 0) / descWorks.length : 0;
    const descFavs = descWorks.reduce((a, v) => a + (Number(v.favs) || 0), 0);

    $('#insight-cards').innerHTML = `
      <div class="diag-item clickable" data-open-sph="${bestIdx}">
        <div class="diag-top"><span class="diag-tag star">★ 流量天花板</span><span class="card-hint">点击诊断 →</span></div>
        <div class="diag-body"><b>《${esc(titleOf(s.bestPlay))}》</b>贡献了 <b>${fmt(s.bestPlay.plays)}</b> 次播放与 <b>${pct(s.bestPlay.completion)}</b> 完播率，是当前最佳节奏模板。</div>
      </div>

      <div class="diag-item clickable" data-open-sph="${worstIdx}">
        <div class="diag-top"><span class="diag-tag warn">! 黄金3秒预警</span><span class="card-hint">点击诊断 →</span></div>
        <div class="diag-body"><b>《${esc(titleOf(s.worstFlip))}》</b>快划率高达 <b>${pct(s.worstFlip.fastFlip)}</b>，建议强化前 3 秒画面冲击或标题钩子。</div>
      </div>

      <div class="diag-item clickable" data-open-sph="${storyIdx >= 0 ? storyIdx : 0}">
        <div class="diag-top"><span class="diag-tag info">◆ 深度共鸣代表</span><span class="card-hint">点击诊断 →</span></div>
        <div class="diag-body">带完整文案的 ${descWorks.length} 条作品平均停留 <b>${descAvgTime.toFixed(1)} 秒</b>，累计收获 <b>${fmt(descFavs)}</b> 次推荐/收藏。</div>
      </div>

      <div class="diag-item">
        <div class="diag-top"><span class="diag-tag time">◷ 采集时间窗口</span></div>
        <div class="diag-body">当前范围覆盖 <b>${dateRange}</b>，共 <b>${videos.length}</b> 条作品；建议保持稳定更新并补全历史作品标题描述。</div>
      </div>
    `;
  }

  function renderDonutLegend() {
    const slices = donutSlices();
    const total = slices.reduce((a, s) => a + s.value, 0) || 1;
    $('#donut-legend').innerHTML = slices.map(s => `
      <li>
        <i style="background:${s.color}"></i>
        <span>${s.label}</span>
        <b>${fmt(s.value)} (${((s.value / total) * 100).toFixed(0)}%)</b>
      </li>
    `).join('');

    const c = themeColors();
    const legHtml = `<span><i style="background:${c.accent2}"></i>完播率（左轴）</span><span><i style="background:${c.neg}"></i>快划率（右轴）</span>`;
    if ($('#legend-quality-1')) $('#legend-quality-1').innerHTML = legHtml;
    if ($('#legend-quality-2')) $('#legend-quality-2').innerHTML = legHtml;
  }

  /* ---------------- 表格渲染（含检索、筛选、迷你可视化条） ---------------- */
  function filterAndSort(rows, sortCfg, searchFields) {
    const q = state.search.trim().toLowerCase();
    const filtered = q
      ? rows.filter(r => searchFields.some(f => String(r[f] ?? '').toLowerCase().includes(q)))
      : rows;

    return [...filtered].sort((a, b) => {
      const av = a[sortCfg.key], bv = b[sortCfg.key];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * sortCfg.dir;
      return String(av ?? '').localeCompare(String(bv ?? '')) * sortCfg.dir;
    });
  }

  function meterCell(val, max, warn = false) {
    const w = Math.min(100, Math.max(4, (val / max) * 100));
    return `
      <div class="mini-meter">
        <span>${pct(val)}</span>
        <div class="mini-track"><div class="mini-fill ${warn ? 'warn' : ''}" style="width:${w}%"></div></div>
      </div>
    `;
  }

  function renderTables() {
    const titleCellHtml = v => {
      const chip = activeAccount === 'all' && v.account
        ? `<span class="acct-chip">${esc(v.account.length > 8 ? v.account.slice(0, 8) + '…' : v.account)}</span>`
        : '';
      const text = hasDesc(v) ? esc(v.title || v.desc) : `<span class="untitled-pill">无文案</span>作品 ${String(v.date).slice(0, 10)}`;
      return chip + text;
    };

    // 1. 总览表
    const ovRows = filterAndSort(videos, state.sort.overview, ['title', 'desc', 'date', 'account']);
    $('#tbl-overview').innerHTML = buildTableHtml('overview', [
      { key: 'desc', label: '作品标题 / 摘要', cls: 'title-cell', html: titleCellHtml },
      { key: 'date', label: '发布时间' },
      { key: 'plays', label: '累计播放', num: true, html: r => `<b style="color:var(--text)">${fmt(r.plays)}</b>` },
      { key: 'completion', label: '完播率', num: true, html: r => meterCell(r.completion, 25, false) },
      { key: 'fastFlip', label: '快划率', num: true, html: r => meterCell(r.fastFlip, 100, r.fastFlip > 60) },
      { key: 'favs', label: '推荐/收藏', num: true, html: r => fmt(r.favs) },
    ], ovRows);

    // 2. 视频号专页表
    let sphBase = [...videos];
    if (state.sphFilter === 'high-play') sphBase = sphBase.filter(v => v.plays > 500);
    if (state.sphFilter === 'high-comp') sphBase = sphBase.filter(v => v.completion > 10);
    if (state.sphFilter === 'high-flip') sphBase = sphBase.filter(v => v.fastFlip > 60);
    const sphRows = filterAndSort(sphBase, state.sort.sph, ['title', 'desc', 'date', 'account']);
    $('#sph-count-hint').textContent = `显示 ${sphRows.length} / ${videos.length} 条`;

    $('#tbl-sph').innerHTML = buildTableHtml('sph', [
      { key: 'desc', label: '作品标题 / 摘要', cls: 'title-cell', html: titleCellHtml },
      { key: 'date', label: '发布时间' },
      { key: 'plays', label: '播放', num: true, html: r => `<b style="color:var(--text)">${fmt(r.plays)}</b>` },
      { key: 'favs', label: '推荐/收藏', num: true, html: r => fmt(r.favs) },
      { key: 'forwards', label: '转发', num: true, html: r => fmt(r.forwards) },
      { key: 'completion', label: '完播率', num: true, html: r => meterCell(r.completion, 25, false) },
      { key: 'avgTime', label: '平均时长', num: true, html: r => r.avgTime.toFixed(1) + 's' },
      { key: 'fastFlip', label: '快划率', num: true, html: r => meterCell(r.fastFlip, 100, r.fastFlip > 60) },
      { key: 'status', label: '状态', html: r => `<span class="badge pos">${esc(r.status)}</span>` },
    ], sphRows);

    // 3. 抖音专页表
    let dyBase = [...douyin];
    if (state.douyinFilter === 'mega') dyBase = dyBase.filter(v => v.likes >= 50000);
    if (state.douyinFilter === 'long') dyBase = dyBase.filter(v => v.durationSec >= 300);
    const dyRows = filterAndSort(dyBase, state.sort.douyin, ['author', 'desc', 'date']);
    $('#douyin-count-hint').textContent = `显示 ${dyRows.length} / ${douyin.length} 条样本`;

    $('#tbl-douyin').innerHTML = buildTableHtml('douyin', [
      { key: 'author', label: '创作者', html: r => `<b style="color:var(--text)">${esc(r.author)}</b>` },
      { key: 'desc', label: '作品描述', cls: 'title-cell', html: r => esc(r.desc) },
      { key: 'date', label: '发布时间' },
      { key: 'likes', label: '点赞', num: true, html: r => `<b style="color:var(--gold)">${fmt(r.likes)}</b>` },
      { key: 'comments', label: '评论', num: true, html: r => fmt(r.comments) },
      { key: 'collects', label: '收藏', num: true, html: r => fmt(r.collects) },
      { key: 'shares', label: '分享', num: true, html: r => fmt(r.shares) },
      { key: 'durationSec', label: '时长', num: true, html: r => `${Math.floor(r.durationSec / 60)}m${String(r.durationSec % 60).padStart(2, '0')}s` },
    ], dyRows);

    // 4. 文件列表
    $('#tbl-files').innerHTML = `
      <thead><tr><th>文件</th><th>角色</th><th>说明</th></tr></thead>
      <tbody>
        <tr><td><code>data.js</code></td><td>看板数据源</td><td>由 <code>视频号复盘/build-data.mjs</code> 合并多账号、多来源生成</td></tr>
        <tr><td><code>.data/sph/&lt;账号&gt;/&lt;日期&gt;/</code></td><td>视频号原始数据</td><td>浏览器扩展 / CDP 采集按账号、按日期落盘的 JSON + CSV</td></tr>
        <tr><td><code>douyin-public-feed.csv</code></td><td>抖音样本表</td><td>公开推荐流互动对照样本（不含播放量）</td></tr>
        <tr><td><code>receiver.mjs</code> / <code>collect-data.mjs</code></td><td>采集链路</td><td>本机接收服务 + 发布/手动采集脚本</td></tr>
      </tbody>
    `;
  }

  function renderAccountCenter() {
    const box = $('#account-cards');
    if (!box) return;
    const statusOf = a => {
      const t = Date.parse(a.lastVerifiedAt || '');
      if (!t) return { text: '未验证', cls: 'warn' };
      const days = Math.floor((Date.now() - t) / 86400000);
      return days > 7 ? { text: `建议重新验证（${days} 天前）`, cls: 'warn' } : { text: `已识别 · ${days} 天前`, cls: 'pos' };
    };
    box.innerHTML = accounts.map(a => {
      const st = statusOf(a);
      const coverage = a.reportedTotal ? Math.min(100, Math.round((a.works.length / a.reportedTotal) * 100)) : 100;
      return `
        <article class="bento-card account-card">
          <div class="card-head"><h2>${esc(a.name)}</h2><span class="badge ${st.cls}">${st.text}</span></div>
          <div class="account-meta">${esc(a.maskedId || '—')} · ${a.days.length} 个采集日 · 最近 ${a.days.at(-1)?.date || '—'}</div>
          <div class="ph-stats">
            <div class="ph-stat-cell"><span>累计播放</span><b>${fmt(a.totals?.plays || 0)}</b></div>
            <div class="ph-stat-cell"><span>作品</span><b>${a.works.length}</b></div>
            <div class="ph-stat-cell"><span>粉丝</span><b>${a.fans === null || a.fans === undefined ? '—' : fmt(a.fans)}</b></div>
            <div class="ph-stat-cell"><span>平均完播</span><b>${pct(a.avgCompletion || 0)}</b></div>
          </div>
          <div class="account-coverage">
            <span>采集覆盖</span>
            <div class="mini-track"><div class="mini-fill" style="width:${coverage}%"></div></div>
            <b>${coverage}%</b>
          </div>
      <div class="account-actions" ${receiverOrigin ? '' : 'style="display:none"'}>
            <button class="btn sm" data-hide-account="${esc(a.id)}" type="button">移除</button>
            <button class="btn sm danger" data-purge-account="${esc(a.id)}" type="button">删除本地数据</button>
          </div>
          <div class="account-source">${(a.source || []).map(s => `<span class="acct-source-tag">${esc(s)}</span>`).join('')}</div>
        </article>`;
    }).join('') || '<article class="bento-card">暂无账号数据</article>';

    const rows = accounts.flatMap(a => (a.days || []).map(d => ({
      account: a.name, date: d.date,
      kind: d.kind === 'daily' ? '每日增量' : '累计快照',
      plays: d.plays || 0, likes: d.likes || 0, comments: d.comments || 0,
      forwards: d.forwards || 0, favs: d.favs || 0,
      capturedAt: d.capturedAt ? String(d.capturedAt).replace('T', ' ').slice(0, 16) : '',
    }))).sort((x, y) => String(y.date).localeCompare(String(x.date)));
    const thead = '<thead><tr><th>账号</th><th>日期</th><th>类型</th><th>播放</th><th>喜欢</th><th>评论</th><th>转发</th><th>推荐/收藏</th><th>采集时间</th></tr></thead>';
    const tbody = rows.length ? rows.map(r => `<tr>
        <td><b style="color:var(--text)">${esc(r.account)}</b></td>
        <td>${esc(r.date)}</td><td><span class="badge">${esc(r.kind)}</span></td>
        <td class="num">${fmt(r.plays)}</td><td class="num">${fmt(r.likes)}</td>
        <td class="num">${fmt(r.comments)}</td><td class="num">${fmt(r.forwards)}</td>
        <td class="num">${fmt(r.favs)}</td><td>${esc(r.capturedAt)}</td>
      </tr>`).join('') : `<tr><td colspan="9" class="empty-state">暂无采集日快照</td></tr>`;
    $('#tbl-days').innerHTML = thead + '<tbody>' + tbody + '</tbody>';
  }

  function buildTableHtml(tableId, cols, rows) {
    const st = state.sort[tableId];
    const thead = cols.map(c => {
      const arrow = st.key === c.key ? (st.dir < 0 ? ' ↓' : ' ↑') : '';
      return `<th class="${c.num ? 'num' : ''}" data-sort-table="${tableId}" data-sort-key="${c.key}">${c.label}${arrow}</th>`;
    }).join('');

    if (!rows.length) {
      return `<thead><tr>${thead}</tr></thead><tbody><tr><td colspan="${cols.length}" class="empty-state">没有找到匹配当前筛选或搜索条件的作品</td></tr></tbody>`;
    }

    const tbody = rows.map(r => `
      <tr data-row-table="${tableId}" data-row-id="${esc(r.id)}">
        ${cols.map(c => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.html ? c.html(r) : esc(r[c.key])}</td>`).join('')}
      </tr>
    `).join('');

    return `<thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody>`;
  }

  /* ---------------- 右侧滑出式作品深度诊断抽屉 ---------------- */
  function openDrawer(type, index) {
    const list = type === 'sph' ? videos : douyin;
    if (!list.length) return;
    const safeIdx = (index + list.length) % list.length;
    state.drawer = { type, index: safeIdx, copyText: '' };

    if (type === 'sph') renderSphDrawer(list[safeIdx], safeIdx, list.length);
    else renderDouyinDrawer(list[safeIdx], safeIdx, list.length);

    $('#drawer-backdrop').classList.add('open');
    const drawer = $('#inspector-drawer');
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    $('#drawer-backdrop').classList.remove('open');
    const drawer = $('#inspector-drawer');
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
  }

  function diffBadge(val, avgVal, unit = '', lowerIsBetter = false) {
    const diff = val - avgVal;
    const isGood = lowerIsBetter ? diff <= 0 : diff >= 0;
    const sign = diff >= 0 ? '+' : '';
    const text = unit === '%' ? `${sign}${diff.toFixed(1)}%` : `${sign}${Math.round(diff)}${unit}`;
    return `<span class="dk-diff ${isGood ? 'up' : 'down'}">${isGood ? '优于均值' : '低于均值'} ${text}</span>`;
  }

  function renderSphDrawer(v, idx, total) {
    const s = stats.sph;
    const avgPlays = s.plays / Math.max(s.count, 1);
    const interRate = v.plays ? ((v.likes + v.comments + v.forwards + v.favs) / v.plays) * 100 : 0;

    // 生成针对该条作品的本地诊断建议
    const fresh = !v.plays && !v.completion && !v.fastFlip && !v.likes;
    const advices = [];
    if (fresh) {
      advices.push('该作品刚发布或尚未采集到有效播放数据，等下一次采集后再评估留存与互动。');
    } else {
      if (!hasDesc(v)) advices.push('该作品发布时未填写文案描述，建议补充含核心关键词的引导文案以提升搜索与推荐分发。');
      if (v.fastFlip > 60) advices.push(`前 3 秒快划率达 ${pct(v.fastFlip)}（高于账号均值），建议优化首帧视觉画面或前 2 秒悬念钩子。`);
      else advices.push(`前 3 秒留存表现良好（快划率 ${pct(v.fastFlip)}），开头吸引力达标。`);
      if (v.completion >= s.avgCompletion) advices.push(`完播率（${pct(v.completion)}）领先全号平均水平，可拆解该片的节奏与时长作为后续母版。`);
      if (v.favs >= 10) advices.push(`收获 ${v.favs} 次推荐/收藏，具备较强的长尾保存价值。`);
    }

    const title = titleOf(v);
    state.drawer.copyText = `【视频号作品复盘】${title}\n发布时间：${v.date}\n播放：${fmt(v.plays)} | 完播率：${pct(v.completion)} | 快划率：${pct(v.fastFlip)} | 推荐收藏：${v.favs} | 转发：${v.forwards}\n诊断建议：${advices.join(' ')}`;

    $('#drawer-body').innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="badge pos">视频号作品 · ${idx + 1} / ${total}</span>
          ${v.account ? `<span class="badge">${esc(v.account)}</span>` : ''}
          <span class="badge">${esc(v.visibility)} · ${esc(v.status)}</span>
        </div>
        <h3 class="drawer-title">${esc(title)}</h3>
        <div class="drawer-meta">发布于 ${esc(v.date)} · 作品 ID: ${esc(v.id.slice(0, 22))}…</div>
      </div>

      <div class="drawer-kpis">
        <div class="dk-box">
          <span>累计播放</span>
          <b>${fmt(v.plays)}</b>
          ${fresh ? '' : diffBadge(v.plays, avgPlays, '')}
        </div>
        <div class="dk-box">
          <span>完播率</span>
          <b>${pct(v.completion)}</b>
          ${fresh ? '' : diffBadge(v.completion, s.avgCompletion, '%')}
        </div>
        <div class="dk-box">
          <span>快划率</span>
          <b>${pct(v.fastFlip)}</b>
          ${fresh || v.fastFlip === null || v.fastFlip === undefined ? '' : diffBadge(v.fastFlip, s.avgFastFlip, '%', true)}
        </div>
        <div class="dk-box">
          <span>推荐 / 收藏</span>
          <b>${fmt(v.favs)}</b>
        </div>
        <div class="dk-box">
          <span>转发次数</span>
          <b>${fmt(v.forwards)}</b>
        </div>
        <div class="dk-box">
          <span>平均停留</span>
          <b>${v.avgTime.toFixed(1)}s</b>
        </div>
      </div>

      <div class="bar-compare">
        <div class="bc-row">
          <div class="bc-label"><span>完播率表现</span><b>${pct(v.completion)}</b></div>
          <div class="bc-track"><div class="bc-fill" style="width:${Math.min(100, v.completion * 3)}%"></div></div>
        </div>
        <div class="bc-row">
          <div class="bc-label"><span>前3秒快划流失率</span><b>${pct(v.fastFlip)}</b></div>
          <div class="bc-track"><div class="bc-fill danger" style="width:${Math.min(100, v.fastFlip)}%"></div></div>
        </div>
        <div class="bc-row">
          <div class="bc-label"><span>综合互动率（收藏+转发+赞评 / 播放）</span><b>${interRate.toFixed(2)}%</b></div>
          <div class="bc-track"><div class="bc-fill" style="width:${Math.min(100, interRate * 10)}%"></div></div>
        </div>
      </div>

      <div class="advice-box">
        <h4>✦ 本地规则引擎诊断建议</h4>
        <ul>${advices.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
      </div>
    `;
    $('#drawer-ext-action').innerHTML = '';
  }

  function renderDouyinDrawer(v, idx, total) {
    const totalInteract = v.likes + v.comments + v.collects + v.shares;
    const shareRatio = totalInteract ? ((v.shares / totalInteract) * 100).toFixed(1) : '0.0';
    state.drawer.copyText = `【抖音公开样本】@${v.author}：${v.desc}\n点赞：${fmt(v.likes)} | 评论：${fmt(v.comments)} | 收藏：${fmt(v.collects)} | 分享：${fmt(v.shares)}`;

    $('#drawer-body').innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="badge gold">抖音公开样本 · ${idx + 1} / ${total}</span>
          <span class="badge">作者：${esc(v.author)}</span>
        </div>
        <h3 class="drawer-title">${esc(v.desc)}</h3>
        <div class="drawer-meta">发布于 ${esc(v.date)} · 视频时长 ${Math.floor(v.durationSec / 60)}分${v.durationSec % 60}秒</div>
      </div>

      <div class="drawer-kpis">
        <div class="dk-box"><span>公开点赞</span><b>${fmt(v.likes)}</b></div>
        <div class="dk-box"><span>公开评论</span><b>${fmt(v.comments)}</b></div>
        <div class="dk-box"><span>公开收藏</span><b>${fmt(v.collects)}</b></div>
        <div class="dk-box"><span>公开分享</span><b>${fmt(v.shares)}</b></div>
        <div class="dk-box"><span>分享占比</span><b>${shareRatio}%</b></div>
        <div class="dk-box"><span>播放量</span><b>未公开</b></div>
      </div>

      <div class="advice-box">
        <h4>✦ 样本传播特征拆解</h4>
        <ul>
          <li>该样本总互动量达 <b>${fmt(totalInteract)}</b>，其中转发分享占比为 <b>${shareRatio}%</b>。</li>
          <li>标题采用了强冲突或悬念句式，适合作为跨平台选题结构参考。</li>
        </ul>
      </div>
    `;
    $('#drawer-ext-action').innerHTML = v.url
      ? `<a class="btn primary sm" href="${esc(v.url)}" target="_blank" rel="noopener">前往抖音原视频 ↗</a>`
      : '';
  }

  /* ---------------- 导出与视图切换 ---------------- */
  function switchView(viewName) {
    if (!VIEW_META[viewName]) return;
    state.view = viewName;
    $$('.nav-pill').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === viewName));
    $$('.view-section').forEach(sec => sec.classList.toggle('active', sec.id === 'view-' + viewName));
    $('#view-eyebrow').textContent = VIEW_META[viewName].eyebrow;
    $('#view-title').textContent = VIEW_META[viewName].title;
    requestAnimationFrame(drawActiveCharts);
  }

  function exportCsv() {
    const escCsv = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const isDouyin = state.view === 'douyin';
    const filename = isDouyin ? '抖音公开样本复盘.csv' : '视频号作品数据复盘.csv';
    const cols = isDouyin
      ? [['author', '作者'], ['desc', '作品描述'], ['date', '发布时间'], ['likes', '点赞'], ['comments', '评论'], ['collects', '收藏'], ['shares', '分享'], ['durationSec', '时长秒']]
      : [['desc', '作品标题'], ['date', '发布时间'], ['plays', '播放'], ['favs', '推荐收藏'], ['forwards', '转发'], ['completion', '完播率'], ['avgTime', '平均时长秒'], ['fastFlip', '快划率']];
    const rows = isDouyin ? douyin : videos.map(v => ({ ...v, desc: titleOf(v) }));

    const content = [cols.map(c => c[1]).join(',')]
      .concat(rows.map(r => cols.map(c => escCsv(r[c[0]])).join(',')))
      .join('\n');

    const blob = new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    showToast('已导出 ' + filename);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
  }

  /* ---------------- 收藏夹式账号管理（通过本机接收服务写 hidden-accounts.json） ---------------- */
  const receiverOrigin = window.MEDIA_RECEIVER_ORIGIN || '';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function receiverPost(path, body) {
    const r = await fetch(receiverOrigin + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async function waitRebuild() {
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      try {
        const s = await (await fetch(receiverOrigin + '/api/status', { cache: 'no-store' })).json();
        if (s && s.last && s.last.build === 'ok') return true;
      } catch {}
    }
    return false;
  }
  async function removeAccount(id, purge) {
    const a = accounts.find((x) => x.id === id);
    if (!a) return;
    const msg = purge
      ? `确定删除「${a.name}」并清除本机 .data/sph 采集数据吗？\n\n此操作不可恢复；来自历史快照的数据只会从看板隐藏。`
      : `确定从看板移除「${a.name}」吗？\n\n只是隐藏，数据保留；可以在账号中心点「恢复被隐藏账号」找回。`;
    if (!window.confirm(msg)) return;
    try {
      showToast(purge ? '正在删除本地数据…' : '正在移除账号…');
      await receiverPost('/api/accounts/hide', { id: a.id, name: a.name, purge: !!purge });
      await waitRebuild();
      location.reload();
    } catch (err) {
      showToast('操作失败：' + err.message + '（接收服务在跑吗？）');
    }
  }
  async function restoreAccounts() {
    if (!window.confirm('恢复所有被隐藏的账号？')) return;
    try {
      showToast('正在恢复账号…');
      await receiverPost('/api/accounts/restore', {});
      await waitRebuild();
      location.reload();
    } catch (err) {
      showToast('操作失败：' + err.message + '（接收服务在跑吗？）');
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindEvents() {
    // 导航切换
    document.addEventListener('click', e => {
      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        switchView(navBtn.dataset.nav);
        return;
      }

      const themeBtn = e.target.closest('[data-theme-btn]');
      if (themeBtn) {
        applyTheme(themeBtn.dataset.themeBtn);
        return;
      }

      const diagCard = e.target.closest('[data-open-sph]');
      if (diagCard) {
        openDrawer('sph', Number(diagCard.dataset.openSph));
        return;
      }

      const hideBtn = e.target.closest('[data-hide-account]');
      if (hideBtn) {
        removeAccount(hideBtn.dataset.hideAccount, false);
        return;
      }

      const purgeBtn = e.target.closest('[data-purge-account]');
      if (purgeBtn) {
        removeAccount(purgeBtn.dataset.purgeAccount, true);
        return;
      }

      const filterBtn = e.target.closest('[data-filter]');
      if (filterBtn) {
        state.sphFilter = filterBtn.dataset.filter;
        $$('#sph-filters .filter-chip').forEach(c => c.classList.toggle('active', c === filterBtn));
        renderTables();
        return;
      }

      const dfilterBtn = e.target.closest('[data-dfilter]');
      if (dfilterBtn) {
        state.douyinFilter = dfilterBtn.dataset.dfilter;
        $$('#douyin-filters .filter-chip').forEach(c => c.classList.toggle('active', c === dfilterBtn));
        renderTables();
        return;
      }

      const sortTh = e.target.closest('th[data-sort-table]');
      if (sortTh) {
        const tbl = sortTh.dataset.sortTable;
        const key = sortTh.dataset.sortKey;
        const st = state.sort[tbl];
        if (st.key === key) st.dir *= -1;
        else { st.key = key; st.dir = (key === 'desc' || key === 'date' || key === 'author') ? 1 : -1; }
        renderTables();
        return;
      }

      const row = e.target.closest('tr[data-row-table]');
      if (row) {
        const tbl = row.dataset.rowTable;
        const id = row.dataset.rowId;
        if (tbl === 'sph' || tbl === 'overview') {
          const idx = videos.findIndex(x => x.id === id);
          if (idx >= 0) openDrawer('sph', idx);
        } else if (tbl === 'douyin') {
          const idx = douyin.findIndex(x => x.id === id);
          if (idx >= 0) openDrawer('douyin', idx);
        }
      }
    });

    // 全局搜索：跨全部账号过滤 + 结果反馈 + 自动切到视频号作品页
    const searchInput = $('#global-search');
    searchInput.addEventListener('input', e => {
      state.search = e.target.value;
      const q = state.search.trim().toLowerCase();
      // 全局搜索：如果当前停在单个账号，自动切回「全部账号」，避免搜不到别的号
      if (q && activeAccount !== 'all') {
        activeAccount = 'all';
        videos = accountWorks(activeAccount);
        stats = computeStats(videos, douyin);
      }
      renderAll();
      const resultEl = $('#search-result');
      if (!q) {
        if (resultEl) { resultEl.hidden = true; resultEl.textContent = ''; }
        return;
      }
      const count = videos.filter(v => [titleOf(v), v.date, v.account, v.status].join(' ').toLowerCase().includes(q)).length;
      const dyCount = douyin.filter(d => [d.author, d.desc, d.date].join(' ').toLowerCase().includes(q)).length;
      if (resultEl) {
        resultEl.hidden = false;
        resultEl.textContent = count ? `找到 ${count} 条作品` : (dyCount ? `找到 ${dyCount} 条抖音样本` : '无匹配');
        resultEl.classList.toggle('empty', count === 0 && dyCount === 0);
      }
      if (state.view !== 'sph' && state.view !== 'douyin' && state.view !== 'accounts') switchView('sph');
      showToast(count ? `找到 ${count} 条作品` : (dyCount ? `找到 ${dyCount} 条抖音样本` : '没有匹配的作品'));
    });

    // 账号切换
    const accountSelect = $('#account-select');
    if (accountSelect) {
      accountSelect.addEventListener('change', e => {
        const searchInputEl = $('#global-search');
        if (searchInputEl) searchInputEl.value = '';
        switchAccount(e.target.value);
      });
    }

    document.addEventListener('keydown', e => {
      if (e.key === '/' && document.activeElement !== searchInput) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === 'Escape') {
        closeDrawer();
        searchInput.blur();
      } else if ($('#inspector-drawer').classList.contains('open')) {
        if (e.key === 'ArrowLeft') openDrawer(state.drawer.type, state.drawer.index - 1);
        if (e.key === 'ArrowRight') openDrawer(state.drawer.type, state.drawer.index + 1);
      }
    });

    // 抽屉控制
    $('#drawer-backdrop').addEventListener('click', closeDrawer);
    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#drawer-prev').addEventListener('click', () => openDrawer(state.drawer.type, state.drawer.index - 1));
    $('#drawer-next').addEventListener('click', () => openDrawer(state.drawer.type, state.drawer.index + 1));
    $('#drawer-copy').addEventListener('click', () => {
      const ta = document.createElement('textarea');
      ta.value = state.drawer.copyText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('已复制该作品复盘摘要到剪贴板');
    });

    $('#btn-export').addEventListener('click', exportCsv);
    $('#btn-refresh').addEventListener('click', () => {
      renderAll();
      showToast('已刷新本机数据视图');
    });
    const restoreBtn = $('#restore-accounts');
    if (restoreBtn && !receiverOrigin) restoreBtn.style.display = 'none';
    if (restoreBtn && receiverOrigin) restoreBtn.addEventListener('click', restoreAccounts);

    window.addEventListener('resize', () => requestAnimationFrame(drawActiveCharts));
  }

  // 实验达标视图：口径与 build-data 一致（喜欢+评论+转发+推荐/收藏 ≥ 达标线）
  function renderExperiment() {
    if (!$('#exp-kpis')) return;
    const line = DATA.meta?.passLine || 100;
    const interOf = w => (w.interactions !== undefined ? w.interactions : (Number(w.likes) || 0) + (Number(w.comments) || 0) + (Number(w.forwards) || 0) + (Number(w.favs) || 0));
    const dayOfW = w => String(w.date || '').slice(0, 10);
    const list = accounts.map(a => {
      const works = (a.works || []).map(w => ({ ...w, inter: interOf(w) }));
      return { a, works, pass: works.filter(w => w.inter >= line) };
    });
    const allWorks = list.flatMap(x => x.works.map(w => ({ ...w, account: x.a.name })));
    const passAll = allWorks.filter(w => w.inter >= line);
    const today = new Date();
    const pad = n => String(n).padStart(2, '0');
    const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const since = dstr(new Date(today.getTime() - 6 * 86400000));
    const recent = allWorks.filter(w => dayOfW(w) >= since);
    $('#exp-hint').textContent = `达标线：单条互动 ≥ ${line}（喜欢 + 评论 + 转发 + 推荐/收藏）`;
    $('#exp-kpis').innerHTML = [
      ['账号数', fmt(list.length)],
      ['有达标作品的账号', `${fmt(list.filter(x => x.pass.length).length)} / ${fmt(list.length)}`],
      ['达标作品（全部）', fmt(passAll.length)],
      ['近 7 天发布 / 达标', `${fmt(recent.length)} / ${fmt(recent.filter(w => w.inter >= line).length)}`],
    ].map(([k, v]) => `<div class="ph-stat-cell"><span>${esc(k)}</span><b>${v}</b></div>`).join('');

    const dates = [...new Set(allWorks.map(dayOfW).filter(Boolean))].sort().slice(-7);
    const mHead = '<thead><tr><th>账号</th>' + dates.map(d => `<th style="text-align:center">${esc(d.slice(5))}</th>`).join('') + '</tr></thead>';
    const mBody = list.length ? list.map(x => '<tr><td><b style="color:var(--text)">' + esc(x.a.name) + '</b></td>' + dates.map(d => {
      const ws = x.works.filter(w => dayOfW(w) === d);
      if (!ws.length) return '<td style="opacity:.35;text-align:center">—</td>';
      const p = ws.filter(w => w.inter >= line).length;
      return `<td style="text-align:center">${ws.length} / ${p ? `<span class="badge pos">${p}</span>` : '0'}</td>`;
    }).join('') + '</tr>').join('') : `<tr><td colspan="${dates.length + 1}" class="empty-state">暂无数据</td></tr>`;
    $('#tbl-exp-matrix').innerHTML = mHead + '<tbody>' + mBody + '</tbody>';

    const ranked = list.map(x => ({
      name: x.a.name, works: x.works.length, recent: x.works.filter(w => dayOfW(w) >= since).length,
      pass: x.pass.length, best: x.works.reduce((m, w) => Math.max(m, w.inter), 0),
      last: x.a.days?.at(-1)?.date || '—',
    })).sort((p, q) => q.pass - p.pass || q.best - p.best);
    $('#tbl-exp-accounts').innerHTML = '<thead><tr><th>账号</th><th>作品</th><th>近7天发布</th><th>达标条数</th><th>最高单条互动</th><th>最近采集</th></tr></thead><tbody>' +
      (ranked.map(r => `<tr><td><b style="color:var(--text)">${esc(r.name)}</b></td><td class="num">${fmt(r.works)}</td><td class="num">${fmt(r.recent)}</td>
        <td class="num">${r.pass ? `<span class="badge pos">${fmt(r.pass)}</span>` : '<span class="badge warn">0</span>'}</td><td class="num">${fmt(r.best)}</td><td>${esc(r.last)}</td></tr>`).join('')
       || '<tr><td colspan="6" class="empty-state">暂无数据</td></tr>') + '</tbody>';

    const delta = w => {
      const s2 = (w.series || []).slice(-2);
      if (s2.length < 2) return null;
      const f = p => (Number(p.likes) || 0) + (Number(p.comments) || 0) + (Number(p.forwards) || 0) + (Number(p.favs) || 0);
      return f(s2[1]) - f(s2[0]);
    };
    const rw = recent.slice().sort((p, q) => q.inter - p.inter).slice(0, 200);
    $('#tbl-exp-works').innerHTML = '<thead><tr><th>账号</th><th>作品</th><th>发布时间</th><th>播放</th><th>互动</th><th>较上次采集</th><th>达标</th></tr></thead><tbody>' +
      (rw.map(w => { const dl = delta(w); return `<tr><td>${esc(w.account)}</td><td>${esc(String(w.title || w.desc || '').slice(0, 40))}</td><td>${esc(w.date || '')}</td>
        <td class="num">${fmt(w.plays || 0)}</td><td class="num">${fmt(w.inter)}</td><td class="num">${dl === null ? '—' : (dl >= 0 ? '+' : '') + fmt(dl)}</td>
        <td>${w.inter >= line ? '<span class="badge pos">达标</span>' : '<span class="badge">未达标</span>'}</td></tr>`; }).join('')
       || '<tr><td colspan="7" class="empty-state">近 7 天没有发布作品</td></tr>') + '</tbody>';
  }

  function renderAll() {
    renderExperiment();
    renderAccountSwitcher();
    renderPlatformHeroes();
    renderAllKpis();
    renderInsightCards();
    renderDonutLegend();
    renderTables();
    renderAccountCenter();
    const stamp = new Date(DATA.generatedAt).toLocaleString('zh-CN', { hour12: false });
    $('#sync-badge').textContent = `采集于 ${stamp} · ${activeAccountLabel()}`;
    $('#footer-stamp').textContent = `最新同步：${stamp} · ${accounts.length} 个账号 / ${videos.length} 条作品 / ${douyin.length} 条抖音样本`;
    requestAnimationFrame(drawActiveCharts);
  }

  // 启动初始化
  applyTheme(getTheme());
  renderAll();
  bindEvents();
  bindCanvasInteractions();
})();

