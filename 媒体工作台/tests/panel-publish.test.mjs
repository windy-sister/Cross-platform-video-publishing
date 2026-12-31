import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';

test('登录菜单直接选择视频号，编辑名称和角色后仅按新昵称切换，无需选择微信', async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:780}});
  page.setDefaultTimeout(4000);
  const dir=path.resolve(import.meta.dirname,'../../.panel');
  const accounts=[{name:'账号甲',role:'管理员'}],calls=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()).pathname;
    const json=data=>route.fulfill({json:data});
    if(url==='/api/pool') return json({entries:[],wechatSwitch:true,requiredCovers:['34'],counts:{},issues:[],now:new Date().toISOString()});
    if(url==='/api/workbench/status') return json({installed:true,accounts:accounts.map(a=>a.name),wechatAccounts:accounts});
    if(req.method()==='POST') {
      const data=req.postDataJSON();
      calls.push([url,data]);
      if(url==='/api/workbench/wechat-account') {
        const {original,name,role}=data;
        if (data.action==='delete') {
          accounts.splice(accounts.findIndex(a=>a.name===original),1);
          return json({ok:true,name:original,removed:true});
        }
        if (original) accounts[0]={name,role}; else accounts.push({name,role});
        return json({ok:true,name});
      }
      return json({id:'switch',status:'running'});
    }
    if(['/','/panel.js','/panel.css'].includes(url)) return route.fulfill({path:path.join(dir,url==='/'?'index.html':url.slice(1))});
    return route.fulfill({status:404});
  });
  await page.goto('http://127.0.0.1:38180/');
  await page.click('[data-view=grid]');
  await page.click('#login-open');
  await page.getByRole('button',{name:'编辑视频号 账号甲'}).click();
  assert.equal(await page.inputValue('#wx-edit-role'),'管理员');
  await page.fill('#wx-edit-name','账号乙');
  await page.selectOption('#wx-edit-role','运营者');
  await page.click('#wx-edit-save');
  await page.locator('#login-notice').filter({hasText:'账号乙'}).waitFor();
  await page.click('#login-open');
  assert.equal(await page.locator('#login-options').getByText('账号甲').count(),0);
  await page.getByRole('button',{name:'＋ 添加视频号'}).click();
  assert.ok(await page.isHidden('#wx-edit-delete'));
  await page.fill('#wx-edit-name','账号丙');
  await page.click('#wx-edit-save');
  await page.locator('#login-notice').filter({hasText:'账号丙'}).waitFor();
  await page.click('#login-open');
  await page.getByRole('button',{name:'编辑视频号 账号丙'}).click();
  await page.fill('#wx-edit-name','未保存的新名称');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.click('#wx-edit-delete');
  assert.equal(calls.length,2);
  assert.ok(await page.isVisible('#wx-edit'));
  let prompt='';
  page.once('dialog',dialog=>{prompt=dialog.message();return dialog.accept();});
  await page.click('#wx-edit-delete');
  assert.match(prompt,/删除视频号「账号丙」/);
  await page.locator('#login-notice').filter({hasText:'已从工作台删除'}).waitFor();
  await page.click('#login-open');
  assert.equal(await page.locator('#login-options').getByText('账号丙').count(),0);
  await page.getByRole('button',{name:'账号乙',exact:true}).click();
  await page.waitForLoadState('networkidle');
  assert.deepEqual(calls,[
    ['/api/workbench/wechat-account',{original:'账号甲',name:'账号乙',role:'运营者'}],
    ['/api/workbench/wechat-account',{original:'',name:'账号丙',role:''}],
    ['/api/workbench/wechat-account',{action:'delete',original:'账号丙'}],
    ['/api/workbench/switch-account',{account:'账号乙'}]
  ]);
  assert.deepEqual(errors,[]);
});

