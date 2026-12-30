import path from 'node:path';

export const MANAGE_URL = 'https://creator.douyin.com/creator-micro/content/manage';
export const UPLOAD_URL = 'https://creator.douyin.com/creator-micro/content/post/video';
const VIDEO_INPUT_SELECTOR = 'input[type=file]:is([accept*="video" i],[accept*="mp4" i],[accept*="mov" i],[accept*="webm" i]):enabled';
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

export function checkAccount(actual, expected) {
  const clean = name=>String(name||'').replace(/^抖音\s+/, '').replace(/^@/, '').trim().toLowerCase();
  if (actual && clean(actual)!==clean(expected)) {
    throw new Error('账号不匹配已停止：期望「'+expected+'」，实际登录的是「'+actual+'」');
  }
}

// 后台 listener iframe 的加载事件不能证明需要验证。只看主页面和实际可见的验证控件。
export async function assertCreatorReady(page) {
  const path=new URL(page.url()).pathname;
  const blocked=/^\/(?:community_security|passport\/verify|captcha)(?:\/|$)/.test(path) ||
    await page.evaluate(()=>{
      const visible=el=>{
        const rect=el.getBoundingClientRect(),style=getComputedStyle(el);
        return rect.width>32 && rect.height>20 && style.visibility!=='hidden' && style.opacity!=='0' &&
          rect.bottom>0 && rect.right>0 && rect.top<innerHeight && rect.left<innerWidth;
      };
      const selectors='dialog,[role=dialog],.semi-modal,[class*="captcha"],[id*="captcha"],iframe';
      return [...document.querySelectorAll(selectors)].some(el=>visible(el) && (
        /请完成.*验证|安全验证|身份验证|拖动滑块|账号异常|账号被封禁|发布权限受限|请先申诉/.test(el.innerText||'') ||
        /captcha|verifycenter|security[-_/]check/i.test([el.src,el.id,el.className].join(' ')) ||
        (/\/community_security\//.test(el.src) && !/\/listener(?:[?#]|$)/.test(el.src))
      ));
    });
  if (blocked) throw new Error('抖音需要安全验证或账号处理，请在抖音窗口核对后再续发');
  if (/\/login(?:\/|$)/.test(path)) throw new Error('抖音登录状态失效，请重新登录');
}

// 管理页只显示头像时，从同一会话的首页账号按钮取昵称，避免误读简介或作品。
export async function verifyCreatorName(page,actual,expected) {
  if (actual) {
    checkAccount(actual,expected);
    return actual;
  }
  const home=await page.context().newPage();
  let preserve=false;
  try {
    const url='https://creator.douyin.com/creator-micro/home';
    await home.goto(url,{waitUntil:'domcontentloaded',timeout:18000});
    const name=home.locator('button[class*="account-trigger-"] [class*="name-"]').filter({visible:true});
    for (let i=0;i<24;i++) {
      await assertCreatorReady(home);
      if (home.url().split(/[?#]/)[0]===url && await name.count()===1) {
        const nick=(await name.innerText({timeout:1200})).trim();
        if (nick) {
          checkAccount(nick,expected);
          return nick;
        }
      }
      await delay(400);
    }
    throw new Error('未确认抖音账号昵称，请在创作者中心核对账号');
  } catch (err) {
    preserve=/安全验证|登录状态失效/.test(err.message);
    throw err;
  } finally {
    if (!preserve) await home.close();
  }
}

// 搜索会返回其他相关作品。仅把完整的作品列表或明确的空结果用于排除重复。
export function readWorkResults(page) {
  return page.evaluate(()=>{
    const visible=el=>el.getClientRects().length>0 && getComputedStyle(el).visibility!=='hidden';
    const lists=[...document.querySelectorAll('[class*="manage-v2-list-"]')].filter(visible);
    if (lists.length>1) return {state:'ambiguous',titles:[]};
    const root=lists[0] || document.querySelector('main,[role=main]') || document.body;
    const lines=root.innerText.split('\n').map(s=>s.trim()).filter(Boolean);
    const cards=[...root.querySelectorAll('article')].filter(visible);
    const titles=cards.map(card=>{
      const nodes=[...card.querySelectorAll('[class*="creator-work-card__title-"]')].filter(visible);
      return nodes.length===1 ? nodes[0].innerText.trim() : '';
    });
    const footers=[...root.querySelectorAll('[class*="load-more-"]')].filter(visible);
    const end=footers.length===1 && /^没有更多作品[。！!…]*$/.test(footers[0].innerText.trim());
    const error=lines.some(s=>/^(?:请求失败|加载失败|网络异常|扫码登录|访问异常|请刷新重试)(?:[，。！…\s]|$)/.test(s));
    const loading=/^加载中[.…]*$/;
    const footerLoading=footers.length===1 && loading.test(footers[0].innerText.trim());
    const busy=root.matches('[aria-busy=true],.semi-spin-spinning') ||
      lines.filter(s=>loading.test(s)).length>Number(footerLoading) ||
      [...root.querySelectorAll('[aria-busy=true],[role=progressbar],.semi-spin-spinning')]
      .some(el=>visible(el) && !el.closest('[class*="load-more-"]'));
    if (error || busy || lines.some(s=>/^搜索中[.…]*$/.test(s))) return {state:error?'error':'busy',titles:[]};
    const empty=lines.find(s=>/^(?:暂(?:时)?无(?:[“"「『].+[”"」』])?(?:相关|符合条件的|匹配的)?(?:内容|数据|作品|视频|搜索结果)|没有[“"「『].+[”"」』]相关(?:内容|数据|作品|视频|结果)|(?:没有|暂?未)(?:搜索到|搜到|找到|查询到)(?:相关|符合条件的|匹配的)?(?:内容|数据|作品|视频|搜索结果)|无相关作品|无搜索结果|共\s*0\s*(?:条|个)(?:作品|视频)?)[。！!…]*$/.test(s));
    if (cards.length) {
      if (titles.some(t=>!t) || empty) return {state:'incomplete',titles};
      if (!end && footers.length===1) return {state:'more',titles};
      return {state:end && lists.length===1 ? 'end' : 'incomplete',titles};
    }
    if (footerLoading) return {state:'busy',titles:[]};
    if (empty) return {state:'empty',titles:[],empty};
    // 旧布局只用文字作正向匹配，空白页或单独的页尾都不能证明查重通过。
    return {state:'unknown',titles:lists.length ? [] : lines.filter(s=>!/^搜索|^最近搜索|^历史搜索/.test(s))};
  });
}

const compactTitle=s=>s.normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
export function compareWorkResults(view,key,title,verify=false) {
  const search=compactTitle(key), full=compactTitle(title);
  const hits=view.titles.filter(text=>{
    const work=compactTitle(text);
    return verify ? work.startsWith(full) : work.includes(search);
  });
  if (!hits.length && !['empty','end'].includes(view.state)) return null;
  return {searched:key,count:hits.length,sample:hits.slice(0,3),scanned:view.titles.length};
}

// 侧栏先于作品管理列表出现。只在目标管理页搜索，等待明确的结果或空列表。
export async function checkDuplicate(page,title,options={}) {
  try {
    await assertCreatorReady(page);
    const result=await searchWorks(page,title,options);
    await assertCreatorReady(page);
    return result;
  } catch (err) {
    if (/安全验证|登录状态失效/.test(err.message)) throw err;
    if (page.isClosed()) throw new Error('抖音窗口已关闭，无法查重');
    await assertCreatorReady(page);
    if (/Timeout|navigation|detached|context was destroyed/i.test(err.message)) {
      throw new Error('作品管理页加载中断，无法查重，请检查抖音窗口');
    }
    throw err;
  }
}

async function searchWorks(page,title,{timeout=16000,settle=1500,verify=false}={}) {
  const key=Array.from(title.trim()).slice(0,12).join('').trim();
  if (!key) throw new Error('标题为空，无法查重');
  const onManage=()=>page.url().split(/[?#]/)[0]===MANAGE_URL;
  if (!onManage()) throw new Error('作品管理页未就绪，无法查重');
  const search=page.locator('input[placeholder*="搜索"],input[placeholder*="作品标题"],input[aria-label*="搜索"],input[type=search]')
    .filter({visible:true});
  const field=async()=>{
    const matches=await search.evaluateAll(nodes=>nodes.map((el,i)=>({
      i, label:[el.placeholder,el.getAttribute('aria-label')].join(' ').trim(),
      enabled:!el.disabled && !el.readOnly && !el.closest('header,nav,[role=dialog]')
    })).filter(n=>n.enabled));
    const work=matches.filter(n=>/作品|标题|视频/.test(n.label));
    const choices=work.length ? work : matches.filter(n=>/^(?:请输入)?搜索(?:关键词|关键字)?$/.test(n.label));
    return choices.length===1 ? search.nth(choices[0].i) : null;
  };
  const until=Date.now()+timeout;
  let input;
  while (Date.now()<until && onManage()) {
    input=await field();
    if (input) break;
    await delay(200);
  }
  if (!input || !onManage()) throw new Error('作品管理页未找到唯一可用的作品搜索框，无法查重');
  const actionTimeout=Math.min(10000,Math.max(4000,timeout));
  let oldKey='', before={state:'unknown',titles:[]};
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const target=attempt ? await field() : input;
      if (!target || !onManage()) throw new Error('作品管理页未找到唯一可用的作品搜索框，无法查重');
      oldKey=(await target.inputValue({timeout:2500})).trim();
      before=await readWorkResults(page);
      // fill 会等待与搜索无关的子页面导航。只在搜索框可用且持有焦点时键入，回读后再搜索。
      await assertCreatorReady(page);
      await target.focus({timeout:actionTimeout});
      await target.selectText({timeout:actionTimeout});
      if (!onManage() || !await target.evaluate(el=>document.activeElement===el)) throw new Error('搜索框焦点已变化，无法查重');
      await page.keyboard.insertText(key);
      if (!onManage() || !await target.evaluate((el,key)=>document.activeElement===el && el.value===key,key)) {
        throw new Error('搜索条件已变化，无法查重');
      }
      await page.keyboard.press('Enter');
      break;
    } catch (err) {
      await assertCreatorReady(page);
      if (attempt===1 || !onManage() || !/Timeout|navigation|detached/i.test(err.message||'')) throw err;
      await delay(800);
    }
  }
  await delay(settle);
  const deadline=Date.now()+timeout;
  let previous=null, lastState='', lastPage=[], scanned=0;
  while (Date.now()<deadline && onManage()) {
    const current=await field();
    if (!current || (await current.inputValue({timeout:1200})).trim()!==key) {
      throw new Error('搜索条件已变化，无法查重');
    }
    const view=await readWorkResults(page);
    const result=compareWorkResults(view,key,title,verify);
    const signature=JSON.stringify(view);
    // 附加了下一页的旧列表、没有刷新的空提示，都不足以确认新关键词的查重结果。
    const fresh=oldKey===key || (view.state==='empty' ? before.empty!==view.empty :
      !before.titles.length || view.titles.length<before.titles.length || before.titles.some((t,i)=>view.titles[i]!==t));
    const continuous=lastPage.every((t,i)=>view.titles[i]===t);
    lastState=!continuous ? 'incomplete' : fresh || ['busy','error'].includes(view.state) ? view.state : 'stale';
    scanned=view.titles.length;
    if (previous===signature && onManage()) {
      if (result && (result.count>0 || (fresh && continuous))) return result;
      if (view.state==='more' && fresh && continuous && scanned>lastPage.length) {
        lastPage=view.titles;
        const footer=page.locator('[class*="manage-v2-list-"] [class*="load-more-"]').filter({visible:true});
        if (await footer.count()===1) await footer.scrollIntoViewIfNeeded({timeout:1200}).catch(()=>{});
      }
    }
    previous=signature;
    await delay(300);
  }
  const reasons={error:'作品列表加载失败',busy:'搜索仍在加载',stale:'搜索结果未更新',more:'作品列表未加载到底',
    incomplete:'作品卡片或页尾不完整',ambiguous:'存在多个作品列表'};
  throw new Error((reasons[lastState] || '未确认搜索结果')+'，无法查重（已读取 '+scanned+' 条）');
}

// 图片控件可能先于视频控件挂载，不能把成片写入第一个任意文件框。
export async function videoInput(page,timeout=20000) {
  const field=page.locator(VIDEO_INPUT_SELECTOR);
  await field.waitFor({state:'attached',timeout}).catch(()=>{
    throw new Error('未找到唯一可用的视频上传控件，已停止上传');
  });
  if (page.url().split(/[?#]/)[0]!==UPLOAD_URL) throw new Error('已离开抖音视频上传页');
  return field;
}

// 本地 Chrome 经 connectOverCDP 连接时，Playwright locator.setInputFiles 对超过 50MB 的文件会报错。
// 直接通过本机 CDP DOM.setFileInputFiles 注入路径，可突破 50MB 上限且不占内存。
export async function setLocalVideoFile(cdp,videoPath) {
  const resolved=path.resolve(videoPath);
  await cdp.send('DOM.enable').catch(()=>{});
  const evalRes=await cdp.send('Runtime.evaluate',{
    expression:`(() => {
      const inputs=[...document.querySelectorAll(${JSON.stringify(VIDEO_INPUT_SELECTOR)})];
      return inputs.length===1 ? inputs[0] : null;
    })()`,
    returnByValue:false,
  });
  const objectId=evalRes?.result?.objectId;
  if (!objectId) throw new Error('未找到唯一可用的视频上传控件，已停止上传');
  try {
    await cdp.send('DOM.setFileInputFiles',{files:[resolved],objectId});
  } finally {
    await cdp.send('Runtime.releaseObject',{objectId}).catch(()=>{});
  }
}

export async function hasAiDeclaration(page) {
  return page.evaluate(()=>{
    const labels=/^(?:内容由AI生成|包含AI生成内容)$/i;
    const visible=el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
    const selected='[aria-checked=true],[aria-selected=true],input:checked,[data-state=checked]';
    for (const el of document.querySelectorAll('button,label,span,div,li,[role=combobox]')) {
      if (!visible(el) || !labels.test((el.textContent||'').replace(/\s+/g,''))) continue;
      if (el.closest('[contenteditable=true],textarea,[role=dialog],dialog,.semi-modal,[role=listbox],[role=menu],[class*="dropdown" i]')) continue;
      const control=el.closest('label,[role=radio],[role=checkbox],[role=option]') || el;
      if (control.matches(selected) || control.querySelector(selected)) return true;
      if (control.matches('[role=radio],[role=checkbox],[role=option]') || control.querySelector('input[type=checkbox],input[type=radio]')) continue;
      if (el.closest('[role=combobox],[class*="declaration" i],[class*="declare" i],[class*="selection" i]')) return true;
      for (let p=el.parentElement, i=0; p && i<3 && p!==document.body; p=p.parentElement,i++) {
        const text=p.innerText||'';
        if (text.length<120 && /自主声明|内容声明/.test(text) && !/请选择/.test(text)) return true;
      }
    }
    return false;
  });
}

const cleanCopy=s=>s.replace(/[\s\u200b\ufeff]/g,'');
const hashtag=t=>t.startsWith('#') ? t : '#'+t;

async function copyFields(page) {
  if (page.url().split(/[?#]/)[0]!==UPLOAD_URL) throw new Error('已离开当前发布页，停止提交');
  const title=page.locator('input[placeholder*="作品标题"]').filter({visible:true});
  if (await title.count()!==1 || !await title.isEditable()) throw new Error('未找到唯一可用的标题输入框，停止提交');
  const editors=page.locator('[contenteditable=true]:not([role=dialog] *,dialog *,[aria-hidden=true] *)').filter({visible:true});
  const publish=editors.and(page.locator('.editor-comp-publish,[class*="editor-comp-publish-container"] [contenteditable=true]'));
  const editor=await publish.count() ? publish : editors;
  if (await editor.count()!==1 || !await editor.isEditable()) throw new Error('未找到唯一可用的正文编辑器，停止提交');
  return {title,editor};
}

export async function verifyCopy(page,{title,desc,tags}) {
  const fields=await copyFields(page);
  if ((await fields.title.inputValue()).trim()!==title.trim()) throw new Error('作品标题未能准确写入，停止提交');
  const expected=cleanCopy(desc+tags.map(hashtag).join(''));
  if (cleanCopy(await fields.editor.innerText())!==expected) throw new Error('简介或话题与发布文案不一致，停止提交');
  return fields;
}

async function requireFocus(editor) {
  if (!await editor.evaluate(el=>el===document.activeElement)) throw new Error('正文编辑器失去焦点，停止提交');
}

// 先填标题和正文，使用编辑器的纯文本粘贴事件，不读取也不修改系统剪贴板。
export async function fillCopy(page,job) {
  const {title,editor}=await copyFields(page);
  await title.fill(job.title,{timeout:3500});
  await title.blur();
  if ((await title.inputValue()).trim()!==job.title.trim()) throw new Error('作品标题未能准确写入，停止提交');
  const selectBody=async()=>{
    await editor.click({timeout:3500});
    await editor.press('Control+a');
    await requireFocus(editor);
  };
  await selectBody();
  await editor.evaluate((el,text)=>{
    const data=new DataTransfer();
    data.setData('text/plain',text);
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },job.desc);
  await delay(350);
  // 普通 contenteditable 不处理合成的 paste，改用浏览器原生文本输入。
  if (cleanCopy(await editor.innerText())!==cleanCopy(job.desc)) {
    await selectBody();
    await page.keyboard.insertText(job.desc);
    await delay(350);
  }
  await editor.blur();
  await delay(200);
  await verifyCopy(page,{...job,tags:[]});
}

// 封面保存可能导致编辑器重建。重新定位、检查正文后才追加话题。
export async function appendTopics(page,job) {
  const {editor}=await verifyCopy(page,{...job,tags:[]});
  if (!job.tags.length) return;
  await editor.click({timeout:3500});
  await editor.press('Control+End');
  await editor.press('Enter');
  for (const tag of job.tags) {
    await requireFocus(editor);
    await page.keyboard.insertText(hashtag(tag));
    await delay(500);
    await requireFocus(editor);
    await page.keyboard.press('Space');
    await delay(300);
  }
}

export async function verifyForm(page,job) {
  const {schedule,aiDeclaration,strictAiDeclaration=true}=job;
  await verifyCopy(page,job);
  const times=page.locator('input[placeholder*="日期和时间"]').filter({visible:true});
  if (schedule && (await times.count()!==1 || !(await times.inputValue()).startsWith(schedule))) {
    throw new Error('定时时间未能准确写入，停止提交');
  }
  if (aiDeclaration && strictAiDeclaration && !await hasAiDeclaration(page)) {
    throw new Error('未确认选中「内容由AI生成」，停止提交');
  }
}

export async function submitButton(page,beforeClick=()=>{}) {
  const button=page.getByRole('button',{name:'发布',exact:true}).filter({visible:true});
  if (await button.count()!==1 || !await button.isEnabled()) throw new Error('未找到唯一可用的发布按钮，已停止提交');
  beforeClick();
  await button.click({timeout:3500});
}
