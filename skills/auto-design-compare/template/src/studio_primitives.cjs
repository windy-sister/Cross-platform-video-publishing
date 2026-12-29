/**
 * auto-design-compare V2 · 原片级冷灰无影棚控光与多车破框推演原语库 (studio_primitives.cjs)
 *
 * 彻底淘汰旧版“彩色半透明多边形贴纸 + 折线文字框 + 常驻 PPT 眉标大字 + 浮夸强倒影”套壳，
 * 完整实现原片（视频拆解_f78ea696）5 大核心技法：
 *   1. 冷灰连续无影棚（greyCoveBg）+ 极简角落 3Q 标（drawMinimal3Q）：90% 呼吸空间留给形面与光影；
 *   2. 纯漆面蒙版受控曲率扫光（sweepPaintLight）：光只落在真实车漆上、随曲率变宽、过门缝自动断开、风挡与黑灯腔保持 <25 暗度；
 *   3. 独立灯具导演级调度（lampChoreography）与同机位多区轮流控光（zoneRelight）：支持熄灯看漆、完整横灯被落标截断、全灯过曝抢戏对照；
 *   4. 动态空间推演：泥模扫光变真漆（clayToPaintReveal）、黑条遮名+橙青剪影同轮心叠合（silhouetteOverlap）、序列帧/透视转体（turnSequence）、零件物理拆离（detachComponent）；
 *   5. 跨媒介破框与三步观察法：失焦搜索框破框化车（webSearchBreakout）、压暗实车+真实评价局部联动提亮（quoteStageOverlay）、粒子团面积对比+停稳计数（particleAreaChart / lockedCounter）、单锚点轮换参数（singleAnchorMetric）、退黑独留双反光线收尾（extractReflectionLines）。
 */
'use strict';

const W = 1080;
const H = 1440;
const HF = 1920;
const Y0 = 150;
const PI = Math.PI;

const COLORS = {
  wh: '#f7f9fc',
  ivory: '#f4f2ec',
  ice: '#7ee6ff',
  gold: '#f5c982',
  amber: '#ff9d4d',
  cyan: '#4cd4ff',
  mint: '#68e7cf',
  pale: '#b8c2cf',
  muted: '#7d8794',
  violet: '#dfb8ff',
  red: '#ff5d6c',
  coveDark: '#0e1014',
  coveMid: '#3a404a',
};

const clamp = (x) => Math.min(1, Math.max(0, x));
const E = (x) => { const v = clamp(x); return v * v * (3 - 2 * v); };
const soft = (x) => { const v = clamp(x); return v * v * v * (10 + v * (6 * v - 15)); };
const out = (x) => 1 - (1 - clamp(x)) ** 3;
const L = (a, b, x) => a + (b - a) * x;

