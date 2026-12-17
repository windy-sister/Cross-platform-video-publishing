import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {chromium} from 'playwright-core';
import {prepareLocationPrivacy,verifyLocationPrivacy} from '../../.panel/douyin_privacy.mjs';

test('抖音专用配置拒绝定位，重启仍有效，其他域名权限保持原状',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'privacy-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:4}));
  const file=path.join(dir,'Default','Preferences');
  fs.mkdirSync(path.dirname(file));
  const allowed='https://elsewhere.test:443,*';
  const creator='https://creator.douyin.com:443,*';
  const geo={[creator]:{setting:1},[allowed]:{setting:1},'https://notdouyin.com:443,*':{setting:1}};
  const prefs={profile:{content_settings:{exceptions:{geolocation:geo,notifications:{[creator]:{setting:1}}}}}};
  const original=JSON.stringify(prefs).replace('{','{"large":13370000000000003,');
  fs.writeFileSync(file,original);
  assert.throws(()=>prepareLocationPrivacy(dir,{readOnly:true}),/未确认/);
  assert.equal(fs.readFileSync(file,'utf8'),original);
  prepareLocationPrivacy(dir);
  geo[creator]={setting:2};
  geo['[*.]douyin.com,*']={setting:2};
  const saved=fs.readFileSync(file,'utf8');
  assert.match(saved,/"large":13370000000000003,/);
  assert.deepEqual(JSON.parse(saved).profile,prefs.profile);
  const unchanged=new Map();
  for(let i=0;i<2;i++) {
    prepareLocationPrivacy(dir,{readOnly:true});
    const ctx=await chromium.launchPersistentContext(dir,{
      channel:'chrome',headless:true,serviceWorkers:'block',
      args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']
    });
    try {
      await ctx.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<p>Local test</p>'}));
      const page=ctx.pages()[0];
      for(const host of ['creator.douyin.com','www.douyin.com','douyin.com','elsewhere.test','unknown.test']) {
        await page.goto('https://'+host);
        const state=await page.evaluate(async()=>(await navigator.permissions.query({name:'geolocation'})).state);
        if (host.endsWith('.test')) {
          // 系统未授予 Chrome 定位时，即使有允许规则，浏览器也可能返回 prompt。
          assert.notEqual(state,'denied');
          if (i===0) unchanged.set(host,state);
          else assert.equal(state,unchanged.get(host));
        } else assert.equal(state,'denied');
        if(host==='creator.douyin.com') {
          await verifyLocationPrivacy({evalJs:expr=>page.evaluate(expr)});
          const result=await page.evaluate(()=>new Promise(resolve=>navigator.geolocation.getCurrentPosition(
            ()=>resolve(0),error=>resolve(error.code),{timeout:1500})));
          assert.equal(result,1);
        }
      }
    } finally { await ctx.close(); }
  }
  await assert.rejects(verifyLocationPrivacy({evalJs:async()=>false}),/未确认/);
  fs.writeFileSync(file,'{bad');
  assert.throws(()=>prepareLocationPrivacy(dir));
  assert.equal(fs.readFileSync(file,'utf8'),'{bad');
});
