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

async function setup(t,entries,fail=0,holdFirst=false,auto=false,failure={status:'needs_verify'},accountGroups) {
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
    if (url==='/api/workbench/status') return json({installed:true,accounts:['运营甲','运营乙'],accountGroups,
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
      if (failed) Object.assign(run,failure);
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
  await page.click('[data-view=grid]');
  if (auto) {
    await page.locator('#auto-start').waitFor();
    return {page,calls,pool,release:()=>{hold=false;}};
  }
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

for (const auto of [true,false]) test((auto?'全池':'手动批量')+'按入池时间排期，不受修改和展示顺序影响',async t=>{
  const items=[3,2,1].map(i=>{
    const item={...entry(i),uploadedAt:1000+i,modified:2000+i};
    item.accounts[1].status=item.accounts[2].status='不发布';
    return item;
  });
  const {page,calls}=await setup(t,items,0,false,true);
  await page.setViewportSize({width:1360,height:810});
  assert.equal(await page.locator('.work-title').first().innerText(),'作品1');
  await page.selectOption('#sort-select','modified');
  assert.equal(await page.locator('.work-title').first().innerText(),'作品3');
  if (auto) await page.click('#auto-start');
  else {
    await page.click('#batch-start');
    await preview(page,'dy/a');
    await page.click('#batch-confirm');
  }
  await page.locator('#batch-result').filter({hasText:'已确认排期 3 / 3'}).waitFor({timeout:9500});
  assert.deepEqual(calls.map(c=>c.videoFile),['成片1.mp4','成片2.mp4','成片3.mp4']);
  assert.deepEqual(calls.map(c=>c.schedule),['08:00','14:30','21:00'].map(s=>stamp+' '+s));
});

test('标注光标跟随鼠标，选取发布按钮只复制修改要求，Esc 退出',async t=>{
  const {page,calls}=await setup(t,[pairedEntry(0)],0,false,true);
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.testNote=value}}));
  await page.click('#mark-open');
  const box=await page.locator('#auto-start').boundingBox();
  const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
  await page.mouse.move(x,y);
  await page.locator('#auto-start.marked').waitFor();
  const pin=await page.locator('#mark-pin').boundingBox();
  assert.equal(pin.x+pin.width/2,x);
  assert.equal(pin.y+pin.height/2,y);
  await page.mouse.click(x,y);
  await page.fill('#mark-note','调整按钮宽度');
  await page.click('#mark-form button');
  await page.waitForSelector('#mark-surface',{state:'detached'});
  assert.match(await page.evaluate(()=>window.testNote),/#auto-start.*\n调整按钮宽度/);
  await page.click('#mark-open');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#mark-pin'),false);
  assert.deepEqual(calls,[]);
});

const pairs=[
  {tier:'一级号',douyin:'a',wechat:'运营甲',available:true},
  {tier:'二级号',douyin:'b',wechat:'运营乙',available:true},
];
function pairedEntry(i) {
  const item=entry(i);
  item.accounts[1-i].status='不发布';
  item.accounts[2].status=pairs[i].wechat+' 未提交';
  item.suggestedWechat=pairs[i].wechat;
  return item;
}
test('一级与二级各用一份素材，四个账号独立提交，未分配作品不参与',async t=>{
  const {page,calls}=await setup(t,[pairedEntry(0),pairedEntry(1),entry(2)],0,false,true,undefined,pairs);
  assert.match(await page.innerText('#auto-total'),/2 部作品 · 4 个账号/);
  await page.click('#groups-open');
  assert.deepEqual(await page.locator('#groups-list select').evaluateAll(nodes=>nodes.map(n=>n.value)),['a','运营甲','b','运营乙']);
  await page.click('#groups-close');
  await page.click('#upload-open');
  await page.selectOption('#up-group','二级号');
  assert.ok(await page.isHidden('#up-wechat'));
  assert.ok(await page.isHidden('#up-douyin-list'));
  await page.selectOption('#up-group','');
  assert.ok(await page.isVisible('#up-wechat'));
  await page.click('#upload-close');
  await page.selectOption('#tier-filter','一级号');
  assert.equal(await page.locator('#works .work').count(),1);
  assert.match(await page.innerText('#auto-total'),/一级号排期 · 1 部作品 · 2 个账号/);
  await page.click('#auto-toggle');
  assert.match(await page.innerText('#auto-rows'),/运营甲/);
  assert.doesNotMatch(await page.innerText('#auto-rows'),/运营乙/);
  await page.selectOption('#tier-filter','');
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'已确认排期 4 / 4'}).waitFor({timeout:9500});
  assert.deepEqual(calls.map(c=>[c.videoFile,c.accountKey||c.account]),[
    ['成片0.mp4','a'],['成片0.mp4','运营甲'],['成片1.mp4','b'],['成片1.mp4','运营乙']
  ]);
  assert.ok(await page.isDisabled('#auto-start'));
});