function createStudio(c, A, t = 0) {
  const save = (fn) => { c.save(); fn(); c.restore(); };
  const fade = (v, fn) => { if (v > 0.0005) save(() => { c.globalAlpha *= clamp(v); fn(); }); };
  const tr = (x, y, z, r, fn) => save(() => { c.translate(x, y); c.scale(z, z); if (r) c.rotate(r); fn(); });
  const fill = (x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };

  function layer(name, w = W, h = HF) {
    const key = `_off_${name}_${w}x${h}`;
    if (!A[key]) {
      A[key] = A.createCanvas(w, h);
    }
    return A[key];
  }

  function grad(x, y, X, Y, stops) {
    const g = c.createLinearGradient(x, y, X, Y);
    for (const [p, col] of stops) g.addColorStop(p, col);
    return g;
  }

  function rad(x, y, w, h, rgb, alpha) {
    if (alpha <= 0.001 || w <= 0 || h <= 0) return;
    tr(x, y, 1, 0, () => {
      c.scale(1, h / w);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, w);
      g.addColorStop(0, `rgba(${rgb},${alpha})`);
      g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.36})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      fill(-w, -w, 2 * w, 2 * w, g);
    });
  }

  function stroke(points, color, width = 3, glow = 0, dash = []) {
    if (!points || points.length < 2) return;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (glow) { c.shadowBlur = glow; c.shadowColor = color; }
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
    c.shadowBlur = 0;
  }

  function shape(pts, col) {
    c.beginPath();
    pts.forEach((pt, i) => (i ? c.lineTo(pt[0], pt[1]) : c.moveTo(pt[0], pt[1])));
    c.closePath();
    c.fillStyle = col;
    c.fill();
  }

  function dot(x, y, r, col) {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, 2 * PI);
    c.fill();
  }

  function tx(s, x, y, sz = 44, col = COLORS.wh, bold = 700, style = '', max = 960) {
    save(() => {
      c.translate(x, y);
      const num = style.includes('n');
      if (style.includes('i')) c.transform(1, 0, -0.10, 1, 0, 0);
      c.font = `${bold} ${sz}px ${num ? '"DIN Next LT Pro","Arial",' : ''}"Microsoft YaHei",sans-serif`;
      c.textAlign = style.includes('l') ? 'left' : style.includes('r') ? 'right' : 'center';
      c.textBaseline = 'middle';
      const scale = Math.min(1, max / Math.max(1, c.measureText(String(s)).width));
      c.scale(scale, 1);
      if (style.includes('s')) {
        c.lineWidth = 7;
        c.strokeStyle = 'rgba(8,10,14,0.82)';
        c.lineJoin = 'round';
        c.strokeText(String(s), 0, 0);
      }
      c.shadowBlur = style.includes('g') ? 18 : 5;
      c.shadowColor = style.includes('g') ? 'rgba(210,235,255,0.45)' : 'rgba(0,0,0,0.48)';
      c.shadowOffsetY = 2;
      c.fillStyle = col;
      c.fillText(String(s), 0, 0);
    });
  }

  // =========================================================================
  // 一、原片级冷灰连续无影棚（取代花哨蓝紫渐变与强镜面伪倒影）
  // =========================================================================
  function greyCoveBg(dim = 0, horizonY = 955) {
    // 连续弧面无影墙：深炭顶 -> 中冷灰背墙 -> 柔和地平线弯弧 -> 哑光深灰展台地面
    fill(0, -Y0, W, HF, grad(0, -Y0, 0, HF - Y0, [
      [0.00, '#101216'],
      [0.18, '#1a1e24'],
      [0.44, '#363c46'],
      [0.57, '#58606c'],
      [0.66, '#434a54'],
      [0.82, '#1d2128'],
      [1.00, '#0b0d11'],
    ]));
    // 顶棚宽幅柔光箱漫反射（极低饱和度中性灰白，拒绝刺眼彩光）
    rad(540 + Math.cos(t * 0.32) * 34, horizonY - 210, 860, 490, '228,233,240', 0.34);
    rad(540, horizonY + 34, 840, 105, '206,213,222', 0.16);
    // 四周暗角收拢视线到中心展台
    fill(0, -Y0, W, HF, grad(0, -Y0, 0, HF - Y0, [
      [0.00, 'rgba(8,10,13,0.58)'],
      [0.35, 'rgba(10,12,16,0.00)'],
      [0.70, 'rgba(10,12,16,0.04)'],
      [0.88, 'rgba(8,10,14,0.62)'],
      [1.00, 'rgba(5,7,10,0.92)'],
    ]));
    if (dim > 0.001) {
      fade(dim, () => {
        fill(0, -Y0, W, HF, 'rgba(7,9,13,0.90)');
        rad(540, horizonY - 160, 760, 520, '72,80,92', 0.24);
      });
    }
  }

  // 兼容旧接口名 bg()，默认直接走原片级冷灰无影棚
  const bg = greyCoveBg;

  /**
   * 车辆灰棚绘制（双层柔和轮胎接触环境遮蔽 AO + 极克制 0.032 漫反射地面微光，告别浮夸镜面倒影）
   * 返回实际落屏矩形 destRect = [dx, dy, dw, dh] 供后续叠加蒙版扫光与灯层使用。
   */
  function drawCar(imgObj, cropRect, x, y, w, sh = 1) {
    if (!imgObj) return [x - w / 2, y - w * 0.4, w, w * 0.4];
    const [sx, sy, sw, hh] = cropRect;
    const h = (w * hh) / sw;
    if (sh > 0.001) {
      // 宽幅底盘接触软影 + 轮胎接地核心压暗
      rad(x, y - 4, w * 0.54, w * 0.048, '3,5,8', 0.82 * sh);
      rad(x, y - 6, w * 0.39, w * 0.018, '0,0,0', 0.88 * sh);
      // 哑光灰棚地面极弱漫射倒影（仅 3.2% 不抢戏）
      fade(0.032 * sh, () => {
        c.translate(x, y);
        c.scale(1, -0.45);
        c.drawImage(imgObj, sx, sy, sw, hh, -w * 0.5, -h, w, h);
      });
    }
    const dx = x - w / 2;
    const dy = y - h;
    c.drawImage(imgObj, sx, sy, sw, hh, dx, dy, w, h);
    return [dx, dy, w, h];
  }

  /**
   * 多车几何锚点锁死绘制（解决切换车型时后轮心/门把手/车标中轴跳变问题）
   * - lock='rearWheel'：将不同车型的后轮轮心精确锁死到屏幕 (anchorX, groundY - wheelRadius)，同时按真实车长比例缩放；
   * - lock='axis'：将正前/正后视图的对称中轴与接地线精确锁死到 (anchorX, groundY)，按真实车宽比例缩放。
   */
  function drawAnchoredCar(viewId, imgObj, anchorX, groundY, refScalePxPerMm = 0.19, opts = {}) {
    const v = A.anchors && A.anchors.views ? A.anchors.views[viewId] : null;
    if (!v || !imgObj) {
      const crop = opts.crop || [0, 0, imgObj ? imgObj.width : 1000, imgObj ? imgObj.height : 500];
      return { destRect: drawCar(imgObj, crop, anchorX, groundY, opts.fallbackW || 920, opts.sh ?? 1), scale: 1 };
    }
    const [sx, sy, sw, sh] = v.crop;
    // 真实毫米统一像素倍率：1mm 在屏幕上占完全相同的像素！
    const z = refScalePxPerMm / v.pxPerMm;
    const dw = sw * z;
    const dh = sh * z;
    const lock = opts.lock || (v.kind === 'side' ? 'rearWheel' : 'axis');

    let dx;
    if (lock === 'rearWheel' && v.rearWheelX !== undefined) {
      dx = anchorX - (v.rearWheelX - sx) * z;
    } else if (lock === 'wheelbaseMid' && v.frontWheelX !== undefined) {
      const midX = (v.frontWheelX + v.rearWheelX) * 0.5;
      dx = anchorX - (midX - sx) * z;
    } else {
      const ax = v.axisX !== undefined ? v.axisX : sx + sw * 0.5;
      dx = anchorX - (ax - sx) * z;
    }
    const dy = groundY - (v.groundY - sy) * z;

    const shadowStrength = opts.sh ?? 1;
    if (shadowStrength > 0.001) {
      const centerX = dx + dw * 0.5;
      rad(centerX, groundY - 3, dw * 0.50, dw * 0.044, '3,5,8', 0.82 * shadowStrength);
      rad(centerX, groundY - 5, dw * 0.36, dw * 0.017, '0,0,0', 0.88 * shadowStrength);
    }
    c.drawImage(imgObj, sx, sy, sw, dh / z, dx, dy, dw, dh);
    return { destRect: [dx, dy, dw, dh], scale: z, crop: v.crop, view: v };
  }

  /**
   * 真光学高斯散景模糊绘制（离屏降采样 + 原生高斯 filter，彻底杜绝多采样错位重影 Ghosting！）
   */
  function drawBokehCar(imgObj, cropRect, x, y, w, blurPx = 16) {
    if (!imgObj) return;
    if (blurPx < 0.8) {
      drawCar(imgObj, cropRect, x, y, w, 0.5);
      return;
    }
    const [sx, sy, sw, hh] = cropRect;
    const h = (w * hh) / sw;
    const pad = Math.ceil(blurPx * 2.6);
    const bw = Math.max(32, Math.round((w + pad * 2) * 0.5));
    const bh = Math.max(32, Math.round((h + pad * 2) * 0.5));
    const buf = layer('bokeh_car', W, HF);
    const g = buf.getContext('2d');
    g.clearRect(0, 0, bw + 8, bh + 8);
    g.save();
    g.filter = `blur(${(blurPx * 0.5).toFixed(1)}px)`;
    g.drawImage(imgObj, sx, sy, sw, hh, pad * 0.5, pad * 0.5, w * 0.5, h * 0.5);
    g.filter = 'none';
    g.restore();
    c.drawImage(buf, 0, 0, bw, bh, x - w / 2 - pad, y - h - pad, w + pad * 2, h + pad * 2);
  }

  /**
   * 双倍超采样 35 层指数衰减三次贝塞尔曲率柔光带（复刻影棚真实长条柔光箱反射，支持接缝黑线切除与纯漆面蒙版防漏光）
   */
  function ribbon(id, X, Y, w, h, bezierPath, rgb, thick, center, span, power, seams = [], maskImg = null, maskCrop = null) {
    if (power <= 0.002) return;
    const key = `_rib2x_${id}`;
    let tex = A[key];
    if (!tex) {
      tex = A.createCanvas(w * 2, h * 2);
      const g = tex.getContext('2d');
      g.save();
      g.scale(2, 2);
      g.translate(-X, -Y);
      g.beginPath();
      g.moveTo(bezierPath[0][0], bezierPath[0][1]);
      for (const seg of bezierPath.slice(1)) {
        if (seg.length === 6) g.bezierCurveTo(seg[0], seg[1], seg[2], seg[3], seg[4], seg[5]);
        else if (seg.length === 4) g.quadraticCurveTo(seg[0], seg[1], seg[2], seg[3]);
        else g.lineTo(seg[0], seg[1]);
      }
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (let j = 35; j >= 1; j--) {
        g.lineWidth = thick * (0.038 + 3.8 * Math.pow(j / 35, 2.4));
        g.strokeStyle = `rgba(${rgb},${(0.077 * Math.exp(-j / 16)).toFixed(4)})`;
        g.stroke();
      }
      if (seams && seams.length) {
        g.globalCompositeOperation = 'destination-out';
        for (const s of seams) {
          g.beginPath();
          g.moveTo(s[0][0], s[0][1]);
          g.bezierCurveTo(s[1][0], s[1][1], s[1][2], s[1][3], s[1][4], s[1][5]);
          g.strokeStyle = 'rgba(0,0,0,0.95)';
          g.lineWidth = s[2];
          g.stroke();
        }
      }
      g.restore();
      if (maskImg) {
        const mg = tex.getContext('2d');
        mg.save();
        mg.globalCompositeOperation = 'destination-in';
        const [msx, msy, msw, msh] = maskCrop || [0, 0, maskImg.width, maskImg.height];
        mg.scale(2, 2);
        mg.translate(-X, -Y);
        mg.drawImage(maskImg, msx, msy, msw, msh, msx, msy, msw, msh);
        mg.restore();
      }
      A[key] = tex;
    }
    const dx = Math.max(X, Math.floor(center - span));
    const dn = Math.min(X + w, Math.ceil(center + span)) - dx;
    if (dn <= 0) return;
    const v = layer('rib_win', Math.max(2400, w * 2 + 16), Math.max(600, h * 2 + 16));
    const g = v.getContext('2d');
    g.clearRect(0, 0, 2 * dn + 4, 2 * h + 4);
    g.save();
    g.drawImage(tex, (dx - X) * 2, 0, dn * 2, h * 2, 0, 0, dn * 2, h * 2);
    const gr = g.createLinearGradient((center - span - dx) * 2, 0, (center + span - dx) * 2, 0);
    [0, 0.12, 0.24, 0.36, 0.45, 0.5, 0.55, 0.64, 0.76, 0.88, 1].forEach((p, i) => {
      gr.addColorStop(p, `rgba(255,255,255,${[0, 0.04, 0.24, 0.64, 0.94, 1, 0.94, 0.64, 0.24, 0.04, 0][i]})`);
    });
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = gr;
    g.fillRect(0, 0, dn * 2, h * 2);
    g.restore();
    fade(power, () => {
      c.globalCompositeOperation = 'screen';
      c.drawImage(v, 0, 0, 2 * dn, 2 * h, dx, Y, dn, h);
    });
  }
  /**
   * 纯漆面受控曲率扫光（复刻原片机盖与门板扫光：反光只落在车漆蒙版内，风挡与黑灯腔纹丝不动）
   * @param {Image} maskImg 由 layer_prep.py 生成的 <prefix>_mask.png
   * @param {number[]} cropRect 源裁剪框 [sx, sy, sw, sh]
   * @param {number[]} destRect 屏幕目标框 [dx, dy, dw, dh]
   * @param {number} sweepU 扫光进度 0..1
   * @param {object} opts { rgb, coreRgb, bandWidth, angle, intensity, flareAtEnds, pathYCurve }
   */
  function sweepPaintLight(maskImg, cropRect, destRect, sweepU, opts = {}) {
    if (!maskImg || sweepU <= 0.001 || sweepU >= 0.999) return;
    const [sx, sy, sw, sh] = cropRect;
    const [dx, dy, dw, dh] = destRect;
    const bw = Math.max(16, Math.round(dw));
    const bh = Math.max(16, Math.round(dh));
    const buf = layer('paint_sweep', W, HF);
    const g = buf.getContext('2d');
    g.clearRect(0, 0, bw + 4, bh + 4);

    // 在折面两端（机盖两侧折角或后轮拱）让光斑自然放宽（模拟钣金曲率半径变化！）
    const endFlare = opts.flareAtEnds !== false ? (1 + 0.52 * Math.pow(Math.abs(sweepU - 0.5) * 2, 1.7)) : 1;
    const baseSpan = (opts.bandWidth || bw * 0.26) * endFlare;
    const cx = -baseSpan * 0.35 + (bw + baseSpan * 0.7) * sweepU;
    const rgb = opts.rgb || '242,232,248';
    const coreRgb = opts.coreRgb || '255,252,255';
    const env = Math.sin(PI * clamp(sweepU)) ** 0.62 * (opts.intensity ?? 0.92);

    // 默认提供顺应横向钣金折面的顶棚柔光条轨迹（绝不画生硬垂直激光柱！）
    const defaultCrease = [
      [sx + sw * 0.06, sy + sh * (opts.centerYRatio ?? 0.38)],
      [sx + sw * 0.28, sy + sh * ((opts.centerYRatio ?? 0.38) - 0.04)],
      [sx + sw * 0.50, sy + sh * ((opts.centerYRatio ?? 0.38) - 0.05)],
      [sx + sw * 0.72, sy + sh * ((opts.centerYRatio ?? 0.38) - 0.04)],
      [sx + sw * 0.94, sy + sh * (opts.centerYRatio ?? 0.38)],
    ];
    const ptsToUse = (opts.creasePts && opts.creasePts.length >= 2) ? opts.creasePts : defaultCrease;
    const mapped = ptsToUse.map(([px, py]) => [((px - sx) / sw) * bw, ((py - sy) / sh) * bh]);
    const baseThick = opts.creaseWidth || Math.max(12, bh * 0.055);

    g.save();
    for (const [mult, al, isCore] of [
      [5.4, 0.07, false],
      [3.4, 0.14, false],
      [2.0, 0.26, false],
      [1.05, 0.46, false],
      [0.42, 0.78, true],
    ]) {
      g.beginPath();
      mapped.forEach(([mx, my], idx) => {
        if (idx === 0) g.moveTo(mx, my);
        else if (idx < mapped.length - 1) {
          const xc = (mx + mapped[idx + 1][0]) * 0.5;
          const yc = (my + mapped[idx + 1][1]) * 0.5;
          g.quadraticCurveTo(mx, my, xc, yc);
        } else {
          g.lineTo(mx, my);
        }
      });
      g.strokeStyle = isCore ? `rgba(${coreRgb},${al})` : `rgba(${rgb},${al})`;
      g.lineWidth = baseThick * mult * endFlare;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.stroke();
    }

    const win = g.createLinearGradient(cx - baseSpan, 0, cx + baseSpan, 0);
    win.addColorStop(0.00, 'rgba(255,255,255,0)');
    win.addColorStop(0.22, 'rgba(255,255,255,0.28)');
    win.addColorStop(0.50, 'rgba(255,255,255,1)');
    win.addColorStop(0.78, 'rgba(255,255,255,0.28)');
    win.addColorStop(1.00, 'rgba(255,255,255,0)');
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = win;
    g.fillRect(0, 0, bw, bh);
    g.restore();

    // 关键一步：严格用纯车漆蒙版裁剪！风挡玻璃、黑灯腔、轮胎与门缝黑线 Alpha=0，绝不沾光！
    g.save();
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(maskImg, sx, sy, sw, sh, 0, 0, bw, bh);
    g.restore();

    fade(env, () => {
      c.globalCompositeOperation = 'screen';
      c.drawImage(buf, 0, 0, bw, bh, dx, dy, dw, dh);
    });
  }

  /**
   * 独立灯具导演级光效调度（复刻原片车头灯光调度：熄灯高级态 / 横灯铺开+竖标落下截断 / 全灯齐亮过曝抢戏态）
   */
  function lampChoreography(lampImg, cropRect, destRect, state = {}) {
    const [sx, sy, sw, sh] = cropRect;
    const [dx, dy, dw, dh] = destRect;
    const {
      emitAlpha = 0,          // 独立真实灯层点亮强度 0..1.6
      hypoBarY = null,        // 假设完整贯穿灯带 Y（屏幕坐标），用于演示“假如中间不断 vs 被截成两截”
      hypoBarSpan = [dx + dw * 0.11, dx + dw * 0.89],
      hypoBarProgress = 0,    // 0..1 从左向右贯穿铺开
      dividerDrop = 0,        // 0..1 车标/黑饰块从上方悬停落下把贯穿灯切成两半
      dividerWidth = 68,
      overload = 0,           // 0..1 结尾反面演示“所有灯全亮争抢注意力 + 地面泛白光”
    } = state;

    // 1. 真实提取灯层渲染
    if (lampImg && emitAlpha > 0.002) {
      fade(clamp(emitAlpha), () => {
        c.globalCompositeOperation = 'screen';
        c.drawImage(lampImg, sx, sy, sw, sh, dx, dy, dw, dh);
      });
      if (emitAlpha > 1.0) {
        fade(clamp(emitAlpha - 1.0), () => {
          c.globalCompositeOperation = 'lighter';
          c.drawImage(lampImg, sx, sy, sw, sh, dx, dy, dw, dh);
        });
      }
    }

    // 2. 假设完整贯穿横灯 + 中轴竖标/饰件落下物理截断演示（一个动词配一个动作，零箭头）
    if (hypoBarY !== null && hypoBarProgress > 0.002) {
      const [x0, x1] = hypoBarSpan;
      const curX1 = L(x0, x1, clamp(hypoBarProgress));
      const midX = (x0 + x1) * 0.5;
      const cutP = E(clamp((dividerDrop - 0.55) / 0.35));

      save(() => {
        c.globalCompositeOperation = 'screen';
        if (cutP < 0.01) {
          band([[x0, hypoBarY], [curX1, hypoBarY]], 1, 7, 'white', 0.95);
        } else {
          const halfGap = (dividerWidth * 0.5) * cutP;
          if (midX - halfGap > x0 + 4) band([[x0, hypoBarY], [Math.min(curX1, midX - halfGap), hypoBarY]], 1, 7, 'white', 0.95);
          if (curX1 > midX + halfGap + 4) band([[midX + halfGap, hypoBarY], [curX1, hypoBarY]], 1, 7, 'white', 0.95);
        }
      });

      if (dividerDrop > 0.01) {
        const hoverY = hypoBarY - 96;
        const dropT = E(clamp((dividerDrop - 0.18) / 0.72));
        const curY = L(hoverY, hypoBarY, dropT);
        fade(E(dividerDrop / 0.18), () => {
          fill(midX - 5, curY - 24, 10, 48, '#e8f4ff');
          rad(midX, curY, 26, 44, '195,235,255', 0.45);
        });
      }
    }

    // 3. 过曝抢戏态（主灯+竖灯+中标+地面白斑齐亮冲眼）
    if (overload > 0.002) {
      fade(overload, () => {
        c.globalCompositeOperation = 'screen';
        rad(dx + dw * 0.18, dy + dh * 0.50, dw * 0.22, dh * 0.16, '220,245,255', 0.78);
        rad(dx + dw * 0.82, dy + dh * 0.50, dw * 0.22, dh * 0.16, '220,245,255', 0.78);
        rad(dx + dw * 0.50, dy + dh * 0.48, dw * 0.14, dh * 0.14, '210,242,255', 0.62);
        // 地面被车灯照亮的白斑（与“高级”暗地面形成鲜明对比）
        rad(dx + dw * 0.50, dy + dh + 26, dw * 0.58, 74, '205,228,248', 0.42);
      });
    }
  }

  /**
   * 同机位多区选择性控光（复刻原片内饰“先亮右侧中控 -> 再压暗中控亮左侧门板 -> 最后全亮”，
   * 也用于外观“先看灯边界 -> 压灯提亮邻接车漆 -> 两者同时恢复看咬合关系”）
   */
  function zoneRelight(drawFullFn, zones, weights, ambientFloor = 0.22) {
    // 底层先画整体压暗环境态
    const fullBuf = layer('zone_full', W, HF);
    const fg = fullBuf.getContext('2d');
    fg.clearRect(0, 0, W, HF);
    fg.save();
    fg.translate(0, Y0);
    // 临时切换上下文渲染完整亮态画面到缓存
    drawFullFn(fg);
    fg.restore();

    // 画压暗底图
    save(() => {
      c.drawImage(fullBuf, 0, -Y0);
      fill(0, -Y0, W, HF, `rgba(6,8,12,${clamp(1 - ambientFloor)})`);
    });

    // 逐个分区按权重柔和提亮（零线框、零色块，纯光量引导视线）
    const zBuf = layer('zone_mask', W, HF);
    const zg = zBuf.getContext('2d');
    zones.forEach((z, idx) => {
      const w = clamp(weights[idx] ?? 0);
      if (w <= 0.005) return;
      zg.clearRect(0, 0, W, HF);
      zg.save();
      zg.drawImage(fullBuf, 0, 0);
      zg.globalCompositeOperation = 'destination-in';
      const [cx, cy, rx, ry] = z.ellipse; // 屏幕坐标 [cx, cy, rx, ry]
      zg.translate(cx, cy + Y0);
      zg.scale(1, ry / Math.max(1, rx));
      const rg = zg.createRadialGradient(0, 0, rx * 0.18, 0, 0, rx);
      rg.addColorStop(0.0, 'rgba(255,255,255,1)');
      rg.addColorStop(0.62, 'rgba(255,255,255,0.82)');
      rg.addColorStop(1.0, 'rgba(255,255,255,0)');
      zg.fillStyle = rg;
      zg.fillRect(-rx * 1.2, -rx * 1.2, rx * 2.4, rx * 2.4);
      zg.restore();

      fade(w, () => c.drawImage(zBuf, 0, -Y0));
    });
  }

  // =========================================================================
  // 三、动态空间推演：泥模扫光变真漆、剪影同轮心叠合、转体过渡与零件拆离
  // =========================================================================
  /**
   * 灰白工业泥模 -> 扫光恢复真实车漆（复刻原片 00:44 & 01:26）
   */
  function clayToPaintReveal(clayImg, paintImg, cropRect, destRect, revealU) {
    const [sx, sy, sw, sh] = cropRect;
    const [dx, dy, dw, dh] = destRect;
    const p = clamp(revealU);
    if (p <= 0.001) {
      c.drawImage(clayImg, sx, sy, sw, sh, dx, dy, dw, dh);
      return;
    }
    if (p >= 0.999) {
      c.drawImage(paintImg, sx, sy, sw, sh, dx, dy, dw, dh);
      return;
    }
    // 先铺底泥模，再用软边线性擦除窗口揭示真漆，并在交界处附加一道细亮扫光边
    c.drawImage(clayImg, sx, sy, sw, sh, dx, dy, dw, dh);
    const bw = Math.max(16, Math.round(dw));
    const bh = Math.max(16, Math.round(dh));
    const buf = layer('clay_reveal', W, HF);
    const g = buf.getContext('2d');
    g.clearRect(0, 0, bw + 4, bh + 4);
    g.save();
    g.drawImage(paintImg, sx, sy, sw, sh, 0, 0, bw, bh);
    g.globalCompositeOperation = 'destination-in';
    const edgeX = L(-bw * 0.12, bw * 1.12, p);
    const feather = bw * 0.10;
    const wg = g.createLinearGradient(edgeX - feather, 0, edgeX + feather, 0);
    wg.addColorStop(0, 'rgba(255,255,255,1)');
    wg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = wg;
    g.fillRect(0, 0, bw, bh);
    g.restore();
    c.drawImage(buf, 0, 0, bw, bh, dx, dy, dw, dh);

    // 交界处高光擦边
    save(() => {
      c.beginPath();
      c.rect(dx, dy, dw, dh);
      c.clip();
      c.globalCompositeOperation = 'screen';
      rad(dx + edgeX, dy + dh * 0.5, feather * 0.75, dh * 0.65, '235,244,255', 0.42 * Math.sin(PI * p));
    });
  }

  /**
   * 遮名 + 橙青双色剪影同轮心重叠比轮廓 + 分离还原（复刻原片 compare.jpg 020.0s~024.2s）
   */
  function silhouetteOverlap(carA, carB, timelineP, opts = {}) {
    const groundY = opts.groundY ?? 880;
    const ppm = opts.pxPerMm ?? 0.168;
    const censorP = E(timelineP / 0.16) * (1 - E((timelineP - 0.80) / 0.14));
    const silP = E((timelineP - 0.14) / 0.16) * (1 - E((timelineP - 0.78) / 0.16));
    const mergeP = E((timelineP - 0.18) / 0.24) * (1 - E((timelineP - 0.76) / 0.20));

    const leftX = L(280, 540, mergeP);
    const rightX = L(800, 540, mergeP);
    const curPpm = ppm * L(0.54, 1.0, mergeP);

    if (1 - silP > 0.01) {
      fade(1 - silP, () => {
        drawAnchoredCar(carA.viewId, carA.darkImg, leftX, groundY, curPpm, { lock: 'wheelbaseMid', sh: 1 - silP });
        drawAnchoredCar(carB.viewId, carB.darkImg, rightX, groundY, curPpm, { lock: 'wheelbaseMid', sh: 1 - silP });
      });
    }

    if (silP > 0.01) {
      fade(silP, () => {
        drawAnchoredCar(carB.viewId, carB.silCoolImg, rightX, groundY, curPpm, { lock: 'wheelbaseMid', sh: 0.4 });
        drawAnchoredCar(carA.viewId, carA.silWarmImg, leftX, groundY, curPpm, { lock: 'wheelbaseMid', sh: 0.4 });
        if (mergeP > 0.35 && carA.clayImg) {
          fade(E((mergeP - 0.35) / 0.35) * 0.84, () => {
            drawAnchoredCar(carA.viewId, carA.clayImg, leftX, groundY, curPpm * 0.988, { lock: 'wheelbaseMid', sh: 0 });
          });
        }
      });
    }

    if (timelineP < 0.28) {
      const nameAlpha = 1 - E((timelineP - 0.20) / 0.08);
      fade(nameAlpha, () => {
        tx(carA.name || '', 280, groundY - 230, 32, COLORS.pale, 600);
        tx(carB.name || '', 800, groundY - 230, 32, COLORS.pale, 600);
        if (censorP > 0.01) {
          const bw = 148 * censorP;
          fill(280 - bw / 2, groundY - 252, bw, 42, '#080a0e');
          fill(800 - bw / 2, groundY - 252, bw, 42, '#080a0e');
        }
      });
    }
  }

  /**
   * 连续视角转体过渡（优先播放 I2V/3D 序列帧；无序列帧时采用同锚点光学景深柔化叠化，严禁对 2D 车图做水平压扁变形！）
   */
  function turnSequence(seqOrPair, progress, cx, groundY, targetW) {
    const p = clamp(progress);
    if (Array.isArray(seqOrPair) && seqOrPair.length > 0) {
      const idx = Math.min(seqOrPair.length - 1, Math.floor(p * seqOrPair.length));
      const frame = seqOrPair[idx];
      const h = (targetW * frame.height) / frame.width;
      rad(cx, groundY - 4, targetW * 0.50, targetW * 0.045, '3,5,8', 0.82);
      c.drawImage(frame, cx - targetW / 2, groundY - h, targetW, h);
      return [cx - targetW / 2, groundY - h, targetW, h];
    }
    const { fromImg, fromCrop, toImg, toCrop, toW } = seqOrPair;
    const easeP = E(p);
    const blurAmt = Math.sin(PI * easeP) * 10;
    const w2 = toW || targetW;
    if (easeP < 0.99) {
      fade(1 - easeP, () => drawBokehCar(fromImg, fromCrop, cx - easeP * 24, groundY, targetW, blurAmt));
    }
    if (easeP > 0.01) {
      fade(easeP, () => drawBokehCar(toImg, toCrop, cx + (1 - easeP) * 24, groundY, w2, blurAmt));
    }
    return [cx - w2 / 2, groundY - (w2 * toCrop[3]) / toCrop[2], w2, (w2 * toCrop[3]) / toCrop[2]];
  }

  /**
   * 局部零件物理拆离与归位（“先分开，再只换一段”，一个动词只配一个位移）
   */
  function detachComponent(carImg, cropRect, destRect, partPolySrc, offsetScreen, progress) {
    const [sx, sy, sw, sh] = cropRect;
    const [dx, dy, dw, dh] = destRect;
    const p = E(clamp(progress));
    if (p <= 0.001) return;

    const mapPt = ([px, py]) => [dx + ((px - sx) / sw) * dw, dy + ((py - sy) / sh) * dh];
    const polyScreen = partPolySrc.map(mapPt);

    // 1. 原位压暗成拆空内腔阴影
    save(() => {
      c.beginPath();
      polyScreen.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fillStyle = `rgba(8,10,14,${0.86 * p})`;
      c.fill();
    });

    // 2. 独立零件沿物理方向平滑抽出/落下
    save(() => {
      c.translate(offsetScreen[0] * p, offsetScreen[1] * p);
      c.beginPath();
      polyScreen.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.clip();
      c.drawImage(carImg, sx, sy, sw, sh, dx, dy, dw, dh);
    });
  }

  // =========================================================================
  // 四、跨媒介破框举证（网页失焦搜索破框化车 / 压暗评价叠景 / 粒子面积与停稳数字）
  // =========================================================================
  /**
   * 网页搜索破框化车（复刻原片 check0.jpg 00:06.9~00:12.2：
   * 背景车失焦 -> 搜索框输入 -> 放大纯净车型/参数卡 -> 网页边框消散、卡片里的车直接留在灰棚变成实车！）
   */
  function webSearchBreakout(bgCarImg, bgCrop, cardCarImg, cardCrop, cfg, progress) {
    const p = clamp(progress);
    const searchIn = E(p / 0.18);
    const cardOpen = E((p - 0.18) / 0.22);
    const cardZoom = E((p - 0.44) / 0.24);
    const frameDissolve = E((p - 0.72) / 0.24);

    // 1. 初期背景车逐渐真高斯景深失焦并退暗（零重影鬼影！）
    if (frameDissolve < 0.99) {
      const blurR = 18 * searchIn;
      fade((1 - cardZoom * 0.75) * (1 - frameDissolve), () => {
        drawBokehCar(bgCarImg, bgCrop, 540, 860, 900, blurR);
        fill(0, -Y0, W, HF, `rgba(10,12,16,${0.55 * searchIn})`);
      });
    }

    // 2. 搜索胶囊框浮现（0.0 -> 0.32）
    if (p < 0.38) {
      const sAlpha = searchIn * (1 - E((p - 0.26) / 0.10));
      fade(sAlpha, () => {
        const sy = L(760, 690, searchIn);
        c.beginPath();
        c.roundRect(170, sy - 42, 740, 84, 42);
        c.fillStyle = 'rgba(246,248,252,0.95)';
        c.fill();
        const qStr = cfg.query || 'MG 07 官网';
        const typedLen = Math.max(1, Math.round(qStr.length * clamp(p / 0.20)));
        tx(`🔍  ${qStr.slice(0, typedLen)}`, 220, sy, 34, '#181c24', 700, 'l', 580);
        dot(862, sy, 26, '#181c24');
        tx('→', 862, sy - 1, 28, '#ffffff', 700);
      });
    }

    // 3. 纯净官方车型/规格卡片放大 -> 页面白框消散 -> 车辆无缝留在灰棚原位！
    if (cardOpen > 0.005) {
      const cardW = L(820, 1080, cardZoom);
      const cardH = L(540, 820, cardZoom);
      const cx = 540;
      const cy = L(690, 740, cardZoom);
      const frameAlpha = cardOpen * (1 - frameDissolve);

      // 页面白底与浏览器顶栏（随 frameDissolve 消隐去框）
      if (frameAlpha > 0.005) {
        fade(frameAlpha, () => {
          save(() => {
            c.shadowColor = 'rgba(0,0,0,0.45)';
            c.shadowBlur = 44;
            c.beginPath();
            c.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, cardH, 18);
            c.fillStyle = '#f3f5f8';
            c.fill();
          });
          // 极简纯净顶栏（保留已核实域名出处，零第三方水印）
          save(() => {
            c.beginPath();
            c.roundRect(cx - cardW / 2, cy - cardH / 2, cardW, 54, [18, 18, 0, 0]);
            c.fillStyle = '#1b1f27';
            c.fill();
            dot(cx - cardW / 2 + 28, cy - cardH / 2 + 27, 6, '#5c6472');
            dot(cx - cardW / 2 + 48, cy - cardH / 2 + 27, 6, '#5c6472');
            tx(cfg.domain || 'saicmg.com · 官方配置参数', cx, cy - cardH / 2 + 27, 22, '#cfd6e2', 500);
          });
          // 卡片内车型标题与已核实发光结构上下文数字（只在讲发光结构时出现，随破框消隐）
          tx(cfg.cardTitle || 'MG 07', cx - cardW * 0.38, cy - cardH / 2 + 112, 38, '#161920', 700, 'l');
          if (cfg.specLine) {
            tx(cfg.specLine, cx - cardW * 0.38, cy - cardH / 2 + 162, 26, '#4b5565', 600, 'l');
          }
          if (cfg.priceLine) {
            tx(cfg.priceLine, cx - cardW * 0.38, cy + cardH / 2 - 48, 28, '#202630', 700, 'l');
          }
        });
      }

      // 卡片内的实车（唯一不随白框消散的主体！直接从卡片平滑过渡到灰棚地面！）
      const carW = L(560, cfg.finalCarW || 920, E((p - 0.36) / 0.56));
      const carGroundY = L(cy + 145, cfg.finalGroundY || 935, E((p - 0.42) / 0.52));
      fade(cardOpen, () => {
        drawCar(cardCarImg, cardCrop, 540, carGroundY, carW, frameDissolve);
      });
    }
  }

  /**
   * 压暗实车 + 真实评价/现场原话叠景 + 提及部位联动提亮
   * （复刻原片 check0.jpg 00:28~00:38 & sections.json 第 3 节改造建议，彻底消灭带水印媒体白框图）
   */
  function quoteStageOverlay(carDrawFn, partRelightFn, quoteCfg, enterP, partP = 0) {
    // 1. 下方实车压暗至 ~18% 保留灰棚剪影轮廓，当读到具体部位（如“大灯”）时仅对应部位柔和恢复亮度
    carDrawFn();
    fill(0, -Y0, W, HF, `rgba(7,9,13,${0.80 * clamp(enterP)})`);
    if (partRelightFn && partP > 0.005) {
      fade(clamp(partP), () => partRelightFn());
    }

    // 2. 上方无水印暗调毛玻璃引用卡（明确区分平台/车型出处与用户原话，不伪造本人录音）
    fade(enterP, () => {
      const topY = 230 + (1 - E(enterP)) * 36;
      save(() => {
        c.beginPath();
        c.roundRect(84, topY, 912, 268, 18);
        c.fillStyle = 'rgba(20,24,31,0.88)';
        c.fill();
        c.lineWidth = 1.5;
        c.strokeStyle = 'rgba(210,222,238,0.16)';
        c.stroke();
      });
      tx(`${quoteCfg.source || '车主口碑实录'}  ·  ${quoteCfg.authorMasked || '认证车主 ***'}`, 132, topY + 52, 25, COLORS.muted, 600, 'l');
      tx(`“${quoteCfg.quote || ''}”`, 132, topY + 138, 38, COLORS.ivory, 700, 'l', 816);
      if (quoteCfg.contextNote) {
        tx(quoteCfg.contextNote, 132, topY + 216, 24, COLORS.pale, 400, 'l', 816);
      }
    });
  }

  /**
   * 销量/数量级粒子团面积直觉可视化 + 提前停稳数字（复刻原片 check0.jpg 01:38 "430" 粒子团）
   */
  function lockedCounter(targetVal, rawProgress, lockRatio = 0.76) {
    // 确保口播报出最终值前数字已完全停稳！
    const p = E(clamp(rawProgress / Math.max(0.1, lockRatio)));
    return Math.round(targetVal * p).toLocaleString('en-US');
  }

  function particleAreaChart(carTopDrawFn, groups, progress) {
    // 上方缩小保留实车锚点
    if (carTopDrawFn) carTopDrawFn();

    // 下方按真实数量比例生成黄金角斐波那契有机粒子团（面积=数量直觉，上方大字=精确读数）
    const maxCount = Math.max(...groups.map((g) => g.count), 1);
    const goldenAngle = 2.39996323;

    groups.forEach((grp) => {
      const p = clamp((progress - (grp.delay || 0)) / 0.55);
      if (p <= 0.005) return;
      const dotsToDraw = Math.max(12, Math.round(420 * (grp.count / maxCount)));
      const maxRadius = 215 * Math.sqrt(grp.count / maxCount);
      const cx = grp.x ?? 540;
      const cy = grp.y ?? 880;

      fade(E(p), () => {
        if (grp.scopeLabel) {
          tx(grp.scopeLabel, cx, grp.numY - 72, 28, COLORS.pale, 600);
        }
        tx((grp.approx ? '≈ ' : '') + lockedCounter(grp.count, p, 0.74), cx, grp.numY, 86, grp.textCol || COLORS.wh, 700, 'n');
        for (let i = 0; i < dotsToDraw; i++) {
          const frac = (i + 0.5) / dotsToDraw;
          const r = maxRadius * Math.sqrt(frac) * out(clamp(p * 1.25 - frac * 0.25));
          const theta = i * goldenAngle;
          // 轻微确定性有机扰动
          const jx = ((i * 73) % 11 - 5) * 0.9;
          const jy = ((i * 37) % 11 - 5) * 0.9;
          dot(cx + Math.cos(theta) * r + jx, cy + Math.sin(theta) * r * 0.68 + jy, grp.dotR || 3.2, grp.col || COLORS.amber);
        }
        if (grp.sourceNote) {
          tx(grp.sourceNote, cx, cy + maxRadius * 0.78 + 46, 23, COLORS.muted, 400);
        }
      });
    });
  }

  // =========================================================================
  // 五、三步观察法原语：单锚点轮换出数 + 车身退黑独留双反光线收尾
  // =========================================================================
  /**
   * 单锚点轮换参数（复刻原片 tyre.jpg 057.6s~061.2s：同一轮心，旧数字先彻底退场，下一项才出现，眼睛绝不同时找三个单位）
   */
  function singleAnchorMetric(items, timeSec) {
    for (const it of items) {
      if (timeSec < it.start || timeSec > it.end) continue;
      const enter = E((timeSec - it.start) / 0.24);
      const leave = 1 - E((timeSec - (it.end - 0.24)) / 0.24);
      const alpha = enter * leave;
      fade(alpha, () => {
        if (it.drawGuide) it.drawGuide(alpha);
        tx(it.valueText, it.x, it.y + (1 - enter) * 14, it.size || 58, it.col || COLORS.wh, 700, 'nis');
      });
    }
  }

  /**
   * 车身退黑、独留真实反光轨迹线并列作结（复刻原片 check0.jpg 03:31 "而不是显得更大"）
   * 先让观众看无标注实车扫光，到收尾时刻压黑抽掉车体，只剩刚才眼睛追过的那两条高光弧线悬空对比。
   */
  function extractReflectionLines(carSceneFn, curves, extractP) {
    const p = clamp(extractP);
    if (p < 0.995) {
      carSceneFn();
      fill(0, -Y0, W, HF, `rgba(8,10,14,${E(p / 0.65) * 0.96})`);
    } else {
      fill(0, -Y0, W, HF, '#080a0e');
    }

    const lineAlpha = E((p - 0.18) / 0.45);
    if (lineAlpha > 0.005) {
      fade(lineAlpha, () => {
        c.globalCompositeOperation = 'screen';
        for (const cv of curves) {
          for (const [w, a] of [[18, 0.12], [8, 0.34], [3.2, 0.95]]) {
            stroke(cv.pts, `rgba(${cv.rgb || '238,244,255'},${a})`, w);
          }
          if (cv.caption && p > 0.55) {
            const mid = cv.pts[Math.floor(cv.pts.length / 2)];
            fade(E((p - 0.55) / 0.3), () => tx(cv.caption, mid[0], mid[1] + (cv.captionDy || 68), 30, COLORS.pale, 600));
          }
        }
      });
    }
  }

  // =========================================================================
  // 六、保留并升级既有精密几何工具（克隆补漆、无痕遮标、发光带、极简标尺、3Q 角落台标）
  // =========================================================================
  function twosides(centerX, fn) {
    save(fn);
    save(() => {
      c.translate(centerX * 2, 0);
      c.scale(-1, 1);
      fn();
    });
  }

  function clonePaintPatch(carImg, polyPts, srcRect, dstRect, alpha = 1, tintStops = null) {
    if (!carImg || alpha <= 0.001) return;
    fade(alpha, () => {
      save(() => {
        c.beginPath();
        polyPts.forEach((pt, i) => (i ? c.lineTo(pt[0], pt[1]) : c.moveTo(pt[0], pt[1])));
        c.closePath();
        c.clip();
        c.drawImage(carImg, srcRect[0], srcRect[1], srcRect[2], srcRect[3], dstRect[0], dstRect[1], dstRect[2], dstRect[3]);
        if (tintStops) {
          fill(dstRect[0], dstRect[1], dstRect[2], dstRect[3], grad(dstRect[0], dstRect[1], dstRect[0], dstRect[1] + dstRect[3], tintStops));
        }
      });
    });
  }

  function hideBadge(carImg, bx, by, rx = 46, ry = 26, alpha = 1) {
    if (!carImg || alpha <= 0.001) return;
    fade(alpha, () => {
      save(() => {
        c.beginPath();
        c.ellipse(bx, by, rx, ry, 0, 0, 2 * PI);
        c.clip();
        c.drawImage(carImg, bx - rx - 56, by - ry, rx * 2, ry * 2, bx - rx, by - ry, rx * 2, ry * 2);
        c.globalAlpha *= 0.5;
        c.drawImage(carImg, bx - rx + 56, by - ry, rx * 2, ry * 2, bx - rx, by - ry, rx * 2, ry * 2);
      });
    });
  }

  function band(pts, prop, width = 7, kind = 'white', opacity = 1) {
    if (opacity < 0.001 || prop <= 0.001 || pts.length < 2) return;
    const red = kind === 'red';
    const power = clamp(prop);
    const lengths = [];
    let tot = 0;
    for (let i = 1; i < pts.length; i++) {
      const v = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      lengths.push(v);
      tot += v;
    }
    let rem = power * tot;
    const drawn = [pts[0]];
    for (let i = 0; i < lengths.length; i++) {
      const z = clamp(rem / Math.max(1e-5, lengths[i]));
      drawn.push([L(pts[i][0], pts[i + 1][0], z), L(pts[i][1], pts[i + 1][1], z)]);
      rem -= lengths[i];
      if (rem <= 0) break;
    }
    fade(opacity, () => {
      c.globalCompositeOperation = 'screen';
      stroke(drawn, red ? 'rgba(255,58,72,0.34)' : 'rgba(205,240,255,0.30)', width * 2.4, 16);
      stroke(drawn, red ? '#ff4d5e' : '#eefaff', width, 6);
      stroke(drawn, '#ffffff', width * 0.42);
    });
  }

  function ruler(x, y, a, b, pr = 1, col = COLORS.ice, sz = 14) {
    if (pr < 0.001) return;
    const len = Math.hypot(a - x, b - y);
    const ang = Math.atan2(b - y, a - x);
    tr(x, y, 1, ang, () => {
      const z = len * pr;
      stroke([[0, 0], [z, 0]], col, 3.2, 5);
      for (const q of [0, z]) stroke([[q, -sz], [q, sz]], col, 3.2);
    });
  }

  function pulseNum(str, x, y, size, col, raw) {
    if (raw <= 0) return;
    const q = out(raw);
    tr(x, y + (1 - q) * 26, 0.82 + 0.18 * q + 0.03 * Math.sin(PI * clamp(raw)), 0, () => {
      fade(raw * 3, () => tx(str, 0, 0, size, col, 700, 'nig'));
    });
  }

  /**
   * 极简角落 3Q 手势台标（默认去除一切常驻眉标与装饰线，保持原片灰棚纯净呼吸感）
   */
  function drawMinimal3Q(badgePos = 'top_right', alpha = 0.88) {
    if (alpha <= 0.01) return;
    const scrY = 146 - Y0;
    const margin = 64;
    const size = 40;
    fade(alpha, () => {
      const logo = A.logo3q;
      const bw = size + 10 + 50;
      const bx = badgePos === 'top_left' ? margin : W - margin - bw;
      if (logo) c.drawImage(logo, bx, scrY - size / 2, size, size);
      tx('3Q', bx + size + 9, scrY + 1, 34, COLORS.ivory, 700, 'nl');
    });
  }

  // 兼容旧签名：默认仅绘制干净的角落 3Q 标，不再强加眉标文字
  function draw3QTopbar(_model = '', _chapter = '', badgePos = 'top_right', alpha = 0.88) {
    drawMinimal3Q(badgePos, alpha);
  }

  function drawSubtitle(text, screenY = 1485) {
    if (!text) return;
    tx(text, W / 2, screenY - Y0, 44, COLORS.ivory, 700, 's', 940);
  }

  function drawAiTag(text = '画面为AI示意', screenY = 1565) {
    tx(text, W - 64, screenY - Y0, 22, 'rgba(240,244,250,0.52)', 600, 'r', 480);
  }

  function stackCars(items, centerX = W / 2, topY = 380, bottomY = 1080, refPpm = 0.175) {
    const n = items.length;
    if (!n) return;
    const step = n > 1 ? (bottomY - topY) / (n - 1) : 0;
    items.forEach((it, idx) => {
      const yy = n === 1 ? (topY + bottomY) / 2 : topY + idx * step;
      if (it.viewId) {
        drawAnchoredCar(it.viewId, it.img, centerX, yy, refPpm, { sh: it.sh ?? 1, lock: it.lock });
      } else {
        drawCar(it.img, it.crop, centerX, yy, it.w || 860, it.sh ?? 1);
      }
    });
  }

  function gridCars(items, cols = 2, area = { x: 64, y: 240, w: 952, h: 1020 }) {
    const n = items.length;
    if (!n) return;
    const rows = Math.ceil(n / cols);
    const cw = area.w / cols;
    const ch = area.h / rows;
    items.forEach((it, i) => {
      const cx = area.x + (i % cols + 0.5) * cw;
      const cy = area.y + (Math.floor(i / cols) + 0.62) * ch;
      const w = Math.min(cw * 0.88, it.w || cw * 0.85);
      drawCar(it.img, it.crop, cx, cy, w, it.sh ?? 0.85);
    });
  }

  return {
    W, H, HF, Y0, COLORS, clamp, E, soft, out, L,
    layer, save, fade, tr, fill, grad, rad, stroke, shape, dot, tx,
    greyCoveBg, bg, drawCar, drawBokehCar, drawAnchoredCar, stackCars, gridCars,
    ribbon, sweepPaintLight, lampChoreography, zoneRelight,
    clayToPaintReveal, silhouetteOverlap, turnSequence, detachComponent,
    webSearchBreakout, quoteStageOverlay, lockedCounter, particleAreaChart,
    singleAnchorMetric, extractReflectionLines,
    twosides, clonePaintPatch, hideBadge, band, ruler, pulseNum,
    drawMinimal3Q, draw3QTopbar, drawSubtitle, drawAiTag,
  };
}

module.exports = { W, H, HF, Y0, COLORS, clamp, E, soft, out, L, createStudio };
