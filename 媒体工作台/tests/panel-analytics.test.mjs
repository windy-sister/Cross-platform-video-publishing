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
import {collectWechatInsights} from '../wechat-insights.mjs';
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
    {platform:'wechat',key:'甲',name:'甲',updated:'2026-12-10 09:10',works:[
      {title:'平台作品',published:true,plays:110,date:'2026-12-10',comments:2,interaction:8.17,completion:32.1,
        play3s:61.2,threads:[{text:'很有意思',date:'2026-12-10',author:'测试读者',mine:false},
          {text:'收到，谢谢',date:'2026-12-11',author:'甲',mine:true}]},
      {title:'定时作品',published:false,plays:0,date:'2026-12-12',status:'已定时'}]},
    {platform:'douyin',key:'demo',name:'抖音 示例',updated:'',works:[]}
  ];
  const panel=path.resolve(import.meta.dirname,'../../.panel');
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()).pathname;
    const json=data=>route.fulfill({json:data});
    if (req.method()==='POST') {
      calls.push([url,req.postDataJSON()]);
      activeRun={id:'test'+calls.length,action:'collect',status:failed?'failed':'completed',account:'示例'};
      if (!failed && url==='/api/douyin/collect') {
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
  await page.locator('#dash-list').getByText('平台作品').waitFor();
  assert.equal(await page.isVisible('#queue'),false);
  assert.deepEqual(calls,[]);
  assert.doesNotMatch(await page.innerText('#dash-list'),/定时作品/);
  assert.match(await page.innerText('#dash-rates'),/32\.10%/);
  await page.click('[data-metric=rates]');
  assert.match(await page.innerText('#dash-list'),/61\.20%/);
  assert.match(await page.innerText('#dash-list'),/8\.17%/);
  await page.click('[data-metric=comments]');
  assert.equal(await page.locator('.comment-row').count(),2);
  await page.selectOption('#comment-kind','mine');
  assert.equal(await page.locator('.comment-row').count(),1);
  assert.match(await page.innerText('#dash-list'),/收到，谢谢/);
  await page.selectOption('#comment-kind','all');
  await page.fill('#comment-search','读者');
  assert.equal(await page.locator('.comment-row').count(),1);
  await page.click('[data-metric=plays]');
  await page.selectOption('#dash-scope','all');
  assert.match(await page.innerText('#dash-list'),/定时作品/);
  for (const width of [320,375,768,820,1280]) {
    await page.setViewportSize({width,height:820});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.selectOption('#dash-account','douyin/demo');
  await page.click('#dash-collect');
  await page.locator('#dash-list').getByText('新数据').waitFor();
  assert.deepEqual(calls,[['/api/douyin/collect',{accountKey:'demo'}]]);
  await page.selectOption('#dash-account','');
  await page.click('#dash-collect');
  await page.locator('#dash-message').filter({hasText:'已更新 2 个账号'}).waitFor();
  assert.deepEqual(calls.slice(1),[['/api/workbench/collect',{accounts:'甲'}],calls[0]]);
  assert.match(await page.innerText('#dash-kpis'),/443/);
  failed=true;
  await page.locator('.dash-acct').first().click();
  await page.click('#dash-collect');
  await page.locator('.dash-acct[data-result="采集失败"]').waitFor();
  assert.match(await page.innerText('#dash-list'),/平台作品/);
  assert.equal(calls.length,4);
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

test('抖音详情只读取本作品的评论和作者回复，翻页去重，识别逐秒留存',async t=>{
  const page=await offline(t);
  const context=page.context();
  const work={id:'1234',plays:232,comments:3};
  let requests=0;
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    assert.equal(req.method(),'GET');
    if (url.pathname.includes('work-detail')) return route.fulfill({contentType:'text/html',body:
      '<meta charset=utf-8><button onclick="fetch(\'/realtime/analysis/data_center\')">流量分析</button>'+
      '<div class="comment-total-bar-test"></div><div class="comment-item-test">'+
      '<button onclick="fetch(\'/comment/list/reply/\');this.remove()">查看1条回复</button></div>'+
      '<script>fetch("/comment/list/select/")</script>'});
    if (url.pathname.includes('data_center')) return route.fulfill({json:{analysis_trend:{
      current_item:[{key:'00:03',value:.612}],similar_author:[{key:'00:03',value:.802}]}}});
    if (url.pathname.includes('/comment/list/')) {
      requests++;
      const c={aweme_id:'1234',cid:'1',text:'评论',user:{nickname:'访客',uid:'007'}};
      const mine={...c,cid:'2',text:'我的回复',user:{uid:'owner'},reply_id:'1'};
      const comments=url.pathname.includes('/reply/')?[mine,{...c,cid:'3',text:'回复'}]:
        [c,c,{...c,cid:'4',aweme_id:'其他'}];
      return route.fulfill({json:{total:1,comments,has_more:0}});
    }
    return route.abort();
  });
  await readDouyinDetails(context,{work,author:'owner'});
  assert.equal(requests,2);
  assert.equal(work.play3s,61.2);
  assert.equal(work.threads.length,3);
  assert.equal(work.threads.filter(c=>c.mine).length,1);
  assert.equal(work.commentsComplete,true);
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

test('视频号只读评论列表翻页，去重，按作者身份匹配回复，不更改未读状态',async t=>{
  const page=await offline(t);
  const works=[{id:'v',comments:3}],posts=[{exportId:'v',objectId:'77'}],requests=[];
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if (url.pathname==='/platform') return route.fulfill({contentType:'text/html',body:'<div id="app"></div>'});
    if (url.pathname.endsWith('/comment/comment_list')) {
      const body=req.postDataJSON();
      requests.push([body.exportId,body.lastBuff]);
      const first={commentId:'9',commentNickname:'作者同名',commentContent:'收到的评论',commentCreatetime:'1798755540',
        commentLikeCount:7,levelTwoComment:[{commentId:'10',username:'creator',commentContent:'我的回复',replyCommentId:'9'}]};
      const second={commentId:'11',username:'other',commentContent:'其他人回复'};
      return route.fulfill({json:{errCode:0,data:body.lastBuff?{comment:[first,second],downContinueFlag:0}:
        {comment:[first],lastBuff:'next',downContinueFlag:1}}});
    }
    if (req.method()==='POST') requests.push('非法请求');
    return route.abort();
  });
  await page.goto('https://channels.weixin.qq.com/platform');
  const evalIn=async(_,expr)=>({value:await page.evaluate(expr)});
  await collectWechatInsights(evalIn,posts,works,{finderId:'creator',finder:'作者同名'});
  assert.deepEqual(requests,[['v',''],['v','next']]);
  assert.equal(works[0].commentsComplete,true);
  assert.equal(works[0].threads.length,3);
  assert.equal(works[0].threads[0].likes,7);
  assert.equal(works[0].threads[1].replyTo,'9');
  assert.deepEqual(works[0].threads.filter(c=>c.mine).map(c=>c.text),['我的回复']);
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
  let authChecks=0;
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if (url.pathname==='/platform') return route.fulfill({contentType:'text/html',body:
      '<div id="app"></div><script>app.__vue__={$router:{push(){fetch("/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list")}}}</script>'});
    if (url.pathname.endsWith('/auth_data')) {
      authChecks++;
      return route.fulfill({json:{errCode:0,data:{finderUser:{nickname:'示例频道',finderUsername:'demo'}}}});
    }
    if (url.pathname.endsWith('/post_list')) {
      const p=req.postDataJSON()?.currentPage||1;
      const list=Array.from({length:20},(_,i)=>({exportId:p+'-'+i,status:1,desc:'模拟作品',readCount:10,
        createTime:1750000000,...(p===1&&i===0?{handleStatus:2,effectiveTime:1893456000}:{})}));
      return route.fulfill({json:{errCode:0,data:{list,totalCount:1020,continueFlag:p<51}}});
    }
    return route.abort();
  });
  const page=context.pages()[0];
  await page.goto('https://channels.weixin.qq.com/platform');
  const port=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];
  await promisify(execFile)(process.execPath,[path.resolve(import.meta.dirname,'../collect-data.mjs'),port,'示例频道','--out',temp],{timeout:40000,windowsHide:true});
  assert.equal(authChecks,2);
  const folder=path.join(temp,'示例频道');
  const data=JSON.parse(await fs.readFile(path.join(folder,(await fs.readdir(folder))[0],'data.json'),'utf8'));
  assert.equal(data.capturedIds.length,1020);
  assert.equal(data.works.find(w=>w.id==='1-0').scheduled,true);
});
