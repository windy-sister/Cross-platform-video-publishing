// 仅操作视频号助手的账号菜单，不进入作品编辑或提交步骤。
const origin = 'https://channels.weixin.qq.com';
const rowSelector = [
  '.finder-item', '.finder-account-item', '.account-list-item', '.account-item',
  '[class*="finder-list"] [role="option"]', '[class*="account-list"] li',
  '[role="dialog"] [role="option"]', '[class*="account-switch"] [role="menuitem"]',
].join(',');
const avatarSelector = [
  '.side-bar-footer .account-info', '.side-bar-footer img.avatar', '.side-bar-footer img',
  '.side-bar-footer .avatar', '.sidebar-footer .account-info', 'header .account-info',
  'header img.avatar', '[aria-label="账号菜单"]', '[aria-label="帐号菜单"]',
].join(',');
const changeText = /^(?:切换(?:视[频頻]号|账号|帐号|身份)|更换(?:账号|帐号)|账号切换|帐号切换)$/;
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const logoutText = /^(?:退出登录|退出登陆|退出当前账号|退出当前帐号)$/;
const operatorText = /^(?:运营者|运营人员|我运营的(?:视频号)?|我是运营者)(?:\s*[（(]\s*\d+\s*[）)])?$/;
const adminText = /^(?:管理员|管理者|我管理的(?:视频号)?|我是管理员)(?:\s*[（(]\s*\d+\s*[）)])?$/;
const logoutPrompt = /退出(?:当前)?(?:视频号|登录|登陆|账号|帐号)|(?:确定|确认|是否).*退出/;
const unsafePrompt = /删除|丢失|未保存|桌面微信|退出微信|微信客户端|发表|提交/;

export function assistantPage(browser) {
  const pages = browser.contexts().flatMap(c=>c.pages()).filter(p=>new URL(p.url()).origin===origin);
  if (pages.length !== 1) throw new Error('请只保留一个视频号助手标签页');
  return pages[0];
}

function frames(page) {
  return page.frames().filter(f=>new URL(f.url(),origin).origin===origin ||
    (f.url()==='about:blank' || f.url()==='about:srcdoc') && f.parentFrame()===page.mainFrame());
}

export async function readIdentity(page) {
  return stableRead(page,()=>probeIdentity(page)).catch(()=> '');
}

async function probeIdentity(page) {
  return page.evaluate(async () => {
    if (location.origin !== 'https://channels.weixin.qq.com') throw Error('已离开视频号助手');
    const res = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', {
      method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({timestamp:String(Date.now()),_log_finder_uin:'',_log_finder_id:'',rawKeyBuff:'',pluginSessionId:null,scene:7,reqScene:7}),
      signal:AbortSignal.timeout(3500)
    });
    if (!res.ok) throw Error('未取得视频号登录状态');
    const body = await res.json();
    if (typeof body.errCode!=='number') throw Error('无法核对视频号登录状态');
    return body.errCode===0 ? body.data?.finderUser?.nickname || '' : '';
  });
}

// 授权回跳会重建主页面和登录 iframe。只重试读取，不能重复点退出或选号。
const navigationError=/execution context was destroyed|cannot find context|frame (?:was |has been )?detached|navigation interrupted/i;
async function stableRead(page, read) {
  for (let attempt=0;;attempt++) {
    try { return await read(); }
    catch (err) {
      if (attempt>=5 || page.isClosed() || !navigationError.test(err.message)) throw err;
      await pause(250);
    }
  }
}

export function assertNoPendingWork(page) {
  return stableRead(page,()=>checkPendingWork(page));
}

