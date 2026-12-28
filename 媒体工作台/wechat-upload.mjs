import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const visibilityTimeout = 120000;
const restoreScript = fileURLToPath(new URL('./restore-publish-window.ps1',import.meta.url));

export async function restorePublishWindow(port,profile) {
  await promisify(execFile)('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
    '-File',restoreScript,'-Port',String(port),'-ProfileDir',profile],{windowsHide:true,timeout:12000});
}

// 在发表页自己的 iframe 中执行。只接收视频控件，不碰封面、图片或其它附件。
function prepareInput(allowReset, name, size) {
  if (document.hidden) return {error:'视频号发表页仍在后台，请恢复窗口后再试'};
  const inputs = [...document.querySelectorAll('.post-create-wrap .upload input[type=file], .post-upload-wrap input[type=file]')]
    .filter(el => !el.disabled && /(?:^|,)\s*(?:video\/[^,]+|\.(?:mp4|m4v|mov))\s*(?:,|$)/i.test(el.accept)
      && el.closest('.post-upload-wrap, .upload')?.getClientRects().length);
  if (inputs.length !== 1) return {error:'视频上传控件数量异常 · ' + inputs.length};
  const input = inputs[0];
  if (allowReset && !input.files.length) return {consumed:true};
  if (input.files.length) {
    if (!allowReset) return {error:'视频控件已有文件，已停止以免覆盖'};
    if (input.files.length!==1 || input.files[0].name!==name || input.files[0].size!==size)
      return {error:'视频控件中的成片已变更，已停止以免覆盖'};
    input.value = '';
  }
  const track = {input};
  // 组件可能在 change 后重建 input，必须在它清空文件前记录浏览器实际选中的文件。
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (file && input.files.length === 1) track.picked = {name:file.name, size:file.size};
  }, {capture:true, once:true});
  return track;
}

