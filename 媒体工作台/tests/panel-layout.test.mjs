import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';

test('工作台 · 单页管理、三种状态、旧回执和窄屏布局', async t => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on('pageerror', e=> errors.push(e.message));
  const panel = path.resolve(import.meta.dirname, '../../.panel');
  const entries = Array.from({length:8},(_,i)=>({
    id:'待发布/测试'+i, title:'作品'+i+' · 很长的视频标题用于验证作品列表和右侧抽屉的排版'.repeat(2),
    state:'待发布',directory:'测试'+i,ready:false,cover34:null,cover43:null,
    videos:[{name:'很长的视频文件名用于验证抽屉.mp4',size:46802012}],missing:['3:4 竖封面'],
    parsedCopy:{title:'测试',body:'正文'},accounts:['抖音 @demoA','抖音 示例乙','微信视频号'].map(name=>({name,status:'未提交'})),
  }));
  entries[0].accounts[0].status=entries[0].accounts[1].status='不发布';
  entries[1].accounts[0].status='已发布';
  entries[1].accounts[2].status='不发布';
  entries[2].accounts[2].status='指定视频号 已发布';
  entries[3].accounts[0].status='已排期';
  entries[3].accounts[1].status='不发布';
  entries[4].accounts[0].status='已发布';
  entries[4].accounts[1].status='不发布';
  entries[6].state="已经发布";
  entries[6].id="已经发布/测试6";
  entries[7].accounts[0].status='审核中 · 2026-12-14 10:00';
  entries[7].accounts[1].status='已提交待核验 · 2026-12-14 10:01';
  let saved;
  await page.route('**/*',route=>{
    const pathname = new URL(route.request().url()).pathname;
    if(pathname==='/api/entry/status' && route.request().method()==='POST'){
      saved=route.request().postDataJSON();
      return route.fulfill({json:{ok:true}});
    }
    if (route.request().method() !== 'GET') {errors.push(pathname);return route.abort();}
    if (pathname==='/api/pool') return route.fulfill({json:{entries,wechatSwitch:true,publishPageLogin:true,requiredCovers:['34'],counts:{待发布:7,发布中:0,已经发布:1},slots:[],ready:0,
      upcoming:[],now:'2026-12-15T10:00:00+08:00',issues:[],quota:{suggestedSlots:[]}}});
    if (pathname==='/api/workbench/status') return route.fulfill({json:{installed:true,desktopReady:true,douyin:{ready:true}}});
    if (/^\/(panel\.css|panel\.js)?$/.test(pathname))
      return route.fulfill({path:path.join(panel,pathname==='/'?'index.html':pathname.slice(1))});
    return route.fulfill({status:404});
  });
  const click = selector=>page.locator(selector).click();
  const check = async (view,w)=>{
    const overflow = await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.queue,.work,.page-heading,.talk-card,dialog,.drawer-panels,.calendar,.filters,.metrics,.week-card')].filter(el=>el.clientWidth && el.scrollWidth > el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(overflow,[],view+' '+w+': '+JSON.stringify(overflow));
  };
  await page.goto('http://127.0.0.1:38180/#interaction');
  await page.click('[data-view=grid]');
  await page.locator('.work').first().waitFor();
  assert.equal(await page.locator('#library nav#tabs').count(),1);
  assert.equal(await page.locator('#work-count').textContent(),'8 条');
  const states=['待发布','发布中','已发布'];
  assert.equal(await page.locator('.work').count(),8);
  assert.deepEqual(await page.locator('#tabs button').evaluateAll(nodes=>nodes.map(el=>el.firstChild.textContent)),['全部',...states]);
  assert.equal(await page.locator('#interaction,#calendar,.tools,pre,.wb-log,.sidebar,.metrics').count(),0);
  await click('#platforms [data-platform=wechat]');
  assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部7','待发布5','发布中0','已发布2']);
  await click('[data-filter="已经发布"]');
  const titles=()=>page.locator('.work-title').evaluateAll(els=>els.map(el=>el.textContent.slice(0,3)));
  assert.deepEqual(await titles(),['作品2','作品6']);
  await click('#platforms [data-platform=douyin]');
  assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部7','待发布2','发布中3','已发布2']);
  assert.deepEqual(await titles(),['作品4','作品6']);
  const archived=page.locator('.work').filter({hasText:'作品6'});
  assert.equal(await archived.locator('.row-actions .primary').isDisabled(),true);
  await archived.locator('.work-summary').click();
  await click('[data-pane=publish]');
  assert.match(await page.locator('.publish-panel').innerText(),/已归档/);
  assert.equal(await page.locator('.publish-panel [data-task=publish]').count(),0);
  await click('#close');
  await click('[data-filter="发布中"]');
  assert.deepEqual(await page.locator('.work-title').evaluateAll(els=>els.map(el=>el.textContent.slice(0,3))),['作品1','作品3','作品7']);
  await click('[data-filter="待发布"]');
  assert.deepEqual(await titles(),['作品2','作品5']);
  await page.selectOption('#douyin-filter','抖音 示例乙');
  assert.deepEqual(await titles(),['作品1','作品2','作品5']);
  assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部5','待发布3','发布中1','已发布1']);
  await page.selectOption('#douyin-filter','抖音 @demoA');
  assert.deepEqual(await titles(),['作品2','作品5']);
  await click('[data-filter="已经发布"]');
  assert.deepEqual(await titles(),['作品1','作品4','作品6']);
  await page.locator('#search').fill('作品6');
  assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部1','待发布0','发布中0','已发布1']);
  await page.locator('#search').clear();
  for (const width of [320,375,790,1100]) {
    await page.setViewportSize({width,height:800});
    await check('抖音账号筛选',width);
  }
  await click('#platforms [data-platform=all]');
  await click('[data-filter="已经发布"]');
  assert.equal(await page.locator('.work').count(),1);
  assert.match(await page.locator('.work-title').innerText(),/^作品6/);
  assert.equal(await page.locator('#work-count').textContent(),'1 条');
  await click('[data-filter="全部"]');
  await page.locator('#search').fill('作品7');
  assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部1','待发布1','发布中0','已发布0']);
  assert.equal(await page.locator('.work').count(),1);
  await click('.work-summary');
  await click('.records summary');
  assert.deepEqual(await page.locator('.state-switcher button').allTextContents(),states);
  assert.equal(await page.locator('.records select').first().inputValue(),'');
  assert.match(await page.locator('.records select').first().innerText(),/发布中/);
  assert.doesNotMatch(await page.locator('.records').innerText(),/审核中/);
  assert.match(await page.locator('.records').innerText(),/已提交待核验/);
  await page.locator('.records textarea').fill('仅改备注');
  await click('.records .button');
  await page.getByText('已保存',{exact:true}).waitFor();
  assert.deepEqual(saved,{entryId:entries[7].id,title:entries[7].title,备注:'仅改备注'});
  await click('#close');
  await page.locator('#search').clear();
  for(const width of [360,390,768,1024,1160,1440]){
    await page.setViewportSize({width,height:850});
    await check('作品看板',width);
    await page.locator('.work-summary').first().click();
    await check('管理',width);
    await click('[data-pane=publish]');
    assert.equal(await page.locator('.publish-panel .primary').count(),0);
    await check('缺素材',width);
    await click('#close');
  }
  assert.deepEqual(errors,[]);
});