test('单页发布 · 账号范围、立即、定时、草稿和精简提示（模拟请求）', async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:780}});
  page.setDefaultTimeout(4000);
  const panel=path.resolve(import.meta.dirname,'../../.panel');
  const calls=[],errors=[],logins=[];
  const entry={
    id:'待发布/视频',title:'测试标题',directory:'视频',state:'待发布',ready:true,missing:[],
    videos:[{name:'测试.mp4',size:3000}],cover34:{name:'竖.png',width:90,height:120,sha256:'abc',url:'/test.png'},
    parsedCopy:{body:'测试正文'},suggestedWechat:'指定视频号',
    accounts:[{name:'抖音 @demoA',status:'未提交'},{name:'抖音 示例乙',status:'不发布'},{name:'微信视频号',status:'未提交'}]
  };
  let run;
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    const json=data=>route.fulfill({json:data});
    switch(url.pathname){
      case '/api/pool':return json({entries:[entry],wechatSwitch:true,publishPageLogin:true,requiredCovers:['34'],counts:{待发布:1,发布中:0,已经发布:0},issues:[]});
      case '/api/workbench/switch-account':
        logins.push([url.pathname,req.postDataJSON()]);
        run={id:'switch-'+logins.length,status:'completed',action:'wechat-switch',account:req.postDataJSON().account};
        return json({id:run.id,status:'running'});
      case '/api/workbench/status':return json({installed:true,accounts:['其他号','指定视频号'],douyin:{ready:true,accounts:[
        {label:'抖音 @demoA',key:'demoA'},{label:'抖音 示例乙',key:'demoB'}]},activeRun:run});
      case '/api/workbench/login':
      case '/api/douyin/login':
        logins.push([url.pathname,req.postDataJSON()]);
        return json({ok:true,id:'test-login'});
      case '/api/douyin/publish':
      case '/api/workbench/publish': {
        calls.push({url:url.pathname,...req.postDataJSON()});
        run={id:String(calls.length),entryId:entry.id,status:'failed',
          action:url.pathname.includes('douyin')?'douyin-publish':'publish',
          logTail:'[ERROR] 视频上传超时 [private trace] RESULT_JSON: {}'};
        return json({id:run.id});
      }
      case '/':return route.fulfill({path:path.join(panel,'index.html')});
      case '/panel.js':
      case '/panel.css':return route.fulfill({path:path.join(panel,url.pathname.slice(1))});
      default:return route.fulfill({status:404});
    }
  });
  await page.goto('http://127.0.0.1:38180/#overview');
  await page.click('[data-view=grid]');
  const message=(logTail,status='failed')=>page.evaluate(run=>taskMessage(run),
    {action:'publish',account:'示例号',status,logTail});
  assert.match(await message('账号不符，正在退出当前视频号\n已退出当前视频号','running'),/正在重新登录并选择「示例号」/);
  assert.match(await message('重新选号仍未找到目标\n登录/选号失败'),/找不到「示例号」/);
  assert.match(await message('账号角色与登记不符\n登录/选号失败'),/角色不符/);
  assert.match(await message('请先处理发布页中未保存的作品\n登录/选号失败'),/未保存的作品/);
  await page.locator('#login-open').click();
  await page.locator('#login-options').getByText('视频号助手').click();
  await page.locator('#login-notice').filter({hasText:'登录视频号助手'}).waitFor();
  assert.equal(await page.locator('#login-options').isVisible(),false);
  await page.locator('#login-open').click();
  await page.locator('#login-options').getByText('抖音 示例乙').click();
  await page.locator('#login-notice').filter({hasText:'抖音 示例乙'}).waitFor();
  await page.locator('#login-notice button').click();
  assert.deepEqual(logins,[['/api/workbench/login',{}],['/api/douyin/login',{accountKey:'demoB'}]]);
  assert.equal(calls.length,0);
  await page.locator('.row-actions .primary').click();
  const account=page.getByLabel('发布账号',{exact:false});
  const mode=page.locator('.publish-panel select').nth(1);
  const submit=page.locator('.publish-actions .primary');
  await mode.waitFor();
  const login = page.locator('.publish-panel').getByText('登录发布页',{exact:true});
  await login.click();
  await page.locator('#publish-result').filter({hasText:'抖音 @demoA'}).waitFor();
  assert.deepEqual(logins[2],['/api/douyin/login',{accountKey:'demoA'}]);
  const platforms = page.locator('.publish-panel .platforms');
  assert.equal(await platforms.locator('[aria-pressed=true]').innerText(),'抖音');
  assert.deepEqual(await account.locator('option').allTextContents(),['抖音 @demoA']);
  assert.equal(await mode.inputValue(),'publish');
  assert.equal(await submit.innerText(),'立即发布');
  assert.equal(await page.locator('.declaration input').isChecked(),true);
  page.once('dialog',dlg=>dlg.dismiss());
  await submit.click();
  assert.equal(calls.length,0);
  async function confirm(){
    const complete=page.waitForResponse(res=>res.url().endsWith('/api/workbench/status'));
    page.once('dialog',dlg=>dlg.accept());
    await submit.click();
    await complete;
    await page.locator('#publish-result').filter({hasText:'视频上传未完成'}).waitFor();
  }
  await confirm();
  assert.deepEqual(calls[0].coverHashes,{'34':'abc'});
  assert.equal(calls[0].strictAiDeclaration,true);
  assert.equal(calls[0].accountKey,'demoA');
  assert.equal(calls[0].schedule,'');
  assert.doesNotMatch(await page.locator('body').innerText(),/private trace|RESULT_JSON|ERROR|任务日志/);
  await platforms.getByText('视频号').click();
  assert.deepEqual(await account.locator('option').allTextContents(),['视频号 · 指定视频号']);
  assert.equal(await page.locator('#publish-result').innerText(),'');
  await login.click();
  await page.locator('#publish-result').filter({hasText:'指定视频号'}).waitFor();
  assert.deepEqual(logins[3],['/api/workbench/login',{}]);
  assert.equal(calls.length,1);
  assert.equal(await page.locator('.declaration').isVisible(),false);
  await mode.selectOption('schedule');
  await page.locator('input[type=datetime-local]').fill('2027-03-02T14:00');
  await confirm();
  assert.equal(calls[1].account,'指定视频号');
  assert.equal(calls[1].schedule,'2027-03-02 14:00');
  await mode.selectOption('draft');
  await confirm();
  assert.equal(calls[2].mode,'draft');
  assert.equal(calls[2].schedule,'');
  await platforms.getByText('抖音').click();
  assert.equal(await account.inputValue(),'demoA');
  assert.equal(await mode.inputValue(),'publish');
  assert.equal(await mode.locator('option').count(),2);
  assert.equal(await page.locator('input[type=datetime-local]').inputValue(),'');
  await page.locator('#close').click();
  await page.locator('#platforms [data-platform=wechat]').click();
  await page.locator('.row-actions .primary').click();
  assert.equal(await platforms.locator('[aria-pressed=true]').innerText(),'视频号');
  assert.equal(await account.inputValue(),'指定视频号');
  assert.equal(await mode.locator('option').count(),3);
  await page.locator('.publish-panel').getByText('切换账号',{exact:true}).click();
  await page.locator('#publish-result').filter({hasText:'已核对视频号「指定视频号」'}).waitFor();
  assert.deepEqual(logins.at(-1),['/api/workbench/switch-account',{account:'指定视频号'}]);
  await page.locator('#close').click();
  await page.locator('#login-open').click();
  await page.getByText('切换视频号',{exact:true}).click();
  await page.locator('#login-options').getByText('其他号',{exact:true}).click();
  await page.locator('#wb-banner').filter({hasText:'已核对视频号「其他号」'}).waitFor();
  assert.deepEqual(logins.at(-1),['/api/workbench/switch-account',{account:'其他号'}]);
  assert.equal(calls.length,3);
  assert.deepEqual(errors,[]);
});
