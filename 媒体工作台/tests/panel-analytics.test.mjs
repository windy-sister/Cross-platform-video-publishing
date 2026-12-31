import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {chromium} from 'playwright-core';
import {collectDouyin,readDouyinDetails} from '../../.panel/douyin_collect.mjs';
import {percent,retention3,wechatMetrics,douyinMetrics} from '../video-insights.mjs';
import {syncDetails,intervalFor,priority} from '../insight-store.mjs';
import {MANAGE_URL} from '../../.panel/douyin_publish.mjs';

async function offline(t) {
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND']});
  t.after(()=>browser.close());
  const page=await (await browser.newContext()).newPage();
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  t.after(()=>assert.deepEqual(errors,[]));
  return page;
}

test('进入只读看板，按账号或全部采集，排除定时作品，失败保留旧数据',async t=>{
  const page=await offline(t);
  const calls=[];
  let activeRun,failed=false;
  const accounts=[
    {platform:'wechat',key:'甲',name:'甲',updated:'2026-12-10 09:10',history:[{date:'2026-12-10',plays:55}],works:[
      {title:'平台作品',published:true,plays:110,date:'2026-12-10',comments:2,interaction:8.17,completion:32.1,
        play3s:61.2},
      {title:'定时作品',published:false,plays:0,date:'2026-12-12',status:'已定时'},
      ...Array.from({length:10},(_,i)=>({title:'计划 '+i+' #测试话题',published:false,date:'2026-12-11',status:'已定时'}))]},
    {platform:'douyin',key:'demo',name:'抖音 示例',updated:'',works:[],history:[{date:'2026-12-10',plays:23}]}
  ];
  const panel=path.resolve(import.meta.dirname,'../../.panel');
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()).pathname;
    const json=data=>route.fulfill({json:data});
    if (req.method()==='POST') {
      calls.push([url,req.postDataJSON()]);
      const keys=req.postDataJSON().account?[req.postDataJSON().account]:['wechat/甲','douyin/demo'];
      activeRun={id:'test'+calls.length,action:'collect',mode:'incremental',status:failed?'failed':'completed',account:'示例',
        collection:Object.fromEntries(keys.map(key=>[key,{label:key,state:failed?'采集失败':'已更新',
          ...(failed?{at:'读取留存 1 / 52',reason:'留存曲线读取超时'}:{})}]))};
      if (!failed && keys.includes('douyin/demo')) {
        accounts[1].updated='2026-12-10 10:00';
        accounts[1].works=[{title:'新数据',date:'2026-12-10',published:true,plays:333}];
      }
      return json(activeRun);
    }
    if (url==='/api/analytics/videos') return json({today:'2026-12-10',accounts});
    if (url==='/api/workbench/status') return json({installed:true,accounts:['甲'],douyin:{accounts:[]},activeRun});
    if (url==='/api/pool') return json({entries:[],issues:[],now:'2026-12-10T10:00:00+08:00',wechatSwitch:true,requiredCovers:['34']});
    if (['/','/panel.css','/panel.js'].includes(url)) return route.fulfill({path:path.join(panel,url==='/'?'index.html':url.slice(1))});
    return route.fulfill({status:404});
  });
  await page.goto('http://127.0.0.1:38180/');
  await page.locator('#dash-list .work-copy').getByText('平台作品').waitFor();
  assert.equal(await page.isVisible('#queue'),false);
  assert.deepEqual(calls,[]);
  assert.doesNotMatch(await page.innerText('#dash-list'),/定时作品/);
  assert.match(await page.innerText('#dash-rates'),/32\.10%/);
  await page.selectOption('#dash-trend','plays');
  assert.equal(await page.locator('.dash-dot').count(),1);
  assert.match(await page.locator('.dash-dot').getAttribute('aria-label'),/78 次播放/);
  await page.selectOption('#dash-trend','release');
  assert.equal(await page.locator('#quality-gauges .dial').count(),3);
  assert.equal(await page.locator('#play-ring .ring-slice').count(),1);
  await page.locator('.dash-acct').first().hover();
  assert.match(await page.innerText('.ring-copy'),/100\.0%/);
  await page.locator('.dash-dot').last().focus();
  assert.match(await page.innerText('.dash-tip'),/视频号.*110 次播放/);
  await page.locator('#dash-kpis .kpi-card').last().click();
  assert.equal(await page.inputValue('#dash-order'),'forwards');
  await page.locator('#quality-gauges button').last().click();
  assert.equal(await page.inputValue('#dash-order'),'fastFlip');
  await page.locator('#interaction-bars .mix-bar').last().click();
  assert.equal(await page.inputValue('#dash-order'),'favs');
  assert.equal(await page.getAttribute('[data-metric=plays]','aria-pressed'),'true');
  await page.click('[data-metric=rates]');
  assert.match(await page.innerText('#dash-list'),/61\.20%/);
  assert.match(await page.innerText('#dash-list'),/8\.17%/);
  assert.equal(await page.locator('[data-metric=comments],#comment-filters,.comment-row').count(),0);
  await page.locator('#dash-kpis button').nth(3).click();
  assert.equal(await page.inputValue('#dash-order'),'favs');
  await page.locator('#interaction-bars .mix-bar').nth(1).click();
  assert.equal(await page.inputValue('#dash-order'),'comments');
  await page.selectOption('#dash-scope','all');
  assert.match(await page.innerText('#dash-list'),/定时作品/);
  await page.setViewportSize({width:375,height:820});
  await page.waitForFunction(()=>document.querySelectorAll('.work-column').length===4);
  assert.equal(await page.locator('.rank-row').count(),0);
  await page.click('[data-metric=plays]');
  const bars=page.locator('.work-column');
  await bars.nth(1).click();
  assert.equal(await page.innerText('.work-numbers .primary b'),'0');
  await bars.nth(1).press('ArrowRight');
  assert.equal(await bars.nth(2).getAttribute('aria-pressed'),'true');
  assert.equal(await page.innerText('.work-numbers .primary b'),'—');
  assert.doesNotMatch(await page.innerText('.work-copy'),/#测试话题/);
  await page.click('.work-expand');
  assert.match(await page.innerText('.work-copy'),/#测试话题/);
  await page.click('#dash-pages button:last-child');
  assert.equal(await page.innerText('.work-position'),'05');
  await page.selectOption('#dash-pages select','8');
  assert.equal(await page.innerText('.work-position'),'09');
  assert.equal(await page.isDisabled('#dash-pages button:last-child'),true);
  await page.click('#dash-pages button:first-child');
  assert.equal(await page.innerText('.work-position'),'05');
  for (const width of [320,375,768,820,1280]) {
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.waitForFunction(()=>document.querySelectorAll('.work-column').length===10);
  assert.equal(await page.innerText('.work-position'),'05');
  await page.selectOption('#dash-account','douyin/demo');
  await page.click('#dash-collect');
  await page.locator('#dash-list .work-copy').getByText('新数据').waitFor();
  assert.deepEqual(calls,[['/api/analytics/update',{account:'douyin/demo'}]]);
  await page.selectOption('#dash-account','');
  await page.click('#dash-collect');
  await page.locator('#dash-message').filter({hasText:'已更新 2 个账号'}).waitFor();
  await page.locator('#dash-chart .trend-series').nth(1).waitFor({state:'attached'});
  await page.locator('.dash-dot').last().focus();
  assert.match(await page.innerText('.dash-tip'),/抖音.*333 次播放/);
  assert.deepEqual(calls.slice(1),[['/api/analytics/update',{account:''}]]);
  assert.match(await page.innerText('#dash-kpis'),/443/);
  failed=true;
  await page.locator('.dash-acct').first().click();
  await page.click('#dash-collect');
  await page.locator('.dash-acct[data-result="采集失败"]').waitFor();
  assert.match(await page.innerText('#dash-message'),/读取留存 1 \/ 52.*留存曲线读取超时/);
  assert.doesNotMatch(await page.innerText('#dash-message'),/检查登录状态或网络/);
  assert.match(await page.innerText('#dash-list'),/平台作品/);
  assert.equal(calls.length,3);
});

test('增量分级、SQLite 断点恢复、评论数变化不触发读取及单条失败隔离',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'insights-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true,maxRetries:3}));
  const now=Date.parse('2026-12-10T12:00:00+08:00'),hour=3600000;
  assert.deepEqual(['12-10','12-07','11-29','10-10'].map(s=>intervalFor('2026-'+s+' 09:00',now)/hour),[.5,3,24,168]);
  const base={id:'1',date:'2026-12-10 09:00',plays:100,comments:1,status:'已发布'};
  assert.equal(priority({...base,plays:250},{checkedAt:now,checkedComments:1,checkedPlays:100},now),2);
  const calls=[];
  async function run({error='',comments=1,delta=0,identity='owner'}={}) {
    const works=[{...base,comments},{...base,id:'2'}];
    await syncDetails({directory,platform:'douyin',key:'test',label:'示例',identity,works,
      targets:works.map(work=>({work})),verify:async()=>{},now:()=>now+delta,delay:0,
      read:async({work})=>{
        calls.push(work.id);
        if (error && work.id==='2') throw Object.assign(Error(error),{recoverable:error==='超时'});
        work.play3s=62;work.play3sSource='retention';
      }});
    return works;
  }
  await assert.rejects(run({error:'安全验证'}),/安全验证/);
  const rows=await run();
  assert.deepEqual(calls,['1','2','2']);
  assert.ok(!('threads' in rows[0]));
  assert.equal(rows[0].play3s,62);
  calls.length=0;
  await run();
  assert.equal(calls.length,0);
  await run({comments:2});
  assert.deepEqual(calls,[]);
  await run({delta:hour,comments:2,error:'超时'});
  await run({delta:hour,comments:2});
  assert.deepEqual(calls,['1','2','2']);
  calls.length=0;
  await run({identity:'other',delta:hour,comments:2});
  assert.deepEqual(calls,['1','2']);
});