test('手动批量预览按分组展开两端，每个账号只提交一次',async t=>{
  const {page,calls}=await setup(t,[pairedEntry(0),pairedEntry(1)],0,false,false,undefined,pairs);
  const times=await preview(page);
  assert.equal(times.length,4);
  assert.deepEqual(await page.locator('#batch-plan .batch-file').allTextContents(),
    ['一级号 · 抖音 @A','一级号 · 视频号 · 运营甲','二级号 · 抖音 B','二级号 · 视频号 · 运营乙']);
  await page.click('#batch-confirm');
  await page.locator('#batch-result').filter({hasText:'已确认排期 4 / 4'}).waitFor({timeout:9500});
  assert.deepEqual(calls.map(c=>c.accountKey||c.account),['a','运营甲','b','运营乙']);
});

test('管理分配级别只更新台账，不启动发布',async t=>{
  const item=entry(0);
  const {page,calls}=await setup(t,[item],0,false,true,undefined,pairs);
  let assignment;
  await page.route('**/api/entry/tier',route=>{
    assignment=route.request().postDataJSON();
    Object.assign(item,pairedEntry(0));
    return route.fulfill({json:{ok:true}});
  });
  await page.locator('.row-actions button').last().click();
  await page.selectOption('.entry-tier select','一级号');
  await page.click('.entry-tier button');
  await page.locator('#auto-total').filter({hasText:'1 部作品 · 2 个账号'}).waitFor();
  assert.equal(assignment.expectedDouyin,'a');
  assert.equal(assignment.expectedWechat,'运营甲');
  assert.equal(assignment.accountTier,'一级号');
  assert.deepEqual(calls,[]);
});

test('按二级号排期只补另一端，完整台账仍占用账号档期',async t=>{
  const partial=pairedEntry(1),other=entry(3);
  partial.accounts[1].status='已排期 · '+stamp+' 08:00';
  other.accounts[2].status='运营乙 已排期 · '+stamp+' 08:00';
  other.state='已经发布';
  const {page,calls}=await setup(t,[pairedEntry(0),partial,other],0,false,true,undefined,pairs);
  await page.selectOption('#tier-filter','二级号');
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'已确认排期 1 / 1'}).waitFor();
  assert.deepEqual(calls.map(c=>[c.videoFile,c.account,c.schedule]),[['成片1.mp4','运营乙',stamp+' 14:30']]);
});

test('一键全平台 · 按分配账号连续执行，回执移动目录后继续另一端',async t=>{
  const entries=[0,1,2,3].map(entry);
  entries[0].scope='仅限微信视频号「运营甲」和抖音 @A。抖音 B 不发布。';
  entries[0].suggestedWechat='运营甲';
  entries[0].accounts[1].status='不发布';
  entries[1].scope='视频号「运营乙」、抖音「B」。';
  entries[1].suggestedWechat='运营乙';
  entries[2].accounts[1].status='不发布';
  entries[2].accounts[2].status='运营甲 未提交';
  entries[3].accounts[0].status='不发布';
  entries[3].suggestedWechat='运营乙';
  const {page,calls}=await setup(t,entries,0,false,true);
  await page.click('#auto-toggle');
  assert.equal(await page.locator('#auto-rows .auto-row').count(),8);
  assert.equal(calls.length,0);
  for (const width of [320,1150]) {
    await page.setViewportSize({width,height:760});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'已确认排期 8 / 8'}).waitFor({timeout:9500});
  const accounts=calls.map(c=>c.accountKey||c.account);
  assert.deepEqual(accounts,['a','a','运营甲','运营甲','b','b','运营乙','运营乙']);
  for (const e of entries) {
    const pair=calls.filter(c=>c.videoFile===e.videos[0].name);
    assert.deepEqual(pair.map(c=>c.entryId),['待发布/'+e.name,'发布中/'+e.name]);
    assert.equal(pair.filter(c=>c.accountKey).length,1);
  }
  assert.deepEqual(calls.filter(c=>c.account).map(c=>c.keepWechatOpen),[true,true,true,false]);
  assert.ok(await page.isDisabled('#auto-start'));
});

