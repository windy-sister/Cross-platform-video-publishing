import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';

const panel=path.resolve(import.meta.dirname,'../../.panel');
const targets=[{key:'a',label:'抖音 @A'},{key:'b',label:'抖音 B'}];
const wx='微信视频号';
const stamp='2026-12-19'; // 周六
const entry=i=>({
  name:'作品'+i,id:'待发布/作品'+i,title:'作品'+i,directory:'作品'+i,state:'待发布',ready:true,missing:[],
  videos:[{name:'成片'+i+'.mp4',size:300}],cover34:{sha256:'hash'+i,url:'/cover.png'},
  parsedCopy:{body:'正文',warnings:[]},accounts:[...targets.map(x=>x.label),wx].map(name=>({name,status:'未提交'}))
});

async function setup(t,entries,fail=0,holdFirst=false) {
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:760}});
  page.setDefaultTimeout(4500);
  const calls=[],errors=[];
  let run,hold=holdFirst;
  page.on('pageerror',err=>errors.push(err.message));
  t.after(()=>assert.deepEqual(errors,[]));
  const pool={entries,issues:[],now:stamp+'T05:00:00+08:00',wechatSwitch:true,requiredCovers:['34']};
  await page.route('**/*',route=>{
    const req=route.request();
    const url=new URL(req.url()).pathname;
    const json=data=>route.fulfill({json:data});
    if (url==='/api/pool') return json(pool);
    if (url==='/api/workbench/status') return json({installed:true,accounts:['运营甲','运营乙'],
      douyin:{ready:true,accounts:targets},activeRun:hold && run ? {...run,status:'running',ledgerSynced:false} : run});
    if (url==='/api/workbench/publish'||url==='/api/douyin/publish') {
      const data=req.postDataJSON();
      calls.push(data);
      const item=entries.find(e=>e.id===data.entryId);
      const dy=targets.find(x=>x.key===data.accountKey);
      const failed=calls.length===fail;
      run={id:'run'+calls.length,entryId:data.entryId,status:failed?'needs_verify':'completed',
        action:dy?'douyin-publish':'publish',account:dy?.label||data.account,schedule:data.schedule,
        ledgerSynced:!failed,dryRun:false};
      if (!failed) {
        item.accounts.find(a=>a.name===(dy?.label||wx)).status=(dy?'':data.account+' ')+'已排期 · '+data.schedule+'（北京时间）';
        item.state='发布中';
        item.id=item.state+'/'+item.name;
      }
      return json({id:run.id,status:'running'});
    }
    if (['/','/panel.css','/panel.js'].includes(url)) return route.fulfill({path:path.join(panel,url==='/'?'index.html':url.slice(1))});
    return route.fulfill({status:404});
  });
  await page.goto('http://127.0.0.1:38180/');
  await page.click('#batch-start');
  await page.locator('#batch-filter').waitFor();
  return {page,calls,pool,release:()=>{hold=false;}};
}
async function preview(page,filter) {
  if (filter) await page.selectOption('#batch-filter',filter);
  await page.click('#archive-all');
  await page.click('#archive-submit');
  await page.locator('#batch-dialog[open]').waitFor();
  return page.locator('#batch-plan time').allTextContents();
}

test('按抖音账号筛选 · 两号进度不同，单条、批量和归档均使用当前筛选',async t=>{
  const entries=[0,1,2,3].map(entry);
  entries[0].accounts[0].status='已发布';
  entries[1].accounts[1].status='不发布';
  entries[2].state='已经发布';
  entries[2].id='已经发布/作品2';
  entries[3].accounts[1].status='已排期 · 2026-12-21 21:00';
  const {page,calls}=await setup(t,entries);
  await page.click('#archive-cancel');
  await page.click('#platforms [data-platform=douyin]');
  await page.click('[data-filter="发布中"]');
  assert.deepEqual(await page.locator('.work-title').allTextContents(),['作品0','作品3']);
  await page.selectOption('#douyin-filter','抖音 B');
  await page.click('[data-filter="待发布"]');
  assert.deepEqual(await page.locator('.work-title').allTextContents(),['作品0']);
  await page.locator('.work .row-actions .primary').focus();
  await page.locator('.work .row-actions .primary').click();
  assert.deepEqual(await page.getByLabel('发布账号').locator('option').allTextContents(),['抖音 B']);
  await page.click('#close');
  await page.click('#batch-start');
  await page.locator('#batch-filter').waitFor();
  assert.equal(await page.inputValue('#batch-filter'),'dy/b');
  assert.equal(await page.locator('.archive-pick').count(),1);
  await page.click('#archive-cancel');
  await page.click('#archive-start');
  await page.click('#archive-all');
  assert.deepEqual(await page.locator('.archive-pick input:checked').evaluateAll(inputs=>inputs.map(i=>i.value)),['待发布/作品0']);
  await page.selectOption('#douyin-filter','抖音 @A');
  assert.equal(await page.locator('.archive-pick input:checked').count(),0);
  assert.equal(await page.isDisabled('#archive-submit'),true);
  assert.equal(calls.length,0);
});

