// 本地 Google Chrome 持久化直连 · 抖音创作者中心自动化脚本
// 每个账号使用独立的 Chrome 配置目录。
// 退出码约定：0 = 成功并核验通过；1 = 执行失败未提交；2 = 已点击发布但作品管理暂未核验到（需人工核对，防重复提交）
// 用法：
//   node douyin_chrome.mjs login <accountKey> <profileDir> <chromeExe>
//   node douyin_chrome.mjs publish <jobJsonPath>

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {collectDouyin} from './douyin_collect.mjs';
import {applyCovers, finishCaption, getPublishPage, readCovers, waitForVideoUpload} from './douyin_covers.mjs';
import {checkVideo} from '../媒体工作台/check-video.mjs';
import {prepareLocationPrivacy,verifyLocationPrivacy} from './douyin_privacy.mjs';
import {assertCreatorReady, verifyCreatorName, checkAccount, checkDuplicate, fillCopy, appendTopics, verifyCopy, hasAiDeclaration, verifyForm, submitButton, videoInput, setLocalVideoFile, MANAGE_URL, UPLOAD_URL} from './douyin_publish.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowStr = () => new Date().toTimeString().slice(0, 8);
const log = (msg, level = 'INFO') => console.log(`[${nowStr()}] [${level}] ${msg}`);
const race = (p, ms, label) => Promise.race([
  p,
  new Promise((_, rej) => setTimeout(() => rej(new Error(`操作超时(${Math.round(ms / 1000)}s): ${label}`)), ms)),
]);

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('close', () => {
      const error = {message:'抖音窗口连接已断开'};
      for (const finish of pending.values()) finish({error});
      pending.clear();
      reject(new Error(error.message));
    });
    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) {
          const fn = pending.get(msg.id);
          pending.delete(msg.id);
          fn(msg);
        }
      } catch {}
    });
    ws.addEventListener('open', () => {
      const send = (method, params = {}, timeoutMs = 20000) => race(
        new Promise((res, rej) => {
          if (ws.readyState!==WebSocket.OPEN) return rej(new Error('抖音窗口连接已断开'));
          const id = ++seq;
          pending.set(id, (m) => (m.error ? rej(new Error(m.error.message || JSON.stringify(m.error))) : res(m.result)));
          ws.send(JSON.stringify({ id, method, params }));
        }),
        timeoutMs,
        method,
      );
      const evalJs = async (expression, timeoutMs = 20000) => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
        if (r?.exceptionDetails) {
          throw new Error(r.exceptionDetails.text || r.exceptionDetails.exception?.description || 'JS执行异常');
        }
        return r?.result?.value;
      };
      resolve({ ws, send, evalJs, close: () => { try { ws.close(); } catch {} } });
    });
    ws.addEventListener('error', (err) => reject(err));
  });
}

