import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const requireWorkbench = createRequire(path.join(import.meta.dirname, '..', '媒体工作台', 'package.json'));
const slots = [
  {key:'34', title:'3:4 竖封面', tab:/^(?:设置|编辑)?(?:竖(?:版|屏)?封面|竖版|竖屏|3[:：]4)(?:[（(]?3[:：]4[）)]?)?$/},
  {key:'43', title:'4:3 横封面', tab:/^(?:设置|编辑)?(?:横(?:版|屏)?封面|横版|横屏|4[:：]3)(?:[（(]?4[:：]3[）)]?)?$/},
];

export function readCovers(job) {
  return slots.filter(slot => slot.key === '34' || job.cover43Path || job.coverHashes?.['43']).map(slot => {
    const file = job['cover' + slot.key + 'Path'];
    if (!file || !job.coverHashes?.[slot.key]) throw new Error('缺少已校验的 ' + slot.title + '，请在工作台重新选择作品');
    const buffer = readFileSync(file);
    if (createHash('sha256').update(buffer).digest('hex') !== job.coverHashes[slot.key]) {
      throw new Error(slot.title + ' 在预检后发生变化，请刷新工作台重新检查');
    }
    return {...slot, file:{name:path.basename(file), buffer, mimeType:/\.png$/i.test(file) ? 'image/png' : 'image/jpeg'}};
  });
}

// 绑定现有发布任务的精确标签页，避免多窗口时操作另一账号或作品。
export async function getPublishPage(port, cdp) {
  const {chromium} = requireWorkbench('playwright-core');
  const {targetInfo} = await cdp.send('Target.getTargetInfo');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, {timeout:12000});
  for (const context of browser.contexts()) {
    for (const page of context.pages()) {
      const session = await context.newCDPSession(page);
      try {
        const current = await session.send('Target.getTargetInfo');
        if (current.targetInfo.targetId !== targetInfo.targetId) continue;
        // 恢复时新标签可能仍是 about:blank。仅等待已绑定的目标标签提交导航。
        await page.waitForURL(url=>url.origin==='https://creator.douyin.com',{waitUntil:'commit',timeout:12000});
        return page;
      } finally {
        await session.detach();
      }
    }
  }
  throw new Error('未能定位当前抖音发布标签页');
}

const dialogSelector = '.dy-creator-content-modal, .semi-modal, dialog, [role="dialog"], [role="alertdialog"]';
const controlSelector = '[class^="coverControl-"], [class*=" coverControl-"]';

function coverCard(page, key) {
  const label = key === '34' ? /竖封面\s*3[:：]4/ : /横封面\s*4[:：]3/;
  return page.locator(controlSelector).filter({hasText:label, visible:true});
}

function editor(page) {
  return page.locator(dialogSelector).filter({visible:true, hasText:/竖封面|横封面|设置封面|选择封面|编辑封面|上传封面/}).last();
}