async function checkPendingWork(page) {
  for (const frame of page.frames()) {
    const pending=await frame.locator('input[type=file],textarea,[contenteditable=true],.post-create-wrap').evaluateAll(nodes=>
      nodes.some(n=>{
        if (n.type==='file') return n.files?.length;
        if (!n.classList.contains('post-create-wrap')) return (n.value||n.innerText||'').trim();
        // 微信接收文件后会清空 input，即使还没有填正文也属于未保存作品。
        const media=n.__vue__?.$data?.postMedia;
        return Number(media?.fileSize)>0 || media?.mediaId || media?.fileId || media?.url || media?.videoUrl ||
          [...n.querySelectorAll('.vertical-img-wrap .edit-btn,.upload video,[role=progressbar]')].some(el=>el.getClientRects().length) ||
          [...n.querySelectorAll('input[type=text]')].some(el=>el.value.trim());
      }));
    if (pending) throw new Error('请先处理发布页中未保存的作品');
  }
}

// 仅退出当前视频号助手网页，不调用微信客户端的退出命令，也不清除浏览器其他登录状态。
export async function logoutMismatch(page,target,{timeout=14000}={}) {
  const current=await stableRead(page,()=>probeIdentity(page));
  if (current===target) return 'matched';
  if (!current || !target) throw new Error('未确认当前视频号，未执行退出');
  await assertNoPendingWork(page);
  const until=Date.now()+timeout;
  let hovered=0,clicked=false,requested=false,confirmed=false,pickerSince=0;
  const handleDialog=async d=>{
    const accept=requested && !confirmed && d.type()==='confirm' &&
      logoutPrompt.test(d.message()) && !unsafePrompt.test(d.message());
    if (accept) confirmed=true;
    await (accept ? d.accept() : d.dismiss()).catch(()=>{});
  };
  // 每次轮询重新取 frame。动作标记在点击前置位，即便点击引发导航也只核对结果。
  const poll=async()=>{
    if (new URL(page.url()).origin!==origin) throw new Error('当前页面不是视频号助手，已停止退出');
    if (requested) {
      const login=/^\/login(?:[./]|$)/.test(new URL(page.url()).pathname) ||
        await page.getByText(/^(?:微信扫码登录|请使用微信扫码登录)$/).filter({visible:true}).count() ||
        await findQuickLogin(page) || await findPicker(page);
      if (login) {
        const actual=await probeIdentity(page);
        if (actual===target) return 'matched';
        if (!actual) return 'signed-out';
        if (actual!==current) throw Error('退出时视频号身份变化，已停止');
      }
      if (!confirmed) {
        for (const frame of frames(page)) {
          const prompt=frame.locator('dialog,[role=dialog],[role=alertdialog],.weui-desktop-dialog,.weui-dialog,.weui-desktop-dialog__wrp:not(:has(.weui-desktop-dialog))')
            .filter({visible:true,hasText:logoutPrompt});
          if (await prompt.count()!==1 || unsafePrompt.test(await prompt.innerText())) continue;
          const ok=prompt.getByText(/^(?:确定|确认|退出登录|确认退出|确定退出|立即退出|退出)$/).filter({visible:true});
          if (await ok.count()===1) {
            confirmed=true;
            await ok.click({timeout:1800});
            break;
          }
        }
      }
    } else {
      // 微信授权后可能已在选号页，此时接口仍返回默认昵称，页面没有可退出的后台。
      // 仅在没有登录后的头像/退出菜单且列表稳定可见时走选号分支。
      if (!hovered && !clicked && await isLoginPicker(page)) {
        if (!pickerSince) pickerSince=Date.now();
        if (Date.now()-pickerSince>=500) {
          await assertNoPendingWork(page);
          return 'picker';
        }
        return;
      }
      pickerSince=0;
      for (const frame of frames(page)) {
        const logout=frame.getByText(logoutText).filter({visible:true});
        if (await logout.count()===1) {
          const actual=await probeIdentity(page);
          if (actual===target) return 'matched';
          if (actual!==current) throw new Error('当前视频号身份变化，已停止退出');
          await assertNoPendingWork(page);
          requested=true;
          await logout.click({timeout:2200});
          break;
        }
        const avatar=frame.locator(avatarSelector).filter({visible:true}).first();
        if (clicked || !await avatar.count()) continue;
        if (!hovered) {
          await avatar.hover({timeout:1800});
          hovered=Date.now();
        } else if (Date.now()-hovered>600) {
          clicked=true;
          await avatar.click({timeout:1800});
        }
      }
    }
  };
  page.on('dialog',handleDialog);
  try {
    while (!page.isClosed() && Date.now()<until) {
      const state=await stableRead(page,poll);
      if (state) return state;
      await pause(250);
    }
    const step=requested ? '退出后未回到登录页' : hovered ? '头像菜单中未找到退出登录' : '未发现账号菜单或选号列表';
    throw new Error('未确认视频号助手已退出，'+step+'，请手动退出当前视频号后重试');
  } finally {
    page.off('dialog',handleDialog);
  }
}