async function tryAttachExisting(profileDir, uploadOnly = false) {
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  if (!fs.existsSync(portFile)) return null;
  try {
    const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
    const port = Number(firstLine);
    if (!(port > 0 && port < 65536)) return null;
    const list = await race((await fetch(`http://127.0.0.1:${port}/json/list`)).json(), 2500, 'attach');
    const editors = list.filter(t => t.type === 'page' && t.url?.split(/[?#]/)[0] === UPLOAD_URL);
    const pageTarget = uploadOnly ? (editors.length === 1 && editors[0]) :
      list.find(t=>t.type==='page' && t.url?.split(/[?#]/)[0]===MANAGE_URL) ||
      list.find(t=>t.type==='page' && t.url?.startsWith('https://creator.douyin.com/')) || list.find(t=>t.type==='page');
    if (!pageTarget?.webSocketDebuggerUrl) return null;
    const cdp = await createCdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable').catch(() => {});
    await cdp.send('Runtime.enable').catch(() => {});
    await cdp.send('DOM.enable').catch(() => {});
    log(`复用已打开的本地 Google Chrome 窗口（端口 ${port}）`);
    return { proc: null, port, cdp, reused: true };
  } catch {
    return null;
  }
}

async function launchChrome(chromeExe, profileDir, startUrl, loginOnly = false) {
  fs.mkdirSync(profileDir, { recursive: true });
  const existing = await tryAttachExisting(profileDir);
  try {
    prepareLocationPrivacy(profileDir,{readOnly:Boolean(existing)});
  } catch (err) {
    existing?.cdp.close();
    throw new Error('抖音网页定位保护未就绪：'+err.message);
  }
  if (existing) {
    const curUrl = await existing.cdp.evalJs('location.href').catch(() => '');
    if (loginOnly ? !String(curUrl).startsWith('https://creator.douyin.com/') :
        String(curUrl).split(/[?#]/)[0] !== MANAGE_URL) {
      // 不覆盖上一次保留的编辑页，也不能把编辑器中的文案算作查重命中。
      const {targetId} = await existing.cdp.send('Target.createTarget', {url:'about:blank'});
      existing.cdp.close();
      let target;
      for (let attempt=0;attempt<12;attempt++) {
        const list = await (await fetch(`http://127.0.0.1:${existing.port}/json/list`)).json();
        target = list.find(tab => tab.id === targetId);
        if (target?.webSocketDebuggerUrl) break;
        await sleep(200);
      }
      if (!target?.webSocketDebuggerUrl) throw new Error('未能打开抖音作品管理页面');
      existing.cdp = await createCdpClient(target.webSocketDebuggerUrl);
      await existing.cdp.send('Page.enable').catch(() => {});
      await existing.cdp.send('Runtime.enable').catch(() => {});
      await existing.cdp.send('DOM.enable').catch(() => {});
      await existing.cdp.send('Page.navigate',{url:startUrl});
    } else if (loginOnly) {
      await existing.cdp.send('Page.bringToFront');
    }
    return existing;
  }

  const portFile = path.join(profileDir, 'DevToolsActivePort');
  try { fs.unlinkSync(portFile); } catch {}

  const args = [
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--profile-directory=Default',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-proxy-server',
    '--disable-sync',
    '--remote-allow-origins=http://127.0.0.1',
    '--window-size=1280,920',
    startUrl,
  ];
  log(`启动本地 Google Chrome（Profile: ${path.basename(profileDir)}）`);
  const proc = spawn(chromeExe, args, { stdio: 'ignore', detached: true });
  proc.unref();

  let port = 0;
  for (let i = 0; i < 40; i++) {
    await sleep(300);
    if (fs.existsSync(portFile)) {
      const firstLine = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
      const n = Number(firstLine);
      if (n > 0 && n < 65536) { port = n; break; }
    }
  }
  if (!port) {
    try { proc.kill(); } catch {}
    throw new Error('未能获取到 Chrome 调试端口，请确认该账号的独立 Chrome 窗口未在后台异常占用');
  }

  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      pageTarget = list.find((t) => t.type === 'page' && /douyin\.com/.test(t.url || '')) || list.find((t) => t.type === 'page');
      if (pageTarget?.webSocketDebuggerUrl) break;
    } catch {}
    await sleep(400);
  }
  if (!pageTarget) {
    try { proc.kill(); } catch {}
    throw new Error('Chrome 调试页面未就绪');
  }
  const cdp = await createCdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.send('Page.enable').catch(() => {});
  await cdp.send('Runtime.enable').catch(() => {});
  await cdp.send('DOM.enable').catch(() => {});
  return { proc, port, cdp, reused: false };
}

async function readDouyinAccount(cdp) {
  return await cdp.evalJs(`(() => {
    const url = location.href;
    const pathname = location.pathname || '/';
    const text = (document.body?.innerText || '').trim();
    const onCreatorMicro = pathname.startsWith('/creator-micro/') && !pathname.includes('login');
    const hasLoginUI = /扫码登录|验证码登录|密码登录|抖音扫码|手机号登录|登录抖音创作者中心|立即登录|我是创作者/.test(text)
      || Boolean(document.querySelector('input[placeholder*="手机号"], input[placeholder*="验证码"], [class*="qrcode"] canvas, [class*="qrcode"] img'));
    const hasSearchBox = Boolean(document.querySelector('input[placeholder*="搜索作品"]'));
    const hasSideMenu = /数据中心/.test(text) && /内容管理/.test(text) && /创作服务/.test(text);
    const isLoggedIn = onCreatorMicro && !hasLoginUI && (hasSearchBox || hasSideMenu);
    let nickname = '';
    const candidates = [
      '.header-right-name', '.avatar-name', '.user-name',
      'header [class*="user-name-"]','header [class*="avatar-name-"]','[class*="header-right-"] [class*="nickname"]',
      '.semi-navigation-footer [class*="name"]', '.creator-header [class*="name"]',
      'header [class*="nickname"]', '[class*="userInfo"] [class*="name"]',
      '[class*="user-info"] [class*="name"]','[class*="account-info"] [class*="name"]'
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      const val = el?.textContent?.trim() || '';
      if (val.length >= 2 && val.length <= 32 && !/登录|注册|首页|管理/.test(val)) {
        nickname = val;
        break;
      }
    }
    return { url, pathname, isLogin: !isLoggedIn, hasCreator: isLoggedIn, hasLoginUI, onCreatorMicro, nickname, sample: text.slice(0, 260) };
  })()`);
}

function saveAccountMeta(metaFile, accountKey, info) {
  let all = {};
  try { if (fs.existsSync(metaFile)) all = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch {}
  all[accountKey] = {
    ...(all[accountKey] || {}),
    ...info,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(metaFile), { recursive: true });
  fs.writeFileSync(metaFile, JSON.stringify(all, null, 2), 'utf8');
}

async function cmdLogin(accountKey, profileDir, chromeExe) {
  const metaFile = path.join(path.dirname(profileDir), 'accounts.json');
  const { cdp, reused } = await launchChrome(chromeExe, profileDir, MANAGE_URL, true);
  log(`已打开抖音创作者中心，请在弹出的 Chrome 窗口中扫码登录账号 [${accountKey}]（最长等待 180 秒；登录成功后会保留该窗口并自动复用会话）`);
  try {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      await sleep(2000);
      const st = await readDouyinAccount(cdp).catch(() => null);
      if (st?.hasCreator && !st.isLogin) {
        await verifyLocationPrivacy(cdp);
        if (st.url.split(/[?#]/)[0] !== UPLOAD_URL) {
          if (reused) await cdp.send('Target.createTarget', {url:UPLOAD_URL});
          else await cdp.send('Page.navigate', {url:UPLOAD_URL});
        }
        log(`✓ 检测到抖音创作者后台已登录！昵称：${st.nickname || '(后台已进入)'}（已保留当前 Chrome 窗口，后续预检/发布将直接复用）`);
        saveAccountMeta(metaFile, accountKey, { loggedIn: true, nickname: st.nickname || '' });
        return;
      }
    }
    throw new Error('等待扫码登录超时（180 秒），请重新点击登录并在弹出窗口扫码');
  } finally {
    cdp.close();
  }
}

async function clickByText(cdp, texts, exact = true) {
  return await cdp.evalJs(`(() => {
    const targets = ${JSON.stringify(texts)};
    const exact = ${JSON.stringify(exact)};
    const els = [...document.querySelectorAll('button, [role="button"], [role="radio"], [role="option"], [role="menuitem"], label, span, div, li')];
    const hits = [];
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const t = (el.innerText || el.textContent || '').trim();
      if (!t || t.length > 80) continue;
      const matched = exact ? targets.includes(t) : targets.some(x => t.includes(x));
      if (matched) {
        hits.push({ el, t, area: rect.width * rect.height });
      }
    }
    if (!hits.length) return null;
    // Pick the smallest (innermost) visible element to avoid clicking wrapper containers
    hits.sort((a, b) => a.area - b.area);
    const picked = hits[0];
    picked.el.scrollIntoView({ block: 'center' });
    picked.el.click();
    return picked.t;
  })()`);
}

async function selectAiDeclaration(cdp,page) {
  if (await hasAiDeclaration(page)) return {ok:true,picked:'内容由AI生成'};
  // Scroll down so declaration controls render inside viewport
  await cdp.evalJs(`window.scrollTo(0, document.body.scrollHeight * 0.65);`).catch(() => {});
  await sleep(500);

  const triggers = ['请选择自主声明', '添加声明', '内容声明', '自主声明'];
  const opened = await clickByText(cdp, triggers, false);
  if (!opened) {
    // Fallback: locate label/row mentioning 自主声明 and click its sibling trigger
    await cdp.evalJs(`(() => {
      const nodes = [...document.querySelectorAll('div, span, label')];
      const lbl = nodes.find(el => {
        const t = (el.innerText || '').trim();
        return t === '自主声明' || t === '内容声明';
      });
      if (lbl && lbl.parentElement) {
        const target = lbl.parentElement.querySelector('button, [role="combobox"], [class*="select"], input');
        if (target) { target.scrollIntoView({ block: 'center' }); target.click(); return true; }
      }
      return false;
    })()`).catch(() => {});
  }
  await sleep(900);

  const picked = await clickByText(cdp, ['内容由AI生成', '内容由 AI 生成', '包含AI生成内容'], false);
  if (!picked) {
    return { ok: false, reason: '未在弹窗/下拉列表中找到「内容由AI生成」选项' };
  }
  await sleep(450);
  await clickByText(cdp, ['确定', '确认', '完成'], true);
  await sleep(600);

  const confirmed = await hasAiDeclaration(page);
  return { ok: Boolean(confirmed), picked, reason: confirmed ? '' : '点击后页面未显示已选中「内容由AI生成」' };
}

async function cmdPublish(jobPath) {
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const state={attempted:false,verifyVideo:null};
  for (let recovery=0;;recovery++) {
    try {
      if (!state.attempted && job.submissionGuard && fs.existsSync(job.submissionGuard)) {
        throw new Error('已有提交记录待核验，已拦截重复发布');
      }
      return await publishAttempt(job,state);
    } catch (err) {
      if (lostChrome(err) && recovery===0) {
        log(state.attempted ? '抖音窗口断开，正在恢复窗口，仅核验回执，不再提交' :
          '抖音窗口断开，正在恢复窗口并重新核对账号和同名作品', 'WARN');
        await sleep(2500);
        continue;
      }
      if (!state.attempted) throw err;
      log('已尝试提交，未确认结果，请核对平台记录：'+err.message.split('\n')[0],'WARN');
      log('RESULT_JSON: '+JSON.stringify({submitted:true,needsVerification:true,verifiedCount:0}));
      return 2;
    }
  }
}

function lostChrome(err) {
  if (/安全验证|登录状态失效|账号不匹配|待核验|同名作品/.test(err.message)) return false;
  return err.chromeLost || /抖音窗口连接已断开|抖音窗口已关闭|Target page, context or browser has been closed|Target closed|Page crashed|Browser has been closed|connectOverCDP:.*ECONNREFUSED/i.test(err.message);
}

async function publishAttempt(job,state) {
  const {
    accountKey, expectedLabel, profileDir, chromeExe,
    videoPath, title, desc, tags, schedule,
    aiDeclaration, strictAiDeclaration = true, dryRun,
  } = job;
  const metaFile = path.join(path.dirname(profileDir), 'accounts.json');

  if (!title || !String(title).trim()) {
    throw new Error('作品标题为空，请检查发布文案格式');
  }
  const titleLen = Array.from(String(title).trim()).length;
  if (titleLen >= 30) {
    throw new Error(`作品标题必须小于 30 字（含字符标点，当前 ${titleLen} 字），请精简后再发布`);
  }
  if (!desc || !String(desc).trim()) {
    throw new Error('作品简介正文为空，请检查发布文案格式');
  }

  log(`========== 抖音本地 Chrome 自动发布（${dryRun ? '预检模式' : '正式发布'}） ==========`);
  log(`目标账号：${expectedLabel}（Profile: ${accountKey}）`);
  log(`作品标题：${title}`);
  const covers = state.attempted ? [] : readCovers(job);
  if (covers.length === 1) log('未提供 4:3 横封面，只上传 3:4 竖封面');
  for (const {title, file} of covers) log(`${title} 已校验 · ${file.name}`);
  log(`话题(${tags.length}个)：${tags.join(' ')}`);
  log(`发布时间：${schedule ? '定时 ' + schedule : '立即发布'} | AI声明：${aiDeclaration ? (strictAiDeclaration ? '强制开启' : '尝试开启') : '关闭'}`);

  if (schedule && !state.attempted) {
    const dt = new Date(schedule.replace(' ', 'T') + '+08:00');
    const diffMin = (dt.getTime() - Date.now()) / 60000;
    if (!Number.isFinite(diffMin) || diffMin < 120 || diffMin > 14 * 24 * 60) {
      throw new Error(`抖音定时发布要求至少提前 2 小时且在 14 天内，当前设置「${schedule}」不符合要求`);
    }
  }

  let verifyVideo;
  try {
    if (!state.attempted) {
      state.verifyVideo ??= checkVideo(videoPath, '', log);
      verifyVideo=state.verifyVideo;
      verifyVideo();
    }
  } catch (error) {
    throw new Error('视频检查失败，未上传 · ' + error.message);
  }
  const { cdp, port } = await launchChrome(chromeExe, profileDir, MANAGE_URL);
  let page;
  try {
    page = await getPublishPage(port, cdp);
    // 1. 等待页面加载并检查登录态（只核对一次，绝不循环刷登录）
    let st = null;
    for (let i = 0; i < 12; i++) {
      await sleep(1000);
      st = await readDouyinAccount(cdp);
      await assertCreatorReady(page);
      if (st.hasCreator) break;
      if (i >= 5 && (st.hasLoginUI || !st.onCreatorMicro)) break;
    }
    if (!st?.hasCreator || st.isLogin) {
      saveAccountMeta(metaFile, accountKey, { loggedIn: false, nickname: '' });
      throw new Error(`抖音账号 [${expectedLabel}] 尚未登录或会话已失效（当前页：${st?.pathname || '未知'}），请先点击控制台的「打开该号登录页」完成一次扫码登录`);
    }
    await verifyLocationPrivacy(cdp);
    log('已确认抖音网页定位权限为拒绝');
    const nickname=await verifyCreatorName(page,st.nickname,expectedLabel);
    log('✓ 已进入抖音创作者中心（检测到账号：'+nickname+'）');
    saveAccountMeta(metaFile, accountKey, { loggedIn: true, nickname });
    // 一旦到了点击边界，恢复后的唯一操作是只读核验。
    if (state.attempted) return await verifyPublished(page,cdp,job);

    // 2. 作品管理查重
    log('正在核对抖音作品管理页和同名作品…');
    const dup = await checkDuplicate(page,title);
    const identity = await readDouyinAccount(cdp);
    if (identity.isLogin) throw new Error('抖音登录状态失效，请重新登录');
    checkAccount(identity.nickname,expectedLabel);
    log(`作品管理查重（关键词「${dup.searched}」）：已比对 ${dup.scanned} 条，命中 ${dup.count} 条`);
    if (dup.count > 0) {
      throw new Error(`作品管理已存在同名作品（${dup.sample[0]}），已停止防重复提交`);
    }

    if (dryRun) {
      log('✓ 预检全部通过：账号在线、无重复作品、素材与定时参数合规（未上传、未发布）');
      return 0;
    }

    // 3. 跳转上传页并注入视频
    await cdp.send('Page.navigate', { url: UPLOAD_URL });
    await page.waitForURL(url=>url.origin+url.pathname===UPLOAD_URL,{waitUntil:'commit',timeout:20000});
    await videoInput(page);
    await assertCreatorReady(page);
    await verifyLocationPrivacy(cdp);
    verifyVideo();
    log('正在注入成片文件开始上传…');
    await setLocalVideoFile(cdp, videoPath);

    let started = false;
    for (let i = 0; i < 20; i++) {
      await sleep(1000);
      const st2 = await cdp.evalJs(`(() => {
        const raw = (document.body?.innerText || '').replace(/点击发布后，如作品还在上传中[^\\n]*/g, '');
        return {
          hasForm: Boolean(document.querySelector('input[placeholder*="填写作品标题"], [contenteditable="true"]')),
          hasProgress: /已上传|取消上传|重新上传|上传成功|正在上传/.test(raw),
          hasVideoPreview: Boolean(document.querySelector('video[src], video source[src]')),
        };
      })()`);
      if (st2.hasForm && (st2.hasProgress || st2.hasVideoPreview)) { started = true; break; }
    }
    if (!started) throw new Error('注入视频后未检测到上传启动（页面仍停留在待上传状态）');
    log('✓ 已确认视频开始上传并进入发布表单页');

    // 4. 等待视频上传完成
    log('等待视频上传完成…');
    await waitForVideoUpload(page, log);
    verifyVideo();
    log('✓ 视频成片上传完成');

    log('正在填写作品标题和简介正文…');
    await fillCopy(page,job);
    log('✓ 作品标题和简介正文已回读核对');

    // 逐张核验提供的封面，失败时保留已填正文的页面。
    let verifyCovers;
    try {
      verifyCovers = await applyCovers(page, covers, log);
    } catch (err) {
      throw new Error('抖音封面未核验通过，已停止提交并保留 Chrome 窗口。' + err.message);
    }

    // 话题联想列表可能遮挡封面入口，因此在封面保存后再追加话题。
    await appendTopics(page,job);
    await finishCaption(page);
    await verifyCopy(page,job);
    log('✓ 标题、简介与话题已回读核对');

    // 8. 在封面保存之后勾选「内容由AI生成」自主声明（严格模式下失败即中止，绝不静默漏标）
    if (aiDeclaration) {
      log('正在设置自主声明：「内容由AI生成」…');
      const aiRes = await selectAiDeclaration(cdp,page);
      if (aiRes.ok) {
        log(`✓ 已确认勾选自主声明：${aiRes.picked || '内容由AI生成'}`);
      } else if (strictAiDeclaration) {
        throw new Error(`自主声明设置失败（${aiRes.reason}），已中止发布并保留 Chrome 窗口供人工勾选`);
      } else {
        log(`自主声明未确认成功（${aiRes.reason}），按非严格模式继续`, 'WARN');
      }
    }

    // 9. 设置定时发布（如果指定）
    if (schedule) {
      log(`正在设置定时发布：${schedule}…`);
      if (!await clickByText(cdp, ['定时发布'], true)) throw new Error('未找到定时发布选项，停止提交');
      await sleep(600);
      const timeInput = page.locator('input[placeholder*="日期和时间"]').filter({visible:true});
      if (await timeInput.count() === 1) {
        await timeInput.click({timeout: 3000}).catch(() => {});
        await timeInput.fill(schedule, {timeout: 3000}).catch(() => {});
        await timeInput.press('Enter', {timeout: 3000}).catch(() => {});
      }
      const curVal = await timeInput.count() === 1 ? (await timeInput.inputValue().catch(() => '')) : '';
      if (!curVal.startsWith(schedule)) {
        await cdp.evalJs(`(() => {
          const input = document.querySelector('input[placeholder*="日期和时间"]');
          if (!input) return null;
          input.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, ${JSON.stringify(schedule)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
          return input.value;
        })()`);
      }
      await sleep(600);
      const readback = await timeInput.count() === 1 ? (await timeInput.inputValue().catch(() => '')) : '';
      log(`定时表单读回值：${readback || '(未读到)'}`);
    }

    // 10. 点击发布按钮
    try {
      await verifyCovers();
    } catch (err) {
      throw new Error('抖音封面未核验通过，已停止提交并保留 Chrome 窗口。' + err.message);
    }
    await verifyForm(page,job);
    await assertCreatorReady(page);
    await verifyLocationPrivacy(cdp);
    const finalIdentity=await readDouyinAccount(cdp);
    if (finalIdentity.hasLoginUI) throw new Error('抖音登录状态失效，停止提交');
    await verifyCreatorName(page,finalIdentity.nickname,expectedLabel);
    await assertCreatorReady(page);
    verifyVideo();
    try {
      await submitButton(page,()=>{
        if (job.submissionGuard) {
          fs.mkdirSync(path.dirname(job.submissionGuard),{recursive:true});
          fs.writeFileSync(job.submissionGuard,JSON.stringify({schedule,title,account:expectedLabel}),{flag:'wx'});
        }
        state.attempted=true;
        log('正在点击「发布」提交作品…');
      });
    } catch (err) {
      if (err.code==='EEXIST') throw new Error('已有提交记录待核验，已拦截重复发布');
      throw err;
    }

    // 11. 等待提交跳转并多次回作品管理核验（应对平台索引延迟）
    await sleep(5000);
    return await verifyPublished(page,cdp,job);
  } catch (err) {
    if (page?.isClosed() || cdp.ws.readyState!==WebSocket.OPEN) err.chromeLost=true;
    throw err;
  } finally {
    cdp.close();
  }
}

async function verifyPublished(page,cdp,{title,expectedLabel,schedule}) {
    let verify = { searched: title.slice(0, 12), count: 0, sample: [] };
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await cdp.send('Page.navigate', { url: MANAGE_URL });
        await sleep(3500);
        const account=await readDouyinAccount(cdp);
        if (account.isLogin) throw new Error('抖音登录状态失效');
        checkAccount(account.nickname,expectedLabel);
        verify = await checkDuplicate(page,title,{verify:true,timeout:6500});
      } catch (err) {
        if (lostChrome(err) || page.isClosed() || cdp.ws.readyState!==WebSocket.OPEN) throw err;
        if (/安全验证|登录状态失效|账号不匹配/.test(err.message)) {
          log(err.message+'，提交结果待核验', 'WARN');
          break;
        }
        const detail=err.message?.includes('无法查重') ? '（'+err.message+'）' : '';
        log('已点击发布，作品管理页暂时无法核验'+detail+'，未重复提交', 'WARN');
        continue;
      }
      log(`作品管理核验（第 ${attempt}/3 次）：命中 ${verify.count} 条 ${verify.sample.length ? '-> ' + verify.sample[0] : ''}`);
      if (verify.count > 0) break;
      await sleep(2500);
    }

    if (verify.count === 1) {
      log(`RESULT_JSON: ${JSON.stringify({ ok: true, submitted: true, needsVerification: false, platform: 'douyin', account: expectedLabel, title, schedule: schedule || '立即发布', verifiedCount: verify.count })}`);
      return 0;
    }

    log('未能唯一确认发布结果，请到抖音作品管理核对，未重复提交', 'WARN');
    log(`RESULT_JSON: ${JSON.stringify({ ok: false, submitted: true, needsVerification: true, platform: 'douyin', account: expectedLabel, title, schedule: schedule || '立即发布', verifiedCount: 0 })}`);
    return 2;
}

// 仅恢复失败任务的封面。此路径不导航、不重新注入视频、不提交作品。
async function recoverCovers(jobPath) {
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const covers = readCovers(job);
  const local = path.join(import.meta.dirname,'douyin-accounts.local.json');
  const config = fs.existsSync(local) ? local : path.join(import.meta.dirname,'douyin-accounts.example.json');
  const labels = JSON.parse(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,''));
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(job.accountKey) || !Object.hasOwn(labels,job.accountKey) ||
      labels[job.accountKey] !== job.expectedLabel ||
      path.resolve(job.profileDir) !== path.resolve(import.meta.dirname,'.douyin-profiles',job.accountKey)) {
    throw new Error('独立账号目录不匹配');
  }
  const connection = await tryAttachExisting(job.profileDir, true);
  if (!connection) throw new Error('请在对应账号的 Chrome 中仅保留一个已打开的视频发布页');
  const {port, cdp} = connection;
  try {
    const page = await getPublishPage(port, cdp);
    const checkWork = async () => {
      await verifyLocationPrivacy(cdp);
      const input = page.locator('input[placeholder*="作品标题"]');
      if (page.url().split(/[?#]/)[0] !== UPLOAD_URL || await input.count() !== 1 ||
          (await input.inputValue()).trim() !== job.title.trim()) throw new Error('当前页面作品标题不匹配，已停止');
      const account = await readDouyinAccount(cdp);
      if (account.hasLoginUI) throw new Error('请核对抖音登录身份');
      checkAccount(account.nickname,job.expectedLabel);
    };
    await checkWork();
    log('已匹配任务 ' + job.expectedLabel + ' · ' + job.title);
    await waitForVideoUpload(page, log, 15000);
    const verify = await applyCovers(page, covers, log);
    await checkWork();
    await verify();
    log('仅完成封面核验，保留编辑页，未提交作品');
  } finally {
    cdp.close();
  }
}

async function cmdCollect(accountKey,profileDir,chromeExe,label,folder) {
  log('采集阶段 · 连接浏览器');
  const {cdp,port}=await launchChrome(chromeExe,profileDir,MANAGE_URL);
  let tab;
  try {
    log('采集阶段 · 核验账号');
    const page=await getPublishPage(port,cdp);
    await assertCreatorReady(page);
    await verifyCreatorName(page,'',label);
    log('采集阶段 · 作品列表');
    tab=await page.context().newPage();
    const works=await collectDouyin(tab,log,{
      directory:path.resolve(folder,'../..'),platform:'douyin',key:accountKey,label,
      snapshot:path.join(folder,'data.json'),
      verify:async()=>{
        log('采集阶段 · 复核账号');
        await assertCreatorReady(tab);
        await verifyCreatorName(tab,'',label);
        log('采集阶段 · 本地存储');
      }
    });
    fs.mkdirSync(folder,{recursive:true});
    const temp=path.join(folder,'data.tmp');
    fs.writeFileSync(temp,JSON.stringify({account:{key:accountKey,label},works,insightsVersion:1}));
    fs.renameSync(temp,path.join(folder,'data.json'));
    log('采集完成，共 '+works.length+' 条作品');
  } catch (error) {
    if (/验证|登录/.test(error.message)) tab=null;
    throw error;
  } finally {
    await tab?.close().catch(()=>{});
    cdp.close();
  }
}

const [, , cmd, ...rest] = process.argv;
try {
  if (cmd === 'collect') {
    await cmdCollect(...rest);
    process.exit(0);
  } else if (cmd === 'covers') {
    await recoverCovers(rest[0]);
    process.exit(0);
  } else if (cmd === 'login') {
    await cmdLogin(rest[0], rest[1], rest[2]);
    process.exit(0);
  } else if (cmd === 'publish') {
    const exitCode = await cmdPublish(rest[0]);
    process.exit(exitCode);
  } else {
    throw new Error('用法: douyin_chrome.mjs <login|publish|covers> ...');
  }
} catch (err) {
  log(String(err.message || err).replace(/\x1b\[[0-9;]*m/g, ''), 'ERROR');
  // 采集进程的输出通过管道交给队列，等最后一行写完再退出。
  if (cmd==='collect') process.stdout.write('',()=>process.exit(1));
  else process.exit(1);
}