export async function waitForVideoUpload(page, log, timeout = 360000) {
  const deadline = Date.now() + timeout;
  let ready = 0, lastProgress = '';
  while (Date.now() < deadline) {
    const state = await page.evaluate(controlSelector => {
      const lines = document.body.innerText.split(/\n/).map(line => line.trim()).filter(Boolean)
        .filter((line, i, all) => {
          if (/点击发布后|封面|智能推荐|参考图/.test(line)) return false;
          // 推荐进度可能和“AI智能推荐封面生成中”分别渲染成两行。
          return !(/^\d+(?:\.\d+)?%$/.test(line) && /智能推荐封面/.test(all[i+1] || ''));
        });
      const failed = lines.some(line => /^(?:视频|作品|文件)?(?:上传失败|网络异常|重新选择视频)/.test(line));
      const progress = lines.map(line => line.match(/^(?:(?:视频)?(?:已上传|上传进度|正在上传|上传中)[：:\s]*)?(\d{1,3}(?:\.\d+)?)%(?:\s|$)/))
        .find(Boolean)?.[1];
      const partial = lines.some(line => {
        const bytes = line.match(/^已上传[：:\s]*(\d+(?:\.\d+)?)\s*([KMG]?B)?\s*\/\s*(\d+(?:\.\d+)?)\s*([KMG]?B)?/i);
        return bytes && ((bytes[2] && bytes[4] && bytes[2] !== bytes[4]) || Number(bytes[1]) < Number(bytes[3]));
      });
      const busy = partial || lines.some(line => /^(?:视频|作品|文件)?(?:取消上传|正在上传|上传中|转码中)/.test(line)) ||
        (progress != null && Number(progress) < 100);
      const success = lines.some(line => /^(?:视频|作品|文件)?上传(?:成功|完成)/.test(line));
      const replace = lines.some(line => /^(重新上传|更换视频)$/.test(line));
      const preview = [...document.querySelectorAll('video')].some(el => el.readyState >= 1 && el.videoWidth) ||
        [...document.querySelectorAll(controlSelector)].some(card =>
          card.offsetWidth && [...card.querySelectorAll('img')].some(img => img.complete && img.naturalWidth));
      return {failed, progress, ready: !busy && (success || (replace && preview))};
    }, controlSelector);
    if (state.failed) throw new Error('抖音页面提示视频上传失败，请检查网络后重试');
    if (state.progress != null && state.progress !== lastProgress) {
      log('视频上传进度 ' + state.progress + '%');
      lastProgress = state.progress;
    }
    ready = state.ready ? ready + 1 : 0;
    if (ready === 2) return;
    await new Promise(resolve => setTimeout(resolve, 600));
  }
  throw new Error('等待视频上传完成超时，未确认成片就绪，已停止提交');
}

const mentionSelector = '[class*="publish-mention-wrapper"]:not(:has([contenteditable=true])), [class*="mention-suggest" i], [class*="hashtag-suggest" i]';
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

// 话题推荐浮层可能在移焦后仍暂时遮住封面。只关闭编辑器的建议列表，不强点遮罩下的按钮。
export async function finishCaption(page, timeout=2500) {
  const suggestions = page.locator(mentionSelector).filter({visible:true});
  if (await suggestions.count()) await page.keyboard.press('Escape');
  await page.evaluate(()=> {
    const active=document.activeElement;
    if (active?.isContentEditable || active?.matches('input,textarea')) active.blur();
  });
  if (await suggestions.count()) {
    const heading=page.getByText('设置封面',{exact:true}).filter({visible:true});
    if (await heading.count()===1 && await heading.evaluate(el=>!el.closest('button,a,[role=button]'))) {
      await heading.click({timeout:Math.min(700,timeout)}).catch(()=>{});
    }
    await suggestions.first().waitFor({state:'hidden',timeout}).catch(()=>{});
  }
}

async function openCoverEditor(page, card, timeout) {
  const dialog = editor(page);
  if (await dialog.isVisible()) return dialog;
  await finishCaption(page,Math.min(timeout,1200));
  const boxes = card.locator('[class^="cover-"]:not([class^="cover-tip-"]),[class*=" cover-"]:not([class*=" cover-tip-"])').filter({visible:true});
  const area = await boxes.count() ? boxes.first() : card;
  const deadline=Date.now()+timeout;
  let blocked=false, lastErr='';
  do {
    await area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'})).catch(()=>{});
    try {
      const stepTimeout = Math.max(800, Math.min(2500, deadline - Date.now()));
      await area.hover({timeout: stepTimeout});
      const trigger=card.getByText(/^(选择封面|编辑封面|更换封面|上传封面)$/).filter({visible:true});
      const count=await trigger.count();
      if (count>1) throw new Error('存在多个竖封面编辑入口');
      await (count ? trigger : area).click({timeout: stepTimeout});
      await dialog.waitFor({state:'visible', timeout: Math.max(600, Math.min(2500, deadline - Date.now()))});
      return dialog;
    } catch (err) {
      if (await dialog.isVisible()) return dialog;
      lastErr = String(err?.message || err).split('\n')[0];
      blocked=/publish-mention-wrapper|mention-suggest|hashtag-suggest/.test(err.message);
      if (/存在多个竖封面编辑入口/.test(lastErr)) throw err;
      await finishCaption(page, 500);
      await delay(300);
    }
  } while (Date.now()<deadline);
  if (await dialog.isVisible()) return dialog;
  throw new Error(blocked ? '话题联想列表遮挡封面，请收起联想列表后重试' :
    '竖封面入口无法点击，请检查发布页是否有弹层遮挡（' + (lastErr || '弹窗未打开') + '）');
}

