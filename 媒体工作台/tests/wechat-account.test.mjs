import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {waitChromePort} from './wait-chrome-port.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {chooseAccount,accountPanel,readIdentity,logoutMismatch} from '../tools/sph/account-panel.mjs';

test('退出后旧 frame 失效会重新定位，退出与确认均只点击一次',async()=>{
  let exits=0,confirms=0,reads=0;
  const url=()=>'https://channels.weixin.qq.com/platform';
  const locator=(count,click)=>({filter(){return this;},count,click,evaluateAll:async()=>[]});
  const frame={
    url,
    locator:sel=>{
      if (sel.includes('input[type=file]')) return {evaluateAll:async()=>false};
      if (!sel.startsWith('dialog,')) return locator(async()=>0);
      return {...locator(async()=>1),innerText:async()=>'确定退出登录？',
        getByText:()=>locator(async()=>1,async()=>{
          confirms++;
          throw Error('locator.click: Frame was detached');
        })};
    },
    getByText:pattern=>locator(async()=>pattern.test('退出登录')?1:0,async()=>{exits++;})
  };
  const page={
    url,frames:()=>[frame],on(){},off(){},isClosed:()=>false,
    evaluate:async()=>confirms?'':'原账号',
    getByText:()=>locator(async()=>{
      if (!reads++) throw Error('locator.count: Frame was detached');
      return confirms?1:0;
    })
  };
  assert.equal(await logoutMismatch(page,'目标账号',{timeout:3000}),'signed-out');
  assert.deepEqual([exits,confirms,reads],[1,1,3]);
  exits=confirms=0;
  page.evaluate=async()=>{
    if (confirms) throw Error('身份请求失败');
    return '原账号';
  };
  await assert.rejects(logoutMismatch(page,'目标账号',{timeout:3000}),/身份请求失败/);
  assert.deepEqual([exits,confirms],[1,1]);
});

test('点击选号触发页面回跳，仅以目标身份确认，不重复选号',async()=>{
  let clicks=0,identity='目标';
  const exact={filter(){return this;},count:async()=>1,click:async()=>{
    clicks++;
    throw Error('locator.click: Frame was detached');
  }};
  const rows={filter(){return this;},evaluateAll:async()=>[{i:0,name:'目标'}],
    nth:()=>({getByText:()=>exact})};
  const page={isClosed:()=>false,evaluate:async()=>identity,
    frames:()=>[{url:()=>'https://channels.weixin.qq.com/platform',locator:()=>rows}]};
  assert.equal(await chooseAccount(page,'目标'),'selected');
  assert.equal(clicks,1);
  identity='旧账号';
  await assert.rejects(chooseAccount(page,'目标'),/仍未确认目标视频号/);
  assert.equal(clicks,2);
});