test('封面看板 · 悬停只播放一条，移开、筛选和打开管理时释放预览', async t => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const panel = path.resolve(import.meta.dirname, '../../.panel');
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  // 固定的 1 秒纯色测试片（VP8，32×48）。无图形加速时录制画布可能只有容器头。
  const clip=Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1Or'+
    'hBZUrmtTrIG7TbuMU6uEElTDZ1OsggEI7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'+
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmlSrX'+
    'sYMPQkBNgIRMYXZmV0GETGF2ZhZUrmvIrgEAAAAAAAA/14EBc8WIAAAAAAAAAAGcgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPj'+
    'g4QHc1lA4JCwgSC6gTCagQJVsIRVuYEBElTDZ6xzc6ljwItjxYgAAAAAAAAAAWfImEWjh0VOQ09ERVJEh4tMYXZjIGxpYnZw'+
    'eB9DtnVA5OeBAKO+gQAAgPACAJ0BKiAAMAAARwiFhYiFhIgCAgJ1qgP4AgeRq50KAP7/TRL//FhX8WFfxYV/8WFf/PzO7cX8'+
    '5gCjlYEAfQCxAQAFEKwAGAAYWC/0AAiIAKOVgQD6ALEBAAUQrAAYABhYL/QACIgAo5WBAXcAsQEABRCsABgAGFgv9AAIiACj'+
    'lYEB9ACxAQAFEKwAGAAYWC/0AAiIAKOVgQJxALEBAAUQrAAYABhYL/QACIgAo5WBAu4AsQEABRCsABgAGFgv9AAIiACjlYED'+
    'awCxAQAFEBAUYABhYL/QACIgAA==','base64');
  const entries = ['待发布','发布中','已经发布'].map((state,i)=>({
    id:state+'/测试',state,title:'作品'+i,directory:'测试',ready:true,missing:[],accounts:[],
    cover:{url:'/cover.svg'},videos:[{name:'测试.webm',url:'/video'+i,size:clip.length}]
  }));
  const requested = [];
  await page.route('**/*',route=>{
    const {pathname} = new URL(route.request().url());
    if(route.request().method()!=='GET'){errors.push(pathname);return route.abort();}
    if(pathname==='/api/pool') return route.fulfill({json:{entries,wechatSwitch:true,publishPageLogin:true,requiredCovers:['34'],counts:{待发布:1,发布中:1,已经发布:1}}});
    if(pathname==='/api/workbench/status') return route.fulfill({json:{installed:true,accounts:['测试账号']}});
    if(pathname==='/cover.svg') return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="90" height="120"/>'});
    if(pathname.startsWith('/video')){
      requested.push(pathname);
      if(pathname==='/video2') return route.fulfill({status:404});
      return route.fulfill({contentType:'video/webm',body:Buffer.from(clip)});
    }
    if(/^\/(panel\.css|panel\.js)?$/.test(pathname))
      return route.fulfill({path:path.join(panel,pathname==='/'?'index.html':pathname.slice(1))});
    return route.fulfill({status:404});
  });
  await page.goto('http://127.0.0.1:38180/');
  await page.click('[data-view=grid]');
  const first = page.locator('.work').first();
  const actions = first.locator('.row-actions');
  await first.waitFor();
  assert.equal(await actions.evaluate(el=>getComputedStyle(el).opacity),'0');
  assert.deepEqual(requested,[]);
  await first.locator('.thumb').hover();
  await page.waitForFunction(()=>document.querySelector('.preview.playing')?.currentTime>0);
  assert.equal(await first.locator('video').evaluate(v=>v.muted && v.loop && !v.paused),true);
  assert.deepEqual([...new Set(requested)],['/video0']);
  await actions.getByText('管理').hover();
  await actions.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
  assert.equal(await actions.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.equal(await first.locator('video').count(),1);
  await page.locator('.work').nth(1).hover();
  await page.locator('.work').nth(1).locator('.playing').waitFor();
  assert.equal(await page.locator('video').count(),1);
  await page.mouse.move(0,0);
  assert.equal(await page.locator('video').count(),0);
  await first.hover();
  await first.locator('.playing').waitFor();
  await actions.getByText('管理').click();
  assert.equal(await page.locator('video').count(),0);
  await page.locator('#close').click();
  await first.hover();
  await first.locator('.playing').waitFor();
  await page.locator('[data-filter="已经发布"]').evaluate(el=>el.click());
  assert.equal(await page.locator('video').count(),0);
  await first.hover();
  await page.waitForTimeout(450);
  assert.ok(requested.includes('/video2'));
  assert.equal(await page.locator('video').count(),0);
  assert.ok(await first.locator('.thumb img').isVisible());
  assert.ok(await actions.getByText('发布').isDisabled());
  await page.mouse.move(0,0);
  await page.setViewportSize({width:375,height:800});
  assert.equal(await actions.evaluate(el=>getComputedStyle(el).opacity),'1');
  assert.deepEqual(errors,[]);
});