async function preview(root, key = '') {
  return root.evaluate((container, {key, dialogSelector}) => {
    const keys = new Set();
    for (const el of [container, ...container.querySelectorAll('img, canvas, [style*="background"], [class*="preview" i], [class*="cover" i]')]) {
      if (key && el.closest(dialogSelector)) continue;
      // 抖音的发布卡片将实际显示的预览图标为 aria-hidden，隐藏的面板仍须排除。
      const publishedImage = key && el.tagName === 'IMG' && el.parentElement?.matches('[class*="background-"]');
      if ((publishedImage ? el.parentElement : el).closest('[aria-hidden=true]')) continue;
      if (el.closest('[hidden], [class*="aiCover" i], [class*="aiGenCover" i], [class*="recommend" i], [class*="reference" i], [class*="avatar" i]')) continue;
      const rect = el.getBoundingClientRect();
      if (Math.min(rect.width, rect.height) < 45 || getComputedStyle(el).visibility === 'hidden' ||
          (el.checkVisibility && !el.checkVisibility({opacityProperty:true}))) continue;
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth > 0) {
        if (key && Math.abs(el.naturalWidth / el.naturalHeight - Number(key[0]) / Number(key[1])) > 0.02) continue;
        keys.add(el.currentSrc || el.src);
      }
      const bg = getComputedStyle(el).backgroundImage;
      if (bg.includes('url(') && !key) keys.add(bg);
      // 有的卡片把封面放在背景图里，仍需检查实际图片比例。
      if (key && bg.startsWith('url(')) {
        const src=bg.match(/^url\(["']?([^"']+)["']?\)$/)?.[1];
        if (src) {
          const img = new Image();
          img.src=src;
          if (img.complete && img.naturalHeight && Math.abs(img.naturalWidth/img.naturalHeight - Number(key[0])/Number(key[1]))<=0.02) keys.add(src);
        }
      }
      if (el.tagName === 'CANVAS' && el.width && el.height) {
        if (key && Math.abs(el.width/el.height - Number(key[0])/Number(key[1]))>0.02) continue;
        try {
          const small = document.createElement('canvas');
          small.width = small.height = 16;
          small.getContext('2d').drawImage(el, 0, 0, 16, 16);
          keys.add(small.toDataURL());
        } catch { /* 跨域画布不可读时依靠其它预览，禁止推定成功。 */ }
      }
    }
    return [...keys].filter(Boolean);
  }, {key, dialogSelector});
}