test('视频号 · 离线切换、同名拦截、身份复核和未保存作品保护',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'switch-test-'));
  const context=await chromium.launchPersistentContext(dir,{
    channel:'chrome',headless:true,serviceWorkers:'block',
    args:['--remote-debugging-port=0','--host-resolver-rules=MAP * ~NOTFOUND']
  });
  t.after(async()=>{
    await context.close();
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const page=context.pages()[0];
  const portFile=path.join(dir,'DevToolsActivePort');
  const port=await waitChromePort(portFile);
  const current='测试管理员',target='测试运营号';
  const fixture=fs.mkdtempSync(path.join(import.meta.dirname,'switch-'));
  t.after(()=>fs.rmSync(fixture,{recursive:true,force:true,maxRetries:3}));
  const scripts=path.join(fixture,'tools','sph');
  fs.mkdirSync(scripts,{recursive:true});
  for (const file of ['account-panel.mjs','select-account.mjs']) {
    fs.copyFileSync(path.resolve(import.meta.dirname,'../tools/sph',file),path.join(scripts,file));
  }
  fs.mkdirSync(path.join(fixture,'workspace'));
  fs.writeFileSync(path.join(fixture,'workspace','wechat-accounts.json'),JSON.stringify([{name:target,role:'运营者'}]));
  const cli=(...args)=>promisify(execFile)(process.execPath,
    [path.join(scripts,'select-account.mjs'),...args],{timeout:18000});
  let identity=current, exits=0;
  const requests=[];
  await context.route('**/*',async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if (pathname==='/platform') return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><main></main>'});
    if (pathname.endsWith('/auth/auth_data')) return route.fulfill({json:{errCode:0,data:{finderUser:{nickname:identity}}}});
    if (pathname==='/mock-logout') {
      exits++;
      identity='';
      return route.fulfill({json:{}});
    }
    if (pathname==='/mock-select') {
      requests.push(route.request().postData());
      identity=requests.at(-1);
      return route.fulfill({json:{}});
    }
    return route.abort();
  });
  await page.goto('https://channels.weixin.qq.com/platform');
  assert.equal(await readIdentity(page),current);
  const row=name=>'<button class="finder-item" onclick="fetch(\'/mock-select\',{method:\'POST\',body:this.firstChild.textContent})"><span>'+name+'</span><br>运营者</button>';
  await page.setContent('<div class="side-bar-footer"><div class="account-info" onmouseenter="document.querySelector(\'#logout\').hidden=false">头像</div></div>'+
    '<button id="logout" hidden>退出登录</button><dialog><p>确定退出当前账号吗？</p><button>确定</button></dialog>'+
    '<section hidden><p>选择视频号登录</p><button role="tab" id="operators">运营者</button>'+
    '<div id="rows">'+row(current)+'<div id="operator-list" hidden>'+row(target+'2')+row(target)+'</div></div></section>');
  await page.evaluate(()=>{
    const dialog=document.querySelector('dialog');
    document.querySelector('#logout').onclick=()=>dialog.showModal();
    dialog.querySelector('button').onclick=async()=>{
      await fetch('/mock-logout',{method:'POST'});
      dialog.close();
      document.querySelector('section').hidden=false;
    };
    document.querySelector('#operators').onclick=()=>document.querySelector('#operator-list').hidden=false;
  });
  const switched=await cli(portFile,'--switch',target);
  assert.equal(exits,1);
  assert.match(switched.stdout,/已退出当前视频号/);
  assert.match(switched.stdout,/已确认目标视频号/);
  assert.deepEqual(requests,[target]);
  assert.equal(await readIdentity(page),target);
  assert.equal(page.isClosed(),false);
  await cli(portFile,'--switch',target);
  assert.equal(exits,1);
  assert.deepEqual(requests,[target]);
  await cli(port,'--panel');
  await cli(port,'--list',path.join(dir,'names.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'names.json'))).map(a=>a.name),[current,target+'2',target]);
  await page.setContent(row(target)+row(target));
  assert.equal(await chooseAccount(page,target),'ambiguous');
  await assert.rejects(cli(port,target),err=>err.code===4 && /同名/.test(err.stdout));
  await page.setContent(row(target).replace('运营者','管理员'));
  assert.equal(await chooseAccount(page,target,{role:'运营者'}),'wrong-role');
  await assert.rejects(cli(port,target),err=>err.code===6 && /角色/.test(err.stdout));
  await page.setContent('<iframe></iframe>');
  await page.frames()[1].setContent(row(current)+row(target));
  assert.equal((await accountPanel(page,{open:false})).length,2);
  assert.equal(await chooseAccount(page,target+'号',{timeout:100}),'missing');
  await page.setContent('<textarea>未保存文案</textarea>'+row(current));
  await assert.rejects(cli(portFile,'--switch',current),err=>err.code===3 && /未保存/.test(err.stderr));
  await assert.rejects(cli(port,current),err=>err.code===3 && /未保存/.test(err.stderr));
  await page.setContent('<main>视频号助手</main>');
  await assert.rejects(cli(port,target),err=>err.code===5 && /没有找到/.test(err.stdout));
  await page.setContent('<button onclick="window.unrelated=true">退出微信客户端</button>');
  await assert.rejects(logoutMismatch(page,current,{timeout:450}),/未确认视频号助手已退出/);
  assert.equal(await page.evaluate(()=>Boolean(window.unrelated)),false);
  assert.equal(exits,1);
  assert.deepEqual(requests,[target]);
  identity=current;
  await page.setContent('<button id="exit">退出登录</button><iframe hidden></iframe>'+
    '<section hidden><div role="tab" onclick="this.nextElementSibling.hidden=false">运营者</div><div hidden>'+row(target)+'</div></section>');
  await page.frames()[1].setContent('<button onclick="parent.document.querySelector(\'section\').hidden=false">微信快捷登录</button>');
  await page.evaluate(()=>{
    document.querySelector('#exit').onclick=async()=>{
      await fetch('/mock-logout',{method:'POST'});
      document.querySelector('iframe').hidden=false;
    };
  });
  const quick=await cli(portFile,'--switch',target);
  assert.match(quick.stdout,/已发起微信快捷登录/);
  assert.equal(exits,2);
  assert.deepEqual(requests,[target,target]);
  assert.equal(await readIdentity(page),target);
  await page.setContent('<button id="exit">退出登录</button><p hidden>微信扫码登录</p>');
  await page.evaluate(()=>{
    document.querySelector('#exit').onclick=async()=>{
      if (!confirm('确定退出登录？')) return;
      await fetch('/mock-logout',{method:'POST'});
      document.querySelector('p').hidden=false;
    };
  });
  assert.equal(await logoutMismatch(page,target),'matched');
  assert.equal(await logoutMismatch(page,current,{timeout:3000}),'signed-out');
  assert.equal(exits,3);
  assert.equal(await readIdentity(page),'');
  // 授权后接口返回默认昵称，但网页还停在选号列表，无头像和退出按钮。
  identity='用户0001';
  await page.setContent('<main>选择视频号登录'+row(target)+'</main>');
  await assert.rejects(cli(port,'--logout-mismatch',target),err=>err.code===11);
  await cli(portFile,'--switch',target);
  assert.equal(identity,target);
  assert.equal(exits,3);
  assert.deepEqual(requests,[target,target,target]);
  // 同名角色既出现在标签页也出现在账号行，直切仍应命中正确角色且不触发退出。
  identity=current;
  await page.setContent('<button role="tab" onclick="document.querySelector(\'section\').hidden=false">运营者</button>'+
    '<div class="finder-item"><span>测试乙</span><br><span>运营者</span></div>'+
    '<section hidden>'+row(target)+'</section>');
  const direct=await cli(portFile,'--switch',target);
  assert.match(direct.stdout,/已确认目标视频号/);
  assert.equal(identity,target);
  assert.equal(exits,3);
  assert.deepEqual(requests,[target,target,target,target]);
  const dest=path.join(dir,'managed.json');
  fs.writeFileSync(dest,JSON.stringify([{name:target,managed:true,previousNames:['曾用名'],role:'运营者'}]));
  await cli(port,'--list',dest);
  assert.deepEqual(JSON.parse(fs.readFileSync(dest)).find(a=>a.name===target).previousNames,['曾用名']);
  fs.writeFileSync(dest,JSON.stringify([{name:target,removed:true,previousNames:['原名']}]));
  await cli(port,'--list',dest);
  const refreshed=JSON.parse(fs.readFileSync(dest));
  assert.equal(refreshed.filter(r=>r.name===target).length,1);
  assert.ok(refreshed.find(r=>r.name===target).removed);
  assert.ok(refreshed.some(r=>r.name==='测试乙' && !r.removed));
  // 授权回跳时失效的执行上下文应重读，未保存的作品仍须拦截。
  let reads=0;
  const {assertNoPendingWork}=await import('../tools/sph/account-panel.mjs');
  await assert.rejects(assertNoPendingWork({isClosed:()=>false,frames:()=>[{
    locator:()=>({evaluateAll:async()=>{
      if (!reads++) throw new Error('Execution context was destroyed, most likely because of a navigation');
      return true;
    }})
  }]}),/未保存/);
  assert.equal(reads,2);
});