test('全池排期排除归档、缺素材、待核验和已排平台，长队列自动顺延',async t=>{
  const entries=[0,1,2,3,4,5].map(entry);
  entries[0].state='已经发布';
  entries[1].ready=false;
  entries[2].accounts[0].status='已提交待核验 · 2026-12-19 08:00';
  entries[2].accounts[2].status='不发布';
  entries[3].accounts[0].status='已排期 · 2026-12-19 14:30';
  entries[3].state='发布中';
  entries[3].id='发布中/作品3';
  entries[3].suggestedWechat='运营甲';
  entries[4].accounts[1].status='不发布';
  entries[4].accounts[2].status='不发布';
  entries[5].parsedCopy.warnings=['标题不合规'];
  const {page,calls,pool,release}=await setup(t,entries,0,true,true);
  const posted=page.waitForResponse(r=>r.url().endsWith('/api/workbench/publish'));
  await page.click('#auto-start');
  await posted;
  pool.now=stamp+'T19:00:00+08:00';
  release();
  await page.locator('#batch-result').filter({hasText:'已确认排期 2 / 2'}).waitFor({timeout:8000});
  assert.deepEqual(calls.map(c=>[c.videoFile,c.schedule]),[['成片3.mp4','2026-12-19 08:00'],['成片4.mp4','2026-12-20 08:00']]);
});

test('一键发布 · 中途回执异常即停止，不继续下一账号',async t=>{
  const {page,calls}=await setup(t,[{...entry(0),suggestedWechat:'运营甲'},{...entry(1),suggestedWechat:'运营乙'}],1,false,true);
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'后续已停止'}).waitFor();
  assert.equal(calls.length,1);
  await page.reload();
  await page.click('[data-view=grid]');
  await page.click('#batch-resume');
  await page.locator('#batch-result').filter({hasText:'提交结果待核验'}).waitFor();
  assert.equal(calls.length,1);
});

test('断点续发 · 验证中止后重开，跳过成功和外部已排期，只发原批次未提交项',async t=>{
  const entries=[0,1,2,3].map(entry);
  for (const item of entries) item.accounts[1].status='不发布';
  const {page,calls,pool}=await setup(t,entries,2,false,true,{status:'failed',logTail:'抖音需要安全验证或账号处理'});
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'处理账号验证'}).waitFor();
  assert.equal(calls.length,2);
  entries[2].accounts[0].status='已排期 · 2026-12-19 21:00（北京时间）';
  entries.push({...entry(4),suggestedWechat:'运营甲'});
  pool.now='2026-12-19T13:00:00+08:00';
  await page.reload();
  await page.click('[data-view=grid]');
  await page.click('#batch-resume');
  await page.locator('#batch-result').filter({hasText:'已确认排期 2 / 2'}).waitFor({timeout:8000});
  assert.deepEqual(calls.map(c=>c.videoFile),['成片0.mp4','成片1.mp4','成片1.mp4','成片3.mp4']);
  assert.ok(calls.every(c=>c.accountKey==='a'));
  assert.equal(calls[2].schedule,'2026-12-20 08:00');
  assert.equal(calls[3].schedule,'2026-12-20 14:30');
  await page.reload();
  await page.click('[data-view=grid]');
  assert.equal(await page.locator('#batch-resume').isVisible(),false);
});