async function waitForPreview(root, previous, key, timeout, label) {
  const deadline = Date.now() + timeout;
  let last = [];
  while (Date.now() < deadline) {
    const error = root.getByText(/上传失败|保存失败|图片格式不支持|封面不符合|封面设置失败/).filter({visible:true});
    if (await error.count()) throw new Error(label + '，页面提示 ' + (await error.first().innerText()).slice(0,100));
    const busy = root.getByText(/^(?:图片|封面)?(?:上传中|处理中|保存中|正在上传)[.…]*$/).filter({visible:true});
    const changed = (await preview(root, key)).filter(src => !previous.includes(src));
    if (changed.some(src => last.includes(src)) && !await busy.count()) return changed;
    last = changed;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(label + '，未检测到稳定的新封面预览');
}

async function coverInput(dialog, timeout, key) {
  // 同一个弹窗也可能有 AI 参考图、替换图及隐藏的另一比例面板。
  const findInput = async () => {
    const inputs = dialog.locator('input[type=file]');
    const indexes = await inputs.evaluateAll((list,key) => list.map((el, i) => {
      const box = el.closest('.semi-upload') || el.closest('[class*="upload" i]:not(input), label') || el.parentElement;
      if (!box || el.disabled || /video/i.test(el.accept) || /replace|reference/i.test(el.className)) return null;
      if (el.accept && !/image|png|jpe?g/i.test(el.accept)) return null;
      const visible = box.getClientRects().length && getComputedStyle(box).visibility !== 'hidden';
      if (!visible || box.closest('[aria-hidden="true"], [hidden], [class*="reference" i]')) return null;
      const pane=box.closest('[role=tabpanel],[data-ratio],[data-cover-ratio]');
      const ratio=pane?.getAttribute('data-ratio') || pane?.getAttribute('data-cover-ratio') || pane?.getAttribute('aria-label') || '';
      if (key==='43' ? /3\s*[:：/]\s*4|竖封面/.test(ratio) : /4\s*[:：/]\s*3|横封面/.test(ratio)) return null;
      if (el.classList.contains('semi-upload-hidden-input-replace') || /replace/i.test(el.id)) return null;
      const text = box.innerText || '';
      if (/参考图|智能生成|生成封面/.test(text)) return null;
      const primary = !!box.querySelector('.semi-upload-drag-area-main-text') || /上传封面|本地上传|点击上传文件|上传图片/.test(text);
      return primary ? i : null;
    }).filter(i => i !== null),key);
    if (indexes.length > 1) throw new Error('存在多个可见封面上传区，无法唯一定位');
    return indexes.length === 1 ? inputs.nth(indexes[0]) : null;
  };
  let input = await findInput();
  if (input) return input;
  const upload = dialog.getByText(/^(上传封面|本地上传|上传图片|从本地上传)$/).filter({visible:true});
  if (await upload.count() === 1) await upload.click({timeout});
  const deadline = Date.now() + timeout;
  do {
    input = await findInput();
    if (input) return input;
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (Date.now() < deadline);
  throw new Error('找不到独立的本地封面上传区');
}

async function saveEditor(page,dialog,verticalOnly,log,timeout) {
  const saveName = /^(?:完\s*成|保存封面|确认使用|确定使用)$/;
  const clickSave = async () => {
    const save = dialog.getByRole('button',{name:saveName}).filter({visible:true});
    await save.click({timeout}).catch(()=>{
      throw new Error('无法确认封面保存按钮，请检查图片是否已处理完成');
    });
  };
  await clickSave();
  const until=Date.now()+timeout;
  let advanced=false,confirmed=false;
  while (Date.now()<until) {
    const failure=page.getByText(/^(?:图片|封面)?(?:上传失败|保存失败|格式不支持|设置失败)|^封面不符合/).filter({visible:true});
    if (await failure.count()) throw new Error('封面保存失败，请检查图片或平台提示');
    const prompts=page.locator(dialogSelector).filter({visible:true,hasText:/横封面|横版封面|4[:：]3/});
    if (verticalOnly && !confirmed && await prompts.count()) {
      // 仅接受明确保留竖图的选项，不代选推荐图片或泛用“确认”。
      const keep=prompts.getByRole('button',{name:/^(?:仅使用竖封面|只用竖封面|仅保存竖封面|暂不设置横封面|跳过横封面|不设置横封面)$/}).filter({visible:true});
      if (await keep.count()===1) {
        await keep.click({timeout});
        confirmed=true;
        log('已确认仅保留 3:4 竖封面');
        continue;
      }
    }
    if (!await dialog.isVisible()) {
      await delay(250);
      if (!await dialog.isVisible()) return;
      continue;
    }
    if (verticalOnly && !advanced && !confirmed) {
      const active=dialog.locator('[class*="step-active-"],[role=tab][aria-selected=true]').filter({visible:true,hasText:slots[1].tab});
      if (await active.count()===1) {
        // 部分版本“完成”先进入第二步，横图保持平台默认，不上传替代文件。
        advanced=true;
        log('已进入横封面步骤，未提供横图，保留默认设置');
        await clickSave();
        continue;
      }
    }
    await delay(180);
  }
  throw new Error('封面编辑弹窗没有关闭，'+(verticalOnly ? '请核对竖封面及横图跳过提示' : '请核对竖图和横图的保存状态'));
}

export async function applyCovers(page, covers, log, timeout = 18000) {
  if (covers[0]?.key !== '34' || covers.length > 2 || (covers.length === 2 && covers[1].key !== '43')) {
    throw new Error('需要 3:4 竖封面，4:3 横封面可选');
  }
  const checks = covers.map(({key,title})=>({root:coverCard(page,key),title,key}));
  for (const check of checks) {
    await check.root.waitFor({state:'visible', timeout}).catch(() => {
      throw new Error('无法唯一定位 ' + check.title + ' 卡片');
    });
    check.before = await preview(check.root,check.key);
  }
  const dialog = await openCoverEditor(page, checks[0].root, timeout);
  const steps = dialog.locator('[class^="steps-"], [role=tablist]').filter({visible:true});
  for (const {key, title, tab, file} of covers) {
    log('正在导入 ' + title + ' · ' + file.name);
    const target = (await steps.count() ? steps : dialog).getByText(tab).filter({visible:true});
    await target.waitFor({state:'visible', timeout}).catch(() => { throw new Error('未定位到 ' + title + ' 设置页'); });
    const step = target.locator('xpath=ancestor-or-self::*[starts-with(@class,"step-")][1]');
    if (!await step.count() || !/step-active-/.test(await step.getAttribute('class'))) {
      const next = dialog.getByRole('button', {name:'设置横封面',exact:true});
      if (key === '43' && await step.count() && await next.count() === 1) {
        await next.click({timeout});
      } else {
        await target.click({timeout});
      }
    }
    if (await step.count()) {
      await step.and(page.locator('[class*="step-active-"]')).waitFor({state:'visible',timeout})
        .catch(()=>{throw new Error('未切换至 ' + title);});
    }
    const tabButton = target.locator('xpath=ancestor-or-self::*[@role="tab" or @aria-selected][1]');
    if (await tabButton.count() && await tabButton.getAttribute('aria-selected') === 'false') {
      await tabButton.and(page.locator('[aria-selected=true]')).waitFor({state:'visible', timeout})
        .catch(() => { throw new Error('未切换至 ' + title); });
    }
    // 等待上个比例的面板退出，防止横封面落入仍在退场的竖图控件。
    if (key==='43') await delay(300);
    const input = await coverInput(dialog, Math.min(timeout,5000),key);
    const old = await preview(dialog);
    await input.setInputFiles(file, {timeout});
    await waitForPreview(dialog, old, '', timeout, title + ' 导入失败');
    log(title + ' 预览已更新');
  }
  await saveEditor(page,dialog,covers.length===1,log,timeout);
  for (const check of checks) {
    check.saved = await waitForPreview(check.root, check.before, check.key, timeout, check.title + ' 发布页未确认');
    log('发布页已更新 · ' + check.title);
  }
  const stripQuery = src => /^https?:\/\//i.test(src) ? src.split('?')[0] : src;
  const matchesSaved = (check, current) => {
    if (current.some(src => check.saved.includes(src))) return true;
    const savedCdn = check.saved.filter(s => /^https?:\/\//i.test(s)).map(stripQuery);
    if (savedCdn.length && current.some(src => /^https?:\/\//i.test(src) && savedCdn.includes(stripQuery(src)))) return true;
    const beforeCdn = check.before.map(stripQuery);
    if (check.saved.length && check.saved.every(s => s.startsWith('blob:')) &&
        current.some(src => /^https?:\/\//i.test(src) && !check.before.includes(src) && !beforeCdn.includes(stripQuery(src)))) {
      return true;
    }
    return false;
  };
  return async () => {
    if (await dialog.isVisible()) throw new Error('请先完成封面编辑');
    for (const check of checks) {
      let ok = false;
      const deadline = Date.now() + 2500;
      while (Date.now() < deadline) {
        const current = await preview(check.root, check.key);
        if (matchesSaved(check, current)) { ok = true; break; }
        await delay(250);
      }
      if (!ok) {
        throw new Error(check.title + ' 预览发生变化，请人工核对');
      }
    }
  };
}
