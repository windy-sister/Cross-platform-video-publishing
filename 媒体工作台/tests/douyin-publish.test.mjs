import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {MANAGE_URL,UPLOAD_URL,assertCreatorReady,verifyCreatorName,checkDuplicate,checkAccount,fillCopy,appendTopics,verifyCopy,verifyForm,submitButton,videoInput,setLocalVideoFile} from '../../.panel/douyin_publish.mjs';

async function offline(t,url) {
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  t.after(()=>browser.close());
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  await page.route('**/*',route=>route.request().url()===url ?
    route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><main></main>'}) : route.abort());
  await page.goto(url);
  return page;
}

test('查重区分后台监听器、可见验证和主页面跳转，验证时禁止搜索',async t=>{
  const page=await offline(t,MANAGE_URL);
  await page.setContent('<iframe hidden src="/community_security/v2/general_appeal/listener"></iframe><input placeholder="搜索作品">');
  await assertCreatorReady(page);
  await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<div role="dialog">请完成安全验证</div>'));
  await assert.rejects(checkDuplicate(page,'示例标题'),/安全验证/);
  assert.equal(await page.locator('input').inputValue(),'');
  await page.evaluate(()=>{document.querySelector('[role=dialog]').remove();history.pushState({},'','/community_security/v2/general_appeal/listener');});
  await assert.rejects(checkDuplicate(page,'示例标题'),/安全验证/);
});

test('管理页没有昵称时只读取同一会话首页账号按钮，拒绝简介中的目标昵称',async t=>{
  const page=await offline(t,MANAGE_URL);
  await page.context().route('**/*',route=>route.fulfill({contentType:'text/html',body:
    '<meta charset="utf-8"><button class="account-trigger-xyz"><span class="name-demo">示例乙</span></button><p>示例甲</p>'}));
  assert.equal(await verifyCreatorName(page,'','抖音 示例乙'),'示例乙');
  await assert.rejects(verifyCreatorName(page,'','抖音 示例甲'),/账号不匹配/);
  assert.equal(page.context().pages().length,1);
});

test('抖音查重等待延迟出现的搜索框，排除全局搜索、过期结果和错误页',async t=>{
  const page=await offline(t,MANAGE_URL);
  const title='马自达MX-5 RF约13秒开篷，硬顶藏哪儿？';
  const opts={settle:50,timeout:1600};
  await page.setContent('<header><input placeholder="搜索"></header><main>内容管理<div id="list">暂无作品</div></main>');
  await page.evaluate(()=>{
    setTimeout(()=>{
      const input=document.createElement('input');
      input.placeholder='请输入作品标题搜索';
      document.querySelector('main').prepend(input);
      input.onkeydown=e=>{
        if(e.key!=='Enter') return;
        const list=document.querySelector('#list');
        list.textContent='加载中';
        setTimeout(()=>list.textContent=window.output||'未找到相关作品',450);
      };
    },400);
  });
  assert.equal((await checkDuplicate(page,title,opts)).count,0);
  assert.equal(await page.locator('header input').inputValue(),'');
  await page.evaluate(s=>window.output=s+' 正文 #汽车',title);
  assert.equal((await checkDuplicate(page,title,opts)).count,1);
  assert.equal((await checkDuplicate(page,title,{...opts,verify:true})).count,1);
  await page.evaluate(s=>window.output=s.slice(0,12)+'另一条作品',title);
  await assert.rejects(checkDuplicate(page,title,{...opts,verify:true,timeout:780}),/无法查重/);
  await page.evaluate(()=>window.output='网络异常');
  await assert.rejects(checkDuplicate(page,title,{...opts,timeout:780}),/无法查重/);
  await page.setContent('<header><input placeholder="搜索"></header>');
  await assert.rejects(checkDuplicate(page,title,{...opts,timeout:350}),/搜索框/);
  await page.evaluate(()=>history.pushState({},'','/creator-micro/content/post/video'));
  await assert.rejects(checkDuplicate(page,title,opts),/管理页未就绪/);
});

test('抖音新版作品管理 · 五条非同名结果、分页、重复作品和不完整列表',async t=>{
  const page=await offline(t,MANAGE_URL);
  const title='示例汽车9，测试转向系统如何工作？';
  const related=['保时捷Taycan前桥一个挡','显卡与深度学习','小米澎程N70','四驱值不值','领克900L'];
  const card=text=>'<article class="creator-work-card-test"><button class="creator-work-card__title-test">'+text+'</button></article>';
  const list=(names,tail='没有更多作品')=>names.map(card).join('')+
    '<div class="load-more-test"><div class="loading-text-test">'+tail+'</div></div>';
  async function setup(result) {
    await page.setContent('<aside>加载中…</aside><div class="manage-v2-card-test">'+
      '<input placeholder="搜索作品标题、正文"><div class="manage-v2-list-test">'+list(['初始作品'])+'</div></div>');
    await page.evaluate(result=>{
      document.querySelector('input').onkeydown=e=>{
        if (e.key!=='Enter') return;
        document.querySelector('.manage-v2-list-test').innerHTML=result;
      };
    },result);
  }
  const opts={settle:20,timeout:950};
  await setup(list(related));
  const found=await checkDuplicate(page,title,opts);
  assert.equal(found.count,0);
  assert.equal(found.scanned,5);
  await setup('<div>暂无相关作品</div>');
  assert.equal((await checkDuplicate(page,title,opts)).count,0);
  await setup('<div>没有“'+title.slice(0,12)+'”相关作品</div>');
  assert.equal((await checkDuplicate(page,title,opts)).count,0);
  await setup('<div>加载中...</div>'+list(related));
  await page.evaluate(next=>{
    document.querySelector('input').addEventListener('keydown',e=>{
      if (e.key==='Enter') setTimeout(()=>{
        document.querySelector('.manage-v2-list-test').innerHTML=next;
      },500);
    });
  },list([title]));
  assert.equal((await checkDuplicate(page,title,{...opts,timeout:2000})).count,1);
  await setup(list([...related,title+' 正文 #汽车']));
  assert.equal((await checkDuplicate(page,title,opts)).count,1);
  await setup(list([title+' 正文 #汽车'],'加载中…'));
  assert.equal((await checkDuplicate(page,title,{...opts,verify:true})).count,1);
  await setup('<div style="height:1800px"></div>'+list(related,'加载中…'));
  await page.evaluate(next=>{
    window.onscroll=()=>{
      if (window.scrollY) document.querySelector('.manage-v2-list-test').innerHTML=next;
    };
  },list([...related,title]));
  assert.equal((await checkDuplicate(page,title,{...opts,timeout:2800})).count,1);
  await page.evaluate(()=>{window.onscroll=null;});
  for (const html of [
    list(['初始作品']),list([]),list(related,'加载中…'),list(related,''),
    '<article>标题未渲染</article>'+list(related),
    '<div>加载中...</div>'+list(related),
    '<div role="progressbar">加载中</div>'+list(related),
    '网络异常'+list(related)
  ]) {
    await setup(html);
    await assert.rejects(checkDuplicate(page,title,{...opts,timeout:640}),/无法查重/);
  }
});

test('批量发布逐条替换标题正文，粘贴和键盘输入均回读，重建编辑器后追加话题',async t=>{
  const page=await offline(t,UPLOAD_URL);
  const job={title:'示例汽车9，测试转向系统如何工作？',desc:'离车泊入演示。\n看看前轮如何回正。',tags:['示例汽车9','#线控转向','3Q智能']};
  await page.setContent('<input placeholder="填写作品标题，为作品获得更多流量" value="文件名">'+
    '<div id=other contenteditable=true>不相关内容</div><div class="publish-mention-wrapper-test">'+
    '<div contenteditable=true class="zone-container editor-kit-container editor-comp-publish"><div class="ace-line">旧文案</div></div></div>');
  const editor=page.locator('.editor-comp-publish');
  await editor.evaluate(el=>el.onpaste=e=>{
    e.preventDefault();
    el.innerText=e.clipboardData.getData('text/plain');
    window.pasted=el.innerText;
  });
  await fillCopy(page,job);
  assert.equal(await page.evaluate(()=>window.pasted),job.desc);
  await editor.evaluate(el=>el.replaceWith(el.cloneNode(true)));
  await appendTopics(page,job);
  await verifyCopy(page,job);
  assert.equal(await page.locator('#other').innerText(),'不相关内容');
  const next={title:'下一条独立标题',desc:'下一条正文，保持空格 3Q 智能。',tags:[]};
  await fillCopy(page,next);
  await verifyCopy(page,next);
  assert.equal(await editor.innerText(),next.desc);
  await editor.evaluate(el=>el.innerText='内容已变化');
  await assert.rejects(appendTopics(page,{...next,tags:['话题']}),/简介或话题/);
  await page.locator('input').evaluate(el=>el.maxLength=3);
  await assert.rejects(fillCopy(page,next),/标题未能准确写入/);
  await editor.evaluate(el=>el.className='');
  await assert.rejects(fillCopy(page,next),/正文编辑器/);
});

test('抖音账号、文案、话题、定时时间及禁用按钮复核，模拟提交只触发一次',async t=>{
  const page=await offline(t,UPLOAD_URL);
  await page.setContent('<input type=file accept=".png,.jpg"><input type=file accept="image/*">');
  await assert.rejects(videoInput(page,350),/视频上传控件/);
  await page.evaluate(()=>setTimeout(()=>document.body.insertAdjacentHTML('beforeend','<input type=file hidden accept=".MP4">'),120));
  assert.equal(await (await videoInput(page,1500)).getAttribute('accept'),'.MP4');
  // 验证经 CDP 直接注入本机视频路径（绕过 Playwright connectOverCDP 的 50MB 限制）
  const dir=mkdtempSync(path.join(tmpdir(),'dy-cdp-file-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const sample=path.join(dir,'测试大视频.mp4');
  writeFileSync(sample,Buffer.alloc(32));
  const cdp=await page.context().newCDPSession(page);
  await setLocalVideoFile(cdp,sample);
  assert.equal(await page.locator('input[accept=".MP4"]').evaluate(el=>el.files[0]?.name),'测试大视频.mp4');
  checkAccount('demoA','抖音 @demoA');
  assert.throws(()=>checkAccount('demoA2','抖音 @demoA'),/不匹配/);
  await page.setContent('<input placeholder="填写作品标题" value="测试标题"><div class="editor-comp-publish" contenteditable="true">正文<br>#话题</div>'+
    '<input placeholder="日期和时间" value="2027-01-01 12:00"><button disabled onclick="window.clicks=(window.clicks||0)+1">发布</button>');
  const job={title:'测试标题',desc:'正文',tags:['话题'],schedule:'2027-01-01 12:00'};
  await verifyForm(page,job);
  const strict={...job,aiDeclaration:true};
  await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend',
    '<div contenteditable=true><span>内容由AI生成</span></div><div role=listbox><span>内容由AI生成</span></div>'));
  await assert.rejects(verifyForm(page,strict),/未确认选中/);
  await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<div>自主声明<span>内容由 AI 生成</span></div>'));
  await verifyForm(page,strict);
  for (const diff of [{title:'错误'},{tags:['其他']},{desc:'其他'},{schedule:'2027-01-01 12:30'}]) {
    await assert.rejects(verifyForm(page,{...job,...diff}),/停止提交/);
  }
  let attempts=0;
  await assert.rejects(submitButton(page,()=>attempts++),/已停止提交/);
  assert.equal(attempts,0);
  await page.locator('button').evaluate(el=>el.disabled=false);
  await assert.rejects(submitButton(page,()=>{throw new Error('已有提交记录');}),/已有提交记录/);
  await submitButton(page,()=>attempts++);
  assert.equal(attempts,1);
  assert.equal(await page.evaluate(()=>window.clicks),1);
});