function inspectForm() {
  const root = document.querySelector('.post-create-wrap');
  const upload = root?.querySelector('.upload') || document.querySelector('.post-upload-wrap');
  let data = root?.__vue__?.$data;
  for (let el = upload; !data?.postValidState && el; el = el.parentElement) {
    if (el.__vue__?.$data?.postValidState) data = el.__vue__.$data;
  }
  const valid = data?.postValidState;
  const media = data?.postMedia;
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const text = upload?.innerText || '';
  const alerts = [...document.querySelectorAll('[role=alert],.ant-message,.ant-notification,.weui-desktop-toast,.weui-desktop-dialog,[class*="error"]')]
    .filter(visible).map(el => el.innerText || '');
  const tip = String(valid?.disablePostTip || '').slice(0,140);
  const invalid = valid?.videoInVaildTip || valid?.videoInvalidTip;
  const failure = [text, ...alerts, tip].flatMap(s => s.split('\n')).map(s=>s.trim())
    .find(s => /上传失败|上传出错|上传异常|转码失败|处理失败|网络异常|网络错误|文件损坏|重新选择文件|格式不支持|不支持.{0,8}格式|视频.{0,12}(?:不符合|超出限制|不可用)|频繁操作|今日发表次数已达/.test(s));
  const bar = [...(upload?.querySelectorAll('[role=progressbar],[aria-valuenow]') || [])].find(visible);
  const pct = text.match(/(\d{1,3}(?:\.\d+)?)%/)?.[1] ?? bar?.getAttribute('aria-valuenow');
  const canEdit = [...document.querySelectorAll('.vertical-img-wrap .edit-btn')].some(visible);
  const submit = [...document.querySelectorAll('button')].filter(b => visible(b) && b.innerText.replace(/\s/g,'') === '发表');
  return {
    hidden: document.visibilityState === 'hidden',
    form: Boolean(root || upload), size: Number(media?.fileSize) || 0,
    hasMedia: Boolean(media && Object.keys(media).length),
    remote: Boolean(media?.mediaId || media?.fileId || /^https?:\/\//.test(media?.videoUrl || '')),
    percent: pct == null ? null : Number(pct),
    busy: /上传中|正在上传|取消上传|转码中|处理中|正在处理/.test(text + '\n' + tip),
    success: /上传成功|上传完成/.test(text),
    preview: [...(upload?.querySelectorAll('video') || [])].some(v => visible(v) &&
      Boolean(v.currentSrc || v.getAttribute('src') || v.querySelector('source')?.getAttribute('src'))),
    canEdit, canPost: valid?.canPost ?? null, tip,
    enabled: submit.length === 1 && !submit[0].disabled && submit[0].getAttribute('aria-disabled') !== 'true'
      && !submit[0].classList.contains('disabled'),
    error: String(invalid || failure || '').slice(0,140),
  };
}

export function uploadPhase(s, size) {
  if (!s.form) throw new Error('视频号发表表单已离开或重新加载');
  if (s.error) throw new Error('微信页面提示 · ' + s.error);
  if (s.busy || (s.percent != null && s.percent < 100)) return '正在上传或处理';
  if (s.size && s.size !== size) throw new Error('视频大小不一致，本地 ' + size + ' 字节，微信返回 ' + s.size + ' 字节');
  // 只在已核对浏览器选中文件后调用。允许文案、封面等表单项尚未填完。
  if ((s.size === size && (s.canPost === true || s.canEdit || s.success || s.remote)) ||
      (!s.size && s.canEdit && (s.remote || s.success))) return '可编辑';
  if (s.preview || s.hasMedia || s.percent != null || s.success || s.size || s.canEdit) return '等待微信确认视频';
  return '等待上传启动';
}

export function describeUpload(s) {
  return [s.percent == null ? '无百分比' : s.percent + '%',
    s.size ? s.size + ' 字节' : '未返回大小',
    s.preview ? '有预览' : '无预览', s.canEdit ? '封面可编辑' : '封面未就绪',
    '可发表=' + (s.canPost ?? '未知'), s.tip].filter(Boolean).join(' · ');
}

export function isBlankUploadForm(s) {
  return Boolean(s && s.form && !s.error && !s.size && !s.hasMedia && !s.remote
    && s.percent == null && !s.busy && !s.success && !s.preview && !s.canEdit);
}

export async function waitForUpload(read, size, log, {
  now = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  noSignalMs = 30000,
  restore,
} = {}) {
  const start = now();
  const limit = Math.min(1800000, Math.max(300000, 60000 + size / 100));
  let lastLog = -15000, lastPhase, stable = 0, lastEvidence = start, hiddenSince;
  let started = false;
  for (;;) {
    const state = await read();
    const elapsed = now() - start;
    const phase = uploadPhase(state, size);
    if (phase !== '等待上传启动') started = true;
    // 微信可能等到页面重新可见才发起上传。此时不能重选文件或刷新表单。
    if (state.hidden && phase !== '可编辑') {
      if (hiddenSince == null) {
        log('视频号发表页在后台，正在恢复窗口，保留已选视频…');
        await restore?.();
        hiddenSince = now();
      }
      if (now()-hiddenSince >= visibilityTimeout || elapsed >= limit) throw new Error('视频号发表页仍在后台，请恢复窗口并核对上传状态');
      stable = 0;
      await sleep(500);
      continue;
    }
    if (hiddenSince != null) {
      hiddenSince = undefined;
      lastEvidence = now();
      log('视频号发表页已恢复可见，继续核对原视频');
    }
    if (phase !== lastPhase || elapsed - lastLog >= 15000) {
      log(phase + ' · ' + Math.round(elapsed/1000) + ' 秒 · ' + describeUpload(state));
      lastLog = elapsed;
      lastPhase = phase;
    }
    stable = phase === '可编辑' ? stable + 1 : 0;
    if (stable >= 2) return state;
    if (phase !== '等待上传启动') lastEvidence = now();
    if (now() - lastEvidence >= noSignalMs) {
      const err = new Error('微信连续 ' + Math.round(noSignalMs / 1000) + ' 秒未显示上传信号 · ' + describeUpload(state));
      err.retrySelection = !started && isBlankUploadForm(state);
      throw err;
    }
    if (elapsed >= limit) throw new Error(phase + '超时 · ' + describeUpload(state));
    await sleep(elapsed < 5000 ? 300 : 1200);
  }
}

export function createVideoUpload(send, contextId, file, size, verifyFile, log, restoreWindow) {
  const evaluate = async (fn, returnByValue, ...args) => {
    const argList = args.map(a => JSON.stringify(a)).join(',');
    const res = await send('Runtime.evaluate', {contextId, expression:'(' + fn.toString() + ')(' + argList + ')', returnByValue});
    if (res.exceptionDetails) throw new Error('无法读取微信视频表单 · ' + res.exceptionDetails.text);
    return res.result;
  };
  const read = async () => (await evaluate(inspectForm,true)).value;
  const restore = async (sleep) => {
    // 只还原当前发表页所在的最小化窗口，保留原有大小和登录。
    try {
      const {windowId,bounds} = await send('Browser.getWindowForTarget',{});
      if (bounds?.windowState === 'minimized') {
        await send('Browser.setWindowBounds',{windowId,bounds:{windowState:'normal'}});
      }
    } catch { log('浏览器未能还原窗口，继续核对可见性'); }
    await send('Page.bringToFront',{}).catch(()=>log('浏览器未能激活发表页'));
    await sleep(400);
    if (!(await read()).hidden) return;
    if (restoreWindow) {
      log('视频号发表页在后台，正在通过 Windows 恢复发布窗口…');
      try { await restoreWindow(); }
      catch { log('Windows 未能还原指定发布窗口'); }
      await sleep(500);
    }
    if ((await read()).hidden) log('等待手动恢复视频号窗口，请从任务栏打开视频号助手，2 分钟内恢复可见后自动继续');
  };
  const select = async (allowReset, sleep) => {
    let initial = await read();
    if (initial.hidden) {
      log('视频号发表页在后台，正在恢复窗口后再选片…');
      await restore(sleep);
      initial = await read();
      for (let i=0; i<visibilityTimeout/500 && initial.hidden; i++) {
        await sleep(500);
        initial = await read();
      }
      if (initial.hidden) throw new Error('视频号发表页仍在后台，请恢复窗口后再试');
      log('视频号发表页已恢复可见');
    }
    if (initial.error) throw new Error('微信页面提示 · ' + initial.error);
    if (!isBlankUploadForm(initial)) {
      if (allowReset) return; // 等待期间原视频已开始上传，继续核对，不重选。
      throw new Error('未找到空白的视频上传区，请先核对当前发表页');
    }
    const holder = await evaluate(prepareInput, false, allowReset, path.basename(file), size);
    const call = async (fn, returnByValue = true) => {
      const res = await send('Runtime.callFunctionOn', {objectId:holder.objectId, functionDeclaration:fn.toString(), returnByValue});
      if (res.exceptionDetails) throw new Error('视频文件控件已失效');
      return res.result;
    };
    let input;
    try {
      const error = await call(function(){return this.error;});
      if (error.value) throw new Error(error.value);
      if (allowReset && (await call(function(){return this.consumed;})).value) {
        log('微信已取走所选文件，继续等待原视频，不重复选片');
        return;
      }
      input = await call(function(){return this.input;}, false);
      if (!input.objectId) throw new Error('无法获取视频文件控件');
      verifyFile();
      if (allowReset) log('视频文件仍停留在控件中，重试选片（第 2 次）…');
      await send('DOM.setFileInputFiles', {files:[file], objectId:input.objectId});
      const picked = (await call(function(){return this.picked;})).value;
      if (picked?.name !== path.basename(file) || picked.size !== size) {
        throw new Error('浏览器未确认选中指定成片，未继续上传流程');
      }
      log('已确认浏览器选中 ' + picked.name + ' · ' + picked.size + ' 字节');
    } finally {
      for (const obj of [input,holder]) if (obj?.objectId) await send('Runtime.releaseObject',{objectId:obj.objectId}).catch(()=>{});
    }
  };
  return {
    async upload({retryNoSignal = true, firstNoSignalMs = 15000, sleep = ms => new Promise(r => setTimeout(r, ms))} = {}) {
      const waitOptions = {sleep,restore:()=>restore(sleep)};
      await select(false,sleep);
      try {
        await waitForUpload(read, size, log, {...waitOptions,noSignalMs: retryNoSignal ? firstNoSignalMs : 30000});
      } catch (err) {
        if (!retryNoSignal || !err.retrySelection) throw err;
        await sleep(1000);
        await select(true,sleep);
        await waitForUpload(read, size, log, waitOptions);
      }
      verifyFile();
    },
    async verify(mode) {
      verifyFile();
      const s = await read();
      if (uploadPhase(s,size) !== '可编辑') throw new Error('提交前视频状态变化 · ' + describeUpload(s));
      if (mode !== 'draft' && (s.canPost === false || s.tip || !s.enabled)) {
        throw new Error('微信表单暂不可发表 · ' + describeUpload(s));
      }
    },
  };
}