test('3 秒只取对应留存点或显式数据，未知值与真实零区分',()=>{
  assert.equal(percent('0.1511'),15.11);
  assert.equal(percent('32.7%'),32.7);
  assert.equal(percent(0),0);
  for (const v of [null,undefined,'',false,'--',-1,1.2]) assert.equal(percent(v),null);
  assert.equal(retention3([{key:'00:02',value:.7},{key:'00:05',value:.3}]),null);
  assert.equal(wechatMetrics({fastFlipRate:.4}).play3s,null);
  assert.equal(wechatMetrics({play3sRate:.55}).play3s,55);
  assert.equal(douyinMetrics({completion_rate_5s:'.3'}).play3s,null);
  assert.equal(douyinMetrics({bounce_rate_2s:'0.1234'}).bounce2s,12.34);
});

test('抖音有评论也只读取缺失留存，遇到验证和限流停止',async t=>{
  const page=await offline(t),requests=[];
  let status=200;
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if (url.href===MANAGE_URL) return route.fulfill({contentType:'text/html',body:'<main>作品管理</main>'});
    if (url.pathname==='/favicon.ico') return route.abort();
    requests.push(url.pathname);
    return route.fulfill({status,json:{status_code:0,analysis_trend:{current_item:[{key:'00:03',value:.612}]}}});
  });
  await page.goto(MANAGE_URL);
  const read=(work={id:'1234',plays:110,comments:99})=>readDouyinDetails(page,{work});
  await read({id:'1234',plays:0,comments:4});
  assert.equal(requests.length,0);
  const work={id:'1234',plays:110,comments:99};
  await read(work);
  assert.equal(work.play3s,61.2);
  await read(work);
  status=403;
  await assert.rejects(read(),/留存曲线.*安全验证.*403/);
  status=429;
  await assert.rejects(read(),/请求频繁.*429/);
  assert.equal(requests.length,3);
  assert.ok(requests.every(p=>p.endsWith('/data_center')));
});