async function isLoginPicker(page) {
  for (const frame of frames(page)) {
    if (await frame.locator(avatarSelector).filter({visible:true}).count() ||
        await frame.getByText(logoutText).filter({visible:true}).count()) return false;
  }
  return hasAccountPicker(page);
}

function rowsOf(page) {
  return stableRead(page,()=>readRows(page));
}

async function readRows(page) {
  const rows = [];
  for (const frame of frames(page)) {
    const locator = frame.locator(rowSelector).filter({visible:true});
    const items = await locator.evaluateAll((nodes,selector)=>nodes.map((el,i)=>{
      if (el.querySelector(selector)) return null;
      const lines = el.innerText.split(/\n/).map(s=>s.trim()).filter(Boolean);
      const role = lines.find(s=>/^(管理员|管理者|运营者|运营人员|超级管理员)$/.test(s));
      const name = el.querySelector('.nickname,.finder-name,.account-name,[class*="nick-name"]')?.innerText?.trim() ||
        lines.find(s=>s!==role && !/^(当前账号|当前帐号|当前登录|已登录|切换)$/.test(s));
      if (!name || (!role && !el.matches('.finder-item,.finder-account-item') &&
          !el.closest('[class*="account-list"],[class*="account-switch"],[class*="finder-list"],[role="dialog"]'))) return null;
      return {i,name,role:role||'',disabled:el.matches('[disabled],[aria-disabled="true"],.disabled')};
    }).filter(Boolean),rowSelector);
    for (const item of items) rows.push({...item,locator:locator.nth(item.i)});
  }
  return rows;
}

async function roleButton(page,text) {
  for (const frame of frames(page)) {
    const tabs=frame.getByText(text).filter({visible:true});
    // 列表里每个账号也可能显示“管理员”或“运营者”，先排除这些标签再判断唯一性。
    const indexes=await tabs.evaluateAll((nodes,sel)=>nodes.flatMap((el,i)=>!el.closest(sel) &&
      el.closest('[role=tab],[role=tablist],button,[class*="tab-item"],[class*="tabs"],.weui-desktop-tab__nav__item') ? [i] : []),rowSelector);
    if (indexes.length===1) return tabs.nth(indexes[0]);
  }
}

export function hasAccountPicker(page) {
  return stableRead(page,()=>findPicker(page));
}

async function findPicker(page) {
  if ((await rowsOf(page)).length) return true;
  return Boolean(await roleButton(page,operatorText) || await roleButton(page,adminText));
}

export function quickLoginButton(page) {
  return stableRead(page,()=>findQuickLogin(page));
}

async function findQuickLogin(page) {
  const trusted=frames(page);
  for (const frame of page.frames()) {
    if (!trusted.includes(frame) && new URL(frame.url(),origin).origin!=='https://open.weixin.qq.com') continue;
    const quick=frame.getByText(/^微信\s*快捷\s*登录$/).filter({visible:true});
    if (await quick.count()===1) return quick;
  }
}

