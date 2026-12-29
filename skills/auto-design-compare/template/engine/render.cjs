/**
 * auto-design-compare V2 · 60fps @napi-rs/canvas BT.709 灰棚控光渲染器
 * 支持自动加载：
 *   - public/assets/logo_3q.png
 *   - src/assets.json（静态 PNG/JPG，以及 "seq:目录路径" 连续转体序列帧）
 *   - public/assets/layers/*.png（由 layer_prep.py 产出的 _dark / _clay / _mask / _lamp / _sil_* 分层资产）
 *   - src/anchors.json（由 anchor_align.py 产出的多车轮心/中轴几何对齐参数）
 *
 * 模式：
 *   node engine/render.cjs proof "1.5,5.0,15.0" study
 *   node engine/render.cjs frame 12.5
 *   node engine/render.cjs cover
 *   node engine/render.cjs part 0 360 parts/s00000.mp4 <ffmpeg_exe>
 */
'use strict';

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { once } = require('node:events');

const ROOT = path.join(__dirname, '..');
const { draw } = require(path.join(ROOT, 'src', 'paint.cjs'));
const T = require(path.join(ROOT, 'src', 'data.json'));

async function loadSequenceDir(dirFull) {
  if (!fs.existsSync(dirFull)) return [];
  const files = fs.readdirSync(dirFull)
    .filter((f) => /\.(png|jpg|jpeg|webp)$/i.test(f))
    .sort();
  const frames = [];
  for (const f of files) {
    frames.push(await loadImage(path.join(dirFull, f)));
  }
  return frames;
}

async function loadAllAssets() {
  const A = { createCanvas, anchors: { views: {} } };

  const logoPath = path.join(ROOT, 'public', 'assets', 'logo_3q.png');
  if (fs.existsSync(logoPath)) {
    A.logo3q = await loadImage(logoPath);
  }

  const anchorsPath = path.join(ROOT, 'src', 'anchors.json');
  if (fs.existsSync(anchorsPath)) {
    A.anchors = JSON.parse(fs.readFileSync(anchorsPath, 'utf8'));
  }

  const manifestPath = path.join(ROOT, 'src', 'assets.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const [k, rel] of Object.entries(manifest)) {
      if (typeof rel === 'string' && rel.startsWith('seq:')) {
        const seqDir = path.join(ROOT, 'public', rel.slice(4));
        A[k] = await loadSequenceDir(seqDir);
      } else {
        const full = path.join(ROOT, 'public', rel);
        if (fs.existsSync(full)) A[k] = await loadImage(full);
      }
    }
  }

  // 自动挂载 public/assets/layers 下的所有受控分层 PNG（键名为去除扩展名的文件名，如 mhead_dark, mhead_mask）
  const layersDir = path.join(ROOT, 'public', 'assets', 'layers');
  if (fs.existsSync(layersDir)) {
    for (const f of fs.readdirSync(layersDir)) {
      if (!/\.png$/i.test(f)) continue;
      const key = path.basename(f, path.extname(f));
      if (!A[key]) {
        A[key] = await loadImage(path.join(layersDir, f));
      }
    }
  }

  return A;
}

async function run() {
  const A = await loadAllAssets();
  const [mode, a, b, outPath, ff] = process.argv.slice(2);
  const cv = createCanvas(1080, 1920);
  const c = cv.getContext('2d');

  const renderAt = (t, coverMode = false) => {
    c.save();
    c.clearRect(0, 0, cv.width, cv.height);
    draw(c, A, T, t, coverMode);
    c.restore();
  };

  if (mode === 'proof') {
    const tt = (a || '1.0,4.0,8.0,12.0,16.0').split(',').map(Number);
    const cols = Math.min(5, Math.max(1, tt.length));
    const rows = Math.ceil(tt.length / cols);
    const cellW = 270;
    const cellH = 480;
    const padBottom = 32;
    const grid = createCanvas(cols * cellW, rows * (cellH + padBottom));
    const ctx = grid.getContext('2d');
    ctx.fillStyle = '#0a0c10';
    ctx.fillRect(0, 0, grid.width, grid.height);
    for (const [n, sec] of tt.entries()) {
      renderAt(sec, false);
      const col = n % cols;
      const row = Math.floor(n / cols);
      const x = col * cellW;
      const y = row * (cellH + padBottom);
      ctx.drawImage(cv, x, y, cellW, cellH);
      ctx.font = 'bold 18px Arial';
      ctx.fillStyle = '#d8dee8';
      ctx.fillText(`${sec.toFixed(2)}s`, x + 8, y + cellH + 22);
    }
    fs.mkdirSync(path.join(ROOT, 'qa'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'qa', `${b || 'study'}.jpg`), grid.toBuffer('image/jpeg', 93));
  } else if (mode === 'frame') {
    fs.mkdirSync(path.join(ROOT, 'qa'), { recursive: true });
    renderAt(Number(a || 0), false);
    fs.writeFileSync(path.join(ROOT, 'qa', `frame_${a || 0}.jpg`), cv.toBuffer('image/jpeg', 94));
  } else if (mode === 'cover') {
    fs.mkdirSync(path.join(ROOT, 'out'), { recursive: true });
    const c34 = createCanvas(1200, 1600);
    draw(c34.getContext('2d'), A, T, 0, '3:4');
    fs.writeFileSync(path.join(ROOT, 'out', 'cover_3x4.jpg'), c34.toBuffer('image/jpeg', 95));

    const c43 = createCanvas(1600, 1200);
    draw(c43.getContext('2d'), A, T, 0, '4:3');
    fs.writeFileSync(path.join(ROOT, 'out', 'cover_4x3.jpg'), c43.toBuffer('image/jpeg', 95));
  } else {
    const proc = cp.spawn(ff, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'rawvideo', '-vcodec', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1080x1920', '-r', '60', '-i', 'pipe:0',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-color_primaries', 'bt709', '-colorspace', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-crf', '16', '-threads', '3', '-preset', 'veryfast',
      outPath,
    ], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });

    const done = once(proc, 'exit');
    for (let i = Number(a); i < Number(b); i++) {
      renderAt(i / 60, false);
      const buf = Buffer.from(cv.data());
      if (!proc.stdin.write(buf)) await once(proc.stdin, 'drain');
    }
    proc.stdin.end();
    const [code] = await done;
    if (code) throw new Error(`FFmpeg exited with code ${code}`);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