test('抖音连续三次明细异常会暂停，断点优先处理尚未尝试的作品',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'blocked-insights-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true,maxRetries:3}));
  let broken=true;
  const calls=[];
  const run=()=>{
    const works=['1','2','3','4'].map(id=>({id,comments:2,plays:100}));
    return syncDetails({directory,platform:'douyin',key:'test',label:'示例',identity:'owner',works,
      targets:works.map(work=>({work})),verify:async()=>{},delay:0,read:async({work})=>{
        calls.push(work.id);
        if (broken) throw Object.assign(Error('单条异常'),{recoverable:true});
      }});
  };
  await assert.rejects(run(),/连续三条明细异常/);
  assert.deepEqual(calls,['1','2','3']);
  broken=false;
  await run();
  assert.deepEqual(calls.slice(3),['4','1','2','3']);
});

test('作品列表返回限流时立即停止，不访问详情',async t=>{
  const page=await offline(t);
  let details=0;
  await page.route('**/*',route=>{
    const req=route.request();
    if (req.url()===MANAGE_URL) return route.fulfill({contentType:'text/html',body:'<main>Loading</main><script>fetch("/work_list")</script>'});
    if (req.url().endsWith('/work_list')) return route.fulfill({status:429,body:'busy'});
    if (req.resourceType()==='fetch') details++;
    return route.abort();
  });
  await assert.rejects(collectDouyin(page,()=>{},true),/请求频繁.*429/);
  assert.equal(details,0);
});