test('单账号批量 · 周末三档、第四条跨天、排除已提交和不发布、核对回执后继续',async t=>{
  const entries=Array.from({length:7},(_,i)=>entry(i));
  entries[4].accounts[0].status='不发布';
  entries[5].accounts[0].status='已提交待核验';
  entries[6].accounts[0].status='已发布 · 2026-12-18 12:00';
  const {page,calls}=await setup(t,entries);
  assert.deepEqual(await preview(page,'dy/a'),['12-19 08:00','12-19 14:30','12-19 21:00','12-20 08:00']);
  assert.equal(calls.length,0);
  for (const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:760});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.queue,.filters,.archive-bar,#batch-dialog,.batch-choice,#batch-plan')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className||el.id)),[]);
  }
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已确认排期 4 / 4'}).waitFor();
  assert.deepEqual(calls.map(c=>c.schedule),['2026-12-19 08:00','2026-12-19 14:30','2026-12-19 21:00','2026-12-20 08:00']);
  assert.ok(calls.every((c,i)=>c.accountKey==='a'&&c.strictAiDeclaration&&c.aiDeclaration&&c.coverHashes['34']==='hash'+i&&c.videoFile==='成片'+i+'.mp4'));
});

test('混合批量 · 各账号同档、已排期和六小时间隔、异常回执停止',async t=>{
  const entries=[0,1,2,3,4,5].map(entry);
  entries[5].accounts[0].status='已排期 · 2026-12-19 09:00';
  entries[5].accounts[2].status='运营甲 已排期 · 2026-12-19 08:00';
  entries[5].state='已经发布';
  const {page,calls}=await setup(t,entries,2);
  await preview(page);
  assert.equal(await page.isDisabled('#batch-confirm'),true);
  const selects=page.locator('.batch-choice select');
  for (const [i,name] of ['dy/a','dy/b','wx/运营甲','wx/运营乙','dy/a'].entries()) await selects.nth(i).selectOption(name);
  assert.deepEqual(await page.locator('#batch-plan time').allTextContents(),
    ['12-19 21:00','12-19 08:00','12-19 14:30','12-19 08:00','12-20 08:00']);
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'后续已停止'}).waitFor();
  assert.equal(calls.length,2);
  assert.match(await page.locator('#batch-result').innerText(),/核对结果/);
});

test('视频号批量 · 账号范围、指定日期、每天最多三条及文案变更保护',async t=>{
  const entries=[0,1,2,3,4].map(entry);
  entries[3].suggestedWechat='运营乙';
  entries[4].accounts[2].status='运营甲 已发布 · 2026-12-20 10:00';
  const {page,calls}=await setup(t,entries);
  await preview(page,'wx/运营甲');
  await page.fill('#batch-date','2026-12-20');
  await page.dispatchEvent('#batch-date','change');
  assert.deepEqual(await page.locator('#batch-plan time').allTextContents(),['12-20 08:00','12-20 14:30','12-21 08:00']);
  entries[2].copy='更换文案';
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已变化'}).waitFor();
  assert.equal(calls.length,0);
  await page.click('#batch-start');
  await preview(page,'wx/运营甲');
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已确认排期 3 / 3'}).waitFor();
  assert.ok(calls.every(c=>c.mode==='publish' && c.account==='运营甲' && c.schedule));
  assert.deepEqual(calls.map(c=>c.keepWechatOpen),[true,true,false]);
});