export async function accountPanel(page,{open=true,timeout=10000,roleTab=null,target=''}={}) {
  const until = Date.now()+timeout;
  let hovered=0, clicked=false, opened=false, roleSelected=false;
  const poll=async()=>{
    if (roleTab && !roleSelected) {
      const tabs=await roleButton(page,roleTab);
      if (tabs) {
        const active=await tabs.getAttribute('aria-selected')==='true';
        roleSelected=true;
        if (!active) {
          await tabs.click({timeout:1600});
          await pause(350);
        }
      }
    }
    const rows = await rowsOf(page);
    if (!open || rows.length && (!target || rows.some(r=>r.name===target) || Date.now()>=until)) return rows;
    if (rows.length || roleSelected) return;
    for (const frame of frames(page)) {
      let change = frame.getByRole('button',{name:changeText}).filter({visible:true});
      if (!await change.count()) change = frame.getByText(changeText).filter({visible:true});
      if (!opened && await change.count()===1) {
        opened=true;
        await change.click({timeout:1600});
        break;
      }
      if (opened || clicked) continue;
      const avatar = frame.locator(avatarSelector).filter({visible:true}).first();
      if (!await avatar.count()) continue;
      if (!hovered) {
        await avatar.hover({timeout:1500});
        hovered=Date.now();
      } else if (Date.now()-hovered>650) {
        clicked=true;
        await avatar.click({timeout:1500});
      }
    }
  };
  do {
    const rows=await stableRead(page,poll);
    if (rows) return rows;
    await pause(250);
  } while (Date.now()<until);
  return [];
}

export async function chooseAccount(page,target,{timeout=11000,role=''}={}) {
  const operator=/^(运营者|运营人员)$/.test(role);
  const text=operator ? operatorText : adminText;
  let rows=await accountPanel(page,{timeout:role ? timeout : Math.min(timeout,3000),roleTab:role ? text : null,target});
  if (!role && !rows.some(r=>r.name===target)) {
    for (const tab of [adminText,operatorText]) {
      if (!await stableRead(page,()=>roleButton(page,tab))) continue;
      rows=await accountPanel(page,{timeout:Math.min(timeout,2600),roleTab:tab,target});
      if (rows.some(r=>r.name===target)) break;
    }
  }
  // 再读一次，避免懒加载的同名项和排序变化导致错选。
  if (rows.length) {
    await pause(350);
    rows=await rowsOf(page);
  }
  const matches=rows.filter(r=>r.name===target);
  if (matches.length>1) return 'ambiguous';
  if (!matches.length || matches[0].disabled) return 'missing';
  if (role && matches[0].role && operator!==/^(运营者|运营人员)$/.test(matches[0].role)) return 'wrong-role';
  try {
    return await selectOnce(page,matches[0].locator,target);
  } catch (err) {
    // 选号动作本身触发了回跳时，只允许由目标身份确认成功，不重放点击。
    if (!navigationError.test(err.message) || page.isClosed()) throw err;
    for (let i=0;i<3;i++) {
      await pause(400);
      if (await readIdentity(page)===target) return 'selected';
    }
    throw new Error('选号页面已重载，仍未确认目标视频号');
  }
}

async function selectOnce(page,row,target) {
  const exact = row.getByText(target,{exact:true}).filter({visible:true});
  if (await exact.count()===1) await exact.click({timeout:1800});
  else {
    const safe = await row.evaluate((el,name)=>{
      if (!el.innerText.split(/\n/).some(s=>s.trim()===name)) return false;
      el.click();
      return true;
    },target);
    if (!safe) return 'missing';
  }
  // 仅重读明确指向目标昵称的换号提示，不重放选号或确认点击。
  const findConfirmation=async()=>{
    for (const frame of frames(page)) {
      const dialog=frame.locator('[role="dialog"],.weui-desktop-dialog,.weui-dialog').filter({visible:true});
      if (await dialog.count()!==1) continue;
      const text=(await dialog.innerText({timeout:500})).trim();
      if (!/切换/.test(text) || /退出|删除|发表|丢失/.test(text)) continue;
      if (!['「'+target+'」','“'+target+'”','【'+target+'】'].some(s=>text.includes(s)) &&
          !text.split('\n').some(s=>s.trim()===target)) continue;
      const button=dialog.getByRole('button',{name:/^(确认切换|确定切换|切换|确定|确认)$/});
      if (await button.count()===1) return button;
    }
  };
  for (let i=0;i<5;i++) {
    await pause(200);
    const button=await stableRead(page,findConfirmation);
    if (button) {
      await button.click({timeout:1000});
      break;
    }
  }
  return 'selected';
}