test('抖音全量采集只加载一个文档，不读取评论，跳过定时和已有留存',async t=>{
  const page=await offline(t),requests=[];
  const rows=['作品一','作品二','定时作品'].map((title,i)=>({
    aweme_id:String(i+1),desc:title,author:{uid:'creator'},create_time:1798755540,
    statistics:{play_count:120,comment_count:i===1?0:1}
  }));
  const cards=rows.map((w,i)=>'<article data-item-id="'+w.aweme_id+'"><h2 class="creator-work-card__title-test">'+
    w.desc+'</h2><div>'+(i===2?'定时发布':'已发布')+' 2026年12月10日 09:00</div></article>').join('');
  await page.context().route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),q=url.searchParams;
    if (url.pathname==='/favicon.ico') return route.abort();
    requests.push([req.resourceType(),q.get('aweme_id')||q.get('item_id')]);
    if (req.url()===MANAGE_URL) return route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><main class="manage-v2-list-test"></main>'+
      '<script>fetch("/work_list").then(r=>r.json()).then(()=>document.querySelector("main").innerHTML='+
      JSON.stringify(cards+'<div class="load-more-test">没有更多作品</div>')+')</script>'});
    if (url.pathname==='/work_list') return route.fulfill({json:{aweme_list:rows,items:[
      {description:'作品一',create_time:1798755540,metrics:{play_rate_3s:0.43}}]}});
    if (url.pathname.endsWith('/data_center')) return route.fulfill({json:{status_code:0,
      analysis_trend:{current_item:[{key:'00:03',value:0.76}]}}});
    return route.abort();
  });
  const works=await collectDouyin(page,()=>{},true);
  assert.deepEqual(requests,[['document',null],['fetch',null],['fetch','2']]);
  assert.equal(works[0].comments,1);
  assert.ok(works.every(w=>!('threads' in w)));
  assert.deepEqual(works.map(w=>w.play3s),[43,76,null]);
});

test('抖音只读管理页滚动补齐多页、保留状态、解析缩写和空缺字段',async t=>{
  const page=await offline(t);
  const card=(id,title,status,play)=>'<article data-item-id="'+id+'"><h2 class="creator-work-card__title-test">'+title+
    '</h2><div>'+status+' 2026年12月10日 09:00</div><div>播放量 '+play+'</div><span aria-label="点赞">36</span></article>';
  const html='<meta charset="utf-8"><main class="manage-v2-list-test">'+card(1,'第一条','已发布','1.2万')+
    '<div style="height:1400px"></div><div id="end" class="load-more-test">加载中</div></main>'+
    '<script>window.onscroll=()=>{window.onscroll=null;end.insertAdjacentHTML("beforebegin",'+
    JSON.stringify(card(2,'第二条','定时发布','0'))+');end.innerText="没有更多作品"}</script>';
  await page.route('**/*',route=>route.request().url()===MANAGE_URL?route.fulfill({contentType:'text/html',body:html}):route.abort());
  const rows=await collectDouyin(page);
  assert.equal(rows.length,2);
  assert.equal(rows[0].plays,12000);
  assert.equal(rows[0].likes,36);
  assert.equal(rows[0].comments,null);
  assert.equal(rows[1].status,'定时发布');
  assert.equal(rows[1].date,'2026-12-10 09:00');
});

test('视频号读取至第 51 页，账号复核后保存 ID 和定时状态',async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'panel-collect-test-'));
  const profile=path.join(temp,'profile');
  const context=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true,
    args:['--remote-debugging-port=0','--host-resolver-rules=MAP * ~NOTFOUND']});
  t.after(async()=>{
    await context.close();
    await fs.rm(temp,{recursive:true,force:true,maxRetries:3});
  });
  let authChecks=0,commentRequests=0;
  const requested=[];
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if (url.pathname.includes('comment')) commentRequests++;
    if (url.pathname==='/platform') return route.fulfill({contentType:'text/html',body:'<main>无需切换页面</main>'});
    if (url.pathname.endsWith('/auth_data')) {
      authChecks++;
      return route.fulfill({json:{errCode:0,data:{finderUser:{nickname:'示例频道',finderUsername:'demo'}}}});
    }
    if (url.pathname.endsWith('/post_list')) {
      const p=req.postDataJSON()?.currentPage;
      requested.push(p);
      const list=Array.from({length:20},(_,i)=>({exportId:p+'-'+i,status:1,desc:'模拟作品',readCount:10,commentCount:3,commentList:[{commentContent:'测试正文'}],
        createTime:1750000000,...(p===1&&i===0?{handleStatus:2,effectiveTime:1893456000}:{})}));
      return route.fulfill({json:{errCode:0,data:{list,totalCount:1020,continueFlag:p<51}}});
    }
    return route.abort();
  });
  const page=context.pages()[0];
  await page.goto('https://channels.weixin.qq.com/platform');
  const port=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];
  await promisify(execFile)(process.execPath,[path.resolve(import.meta.dirname,'../collect-data.mjs'),port,'示例频道','--out',temp,'--insights'],{timeout:40000,windowsHide:true});
  assert.equal(authChecks,4);
  assert.deepEqual(requested,Array.from({length:51},(_,i)=>i+1));
  assert.equal(page.url(),'https://channels.weixin.qq.com/platform');
  const folder=path.join(temp,'示例频道');
  const data=JSON.parse(await fs.readFile(path.join(folder,(await fs.readdir(folder))[0],'data.json'),'utf8'));
  assert.equal(data.capturedIds.length,1020);
  assert.equal(commentRequests,0);
  assert.ok(!JSON.stringify(data).includes('测试正文'));
  assert.equal(data.works[0].comments,3);
  assert.equal(data.works.find(w=>w.id==='1-0').scheduled,true);
});