test('断点续发 · 已发请求后刷新，只接续台账中尚未提交的另一平台',async t=>{
  const item={...entry(0),suggestedWechat:'运营甲'};
  item.accounts[1].status='不发布';
  const {page,calls,release}=await setup(t,[item],0,true,true);
  await page.click('#auto-start');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('publishing-workbench-batch-v2'))?.items[0].runId);
  await page.reload();
  await page.click('[data-view=grid]');
  assert.equal(calls.length,1);
  assert.equal(await page.isDisabled('#batch-resume'),true);
  release();
  await page.reload();
  await page.click('[data-view=grid]');
  await page.click('#batch-resume');
  await page.locator('#batch-result').filter({hasText:'已确认排期 1 / 1'}).waitFor();
  assert.deepEqual(calls.map(c=>c.accountKey||c.account),['a','运营甲']);
});

test('断点续发 · 同作品跨平台移目录后保留原账号，素材变化时停止',async t=>{
  const item={...entry(0),suggestedWechat:'运营甲'};
  item.accounts[1].status='不发布';
  const {page,calls}=await setup(t,[item],2,false,true,{status:'failed',logTail:'登录/选号失败'});
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'后续已停止'}).waitFor();
  item.title='已修改';
  await page.reload();
  await page.click('[data-view=grid]');
  await page.click('#batch-resume');
  await page.locator('#batch-result').filter({hasText:'素材或账号已变化'}).waitFor();
  assert.equal(calls.length,2);
  item.title='作品0';
  await page.click('#batch-resume');
  await page.locator('#batch-result').filter({hasText:'已确认排期 1 / 1'}).waitFor();
  assert.equal(calls[2].entryId,'发布中/作品0');
  assert.equal(calls[2].account,'运营甲');
});

test('仅入池作品点击即按指定范围排期，未分配、暂停和指定账号不在线时不另选账号',async t=>{
  const entries=[0,1,2,3].map(entry);
  entries[0].scope='仅入池，未排期。视频号「运营乙」、抖音「B」。发布另等授权。';
  entries[0].suggestedWechat='运营乙';
  entries[1].note='暂停发布';
  entries[1].suggestedWechat='运营甲';
  entries[3].suggestedWechat='未接入的账号';
  entries[3].scope='仅限视频号「未接入的账号」、抖音「其他号」。';
  const {page,calls}=await setup(t,entries,0,false,true);
  assert.equal(await page.isDisabled('#auto-start'),false);
  await page.click('#auto-toggle');
  assert.equal(calls.length,0);
  assert.equal(await page.locator('.auto-row[data-skip=false]').count(),2);
  assert.match(await page.locator('#auto-rows').innerText(),/未分配/);
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'已确认排期 2 / 2'}).waitFor();
  assert.deepEqual(calls.map(c=>c.accountKey||c.account),['b','运营乙']);
});

test('旧台账中排除一个抖音号仍剩多个候选、或指定多个视频号时不猜选账号',async t=>{
  const item=entry(0);
  item.accounts.push({name:'抖音 C',status:'不发布'});
  item.suggestedWechat='运营甲';
  item.scope='视频号「运营甲」、视频号「运营乙」';
  const {page,calls}=await setup(t,[item],0,false,true);
  await page.click('#auto-toggle');
  assert.ok(await page.isDisabled('#auto-start'));
  assert.equal(await page.locator('.auto-row[data-skip=true]').count(),2);
  assert.equal(calls.length,0);
});

test('同一作品明确分配两个抖音号时分别排期，视频号未分配则不提交',async t=>{
  const entries=[{...entry(0),scope:'抖音「@A」、抖音「B」'}];
  const {page,calls}=await setup(t,entries,0,false,true);
  await page.click('#auto-start');
  await page.locator('#batch-result').filter({hasText:'已确认排期 2 / 2'}).waitFor();
  assert.deepEqual(calls.map(c=>c.accountKey),['a','b']);
  assert.equal(calls[1].entryId,'发布中/作品0');
});

test('跨平台发布以初始素材为准，回执后文案被改不再发第二端',async t=>{
  const entries=[entry(0)];
  entries[0].scope='抖音「@A」、视频号「运营甲」';
  const {page,calls,release}=await setup(t,entries,0,true,true);
  const posted=page.waitForResponse(r=>r.url().endsWith('/api/douyin/publish'));
  await page.click('#auto-start');
  await posted;
  entries[0].parsedCopy.body='更换了正文';
  release();
  await page.locator('#batch-result').filter({hasText:'后续已停止'}).waitFor({timeout:6000});
  assert.equal(calls.length,1);
});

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