test('混合批量只保留视频号窗口至最后一条视频号，跨账号仍传递各自目标',async t=>{
  const {page,calls}=await setup(t,[0,1,2,3].map(entry));
  await preview(page);
  const selects=page.locator('.batch-choice select');
  for (const [i,name] of ['wx/运营甲','dy/a','wx/运营乙','dy/b'].entries()) await selects.nth(i).selectOption(name);
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已确认排期 4 / 4'}).waitFor();
  assert.deepEqual(calls.map(c=>[c.account||c.accountKey,c.keepWechatOpen]),
    [['运营甲',true],['a',undefined],['运营乙',false],['b',undefined]]);
});

test('两个抖音账号独立使用三档，停止后续不撤回正在处理的一条',async t=>{
  const {page,calls,release}=await setup(t,Array.from({length:8},(_,i)=>entry(i)),0,true);
  await preview(page);
  const selects=page.locator('.batch-choice select');
  for (let i=0;i<8;i++) await selects.nth(i).selectOption(i%2?'dy/b':'dy/a');
  assert.deepEqual(await page.locator('#batch-plan time').allTextContents(),
    ['12-19 08:00','12-19 14:30','12-19 21:00','12-20 08:00'].flatMap(s=>[s,s]));
  await page.click('#batch-confirm');
  await page.locator('#wb-banner').filter({hasText:'检查账号'}).waitFor();
  await page.click('#batch-result button');
  release();
  await page.locator('#batch-result').filter({hasText:'已确认排期 1 / 8'}).waitFor();
  assert.equal(calls.length,1);
});

test('批量排期支持修改具体时间与默认档期，异常时间拦截且可恢复自动',async t=>{
  const entries=[0,1,2].map(entry);
  const {page,calls}=await setup(t,entries);
  assert.deepEqual(await preview(page,'dy/a'),['12-19 08:00','12-19 14:30','12-19 21:00']);
  // 1. 修改默认档期第一档为 09:15，自动排期立即同步更新
  const slotInputs=page.locator('#batch-times .batch-slot-input');
  await slotInputs.nth(0).fill('09:15');
  await slotInputs.nth(0).dispatchEvent('change');
  assert.deepEqual(await page.locator('#batch-plan time').allTextContents(),['12-19 09:15','12-19 21:00','12-20 09:15']);
  // 2. 单独修改第 2 条的具体时间为 2026-12-19 16:45（距第 1 条 > 6h，且不影响第 1 条自定义外档期）
  const rowInputs=page.locator('#batch-plan .batch-time-input');
  await rowInputs.nth(1).fill('2026-12-19T16:45');
  await rowInputs.nth(1).dispatchEvent('change');
  assert.equal(await page.locator('#batch-plan time').nth(1).textContent(),'12-19 16:45');
  assert.equal(await page.isDisabled('#batch-confirm'),false);
  // 3. 将第 3 条改为过近时间（距 now 仅 1 小时）应拦截确认按钮
  await rowInputs.nth(2).fill('2026-12-19T06:00');
  await rowInputs.nth(2).dispatchEvent('change');
  assert.equal(await page.isDisabled('#batch-confirm'),true);
  assert.match(await page.locator('#batch-plan .batch-row-msg').nth(2).innerText(),/2 小时 5 分钟/);
  // 4. 点击第 3 条「恢复自动」应恢复合法排期并允许提交
  await page.locator('#batch-plan .batch-time-edit button').nth(2).click();
  assert.equal(await page.isDisabled('#batch-confirm'),false);
  // 5. 窄屏与宽屏下无横向溢出
  for (const width of [320,375,768,1280]) {
    await page.setViewportSize({width,height:760});
    assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#batch-dialog,.batch-choice,.batch-time-edit,#batch-times,#batch-plan')].filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className||el.id)),[]);
  }
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已确认排期 3 / 3'}).waitFor();
  assert.equal(calls[0].schedule,'2026-12-19 09:15');
  assert.equal(calls[1].schedule,'2026-12-19 16:45');
  assert.equal(calls[2].schedule,'2026-12-20 09:15');
});
