/**
 * three_render.mjs — 3Q 汽车解说通用 Three.js WebGL 离线高帧率渲染器（零外部依赖，基于 Node 24 + 本地 Chrome CDP）
 *
 * 用法：
 *   node three_render.mjs <html_path> <out_dir> <total_frames> [fps=24] [width=1080] [height=1920] [only_frames=0,12,24]
 *
 * 约定：
 *   HTML 页面需在 window 上挂载 async 或同步函数：
 *     window.__renderFrame(frameIdx, sec)  // 渲染指定帧到 WebGL Canvas
 *   以及可选：
 *     window.__ready === true              // 页面初始化完成标记
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const args = process.argv.slice(2);
if (args.length < 3) {
  console.error("Usage: node three_render.mjs <html_path> <out_dir> <total_frames> [fps=24] [w=1080] [h=1920] [only_frames_csv]");
  process.exit(1);
}

const htmlPath = path.resolve(args[0]);
const outDir = path.resolve(args[1]);
const totalFrames = parseInt(args[2], 10);
const fps = parseFloat(args[3] || "24");
const width = parseInt(args[4] || "1080", 10);
const height = parseInt(args[5] || "1920", 10);
const onlyFrames = args[6]
  ? (() => {
      const m = /^(\d+)-(\d+)$/.exec(args[6].trim());
      if (m) {
        const a = parseInt(m[1], 10), b = parseInt(m[2], 10);
        return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
      }
      return args[6].split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !Number.isNaN(n));
    })()
  : null;
const transparentPng = args.includes("--alpha");
const qIdx = args.indexOf("--query");
const queryStr = qIdx >= 0 && args[qIdx + 1] ? `?${args[qIdx + 1]}` : "";

fs.mkdirSync(outDir, { recursive: true });

function findChrome() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("未找到本地 Chrome 或 Edge 浏览器");
}

const chromeExe = findChrome();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "3q-three-"));
const pIdx = args.indexOf("--port");
const port = pIdx >= 0 && args[pIdx + 1] ? parseInt(args[pIdx + 1], 10) : (9222 + Math.floor(Math.random() * 600));

const chrome = spawn(
  chromeExe,
  [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    "--force-device-scale-factor=1",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--no-first-run",
    "--no-default-browser-check",
    "--allow-file-access-from-files",
    "--disable-web-security",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] }
);

let cdpId = 1;
const pending = new Map();

async function waitForWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("连接 Chrome CDP 超时");
}

function send(ws, method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = cdpId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function main() {
  try {
    const wsUrl = await waitForWsUrl();
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });

    await send(ws, "Page.enable");
    await send(ws, "Runtime.enable");
    await send(ws, "Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const fileUrl = "file:///" + htmlPath.replace(/\\/g, "/") + queryStr;
    await send(ws, "Page.navigate", { url: fileUrl });

    // 等待模型和渲染入口就绪，超时停止，避免输出一整段透明帧。
    let ready = false;
    for (let i = 0; i < 100; i++) {
      const r = await send(ws, "Runtime.evaluate", {
        expression: "Boolean(window.__ready && typeof window.__renderFrame === 'function')",
        returnByValue: true,
      });
      if (r.result && r.result.value === true) {
        ready = true;
        break;
      }
      await new Promise((r2) => setTimeout(r2, 100));
    }
    if (!ready) throw new Error("页面未完成 3D 初始化，请检查 Three.js 本地依赖及页面异常。");

    if (transparentPng) {
      await send(ws, "Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    }
    const frameList = onlyFrames || Array.from({ length: totalFrames }, (_, i) => i);
    const t0 = Date.now();
    for (let idx = 0; idx < frameList.length; idx++) {
      const f = frameList[idx];
      const sec = f / fps;
      const frameResult = await send(ws, "Runtime.evaluate", {
        expression: `Promise.resolve(window.__renderFrame(${f}, ${sec.toFixed(6)})).then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (frameResult.exceptionDetails || frameResult.result?.value !== true) {
        throw new Error(`第 ${f} 帧渲染失败。 ${frameResult.exceptionDetails?.exception?.description ?? frameResult.exceptionDetails?.text ?? ""}`);
      }
      const shot = await send(ws, "Page.captureScreenshot", transparentPng
        ? { format: "png", omitBackground: true }
        : { format: "jpeg", quality: 92 }
      );
      const ext = transparentPng ? "png" : "jpg";
      const outPath = path.join(outDir, `f_${String(f).padStart(5, "0")}.${ext}`);
      fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
      if (idx % 24 === 0 || idx === frameList.length - 1) {
        const dt = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`three_render ${idx + 1}/${frameList.length} (frame ${f}) [${dt}s]`);
      }
    }
    ws.close();
  } finally {
    chrome.kill("SIGKILL");
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  chrome.kill("SIGKILL");
  process.exit(1);
});
